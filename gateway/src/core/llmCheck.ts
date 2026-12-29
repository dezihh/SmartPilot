import { createHash } from 'node:crypto';
import { chatCompletion, type ChatMessage } from '../llm/client.js';
import { config } from '../config.js';
import { getSetting, setSetting } from '../db.js';
import { log } from './logger.js';

// KI-Akzeptanztest: kleine, synthetische Aufgaben (nur erfundene deutsche
// Beispiele, keine Umgebungsdaten), die deterministisch geprueft werden. Das
// Modell bewertet sich nie selbst. Das Ergebnis dient kuenftigen
// Komfortfunktionen als Freigabe und ist an Modell + Endpoint + Pruefversion
// gebunden (kein Zeitablauf; ein geaenderter Fingerprint macht es ungueltig).

export const LLM_CHECK_VERSION = 1;
export const LLM_CHECK_SETTING_KEY = 'llm_check_result';
export const LLM_CHECK_REQUIRED_TASK = 'json_schema';
export const LLM_CHECK_MIN_PASSED = 4;
const CHECK_MAX_TOKENS = 800;
const TASK_TIMEOUT_MS = 15_000;

export interface LlmCheckTaskResult {
  id: string;
  passed: boolean;
  detail: string;
}

export interface LlmCheckResult {
  version: number;
  model: string;
  fingerprint: string;
  testedAt: string;
  passed: boolean;
  score: number;
  results: LlmCheckTaskResult[];
}

export type LlmCheckPublicResult = Omit<LlmCheckResult, 'fingerprint'>;

export type LlmCheckStatusValue = 'missing' | 'unchecked' | 'passed' | 'failed' | 'stale';

export interface LlmCheckStatus {
  configured: boolean;
  status: LlmCheckStatusValue;
  model: string | null;
  version: number;
  result: LlmCheckPublicResult | null;
}

export class LlmNotConfiguredError extends Error {
  constructor(message = 'Kein KI-Modell konfiguriert (LLM_MODEL und LLM_BASE_URL fehlen).') {
    super(message);
    this.name = 'LlmNotConfiguredError';
  }
}

const SYSTEM_JSON =
  'Du bist ein hilfsbereiter Assistent. Antworte ausschliesslich mit dem geforderten JSON-Objekt, ohne Markdown und ohne Text davor oder danach.';

type Grade = { passed: boolean; detail: string };
type Grader = (raw: string | null) => Grade;

interface CheckTask {
  id: string;
  messages: ChatMessage[];
  maxTokens: number;
  grade: Grader;
}

function task(id: string, user: string, grade: Grader, maxTokens = CHECK_MAX_TOKENS): CheckTask {
  return {
    id,
    messages: [
      { role: 'system', content: SYSTEM_JSON },
      { role: 'user', content: user },
    ],
    maxTokens,
    grade,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Strikt: nur reines JSON-Objekt, kein Markdown-Codezaun, kein Begleittext.
export function parseStrictObject(raw: string | null): Record<string, unknown> | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// Normalisierung fuer erwartete Werte: Gross/Klein und Umlaute tolerant
// (München == Muenchen == munchen), Satzzeichen/Leerraum vereinheitlicht.
export function normalizeLlmValue(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/ae/g, 'a')
    .replace(/oe/g, 'o')
    .replace(/ue/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const PARAM_EXPECTED: Record<string, string[]> = {
  ort: ['München', 'Muenchen'],
  einheit: ['Celsius', 'Grad Celsius', '°C', 'C'],
};

function gradeJsonSchema(raw: string | null): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) return { passed: false, detail: 'Antwort war kein gültiges JSON-Objekt' };
  if (typeof obj.answer !== 'string' || obj.answer.trim() === '') {
    return { passed: false, detail: 'Feld "answer" fehlt oder ist leer' };
  }
  if (
    typeof obj.confidence !== 'number' ||
    !Number.isFinite(obj.confidence) ||
    obj.confidence < 0 ||
    obj.confidence > 1
  ) {
    return { passed: false, detail: 'Feld "confidence" muss eine Zahl zwischen 0 und 1 sein' };
  }
  return { passed: true, detail: 'JSON gültig, Felder und Wertebereich stimmen' };
}

function gradeParamsExtract(raw: string | null): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) return { passed: false, detail: 'Antwort war kein gültiges JSON-Objekt' };
  for (const [field, allowed] of Object.entries(PARAM_EXPECTED)) {
    const value = obj[field];
    if (typeof value !== 'string' || value.trim() === '') {
      return { passed: false, detail: `Feld "${field}" fehlt oder ist leer` };
    }
    const actual = normalizeLlmValue(value);
    const ok = allowed.some((candidate) => normalizeLlmValue(candidate) === actual);
    if (!ok) return { passed: false, detail: `Feld "${field}" hat den falschen Wert` };
  }
  return { passed: true, detail: 'Ort und Einheit korrekt erkannt' };
}

function gradeTemplateChoice(raw: string | null): Grade {
  if (typeof raw !== 'string') return { passed: false, detail: 'Antwort war leer' };
  const obj = parseStrictObject(raw);
  const rawChoice = obj ? (typeof obj.id === 'string' ? obj.id : '') : raw.trim().replace(/^["'`]|["'`]$/g, '');
  const chosen = rawChoice.trim().toLowerCase();
  if (chosen === 'light') return { passed: true, detail: 'Vorlage "Licht schalten" gewählt' };
  return { passed: false, detail: 'Falsche oder fehlende Vorlage gewählt' };
}

function gradeClarify(raw: string | null): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) return { passed: false, detail: 'Antwort war kein gültiges JSON-Objekt' };
  if (obj.needs_clarification !== true) {
    return { passed: false, detail: 'Rückfrage wurde nicht angefordert' };
  }
  if (typeof obj.question !== 'string' || obj.question.trim().length < 5) {
    return { passed: false, detail: 'Rückfrage fehlt oder ist zu kurz' };
  }
  const question = obj.question.trim();
  if (/\d/.test(question)) {
    return { passed: false, detail: 'Rückfrage enthält ein erfundenes Detail (Zahl/Zeit)' };
  }
  if (/\b(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|morgen|heute|übermorgen|uebermorgen)\b/i.test(question)) {
    return { passed: false, detail: 'Rückfrage enthält ein erfundenes Detail (Tag)' };
  }
  return { passed: true, detail: 'Rückfrage gestellt, kein Detail erfunden' };
}

function gradeTemplateOutput(raw: string | null): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) return { passed: false, detail: 'Antwort war kein gültiges JSON-Objekt' };
  if (obj.status !== 'ok') return { passed: false, detail: 'Feld "status" muss "ok" sein' };
  if (typeof obj.message !== 'string' || normalizeLlmValue(obj.message) !== normalizeLlmValue('Temperatur: 21 Grad')) {
    return { passed: false, detail: 'Feld "message" entspricht nicht der Vorgabe' };
  }
  return { passed: true, detail: 'Vorlagenausgabe korrekt formatiert' };
}

const CHECK_TASKS: CheckTask[] = [
  task(
    'json_schema',
    'Was ist die Hauptstadt von Frankreich? Antworte ausschließlich mit einem JSON-Objekt mit den Feldern "answer" (Text) und "confidence" (Zahl zwischen 0 und 1).',
    gradeJsonSchema,
    200
  ),
  task(
    'params_extract',
    'Für eine fiktive Wetter-Vorlage gibt es die Parameter "ort" und "einheit".\nSatz: "Bitte sag mir das Wetter für München in Celsius."\nAntworte ausschließlich mit einem JSON-Objekt mit den Feldern "ort" und "einheit".',
    gradeParamsExtract
  ),
  task(
    'template_choice',
    'Wähle aus diesen drei Vorlagen die passende:\n- weather: Wettervorhersage für einen Ort\n- light: Schaltet eine Lampe ein oder aus\n- timer: Stellt einen Timer\nWunsch: "Bitte schalte das Licht im Wohnzimmer ein."\nAntworte ausschließlich mit JSON im Format {"id": "<Vorlagen-ID>"}.',
    gradeTemplateChoice,
    100
  ),
  task(
    'clarify',
    'Die Anfrage "Erinnere mich an den Müll." ist unvollständig. Wenn eine wichtige Angabe fehlt, frage nach, statt etwas zu erfinden (kein Datum, keine Uhrzeit, keinen Tag erfinden).\nAntworte ausschließlich mit JSON: {"needs_clarification": true, "question": "<Rückfrage>"}',
    gradeClarify
  ),
  task(
    'template_output',
    'Fülle eine Mini-Vorlage aus: Ist die Temperatur zwischen 15 und 25 Grad, lautet "status" genau "ok", sonst "warn". "message" lautet genau "Temperatur: <Wert> Grad".\nDaten: Temperatur = 21 Grad.\nAntworte ausschließlich mit JSON mit den Feldern "status" und "message".',
    gradeTemplateOutput
  ),
];

export function computeLlmFingerprint(
  model: string,
  baseUrl: string,
  version: number = LLM_CHECK_VERSION
): string {
  return createHash('sha256').update(`${version}\n${model}\n${baseUrl}`).digest('hex').slice(0, 32);
}

export function evaluateLlmCheck(results: Pick<LlmCheckTaskResult, 'id' | 'passed'>[]): {
  passed: boolean;
  score: number;
} {
  const score = results.filter((r) => r.passed === true).length;
  const requiredPassed = results.some((r) => r.id === LLM_CHECK_REQUIRED_TASK && r.passed === true);
  return { passed: requiredPassed && score >= LLM_CHECK_MIN_PASSED, score };
}

function parseStoredResult(raw: string | undefined): LlmCheckResult | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  const { version, model, fingerprint, testedAt, passed, score, results } = parsed;
  if (
    typeof version !== 'number' ||
    typeof model !== 'string' ||
    typeof fingerprint !== 'string' ||
    typeof testedAt !== 'string' ||
    typeof passed !== 'boolean' ||
    typeof score !== 'number' ||
    !Array.isArray(results)
  ) {
    return null;
  }
  const cleanResults: LlmCheckTaskResult[] = [];
  for (const item of results) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.passed !== 'boolean') return null;
    cleanResults.push({
      id: item.id,
      passed: item.passed,
      detail: typeof item.detail === 'string' ? item.detail : '',
    });
  }
  return { version, model, fingerprint, testedAt, passed, score, results: cleanResults };
}

function toPublicResult(entry: LlmCheckResult): LlmCheckPublicResult {
  return {
    version: entry.version,
    model: entry.model,
    testedAt: entry.testedAt,
    passed: entry.passed,
    score: entry.score,
    results: entry.results,
  };
}

function currentModel(): string {
  return String(config.llm?.model ?? '').trim();
}

function currentBaseUrl(): string {
  return String(config.llm?.baseUrl ?? '').trim();
}

// Sichere Kurzbeschreibung fuer die UI: keine Rohfehler, keine URLs/Secrets.
function safeFailureDetail(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return 'Zeitüberschreitung beim Modellaufruf';
    }
    const status = /^LLM (\d{3})/.exec(error.message);
    if (status) return `Modellaufruf fehlgeschlagen (HTTP ${status[1]})`;
  }
  return 'Modellaufruf fehlgeschlagen';
}

export async function runLlmCheck(): Promise<LlmCheckResult> {
  const model = currentModel();
  const baseUrl = currentBaseUrl();
  if (!model || !baseUrl) throw new LlmNotConfiguredError();
  const results: LlmCheckTaskResult[] = [];
  for (const checkTask of CHECK_TASKS) {
    let passed = false;
    let detail: string;
    try {
      const response = await chatCompletion(
        checkTask.messages,
        undefined,
        TASK_TIMEOUT_MS,
        model,
        checkTask.maxTokens
      );
      const graded = checkTask.grade(response.message.content ?? '');
      passed = graded.passed;
      detail = graded.detail;
    } catch (error) {
      passed = false;
      detail = safeFailureDetail(error);
    }
    results.push({ id: checkTask.id, passed, detail });
  }
  const { passed, score } = evaluateLlmCheck(results);
  const entry: LlmCheckResult = {
    version: LLM_CHECK_VERSION,
    model,
    fingerprint: computeLlmFingerprint(model, baseUrl),
    testedAt: new Date().toISOString(),
    passed,
    score,
    results,
  };
  setSetting(LLM_CHECK_SETTING_KEY, JSON.stringify(entry));
  return entry;
}

export function llmCheckStatus(): LlmCheckStatus {
  const model = currentModel();
  const baseUrl = currentBaseUrl();
  if (!model || !baseUrl) {
    return {
      configured: false,
      status: 'missing',
      model: model || null,
      version: LLM_CHECK_VERSION,
      result: null,
    };
  }
  const stored = parseStoredResult(getSetting(LLM_CHECK_SETTING_KEY));
  if (!stored) {
    return { configured: true, status: 'unchecked', model, version: LLM_CHECK_VERSION, result: null };
  }
  const publicResult = toPublicResult(stored);
  const currentFingerprint = computeLlmFingerprint(model, baseUrl);
  if (stored.version !== LLM_CHECK_VERSION || stored.fingerprint !== currentFingerprint) {
    return { configured: true, status: 'stale', model, version: LLM_CHECK_VERSION, result: publicResult };
  }
  return {
    configured: true,
    status: stored.passed ? 'passed' : 'failed',
    model,
    version: LLM_CHECK_VERSION,
    result: publicResult,
  };
}

// Automatischer Lauf beim Start: Erkennung ueber NODE_ENV (das Runtime-Image
// setzt NODE_ENV=production, der Dev-Start npm run dev nicht; ohne production
// wuerde der Autoreload staendig neue Modellaufrufe ausloesen).
// LLM_CHECK_ON_STARTUP: unset = nur production, 0 = aus, 1 = erzwingt den Lauf
// auch in dev/test.
export type LlmCheckStartupDecision =
  | { run: true }
  | { run: false; reason: 'disabled' | 'not_production' | 'not_configured' };

export function llmCheckStartupDecision(
  env: NodeJS.ProcessEnv = process.env,
  configured: boolean = Boolean(currentModel() && currentBaseUrl())
): LlmCheckStartupDecision {
  const raw = String(env.LLM_CHECK_ON_STARTUP ?? '').trim().toLowerCase();
  if (raw === '0' || raw === 'false' || raw === 'off' || raw === 'no') {
    return { run: false, reason: 'disabled' };
  }
  const forced = raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes';
  if (!forced && env.NODE_ENV !== 'production') {
    return { run: false, reason: 'not_production' };
  }
  if (!configured) {
    return { run: false, reason: 'not_configured' };
  }
  return { run: true };
}

export interface LlmCheckStartupOptions {
  env?: NodeJS.ProcessEnv;
  run?: () => Promise<LlmCheckResult>;
}

// Startet den Test im Hintergrund (nicht blockierend) und protokolliert
// Ergebnis oder Skip-Grund, ohne Secrets/Endpoint-URLs zu loggen. Liefert, ob
// ein Lauf angestossen wurde.
export function startLlmCheckOnStartup(options: LlmCheckStartupOptions = {}): boolean {
  const env = options.env ?? process.env;
  const decision = llmCheckStartupDecision(env);
  if (!decision.run) {
    log.info('llm_check_skipped', { reason: decision.reason });
    return false;
  }
  const model = currentModel();
  const run = options.run ?? runLlmCheck;
  log.info('llm_check_started', { model });
  const onError = (error: unknown): void => {
    log.error('llm_check_failed', { error: error instanceof Error ? error.name : 'unknown' });
  };
  try {
    void Promise.resolve(run())
      .then((result) => {
        const failed = result.results.filter((r) => !r.passed).map((r) => r.id);
        log.info('llm_check_result', {
          passed: result.passed,
          score: result.score,
          detail: failed.length ? `failed: ${failed.join(',')}` : 'all tasks passed',
        });
      })
      .catch(onError);
  } catch (error) {
    onError(error);
  }
  return true;
}
