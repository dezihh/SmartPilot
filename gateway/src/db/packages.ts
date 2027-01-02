import { getDb } from './schema.js';
import type {
  PackageManifest,
  PackageServer,
  PackageFunction,
  PackageAction,
  PackageHttpConnection,
} from '../core/packages.js';
import {
  substituteManifest,
  manifestDangerous,
  manifestHash,
  validateStoredManifest as validateManifest,
  dangerSignature,
  isSecretParam,
  derivePackageKind,
  substituteTemplateCap,
  templateKeepKeys,
  isCapabilityOnlyParam,
  normalizeRules,
  resolveRuleActions,
  usesTriggersPlaceholder,
  type PackageKind,
  type PackageRules,
} from '../core/packages.js';
import { getSetting, setSetting } from './settings.js';
import { isPrivateHost } from '../core/ssrf.js';
import { hashContent, actionContentNew, serverContentNew, normalizeHeaders, type ActionHashRow, type ServerHashRow } from './itemHash.js';


export interface InstalledPackageRow {
  id: string;
  version: string;
  source: string;
  registry_url: string | null;
  params: string; // JSON ohne Secret-Werte
  /** Unsubstituiertes Manifest (JSON) fuer die Konfigurationsansicht. */
  manifest: string | null;
  manifest_hash: string;
  enabled: number;
  installed_at: string;
  /** driver | template | capability */
  kind: PackageKind;
  /** Herkunfts-Vorlage einer Faehigkeit. */
  template_id: string | null;
  /** Anzeigename der Vorlage/Faehigkeit. */
  title: string | null;
  /** Regeln als JSON (Vorgabe der Vorlage bzw. Auswahl der Faehigkeit). */
  rules: string | null;
  /** Hinweismarkierung (z.B. neuere Vorlage vorhanden), 0/1. */
  attention: number;
}

export interface PackageItemRow {
  package_id: string;
  kind: string; // server | function | action | index | allowTools
  name: string;
  row_id: number | null;
  content_hash: string;
}

export function listInstalledPackages(): InstalledPackageRow[] {
  return getDb().prepare('SELECT * FROM packages ORDER BY id').all() as InstalledPackageRow[];
}

export function getInstalledPackage(id: string): InstalledPackageRow | undefined {
  return getDb().prepare('SELECT * FROM packages WHERE id = ?').get(id) as InstalledPackageRow | undefined;
}

// Paket aktivieren/deaktivieren (Item-Zeilen bleiben unveraendert; der
// Paket-Filter sperrt sie zentral). Liefert false fuer unbekannte IDs.
export function setPackageEnabled(id: string, enabled: boolean): boolean {
  const info = getDb().prepare('UPDATE packages SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
  return info.changes > 0;
}

// Hinweismarkierung (attention) setzen/zuruecksetzen, z. B. nach einem
// Treiber-Update (betroffene Faehigkeiten) oder "erledigt".
export function setPackageAttention(id: string, attention: boolean | number): boolean {
  const info = getDb().prepare('UPDATE packages SET attention = ? WHERE id = ?').run(attention ? 1 : 0, id);
  return info.changes > 0;
}

export function listPackageItems(id: string): PackageItemRow[] {
  return getDb().prepare('SELECT * FROM package_items WHERE package_id = ? ORDER BY kind, name').all(id) as PackageItemRow[];
}

export function listAllPackageItems(): PackageItemRow[] {
  return getDb().prepare('SELECT * FROM package_items ORDER BY package_id, kind, name').all() as PackageItemRow[];
}

export interface CapabilityManifestNameView {
  id: string;
  name: string;
  servers: { name: string }[];
  httpConnections: { name: string }[];
  functions: { name: string }[];
  actions: { name: string }[];
  indexes: { key: string }[];
  allowTools: string[];
}

// Namens-Ansicht einer Alt-Faehigkeit ohne lesbares Manifest, damit die
// Experten-Sicht Abschnitte und Editor-Ziele findet. Enthaelt nur Namen aus
// package_items, keine Inhalte, und darf nie gespeichert oder an
// installPackage/substituteManifest gegeben werden.
export function capabilityManifestNameView(pkg: InstalledPackageRow): CapabilityManifestNameView {
  const items = listPackageItems(pkg.id);
  const named = (kind: string): { name: string }[] =>
    items.filter((i) => i.kind === kind).map((i) => ({ name: i.name }));
  return {
    id: pkg.id,
    name: pkg.title ?? pkg.id,
    servers: named('server'),
    httpConnections: named('httpConnection'),
    functions: named('function'),
    actions: named('action'),
    indexes: items
      .filter((i) => i.kind === 'index')
      .map((i) => ({
        key:
          i.name === 'entity_index'
            ? ''
            : i.name.startsWith('entity_index_')
              ? i.name.slice('entity_index_'.length)
              : i.name,
      })),
    allowTools: items
      .filter((i) => i.kind === 'allowTools')
      .flatMap((i) => i.name.split(',').map((t) => t.trim()).filter(Boolean)),
  };
}

// Legacy-PATCH: aktualisiert nur Titel und/oder Regeln. Manifest, Hash,
// Parameter und Items bleiben unberuehrt.
export function updateCapabilityTitleRules(
  id: string,
  fields: { title?: string; rules?: PackageRules }
): boolean {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (fields.title !== undefined) {
    sets.push('title = ?');
    values.push(fields.title);
  }
  if (fields.rules !== undefined) {
    sets.push('rules = ?');
    values.push(JSON.stringify(fields.rules));
  }
  if (!sets.length) return getInstalledPackage(id) !== undefined;
  values.push(id);
  const info = getDb().prepare(`UPDATE packages SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  return info.changes > 0;
}

export interface PackageDependents {
  /** Eigene Artefakte, die beim Deaktivieren gesperrt werden. */
  stops: { kind: string; name: string }[];
  /** Geteilte Artefakte, die aktiv bleiben, solange ein anderes aktives Paket sie besitzt. */
  shared: { kind: string; name: string; packages: string[] }[];
  /** Eigene Vorgaenge, die Funktionen/Tools des Pakets referenzieren. */
  dependents: { action: string; via: 'function_ref' | 'mcp.call'; target: string }[];
}

const DEPENDENT_RUNTIME_KINDS = new Set(['server', 'function', 'action', 'httpConnection', 'index']);

// Abhaengigkeiten eines installierten Pakets fuer die Deaktivieren-Warnung.
// Geteilte Items bleiben aktiv, wenn ein anderes aktives Paket sie ebenfalls
// besitzt; sonst werden sie gesperrt.
export function packageDependents(id: string): PackageDependents {
  const db = getDb();
  const allItems = listPackageItems(id);
  const runtimeItems = allItems.filter((i) => DEPENDENT_RUNTIME_KINDS.has(i.kind));
  const stops: PackageDependents['stops'] = [];
  const shared: PackageDependents['shared'] = [];
  for (const item of runtimeItems) {
    const others = db
      .prepare(
        `SELECT p.id AS id, p.enabled AS enabled FROM package_items pi
         JOIN packages p ON p.id = pi.package_id
         WHERE pi.kind = ? AND pi.name = ? AND pi.package_id != ? ORDER BY p.id`
      )
      .all(item.kind, item.name, id) as { id: string; enabled: number }[];
    const activeOthers = others.filter((o) => o.enabled === 1).map((o) => o.id);
    if (activeOthers.length) shared.push({ kind: item.kind, name: item.name, packages: activeOthers });
    else stops.push({ kind: item.kind, name: item.name });
  }
  const ownFunctions = new Set(runtimeItems.filter((i) => i.kind === 'function').map((i) => i.name));
  const ownActions = new Set(runtimeItems.filter((i) => i.kind === 'action').map((i) => i.name));
  const allowToolsItem = allItems.find((i) => i.kind === 'allowTools');
  const allowTools = allowToolsItem
    ? new Set(allowToolsItem.name.split(',').map((t) => t.trim()).filter(Boolean))
    : null;
  const dependents: PackageDependents['dependents'] = [];
  const seen = new Set<string>();
  const addDependent = (action: string, via: 'function_ref' | 'mcp.call', target: string): void => {
    const key = `${action}:${via}:${target}`;
    if (seen.has(key)) return;
    seen.add(key);
    dependents.push({ action, via, target });
  };
  if (ownActions.size) {
    const actionRows = db
      .prepare('SELECT name, function_ref, template FROM actions ORDER BY id')
      .all() as { name: string; function_ref: string | null; template: string | null }[];
    for (const action of actionRows) {
      if (!ownActions.has(action.name)) continue;
      if (action.function_ref && ownFunctions.has(action.function_ref)) {
        addDependent(action.name, 'function_ref', action.function_ref);
      }
      if (action.template) {
        for (const hit of action.template.matchAll(/\bmcp\.call\(\s*['"]([a-zA-Z0-9_-]+)['"]/g)) {
          const tool = hit[1]!;
          if (!allowTools || allowTools.has(tool)) addDependent(action.name, 'mcp.call', tool);
        }
      }
    }
  }
  return { stops, shared, dependents };
}

// Server-Row-Content aus Manifest-Server (fuer Hash + Upsert identisch).
function serverContent(s: PackageServer): Record<string, unknown> {
  return {
    name: s.name,
    url: s.transport === 'http' ? (s.url ?? '') : '',
    auth_token: s.auth_token ?? null,
    transport: s.transport,
    command: s.transport === 'stdio' ? (s.command ?? '') : null,
    args: s.transport === 'stdio' && s.args?.length ? JSON.stringify(s.args) : null,
    env: s.transport === 'stdio' && s.env ? JSON.stringify(s.env) : null,
    npm_spec: s.transport === 'stdio' ? (s.npmSpec ?? null) : null,
    headers: s.transport === 'http' ? normalizeHeaders(s.headers) : null,
    inventory_prompt: s.inventory_prompt ?? null,
    side_effect: s.sideEffect === 'read' ? 'read' : 'write',
    enabled: s.enabled === false ? 0 : 1,
  };
}

function functionContent(f: PackageFunction): Record<string, unknown> {
  return {
    name: f.name,
    description: f.description ?? null,
    template: f.template,
    parameters: typeof f.parameters === 'object' && f.parameters ? JSON.stringify(f.parameters) : (f.parameters ?? null),
    budget: f.budget ?? 1,
    inventory_prompt: f.inventory_prompt ?? null,
    side_effect: f.sideEffect === 'read' ? 'read' : 'write',
    enabled: 1,
  };
}

function actionContent(a: PackageAction): Record<string, unknown> {
  return {
    name: a.name,
    mode: a.mode,
    trigger_phrases: a.trigger_phrases === undefined ? null : JSON.stringify(a.trigger_phrases),
    fuzzy_threshold: a.fuzzy_threshold ?? null,
    system_prompt: a.system_prompt ?? null,
    template: a.template ?? null,
    function_ref: a.function_ref ?? null,
    function_args:
      a.function_args === undefined ? null : typeof a.function_args === 'string' ? a.function_args : JSON.stringify(a.function_args),
    tools: a.tools === undefined ? null : JSON.stringify(a.tools),
    enabled: a.enabled === false ? 0 : 1,
    side_effect: a.side_effect === 'read' ? 'read' : 'write',
    confirm: a.confirm === true ? 1 : 0,
    tool_params: a.tool_params === undefined ? null : JSON.stringify(a.tool_params),
  };
}

function httpConnectionContent(c: PackageHttpConnection): Record<string, unknown> {
  return {
    name: c.name,
    base_url: c.baseUrl,
    headers: c.headers && Object.keys(c.headers).length ? normalizeHeaders(c.headers) : null,
    allow_private: c.allowPrivate ? 1 : 0,
    timeout_ms: c.timeoutMs ?? null,
    description: c.description ?? null,
    enabled: c.enabled === false ? 0 : 1,
  };
}

function httpConnectionRowContent(name: string): Record<string, unknown> | null {
  const row = getDb().prepare('SELECT * FROM http_connections WHERE name = ?').get(name) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return {
    name: row.name,
    base_url: row.base_url,
    headers: row.headers,
    allow_private: row.allow_private,
    timeout_ms: row.timeout_ms,
    description: row.description,
    enabled: row.enabled,
  };
}

export interface PackageReport {
  created: string[];
  updated: string[];
  unchanged: string[];
  /** Items, die der Nutzer lokal geaendert hat (aktueller Stand != Paket-Stand). */
  conflicts: string[];
  /** Items, die auf Wunsch lokal behalten wurden (Install-Entscheidung 'keep'). */
  kept: string[];
  /** Verwaiste Items, die aus dem neuen Manifest entfernt und geloescht wurden. */
  removed: string[];
  /** Verwaiste Items, die wegen lokaler Aenderung erhalten blieben. */
  keptLocal: string[];
  /** Verwaiste Items, die andere Pakete noch nutzen und deshalb blieben. */
  keptShared: string[];
  /** Lokal geloeschte Paket-Items, die wiederhergestellt wurden. */
  restored: string[];
  dangerous: boolean;
  dangerousItems: string[];
  infoItems: string[];
  /** true, wenn ein stdio-Server ein npm_spec mitbringt -> Container-Neustart noetig. */
  restartRequired: boolean;
  /** Namen der stdio-Server mit npm_spec. */
  npmServers: string[];
}

export interface DiffField {
  field: string;
  from: unknown;
  to: unknown;
}
export interface DiffItem {
  key: string;
  kind: string;
  name: string;
  status: 'new' | 'changed' | 'unchanged' | 'conflict' | 'removed' | 'restored';
  fields: DiffField[];
}

class DryRunSignal extends Error {}

// Harte Namens-/ID-Kollision (Capability-Anlage, strikter Modus). Die Route
// bildet das auf HTTP 409 ab.
export class PackageConflictError extends Error {
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = 'PackageConflictError';
  }
}

// Fehlende Gefahren-Bestaetigung (dangerous_ack). Die Konfig-Route liefert den
// stabilen Code `dangerous_ack` mit, damit die UI gezielt die Checkbox zeigt.
export class DangerAckRequiredError extends Error {
  readonly code = 'dangerous_ack';
  constructor(message = 'Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)') {
    super(message);
    this.name = 'DangerAckRequiredError';
  }
}

export interface CapabilityInstallMeta {
  templateId: string;
  title: string;
  rules: PackageRules;
  /** Roh-Snapshot der Vorlage (mit ${cap}/${param}) fuer spaetere Bearbeitung. */
  snapshot: PackageManifest;
}

// Aktueller DB-Inhalt eines Paket-Items (null, wenn die Zeile fehlt).
function currentItemContent(kind: string, name: string): unknown {
  if (kind === 'server') return serverRowContent(name);
  if (kind === 'function') return functionRowContent(name);
  if (kind === 'action') return actionRowContent(name);
  if (kind === 'httpConnection') return httpConnectionRowContent(name);
  if (kind === 'index') {
    const raw = getSetting(name);
    if (raw === undefined) return null;
    try { return JSON.parse(raw); } catch { return raw; }
  }
  return null;
}

// Items mit lokaler Abweichung: der aktuelle DB-Stand (Server/Funktion/Index)
// weicht vom zuletzt vom Paket gesetzten Inhalt (package_items.content_hash) ab.
// Nur solche Items brauchen beim (Re-)Install eine Entscheidung.
export function conflictItems(packageId: string): string[] {
  const conflicts: string[] = [];
  for (const item of listPackageItems(packageId)) {
    if (item.kind === 'allowTools') continue;
    const content = currentItemContent(item.kind, item.name);
    if (content === null) continue; // Zeile fehlt -> wird neu angelegt, kein Konflikt
    if (hashContent(item.kind, item.name, content) !== item.content_hash) conflicts.push(`${item.kind}:${item.name}`);
  }
  return conflicts;
}

// Lokale Zeilen mit demselben Namen, die NICHT von diesem Paket stammen
// (Issue #25): Ein Install wuerde sie sonst ohne Rueckfrage ueberschreiben.
// Getrennt von conflictItems, weil dort nur paket-eigene Zeilen geprueft werden.
export function localCollisions(m: PackageManifest, opts: { capability?: boolean } = {}): string[] {
  if (!opts.capability && derivePackageKind(m) === 'template') return [];
  const owned = new Set(listPackageItems(m.id).map((i) => `${i.kind}:${i.name}`));
  const out: string[] = [];
  const check = (kind: 'server' | 'function' | 'action' | 'httpConnection', name: string, current: unknown): void => {
    const key = `${kind}:${name}`;
    if (!owned.has(key) && current != null) out.push(key);
  };
  for (const s of m.servers ?? []) check('server', s.name, serverRowContent(s.name));
  for (const c of m.httpConnections ?? []) check('httpConnection', c.name, httpConnectionRowContent(c.name));
  for (const f of m.functions ?? []) check('function', f.name, functionRowContent(f.name));
  for (const a of m.actions ?? []) check('action', a.name, actionRowContent(a.name));
  for (const ix of m.indexes ?? []) {
    const settingKey = ix.key ? `entity_index_${ix.key}` : 'entity_index';
    const key = `index:${settingKey}`;
    if (!owned.has(key) && getSetting(settingKey) !== undefined) out.push(key);
  }
  return out;
}

const MASKED_DIFF_FIELDS = new Set(['auth_token', 'env']);
// Header-Werte sind potenziell geheim: im Diff nur die Namen zeigen.
function headerNames(v: unknown): string | null {
  if (v == null) return null;
  try {
    const o = typeof v === 'string' ? (JSON.parse(v) as unknown) : v;
    if (o && typeof o === 'object' && !Array.isArray(o)) return Object.keys(o as Record<string, unknown>).join(', ') || '(keine)';
  } catch {
    return '***';
  }
  return '***';
}
function isParamDependent(v: unknown): boolean {
  return typeof v === 'string' && v.includes('${');
}

// Secret-Werte (auch JSON-escaped) fuer die Diff-Anzeige unkenntlich machen.
function secretNeedles(values: string[]): string[] {
  const out = new Set<string>();
  for (const v of values) {
    if (!v) continue;
    out.add(v);
    const escaped = JSON.stringify(v).slice(1, -1);
    if (escaped) out.add(escaped);
  }
  return [...out].sort((a, b) => b.length - a.length);
}
function maskSecrets(v: unknown, secrets: string[]): unknown {
  if (!secrets.length) return v;
  if (typeof v === 'string') {
    let out = v;
    for (const s of secrets) out = out.split(s).join('***');
    return out;
  }
  if (Array.isArray(v)) return v.map((x) => maskSecrets(x, secrets));
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, val]) => [k, maskSecrets(val, secrets)])
    );
  }
  return v;
}

// Feld-Diff Ziel (bereits substituiertes Manifest) vs aktueller DB-Stand.
// Secrets werden maskiert; Platzhalter sind zu diesem Zeitpunkt aufgeloest.
function diffFields(target: Record<string, unknown>, current: Record<string, unknown>, secrets: string[] = []): DiffField[] {
  const out: DiffField[] = [];
  for (const field of Object.keys(target)) {
    const to = target[field];
    const from = current[field];
    if (isParamDependent(to) || isParamDependent(from)) continue;
    if (JSON.stringify(to) === JSON.stringify(from)) continue;
    if (field === 'headers') {
      out.push({ field, from: headerNames(from), to: headerNames(to) });
      continue;
    }
    const mask = MASKED_DIFF_FIELDS.has(field);
    out.push({
      field,
      from: mask && from != null ? '***' : maskSecrets(from, secrets),
      to: mask && to != null ? '***' : maskSecrets(to, secrets),
    });
  }
  return out;
}

// Vorschau (kein Schreiben): je Item Status + geaenderte Felder. Parameter
// (bestehende + neue) loesen ${...}-Platzhalter auf, damit echte Aenderungen
// sichtbar sind; Secrets bleiben maskiert.
export function packageDiff(m: PackageManifest, values: Record<string, string> = {}): DiffItem[] {
  // Vorlagen legen keine Artefakte an; es gibt nichts zu diffen.
  if (derivePackageKind(m) === 'template') return [];
  const existing = existingParams(m.id, m);
  const params: Record<string, string> = {};
  for (const p of m.params ?? []) {
    const provided = values[p.key];
    const prev = existing[p.key];
    if (provided != null && String(provided).trim() !== '') params[p.key] = String(provided);
    else if (prev != null && prev !== '') params[p.key] = prev;
    else if (p.default !== undefined) params[p.key] = p.default;
    else params[p.key] = prev ?? '';
  }
  for (const [k, v] of Object.entries(values)) if (params[k] === undefined) params[k] = String(v);
  let applied: PackageManifest = m;
  try {
    applied = substituteManifest(m, params);
  } catch {
    // Fehlende Platzhalter: Vorschau bleibt roh (diffFields ueberspringt ${...}).
  }
  const secretValues: string[] = [];
  for (const p of m.params ?? []) {
    if (!isSecretParam(p)) continue;
    for (const v of [params[p.key], values[p.key], existing[p.key]]) {
      if (typeof v === 'string' && v) secretValues.push(v);
    }
  }
  // Auch Secrets aus dem frueheren Manifest maskieren (falls der Parameter
  // im neuen Manifest umbenannt/entfernt wurde).
  const storedPkg = getInstalledPackage(m.id);
  const oldManifest = storedPkg?.manifest ? parseStoredManifest(storedPkg.manifest) : null;
  if (oldManifest) {
    const oldValues = existingParams(m.id, oldManifest);
    for (const p of oldManifest.params ?? []) {
      if (!isSecretParam(p)) continue;
      const v = oldValues[p.key];
      if (typeof v === 'string' && v) secretValues.push(v);
    }
  }
  const secrets = secretNeedles(secretValues);

  const conflicts = new Set(conflictItems(m.id));
  const oldItems = listPackageItems(m.id);
  const ownedKeys = new Set(oldItems.map((i) => `${i.kind}:${i.name}`));
  const presentKeys = new Set<string>();
  const out: DiffItem[] = [];
  const add = (kind: 'server' | 'function' | 'action' | 'httpConnection', name: string, target: Record<string, unknown>, current: Record<string, unknown> | null): void => {
    const key = `${kind}:${name}`;
    presentKeys.add(key);
    if (current == null) {
      out.push({ key, kind, name, status: ownedKeys.has(key) ? 'restored' : 'new', fields: diffFields(target, {}, secrets) });
      return;
    }
    const fields = diffFields(target, current, secrets);
    const status: DiffItem['status'] = conflicts.has(key) ? 'conflict' : fields.length ? 'changed' : 'unchanged';
    out.push({ key, kind, name, status, fields });
  };
  for (const s of applied.servers ?? []) add('server', s.name, serverContent(s), serverRowContent(s.name));
  for (const c of applied.httpConnections ?? []) add('httpConnection', c.name, httpConnectionContent(c), httpConnectionRowContent(c.name));
  for (const f of applied.functions ?? []) add('function', f.name, functionContent(f), functionRowContent(f.name));
  for (const a of applied.actions ?? []) add('action', a.name, actionContent(a), actionRowContent(a.name));
  for (const ix of applied.indexes ?? []) {
    const key = ix.key ? `entity_index_${ix.key}` : 'entity_index';
    const itemKey = `index:${key}`;
    presentKeys.add(itemKey);
    const stored = getSetting(key);
    let current: unknown = null;
    if (stored !== undefined) {
      try { current = JSON.parse(stored); } catch { current = stored; }
    }
    const currentObj =
      current && typeof current === 'object' && !Array.isArray(current) ? (current as Record<string, unknown>) : null;
    const fields = currentObj ? diffFields(ix.config, currentObj, secrets) : [];
    const status: DiffItem['status'] =
      current == null
        ? ownedKeys.has(itemKey)
          ? 'restored'
          : 'new'
        : conflicts.has(itemKey)
          ? 'conflict'
          : JSON.stringify(ix.config) === JSON.stringify(current)
            ? 'unchanged'
            : 'changed';
    out.push({ key: itemKey, kind: 'index', name: key, status, fields });
  }
  if (applied.allowTools?.length) presentKeys.add(`allowTools:${applied.allowTools.join(',')}`);
  // Items aus dem installierten Manifest/Provenienz, die das neue Manifest
  // nicht mehr enthaelt.
  for (const item of oldItems) {
    const key = `${item.kind}:${item.name}`;
    if (presentKeys.has(key)) continue;
    // Allowlist wird beim Install vereinigt; nur ohne neue Allowlist entfernt.
    if (item.kind === 'allowTools' && applied.allowTools?.length) continue;
    out.push({ key, kind: item.kind, name: item.name, status: 'removed', fields: [] });
  }
  return out;
}

const ONLY_PLACEHOLDER = /^\$\{([a-z0-9_]+)\}$/;
function placeholderKey(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(ONLY_PLACEHOLDER);
  return m?.[1] ?? null;
}

// Gespeichertes Manifest parsen. Ungueltige Daten liefern null, damit die
// Konfigurationsansicht sauber auf die Registry ausweichen kann.
export function parseStoredManifest(raw: string): PackageManifest | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = validateManifest(parsed);
    return result.ok ? result.manifest : null;
  } catch {
    return null;
  }
}

// Bestehende Parameterwerte einer installierten Instanz rekonstruieren, damit
// ein Reinstall sie ohne erneute Eingabe beibehalten kann. Nicht-geheime Werte
// kommen aus packages.params; Secrets werden aus den aufgeloesten Artefakten
// (Server-, Verbindungs-, Funktions-, Vorgangs- und Index-Felder) zurueckgemappt
// (Feld == "${param}").
export function existingParams(id: string, m: PackageManifest): Record<string, string> {
  const out: Record<string, string> = {};
  const pkg = getInstalledPackage(id);
  const secretKeys = new Set((m.params ?? []).filter((p) => isSecretParam(p)).map((p) => p.key));
  if (pkg?.params) {
    try {
      const stored = JSON.parse(pkg.params) as Record<string, string>;
      for (const [k, v] of Object.entries(stored)) {
        // Leere Werte behalten: substituteManifest braucht jeden Platzhalter.
        // Ein fehlender leerer Parameter liess das Speichern der Konfiguration
        // mit "Platzhalter ... hat keinen Wert" scheitern.
        if (!secretKeys.has(k) && v !== '(gesetzt)') out[k] = typeof v === 'string' ? v : String(v ?? '');
      }
    } catch {
      // defekte params: ignorieren
    }
  }
  const map = (raw: unknown, resolved: unknown): void => {
    const key = placeholderKey(raw);
    // Gespeicherte Nicht-Secret-Parameter (packages.params) haben Vorrang;
    // Artefakt-Zeilen fuellen nur fehlende Keys (v. a. Secrets) nach. Sonst
    // wuerde z. B. ein lokal editierter Aktions-Prompt den Parameterwert beim
    // naechsten PATCH ueberschreiben.
    if (key && typeof resolved === 'string' && resolved && out[key] === undefined) out[key] = resolved;
  };
  // Struktureller Rueckweg fuer verschachtelte Artefakte (Arrays/Objekte):
  // exakte "${param}"-Blaetter gegen den aufgeloesten DB-Stand mappen.
  const reverse = (raw: unknown, resolved: unknown): void => {
    if (typeof raw === 'string') {
      map(raw, resolved);
      return;
    }
    if (Array.isArray(raw)) {
      const resolvedArray = Array.isArray(resolved) ? resolved : [];
      raw.forEach((item, i) => reverse(item, resolvedArray[i]));
      return;
    }
    if (raw && typeof raw === 'object') {
      const resolvedObj =
        resolved && typeof resolved === 'object' && !Array.isArray(resolved) ? (resolved as Record<string, unknown>) : {};
      for (const [k, v] of Object.entries(raw)) reverse(v, resolvedObj[k]);
    }
  };
  const parseJson = (raw: string | null | undefined): unknown => {
    if (raw == null) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw;
    }
  };
  const parseObject = (raw: string | null | undefined): Record<string, string> => {
    const parsed = parseJson(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  };
  // Nur Artefakte, die dieses Paket installiert hat (kein Rueckgriff auf
  // gleichnamige Zeilen anderer Pakete).
  const items = listPackageItems(id);
  const ownedServers = new Set(items.filter((i) => i.kind === 'server').map((i) => i.name));
  for (const s of m.servers ?? []) {
    if (!ownedServers.has(s.name)) continue;
    const row = getDb()
      .prepare('SELECT url, auth_token, command, env, headers FROM mcp_servers WHERE name = ?')
      .get(s.name) as { url: string | null; auth_token: string | null; command: string | null; env: string | null; headers: string | null } | undefined;
    if (!row) continue;
    map(s.url, row.url);
    map(s.auth_token, row.auth_token);
    map(s.command, row.command);
    if (s.env) {
      const renv = parseObject(row.env);
      for (const [k, v] of Object.entries(s.env)) map(v, renv[k] ?? null);
    }
    if (s.headers) {
      const rheaders = parseObject(row.headers);
      for (const [name, value] of Object.entries(s.headers)) map(value, rheaders[name] ?? null);
    }
  }
  const ownedConnections = new Set(items.filter((i) => i.kind === 'httpConnection').map((i) => i.name));
  for (const c of m.httpConnections ?? []) {
    if (!ownedConnections.has(c.name)) continue;
    const row = getDb()
      .prepare('SELECT base_url, headers FROM http_connections WHERE name = ?')
      .get(c.name) as { base_url: string | null; headers: string | null } | undefined;
    if (!row) continue;
    map(c.baseUrl, row.base_url);
    if (c.headers) {
      const rheaders = parseObject(row.headers);
      for (const [name, value] of Object.entries(c.headers)) map(value, rheaders[name] ?? null);
    }
  }
  const ownedFunctions = new Set(items.filter((i) => i.kind === 'function').map((i) => i.name));
  for (const f of m.functions ?? []) {
    if (!ownedFunctions.has(f.name)) continue;
    const row = getDb()
      .prepare('SELECT description, template, parameters, inventory_prompt FROM tpl_functions WHERE name = ?')
      .get(f.name) as { description: string | null; template: string | null; parameters: string | null; inventory_prompt: string | null } | undefined;
    if (!row) continue;
    reverse(f.description, row.description);
    reverse(f.template, row.template);
    reverse(f.parameters, parseJson(row.parameters));
    reverse(f.inventory_prompt, row.inventory_prompt);
  }
  const ownedActions = new Set(items.filter((i) => i.kind === 'action').map((i) => i.name));
  for (const a of m.actions ?? []) {
    if (!ownedActions.has(a.name)) continue;
    const row = getDb()
      .prepare('SELECT trigger_phrases, system_prompt, template, function_ref, function_args, tools, tool_params FROM actions WHERE name = ?')
      .get(a.name) as Record<string, string | null> | undefined;
    if (!row) continue;
    // mode_from_rules-Aktionen und ${triggers}-Aktionen (auch ohne Marker,
    // z. B. mode llm): kein Rueckwaerts-Mapping der Trigger (sonst wuerde
    // ${triggers} auf die erste Phrase gekuerzt); packages.params ist die
    // Quelle.
    if (a.mode_from_rules !== true && !usesTriggersPlaceholder(a)) {
      reverse(a.trigger_phrases, parseJson(row.trigger_phrases));
    }
    reverse(a.system_prompt, row.system_prompt);
    reverse(a.template, row.template);
    reverse(a.function_ref, row.function_ref);
    reverse(a.function_args, parseJson(row.function_args));
    reverse(a.tools, parseJson(row.tools));
    reverse(a.tool_params, parseJson(row.tool_params));
  }
  const ownedIndexes = new Set(items.filter((i) => i.kind === 'index').map((i) => i.name));
  for (const ix of m.indexes ?? []) {
    const settingKey = ix.key ? `entity_index_${ix.key}` : 'entity_index';
    if (!ownedIndexes.has(settingKey)) continue;
    const stored = getSetting(settingKey);
    if (stored === undefined) continue;
    reverse(ix.config, parseJson(stored));
  }
  // Jeder deklarierte Parameter muss einen String haben (auch ''), sonst
  // scheitert substituteManifest beim Rebuild der alten Manifest-Version.
  for (const p of m.params ?? []) if (out[p.key] === undefined) out[p.key] = '';
  return out;
}

// Gespeicherte Paket-Parameter fuer API-Liste/Backup maskieren: Secret-Werte
// (secret:true oder type:password) erscheinen nie im Klartext - auch nicht bei
// Altdaten, die vor der Typ-Regel noch im Klartext abgelegt wurden.
export function maskInstalledPackageParams(pkg: InstalledPackageRow): string {
  let values: Record<string, string>;
  try {
    values = pkg.params ? (JSON.parse(pkg.params) as Record<string, string>) : {};
  } catch {
    return pkg.params;
  }
  const manifest = pkg.manifest ? parseStoredManifest(pkg.manifest) : null;
  // Fail-closed: ohne lesbares Manifest ist bei einer Faehigkeit nicht
  // bekannt, welche Parameter Secrets tragen. Jeden nichtleeren Wert maskieren.
  if (!manifest && pkg.kind === 'capability') {
    for (const key of Object.keys(values)) {
      const v = values[key];
      if (v !== '' && v !== null && v !== undefined) values[key] = '(gesetzt)';
    }
    return JSON.stringify(values);
  }
  for (const p of manifest?.params ?? []) {
    if (!isSecretParam(p)) continue;
    const v = values[p.key];
    values[p.key] = typeof v === 'string' && v ? '(gesetzt)' : '';
  }
  return JSON.stringify(values);
}

// Funktionstest fuer die Paket-Pruefung: Das Manifest darf pro Server ein
// Health-Tool nennen, das der Health-Check nach dem MCP-Handshake aufruft.
// Ohne diesen Aufruf meldet ein MQTT-Server mit falschem Broker "ok", weil
// initialize/tools/list unabhaengig von der Broker-Verbindung antworten.
export function healthToolForServer(serverName: string): string | undefined {
  const row = getDb()
    .prepare(
      `SELECT p.manifest AS manifest FROM package_items i
       JOIN packages p ON p.id = i.package_id
       WHERE i.kind = 'server' AND i.name = ?`
    )
    .get(serverName) as { manifest: string | null } | undefined;
  if (!row?.manifest) return undefined;
  const manifest = parseStoredManifest(row.manifest);
  return manifest?.servers?.find((s) => s.name === serverName)?.healthTool;
}

interface OrphanPlan {
  kind: string;
  name: string;
  mode: 'delete' | 'keep-local' | 'keep-shared';
  removeTools: string[];
  keepTools: string[];
  rowMissing: boolean;
}

// Verwaiste Items (im alten Manifest/Provenienz, im neuen nicht mehr): Plan,
// welche DB-Zeilen geloescht, lokal geaendert behalten oder weil von anderen
// Paketen genutzt behalten werden. allowTools wird nur um nicht mehr benoetigte
// Tools bereinigt (andere Pakete behalten ihre Tools).
function planOrphans(packageId: string, applied: PackageManifest): { oldItems: PackageItemRow[]; plans: OrphanPlan[] } {
  const oldItems = listPackageItems(packageId);
  const presentKeys = new Set<string>();
  for (const s of applied.servers ?? []) presentKeys.add(`server:${s.name}`);
  for (const c of applied.httpConnections ?? []) presentKeys.add(`httpConnection:${c.name}`);
  for (const f of applied.functions ?? []) presentKeys.add(`function:${f.name}`);
  for (const a of applied.actions ?? []) presentKeys.add(`action:${a.name}`);
  for (const ix of applied.indexes ?? []) {
    const key = ix.key ? `entity_index_${ix.key}` : 'entity_index';
    presentKeys.add(`index:${key}`);
  }
  if (applied.allowTools?.length) presentKeys.add(`allowTools:${applied.allowTools.join(',')}`);
  const otherItems = listAllPackageItems().filter((i) => i.package_id !== packageId);
  const otherKeys = new Set(otherItems.map((i) => `${i.kind}:${i.name}`));
  const toolsOthersNeed = new Set<string>();
  for (const item of otherItems) {
    if (item.kind !== 'allowTools') continue;
    for (const raw of item.name.split(',')) {
      const tool = raw.trim();
      if (tool) toolsOthersNeed.add(tool);
    }
  }
  const candidates = oldItems.filter((i) => !presentKeys.has(`${i.kind}:${i.name}`));
  const plans: OrphanPlan[] = [];
  const decideSimple = (item: PackageItemRow, usedByOthers: boolean): void => {
    const content = currentItemContent(item.kind, item.name);
    if (content === null) {
      plans.push({ kind: item.kind, name: item.name, mode: 'delete', removeTools: [], keepTools: [], rowMissing: true });
      return;
    }
    if (hashContent(item.kind, item.name, content) !== item.content_hash) {
      plans.push({ kind: item.kind, name: item.name, mode: 'keep-local', removeTools: [], keepTools: [], rowMissing: false });
      return;
    }
    plans.push({
      kind: item.kind,
      name: item.name,
      mode: usedByOthers ? 'keep-shared' : 'delete',
      removeTools: [],
      keepTools: [],
      rowMissing: false,
    });
  };

  // 1. allowTools + Aktionen (Aktionen werden von keiner Referenz geprueft).
  for (const item of candidates) {
    if (item.kind === 'allowTools') {
      const newTools = new Set(applied.allowTools ?? []);
      const removeTools: string[] = [];
      const keepTools: string[] = [];
      for (const raw of item.name.split(',')) {
        const tool = raw.trim();
        if (!tool || newTools.has(tool)) continue;
        if (toolsOthersNeed.has(tool)) keepTools.push(tool);
        else removeTools.push(tool);
      }
      plans.push({ kind: item.kind, name: item.name, mode: 'delete', removeTools, keepTools, rowMissing: false });
    } else if (item.kind === 'action') {
      decideSimple(item, otherKeys.has(`action:${item.name}`));
    }
  }
  const deletedActionNames = new Set(
    plans.filter((p) => p.kind === 'action' && p.mode === 'delete' && !p.rowMissing).map((p) => p.name)
  );

  // 2. Funktionen: Referenzen aus verbleibenden oder neuen Aktionen/Allowlists.
  const actionRows = getDb()
    .prepare('SELECT name, function_ref, tools FROM actions')
    .all() as { name: string; function_ref: string | null; tools: string | null }[];
  const remainingActions = actionRows.filter((a) => !deletedActionNames.has(a.name));
  const toolsListHas = (raw: string | null | undefined, tool: string): boolean => {
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) && parsed.includes(tool);
    } catch {
      return false;
    }
  };
  const functionReferenced = (name: string): boolean => {
    const tool = `fn_${name}`;
    if (toolsOthersNeed.has(tool) || (applied.allowTools ?? []).includes(tool)) return true;
    for (const a of remainingActions) {
      if (a.function_ref === name || toolsListHas(a.tools, tool)) return true;
    }
    for (const a of applied.actions ?? []) {
      if (a.function_ref === name || (a.tools ?? []).includes(tool)) return true;
    }
    return false;
  };
  for (const item of candidates) {
    if (item.kind !== 'function') continue;
    decideSimple(item, otherKeys.has(`function:${item.name}`) || functionReferenced(item.name));
  }
  const deletedFunctionNames = new Set(
    plans.filter((p) => p.kind === 'function' && p.mode === 'delete' && !p.rowMissing).map((p) => p.name)
  );

  // 3. HTTP-Verbindungen: Referenzen ueber http.request('<name>', ...).
  const functionRows = getDb()
    .prepare('SELECT name, template FROM tpl_functions')
    .all() as { name: string; template: string | null }[];
  const remainingFunctionTemplates = functionRows.filter((f) => !deletedFunctionNames.has(f.name));
  const actionTemplates = getDb()
    .prepare('SELECT name, template FROM actions')
    .all() as { name: string; template: string | null }[];
  const remainingActionTemplates = actionTemplates.filter((a) => !deletedActionNames.has(a.name));
  const connectionReferenced = (name: string): boolean => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`http\\.request\\(\\s*['"]${escaped}['"]`);
    if (remainingFunctionTemplates.some((f) => f.template && re.test(f.template))) return true;
    if (remainingActionTemplates.some((a) => a.template && re.test(a.template))) return true;
    if ((applied.functions ?? []).some((f) => re.test(f.template))) return true;
    if ((applied.actions ?? []).some((a) => a.template && re.test(a.template))) return true;
    return false;
  };
  for (const item of candidates) {
    if (item.kind !== 'httpConnection') continue;
    decideSimple(item, otherKeys.has(`httpConnection:${item.name}`) || connectionReferenced(item.name));
  }

  // 4. Server und Indizes: nur andere Paket-Provenienz schuetzt.
  for (const item of candidates) {
    if (item.kind !== 'server') continue;
    decideSimple(item, otherKeys.has(`server:${item.name}`));
  }
  for (const item of candidates) {
    if (item.kind !== 'index') continue;
    decideSimple(item, otherKeys.has(`index:${item.name}`));
  }
  return { oldItems, plans };
}

// Install = Upsert (mehrfach installieren ueberschreibt/aktualisiert).
// Provenienz in packages + package_items. dangerAck: bei Treibern und
// Faehigkeiten erforderlich; eine Vorlage speichert nur ihr Manifest und legt
// keine Artefakte an, die Bestaetigung erfolgt beim Anlegen/Aendern einer
// Faehigkeit. decisions: pro Item 'take' (Paket-Inhalt uebernehmen) oder
// 'keep' (lokale Aenderung behalten). Standard bei lokal geaenderten Zeilen
// (Konflikt) ist 'keep' - nur ein ausdrueckliches 'take' ueberschreibt sie.
// dryRun: nur Report berechnen, ohne zu schreiben (fuer die Diff-Vorschau).
// configOnly: nur Parameter/Manifest einer bestehenden Installation aendern;
// Version, Quelle, Registry-URL und installed_at bleiben erhalten.
export function installPackage(
  m: PackageManifest,
  opts: {
    source?: string;
    registryUrl?: string | null;
    values?: Record<string, string>;
    dangerousAck?: boolean;
    decisions?: Record<string, 'take' | 'keep'>;
    dryRun?: boolean;
    configOnly?: boolean;
    /** Faehigkeits-Modus (Anlage/Bearbeitung aus einer Vorlage). */
    capability?: CapabilityInstallMeta;
    /** Keine fremden Zeilen uebernehmen/teilen; Kollision wirft 409. */
    strict?: boolean;
  }
): PackageReport {
  const db = getDb();
  const capabilityMode = opts.capability !== undefined;
  const kindHint = derivePackageKind(m);
  // Art aus dem Manifest ableiten, ausser der Aufrufer erklaert sie explizit
  // als Faehigkeit (Faehigkeiten haben keine Server wie Vorlagen, sind aber
  // eigenstaendige Pakete mit Items).
  const kind: PackageKind = capabilityMode ? 'capability' : kindHint;
  let applied = substituteManifest(
    m,
    opts.values ?? {},
    kind === 'template' ? { keep: templateKeepKeys(m) } : {}
  );
  // mode_from_rules-Aktionen folgen den Faehigkeits-Regeln (Anlegen und
  // Bearbeiten). Vorlagen speichern nur ihr Roh-Manifest und bleiben roh.
  let actionRules: PackageRules | undefined = opts.capability?.rules;
  if (!actionRules && m.rules !== undefined) {
    const parsed = normalizeRules(m.rules);
    if (parsed.ok) actionRules = parsed.rules;
  }
  if (kind !== 'template') applied = resolveRuleActions(applied, actionRules);
  if (opts.strict) {
    const idTaken =
      getInstalledPackage(m.id) !== undefined ||
      db.prepare('SELECT 1 FROM package_items WHERE package_id = ?').get(m.id) !== undefined;
    if (idTaken) {
      throw new PackageConflictError(`Paket-ID "${m.id}" ist bereits vergeben`);
    }
    const collisions = localCollisions(applied, { capability: capabilityMode });
    if (collisions.length) {
      throw new PackageConflictError(`Kollision mit bestehenden Eintraegen: ${collisions.join(', ')}`);
    }
  }
  const danger = manifestDangerous(applied);
  // Bei configOnly ist die Gefahrenstruktur bereits bestaetigt. Ein neues Ack
  // ist nur noetig, wenn sich der Inhalt der gefaehrlichen Felder aendert
  // (nicht schon bei jeder Parameter-Aenderung).
  let dangerChanged = true;
  if (opts.configOnly) {
    const installed = getInstalledPackage(m.id);
    const prev = installed?.manifest ? parseStoredManifest(installed.manifest) : null;
    let previous: PackageManifest | null = null;
    let previousRaw: PackageManifest | null = null;
    if (prev && capabilityMode) {
      const slug = m.id.startsWith('cap_') ? m.id.slice('cap_'.length) : m.id;
      const prevWithCap = substituteTemplateCap(prev, slug);
      previousRaw = prevWithCap;
      previous = substituteManifest(prevWithCap, existingParams(m.id, prevWithCap));
    } else if (prev) {
      previousRaw = prev;
      previous = substituteManifest(prev, existingParams(m.id, prev), kind === 'template' ? { keep: templateKeepKeys(prev) } : {});
    }
    dangerChanged =
      !previous ||
      dangerSignature(previous, previousRaw ?? undefined) !== dangerSignature(applied, m);
  }
  // Beim Anlegen ist eine Gefahren-Bestaetigung immer noetig; beim Bearbeiten
  // (configOnly) nur, wenn sich die gefaehrlichen Felder inhaltlich aendern.
  // Vorlagen sind ausgenommen: Sie speichern nur das Manifest (keine Items)
  // und werden erst beim Anlegen/Aendern einer Faehigkeit bestaetigt.
  const needsDangerAck =
    kind !== 'template' && danger.dangerous && !opts.dangerousAck && (!opts.configOnly || dangerChanged);
  if (needsDangerAck) {
    throw new DangerAckRequiredError();
  }
  const existingPkg = getInstalledPackage(m.id);
  if (capabilityMode) {
    if (existingPkg && existingPkg.kind !== 'capability') {
      throw new PackageConflictError(`"${m.id}" ist als ${existingPkg.kind} installiert, keine Faehigkeit`);
    }
    if (opts.configOnly) {
      if (!existingPkg) throw new Error(`Faehigkeit "${m.id}" ist nicht installiert`);
    } else if (existingPkg) {
      throw new PackageConflictError(`Faehigkeit "${m.id}" existiert bereits`);
    }
  } else {
    if (existingPkg?.kind === 'capability') {
      throw new Error(`"${m.id}" ist eine Faehigkeit und wird nicht ueber die Paket-Installation aktualisiert`);
    }
    if (existingPkg && existingPkg.kind !== kind) {
      throw new Error(`"${m.id}" ist als ${existingPkg.kind} installiert, das Manifest ist ${kind}`);
    }
  }
  // Gespeicherte Regeln vor diesem Install: Vergleichsbasis fuer den
  // kept-Sonderfall von mode_from_rules-Aktionen (Hybrid-/Confirm-Wechsel).
  let storedRules: PackageRules | null = null;
  if (existingPkg?.rules) {
    try {
      const parsed = normalizeRules(JSON.parse(existingPkg.rules) as unknown);
      if (parsed.ok) storedRules = parsed.rules;
    } catch {
      // unlesbare Regeln: kein Vergleich
    }
  }
  const savedParams = (): Record<string, string> => {
    const safe: Record<string, string> = {};
    for (const p of m.params ?? []) {
      if (kind === 'template' && isCapabilityOnlyParam(p)) continue;
      safe[p.key] = isSecretParam(p) ? '(gesetzt)' : (opts.values?.[p.key] ?? p.default ?? '');
    }
    return safe;
  };
  if (kind === 'template') {
    const report: PackageReport = {
      created: [], updated: [], unchanged: [], kept: [], conflicts: [], removed: [],
      keptLocal: [], keptShared: [], restored: [],
      dangerous: danger.dangerous, dangerousItems: danger.items, infoItems: danger.info,
      restartRequired: false, npmServers: [],
    };
    const rulesJson = JSON.stringify(m.rules ?? {});
    const title = m.name ?? m.id;
    const runTemplate = (): void => {
      db.transaction(() => {
        if (opts.configOnly) {
          const info = db.prepare(
            "UPDATE packages SET params = ?, manifest = ?, manifest_hash = ?, title = ?, rules = ? WHERE id = ? AND kind = 'template'"
          ).run(JSON.stringify(savedParams()), JSON.stringify(m), manifestHash(applied), title, rulesJson, m.id);
          if (info.changes === 0) throw new Error(`Paket "${m.id}" ist nicht installiert`);
        } else {
          db.prepare(
            `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, kind, template_id, title, rules, installed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'template', NULL, ?, ?, datetime('now'))
             ON CONFLICT(id) DO UPDATE SET version = excluded.version, source = excluded.source,
             registry_url = excluded.registry_url, params = excluded.params, manifest = excluded.manifest,
             manifest_hash = excluded.manifest_hash, kind = 'template', template_id = NULL,
             title = excluded.title, rules = excluded.rules, installed_at = datetime('now')`
          ).run(
            m.id,
            m.version,
            opts.source ?? 'registry',
            opts.registryUrl ?? null,
            JSON.stringify(savedParams()),
            JSON.stringify(m),
            manifestHash(applied),
            title,
            rulesJson
          );
        }
        if (opts.dryRun) throw new DryRunSignal();
      })();
    };
    try {
      runTemplate();
    } catch (e) {
      if (!(e instanceof DryRunSignal)) throw e;
    }
    return report;
  }
  const decisions = opts.decisions ?? {};
  // Lokal geaenderte Zeilen (Konflikt) bleiben per Default erhalten; eine
  // ausdrueckliche 'take'-Entscheidung ueberschreibt sie. Nicht-konfliktende
  // Zeilen werden weiterhin auf die Paket-Version aktualisiert.
  const conflicts = conflictItems(m.id);
  const conflictSet = new Set(conflicts);
  // Issue #25: lokale Zeilen ohne Paket-Herkunft bleiben ohne Entscheidung
  // erhalten, statt still ueberschrieben zu werden.
  const collisionSet = new Set(localCollisions(applied));
  const keep = (key: string): boolean =>
    decisions[key] === 'keep' ||
    (decisions[key] !== 'take' && (conflictSet.has(key) || collisionSet.has(key)));
  const npmServers = (applied.servers ?? [])
    .filter((s) => s.transport === 'stdio' && s.npmSpec)
    .map((s) => s.name);
  const { oldItems: previousItems, plans: orphanPlans } = planOrphans(m.id, applied);
  const ownedKeys = new Set(previousItems.map((i) => `${i.kind}:${i.name}`));
  const report: PackageReport = {
    created: [], updated: [], unchanged: [], kept: [], conflicts,
    removed: [], keptLocal: [], keptShared: [], restored: [],
    dangerous: danger.dangerous, dangerousItems: danger.items, infoItems: danger.info,
    restartRequired: npmServers.length > 0, npmServers,
  };

  const run = (): void => {
  db.transaction(() => {
    for (const s of applied.servers ?? []) {
      const content = serverContent(s);
      const key = `server:${s.name}`;
      const existing = db.prepare('SELECT id FROM mcp_servers WHERE name = ?').get(s.name) as { id: number } | undefined;
      if (existing && keep(key)) {
        report.kept.push(key);
      } else if (existing) {
        db.prepare(
          `UPDATE mcp_servers SET name = @name, url = @url, auth_token = @auth_token, transport = @transport,
           command = @command, args = @args, env = @env, npm_spec = @npm_spec, headers = @headers, inventory_prompt = @inventory_prompt, side_effect = @side_effect, enabled = @enabled
           WHERE id = @id`
        ).run({ ...content, id: existing.id });
        report.updated.push(key);
      } else {
        db.prepare(
          `INSERT INTO mcp_servers (name, url, auth_token, transport, command, args, env, npm_spec, headers, inventory_prompt, side_effect, enabled)
           VALUES (@name, @url, @auth_token, @transport, @command, @args, @env, @npm_spec, @headers, @inventory_prompt, @side_effect, @enabled)`
        ).run(content);
        (ownedKeys.has(key) ? report.restored : report.created).push(key);
      }
      const row = db.prepare('SELECT id FROM mcp_servers WHERE name = ?').get(s.name) as { id: number } | undefined;
      recordItem(m.id, 'server', s.name, row?.id ?? null, hashContent('server', s.name, content));
    }
    for (const c of applied.httpConnections ?? []) {
      const content = httpConnectionContent(c);
      // Nach der Parameter-Substitution fail-closed pruefen: die Manifest-
      // Validierung sieht nur Platzhalter, nicht die echte Ziel-URL.
      const target = new URL(String(content.base_url));
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        throw new Error(`httpConnection "${c.name}": baseUrl muss http(s) sein`);
      }
      if (isPrivateHost(target.hostname) && !content.allow_private) {
        throw new Error(`httpConnection "${c.name}": privates Ziel braucht allowPrivate (LAN-Freigabe/Haken setzen)`);
      }
      const key = `httpConnection:${c.name}`;
      const existing = db.prepare('SELECT id FROM http_connections WHERE name = ?').get(c.name) as { id: number } | undefined;
      if (existing && keep(key)) {
        report.kept.push(key);
      } else if (existing) {
        db.prepare(
          `UPDATE http_connections SET name = @name, base_url = @base_url, headers = @headers,
           allow_private = @allow_private, timeout_ms = @timeout_ms, description = @description, enabled = @enabled
           WHERE id = @id`
        ).run({ ...content, id: existing.id });
        report.updated.push(key);
      } else {
        db.prepare(
          `INSERT INTO http_connections (name, base_url, headers, allow_private, timeout_ms, description, enabled)
           VALUES (@name, @base_url, @headers, @allow_private, @timeout_ms, @description, @enabled)`
        ).run(content);
        (ownedKeys.has(key) ? report.restored : report.created).push(key);
      }
      const row = db.prepare('SELECT id FROM http_connections WHERE name = ?').get(c.name) as { id: number } | undefined;
      recordItem(m.id, 'httpConnection', c.name, row?.id ?? null, hashContent('httpConnection', c.name, content));
    }
    for (const f of applied.functions ?? []) {
      const content = functionContent(f);
      const key = `function:${f.name}`;
      const existing = db.prepare('SELECT id FROM tpl_functions WHERE name = ?').get(f.name) as { id: number } | undefined;
      if (existing && keep(key)) {
        report.kept.push(key);
      } else if (existing) {
        db.prepare(
          `UPDATE tpl_functions SET name = @name, description = @description, template = @template,
           parameters = @parameters, budget = @budget, inventory_prompt = @inventory_prompt, side_effect = @side_effect, enabled = @enabled,
           updated_at = datetime('now') WHERE id = @id`
        ).run({ ...content, id: existing.id });
        report.updated.push(key);
      } else {
        db.prepare(
          `INSERT INTO tpl_functions (name, description, template, parameters, budget, inventory_prompt, side_effect, enabled)
           VALUES (@name, @description, @template, @parameters, @budget, @inventory_prompt, @side_effect, @enabled)`
        ).run(content);
        (ownedKeys.has(key) ? report.restored : report.created).push(key);
      }
      const row = db.prepare('SELECT id FROM tpl_functions WHERE name = ?').get(f.name) as { id: number } | undefined;
      recordItem(m.id, 'function', f.name, row?.id ?? null, hashContent('function', f.name, content));
    }
    for (const a of applied.actions ?? []) {
      const content = actionContent(a);
      const key = `action:${a.name}`;
      const existing = db.prepare('SELECT id FROM actions WHERE name = ?').get(a.name) as { id: number } | undefined;
      if (existing && keep(key)) {
        report.kept.push(key);
        // E5: Lokal geaenderte Zeile eines mode_from_rules-Items bleibt
        // erhalten; nur ein Moduswechsel der Zielaktion (mode/prompt/
        // tools) bzw. ein confirm-Wechsel in den Regeln zieht diese Spalten
        // nach. Trigger/sonstige lokale Felder bleiben unangetastet, kein
        // Hash-Rebase auf den DB-Ist (Konflikt bleibt sichtbar).
        if (a.mode_from_rules === true && actionRules) {
          const row = db
            .prepare('SELECT mode, confirm FROM actions WHERE id = ?')
            .get(existing.id) as { mode: string; confirm: number } | undefined;
          if (row && row.mode !== a.mode) {
            const target = actionContent(a);
            db.prepare(
              "UPDATE actions SET mode = ?, system_prompt = ?, tools = ?, updated_at = datetime('now') WHERE id = ?"
            ).run(target.mode, target.system_prompt, target.tools, existing.id);
          }
          if (storedRules && actionRules.confirm !== storedRules.confirm) {
            db.prepare("UPDATE actions SET confirm = ?, updated_at = datetime('now') WHERE id = ?").run(
              actionRules.confirm ? 1 : 0,
              existing.id
            );
          }
        }
      } else if (existing) {
        db.prepare(
          `UPDATE actions SET name = @name, mode = @mode, trigger_phrases = @trigger_phrases, fuzzy_threshold = @fuzzy_threshold,
           system_prompt = @system_prompt, template = @template, function_ref = @function_ref, function_args = @function_args,
           tools = @tools, enabled = @enabled, side_effect = @side_effect, confirm = @confirm, tool_params = @tool_params, updated_at = datetime('now') WHERE id = @id`
        ).run({ ...content, id: existing.id });
        report.updated.push(key);
      } else {
        db.prepare(
          `INSERT INTO actions (name, mode, trigger_phrases, fuzzy_threshold, system_prompt, template, function_ref, function_args, tools, enabled, side_effect, confirm, tool_params)
           VALUES (@name, @mode, @trigger_phrases, @fuzzy_threshold, @system_prompt, @template, @function_ref, @function_args, @tools, @enabled, @side_effect, @confirm, @tool_params)`
        ).run(content);
        (ownedKeys.has(key) ? report.restored : report.created).push(key);
      }
      const row = db.prepare('SELECT id FROM actions WHERE name = ?').get(a.name) as { id: number } | undefined;
      recordItem(m.id, 'action', a.name, row?.id ?? null, hashContent('action', a.name, content));
    }
    for (const ix of applied.indexes ?? []) {
      const key = ix.key ? `entity_index_${ix.key}` : 'entity_index';
      const itemKey = `index:${key}`;
      const existed = getSetting(key) !== undefined;
      if (existed && keep(itemKey)) {
        report.kept.push(itemKey);
      } else {
        setSetting(key, JSON.stringify(ix.config));
        if (existed) report.updated.push(itemKey);
        else if (ownedKeys.has(itemKey)) report.restored.push(itemKey);
        else report.created.push(itemKey);
      }
      recordItem(m.id, 'index', key, null, hashContent('index', key, ix.config));
    }
    if (applied.allowTools?.length) {
      // Nur eine explizite Allowlist ergaenzen. Nicht gesetzt = "alle" und
      // "keine" = nichts duerfen nicht zu einer Paket-Liste werden, sonst
      // verengt die Installation eines Pakets den Agenten (Audit F-002).
      const raw = (getSetting('agent_tools') ?? '').trim();
      const lower = raw.toLowerCase();
      if (raw && lower !== 'alle' && lower !== 'keine') {
        const current = raw.split(',').map((s) => s.trim()).filter(Boolean);
        const set = new Set(current);
        const fresh = applied.allowTools.filter((t) => !set.has(t));
        if (fresh.length) {
          setSetting('agent_tools', [...current, ...fresh].join(','));
          report.created.push(`allowTools:${fresh.join(',')}`);
        } else report.unchanged.push('allowTools');
      } else {
        report.unchanged.push('allowTools');
      }
      recordItem(m.id, 'allowTools', applied.allowTools.join(','), null, hashContent('allowTools', 'agent_tools', applied.allowTools));
    }
    // Verwaiste Items (nicht mehr im neuen Manifest): unveraenderte loeschen,
    // lokal geaenderte oder von anderen Paketen genutzte behalten und melden.
    for (const plan of orphanPlans) {
      if (plan.kind === 'allowTools') {
        db.prepare('DELETE FROM package_items WHERE package_id = ? AND kind = ? AND name = ?').run(m.id, plan.kind, plan.name);
        if (plan.removeTools.length) {
          const current = (getSetting('agent_tools') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
          const set = new Set(current);
          const removed: string[] = [];
          for (const t of plan.removeTools) if (set.delete(t)) removed.push(t);
          if (removed.length) {
            setSetting('agent_tools', [...set].join(','));
            report.removed.push(`allowTools:${removed.join(',')}`);
          }
        }
        for (const t of plan.keepTools) report.keptShared.push(`allowTools:${t}`);
        continue;
      }
      const key = `${plan.kind}:${plan.name}`;
      db.prepare('DELETE FROM package_items WHERE package_id = ? AND kind = ? AND name = ?').run(m.id, plan.kind, plan.name);
      if (plan.mode === 'keep-local') {
        report.keptLocal.push(key);
        continue;
      }
      if (plan.mode === 'keep-shared') {
        report.keptShared.push(key);
        continue;
      }
      if (!plan.rowMissing) {
        if (plan.kind === 'server') db.prepare('DELETE FROM mcp_servers WHERE name = ?').run(plan.name);
        else if (plan.kind === 'function') db.prepare('DELETE FROM tpl_functions WHERE name = ?').run(plan.name);
        else if (plan.kind === 'httpConnection') db.prepare('DELETE FROM http_connections WHERE name = ?').run(plan.name);
        else if (plan.kind === 'action') db.prepare('DELETE FROM actions WHERE name = ?').run(plan.name);
        else if (plan.kind === 'index') db.prepare('DELETE FROM settings WHERE key = ?').run(plan.name);
      }
      report.removed.push(key);
    }
    const safeParams = savedParams();
    const rawManifest = JSON.stringify(opts.capability ? opts.capability.snapshot : m);
    const rulesJson = JSON.stringify(opts.capability ? opts.capability.rules : (m.rules ?? {}));
    const title = opts.capability ? opts.capability.title : (m.name ?? m.id);
    if (opts.configOnly) {
      const r = opts.capability
        ? db.prepare(
            "UPDATE packages SET params = ?, manifest = ?, manifest_hash = ?, title = ?, rules = ? WHERE id = ? AND kind = 'capability'"
          ).run(JSON.stringify(safeParams), rawManifest, manifestHash(applied), title, rulesJson, m.id)
        : db.prepare(
            'UPDATE packages SET params = ?, manifest = ?, manifest_hash = ?, title = ?, rules = ? WHERE id = ?'
          ).run(JSON.stringify(safeParams), rawManifest, manifestHash(applied), title, rulesJson, m.id);
      if (r.changes === 0) throw new Error(`Paket "${m.id}" ist nicht installiert`);
    } else if (opts.capability) {
      db.prepare(
        `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, kind, template_id, title, rules, installed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'capability', ?, ?, ?, datetime('now'))`
      ).run(
        m.id,
        m.version,
        opts.source ?? 'capability',
        opts.registryUrl ?? null,
        JSON.stringify(safeParams),
        rawManifest,
        manifestHash(applied),
        opts.capability.templateId,
        title,
        rulesJson
      );
    } else {
      db.prepare(
        `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, kind, template_id, title, rules, installed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'driver', NULL, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET version = excluded.version, source = excluded.source,
         registry_url = excluded.registry_url, params = excluded.params, manifest = excluded.manifest,
         manifest_hash = excluded.manifest_hash, kind = 'driver', template_id = NULL,
         title = excluded.title, rules = excluded.rules, installed_at = datetime('now')`
      ).run(m.id, m.version, opts.source ?? 'registry', opts.registryUrl ?? null, JSON.stringify(safeParams), rawManifest, manifestHash(applied), title, rulesJson);
    }
    if (opts.dryRun) throw new DryRunSignal();
  })();
  };
  try {
    run();
  } catch (e) {
    if (!(e instanceof DryRunSignal)) throw e;
  }

  return report;
}

function recordItem(packageId: string, kind: string, name: string, rowId: number | null, hash: string): void {
  getDb().prepare(
    `INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(package_id, kind, name) DO UPDATE SET row_id = excluded.row_id, content_hash = excluded.content_hash`
  ).run(packageId, kind, name, rowId, hash);
}

function serverRowContent(name: string): Record<string, unknown> | null {
  const row = getDb().prepare('SELECT * FROM mcp_servers WHERE name = ?').get(name) as ServerHashRow | undefined;
  if (!row) return null;
  return serverContentNew(row);
}

function functionRowContent(name: string): Record<string, unknown> | null {
  const row = getDb().prepare('SELECT * FROM tpl_functions WHERE name = ?').get(name) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    name: row.name, description: row.description, template: row.template, parameters: row.parameters,
    budget: row.budget, inventory_prompt: row.inventory_prompt, side_effect: row.side_effect, enabled: row.enabled,
  };
}

function actionRowContent(name: string): Record<string, unknown> | null {
  const row = getDb().prepare('SELECT * FROM actions WHERE name = ?').get(name) as ActionHashRow | undefined;
  if (!row) return null;
  return actionContentNew(row);
}

interface UninstallReport {
  removed: string[];
  kept: string[];
}

// Deinstall: entfernt nur unveranderte Paket-Zeilen (Hash-Vergleich); lokal
// geaenderte bleiben mit Warnung. agent_tools: Paket-Tools werden abgezogen,
// ausser andere installierte Pakete fuehren sie ebenfalls.
export function uninstallPackage(id: string): UninstallReport {
  const db = getDb();
  const pkg = getInstalledPackage(id);
  if (!pkg) throw new Error(`Paket "${id}" ist nicht installiert`);
  const report = { removed: [] as string[], kept: [] as string[] };

  db.transaction(() => {
    const toolsOthersNeed = new Set<string>();
    for (const other of listInstalledPackages()) {
      if (other.id === id) continue;
      for (const item of listPackageItems(other.id)) {
        if (item.kind === 'allowTools') for (const t of item.name.split(',')) toolsOthersNeed.add(t);
      }
    }
    for (const item of listPackageItems(id)) {
      if (item.kind === 'allowTools') {
        const current = (getSetting('agent_tools') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        const removable = item.name.split(',').filter((t) => !toolsOthersNeed.has(t));
        const set = new Set(current);
        const removed: string[] = [];
        for (const t of removable) if (set.delete(t)) removed.push(t);
        if (removed.length) {
          setSetting('agent_tools', [...set].join(','));
          report.removed.push(`allowTools:${removed.join(',')}`);
        }
        continue;
      }
      if (item.kind === 'index') {
        // Index-Setting nur entfernen, wenn es unveraendert ist (wie Server/
        // Funktionen) - sonst bliebe eine lokal angepasste Config nicht erhalten.
        const current = getSetting(item.name);
        if (current === undefined) {
          report.removed.push(`index:${item.name}`);
          continue;
        }
        let parsed: unknown = current;
        try { parsed = JSON.parse(current); } catch { /* Rohwert vergleichen */ }
        if (hashContent('index', item.name, parsed) === item.content_hash) {
          db.prepare('DELETE FROM settings WHERE key = ?').run(item.name);
          report.removed.push(`index:${item.name}`);
        } else {
          report.kept.push(`index:${item.name} (lokal geaendert - nicht geloescht)`);
        }
        continue;
      }
      const kind = item.kind as 'server' | 'function' | 'action' | 'httpConnection';
      const content =
        kind === 'server'
          ? serverRowContent(item.name)
          : kind === 'function'
            ? functionRowContent(item.name)
            : kind === 'httpConnection'
              ? httpConnectionRowContent(item.name)
              : actionRowContent(item.name);
      if (content == null) {
        report.removed.push(`${item.kind}:${item.name}`);
        continue;
      }
      if (hashContent(item.kind, item.name, content) === item.content_hash) {
        if (kind === 'server') db.prepare('DELETE FROM mcp_servers WHERE name = ?').run(item.name);
        else if (kind === 'function') db.prepare('DELETE FROM tpl_functions WHERE name = ?').run(item.name);
        else if (kind === 'httpConnection') db.prepare('DELETE FROM http_connections WHERE name = ?').run(item.name);
        else db.prepare('DELETE FROM actions WHERE name = ?').run(item.name);
        report.removed.push(`${item.kind}:${item.name}`);
      } else {
        report.kept.push(`${item.kind}:${item.name} (lokal geaendert - nicht geloescht)`);
      }
    }
    db.prepare('DELETE FROM package_items WHERE package_id = ?').run(id);
    db.prepare('DELETE FROM packages WHERE id = ?').run(id);
  })();

  return report;
}
