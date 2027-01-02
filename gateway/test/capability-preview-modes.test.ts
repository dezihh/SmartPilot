// Ephemere Vorschau-Ausfuehrung fuer Arbeitsweise-Regeln (mode_from_rules):
// deterministisch/hybrid/llm, LLM-Gate, Ack-Pflicht in allen Modi, Tool-Paritaet,
// Redaktion, keine Persistenz. Kein echtes Netz: LLM-, Ziel-Fetch und DNS gestubbt.
import { test, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { promises as dns } from 'node:dns';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PackageManifest, PackageRuleMode } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'preview-modes-admin';
process.env.API_TOKEN = 'preview-modes-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'preview-modes-llm-key';
process.env.LLM_MODEL = 'preview-modes-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb } = await import('../src/db/schema.js');
const { getDb } = await import('../src/db.js');
const { setSetting } = await import('../src/db/settings.js');
const { installPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { setLogSink } = await import('../src/core/logger.js');
const { LLM_CHECK_VERSION, computeLlmFingerprint } = await import('../src/core/llmCheck.js');
const { resetRateLimitsForTests } = await import('../src/rateLimit.js');
const { resetHttpCacheForTests } = await import('../src/core/httpCache.js');

closeDb();
initDb(tmpDb('capability-preview-modes'), true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'preview-modes-model';
const ADMIN = 'preview-modes-admin';
const SECRET_KEY = 'SECRET-PREVIEW-MODES-KEY-987';
const PUBLIC_URL = 'https://target.example';
const LAN_URL = 'http://192.168.1.10:9000';
const ALL_MODES: PackageRuleMode[] = ['deterministic', 'hybrid', 'llm'];
const MODE_TEMPLATE_ID = 'preview-modes-tpl';

const originalFetch = globalThis.fetch;
let dnsMock: { mock: { restore(): void } } | null = null;
let logLines: string[] = [];

interface Res {
  status: number;
  json: Record<string, unknown>;
  text: string;
}

function call(method: string, path: string, body?: unknown): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${ADMIN}`,
          ...(payload !== null ? { 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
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

interface LlmToolCall {
  id: string;
  name: string;
  args: string;
}

type LlmReply =
  | { content: string | null; toolCalls?: LlmToolCall[] }
  | { error: { name: string; message: string } }
  | { httpError: { status: number; body: string } };

interface TargetCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

let llmQueue: LlmReply[] = [];
let llmCalls: { url: string; body: Record<string, unknown> }[] = [];
let targetCalls: TargetCall[] = [];
let targetHandler: (url: string, init?: RequestInit) => Response | Promise<Response> = () =>
  jsonResponse({});

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    body: null,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function fakeLlmResponse(reply: LlmReply): Response {
  if ('error' in reply) {
    const err = new Error(reply.error.message);
    err.name = reply.error.name;
    throw err;
  }
  if ('httpError' in reply) {
    const { status, body } = reply.httpError;
    return {
      ok: false,
      status,
      headers: { get: () => null },
      body: null,
      json: async () => ({}),
      text: async () => body,
    } as unknown as Response;
  }
  const message: Record<string, unknown> = {
    role: 'assistant',
    content: reply.content,
  };
  if (reply.toolCalls && reply.toolCalls.length > 0) {
    message.tool_calls = reply.toolCalls.map((tc) => ({
      id: tc.id,
      type: 'function',
      function: { name: tc.name, arguments: tc.args },
    }));
  }
  const payload = { choices: [{ message }] };
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    body: null,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

function resetStubs(replies: LlmReply[] = []): void {
  llmQueue = [...replies];
  llmCalls = [];
  targetCalls = [];
  targetHandler = () => jsonResponse({});
}

function toolReply(id: string, name: string, args: unknown = {}): LlmReply {
  return {
    content: null,
    toolCalls: [
      {
        id,
        name,
        args: typeof args === 'string' ? args : JSON.stringify(args),
      },
    ],
  };
}

function seedGate(passed = true): void {
  setSetting(
    'llm_check_result',
    JSON.stringify({
      version: LLM_CHECK_VERSION,
      model: MODEL,
      fingerprint: computeLlmFingerprint(MODEL, BASE_URL),
      testedAt: '2027-01-01T00:00:00.000Z',
      passed,
      score: 5,
      results: [],
    })
  );
}

function installTemplate(manifest: PackageManifest): void {
  installPackage(structuredClone(manifest), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
  });
}

function modeTemplate(): PackageManifest {
  return {
    id: MODE_TEMPLATE_ID,
    version: '1.0.0',
    name: 'Preview Modes',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true, default: PUBLIC_URL },
      { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability', required: true },
      {
        key: 'hybrid_prompt',
        label: 'Hybrid Prompt',
        type: 'text',
        scope: 'capability',
        multiline: true,
        showWhenMode: 'hybrid',
        default: 'Hybrid-Prompt',
      },
      {
        key: 'llm_prompt',
        label: 'LLM Prompt',
        type: 'text',
        scope: 'capability',
        multiline: true,
        showWhenMode: 'llm',
        default: 'LLM-Prompt {agent_inventory} Antworte JSON {"speech":"..."}',
      },
    ],
    httpConnections: [
      {
        name: '${cap}_api',
        baseUrl: '${base_url}',
        headers: { 'X-API-Key': '${api_key}' },
        allowPrivate: false,
        timeoutMs: 500,
      },
    ],
    functions: [
      {
        name: '${cap}_run',
        description: 'Daten',
        template: "{{ http('${cap}_api:/api/data') | dump }}",
        parameters: { type: 'object', properties: {} },
        budget: 1,
        sideEffect: 'read',
      },
      {
        name: '${cap}_extra',
        description: 'Extra',
        template: "{{ http('${cap}_api:/api/extra') | dump }}",
        parameters: { type: 'object', properties: {} },
        budget: 1,
        sideEffect: 'read',
      },
    ],
    allowTools: ['fn_${cap}_run', 'fn_${cap}_extra'],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        mode_from_rules: true,
        function_ref: '${cap}_run',
        trigger_phrases: ['${triggers}'],
        system_prompt: '${hybrid_prompt}',
        llm_system_prompt: '${llm_prompt}',
        llm_tools: ['fn_${cap}_run'],
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: {
      write: false,
      confirm: false,
      ssml: false,
      askWhenUnsure: true,
      index: false,
      internet: true,
      shell: false,
      modes: ['deterministic', 'hybrid', 'llm'],
    },
    ruleDefaults: { modes: ['deterministic'] },
  };
}

function shellModeTemplate(marker: string): PackageManifest {
  return {
    id: 'preview-modes-shell',
    version: '1.0.0',
    name: 'Shell Mode',
    summary: 'S',
    description: 'D',
    params: [{ key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability', required: true }],
    functions: [
      {
        name: '${cap}_run',
        description: 'Shell',
        template: `{{ shell('touch ${marker}') }}`,
        parameters: { type: 'object', properties: {} },
        sideEffect: 'write',
      },
    ],
    allowTools: ['fn_${cap}_run'],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        mode_from_rules: true,
        function_ref: '${cap}_run',
        trigger_phrases: ['${triggers}'],
        system_prompt: 'Hybrid',
        llm_system_prompt: 'LLM {agent_inventory} JSON {"speech":"..."}',
        llm_tools: ['fn_${cap}_run'],
        side_effect: 'write',
        enabled: true,
      },
    ],
    rules: {
      write: true,
      confirm: false,
      ssml: false,
      askWhenUnsure: true,
      index: false,
      internet: false,
      shell: true,
      modes: ['deterministic', 'hybrid', 'llm'],
    },
    ruleDefaults: { modes: ['deterministic'] },
  };
}

function writeModeTemplate(): PackageManifest {
  return {
    id: 'preview-modes-write',
    version: '1.0.0',
    name: 'Write Mode',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true, default: PUBLIC_URL },
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability', required: true },
    ],
    httpConnections: [
      {
        name: '${cap}_api',
        baseUrl: '${base_url}',
        allowPrivate: false,
        timeoutMs: 500,
      },
    ],
    functions: [
      {
        name: '${cap}_write',
        description: 'Write',
        template: "{{ http.request('${cap}_api', '/api/write', { method: 'POST', body: { a: 1 } }) | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'write',
      },
    ],
    allowTools: ['fn_${cap}_write'],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        mode_from_rules: true,
        function_ref: '${cap}_write',
        trigger_phrases: ['${triggers}'],
        system_prompt: 'Hybrid',
        llm_system_prompt: 'LLM {agent_inventory} JSON {"speech":"..."}',
        llm_tools: ['fn_${cap}_write'],
        side_effect: 'write',
        enabled: true,
      },
    ],
    rules: {
      write: true,
      confirm: false,
      ssml: false,
      askWhenUnsure: true,
      index: false,
      internet: true,
      shell: false,
      modes: ['deterministic', 'hybrid', 'llm'],
    },
    ruleDefaults: { modes: ['deterministic'] },
  };
}

function noToolsTemplate(): PackageManifest {
  return {
    id: 'preview-modes-notools',
    version: '1.0.0',
    name: 'No Tools',
    summary: 'S',
    description: 'D',
    params: [{ key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability', required: true }],
    functions: [
      {
        name: '${cap}_f',
        description: 'F',
        template: "{{ http('https://target.example/notools') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    allowTools: ['fn_${cap}_f'],
    actions: [
      {
        name: '${cap}',
        mode: 'llm',
        trigger_phrases: ['ohne werkzeuge'],
        system_prompt: 'Antworte JSON {"speech":"..."}.',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: {
      write: false,
      confirm: false,
      ssml: false,
      askWhenUnsure: true,
      index: false,
      internet: true,
      shell: false,
      modes: ['llm'],
    },
  };
}

function cleanupDb(): void {
  getDb().exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM http_connections;
    DELETE FROM logs;
    DELETE FROM actions;
    DELETE FROM tpl_functions;
    DELETE FROM mcp_servers;
    DELETE FROM settings;
  `);
}

function dbCounts(): Record<string, number> {
  const db = getDb();
  const tables = [
    'packages',
    'package_items',
    'http_connections',
    'logs',
    'actions',
    'tpl_functions',
    'mcp_servers',
    'settings',
  ];
  const out: Record<string, number> = {};
  for (const table of tables) {
    out[table] = (db.prepare(`SELECT count(*) c FROM ${table}`).get() as { c: number }).c;
  }
  return out;
}

function defaultParams(extra: Record<string, string> = {}): Record<string, string> {
  return {
    base_url: PUBLIC_URL,
    api_key: SECRET_KEY,
    triggers: 'mode test, zweiter',
    hybrid_prompt: 'Hybrid bitte zusammenfassen.',
    llm_prompt: 'LLM bitte Werkzeug nutzen {agent_inventory}. Antworte JSON {"speech":"..."}.',
    ...extra,
  };
}

function modeBody(
  title: string,
  mode: PackageRuleMode,
  extra: Record<string, unknown> = {},
  params: Record<string, string> = {}
): Record<string, unknown> {
  return {
    templateId: MODE_TEMPLATE_ID,
    title,
    params: defaultParams(params),
    rules: { modes: [mode] },
    ...extra,
  };
}

function secretEchoHandler(url: string): Response {
  if (url.includes('/api/data')) {
    return jsonResponse({ value: 42, secretEcho: SECRET_KEY, urlEcho: PUBLIC_URL });
  }
  if (url.includes('/api/extra')) {
    return jsonResponse({ value: 7, secretEcho: SECRET_KEY, urlEcho: PUBLIC_URL });
  }
  return jsonResponse({});
}

function llmRequestText(): string {
  return JSON.stringify(llmCalls.map((entry) => entry.body));
}

function toolResultsOf(requestBody: Record<string, unknown>): Record<string, unknown>[] {
  const messages = (requestBody.messages ?? []) as { role?: string; content?: string | null }[];
  return messages
    .filter((m) => m.role === 'tool' && typeof m.content === 'string')
    .map((m) => {
      try {
        return JSON.parse(m.content as string) as Record<string, unknown>;
      } catch {
        return { raw: String(m.content) };
      }
    });
}

before(() => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === `${BASE_URL}/chat/completions`) {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      llmCalls.push({ url, body });
      const next = llmQueue.shift();
      if (!next) throw new Error('unerwarteter LLM-Aufruf');
      return fakeLlmResponse(next);
    }
    const method = String(init?.method ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {};
    if (init?.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) {
        headers[key] = String(value);
      }
    }
    targetCalls.push({
      url,
      method,
      headers,
      ...(init?.body !== undefined ? { body: String(init.body) } : {}),
    });
    return await targetHandler(url, init);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = originalFetch;
  setLogSink(undefined);
  dnsMock?.mock.restore();
  server.close();
  closeDb();
});

beforeEach(() => {
  config.llm.baseUrl = BASE_URL;
  config.llm.apiKey = 'preview-modes-llm-key';
  config.llm.model = MODEL;
  cleanupDb();
  resetRateLimitsForTests();
  resetHttpCacheForTests();
  resetStubs();
  logLines = [];
  setLogSink((line) => logLines.push(line));
  dnsMock?.mock.restore();
  dnsMock = mock.method(dns, 'lookup', async (hostname: string) => {
    const host = String(hostname);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return [{ address: host, family: 4 }];
    return [{ address: '203.0.113.5', family: 4 }];
  }) as unknown as { mock: { restore(): void } };
  installTemplate(modeTemplate());
});

afterEach(() => {
  dnsMock?.mock.restore();
  dnsMock = null;
  setLogSink(undefined);
});

test('Deterministisch: Rohausgabe ohne LLM und ohne KI-Check, redigiert, keine Persistenz', async () => {
  targetHandler = secretEchoHandler;
  const before = dbCounts();
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/execute',
    modeBody('Mode Det', 'deterministic')
  );
  const after = dbCounts();

  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'deterministic');
  assert.equal(res.json.input, 'mode test');
  assert.equal(llmCalls.length, 0, 'deterministischer Lauf ohne LLM');
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/data`);
  assert.equal(targetCalls[0]!.method, 'GET');
  assert.equal(targetCalls[0]!.headers['X-API-Key'], SECRET_KEY);
  const output = String(res.json.output);
  assert.match(output, /"value":42/);
  assert.match(output, /\[redacted\]/);
  assert.equal(output.includes(SECRET_KEY), false);
  assert.equal(output.includes(PUBLIC_URL), false);
  assert.equal(res.text.includes(SECRET_KEY), false);
  assert.equal(res.text.includes(PUBLIC_URL), false);
  const tools = res.json.tools as { name: string; ok: boolean; durationMs?: number }[];
  assert.deepEqual(
    tools.map((t) => ({ name: t.name, ok: t.ok })),
    [{ name: 'fn_mode_det_run', ok: true }]
  );
  for (const tool of tools) assert.deepEqual(Object.keys(tool).sort(), ['durationMs', 'name', 'ok']);
  const logs = logLines.join('\n');
  assert.match(logs, /Capability-Vorschau-Ausfuehrung/);
  for (const forbidden of [SECRET_KEY, PUBLIC_URL, 'mode test']) {
    assert.equal(logs.includes(forbidden), false, `Log enthaelt ${forbidden} nicht`);
  }
  assert.deepEqual(after, before, 'keine DB-Aenderung');
});

test('Hybrid: genau ein LLM ohne Tool-Specs, Funktion einmal ausgefuehrt, redigiert', async () => {
  seedGate();
  llmQueue = [{ content: JSON.stringify({ speech: 'Der Wert ist 42.' }) }];
  targetHandler = secretEchoHandler;
  const before = dbCounts();
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/execute',
    modeBody('Mode Hybrid', 'hybrid')
  );
  const after = dbCounts();

  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'hybrid');
  assert.equal(res.json.input, 'mode test');
  assert.equal(res.json.output, 'Der Wert ist 42.');
  assert.equal(targetCalls.length, 1, 'feste Funktion genau einmal');
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/data`);
  assert.equal(llmCalls.length, 1, 'genau eine LLM-Formulierung');
  assert.equal('tools' in llmCalls[0]!.body, false, 'hybrid sendet keine Tool-Specs');
  const messages = (llmCalls[0]!.body.messages as { role: string; content: string }[]) ?? [];
  assert.match(messages[0]!.content, /Hybrid bitte zusammenfassen/);
  assert.match(messages[1]!.content, /42/);
  assert.match(messages[1]!.content, /\[redacted\]/);
  const llmText = llmRequestText();
  assert.equal(llmText.includes(SECRET_KEY), false);
  assert.equal(llmText.includes(PUBLIC_URL), false);
  assert.equal(res.text.includes(SECRET_KEY), false);
  assert.equal(res.text.includes(PUBLIC_URL), false);
  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.deepEqual(
    tools.map((t) => ({ name: t.name, ok: t.ok })),
    [{ name: 'fn_mode_hybrid_run', ok: true }]
  );
  assert.equal(logLines.join('\n').includes(SECRET_KEY), false);
  assert.equal(logLines.join('\n').includes(PUBLIC_URL), false);
  assert.deepEqual(after, before, 'keine DB-Aenderung');
});

test('LLM: Tool-Schleife mit freigegebenem Werkzeug, keine fremden/Basis-Tools, redigiert', async () => {
  seedGate();
  llmQueue = [
    {
      content: null,
      toolCalls: [
        { id: 'x1', name: 'fn_mode_llm_extra', args: '{}' },
        { id: 't1', name: 'fn_mode_llm_run', args: '{}' },
      ],
    },
    { content: JSON.stringify({ speech: 'LLM Antwort 42.' }) },
  ];
  targetHandler = secretEchoHandler;
  const before = dbCounts();
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/execute',
    modeBody('Mode LLM', 'llm')
  );
  const after = dbCounts();

  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'llm');
  assert.equal(res.json.input, 'mode test');
  assert.equal(res.json.output, 'LLM Antwort 42.');
  assert.equal(llmCalls.length, 2);
  const specs = (llmCalls[0]!.body.tools ?? []) as { function: { name: string } }[];
  assert.deepEqual(
    specs.map((s) => s.function.name),
    ['fn_mode_llm_run'],
    'nur das freigegebene Werkzeug, keine fremden oder Basis-Tools'
  );
  const messages = (llmCalls[0]!.body.messages as { role: string; content: string }[]) ?? [];
  assert.match(messages[0]!.content, /LLM bitte Werkzeug nutzen/);
  assert.equal(messages[0]!.content.includes('{agent_inventory}'), false, 'agent_inventory ersetzt');
  const results = toolResultsOf(llmCalls[1]!.body);
  assert.equal(results.length, 2);
  const runResult = results.find((r) => String(r.bericht ?? '').includes('42'));
  assert.ok(runResult, 'freigegebenes Werkzeug lieferte Daten');
  assert.match(String(runResult!.bericht), /\[redacted\]/);
  assert.equal(String(runResult!.bericht).includes(SECRET_KEY), false);
  assert.equal(String(runResult!.bericht).includes(PUBLIC_URL), false);
  const extraResult = results.find((r) => String(r.raw ?? '').startsWith('ERROR:'));
  assert.ok(extraResult, 'nicht freigegebenes Werkzeug wird abgewiesen');
  assert.match(String(extraResult!.raw), /unbekanntes Tool/);
  assert.equal(targetCalls.length, 1, 'nur der freigegebene Aufruf erreicht das Ziel');
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/data`);

  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.deepEqual(
    tools.map((t) => ({ name: t.name, ok: t.ok })),
    [
      { name: 'fn_mode_llm_extra', ok: false },
      { name: 'fn_mode_llm_run', ok: true },
    ]
  );
  const llmText = llmRequestText();
  assert.equal(llmText.includes(SECRET_KEY), false);
  assert.equal(llmText.includes(PUBLIC_URL), false);
  assert.equal(res.text.includes(SECRET_KEY), false);
  assert.equal(res.text.includes(PUBLIC_URL), false);
  const logs = logLines.join('\n');
  assert.equal(logs.includes(SECRET_KEY), false);
  assert.equal(logs.includes(PUBLIC_URL), false);
  assert.deepEqual(after, before, 'keine DB-Aenderung');
});

test('Tool-Paritaet: action ohne tools bietet keine Tool-Specs und fuehrt keine Funktion aus', async () => {
  installTemplate(noToolsTemplate());
  seedGate();
  llmQueue = [
    toolReply('n1', 'fn_ohne_tools_f', {}),
    { content: JSON.stringify({ speech: 'Ohne Tools.' }) },
  ];
  targetHandler = () => jsonResponse({ ok: true });
  const res = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-modes-notools',
    title: 'Ohne Tools',
    params: { triggers: 'egal' },
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.mode, 'llm');
  assert.equal(res.json.output, 'Ohne Tools.');
  assert.equal('tools' in llmCalls[0]!.body, false, 'ohne tools keine Tool-Specs');
  assert.equal(targetCalls.length, 0, 'Funktion ohne Freigabe nicht ausgefuehrt');
  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.deepEqual(
    tools.map((t) => ({ name: t.name, ok: t.ok })),
    [{ name: 'fn_ohne_tools_f', ok: false }]
  );
});

test('KI-Check-Gate: hybrid/llm ohne bestandenen Check -> 503, 0 LLM/Tool; deterministisch laeuft', async () => {
  targetHandler = secretEchoHandler;
  const det = await call(
    'POST',
    '/admin/api/capabilities/preview/execute',
    modeBody('Gate Det', 'deterministic')
  );
  assert.equal(det.status, 200, det.text);
  assert.equal(det.json.mode, 'deterministic');
  assert.equal(llmCalls.length, 0);
  assert.equal(targetCalls.length, 1);

  for (const mode of ['hybrid', 'llm'] as const) {
    resetStubs();
    targetHandler = secretEchoHandler;
    const res = await call(
      'POST',
      '/admin/api/capabilities/preview/execute',
      modeBody(`Gate ${mode}`, mode)
    );
    assert.equal(res.status, 503, `${mode}: ${res.text}`);
    assert.equal(res.json.code, 'llm_check_required');
    assert.equal(llmCalls.length, 0, `${mode}: 0 LLM-Aufrufe`);
    assert.equal(targetCalls.length, 0, `${mode}: 0 Tool-Aufrufe`);
  }

  seedGate(false);
  for (const mode of ['hybrid', 'llm'] as const) {
    resetStubs();
    targetHandler = secretEchoHandler;
    const res = await call(
      'POST',
      '/admin/api/capabilities/preview/execute',
      modeBody(`Gate Rot ${mode}`, mode)
    );
    assert.equal(res.status, 503, `${mode}: ${res.text}`);
    assert.equal(res.json.code, 'llm_check_required');
    assert.equal(llmCalls.length, 0);
    assert.equal(targetCalls.length, 0);
  }
});

test('dangerousAck: Shell-Funktion in allen drei Modi ohne Ack nicht ausgefuehrt, mit Ack kontrolliert', async () => {
  const marker = join(tmpdir(), `preview-modes-shell-${process.pid}-${Date.now()}`);
  installTemplate(shellModeTemplate(marker));
  seedGate();
  const before = dbCounts();
  try {
    for (const mode of ALL_MODES) {
      resetStubs();
      targetHandler = () => jsonResponse({});
      const res = await call('POST', '/admin/api/capabilities/preview/execute', {
        templateId: 'preview-modes-shell',
        title: 'Shell Mode',
        params: { triggers: 'shell mode' },
        rules: { modes: [mode] },
      });
      assert.equal(res.status, 400, `${mode}: ${res.text}`);
      assert.equal(res.json.code, 'dangerous_ack', mode);
      assert.equal(existsSync(marker), false, `${mode}: Shell ohne Ack nicht ausgefuehrt`);
      assert.equal(llmCalls.length, 0, `${mode}: kein LLM`);
      assert.equal(targetCalls.length, 0, `${mode}: kein Ziel-Fetch`);
      assert.deepEqual(dbCounts(), before, `${mode}: keine DB-Aenderung`);
    }

    resetStubs();
    const withAck = await call('POST', '/admin/api/capabilities/preview/execute', {
      templateId: 'preview-modes-shell',
      title: 'Shell Mode',
      params: { triggers: 'shell mode' },
      rules: { modes: ['deterministic'] },
      dangerousAck: true,
    });
    assert.equal(withAck.status, 200, withAck.text);
    assert.equal(withAck.json.mode, 'deterministic');
    assert.equal(existsSync(marker), true, 'mit Ack ausgefuehrt');
  } finally {
    if (existsSync(marker)) unlinkSync(marker);
  }
});

test('dangerousAck: schreibende HTTP-Funktion in allen drei Modi ohne Ack nicht ausgefuehrt', async () => {
  installTemplate(writeModeTemplate());
  seedGate();
  const before = dbCounts();
  for (const mode of ALL_MODES) {
    resetStubs();
    targetHandler = () => jsonResponse({ ok: true });
    const res = await call('POST', '/admin/api/capabilities/preview/execute', {
      templateId: 'preview-modes-write',
      title: 'Write Mode',
      params: { base_url: PUBLIC_URL, triggers: 'write mode' },
      rules: { modes: [mode] },
    });
    assert.equal(res.status, 400, `${mode}: ${res.text}`);
    assert.equal(res.json.code, 'dangerous_ack', mode);
    assert.equal(targetCalls.length, 0, `${mode}: kein Ziel-Fetch`);
    assert.equal(llmCalls.length, 0, `${mode}: kein LLM`);
    assert.deepEqual(dbCounts(), before, `${mode}: keine DB-Aenderung`);
  }

  resetStubs();
  targetHandler = () => jsonResponse({ ok: true });
  const withAck = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-modes-write',
    title: 'Write Mode',
    params: { base_url: PUBLIC_URL, triggers: 'write mode' },
    rules: { modes: ['deterministic'] },
    dangerousAck: true,
  });
  assert.equal(withAck.status, 200, withAck.text);
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.method, 'POST');
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/write`);
});

test('allowPrivate: LAN-Freigabe ohne Ack verlangt Bestaetigung in allen drei Modi; Loopback/Metadaten gesperrt', async () => {
  seedGate();
  for (const mode of ALL_MODES) {
    resetStubs();
    targetHandler = () => jsonResponse({ value: 42 });
    const res = await call(
      'POST',
      '/admin/api/capabilities/preview/execute',
      modeBody(
        `Lan ${mode}`,
        mode,
        { allowPrivate: ['base_url'] },
        { base_url: LAN_URL }
      )
    );
    assert.equal(res.status, 400, `${mode}: ${res.text}`);
    assert.equal(res.json.code, 'dangerous_ack', mode);
    assert.equal(targetCalls.length, 0, `${mode}: kein Ziel-Fetch`);
    assert.equal(llmCalls.length, 0, `${mode}: kein LLM`);
    assert.equal(res.text.includes(SECRET_KEY), false);
  }

  for (const blockedUrl of ['http://127.0.0.1:9000', 'http://169.254.169.254']) {
    for (const mode of ALL_MODES) {
      resetStubs();
      targetHandler = () => jsonResponse({ value: 42 });
      const res = await call(
        'POST',
        '/admin/api/capabilities/preview/execute',
        modeBody(
          `Block ${mode}`,
          mode,
          { allowPrivate: ['base_url'], dangerousAck: true },
          { base_url: blockedUrl }
        )
      );
      assert.equal(res.status, 400, `${blockedUrl}/${mode}: ${res.text}`);
      assert.equal(res.json.code, 'preview_invalid');
      assert.match((res.json.errors as string[]).join('; '), /Loopback|Metadaten/);
      assert.equal(targetCalls.length, 0, `${blockedUrl}/${mode}: kein Fetch`);
      assert.equal(llmCalls.length, 0, `${blockedUrl}/${mode}: kein LLM`);
    }
  }
});

test('Rate-Limit 429 preview_rate_limited stoppt weitere Ausfuehrungen', async () => {
  targetHandler = () => jsonResponse({ value: 1 });
  const body = modeBody('Rate Limit', 'deterministic');
  for (let i = 0; i < 10; i++) {
    const ok = await call('POST', '/admin/api/capabilities/preview/execute', body);
    assert.equal(ok.status, 200, `Lauf ${i + 1}: ${ok.text}`);
  }
  assert.equal(targetCalls.length, 10);
  const limited = await call('POST', '/admin/api/capabilities/preview/execute', {
    ...body,
    title: 'Rate Limit 2',
  });
  assert.equal(limited.status, 429, limited.text);
  assert.equal(limited.json.code, 'preview_rate_limited');
  assert.match(String(limited.json.error), /Zu viele Vorschau-Ausfuehrungen/);
  assert.equal(targetCalls.length, 10, 'kein weiterer Ziel-Fetch bei 429');
  assert.equal(llmCalls.length, 0);
});
