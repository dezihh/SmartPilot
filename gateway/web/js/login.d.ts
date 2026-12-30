// Types for login helpers, so the Node tests can typecheck them.
export function applyLoginLanguage(
  lang: unknown,
  options?: { doc?: unknown },
): 'de' | 'en';
export function initLogin(
  doc: unknown,
  deps?: { fetchImpl?: unknown; location?: unknown; configTimeoutMs?: number },
): {
  applyLanguage: (lang: unknown) => 'de' | 'en';
  languageReady: Promise<'de' | 'en'>;
} | null;
