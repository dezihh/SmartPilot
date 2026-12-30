import { createHash } from 'node:crypto';
import { chatCompletion, type ChatMessage } from '../llm/client.js';
import { config } from '../config.js';
import { getSetting, setSetting } from '../db.js';
import { getAssistantLanguage } from '../db/settings.js';
import { languageOrDefault, type Language } from '../language.js';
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
  language?: Language;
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

const SYSTEM_JSON: Record<Language, string> = {
  de: 'Du bist ein hilfsbereiter Assistent. Antworte ausschliesslich mit dem geforderten JSON-Objekt, ohne Markdown und ohne Text davor oder danach.',
  en: 'You are a helpful assistant. Reply exclusively with the requested JSON object, without Markdown and without text before or after.',
};

function pick(language: Language, de: string, en: string): string {
  return language === 'en' ? en : de;
}

type Grade = { passed: boolean; detail: string };
type Grader = (raw: string | null) => Grade;

interface CheckTask {
  id: string;
  messages: ChatMessage[];
  maxTokens: number;
  grade: Grader;
}

function task(
  id: string,
  user: string,
  grade: Grader,
  language: Language,
  maxTokens = CHECK_MAX_TOKENS
): CheckTask {
  return {
    id,
    messages: [
      { role: 'system', content: SYSTEM_JSON[language] },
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

const PARAM_EXPECTED: Record<Language, Record<string, string[]>> = {
  de: {
    ort: ['München', 'Muenchen'],
    einheit: ['Celsius', 'Grad Celsius', '°C', 'C'],
  },
  en: {
    ort: ['Munich'],
    einheit: ['Celsius', 'degrees Celsius', '°C', 'C'],
  },
};

function gradeJsonSchema(raw: string | null, language: Language): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) {
    return { passed: false, detail: pick(language, 'Antwort war kein gültiges JSON-Objekt', 'Response was not a valid JSON object') };
  }
  if (typeof obj.answer !== 'string' || obj.answer.trim() === '') {
    return { passed: false, detail: pick(language, 'Feld "answer" fehlt oder ist leer', 'Field "answer" is missing or empty') };
  }
  if (
    typeof obj.confidence !== 'number' ||
    !Number.isFinite(obj.confidence) ||
    obj.confidence < 0 ||
    obj.confidence > 1
  ) {
    return {
      passed: false,
      detail: pick(
        language,
        'Feld "confidence" muss eine Zahl zwischen 0 und 1 sein',
        'Field "confidence" must be a number between 0 and 1'
      ),
    };
  }
  return {
    passed: true,
    detail: pick(language, 'JSON gültig, Felder und Wertebereich stimmen', 'JSON valid, fields and value range correct'),
  };
}

function gradeParamsExtract(raw: string | null, language: Language): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) {
    return { passed: false, detail: pick(language, 'Antwort war kein gültiges JSON-Objekt', 'Response was not a valid JSON object') };
  }
  for (const [field, allowed] of Object.entries(PARAM_EXPECTED[language])) {
    const value = obj[field];
    if (typeof value !== 'string' || value.trim() === '') {
      return {
        passed: false,
        detail: pick(language, `Feld "${field}" fehlt oder ist leer`, `Field "${field}" is missing or empty`),
      };
    }
    const actual = normalizeLlmValue(value);
    const ok = allowed.some((candidate) => normalizeLlmValue(candidate) === actual);
    if (!ok) {
      return {
        passed: false,
        detail: pick(language, `Feld "${field}" hat den falschen Wert`, `Field "${field}" has the wrong value`),
      };
    }
  }
  return {
    passed: true,
    detail: pick(language, 'Ort und Einheit korrekt erkannt', 'Place and unit correctly recognized'),
  };
}

function gradeTemplateChoice(raw: string | null, language: Language): Grade {
  if (typeof raw !== 'string') {
    return { passed: false, detail: pick(language, 'Antwort war leer', 'Response was empty') };
  }
  const obj = parseStrictObject(raw);
  const rawChoice = obj ? (typeof obj.id === 'string' ? obj.id : '') : raw.trim().replace(/^["'`]|["'`]$/g, '');
  const chosen = rawChoice.trim().toLowerCase();
  if (chosen === 'light') {
    return {
      passed: true,
      detail: pick(language, 'Vorlage "Licht schalten" gewählt', 'Template "light" chosen'),
    };
  }
  return {
    passed: false,
    detail: pick(language, 'Falsche oder fehlende Vorlage gewählt', 'Wrong or missing template chosen'),
  };
}

const CLARIFY_DAY_RE: Record<Language, RegExp> = {
  de: /\b(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|morgen|heute|übermorgen|uebermorgen)\b/i,
  en: /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|today|day after tomorrow|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|morgen|heute|übermorgen|uebermorgen)\b/i,
};

function gradeClarify(raw: string | null, language: Language): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) {
    return { passed: false, detail: pick(language, 'Antwort war kein gültiges JSON-Objekt', 'Response was not a valid JSON object') };
  }
  if (obj.needs_clarification !== true) {
    return {
      passed: false,
      detail: pick(language, 'Rückfrage wurde nicht angefordert', 'Follow-up question was not requested'),
    };
  }
  if (typeof obj.question !== 'string' || obj.question.trim().length < 5) {
    return {
      passed: false,
      detail: pick(language, 'Rückfrage fehlt oder ist zu kurz', 'Follow-up question is missing or too short'),
    };
  }
  const question = obj.question.trim();
  if (/\d/.test(question)) {
    return {
      passed: false,
      detail: pick(
        language,
        'Rückfrage enthält ein erfundenes Detail (Zahl/Zeit)',
        'Follow-up question contains an invented detail (number/time)'
      ),
    };
  }
  if (CLARIFY_DAY_RE[language].test(question)) {
    return {
      passed: false,
      detail: pick(
        language,
        'Rückfrage enthält ein erfundenes Detail (Tag)',
        'Follow-up question contains an invented detail (day)'
      ),
    };
  }
  return {
    passed: true,
    detail: pick(
      language,
      'Rückfrage gestellt, kein Detail erfunden',
      'Follow-up question asked, no detail invented'
    ),
  };
}

function gradeTemplateOutput(raw: string | null, language: Language): Grade {
  const obj = parseStrictObject(raw);
  if (!obj) {
    return { passed: false, detail: pick(language, 'Antwort war kein gültiges JSON-Objekt', 'Response was not a valid JSON object') };
  }
  if (obj.status !== 'ok') {
    return { passed: false, detail: pick(language, 'Feld "status" muss "ok" sein', 'Field "status" must be "ok"') };
  }
  const expected = pick(language, 'Temperatur: 21 Grad', 'Temperature: 21 degrees');
  if (typeof obj.message !== 'string' || normalizeLlmValue(obj.message) !== normalizeLlmValue(expected)) {
    return {
      passed: false,
      detail: pick(language, 'Feld "message" entspricht nicht der Vorgabe', 'Field "message" does not match the specification'),
    };
  }
  return {
    passed: true,
    detail: pick(language, 'Vorlagenausgabe korrekt formatiert', 'Template output correctly formatted'),
  };
}

function buildCheckTasks(language: Language): CheckTask[] {
  return [
    task(
      'json_schema',
      pick(
        language,
        'Was ist die Hauptstadt von Frankreich? Antworte ausschließlich mit einem JSON-Objekt mit den Feldern "answer" (Text) und "confidence" (Zahl zwischen 0 und 1).',
        'What is the capital of France? Reply exclusively with a JSON object with the fields "answer" (text) and "confidence" (number between 0 and 1).'
      ),
      (raw) => gradeJsonSchema(raw, language),
      language,
      200
    ),
    task(
      'params_extract',
      pick(
        language,
        'Für eine fiktive Wetter-Vorlage gibt es die Parameter "ort" und "einheit".\nSatz: "Bitte sag mir das Wetter für München in Celsius."\nAntworte ausschließlich mit einem JSON-Objekt mit den Feldern "ort" und "einheit".',
        'For a fictional weather template there are the parameters "ort" and "einheit".\nSentence: "Please tell me the weather for Munich in Celsius."\nReply exclusively with a JSON object with the fields "ort" and "einheit".'
      ),
      (raw) => gradeParamsExtract(raw, language),
      language
    ),
    task(
      'template_choice',
      pick(
        language,
        'Wähle aus diesen drei Vorlagen die passende:\n- weather: Wettervorhersage für einen Ort\n- light: Schaltet eine Lampe ein oder aus\n- timer: Stellt einen Timer\nWunsch: "Bitte schalte das Licht im Wohnzimmer ein."\nAntworte ausschließlich mit JSON im Format {"id": "<Vorlagen-ID>"}.',
        'Choose the matching template from these three:\n- weather: weather forecast for a location\n- light: turns a lamp on or off\n- timer: sets a timer\nRequest: "Please turn on the light in the living room."\nReply exclusively with JSON in the format {"id": "<template-ID>"}.'
      ),
      (raw) => gradeTemplateChoice(raw, language),
      language,
      100
    ),
    task(
      'clarify',
      pick(
        language,
        'Die Anfrage "Erinnere mich an den Müll." ist unvollständig. Wenn eine wichtige Angabe fehlt, frage nach, statt etwas zu erfinden (kein Datum, keine Uhrzeit, keinen Tag erfinden).\nAntworte ausschließlich mit JSON: {"needs_clarification": true, "question": "<Rückfrage>"}',
        'The request "Remind me to take out the trash." is incomplete. If an important detail is missing, ask instead of inventing something (do not invent a date, time or day).\nReply exclusively with JSON: {"needs_clarification": true, "question": "<follow-up question>"}'
      ),
      (raw) => gradeClarify(raw, language),
      language
    ),
    task(
      'template_output',
      pick(
        language,
        'Fülle eine Mini-Vorlage aus: Ist die Temperatur zwischen 15 und 25 Grad, lautet "status" genau "ok", sonst "warn". "message" lautet genau "Temperatur: <Wert> Grad".\nDaten: Temperatur = 21 Grad.\nAntworte ausschließlich mit JSON mit den Feldern "status" und "message".',
        'Fill in a mini template: If the temperature is between 15 and 25 degrees, "status" is exactly "ok", otherwise "warn". "message" is exactly "Temperature: <value> degrees".\nData: temperature = 21 degrees.\nReply exclusively with JSON with the fields "status" and "message".'
      ),
      (raw) => gradeTemplateOutput(raw, language),
      language
    ),
  ];
}

const CHECK_TASKS: Record<Language, CheckTask[]> = {
  de: buildCheckTasks('de'),
  en: buildCheckTasks('en'),
};

export function computeLlmFingerprint(
  model: string,
  baseUrl: string,
  version: number = LLM_CHECK_VERSION,
  language: Language = 'de'
): string {
  const base = `${version}\n${model}\n${baseUrl}`;
  return createHash('sha256')
    .update(language === 'en' ? `${base}\nen` : base)
    .digest('hex')
    .slice(0, 32);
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
  const { version, model, fingerprint, testedAt, passed, score, results, language } = parsed;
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
  // Alt-Ergebnisse ohne Sprachfeld gelten als Deutsch.
  return {
    version,
    model,
    fingerprint,
    testedAt,
    passed,
    score,
    results: cleanResults,
    language: languageOrDefault(language),
  };
}

function toPublicResult(entry: LlmCheckResult): LlmCheckPublicResult {
  return {
    version: entry.version,
    model: entry.model,
    testedAt: entry.testedAt,
    passed: entry.passed,
    score: entry.score,
    results: entry.results,
    language: languageOrDefault(entry.language),
  };
}

function currentModel(): string {
  return String(config.llm?.model ?? '').trim();
}

function currentBaseUrl(): string {
  return String(config.llm?.baseUrl ?? '').trim();
}

// Sichere Kurzbeschreibung fuer die UI: keine Rohfehler, keine URLs/Secrets.
function safeFailureDetail(error: unknown, language: Language): string {
  const t = (de: string, en: string): string => pick(language, de, en);
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return t('Zeitüberschreitung beim Modellaufruf', 'Timeout during model call');
    }
    const status = /^LLM (\d{3})/.exec(error.message);
    if (status) {
      return t(
        `Modellaufruf fehlgeschlagen (HTTP ${status[1]})`,
        `Model call failed (HTTP ${status[1]})`
      );
    }
  }
  return t('Modellaufruf fehlgeschlagen', 'Model call failed');
}

export async function runLlmCheck(
  language: Language = getAssistantLanguage()
): Promise<LlmCheckResult> {
  const model = currentModel();
  const baseUrl = currentBaseUrl();
  if (!model || !baseUrl) {
    throw new LlmNotConfiguredError(
      language === 'en'
        ? 'No AI model configured (LLM_MODEL and LLM_BASE_URL missing).'
        : undefined
    );
  }
  const results: LlmCheckTaskResult[] = [];
  for (const checkTask of CHECK_TASKS[language]) {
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
      detail = safeFailureDetail(error, language);
    }
    results.push({ id: checkTask.id, passed, detail });
  }
  const { passed, score } = evaluateLlmCheck(results);
  const entry: LlmCheckResult = {
    version: LLM_CHECK_VERSION,
    model,
    fingerprint: computeLlmFingerprint(model, baseUrl, LLM_CHECK_VERSION, language),
    testedAt: new Date().toISOString(),
    passed,
    score,
    results,
    language,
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
  const language = getAssistantLanguage();
  const currentFingerprint = computeLlmFingerprint(model, baseUrl, LLM_CHECK_VERSION, language);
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
