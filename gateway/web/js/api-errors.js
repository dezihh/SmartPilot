// Client-Fehlergrenze fuer den API-Aufruf: DE bleibt bytegleich die bisherige Meldung
// "<status>: <rawText.slice(0,200)>"; EN uebersetzt nur ueber Katalog/Patterns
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

function englishText(status, rawString, data) {
  const code = data && typeof data === 'object' ? data.code : undefined;
  if (typeof code === 'string' && Object.hasOwn(API_ERROR_CODE_MESSAGES, code)) {
    const message = API_ERROR_CODE_MESSAGES[code];
    if (typeof message === 'string' && message !== '') return message;
  }
  if (Array.isArray(API_ERROR_PATTERNS)) {
    for (const entry of API_ERROR_PATTERNS) {
      if (!entry || !(entry.pattern instanceof RegExp)) continue;
      entry.pattern.lastIndex = 0;
      if (entry.pattern.test(rawString) && typeof entry.message === 'string' && entry.message !== '') {
        return entry.message;
      }
    }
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
