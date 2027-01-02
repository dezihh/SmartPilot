// Konfigurationsansicht: Beispiele und Funktions-Parameter einer Vorlage.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'cfg-examples-admin';
process.env.API_TOKEN = 'cfg-examples-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'cfg-examples-key';
process.env.LLM_MODEL = 'cfg-examples-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb } = await import('../src/db/schema.js');
const { installPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('packages-config-examples');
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

function call(method: string, path: string): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: PORT, path, method, headers: AUTH },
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
    req.end();
  });
}

test('GET /packages/:id/config liefert examples und functions mit Params', async () => {
  installPackage(
    {
      id: 'cfg-vorlage',
      version: '1.0.0',
      name: 'Cfg-Vorlage',
      summary: 'S',
      description: 'D',
      params: [
        { key: 'host', label: 'Host', default: 'api.example.org' },
        { key: 'unused', label: 'Unbenutzt', default: 'x' },
        { key: 'description', label: 'Beschreibung', scope: 'capability' },
      ],
      httpConnections: [{ name: '${cap}_conn', baseUrl: 'https://${host}' }],
      functions: [
        {
          name: '${cap}',
          description: 'Haupt ${description}',
          template: "{{ http('${cap}_conn:/x') }}",
        },
        { name: '${cap}_extra', description: 'Extra', template: 'statisch' },
      ],
      rules: {
        write: false,
        confirm: true,
        ssml: false,
        askWhenUnsure: true,
        index: false,
        internet: true,
        shell: false,
        modes: ['deterministic', 'llm', 'hybrid'],
      },
      examples: [
        {
          id: 'standard',
          label: 'Standard',
          description: 'Beispiel',
          title: 'Neue Faehigkeit',
          params: { host: 'api.example.com' },
          functions: ['${cap}'],
        },
      ],
    } as never,
    { source: 'import', values: { host: 'api.example.org' } }
  );
  const res = await call('GET', '/admin/api/packages/cfg-vorlage/config');
  assert.equal(res.status, 200, res.text);
  const examples = res.json.examples as { id: string }[];
  assert.equal(examples.length, 1);
  assert.equal(examples[0]!.id, 'standard');
  assert.deepEqual(res.json.functions, [
    { name: '${cap}', description: 'Haupt ${description}', params: ['host', 'description'] },
    { name: '${cap}_extra', description: 'Extra', params: [] },
  ]);
  assert.equal('allowPrivate' in res.json, false, 'nur bei Faehigkeiten');
});
test('GET /admin/api/packages/portainer/config liefert die Beispiel-Liste der Vorlage', async () => {
  const root = resolve(process.env.PACKAGES_DIR ?? '../packages');
  const manifest = JSON.parse(
    readFileSync(resolve(root, 'de/portainer/manifest.json'), 'utf8'),
  ) as Record<string, unknown>;
  installPackage(manifest as never, {
    source: 'import',
    values: { base_url: 'http://example.invalid:9000', api_key: 'synthetic-key' },
  });
  const res = await call('GET', '/admin/api/packages/portainer/config');
  assert.equal(res.status, 200, res.text);
  const examples = res.json.examples as { id: string; params?: Record<string, string> }[];
  assert.deepEqual(
    examples.map((e) => e.id).sort(),
    ['container-details', 'containers', 'images', 'system-status'],
  );
  for (const example of examples) {
    const keys = Object.keys(example.params ?? {});
    assert.deepEqual(keys, ['triggers'], `portainer/${example.id}: nur params.triggers erlaubt`);
    const triggers = example.params?.triggers;
    assert.equal(typeof triggers, 'string', `portainer/${example.id}: triggers muss ein String sein`);
    assert.ok(String(triggers).trim().length > 0, `portainer/${example.id}: triggers leer`);
    assert.doesNotMatch(String(triggers), /https?:\/\/|secret|api[_-]?key/i, `portainer/${example.id}: Secret/URL in triggers`);
  }
  assert.equal(res.json.version, '1.5.1');
  const values = res.json.values as Record<string, string>;
  assert.equal('base_url' in values, false, 'Vorlagen-Config speichert base_url nicht');
  assert.equal('api_key' in values, false, 'Vorlagen-Config speichert api_key nicht');
  assert.equal('endpoint_id' in values, false, 'Vorlagen-Config speichert endpoint_id nicht');
  assert.equal('triggers' in values, false, 'Vorlagen-Config speichert triggers nicht');
  const params = res.json.params as { key: string; scope?: string; type?: string; secret?: boolean }[];
  for (const key of ['base_url', 'api_key', 'endpoint_id', 'triggers']) {
    const param = params.find((p) => p.key === key);
    assert.ok(param, `portainer: ${key} fehlt`);
    assert.equal(param!.scope, 'capability', `portainer: ${key} scope`);
  }
  assert.equal(params.find((p) => p.key === 'base_url')?.type, 'url');
  assert.equal(params.find((p) => p.key === 'api_key')?.secret, true);
});
