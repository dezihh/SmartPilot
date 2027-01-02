// E2/E6: Funktionsauswahl, LAN-Freigabe, URL-Ack und PATCH-Verhalten.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  applyLanTargets,
  selectFunctions,
} from '../src/core/functionSelection.js';
import type { PackageManifest } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'cap-fn-admin';
process.env.API_TOKEN = 'cap-fn-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'cap-fn-key';
process.env.LLM_MODEL = 'cap-fn-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage, listPackageItems } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('capability-functions');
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

function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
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

const URL_TEMPLATE: PackageManifest = {
  id: 'abruf-vorlage',
  version: '1.0.0',
  name: 'Abruf-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'url', label: 'URL', type: 'url', scope: 'capability', default: 'https://jsonplaceholder.typicode.com/todos/1' },
    { key: 'ip_url', label: 'IP-URL', type: 'url', scope: 'capability', default: 'https://ifconfig.me/all.json' },
    { key: 'url_description', label: 'Beschreibung', scope: 'capability', default: 'Abruf einer eigenen URL' },
    { key: 'label', label: 'Label', scope: 'capability', default: 'IP' },
  ],
  httpConnections: [
    { name: '${cap}_url', baseUrl: '${url}' },
    { name: '${cap}_ip', baseUrl: '${ip_url}' },
    { name: '${cap}_unused', baseUrl: 'https://unused.example' },
  ],
  functions: [
    {
      name: '${cap}_abruf',
      description: '${url_description}',
      template: "{%- set d = http.request('${cap}_url', '') -%}{% if d %}{{ d }}{% endif %}",
      inventory_prompt: 'Abruf: fn_${cap}_abruf',
      sideEffect: 'read',
    },
    {
      name: '${cap}_ip',
      description: '${label}',
      template: "{%- set d = http('${cap}_ip:/all.json') -%}{% if d %}{{ d.ip_addr }}{% endif %}",
      inventory_prompt: 'IP: fn_${cap}_ip',
      sideEffect: 'read',
    },
  ],
  actions: [
    {
      name: '${cap}_abruf',
      mode: 'deterministic',
      trigger_phrases: ['abruf'],
      function_ref: '${cap}_abruf',
      tools: ['fn_${cap}_abruf', 'fn_${cap}_ip'],
    },
    {
      name: '${cap}_ip_action',
      mode: 'deterministic',
      trigger_phrases: ['ip'],
      function_ref: '${cap}_ip',
      tools: [],
    },
    {
      name: '${cap}_free',
      mode: 'llm',
      trigger_phrases: ['frei'],
      tools: ['fn_${cap}_ip', 'other_tool'],
    },
  ],
  allowTools: ['fn_${cap}_abruf', 'fn_${cap}_ip', 'other_tool'],
  indexes: [
    { key: '${cap}_idx_abruf', config: { tool: 'fn_${cap}_abruf', args: {} } },
    { key: '${cap}_idx_ip', config: { tool: 'fn_${cap}_ip', args: {} } },
    { key: '${cap}_idx_other', config: { tool: 'ha_eval_template', args: {} } },
  ],
  examples: [
    {
      id: 'eigene-url',
      label: 'Eigene URL',
      title: 'Eigene URL',
      params: { url: 'https://jsonplaceholder.typicode.com/todos/1' },
      functions: ['${cap}_abruf'],
    },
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
    followUp: 'inherit',
    followUpKeywords: [],
  },
};

const COMMAND_TEMPLATE: PackageManifest = {
  id: 'cmd-vorlage',
  version: '1.0.0',
  name: 'Cmd-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'command', label: 'Befehl', type: 'command', scope: 'capability' },
    { key: 'description', label: 'Beschreibung', scope: 'capability' },
  ],
  functions: [
    { name: '${cap}_run', description: '${description}', template: "{{ shell('${command}') }}", sideEffect: 'write' },
    { name: '${cap}_help', description: 'Hilfe', template: 'hilfe' },
  ],
  allowTools: ['fn_${cap}_run', 'fn_${cap}_help'],
  rules: {
    write: true,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: true,
    modes: ['deterministic', 'llm', 'hybrid'],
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

function installTemplate(template: PackageManifest = URL_TEMPLATE): void {
  installPackage(structuredClone(template), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
  });
}

beforeEach(() => {
  cleanup();
});

// ---- Reine Kernfunktionen ----

test('selectFunctions: undefined = alles, ungueltige/leere/unbekannte Namen -> Fehler', () => {
  const unchanged = selectFunctions(URL_TEMPLATE, undefined);
  assert.equal(unchanged.ok, true);
  assert.equal(unchanged.ok && unchanged.realSubset, false);
  assert.deepEqual(unchanged.ok && unchanged.manifest.functions?.map((f) => f.name), ['${cap}_abruf', '${cap}_ip']);

  for (const bad of ['x', [], [7], ['']]) {
    const res = selectFunctions(URL_TEMPLATE, bad);
    assert.equal(res.ok, false, JSON.stringify(bad));
    assert.match(res.ok ? '' : res.errors.join('; '), /nicht-leeres String-Array/);
  }
  const unknown = selectFunctions(URL_TEMPLATE, ['${cap}_fehlt']);
  assert.equal(unknown.ok, false);
  assert.match(unknown.ok ? '' : unknown.errors.join('; '), /unbekannt/);
  const dup = selectFunctions(URL_TEMPLATE, ['${cap}_abruf', '${cap}_abruf']);
  assert.equal(dup.ok, true);
  assert.equal(dup.ok && dup.realSubset, true);
});

test('selectFunctions: volle Liste = keine Teilauswahl (keine Filterung)', () => {
  const res = selectFunctions(URL_TEMPLATE, ['${cap}_ip', '${cap}_abruf']);
  assert.equal(res.ok, true);
  assert.equal(res.ok && res.realSubset, false);
  assert.deepEqual(res.ok && res.manifest, URL_TEMPLATE);
});

test('selectFunctions: echte Teilauswahl filtert Funktionen, Actions, allowTools, Verbindungen, Params, Indexes', () => {
  const res = selectFunctions(URL_TEMPLATE, ['${cap}_abruf']);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  const m = res.manifest;
  assert.equal(res.realSubset, true);
  assert.deepEqual(m.functions?.map((f) => f.name), ['${cap}_abruf']);
  assert.deepEqual(m.actions?.map((a) => a.name), ['${cap}_abruf', '${cap}_free']);
  assert.deepEqual(m.actions?.[0]?.tools, ['fn_${cap}_abruf']);
  assert.deepEqual(m.actions?.[1]?.tools, ['other_tool']);
  assert.deepEqual(m.allowTools, ['fn_${cap}_abruf', 'other_tool']);
  assert.deepEqual(m.httpConnections?.map((c) => c.name), ['${cap}_url']);
  assert.deepEqual(m.params?.map((p) => p.key), ['url', 'url_description']);
  assert.deepEqual(m.indexes?.map((ix) => ix.key), ['${cap}_idx_abruf', '${cap}_idx_other']);
  // Original bleibt unveraendert.
  assert.equal(URL_TEMPLATE.functions?.length, 2);
});

test('selectFunctions: abgewaehlte Funktion ohne Funktion_ref entfernt nur fn_-Tools', () => {
  const res = selectFunctions(
    {
      ...structuredClone(URL_TEMPLATE),
      actions: [
        { name: 'free_only', mode: 'llm', tools: ['fn_${cap}_ip', 'mcp_tool'] },
        { name: 'by_fn_ref', mode: 'llm', function_ref: 'fn_${cap}_ip' },
      ],
    },
    ['${cap}_abruf']
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(res.manifest.actions?.map((a) => a.name), ['free_only']);
  assert.deepEqual(res.manifest.actions?.[0]?.tools, ['mcp_tool']);
});

test('selectFunctions: Funktion mit command-Parameter ist nicht abwaehlbar', () => {
  const bad = selectFunctions(COMMAND_TEMPLATE, ['${cap}_help']);
  assert.equal(bad.ok, false);
  assert.match(bad.ok ? '' : bad.errors.join('; '), /command-Parameter "command" kann nicht abgewaehlt werden/);
  const ok = selectFunctions(COMMAND_TEMPLATE, ['${cap}_run', '${cap}_help']);
  assert.equal(ok.ok, true);
});

test('applyLanTargets: undefined laesst Stand, Liste ersetzt url-Verbindungen', () => {
  const m: PackageManifest = structuredClone(URL_TEMPLATE);
  const urlConn = structuredClone(m.httpConnections![0]!);
  const ipConn = structuredClone(m.httpConnections![1]!);
  urlConn.allowPrivate = true;
  ipConn.allowPrivate = true;
  const fixed = { name: 'fixed_conn', baseUrl: 'http://192.168.0.1', allowPrivate: true };
  m.httpConnections = [urlConn, ipConn, fixed];

  const same = applyLanTargets(m, undefined);
  assert.equal(same.ok, true);
  assert.equal(same.ok && same.manifest.httpConnections?.[0]?.allowPrivate, true);

  const replaced = applyLanTargets(m, ['url']);
  assert.equal(replaced.ok, true);
  assert.equal(replaced.ok && replaced.manifest.httpConnections?.[0]?.allowPrivate, true);
  assert.equal(replaced.ok && replaced.manifest.httpConnections?.[1]?.allowPrivate, undefined);
  assert.equal(replaced.ok && replaced.manifest.httpConnections?.[2]?.allowPrivate, true, 'nicht url-gebunden bleibt');
  const cleared = applyLanTargets(m, []);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.ok && cleared.manifest.httpConnections?.[0]?.allowPrivate, undefined);
  assert.equal(cleared.ok && cleared.manifest.httpConnections?.[1]?.allowPrivate, undefined);
  assert.equal(cleared.ok && cleared.manifest.httpConnections?.[2]?.allowPrivate, true);
});

test('applyLanTargets: ungueltige Liste/Keys -> Fehler', () => {
  for (const bad of (['x', null, [7], ['']] as unknown[])) {
    const res = applyLanTargets(URL_TEMPLATE, bad);
    assert.equal(res.ok, false, JSON.stringify(bad));
    assert.match(res.ok ? '' : res.errors.join('; '), /Array aus Parameter-Keys/);
  }
  const unknown = applyLanTargets(URL_TEMPLATE, ['fehlt']);
  assert.equal(unknown.ok, false);
  assert.match(unknown.ok ? '' : unknown.errors.join('; '), /kein url-Parameter/);
  const nonUrl = applyLanTargets(URL_TEMPLATE, ['url_description']);
  assert.equal(nonUrl.ok, false);
  assert.match(nonUrl.ok ? '' : nonUrl.errors.join('; '), /kein url-Parameter/);
});

// ---- API: Preview/Create/PATCH ----

function createBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: URL_TEMPLATE.id,
    title: 'Abruf Test',
    ...overrides,
  };
}

test('Vorschau = Create: Teilmenge Funktionen, Artefakte, Verbindungen und Snapshot', async () => {
  installTemplate();
  const body = createBody({ functions: ['${cap}_abruf'] });
  const preview = await call('POST', '/admin/api/capabilities/preview', body);
  assert.equal(preview.status, 200, preview.text);
  const pj = preview.json;
  assert.equal(pj.ok, true);
  assert.deepEqual(pj.functions, ['abruf_test_abruf']);
  assert.deepEqual(pj.httpConnections, ['abruf_test_url']);
  assert.deepEqual((pj.actions as { name: string }[]).map((a) => a.name), ['abruf_test_abruf', 'abruf_test_free']);
  assert.deepEqual(pj.allowTools, ['fn_abruf_test_abruf', 'other_tool']);
  assert.deepEqual(pj.indexes, ['abruf_test_idx_abruf', 'abruf_test_idx_other']);
  assert.deepEqual(pj.connections, [
    { name: 'abruf_test_url', baseUrl: 'https://jsonplaceholder.typicode.com/todos/1', allowPrivate: false },
  ]);
  assert.equal(getInstalledPackage('cap_abruf_test'), undefined, 'Vorschau schreibt nichts');

  const created = await call('POST', '/admin/api/capabilities', body);
  assert.equal(created.status, 200, created.text);
  const items = listPackageItems('cap_abruf_test').map((i) => `${i.kind}:${i.name}`).sort();
  assert.deepEqual(
    items,
    [
      'action:abruf_test_abruf',
      'action:abruf_test_free',
      'allowTools:fn_abruf_test_abruf,other_tool',
      'function:abruf_test_abruf',
      'httpConnection:abruf_test_url',
      'index:entity_index_abruf_test_idx_abruf',
      'index:entity_index_abruf_test_idx_other',
    ].sort()
  );
  const fn = getDb().prepare('SELECT description, template FROM tpl_functions WHERE name = ?').get('abruf_test_abruf') as {
    description: string;
    template: string;
  };
  assert.equal(fn.description, 'Abruf einer eigenen URL');
  assert.match(fn.template, /abruf_test_url/);
  const ipFn = getDb().prepare('SELECT name FROM tpl_functions WHERE name = ?').get('abruf_test_ip');
  assert.equal(ipFn, undefined, 'abgewaehlte Funktion nicht angelegt');
  const conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('abruf_test_url') as {
    base_url: string;
    allow_private: number;
  };
  assert.equal(conn.base_url, 'https://jsonplaceholder.typicode.com/todos/1');
  assert.equal(conn.allow_private, 0);
  // Snapshot: gefiltert, examples entfernt, ${url} erhalten.
  const row = getInstalledPackage('cap_abruf_test')!;
  const snap = JSON.parse(row.manifest ?? '{}') as Record<string, unknown>;
  assert.equal('examples' in snap, false);
  assert.equal((snap.functions as { name: string }[]).length, 1);
  assert.equal(snap.params && JSON.stringify(snap.params).includes('ip_url'), false);
  const cfg = await call('GET', '/admin/api/packages/cap_abruf_test/config');
  assert.equal(cfg.status, 200);
  assert.deepEqual(cfg.json.examples, []);
  assert.deepEqual(cfg.json.allowPrivate, []);
  assert.deepEqual((cfg.json.functions as { name: string }[]).map((f) => f.name), ['${cap}_abruf']);
});

test('Create: fehlendes functions = alles, aufgeloeste Namen werden akzeptiert', async () => {
  installTemplate();
  const all = await call('POST', '/admin/api/capabilities', createBody({ title: 'Alle Funktionen' }));
  assert.equal(all.status, 200, all.text);
  const fns = listPackageItems('cap_alle_funktionen').filter((i) => i.kind === 'function').map((i) => i.name).sort();
  assert.deepEqual(fns, ['alle_funktionen_abruf', 'alle_funktionen_ip']);
});

test('Create: aufgeloeste Funktionsnamen funktionieren wie Manifest-Namen', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', createBody({
    title: 'Abruf Zwei',
    functions: ['abruf_zwei_abruf'],
  }));
  assert.equal(created.status, 200, created.text);
  const fns = listPackageItems('cap_abruf_zwei').filter((i) => i.kind === 'function').map((i) => i.name);
  assert.deepEqual(fns, ['abruf_zwei_abruf']);
});

test('Create: leere/unbekannte functions -> Fehler, nichts geschrieben', async () => {
  installTemplate();
  for (const fn of ([[], ['unbekannt'], 'x'] as unknown[])) {
    const preview = await call('POST', '/admin/api/capabilities/preview', createBody({ functions: fn }));
    assert.equal(preview.status, 200);
    assert.equal(preview.json.ok, false, JSON.stringify(fn));
    const created = await call('POST', '/admin/api/capabilities', createBody({ functions: fn }));
    assert.equal(created.status, 400, JSON.stringify(fn));
  }
  assert.equal(getInstalledPackage('cap_abruf_test'), undefined);
  assert.equal((getDb().prepare('SELECT count(*) c FROM tpl_functions').get() as { c: number }).c, 0);
});

test('Create: command-Parameter-Funktion nicht abwaehlbar, andere schon', async () => {
  installTemplate(COMMAND_TEMPLATE);
  const denied = await call('POST', '/admin/api/capabilities', {
    templateId: COMMAND_TEMPLATE.id,
    title: 'Nur Hilfe',
    params: { command: 'uptime', description: 'Test' },
    functions: ['${cap}_help'],
  });
  assert.equal(denied.status, 400);
  assert.match(String(denied.json.error), /kann nicht abgewaehlt werden/);
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: COMMAND_TEMPLATE.id,
    title: 'Nur Befehl',
    params: { command: 'uptime', description: 'Test' },
    functions: ['${cap}_run'],
    dangerousAck: true,
  });
  assert.equal(created.status, 200, created.text);
  const fns = listPackageItems('cap_nur_befehl').filter((i) => i.kind === 'function').map((i) => i.name);
  assert.deepEqual(fns, ['nur_befehl_run']);
});

test('PATCH holt abgewaehlte Funktionen nicht zurueck (ohne Ack, nur Titel)', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', createBody({ functions: ['${cap}_abruf'] }));
  assert.equal(created.status, 200, created.text);
  const patched = await call('PATCH', '/admin/api/capabilities/cap_abruf_test', { title: 'Abruf Test Neu' });
  assert.equal(patched.status, 200, patched.text);
  const fns = listPackageItems('cap_abruf_test').filter((i) => i.kind === 'function').map((i) => i.name);
  assert.deepEqual(fns, ['abruf_test_abruf']);
  const conns = listPackageItems('cap_abruf_test').filter((i) => i.kind === 'httpConnection').map((i) => i.name);
  assert.deepEqual(conns, ['abruf_test_url']);
  // Explizites functions mit Vorlagen-Funktion ausserhalb des Snapshots -> 400,
  // Vorlagen-Funktionen werden nicht nachgeruestet.
  const again = await call('PATCH', '/admin/api/capabilities/cap_abruf_test', { functions: ['${cap}_abruf', '${cap}_ip'] });
  assert.equal(again.status, 400, again.text);
  assert.match(String(again.json.error), /unbekannt/);
  const fns2 = listPackageItems('cap_abruf_test').filter((i) => i.kind === 'function').map((i) => i.name);
  assert.deepEqual(fns2, ['abruf_test_abruf']);
});

test('Oeffentliche URL ohne Haken: angelegt, kein Ack, allow_private=0', async () => {
  installTemplate();
  const preview = await call('POST', '/admin/api/capabilities/preview', createBody({
    params: { url: 'https://example.com/api/' },
    functions: ['${cap}_abruf'],
  }));
  assert.equal(preview.json.ok, true, preview.text);
  assert.equal(preview.json.dangerous, false);
  assert.deepEqual(preview.json.connections, [
    { name: 'abruf_test_url', baseUrl: 'https://example.com/api', allowPrivate: false },
  ]);
  const created = await call('POST', '/admin/api/capabilities', createBody({
    params: { url: 'https://example.com/api/' },
    functions: ['${cap}_abruf'],
  }));
  assert.equal(created.status, 200, created.text);
  const conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('abruf_test_url') as {
    base_url: string;
    allow_private: number;
  };
  assert.equal(conn.base_url, 'https://example.com/api');
  assert.equal(conn.allow_private, 0);
});

test('Private URL/.local ohne Haken: Fehler, nichts geschrieben', async () => {
  installTemplate();
  for (const url of ['http://192.168.1.10/x', 'http://printer.local/api']) {
    const preview = await call('POST', '/admin/api/capabilities/preview', createBody({
      params: { url },
      functions: ['${cap}_abruf'],
    }));
    assert.equal(preview.json.ok, false, url);
    assert.match((preview.json.errors as string[]).join('; '), /LAN-Freigabe|allowPrivate/);
    const created = await call('POST', '/admin/api/capabilities', createBody({
      params: { url },
      functions: ['${cap}_abruf'],
    }));
    assert.equal(created.status, 400, url);
  }
  assert.equal(getInstalledPackage('cap_abruf_test'), undefined);
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
});

test('Private URL mit Haken ohne Ack: dangerous_ack, nichts geschrieben', async () => {
  installTemplate();
  const body = createBody({
    params: { url: 'http://192.168.1.10/x' },
    functions: ['${cap}_abruf'],
    allowPrivate: ['url'],
  });
  const preview = await call('POST', '/admin/api/capabilities/preview', body);
  assert.equal(preview.json.ok, true, preview.text);
  assert.equal(preview.json.dangerous, true);
  assert.ok((preview.json.dangerousItems as string[]).some((i) => i.includes('http://192.168.1.10/x')));
  assert.deepEqual(preview.json.connections, [
    { name: 'abruf_test_url', baseUrl: 'http://192.168.1.10/x', allowPrivate: true },
  ]);
  const denied = await call('POST', '/admin/api/capabilities', body);
  assert.equal(denied.status, 400, denied.text);
  assert.equal(denied.json.code, 'dangerous_ack');
  assert.equal(denied.json.dangerous, true);
  assert.ok(!/Shell-Befehl/.test(String(denied.json.error)));
  assert.deepEqual(denied.json.connections, [
    { name: 'abruf_test_url', baseUrl: 'http://192.168.1.10/x', allowPrivate: true },
  ]);
  assert.equal(getInstalledPackage('cap_abruf_test'), undefined);
  assert.equal((getDb().prepare('SELECT count(*) c FROM package_items').get() as { c: number }).c, 0);
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
});

test('Private URL mit Haken + Ack: allow_private=1 und config allowPrivate', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', createBody({
    params: { url: 'http://192.168.1.10/x' },
    functions: ['${cap}_abruf'],
    allowPrivate: ['url'],
    dangerousAck: true,
  }));
  assert.equal(created.status, 200, created.text);
  const conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('abruf_test_url') as {
    base_url: string;
    allow_private: number;
  };
  assert.equal(conn.base_url, 'http://192.168.1.10/x');
  assert.equal(conn.allow_private, 1);
  const cfg = await call('GET', '/admin/api/packages/cap_abruf_test/config');
  assert.deepEqual(cfg.json.allowPrivate, ['url']);
  const snap = JSON.parse(getInstalledPackage('cap_abruf_test')!.manifest ?? '{}') as {
    httpConnections: { name: string; allowPrivate?: boolean }[];
  };
  assert.equal(snap.httpConnections.find((c) => c.name === '${cap}_url')?.allowPrivate, true);
});

test('Sensible Ziele werden auch mit Haken abgelehnt', async () => {
  installTemplate();
  const sensitive = [
    'http://127.0.0.1/x',
    'http://127.1/x',
    'http://localhost/x',
    'http://localhost./x',
    'http://169.254.169.254/latest',
    'http://[::1]/x',
    'http://[::ffff:127.0.0.1]/x',
    'http://0.0.0.0/x',
  ];
  for (const url of sensitive) {
    const body = createBody({
      title: 'Sensibel',
      params: { url },
      functions: ['${cap}_abruf'],
      allowPrivate: ['url'],
      dangerousAck: true,
    });
    const preview = await call('POST', '/admin/api/capabilities/preview', body);
    assert.equal(preview.json.ok, false, url);
    assert.match((preview.json.errors as string[]).join('; '), /Loopback|Metadaten/, url);
    const created = await call('POST', '/admin/api/capabilities', body);
    assert.equal(created.status, 400, url);
  }
  assert.equal(getInstalledPackage('cap_sensibel'), undefined);
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
});

test('Ungueltige URL-Werte werden abgelehnt und nie gespeichert', async () => {
  installTemplate();
  const bad = [
    'ftp://example.com/x',
    'https://user:pass@example.com/x',
    'https://example.com/?x=1',
    'https://example.com/#frag',
    "https://example.com/a'b",
    'https://example.com/a b',
    'https://example.com/${x}',
  ];
  for (const url of bad) {
    const preview = await call('POST', '/admin/api/capabilities/preview', createBody({
      title: 'Kaputt',
      params: { url },
      functions: ['${cap}_abruf'],
    }));
    assert.equal(preview.json.ok, false, url);
    const created = await call('POST', '/admin/api/capabilities', createBody({
      title: 'Kaputt',
      params: { url },
      functions: ['${cap}_abruf'],
    }));
    assert.equal(created.status, 400, url);
  }
  assert.equal(getInstalledPackage('cap_kaputt'), undefined);
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
});

test('PATCH: privat A -> privat B verlangt neuen Ack und zeigt urlChanges', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', createBody({
    title: 'Netz',
    params: { url: 'http://192.168.1.10/x' },
    functions: ['${cap}_abruf'],
    allowPrivate: ['url'],
    dangerousAck: true,
  }));
  assert.equal(created.status, 200, created.text);
  const base = '/admin/api/capabilities/cap_netz';
  const denied = await call('PATCH', base, { params: { url: 'http://192.168.1.11/x' } });
  assert.equal(denied.status, 400, denied.text);
  assert.equal(denied.json.code, 'dangerous_ack');
  assert.ok(!/Shell-Befehl/.test(String(denied.json.error)));
  assert.deepEqual(denied.json.urlChanges, [
    { name: 'netz_url', from: 'http://192.168.1.10/x', to: 'http://192.168.1.11/x' },
  ]);
  assert.deepEqual(denied.json.connections, [
    { name: 'netz_url', baseUrl: 'http://192.168.1.11/x', allowPrivate: true },
  ]);
  // Negativfall: nichts geschrieben.
  let conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('netz_url') as {
    base_url: string;
    allow_private: number;
  };
  assert.equal(conn.base_url, 'http://192.168.1.10/x');
  assert.equal(conn.allow_private, 1);

  const ok = await call('PATCH', base, {
    params: { url: 'http://192.168.1.11/x' },
    dangerousAck: true,
  });
  assert.equal(ok.status, 200, ok.text);
  conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('netz_url') as {
    base_url: string;
    allow_private: number;
  };
  assert.equal(conn.base_url, 'http://192.168.1.11/x');
  assert.equal(conn.allow_private, 1, 'fehlende allowPrivate-Liste erhaelt Stand');
});

test('PATCH: oeffentlich -> oeffentlich kein Ack; allowPrivate ersetzt Stand', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', createBody({
    title: 'Oeffentlich',
    params: { url: 'https://example.com/a' },
    functions: ['${cap}_abruf'],
  }));
  assert.equal(created.status, 200, created.text);
  const base = '/admin/api/capabilities/cap_oeffentlich';
  const patched = await call('PATCH', base, { params: { url: 'https://example.com/b' } });
  assert.equal(patched.status, 200, patched.text);
  let conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('oeffentlich_url') as {
    base_url: string;
    allow_private: number;
  };
  assert.equal(conn.base_url, 'https://example.com/b');
  assert.equal(conn.allow_private, 0);

  // allowPrivate explizit: unbekannter Key -> 400, nichts geschrieben.
  const unknown = await call('PATCH', base, { allowPrivate: ['fehlt'] });
  assert.equal(unknown.status, 400);
  const notArray = await call('PATCH', base, { allowPrivate: 'url' });
  assert.equal(notArray.status, 400);
  assert.deepEqual(JSON.parse(getInstalledPackage('cap_oeffentlich')!.params ?? '{}').url, 'https://example.com/b');

  // Oeffentliche URL mit Haken: Ack-Pflicht; mit [] wird Stand zurueckgesetzt.
  const lanDenied = await call('PATCH', base, { allowPrivate: ['url'] });
  assert.equal(lanDenied.status, 400, lanDenied.text);
  assert.equal(lanDenied.json.code, 'dangerous_ack');
  conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('oeffentlich_url') as { base_url: string; allow_private: number };
  assert.equal(conn.allow_private, 0, 'Negativfall schreibt nichts');
  const lanOk = await call('PATCH', base, { allowPrivate: ['url'], dangerousAck: true });
  assert.equal(lanOk.status, 200, lanOk.text);
  conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('oeffentlich_url') as { base_url: string; allow_private: number };
  assert.equal(conn.allow_private, 1);
  const cleared = await call('PATCH', base, { allowPrivate: [] });
  assert.equal(cleared.status, 200, cleared.text);
  conn = getDb().prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?').get('oeffentlich_url') as { base_url: string; allow_private: number };
  assert.equal(conn.allow_private, 0);
});

test('installPackage: private Verbindung ohne allowPrivate fail-closed (nichts geschrieben)', () => {
  const m: PackageManifest = {
    id: 'cap_priv_fail',
    version: '1.0.0',
    name: 'Privat',
    summary: 'S',
    description: 'D',
    params: [{ key: 'url', label: 'URL', type: 'url', scope: 'capability', default: 'http://192.168.1.50/x' }],
    httpConnections: [{ name: 'priv_conn', baseUrl: 'http://192.168.1.50/x' }],
  };
  assert.throws(
    () =>
      installPackage(m, {
        source: 'import',
        capability: {
          templateId: 'tpl',
          title: 'Privat',
          rules: {
            write: false,
            confirm: true,
            ssml: false,
            askWhenUnsure: true,
            index: false,
            internet: true,
            shell: false,
            modes: ['llm'],
            followUp: 'inherit',
            followUpKeywords: [],
          },
          snapshot: m,
        },
      }),
    /privates Ziel braucht allowPrivate/
  );
  assert.equal(getInstalledPackage('cap_priv_fail'), undefined);
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
});

test('Vorlagen-Install mit url-Param fragt und speichert nichts', async () => {
  const res = await call('POST', `/admin/api/packages/${URL_TEMPLATE.id}/install`, {
    manifest: URL_TEMPLATE,
  });
  assert.equal(res.status, 200, res.text);
  const row = getInstalledPackage(URL_TEMPLATE.id)!;
  assert.equal(row.kind, 'template');
  assert.deepEqual(JSON.parse(row.params ?? '{}'), {});
  assert.equal(listPackageItems(URL_TEMPLATE.id).length, 0);
  const cfg = await call('GET', `/admin/api/packages/${URL_TEMPLATE.id}/config`);
  assert.equal(cfg.status, 200);
  const values = cfg.json.values as Record<string, string>;
  assert.equal(values.url, undefined);
  assert.equal(values.ip_url, undefined);
  assert.equal((cfg.json.examples as unknown[]).length, 1);
});