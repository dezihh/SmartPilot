// Typen fuer die reinen Monitor-View-Helfer (web/js/monitor-view.js).
export function sanitizeDisplayText(text: unknown): string;

export interface MonitorResponseLike {
  speech?: unknown;
  display?: { text?: unknown } | null;
}

export function answerDisplayText(
  response: MonitorResponseLike | null | undefined,
  raw?: boolean,
): string;

export function traceVisible(checked: unknown): boolean;
