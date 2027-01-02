// Ephemere Vorschau-Ausfuehrung einer noch nicht gespeicherten Faehigkeit:
// nutzt denselben Aktions-/Tool-Lauf wie die Engine, aber ohne DB-Persistenz
// und mit ausschliesslich ephemeren Funktionen/Verbindungen.
import { getSetting } from '../db.js';
import type { ParsedFunction } from '../db/functions.js';
import type { McpContext } from '../mcp/registry.js';
import type { Language } from '../language.js';
import type { ActionMode, AssistantResponse, ParsedAction, TraceEvent, VoiceQuery } from '../types.js';
import type { PackageAction, PackageManifest } from './packages.js';
import { checkRateLimit } from '../rateLimit.js';
import { executeAction } from './engine.js';
import { routeAction } from './router.js';
import { extractLiterals } from './extract.js';
import { llmCheckStatus } from './llmCheck.js';
import { getMcpContext } from '../mcp/registry.js';
import { collectSensitiveValues, redactSensitive, type ActionRuntime, type ToolCallInfo } from './capabilityAssist.js';
import { ephemeralConnections } from './capabilityTestRun.js';

const PREVIEW_EXECUTE_TOTAL_MS = 60_000;
const PREVIEW_EXECUTE_RATE_WINDOW_MS = 60_000;
const PREVIEW_EXECUTE_RATE_MAX = 10;
const PREVIEW_EXECUTE_TOOL_MAX = 50;

interface PreviewExecuteOptions {
  applied: PackageManifest;
  manifestForSecrets: PackageManifest;
  values: Record<string, string>;
  title: string;
  language: Language;
  /** manifestDangerous(applied).dangerous aus der Create-Auswertung. */
  dangerous: boolean;
  dangerousAck: boolean;
  allowPrivateRequested: boolean;
}

interface PreviewExecuteError {
  ok: false;
  status: number;
  code: string;
  error: string;
  mode?: ActionMode;
  toolCalls?: number;
}

type PreviewExecuteOutcome =
  | {
      ok: true;
      mode: ActionMode;
      input: string;
      output: string;
      tools: ToolCallInfo[];
      durationMs: number;
    }
  | PreviewExecuteError;

function pick(language: Language, de: string, en: string): string {
  return language === 'en' ? en : de;
}

export function previewExecuteErrorText(code: string, language: Language): string {
  switch (code) {
    case 'no_action':
      return pick(
        language,
        'Kein passender Vorgang fuer die Testanfrage gefunden.',
        'No matching action found for the test request.'
      );
    case 'dangerous_ack':
      return pick(
        language,
        'Vorschau-Ausfuehrung: Bestaetigung erforderlich (dangerous_ack)',
        'Preview execution: confirmation required (dangerous_ack)'
      );
    case 'preview_rate_limited':
      return pick(
        language,
        'Zu viele Vorschau-Ausfuehrungen, spaeter erneut',
        'Too many preview executions, please try again later'
      );
    case 'llm_check_required':
      return pick(
        language,
        'KI-Test nicht bestanden; bitte zuerst den KI-Test in den Einstellungen ausfuehren',
        'AI check not passed; please run the AI check in the settings first'
      );
    case 'llm_error':
      return pick(language, 'Modellaufruf fehlgeschlagen.', 'Model call failed.');
    case 'llm_invalid_response':
      return pick(
        language,
        'Das Modell lieferte keine gueltige Antwort.',
        'The model did not return a valid response.'
      );
    case 'preview_timeout':
      return pick(language, 'Zeitlimit ueberschritten.', 'Request timed out.');
    case 'preview_loop_limit':
      return pick(language, 'Rundenlimit erreicht.', 'Round limit reached.');
    default:
      return pick(language, 'Vorschau-Ausfuehrung fehlgeschlagen.', 'Preview execution failed.');
  }
}

function fail(
  status: number,
  code: string,
  language: Language,
  mode?: ActionMode
): PreviewExecuteError {
  return {
    ok: false,
    status,
    code,
    error: previewExecuteErrorText(code, language),
    ...(mode ? { mode } : {}),
  };
}

function parseFunctionArgs(raw: PackageAction['function_args']): Record<string, unknown> | null {
  if (raw === undefined) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
    return null;
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  return null;
}

function parseToolParams(raw: PackageAction['tool_params']): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [tool, keys] of Object.entries(raw)) {
    if (Array.isArray(keys)) out[tool] = keys.map(String);
  }
  return out;
}

function toParsedAction(raw: PackageAction, index: number): ParsedAction {
  const triggers = Array.isArray(raw.trigger_phrases)
    ? raw.trigger_phrases
        .filter((phrase): phrase is string => typeof phrase === 'string')
        .map((phrase) => phrase.trim())
        .filter((phrase) => phrase.length > 0)
    : [];
  // Wie der DB-Pfad (actionContent -> parseAction): fehlt tools, gilt "keine
  // Tools". Fuer mode_from_rules im LLM-Modus setzt resolveRuleActions die
  // Liste bereits explizit (llm_tools oder fn_<function_ref>).
  const toolList = Array.isArray(raw.tools) ? raw.tools.map(String) : [];
  return {
    id: -1 - index,
    name: raw.name,
    mode: raw.mode,
    trigger_phrases: raw.trigger_phrases === undefined ? null : JSON.stringify(raw.trigger_phrases),
    fuzzy_threshold: raw.fuzzy_threshold ?? null,
    system_prompt: raw.system_prompt ?? null,
    template: raw.template ?? null,
    function_ref: raw.function_ref ?? null,
    function_args:
      raw.function_args === undefined
        ? null
        : typeof raw.function_args === 'string'
          ? raw.function_args
          : JSON.stringify(raw.function_args),
    tools: raw.tools === undefined ? null : JSON.stringify(raw.tools),
    enabled: raw.enabled === false ? 0 : 1,
    side_effect: raw.side_effect === 'read' ? 'read' : 'write',
    confirm: raw.confirm === true ? 1 : 0,
    tool_params: raw.tool_params === undefined ? null : JSON.stringify(raw.tool_params),
    triggers,
    toolList,
    functionArgs: parseFunctionArgs(raw.function_args),
    toolParams: parseToolParams(raw.tool_params),
  };
}

function parseFunctionParameters(raw: unknown): unknown {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  return raw ?? null;
}

function ephemeralFunctions(applied: PackageManifest): Map<string, ParsedFunction> {
  const out = new Map<string, ParsedFunction>();
  let nextId = -1;
  for (const fn of applied.functions ?? []) {
    out.set(fn.name, {
      id: nextId--,
      name: fn.name,
      description: fn.description ?? null,
      template: fn.template,
      parameters: parseFunctionParameters(fn.parameters),
      budget: fn.budget ?? 1,
      inventory_prompt: fn.inventory_prompt ?? null,
      side_effect: fn.sideEffect === 'read' ? 'read' : 'write',
      enabled: true,
    });
  }
  return out;
}

function validateFunctionArgs(
  fn: ParsedFunction | undefined,
  args: Record<string, unknown>,
  language: Language
): string | null {
  if (!fn) return pick(language, 'Unbekannte Funktion.', 'Unknown function.');
  const schema =
    fn.parameters && typeof fn.parameters === 'object' && !Array.isArray(fn.parameters)
      ? (fn.parameters as Record<string, unknown>)
      : null;
  const props =
    schema?.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : {};
  for (const key of Object.keys(args)) {
    if (!Object.prototype.hasOwnProperty.call(props, key)) {
      return pick(language, `Unbekanntes Argument: ${key}`, `Unknown argument: ${key}`);
    }
  }
  const required = Array.isArray(schema?.required) ? schema.required.map(String) : [];
  for (const key of required) {
    const value = args[key];
    if (
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim() === '') ||
      Array.isArray(value) ||
      (typeof value === 'object' && value !== null)
    ) {
      return pick(language, `Pflichtargument fehlt: ${key}`, `Missing required argument: ${key}`);
    }
  }
  return null;
}

const WRITE_METHOD_RE = /\bmethod\s*:\s*(['"])(?:POST|PUT|DELETE|PATCH)\1/i;

function functionNeedsAck(fn: ParsedFunction): boolean {
  if (fn.side_effect !== 'read') return true;
  const tpl = fn.template ?? '';
  if (/\bshell\s*\(/.test(tpl)) return true;
  if (/\bmcp\s*\./.test(tpl)) return true;
  if (WRITE_METHOD_RE.test(tpl)) return true;
  return false;
}

function firstTriggerPhrase(actions: PackageAction[]): string {
  for (const action of actions) {
    for (const phrase of action.trigger_phrases ?? []) {
      if (typeof phrase === 'string' && phrase.trim()) return phrase.trim();
    }
  }
  return '';
}

function factoryActionNeedsMcp(action: ParsedAction, fnMap: Map<string, ParsedFunction>): boolean {
  if (action.mode === 'llm') return true;
  const fn = action.function_ref ? fnMap.get(action.function_ref) : undefined;
  if (!fn) return false;
  const lit = extractLiterals(fn.template);
  return lit.calls.length > 0 || lit.mcpCallDyn.length > 0 || lit.usesIndex || lit.fns.length > 0;
}

const TIMED_OUT = Symbol('preview-execute-timeout');

export async function runCapabilityPreviewExecute(
  opts: PreviewExecuteOptions
): Promise<PreviewExecuteOutcome> {
  const started = Date.now();
  const language = opts.language;
  const rawActions = (opts.applied.actions ?? []).filter((action) => action.enabled !== false);
  if (rawActions.length === 0) return fail(400, 'no_action', language);
  const prepared = rawActions.map((raw, index) => ({
    raw,
    action: toParsedAction(raw, index),
  }));
  const input = firstTriggerPhrase(rawActions) || opts.title.trim();
  const fuzzyGlobal = getSetting('fuzzy_global') !== '0';
  const match = routeAction(
    input,
    prepared.map((entry) => entry.action),
    fuzzyGlobal,
    language
  );
  let chosen: (typeof prepared)[number] | undefined;
  if (match) {
    chosen = prepared.find((entry) => entry.action === match.action);
  } else if (prepared.length === 1) {
    chosen = prepared[0];
  }
  if (!chosen) return fail(400, 'no_action', language);

  const fnMap = ephemeralFunctions(opts.applied);
  const reachableFunctions: ParsedFunction[] = [];
  if (chosen.action.mode === 'llm') {
    for (const fn of fnMap.values()) {
      if (
        chosen.action.toolList.includes(fn.name) ||
        chosen.action.toolList.includes(`fn_${fn.name}`)
      ) {
        reachableFunctions.push(fn);
      }
    }
  } else if (chosen.action.function_ref) {
    const fn = fnMap.get(chosen.action.function_ref);
    if (fn) reachableFunctions.push(fn);
  }
  const needsAck =
    opts.dangerous ||
    opts.allowPrivateRequested ||
    chosen.raw.side_effect === 'write' ||
    reachableFunctions.some(functionNeedsAck);
  if (needsAck && !opts.dangerousAck) {
    return fail(400, 'dangerous_ack', language, chosen.action.mode);
  }
  if (
    !checkRateLimit(
      'capability-preview-execute',
      Date.now(),
      PREVIEW_EXECUTE_RATE_WINDOW_MS,
      PREVIEW_EXECUTE_RATE_MAX
    )
  ) {
    return fail(429, 'preview_rate_limited', language, chosen.action.mode);
  }
  if (chosen.action.mode !== 'deterministic') {
    const gate = llmCheckStatus();
    if (gate.status !== 'passed') return fail(503, 'llm_check_required', language, chosen.action.mode);
  }
  if (chosen.action.mode !== 'llm') {
    const ref = chosen.action.function_ref;
    if (!ref || !fnMap.has(ref)) {
      return fail(400, 'preview_execute_failed', language, chosen.action.mode);
    }
  }

  const trace: TraceEvent[] = [];
  const traceStart = trace.length;
  const mcp: McpContext = factoryActionNeedsMcp(chosen.action, fnMap)
    ? await getMcpContext().catch((e: unknown) => {
        trace.push({ ts: Date.now(), step: 'mcp.error', detail: String(e) });
        return { servers: [] } as McpContext;
      })
    : ({ servers: [] } as McpContext);
  const sensitive = collectSensitiveValues(
    opts.manifestForSecrets,
    opts.applied,
    opts.values,
    opts.values
  );
  const connections = ephemeralConnections(opts.applied);
  const toolRecords: ToolCallInfo[] = [];
  let limitReason: 'timeout' | 'loop_limit' | undefined;
  let llmError = false;
  const deadlineAt = started + PREVIEW_EXECUTE_TOTAL_MS;
  const runtime: ActionRuntime = {
    functions: [...fnMap.values()],
    renderOptions: { connections, functions: fnMap },
    // Bewusste Preview-Konvention: includeBasisTools:false blendet nur
    // lesende Index-Basis-Tools aus (kein Sicherheits-/Antwortproblem, keine
    // Basis-Tools in der Vorschau nachruesten).
    includeBasisTools: false,
    validateFunctionArgs: (name, args) => validateFunctionArgs(fnMap.get(name), args, language),
    deadlineAt,
    onToolResult: (info) => {
      if (toolRecords.length >= PREVIEW_EXECUTE_TOOL_MAX) return;
      toolRecords.push({
        name: info.name.slice(0, 80),
        ok: info.ok,
        durationMs: info.durationMs,
      });
    },
    redact: (text) => redactSensitive(text, sensitive),
    hybridFallback: false,
    onLlmError: () => {
      llmError = true;
    },
    onLimit: (reason) => {
      limitReason = reason;
    },
  };
  const query: VoiceQuery = { sessionId: '', text: input, channel: 'api', language };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), PREVIEW_EXECUTE_TOTAL_MS);
    (timer as { unref?: () => void }).unref?.();
  });
  let response: AssistantResponse | typeof TIMED_OUT;
  try {
    response = await Promise.race([
      executeAction(chosen.action, query, mcp, trace, undefined, true, language, runtime),
      timeoutPromise,
    ]);
  } catch {
    const base = llmError
      ? fail(502, 'llm_error', language, chosen.action.mode)
      : fail(502, 'preview_execute_failed', language, chosen.action.mode);
    return { ...base, toolCalls: toolRecords.length };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  const toolCalls = toolRecords.length;
  if (response === TIMED_OUT) {
    return { ...fail(502, 'preview_timeout', language, chosen.action.mode), toolCalls };
  }
  if (limitReason === 'timeout') {
    return { ...fail(502, 'preview_timeout', language, chosen.action.mode), toolCalls };
  }
  if (limitReason === 'loop_limit') {
    return { ...fail(502, 'preview_loop_limit', language, chosen.action.mode), toolCalls };
  }
  const badStep = trace
    .slice(traceStart)
    .some(
      (event) =>
        event.step === 'agent.json_parse_error' ||
        event.step === 'agent.empty_content' ||
        event.step === 'agent.empty_speech'
    );
  if (badStep) {
    return { ...fail(502, 'llm_invalid_response', language, chosen.action.mode), toolCalls };
  }
  const output = redactSensitive(response.speech ?? '', sensitive);
  return {
    ok: true,
    mode: chosen.action.mode,
    input,
    output,
    tools: toolRecords.slice(0, PREVIEW_EXECUTE_TOOL_MAX),
    durationMs: Date.now() - started,
  };
}
