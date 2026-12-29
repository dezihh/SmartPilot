// AP1: Alt-Faehigkeiten ohne lesbares Manifest (Legacy-Modus).
// Anlegen per API, dann manifest = NULL setzen; Verhalten von GET config,
// Legacy-PATCH, DELETE, ACK und Treiber-Registry-Fallback pruefen.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'legacy-admin-token';
process.env.API_TOKEN = 'legacy-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'legacy-llm-key';
process.env.LLM_MODEL = 'legacy-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { getSetting, deleteSetting } = await import('../src/db/settings.js');
const {
  installPackage,
  getInstalledPackage,
  listPackageItems,
  maskInstalledPackageParams,
} = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { DEFAULT_PACKAGE_RULES } = await import('../src/core/packages.js');

const DB_PATH = tmpDb('capability-legacy');
closeDb();
initDb(DB_PATH, true);

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
let fetchCalls: string[] = [];
let fetchHandler: (url: string) => Response = () => {
  throw new Error('Netz im Test gesperrt');
};
globalThis.fetch = (async (input: unknown) => {
  const url = String(input);
  fetchCalls.push(url);
  return fetchHandler(url);
}) as typeof fetch;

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
    body: null,
  } as unknown as Response;
}

const TEMPLATE = {
  id: 'legacy-vorlage',
  version: '1.4.0',
  name: 'Legacy Vorlage',
  summary: 'S',
  description: 'D',
  params: [{ key: 'host', label: 'Host', default: 'api.example.org', required: true }],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: true,
    shell: false,
    modes: ['deterministic', 'hybrid'],
  },
  functions: [
    { name: '${cap}_f', description: 'Legacy Funktion', template: "{{ http('https://${host}/${cap}') }}" },
  ],
  actions: [
    {
      name: '${cap}_a',
      mode: 'deterministic',
      function_ref: '${cap}_f',
      trigger_phrases: ['legacy trigger ${cap}'],
      tools: ['fn_${cap}_f'],
    },
  ],
  httpConnections: [{ name: '${cap}_c', baseUrl: 'https://${host}', allowPrivate: false }],
  indexes: [{ key: '${cap}_idx', config: { tool: 't', args: {} } }],
  allowTools: ['fn_${cap}_f'],
};

const DRIVER = {
  id: 'alt-treiber',
  version: '1.0.0',
  name: 'Alt Treiber',
  summary: 'S',
  description: 'D',
  servers: [{ name: 'alt_srv', transport: 'http', url: 'https://example.com' }],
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
  fetchCalls = [];
  fetchHandler = () => {
    throw new Error('Netz im Test gesperrt');
  };
}

beforeEach(() => {
  cleanup();
});

function installTemplate(): void {
  installPackage(TEMPLATE as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: { host: 'api.example.org' },
  });
}

async function createCapability(title: string, params: Record<string, string> = { host: 'alt.example' }): Promise<string> {
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title,
    params,
  });
  assert.equal(created.status, 200, created.text);
  const id = (created.json as { id: string }).id;
  getDb().prepare('UPDATE packages SET manifest = NULL WHERE id = ?').run(id);
  return id;
}

function packageState(id: string): Record<string, unknown> {
  const row = getInstalledPackage(id)!;
  return {
    title: row.title,
    manifest: row.manifest,
    manifest_hash: row.manifest_hash,
    params: row.params,
    rules: row.rules,
    attention: row.attention,
  };
}

function itemState(id: string): { kind: string; name: string; content_hash: string }[] {
  return listPackageItems(id).map((i) => ({ kind: i.kind, name: i.name, content_hash: i.content_hash }));
}

test('GET config: Faehigkeit mit manifest NULL -> Legacy-Antwort, 0 Registry-Aufrufe', async () => {
  installTemplate();
  const id = await createCapability('Legacy Info');
  fetchCalls = [];
  const res = await call('GET', `/admin/api/packages/${id}/config`);
  assert.equal(res.status, 200, res.text);
  const body = res.json as Record<string, unknown>;
  assert.equal(body.legacy, true);
  assert.equal(body.manifestSource, 'none');
  assert.deepEqual(body.params, []);
  assert.deepEqual(body.values, {});
  assert.deepEqual(body.examples, []);
  assert.deepEqual(body.allowPrivate, []);
  assert.equal('guide' in body, false);
  assert.equal('dangerous' in body, false);
  assert.equal('dangerousItems' in body, false);
  assert.deepEqual(body.manifestRules, DEFAULT_PACKAGE_RULES);
  assert.equal(body.templateVersion, TEMPLATE.version);
  assert.equal(body.title, 'Legacy Info');
  assert.equal(body.id, id);
  assert.equal(body.source, 'capability');
  assert.equal(body.kind, 'capability');
  assert.equal(body.template_id, TEMPLATE.id);
  assert.deepEqual(body.functions, [
    { name: 'legacy_info_f', description: '', params: [] },
  ]);
  assert.deepEqual(body.manifest, {
    id,
    name: 'Legacy Info',
    servers: [],
    httpConnections: [{ name: 'legacy_info_c' }],
    functions: [{ name: 'legacy_info_f' }],
    actions: [{ name: 'legacy_info_a' }],
    indexes: [{ key: 'legacy_info_idx' }],
    allowTools: ['fn_legacy_info_f'],
  });
  assert.equal(fetchCalls.length, 0, 'kein Registry-Aufruf fuer Alt-Faehigkeit');
});

test('GET config: ungueltiges JSON und von der Validierung abgelehntes Manifest -> Legacy', async () => {
  installTemplate();
  const id = await createCapability('Kaputtes Manifest');
  for (const raw of ['{kaputt', JSON.stringify({ id })]) {
    getDb().prepare('UPDATE packages SET manifest = ? WHERE id = ?').run(raw, id);
    fetchCalls = [];
    const res = await call('GET', `/admin/api/packages/${id}/config`);
    assert.equal(res.status, 200, res.text);
    const body = res.json as Record<string, unknown>;
    assert.equal(body.legacy, true);
    assert.equal(body.manifestSource, 'none');
    assert.deepEqual((body.functions as { name: string }[]).map((f) => f.name), ['kaputtes_manifest_f']);
    assert.equal(fetchCalls.length, 0);
  }
});

test('GET config: Faehigkeit ohne installierte Vorlage (source=registry) -> Legacy, templateVersion null', async () => {
  installTemplate();
  const id = await createCapability('Ohne Vorlage');
  getDb().prepare("UPDATE packages SET source = 'registry' WHERE id = ?").run(id);
  getDb().prepare('DELETE FROM packages WHERE id = ?').run(TEMPLATE.id);
  fetchCalls = [];
  const res = await call('GET', `/admin/api/packages/${id}/config`);
  assert.equal(res.status, 200, res.text);
  const body = res.json as Record<string, unknown>;
  assert.equal(body.legacy, true);
  assert.equal(body.manifestSource, 'none');
  assert.equal(body.source, 'registry');
  assert.equal(body.templateVersion, null);
  assert.equal(fetchCalls.length, 0);
});

test('PATCH Legacy: Titel aendern laesst Items, Zeilen und manifest NULL unberuehrt', async () => {
  installTemplate();
  const id = await createCapability('Legacy Titel');
  const before = packageState(id);
  const beforeItems = itemState(id);
  const res = await call('PATCH', `/admin/api/capabilities/${id}`, {
    title: 'Neuer Titel',
    params: {},
    allowPrivate: [],
  });
  assert.equal(res.status, 200, res.text);
  const body = res.json as Record<string, unknown>;
  assert.equal(body.id, id);
  assert.equal(body.slug, 'legacy_titel');
  assert.equal(body.title, 'Neuer Titel');
  assert.equal(body.attention, 0);
  assert.equal(body.restartRequired, false);
  assert.equal(body.restartHint, null);
  const report = body.report as Record<string, unknown>;
  assert.deepEqual(report.created, []);
  assert.deepEqual(report.updated, []);
  assert.deepEqual(report.removed, []);
  assert.deepEqual(report.kept, []);
  assert.equal(report.restartRequired, false);
  const after = packageState(id);
  assert.equal(after.title, 'Neuer Titel');
  assert.equal(after.manifest, null);
  assert.equal(after.manifest_hash, before.manifest_hash);
  assert.equal(after.params, before.params);
  assert.equal(after.rules, before.rules);
  assert.deepEqual(itemState(id), beforeItems);
  assert.ok(getDb().prepare('SELECT 1 FROM tpl_functions WHERE name = ?').get('legacy_titel_f'));
});

test('PATCH Legacy: followUp yes wird gespeichert, Regelrahmen fail-closed', async () => {
  installTemplate();
  const id = await createCapability('Follow Test');
  const res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { followUp: 'yes' } });
  assert.equal(res.status, 200, res.text);
  const body = res.json as { rules: Record<string, unknown> };
  assert.equal(body.rules.followUp, 'yes');
  const stored = JSON.parse(getInstalledPackage(id)!.rules ?? '{}') as Record<string, unknown>;
  assert.equal(stored.followUp, 'yes');
  assert.equal(stored.write, false);
  assert.equal(stored.shell, false);
  assert.equal(stored.internet, false);
  assert.equal(stored.confirm, true);
  // API-Default: fehlendes rules.modes ergibt deterministic (Opt-in hybrid).
  assert.deepEqual(stored.modes, ['deterministic']);
  assert.deepEqual(stored.followUpKeywords, []);
});

test('PATCH Legacy: shell true -> 400, nichts geaendert', async () => {
  installTemplate();
  const id = await createCapability('Shell Test');
  const before = packageState(id);
  const beforeItems = itemState(id);
  const res = await call('PATCH', `/admin/api/capabilities/${id}`, {
    title: 'Verboteener Titel',
    rules: { followUp: 'yes', shell: true },
  });
  assert.equal(res.status, 400, res.text);
  assert.deepEqual(packageState(id), before);
  assert.deepEqual(itemState(id), beforeItems);
});

test('PATCH Legacy: nichtleere params, allowPrivate oder decisions -> 400, nichts geaendert', async () => {
  installTemplate();
  const id = await createCapability('Block Test');
  const before = packageState(id);
  const beforeItems = itemState(id);
  for (const body of [
    { title: 'Geaendert', params: { host: 'neu.example' } },
    { title: 'Geaendert', allowPrivate: ['host'] },
    { title: 'Geaendert', decisions: { 'function:block_test_f': 'take' } },
  ]) {
    const res = await call('PATCH', `/admin/api/capabilities/${id}`, body);
    assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${res.text}`);
    assert.ok(String((res.json as { error?: string }).error ?? '').length > 0);
    assert.deepEqual(packageState(id), before);
    assert.deepEqual(itemState(id), beforeItems);
  }
});

test('PATCH Legacy: Titel-Kollision und falscher Hash -> 409, nichts geaendert', async () => {
  installTemplate();
  await createCapability('Wetter Berlin');
  const other = await createCapability('Wetter Hamburg');
  const before = packageState(other);
  const clash = await call('PATCH', `/admin/api/capabilities/${other}`, { title: 'wetter, berlin!' });
  assert.equal(clash.status, 409, clash.text);
  const stale = await call('PATCH', `/admin/api/capabilities/${other}`, {
    title: 'Neuer Name',
    expectedManifestHash: 'veraltet',
  });
  assert.equal(stale.status, 409, stale.text);
  assert.deepEqual(packageState(other), before);
});

test('DELETE Legacy: unveraenderte Items weg, lokal geaendertes Item bleibt und wird gemeldet', async () => {
  installTemplate();
  const id = await createCapability('Loesch Test');
  getDb().prepare("UPDATE tpl_functions SET template = 'LOKAL' WHERE name = ?").run('loesch_test_f');
  const res = await call('DELETE', `/admin/api/capabilities/${id}`);
  assert.equal(res.status, 200, res.text);
  const body = res.json as { id: string; report: { removed: string[]; kept: string[] } };
  assert.equal(body.id, id);
  assert.ok(body.report.removed.includes('action:loesch_test_a'));
  assert.ok(body.report.removed.includes('httpConnection:loesch_test_c'));
  assert.ok(body.report.removed.includes('index:entity_index_loesch_test_idx'));
  assert.ok(body.report.kept.some((k) => k.startsWith('function:loesch_test_f')));
  assert.equal(getInstalledPackage(id), undefined);
  assert.deepEqual(listPackageItems(id), []);
  const keptFn = getDb().prepare('SELECT template FROM tpl_functions WHERE name = ?').get('loesch_test_f') as
    | { template: string }
    | undefined;
  assert.equal(keptFn?.template, 'LOKAL');
  assert.equal(getDb().prepare('SELECT 1 FROM actions WHERE name = ?').get('loesch_test_a'), undefined);
  assert.equal(getDb().prepare('SELECT 1 FROM http_connections WHERE name = ?').get('loesch_test_c'), undefined);
  assert.equal(getSetting('entity_index_loesch_test_idx'), undefined);
});

test('ACK Legacy: setzt attention ohne Manifest auf 0', async () => {
  installTemplate();
  const id = await createCapability('Ack Test');
  getDb().prepare('UPDATE packages SET attention = 1 WHERE id = ?').run(id);
  const res = await call('POST', `/admin/api/capabilities/${id}/ack`, {});
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.json, { id, attention: 0 });
  const row = getInstalledPackage(id)!;
  assert.equal(row.attention, 0);
  assert.equal(row.manifest, null);
});

test('Maskierung fail-closed: Alt-Faehigkeit ohne Manifest liefert keinen Parameter-Klartext', async () => {
  installTemplate();
  const id = await createCapability('Maskiert Test');
  const plain = 'klartext-wert';
  getDb().prepare('UPDATE packages SET params = ? WHERE id = ?').run(JSON.stringify({ api_key: plain, leer: '' }), id);
  const row = getInstalledPackage(id)!;
  assert.equal(row.manifest, null);

  const listRes = await call('GET', '/admin/api/packages?kind=capability');
  assert.equal(listRes.status, 200, listRes.text);
  const listed = (listRes.json as { installed: { id: string; params: string }[] }).installed.find((p) => p.id === id);
  assert.ok(listed, 'Faehigkeit in der Paketliste');
  assert.deepEqual(JSON.parse(listed.params), { api_key: '(gesetzt)', leer: '' });
  assert.equal(listed.params.includes(plain), false, 'kein Klartext in der Paketliste');

  const capsRes = await call('GET', '/admin/api/capabilities');
  assert.equal(capsRes.status, 200, capsRes.text);
  const cap = (capsRes.json as { capabilities: { id: string; params: string }[] }).capabilities.find((c) => c.id === id);
  assert.ok(cap, 'Faehigkeit in der Faehigkeitsliste');
  assert.deepEqual(JSON.parse(cap.params), { api_key: '(gesetzt)', leer: '' });
  assert.equal(cap.params.includes(plain), false, 'kein Klartext in der Faehigkeitsliste');

  const backupRes = await call('GET', '/admin/api/backup');
  assert.equal(backupRes.status, 200);
  assert.equal(backupRes.text.includes(plain), false, 'kein Klartext im Backup ohne Tokens');

  // Treiber ohne Manifest behalten das bisherige Verhalten (nicht maskiert).
  const driver = {
    ...row,
    id: 'alt-treiber-row',
    kind: 'driver',
    manifest: null,
    params: JSON.stringify({ api_key: plain }),
  } as typeof row;
  assert.equal(maskInstalledPackageParams(driver), JSON.stringify({ api_key: plain }));
});

test('GET config: Treiber mit manifest NULL nutzt weiter den Registry-Fallback', async () => {
  installPackage(DRIVER as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    dangerousAck: true,
  });
  getDb().prepare('UPDATE packages SET manifest = NULL WHERE id = ?').run(DRIVER.id);
  fetchHandler = (url) => {
    if (url.endsWith('/index.json')) {
      return fakeResponse(
        200,
        JSON.stringify({
          registryVersion: 1,
          packages: [
            { id: DRIVER.id, name: DRIVER.name, summary: DRIVER.summary, version: DRIVER.version, kind: 'driver' },
          ],
        })
      );
    }
    if (url.endsWith(`/${DRIVER.id}/manifest.json`)) return fakeResponse(200, JSON.stringify(DRIVER));
    return fakeResponse(404, '');
  };
  fetchCalls = [];
  const res = await call('GET', `/admin/api/packages/${DRIVER.id}/config`);
  assert.equal(res.status, 200, res.text);
  const body = res.json as Record<string, unknown>;
  assert.equal(body.manifestSource, 'registry');
  assert.equal('legacy' in body, false);
  assert.equal((body.manifest as { id: string }).id, DRIVER.id);
  assert.ok(fetchCalls.some((u) => u.endsWith(`/${DRIVER.id}/manifest.json`)));
});
