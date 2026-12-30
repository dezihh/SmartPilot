// Typen fuer das UI-i18n-Fundament, damit die Node-Tests sie typpruefen koennen.
export type UiLanguage = 'de' | 'en';
export interface I18nParams {
  [name: string]: unknown;
}
export function getUiLanguage(): UiLanguage;
export function setUiLanguage(lang: unknown): UiLanguage;
export function t(key: string, params?: I18nParams): string;
export function tp(baseKey: string, count: unknown, params?: I18nParams): string;
export function hasKey(key: string): boolean;
export function uiLocaleTag(): string;
export function applyI18n(root?: unknown): void;
