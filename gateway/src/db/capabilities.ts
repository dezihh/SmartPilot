// DB-seitige Helfer fuer Faehigkeiten: bestehende Namenskandidaten fuer die
// Kollisions-/Aehnlichkeitspruefung und die Listenansicht.
import { getDb } from './schema.js';
import { getInstalledPackage, listInstalledPackages, listPackageItems, maskInstalledPackageParams, parseStoredManifest } from './packages.js';
import { listActions } from './actions.js';
import { listFunctions } from './functions.js';
import { compareSemver, normalizeRules, type PackageRules } from '../core/packages.js';
import type { InstalledPackageRow } from './packages.js';
import type { NameCandidate } from '../core/capabilities.js';

export function parseCapabilityRules(raw: string | null): PackageRules | null {
  let parsed: unknown = {};
  if (raw) {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  const res = normalizeRules(parsed);
  return res.ok ? res.rules : null;
}

// Besitzende Faehigkeit eines Vorgangs/einer Funktion (package_items ->
// packages.kind='capability'). Mehrdeutig oder fremd -> null (globaler Fallback).
export function capabilityIdForItem(kind: 'action' | 'function', name: string): string | null {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT p.id AS id FROM package_items pi
       JOIN packages p ON p.id = pi.package_id
       WHERE p.kind = 'capability' AND pi.kind = ? AND pi.name = ?
       ORDER BY p.id`
    )
    .all(kind, name) as { id: string }[];
  return rows.length === 1 ? rows[0]!.id : null;
}

// Alle vorhandenen Faehigkeits-Titel, Vorgangs-/Funktionsnamen und Trigger.
// Beim Bearbeiten wird die eigene Faehigkeit ausgenommen (kein Selbstvergleich).
export function existingNameCandidates(excludeCapabilityId?: string): NameCandidate[] {
  const out: NameCandidate[] = [];
  for (const row of listInstalledPackages()) {
    if (row.kind !== 'capability' || row.id === excludeCapabilityId) continue;
    const manifest = row.manifest ? parseStoredManifest(row.manifest) : null;
    out.push({ kind: 'capability', value: row.title ?? manifest?.name ?? row.id, id: row.id });
  }
  let ownActions = new Set<string>();
  let ownFunctions = new Set<string>();
  if (excludeCapabilityId) {
    const items = listPackageItems(excludeCapabilityId);
    ownActions = new Set(items.filter((i) => i.kind === 'action').map((i) => i.name));
    ownFunctions = new Set(items.filter((i) => i.kind === 'function').map((i) => i.name));
  }
  for (const action of listActions(false)) {
    if (excludeCapabilityId && ownActions.has(action.name)) continue;
    out.push({ kind: 'action', value: action.name, id: action.name });
    const owner = `action:${action.name}`;
    for (const phrase of action.triggers) {
      out.push({ kind: 'trigger', value: phrase, owner });
    }
  }
  for (const fn of listFunctions(false)) {
    if (excludeCapabilityId && ownFunctions.has(fn.name)) continue;
    out.push({ kind: 'function', value: fn.name });
  }
  return out;
}

export interface CapabilityView {
  id: string;
  kind: 'capability';
  title: string;
  template_id: string | null;
  enabled: boolean;
  attention: number;
  rules: PackageRules | null;
  rules_raw: string | null;
  version: string;
  source: string;
  installed_at: string;
  params: string;
  items: { kind: string; name: string; hash: string }[];
  template_installed: boolean;
  template_version: string | null;
  template_title: string | null;
  template_update_available: boolean;
}

const SEMVER_RE = /^\d+\.\d+\.\d+$/;

// Update-Hinweis nur, wenn der gespeicherte Snapshot lesbar ist, zu row.version
// passt und die installierte Vorlage eine gueltige, echt hoehere Version hat.
function templateUpdateAvailable(
  row: InstalledPackageRow,
  templateOk: InstalledPackageRow | null
): boolean {
  if (!templateOk) return false;
  const snapshot = row.manifest ? parseStoredManifest(row.manifest) : null;
  if (!snapshot || typeof snapshot.version !== 'string' || snapshot.version.trim() === '') return false;
  if (!SEMVER_RE.test(row.version) || !SEMVER_RE.test(templateOk.version)) return false;
  if (snapshot.version !== row.version) return false;
  return compareSemver(templateOk.version, row.version) > 0;
}

function capabilityView(row: InstalledPackageRow): CapabilityView {
  const template = row.template_id ? getInstalledPackage(row.template_id) : undefined;
  const templateOk = template && template.kind === 'template' ? template : null;
  return {
    id: row.id,
    kind: 'capability',
    title: row.title ?? parseStoredManifest(row.manifest ?? '{}')?.name ?? row.id,
    template_id: row.template_id,
    enabled: row.enabled !== 0,
    attention: row.attention,
    rules: parseCapabilityRules(row.rules),
    rules_raw: row.rules,
    version: row.version,
    source: row.source,
    installed_at: row.installed_at,
    params: maskInstalledPackageParams(row),
    items: listPackageItems(row.id).map((i) => ({ kind: i.kind, name: i.name, hash: i.content_hash })),
    template_installed: templateOk !== null,
    template_version: templateOk?.version ?? null,
    template_title: templateOk?.title ?? null,
    template_update_available: templateUpdateAvailable(row, templateOk),
  };
}

export function listCapabilities(): CapabilityView[] {
  return getDb()
    .prepare("SELECT * FROM packages WHERE kind = 'capability' ORDER BY id")
    .all()
    .map((row) => capabilityView(row as InstalledPackageRow));
}
