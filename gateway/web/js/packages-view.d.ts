// Typen fuer die reinen Paket-View-Helfer, damit die Node-Tests sie typpruefen koennen.
export const STATE_LABELS: Record<string, string>;
export const LOGO_MAX_LENGTH: number;
export function tileStatusText(tile: Partial<PackageTile> | null | undefined): string;

export type PackageState = 'update' | 'blocked' | 'current' | 'local' | 'unknown' | 'available';

export interface PackageTile {
  id: string;
  name: string;
  summary: string;
  version: string;
  registryVersion: string | null;
  category: string | null;
  logo: string | null;
  initial: string;
  source: string | null;
  installed: boolean;
  installedAt: string | null;
  items: { kind: string; name: string; hash?: string }[];
  enabled: boolean;
  state: PackageState;
  stateLabel: string;
  updateAvailable: boolean;
  updateTo: string | null;
  updateLabel: string;
  blockedReason: string | null;
  reason: string | null;
  registryName: string | null;
  minGatewayVersion?: string | null;
}

export interface PackagesView {
  installed: PackageTile[];
  available: PackageTile[];
  registryError: string | null;
  gatewayVersion: string | null;
  updateCount: number;
}

export interface PreviewConflict {
  key: string;
  kind: string;
  name: string;
  decision: 'keep' | 'take';
}

export interface PreviewCounts {
  added: number;
  changed: number;
  removed: number;
  restored: number;
  keptLocal: number;
  keptShared: number;
  kept: number;
  conflicts: number;
  unchanged: number;
}

export interface UpdatePreview {
  lines: string[];
  counts: PreviewCounts;
  conflicts: PreviewConflict[];
  decisions: Record<string, 'keep' | 'take'>;
  restartRequired: boolean;
  npmServers: string[];
  restartHint: string;
  summary: string;
}

export function isLogoDataUri(value: unknown): value is string;
export function initialFor(name?: unknown, fallback?: string): string;
export function derivePackageState(
  installedPkg: Record<string, unknown> | null | undefined,
  registryEntry: Record<string, unknown> | null | undefined,
  opts?: { registryError?: string | null; gatewayVersion?: string; registryAvailable?: boolean; registry?: unknown },
): { state: PackageState; reason?: string | null; update?: { from: unknown; to: unknown } };
export function derivePackageTiles(input?: {
  installed?: Record<string, unknown>[];
  registry?: Record<string, unknown>[] | null;
  registryError?: string | null;
  gatewayVersion?: string;
}): PackagesView;
export function filterPackageTiles(tiles?: PackageTile[] | null, opts?: { query?: string; onlyUpdates?: boolean }): PackageTile[];
export function dependentLines(info?: {
  stops?: { kind?: string; name?: string }[];
  shared?: { kind?: string; name?: string; packages?: string[] }[];
  dependents?: { action?: string; via?: string; target?: string }[];
} | null): { stops: string[]; shared: string[]; dependents: string[] };
export function dangerAckRequired(danger?: { dangerous?: unknown; dangerousItems?: unknown } | null): boolean;
export function dangerAckSatisfied(required: unknown, checked: unknown): boolean;
export function newDangerItems(installedItems: unknown, nextItems: unknown): string[];
export function localDeviationCount(preview: unknown): number;
export function updateNotice(version: unknown, preview: unknown): string;
export function buildInstallBody(opts?: {
  params?: Record<string, string>;
  dangerousAck?: unknown;
  decisions?: Record<string, 'keep' | 'take'>;
  expectedVersion?: unknown;
  manifest?: unknown;
}): Record<string, unknown>;
export function defaultConflictDecisions(keys: unknown, decisions?: Record<string, string>): Record<string, 'keep' | 'take'>;
export function restartHint(required: unknown, npmServers?: unknown): string;
export function diffPreview(diff: unknown): UpdatePreview;
export function installPreview(input: unknown): UpdatePreview;
export function updatePreview(payload: unknown): UpdatePreview;
