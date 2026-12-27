// Ausgeliefertes Paket home-assistant: optionale Authentifizierung (Token,
// Pfad, HTTPS) darf die bisherigen Standardwerte nicht veraendern.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isSecretParam,
  maskManifestSecrets,
  paramValues,
  substituteManifest,
  validateManifest,
  type PackageManifest,
} from '../src/core/packages.js';
import {
  getInstalledPackage,
  installPackage,
  maskInstalledPackageParams,
  uninstallPackage,
} from '../src/db/packages.js';
import { listMcpServers } from '../src/db/mcpServers.js';
import { initDb, closeDb, getDb } from '../src/db/schema.js';
import { deleteSetting, getSetting } from '../src/db/settings.js';
import { McpClient } from '../src/mcp/client.js';
import { tmpDb } from './_tmpdb.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const MANIFEST_PATH = resolve(ROOT, 'de', 'home-assistant', 'manifest.json');
const SKIP = existsSync(MANIFEST_PATH) ? false : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;
const DB_PATH = tmpDb('home-assistant-package');
const SERVER_NAME = 'Home Assistant MCP';

function loadManifest(): PackageManifest {
  const parsed = validateManifest(JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')));
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.errors.join('; '));
  if (!parsed.ok) throw new Error('Manifest ungueltig');
  return parsed.manifest;
}

function cleanup(): void {
  try {
    uninstallPackage('home-assistant');
  } catch {
    /* beim ersten Lauf nicht installiert */
  }
  const db = getDb();
  db.exec("DELETE FROM packages WHERE id = 'home-assistant'");
  db.exec("DELETE FROM package_items WHERE package_id = 'home-assistant'");
  db.prepare('DELETE FROM mcp_servers WHERE name = ?').run(SERVER_NAME);
  deleteSetting('entity_index');
  deleteSetting('agent_tools');
}

before(() => {
  closeDb();
  initDb(DB_PATH, true);
  cleanup();
});

after(() => {
  cleanup();
  closeDb();
});

test('HA-Manifest: optionale Auth-Parameter und Platzhalter sind gueltig', { skip: SKIP }, () => {
  const m = loadManifest();
  const byKey = new Map((m.params ?? []).map((p) => [p.key, p]));
  assert.equal(byKey.get('ha_scheme')?.default, 'http');
  assert.equal(byKey.get('ha_path')?.default, 'mcp');
  const token = byKey.get('ha_token');
  assert.ok(token, 'ha_token fehlt');
  assert.equal(token.required, false);
  assert.equal(token.default, '');
  assert.equal(token.type, 'password');
  assert.equal(token.secret, true);
  assert.equal(isSecretParam(token), true);
  const server = m.servers?.[0];
  assert.equal(server?.url, '${ha_scheme}://${ha_host}:${ha_port}/${ha_path}');
  assert.equal(server?.auth_token, '${ha_token}');
  // Pflichtparameter fehlt weiterhin -> Fehler wie bisher.
  assert.throws(() => paramValues(m, {}), /HA-Host/);
  assert.throws(() => paramValues(m, { ha_host: '   ' }), /HA-Host/);
});

test('HA-Manifest: Defaults ergeben die bisherige URL und keinen Token', { skip: SKIP }, () => {
  const m = loadManifest();
  const values = paramValues(m, { ha_host: '192.168.1.10' });
  assert.deepEqual(values, {
    ha_host: '192.168.1.10',
    ha_port: '8086',
    ha_scheme: 'http',
    ha_path: 'mcp',
    ha_token: '',
  });
  const rendered = substituteManifest(m, values);
  assert.equal(rendered.servers?.[0]?.url, 'http://192.168.1.10:8086/mcp');
  assert.equal(rendered.servers?.[0]?.auth_token, '');
});

test('HA-Manifest: Token, geheimer Pfad und HTTPS werden substituiert und maskiert', { skip: SKIP }, () => {
  const m = loadManifest();
  const secret = 'sehr-geheimer-token';
  const values = paramValues(m, {
    ha_host: 'ha.example.org',
    ha_port: '443',
    ha_scheme: 'https',
    ha_path: 'geheimer-pfad',
    ha_token: secret,
  });
  const rendered = substituteManifest(m, values);
  assert.equal(rendered.servers?.[0]?.url, 'https://ha.example.org:443/geheimer-pfad');
  assert.equal(rendered.servers?.[0]?.auth_token, secret);
  // Das Roh-Manifest enthaelt nie einen Token im Klartext.
  assert.equal(JSON.stringify(m).includes(secret), false);
  // Platzhalter in der Manifest-Ansicht bleiben sichtbar, Werte werden maskiert.
  assert.equal(maskManifestSecrets(m).servers?.[0]?.auth_token, '${ha_token}');
  assert.equal(maskManifestSecrets(m).params?.find((p) => p.key === 'ha_token')?.default, '');
  const masked = maskManifestSecrets(rendered);
  assert.equal(masked.servers?.[0]?.auth_token, '(gesetzt)');
  assert.equal(JSON.stringify(masked).includes(secret), false);
});

test('HA-Installation legt Entity-Index automatisch an und maskiert den Token', { skip: SKIP }, () => {
  cleanup();
  const m = loadManifest();
  const secret = 'install-geheim-token';
  const values = paramValues(m, { ha_host: 'ha.local', ha_token: secret });
  const report = installPackage(m, { source: 'registry', values });
  assert.ok(report.created.includes('index:entity_index'), 'Entity-Index muss angelegt werden');
  assert.ok(report.created.includes(`server:${SERVER_NAME}`));

  const row = getDb().prepare('SELECT url, auth_token FROM mcp_servers WHERE name = ?').get(SERVER_NAME) as {
    url: string;
    auth_token: string;
  };
  assert.equal(row.url, 'http://ha.local:8086/mcp');
  assert.equal(row.auth_token, secret);

  const indexRaw = getSetting('entity_index');
  assert.ok(indexRaw, 'entity_index-Einstellung fehlt');
  const index = JSON.parse(indexRaw) as { tool?: string; ttlMs?: number; args?: { template?: string } };
  assert.equal(index.tool, 'ha_eval_template');
  assert.equal(index.ttlMs, 60000);
  assert.match(index.args?.template ?? '', /\{% for e in states %\}/);

  const pkg = getInstalledPackage('home-assistant');
  assert.ok(pkg);
  const storedParams = JSON.parse(pkg.params) as Record<string, string>;
  assert.equal(storedParams.ha_token, '(gesetzt)');
  assert.equal(pkg.params.includes(secret), false);
  assert.equal(pkg.manifest?.includes(secret), false);
  assert.match(pkg.manifest ?? '', /\$\{ha_token\}/);
  const apiMasked = JSON.parse(maskInstalledPackageParams(pkg)) as Record<string, string>;
  assert.equal(apiMasked.ha_token, '(gesetzt)');

  // Admin-Liste maskiert den Server-Token, der Client bekommt ihn intern.
  assert.equal(listMcpServers(false).find((s) => s.name === SERVER_NAME)?.auth_token, null);
  assert.equal(listMcpServers(false, true).find((s) => s.name === SERVER_NAME)?.auth_token, secret);
});

test('HA-Installation ohne Token sendet keinen Authorization-Header', { skip: SKIP }, async () => {
  cleanup();
  const m = loadManifest();
  const values = paramValues(m, { ha_host: 'ha.local' });
  installPackage(m, { source: 'registry', values });
  const row = getDb().prepare('SELECT url, auth_token FROM mcp_servers WHERE name = ?').get(SERVER_NAME) as {
    url: string;
    auth_token: string;
  };
  assert.equal(row.url, 'http://ha.local:8086/mcp');
  assert.equal(row.auth_token, '');

  const originalFetch = globalThis.fetch;
  const headerLog: Record<string, string>[] = [];
  globalThis.fetch = (async (_url: string | URL, init?: RequestInit) => {
    headerLog.push((init?.headers ?? {}) as Record<string, string>);
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ jsonrpc: '2.0', id: 1, result: {} }),
      text: async () => '{}',
    } as unknown as Response;
  }) as typeof fetch;
  try {
    const noAuth = new McpClient(row.url, row.auth_token);
    await noAuth.init();
    assert.equal(headerLog[0]?.Authorization, undefined, 'leerer Token darf keinen Header senden');
    const withAuth = new McpClient(row.url, 'tok');
    await withAuth.init();
    assert.equal(headerLog[2]?.Authorization, 'Bearer tok');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
