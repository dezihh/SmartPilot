// Faehigkeiten aus Vorlagen: Vorschau, Anlegen, Bearbeiten/Umbenennen,
// Loeschen. Deaktivieren laeuft ueber die bestehende Paket-enabled-Route.
import { Router, type Response } from 'express';
import { config } from '../config.js';
import { requireAdminAuth } from '../auth.js';
import { errMsg } from './helpers.js';
import { getDb } from '../db.js';
import { getAssistantLanguage, getUiLanguage } from '../db/settings.js';
import { addLog } from '../db/logs.js';
import type { Language } from '../language.js';
import { chatCompletion, type ChatMessage } from '../llm/client.js';
import { parseAgentAnswer } from '../core/response.js';
import { traceUsage, sumUsageFromTrace } from '../core/usage.js';
import { canFallbackToRawHybrid, hybridUserMessage, resolveHybridPrompt } from '../core/hybrid.js';
import {
  DangerAckRequiredError,
  PackageConflictError,
  existingParams,
  getInstalledPackage,
  installPackage,
  localCollisions,
  parseStoredManifest,
  setPackageAttention,
  uninstallPackage,
  updateCapabilityTitleRules,
  type InstalledPackageRow,
  type PackageReport,
} from '../db/packages.js';
import { existingNameCandidates, listCapabilities, parseCapabilityRules } from '../db/capabilities.js';
import {
  paramValues,
  ParamValueError,
  substituteManifest,
  substituteTemplateCap,
  validateCapabilityRules,
  validateManifest,
  resolveRuleActions,
  manifestDangerous,
  manifestItems,
  isCapabilityOnlyParam,
  isSecretParam,
  shellCommandsOf,
  shellCommandChanges,
  connectionUrlChanges,
  type PackageFunction,
  type PackageManifest,
  type PackageParam,
  type PackageRules,
  type ShellCommandChange,
  type ConnectionUrlChange,
} from '../core/packages.js';
import { selectFunctions, applyLanTargets } from '../core/functionSelection.js';
import {
  capabilityNameCandidates,
  checkCapabilityNames,
  slugifyCapabilityTitle,
  type NameMatch,
} from '../core/capabilities.js';
import { normalize } from '../core/router.js';
import { invalidateMcpCache } from '../mcp/registry.js';
import { invalidateIndex } from '../core/entityIndex.js';
import { runShell, shellErrorText } from '../core/shell.js';
import { log } from '../core/logger.js';
import { llmCheckStatus } from '../core/llmCheck.js';
import {
  getCapabilityAssistSpec,
  parseAssistRequest,
  runCapabilityAssist,
} from '../core/capabilityAssist.js';
import { renderActionTemplate } from '../core/template.js';
import { normalizeBaseUrl } from '../core/httpConnections.js';
import { extractLiterals } from '../core/extract.js';
import { checkRateLimit } from '../rateLimit.js';
import type { HttpConnectionRow, TraceEvent } from '../types.js';

export const capabilitiesRoutes = Router();

const KIND_LABEL: Record<NameMatch['kind'], string> = {
  capability: 'Faehigkeit',
  action: 'Vorgang',
  function: 'Funktion',
  trigger: 'Ausloeser',
};

function connectionView(m: PackageManifest | null): { name: string; baseUrl: string; allowPrivate: boolean }[] {
  return (m?.httpConnections ?? []).map((c) => ({
    name: c.name,
    baseUrl: c.baseUrl,
    allowPrivate: c.allowPrivate === true,
  }));
}

// Funktionsnamen im Body duerfen sich auf die aufgeloesten Namen (mit Slug)
// beziehen; fuer selectFunctions werden sie auf die Manifest-Namen ({cap})
// abgebildet.
function mapFunctionSelection(raw: unknown, m: PackageManifest, slug: string): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((name) => {
    if (typeof name !== 'string') return name;
    if ((m.functions ?? []).some((f) => f.name === name)) return name;
    if (slug) {
      const match = (m.functions ?? []).find((f) => substituteTemplateCap(f.name, slug) === name);
      if (match) return match.name;
    }
    return name;
  });
}

function stripExamples(m: PackageManifest): PackageManifest {
  const copy: PackageManifest = { ...m };
  delete copy.examples;
  return copy;
}

function describeMatch(m: NameMatch): string {
  const existing = `${KIND_LABEL[m.existingKind]} "${m.existingValue}"`;
  const where = m.existingId ? ` (${m.existingId})` : '';
  const score = m.score !== undefined ? ` - Aehnlichkeit ${m.score}` : '';
  return `${KIND_LABEL[m.kind]} "${m.value}" ${m.score !== undefined ? 'aehnelt' : 'kollidiert mit'} ${existing}${where}${score}`;
}

// Explizit geleerte optionale Faehigkeits-Parameter (z. B. attribution)
// bleiben leer; Secrets, Pflichtfelder sowie command/url behalten ihre
// bestehende Semantik.
function isClearableCapabilityParam(
  p: Pick<PackageParam, 'scope' | 'type' | 'required' | 'secret'>
): boolean {
  return (
    p.scope === 'capability' &&
    p.type !== 'command' &&
    p.type !== 'url' &&
    p.required !== true &&
    !isSecretParam(p)
  );
}

function parseParamInput(
  raw: unknown
): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, value: {} };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'params muss ein Objekt sein' };
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined) continue;
    if (value === null) {
      out[key] = '';
      continue;
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      return { ok: false, error: `params.${key} muss ein Text- oder Zahlenwert sein` };
    }
    out[key] = String(value);
  }
  return { ok: true, value: out };
}

function parseDecisions(
  raw: unknown
): { ok: true; value?: Record<string, 'take' | 'keep'> } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'decisions muss ein Objekt sein' };
  }
  const out: Record<string, 'take' | 'keep'> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value !== 'take' && value !== 'keep') {
      return { ok: false, error: `decisions.${key} muss "take" oder "keep" sein` };
    }
    out[key] = value;
  }
  return { ok: true, value: out };
}

interface CreateEvaluation {
  errors: string[];
  conflicts: string[];
  title: string;
  slug: string;
  id: string;
  templateId: string;
  templateVersion: string | null;
  rules: PackageRules | null;
  applied: PackageManifest | null;
  withCap: PackageManifest | null;
  snapshot: PackageManifest | null;
  values: Record<string, string>;
  exact: NameMatch[];
  similar: NameMatch[];
  dangerous: { dangerous: boolean; items: string[]; info: string[] };
  paramError?: ParamValueError;
}

function invalidParamPayload(e: ParamValueError): { error: string; code: string; param: string } {
  return { error: e.message, code: e.code, param: e.param };
}

function evaluateCreate(rawBody: unknown): CreateEvaluation {
  const ev: CreateEvaluation = {
    errors: [],
    conflicts: [],
    title: '',
    slug: '',
    id: '',
    templateId: '',
    templateVersion: null,
    rules: null,
    applied: null,
    withCap: null,
    snapshot: null,
    values: {},
    exact: [],
    similar: [],
    dangerous: { dangerous: false, items: [], info: [] },
  };
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;
  if (!body) {
    ev.errors.push('Body muss ein JSON-Objekt sein');
    return ev;
  }
  if (typeof body.templateId !== 'string' || !body.templateId.trim()) {
    ev.errors.push('templateId fehlt');
  } else {
    ev.templateId = body.templateId.trim();
  }
  if (typeof body.title !== 'string' || !body.title.trim()) {
    ev.errors.push('title fehlt');
  } else {
    ev.title = body.title.trim();
    const slugRes = slugifyCapabilityTitle(ev.title);
    if (!slugRes.ok) {
      ev.errors.push(...slugRes.errors);
    } else {
      ev.slug = slugRes.slug;
      ev.id = `cap_${slugRes.slug}`;
    }
  }
  const paramsRes = parseParamInput(body.params);
  if (!paramsRes.ok) ev.errors.push(paramsRes.error);

  let templateManifest: PackageManifest | null = null;
  if (ev.templateId) {
    const tpl = getInstalledPackage(ev.templateId);
    if (!tpl) {
      ev.errors.push(`Vorlage "${ev.templateId}" ist nicht installiert`);
    } else if (tpl.kind !== 'template') {
      ev.errors.push(`"${ev.templateId}" ist keine Vorlage (kind=${tpl.kind})`);
    } else {
      templateManifest = tpl.manifest ? parseStoredManifest(tpl.manifest) : null;
      if (!templateManifest) {
        ev.errors.push(`Manifest der Vorlage "${ev.templateId}" ist nicht lesbar`);
      } else {
        ev.templateVersion = tpl.version;
      }
    }
  }
  let effectiveTemplate = templateManifest;
  if (templateManifest) {
    const selection = selectFunctions(
      templateManifest,
      mapFunctionSelection(body.functions, templateManifest, ev.slug)
    );
    if (!selection.ok) ev.errors.push(...selection.errors);
    else effectiveTemplate = selection.manifest;
  }
  if (effectiveTemplate) {
    const rulesRes = validateCapabilityRules(effectiveTemplate.rules, body.rules, effectiveTemplate.ruleDefaults);
    if (!rulesRes.ok) ev.errors.push(...rulesRes.errors);
    else ev.rules = rulesRes.rules;
  }
  let values: Record<string, string> | null = null;
  if (effectiveTemplate && paramsRes.ok) {
    const templateParams = existingParams(ev.templateId, effectiveTemplate);
    const merged: Record<string, string> = {};
    for (const p of effectiveTemplate.params ?? []) {
      const provided = paramsRes.value[p.key];
      if (isCapabilityOnlyParam(p)) {
        if (provided !== undefined && (provided.trim() !== '' || isClearableCapabilityParam(p))) {
          merged[p.key] = provided;
        }
        continue;
      }
      const inherited = templateParams[p.key];
      if (provided !== undefined && provided.trim() !== '') merged[p.key] = provided;
      else if (inherited !== undefined && inherited !== '') merged[p.key] = inherited;
    }
    try {
      values = paramValues(effectiveTemplate, merged);
    } catch (e) {
      if (e instanceof ParamValueError) ev.paramError = e;
      ev.errors.push(errMsg(e));
    }
  }
  if (effectiveTemplate && values && ev.rules && ev.slug && ev.id && ev.title) {
    const lanRes = applyLanTargets(
      { ...stripExamples(effectiveTemplate), id: ev.id, name: ev.title },
      body.allowPrivate
    );
    if (!lanRes.ok) ev.errors.push(...lanRes.errors);
    const snapshot: PackageManifest = lanRes.ok
      ? lanRes.manifest
      : { ...stripExamples(effectiveTemplate), id: ev.id, name: ev.title };
    const withCap: PackageManifest = { ...substituteTemplateCap(snapshot, ev.slug), id: ev.id, name: ev.title };
    let applied: PackageManifest | null = null;
    try {
      // mode_from_rules-Aktionen vor Vorschau/Namens-/Kollisionspruefung
      // aufloesen (Modus, confirm, getrennte Trigger).
      const resolved = resolveRuleActions(substituteManifest(withCap, values), ev.rules);
      const valid = validateManifest(resolved);
      if (!valid.ok) ev.errors.push(...valid.errors);
      else applied = valid.manifest;
    } catch (e) {
      ev.errors.push(errMsg(e));
    }
    if (applied) {
      ev.snapshot = snapshot;
      ev.withCap = withCap;
      ev.values = values;
      ev.applied = applied;
      ev.dangerous = manifestDangerous(applied);
      const check = checkCapabilityNames(
        capabilityNameCandidates(ev.title, applied, ev.id),
        existingNameCandidates()
      );
      ev.exact = check.exact;
      ev.similar = check.similar;
      const idTaken =
        getInstalledPackage(ev.id) !== undefined ||
        getDb().prepare('SELECT 1 FROM package_items WHERE package_id = ?').get(ev.id) !== undefined;
      if (idTaken) ev.conflicts.push(`ID "${ev.id}" ist bereits vergeben`);
      for (const collision of localCollisions(applied, { capability: true })) {
        ev.conflicts.push(`Kollision mit bestehendem Eintrag: ${collision}`);
      }
      for (const match of ev.exact) ev.conflicts.push(describeMatch(match));
    }
  }
  return ev;
}

// Pflicht-Argumente einer Funktions-Parameterdefinition (Objekt oder JSON).
function requiredArgsOf(parameters: unknown): string[] {
  if (typeof parameters === 'string') {
    try {
      return requiredArgsOf(JSON.parse(parameters));
    } catch {
      return ['(ungueltig)'];
    }
  }
  if (parameters && typeof parameters === 'object' && !Array.isArray(parameters)) {
    const req = (parameters as Record<string, unknown>).required;
    if (Array.isArray(req) && req.length > 0) return req.map((v) => String(v));
  }
  return [];
}

// Testbar fuer den Vorschau-Testlauf: read-only, ausschliesslich HTTP (kein
// Shell/MCP/fn/Index), GET-faehig und ohne Pflicht-Argumente.
function isTestableFunction(f: PackageFunction): boolean {
  if (f.sideEffect !== 'read' || typeof f.template !== 'string') return false;
  if (requiredArgsOf(f.parameters).length > 0) return false;
  const src = f.template.replace(/\{#[\s\S]*?#\}/g, '');
  if (
    /\bshell\s*\(/.test(src) ||
    /\bmcp\.call\s*\(/.test(src) ||
    /(?<![\w.])fn\s*\(/.test(src) ||
    /(?<![\w.])index\s*\./.test(src)
  ) {
    return false;
  }
  const lit = extractLiterals(f.template);
  if (
    lit.calls.length ||
    lit.mcpCallDyn.length ||
    lit.shells.length ||
    lit.fns.length ||
    lit.usesIndex
  ) {
    return false;
  }
  if (!/\bhttp\s*\(/.test(src) && !/\bhttp\.request\s*\(/.test(src)) return false;
  if (/\bmethod\s*:\s*['"](?:POST|PUT|DELETE|PATCH|HEAD|OPTIONS)['"]/i.test(src)) return false;
  for (const req of lit.httpRequests) {
    if (!/\bmethod\b/.test(req.expr)) continue;
    const m = /\bmethod\s*:\s*(['"])([A-Za-z]+)\1/.exec(req.expr);
    if (!m || (m[2] ?? '').toUpperCase() !== 'GET') return false;
  }
  return true;
}

function testableFunctionsOf(
  applied: PackageManifest | null
): { name: string; title: string; description?: string }[] {
  const out: { name: string; title: string; description?: string }[] = [];
  for (const f of applied?.functions ?? []) {
    if (!isTestableFunction(f)) continue;
    const description = typeof f.description === 'string' ? f.description.trim() : '';
    out.push({
      name: f.name,
      title: description || f.name,
      ...(description ? { description } : {}),
    });
  }
  return out;
}

function previewPayload(ev: CreateEvaluation) {
  const errors = [...ev.errors, ...ev.conflicts];
  return {
    ok: errors.length === 0,
    errors,
    validationErrors: ev.errors,
    collisions: ev.conflicts,
    title: ev.title || null,
    slug: ev.slug || null,
    id: ev.id || null,
    templateId: ev.templateId || null,
    templateVersion: ev.templateVersion,
    rules: ev.rules,
    functions: ev.applied?.functions?.map((f) => f.name) ?? [],
    testableFunctions: testableFunctionsOf(ev.applied),
    actions:
      ev.applied?.actions?.map((a) => ({
        name: a.name,
        mode: a.mode,
        trigger_phrases: a.trigger_phrases ?? [],
        ...(a.system_prompt ? { system_prompt: a.system_prompt } : {}),
      })) ?? [],
    httpConnections: ev.applied?.httpConnections?.map((c) => c.name) ?? [],
    indexes: ev.applied?.indexes?.map((ix) => ix.key || '(Standard)') ?? [],
    allowTools: ev.applied?.allowTools ?? [],
    items: ev.applied ? manifestItems(ev.applied) : [],
    exact: ev.exact,
    similar: ev.similar,
    confirmRequired: ev.similar.length > 0,
    dangerous: ev.dangerous.dangerous,
    dangerousItems: ev.dangerous.items,
    infoItems: ev.dangerous.info,
    commands: ev.applied ? shellCommandsOf(ev.applied) : [],
    connections: connectionView(ev.applied),
  };
}

// Strukturierte Antwort bei fehlender Gefahren-Bestaetigung (HTTP 400,
// code dangerous_ack). Enthaelt den vollstaendigen Befehl, die Verbindungen
// und bei Aenderungen alt -> neu, damit die UI die Warnung anzeigen kann.
function dangerAckPayload(
  error: string,
  applied: PackageManifest,
  opts: { changes?: ShellCommandChange[]; urlChanges?: ConnectionUrlChange[] } = {}
): Record<string, unknown> {
  const danger = manifestDangerous(applied);
  return {
    error,
    code: 'dangerous_ack',
    dangerous: true,
    dangerousItems: danger.items,
    infoItems: danger.info,
    commands: shellCommandsOf(applied),
    connections: connectionView(applied),
    ...(opts.changes ? { changes: opts.changes } : {}),
    ...(opts.urlChanges ? { urlChanges: opts.urlChanges } : {}),
  };
}

const HYBRID_TEST_QUESTION_MAX = 500;

interface HybridTestResult {
  attempted: boolean;
  ok: boolean;
  answer: string;
  fallback: boolean;
  testQuestion: string;
  durationMs: number;
  error?: string;
}

// Einmalige Hybrid-Formulierung des Testlaufs: gleicher Prompt-/Nachrichten-
// Aufbau und E7-Fallback wie in der Engine, ohne Werkzeuge und ohne zweiten
// Shell-Lauf. Usage-Eintrag ohne Inhalte (nur llm.usage-Events) fuer die
// Nutzungsstatistik; bei Fallback/Fehler kein LLM-Usage-Event.
async function formulateHybridTestAnswer(
  systemPrompt: string,
  output: string,
  testQuestion: string,
  language: Language
): Promise<{ hybrid: HybridTestResult; promptTokens?: number; completionTokens?: number }> {
  const started = Date.now();
  const trace: TraceEvent[] = [];
  const messages: ChatMessage[] = [
    { role: 'system', content: resolveHybridPrompt(systemPrompt, language) },
    { role: 'user', content: hybridUserMessage(output, testQuestion, language) },
  ];
  try {
    const result = await chatCompletion(messages);
    traceUsage(trace, config.llm.model, result);
    const parsed = parseAgentAnswer(result.message.content ?? '', trace, language);
    const usage = sumUsageFromTrace(trace);
    const durationMs = Date.now() - started;
    const usageEvents = trace.filter((e) => e.step === 'llm.usage');
    if (usageEvents.length > 0) {
      addLog({
        sessionId: '',
        query: '',
        route: 'capability-test',
        response: '',
        durationMs,
        trace: usageEvents,
        ...(usage.promptTokens !== undefined ? { promptTokens: usage.promptTokens } : {}),
        ...(usage.completionTokens !== undefined ? { completionTokens: usage.completionTokens } : {}),
        ...(usage.model !== undefined ? { model: usage.model } : {}),
      });
    }
    return {
      hybrid: {
        attempted: true,
        ok: true,
        answer: parsed.speech ?? '',
        fallback: false,
        testQuestion,
        durationMs,
      },
      ...(usage.promptTokens !== undefined ? { promptTokens: usage.promptTokens } : {}),
      ...(usage.completionTokens !== undefined ? { completionTokens: usage.completionTokens } : {}),
    };
  } catch {
    const durationMs = Date.now() - started;
    if (canFallbackToRawHybrid(output)) {
      return {
        hybrid: {
          attempted: true,
          ok: true,
          answer: output,
          fallback: true,
          testQuestion,
          durationMs,
        },
      };
    }
    return {
      hybrid: {
        attempted: true,
        ok: false,
        answer: '',
        fallback: false,
        testQuestion,
        durationMs,
        error: 'LLM-Formulierung fehlgeschlagen',
      },
    };
  }
}

// Vorschau: alles berechnen, nichts schreiben.
capabilitiesRoutes.post('/admin/api/capabilities/preview', requireAdminAuth, (req, res) => {
  try {
    const ev = evaluateCreate(req.body);
    if (ev.paramError) return res.status(400).json(invalidParamPayload(ev.paramError));
    res.json(previewPayload(ev));
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

// Testlauf: fuehrt den Server-Eintrag eines Vorschau-Befehls direkt aus
// (runShell, kein renderActionTemplate, kein MCP-Kontext) und schreibt nichts.
capabilitiesRoutes.post('/admin/api/capabilities/preview/run', requireAdminAuth, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : null;
    const ev = evaluateCreate(req.body);
    if (ev.paramError) return res.status(400).json(invalidParamPayload(ev.paramError));
    if (ev.errors.length || !ev.applied) {
      return res.status(400).json({ error: ev.errors.join('; ') || 'Vorschau ungueltig', errors: ev.errors });
    }
    if (body?.dangerousAck !== true) {
      return res.status(400).json(dangerAckPayload('Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)', ev.applied));
    }
    const run = body.run && typeof body.run === 'object' && !Array.isArray(body.run) ? (body.run as Record<string, unknown>) : null;
    const runName = typeof run?.name === 'string' ? run.name : '';
    const runCommand = typeof run?.command === 'string' ? run.command : '';
    const match = shellCommandsOf(ev.applied).find((c) => c.name === runName && c.command === runCommand);
    if (!match) return res.status(409).json({ error: 'Befehl nicht in der aktuellen Vorschau gefunden - Vorschau bitte erneut ausfuehren', code: 'preview_stale' });

    const rawFormulate = body?.formulateHybrid;
    if (rawFormulate !== undefined && typeof rawFormulate !== 'boolean') {
      return res.status(400).json({ error: 'formulateHybrid muss ein Boolescher Wert sein' });
    }
    const wantHybrid = rawFormulate === true;
    const rawQuestion = body?.testQuestion;
    if (rawQuestion !== undefined && rawQuestion !== null && typeof rawQuestion !== 'string') {
      return res.status(400).json({ error: 'testQuestion muss ein String sein' });
    }
    let testQuestion = typeof rawQuestion === 'string' ? rawQuestion.trim() : '';
    if (testQuestion.length > HYBRID_TEST_QUESTION_MAX) {
      return res.status(400).json({ error: `testQuestion darf hoechstens ${HYBRID_TEST_QUESTION_MAX} Zeichen lang sein` });
    }
    let hybridSystemPrompt = '';
    if (wantHybrid) {
      const action = (ev.applied.actions ?? []).find(
        (a) => a.enabled !== false && (a.function_ref === match.name || a.name === match.name)
      );
      if (!action || action.mode !== 'hybrid' || typeof action.system_prompt !== 'string' || !action.system_prompt.trim()) {
        return res.status(422).json({
          error: 'Hybrid-Formulierung ist fuer diesen Befehl nicht verfuegbar',
          code: 'hybrid_unavailable',
        });
      }
      if (!testQuestion) testQuestion = (action.trigger_phrases?.[0] ?? '').trim();
      hybridSystemPrompt = action.system_prompt;
    }

    const language = getAssistantLanguage();
    const trace: TraceEvent[] = [];
    const started = Date.now();
    const output = await runShell(match.command, trace);
    const durationMs = Date.now() - started;
    const ok = output !== null;
    let error = '';
    if (!ok) {
      const detail = trace.find((e) => e.step === 'template.shell.error')?.detail;
      error = shellErrorText(detail);
    }
    let hybrid: HybridTestResult | undefined;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    if (wantHybrid) {
      if (!ok || output === null || output.trim() === '') {
        hybrid = {
          attempted: false,
          ok: false,
          answer: '',
          fallback: false,
          testQuestion,
          durationMs: 0,
          error: ok ? 'Ausgabe leer - keine Hybrid-Formulierung' : 'Befehl fehlgeschlagen - keine Hybrid-Formulierung',
        };
      } else {
        const formulated = await formulateHybridTestAnswer(hybridSystemPrompt, output, testQuestion, language);
        hybrid = formulated.hybrid;
        promptTokens = formulated.promptTokens;
        completionTokens = formulated.completionTokens;
      }
    }
    // Logzeile ohne Befehl, Ausgabe, Testfrage, Antwort oder Prompt-Inhalte.
    log.info('Capability-Testlauf', {
      templateId: ev.templateId,
      functionName: match.name,
      ok,
      durationMs,
      ...(hybrid
        ? {
            hybrid: {
              attempted: hybrid.attempted,
              ok: hybrid.ok,
              fallback: hybrid.fallback,
              durationMs: hybrid.durationMs,
              ...(promptTokens !== undefined ? { promptTokens } : {}),
              ...(completionTokens !== undefined ? { completionTokens } : {}),
            },
          }
        : {}),
    });
    res.json({
      name: match.name,
      command: match.command,
      ok,
      output: output ?? '',
      error,
      durationMs,
      ...(hybrid ? { hybrid } : {}),
    });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

const PREVIEW_TEST_RATE_WINDOW_MS = 60_000;
const PREVIEW_TEST_RATE_MAX = 20;
const PREVIEW_TEST_TIMEOUT_MS = 5000;
const PREVIEW_TEST_ARGS_MAX = 2048;
const PREVIEW_TEST_OUTPUT_MAX = 4000;

function parseTestArgs(
  raw: unknown
): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'args muss ein Objekt sein' };
  }
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'string') return { ok: false, error: `args.${key} muss ein String sein` };
    out[key] = value;
  }
  if (Buffer.byteLength(JSON.stringify(out), 'utf8') > PREVIEW_TEST_ARGS_MAX) {
    return { ok: false, error: `args darf hoechstens ${PREVIEW_TEST_ARGS_MAX} Bytes lang sein` };
  }
  return { ok: true, value: out };
}

// Ephemere Verbindungen aus dem bereits substituierten Vorschau-Manifest:
// keine DB-Zeile, Header inkl. Secret bleiben nur im Request.
function ephemeralConnections(applied: PackageManifest): Map<string, HttpConnectionRow> {
  const out = new Map<string, HttpConnectionRow>();
  let nextId = -1;
  for (const c of applied.httpConnections ?? []) {
    let baseUrl: string;
    try {
      baseUrl = normalizeBaseUrl(c.baseUrl);
    } catch {
      continue;
    }
    out.set(c.name, {
      id: nextId--,
      name: c.name,
      base_url: baseUrl,
      headers: c.headers ? JSON.stringify(c.headers) : null,
      allow_private: c.allowPrivate === true ? 1 : 0,
      timeout_ms: c.timeoutMs ?? null,
      description: c.description ?? null,
      enabled: c.enabled === false ? 0 : 1,
    });
  }
  return out;
}

function previewTestErrorText(code: string, language: Language, status?: number): string {
  const messages: Record<string, { de: string; en: string }> = {
    lan_or_ssrf_blocked: {
      de: 'Ziel blockiert: LAN-Haken und URL-Ziel pruefen (privates Netz ohne Freigabe oder Redirect).',
      en: 'Target blocked: check LAN checkbox and URL target (private network without approval or redirect).',
    },
    auth_failed: {
      de: 'Anmeldung fehlgeschlagen: API-Key oder Rechte pruefen.',
      en: 'Authentication failed: check API key or permissions.',
    },
    not_found: {
      de: 'Ziel nicht gefunden: URL oder Pfad pruefen.',
      en: 'Target not found: check URL or path.',
    },
    http_status: {
      de: `Server antwortet mit HTTP-Status ${status ?? ''}.`,
      en: `Server responded with HTTP status ${status ?? ''}.`,
    },
    timeout: {
      de: 'Zeitlimit ueberschritten.',
      en: 'Request timed out.',
    },
    dns_failed: {
      de: 'Hostname nicht aufloesbar (DNS).',
      en: 'Host could not be resolved (DNS).',
    },
    unreachable: {
      de: 'Verbindung fehlgeschlagen (Netzwerkfehler).',
      en: 'Connection failed (network error).',
    },
    connection_not_bound: {
      de: 'HTTP-Verbindung ist nicht gebunden.',
      en: 'HTTP connection is not bound.',
    },
    method_not_allowed: {
      de: 'Nur GET-Anfragen sind im Testlauf erlaubt.',
      en: 'Only GET requests are allowed in the test run.',
    },
    render_failed: {
      de: 'Testlauf fehlgeschlagen.',
      en: 'Test run failed.',
    },
  };
  const entry = messages[code];
  if (!entry) return language === 'en' ? 'Test run failed.' : 'Testlauf fehlgeschlagen.';
  return language === 'en' ? entry.en : entry.de;
}

function diagnosePreviewTrace(
  trace: TraceEvent[],
  language: Language
): { code: string; message: string } | null {
  const make = (code: string, status?: number) => ({
    code,
    message: previewTestErrorText(code, language, status),
  });
  if (trace.some((e) => e.step === 'template.http.method_blocked')) {
    return make('method_not_allowed');
  }
  if (trace.some((e) => e.step === 'template.http.connection.not_bound')) {
    return make('connection_not_bound');
  }
  const blocked = trace.find((e) => e.step === 'template.http.blocked');
  if (blocked) {
    const detail = blocked.detail as { reason?: unknown } | undefined;
    const reason = typeof detail?.reason === 'string' ? detail.reason : '';
    if (/DNS nicht aufloesbar/i.test(reason)) return make('dns_failed');
    return make('lan_or_ssrf_blocked');
  }
  const connErr = trace.find((e) => e.step === 'template.http.connection.error');
  if (connErr) {
    const detail = connErr.detail as { error?: unknown } | undefined;
    const text = typeof detail?.error === 'string' ? detail.error : '';
    if (/LAN-Freigabe/.test(text)) return make('lan_or_ssrf_blocked');
    return make('connection_not_bound');
  }
  for (const e of trace) {
    if (e.step !== 'template.http.error') continue;
    const detail = (e.detail ?? {}) as { status?: unknown; error?: unknown };
    if (typeof detail.status === 'number' && detail.status >= 400) {
      if (detail.status === 401 || detail.status === 403) return make('auth_failed');
      if (detail.status === 404) return make('not_found');
      return make('http_status', detail.status);
    }
    const text = typeof detail.error === 'string' ? detail.error : '';
    if (/abort|timeout|timed out/i.test(text)) return make('timeout');
    if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|dns/i.test(text)) return make('dns_failed');
    return make('unreachable');
  }
  return null;
}

// Live-Test einer Funktion aus der Vorschau (Erstellen/Bearbeiten): nutzt das
// bereits substituierte Template/Verbindungen, schreibt nichts in die DB und
// liefert nie den rohen Trace oder Secrets zurueck.
capabilitiesRoutes.post('/admin/api/capabilities/preview/function', requireAdminAuth, async (req, res) => {
  try {
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;
    const ev = evaluateCreate(req.body);
    if (ev.paramError) return res.status(400).json(invalidParamPayload(ev.paramError));
    if (ev.errors.length || !ev.applied) {
      return res
        .status(400)
        .json({ error: ev.errors.join('; ') || 'Vorschau ungueltig', code: 'preview_invalid', errors: ev.errors });
    }
    const rawLanguage = body?.language;
    if (rawLanguage !== undefined && rawLanguage !== 'de' && rawLanguage !== 'en') {
      return res.status(400).json({ error: 'language muss de oder en sein', code: 'invalid_language' });
    }
    const language: Language =
      rawLanguage === 'en' ? 'en' : rawLanguage === 'de' ? 'de' : getAssistantLanguage();
    const lanRequested = Array.isArray(body?.allowPrivate) && body.allowPrivate.length > 0;
    if ((ev.dangerous.dangerous || lanRequested) && body?.dangerousAck !== true) {
      return res
        .status(400)
        .json(dangerAckPayload('Testlauf: Bestaetigung erforderlich (dangerous_ack)', ev.applied));
    }
    const argsRes = parseTestArgs(body?.args);
    if (!argsRes.ok) return res.status(400).json({ error: argsRes.error, code: 'invalid_test_args' });
    const rawFunctionName = body?.functionName;
    if (rawFunctionName !== undefined && typeof rawFunctionName !== 'string') {
      return res.status(400).json({ error: 'functionName muss ein String sein' });
    }
    const requestedName = typeof rawFunctionName === 'string' ? rawFunctionName.trim() : '';
    const functions = ev.applied.functions ?? [];
    const testable = testableFunctionsOf(ev.applied);
    let fn: PackageFunction | undefined;
    if (requestedName) {
      fn = functions.find((f) => f.name === requestedName);
      if (!fn) {
        return res
          .status(404)
          .json({ error: `Funktion "${requestedName}" ist in der Vorschau nicht vorhanden`, code: 'function_not_found' });
      }
      if (!testable.some((t) => t.name === fn!.name)) {
        return res.status(422).json({
          error: `Funktion "${requestedName}" ist nicht testbar (nur read-only GET-Funktionen ohne Pflicht-Argumente)`,
          code: 'function_not_testable',
        });
      }
    } else {
      const first = testable[0];
      fn = first ? functions.find((f) => f.name === first.name) : undefined;
      if (!fn) {
        return res
          .status(422)
          .json({ error: 'Keine testbare Funktion in der Vorschau vorhanden', code: 'function_not_testable' });
      }
    }
    if (!checkRateLimit('capability-preview-function', Date.now(), PREVIEW_TEST_RATE_WINDOW_MS, PREVIEW_TEST_RATE_MAX)) {
      return res.status(429).json({ error: 'Zu viele Testlaeufe, spaeter erneut', code: 'preview_test_rate_limited' });
    }
    const connections = ephemeralConnections(ev.applied);
    const trace: TraceEvent[] = [];
    const started = Date.now();
    let speech = '';
    let renderError = false;
    try {
      const rendered = await renderActionTemplate(fn.template, { servers: [] }, trace, argsRes.value, language, {
        connections,
        getOnly: true,
        maxTimeoutMs: PREVIEW_TEST_TIMEOUT_MS,
      });
      speech = rendered.speech ?? '';
    } catch {
      renderError = true;
    }
    const durationMs = Date.now() - started;
    const error = renderError
      ? { code: 'render_failed', message: previewTestErrorText('render_failed', language) }
      : diagnosePreviewTrace(trace, language);
    const ok = error === null;
    const output = ok ? speech.slice(0, PREVIEW_TEST_OUTPUT_MAX) : '';
    log.info('Capability-Funktionstest', {
      templateId: ev.templateId,
      functionName: fn.name,
      ok,
      ...(error ? { code: error.code } : {}),
      durationMs,
    });
    res.json({
      ok,
      functionName: fn.name,
      output,
      durationMs,
      ...(error ? { error } : {}),
    });
  } catch (e) {
    res.status(400).json({ error: errMsg(e), code: 'preview_invalid' });
  }
});

// KI-Ausfuellhilfe: nur Vorschlag, keine DB-Aenderung und keine Ausfuehrung.
// Logzeile ohne Wunsch, Befehl oder Modellantwort.
capabilitiesRoutes.post('/admin/api/capabilities/assist', requireAdminAuth, async (req, res) => {
  const started = Date.now();
  let templateId = '';
  let code = 'ok';
  let calls = 0;
  let reason = '';
  try {
    const uiLanguage = getUiLanguage();
    const parsed = parseAssistRequest(req.body, uiLanguage);
    if (!parsed.ok) {
      code = 'assist_bad_request';
      res.status(400).json({ error: parsed.error, code });
      return;
    }
    templateId = parsed.value.templateId;
    const spec = getCapabilityAssistSpec(templateId, uiLanguage);
    if (!spec) {
      code = 'assist_unsupported_template';
      res.status(422).json({ error: `Vorlage "${templateId}" wird nicht unterstuetzt`, code });
      return;
    }
    const template = getInstalledPackage(templateId);
    if (!template || template.kind !== 'template') {
      code = 'assist_unsupported_template';
      res.status(422).json({ error: `Vorlage "${templateId}" ist nicht installiert`, code });
      return;
    }
    const gate = llmCheckStatus();
    if (gate.status !== 'passed') {
      code = 'llm_check_required';
      res.status(422).json({
        error: 'KI-Test nicht bestanden; bitte zuerst den KI-Test in den Einstellungen ausfuehren',
        code,
        status: gate.status,
      });
      return;
    }
    const outcome = await runCapabilityAssist(parsed.value, spec);
    calls = outcome.calls;
    if (!outcome.ok) {
      code = outcome.code;
      reason = outcome.reason ?? '';
      res.status(502).json({ error: outcome.error, code });
      return;
    }
    res.json(outcome.body);
  } finally {
    log.info('Capability-Assist', {
      templateId,
      durationMs: Date.now() - started,
      code,
      calls,
      ...(reason ? { reason } : {}),
    });
  }
});

// Anlegen aus einer installierten Vorlage.
capabilitiesRoutes.post('/admin/api/capabilities', requireAdminAuth, (req, res) => {
  try {
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {};
    const ev = evaluateCreate(req.body);
    if (ev.paramError) return res.status(400).json(invalidParamPayload(ev.paramError));
    if (ev.errors.length) {
      return res.status(400).json({ error: ev.errors.join('; '), errors: ev.errors, similar: ev.similar });
    }
    if (ev.conflicts.length) {
      return res.status(409).json({
        error: ev.conflicts.join('; '),
        code: 'name_conflict_exact',
        collisions: ev.conflicts,
        exact: ev.exact,
        similar: ev.similar,
      });
    }
    if (ev.similar.length && body.confirmSimilar !== true) {
      return res.status(409).json({
        error: 'Aehnliche Eintraege vorhanden - Bestaetigung erforderlich (confirmSimilar)',
        code: 'name_conflict_similar',
        needsConfirmation: true,
        similar: ev.similar,
      });
    }
    let report;
    try {
      report = installPackage(ev.withCap!, {
        source: 'capability',
        registryUrl: null,
        values: ev.values,
        dangerousAck: body.dangerousAck === true,
        capability: {
          templateId: ev.templateId,
          title: ev.title,
          rules: ev.rules!,
          snapshot: ev.snapshot!,
        },
        strict: true,
      });
    } catch (e) {
      if (e instanceof DangerAckRequiredError) {
        return res.status(400).json(
          dangerAckPayload(
            'Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)',
            ev.applied!
          )
        );
      }
      throw e;
    }
    invalidateMcpCache();
    invalidateIndex();
    const row = getInstalledPackage(ev.id);
    res.json({
      id: ev.id,
      slug: ev.slug,
      title: ev.title,
      template_id: ev.templateId,
      kind: 'capability',
      enabled: row?.enabled !== 0,
      rules: ev.rules,
      manifestHash: row?.manifest_hash ?? null,
      report,
      similar: ev.similar,
    });
  } catch (e) {
    if (e instanceof PackageConflictError) return res.status(409).json({ error: errMsg(e) });
    res.status(400).json({ error: errMsg(e) });
  }
});

// Faehigkeiten + Vorlagen-Zustand auflisten.
capabilitiesRoutes.get('/admin/api/capabilities', requireAdminAuth, (_req, res) => {
  try {
    res.json({ capabilities: listCapabilities() });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

function titleCheck(id: string, title: string) {
  return checkCapabilityNames([{ kind: 'capability', value: title, id }], existingNameCandidates(id));
}

function nameMatchKey(m: NameMatch): string {
  return [
    m.kind,
    normalize(m.value),
    m.owner ?? '',
    m.existingKind,
    normalize(m.existingValue),
    m.existingOwner ?? '',
  ].join('\u0000');
}

function paramValuesDiffer(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? '') !== (b[key] ?? '')) return true;
  }
  return false;
}

// Zeilen-/Art-Pruefung ohne Manifest (fuer DELETE, ACK und PATCH-Einstieg).
function loadCapabilityRow(rawId: unknown):
  | { ok: true; id: string; pkg: InstalledPackageRow }
  | { ok: false; status: number; error: string } {
  const id = String(rawId ?? '');
  const pkg = getInstalledPackage(id);
  if (!pkg) return { ok: false, status: 404, error: `Faehigkeit "${id}" ist nicht installiert` };
  if (pkg.kind !== 'capability') {
    return { ok: false, status: 409, error: `"${id}" ist keine Faehigkeit (kind=${pkg.kind})` };
  }
  return { ok: true, id, pkg };
}

function emptyReport(): PackageReport {
  return {
    created: [],
    updated: [],
    unchanged: [],
    conflicts: [],
    kept: [],
    removed: [],
    keptLocal: [],
    keptShared: [],
    restored: [],
    dangerous: false,
    dangerousItems: [],
    infoItems: [],
    restartRequired: false,
    npmServers: [],
  };
}

// PATCH fuer Alt-Faehigkeiten ohne lesbares Manifest: nur Titel und Regeln
// innerhalb des sicheren Regelrahmens; nichts Ausfuehrbares wird geschrieben.
function patchLegacyCapability(
  res: Response,
  id: string,
  pkg: InstalledPackageRow,
  rawBody: unknown
): void {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;
  if (!body) {
    res.status(400).json({ error: 'Body muss ein JSON-Objekt sein' });
    return;
  }
  if (
    body.expectedManifestHash !== undefined &&
    body.expectedManifestHash !== null &&
    String(body.expectedManifestHash) !== (pkg.manifest_hash ?? '')
  ) {
    res.status(409).json({
      error: `Manifest-Hash weicht ab (erwartet ${String(body.expectedManifestHash)}, aktuell ${pkg.manifest_hash ?? ''})`,
    });
    return;
  }
  const paramsRes = parseParamInput(body.params);
  if (!paramsRes.ok) {
    res.status(400).json({ error: paramsRes.error });
    return;
  }
  if (Object.keys(paramsRes.value).length > 0) {
    res.status(400).json({
      error: 'Parameter koennen bei einer Faehigkeit ohne gespeichertes Manifest nicht geaendert werden',
    });
    return;
  }
  if (body.allowPrivate !== undefined && (!Array.isArray(body.allowPrivate) || body.allowPrivate.length > 0)) {
    res.status(400).json({
      error: 'LAN-Freigaben koennen bei einer Faehigkeit ohne gespeichertes Manifest nicht geaendert werden',
    });
    return;
  }
  const decisionsRes = parseDecisions(body.decisions);
  if (!decisionsRes.ok) {
    res.status(400).json({ error: decisionsRes.error });
    return;
  }
  if (decisionsRes.value && Object.keys(decisionsRes.value).length > 0) {
    res.status(400).json({
      error: 'Entscheidungen sind bei einer Faehigkeit ohne gespeichertes Manifest nicht erlaubt',
    });
    return;
  }
  const oldTitle = pkg.title ?? id;
  let title = oldTitle;
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) {
      res.status(400).json({ error: 'title darf nicht leer sein' });
      return;
    }
    title = body.title.trim();
  }
  const slug = id.startsWith('cap_') ? id.slice('cap_'.length) : id;
  let rules = parseCapabilityRules(pkg.rules);
  let rulesToWrite: PackageRules | undefined;
  if (body.rules !== undefined) {
    const rulesRes = validateCapabilityRules(undefined, body.rules);
    if (!rulesRes.ok) {
      res.status(400).json({ error: rulesRes.errors.join('; '), errors: rulesRes.errors });
      return;
    }
    rules = rulesRes.rules;
    rulesToWrite = rulesRes.rules;
  } else if (!rules) {
    const fallback = validateCapabilityRules(undefined, undefined);
    if (!fallback.ok) {
      res.status(400).json({ error: fallback.errors.join('; '), errors: fallback.errors });
      return;
    }
    rules = fallback.rules;
  }
  if (title !== oldTitle) {
    const check = titleCheck(id, title);
    if (check.exact.length) {
      res.status(409).json({
        error: check.exact.map(describeMatch).join('; '),
        exact: check.exact,
        similar: check.similar,
      });
      return;
    }
    if (check.similar.length && body.confirmSimilar !== true) {
      res.status(409).json({
        error: 'Aehnliche Eintraege vorhanden - Bestaetigung erforderlich (confirmSimilar)',
        needsConfirmation: true,
        similar: check.similar,
      });
      return;
    }
  }
  updateCapabilityTitleRules(id, {
    ...(title !== oldTitle ? { title } : {}),
    ...(rulesToWrite !== undefined ? { rules: rulesToWrite } : {}),
  });
  setPackageAttention(id, false);
  invalidateMcpCache();
  invalidateIndex();
  const row = getInstalledPackage(id);
  res.json({
    id,
    slug,
    title,
    template_id: pkg.template_id,
    kind: 'capability',
    enabled: row?.enabled !== 0,
    attention: 0,
    rules,
    manifestHash: row?.manifest_hash ?? null,
    report: emptyReport(),
    restartRequired: false,
    restartHint: null,
  });
}

// Bearbeiten: Parameter, Titel (Slug/ID bleibt) und Regeln. Nutzt immer den
// gespeicherten Snapshot, nie die aktuelle Vorlage.
capabilitiesRoutes.patch('/admin/api/capabilities/:id', requireAdminAuth, (req, res) => {
  try {
    const loaded = loadCapabilityRow(req.params.id);
    if (!loaded.ok) return res.status(loaded.status).json({ error: loaded.error });
    const { id, pkg } = loaded;
    const snapshot = pkg.manifest ? parseStoredManifest(pkg.manifest) : null;
    if (!snapshot) {
      patchLegacyCapability(res, id, pkg, req.body);
      return;
    }
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;
    if (!body) return res.status(400).json({ error: 'Body muss ein JSON-Objekt sein' });
    if (
      body.expectedManifestHash !== undefined &&
      body.expectedManifestHash !== null &&
      String(body.expectedManifestHash) !== (pkg.manifest_hash ?? '')
    ) {
      return res.status(409).json({
        error: `Manifest-Hash weicht ab (erwartet ${String(body.expectedManifestHash)}, aktuell ${pkg.manifest_hash ?? ''})`,
      });
    }
    const oldTitle = pkg.title ?? snapshot.name ?? id;
    let title = oldTitle;
    if (body.title !== undefined) {
      if (typeof body.title !== 'string' || !body.title.trim()) {
        return res.status(400).json({ error: 'title darf nicht leer sein' });
      }
      title = body.title.trim();
    }
    const slug = id.startsWith('cap_') ? id.slice('cap_'.length) : id;
    const storedRules = parseCapabilityRules(pkg.rules);
    let rules = storedRules;
    if (body.rules !== undefined) {
      const rulesRes = validateCapabilityRules(snapshot.rules, body.rules, snapshot.ruleDefaults);
      if (!rulesRes.ok) return res.status(400).json({ error: rulesRes.errors.join('; '), errors: rulesRes.errors });
      rules = rulesRes.rules;
    } else if (!rules) {
      const fallback = validateCapabilityRules(snapshot.rules, undefined, snapshot.ruleDefaults);
      if (!fallback.ok) return res.status(400).json({ error: fallback.errors.join('; '), errors: fallback.errors });
      rules = fallback.rules;
    }
    const paramsRes = parseParamInput(body.params);
    if (!paramsRes.ok) return res.status(400).json({ error: paramsRes.error });
    const decisionsRes = parseDecisions(body.decisions);
    if (!decisionsRes.ok) return res.status(400).json({ error: decisionsRes.error });

    const snapshotWithCap = substituteTemplateCap(snapshot, slug);
    const currentParams = existingParams(id, snapshotWithCap);
    const merged: Record<string, string> = {};
    for (const p of snapshot.params ?? []) {
      const provided = paramsRes.value[p.key];
      const inherited = currentParams[p.key];
      if (isCapabilityOnlyParam(p)) {
        if (provided !== undefined && (provided.trim() !== '' || isClearableCapabilityParam(p))) {
          merged[p.key] = provided;
        } else if (
          Object.prototype.hasOwnProperty.call(currentParams, p.key) &&
          inherited !== undefined &&
          (inherited !== '' || isClearableCapabilityParam(p))
        ) {
          merged[p.key] = inherited;
        }
        continue;
      }
      if (provided !== undefined && provided.trim() !== '') merged[p.key] = provided;
      else if (inherited !== undefined && inherited !== '') merged[p.key] = inherited;
    }
    // Grossvater: Zahlen-/Bereichspruefung nur fuer fehlende oder geaenderte
    // Werte; unveraenderte Altwerte (z. B. forecast_days "9") bleiben so
    // bearbeitbar, solange sie nicht geaendert werden.
    const changedKeys = new Set(
      (snapshot.params ?? [])
        .filter(
          (p) =>
            !Object.prototype.hasOwnProperty.call(currentParams, p.key) ||
            merged[p.key] !== currentParams[p.key]
        )
        .map((p) => p.key)
    );
    let values: Record<string, string>;
    try {
      values = paramValues(snapshot, merged, { changedKeys });
    } catch (e) {
      if (e instanceof ParamValueError) return res.status(400).json(invalidParamPayload(e));
      return res.status(400).json({ error: errMsg(e) });
    }
    const lanRes = applyLanTargets({ ...stripExamples(snapshot), id, name: title }, body.allowPrivate);
    if (!lanRes.ok) return res.status(400).json({ error: lanRes.errors.join('; '), errors: lanRes.errors });
    const updatedSnapshot: PackageManifest = lanRes.manifest;
    const withCap: PackageManifest = { ...substituteTemplateCap(updatedSnapshot, slug), id, name: title };
    let applied: PackageManifest;
    try {
      const resolved = substituteManifest(withCap, values);
      const valid = validateManifest(resolved);
      if (!valid.ok) return res.status(400).json({ error: valid.errors.join('; '), errors: valid.errors });
      applied = valid.manifest;
    } catch (e) {
      return res.status(400).json({ error: errMsg(e) });
    }
    let previousApplied: PackageManifest | null = null;
    try {
      previousApplied = substituteManifest(snapshotWithCap, currentParams);
    } catch {
      previousApplied = null;
    }
    const changes = previousApplied ? shellCommandChanges(previousApplied, applied) : [];
    const urlChanges = previousApplied ? connectionUrlChanges(previousApplied, applied) : [];

    if (title !== oldTitle) {
      const check = titleCheck(id, title);
      if (check.exact.length) {
        return res.status(409).json({
          error: check.exact.map(describeMatch).join('; '),
          exact: check.exact,
          similar: check.similar,
        });
      }
      if (check.similar.length && body.confirmSimilar !== true) {
        return res.status(409).json({
          error: 'Aehnliche Eintraege vorhanden - Bestaetigung erforderlich (confirmSimilar)',
          needsConfirmation: true,
          similar: check.similar,
        });
      }
    }

    // Trigger-/Namenskollision gegen fremde Eintraege: nur neu hinzugekommene
    // exakte oder aehnliche Kandidaten blockieren (Grossvater fuer Bestand).
    let appliedForNames: PackageManifest;
    try {
      const resolved = resolveRuleActions(applied, rules ?? undefined);
      const valid = validateManifest(resolved);
      if (!valid.ok) return res.status(400).json({ error: valid.errors.join('; '), errors: valid.errors });
      appliedForNames = valid.manifest;
    } catch (e) {
      return res.status(400).json({ error: errMsg(e) });
    }
    let previousResolved: PackageManifest | null = null;
    if (previousApplied) {
      try {
        const resolved = resolveRuleActions(previousApplied, storedRules ?? undefined);
        const valid = validateManifest(resolved);
        if (valid.ok) previousResolved = valid.manifest;
      } catch {
        previousResolved = null;
      }
    }
    const existingCandidates = existingNameCandidates(id);
    const newCheck = checkCapabilityNames(
      capabilityNameCandidates(title, appliedForNames, id),
      existingCandidates
    );
    let addedExact = newCheck.exact;
    let addedSimilar = newCheck.similar;
    if (previousResolved) {
      const previousCheck = checkCapabilityNames(
        capabilityNameCandidates(oldTitle, previousResolved, id),
        existingCandidates
      );
      const oldExact = new Set(previousCheck.exact.map(nameMatchKey));
      const oldSimilar = new Set(previousCheck.similar.map(nameMatchKey));
      addedExact = newCheck.exact.filter((m) => !oldExact.has(nameMatchKey(m)));
      addedSimilar = newCheck.similar.filter((m) => !oldSimilar.has(nameMatchKey(m)));
    } else if (!paramValuesDiffer(values, currentParams)) {
      addedExact = [];
      addedSimilar = [];
    }
    if (addedExact.length) {
      return res.status(409).json({
        error: addedExact.map(describeMatch).join('; '),
        code: 'name_conflict_exact',
        exact: addedExact,
        similar: addedSimilar,
      });
    }
    if (addedSimilar.length && body.confirmSimilar !== true) {
      return res.status(409).json({
        error: 'Aehnliche Eintraege vorhanden - Bestaetigung erforderlich (confirmSimilar)',
        code: 'name_conflict_similar',
        needsConfirmation: true,
        similar: addedSimilar,
      });
    }

    let report;
    try {
      report = installPackage(withCap, {
        source: pkg.source,
        registryUrl: pkg.registry_url,
        values,
        dangerousAck: body.dangerousAck === true,
        decisions: decisionsRes.value,
        configOnly: true,
        capability: {
          templateId: pkg.template_id ?? snapshot.id,
          title,
          rules,
          snapshot: updatedSnapshot,
        },
      });
    } catch (e) {
      if (e instanceof DangerAckRequiredError) {
        return res.status(400).json(
          dangerAckPayload(
            'Gefaehrliche Aktion geaendert: Bestaetigung erforderlich (dangerous_ack)',
            applied,
            { changes, urlChanges }
          )
        );
      }
      throw e;
    }
    // Eine bearbeitete Faehigkeit gilt als gesichtet: Hinweismarkierung aus.
    setPackageAttention(id, false);
    invalidateMcpCache();
    invalidateIndex();
    const row = getInstalledPackage(id);
    res.json({
      id,
      slug,
      title,
      template_id: pkg.template_id,
      kind: 'capability',
      enabled: row?.enabled !== 0,
      attention: 0,
      rules,
      manifestHash: row?.manifest_hash ?? null,
      report,
      restartRequired: report.restartRequired,
      restartHint: report.restartRequired
        ? 'Neustart des Gateways erforderlich, damit die stdio-Server-Aenderungen wirksam werden.'
        : null,
    });
  } catch (e) {
    if (e instanceof PackageConflictError) return res.status(409).json({ error: errMsg(e) });
    res.status(400).json({ error: errMsg(e) });
  }
});

// "Erledigt": Hinweismarkierung (attention) einer Faehigkeit zuruecksetzen,
// z. B. nach einem Treiber-Update ohne Neu-Anlage.
capabilitiesRoutes.post('/admin/api/capabilities/:id/ack', requireAdminAuth, (req, res) => {
  try {
    const loaded = loadCapabilityRow(req.params.id);
    if (!loaded.ok) return res.status(loaded.status).json({ error: loaded.error });
    setPackageAttention(loaded.id, false);
    res.json({ id: loaded.id, attention: 0 });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

// Loeschen einer Faehigkeit ueber die bestehende Uninstall-Mechanik
// (lokal geaenderte Items bleiben erhalten und werden gemeldet).
capabilitiesRoutes.delete('/admin/api/capabilities/:id', requireAdminAuth, (req, res) => {
  try {
    const loaded = loadCapabilityRow(req.params.id);
    if (!loaded.ok) return res.status(loaded.status).json({ error: loaded.error });
    const report = uninstallPackage(loaded.id);
    invalidateMcpCache();
    invalidateIndex();
    res.json({ id: loaded.id, report });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});
