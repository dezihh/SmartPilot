import { $, api, esc } from './lib.js';
import { t, uiLocaleTag } from './i18n.js';

function formatCount(value) {
  return Number(value ?? 0).toLocaleString(uiLocaleTag());
}

// Zusammenfassung der LLM-Nutzung als HTML (Zahlen im UI-Locale-Format).
export function usageSummaryHtml(usage) {
  const u = usage ?? {};
  if (!u.llmRequests) return esc(t('monitor.logs.usage.empty'));
  const total = (u.promptTokens ?? 0) + (u.completionTokens ?? 0);
  const parts = [
    `${esc(t('monitor.logs.usage.requests'))}: <b>${esc(String(u.llmRequests))}</b>`,
    `${esc(t('monitor.logs.usage.tokensTotal'))}: <b>${esc(formatCount(total))}</b> (${esc(t('monitor.logs.usage.prompt'))} ${esc(formatCount(u.promptTokens))} + ${esc(t('monitor.logs.usage.completion'))} ${esc(formatCount(u.completionTokens))})`,
    `${esc(t('monitor.logs.usage.cacheHits'))}: ${esc(String(u.cachedRequests))}`,
  ];
  return parts.join(' | ');
}

// Zelleninhalt einer Log-Zeile (alles dynamisch escaped).
export function logRowHtml(log) {
  const l = log ?? {};
  const tok = (l.prompt_tokens ?? 0) + (l.completion_tokens ?? 0);
  return `
        <td>${esc(l.ts)}</td>
        <td><span class="badge ${l.route === 'action' ? 'action' : 'agent'}">${esc(l.route)}</span></td>
        <td>${esc(l.query)}</td>
        <td>${esc(String(l.response ?? '').slice(0, 120))}</td>
        <td>${esc(String(l.duration_ms))} ms</td>
        <td>${tok > 0 ? esc(tok.toLocaleString(uiLocaleTag())) + ' (' + esc(l.llm_model ?? '') + ')' : '—'}</td>`;
}

export async function loadLogs() {
  try {
    const res = await api('/logs?limit=50');
    let usage = {};
    try { usage = await api('/usage'); } catch { /* Aeltere Gateway-Version ohne /usage */ }
    $('usage-summary').innerHTML = usageSummaryHtml(usage.usage ?? {});
    const tbody = $('logs-table').querySelector('tbody');
    tbody.innerHTML = '';
    for (const l of res.logs) {
      const tr = document.createElement('tr');
      tr.innerHTML = logRowHtml(l);
      tbody.append(tr);
    }
  } catch (e) {
    alert(t('monitor.logs.loadFailed', { message: e.message }));
  }
}
