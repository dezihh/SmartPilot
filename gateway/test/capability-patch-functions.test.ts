// PATCH /admin/api/capabilities/:id mit functions: Reduktion auf eine
// Teilmenge des gespeicherten Snapshots, Referenzintegritaet, Atomaritaet.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PackageManifest } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'cap-patch-fn-admin';
process.env.API_TOKEN = 'cap-patch-fn-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'cap-patch-fn-key';
process.env.LLM_MODEL = 'cap-patch-fn-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { getSetting, deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage, listPackageItems } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('capability-patch-functions');
closeDb();
initDb(DB_PATH, true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

function call(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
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
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(text) as Record<string, unknown>;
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

// Portainer-artiges Manifest: dynamische http()-Aufrufe ueber eine benannte
// Verbindung, vier Faehigkeits-Parameter, LLM-Vorgang mit Werkzeugliste.
const TEMPLATE: PackageManifest = {
  id: 'api-vorlage',
  version: '1.0.0',
  name: 'API-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'base_url', label: 'URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'Key', type: 'password', secret: true, scope: 'capability', required: true },
    { key: 'endpoint_id', label: 'Endpoint', scope: 'capability', required: true, default: '1' },
    {
      key: 'triggers',
      label: 'Ausloeser',
      type: 'text',
      scope: 'capability',
      required: true,
      default: 'api demo, container demo',
    },
  ],
  httpConnections: [
    {
      name: '${cap}_api',
      baseUrl: '${base_url}',
      headers: { 'X-API-Key': '${api_key}' },
      description: 'API (direkt)',
    },
  ],
  functions: [
    {
      name: '${cap}_system',
      description: 'Systemstatus',
      template: "{%- set d = http('${cap}_api:/api/system/status') -%}{{ d }}",
      sideEffect: 'read',
    },
    {
      name: '${cap}_endpoints',
      description: 'Endpunkte',
      template: "{%- set d = http('${cap}_api:/api/endpoints') -%}{{ d }}",
      sideEffect: 'read',
    },
    {
      name: '${cap}_containers',
      description: 'Container',
      template:
        "{%- set d = http('${cap}_api:/api/endpoints/' ~ (args.endpoint or ${endpoint_id}) ~ '/docker/containers/json?all=1') -%}{{ d }}",
      sideEffect: 'read',
    },
    {
      name: '${cap}_images',
      description: 'Images',
      template:
        "{%- set d = http('${cap}_api:/api/endpoints/' ~ (args.endpoint or ${endpoint_id}) ~ '/docker/images/json') -%}{{ d }}",
      sideEffect: 'read',
    },
  ],
  actions: [
    {
      name: '${cap}',
      mode: 'llm',
      trigger_phrases: ['${triggers}'],
      system_prompt: 'Endpoint ${endpoint_id}; nur freigegebene Werkzeuge verwenden.',
      tools: ['fn_${cap}_system', 'fn_${cap}_endpoints', 'fn_${cap}_containers', 'fn_${cap}_images'],
      enabled: true,
      side_effect: 'read',
      confirm: false,
    },
  ],
  allowTools: ['fn_${cap}_system', 'fn_${cap}_endpoints', 'fn_${cap}_containers', 'fn_${cap}_images'],
  indexes: [
    { key: '${cap}_idx_system', config: { tool: 'fn_${cap}_system', args: {} } },
    { key: '${cap}_idx_images', config: { tool: 'fn_${cap}_images', args: {} } },
  ],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: true,
    shell: false,
    modes: ['llm'],
  },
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
    DELETE FROM settings WHERE key LIKE 'entity_index%';
  `);
  deleteSetting('agent_tools');
  deleteSetting('registry_language');
}

beforeEach(() => {
  cleanup();
});

function installTemplate(): void {
  installPackage(structuredClone(TEMPLATE), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
  });
}

async function createCapability(title: string, overrides: Record<string, unknown> = {}) {
  const { params: extraParams, ...rest } = overrides;
  const res = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title,
    params: {
      base_url: 'https://api.example.com:9443',
      api_key: 'secret-key',
      endpoint_id: '7',
      triggers: `${title.toLowerCase()} trigger`,
      ...((extraParams as Record<string, unknown> | undefined) ?? {}),
    },
    ...rest,
  });
  assert.equal(res.status, 200, res.text);
  return res;
}

function snapshotOf(id: string): PackageManifest {
  return JSON.parse(getInstalledPackage(id)!.manifest ?? '{}') as PackageManifest;
}

function itemKeys(id: string): string[] {
  return listPackageItems(id)
    .map((i) => `${i.kind}:${i.name}`)
    .sort();
}

function functionNames(id: string): string[] {
  return listPackageItems(id)
    .filter((i) => i.kind === 'function')
    .map((i) => i.name)
    .sort();
}

function actionRow(slug: string): { tools: string[]; triggers: string[] } {
  const row = getDb()
    .prepare('SELECT tools, trigger_phrases FROM actions WHERE name = ?')
    .get(slug) as { tools: string | null; trigger_phrases: string | null };
  return {
    tools: JSON.parse(row.tools ?? '[]') as string[],
    triggers: JSON.parse(row.trigger_phrases ?? '[]') as string[],
  };
}

function connectionRow(slug: string): { base_url: string; headers: string; allow_private: number } {
  return getDb()
    .prepare('SELECT base_url, headers, allow_private FROM http_connections WHERE name = ?')
    .get(`${slug}_api`) as { base_url: string; headers: string; allow_private: number };
}

test('PATCH functions (Experten-UI-Namen): Teilmenge reduziert Snapshot und Live-Artefakte, Referenzen bleiben', async () => {
  installTemplate();
  await createCapability('Portainer Teil');
  const id = 'cap_portainer_teil';
  const slug = 'portainer_teil';
  assert.deepEqual(functionNames(id), [
    'portainer_teil_containers',
    'portainer_teil_endpoints',
    'portainer_teil_images',
    'portainer_teil_system',
  ]);

  // Format wie expert-view-functionEntries: aufgeloeste Namen (Slug statt ${cap}).
  const patched = await call('PATCH', `/admin/api/capabilities/${id}`, {
    functions: ['portainer_teil_containers', 'portainer_teil_images'],
  });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.json.id, id);
  assert.equal(patched.json.slug, slug);
  assert.equal(patched.json.kind, 'capability');
  assert.equal(patched.json.restartRequired, false);

  const snap = snapshotOf(id);
  assert.deepEqual(
    (snap.functions ?? []).map((f) => f.name).sort(),
    ['${cap}_containers', '${cap}_images']
  );
  assert.deepEqual(
    (snap.httpConnections ?? []).map((c) => c.name),
    ['${cap}_api'],
    'dynamische Verbindung bleibt erhalten'
  );
  assert.deepEqual(
    (snap.params ?? []).map((p) => p.key).sort(),
    ['api_key', 'base_url', 'endpoint_id', 'triggers']
  );
  assert.deepEqual(functionNames(id), ['portainer_teil_containers', 'portainer_teil_images']);
  const removed = (patched.json.report as { removed: string[] }).removed;
  assert.ok(removed.includes('function:portainer_teil_system'));
  assert.ok(removed.includes('function:portainer_teil_endpoints'));
  assert.ok(removed.includes('index:entity_index_portainer_teil_idx_system'));
  assert.ok(getDb().prepare('SELECT 1 FROM tpl_functions WHERE name = ?').get('portainer_teil_system') === undefined);
  assert.equal(getSetting('entity_index_portainer_teil_idx_system'), undefined);
  assert.ok(getSetting('entity_index_portainer_teil_idx_images') !== undefined);

  const action = actionRow(slug);
  assert.deepEqual(action.tools, ['fn_portainer_teil_containers', 'fn_portainer_teil_images']);
  assert.deepEqual(action.triggers, ['portainer teil trigger']);
  assert.ok(itemKeys(id).includes('action:portainer_teil'));
  assert.ok(itemKeys(id).includes('allowTools:fn_portainer_teil_containers,fn_portainer_teil_images'));
  assert.ok(!itemKeys(id).some((k) => k.startsWith('allowTools:') && k.includes('fn_portainer_teil_system')));

  const conn = connectionRow(slug);
  assert.equal(conn.base_url, 'https://api.example.com:9443');
  assert.match(conn.headers, /secret-key/);
  const row = getInstalledPackage(id)!;
  const values = JSON.parse(row.params) as Record<string, string>;
  assert.equal(values.base_url, 'https://api.example.com:9443');
  assert.equal(values.api_key, '(gesetzt)');
  assert.equal(values.endpoint_id, '7');
  assert.equal(values.triggers, 'portainer teil trigger');
});

test('PATCH functions (GET-config-Namen ${cap}): Teilmenge akzeptiert; anschliessend gilt nur der reduzierte Snapshot', async () => {
  installTemplate();
  await createCapability('Portainer Roh');
  const id = 'cap_portainer_roh';
  const cfg = await call('GET', `/admin/api/packages/${id}/config`);
  assert.equal(cfg.status, 200, cfg.text);
  const configNames = (cfg.json.functions as { name: string }[]).map((f) => f.name);
  assert.deepEqual(configNames, [
    '${cap}_system',
    '${cap}_endpoints',
    '${cap}_containers',
    '${cap}_images',
  ]);
  assert.equal(cfg.json.manifestHash, getInstalledPackage(id)!.manifest_hash);
  assert.ok(typeof cfg.json.manifestHash === 'string' && cfg.json.manifestHash.length > 0);

  const patched = await call('PATCH', `/admin/api/capabilities/${id}`, {
    functions: ['${cap}_containers', '${cap}_images'],
  });
  assert.equal(patched.status, 200, patched.text);
  assert.deepEqual(functionNames(id), ['portainer_roh_containers', 'portainer_roh_images']);
  const cfgAfter = await call('GET', `/admin/api/packages/${id}/config`);
  assert.deepEqual(
    (cfgAfter.json.functions as { name: string }[]).map((f) => f.name),
    ['${cap}_containers', '${cap}_images']
  );
  assert.equal(cfgAfter.json.manifestHash, getInstalledPackage(id)!.manifest_hash);
  assert.notEqual(cfgAfter.json.manifestHash, cfg.json.manifestHash, 'Hash folgt dem geaenderten Snapshot');

  // Funktion nur noch in der Vorlage (nicht im Snapshot) -> 400, keine Aenderung.
  const manifestBefore = getInstalledPackage(id)!.manifest;
  const itemsBefore = itemKeys(id);
  const revived = await call('PATCH', `/admin/api/capabilities/${id}`, {
    functions: ['${cap}_system'],
  });
  assert.equal(revived.status, 400, revived.text);
  assert.match(String(revived.json.error), /unbekannt/);
  assert.equal(getInstalledPackage(id)!.manifest, manifestBefore);
  assert.deepEqual(itemKeys(id), itemsBefore);
  assert.equal(getDb().prepare('SELECT 1 FROM tpl_functions WHERE name = ?').get('portainer_roh_system'), undefined);
});

test('PATCH functions: leere/ungueltige/unbekannte/doppelte Listen -> 400 ohne Datenanderung', async () => {
  installTemplate();
  await createCapability('Portainer Fehler');
  const id = 'cap_portainer_fehler';
  const before = {
    manifest: getInstalledPackage(id)!.manifest,
    hash: getInstalledPackage(id)!.manifest_hash,
    params: getInstalledPackage(id)!.params,
    items: itemKeys(id),
    tools: actionRow('portainer_fehler').tools,
    conn: connectionRow('portainer_fehler'),
  };
  const badBodies: unknown[] = [
    { functions: [] },
    { functions: ['unbekannt'] },
    { functions: ['${cap}_system', '${cap}_system'] },
    { functions: ['portainer_fehler_system', '${cap}_system'] },
    { functions: ['${cap}_containers', 7] },
    { functions: [''] },
    { functions: 'x' },
    { functions: null },
  ];
  for (const body of badBodies) {
    const res = await call('PATCH', `/admin/api/capabilities/${id}`, body);
    assert.equal(res.status, 400, `${JSON.stringify(body)}: ${res.text}`);
    assert.ok(Array.isArray(res.json.errors) && (res.json.errors as string[]).length > 0, res.text);
    const row = getInstalledPackage(id)!;
    assert.equal(row.manifest, before.manifest, `${JSON.stringify(body)}: Snapshot unveraendert`);
    assert.equal(row.manifest_hash, before.hash);
    assert.equal(row.params, before.params);
    assert.deepEqual(itemKeys(id), before.items);
    assert.deepEqual(actionRow('portainer_fehler').tools, before.tools);
    assert.deepEqual(connectionRow('portainer_fehler'), before.conn);
  }
});

test('PATCH: ohne functions unveraendert; Titel/Params/Regeln und functions gemeinsam editierbar', async () => {
  installTemplate();
  await createCapability('Portainer Bleibt');
  const keepId = 'cap_portainer_bleibt';
  const untouched = await call('PATCH', `/admin/api/capabilities/${keepId}`, {
    title: 'Portainer Bleibt Neu',
  });
  assert.equal(untouched.status, 200, untouched.text);
  assert.deepEqual(functionNames(keepId), [
    'portainer_bleibt_containers',
    'portainer_bleibt_endpoints',
    'portainer_bleibt_images',
    'portainer_bleibt_system',
  ]);
  assert.equal((snapshotOf(keepId).functions ?? []).length, 4);
  assert.equal(actionRow('portainer_bleibt').tools.length, 4);
  assert.ok(getSetting('entity_index_portainer_bleibt_idx_system') !== undefined);

  await createCapability('Portainer Combo');
  const comboId = 'cap_portainer_combo';
  const combo = await call('PATCH', `/admin/api/capabilities/${comboId}`, {
    title: 'Portainer Combo Neu',
    params: {
      base_url: 'https://neu.example.com:9443',
      endpoint_id: '8',
      triggers: 'combo eins, combo zwei',
    },
    rules: { internet: false },
    functions: ['${cap}_containers', '${cap}_images'],
  });
  assert.equal(combo.status, 200, combo.text);
  assert.equal(combo.json.title, 'Portainer Combo Neu');
  const snap = snapshotOf(comboId);
  assert.equal(snap.name, 'Portainer Combo Neu');
  assert.deepEqual((snap.functions ?? []).map((f) => f.name).sort(), ['${cap}_containers', '${cap}_images']);
  assert.deepEqual(
    (snap.params ?? []).map((p) => p.key).sort(),
    ['api_key', 'base_url', 'endpoint_id', 'triggers']
  );
  const action = actionRow('portainer_combo');
  assert.deepEqual(action.tools, ['fn_portainer_combo_containers', 'fn_portainer_combo_images']);
  assert.deepEqual(action.triggers, ['combo eins', 'combo zwei']);
  const conn = connectionRow('portainer_combo');
  assert.equal(conn.base_url, 'https://neu.example.com:9443');
  const fn = getDb()
    .prepare('SELECT template FROM tpl_functions WHERE name = ?')
    .get('portainer_combo_containers') as { template: string };
  assert.match(fn.template, /args\.endpoint or 8/);
  const rules = JSON.parse(getInstalledPackage(comboId)!.rules ?? '{}') as Record<string, unknown>;
  assert.equal(rules.internet, false);

  // Veralteter Hash -> 409, keine Aenderung; aktueller Hash -> 200.
  const stale = await call('PATCH', `/admin/api/capabilities/${comboId}`, {
    functions: ['${cap}_containers'],
    expectedManifestHash: 'veraltet',
  });
  assert.equal(stale.status, 409, stale.text);
  assert.deepEqual(functionNames(comboId), ['portainer_combo_containers', 'portainer_combo_images']);
  const hash = getInstalledPackage(comboId)!.manifest_hash ?? '';
  const fresh = await call('PATCH', `/admin/api/capabilities/${comboId}`, {
    functions: ['${cap}_containers', '${cap}_images'],
    expectedManifestHash: hash,
  });
  assert.equal(fresh.status, 200, fresh.text);
  assert.deepEqual(functionNames(comboId), ['portainer_combo_containers', 'portainer_combo_images']);
});

test('PATCH functions + Gefahrenaenderung: ohne Ack 400 im bestehenden Format, mit Ack angewendet', async () => {
  installTemplate();
  await createCapability('Portainer Netz');
  const id = 'cap_portainer_netz';
  const before = {
    manifest: getInstalledPackage(id)!.manifest,
    hash: getInstalledPackage(id)!.manifest_hash,
    items: itemKeys(id),
    conn: connectionRow('portainer_netz'),
  };
  const body = {
    params: { base_url: 'http://192.168.1.10:9000' },
    allowPrivate: ['base_url'],
    functions: ['${cap}_containers', '${cap}_images'],
  };
  const denied = await call('PATCH', `/admin/api/capabilities/${id}`, body);
  assert.equal(denied.status, 400, denied.text);
  assert.equal(denied.json.code, 'dangerous_ack');
  assert.equal(denied.json.dangerous, true);
  assert.deepEqual(denied.json.urlChanges, [
    { name: 'portainer_netz_api', from: 'https://api.example.com:9443', to: 'http://192.168.1.10:9000' },
  ]);
  assert.deepEqual(denied.json.connections, [
    { name: 'portainer_netz_api', baseUrl: 'http://192.168.1.10:9000', allowPrivate: true },
  ]);
  const rowDenied = getInstalledPackage(id)!;
  assert.equal(rowDenied.manifest, before.manifest);
  assert.equal(rowDenied.manifest_hash, before.hash);
  assert.deepEqual(itemKeys(id), before.items);
  assert.deepEqual(connectionRow('portainer_netz'), before.conn);

  const ok = await call('PATCH', `/admin/api/capabilities/${id}`, { ...body, dangerousAck: true });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(functionNames(id), ['portainer_netz_containers', 'portainer_netz_images']);
  const conn = connectionRow('portainer_netz');
  assert.equal(conn.base_url, 'http://192.168.1.10:9000');
  assert.equal(conn.allow_private, 1);
  assert.match(conn.headers, /secret-key/);
  const snap = snapshotOf(id);
  assert.deepEqual(
    (snap.params ?? []).map((p) => p.key).sort(),
    ['api_key', 'base_url', 'endpoint_id', 'triggers']
  );
});

test('PATCH functions: Titelkollision/confirmSimilar -> 409 ohne Aenderung, mit Bestaetigung angewendet', async () => {
  installTemplate();
  await createCapability('Wetterstation');
  await createCapability('Lichtschalter', { params: { triggers: 'lichtschalter trigger' } });
  const id = 'cap_wetterstation';
  const before = {
    manifest: getInstalledPackage(id)!.manifest,
    hash: getInstalledPackage(id)!.manifest_hash,
    items: itemKeys(id),
  };
  const clash = await call('PATCH', `/admin/api/capabilities/${id}`, {
    title: 'Lichtschalter',
    functions: ['${cap}_containers'],
  });
  assert.equal(clash.status, 409, clash.text);
  const row = getInstalledPackage(id)!;
  assert.equal(row.manifest, before.manifest);
  assert.equal(row.manifest_hash, before.hash);
  assert.deepEqual(itemKeys(id), before.items);

  const similar = await call('PATCH', `/admin/api/capabilities/${id}`, {
    title: 'Lichtschalter Neu',
    functions: ['${cap}_containers'],
  });
  assert.equal(similar.status, 409, similar.text);
  assert.equal(similar.json.needsConfirmation, true);
  assert.equal(getInstalledPackage(id)!.manifest, before.manifest);
  assert.deepEqual(itemKeys(id), before.items);

  const confirmed = await call('PATCH', `/admin/api/capabilities/${id}`, {
    title: 'Lichtschalter Neu',
    confirmSimilar: true,
    functions: ['${cap}_containers'],
  });
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(getInstalledPackage(id)!.title, 'Lichtschalter Neu');
  assert.deepEqual(functionNames(id), ['wetterstation_containers']);
});

test('PATCH functions bei Legacy-Faehigkeit ohne Manifest -> 400, nichts geschrieben', async () => {
  installTemplate();
  await createCapability('Portainer Legacy');
  const id = 'cap_portainer_legacy';
  getDb().prepare('UPDATE packages SET manifest = NULL WHERE id = ?').run(id);
  const itemsBefore = itemKeys(id);
  const res = await call('PATCH', `/admin/api/capabilities/${id}`, {
    functions: ['${cap}_containers'],
  });
  assert.equal(res.status, 400, res.text);
  assert.match(String(res.json.error), /ohne gespeichertes Manifest/);
  assert.equal(getInstalledPackage(id)!.manifest, null);
  assert.deepEqual(itemKeys(id), itemsBefore);
});
