// Typen fuer die reinen Helfer des Funktionstests (web/js/function-test.js).
export function prefillArgs(fn?: { parameters?: unknown } | null): string;
export function parseArgsJson(text: unknown): { ok: true; args: Record<string, unknown> } | { ok: false; error: string };
export function formatTraceStep(entry: unknown): string;
export function traceWarning(trace: unknown): string;
export function formatTrace(trace: unknown): { steps: string[]; stepsText: string; warning: string };
export function previewHtml(rendered: unknown, trace: unknown): string;
