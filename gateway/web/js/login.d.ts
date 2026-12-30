// Typen fuer Login-Helfer, damit die Node-Tests sie typpruefen koennen.
export const UI_LANGUAGE_STORAGE_KEY: string;
export function readStoredLanguage(storage: unknown): 'de' | 'en';
export function storeLanguage(storage: unknown, lang: unknown): void;
export function applyLoginLanguage(
  lang: unknown,
  options?: { doc?: unknown; storage?: unknown; persist?: boolean },
): 'de' | 'en';
export function initLogin(
  doc: unknown,
  storage?: unknown,
  deps?: { fetchImpl?: unknown; location?: unknown },
): { applyLanguage: (lang: unknown) => 'de' | 'en' } | null;
