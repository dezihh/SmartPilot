// Login page: starts in English, then applies the ui_language stored in the
// base settings (fetched from the relative 'login-config' endpoint). A missing,
// invalid or failed config keeps English. Submit posts to the relative 'login'
// endpoint (BASE_PATH-compatible) and never waits for the config request.
// The HttpOnly session cookie authenticates later requests; no token is stored.
import { applyI18n, setUiLanguage, t } from './i18n.js';

const DEFAULT_CONFIG_TIMEOUT_MS = 2000;

// Only exactly 'de' selects German; every other value falls back to English.
export function applyLoginLanguage(lang, { doc = globalThis.document } = {}) {
  const active = setUiLanguage(lang === 'de' ? 'de' : 'en');
  applyI18n(doc);
  return active;
}

function normalizeLoginLanguage(value) {
  return value === 'de' || value === 'en' ? value : 'en';
}

async function fetchLoginLanguage(fetchImpl, location, timeoutMs) {
  if (typeof fetchImpl !== 'function') return 'en';
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (controller) controller.abort();
      resolve(null);
    }, timeoutMs);
  });
  const request = (async () => {
    const url = new URL('login-config', location.href);
    const init = { cache: 'no-store' };
    if (controller) init.signal = controller.signal;
    const res = await fetchImpl(url, init);
    if (!res || !res.ok) return null;
    const data = await res.json();
    const value = data && typeof data === 'object' ? data.ui_language : undefined;
    return normalizeLoginLanguage(value);
  })();
  try {
    const result = await Promise.race([request, timeout]);
    return normalizeLoginLanguage(result);
  } catch {
    return 'en';
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function resolveLoginLanguage(doc, fetchImpl, location, timeoutMs) {
  let lang = 'en';
  try {
    lang = await fetchLoginLanguage(fetchImpl, location, timeoutMs);
  } catch {
    lang = 'en';
  }
  return applyLoginLanguage(lang, { doc });
}

export function initLogin(doc, deps = {}) {
  if (!doc || typeof doc.getElementById !== 'function') return null;
  const fetchImpl = deps.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  const location = deps.location || globalThis.location;
  const timeoutMs = typeof deps.configTimeoutMs === 'number' && deps.configTimeoutMs > 0
    ? deps.configTimeoutMs
    : DEFAULT_CONFIG_TIMEOUT_MS;

  // Synchronously English so DOM, i18n state and t() are English from the start.
  applyLoginLanguage('en', { doc });

  const form = doc.getElementById('login-form');
  const input = doc.getElementById('token');
  const btn = doc.getElementById('login-send');
  const err = doc.getElementById('error');
  if (form && input && btn && err && typeof form.addEventListener === 'function') {
    // Relative to the login page: works under a path prefix (BASE_PATH).
    const loginUrl = new URL('login', location.href);
    const homeUrl = new URL('./', location.href);

    // Registered before the config request so login never waits for it.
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
        location.href = homeUrl.href;
      } catch {
        err.textContent = t('markup.login.error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  const languageReady = resolveLoginLanguage(doc, fetchImpl, location, timeoutMs);
  return {
    applyLanguage: (lang) => applyLoginLanguage(lang, { doc }),
    languageReady,
  };
}

if (typeof window !== 'undefined' && window.document) {
  initLogin(window.document, {});
}
