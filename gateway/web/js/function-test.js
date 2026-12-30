// Reine Helfer fuer den Funktionstest im Admin-UI (Test-Argumente, Trace).
// Keine DOM-Zugriffe, damit Prefill, JSON-Pruefung und Trace-Darstellung in
// Node testbar bleiben.
import { esc } from './lib.js';
import { t } from './i18n.js';

// Vorbelegung fuer das Argument-Feld aus dem Parameter-Schema der Funktion:
// Pflichtfelder und Felder mit Default; ohne Schema ein leeres Objekt.
export function prefillArgs(fn) {
  const schema = fn?.parameters;
  const props =
    schema && typeof schema === 'object' && !Array.isArray(schema)
      ? schema.properties
      : null;
  if (!props || typeof props !== 'object' || Array.isArray(props)) return '{}';
  const required = Array.isArray(schema.required) ? schema.required.map(String) : [];
  const out = {};
  for (const [key, rawProp] of Object.entries(props)) {
    const prop = rawProp && typeof rawProp === 'object' && !Array.isArray(rawProp) ? rawProp : {};
    if (prop.default !== undefined) {
      out[key] = prop.default;
      continue;
    }
    if (!required.includes(key)) continue;
    if (prop.type === 'number' || prop.type === 'integer') out[key] = 0;
    else if (prop.type === 'boolean') out[key] = false;
    else out[key] = '';
  }
  return JSON.stringify(out, null, 2);
}

// Test-Argumente aus dem Textfeld: leer = {}, sonst muss ein JSON-Objekt
// darin stehen. Fehlertext geht direkt in die UI.
export function parseArgsJson(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return { ok: true, args: {} };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: t('monitor.functionTest.invalidJson', { message: e.message }) };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: t('monitor.functionTest.expectsObject') };
  }
  return { ok: true, args: parsed };
}

const MCP_STEPS = new Set(['template.mcp', 'template.mcp.error']);

function detailOf(entry) {
  return entry?.detail && typeof entry.detail === 'object' && !Array.isArray(entry.detail) ? entry.detail : {};
}

// Ein Trace-Schritt; MCP-Schritte zeigen zusaetzlich Werkzeug und Fehler.
export function formatTraceStep(entry) {
  const step = String(entry?.step ?? '');
  if (!MCP_STEPS.has(step)) return step;
  const detail = detailOf(entry);
  const parts = [];
  if (detail.tool !== undefined && detail.tool !== null && detail.tool !== '') {
    parts.push(String(detail.tool));
  }
  if (detail.error !== undefined && detail.error !== null && detail.error !== '') {
    parts.push(String(detail.error).replace(/\s+/g, ' ').slice(0, 160));
  }
  return parts.length ? `${step}: ${parts.join(' — ')}` : step;
}

// Warnbanner-Text, wenn ein MCP-Aufruf fehlgeschlagen ist; sonst leer.
export function traceWarning(trace) {
  const errors = (Array.isArray(trace) ? trace : []).filter((entry) => entry?.step === 'template.mcp.error');
  if (!errors.length) return '';
  const details = errors.map((entry) => {
    const d = detailOf(entry);
    const tool = String(d.tool ?? t('monitor.functionTest.toolFallback'));
    const err = String(d.error ?? '').replace(/\s+/g, ' ').slice(0, 120);
    return err ? `${tool} (${err})` : tool;
  });
  return t('monitor.functionTest.toolFailed', { details: details.join('; ') });
}

export function formatTrace(trace) {
  const steps = (Array.isArray(trace) ? trace : []).map(formatTraceStep);
  return {
    steps,
    stepsText: steps.length ? steps.join(' → ') : t('monitor.functionTest.noTrace'),
    warning: traceWarning(trace),
  };
}

// Fertiges, vollstaendig escapedes HTML fuer die Vorschau: Warnbanner,
// Ergebnis, Trace-Schritte.
export function previewHtml(rendered, trace) {
  const { steps, warning } = formatTrace(trace);
  const result = String(rendered?.speech ?? '');
  const warn = warning ? `<div class="preview-warn" role="alert">${esc(warning)}</div>` : '';
  const traceHtml = steps.length
    ? `<ol class="preview-trace">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`
    : `<span>${esc(t('monitor.functionTest.noTrace'))}</span>`;
  return `${warn}<pre class="preview-result">${esc(result)}</pre><div class="preview-trace-line"><strong>${esc(t('monitor.functionTest.traceLabel'))}</strong> ${traceHtml}</div>`;
}
