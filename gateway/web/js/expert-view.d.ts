// Typen fuer die reinen Experten-View-Helfer (web/js/expert-view.js).
export interface SidebarGroup {
  id: 'user' | 'expert';
  title: string;
  tabs: string[];
}

export const SIDEBAR_GROUPS: SidebarGroup[];
export function sidebarGroupOf(tab: unknown): string | null;
export function expertGroupOpenState(tab: unknown, currentOpen?: boolean): boolean;

export const EXPERT_TARGET_TABS: string[];
export function parseExpertHash(hash: unknown): { tab: string; ref: number | string | null } | null;
export function formatExpertHash(target: { tab?: unknown; ref?: unknown } | null): string;
export function expertTargetExists(
  target: { tab?: unknown; ref?: unknown } | null,
  data?: {
    functions?: unknown;
    actions?: unknown;
    servers?: unknown;
    indexes?: unknown;
  } | null
): boolean;

export const EXPERT_KIND_LABELS: Record<string, string>;
export function expertKindLabel(kind: unknown): string;
export const EXPERT_ITEM_LABELS: Record<string, string>;
export function expertItemLabel(kind: unknown): string;

export function formatManifestJson(manifest: unknown): string;
export function expertContextLines(info?: {
  kind?: unknown;
  id?: unknown;
  title?: unknown;
  version?: unknown;
  templateId?: unknown;
  templateVersion?: unknown;
}): [string, string][];
export function expertItemsList(items?: unknown): string[];

export interface ExpertBlock {
  heading: string;
  text: string;
}

export interface ExpertTarget {
  tab: 'functions' | 'actions' | 'indexes' | 'mcp';
  ref: number | string;
}

export interface ExpertConnection {
  id: number | string;
  name: string;
  base_url: string;
  allow_private: boolean;
  timeout_ms: number | null;
  description: string;
  headers: Record<string, string> | null;
  enabled: boolean;
}

export interface ExpertEntry {
  name: string;
  blocks: ExpertBlock[];
  target: ExpertTarget | null;
  connectionId?: number | string | null;
  connection?: ExpertConnection | null;
}

export interface ExpertSection {
  key: string;
  title: string;
  entries: ExpertEntry[];
}

export interface ExpertModel {
  manifestJson: string;
  items: string[];
  sections: ExpertSection[];
}

export function expertSections(input?: {
  kind?: unknown;
  id?: unknown;
  manifest?: Record<string, unknown> | null;
  live?: {
    functions?: Record<string, unknown>[];
    actions?: Record<string, unknown>[];
    httpConnections?: Record<string, unknown>[];
    servers?: Record<string, unknown>[];
    indexes?: Record<string, unknown>[];
  } | null;
  items?: unknown;
}): ExpertModel;
