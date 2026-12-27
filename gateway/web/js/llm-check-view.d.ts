// Typen fuer die reinen Helfer der KI-Akzeptanztest-Karte (web/js/llm-check-view.js).
export const LLM_STATUS_LABELS: Record<string, string>;
export const LLM_STATUS_ICONS: Record<string, string>;
export const LLM_STATUS_TONES: Record<string, string>;
export function llmStatusLabel(status: unknown): string;
export function llmStatusSymbol(status: unknown): string;
export function llmStatusTone(status: unknown): string;
export function llmStatusHint(status: unknown): string;
export function llmTaskLabel(id: unknown): string;

export interface LlmTaskRow {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface LlmCheckResultLike {
  model?: unknown;
  testedAt?: unknown;
  results?: unknown;
}

export function llmTaskRows(result: LlmCheckResultLike | null | undefined): LlmTaskRow[];
export function llmTaskSummary(count: unknown): string;
export function formatLlmDate(testedAt: unknown): string;
export function llmCheckMeta(status: { result?: LlmCheckResultLike | null } | null | undefined): string;
