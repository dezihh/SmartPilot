// Gemeinsame Frontend-Helfer fuer app.js und die Bereichsmodule.
import { getUiLanguage } from './i18n.js';
import { formatApiError } from './api-errors.js';

// API-Basis relativ zum Modul: funktioniert auch unter einem Pfad-Prefix
// (BASE_PATH), z. B. /smartpilot/admin/.
export const API = new URL('../api', import.meta.url).pathname;

export function token() {
  // Session-Cookie (va_session) authentifiziert via requireAdminAuth; nur bei
  // explizit eingetragenem Token im Token-Feld kommt ein Bearer mit.
  return document.body.dataset.token ?? '';
}

export async function api(path, options = {}) {
  const body = options.body && typeof options.body === 'object' ? JSON.stringify(options.body) : options.body;
  const res = await fetch(`${API}${path}`, {
    cache: 'no-store',
    ...options,
    body,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token()}`,
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    // Status und geparsten Fehler-Body mitgeben, damit die UI z. B. die
    // Aehnlichkeitsliste (needsConfirmation) anzeigen kann. Meldung/Sprache
    // kapselt formatApiError (DE bisher bytegleich, EN ohne DE-Rohtext).
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    throw formatApiError({ status: res.status, rawText: text, data, language: getUiLanguage() });
  }
  return res.json();
}

// Logout: destroys the server session and clears the UI token, then returns
// to the login page. Relative URLs keep BASE_PATH working. On request errors
// the local token is still cleared and the login page shown.
export async function logout({
  doc = globalThis.document,
  fetchImpl = globalThis.fetch,
  location = globalThis.location,
} = {}) {
  const find = (id) => (doc && typeof doc.getElementById === 'function' ? doc.getElementById(id) : null);
  const button = find('logout');
  if (button) button.disabled = true;
  try {
    await fetchImpl(new URL('logout', location.href), {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // Offline/server error: the session cookie expires on its own.
  } finally {
    if (button) button.disabled = false;
  }
  if (doc && doc.body && doc.body.dataset) doc.body.dataset.token = '';
  const input = find('token');
  if (input && input.value) input.value = '';
  location.href = new URL('login.html', location.href).href;
}

export const $ = (id) => document.getElementById(id);

// Sprache der Admin-UI als Komfort-Cache (kein Token, nur exakt de/en).
export const UI_LANGUAGE_STORAGE_KEY = 'smartpilot.ui_language';

// Nur exakt "en" ergibt "en"; jeder andere Wert faellt auf "de" zurueck.
export function normalizeUiLanguage(value) {
  return value === 'en' ? 'en' : 'de';
}

export function readStoredUiLanguage(storage) {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store || typeof store.getItem !== 'function') return 'de';
    return normalizeUiLanguage(store.getItem(UI_LANGUAGE_STORAGE_KEY));
  } catch {
    return 'de';
  }
}

export function writeStoredUiLanguage(lang, storage) {
  const normalized = normalizeUiLanguage(lang);
  try {
    const store = storage ?? globalThis.localStorage;
    if (store && typeof store.setItem === 'function') {
      store.setItem(UI_LANGUAGE_STORAGE_KEY, normalized);
    }
  } catch {
    // localStorage kann blockiert sein; der Cache ist nur Komfort.
  }
  return normalized;
}

export function uiLanguageChanged(previous, next) {
  return normalizeUiLanguage(previous) !== normalizeUiLanguage(next);
}

// Server-confirmed language after PUT /settings: response.settings.ui_language
// is authoritative; only a missing field falls back to the requested value.
export function resolveUiLanguageSave(previous, requested, response) {
  const settings = response?.settings;
  const hasServerValue =
    settings !== null && typeof settings === 'object' && Object.hasOwn(settings, 'ui_language');
  const language = normalizeUiLanguage(hasServerValue ? settings.ui_language : requested);
  return { language, changed: uiLanguageChanged(previous, language) };
}

// Runs async loads with latest-wins semantics: only the newest started load
// may apply its result or report its error; older responses are ignored.
export function createLatestLoader({ load, apply, onError }) {
  let sequence = 0;
  return async function run() {
    const current = ++sequence;
    try {
      const value = await load();
      if (current !== sequence) return false;
      apply(value);
      return true;
    } catch (e) {
      if (current !== sequence) return false;
      onError(e);
      return false;
    }
  };
}

// Marke der Admin-UI: Display-Titel aus den Einstellungen, sonst SmartPilot.
// Der Display-Titel ist derselbe Name, den das Echo-Show-Display zeigt.
export const brandTitle = (settings) => String(settings?.display_title ?? '').trim() || 'SmartPilot';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Semantischer Versionsvergleich (nur Ziffernteile; robust gegen fehlende Teile).
export function cmpVersion(a, b) {
  const pa = String(a ?? '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b ?? '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}
