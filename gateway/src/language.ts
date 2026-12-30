// Sprachkuerzel fuer Assistant-Antworten und Admin-UI. Eine Quelle fuer
// strikte Eingabe-Validierung (Admin-API/Query) und tolerante Defaults
// (DB-Reader/Env-Startwert).
export type Language = 'de' | 'en';

// Settings-Keys mit strikter Sprachvalidierung (Admin-PUT und Backup-Restore).
export const LANGUAGE_SETTING_KEYS = new Set(['assistant_language', 'ui_language']);
export const LANGUAGE_SETTING_ERROR = 'assistant/ui language muss de oder en sein';

// Strikte Pruefung fuer Nutzer-/API-Eingaben: nur exakt "de" oder "en".
export function isLanguage(v: unknown): v is Language {
  return v === 'de' || v === 'en';
}

// Toleranter Fallback fuer gespeicherte/konfigurierte Werte: nur exakt "en"
// gilt als Englisch, alles andere (fehlend, leer, Grossschreibung, fremd)
// faellt auf "de" zurueck.
export function languageOrDefault(v: unknown): Language {
  return v === 'en' ? 'en' : 'de';
}
