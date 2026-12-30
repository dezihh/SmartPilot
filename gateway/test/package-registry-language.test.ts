// API-Smoke fuer den Sprachkanal der Paket-Registry:
// - registry_language=en waehlt packages/en/index.json;
// - DE-Vorlage -> EN-Reinstall (Upsert) ersetzt Manifest/Titel;
// - bestehende Faehigkeiten behalten ihren DE-Snapshot.
// Kein Netz: fetch ist als Registry-Stub gesetzt.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname } from 'node:path';
import { rmSync } from 'node:fs';

process.env.ADMIN_TOKEN = 'lang-admin-token';
process.env.API_TOKEN = 'lang-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'lang-llm-key';
process.env.LLM_MODEL = 'lang-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { getInstalledPackage } = await import('../src/db/packages.js');
const { setSetting, deleteSetting } = await import('../src/db/settings.js');
const { sha256Hex } = await import('../src/core/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('package-registry-language');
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
  cleanup();
  server.close();
  closeDb();
  rmSync(dirname(DB_PATH), { recursive: true, force: true });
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

const TEMPLATE_DE = {
  id: 'wetter-pilot',
  version: '1.0.0',
  name: 'Wetter-Pilot',
  summary: 'Deutsche Zusammenfassung',
  description: 'Deutsche Beschreibung',
  language: 'de',
  rules: { write: false, confirm: false, internet: true, modes: ['deterministic', 'hybrid'] },
  functions: [{ name: '${cap}_run', template: "{{ http('https://api.example.org') }}" }],
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      mode_from_rules: true,
      function_ref: '${cap}_run',
      trigger_phrases: ['wetter'],
      side_effect: 'read',
      enabled: true,
    },
  ],
  allowTools: ['fn_${cap}_run'],
  setupDocs: 'Deutsche Anleitung',
};

const TEMPLATE_EN = {
  ...TEMPLATE_DE,
  name: 'Weather Pilot',
  summary: 'English summary',
  description: 'English description',
  language: 'en',
  setupDocs: 'English guide',
  actions: [
    {
      ...TEMPLATE_DE.actions[0],
      trigger_phrases: ['weather'],
    },
  ],
};

function indexFor(manifest: typeof TEMPLATE_DE | typeof TEMPLATE_EN): unknown {
  const bytes = JSON.stringify(manifest);
  return {
    registryVersion: 1,
    packages: [
      {
        id: manifest.id,
        name: manifest.name,
        summary: manifest.summary,
        version: manifest.version,
        kind: 'template',
        category: 'function',
        sha256: sha256Hex(bytes),
      },
    ],
  };
}

const requestedUrls: string[] = [];

function stubLanguageRegistry(): void {
  const indexes: Record<string, unknown> = {
    de: indexFor(TEMPLATE_DE),
    en: indexFor(TEMPLATE_EN),
  };
  const manifests: Record<string, Record<string, unknown>> = {
    de: { [TEMPLATE_DE.id]: TEMPLATE_DE },
    en: { [TEMPLATE_EN.id]: TEMPLATE_EN },
  };
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    requestedUrls.push(url);
    const indexHit = /\/packages\/([a-z]{2})\/index\.json$/.exec(url);
    if (indexHit) {
      const idx = indexes[indexHit[1]!];
      return idx ? fakeResponse(200, JSON.stringify(idx)) : fakeResponse(404, '');
    }
    const manifestHit = /\/packages\/([a-z]{2})\/([^/]+)\/manifest\.json$/.exec(url);
    if (manifestHit) {
      const manifest = manifests[manifestHit[1]!]?.[manifestHit[2]!];
      return manifest ? fakeResponse(200, JSON.stringify(manifest)) : fakeResponse(404, '');
    }
    return fakeResponse(404, '');
  }) as typeof fetch;
}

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
  deleteSetting('registry_language');
}

beforeEach(() => {
  cleanup();
  requestedUrls.length = 0;
  stubLanguageRegistry();
});

test('Registry-Sprache: registry_language=en waehlt packages/en/index.json', async () => {
  setSetting('registry_language', 'en');
  const res = await call('GET', '/admin/api/packages?force=1');
  assert.equal(res.status, 200, res.text);
  const body = res.json as {
    language: string;
    registry: { id: string }[] | null;
    registryError: string | null;
  };
  assert.equal(body.language, 'en');
  assert.equal(body.registryError, null);
  assert.deepEqual(body.registry?.map((entry) => entry.id), ['wetter-pilot']);
  assert.ok(
    requestedUrls.some((url) => url.endsWith('/packages/en/index.json')),
    `EN-Index nicht geladen: ${requestedUrls.join(', ')}`,
  );
  assert.equal(
    requestedUrls.some((url) => url.includes('/packages/de/')),
    false,
    `DE-Kanal darf nicht geladen werden: ${requestedUrls.join(', ')}`,
  );
});

test('Registry-Sprache: DE-Install, EN-Reinstall ersetzt Manifest/Titel, Faehigkeit behaelt DE-Snapshot', async () => {
  // DE installieren (Default-Sprache).
  await call('GET', '/admin/api/packages/registry?force=1');
  assert.ok(requestedUrls.some((url) => url.endsWith('/packages/de/index.json')));
  const deInstall = await call('POST', `/admin/api/packages/${TEMPLATE_DE.id}/install`, {});
  assert.equal(deInstall.status, 200, deInstall.text);
  assert.ok(requestedUrls.some((url) => url.endsWith(`/packages/de/${TEMPLATE_DE.id}/manifest.json`)));
  const deList = await call('GET', '/admin/api/packages');
  assert.equal(deList.status, 200, deList.text);
  const deListBody = deList.json as {
    language: string;
    installed: { id: string; language?: string | null }[];
  };
  assert.equal(deListBody.language, 'de');
  assert.equal(deListBody.installed.find((p) => p.id === TEMPLATE_DE.id)?.language, 'de');
  const deCfg = await call('GET', `/admin/api/packages/${TEMPLATE_DE.id}/config`);
  assert.equal(deCfg.status, 200, deCfg.text);
  const deCfgBody = deCfg.json as { title: string; manifest: Record<string, unknown> };
  assert.equal(deCfgBody.title, 'Wetter-Pilot');
  assert.equal(deCfgBody.manifest.name, 'Wetter-Pilot');
  assert.equal(deCfgBody.manifest.language, 'de');

  // Faehigkeit aus der DE-Vorlage anlegen (Snapshot).
  const capCreate = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE_DE.id,
    title: 'Wetter Berlin',
    params: {},
  });
  assert.equal(capCreate.status, 200, capCreate.text);
  const capId = String((capCreate.json as { id: string }).id);
  const capBefore = getInstalledPackage(capId);
  assert.ok(capBefore, 'Faehigkeit fehlt');
  assert.equal(capBefore.kind, 'capability');
  assert.equal(capBefore.template_id, TEMPLATE_DE.id);
  const snapshotBefore = String(capBefore.manifest ?? '');
  assert.match(snapshotBefore, /Deutsche Beschreibung/);
  assert.equal(snapshotBefore.includes('English description'), false);

  // Sprache wechseln und dieselbe ID erneut aus der EN-Registry installieren.
  setSetting('registry_language', 'en');
  requestedUrls.length = 0;
  await call('GET', '/admin/api/packages/registry?force=1');
  const enInstall = await call('POST', `/admin/api/packages/${TEMPLATE_DE.id}/install`, {});
  assert.equal(enInstall.status, 200, enInstall.text);
  assert.ok(requestedUrls.some((url) => url.endsWith('/packages/en/index.json')));
  assert.ok(requestedUrls.some((url) => url.endsWith(`/packages/en/${TEMPLATE_EN.id}/manifest.json`)));

  const enCfg = await call('GET', `/admin/api/packages/${TEMPLATE_EN.id}/config`);
  assert.equal(enCfg.status, 200, enCfg.text);
  const enCfgBody = enCfg.json as { title: string; manifest: Record<string, unknown> };
  assert.equal(enCfgBody.title, 'Weather Pilot');
  assert.equal(enCfgBody.manifest.name, 'Weather Pilot');
  assert.equal(enCfgBody.manifest.description, 'English description');
  assert.equal(enCfgBody.manifest.language, 'en');

  const list = await call('GET', '/admin/api/packages');
  assert.equal(list.status, 200, list.text);
  const listBody = list.json as {
    language: string;
    installed: { id: string; kind?: string; title?: string; name?: string; language?: string | null }[];
  };
  assert.equal(listBody.language, 'en');
  assert.equal(listBody.installed.find((p) => p.id === TEMPLATE_EN.id)?.title, 'Weather Pilot');
  assert.equal(listBody.installed.find((p) => p.id === TEMPLATE_EN.id)?.name, 'Weather Pilot');
  assert.equal(listBody.installed.find((p) => p.id === TEMPLATE_EN.id)?.language, 'en');

  // Bestehende Faehigkeit bleibt unveraendert (DE-Snapshot).
  const capAfter = getInstalledPackage(capId);
  assert.ok(capAfter, 'Faehigkeit nach Reinstall fehlt');
  assert.equal(capAfter.kind, 'capability');
  assert.equal(capAfter.title, 'Wetter Berlin');
  assert.equal(String(capAfter.manifest ?? ''), snapshotBefore);
  assert.match(String(capAfter.manifest ?? ''), /Deutsche Beschreibung/);
  assert.equal(String(capAfter.manifest ?? '').includes('English description'), false);
});

test('Paket-Sprache: Altbestand ohne manifest.language liefert installed[].language=null', async () => {
  await call('GET', '/admin/api/packages/registry?force=1');
  const install = await call('POST', `/admin/api/packages/${TEMPLATE_DE.id}/install`, {});
  assert.equal(install.status, 200, install.text);

  // Altbestand: gueltiges Manifest, aber ohne language-Feld.
  const { language: _omitted, ...legacy } = TEMPLATE_DE;
  getDb().prepare('UPDATE packages SET manifest = ? WHERE id = ?').run(JSON.stringify(legacy), TEMPLATE_DE.id);

  const res = await call('GET', '/admin/api/packages');
  assert.equal(res.status, 200, res.text);
  const body = res.json as {
    language: string;
    installed: { id: string; title?: string; name?: string; language?: string | null }[];
  };
  const entry = body.installed.find((p) => p.id === TEMPLATE_DE.id);
  assert.ok(entry, 'Paket fehlt in installed');
  assert.equal(body.language, 'de');
  assert.equal(entry.language, null);
  assert.equal(entry.name, 'Wetter-Pilot');
  assert.equal(entry.title, 'Wetter-Pilot');
});

test('Paket-Sprache: korruptes Manifest liefert language=null und robusten Titel-Fallback', async () => {
  await call('GET', '/admin/api/packages/registry?force=1');
  const install = await call('POST', `/admin/api/packages/${TEMPLATE_DE.id}/install`, {});
  assert.equal(install.status, 200, install.text);

  getDb().prepare("UPDATE packages SET manifest = '{kaputt', title = NULL WHERE id = ?").run(TEMPLATE_DE.id);

  const res = await call('GET', '/admin/api/packages');
  assert.equal(res.status, 200, res.text);
  const body = res.json as {
    language: string;
    installed: { id: string; title?: string; name?: string; language?: string | null }[];
  };
  const entry = body.installed.find((p) => p.id === TEMPLATE_DE.id);
  assert.ok(entry, 'Paket fehlt in installed');
  assert.equal(body.language, 'de');
  assert.equal(entry.language, null);
  assert.equal(entry.title, TEMPLATE_DE.id);
  assert.equal(entry.name, TEMPLATE_DE.id);
});
