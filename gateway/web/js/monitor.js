import { $, api } from './lib.js';
import { t } from './i18n.js';
import {
  monitorAnswerHtml,
  monitorErrorHtml,
  monitorProcessingHtml,
  monitorTraceHtml,
  traceVisible,
} from './monitor-view.js';

const ctx = {
  showTab: () => {},
  openFunctionEditor: () => {},
  previewFunction: () => {},
  getBootstrap: () => ({ actions: [], functions: [] }),
  getPackageForTest: () => null,
};
export function initMonitor(next) { Object.assign(ctx, next); }

let lastResult = null;

function renderTrace() {
  $('test-trace').innerHTML = monitorTraceHtml(lastResult?.trace ?? []);
}

function renderAnswer() {
  if (!lastResult) return;
  const raw = $('test-raw')?.checked === true;
  $('test-result').innerHTML = monitorAnswerHtml(lastResult, raw);
}

function syncTraceVisibility() {
  const card = $('test-trace-card');
  if (!card) return;
  const show = traceVisible($('test-trace-toggle')?.checked === true);
  card.classList.toggle('hidden', !show);
}

// Checkboxen wirken ohne neue Anfrage auf die aktuelle Antwort/den Trace.
export function refreshMonitorView() {
  renderAnswer();
  syncTraceVisibility();
}

// Testbutton aus Vorgaengen/Paketen: Phrase im Monitor ausfuehren (Ergebnis+Trace).
export function testInMonitor(phrase) {
  ctx.showTab('monitor');
  $('test-text').value = phrase;
  sendTest();
}

// Paket: ersten Vorgang (sonst erste Funktion) des Pakets testen.
// Lesende Prüfung: MCP-Server des Pakets initialisieren und Werkzeuge listen.
// Funktionen und Vorgänge werden NICHT ausgeführt (das könnte schreiben).
export async function testPackage(id) {
  const p = ctx.getPackageForTest(id);
  const items = p?.items ?? [];
  const serverNames = items.filter((i) => i.kind === 'server').map((i) => i.name);
  if (!serverNames.length) {
    const fns = items.filter((i) => i.kind === 'function').length;
    const acts = items.filter((i) => i.kind === 'action').length;
    const hint = [
      fns ? t('monitor.package.functionsHint', { count: fns }) : '',
      acts ? t('monitor.package.actionsHint', { count: acts }) : '',
    ].filter(Boolean).join('; ');
    alert(`${t('monitor.package.noServer')} ${hint || t('monitor.package.nothingToCheck')}`);
    return;
  }
  const servers = ctx.getBootstrap().servers ?? [];
  const lines = [];
  for (const name of serverNames) {
    const row = servers.find((s) => s.name === name);
    if (!row) { lines.push(t('monitor.package.notFound', { name })); continue; }
    try {
      const r = await api(`/mcp-servers/${encodeURIComponent(String(row.id))}/health`, { method: 'POST' });
      lines.push(r.ok
        ? t('monitor.package.ok', { name, count: (r.tools ?? []).length })
        : t('monitor.package.error', { name, reason: r.error ?? t('monitor.package.unknown') }));
    } catch (e) {
      lines.push(t('monitor.package.error', { name, reason: e.message }));
    }
  }
  alert(t('monitor.package.checkResult', { lines: lines.join('\n') }));
}

export async function sendTest() {
  const text = $('test-text').value.trim();
  if (!text) return;
  $('test-send').disabled = true;
  lastResult = null;
  $('test-result').innerHTML = monitorProcessingHtml();
  $('test-trace').innerHTML = '';
  syncTraceVisibility();
  try {
    const res = await api('/query', { method: 'POST', body: JSON.stringify({ sessionId: 'monitor', text, channel: 'monitor' }) });
    lastResult = res;
    renderAnswer();
    renderTrace();
    syncTraceVisibility();
  } catch (e) {
    lastResult = null;
    $('test-result').innerHTML = monitorErrorHtml(e.message);
    $('test-trace').innerHTML = '';
    syncTraceVisibility();
  } finally {
    $('test-send').disabled = false;
  }
}
