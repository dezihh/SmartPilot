// Reine Helfer fuer den Monitor-Tab (web/js/monitor.js). Keine DOM-Zugriffe,
// damit Anzeige- und Sichtbarkeitsregeln in Node testbar bleiben.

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
