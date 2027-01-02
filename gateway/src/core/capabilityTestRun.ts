// Gemeinsamer Test-Runner fuer Faehigkeiten-Funktionen: Live-Test aus der
// Vorschau (/admin/api/capabilities/preview/function) und das begrenzte
// Testwerkzeug der KI-Ausfuellhilfe nutzen dieselbe Ausfuehrung.
import type { Language } from '../language.js';
import { extractLiterals } from './extract.js';
import { normalizeBaseUrl } from './httpConnections.js';
import {
  renderActionTemplate,
} from './template.js';
import type { PackageFunction, PackageManifest } from './packages.js';
import type { HttpConnectionRow, TraceEvent } from '../types.js';

export const PREVIEW_TEST_RATE_WINDOW_MS = 60_000;
export const PREVIEW_TEST_RATE_MAX = 20;
export const PREVIEW_TEST_TIMEOUT_MS = 5000;
export const PREVIEW_TEST_ARGS_MAX = 2048;
export const PREVIEW_TEST_OUTPUT_MAX = 4000;

// Pflicht-Argumente einer Funktions-Parameterdefinition (Objekt oder JSON).
export function requiredArgsOf(parameters: unknown): string[] {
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

// Testbar: read-only, ausschliesslich HTTP (kein Shell/MCP/fn/Index),
// GET-faehig und (fuer die Vorschau) ohne Pflicht-Argumente. Fuer das
// KI-Testwerkzeug duerfen Pflicht-Argumente ueber args geliefert werden;
// die statische Read-only-/GET-Pruefung gilt dort genauso.
export function isTestableFunction(
  f: PackageFunction,
  opts: { allowRequiredArgs?: boolean } = {}
): boolean {
  if (f.sideEffect !== 'read' || typeof f.template !== 'string') return false;
  if (!opts.allowRequiredArgs && requiredArgsOf(f.parameters).length > 0) return false;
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

export function testableFunctionsOf(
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

export function parseTestArgs(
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
export function ephemeralConnections(applied: PackageManifest): Map<string, HttpConnectionRow> {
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

export function previewTestErrorText(code: string, language: Language, status?: number): string {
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
    side_effect_blocked: {
      de: 'Testlauf blockiert: unerlaubter Shell- oder MCP-Aufruf.',
      en: 'Test run blocked: disallowed shell or MCP call.',
    },
  };
  const entry = messages[code];
  if (!entry) return language === 'en' ? 'Test run failed.' : 'Testlauf fehlgeschlagen.';
  return language === 'en' ? entry.en : entry.de;
}

export function diagnosePreviewTrace(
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

// Shell-/MCP-Steps aus dem Render-Trace: ein KI-Testlauf darf niemals
// Seiteneffekte ausloesen, auch wenn der statische Filter sie uebersehen hat.
export function hasBlockedSideEffectStep(trace: TraceEvent[]): boolean {
  return trace.some(
    (e) => e.step.startsWith('template.shell') || e.step.startsWith('template.mcp')
  );
}

export interface CapabilityTestResult {
  ok: boolean;
  output: string;
  durationMs: number;
  error?: { code: string; message: string };
}

export interface CapabilityTestOptions {
  applied: PackageManifest;
  fn: PackageFunction;
  args: Record<string, string>;
  language: Language;
  timeoutMs?: number;
  outputMax?: number;
  /** KI-Testwerkzeug: Shell-/MCP-Trace-Steps fuehren zum Verwerfen. */
  blockSideEffects?: boolean;
}

export async function runCapabilityTest(
  opts: CapabilityTestOptions
): Promise<CapabilityTestResult> {
  const connections = ephemeralConnections(opts.applied);
  const trace: TraceEvent[] = [];
  const started = Date.now();
  let speech = '';
  let renderError = false;
  try {
    const rendered = await renderActionTemplate(opts.fn.template, { servers: [] }, trace, opts.args, opts.language, {
      connections,
      getOnly: true,
      maxTimeoutMs: opts.timeoutMs ?? PREVIEW_TEST_TIMEOUT_MS,
    });
    speech = rendered.speech ?? '';
  } catch {
    renderError = true;
  }
  const durationMs = Date.now() - started;
  let error = renderError
    ? { code: 'render_failed', message: previewTestErrorText('render_failed', opts.language) }
    : diagnosePreviewTrace(trace, opts.language);
  if (opts.blockSideEffects && hasBlockedSideEffectStep(trace)) {
    error = { code: 'side_effect_blocked', message: previewTestErrorText('side_effect_blocked', opts.language) };
  }
  const ok = error === null;
  return {
    ok,
    output: ok ? speech.slice(0, opts.outputMax ?? PREVIEW_TEST_OUTPUT_MAX) : '',
    durationMs,
    ...(error ? { error } : {}),
  };
}
