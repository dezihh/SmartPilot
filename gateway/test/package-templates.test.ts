// Iteration 3: Paket-Arten (Treiber/Vorlage/Faehigkeit), Migration 13,
// Vorlagen-Manifeste mit ${cap}, Regeln, Install/Update-Schutz und Backup.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import Database from 'better-sqlite3';

process.env.ADMIN_TOKEN = 'tpl-admin-token';
process.env.API_TOKEN = 'tpl-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'tpl-llm-key';
process.env.LLM_MODEL = 'tpl-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb, MIGRATIONS, LATEST_SCHEMA_VERSION } = await import('../src/db/schema.js');
const { runMigrations } = await import('../src/db/migrations/runner.js');
const { installPackage, listInstalledPackages, listPackageItems, getInstalledPackage } = await import(
  '../src/db/packages.js'
);
const { getSetting, deleteSetting } = await import('../src/db/settings.js');
const {
  validateManifest,
  normalizeRules,
  DEFAULT_PACKAGE_RULES,
  substituteManifest,
  requiredParams,
  derivePackageKind,
  maskManifestSecrets,
  sha256Hex,
} = await import('../src/core/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('package-templates');
closeDb();
initDb(DB_PATH, true);

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          ...AUTH,
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* kein JSON */
          }
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      }
    );
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

function fakeResponse(status: number, text: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
    headers: { get: () => null },
  } as unknown as Response;
}

function stubRegistry(index: unknown, manifests: Record<string, unknown>): void {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.endsWith('/index.json')) return fakeResponse(200, JSON.stringify(index));
    const hit = Object.keys(manifests).find((id) => url.endsWith(`/${id}/manifest.json`));
    if (hit) return fakeResponse(200, JSON.stringify(manifests[hit]));
    return fakeResponse(404, '');
  }) as typeof fetch;
}

const TEMPLATE_MANIFEST = {
  id: 'wetter-vorlage',
  version: '1.0.0',
  name: 'Wetter-Vorlage',
  summary: 'S',
  description: 'D',
  params: [{ key: 'host', label: 'Host', default: 'h1' }],
  rules: { write: false, internet: true, modes: ['deterministic', 'hybrid'] },
  functions: [{ name: '${cap}', template: "{{ http('https://api.example.org/${host}') }}" }],
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      function_ref: '${cap}',
      trigger_phrases: ['wetter'],
      tools: [],
    },
  ],
  allowTools: ['fn_${cap}'],
};

const DRIVER_MANIFEST = {
  id: 'treiber-test',
  version: '1.0.0',
  name: 'Treiber-Test',
  summary: 'S',
  description: 'D',
  servers: [{ name: 'Treiber Srv', transport: 'http', url: 'https://mcp.example.org/rpc' }],
};

function cleanup(): void {
  const db = getDb();
  db.exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM mcp_servers;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM http_connections;
  `);
  deleteSetting('agent_tools');
  deleteSetting('registry_language');
}

beforeEach(() => {
  cleanup();
});

// ---- Regeln, ${cap}-Validierung, Art ----

test('normalizeRules: Defaults, Teilwerte, ungueltige Felder', () => {
  const defaults = normalizeRules(undefined);
  assert.equal(defaults.ok, true);
  if (!defaults.ok) return;
  assert.deepEqual(defaults.rules, DEFAULT_PACKAGE_RULES);
  assert.equal(defaults.rules.write, false);
  assert.equal(defaults.rules.confirm, true);
  assert.deepEqual(defaults.rules.modes, ['deterministic', 'llm', 'hybrid']);

  const partial = normalizeRules({ write: true, modes: ['llm'] });
  assert.equal(partial.ok, true);
  if (!partial.ok) return;
  assert.equal(partial.rules.write, true);
  assert.equal(partial.rules.confirm, true, 'fehlende Felder bleiben sicher');
  assert.deepEqual(partial.rules.modes, ['llm']);
  assert.equal(partial.rules.followUp, 'inherit', 'Default: globaler Schalter');
  assert.deepEqual(partial.rules.followUpKeywords, []);

  for (const bad of [
    null,
    [],
    'ja',
    { write: 'ja' },
    { confirm: 1 },
    { unbekannt: true },
    { modes: [] },
    { modes: ['llm', 'frei'] },
    { modes: 'llm' },
    { followUp: 'immer' },
    { followUp: true },
  ]) {
    const res = normalizeRules(bad);
    assert.equal(res.ok, false, `ungueltig: ${JSON.stringify(bad)}`);
  }
});

test('normalizeRules: followUp und followUpKeywords (Grenzen, Normalisierung)', () => {
  for (const value of ['inherit', 'yes', 'no', 'llm']) {
    const res = normalizeRules({ followUp: value });
    assert.equal(res.ok, true, value);
    if (res.ok) assert.equal(res.rules.followUp, value);
  }
  const kw = normalizeRules({ followUpKeywords: ['  Temperatur ', 'temperatur', '', 'NEWS'] });
  assert.equal(kw.ok, true);
  if (kw.ok) assert.deepEqual(kw.rules.followUpKeywords, ['temperatur', 'news']);
  // Leere Liste erlaubt; Strings/Objekte nicht.
  for (const bad of [
    { followUpKeywords: 'temperatur' },
    { followUpKeywords: 'temperatur, news' },
    { followUpKeywords: null },
    { followUpKeywords: [1] },
    { followUpKeywords: ['a'.repeat(61)] },
    { followUpKeywords: Array.from({ length: 51 }, (_, i) => `w${i}`) },
  ]) {
    assert.equal(normalizeRules(bad).ok, false, JSON.stringify(bad).slice(0, 120));
  }
  const max = normalizeRules({ followUpKeywords: Array.from({ length: 50 }, (_, i) => `W${i}`) });
  assert.equal(max.ok, true, '50 Eintraege sind erlaubt');
  if (max.ok) assert.equal(max.rules.followUpKeywords.length, 50);
  // 60 Zeichen genau ist erlaubt.
  assert.equal(normalizeRules({ followUpKeywords: ['a'.repeat(60)] }).ok, true);
});

test('maskManifestSecrets: Secret-Werte maskiert, ${param}-Platzhalter bleiben', () => {
  const raw = {
    id: 'x',
    version: '1.0.0',
    name: 'X',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'token', label: 'Token', secret: true, default: 'geheim' },
      { key: 'pw', label: 'PW', type: 'password', default: '' },
      { key: 'host', label: 'Host', default: 'h1' },
    ],
    servers: [
      {
        name: 's',
        transport: 'http',
        url: 'https://x',
        auth_token: '${token}',
        env: { A: '${token}', B: 'literal' },
        headers: { Authorization: 'Bearer ${token}', 'X-Literal': 'abc' },
      },
    ],
    httpConnections: [{ name: 'c', baseUrl: 'https://x', headers: { 'X-Key': '${token}', 'X-Fixed': 'wert' } }],
  };
  const masked = maskManifestSecrets(raw as never);
  assert.equal(masked.params?.[0]?.default, '(gesetzt)');
  assert.equal(masked.params?.[1]?.default, '');
  assert.equal(masked.params?.[2]?.default, 'h1');
  assert.equal(masked.servers?.[0]?.auth_token, '${token}');
  assert.equal(masked.servers?.[0]?.env?.A, '${token}');
  assert.equal(masked.servers?.[0]?.env?.B, '(gesetzt)');
  assert.equal(masked.servers?.[0]?.headers?.Authorization, '(gesetzt)');
  assert.equal(masked.servers?.[0]?.headers?.['X-Literal'], '(gesetzt)');
  assert.equal(masked.httpConnections?.[0]?.headers?.['X-Key'], '${token}');
  assert.equal(masked.httpConnections?.[0]?.headers?.['X-Fixed'], '(gesetzt)');
  assert.equal(raw.params[0]?.default, 'geheim', 'Original bleibt unveraendert');
});

test('validateManifest: ${cap}-Platzhalter wird mit Dummy-Slug validiert und bleibt erhalten', () => {
  const tpl = {
    id: 'tpl-cap',
    version: '1.0.0',
    name: 'Template',
    summary: 'S',
    description: 'D',
    rules: { write: false, internet: true },
    params: [{ key: 'host', label: 'Host' }],
    functions: [{ name: 'f_${cap}', template: "{{ http('https://api.example.org/${host}') }}" }],
    actions: [
      {
        name: 'a_${cap}',
        mode: 'llm',
        function_ref: 'f_${cap}',
        tool_params: { 'f_${cap}': ['x'] },
        tools: ['fn_f_${cap}'],
      },
    ],
    httpConnections: [{ name: 'conn_${cap}', baseUrl: 'https://api.example.org' }],
    indexes: [{ key: 'idx_${cap}', config: { tool: 't' } }],
    allowTools: ['fn_f_${cap}'],
  };
  const valid = validateManifest(tpl);
  assert.equal(valid.ok, true, valid.ok ? '' : valid.errors.join('; '));
  if (valid.ok) {
    assert.equal(valid.manifest.functions?.[0]?.name, 'f_${cap}', 'Roh-Manifest bleibt erhalten');
  }
  // Namensregel greift weiterhin (nach Dummy-Ersetzung).
  assert.equal(
    validateManifest({ ...tpl, functions: [{ name: 'BAD_${cap}', template: 'x' }] }).ok,
    false,
  );
  // Param-Key cap ist reserviert.
  assert.equal(
    validateManifest({ ...tpl, params: [{ key: 'cap', label: 'Cap' }] }).ok,
    false,
  );
  // Regeln werden validiert.
  assert.equal(validateManifest({ ...tpl, rules: { write: 'ja' } }).ok, false);
  assert.equal(validateManifest({ ...tpl, rules: { write: true } }).ok, true);
  assert.equal(validateManifest({ ...tpl, rules: { followUp: 'yes', followUpKeywords: ['liste'] } }).ok, true);
  assert.equal(validateManifest({ ...tpl, rules: { followUp: 'manchmal' } }).ok, false);
  assert.equal(validateManifest({ ...tpl, rules: { followUpKeywords: 'liste' } }).ok, false);
});

test('substituteManifest erhaelt ${cap}; requiredParams ignoriert cap; Art abgeleitet', () => {
  const applied = substituteManifest(TEMPLATE_MANIFEST as never, { host: 'neu' }, { keep: ['cap'] });
  assert.equal(applied.functions?.[0]?.name, '${cap}');
  assert.equal(applied.actions?.[0]?.name, '${cap}');
  assert.match(applied.functions?.[0]?.template ?? '', /api\.example\.org\/neu/);
  assert.throws(() => substituteManifest(TEMPLATE_MANIFEST as never, {}, { keep: ['cap'] }), /Platzhalter host/);
  assert.deepEqual(requiredParams(TEMPLATE_MANIFEST as never), ['host']);
  assert.equal(derivePackageKind(TEMPLATE_MANIFEST as never), 'template');
  assert.equal(derivePackageKind(DRIVER_MANIFEST as never), 'driver');
});

// ---- Migration 13 ----

test('Migration 13: billige Uebernahme, Kollisionsschutz, Defaults', () => {
  const raw = new Database(':memory:');
  assert.equal(LATEST_SCHEMA_VERSION, 13);
  assert.equal(runMigrations(raw, MIGRATIONS.slice(0, 12)), 12);
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('home-assistant', '1.0.0', 'registry', ?, 1)").run(
    JSON.stringify({ name: 'Home Assistant', servers: [{ name: 'HA', transport: 'http', url: 'http://x' }] })
  );
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('wetter', '1.0.1', 'registry', ?, 0)").run(
    JSON.stringify({ name: 'Wetter (Open-Meteo)', functions: [{ name: 'wetter', template: 'x' }] })
  );
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('ohne-name', '1.0.0', 'seed', ?, 1)").run('{}');
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('alt', '1.0.0', 'registry', NULL, 1)").run();
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('alt-treiber', '1.0.0', 'registry', NULL, 1)").run();
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('leer', '1.0.0', 'registry', ?, 1)").run(
    JSON.stringify({ name: 'Leer', servers: [] })
  );
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('gemischt', '1.0.0', 'registry', ?, 1)").run(
    JSON.stringify({
      name: 'Gemischt',
      category: 'mixed',
      servers: [{ name: 'G', transport: 'http', url: 'https://x' }],
      functions: [{ name: 'g_fn', template: 'x' }],
    })
  );
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('koll', '1.0.0', 'import', ?, 1)").run(
    JSON.stringify({ name: 'Kollision', functions: [] })
  );
  raw.prepare("INSERT INTO packages (id, version, source, manifest, enabled) VALUES ('cap_koll', '1.0.0', 'import', ?, 1)").run(
    JSON.stringify({ name: 'Bestehend', servers: [{ name: 'S', transport: 'http', url: 'https://x' }] })
  );
  raw.prepare(
    "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('wetter', 'function', 'wetter_fn', 7, 'hash-w')"
  ).run();
  raw.prepare(
    "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('alt-treiber', 'server', 'Alt Srv', 1, 'hash-alt')"
  ).run();
  raw.prepare(
    "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('koll', 'function', 'koll_fn', 1, 'hash-k')"
  ).run();
  raw.prepare(
    "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('cap_koll', 'function', 'keep_fn', 2, 'hash-keep')"
  ).run();

  assert.equal(runMigrations(raw, MIGRATIONS), 13);
  const cols = (raw.prepare('PRAGMA table_info(packages)').all() as { name: string }[]).map((c) => c.name);
  for (const col of ['kind', 'template_id', 'title', 'rules', 'attention']) assert.ok(cols.includes(col), `Spalte ${col}`);

  const ha = raw.prepare("SELECT * FROM packages WHERE id = 'home-assistant'").get() as Record<string, unknown>;
  assert.equal(ha.kind, 'driver');
  assert.equal(ha.template_id, null);
  assert.equal(ha.attention, 0);

  // Config-Paket -> Faehigkeit mit cap_-ID, Titel, Regeln, enabled bleibt.
  const cap = raw.prepare("SELECT * FROM packages WHERE id = 'cap_wetter'").get() as Record<string, unknown>;
  assert.ok(cap, 'cap_wetter angelegt');
  assert.equal(cap.kind, 'capability');
  assert.equal(cap.template_id, 'wetter');
  assert.equal(cap.title, 'Wetter (Open-Meteo)');
  assert.equal(cap.rules, '{}');
  assert.equal(cap.enabled, 0);
  assert.equal(cap.manifest_hash, null);
  assert.equal((raw.prepare("SELECT count(*) c FROM packages WHERE id = 'wetter'").get() as { c: number }).c, 0);
  const item = raw.prepare("SELECT * FROM package_items WHERE package_id = 'cap_wetter'").get() as Record<string, unknown>;
  assert.equal(item.kind, 'function');
  assert.equal(item.name, 'wetter_fn');
  assert.equal(item.row_id, 7);
  assert.equal(item.content_hash, 'hash-w');

  const noName = raw.prepare("SELECT id, kind, template_id, title FROM packages WHERE id = 'cap_ohne-name'").get() as Record<string, unknown>;
  assert.equal(noName.kind, 'capability');
  assert.equal(noName.template_id, 'ohne-name');
  assert.equal(noName.title, 'ohne-name');

  // Kollision: Ziel existiert -> uebersprungen, nichts ueberschrieben.
  assert.ok(raw.prepare("SELECT 1 FROM packages WHERE id = 'koll'").get());
  assert.equal((raw.prepare("SELECT kind FROM packages WHERE id = 'koll'").get() as { kind: string }).kind, 'driver');
  assert.equal((raw.prepare("SELECT template_id FROM packages WHERE id = 'koll'").get() as { template_id: string | null }).template_id, null);
  assert.equal(
    (raw.prepare("SELECT package_id FROM package_items WHERE name = 'koll_fn'").get() as { package_id: string }).package_id,
    'koll'
  );
  assert.equal(
    (raw.prepare("SELECT content_hash FROM package_items WHERE package_id = 'cap_koll'").get() as { content_hash: string }).content_hash,
    'hash-keep'
  );

  // Ohne Manifest: Artefakt-Fallback - ohne Server-Item Faehigkeit, mit Server-Item Treiber.
  const alt = raw.prepare("SELECT id, kind, template_id, title FROM packages WHERE id = 'cap_alt'").get() as Record<string, unknown>;
  assert.ok(alt, 'cap_alt angelegt');
  assert.equal(alt.kind, 'capability');
  assert.equal(alt.template_id, 'alt');
  assert.equal(alt.title, 'alt');
  assert.equal((raw.prepare("SELECT count(*) c FROM packages WHERE id = 'alt'").get() as { c: number }).c, 0);
  const altDriver = raw.prepare("SELECT id, kind, template_id FROM packages WHERE id = 'alt-treiber'").get() as Record<string, unknown>;
  assert.ok(altDriver, 'alt-treiber bleibt');
  assert.equal(altDriver.kind, 'driver');
  assert.equal(altDriver.template_id, null);
  assert.equal(
    (raw.prepare("SELECT package_id FROM package_items WHERE name = 'Alt Srv'").get() as { package_id: string }).package_id,
    'alt-treiber'
  );

  // servers: [] ist kein Treiber -> Faehigkeit.
  const leer = raw.prepare("SELECT id, kind, template_id, title FROM packages WHERE id = 'cap_leer'").get() as Record<string, unknown>;
  assert.ok(leer, 'cap_leer angelegt');
  assert.equal(leer.kind, 'capability');
  assert.equal(leer.template_id, 'leer');
  assert.equal(leer.title, 'Leer');

  // category: mixed mit Server bleibt Treiber.
  const gemischt = raw.prepare("SELECT kind, template_id FROM packages WHERE id = 'gemischt'").get() as Record<string, unknown>;
  assert.equal(gemischt.kind, 'driver');
  assert.equal(gemischt.template_id, null);
  raw.close();
});

// ---- Vorlagen-Install/Update ----

test('Vorlage installieren legt nur die Paket-Zeile an', () => {
  const report = installPackage(TEMPLATE_MANIFEST as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: { host: 'h-neu' },
  });
  assert.deepEqual(report.created, []);
  assert.deepEqual(report.updated, []);
  assert.deepEqual(report.removed, []);
  const row = getInstalledPackage('wetter-vorlage')!;
  assert.equal(row.kind, 'template');
  assert.equal(row.template_id, null);
  assert.equal(row.title, 'Wetter-Vorlage');
  assert.equal(row.rules, JSON.stringify(TEMPLATE_MANIFEST.rules));
  assert.equal((JSON.parse(row.params) as Record<string, string>).host, 'h-neu');
  assert.match(row.manifest ?? '', /\$\{cap\}/, 'Manifest wird mit ${cap} gespeichert');
  assert.match(row.manifest ?? '', /\$\{host\}/, 'Manifest unsubstituiert gespeichert');
  assert.deepEqual(listPackageItems('wetter-vorlage'), []);
  assert.equal((getDb().prepare('SELECT count(*) c FROM tpl_functions').get() as { c: number }).c, 0);
  assert.equal((getDb().prepare('SELECT count(*) c FROM actions').get() as { c: number }).c, 0);
  assert.equal(getSetting('agent_tools'), undefined, 'Allowlist unberuehrt');

  // dryRun schreibt nichts.
  installPackage({ ...TEMPLATE_MANIFEST, id: 'tpl-dry' } as never, {
    source: 'import',
    values: { host: 'h1' },
    dryRun: true,
  });
  assert.equal(getInstalledPackage('tpl-dry'), undefined);
});

test('Vorlagen-Update ersetzt die Zeile und laesst Faehigkeit + Items unberuehrt', () => {
  installPackage(TEMPLATE_MANIFEST as never, { source: 'registry', values: { host: 'h1' } });
  const db = getDb();
  db.prepare(
    `INSERT INTO packages (id, version, source, params, manifest, manifest_hash, enabled, kind, template_id, title, rules)
     VALUES ('cap_wetter_berlin', '1.0.0', 'capability', '{"host":"h1"}', '{"id":"wetter-vorlage"}', 'cap-hash', 1, 'capability', 'wetter-vorlage', 'Wetter Berlin', '{"write":true}')`
  ).run();
  db.prepare(
    "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('cap_wetter_berlin', 'function', 'wetter_berlin', NULL, 'cap-item-hash')"
  ).run();
  db.prepare("INSERT INTO tpl_functions (name, template) VALUES ('wetter_berlin', 'cap-template')").run();
  const beforeCap = db.prepare("SELECT * FROM packages WHERE id = 'cap_wetter_berlin'").get() as Record<string, unknown>;
  const beforeItem = db.prepare("SELECT * FROM package_items WHERE package_id = 'cap_wetter_berlin'").get() as Record<string, unknown>;

  const updated = {
    ...TEMPLATE_MANIFEST,
    version: '1.1.0',
    name: 'Wetter-Vorlage neu',
    rules: { write: true, confirm: false, modes: ['llm'] },
    functions: [{ name: '${cap}', template: 'NEU' }],
  };
  installPackage(updated as never, { source: 'registry', values: { host: 'h2' } });
  const tpl = getInstalledPackage('wetter-vorlage')!;
  assert.equal(tpl.version, '1.1.0');
  assert.equal(tpl.title, 'Wetter-Vorlage neu');
  assert.deepEqual(JSON.parse(tpl.rules ?? '{}'), updated.rules);
  assert.deepEqual(listPackageItems('wetter-vorlage'), []);

  assert.deepEqual(db.prepare("SELECT * FROM packages WHERE id = 'cap_wetter_berlin'").get(), beforeCap);
  assert.deepEqual(db.prepare("SELECT * FROM package_items WHERE package_id = 'cap_wetter_berlin'").get(), beforeItem);
  const fn = db.prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_berlin'").get() as { template: string };
  assert.equal(fn.template, 'cap-template');

  // Faehigkeit wird nicht ueber installPackage aktualisiert.
  assert.throws(
    () => installPackage({ ...updated, id: 'cap_wetter_berlin' } as never, { source: 'registry' }),
    /Faehigkeit/
  );
  // Art-Konflikt: Treiber-Manifest auf eine Vorlagen-ID.
  assert.throws(
    () => installPackage({ ...DRIVER_MANIFEST, id: 'wetter-vorlage' } as never, { source: 'registry' }),
    /als template installiert/
  );
});

test('Vorlagen-Update per configOnly aendert nur Parameter/Manifest', () => {
  installPackage(TEMPLATE_MANIFEST as never, { source: 'registry', registryUrl: 'https://r.example', values: { host: 'h1' } });
  const db = getDb();
  db.prepare("UPDATE packages SET installed_at = '2000-01-01 00:00:00' WHERE id = 'wetter-vorlage'").run();
  installPackage({ ...TEMPLATE_MANIFEST, version: '2.0.0', name: 'Neu' } as never, {
    source: 'import',
    values: { host: 'h2' },
    configOnly: true,
  });
  const row = getInstalledPackage('wetter-vorlage')!;
  assert.equal(row.version, '1.0.0');
  assert.equal(row.source, 'registry');
  assert.equal(row.registry_url, 'https://r.example');
  assert.equal(row.installed_at, '2000-01-01 00:00:00');
  assert.equal(row.title, 'Neu');
  assert.equal((JSON.parse(row.params) as Record<string, string>).host, 'h2');
});

test('Vorlage mit shell() wird ohne Installations-Ack installiert, legt aber keine Items an', () => {
  const dangerous = {
    id: 'shell-vorlage',
    version: '1.0.0',
    name: 'Shell',
    summary: 'S',
    description: 'D',
    functions: [{ name: 'sh_${cap}', template: "{{ shell('ls') }}" }],
  };
  const report = installPackage(dangerous as never, { source: 'registry' });
  assert.equal(report.dangerous, true);
  assert.equal(getInstalledPackage('shell-vorlage')?.kind, 'template');
  assert.deepEqual(listPackageItems('shell-vorlage'), []);
  // Auch das Update/ConfigOnly einer Vorlage bleibt ohne Ack.
  assert.doesNotThrow(() =>
    installPackage(
      { ...dangerous, version: '1.1.0', functions: [{ name: 'sh_${cap}', template: "{{ shell('pwd') }}" }] } as never,
      { source: 'registry', configOnly: true }
    )
  );
});

test('Treiber mit stdio/shell verlangt dangerousAck bei Install und Update', () => {
  const driver = {
    id: 'shell-treiber',
    version: '1.0.0',
    name: 'Shell-Treiber',
    summary: 'S',
    description: 'D',
    servers: [{ name: 'Shell Srv', transport: 'stdio', command: 'node' }],
    functions: [{ name: 'sh', template: "{{ shell('ls') }}" }],
  };
  assert.throws(() => installPackage(driver as never, { source: 'registry' }), /Bestaetigung/);
  assert.equal(getInstalledPackage('shell-treiber'), undefined);
  installPackage(driver as never, { source: 'registry', dangerousAck: true });
  assert.equal(getInstalledPackage('shell-treiber')?.kind, 'driver');
  const updated = { ...driver, version: '1.1.0', functions: [{ name: 'sh', template: "{{ shell('pwd') }}" }] };
  assert.throws(() => installPackage(updated as never, { source: 'registry' }), /Bestaetigung/);
  const report = installPackage(updated as never, { source: 'registry', dangerousAck: true });
  assert.ok(report.updated.includes('function:sh'));
});

// ---- Registry-Routen: Art-Trennung, Faehigkeiten-Schutz, Listen ----

test('Registry: Index-Art und Manifest-Art muessen passen', async () => {
  const mismatched = DRIVER_MANIFEST;
  const index = {
    registryVersion: 1,
    packages: [
      {
        id: 'treiber-test',
        name: mismatched.name,
        summary: mismatched.summary,
        version: mismatched.version,
        kind: 'template',
        sha256: sha256Hex(JSON.stringify(mismatched)),
      },
    ],
  };
  stubRegistry(index, { 'treiber-test': mismatched });
  await call('GET', '/admin/api/packages/registry?force=1');
  assert.equal((await call('GET', '/admin/api/packages/manifest/treiber-test')).status, 502);
  const install = await call('POST', '/admin/api/packages/treiber-test/install', {});
  assert.equal(install.status, 400);
  assert.match(String((install.json as { error: string }).error), /markiert/);
  assert.equal(getInstalledPackage('treiber-test'), undefined);
});

test('Registry: Vorlage installieren, Treiber als Treiber, Art-Konflikt und Faehigkeiten-Schutz', async () => {
  const tplBytes = JSON.stringify(TEMPLATE_MANIFEST);
  const drvBytes = JSON.stringify(DRIVER_MANIFEST);
  const index = {
    registryVersion: 1,
    packages: [
      { id: TEMPLATE_MANIFEST.id, name: TEMPLATE_MANIFEST.name, summary: 'S', version: '1.0.0', kind: 'template', sha256: sha256Hex(tplBytes) },
      { id: DRIVER_MANIFEST.id, name: DRIVER_MANIFEST.name, summary: 'S', version: '1.0.0', kind: 'driver', sha256: sha256Hex(drvBytes) },
    ],
  };
  stubRegistry(index, { [TEMPLATE_MANIFEST.id]: TEMPLATE_MANIFEST, [DRIVER_MANIFEST.id]: DRIVER_MANIFEST });
  await call('GET', '/admin/api/packages/registry?force=1');

  const tplInstall = await call('POST', `/admin/api/packages/${TEMPLATE_MANIFEST.id}/install`, { params: { host: 'h1' } });
  assert.equal(tplInstall.status, 200, tplInstall.text);
  assert.equal(getInstalledPackage(TEMPLATE_MANIFEST.id)?.kind, 'template');
  assert.deepEqual(listPackageItems(TEMPLATE_MANIFEST.id), []);
  const report = (tplInstall.json as { report: { created: string[] } }).report;
  assert.deepEqual(report.created, []);

  const drvInstall = await call('POST', `/admin/api/packages/${DRIVER_MANIFEST.id}/install`, {});
  assert.equal(drvInstall.status, 200, drvInstall.text);
  assert.equal(getInstalledPackage(DRIVER_MANIFEST.id)?.kind, 'driver');
  assert.ok(listPackageItems(DRIVER_MANIFEST.id).some((i) => i.kind === 'server' && i.name === 'Treiber Srv'));

  // Vorlage nicht als Treiber ueberschreiben (Offline-Manifest mit Server).
  const wrong = await call('POST', `/admin/api/packages/${TEMPLATE_MANIFEST.id}/install`, {
    manifest: { ...DRIVER_MANIFEST, id: TEMPLATE_MANIFEST.id },
  });
  assert.equal(wrong.status, 409);
  assert.match(String((wrong.json as { error: string }).error), /als template installiert/);

  // Faehigkeiten sind ueber Registry-Install/Konfiguration geschuetzt.
  const db = getDb();
  db.prepare(
    `INSERT INTO packages (id, version, source, manifest, manifest_hash, enabled, kind, template_id, title, rules, attention)
     VALUES ('cap_geschuetzt', '1.0.0', 'capability', ?, 'h', 1, 'capability', 'wetter-vorlage', 'Wetter Berlin', '{"write":true}', 1)`
  ).run(JSON.stringify({ ...TEMPLATE_MANIFEST, id: 'cap_geschuetzt' }));
  const capInstall = await call('POST', '/admin/api/packages/cap_geschuetzt/install', {
    manifest: { ...TEMPLATE_MANIFEST, id: 'cap_geschuetzt' },
  });
  assert.equal(capInstall.status, 409);
  assert.match(String((capInstall.json as { error: string }).error), /Faehigkeit/);
  const capPatch = await call('PATCH', '/admin/api/packages/cap_geschuetzt/config', { params: { host: 'x' } });
  assert.equal(capPatch.status, 409);
  assert.match(String((capPatch.json as { error: string }).error), /Faehigkeit/);

  // Listen/Views reichen Art, Titel, Vorlagen-Felder und Regeln durch.
  const list = await call('GET', '/admin/api/packages');
  assert.equal(list.status, 200);
  const installed = (list.json as { installed: Record<string, unknown>[] }).installed;
  const capRow = installed.find((p) => p.id === 'cap_geschuetzt')!;
  assert.equal(capRow.kind, 'capability');
  assert.equal(capRow.template_id, 'wetter-vorlage');
  assert.equal(capRow.title, 'Wetter Berlin');
  assert.equal(capRow.rules, '{"write":true}');
  assert.equal(capRow.attention, 1);
  const tplRow = installed.find((p) => p.id === TEMPLATE_MANIFEST.id)!;
  assert.equal(tplRow.kind, 'template');
  assert.equal(tplRow.title, 'Wetter-Vorlage');
  assert.ok(typeof tplRow.rules === 'string' && tplRow.rules.includes('"internet":true'));

  const cfg = await call('GET', `/admin/api/packages/${TEMPLATE_MANIFEST.id}/config`);
  assert.equal(cfg.status, 200);
  const cfgBody = cfg.json as Record<string, unknown>;
  assert.equal(cfgBody.kind, 'template');
  assert.equal(cfgBody.title, 'Wetter-Vorlage');
  assert.equal(cfgBody.templateVersion, '1.0.0');
  assert.ok(typeof cfgBody.rules === 'string');
  const cfgManifest = cfgBody.manifest as Record<string, unknown>;
  assert.equal(cfgManifest.id, TEMPLATE_MANIFEST.id, 'Manifest-JSON fuer die Experten-Sicht');
  assert.ok(Array.isArray(cfgManifest.functions));
  assert.ok(Array.isArray(cfgManifest.actions));

  const views = await call('POST', '/admin/api/packages/preview', { manifest: TEMPLATE_MANIFEST });
  assert.equal(views.status, 200);
  const view = (views.json as { manifest: Record<string, unknown> }).manifest;
  assert.equal(view.kind, 'template');
  assert.equal(view.title, 'Wetter-Vorlage');
  assert.deepEqual(view.rules, TEMPLATE_MANIFEST.rules);
});

// ---- Backup/Restore ----

test('Backup/Restore: neue Paket-Spalten ueberleben, alte Sicherungen bekommen Defaults', async () => {
  const db = getDb();
  db.prepare(
    `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, enabled, installed_at, kind, template_id, title, rules, attention)
     VALUES ('cap_backup', '2.0.0', 'capability', NULL, '{"a":"b"}', '{"id":"cap_backup"}', 'mh', 0, '2026-01-01 00:00:00', 'capability', 'tpl', 'Titel', '{"write":true}', 1)`
  ).run();
  db.prepare(
    "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('cap_backup', 'function', 'f', NULL, 'h')"
  ).run();
  const exportRes = await call('GET', '/admin/api/backup?tokens=1');
  assert.equal(exportRes.status, 200);
  const backup = exportRes.json as { packages: Record<string, unknown>[] };
  const exported = backup.packages.find((p) => p.id === 'cap_backup')!;
  assert.equal(exported.kind, 'capability');
  assert.equal(exported.template_id, 'tpl');
  assert.equal(exported.title, 'Titel');
  assert.equal(exported.rules, '{"write":true}');
  assert.equal(exported.attention, 1);

  // Wipe + Restore erhaelt alle neuen Spalten.
  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  const restore = await call('POST', '/admin/api/backup/restore', { backup, confirm: true });
  assert.equal(restore.status, 200, restore.text);
  const restored = db.prepare("SELECT * FROM packages WHERE id = 'cap_backup'").get() as Record<string, unknown>;
  assert.equal(restored.kind, 'capability');
  assert.equal(restored.template_id, 'tpl');
  assert.equal(restored.title, 'Titel');
  assert.equal(restored.rules, '{"write":true}');
  assert.equal(restored.attention, 1);
  assert.equal(restored.enabled, 0);

  // Alte Sicherung ohne die neuen Spalten -> Defaults.
  const oldBackup = {
    kind: 'smartpilot-config-backup',
    packages: [
      {
        id: 'alt-pkg',
        version: '1.0.0',
        source: 'registry',
        registry_url: null,
        params: null,
        manifest: JSON.stringify(DRIVER_MANIFEST),
        manifest_hash: 'x',
        enabled: 1,
        installed_at: '2025-01-01 00:00:00',
      },
    ],
  };
  const oldRestore = await call('POST', '/admin/api/backup/restore', { backup: oldBackup, confirm: true });
  assert.equal(oldRestore.status, 200, oldRestore.text);
  const oldRow = db.prepare("SELECT * FROM packages WHERE id = 'alt-pkg'").get() as Record<string, unknown>;
  assert.equal(oldRow.kind, 'driver');
  assert.equal(oldRow.template_id, null);
  assert.equal(oldRow.title, null);
  assert.equal(oldRow.rules, null);
  assert.equal(oldRow.attention, 0);

  assert.ok(listInstalledPackages().some((p) => p.id === 'alt-pkg'));
});
