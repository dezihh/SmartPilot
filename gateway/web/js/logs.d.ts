// Typen fuer die Logs-Ansicht (web/js/logs.js), damit die Node-Tests sie typpruefen koennen.
export interface UsageLike {
  llmRequests?: unknown;
  promptTokens?: unknown;
  completionTokens?: unknown;
  cachedRequests?: unknown;
}

export function usageSummaryHtml(usage: UsageLike | null | undefined): string;
export function logRowHtml(log: unknown): string;
export function loadLogs(): Promise<void>;
