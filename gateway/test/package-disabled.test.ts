// Deaktivieren von Paketen: Schema-Migration, zentraler Item-Filter in der
// DB-Schicht (Entscheidungstabelle Artefakt x Besitzer), Laufzeitpfade
// (Agent, Router, Bestaetigung, Template, Index, Inventar/Hilfe), Toggle-API
// inkl. Cache-Invalidierung, Update-Verhalten und Backup-Rundlauf.
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { request, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import Database from 'better-sqlite3';
import type { McpContext } from '../src/mcp/registry.js';
import type { McpTransport } from '../src/mcp/client.js';

process.env.ADMIN_TOKEN = 'pkg-disabled-admin';
process.env.API_TOKEN = 'pkg-disabled-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'pkg-disabled-key';
process.env.LLM_MODEL = 'pkg-disabled-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb, LATEST_SCHEMA_VERSION, MIGRATIONS } = await import(
  '../src/db/schema.js'
);
const { runMigrations } = await import('../src/db/migrations/runner.js');
const {
  setSetting,
  deleteSetting,
  listInstalledPackages,
  getInstalledPackage,
  setPackageEnabled,
  installPackage,
  listMcpServers,
  listFunctions,
  getFunctionByName,
  listActions,
  listHttpConnections,
  getHttpConnectionByName,
  createMcpServer,
  isItemPackageActive,
} = await import('../src/db.js');
const { packagesRoutes } = await import('../src/routes/packages.js');
const { processQuery } = await import('../src/core/engine.js');
const { buildTools } = await import('../src/core/tools.js');
const { buildInventoryPrompt } = await import('../src/core/inventory.js');
const { renderHelpFallback, capabilityCatalog } = await import('../src/core/help.js');
const { renderFunction, renderActionTemplate } = await import('../src/core/template.js');
const { runConnectionRequest } = await import('../src/core/httpConnections.js');
const {
  listIndexKeys,
  getIndexSnapshot,
  invalidateIndex,
  indexInvalidationsForTests,
} = await import('../src/core/entityIndex.js');
const { findIndexEntries } = await import('../src/core/indexTools.js');
const { invalidateMcpCache, getMcpContext } = await import('../src/mcp/registry.js');
const { setPendingConfirm, resetSessionsForTests } = await import('../src/core/session.js');
const { resetHttpCacheForTests } = await import('../src/core/httpCache.js');

// ---- Test-Isolation und Stubs ----

const DB_PATH = tmpDb('package-disabled');
closeDb();
initDb(DB_PATH);

const originalFetch = globalThis.fetch;
let fetchLog: string[] = [];
let llmCalls = 0;
let llmScript: unknown[] = [];
let mcpToolCalls = 0;
let mcpInitCalls = 0;
let httpCalls = 0;

function jsonResponse(obj: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => JSON.stringify(obj),
    json: async () => obj,
  } as unknown as Response;
}

function content(txt: string): unknown {
  return { choices: [{ message: { role: 'assistant', content: txt } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
}

function installFetchStub(): void {
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    fetchLog.push(u);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const method = String(body.method ?? init?.method ?? 'GET');
    if (u.includes('chat/completions')) {
      llmCalls++;
      return jsonResponse(llmScript.shift() ?? content('Agent antwort'));
    }
    if (u.includes('mcp.example')) {
      if (method === 'initialize') {
        mcpInitCalls++;
        return {
          ok: true,
          status: 200,
          headers: { get: (n: string) => (n.toLowerCase() === 'mcp-session-id' ? 's' : null) },
          text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }),
          json: async () => ({ jsonrpc: '2.0', id: 1, result: {} }),
        } as unknown as Response;
      }
      if (method === 'notifications/initialized') {
        return {
          ok: true,
          status: 202,
          headers: { get: () => null },
          text: async () => '',
          json: async () => ({}),
        } as unknown as Response;
      }
      if (method === 'tools/list') {
        return jsonResponse({ jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'mcp_tool' }, { name: 'idx_tool' }, { name: 'tool_x' }] } });
      }
      if (method === 'tools/call') {
        mcpToolCalls++;
        return jsonResponse({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'm1|Raum|on||Lampe|' }] },
        });
      }
      return jsonResponse({ jsonrpc: '2.0', id: 1, result: {} });
    }
    httpCalls++;
    return jsonResponse({ ok: true });
  }) as typeof fetch;
}

function resetStubs(): void {
  fetchLog = [];
  llmCalls = 0;
  llmScript = [];
  mcpToolCalls = 0;
  mcpInitCalls = 0;
  httpCalls = 0;
  installFetchStub();
}

const db = () => getDb();

function addPackage(id: string, enabled: 0 | 1 = 1): void {
  db().prepare('INSERT OR REPLACE INTO packages (id, version, source, enabled) VALUES (?, ?, ?, ?)').run(id, '1.0.0', 'import', enabled);
}

function addItem(packageId: string, kind: string, name: string): void {
  db()
    .prepare('INSERT OR REPLACE INTO package_items (package_id, kind, name, row_id, content_hash) VALUES (?, ?, ?, NULL, ?)')
    .run(packageId, kind, name, `h-${kind}-${name}`);
}

function addServer(name: string, enabled = 1, url = 'https://mcp.example.org/rpc'): void {
  db()
    .prepare("INSERT INTO mcp_servers (name, url, auth_token, transport, side_effect, enabled) VALUES (?, ?, NULL, 'http', 'read', ?)")
    .run(name, url, enabled);
}

function addFunction(name: string, template: string, enabled = 1): number {
  const info = db()
    .prepare(
      `INSERT INTO tpl_functions (name, description, template, parameters, budget, inventory_prompt, side_effect, enabled)
       VALUES (?, ?, ?, '{"type":"object","properties":{}}', 1, ?, 'read', ?)`
    )
    .run(name, `Beschreibung ${name}`, template, `Inventar ${name}`, enabled);
  return Number(info.lastInsertRowid);
}

function addAction(
  name: string,
  trigger: string,
  functionRef: string,
  opts: { confirm?: number; enabled?: number } = {}
): number {
  const info = db()
    .prepare(
      `INSERT INTO actions (name, mode, trigger_phrases, fuzzy_threshold, system_prompt, function_ref, function_args, tools, enabled, side_effect, confirm)
       VALUES (?, 'deterministic', ?, 0.85, NULL, ?, '{}', '[]', ?, 'write', ?)`
    )
    .run(name, JSON.stringify([trigger]), functionRef, opts.enabled ?? 1, opts.confirm ?? 0);
  return Number(info.lastInsertRowid);
}

function addConnection(name: string, enabled = 1): void {
  db()
    .prepare(
      `INSERT INTO http_connections (name, base_url, headers, allow_private, timeout_ms, description, enabled)
       VALUES (?, 'https://api.example.org', NULL, 0, NULL, NULL, ?)`
    )
    .run(name, enabled);
}

function fakeMcp(): { ctx: McpContext; calls: () => number } {
  let calls = 0;
  const client: McpTransport = {
    init: async () => {},
    listTools: async () => [{ name: 'tool_x' }],
    callTool: async () => {
      calls++;
      return { content: [{ type: 'text', text: 'gerufen' }] };
    },
  };
  return {
    ctx: { servers: [{ id: 1, name: 'fake', sideEffect: 'write', client, tools: [{ name: 'tool_x' }] }] },
    calls: () => calls,
  };
}

before(() => {
  resetStubs();
});

beforeEach(() => {
  resetStubs();
  resetSessionsForTests();
  resetHttpCacheForTests();
  invalidateMcpCache();
  invalidateIndex();
  db().exec(`
    DELETE FROM package_items;
    DELETE FROM packages;
    DELETE FROM mcp_servers;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM http_connections;
    DELETE FROM logs;
  `);
  const keysToClear = db()
    .prepare("SELECT key FROM settings WHERE key LIKE 'entity_index%' OR key IN ('agent_tools','session_followup','session_keywords')")
    .all() as { key: string }[];
  for (const row of keysToClear) deleteSetting(row.key);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

// ---- Migration ----

test('Migration 12: Bestands-DB (Schema 11) bekommt packages.enabled=1, neue Pakete sind aktiv', () => {
  const raw = new Database(':memory:');
  raw.exec(`
    CREATE TABLE packages (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'registry',
      registry_url TEXT,
      params TEXT,
      manifest_hash TEXT,
      installed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  raw.prepare("INSERT INTO packages (id, version) VALUES ('alt', '1.0.0')").run();
  raw.pragma('user_version = 11');
  const reached = runMigrations(raw, MIGRATIONS);
  assert.equal(LATEST_SCHEMA_VERSION, 12);
  assert.equal(reached, 12, 'Schema 11 -> 12');
  const alt = raw.prepare("SELECT enabled FROM packages WHERE id = 'alt'").get() as { enabled: number };
  assert.equal(alt.enabled, 1, 'Altdaten bleiben aktiv');
  raw.prepare("INSERT INTO packages (id, version) VALUES ('neu', '1.0.0')").run();
  const neu = raw.prepare("SELECT enabled FROM packages WHERE id = 'neu'").get() as { enabled: number };
  assert.equal(neu.enabled, 1, 'Default bei Neuanlage aktiv');
  raw.close();
});

// ---- Entscheidungstabelle Artefakt x Besitzer ----

test('MB: Server - deaktiviert/geteilt/aktiv/manuell/Item-Flag', () => {
  addPackage('off', 0);
  addPackage('on', 1);
  addServer('srv_off');
  addServer('srv_shared');
  addServer('srv_on');
  addServer('srv_manual');
  addServer('srv_flag_off', 0);
  addItem('off', 'server', 'srv_off');
  addItem('off', 'server', 'srv_shared');
  addItem('on', 'server', 'srv_shared');
  addItem('on', 'server', 'srv_on');
  addItem('on', 'server', 'srv_flag_off');
  const enabled = listMcpServers(true).map((s) => s.name);
  assert.ok(!enabled.includes('srv_off'), 'nur deaktiviertes Paket -> ausgeblendet');
  assert.ok(enabled.includes('srv_shared'), 'geteilt mit aktivem Paket -> aktiv');
  assert.ok(enabled.includes('srv_on'), 'aktives Paket -> aktiv');
  assert.ok(enabled.includes('srv_manual'), 'manuell (keine Provenienz) -> aktiv');
  assert.ok(!enabled.includes('srv_flag_off'), 'Item-eigenes enabled=0 bleibt ausgeblendet');
  assert.equal(listMcpServers(false).length, 5, 'Admin-Liste zeigt alles');
  assert.equal(isItemPackageActive('server', 'srv_off'), false);
  assert.equal(isItemPackageActive('server', 'srv_shared'), true);
  assert.equal(isItemPackageActive('server', 'srv_manual'), true);
});

test('MB: Funktion - Listen und Namensaufloesung; renderFunction sperrt', async () => {
  addPackage('off', 0);
  addPackage('on', 1);
  addFunction('fn_off', '{{ mcp.call("tool_x", {}) }}');
  addFunction('fn_shared', 'Shared');
  addFunction('fn_on', 'On');
  addFunction('fn_manual', 'Manual');
  addFunction('fn_flag_off', 'Flag', 0);
  addItem('off', 'function', 'fn_off');
  addItem('off', 'function', 'fn_shared');
  addItem('on', 'function', 'fn_shared');
  addItem('on', 'function', 'fn_on');
  addItem('on', 'function', 'fn_flag_off');
  const enabled = listFunctions(true).map((f) => f.name);
  assert.ok(!enabled.includes('fn_off'));
  assert.ok(enabled.includes('fn_shared'));
  assert.ok(enabled.includes('fn_on'));
  assert.ok(enabled.includes('fn_manual'));
  assert.ok(!enabled.includes('fn_flag_off'));
  assert.equal(listFunctions(false).length, 5);
  assert.equal(getFunctionByName('fn_off'), undefined);
  assert.equal(getFunctionByName('fn_shared')?.name, 'fn_shared');
  assert.equal(getFunctionByName('fn_manual')?.name, 'fn_manual');
  assert.equal(getFunctionByName('fn_flag_off'), undefined);
  const fake = fakeMcp();
  await assert.rejects(() => renderFunction('fn_off', fake.ctx, []), /nicht gefunden oder inaktiv/);
  assert.equal(fake.calls(), 0, 'kein MCP-Call fuer gesperrte Funktion');
});

test('MB: Aktion - Listen; Router nutzt nur aktive', () => {
  addPackage('off', 0);
  addPackage('on', 1);
  addFunction('act_fn', 'OK');
  addAction('act_off', 't1', 'act_fn');
  addAction('act_shared', 't2', 'act_fn');
  addAction('act_on', 't3', 'act_fn');
  addAction('act_manual', 't4', 'act_fn');
  addAction('act_flag_off', 't5', 'act_fn', { enabled: 0 });
  addItem('off', 'action', 'act_off');
  addItem('off', 'action', 'act_shared');
  addItem('on', 'action', 'act_shared');
  addItem('on', 'action', 'act_on');
  addItem('on', 'action', 'act_flag_off');
  const enabled = listActions(true).map((a) => a.name);
  assert.ok(!enabled.includes('act_off'));
  assert.ok(enabled.includes('act_shared'));
  assert.ok(enabled.includes('act_on'));
  assert.ok(enabled.includes('act_manual'));
  assert.ok(!enabled.includes('act_flag_off'));
  assert.equal(listActions(false).length, 5);
});

test('MB: HTTP-Verbindung - Listen, Aufloesung und Request-Pfad ohne Call', async () => {
  addPackage('off', 0);
  addPackage('on', 1);
  addConnection('conn_off');
  addConnection('conn_shared');
  addConnection('conn_on');
  addConnection('conn_manual');
  addConnection('conn_flag_off', 0);
  addItem('off', 'httpConnection', 'conn_off');
  addItem('off', 'httpConnection', 'conn_shared');
  addItem('on', 'httpConnection', 'conn_shared');
  addItem('on', 'httpConnection', 'conn_on');
  addItem('on', 'httpConnection', 'conn_flag_off');
  const enabled = listHttpConnections(true).map((c) => c.name);
  assert.ok(!enabled.includes('conn_off'));
  assert.ok(enabled.includes('conn_shared'));
  assert.ok(enabled.includes('conn_on'));
  assert.ok(enabled.includes('conn_manual'));
  assert.ok(!enabled.includes('conn_flag_off'));
  assert.equal(listHttpConnections(false).length, 5);
  assert.equal(getHttpConnectionByName('conn_off'), undefined);
  assert.equal(getHttpConnectionByName('conn_shared')?.name, 'conn_shared');
  assert.equal(getHttpConnectionByName('conn_manual')?.name, 'conn_manual');
  const trace: import('../src/types.js').TraceEvent[] = [];
  const out = await runConnectionRequest('conn_off', '/x', {}, trace);
  assert.equal(out, null);
  assert.equal(httpCalls, 0, 'kein HTTP-Call fuer gesperrte Verbindung');
  assert.ok(trace.some((t) => t.step === 'template.http.connection.error'));
});

test('MB: Index - Standard + benannt, geteilt/manuell/aktiv, Snapshot ohne MCP-Call', async () => {
  addPackage('off', 0);
  addPackage('on', 1);
  addServer('idx_srv');
  addItem('on', 'server', 'idx_srv');
  setSetting('entity_index', JSON.stringify({ tool: 'idx_tool', args: {} }));
  setSetting('entity_index_shared', JSON.stringify({ tool: 'idx_tool', args: {} }));
  setSetting('entity_index_on', JSON.stringify({ tool: 'idx_tool', args: {} }));
  setSetting('entity_index_manual', JSON.stringify({ tool: 'idx_tool', args: {} }));
  addItem('off', 'index', 'entity_index');
  addItem('off', 'index', 'entity_index_shared');
  addItem('on', 'index', 'entity_index_shared');
  addItem('on', 'index', 'entity_index_on');
  const keys = listIndexKeys();
  assert.ok(!keys.includes(''), 'Standard-Index nur deaktiviertes Paket -> ausgeblendet');
  assert.ok(keys.includes('shared'), 'geteilter Index bleibt aktiv');
  assert.ok(keys.includes('on'));
  assert.ok(keys.includes('manual'));
  // Deaktivierter Standard-Index: kein Tool-Call trotz aktivem Server.
  const blocked = await getIndexSnapshot('');
  assert.deepEqual(blocked, []);
  assert.equal(mcpToolCalls, 0, 'kein MCP-Call fuer gesperrten Index');
  assert.equal(await findIndexEntries('lampe', ''), 'Index nicht verfuegbar');
  assert.equal(mcpToolCalls, 0);
  // Geteilter Index (off + on) bleibt nutzbar.
  const entries = await getIndexSnapshot('shared');
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.id, 'm1');
  assert.equal(mcpToolCalls, 1);
});

// ---- Laufzeitpfade ----

test('Pfad Agent-Tool-Loop/Inventar/Hilfe: deaktiviertes Paket taucht nicht auf, kein MCP-Init', async () => {
  addPackage('off', 0);
  addServer('Agent MCP');
  addFunction('agent_fn', '{{ mcp.call("tool_x", {}) }}');
  addItem('off', 'server', 'Agent MCP');
  addItem('off', 'function', 'agent_fn');
  const mcp = await getMcpContext();
  assert.equal(mcp.servers.length, 0);
  assert.equal(mcpInitCalls, 0, 'kein MCP-Init fuer deaktivierten Server');
  const tools = buildTools(mcp, null);
  assert.ok(!tools.specs.some((s) => s.function.name === 'fn_agent_fn'));
  assert.ok(!tools.specs.some((s) => s.function.name === 'mcp_tool'));
  const inventory = buildInventoryPrompt(null);
  assert.ok(!inventory.includes('agent_fn'));
  assert.ok(!inventory.includes('Agent MCP'));
  assert.deepEqual(capabilityCatalog(), { tools: [], systems: [] });
  const help = renderHelpFallback();
  assert.ok(!help.includes('agent_fn'));
  assert.ok(!help.includes('Agent MCP'));
});

test('Pfad Router/Trigger: deaktivierte Aktion nicht geroutet; manuell ref. Funktion gesperrt', async () => {
  addPackage('off', 0);
  addFunction('off_fn', 'OFF_AUSGEFUEHRT');
  addFunction('manual_fn', 'MANUAL_AUSGEFUEHRT');
  addItem('off', 'function', 'off_fn');
  addAction('off_act', 'deaktivierter trigger', 'manual_fn');
  addItem('off', 'action', 'off_act');
  setSetting('agent_tools', 'keine');
  const r1 = await processQuery({ text: 'deaktivierter trigger', sessionId: 'pkg-off-router' });
  assert.equal(r1.route, 'agent', 'deaktivierter Vorgang wird nicht geroutet');
  assert.ok(!r1.trace.some((t) => t.step === 'route.action'));
  assert.ok(r1.trace.some((t) => t.step === 'route.agent'));
  assert.equal(mcpToolCalls, 0);
  // Manueller Vorgang referenziert eine Funktion eines deaktivierten Pakets.
  addAction('manual_act', 'manueller trigger', 'off_fn');
  const r2 = await processQuery({ text: 'manueller trigger', sessionId: 'pkg-off-manual' });
  assert.ok(r2.trace.some((t) => t.step === 'route.action'));
  assert.ok(r2.trace.some((t) => t.step === 'action.error'), 'gesperrte Funktion fuehrt zum Fehler');
  assert.doesNotMatch(r2.response.speech, /OFF_AUSGEFUEHRT/);
  assert.equal(llmCalls, 1, 'nur der Agent-Pfad ruft das LLM');
  assert.equal(mcpToolCalls, 0);
});

test('Pfad offene Bestaetigung: deaktiviertes Paket und enabled=0 loesen nicht aus', async () => {
  addPackage('off', 0);
  addFunction('confirm_fn', 'BESTAETIGT_AUSGEFUEHRT');
  const pkgAction = addAction('confirm_pkg_off', 'confirm pkg trigger', 'confirm_fn', { confirm: 1 });
  addItem('off', 'action', 'confirm_pkg_off');
  const flagAction = addAction('confirm_flag_off', 'confirm flag trigger', 'confirm_fn', { confirm: 1, enabled: 0 });
  setPendingConfirm('sess-confirm-pkg', pkgAction, 'confirm pkg trigger');
  const r1 = await processQuery({ text: 'ja', sessionId: 'sess-confirm-pkg' });
  assert.ok(r1.trace.some((t) => t.step === 'action.confirm_missing'));
  assert.ok(!r1.trace.some((t) => t.step === 'action.confirmed'));
  assert.doesNotMatch(r1.response.speech, /BESTAETIGT_AUSGEFUEHRT/);
  assert.match(r1.response.speech, /existiert nicht mehr/);
  setPendingConfirm('sess-confirm-flag', flagAction, 'confirm flag trigger');
  const r2 = await processQuery({ text: 'ja', sessionId: 'sess-confirm-flag' });
  assert.ok(r2.trace.some((t) => t.step === 'action.confirm_missing'));
  assert.ok(!r2.trace.some((t) => t.step === 'action.confirmed'));
  assert.doesNotMatch(r2.response.speech, /BESTAETIGT_AUSGEFUEHRT/);
  assert.equal(llmCalls, 0);
  assert.equal(mcpToolCalls, 0);
});

test('Pfad Template fn/mcp.call/http.request: gesperrte Ziele ohne Provider-/MCP-Call', async () => {
  addPackage('off', 0);
  addServer('Off MCP');
  addFunction('off_fn', 'OFF');
  addConnection('off_conn');
  addItem('off', 'server', 'Off MCP');
  addItem('off', 'function', 'off_fn');
  addItem('off', 'httpConnection', 'off_conn');
  // fn() auf deaktivierte Funktion -> null + fn.error
  addFunction('outer_fn', "{{ fn('off_fn') }}");
  const trace1: import('../src/types.js').TraceEvent[] = [];
  const fake1 = fakeMcp();
  const out1 = await renderFunction('outer_fn', fake1.ctx, trace1);
  assert.equal(out1.speech, '');
  assert.ok(trace1.some((t) => t.step === 'fn.error'));
  assert.equal(fake1.calls(), 0);
  // mcp.call auf Tool eines deaktivierten Servers -> Fehler, kein Init/Call
  addFunction('call_disabled_mcp', "{{ mcp.call('mcp_tool', {}) }}");
  const mcp = await getMcpContext();
  const trace2: import('../src/types.js').TraceEvent[] = [];
  const out2 = await renderFunction('call_disabled_mcp', mcp, trace2);
  assert.equal(out2.speech, '');
  assert.ok(trace2.some((t) => t.step === 'template.mcp.error'));
  assert.equal(mcpInitCalls, 0);
  assert.equal(mcpToolCalls, 0);
  // http.request auf Verbindung eines deaktivierten Pakets -> Fehler, kein HTTP-Call
  addFunction('http_disabled_fn', "{{ http.request('off_conn', '/x') | dump }}");
  const trace3: import('../src/types.js').TraceEvent[] = [];
  await renderActionTemplate("{{ http.request('off_conn', '/x') | dump }}", { servers: [] }, trace3);
  assert.ok(trace3.some((t) => t.step === 'template.http.connection.error'));
  assert.equal(httpCalls, 0);
  const trace4: import('../src/types.js').TraceEvent[] = [];
  const out4 = await renderFunction('http_disabled_fn', { servers: [] }, trace4);
  assert.equal(out4.speech, 'null');
  assert.ok(trace4.some((t) => t.step === 'template.http.connection.error'));
  assert.equal(httpCalls, 0);
  assert.equal(llmCalls, 0);
});

// ---- Update ----

test('Update laesst enabled stehen; neue Items eines deaktivierten Pakets sind inaktiv', () => {
  const manifest = {
    id: 'update-pkg',
    version: '1.0.0',
    name: 'Update Paket',
    summary: 'Kurz',
    description: 'Lang',
    servers: [{ name: 'Update MCP', transport: 'http' as const, url: 'https://api.example.org/mcp' }],
    functions: [{ name: 'upd_fn1', template: 'Eins', parameters: { type: 'object', properties: {} } }],
  };
  installPackage(manifest, { source: 'import' });
  setPackageEnabled('update-pkg', false);
  installPackage(
    {
      ...manifest,
      version: '1.1.0',
      functions: [
        ...manifest.functions,
        { name: 'upd_fn2', template: 'Zwei', parameters: { type: 'object', properties: {} } },
      ],
    },
    { source: 'import' }
  );
  assert.equal(getInstalledPackage('update-pkg')?.enabled, 0, 'Update erhaelt enabled=0');
  assert.deepEqual(listFunctions(true).filter((f) => f.name.startsWith('upd_fn')), []);
  assert.ok(!listMcpServers(true).some((s) => s.name === 'Update MCP'));
  const srvRow = db().prepare("SELECT enabled FROM mcp_servers WHERE name = 'Update MCP'").get() as { enabled: number };
  assert.equal(srvRow.enabled, 1, 'Item-Zeile enabled bleibt unangetastet');
  const fnRows = db().prepare("SELECT name, enabled FROM tpl_functions WHERE name LIKE 'upd_fn%' ORDER BY name").all() as {
    name: string;
    enabled: number;
  }[];
  assert.deepEqual(fnRows.map((r) => [r.name, r.enabled]), [['upd_fn1', 1], ['upd_fn2', 1]]);
  setPackageEnabled('update-pkg', true);
  const enabled = listFunctions(true).map((f) => f.name);
  assert.ok(enabled.includes('upd_fn1'));
  assert.ok(enabled.includes('upd_fn2'), 'neues Item nach Reaktivierung aktiv');
});

// ---- Toggle-API + Backup ----

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(packagesRoutes);
const httpServer = app.listen(0);
await new Promise<void>((resolve) => httpServer.once('listening', () => resolve()));
const PORT = (httpServer.address() as AddressInfo).port;
const AUTH = { authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

after(() => {
  httpServer.close();
  closeDb();
});

interface RouteRes {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  json: unknown;
}

function call(method: string, path: string, opts: { body?: unknown; auth?: boolean } = {}): Promise<RouteRes> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = {};
    if (data) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(data));
    }
    if (opts.auth !== false) Object.assign(headers, AUTH);
    const req = request({ host: '127.0.0.1', port: PORT, method, path, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => {
        let json: unknown = null;
        try {
          json = JSON.parse(body) as unknown;
        } catch {
          /* kein JSON */
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text: body, json });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('Toggle-API: Auth, Validierung, 404, Persistenz, Admin-Liste, Index-Invalidierung', async () => {
  addPackage('toggle-pkg', 1);
  db()
    .prepare('UPDATE packages SET manifest = ? WHERE id = ?')
    .run(JSON.stringify({ id: 'toggle-pkg', version: '1.0.0', name: 'Toggle', summary: 'S', description: 'D' }), 'toggle-pkg');
  const noAuth = await call('PATCH', '/admin/api/packages/toggle-pkg/enabled', { body: { enabled: false }, auth: false });
  assert.equal(noAuth.status, 401);
  const badType = await call('PATCH', '/admin/api/packages/toggle-pkg/enabled', { body: { enabled: 'nein' } });
  assert.equal(badType.status, 400);
  const missing = await call('PATCH', '/admin/api/packages/toggle-pkg/enabled', { body: {} });
  assert.equal(missing.status, 400);
  const unknown = await call('PATCH', '/admin/api/packages/unbekannt/enabled', { body: { enabled: false } });
  assert.equal(unknown.status, 404);
  const beforeInv = indexInvalidationsForTests();
  const off = await call('PATCH', '/admin/api/packages/toggle-pkg/enabled', { body: { enabled: false } });
  assert.equal(off.status, 200);
  assert.deepEqual(off.json, { id: 'toggle-pkg', enabled: false });
  assert.equal(getInstalledPackage('toggle-pkg')?.enabled, 0, 'persistiert');
  assert.equal(indexInvalidationsForTests(), beforeInv + 1, 'Index-Cache invalidiert');
  const list = await call('GET', '/admin/api/packages');
  const installed = (list.json as { installed: { id: string; enabled: boolean }[] }).installed;
  assert.equal(installed.find((p) => p.id === 'toggle-pkg')?.enabled, false);
  const cfg = await call('GET', '/admin/api/packages/toggle-pkg/config');
  assert.equal(cfg.status, 200);
  assert.equal((cfg.json as { enabled?: boolean }).enabled, false);
  const on = await call('PATCH', '/admin/api/packages/toggle-pkg/enabled', { body: { enabled: true } });
  assert.equal(on.status, 200);
  assert.equal(getInstalledPackage('toggle-pkg')?.enabled, 1);
  assert.equal(indexInvalidationsForTests(), beforeInv + 2);
});

test('Dependents-API: eigene Sperren, geteilte Items, Referenzen per function_ref und mcp.call', async () => {
  addPackage('dep-pkg', 1);
  addPackage('dep-other', 1);
  addFunction('dep_fn', 'Hallo');
  addItem('dep-pkg', 'function', 'dep_fn');
  addItem('dep-pkg', 'action', 'dep_action');
  addItem('dep-pkg', 'action', 'dep_action_mcp');
  addItem('dep-pkg', 'allowTools', 'ha_tool');
  addItem('dep-pkg', 'server', 'Dep Shared');
  addItem('dep-other', 'server', 'Dep Shared');
  db()
    .prepare("INSERT INTO actions (name, mode, trigger_phrases, function_ref, tools, enabled) VALUES ('dep_action','deterministic','[]','dep_fn','[]',1)")
    .run();
  db()
    .prepare("INSERT INTO actions (name, mode, trigger_phrases, template, tools, enabled) VALUES ('dep_action_mcp','llm','[]','{{ mcp.call(\"ha_tool\", {}) }}','[]',1)")
    .run();
  const unauth = await call('GET', '/admin/api/packages/dep-pkg/dependents', { auth: false });
  assert.equal(unauth.status, 401);
  const missing = await call('GET', '/admin/api/packages/unbekannt/dependents');
  assert.equal(missing.status, 404);
  const res = await call('GET', '/admin/api/packages/dep-pkg/dependents');
  assert.equal(res.status, 200);
  const info = res.json as {
    id: string;
    stops: { kind: string; name: string }[];
    shared: { kind: string; name: string; packages: string[] }[];
    dependents: { action: string; via: string; target: string }[];
  };
  assert.equal(info.id, 'dep-pkg');
  assert.ok(info.stops.some((s) => s.kind === 'function' && s.name === 'dep_fn'));
  assert.ok(info.stops.some((s) => s.kind === 'action' && s.name === 'dep_action'));
  assert.ok(!info.stops.some((s) => s.name === 'Dep Shared'), 'geteiltes Item ist keine Sperre');
  assert.ok(info.shared.some((s) => s.kind === 'server' && s.name === 'Dep Shared' && s.packages.includes('dep-other')));
  assert.ok(info.dependents.some((d) => d.action === 'dep_action' && d.via === 'function_ref' && d.target === 'dep_fn'));
  assert.ok(info.dependents.some((d) => d.action === 'dep_action_mcp' && d.via === 'mcp.call' && d.target === 'ha_tool'));
  // Geteiltes Item bleibt auch nach dem Deaktivieren aktiv.
  assert.equal((await call('PATCH', '/admin/api/packages/dep-pkg/enabled', { body: { enabled: false } })).status, 200);
  assert.equal(isItemPackageActive('server', 'Dep Shared'), true);
  assert.equal(isItemPackageActive('function', 'dep_fn'), false);
});

test('Toggle-API: MCP-Cache wird invalidiert (Reaktivierung initialisiert neu)', async () => {
  addPackage('mcp-cache-pkg', 1);
  createMcpServer({
    name: 'Cache MCP',
    url: 'https://mcp.example.org/rpc',
    auth_token: null,
    transport: 'http',
    command: null,
    args: null,
    env: null,
    inventory_prompt: null,
    side_effect: 'read',
    enabled: 1,
  });
  addItem('mcp-cache-pkg', 'server', 'Cache MCP');
  invalidateMcpCache();
  const first = await getMcpContext();
  assert.equal(first.servers.length, 1);
  assert.equal(mcpInitCalls, 1);
  assert.equal((await call('PATCH', '/admin/api/packages/mcp-cache-pkg/enabled', { body: { enabled: false } })).status, 200);
  const off = await getMcpContext();
  assert.equal(off.servers.length, 0);
  assert.equal(mcpInitCalls, 1, 'kein neuer Init solange deaktiviert');
  assert.equal((await call('PATCH', '/admin/api/packages/mcp-cache-pkg/enabled', { body: { enabled: true } })).status, 200);
  const again = await getMcpContext();
  assert.equal(again.servers.length, 1);
  assert.equal(mcpInitCalls, 2, 'Cache-Invalidierung beim Toggle -> Kaltstart');
});

test('Backup-Roundtrip erhaelt enabled (deaktiviert und aktiv)', async () => {
  addPackage('bk-off', 0);
  addPackage('bk-on', 1);
  const backupRes = await call('GET', '/admin/api/backup?tokens=1');
  assert.equal(backupRes.status, 200);
  const backup = backupRes.json as { packages: Record<string, unknown>[] };
  assert.equal(backup.packages.find((p) => p.id === 'bk-off')?.enabled, 0);
  assert.equal(backup.packages.find((p) => p.id === 'bk-on')?.enabled, 1);
  db().exec('DELETE FROM packages; DELETE FROM package_items;');
  const restore = await call('POST', '/admin/api/backup/restore', { body: { backup, confirm: true } });
  assert.equal(restore.status, 200);
  assert.equal(getInstalledPackage('bk-off')?.enabled, 0, 'deaktiviert bleibt deaktiviert');
  assert.equal(getInstalledPackage('bk-on')?.enabled, 1, 'aktiv bleibt aktiv');
  // Alte Sicherung ohne enabled-Feld: Default aktiv.
  const oldPackages = backup.packages.map((p) => {
    const copy = { ...p };
    delete copy.enabled;
    return copy;
  });
  const restoreOld = await call('POST', '/admin/api/backup/restore', { body: { backup: { ...backup, packages: oldPackages }, confirm: true } });
  assert.equal(restoreOld.status, 200);
  assert.equal(getInstalledPackage('bk-off')?.enabled, 1, 'Altbestand ohne Feld -> aktiv');
  assert.equal(listInstalledPackages().length, 2);
});
