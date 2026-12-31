import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { PackageManifest, PackageParam } from '../src/core/packages.js';
import { initDb, closeDb, getDb } from '../src/db/schema.js';
import {
  installPackage,
  uninstallPackage,
  listInstalledPackages,
  listPackageItems,
  listAllPackageItems,
  conflictItems,
  localCollisions,
  packageDiff,
  existingParams,
  healthToolForServer,
} from '../src/db/packages.js';
import { packagesRoutes } from '../src/routes/packages.js';
import { config } from '../src/config.js';
import {
  parseManifest,
  validateManifest,
  substituteParams,
  substituteManifest,
  meetsMinVersion,
  manifestDangerous,
  manifestUsesShell,
  dangerSignature,
  manifestItems,
  paramValues,
  manifestHash,
  deriveCategory,
} from '../src/core/packages.js';
import { getSetting, setSetting } from '../src/db/settings.js';
import { getHttpConnectionByName } from '../src/db/httpConnections.js';
import { tmpDb } from './_tmpdb.js';

const DB_PATH = tmpDb('packages');

const OK_MANIFEST = {
  id: 'test-package',
  version: '1.0.0',
  name: 'Test-Paket',
  summary: 'Kurz',
  description: 'Lang',
  params: [
    { key: 'host', label: 'Host', default: '127.0.0.1', required: true },
    { key: 'token', label: 'Token', secret: true, default: 'geheim' },
  ],
  servers: [{ name: 'Test MCP', transport: 'http', url: 'http://${host}:8086/mcp', auth_token: '${token}' }],
  functions: [{ name: 'test_fn', template: 'Server ${host} meldet sich.', parameters: { type: 'object', properties: {} }, budget: 1 }],
  indexes: [{ key: '', config: { tool: 'x_tool', args: {} } }],
  allowTools: ['x_tool', 'fn_test_fn'],
};

before(() => {
  closeDb();
  initDb(DB_PATH);
  const db = getDb();
  db.exec("DELETE FROM packages WHERE id = 'test-package'");
  db.exec("DELETE FROM package_items WHERE package_id = 'test-package'");
  db.exec("DELETE FROM mcp_servers WHERE name = 'Test MCP'");
  db.exec("DELETE FROM tpl_functions WHERE name = 'test_fn'");
  db.exec("DELETE FROM settings WHERE key IN ('entity_index_test', 'entity_index', 'agent_tools')");
});

test('Manifest-Validierung: korrekt + ungueltig', () => {
  const ok = validateManifest(OK_MANIFEST);
  assert.equal(ok.ok, true);
  const bad = validateManifest({ id: 'x', version: 'no' });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 2);
});

test('Manifest-Validierung: logo nur als eingebetteter SVG/PNG-Data-URI', () => {
  const base = { id: 'logo-test', version: '1.0.0', name: 'Logo', summary: 's', description: 'd' };
  assert.equal(validateManifest({ ...base, logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }).ok, true);
  assert.equal(validateManifest({ ...base, logo: 'data:image/png;base64,iVBORw0KGgo=' }).ok, true);
  for (const logo of [
    'https://example.org/logo.svg',
    './logo.svg',
    'data:image/gif;base64,R0lGODlh',
    42,
    `data:image/png;base64,${'A'.repeat(16384)}`,
  ]) {
    assert.equal(validateManifest({ ...base, logo }).ok, false, `logo ungueltig: ${String(logo).slice(0, 30)}`);
  }
});

test('Substitution ersetzt Platzhalter; fehlende werfen', () => {
  assert.equal(substituteParams('http://${host}:${port}/mcp', { host: 'h', port: '8' }), 'http://h:8/mcp');
  assert.throws(() => substituteParams('${fehlt}', {}));
});

test('manifestDangerous: shell = gefaehrlich, http = Info', () => {
  const d = manifestDangerous({ id: 'a', version: '1.0.0', name: 'a', summary: 's', description: 'd', functions: [{ name: 'f', template: "{{ shell('ls') }}" }] });
  assert.equal(d.dangerous, true);
  assert.equal(d.items.length, 1);
  const h = manifestDangerous({ id: 'a', version: '1.0.0', name: 'a', summary: 's', description: 'd', functions: [{ name: 'f', template: "{{ http('https://x') }}" }] });
  assert.equal(h.dangerous, false);
  assert.equal(h.info.length, 1);
});

test('manifestUsesShell: erkennt shell() in Funktions-/Vorgangs-Templates, nicht rules.shell/dangerousItems', () => {
  const shipped = (id: string): PackageManifest =>
    JSON.parse(readFileSync(join(process.cwd(), '..', 'packages', 'de', id, 'manifest.json'), 'utf8')) as PackageManifest;
  assert.equal(manifestUsesShell(shipped('shell-command')), true);
  assert.equal(manifestUsesShell(shipped('open-meteo-wetter')), false);
  for (const id of [
    'aufgabenliste',
    'autobahn',
    'beispiel-home-assistant',
    'beispiel-http',
    'beispiel-llm',
    'brave-search',
    'home-assistant',
    'mqtt',
    'music-assistant',
    'portainer',
    'searxng',
    'strompreis',
    'victoriametrics-telegraf',
  ]) {
    assert.equal(manifestUsesShell(shipped(id)), false, `${id} nutzt kein shell()`);
  }
  const base = { id: 'a', version: '1.0.0', name: 'a', summary: 's', description: 'd' };
  // Aktion mit Shell-Template zaehlt ebenfalls.
  assert.equal(
    manifestUsesShell({
      ...base,
      actions: [{ name: 'act', mode: 'deterministic', template: "{{ shell('echo hi') }}" }],
    }),
    true
  );
  // rules.shell ist nur die Obergrenze; dangerousItems sind Freitext-Hinweise.
  assert.equal(
    manifestUsesShell({
      ...base,
      rules: { shell: true },
      dangerousItems: ['Funktion nutzt shell() laut Hinweistext'],
      functions: [{ name: 'f', template: "{{ http('https://example.org') }}" }],
    }),
    false
  );
});

test('#2: manifestDangerous markiert jeden stdio-Server als gefaehrlich', () => {
  const stdio = manifestDangerous({
    id: 'a',
    version: '1.0.0',
    name: 'a',
    summary: 's',
    description: 'd',
    servers: [{ name: 'sh', transport: 'stdio', command: 'sh' }],
  });
  assert.equal(stdio.dangerous, true);
  assert.equal(stdio.items.length, 1);
  // http-Server bleiben harmlos (nur externe Aufrufe).
  const http = manifestDangerous({
    id: 'a',
    version: '1.0.0',
    name: 'a',
    summary: 's',
    description: 'd',
    servers: [{ name: 'web', transport: 'http', url: 'https://x/mcp' }],
  });
  assert.equal(http.dangerous, false);
});

test('F-009: dangerousItems macht ein Paket ohne shell()/stdio gefaehrlich', () => {
  const d = manifestDangerous({
    id: 'a',
    version: '1.0.0',
    name: 'a',
    summary: 's',
    description: 'd',
    dangerousItems: ['Vorgang "Aufgabenliste" entfernt Eintraege'],
  });
  assert.equal(d.dangerous, true);
  assert.deepEqual(d.items, ['Vorgang "Aufgabenliste" entfernt Eintraege']);
});

test('F-009: dangerousItems muss ein Array aus Hinweistexten sein', () => {
  for (const bad of [[''], [42], 'text', [null]]) {
    const res = validateManifest({ ...OK_MANIFEST, dangerousItems: bad });
    assert.equal(res.ok, false, `dangerousItems=${JSON.stringify(bad)}`);
  }
  assert.equal(validateManifest({ ...OK_MANIFEST, dangerousItems: ['ok'] }).ok, true);
  assert.equal(validateManifest({ ...OK_MANIFEST, dangerousItems: [] }).ok, true);
});

test('F-009: dangerSignature aendert sich mit dangerousItems', () => {
  const a = { ...OK_MANIFEST, dangerousItems: ['A'] };
  assert.notEqual(dangerSignature(a as never), dangerSignature({ ...a, dangerousItems: ['B'] } as never));
});

test('parseManifest: JSON + Fehler-Faelle', () => {
  const ok = parseManifest(JSON.stringify(OK_MANIFEST));
  assert.equal(ok.ok, true);
  const bad = parseManifest('{ defekt');
  assert.equal(bad.ok, false);
});

test('manifestItems fuehrt alle Artefakte', () => {
  const items = manifestItems(OK_MANIFEST as never);
  assert.deepEqual(items.map((i) => i.kind).sort(), ['allowTools', 'function', 'index', 'server']);
});

test('paramValues: Defaults + required', () => {
  const values = paramValues(OK_MANIFEST as never);
  assert.equal(values.host, '127.0.0.1');
  assert.equal(values.token, 'geheim');
});

test('manifestHash stabil', () => {
  assert.equal(manifestHash(OK_MANIFEST as never), manifestHash(OK_MANIFEST as never));
  assert.notEqual(manifestHash(OK_MANIFEST as never), manifestHash({ ...OK_MANIFEST, version: '2.0.0' } as never));
});

test('Install: Upsert + Provenienz + agent_tools-Merge; Reinstall aktualisiert', () => {
  setSetting('agent_tools', 'web_url_read');
  const report = installPackage(OK_MANIFEST as never, { source: 'registry', values: { host: '10.0.0.5', token: 'tok' } });
  assert.deepEqual(report.created.sort(), ['allowTools:x_tool,fn_test_fn', 'function:test_fn', 'index:entity_index', 'server:Test MCP'].sort());
  // Server-URL substituiert, Token in auth_token
  const row = getDb().prepare("SELECT url, auth_token FROM mcp_servers WHERE name = 'Test MCP'").get() as { url: string; auth_token: string };
  assert.equal(row.url, 'http://10.0.0.5:8086/mcp');
  assert.equal(row.auth_token, 'tok');
  // Index-Installationspfad: Konfiguration landet als Setting entity_index.
  const indexSetting = getSetting('entity_index');
  assert.ok(indexSetting, 'entity_index-Einstellung fehlt');
  assert.equal((JSON.parse(indexSetting) as { tool?: string }).tool, 'x_tool');
  const fnRow = getDb().prepare("SELECT template FROM tpl_functions WHERE name = 'test_fn'").get() as { template: string };
  assert.equal(fnRow.template, 'Server 10.0.0.5 meldet sich.');
  // agent_tools: vereinigt, alte bleiben
  const tools = (getSetting('agent_tools') ?? '').split(',').map((s) => s.trim());
  assert.ok(tools.includes('web_url_read'));
  assert.ok(tools.includes('x_tool'));
  // Neu-Install: updated statt created
  const report2 = installPackage(OK_MANIFEST as never, { source: 'registry', values: { host: '10.0.0.5', token: 'tok' } });
  assert.deepEqual(report2.updated.sort(), ['function:test_fn', 'index:entity_index', 'server:Test MCP'].sort());
  // Provenienz
  const pkgs = listInstalledPackages();
  assert.equal(pkgs.length, 1);
  assert.equal(pkgs[0]!.id, 'test-package');
  assert.ok(pkgs[0]!.params.includes('10.0.0.5'));
  // Secret-Wert nicht in der Provenienz
  const safe = JSON.parse(pkgs[0]!.params) as Record<string, string>;
  assert.equal(safe.token, '(gesetzt)');
  assert.equal(safe.host, '10.0.0.5');
  const items = listPackageItems('test-package');
  assert.equal(items.length, 4); // server, function, index, allowTools
});

test('Deinstall-Schutz: lokal geaenderte Zeile bleibt', () => {
  const db = getDb();
  // Funktion lokal aendern (Hash weicht ab)
  db.prepare("UPDATE tpl_functions SET template = 'GEAENDERT' WHERE name = 'test_fn'").run();
  const report = uninstallPackage('test-package');
  assert.equal(report.removed.includes('server:Test MCP'), true);
  assert.equal(report.kept.length, 1);
  const fn = db.prepare("SELECT template FROM tpl_functions WHERE name = 'test_fn'").get() as { template: string } | undefined;
  assert.ok(fn);
  assert.equal(fn.template, 'GEAENDERT');
  const pkgs = listInstalledPackages();
  assert.equal(pkgs.length, 0);
});

test('Paket-Actions: Install (Upsert) + Validierung + lokaler Schutz beim Deinstall', () => {
  const db = getDb();
  const m = {
    id: 'action-pack',
    version: '1.0.0',
    name: 'Action-Paket',
    summary: 's',
    description: 'd',
    servers: [{ name: 'Action Pack Srv', transport: 'http' as const, url: 'https://example.org/mcp' }],
    functions: [{ name: 'af_fn', template: 'hallo' }],
    actions: [
      { name: 'af_action', mode: 'deterministic', trigger_phrases: ['af test'], fuzzy_threshold: 0.8, function_ref: 'af_fn', tools: [], enabled: true, side_effect: 'read', confirm: true, tool_params: { fn_af_fn: ['x'] } },
    ],
  };
  db.prepare("DELETE FROM packages WHERE id = 'action-pack'").run();
  db.prepare("DELETE FROM package_items WHERE package_id = 'action-pack'").run();
  db.prepare("DELETE FROM actions WHERE name = 'af_action'").run();
  db.prepare("DELETE FROM tpl_functions WHERE name = 'af_fn'").run();

  const r = installPackage(m as never, { source: 'registry' });
  assert.ok(r.created.includes('action:af_action'));
  assert.ok(manifestItems(m as never).some((i) => i.kind === 'action' && i.name === 'af_action'));
  const row = db.prepare("SELECT mode, trigger_phrases, function_ref, enabled, side_effect, confirm, tool_params FROM actions WHERE name = 'af_action'").get() as {
    mode: string; trigger_phrases: string; function_ref: string; enabled: number; side_effect: string; confirm: number; tool_params: string | null;
  };
  assert.equal(row.mode, 'deterministic');
  assert.equal(row.trigger_phrases, '["af test"]');
  assert.equal(row.function_ref, 'af_fn');
  assert.equal(row.enabled, 1);
  assert.equal(row.side_effect, 'read', 'Issue #4: Manifest-Wirkung wird uebernommen');
  assert.equal(row.confirm, 1);
  assert.deepEqual(JSON.parse(row.tool_params ?? '{}'), { fn_af_fn: ['x'] }, 'Issue #4 Stufe 3: Parameter-Allowlist wird uebernommen');

  // Validierung: unbekannter Modus wird abgelehnt
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'nope' }] }).ok, false);
  // Issue #4: side_effect/confirm muessen typrichtig sein
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'llm', side_effect: 'kaputt' }] }).ok, false);
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'llm', confirm: 'ja' }] }).ok, false);
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'llm', side_effect: 'read', confirm: true }] }).ok, true);
  // Issue #4 Stufe 3: tool_params nur als Objekt Tool->nicht-leeres String-Array
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'llm', tool_params: { a: [] } }] }).ok, false);
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'llm', tool_params: { a: ['x'] } }] }).ok, true);
  // F-012: Wildcard im Tool-Namen wird abgelehnt (kein Musterabgleich zur Laufzeit).
  assert.equal(validateManifest({ id: 'x', version: '1.0.0', name: 'x', summary: 's', description: 'd', actions: [{ name: 'a', mode: 'llm', tool_params: { 'ha_*': ['x'] } }] }).ok, false);

  // Reinstall: unveraendert -> updated
  const r2 = installPackage(m as never, { source: 'registry' });
  assert.ok(r2.updated.includes('action:af_action'));

  // lokal geaendert -> Konflikt, bleibt beim Deinstall erhalten
  db.prepare("UPDATE actions SET mode = 'llm' WHERE name = 'af_action'").run();
  assert.deepEqual(conflictItems('action-pack'), ['action:af_action']);
  const rep = uninstallPackage('action-pack');
  assert.ok(rep.kept.some((k) => k.startsWith('action:af_action')));
  assert.equal((db.prepare("SELECT count(*) c FROM actions WHERE name = 'af_action'").get() as { c: number }).c, 1);

  // Zustand aufraeumen
  db.prepare("DELETE FROM actions WHERE name = 'af_action'").run();
  db.prepare("DELETE FROM tpl_functions WHERE name = 'af_fn'").run();
  db.prepare("DELETE FROM mcp_servers WHERE name = 'Action Pack Srv'").run();
});

test('Backup-Roundtrip (Export -> Restore) ueber Route-Logik simuliert', () => {
  // Minimale Sicherungsstruktur wiederherstellen: settings ersetzt
  const db = getDb();
  db.prepare('DELETE FROM settings').run();
  db.prepare("INSERT INTO settings (key, value) VALUES ('x1', 'a')").run();
  const backup = { kind: 'smartpilot-config-backup', settings: [{ key: 'x1', value: 'b' }], prompts: [], servers: [], functions: [], actions: [] };
  db.transaction(() => {
    if (Array.isArray(backup.settings)) {
      db.prepare('DELETE FROM settings').run();
      for (const s of backup.settings as { key: string; value: string }[]) {
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(s.key, s.value);
      }
    }
  })();
  assert.equal(getSetting('x1'), 'b');
});

test('Reinstall-Diff: lokal geaenderte Zeile wird gemeldet; Entscheidung take/keep; dryRun schreibt nicht', () => {
  const db = getDb();
  db.prepare("DELETE FROM tpl_functions WHERE name = 'test_fn'").run();
  db.prepare("DELETE FROM mcp_servers WHERE name = 'Test MCP'").run();
  db.prepare("DELETE FROM packages WHERE id = 'test-package'").run();
  db.prepare("DELETE FROM package_items WHERE package_id = 'test-package'").run();
  const opts = { source: 'registry', values: { host: '10.0.0.5', token: 'tok' } } as const;
  installPackage(OK_MANIFEST as never, opts);

  // lokal aendern -> Konflikt
  db.prepare("UPDATE tpl_functions SET template = 'LOKAL' WHERE name = 'test_fn'").run();
  assert.deepEqual(conflictItems('test-package'), ['function:test_fn']);

  // Reinstall ohne Entscheidung: lokal geaenderte Zeile bleibt erhalten (Default keep)
  const r1 = installPackage(OK_MANIFEST as never, opts);
  assert.deepEqual(r1.conflicts, ['function:test_fn']);
  assert.deepEqual(r1.kept, ['function:test_fn']);
  let fn = db.prepare("SELECT template FROM tpl_functions WHERE name = 'test_fn'").get() as { template: string };
  assert.equal(fn.template, 'LOKAL');

  // ausdrueckliches 'take' uebernimmt die Paket-Version
  installPackage(OK_MANIFEST as never, { ...opts, decisions: { 'function:test_fn': 'take' } });
  fn = db.prepare("SELECT template FROM tpl_functions WHERE name = 'test_fn'").get() as { template: string };
  assert.equal(fn.template, 'Server 10.0.0.5 meldet sich.');

  // erneut lokal aendern, diesmal 'keep'
  db.prepare("UPDATE tpl_functions SET template = 'LOKAL2' WHERE name = 'test_fn'").run();
  const r2 = installPackage(OK_MANIFEST as never, { ...opts, decisions: { 'function:test_fn': 'keep' } });
  assert.deepEqual(r2.kept, ['function:test_fn']);
  fn = db.prepare("SELECT template FROM tpl_functions WHERE name = 'test_fn'").get() as { template: string };
  assert.equal(fn.template, 'LOKAL2');

  // dryRun berechnet den Report, schreibt aber nichts
  const dry = installPackage(OK_MANIFEST as never, { ...opts, dryRun: true });
  const nach = db.prepare("SELECT template FROM tpl_functions WHERE name = 'test_fn'").get() as { template: string };
  assert.equal(nach.template, 'LOKAL2', 'dryRun schreibt nicht');
  assert.deepEqual(dry.conflicts, ['function:test_fn']);
});

test('Backup/Restore: Paket-Provenienz wird mitgesichert und wiederhergestellt', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = `http://127.0.0.1:${port}`;
  try {
    const install = await fetch(`${base}/admin/api/packages/test-package/install`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ manifest: OK_MANIFEST, params: { host: '10.0.0.5', token: 'tok' } }),
    });
    assert.equal(install.status, 200);
    assert.equal(listInstalledPackages().length, 1);
    setSetting('probe_restore', 'BACKUP');
    // Felder, die frueher beim Restore verloren gingen.
    getDb()
      .prepare(`UPDATE mcp_servers SET npm_spec = '@scope/pkg', headers = '{"X-Test":"1"}' WHERE name = 'Test MCP'`)
      .run();
    getDb()
      .prepare(`INSERT INTO actions (name, mode, function_ref, function_args) VALUES ('restore_action', 'deterministic', 'test_fn', '{"x":1}')`)
      .run();

    // Ohne Opt-in werden Header wie Token/Env maskiert (F-01).
    const masked = (await (await fetch(`${base}/admin/api/backup`, { headers: auth })).json()) as Record<string, unknown>;
    const maskedSrv = (masked.servers as Record<string, unknown>[]).find((s) => s.name === 'Test MCP');
    assert.equal(maskedSrv?.headers, null, 'Header ohne tokens=1 maskiert');

    // tokens=1: Header- und Token-Werte nur mit Opt-in im Backup.
    const backup = (await (await fetch(`${base}/admin/api/backup?tokens=1`, { headers: auth })).json()) as Record<string, unknown>;
    assert.equal((backup.packages as unknown[]).length, 1, 'Backup enthaelt Paket-Provenienz');
    assert.ok((backup.packages as Record<string, unknown>[])[0]!.manifest, 'Backup enthaelt das persistierte Manifest');
    const itemCount = (backup.package_items as unknown[]).length;
    assert.ok(itemCount >= 3, 'Backup enthaelt package_items');

    setSetting('probe_restore', 'GEAENDERT');
    getDb().prepare('DELETE FROM packages').run();
    getDb().prepare('DELETE FROM package_items').run();
    const restore = await fetch(`${base}/admin/api/backup/restore`, {
      method: 'POST', headers: auth, body: JSON.stringify({ backup, confirm: true }),
    });
    assert.equal(restore.status, 200, await restore.text());
    assert.equal(listInstalledPackages().length, 1, 'Provenienz restauriert');
    assert.ok(listInstalledPackages()[0]!.manifest, 'persistiertes Manifest wird mitgesichert');
    assert.equal(listAllPackageItems().length, itemCount);
    assert.equal(getSetting('probe_restore'), 'BACKUP', 'Settings restauriert');

    const restoredServer = getDb()
      .prepare("SELECT npm_spec, headers FROM mcp_servers WHERE name = 'Test MCP'")
      .get() as { npm_spec: string; headers: string };
    assert.equal(restoredServer.npm_spec, '@scope/pkg', 'npm_spec bleibt erhalten');
    assert.equal(restoredServer.headers, '{"X-Test":"1"}', 'headers bleiben erhalten');
    const restoredAction = getDb()
      .prepare("SELECT function_args FROM actions WHERE name = 'restore_action'")
      .get() as { function_args: string };
    assert.deepEqual(JSON.parse(restoredAction.function_args), { x: 1 }, 'function_args bleibt erhalten');
    const serverItem = listAllPackageItems().find((i) => i.kind === 'server' && i.name === 'Test MCP');
    const serverId = (getDb().prepare("SELECT id FROM mcp_servers WHERE name = 'Test MCP'").get() as { id: number }).id;
    assert.equal(serverItem?.row_id, serverId, 'package_items.row_id zeigt auf die neue ID');

    // Sicherung ohne Provenienz-Felder -> bewusst verworfen
    const ohneProvenienz = { ...backup };
    delete ohneProvenienz.packages;
    delete ohneProvenienz.package_items;
    const restore2 = await fetch(`${base}/admin/api/backup/restore`, {
      method: 'POST', headers: auth, body: JSON.stringify({ backup: ohneProvenienz, confirm: true }),
    });
    assert.equal(restore2.status, 200);
    assert.equal(listInstalledPackages().length, 1, 'Teil-Restore laesst bestehende Provenienz stehen');

    // Unbekannte formatVersion wird abgelehnt (F-10).
    const badVersion = await fetch(`${base}/admin/api/backup/restore`, {
      method: 'POST', headers: auth, body: JSON.stringify({ backup: { ...backup, formatVersion: 99 }, confirm: true }),
    });
    assert.equal(badVersion.status, 400);
  } finally {
    server.close();
  }
});

test('Vertrauens-/Sprachfelder: semver-Vergleich + Manifest-Validierung', () => {
  assert.equal(meetsMinVersion('0.1.0', '0.1.0'), true);
  assert.equal(meetsMinVersion('0.1.0', '0.2.0'), false);
  assert.equal(meetsMinVersion('1.2.3', '1.2.2'), true);
  assert.equal(meetsMinVersion('0.1.0', undefined), true);
  assert.equal(validateManifest({ ...OK_MANIFEST, author: 'x', license: 'MIT', language: 'de', homepage: 'https://x', minGatewayVersion: '0.1.0' }).ok, true);
  assert.equal(validateManifest({ ...OK_MANIFEST, language: 'DEUTSCH' }).ok, false);
  assert.equal(validateManifest({ ...OK_MANIFEST, minGatewayVersion: 'v1' }).ok, false);
});

test('args-Normalisierung: "[]" == null -> kein Scheinkonflikt; echte Aenderung bleibt', () => {
  const pkg = { ...OK_MANIFEST, id: 'args-norm', servers: [{ name: 'SearXNG-Test', transport: 'stdio' as const, command: 'node_modules/.bin/mcp-searxng' }], functions: [], indexes: [], allowTools: [] };
  installPackage(pkg, { source: 'import', dangerousAck: true });
  // Bestandszeile "[]" simulieren (wie aus alter Admin-UI-Installation).
  getDb().prepare("UPDATE mcp_servers SET args='[]' WHERE name='SearXNG-Test'").run();
  assert.deepEqual(conflictItems('args-norm'), [], 'leeres args darf keinen Konflikt ergeben');
  // Echte lokale Aenderung bleibt Konflikt.
  getDb().prepare("UPDATE mcp_servers SET command='custom' WHERE name='SearXNG-Test'").run();
  assert.deepEqual(conflictItems('args-norm'), ['server:SearXNG-Test']);
  getDb().prepare("DELETE FROM mcp_servers WHERE name='SearXNG-Test'").run();
  db_cleanup('args-norm');
});

test('restartRequired: stdio mit npm_spec -> Hinweis, sonst nicht', () => {
  const withNpm = { ...OK_MANIFEST, id: 'npm-test', servers: [{ name: 'NPM Test', transport: 'stdio' as const, command: 'node_modules/.bin/x', npmSpec: 'x@1.0.0' }], functions: [], indexes: [], allowTools: [] };
  const r = installPackage(withNpm, { source: 'import', dangerousAck: true });
  assert.equal(r.restartRequired, true);
  assert.deepEqual(r.npmServers, ['NPM Test']);
  const withoutNpm = { ...OK_MANIFEST, id: 'npm-test2', servers: [{ name: 'HTTP Test', transport: 'http' as const, url: 'http://x' }], functions: [], indexes: [], allowTools: [] };
  const r2 = installPackage(withoutNpm, { source: 'import', dangerousAck: true });
  assert.equal(r2.restartRequired, false);
  getDb().prepare("DELETE FROM mcp_servers WHERE name IN ('NPM Test','HTTP Test')").run();
  db_cleanup('npm-test'); db_cleanup('npm-test2');
});

test('packageDiff: Status changed + Felder; secrets maskiert', () => {
  const pkg = { ...OK_MANIFEST, id: 'diff-test', servers: [{ name: 'Diff Srv', transport: 'stdio' as const, command: 'node_modules/.bin/a', npmSpec: 'a@1.0.0', auth_token: 'secret-a' }], functions: [], indexes: [], allowTools: [] };
  installPackage(pkg, { source: 'import', dangerousAck: true });
  const target = { ...pkg, version: '1.0.1', servers: [{ name: 'Diff Srv', transport: 'stdio' as const, command: 'node_modules/.bin/b', npmSpec: 'a@2.0.0', auth_token: 'secret-b' }] };
  const srv = packageDiff(target).find((d) => d.key === 'server:Diff Srv');
  assert.equal(srv?.status, 'changed');
  const fields = (srv?.fields ?? []).map((f) => f.field).sort();
  assert.ok(fields.includes('command') && fields.includes('npm_spec') && fields.includes('auth_token'));
  const tokenField = srv?.fields.find((f) => f.field === 'auth_token');
  assert.equal(tokenField?.from, '***');
  assert.equal(tokenField?.to, '***');
  getDb().prepare("DELETE FROM mcp_servers WHERE name='Diff Srv'").run();
  db_cleanup('diff-test');
});

// Paket-Reste entfernen (Item-Hashes + Paket-Zeile).
function db_cleanup(id: string): void {
  uninstallPackage(id);
}

const PARAM_MANIFEST = {
  ...OK_MANIFEST,
  id: 'reinstall-test',
  params: [
    { key: 'base_url', label: 'Basis-URL', required: true },
    { key: 'api_key', label: 'API-Key', secret: true, required: true },
  ],
  servers: [{ name: 'Reinstall Srv', transport: 'stdio' as const, command: 'node_modules/.bin/x', env: { BASE_URL: '${base_url}', API_KEY: '${api_key}' } }],
  functions: [],
  indexes: [],
  allowTools: [],
};

// Regression: leerer optionaler Parameter verschwand aus existingParams und
// liess das Speichern der Konfiguration an substituteManifest scheitern.
const OPT_MANIFEST = {
  ...PARAM_MANIFEST,
  id: 'opt-test',
  params: [
    { key: 'base_url', label: 'Basis-URL', required: true },
    { key: 'api_key', label: 'API-Key', secret: true, required: true },
    { key: 'opt', label: 'Optional' },
  ],
  servers: [{ name: 'Opt Srv', transport: 'stdio' as const, command: 'node_modules/.bin/x', env: { BASE_URL: '${base_url}', API_KEY: '${api_key}', OPT: '${opt}' } }],
};

test('existingParams: nicht-geheim aus params, Secret aus Server-Env', () => {
  installPackage(PARAM_MANIFEST, { source: 'import', dangerousAck: true, values: { base_url: 'http://h', api_key: 'secret123' } });
  const cur = existingParams('reinstall-test', PARAM_MANIFEST);
  assert.equal(cur.base_url, 'http://h', 'nicht-geheimer Wert aus packages.params');
  assert.equal(cur.api_key, 'secret123', 'Secret aus Server-Env zurueckgemappt');
  getDb().prepare("DELETE FROM mcp_servers WHERE name='Reinstall Srv'").run();
  db_cleanup('reinstall-test');
});

test('existingParams: leerer optionaler Parameter bleibt als "" erhalten', () => {
  installPackage(OPT_MANIFEST, { source: 'import', dangerousAck: true, values: { base_url: 'http://h', api_key: 'secret123', opt: '' } });
  const cur = existingParams('opt-test', OPT_MANIFEST);
  assert.equal(cur.opt, '', 'leerer Wert darf nicht verschwinden');
  db_cleanup('opt-test');
});

// Regression: die Paket-Pruefung meldete "ok", obwohl initialize/tools/list
// auch ohne erreichbare Gegenseite antworten. Das Health-Tool prueft die
// Funktion (MQTT: mqtt_snapshot).
const HEALTH_MANIFEST = {
  ...OK_MANIFEST,
  id: 'health-test',
  params: [],
  servers: [{ name: 'Health Srv', transport: 'stdio' as const, command: 'node', healthTool: 'probe' }],
  functions: [],
  indexes: [],
  allowTools: [],
};

test('healthToolForServer: liest healthTool aus dem installierten Manifest', () => {
  installPackage(HEALTH_MANIFEST, { source: 'import', dangerousAck: true });
  assert.equal(healthToolForServer('Health Srv'), 'probe');
  assert.equal(healthToolForServer('Unbekannter Server'), undefined, 'fremde Server haben kein Health-Tool');
  db_cleanup('health-test');
});

test('Manifest-Validierung: healthTool muss ein Tool-Name sein', () => {
  const base = { id: 'p', version: '1.0.0', name: 'p', summary: 's', description: 'd' };
  assert.equal(validateManifest({ ...base, servers: [{ name: 'S', transport: 'stdio', command: 'node', healthTool: 'probe' }] }).ok, true);
  assert.equal(validateManifest({ ...base, servers: [{ name: 'S', transport: 'stdio', command: 'node', healthTool: 'Probe Tool' }] }).ok, false);
  assert.equal(validateManifest({ ...base, servers: [{ name: 'S', transport: 'stdio', command: 'node', healthTool: 5 as never }] }).ok, false);
});

test('Konfiguration speichern mit leerem optionalem Parameter', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  try {
    const install = await fetch(`http://127.0.0.1:${port}/admin/api/packages/opt-test/install`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ manifest: OPT_MANIFEST, params: { base_url: 'http://h', api_key: 'secret123' }, dangerousAck: true }),
    });
    assert.equal(install.status, 200);
    const save = await fetch(`http://127.0.0.1:${port}/admin/api/packages/opt-test/config`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ params: { opt: '' } }),
    });
    assert.equal(save.status, 200, `PATCH /config: ${save.status} ${await save.text()}`);
  } finally {
    db_cleanup('opt-test');
    server.close();
  }
});

test('Reinstall ohne erneute Parameter bleibt erhalten; Neu ohne Wert scheitert', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const url = (id: string): string => `http://127.0.0.1:${port}/admin/api/packages/${id}/install`;
  try {
    const first = await fetch(url('reinstall-test'), { method: 'POST', headers: auth, body: JSON.stringify({ manifest: PARAM_MANIFEST, params: { base_url: 'http://h', api_key: 'secret123' }, dangerousAck: true }) });
    assert.equal(first.status, 200);
    // Reinstall ohne params: bestehende Werte werden uebernommen.
    const again = await fetch(url('reinstall-test'), { method: 'POST', headers: auth, body: JSON.stringify({ manifest: PARAM_MANIFEST, dangerousAck: true }) });
    assert.equal(again.status, 200, 'Reinstall ohne erneute Eingabe');
    const env = (getDb().prepare("SELECT env FROM mcp_servers WHERE name='Reinstall Srv'").get() as { env: string }).env;
    assert.match(env, /secret123/, 'Secret bleibt erhalten');
    // Neuinstallation ohne Pflichtwert scheitert weiterhin.
    const fresh = await fetch(url('fresh-test'), { method: 'POST', headers: auth, body: JSON.stringify({ manifest: { ...PARAM_MANIFEST, id: 'fresh-test' }, dangerousAck: true }) });
    assert.equal(fresh.status, 400);
    const body = (await fresh.json()) as { error?: string };
    assert.match(body.error ?? '', /erforderlich/);
  } finally {
    getDb().prepare("DELETE FROM mcp_servers WHERE name='Reinstall Srv'").run();
    db_cleanup('reinstall-test');
    server.close();
  }
});

test('Install: zu altes Gateway wird abgelehnt (minGatewayVersion)', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/admin/api/packages/future/install`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ manifest: { ...OK_MANIFEST, id: 'future', minGatewayVersion: '99.0.0' }, params: { host: 'h' } }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error?: string };
    assert.match(body.error ?? '', /benoetigt Gateway/);
  } finally {
    server.close();
  }
});
test('Kategorie: deriveCategory leitet Treiber/Funktion/gemischt ab; category validiert', () => {
  const base = { id: 'cat', version: '1.0.0', name: 'c', summary: 's', description: 'd' };
  assert.equal(deriveCategory({ ...base, servers: [{ name: 's', transport: 'http', url: 'http://x' }] }), 'driver');
  assert.equal(deriveCategory({ ...base, functions: [{ name: 'f', template: 'x' }] }), 'function');
  assert.equal(deriveCategory({ ...base, actions: [{ name: 'a', mode: 'llm' }] }), 'function');
  assert.equal(
    deriveCategory({ ...base, servers: [{ name: 's', transport: 'http', url: 'http://x' }], functions: [{ name: 'f', template: 'x' }] }),
    'mixed'
  );
  assert.equal(deriveCategory(base), 'function');
  // Expliziter Wert gewinnt in der Validierung (nicht in deriveCategory).
  const ok = validateManifest({ ...base, category: 'driver' });
  assert.equal(ok.ok, true);
  const bad = validateManifest({ ...base, category: 'tool' });
  assert.equal(bad.ok, false);
});

test('Manifest-Validierung: param help + type (text/password/number)', () => {
  const base = { id: 'p', version: '1.0.0', name: 'p', summary: 's', description: 'd' };
  assert.equal(validateManifest({ ...base, params: [{ key: 'a', label: 'A', help: 'Hilfe', type: 'password' }] }).ok, true);
  assert.equal(validateManifest({ ...base, params: [{ key: 'a', label: 'A', type: 'number' }] }).ok, true);
  assert.equal(validateManifest({ ...base, params: [{ key: 'a', label: 'A', type: 'color' }] }).ok, false);
  assert.equal(validateManifest({ ...base, params: [{ key: 'a', label: 'A', help: 5 as never }] }).ok, false);
});

test('configOnly: Version, Quelle und installed_at bleiben; Params/Manifest aktualisiert', () => {
  const db = getDb();
  db.prepare("DELETE FROM packages WHERE id = 'cfg-only'").run();
  db.prepare("DELETE FROM package_items WHERE package_id = 'cfg-only'").run();
  db.prepare("DELETE FROM mcp_servers WHERE name = 'Cfg-Only Srv'").run();
  const manifest = {
    ...OK_MANIFEST,
    id: 'cfg-only',
    servers: [{ name: 'Cfg-Only Srv', transport: 'http' as const, url: 'http://${host}:8086/mcp', auth_token: '${token}' }],
    functions: [],
    indexes: [],
    allowTools: [],
  };
  installPackage(manifest, { source: 'registry', registryUrl: 'https://example/reg', values: { host: 'h1', token: 't1' } });
  db.prepare("UPDATE packages SET installed_at = '2000-01-01 00:00:00' WHERE id = 'cfg-only'").run();
  // Version des Manifests hochsetzen - configOnly darf sie nicht uebernehmen.
  installPackage({ ...manifest, version: '9.9.9' }, { source: 'import', values: { host: 'h2', token: 't2' }, configOnly: true });
  const row = getDb().prepare("SELECT version, source, registry_url, installed_at, params, manifest FROM packages WHERE id = 'cfg-only'").get() as {
    version: string; source: string; registry_url: string; installed_at: string; params: string; manifest: string;
  };
  assert.equal(row.version, '1.0.0');
  assert.equal(row.source, 'registry');
  assert.equal(row.registry_url, 'https://example/reg');
  assert.equal(row.installed_at, '2000-01-01 00:00:00');
  assert.equal((JSON.parse(row.params) as Record<string, string>).host, 'h2');
  assert.equal(JSON.parse(row.manifest).version, '9.9.9', 'neues Manifest persistiert');
  const srv = getDb().prepare("SELECT url FROM mcp_servers WHERE name = 'Cfg-Only Srv'").get() as { url: string };
  assert.equal(srv.url, 'http://h2:8086/mcp');
  getDb().prepare("DELETE FROM mcp_servers WHERE name = 'Cfg-Only Srv'").run();
  db_cleanup('cfg-only');
});

test('Konfig-Route: GET maskiert Secrets, PATCH merged und erhaelt bestehende Werte', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = `http://127.0.0.1:${port}/admin/api/packages`;
  const manifest = {
    ...OK_MANIFEST,
    id: 'cfg-route',
    servers: [{ name: 'Cfg-Route Srv', transport: 'http' as const, url: 'http://${host}:8086/mcp', auth_token: '${token}' }],
    functions: [],
    indexes: [],
    allowTools: [],
  };
  try {
    const inst = await fetch(`${base}/cfg-route/install`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ manifest, params: { host: '10.0.0.1', token: 'streng-geheim' } }),
    });
    assert.equal(inst.status, 200, await inst.text());

    const got = await fetch(`${base}/cfg-route/config`, { headers: auth });
    assert.equal(got.status, 200);
    const cfg = (await got.json()) as { manifestSource: string; values: Record<string, string>; params: { key: string }[] };
    assert.equal(cfg.manifestSource, 'stored');
    assert.equal(cfg.values.host, '10.0.0.1');
    assert.equal(cfg.values.token, '(gesetzt)', 'Secret maskiert');
    assert.deepEqual(cfg.params.map((p) => p.key), ['host', 'token']);

    // PATCH: nur host aendern, token leer = behalten.
    const patch = await fetch(`${base}/cfg-route/config`, {
      method: 'PATCH', headers: auth, body: JSON.stringify({ params: { host: '10.0.0.2', token: '' } }),
    });
    assert.equal(patch.status, 200, await patch.text());
    const srv = getDb().prepare("SELECT url, auth_token FROM mcp_servers WHERE name = 'Cfg-Route Srv'").get() as { url: string; auth_token: string };
    assert.equal(srv.url, 'http://10.0.0.2:8086/mcp');
    assert.equal(srv.auth_token, 'streng-geheim', 'Secret bleibt erhalten');

    // Unbekanntes Paket -> 404
    const missing = await fetch(`${base}/gibt-es-nicht/config`, { headers: auth });
    assert.equal(missing.status, 404);
  } finally {
    getDb().prepare("DELETE FROM mcp_servers WHERE name = 'Cfg-Route Srv'").run();
    db_cleanup('cfg-route');
    server.close();
  }
});

test('configOnly: Bestaetigung nur bei geaendertem gefaehrlichem Inhalt', () => {
  const manifest = {
    id: 'ack-test',
    version: '1.0.0',
    name: 'Ack',
    summary: 's',
    description: 'd',
    params: [
      { key: 'cmd', label: 'Kommando', required: true },
      { key: 'note', label: 'Notiz' },
    ],
    servers: [{ name: 'Ack Srv', transport: 'http' as const, url: 'https://example.org/mcp' }],
    functions: [{ name: 'ack_fn', template: "{{ shell('${cmd}') }}" }],
  };
  installPackage(manifest, { values: { cmd: 'echo ok', note: 'a' }, dangerousAck: true });
  // Harmloser Parameter (note) - kein neues Ack noetig.
  assert.doesNotThrow(() => installPackage(manifest, { values: { cmd: 'echo ok', note: 'b' }, configOnly: true }));
  // Parameter im shell()-Kommando - Inhalt aendert sich, Ack erforderlich.
  assert.throws(
    () => installPackage(manifest, { values: { cmd: 'rm -rf /', note: 'b' }, configOnly: true }),
    /Bestaetigung/
  );
  assert.doesNotThrow(() =>
    installPackage(manifest, { values: { cmd: 'echo neu', note: 'b' }, configOnly: true, dangerousAck: true })
  );
  db_cleanup('ack-test');
});

const ENV_ACK_PARAMS: PackageParam[] = [
  { key: 'api_key', label: 'API-Key', secret: true },
  { key: 'note', label: 'Notiz' },
];

function envAckManifest(
  id: string,
  serverExtra: { env?: Record<string, string>; args?: string[]; command?: string },
  functions: PackageManifest['functions'] = [],
  params: PackageParam[] = ENV_ACK_PARAMS
): PackageManifest {
  return {
    id,
    version: '1.0.0',
    name: id,
    summary: 's',
    description: 'd',
    params,
    servers: [
      {
        name: `${id} Srv`,
        transport: 'stdio',
        command: serverExtra.command ?? 'node',
        ...(serverExtra.args ? { args: serverExtra.args } : {}),
        ...(serverExtra.env ? { env: serverExtra.env } : {}),
      },
    ],
    functions,
    indexes: [],
    allowTools: [],
  };
}

function cleanupEnvAck(id: string, fnName?: string): void {
  try {
    uninstallPackage(id);
  } catch {
    /* nicht installiert */
  }
  getDb().prepare('DELETE FROM mcp_servers WHERE name = ?').run(`${id} Srv`);
  if (fnName) getDb().prepare('DELETE FROM tpl_functions WHERE name = ?').run(fnName);
  getDb().prepare('DELETE FROM packages WHERE id = ?').run(id);
  getDb().prepare('DELETE FROM package_items WHERE package_id = ?').run(id);
}

function storedEnv(id: string): Record<string, string> {
  const row = getDb().prepare('SELECT env FROM mcp_servers WHERE name = ?').get(`${id} Srv`) as { env: string };
  return JSON.parse(row.env) as Record<string, string>;
}

test('configOnly: Secret exakt in env…_KEY braucht kein Ack; neuer Wert landet in DB', () => {
  for (const [id, envName] of [['env-ack-secret', 'BRAVE_API_KEY'], ['env-ack-lower', 'my_token']] as const) {
    const manifest = envAckManifest(id, { env: { [envName]: '${api_key}' } });
    try {
      installPackage(manifest, { source: 'import', values: { api_key: 'alt' }, dangerousAck: true });
      assert.doesNotThrow(
        () => installPackage(manifest, { source: 'import', values: { api_key: 'neu' }, configOnly: true }),
        id
      );
      assert.equal(storedEnv(id)[envName], 'neu');
    } finally {
      cleanupEnvAck(id);
    }
  }
});

test('configOnly: ungefaehrliche Aenderung ohne Gefahrenfolge braucht kein Ack', () => {
  const id = 'env-ack-harmless';
  const manifest = envAckManifest(id, { env: { BRAVE_API_KEY: '${api_key}' } });
  try {
    installPackage(manifest, { source: 'import', values: { api_key: 'alt', note: 'a' }, dangerousAck: true });
    assert.doesNotThrow(() =>
      installPackage(manifest, { source: 'import', values: { api_key: 'alt', note: 'b' }, configOnly: true })
    );
    assert.equal(storedEnv(id).BRAVE_API_KEY, 'alt');
  } finally {
    cleanupEnvAck(id);
  }
});

test('configOnly: env-Secret-Ausnahme nur bei exakt + Secret + env-Schluesselwort', () => {
  const reject = (id: string, manifest: PackageManifest, initial: Record<string, string>, changed: Record<string, string>, fnName?: string): void => {
    try {
      installPackage(manifest, { source: 'import', values: initial, dangerousAck: true });
      const beforeEnv = storedEnv(id);
      assert.throws(
        () => installPackage(manifest, { source: 'import', values: { ...initial, ...changed }, configOnly: true }),
        /dangerous_ack/,
        id
      );
      assert.deepEqual(storedEnv(id), beforeEnv, `${id}: DB bleibt unveraendert`);
      if (fnName) {
        const row = getDb().prepare('SELECT template FROM tpl_functions WHERE name = ?').get(fnName) as { template: string };
        assert.match(row.template, /alt/, `${id}: Template unveraendert`);
      }
    } finally {
      cleanupEnvAck(id, fnName);
    }
  };

  // Nicht-Secret in env: auch bei passendem env-Namen (API_KEY) kein Freibrief.
  reject(
    'env-ack-nonsecret',
    envAckManifest('env-ack-nonsecret', { env: { BRAVE_API_KEY: '${note}' } }),
    { note: 'alt' },
    { note: 'neu' }
  );
  // Secret mit Praefix bzw. Suffix: nicht exakt ${param}.
  for (const [id, raw] of [
    ['env-ack-prefix', 'Bearer ${api_key}'],
    ['env-ack-suffix', '${api_key}-suffix'],
  ] as const) {
    reject(
      id,
      envAckManifest(id, { env: { BRAVE_API_KEY: raw, BRAVE_TOKEN: raw } }),
      { api_key: 'alt' },
      { api_key: 'neu' }
    );
  }
  // Secret exakt, aber unter einem env-Namen ohne Schluesselwort.
  reject(
    'env-ack-nodeopts',
    envAckManifest('env-ack-nodeopts', { env: { NODE_OPTIONS: '${api_key}', BRAVE_API_KEY: '${api_key}' } }),
    { api_key: 'alt' },
    { api_key: 'neu' }
  );
  reject(
    'env-ack-no-keyword',
    envAckManifest('env-ack-no-keyword', { env: { BRAVE_HOME: '${api_key}', BRAVE_API_KEY: '${api_key}' } }),
    { api_key: 'alt' },
    { api_key: 'neu' }
  );
  // Secret in args, command oder shell()-Template bleibt ack-pflichtig.
  reject(
    'env-ack-args',
    envAckManifest('env-ack-args', { args: ['--key', '${api_key}'], env: { BRAVE_API_KEY: '${api_key}' } }),
    { api_key: 'alt' },
    { api_key: 'neu' }
  );
  reject(
    'env-ack-command',
    envAckManifest('env-ack-command', { command: 'node --key=${api_key}', env: { BRAVE_API_KEY: '${api_key}' } }),
    { api_key: 'alt' },
    { api_key: 'neu' }
  );
  const fnName = 'env_ack_shell_fn';
  reject(
    'env-ack-shell',
    envAckManifest(
      'env-ack-shell',
      { env: { BRAVE_API_KEY: '${api_key}' } },
      [{ name: fnName, template: "{{ shell('echo ${api_key}') }}" }]
    ),
    { api_key: 'alt' },
    { api_key: 'neu' },
    fnName
  );
});

test('dangerSignature: env-Platzhalter nur bei qualifizierendem Secret-env', () => {
  const raw = envAckManifest('sig-env', { env: { BRAVE_API_KEY: '${api_key}', my_token: '${api_key}' } });
  const resolved = (key: string): PackageManifest => substituteManifest(raw, { api_key: key });
  assert.equal(dangerSignature(resolved('eins'), raw), dangerSignature(resolved('zwei'), raw));
  const rawNonSecret = envAckManifest('sig-env', { env: { BRAVE_API_KEY: '${note}' } });
  const resolvedNote = (note: string): PackageManifest => substituteManifest(rawNonSecret, { note });
  assert.notEqual(dangerSignature(resolvedNote('eins'), rawNonSecret), dangerSignature(resolvedNote('zwei'), rawNonSecret));
  const rawNode = envAckManifest('sig-env', { env: { NODE_OPTIONS: '${api_key}', BRAVE_API_KEY: '${api_key}' } });
  assert.notEqual(
    dangerSignature(substituteManifest(rawNode, { api_key: 'eins' }), rawNode),
    dangerSignature(substituteManifest(rawNode, { api_key: 'zwei' }), rawNode)
  );
});

test('Konfig-Route: fehlendes Ack liefert code dangerous_ack', async () => {
  const id = 'env-ack-route';
  const manifest = envAckManifest(id, { env: { NODE_OPTIONS: '${api_key}', BRAVE_API_KEY: '${api_key}' } });
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = `http://127.0.0.1:${port}/admin/api/packages`;
  try {
    installPackage(manifest, { source: 'import', values: { api_key: 'alt' }, dangerousAck: true });
    const rejected = await fetch(`${base}/${id}/config`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ params: { api_key: 'neu' } }),
    });
    assert.equal(rejected.status, 400);
    const body = (await rejected.json()) as { error?: string; code?: string };
    assert.equal(body.code, 'dangerous_ack');
    assert.match(body.error ?? '', /dangerous_ack/);
    assert.equal(storedEnv(id).BRAVE_API_KEY, 'alt', 'abgelehnt ohne DB-Aenderung');
    const accepted = await fetch(`${base}/${id}/config`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ params: { api_key: 'neu' }, dangerousAck: true }),
    });
    assert.equal(accepted.status, 200, await accepted.text());
    assert.equal(storedEnv(id).BRAVE_API_KEY, 'neu');
  } finally {
    cleanupEnvAck(id);
    server.close();
  }
});

test('headers: Manifest-Header werden substituiert, gespeichert und gehasht', () => {
  const manifest = {
    ...OK_MANIFEST,
    id: 'hdr-test',
    servers: [
      {
        name: 'Hdr Srv',
        transport: 'http' as const,
        url: 'http://${host}:8086/mcp',
        headers: { 'X-Api-Key': '${token}', 'X-Team': 'team-a' },
      },
    ],
    functions: [],
    indexes: [],
    allowTools: [],
  };
  installPackage(manifest, { values: { host: 'h', token: 'sekret' } });
  const row = getDb().prepare("SELECT headers FROM mcp_servers WHERE name = 'Hdr Srv'").get() as { headers: string };
  assert.deepEqual(JSON.parse(row.headers), { 'X-Api-Key': 'sekret', 'X-Team': 'team-a' });
  // Gleiche Header in anderer Reihenfolge gelten nicht als lokale Aenderung.
  const swapped = {
    ...manifest,
    servers: [{ ...manifest.servers[0]!, headers: { 'X-Team': 'team-a', 'X-Api-Key': '${token}' } }],
  };
  installPackage(swapped, { values: { host: 'h', token: 'sekret' } });
  assert.deepEqual(conflictItems('hdr-test'), []);
  db_cleanup('hdr-test');
});

test('manifestDangerous: literale interne http()-URL wird sichtbar ausgewiesen', () => {
  const m = {
    id: 'lan',
    version: '1.0.0',
    name: 'LAN',
    summary: 's',
    description: 'd',
    functions: [
      { name: 'intern', template: "{{ http('http://192.168.10.5/api') }}" },
      { name: 'extern', template: "{{ http('https://example.com/api') }}" },
    ],
  } as unknown as Parameters<typeof manifestDangerous>[0];
  const d = manifestDangerous(m);
  assert.equal(d.dangerous, false, 'http() allein bleibt Info');
  assert.ok(d.info.some((i) => i.includes('192.168.10.5')), 'interne Adresse sichtbar');
  assert.equal(d.info.filter((i) => i.includes('example.com')).length, 0, 'oeffentliche URL ohne Extra-Hinweis');
});

test('Konfig-Route: Header-Secret wird rekonstruiert und beim PATCH erhalten', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = `http://127.0.0.1:${port}/admin/api/packages`;
  const manifest = {
    ...OK_MANIFEST,
    id: 'cfg-hdr',
    params: [
      { key: 'host', label: 'Host', required: true },
      { key: 'apikey', label: 'API-Key', secret: true, required: true },
    ],
    servers: [
      {
        name: 'Cfg-Hdr Srv',
        transport: 'http' as const,
        url: 'http://${host}:8086/mcp',
        // Secret nur im Header, nicht in auth_token (F-02).
        headers: { 'X-Api-Key': '${apikey}' },
      },
    ],
    functions: [],
    indexes: [],
    allowTools: [],
  };
  try {
    const inst = await fetch(`${base}/cfg-hdr/install`, {
      method: 'POST', headers: auth,
      body: JSON.stringify({ manifest, params: { host: '10.0.0.1', apikey: 'hdr-geheim' } }),
    });
    assert.equal(inst.status, 200, await inst.text());

    // existingParams muss den Header-Wert zuruecklesen.
    assert.equal(existingParams('cfg-hdr', manifest).apikey, 'hdr-geheim');

    const got = await fetch(`${base}/cfg-hdr/config`, { headers: auth });
    assert.equal(got.status, 200);
    const cfg = (await got.json()) as { values: Record<string, string> };
    assert.equal(cfg.values.apikey, '(gesetzt)', 'Header-Secret maskiert');

    // PATCH ohne apikey: Header darf nicht geleert werden.
    const patch = await fetch(`${base}/cfg-hdr/config`, {
      method: 'PATCH', headers: auth, body: JSON.stringify({ params: { host: '10.0.0.2', apikey: '' } }),
    });
    assert.equal(patch.status, 200, await patch.text());
    const srv = getDb().prepare("SELECT url, headers FROM mcp_servers WHERE name = 'Cfg-Hdr Srv'").get() as { url: string; headers: string };
    assert.equal(srv.url, 'http://10.0.0.2:8086/mcp');
    assert.deepEqual(JSON.parse(srv.headers), { 'X-Api-Key': 'hdr-geheim' }, 'Header-Secret bleibt erhalten');
  } finally {
    getDb().prepare("DELETE FROM mcp_servers WHERE name = 'Cfg-Hdr Srv'").run();
    db_cleanup('cfg-hdr');
    server.close();
  }
});

// Regression: type "password" gilt ohne explizites secret:true als Secret;
// der Wert darf weder in /packages, /config noch im Backup (ohne tokens=1)
// im Klartext erscheinen.
const PASSWORD_PARAM_MANIFEST = {
  ...OK_MANIFEST,
  id: 'pw-param',
  params: [
    { key: 'base_url', label: 'URL', required: true },
    { key: 'api_key', label: 'API-Key', type: 'password' as const, required: true },
  ],
  servers: [{ name: 'PW Srv', transport: 'http' as const, url: 'https://example.org/mcp' }],
  functions: [],
  indexes: [],
  allowTools: [],
  httpConnections: [
    { name: 'pwconn', baseUrl: '${base_url}', headers: { 'X-API-Key': '${api_key}' }, allowPrivate: true },
  ],
};

test('type=password ohne secret wird in /packages, /config und Backup maskiert', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = `http://127.0.0.1:${port}/admin/api/packages`;
  const SECRET = 'pw-streng-geheim';
  try {
    const inst = await fetch(`${base}/pw-param/install`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        manifest: PASSWORD_PARAM_MANIFEST,
        params: { base_url: 'http://192.168.10.3:9000', api_key: SECRET },
        dangerousAck: true,
      }),
    });
    assert.equal(inst.status, 200, await inst.text());
    assert.equal(getHttpConnectionByName('pwconn')!.headers, `{"X-API-Key":"${SECRET}"}`);

    const listRes = await fetch(base, { headers: auth });
    const listText = await listRes.text();
    assert.ok(!listText.includes(SECRET), 'GET /packages darf das Passwort nicht zeigen');
    const list = JSON.parse(listText) as { installed: { id: string; params: string }[] };
    const row = list.installed.find((p) => p.id === 'pw-param');
    assert.equal((JSON.parse(row!.params) as Record<string, string>).api_key, '(gesetzt)');

    const cfgRes = await fetch(`${base}/pw-param/config`, { headers: auth });
    const cfgText = await cfgRes.text();
    assert.ok(!cfgText.includes(SECRET), 'GET /config darf das Passwort nicht zeigen');
    assert.equal((JSON.parse(cfgText) as { values: Record<string, string> }).values.api_key, '(gesetzt)');

    const backupRes = await fetch(`http://127.0.0.1:${port}/admin/api/backup`, { headers: auth });
    const backupText = await backupRes.text();
    assert.ok(!backupText.includes(SECRET), 'Backup ohne tokens=1 darf das Passwort nicht zeigen');
    const maskedBackup = JSON.parse(backupText) as {
      packages: { id: string; params: string }[];
      http_connections: { name: string; headers: string | null }[];
    };
    assert.equal((JSON.parse(maskedBackup.packages.find((p) => p.id === 'pw-param')!.params) as Record<string, string>).api_key, '(gesetzt)');
    assert.equal(maskedBackup.http_connections.find((c) => c.name === 'pwconn')?.headers, null, 'Header ohne tokens=1 maskiert');

    // tokens=1 erlaubt Secrets im Backup (Header der Verbindung), die Paket-
    // params bleiben trotzdem maskiert gespeichert.
    const fullRes = await fetch(`http://127.0.0.1:${port}/admin/api/backup?tokens=1`, { headers: auth });
    const full = (await fullRes.json()) as { http_connections: { name: string; headers: string | null }[] };
    assert.equal(full.http_connections.find((c) => c.name === 'pwconn')?.headers, `{"X-API-Key":"${SECRET}"}`);
  } finally {
    db_cleanup('pw-param');
    server.close();
  }
});

// Regression: Secrets aus http_connections (Header/Base-URL) werden fuer
// Config-PATCH und Reinstall wiedererkannt; ein leer gelassenes Secret bleibt
// im Header erhalten statt zu verschwinden.
test('existingParams/Config: Secret aus httpConnection wiederhergestellt und beim PATCH erhalten', async () => {
  const manifest = { ...PASSWORD_PARAM_MANIFEST, id: 'pw-conn-cfg' };
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = `http://127.0.0.1:${port}/admin/api/packages`;
  const SECRET = 'conn-geheim';
  try {
    const inst = await fetch(`${base}/pw-conn-cfg/install`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        manifest,
        params: { base_url: 'http://192.168.10.3:9000', api_key: SECRET },
        dangerousAck: true,
      }),
    });
    assert.equal(inst.status, 200, await inst.text());

    const current = existingParams('pw-conn-cfg', manifest);
    assert.equal(current.api_key, SECRET, 'Header-Secret aus http_connections zurueckgemappt');
    assert.equal(current.base_url, 'http://192.168.10.3:9000');

    const patch = await fetch(`${base}/pw-conn-cfg/config`, {
      method: 'PATCH',
      headers: auth,
      body: JSON.stringify({ params: { base_url: 'http://192.168.10.4:9000', api_key: '' }, dangerousAck: true }),
    });
    assert.equal(patch.status, 200, await patch.text());
    const conn = getHttpConnectionByName('pwconn')!;
    assert.equal(conn.base_url, 'http://192.168.10.4:9000');
    assert.equal(conn.headers, `{"X-API-Key":"${SECRET}"}`, 'Secret im Header bleibt erhalten');
  } finally {
    db_cleanup('pw-conn-cfg');
    server.close();
  }
});

test('existingParams: exakte Platzhalter aus Funktion, Vorgang und Index werden rekonstruiert', () => {
  const manifest = {
    ...OK_MANIFEST,
    id: 'artifact-params',
    params: [
      { key: 'fn_secret', label: 'Fn', type: 'password' as const },
      { key: 'act_secret', label: 'Act', secret: true },
      { key: 'idx_secret', label: 'Idx', type: 'password' as const },
    ],
    servers: [{ name: 'Artifact Params Srv', transport: 'http' as const, url: 'https://example.org/mcp' }],
    functions: [{ name: 'artifact_fn', template: '${fn_secret}' }],
    actions: [
      {
        name: 'artifact_act',
        mode: 'llm' as const,
        system_prompt: '${act_secret}',
        function_args: { key: '${act_secret}' },
      },
    ],
    indexes: [{ key: 'artifact', config: { tool: 't', args: { token: '${idx_secret}' } } }],
    allowTools: [],
  };
  try {
    installPackage(manifest, {
      source: 'import',
      values: { fn_secret: 'fn-wert', act_secret: 'act-wert', idx_secret: 'idx-wert' },
    });
    const cur = existingParams('artifact-params', manifest);
    assert.equal(cur.fn_secret, 'fn-wert');
    assert.equal(cur.act_secret, 'act-wert');
    assert.equal(cur.idx_secret, 'idx-wert');
  } finally {
    db_cleanup('artifact-params');
  }
});

test('conflictItems: lokal geaenderte Funktion wird als Konflikt gemeldet', () => {
  const m = {
    id: 'audit4-conflict-pkg',
    version: '1.0.0',
    name: 'Konflikt',
    summary: 'S',
    description: 'D',
    servers: [{ name: 'Conflict Srv', transport: 'http' as const, url: 'https://example.org/mcp' }],
    functions: [{ name: 'conf_fn', template: 'a' }],
    indexes: [{ key: 'conf', config: { tool: 'x', args: {} } }],
  };
  installPackage(m as never, { source: 'registry' });
  assert.deepEqual(conflictItems('audit4-conflict-pkg'), []);
  getDb().prepare("UPDATE tpl_functions SET template = 'b' WHERE name = 'conf_fn'").run();
  getDb().prepare("UPDATE settings SET value = ? WHERE key = 'entity_index_conf'").run(JSON.stringify({ tool: 'y', args: {} }));
  assert.deepEqual(conflictItems('audit4-conflict-pkg').sort(), ['function:conf_fn', 'index:entity_index_conf']);
  uninstallPackage('audit4-conflict-pkg');
  getDb().prepare("DELETE FROM tpl_functions WHERE name = 'conf_fn'").run();
  getDb().prepare("DELETE FROM settings WHERE key = 'entity_index_conf'").run();
});

test('Issue #25: lokale Namenskollision bleibt ohne Entscheidung erhalten', () => {
  const db = getDb();
  db.prepare("DELETE FROM packages WHERE id = 'collision-pack'").run();
  db.prepare("DELETE FROM package_items WHERE package_id = 'collision-pack'").run();
  db.prepare("DELETE FROM tpl_functions WHERE name = 'strompreis'").run();
  db.prepare("DELETE FROM mcp_servers WHERE name = 'Collision Srv'").run();
  db.prepare("INSERT INTO tpl_functions (name, template) VALUES ('strompreis', 'LOKAL')").run();
  const m = {
    id: 'collision-pack',
    version: '1.0.0',
    name: 'Kollision',
    summary: 'S',
    description: 'D',
    servers: [{ name: 'Collision Srv', transport: 'http' as const, url: 'https://example.org/mcp' }],
    functions: [{ name: 'strompreis', template: 'PAKET' }],
  };
  // Vorschau meldet die lokale Kollision, nicht als Paket-Konflikt.
  assert.deepEqual(localCollisions(m as never), ['function:strompreis']);
  assert.deepEqual(conflictItems('collision-pack'), []);
  // Ohne Entscheidung bleibt die lokale Zeile stehen.
  const r1 = installPackage(m as never, { source: 'import' });
  assert.deepEqual(r1.kept, ['function:strompreis']);
  assert.equal(
    (db.prepare("SELECT template FROM tpl_functions WHERE name = 'strompreis'").get() as { template: string }).template,
    'LOKAL',
  );
  // Ausdrueckliche Entscheidung "take" ueberschreibt.
  const r2 = installPackage(m as never, { source: 'import', decisions: { 'function:strompreis': 'take' } });
  assert.deepEqual(r2.updated.sort(), ['function:strompreis', 'server:Collision Srv']);
  assert.equal(
    (db.prepare("SELECT template FROM tpl_functions WHERE name = 'strompreis'").get() as { template: string }).template,
    'PAKET',
  );
  uninstallPackage('collision-pack');
  db.prepare("DELETE FROM tpl_functions WHERE name = 'strompreis'").run();
  db.prepare("DELETE FROM mcp_servers WHERE name = 'Collision Srv'").run();
});

// F-001/F-002: Die Gefahrensignatur muss die tatsaechlichen http-Ziele und
// die LAN-Freigabe benannter Verbindungen abbilden, sonst erzwingt eine
// Parameter-Aenderung kein neues Ack.
test('dangerSignature enthaelt http-Hosts und allow_private', () => {
  const base = {
    ...OK_MANIFEST,
    id: 'sig-test',
    functions: [{ name: 'sig_fn', template: "{{ http('http://a.example/x') }}" }],
    actions: [],
    indexes: [],
    allowTools: [],
  };
  assert.notEqual(
    dangerSignature(base as never),
    dangerSignature({ ...base, functions: [{ name: 'sig_fn', template: "{{ http('http://b.example/x') }}" }] } as never),
    'anderer http-Host aendert die Signatur'
  );
  const conn = {
    ...base,
    httpConnections: [{ name: 'svc', baseUrl: 'https://api.example.org', allowPrivate: false }],
  };
  assert.notEqual(
    dangerSignature(conn as never),
    dangerSignature({
      ...conn,
      httpConnections: [{ name: 'svc', baseUrl: 'https://api.example.org', allowPrivate: true }],
    } as never),
    'allow_private aendert die Signatur'
  );
});

test('Update: verwaiste Items loeschen/behalten (lokal, Referenz, Allowlist)', () => {
  const db = getDb();
  const cleanup = (): void => {
    for (const id of ['orphan-pkg', 'other-pkg']) {
      try { uninstallPackage(id); } catch { /* nicht installiert */ }
    }
    db.prepare("DELETE FROM packages WHERE id IN ('orphan-pkg','other-pkg')").run();
    db.prepare("DELETE FROM package_items WHERE package_id IN ('orphan-pkg','other-pkg')").run();
    db.prepare("DELETE FROM mcp_servers WHERE name IN ('Orphan Srv','Orphan Keep Srv','Other Srv')").run();
    db.prepare(
      "DELETE FROM tpl_functions WHERE name IN ('orphan_fn_changed','orphan_fn_ref','orphan_fn_allow','orphan_fn_deleted','other_fn')"
    ).run();
    db.prepare("DELETE FROM actions WHERE name IN ('orphan_action','other_action')").run();
    db.prepare("DELETE FROM settings WHERE key IN ('entity_index_orphan','agent_tools')").run();
  };
  cleanup();
  try {
    setSetting('agent_tools', 'custom_tool');
    const v1 = {
      id: 'orphan-pkg', version: '1.0.0', name: 'Orphan', summary: 'S', description: 'D',
      servers: [
        { name: 'Orphan Srv', transport: 'http' as const, url: 'http://h/a' },
        { name: 'Orphan Keep Srv', transport: 'http' as const, url: 'http://h/keep' },
      ],
      functions: [
        { name: 'orphan_fn_changed', template: 'ALT' },
        { name: 'orphan_fn_ref', template: 'REF' },
        { name: 'orphan_fn_allow', template: 'ALLOW' },
        { name: 'orphan_fn_deleted', template: 'DEL' },
      ],
      actions: [{ name: 'orphan_action', mode: 'llm' as const, system_prompt: 's' }],
      indexes: [{ key: 'orphan', config: { tool: 't', args: {} } }],
      allowTools: ['pkg_tool_a', 'shared_tool'],
    };
    installPackage(v1 as never, { source: 'import' });
    const other = {
      id: 'other-pkg', version: '1.0.0', name: 'Other', summary: 'S', description: 'D',
      servers: [{ name: 'Other Srv', transport: 'http' as const, url: 'http://h/other' }],
      functions: [{ name: 'other_fn', template: 'x' }],
      actions: [{ name: 'other_action', mode: 'llm' as const, function_ref: 'orphan_fn_ref' }],
      allowTools: ['shared_tool', 'fn_orphan_fn_allow'],
    };
    installPackage(other as never, { source: 'import' });
    db.prepare("UPDATE tpl_functions SET template = 'LOKAL' WHERE name = 'orphan_fn_changed'").run();
    const v2 = {
      id: 'orphan-pkg', version: '2.0.0', name: 'Orphan', summary: 'S', description: 'D',
      servers: [{ name: 'Orphan Keep Srv', transport: 'http' as const, url: 'http://h/keep' }],
    };
    // Vorschau (dryRun) meldet die Aenderungen, schreibt aber nichts.
    const dry = installPackage(v2 as never, { source: 'import', dryRun: true });
    assert.ok(dry.removed.includes('server:Orphan Srv'));
    assert.ok(dry.keptLocal.includes('function:orphan_fn_changed'));
    assert.equal((db.prepare("SELECT count(*) c FROM mcp_servers WHERE name='Orphan Srv'").get() as { c: number }).c, 1);
    const r = installPackage(v2 as never, { source: 'import' });
    assert.ok(r.removed.includes('server:Orphan Srv'));
    assert.ok(r.removed.includes('function:orphan_fn_deleted'));
    assert.ok(r.removed.includes('action:orphan_action'));
    assert.ok(r.removed.includes('index:entity_index_orphan'));
    assert.ok(r.removed.includes('allowTools:pkg_tool_a'));
    assert.deepEqual(r.keptLocal, ['function:orphan_fn_changed']);
    assert.ok(r.keptShared.includes('function:orphan_fn_ref'));
    assert.ok(r.keptShared.includes('function:orphan_fn_allow'));
    assert.ok(r.keptShared.includes('allowTools:shared_tool'));
    assert.equal((db.prepare("SELECT count(*) c FROM mcp_servers WHERE name='Orphan Srv'").get() as { c: number }).c, 0);
    assert.equal((db.prepare("SELECT count(*) c FROM tpl_functions WHERE name='orphan_fn_deleted'").get() as { c: number }).c, 0);
    assert.equal((db.prepare("SELECT count(*) c FROM actions WHERE name='orphan_action'").get() as { c: number }).c, 0);
    assert.equal(getSetting('entity_index_orphan'), undefined);
    const changed = db.prepare("SELECT template FROM tpl_functions WHERE name='orphan_fn_changed'").get() as { template: string };
    assert.equal(changed.template, 'LOKAL');
    assert.equal((db.prepare("SELECT count(*) c FROM tpl_functions WHERE name='orphan_fn_ref'").get() as { c: number }).c, 1);
    assert.equal((db.prepare("SELECT count(*) c FROM tpl_functions WHERE name='orphan_fn_allow'").get() as { c: number }).c, 1);
    const tools = (getSetting('agent_tools') ?? '').split(',').map((s) => s.trim());
    assert.ok(tools.includes('custom_tool'));
    assert.ok(tools.includes('shared_tool'));
    assert.ok(tools.includes('fn_orphan_fn_allow'));
    assert.ok(!tools.includes('pkg_tool_a'));
    assert.deepEqual(
      listPackageItems('orphan-pkg').map((i) => `${i.kind}:${i.name}`),
      ['server:Orphan Keep Srv']
    );
  } finally {
    cleanup();
  }
});

test('packageDiff: Platzhalter substituiert, Secrets maskiert, removed/restored', () => {
  const db = getDb();
  const cleanup = (): void => {
    try { uninstallPackage('diff-params'); } catch { /* nicht installiert */ }
    db.prepare("DELETE FROM packages WHERE id='diff-params'").run();
    db.prepare("DELETE FROM package_items WHERE package_id='diff-params'").run();
    db.prepare("DELETE FROM mcp_servers WHERE name IN ('DiffP Srv','DiffP Removed','DiffP New')").run();
    db.prepare("DELETE FROM tpl_functions WHERE name IN ('diffp_host','diffp_secret','diffp_restored')").run();
  };
  cleanup();
  try {
    const v1 = {
      id: 'diff-params', version: '1.0.0', name: 'Diff', summary: 'S', description: 'D',
      params: [
        { key: 'host', label: 'Host', default: 'alt.example' },
        { key: 'token', label: 'Token', secret: true, default: 'secret-old' },
      ],
      servers: [
        { name: 'DiffP Srv', transport: 'http' as const, url: 'http://${host}:8086/mcp', auth_token: '${token}' },
        { name: 'DiffP Removed', transport: 'http' as const, url: 'http://old.example/x' },
      ],
      functions: [
        { name: 'diffp_host', template: 'Host ${host}' },
        { name: 'diffp_secret', template: 'Token ${token}' },
        { name: 'diffp_restored', template: 'R' },
      ],
      indexes: [],
      allowTools: [],
    };
    installPackage(v1 as never, {
      source: 'import',
      values: { host: 'alt.example', token: 'secret-old' },
    });
    db.prepare("DELETE FROM tpl_functions WHERE name = 'diffp_restored'").run();
    const v2 = {
      ...v1,
      version: '2.0.0',
      servers: [
        { name: 'DiffP Srv', transport: 'http' as const, url: 'http://${host}:8086/mcp', auth_token: '${token}' },
        { name: 'DiffP New', transport: 'http' as const, url: 'http://new.example/x' },
      ],
    };
    const diffs = packageDiff(v2 as never, { host: 'neu.example', token: 'secret-new' });
    const srv = diffs.find((d) => d.key === 'server:DiffP Srv');
    assert.equal(srv?.status, 'changed');
    const url = srv?.fields.find((f) => f.field === 'url');
    assert.equal(url?.from, 'http://alt.example:8086/mcp');
    assert.equal(url?.to, 'http://neu.example:8086/mcp');
    const tokenField = srv?.fields.find((f) => f.field === 'auth_token');
    assert.equal(tokenField?.from, '***');
    assert.equal(tokenField?.to, '***');
    assert.equal(diffs.find((d) => d.key === 'server:DiffP Removed')?.status, 'removed');
    assert.equal(diffs.find((d) => d.key === 'server:DiffP New')?.status, 'new');
    assert.equal(diffs.find((d) => d.key === 'function:diffp_restored')?.status, 'restored');
    const hostFn = diffs.find((d) => d.key === 'function:diffp_host');
    assert.equal(hostFn?.status, 'changed');
    assert.equal(hostFn?.fields.find((f) => f.field === 'template')?.from, 'Host alt.example');
    assert.equal(hostFn?.fields.find((f) => f.field === 'template')?.to, 'Host neu.example');
    const secretFn = diffs.find((d) => d.key === 'function:diffp_secret');
    assert.equal(secretFn?.status, 'changed');
    assert.equal(secretFn?.fields.find((f) => f.field === 'template')?.from, 'Token ***');
    assert.equal(secretFn?.fields.find((f) => f.field === 'template')?.to, 'Token ***');
    const json = JSON.stringify(diffs);
    assert.ok(!json.includes('secret-old'));
    assert.ok(!json.includes('secret-new'));
  } finally {
    cleanup();
  }
});

test('Manifest-Validierung: guide ist optionaler String mit max. 4000 Zeichen', () => {
  const base = { id: 'guide-v', version: '1.0.0', name: 'Guide', summary: 's', description: 'd' };
  assert.equal(validateManifest(base).ok, true, 'ohne guide weiterhin gueltig');
  assert.equal(validateManifest({ ...base, guide: 'Zeile 1\nZeile 2' }).ok, true);
  assert.equal(validateManifest({ ...base, guide: '' }).ok, true);
  assert.equal(validateManifest({ ...base, guide: 'x'.repeat(4000) }).ok, true);
  assert.equal(validateManifest({ ...base, guide: 'x'.repeat(4001) }).ok, false, 'zu lang');
  assert.equal(validateManifest({ ...base, guide: 123 }).ok, false, 'falscher Typ');
  assert.equal(validateManifest({ ...base, guide: ['x'] }).ok, false, 'Array ist kein String');
  assert.equal(validateManifest({ ...base, guide: null }).ok, false, 'null ist kein String');
});

test('Manifest-View und Konfigurations-API reichen guide durch (nur UI, kein Prompt)', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const base = {
    id: 'guide-api',
    version: '1.0.0',
    name: 'Guide API',
    summary: 'S',
    description: 'D',
    guide: 'Leitlinie mit <markup> & ${host}',
  };
  try {
    const preview = await fetch(`http://127.0.0.1:${port}/admin/api/packages/preview`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ manifest: base }),
    });
    assert.equal(preview.status, 200);
    const previewBody = (await preview.json()) as { manifest?: { guide?: string } };
    assert.equal(previewBody.manifest?.guide, base.guide, 'Vorschau reicht guide roh durch (UI escaped)');
    const install = await fetch(`http://127.0.0.1:${port}/admin/api/packages/guide-api/install`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ manifest: base }),
    });
    assert.equal(install.status, 200);
    const cfg = await fetch(`http://127.0.0.1:${port}/admin/api/packages/guide-api/config`, { headers: auth });
    assert.equal(cfg.status, 200);
    const cfgBody = (await cfg.json()) as { guide?: string };
    assert.equal(cfgBody.guide, base.guide, 'Konfigurationsansicht liefert guide fuer den Dialog');
    // `${host}` im guide bleibt unberuehrt und erzeugt keinen Pflichtparameter.
    const row = getDb().prepare("SELECT manifest FROM packages WHERE id = 'guide-api'").get() as { manifest: string };
    assert.match(row.manifest, /\$\{host\}/, 'guide wird nicht substituiert');
  } finally {
    try { db_cleanup('guide-api'); } catch { /* nicht installiert */ }
    server.close();
  }
});

test('Install expectedVersion: passend ok, Abweichung 409, fehlt kompatibel', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const url = `http://127.0.0.1:${port}/admin/api/packages/version-pkg/install`;
  const manifest = (version: string): Record<string, unknown> => ({
    id: 'version-pkg',
    version,
    name: 'Version',
    summary: 'S',
    description: 'D',
    functions: [],
    indexes: [],
    allowTools: [],
  });
  try {
    getDb().prepare("DELETE FROM packages WHERE id='version-pkg'").run();
    getDb().prepare("DELETE FROM package_items WHERE package_id='version-pkg'").run();
    const fresh = await fetch(url, { method: 'POST', headers: auth, body: JSON.stringify({ manifest: manifest('1.0.0') }) });
    assert.equal(fresh.status, 200, await fresh.text());
    const ok = await fetch(url, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ manifest: manifest('1.0.1'), expectedVersion: '1.0.0' }),
    });
    assert.equal(ok.status, 200, await ok.text());
    assert.equal(listInstalledPackages().find((p) => p.id === 'version-pkg')?.version, '1.0.1');
    const conflict = await fetch(url, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ manifest: manifest('1.0.2'), expectedVersion: '1.0.0' }),
    });
    assert.equal(conflict.status, 409);
    const body = (await conflict.json()) as { error?: string };
    assert.match(body.error ?? '', /erwartet war Version 1\.0\.0/);
    assert.equal(listInstalledPackages().find((p) => p.id === 'version-pkg')?.version, '1.0.1');
    const compat = await fetch(url, { method: 'POST', headers: auth, body: JSON.stringify({ manifest: manifest('1.0.2') }) });
    assert.equal(compat.status, 200, await compat.text());
    assert.equal(listInstalledPackages().find((p) => p.id === 'version-pkg')?.version, '1.0.2');
    // Erwartete Version, aber Paket ist nicht installiert -> 409 (kein stiller Neu-Install).
    const missing = await fetch(`http://127.0.0.1:${port}/admin/api/packages/missing-ver/install`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        manifest: { ...manifest('1.0.0'), id: 'missing-ver' },
        expectedVersion: '0.9.0',
      }),
    });
    assert.equal(missing.status, 409);
    const missingBody = (await missing.json()) as { error?: string };
    assert.match(missingBody.error ?? '', /nicht installiert/);
  } finally {
    try { uninstallPackage('version-pkg'); } catch { /* nicht installiert */ }
    server.close();
  }
});

test('usesShell in Preview, Diff, Manifest und Config (additiv, bestehende Felder unveraendert)', async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(packagesRoutes);
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const auth = { Authorization: `Bearer ${config.adminToken}`, 'Content-Type': 'application/json' };
  const baseUrl = `http://127.0.0.1:${port}/admin/api/packages`;
  const shellManifest = {
    id: 'shell-preview',
    version: '1.0.0',
    name: 'Shell Preview',
    summary: 'S',
    description: 'D',
    functions: [{ name: 'shell_fn', template: "{{ shell('uptime') }}" }],
  };
  const dangerManifest = {
    id: 'danger-preview',
    version: '1.0.0',
    name: 'Danger Preview',
    summary: 'S',
    description: 'D',
    dangerousItems: ['Loescht gespeicherte Eintraege'],
  };
  const postJson = (path: string, body: unknown) =>
    fetch(`${baseUrl}${path}`, { method: 'POST', headers: auth, body: JSON.stringify(body) });
  const jsonOk = async (res: Response): Promise<Record<string, unknown>> => {
    const text = await res.text();
    assert.equal(res.status, 200, text);
    return JSON.parse(text) as Record<string, unknown>;
  };
  const realFetch = globalThis.fetch;
  try {
    for (const [manifest, expectedShell, expectedDanger] of [
      [shellManifest, true, true],
      [dangerManifest, false, true],
    ] as const) {
      const preview = await jsonOk(await postJson('/preview', { manifest }));
      assert.equal(preview.usesShell, expectedShell, `${manifest.id} preview usesShell`);
      assert.equal(preview.dangerous, expectedDanger, `${manifest.id} preview dangerous`);
      assert.ok(Array.isArray(preview.dangerousItems), `${manifest.id} preview dangerousItems bleibt erhalten`);

      const diff = await jsonOk(await postJson(`/${manifest.id}/diff`, { manifest }));
      assert.equal(diff.usesShell, expectedShell, `${manifest.id} diff usesShell`);
      assert.equal(diff.dangerous, expectedDanger, `${manifest.id} diff dangerous`);
      assert.ok(Array.isArray(diff.dangerousItems), `${manifest.id} diff dangerousItems bleibt erhalten`);

      await jsonOk(await postJson(`/${manifest.id}/install`, { manifest }));
      const cfg = await jsonOk(await fetch(`${baseUrl}/${manifest.id}/config`, { headers: auth }));
      assert.equal(cfg.usesShell, expectedShell, `${manifest.id} config usesShell`);
      assert.equal(cfg.dangerous, expectedDanger, `${manifest.id} config dangerous`);
      assert.ok(Array.isArray(cfg.dangerousItems), `${manifest.id} config dangerousItems bleibt erhalten`);

      // /manifest/:id laedt aus der Registry; fetch-Aufruf auf das Manifest stubben.
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith(`http://127.0.0.1:${port}/`)) return realFetch(input, init);
        if (url.endsWith('/index.json')) {
          return new Response(
            JSON.stringify({
              registryVersion: 1,
              packages: [
                {
                  id: manifest.id,
                  name: manifest.name,
                  summary: manifest.summary,
                  version: manifest.version,
                  kind: 'template',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify(manifest), { status: 200 });
      }) as typeof fetch;
      try {
        // Registry-Cache mit dem Stub-Index aktualisieren.
        await jsonOk(await realFetch(`${baseUrl}/registry?force=1`, { headers: auth }));
        const manifestBody = await jsonOk(await realFetch(`${baseUrl}/manifest/${manifest.id}`, { headers: auth }));
        assert.equal(manifestBody.usesShell, expectedShell, `${manifest.id} manifest usesShell`);
        assert.equal(manifestBody.dangerous, expectedDanger, `${manifest.id} manifest dangerous`);
        assert.ok(
          Array.isArray(manifestBody.dangerousItems),
          `${manifest.id} manifest dangerousItems bleibt erhalten`
        );
      } finally {
        globalThis.fetch = realFetch;
      }
    }
  } finally {
    globalThis.fetch = realFetch;
    try { uninstallPackage('shell-preview'); } catch { /* nicht installiert */ }
    try { uninstallPackage('danger-preview'); } catch { /* nicht installiert */ }
    server.close();
  }
});
