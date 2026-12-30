// Typen fuer den Frontend-Helfer, damit die Node-Tests ihn typpruefen koennen.
// Reine Deklaration: Browser laden sie nie, sie liegt aber mit `web/` im Image.
export const API: string;
export function token(): string;
export function api(path: string, options?: Record<string, unknown>): Promise<unknown>;
export function $<T = unknown>(id: string): T | null;
export const UI_LANGUAGE_STORAGE_KEY: string;
export function normalizeUiLanguage(value: unknown): 'de' | 'en';
export function readStoredUiLanguage(storage?: unknown): 'de' | 'en';
export function writeStoredUiLanguage(lang: unknown, storage?: unknown): 'de' | 'en';
export function uiLanguageChanged(previous: unknown, next: unknown): boolean;
export function resolveUiLanguageSave(
  previous: unknown,
  requested: unknown,
  response: unknown
): { language: 'de' | 'en'; changed: boolean };
export function createLatestLoader<T>(options: {
  load: () => Promise<T>;
  apply: (value: T) => void;
  onError: (error: unknown) => void;
}): () => Promise<boolean>;
export function esc(value: unknown): string;
export function brandTitle(settings?: Record<string, unknown> | null): string;
export function logout(options?: {
  doc?: unknown;
  fetchImpl?: unknown;
  location?: unknown;
}): Promise<void>;
export function cmpVersion(a: unknown, b: unknown): number;
