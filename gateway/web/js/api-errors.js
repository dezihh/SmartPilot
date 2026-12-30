// Client-Fehlergrenze fuer den API-Aufruf: DE bleibt bytegleich die bisherige
// Meldung "<status>: <rawText.slice(0,200)>"; EN uebersetzt nur ueber Katalog/Patterns
// bzw. eine generische Statusmeldung und zeigt nie deutschen Rohtext.
import { API_ERROR_CODE_MESSAGES, API_ERROR_PATTERNS } from './api-error-catalog.js';
import { getUiLanguage } from './i18n.js';

const EN_STATUS_LABELS = {
  400: 'Bad request',
  401: 'Authentication required',
  403: 'Access denied',
  404: 'Not found',
  409: 'Conflict',
  413: 'Payload too large',
  429: 'Too many requests',
};

function genericEnglishMessage(status) {
  let label = null;
  if (Number.isInteger(status) && Object.hasOwn(EN_STATUS_LABELS, String(status))) {
    label = EN_STATUS_LABELS[String(status)];
  }
  if (!label) {
    label = typeof status === 'number' && status >= 500 && status <= 599 ? 'Server error' : 'Request failed';
  }
  return `${label} (HTTP ${status}).`;
}

// Platzhalter {1}, {2}, ... werden aus den Capture-Gruppen als reine Strings
// eingesetzt. Die Ersetzung per Funktions-Callback interpretiert keine
// $-Muster im Wert; Nutzereingaben landen nie als HTML, sondern nur als Text.
function renderPatternMessage(template, match) {
  return template.replace(/\{(\d+)\}/g, (_token, index) => {
    const value = match[Number(index)];
    return value === undefined ? '' : String(value);
  });
}

function matchPattern(text) {
  if (typeof text !== 'string' || text === '') return null;
  if (!Array.isArray(API_ERROR_PATTERNS)) return null;
  for (const entry of API_ERROR_PATTERNS) {
    if (!entry || !(entry.pattern instanceof RegExp)) continue;
    if (typeof entry.message !== 'string' || entry.message === '') continue;
    entry.pattern.lastIndex = 0;
    const match = entry.pattern.exec(text);
    if (match) return renderPatternMessage(entry.message, match);
  }
  return null;
}

// Einzelner Originaltext oder '; '-verkettete Validierungsfehler: nur wenn ALLE
// Teile exakt auf Muster passen, wird uebersetzt (kein Teil-Deutsch im Ergebnis).
function translatePatternText(text) {
  const direct = matchPattern(text);
  if (direct !== null) return direct;
  if (typeof text === 'string' && text.includes('; ')) {
    const parts = text.split('; ');
    const translated = parts.map((part) => matchPattern(part));
    if (translated.every((item) => item !== null)) return translated.join('; ');
  }
  return null;
}

function englishText(status, rawString, data) {
  const code = data && typeof data === 'object' ? data.code : undefined;
  if (typeof code === 'string' && Object.hasOwn(API_ERROR_CODE_MESSAGES, code)) {
    const message = API_ERROR_CODE_MESSAGES[code];
    if (typeof message === 'string' && message !== '') return message;
  }
  // Bevorzugt die strukturierte Fehlermeldung aus dem JSON-Body (unmaskiert),
  // sonst den Rohtext (z. B. HTML-Fehlerseite eines Proxys).
  const candidates = [];
  if (data && typeof data === 'object' && typeof data.error === 'string' && data.error !== '') {
    candidates.push(data.error);
  }
  if (rawString !== '') candidates.push(rawString);
  for (const candidate of candidates) {
    const translated = translatePatternText(candidate);
    if (translated !== null) return translated;
  }
  return genericEnglishMessage(status);
}

export function formatApiError({ status, rawText, data, language } = {}) {
  const rawString = typeof rawText === 'string' ? rawText : String(rawText ?? '');
  const lang = language === 'en' ? 'en' : language === 'de' ? 'de' : getUiLanguage();
  const text = lang === 'en' ? englishText(status, rawString, data) : rawString.slice(0, 200);
  const err = new Error(`${status}: ${text}`);
  err.status = status;
  err.data = data;
  err.rawText = rawText;
  return err;
}
