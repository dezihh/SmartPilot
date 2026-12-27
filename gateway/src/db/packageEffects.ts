// Abhaengigkeitsscan fuer Treiber/Vorlagen: welche Faehigkeiten (und sonstigen
// Elemente) nutzen Bausteine eines Pakets und wie ist ihr Zustand?
//
// Der Live-Scan der DB (Vorgaenge, Funktionen, Index-Konfigurationen,
// Allowlists, gespeicherte Templates/Verwendungen) ist die Wahrheit. Das
// optionale Manifest-Feld `uses` ergaenzt die Erkennung um eine ausdrueckliche
// Deklaration, ersetzt den Scan aber nicht.
import {
  existingParams,
  getInstalledPackage,
  listAllPackageItems,
  listInstalledPackages,
  packageDiff,
  parseStoredManifest,
  type InstalledPackageRow,
} from './packages.js';
import { listActions } from './actions.js';
import { listFunctions } from './functions.js';
import { getSettings } from './settings.js';
import { extractLiterals, splitTopLevelArgs } from '../core/extract.js';
import { derivePackageKind, manifestHash, substituteManifest, type PackageManifest, type PackageUse } from '../core/packages.js';

export type EffectCategory = 'warn' | 'stays_usable' | 'hint';

export type EffectReferenceVia =
  | 'uses'
  | 'function_ref'
  | 'mcp.call'
  | 'tools'
  | 'allowTools'
  | 'httpConnection'
  | 'index'
  | 'function_args'
  | 'tool_params';

export type EffectElementKind =
  | 'server'
  | 'function'
  | 'action'
  | 'httpConnection'
  | 'index'
  | 'tool'
  | 'driver';

export type EffectChangeStatus = 'new' | 'changed' | 'removed' | 'deactivated' | 'unchanged';

export interface EffectReference {
  via: EffectReferenceVia;
  element: EffectElementKind;
  target: string;
  /** Zielschluessel fuer den Abgleich mit `changes`, z. B. `function:f`. */
  key: string;
  status: EffectChangeStatus;
  source: string;
}

export interface EffectChange {
  kind: 'server' | 'function' | 'action' | 'httpConnection' | 'index' | 'tool' | 'package';
  name: string;
  /** Eindeutiger Schluessel, passend zu EffectReference.key. */
  key: string;
  status: EffectChangeStatus;
  fields?: string[];
  detail?: string;
}

export interface AffectedCapability {
  id: string;
  title: string;
  enabled: boolean;
  category: EffectCategory;
  references: EffectReference[];
  /** Was aendert sich fuer diese Faehigkeit (Klartext). */
  changes: string[];
  reason?: string;
}

export interface AffectedOther {
  /** Paket-ID des Besitzers; null = manuell (keine Paket-Herkunft). */
  owner: string | null;
  ownerKind: string;
  sourceKind: 'action' | 'function' | 'index' | 'allowTools' | 'package';
  source: string;
  category: EffectCategory;
  references: EffectReference[];
  changes: string[];
}

export interface PackageEffects {
  packageId: string;
  packageKind: string;
  changes: EffectChange[];
  capabilities: AffectedCapability[];
  other: AffectedOther[];
  /** IDs aktiver betroffener Faehigkeiten (fuer attention=1). */
  attentionCapabilityIds: string[];
}

export interface PackageEffectsInput {
  mode: 'deactivate' | 'remove' | 'update';
  candidate?: { manifest: PackageManifest; values?: Record<string, string> };
}

const BUILTIN_TOOLS = new Set(['fn_find_entities', 'fn_get_entity']);

function indexSettingKey(raw: string): string {
  if (raw === '' || raw === 'entity_index') return 'entity_index';
  if (raw.startsWith('entity_index_')) return raw;
  return `entity_index_${raw}`;
}

function indexKeyFromSetting(settingKey: string): string {
  if (settingKey === 'entity_index') return '';
  if (settingKey.startsWith('entity_index_')) return settingKey.slice('entity_index_'.length);
  return settingKey;
}

function indexTargetName(rawKey: string): string {
  return rawKey === '' ? '(Standard)' : rawKey;
}

function displayChangeName(change: EffectChange): string {
  if (change.kind === 'index') return indexTargetName(indexKeyFromSetting(change.name));
  return change.name;
}

const CHANGE_LABEL: Record<EffectChange['kind'], string> = {
  server: 'Server',
  function: 'Funktion',
  action: 'Vorgang',
  httpConnection: 'HTTP-Verbindung',
  index: 'Index',
  tool: 'Tool',
  package: 'Paket',
};

const STATUS_LABEL: Record<EffectChangeStatus, string> = {
  new: 'neu',
  changed: 'geändert',
  removed: 'entfernt',
  deactivated: 'deaktiviert',
  unchanged: 'unverändert',
};

function describeChange(change: EffectChange): string {
  const base = `${CHANGE_LABEL[change.kind]} "${displayChangeName(change)}" ${STATUS_LABEL[change.status]}`;
  const fields = change.fields?.length ? ` (Felder: ${change.fields.join(', ')})` : '';
  const detail = change.detail ? ` - ${change.detail}` : '';
  return `${base}${fields}${detail}`;
}

interface ProvidedElements {
  servers: Set<string>;
  functions: Set<string>;
  actions: Set<string>;
  httpConnections: Set<string>;
  /** Interne Setting-Schluessel: `entity_index` bzw. `entity_index_<key>`. */
  indexes: Set<string>;
  /** MCP-Tools (ohne `fn_*`). */
  tools: Set<string>;
}

function emptyProvided(): ProvidedElements {
  return {
    servers: new Set(),
    functions: new Set(),
    actions: new Set(),
    httpConnections: new Set(),
    indexes: new Set(),
    tools: new Set(),
  };
}

function isToolName(tool: string): boolean {
  return tool !== '*' && !tool.startsWith('fn_') && !BUILTIN_TOOLS.has(tool);
}

function addManifestElements(m: PackageManifest, out: ProvidedElements): void {
  for (const s of m.servers ?? []) {
    out.servers.add(s.name);
    if (s.healthTool && isToolName(s.healthTool)) out.tools.add(s.healthTool);
  }
  for (const c of m.httpConnections ?? []) out.httpConnections.add(c.name);
  for (const f of m.functions ?? []) out.functions.add(f.name);
  for (const a of m.actions ?? []) out.actions.add(a.name);
  for (const ix of m.indexes ?? []) {
    out.indexes.add(indexSettingKey(ix.key ?? ''));
    if (typeof ix.config?.tool === 'string' && isToolName(ix.config.tool)) out.tools.add(ix.config.tool);
  }
  for (const tool of m.allowTools ?? []) {
    if (typeof tool === 'string' && isToolName(tool)) out.tools.add(tool);
  }
}

function addItemElements(packageId: string, out: ProvidedElements): void {
  for (const item of listAllPackageItems()) {
    if (item.package_id !== packageId) continue;
    if (item.kind === 'server') out.servers.add(item.name);
    else if (item.kind === 'function') out.functions.add(item.name);
    else if (item.kind === 'action') out.actions.add(item.name);
    else if (item.kind === 'httpConnection') out.httpConnections.add(item.name);
    else if (item.kind === 'index') out.indexes.add(item.name);
    else if (item.kind === 'allowTools') {
      for (const raw of item.name.split(',')) {
        const tool = raw.trim();
        if (tool && isToolName(tool)) out.tools.add(tool);
      }
    }
  }
}

function appliedCandidate(id: string, manifest: PackageManifest, values: Record<string, string>): PackageManifest {
  const existing = existingParams(id, manifest);
  const params: Record<string, string> = {};
  for (const p of manifest.params ?? []) {
    const provided = values[p.key];
    const prev = existing[p.key];
    if (provided != null && String(provided).trim() !== '') params[p.key] = String(provided);
    else if (prev != null && prev !== '') params[p.key] = prev;
    else if (p.default !== undefined) params[p.key] = p.default;
    else params[p.key] = prev ?? '';
  }
  for (const [k, v] of Object.entries(values)) if (params[k] === undefined) params[k] = String(v);
  try {
    return substituteManifest(manifest, params, { keep: ['cap'] });
  } catch {
    return manifest;
  }
}

function currentProvided(id: string): ProvidedElements {
  const out = emptyProvided();
  addItemElements(id, out);
  const row = getInstalledPackage(id);
  if (row?.manifest) {
    const manifest = parseStoredManifest(row.manifest);
    if (manifest) addManifestElements(manifest, out);
  }
  return out;
}

function parseRawManifest(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function manifestUses(raw: string | null): PackageUse[] {
  const obj = parseRawManifest(raw);
  if (!obj || !Array.isArray(obj.uses)) return [];
  const out: PackageUse[] = [];
  for (const entry of obj.uses) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.driver !== 'string') continue;
    out.push({
      driver: e.driver,
      ...(Array.isArray(e.tools) ? { tools: e.tools.filter((t): t is string => typeof t === 'string') } : {}),
      ...(Array.isArray(e.indexes) ? { indexes: e.indexes.filter((i): i is string => typeof i === 'string') } : {}),
    });
  }
  return out;
}

interface ReferenceMatch {
  element: EffectElementKind;
  target: string;
  key: string;
}

interface ReferenceMatcher {
  tool(tool: string): ReferenceMatch | null;
  fn(name: string): ReferenceMatch | null;
  connection(name: string): ReferenceMatch | null;
  index(rawKey: string): ReferenceMatch | null;
  allIndexes(): ReferenceMatch[];
}

function makeMatcher(provided: ProvidedElements): ReferenceMatcher {
  const fnTool = (name: string): ReferenceMatch | null =>
    provided.functions.has(name)
      ? { element: 'function', target: name, key: `function:${name}` }
      : null;
  return {
    tool(tool) {
      if (tool.startsWith('fn_')) return fnTool(tool.slice(3));
      if (provided.tools.has(tool)) return { element: 'tool', target: tool, key: `tool:${tool}` };
      return null;
    },
    fn(name) {
      return fnTool(name);
    },
    connection(name) {
      return provided.httpConnections.has(name)
        ? { element: 'httpConnection', target: name, key: `httpConnection:${name}` }
        : null;
    },
    index(rawKey) {
      const settingKey = indexSettingKey(rawKey);
      return provided.indexes.has(settingKey)
        ? { element: 'index', target: indexTargetName(rawKey), key: `index:${settingKey}` }
        : null;
    },
    allIndexes() {
      return [...provided.indexes].sort().map((settingKey) => ({
        element: 'index' as const,
        target: indexTargetName(indexKeyFromSetting(settingKey)),
        key: `index:${settingKey}`,
      }));
    },
  };
}

interface RawRef {
  owners: string[];
  sourceKind: 'action' | 'function' | 'index' | 'allowTools' | 'package';
  source: string;
  via: EffectReferenceVia;
  match: ReferenceMatch;
}

function unquoteLiteral(expr: string): string | null {
  const s = expr.trim();
  if (s.length < 2) return null;
  const q = s[0];
  if (q !== '"' && q !== "'") return null;
  const inner = s.slice(1, -1);
  if (s[s.length - 1] !== q || inner.includes(q)) return null;
  return inner;
}

function scanTemplate(
  template: string | null | undefined,
  matcher: ReferenceMatcher,
  emit: (via: EffectReferenceVia, match: ReferenceMatch) => void
): void {
  if (!template) return;
  const lit = extractLiterals(template);
  for (const m of template.matchAll(/(?<![\w.])mcp\.call\(\s*["']([^"']+)["']/g)) {
    const match = matcher.tool(m[1]!);
    if (match) emit('mcp.call', match);
  }
  for (const m of template.matchAll(/\{\s*fallback\s*:\s*["']([^"']+)["']\s*\}/g)) {
    const match = matcher.tool(m[1]!);
    if (match) emit('mcp.call', match);
  }
  for (const name of lit.fns) {
    const match = matcher.fn(name);
    if (match) emit('function_ref', match);
  }
  for (const call of lit.httpCalls) {
    const prefix = /^([a-zA-Z0-9_]{2,40}):/.exec(call.url);
    if (!prefix) continue;
    const match = matcher.connection(prefix[1]!);
    if (match) emit('httpConnection', match);
  }
  for (const req of lit.httpRequests) {
    const first = splitTopLevelArgs(req.expr)[0] ?? '';
    const name = unquoteLiteral(first);
    if (!name) continue;
    const match = matcher.connection(name);
    if (match) emit('httpConnection', match);
  }
  for (const key of lit.indexKeys) {
    const match = matcher.index(key);
    if (match) emit('index', match);
  }
  if (lit.indexAll) {
    for (const match of matcher.allIndexes()) emit('index', match);
  }
}

function walkStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) walkStrings(v, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out.push(key);
      walkStrings(val, out);
    }
  }
}

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function scanReferences(packageId: string, provided: ProvidedElements, rows: InstalledPackageRow[]): RawRef[] {
  const refs: RawRef[] = [];
  const matcher = makeMatcher(provided);
  const ownersByKey = new Map<string, string[]>();
  for (const item of listAllPackageItems()) {
    const key = `${item.kind}:${item.name}`;
    const list = ownersByKey.get(key) ?? [];
    if (!list.includes(item.package_id)) list.push(item.package_id);
    ownersByKey.set(key, list);
  }
  const emitFor = (
    owners: string[],
    sourceKind: RawRef['sourceKind'],
    source: string
  ): ((via: EffectReferenceVia, match: ReferenceMatch) => void) => {
    return (via, match) => {
      refs.push({ owners, sourceKind, source, via, match });
    };
  };

  // 1. Vorgaenge (live): function_ref, tools, tool_params, function_args, Template.
  for (const a of listActions(false)) {
    const owners = ownersByKey.get(`action:${a.name}`) ?? [];
    if (owners.length === 1 && owners[0] === packageId) continue;
    const emit = emitFor(owners, 'action', a.name);
    if (a.function_ref) {
      const match = matcher.fn(a.function_ref);
      if (match) emit('function_ref', match);
    }
    for (const tool of a.toolList) {
      const match = matcher.tool(tool);
      if (match) emit('tools', match);
    }
    for (const tool of Object.keys(a.toolParams)) {
      const match = matcher.tool(tool);
      if (match) emit('tool_params', match);
    }
    const argStrings: string[] = [];
    walkStrings(a.functionArgs, argStrings);
    for (const value of argStrings) {
      const match = matcher.tool(value);
      if (match) emit('function_args', match);
    }
    scanTemplate(a.template, matcher, emit);
    // Trigger-Phrasen begruenden allein keine Abhaengigkeit zu einem Treiber.
  }

  // 2. Funktionen (live): mcp.call, http/http.request, index.*, fn().
  for (const f of listFunctions(false)) {
    const owners = ownersByKey.get(`function:${f.name}`) ?? [];
    if (owners.length === 1 && owners[0] === packageId) continue;
    const emit = emitFor(owners, 'function', f.name);
    scanTemplate(f.template, matcher, emit);
  }

  // 3. Index-Konfigurationen (live): config.tool verweist auf ein MCP-Tool.
  const settings = getSettings();
  const indexKeys = new Set<string>();
  for (const item of listAllPackageItems()) {
    if (item.kind === 'index') indexKeys.add(item.name);
  }
  for (const key of Object.keys(settings)) {
    if (key === 'entity_index' || key.startsWith('entity_index_')) indexKeys.add(key);
  }
  for (const settingKey of indexKeys) {
    const owners = ownersByKey.get(`index:${settingKey}`) ?? [];
    if (owners.length === 1 && owners[0] === packageId) continue;
    const raw = settings[settingKey];
    if (raw === undefined) continue;
    const config = parseJsonObject(raw);
    const tool = config?.tool;
    if (typeof tool !== 'string') continue;
    const match = matcher.tool(tool);
    if (match) emitFor(owners, 'index', settingKey)('index', match);
  }

  // 4. Allowlists (live): tools/fn_*-Eintraege je Paket.
  for (const item of listAllPackageItems()) {
    if (item.kind !== 'allowTools') continue;
    if (item.package_id === packageId) continue;
    const emit = emitFor([item.package_id], 'allowTools', item.package_id);
    for (const raw of item.name.split(',')) {
      const tool = raw.trim();
      if (!tool) continue;
      const match = matcher.tool(tool);
      if (match) emit('allowTools', match);
    }
  }

  // 5. Gespeicherte Manifeste: uses-Deklarationen (Faehigkeiten + Vorlagen)
  //    sowie die Artefakte installierter Vorlagen (dort gibt es keine
  //    Live-Zeilen; die Faehigkeiten selbst werden ueber ihre Live-Zeilen
  //    gescannt).
  for (const row of rows) {
    const uses = manifestUses(row.manifest);
    for (const entry of uses) {
      if (entry.driver !== packageId) continue;
      const emit = emitFor([row.id], 'package', row.id);
      emit('uses', { element: 'driver', target: packageId, key: `package:${packageId}` });
      for (const tool of entry.tools ?? []) {
        const match = matcher.tool(tool);
        if (match) emit('uses', match);
      }
      for (const rawKey of entry.indexes ?? []) {
        const match = matcher.index(rawKey);
        if (match) emit('uses', match);
      }
    }
    if (row.kind !== 'template' || row.id === packageId) continue;
    const obj = parseRawManifest(row.manifest);
    if (!obj) continue;
    const emit = emitFor([row.id], 'package', row.id);
    for (const f of Array.isArray(obj.functions) ? obj.functions : []) {
      if (f && typeof f === 'object' && typeof (f as { template?: unknown }).template === 'string') {
        scanTemplate((f as { template: string }).template, matcher, emit);
      }
    }
    for (const a of Array.isArray(obj.actions) ? obj.actions : []) {
      if (!a || typeof a !== 'object') continue;
      const action = a as Record<string, unknown>;
      if (typeof action.function_ref === 'string') {
        const match = matcher.fn(action.function_ref);
        if (match) emit('function_ref', match);
      }
      if (Array.isArray(action.tools)) {
        for (const tool of action.tools) {
          if (typeof tool !== 'string') continue;
          const match = matcher.tool(tool);
          if (match) emit('tools', match);
        }
      }
      if (action.tool_params && typeof action.tool_params === 'object' && !Array.isArray(action.tool_params)) {
        for (const tool of Object.keys(action.tool_params as Record<string, unknown>)) {
          const match = matcher.tool(tool);
          if (match) emit('tool_params', match);
        }
      }
      const argStrings: string[] = [];
      walkStrings(action.function_args, argStrings);
      for (const value of argStrings) {
        const match = matcher.tool(value);
        if (match) emit('function_args', match);
      }
      if (typeof action.template === 'string') scanTemplate(action.template, matcher, emit);
    }
    if (Array.isArray(obj.allowTools)) {
      for (const tool of obj.allowTools) {
        if (typeof tool !== 'string') continue;
        const match = matcher.tool(tool);
        if (match) emit('allowTools', match);
      }
    }
    for (const ix of Array.isArray(obj.indexes) ? obj.indexes : []) {
      if (!ix || typeof ix !== 'object') continue;
      const config = (ix as { config?: unknown }).config;
      if (!config || typeof config !== 'object') continue;
      const tool = (config as { tool?: unknown }).tool;
      if (typeof tool !== 'string') continue;
      const match = matcher.tool(tool);
      if (match) emit('index', match);
    }
  }
  return refs;
}

function mapDiffStatus(status: string): EffectChangeStatus {
  if (status === 'unchanged') return 'unchanged';
  if (status === 'new') return 'new';
  if (status === 'removed') return 'removed';
  return 'changed';
}

function buildElementChanges(provided: ProvidedElements, status: EffectChangeStatus): EffectChange[] {
  const out: EffectChange[] = [];
  for (const name of [...provided.servers].sort()) out.push({ kind: 'server', name, key: `server:${name}`, status });
  for (const name of [...provided.functions].sort()) out.push({ kind: 'function', name, key: `function:${name}`, status });
  for (const name of [...provided.actions].sort()) out.push({ kind: 'action', name, key: `action:${name}`, status });
  for (const name of [...provided.httpConnections].sort()) out.push({ kind: 'httpConnection', name, key: `httpConnection:${name}`, status });
  for (const key of [...provided.indexes].sort()) out.push({ kind: 'index', name: key, key: `index:${key}`, status });
  for (const name of [...provided.tools].sort()) out.push({ kind: 'tool', name, key: `tool:${name}`, status });
  return out;
}

function toolsFromManifest(manifest: PackageManifest): Set<string> {
  // Nur MCP-Tools (keine Funktionen) fuer den Tool-Abgleich.
  const tools = new Set<string>();
  for (const s of manifest.servers ?? []) {
    if (s.healthTool && isToolName(s.healthTool)) tools.add(s.healthTool);
  }
  for (const ix of manifest.indexes ?? []) {
    if (typeof ix.config?.tool === 'string' && isToolName(ix.config.tool)) tools.add(ix.config.tool);
  }
  for (const tool of manifest.allowTools ?? []) {
    if (typeof tool === 'string' && isToolName(tool)) tools.add(tool);
  }
  return tools;
}

function templateEffects(packageId: string, row: InstalledPackageRow | undefined, input: PackageEffectsInput): PackageEffects {
  const derived = listInstalledPackages().filter((p) => p.kind === 'capability' && p.template_id === packageId);
  const changes: EffectChange[] = [];
  let changeText: string | null = null;
  if (input.mode === 'update' && input.candidate) {
    const applied = appliedCandidate(packageId, input.candidate.manifest, input.candidate.values ?? {});
    const storedManifest = row?.manifest ? parseStoredManifest(row.manifest) : null;
    const storedHash = row?.manifest_hash;
    const nextHash = storedManifest ? manifestHash(applied) : null;
    if (storedHash && nextHash && storedHash === nextHash) {
      return { packageId, packageKind: 'template', changes: [], capabilities: [], other: [], attentionCapabilityIds: [] };
    }
    changes.push({
      kind: 'package',
      name: packageId,
      key: `package:${packageId}`,
      status: 'changed',
      detail: 'Vorlage geändert - bestehende Fähigkeiten behalten ihren Snapshot',
    });
    changeText = 'Vorlage geändert - bestehende Fähigkeiten behalten ihren Snapshot';
  } else {
    const status: EffectChangeStatus = input.mode === 'remove' ? 'removed' : 'deactivated';
    changes.push({
      kind: 'package',
      name: packageId,
      key: `package:${packageId}`,
      status,
      detail: status === 'removed' ? 'Vorlage entfernt - bestehende Fähigkeiten bleiben nutzbar' : 'Vorlage deaktiviert - bestehende Fähigkeiten bleiben nutzbar',
    });
    changeText = status === 'removed'
      ? 'Vorlage entfernt - bestehende Fähigkeiten bleiben nutzbar'
      : 'Vorlage deaktiviert - bestehende Fähigkeiten bleiben nutzbar';
  }
  const capabilities: AffectedCapability[] = derived
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => {
      const enabled = p.enabled !== 0;
      return {
        id: p.id,
        title: p.title ?? p.id,
        enabled,
        category: enabled ? 'stays_usable' : 'hint',
        references: [],
        changes: changeText ? [changeText] : [],
        reason: 'Bestehende Fähigkeiten nutzen ihren gespeicherten Snapshot (Vorlagen-Update ändert sie nicht)',
      };
    });
  return { packageId, packageKind: 'template', changes, capabilities, other: [], attentionCapabilityIds: [] };
}

export function packageEffects(packageId: string, input: PackageEffectsInput = { mode: 'deactivate' }): PackageEffects {
  const row = getInstalledPackage(packageId);
  const kind = row?.kind ?? (input.candidate ? derivePackageKind(input.candidate.manifest) : 'driver');
  if (kind === 'template') return templateEffects(packageId, row, input);

  const rows = listInstalledPackages();
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const activeIds = new Set(rows.filter((r) => r.enabled !== 0).map((r) => r.id));

  const current = currentProvided(packageId);
  let provided: ProvidedElements = current;
  let changes: EffectChange[] = [];

  if (input.mode === 'update' && input.candidate) {
    const values = input.candidate.values ?? {};
    const applied = appliedCandidate(packageId, input.candidate.manifest, values);
    provided = emptyProvided();
    addItemElements(packageId, provided);
    addManifestElements(applied, provided);
    // Kandidat-Tools stehen fuer "neu/entfernt" fest (packageDiff fuehrt
    // Allowlist-Aenderungen nicht als Item-Diff).
    const candidateTools = toolsFromManifest(applied);
    const currentTools = current.tools;
    const diffs = packageDiff(input.candidate.manifest, values);
    changes = [];
    for (const diff of diffs) {
      if (diff.kind === 'allowTools') continue;
      const status = mapDiffStatus(diff.status);
      if (status === 'unchanged') continue;
      if (
        diff.kind !== 'server' &&
        diff.kind !== 'function' &&
        diff.kind !== 'action' &&
        diff.kind !== 'httpConnection' &&
        diff.kind !== 'index'
      ) {
        continue;
      }
      changes.push({
        kind: diff.kind,
        name: diff.name,
        key: diff.key,
        status,
        ...(diff.fields.length ? { fields: diff.fields.map((f) => f.field) } : {}),
      });
    }
    for (const tool of [...candidateTools].sort()) {
      if (!currentTools.has(tool)) changes.push({ kind: 'tool', name: tool, key: `tool:${tool}`, status: 'new' });
    }
    for (const tool of [...currentTools].sort()) {
      if (!candidateTools.has(tool)) changes.push({ kind: 'tool', name: tool, key: `tool:${tool}`, status: 'removed' });
    }
    if (row && row.version !== input.candidate.manifest.version) {
      changes.push({
        kind: 'package',
        name: packageId,
        key: `package:${packageId}`,
        status: 'changed',
        detail: `Version ${row.version} -> ${input.candidate.manifest.version}`,
      });
    }
  } else {
    const status: EffectChangeStatus = input.mode === 'remove' ? 'removed' : 'deactivated';
    changes = buildElementChanges(current, status);
  }

  // Deduplizieren + deterministisch sortieren.
  const changeMap = new Map<string, EffectChange>();
  for (const change of changes) {
    if (!changeMap.has(change.key)) changeMap.set(change.key, change);
  }
  changes = [...changeMap.values()].sort((a, b) => `${a.kind}:${a.name}`.localeCompare(`${b.kind}:${b.name}`));
  const elementChanges = changes.filter((c) => c.kind !== 'package' && c.status !== 'unchanged');
  const hasElementChange = elementChanges.length > 0;
  const serverChanges = input.mode === 'update' ? elementChanges.filter((c) => c.kind === 'server') : [];
  const serverReason = serverChanges.length
    ? `Server "${serverChanges.map((c) => c.name).join(', ')}" geändert - Tool-Namen nach dem Update live prüfen`
    : undefined;

  // Abhaengigkeiten live scannen.
  const rawRefs = scanReferences(packageId, provided, rows);

  // Eigentuemer der Items fuer "geteilt mit anderem aktiven Besitzer".
  const ownersByKey = new Map<string, string[]>();
  const packageTools = new Map<string, Set<string>>();
  for (const item of listAllPackageItems()) {
    const key = `${item.kind}:${item.name}`;
    const list = ownersByKey.get(key) ?? [];
    if (!list.includes(item.package_id)) list.push(item.package_id);
    ownersByKey.set(key, list);
    if (item.kind === 'allowTools') {
      const set = packageTools.get(item.package_id) ?? new Set<string>();
      for (const raw of item.name.split(',')) {
        const tool = raw.trim();
        if (tool && isToolName(tool)) set.add(tool);
      }
      packageTools.set(item.package_id, set);
    }
  }
  // MCP-Tools werden von Treibern "besessen" (Allowlist/Index-Config/Health).
  const toolProviders = new Map<string, Set<string>>();
  for (const pkg of rows) {
    if (pkg.kind !== 'driver') continue;
    const tools = new Set(packageTools.get(pkg.id) ?? []);
    const manifest = pkg.manifest ? parseStoredManifest(pkg.manifest) : null;
    if (manifest) for (const tool of toolsFromManifest(manifest)) tools.add(tool);
    for (const tool of tools) {
      const set = toolProviders.get(tool) ?? new Set<string>();
      set.add(pkg.id);
      toolProviders.set(tool, set);
    }
  }

  const isShared = (ref: EffectReference, ownerId: string | null): boolean => {
    if (ref.element === 'driver') return false;
    if (ref.element === 'tool') {
      const providers = toolProviders.get(ref.target) ?? new Set<string>();
      return [...providers].some((id) => id !== packageId && id !== ownerId && activeIds.has(id));
    }
    const name = ref.element === 'index' ? ref.key.slice('index:'.length) : ref.target;
    const owners = ownersByKey.get(`${ref.element}:${name}`) ?? [];
    return owners.some((id) => id !== packageId && id !== ownerId && activeIds.has(id));
  };

  const capRefs = new Map<string, EffectReference[]>();
  const otherGroups = new Map<string, AffectedOther>();
  const seenRaw = new Set<string>();
  for (const raw of rawRefs) {
    const change = changeMap.get(raw.match.key);
    let affected = raw.match.key.startsWith('package:')
      ? hasElementChange
      : Boolean(change && change.status !== 'unchanged');
    const serverAffected = !affected && serverChanges.length > 0;
    if (serverAffected) affected = true;
    if (!affected) continue;
    const status: EffectChangeStatus = change?.status ?? (serverAffected ? 'changed' : 'unchanged');
    const ref: EffectReference = {
      via: raw.via,
      element: raw.match.element,
      target: raw.match.target,
      key: raw.match.key,
      status,
      source: raw.source,
    };
    const nonSelfOwners = raw.owners.filter((id) => id !== packageId);
    if (raw.owners.length > 0 && nonSelfOwners.length === 0) continue;
    const targets: Array<{ key: string; owner: string | null; ownerKind: string; sourceKind: RawRef['sourceKind']; source: string }> = [];
    if (raw.owners.length === 0) {
      targets.push({
        key: `manual:${raw.sourceKind}:${raw.source}`,
        owner: null,
        ownerKind: 'manual',
        sourceKind: raw.sourceKind,
        source: raw.source,
      });
    } else {
      for (const ownerId of nonSelfOwners) {
        const ownerRow = rowById.get(ownerId);
        if (!ownerRow) continue;
        if (ownerRow.kind === 'capability') {
          targets.push({ key: `cap:${ownerId}`, owner: ownerId, ownerKind: 'capability', sourceKind: 'package', source: ownerId });
        } else {
          targets.push({ key: `pkg:${ownerId}`, owner: ownerId, ownerKind: ownerRow.kind, sourceKind: 'package', source: ownerId });
        }
      }
    }
    for (const target of targets) {
      const dedupe = `${target.key}|${raw.sourceKind}|${raw.source}|${ref.via}|${ref.target}`;
      if (seenRaw.has(dedupe)) continue;
      seenRaw.add(dedupe);
      if (target.key.startsWith('cap:')) {
        const list = capRefs.get(target.owner!) ?? [];
        list.push(ref);
        capRefs.set(target.owner!, list);
      } else {
        const group = otherGroups.get(target.key) ?? {
          owner: target.owner,
          ownerKind: target.ownerKind,
          sourceKind: target.sourceKind,
          source: target.source,
          category: 'warn' as EffectCategory,
          references: [],
          changes: [],
        };
        group.references.push(ref);
        otherGroups.set(target.key, group);
      }
    }
  }

  const changeTextsFor = (refs: EffectReference[]): string[] => {
    const texts = new Set<string>();
    for (const ref of refs) {
      if (ref.key.startsWith('package:')) {
        const change = changeMap.get(ref.key);
        if (change) texts.add(describeChange(change));
        continue;
      }
      const change = changeMap.get(ref.key);
      if (change && change.status !== 'unchanged') texts.add(describeChange(change));
    }
    for (const sc of serverChanges) texts.add(describeChange(sc));
    if (!texts.size) {
      for (const c of elementChanges) texts.add(describeChange(c));
    }
    return [...texts].sort();
  };

  const capabilities: AffectedCapability[] = [];
  for (const [capId, refs] of capRefs) {
    const capRow = rowById.get(capId);
    if (!capRow) continue;
    const enabled = capRow.enabled !== 0;
    const allShared = refs.every((r) => isShared(r, capId));
    const category: EffectCategory = !enabled ? 'hint' : allShared ? 'stays_usable' : 'warn';
    capabilities.push({
      id: capId,
      title: capRow.title ?? capId,
      enabled,
      category,
      references: refs.sort((a, b) => `${a.via}:${a.target}:${a.source}`.localeCompare(`${b.via}:${b.target}:${b.source}`)),
      changes: changeTextsFor(refs),
      ...(serverReason ? { reason: serverReason } : {}),
    });
  }
  capabilities.sort((a, b) => a.id.localeCompare(b.id));

  const other: AffectedOther[] = [];
  for (const group of otherGroups.values()) {
    const ownerRow = group.owner ? rowById.get(group.owner) : undefined;
    const enabled = !ownerRow || ownerRow.enabled !== 0;
    const allShared = group.references.every((r) => isShared(r, group.owner));
    const category: EffectCategory = !enabled ? 'hint' : allShared ? 'stays_usable' : 'warn';
    other.push({
      ...group,
      category,
      references: group.references.sort((a, b) => `${a.via}:${a.target}:${a.source}`.localeCompare(`${b.via}:${b.target}:${b.source}`)),
      changes: changeTextsFor(group.references),
    });
  }
  other.sort((a, b) => `${a.owner ?? '~'}:${a.source}`.localeCompare(`${b.owner ?? '~'}:${b.source}`));

  const attentionCapabilityIds = capabilities.filter((c) => c.enabled).map((c) => c.id);

  return {
    packageId,
    packageKind: row?.kind ?? 'driver',
    changes,
    capabilities,
    other,
    attentionCapabilityIds,
  };
}
