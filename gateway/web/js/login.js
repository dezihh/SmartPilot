// Login-Seite: Sprache lokal initialisieren (DE-Default, Umschalter DE/EN),
// danach Anmeldung wie bisher per POST an 'login' (relative URL, BASE_PATH-tauglich).
// Kein Token im localStorage; die HttpOnly-Session-Cookie authentifiziert.
import { applyI18n, setUiLanguage, t } from './i18n.js';

export const UI_LANGUAGE_STORAGE_KEY = 'smartpilot.ui_language';

function safeStorage() {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

// Nur exakt "de"/"en" akzeptieren; Speicherfehler und unbekannte Werte -> "de".
// Bewusst kein Browser-Sprach-Raten.
export function readStoredLanguage(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return 'de';
    const stored = storage.getItem(UI_LANGUAGE_STORAGE_KEY);
    return stored === 'en' ? 'en' : 'de';
  } catch {
    return 'de';
  }
}

export function storeLanguage(storage, lang) {
  if (!storage || typeof storage.setItem !== 'function') return;
  try {
    storage.setItem(UI_LANGUAGE_STORAGE_KEY, lang === 'en' ? 'en' : 'de');
  } catch {
    // Nur Komfort-Cache: Speicherfehler duerfen den Login nicht blockieren.
  }
}

function updateLanguageButtons(doc, lang) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return;
  for (const btn of Array.from(doc.querySelectorAll('[data-lang]'))) {
    if (!btn || typeof btn.getAttribute !== 'function') continue;
    const value = btn.getAttribute('data-lang');
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('aria-pressed', value === lang ? 'true' : 'false');
    }
  }
}

export function applyLoginLanguage(lang, { doc = globalThis.document, storage = null, persist = false } = {}) {
  const active = setUiLanguage(lang);
  applyI18n(doc);
  updateLanguageButtons(doc, active);
  if (persist) storeLanguage(storage, active);
  return active;
}

export function initLogin(doc, storage = safeStorage(), deps = {}) {
  if (!doc || typeof doc.getElementById !== 'function') return null;
  const fetchImpl = deps.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  const location = deps.location || globalThis.location;

  applyLoginLanguage(readStoredLanguage(storage), { doc, storage });

  if (typeof doc.querySelectorAll === 'function') {
    for (const btn of Array.from(doc.querySelectorAll('[data-lang]'))) {
      if (!btn || typeof btn.addEventListener !== 'function') continue;
      btn.addEventListener('click', () => {
        const value = typeof btn.getAttribute === 'function' ? btn.getAttribute('data-lang') : 'de';
        applyLoginLanguage(value, { doc, storage, persist: true });
      });
    }
  }

  const form = doc.getElementById('login-form');
  const input = doc.getElementById('token');
  const btn = doc.getElementById('login-send');
  const err = doc.getElementById('error');
  if (!form || !input || !btn || !err || typeof form.addEventListener !== 'function') return { applyLanguage: (lang) => applyLoginLanguage(lang, { doc, storage }) };

  // Relativ zur Login-Seite: funktioniert auch unter einem Pfad-Prefix (BASE_PATH).
  const loginUrl = new URL('login', location.href);
  const homeUrl = new URL('./', location.href);

  form.addEventListener('submit', async (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    btn.disabled = true;
    err.textContent = '';
    try {
      const res = await fetchImpl(loginUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: String(input.value ?? '').trim() }),
      });
      if (!res || !res.ok) {
        err.textContent = t('markup.login.failed');
        return;
      }
      // Kein Token im localStorage: die HttpOnly-Session-Cookie (Set-Cookie)
      // authentifiziert alle /admin/api-Aufrufe.
      location.href = homeUrl.href;
    } catch {
      err.textContent = t('markup.login.error');
    } finally {
      btn.disabled = false;
    }
  });

  return {
    applyLanguage: (lang) => applyLoginLanguage(lang, { doc, storage }),
  };
}

if (typeof window !== 'undefined' && window.document) {
  initLogin(window.document, safeStorage(), {});
}
