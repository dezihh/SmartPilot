// Typen fuer die Client-Fehlergrenze.
export interface ApiErrorInput {
  status: number;
  rawText?: string;
  data?: unknown;
  language?: 'de' | 'en';
}
export interface ApiClientError extends Error {
  status: number;
  data: unknown;
  rawText?: string;
}
export function formatApiError(input: ApiErrorInput): ApiClientError;
