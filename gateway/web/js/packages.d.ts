// Typen fuer die Paket-Helfer, damit die Node-Tests sie typpruefen koennen.
// Reine Deklaration: Browser laden sie nie, sie liegt aber mit `web/` im Image.
export function setTestPackageHandler(fn: (id: string) => void): void;
export function setBootstrapRefreshHandler(fn: () => Promise<void> | void): void;
export function getPackageForTest(id: string): { id: string } | null;
export function diffValue(from: unknown, to: unknown): string;
export function tileHtml(tile: import('./packages-view').PackageTile): string;
export function paramForm(manifest: { params?: unknown[] }, current?: Record<string, string>): string;
export function guideHtml(guide: unknown): string;
export function cmpVersion(a: unknown, b: unknown): number;
export function loadMaintenance(force?: boolean): Promise<{ ok: boolean; error: string | null; updateCount: number }>;
