// Reine Helfer fuer den Monitor-Tab (web/js/monitor.js). Keine DOM-Zugriffe,
// damit Anzeige- und Sichtbarkeitsregeln in Node testbar bleiben.
import { esc } from './lib.js';
import { t, uiLocaleTag } from './i18n.js';

const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
const XML_ENTITIES = { lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' };

// Bereinigt eine Antwort fuer die normale Anzeige: Steuerzeichen (ausser
// Zeilenumbruch/Tab), SSML-/XML-Tags entfernen, Entities aufloesen und
// Leerraum normalisieren.
export function sanitizeDisplayText(text) {
  const plain = String(text ?? '')
    .replace(CONTROL_CHARS, '')
    .replace(/<speak>|<\/speak>/gi, '')
    .replace(/<break[^>]*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return plain
    .replace(/&(lt|gt|quot|#39|amp);/g, (_, name) => XML_ENTITIES[name] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Antworttext fuer die Anzeige: roh = unveraenderter speech-Text, sonst
// bevorzugt display.text (vom Server bereits bereinigt), sonst speech.
export function answerDisplayText(response, raw) {
  const r = response && typeof response === 'object' ? response : {};
  const speech = typeof r.speech === 'string' ? r.speech : String(r.speech ?? '');
  if (raw === true) return speech;
  const displayText = typeof r.display?.text === 'string' ? r.display.text : '';
  const source = displayText.trim() ? displayText : speech;
  return sanitizeDisplayText(source);
}

// Trace-Container ist nur bei aktivierter Checkbox sichtbar (Default aus).
export function traceVisible(checked) {
  return checked === true;
}

// Trace-Zeitstempel im UI-Locale statt Browser-Default.
export function formatTraceTime(ts) {
  return new Date(ts).toLocaleTimeString(uiLocaleTag(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// Antwort + Metadaten des Monitor-Testlaufs als HTML (alle Werte escaped).
export function monitorAnswerHtml(result, raw) {
  const res = result && typeof result === 'object' ? result : {};
  const r = res.response ?? {};
  const badge = res.route === 'action' ? 'badge action' : 'badge agent';
  const score = res.score
    ? `${esc(t('monitor.result.score'))}: ${esc(Number(res.score).toFixed(2))}`
    : '';
  const duration = `${esc(t('monitor.result.duration'))}: ${esc(String(res.durationMs))} ms`;
  const followUp = r.followUp ? esc(t('monitor.result.followUp')) : '';
  return `
      <div class="test-answer">${esc(answerDisplayText(r, raw))}</div>
      <div class="test-meta">
        ${esc(t('monitor.result.route'))}: <span class="${badge}">${esc(res.route)}</span>
        ${score}
        ${duration}
        ${followUp}
      </div>`;
}

// Trace-Liste als HTML (Zeit, Schritt, Detail-JSON); alles escaped.
export function monitorTraceHtml(trace) {
  return (Array.isArray(trace) ? trace : [])
    .map((entry) => {
      const detail = entry?.detail;
      return `<li><span class="ts">${esc(formatTraceTime(entry?.ts))}</span>${esc(entry?.step)} <pre>${esc(detail ? JSON.stringify(detail) : '')}</pre></li>`;
    })
    .join('');
}

export function monitorProcessingHtml() {
  return `<div class="test-meta">${esc(t('monitor.status.processing'))}</div>`;
}

export function monitorErrorHtml(message) {
  return `<div class="error-text">${esc(message)}</div>`;
}
