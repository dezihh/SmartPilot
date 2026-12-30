// Typen fuer die reinen Monitor-View-Helfer (web/js/monitor-view.js).
export function sanitizeDisplayText(text: unknown): string;

export interface MonitorResponseLike {
  speech?: unknown;
  display?: { text?: unknown } | null;
  followUp?: unknown;
}

export interface MonitorResultLike {
  route?: unknown;
  score?: unknown;
  durationMs?: unknown;
  response?: MonitorResponseLike | null;
  trace?: unknown;
}

export function answerDisplayText(
  response: MonitorResponseLike | null | undefined,
  raw?: boolean,
): string;

export function traceVisible(checked: unknown): boolean;
export function formatTraceTime(ts: unknown): string;
export function monitorAnswerHtml(result: MonitorResultLike | null | undefined, raw?: boolean): string;
export function monitorTraceHtml(trace: unknown): string;
export function monitorProcessingHtml(): string;
export function monitorErrorHtml(message: unknown): string;
