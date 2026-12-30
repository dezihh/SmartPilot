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

export const $ = (id) => document.getElementById(id);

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
