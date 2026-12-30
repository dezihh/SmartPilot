// Backup-Restore: Altbackups ohne `kind` leiten die Paket-Art aus
// Faehigkeits-Indizien bzw. dem Manifest ab; Widersprueche und Fallbacks
// werden gezaehlt, ohne explizite Arten zu veraendern.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';

process.env.ADMIN_TOKEN = 'bk-kind-admin-token';
process.env.API_TOKEN = 'bk-kind-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'bk-kind-llm-key';
process.env.LLM_MODEL = 'bk-kind-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { packagesRoutes } = await import('../src/routes/packages.js');
const { listCapabilities } = await import('../src/db/capabilities.js');
const { config } = await import('../src/config.js');

closeDb();
initDb(tmpDb('backup-kind-inference'));

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(packagesRoutes);
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

after(() => {
  server.close();
  closeDb();
});

beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM packages; DELETE FROM package_items;');
});

const TEMPLATE_MANIFEST = {
  id: 'tpl-old',
  version: '1.0.0',
  name: 'Alte Vorlage',
  summary: 'S',
  functions: [{ name: 'f_old', template: 'x' }],
};

const DRIVER_MANIFEST = {
  id: 'drv-old',
  version: '1.0.0',
  name: 'Alter Treiber',
  summary: 'S',
  servers: [{ name: 'Srv', transport: 'http', url: 'https://mcp.example.org/rpc' }],
};

interface RestoreRes {
  status: number;
  json: { ok?: boolean; kindFallbackCount?: number; kindConflictCount?: number };
  text: string;
}

function call(method: string, path: string, body?: unknown): Promise<RestoreRes> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          Authorization: `Bearer ${config.adminToken}`,
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          let json: RestoreRes['json'] = {};
          try {
            json = JSON.parse(text) as RestoreRes['json'];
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

function backupOf(packages: Record<string, unknown>[]): Record<string, unknown> {
  return { kind: 'smartpilot-config-backup', packages };
}

function pkg(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    version: '1.0.0',
    source: 'registry',
    registry_url: null,
    params: null,
    manifest_hash: 'x',
    enabled: 1,
    installed_at: '2025-01-01 00:00:00',
    ...extra,
  };
}

function kindOf(id: string): string | undefined {
  const row = getDb().prepare('SELECT kind FROM packages WHERE id = ?').get(id) as { kind?: string } | undefined;
  return row?.kind;
}

test('Altbackup ohne kind: Faehigkeits-Indizien, Manifest-Ableitung und Treiber', async () => {
  const res = await call(
    'POST',
    '/admin/api/backup/restore',
    {
      confirm: true,
      backup: backupOf([
        pkg('old-cap-tid', { template_id: 'tpl-old', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        pkg('old-cap-src', { source: 'capability', template_id: '', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        pkg('old-cap-src-only', { source: 'capability', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        // Leerer/fehlender template_id-Wert ist kein Faehigkeits-Indiz.
        pkg('old-tpl', { template_id: '   ', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        pkg('old-drv', { manifest: JSON.stringify(DRIVER_MANIFEST) }),
        // Manifest darf auch bereits als Objekt vorliegen.
        pkg('old-drv-obj', { manifest: DRIVER_MANIFEST }),
      ]),
    }
  );
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.kindFallbackCount, 0);
  assert.equal(res.json.kindConflictCount, 0);

  for (const id of ['old-cap-tid', 'old-cap-src', 'old-cap-src-only']) {
    assert.equal(kindOf(id), 'capability', id);
  }
  assert.equal(kindOf('old-tpl'), 'template');
  assert.equal(kindOf('old-drv'), 'driver');
  assert.equal(kindOf('old-drv-obj'), 'driver');

  const capIds = listCapabilities().map((c) => c.id);
  assert.ok(capIds.includes('old-cap-tid'), 'Faehigkeit mit template_id taucht in listCapabilities auf');
  assert.ok(capIds.includes('old-cap-src'), 'Faehigkeit mit source=capability taucht in listCapabilities auf');
  assert.ok(capIds.includes('old-cap-src-only'));
  assert.ok(!capIds.includes('old-tpl'));
  assert.ok(!capIds.includes('old-drv'));
});

test('Altbackup ohne kind: unparsebares/fehlendes Manifest faellt auf driver und zaehlt Fallback', async () => {
  const res = await call(
    'POST',
    '/admin/api/backup/restore',
    {
      confirm: true,
      backup: backupOf([
        pkg('old-bad-json', { manifest: '{nicht json' }),
        pkg('old-missing', { manifest: null }),
        pkg('old-array', { manifest: '[]' }),
      ]),
    }
  );
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kindFallbackCount, 3);
  assert.equal(res.json.kindConflictCount, 0);
  for (const id of ['old-bad-json', 'old-missing', 'old-array']) {
    assert.equal(kindOf(id), 'driver', id);
  }
});

test('Explizites kind gewinnt; Widerspruch zu template_id/source wird nur gezaehlt', async () => {
  const res = await call(
    'POST',
    '/admin/api/backup/restore',
    {
      confirm: true,
      backup: backupOf([
        pkg('exp-driver-conflict', { kind: 'driver', template_id: 'tpl-old', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        pkg('exp-template-conflict', { kind: 'template', source: 'capability', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        pkg('exp-cap-consistent', { kind: 'capability', template_id: 'tpl-old', source: 'capability', manifest: JSON.stringify(TEMPLATE_MANIFEST) }),
        pkg('exp-driver-clean', { kind: 'driver', manifest: JSON.stringify(DRIVER_MANIFEST) }),
      ]),
    }
  );
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.kindFallbackCount, 0);
  assert.equal(res.json.kindConflictCount, 2);
  assert.equal(kindOf('exp-driver-conflict'), 'driver', 'explizite Art bleibt trotz Widerspruch');
  assert.equal(kindOf('exp-template-conflict'), 'template');
  assert.equal(kindOf('exp-cap-consistent'), 'capability');
  assert.equal(kindOf('exp-driver-clean'), 'driver');
});

test('Neues Backup mit kind: Rundlauf erhaelt die Arten, Zaehler bleiben 0', async () => {
  const db = getDb();
  const insert = db.prepare(
    `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, enabled, installed_at, kind, template_id, title, rules, attention)
     VALUES (?, ?, ?, NULL, NULL, ?, 'mh', 1, '2026-01-01 00:00:00', ?, ?, ?, NULL, 0)`
  );
  insert.run('rt-driver', '1.0.0', 'registry', JSON.stringify(DRIVER_MANIFEST), 'driver', null, null);
  insert.run('rt-template', '1.0.0', 'registry', JSON.stringify(TEMPLATE_MANIFEST), 'template', null, 'Vorlage');
  insert.run('rt-cap', '1.0.0', 'capability', JSON.stringify(TEMPLATE_MANIFEST), 'capability', 'tpl-old', 'Cap');

  const exported = await call('GET', '/admin/api/backup?tokens=1');
  assert.equal(exported.status, 200, exported.text);
  const backup = (exported as unknown as { json: unknown }).json as { packages: Record<string, unknown>[] };
  assert.deepEqual(
    backup.packages.map((p) => [p.id, p.kind]),
    [
      ['rt-cap', 'capability'],
      ['rt-driver', 'driver'],
      ['rt-template', 'template'],
    ]
  );

  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  const restored = await call('POST', '/admin/api/backup/restore', { confirm: true, backup });
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.json.kindFallbackCount, 0);
  assert.equal(restored.json.kindConflictCount, 0);
  assert.equal(kindOf('rt-driver'), 'driver');
  assert.equal(kindOf('rt-template'), 'template');
  assert.equal(kindOf('rt-cap'), 'capability');
});
