// Typen fuer den Fehlerkatalog der Client-Fehlergrenze.
export interface ApiErrorPattern {
  pattern: RegExp;
  message: string;
}
export const API_ERROR_CODE_MESSAGES: Record<string, string>;
export const API_ERROR_PATTERNS: ApiErrorPattern[];
