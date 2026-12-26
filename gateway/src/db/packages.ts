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
  validateManifest,
  dangerSignature,
  isSecretParam,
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
  installed_at: string;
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

export function listPackageItems(id: string): PackageItemRow[] {
  return getDb().prepare('SELECT * FROM package_items WHERE package_id = ? ORDER BY kind, name').all(id) as PackageItemRow[];
}

export function listAllPackageItems(): PackageItemRow[] {
  return getDb().prepare('SELECT * FROM package_items ORDER BY package_id, kind, name').all() as PackageItemRow[];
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
  status: 'new' | 'changed' | 'unchanged' | 'conflict';
  fields: DiffField[];
}

class DryRunSignal extends Error {}

// Items mit lokaler Abweichung: der aktuelle DB-Stand (Server/Funktion/Index)
// weicht vom zuletzt vom Paket gesetzten Inhalt (package_items.content_hash) ab.
// Nur solche Items brauchen beim (Re-)Install eine Entscheidung.
export function conflictItems(packageId: string): string[] {
  const conflicts: string[] = [];
  for (const item of listPackageItems(packageId)) {
    if (item.kind === 'allowTools') continue;
    let content: unknown = null;
    if (item.kind === 'server') content = serverRowContent(item.name);
    else if (item.kind === 'function') content = functionRowContent(item.name);
    else if (item.kind === 'action') content = actionRowContent(item.name);
    else if (item.kind === 'httpConnection') content = httpConnectionRowContent(item.name);
    else if (item.kind === 'index') {
      const raw = getSetting(item.name);
      if (raw !== undefined) {
        try { content = JSON.parse(raw); } catch { content = raw; }
      }
    } else continue;
    if (content === null) continue; // Zeile fehlt -> wird neu angelegt, kein Konflikt
    if (hashContent(item.kind, item.name, content) !== item.content_hash) conflicts.push(`${item.kind}:${item.name}`);
  }
  return conflicts;
}

// Lokale Zeilen mit demselben Namen, die NICHT von diesem Paket stammen
// (Issue #25): Ein Install wuerde sie sonst ohne Rueckfrage ueberschreiben.
// Getrennt von conflictItems, weil dort nur paket-eigene Zeilen geprueft werden.
export function localCollisions(m: PackageManifest): string[] {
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

// Feld-Diff Ziel (Manifest) vs aktueller DB-Stand. Felder mit ${...} werden
// uebersprungen (Wert kommt erst aus den Parametern); Secrets werden maskiert.
function diffFields(target: Record<string, unknown>, current: Record<string, unknown>): DiffField[] {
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
    out.push({ field, from: mask && from != null ? '***' : from, to: mask && to != null ? '***' : to });
  }
  return out;
}

// Vorschau (kein Schreiben): je Item Status + geaenderte Felder.
export function packageDiff(m: PackageManifest): DiffItem[] {
  const conflicts = new Set(conflictItems(m.id));
  const out: DiffItem[] = [];
  const add = (kind: 'server' | 'function' | 'action' | 'httpConnection', name: string, target: Record<string, unknown>, current: Record<string, unknown> | null): void => {
    const key = `${kind}:${name}`;
    if (current == null) {
      out.push({ key, kind, name, status: 'new', fields: diffFields(target, {}) });
      return;
    }
    const fields = diffFields(target, current);
    const status: DiffItem['status'] = conflicts.has(key) ? 'conflict' : fields.length ? 'changed' : 'unchanged';
    out.push({ key, kind, name, status, fields });
  };
  for (const s of m.servers ?? []) add('server', s.name, serverContent(s), serverRowContent(s.name));
  for (const c of m.httpConnections ?? []) add('httpConnection', c.name, httpConnectionContent(c), httpConnectionRowContent(c.name));
  for (const f of m.functions ?? []) add('function', f.name, functionContent(f), functionRowContent(f.name));
  for (const a of m.actions ?? []) add('action', a.name, actionContent(a), actionRowContent(a.name));
  for (const ix of m.indexes ?? []) {
    const key = ix.key ? `entity_index_${ix.key}` : 'entity_index';
    const stored = getSetting(key);
    let current: unknown = null;
    if (stored !== undefined) {
      try { current = JSON.parse(stored); } catch { current = stored; }
    }
    const status: DiffItem['status'] = current == null ? 'new' : JSON.stringify(ix.config) === JSON.stringify(current) ? 'unchanged' : 'changed';
    out.push({ key: `index:${key}`, kind: 'index', name: key, status, fields: [] });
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
    if (key && typeof resolved === 'string' && resolved) out[key] = resolved;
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
    reverse(a.trigger_phrases, parseJson(row.trigger_phrases));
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

// Install = Upsert (mehrfach installieren ueberschreibt/aktualisiert).
// Provenienz in packages + package_items. dangerAck: bei shell()-Templates
// erforderlich. decisions: pro Item 'take' (Paket-Inhalt uebernehmen) oder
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
  }
): PackageReport {
  const db = getDb();
  const applied = substituteManifest(m, opts.values ?? {});
  const danger = manifestDangerous(applied);
  // Bei configOnly ist die Gefahrenstruktur bereits bestaetigt. Ein neues Ack
  // ist nur noetig, wenn sich der Inhalt der gefaehrlichen Felder aendert
  // (nicht schon bei jeder Parameter-Aenderung).
  let dangerChanged = true;
  if (opts.configOnly) {
    const installed = getInstalledPackage(m.id);
    const prev = installed?.manifest ? parseStoredManifest(installed.manifest) : null;
    const previous = prev ? substituteManifest(prev, existingParams(m.id, prev)) : null;
    dangerChanged = !previous || dangerSignature(previous) !== dangerSignature(applied);
  }
  if (danger.dangerous && !opts.dangerousAck && (!opts.configOnly || dangerChanged)) {
    throw new Error('Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)');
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
  const report: PackageReport = {
    created: [], updated: [], unchanged: [], kept: [], conflicts,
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
        report.created.push(key);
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
        throw new Error(`httpConnection "${c.name}": privates Ziel braucht allowPrivate`);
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
        report.created.push(key);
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
        report.created.push(key);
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
        report.created.push(key);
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
        (existed ? report.updated : report.created).push(itemKey);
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
    const safeParams: Record<string, string> = {};
    for (const p of m.params ?? []) safeParams[p.key] = isSecretParam(p) ? '(gesetzt)' : (opts.values?.[p.key] ?? p.default ?? '');
    const rawManifest = JSON.stringify(m);
    if (opts.configOnly) {
      const r = db.prepare(
        'UPDATE packages SET params = ?, manifest = ?, manifest_hash = ? WHERE id = ?'
      ).run(JSON.stringify(safeParams), rawManifest, manifestHash(applied), m.id);
      if (r.changes === 0) throw new Error(`Paket "${m.id}" ist nicht installiert`);
    } else {
      db.prepare(
        `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, installed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(id) DO UPDATE SET version = excluded.version, source = excluded.source,
         registry_url = excluded.registry_url, params = excluded.params, manifest = excluded.manifest,
         manifest_hash = excluded.manifest_hash, installed_at = datetime('now')`
      ).run(m.id, m.version, opts.source ?? 'registry', opts.registryUrl ?? null, JSON.stringify(safeParams), rawManifest, manifestHash(applied));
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
