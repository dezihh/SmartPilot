// AP4: Trigger-Kollision beim PATCH (Grossvater, Selbstausschluss, Codes) sowie
// additive Codes an den Create-409-Antworten. Keine echten Netzaufrufe.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'trigger-col-admin-token';
process.env.API_TOKEN = 'trigger-col-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'trigger-col-llm-key';
process.env.LLM_MODEL = 'trigger-col-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('trigger-collision-patch');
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

beforeEach(() => {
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
});

function call(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> | null; text: string }> {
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
        res.on('data', (chunk: string) => (text += chunk));
        res.on('end', () => {
          let json: Record<string, unknown> | null = null;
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

const TEMPLATE = {
  id: 'trigger-patch-vorlage',
  version: '1.0.0',
  name: 'Trigger Patch Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'phrase', label: 'Ausloeser', default: 'Standard Ausloeser', required: true, scope: 'capability' },
  ],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic'],
  },
  functions: [{ name: '${cap}_fn', template: 'ok' }],
  actions: [
    {
      name: '${cap}_a',
      mode: 'deterministic',
      function_ref: '${cap}_fn',
      trigger_phrases: ['${phrase}'],
      tools: [],
    },
  ],
  allowTools: ['fn_${cap}_fn'],
};

function installTemplate(): void {
  installPackage(TEMPLATE as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: { phrase: 'Standard Ausloeser' },
  });
}

async function createCapability(title: string, phrase: string): Promise<string> {
  const res = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title,
    params: { phrase },
  });
  assert.equal(res.status, 200, res.text);
  return String(res.json?.id);
}

function dbSnapshot(): { packages: unknown[]; items: unknown[]; actions: unknown[] } {
  const db = getDb();
  return {
    packages: db.prepare('SELECT * FROM packages ORDER BY id').all(),
    items: db.prepare('SELECT * FROM package_items ORDER BY package_id, kind, name').all(),
    actions: db.prepare('SELECT * FROM actions ORDER BY name').all(),
  };
}

function insertForeignAction(name: string, trigger: string): void {
  getDb()
    .prepare("INSERT INTO actions (name, mode, trigger_phrases, enabled) VALUES (?, 'llm', ?, 1)")
    .run(name, JSON.stringify([trigger]));
}

const URL_TEMPLATE = {
  ...TEMPLATE,
  id: 'trigger-patch-url-vorlage',
  params: [
    ...TEMPLATE.params,
    { key: 'url', label: 'Basis-URL', type: 'url', required: true, scope: 'capability' },
  ],
  httpConnections: [{ name: '${cap}_conn', baseUrl: '${url}' }],
};

function setStoredUrl(id: string, url: string): void {
  const row = getInstalledPackage(id)!;
  const params = JSON.parse(row.params ?? '{}') as Record<string, string>;
  params.url = url;
  getDb().prepare('UPDATE packages SET params = ? WHERE id = ?').run(JSON.stringify(params), id);
  const slug = id.startsWith('cap_') ? id.slice('cap_'.length) : id;
  getDb().prepare('UPDATE http_connections SET base_url = ? WHERE name = ?').run(url, `${slug}_conn`);
}

function clearSnapshotAllowPrivate(id: string): void {
  const row = getInstalledPackage(id)!;
  const manifest = JSON.parse(row.manifest ?? '{}') as {
    httpConnections?: { allowPrivate?: boolean }[];
  };
  for (const c of manifest.httpConnections ?? []) delete c.allowPrivate;
  getDb().prepare('UPDATE packages SET manifest = ? WHERE id = ?').run(JSON.stringify(manifest), id);
}

test('Create-409 traegt die additiven Codes name_conflict_exact/name_conflict_similar', async () => {
  installTemplate();
  await createCapability('Alpha Geraet', 'alpha trigger');

  const exact = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Beta Geraet',
    params: { phrase: 'alpha trigger' },
  });
  assert.equal(exact.status, 409, exact.text);
  assert.equal(exact.json?.code, 'name_conflict_exact');
  assert.ok((exact.json?.exact as unknown[]).length >= 1);

  const similar = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Gamma Geraet',
    params: { phrase: 'alpha triger' },
  });
  assert.equal(similar.status, 409, similar.text);
  assert.equal(similar.json?.code, 'name_conflict_similar');
  assert.equal(similar.json?.needsConfirmation, true);
  assert.ok((similar.json?.similar as unknown[]).length >= 1);
  assert.equal(getInstalledPackage('cap_beta_geraet'), undefined);
  assert.equal(getInstalledPackage('cap_gamma_geraet'), undefined);
});

test('PATCH auf exakt fremden Trigger -> 409 name_conflict_exact ohne Seiteneffekte', async () => {
  installTemplate();
  await createCapability('Alpha Geraet', 'alpha spezieller ausloeser');
  const betaId = await createCapability('Beta Geraet', 'beta eigener ausloeser');
  const before = dbSnapshot();

  const res = await call('PATCH', `/admin/api/capabilities/${betaId}`, {
    params: { phrase: 'alpha spezieller ausloeser' },
  });
  assert.equal(res.status, 409, res.text);
  assert.equal(res.json?.code, 'name_conflict_exact');
  assert.ok((res.json?.exact as unknown[]).length >= 1);
  assert.ok(
    (res.json?.exact as { kind: string; existingValue: string }[]).some(
      (m) => m.kind === 'trigger' && m.existingValue === 'alpha spezieller ausloeser'
    )
  );
  assert.deepEqual(dbSnapshot(), before);
});

test('PATCH auf aehnlichen neuen Trigger -> 409 needsConfirmation, mit confirmSimilar 200', async () => {
  installTemplate();
  await createCapability('Alpha Geraet', 'wetterbericht heute');
  const betaId = await createCapability('Beta Geraet', 'beta eigener ausloeser');
  const before = dbSnapshot();

  const res = await call('PATCH', `/admin/api/capabilities/${betaId}`, {
    params: { phrase: 'wetterbericht heut' },
  });
  assert.equal(res.status, 409, res.text);
  assert.equal(res.json?.code, 'name_conflict_similar');
  assert.equal(res.json?.needsConfirmation, true);
  assert.ok((res.json?.similar as unknown[]).length >= 1);
  assert.deepEqual(dbSnapshot(), before);

  const confirmed = await call('PATCH', `/admin/api/capabilities/${betaId}`, {
    params: { phrase: 'wetterbericht heut' },
    confirmSimilar: true,
  });
  assert.equal(confirmed.status, 200, confirmed.text);
  const stored = JSON.parse(getInstalledPackage(betaId)!.params) as Record<string, string>;
  assert.equal(stored.phrase, 'wetterbericht heut');
  const action = getDb()
    .prepare('SELECT trigger_phrases FROM actions WHERE name = ?')
    .get('beta_geraet_a') as { trigger_phrases: string };
  assert.deepEqual(JSON.parse(action.trigger_phrases), ['wetterbericht heut']);
});

test('Grossvater: vorbestehende Kollision blockiert nicht, neu kollidierender Trigger schon', async () => {
  installTemplate();
  const alphaId = await createCapability('Alpha Geraet', 'alter trigger');
  insertForeignAction('fremd_alt', 'alter trigger');

  // Unveraenderter Trigger-Param im Vollformular + anderes Feld -> 200.
  const same = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    title: 'Alpha Geraet',
    params: { phrase: 'alter trigger' },
  });
  assert.equal(same.status, 200, same.text);
  const otherField = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    rules: { confirm: false },
  });
  assert.equal(otherField.status, 200, otherField.text);

  insertForeignAction('fremd_neu', 'neuer kollisionstrigger');
  const before = dbSnapshot();
  const changed = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    params: { phrase: 'neuer kollisionstrigger' },
  });
  assert.equal(changed.status, 409, changed.text);
  assert.equal(changed.json?.code, 'name_conflict_exact');
  assert.deepEqual(dbSnapshot(), before);
});

test('Eigene Aktion/Trigger kollidieren nicht mit sich selbst', async () => {
  installTemplate();
  const alphaId = await createCapability('Alpha Geraet', 'eigener trigger eins');
  const changed = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    params: { phrase: 'eigener trigger zwei' },
  });
  assert.equal(changed.status, 200, changed.text);
  const renamed = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    title: 'Alpha Geraet Neu',
  });
  assert.equal(renamed.status, 200, renamed.text);
  assert.equal(getInstalledPackage(alphaId)!.title, 'Alpha Geraet Neu');
});

test('previousResolved nicht rekonstruierbar: unveraenderte Werte skippen, geaenderter Trigger blockiert', async () => {
  installPackage(URL_TEMPLATE as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: { phrase: 'Standard Ausloeser', url: 'https://public.example/api' },
  });
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: URL_TEMPLATE.id,
    title: 'Alpha Geraet',
    params: { phrase: 'alter trigger', url: 'https://public.example/api' },
  });
  assert.equal(created.status, 200, created.text);
  const alphaId = String(created.json?.id);
  // Alt-Snapshot mit privater URL ohne allowPrivate: alt nicht aufloesbar,
  // neu durch allowPrivate-Freigabe gueltig.
  setStoredUrl(alphaId, 'http://192.168.1.5/api');
  insertForeignAction('fremd_alt', 'alter trigger');

  const unchanged = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    allowPrivate: ['url'],
    dangerousAck: true,
  });
  assert.equal(unchanged.status, 200, unchanged.text);

  setStoredUrl(alphaId, 'http://192.168.1.5/api');
  clearSnapshotAllowPrivate(alphaId);
  insertForeignAction('fremd_neu', 'neuer kollisionstrigger');
  const before = dbSnapshot();
  const changed = await call('PATCH', `/admin/api/capabilities/${alphaId}`, {
    params: { phrase: 'neuer kollisionstrigger' },
    allowPrivate: ['url'],
    dangerousAck: true,
  });
  assert.equal(changed.status, 409, changed.text);
  assert.equal(changed.json?.code, 'name_conflict_exact');
  assert.deepEqual(dbSnapshot(), before);
});
