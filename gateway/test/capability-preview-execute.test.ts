// Gesamter konfigurierter Vorgang als ephemere Vorschau-Ausfuehrung:
// LLM-Tool-Schleife mit mehreren Funktionen, dynamische Argumente, Modi,
// Sicherheits-/LAN-/Ack-Grenzen, Redaktion, Routing und keine DB-Persistenz.
// Kein echtes Netz: LLM- und Ziel-Fetch sowie DNS sind gestubbt.
import { test, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { promises as dns } from 'node:dns';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PackageManifest } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'preview-exec-admin';
process.env.API_TOKEN = 'preview-exec-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'preview-exec-llm-key';
process.env.LLM_MODEL = 'preview-exec-model';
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
const { previewExecuteErrorText } = await import('../src/core/capabilityPreviewRun.js');

closeDb();
initDb(tmpDb('capability-preview-execute'), true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'preview-exec-model';
const ADMIN = 'preview-exec-admin';
const SECRET_KEY = 'SECRET-PREVIEW-EXEC-KEY-123';
const PUBLIC_URL = 'https://portainer.example';
const LAN_URL = 'http://192.168.1.10:9000';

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

const BASE_RULES = {
  write: false,
  confirm: false,
  ssml: false,
  askWhenUnsure: false,
  index: false,
  internet: true,
  shell: false,
  modes: ['llm'] as ('deterministic' | 'llm' | 'hybrid')[],
  followUp: 'inherit' as const,
  followUpKeywords: [],
};

const ALL_TOOLS = ['fn_${cap}_system', 'fn_${cap}_containers', 'fn_${cap}_container_inspect'];

function mainTemplate(opts: { actionTools?: string[] | null; budget?: number } = {}): PackageManifest {
  const budget = opts.budget ?? 1;
  return {
    id: 'preview-exec-main',
    version: '1.0.0',
    name: 'Preview Exec Main',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true },
      { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
      { key: 'endpoint_id', label: 'Endpoint', scope: 'capability', required: true, default: '1' },
      { key: 'triggers', label: 'Auslöser', scope: 'capability', required: true },
    ],
    httpConnections: [
      {
        name: '${cap}_api',
        baseUrl: '${base_url}',
        headers: { 'X-API-Key': '${api_key}' },
        timeoutMs: 120,
      },
    ],
    functions: [
      {
        name: '${cap}_system',
        description: 'Systemstatus',
        template: "{{ http('${cap}_api:/api/system/status') | dump }}",
        parameters: { type: 'object', properties: {} },
        budget,
        sideEffect: 'read',
      },
      {
        name: '${cap}_containers',
        description: 'Container',
        template:
          "{{ http('${cap}_api:/api/endpoints/' ~ (args.endpoint or ${endpoint_id}) ~ '/docker/containers/json?all=1') | dump }}",
        parameters: { type: 'object', properties: { endpoint: { type: 'number' } } },
        budget,
        sideEffect: 'read',
      },
      {
        name: '${cap}_container_inspect',
        description: 'Inspect',
        template: "{{ http('${cap}_api:/api/containers/' ~ args.id) | dump }}",
        parameters: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        },
        budget,
        sideEffect: 'read',
      },
    ],
    allowTools: ['fn_${cap}_system', 'fn_${cap}_containers', 'fn_${cap}_container_inspect'],
    actions: [
      {
        name: '${cap}',
        mode: 'llm',
        trigger_phrases: ['${triggers}'],
        system_prompt:
          'Du bist Assistent. Endpoint ${endpoint_id}. {agent_inventory} Antworte JSON {"speech":"..."}.',
        ...(opts.actionTools === null ? {} : { tools: opts.actionTools ?? ALL_TOOLS }),
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: BASE_RULES,
  };
}

function deterministicTemplate(id = 'preview-exec-det'): PackageManifest {
  return {
    id,
    version: '1.0.0',
    name: 'Det',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true },
      { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
      { key: 'triggers', label: 'Auslöser', scope: 'capability', required: true },
    ],
    httpConnections: [
      {
        name: '${cap}_api',
        baseUrl: '${base_url}',
        headers: { 'X-API-Key': '${api_key}' },
        timeoutMs: 120,
      },
    ],
    functions: [
      {
        name: '${cap}_run',
        description: 'Status',
        template: "{{ http('${cap}_api:/api/status') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    allowTools: ['fn_${cap}_run'],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        trigger_phrases: ['${triggers}'],
        function_ref: '${cap}_run',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic'] },
  };
}

function hybridTemplate(): PackageManifest {
  return {
    id: 'preview-exec-hybrid',
    version: '1.0.0',
    name: 'Hybrid',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true },
      { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
      { key: 'triggers', label: 'Auslöser', scope: 'capability', required: true },
    ],
    httpConnections: [
      {
        name: '${cap}_api',
        baseUrl: '${base_url}',
        headers: { 'X-API-Key': '${api_key}' },
        timeoutMs: 120,
      },
    ],
    functions: [
      {
        name: '${cap}_run',
        description: 'Wert',
        template: "{{ http('${cap}_api:/api/value') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    allowTools: ['fn_${cap}_run'],
    actions: [
      {
        name: '${cap}',
        mode: 'hybrid',
        trigger_phrases: ['${triggers}'],
        system_prompt: 'Fasse die Daten zusammen.',
        function_ref: '${cap}_run',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic', 'hybrid'] },
  };
}

function writeTemplate(): PackageManifest {
  return {
    id: 'preview-exec-write',
    version: '1.0.0',
    name: 'Write',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true },
      { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
      { key: 'triggers', label: 'Auslöser', scope: 'capability', required: true },
    ],
    httpConnections: [
      {
        name: '${cap}_api',
        baseUrl: '${base_url}',
        headers: { 'X-API-Key': '${api_key}' },
        timeoutMs: 120,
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
        trigger_phrases: ['${triggers}'],
        function_ref: '${cap}_write',
        side_effect: 'write',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, write: true, modes: ['deterministic'] },
  };
}

function shellTemplate(): PackageManifest {
  return {
    id: 'preview-exec-shell',
    version: '1.0.0',
    name: 'Shell',
    summary: 'S',
    description: 'D',
    params: [],
    functions: [
      {
        name: '${cap}_run',
        description: 'Shell',
        template: "{{ shell('printf shell-ok') }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'write',
      },
    ],
    allowTools: ['fn_${cap}_run'],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        trigger_phrases: ['shell test'],
        function_ref: '${cap}_run',
        side_effect: 'write',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, write: true, shell: true, modes: ['deterministic'] },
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

function mainBody(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'preview-exec-main',
    title: 'Test',
    params: {
      base_url: PUBLIC_URL,
      api_key: SECRET_KEY,
      endpoint_id: '1',
      triggers: 'portainer, container status',
    },
    ...extra,
  };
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

function llmTextOf(requestBody: Record<string, unknown>): string {
  return JSON.stringify(requestBody);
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
  config.llm.apiKey = 'preview-exec-llm-key';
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
});

afterEach(() => {
  dnsMock?.mock.restore();
  dnsMock = null;
  setLogSink(undefined);
});

test('Fehlertexte: neue Codes sind zweisprachig (DE/EN) belegt', () => {
  const codes = [
    'no_action',
    'dangerous_ack',
    'preview_rate_limited',
    'llm_check_required',
    'llm_error',
    'llm_invalid_response',
    'preview_timeout',
    'preview_loop_limit',
    'preview_execute_failed',
  ];
  for (const code of codes) {
    const de = previewExecuteErrorText(code, 'de');
    const en = previewExecuteErrorText(code, 'en');
    assert.ok(de.length > 0, `${code} DE`);
    assert.ok(en.length > 0, `${code} EN`);
    assert.notEqual(de, en, `${code} DE/EN unterschiedlich`);
  }
});

test('Happy Path LLM: alle Funktionen als Tool-Specs, dynamische ID aus Runde 1, Redaktion, keine DB-Aenderung', async () => {
  installTemplate(mainTemplate());
  seedGate();
  llmQueue = [
    toolReply('c1', 'fn_test_containers', {}),
    toolReply('c2', 'fn_test_container_inspect', { id: 'abc123' }),
    { content: JSON.stringify({ speech: 'Container web läuft mit nginx:latest.', keep_open: false }) },
  ];
  targetHandler = (url) => {
    if (url.includes('/docker/containers/json')) {
      return jsonResponse([
        { Id: 'abc123', Names: ['/web'], SecretEcho: SECRET_KEY, UrlEcho: PUBLIC_URL },
      ]);
    }
    if (url.includes('/api/containers/abc123')) {
      return jsonResponse({ Id: 'abc123', Name: '/web', Image: 'nginx:latest' });
    }
    return jsonResponse({});
  };
  const before = dbCounts();
  const res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  const after = dbCounts();

  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'llm');
  assert.equal(res.json.input, 'portainer');
  assert.equal(res.json.output, 'Container web läuft mit nginx:latest.');
  assert.equal(typeof res.json.durationMs, 'number');
  const tools = res.json.tools as { name: string; ok: boolean; durationMs?: number }[];
  assert.deepEqual(
    tools.map((t) => ({ name: t.name, ok: t.ok })),
    [
      { name: 'fn_test_containers', ok: true },
      { name: 'fn_test_container_inspect', ok: true },
    ]
  );
  for (const tool of tools) {
    assert.equal(typeof tool.durationMs, 'number');
    assert.deepEqual(Object.keys(tool).sort(), ['durationMs', 'name', 'ok']);
  }

  assert.equal(targetCalls.length, 2);
  assert.equal(targetCalls[0]!.method, 'GET');
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/endpoints/1/docker/containers/json?all=1`);
  assert.equal(targetCalls[1]!.url, `${PUBLIC_URL}/api/containers/abc123`);
  assert.equal(targetCalls[0]!.headers['X-API-Key'], SECRET_KEY);
  assert.equal(targetCalls[1]!.headers['X-API-Key'], SECRET_KEY);

  assert.equal(llmCalls.length, 3);
  const firstTools = (llmCalls[0]!.body.tools ?? []) as { function: { name: string } }[];
  assert.deepEqual(
    firstTools.map((s) => s.function.name).sort(),
    ['fn_test_container_inspect', 'fn_test_containers', 'fn_test_system']
  );
  const firstSystem = ((llmCalls[0]!.body.messages as { role: string; content: string }[]) ?? [])[0]!
    .content;
  assert.equal(firstSystem.includes('{agent_inventory}'), false, 'agent_inventory ersetzt');
  assert.match(firstSystem, /Endpoint 1/);

  const secondResults = toolResultsOf(llmCalls[1]!.body);
  assert.equal(secondResults.length, 1);
  assert.match(String(secondResults[0]!.bericht), /abc123/);
  assert.match(String(secondResults[0]!.bericht), /\[redacted\]/);
  assert.equal(String(secondResults[0]!.bericht).includes(SECRET_KEY), false);
  assert.equal(String(secondResults[0]!.bericht).includes(PUBLIC_URL), false);

  const allLlm = llmRequestText();
  for (const forbidden of [SECRET_KEY, PUBLIC_URL, 'X-API-Key']) {
    assert.equal(allLlm.includes(forbidden), false, `LLM-Request enthaelt ${forbidden} nicht`);
  }
  for (const forbidden of [SECRET_KEY, PUBLIC_URL, 'api_key', 'base_url']) {
    assert.equal(res.text.includes(forbidden), false, `Antwort enthaelt ${forbidden} nicht`);
  }
  const logs = logLines.join('\n');
  assert.match(logs, /Capability-Vorschau-Ausfuehrung/);
  for (const forbidden of [SECRET_KEY, PUBLIC_URL, 'portainer', 'Container web']) {
    assert.equal(logs.includes(forbidden), false, `Log enthaelt ${forbidden} nicht`);
  }
  assert.deepEqual(after, before, '0 DB-Schreibungen durch die Vorschau-Ausfuehrung');
});

test('Kein Teilmengen-Zwang: unbekannte/nicht erlaubte Tools und ungueltige Argumente ohne Fetch', async () => {
  installTemplate(
    mainTemplate({
      actionTools: ['fn_${cap}_system', 'fn_${cap}_container_inspect'],
      budget: 5,
    })
  );
  seedGate();
  llmQueue = [
    {
      content: null,
      toolCalls: [
        { id: 'u1', name: 'fn_erfunden', args: '{}' },
        { id: 'u2', name: 'fn_test_containers', args: '{}' },
        { id: 'u3', name: 'fn_test_container_inspect', args: '{}' },
        { id: 'u4', name: 'fn_test_container_inspect', args: JSON.stringify({ id: 'abc', nope: 'x' }) },
        { id: 'u5', name: 'fn_test_system', args: '{}' },
      ],
    },
    { content: JSON.stringify({ speech: 'Fertig.' }) },
  ];
  targetHandler = (url) =>
    url.includes('/api/system/status') ? jsonResponse({ Version: '2.19.0' }) : jsonResponse({});
  const res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.output, 'Fertig.');

  assert.equal(targetCalls.length, 1, 'nur der erlaubte, gueltige Aufruf erreicht das Ziel');
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/system/status`);
  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.equal(tools.length, 5);
  assert.equal(tools.filter((t) => t.ok).length, 1);

  const results = toolResultsOf(llmCalls[1]!.body);
  assert.equal(results.length, 5);
  for (const index of [0, 1, 2, 3]) {
    assert.equal(String(results[index]!.raw ?? '').startsWith('ERROR:'), true, `Call ${index + 1} abgewiesen`);
  }
  assert.match(String(results[0]!.raw), /unbekanntes Tool/);
  assert.match(String(results[2]!.raw), /Pflichtargument fehlt: id/);
  assert.match(String(results[3]!.raw), /Unbekanntes Argument: nope/);
  assert.match(String(results[4]!.bericht), /2\.19\.0/);

  const firstTools = (llmCalls[0]!.body.tools ?? []) as { function: { name: string } }[];
  assert.deepEqual(
    firstTools.map((s) => s.function.name).sort(),
    ['fn_test_container_inspect', 'fn_test_system']
  );
});

test('Tool-Paritaet: ohne action.tools keine Tools (wie DB-Pfad), kein Funktionsaufruf', async () => {
  installTemplate(mainTemplate({ actionTools: null }));
  seedGate();
  llmQueue = [
    toolReply('a1', 'fn_test_container_inspect', { id: 'abc123' }),
    { content: JSON.stringify({ speech: 'Ohne Werkzeuge.' }) },
  ];
  targetHandler = () => jsonResponse({ Id: 'abc123', Image: 'nginx:latest' });
  const res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.output, 'Ohne Werkzeuge.');
  assert.equal('tools' in llmCalls[0]!.body, false, 'keine Tool-Specs ohne action.tools');
  assert.equal(targetCalls.length, 0, 'Funktion ohne Freigabe nicht ausgefuehrt');
  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.deepEqual(
    tools.map((t) => ({ name: t.name, ok: t.ok })),
    [{ name: 'fn_test_container_inspect', ok: false }]
  );
});

test('Deterministisch: feste Funktion, Rohausgabe als output, ohne LLM', async () => {
  installTemplate(deterministicTemplate());
  targetHandler = () => jsonResponse({ status: 'ok', items: 2 });
  const before = dbCounts();
  const res = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-det',
    title: 'Det',
    params: {
      base_url: PUBLIC_URL,
      api_key: SECRET_KEY,
      triggers: 'status, zustand',
    },
  });
  const after = dbCounts();
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'deterministic');
  assert.equal(res.json.input, 'status');
  assert.equal(res.json.output, '{"status":"ok","items":2}');
  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.deepEqual(tools.map((t) => ({ name: t.name, ok: t.ok })), [
    { name: 'fn_det_run', ok: true },
  ]);
  assert.equal(llmCalls.length, 0, 'deterministischer Lauf ohne LLM');
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/status`);
  assert.equal(targetCalls[0]!.headers['X-API-Key'], SECRET_KEY);
  assert.equal(res.text.includes(SECRET_KEY), false);
  assert.deepEqual(after, before, 'keine DB-Aenderung');
});

test('Titel als Testanfrage, wenn keine Ausloeßer vorhanden sind; einzelner Vorgang ohne Treffer laeuft', async () => {
  installTemplate({
    id: 'preview-exec-title',
    version: '1.0.0',
    name: 'Titel',
    summary: 'S',
    description: 'D',
    params: [],
    functions: [
      {
        name: '${cap}_run',
        description: 'Titel',
        template: 'Titelantwort',
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        function_ref: '${cap}_run',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic'] },
  });
  const res = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-title',
    title: 'Mein Titel',
    params: {},
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.input, 'Mein Titel');
  assert.equal(res.json.output, 'Titelantwort');
  assert.equal(res.json.mode, 'deterministic');
});

test('Hybrid: feste Funktion + einmalige LLM-Formulierung ohne Tools, Ergebnis redigiert', async () => {
  installTemplate(hybridTemplate());
  seedGate();
  llmQueue = [{ content: JSON.stringify({ speech: 'Der Wert ist 42.' }) }];
  targetHandler = () =>
    jsonResponse({ value: 42, SecretEcho: SECRET_KEY, UrlEcho: PUBLIC_URL });
  const before = dbCounts();
  const res = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-hybrid',
    title: 'Hybrid',
    params: {
      base_url: PUBLIC_URL,
      api_key: SECRET_KEY,
      triggers: 'hybrid wert, zweiter ausloeser',
    },
  });
  const after = dbCounts();
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'hybrid');
  assert.equal(res.json.input, 'hybrid wert');
  assert.equal(res.json.output, 'Der Wert ist 42.');
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/value`);
  assert.equal(llmCalls.length, 1);
  assert.equal('tools' in llmCalls[0]!.body, false, 'Hybrid sendet keine Tool-Specs');
  const userMsg = ((llmCalls[0]!.body.messages as { role: string; content: string }[]) ?? [])[1]!;
  assert.match(userMsg.content, /42/);
  assert.match(userMsg.content, /\[redacted\]/);
  const llmText = llmTextOf(llmCalls[0]!.body);
  assert.equal(llmText.includes(SECRET_KEY), false);
  assert.equal(llmText.includes(PUBLIC_URL), false);
  assert.equal(res.text.includes(SECRET_KEY), false);
  assert.equal(res.text.includes(PUBLIC_URL), false);
  const tools = res.json.tools as { name: string; ok: boolean }[];
  assert.deepEqual(tools.map((t) => ({ name: t.name, ok: t.ok })), [
    { name: 'fn_hybrid_run', ok: true },
  ]);
  assert.deepEqual(after, before, 'keine DB-Aenderung');
});

test('LLM-Gate: fehlender oder roter KI-Test -> 503 llm_check_required, kein Ziel-Fetch', async () => {
  installTemplate(mainTemplate());
  const res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 503, res.text);
  assert.equal(res.json.code, 'llm_check_required');
  assert.match(String(res.json.error), /KI-Test/);
  assert.equal(llmCalls.length, 0);
  assert.equal(targetCalls.length, 0);
  assert.equal(logLines.join('\n').includes('llm_check_required'), true);

  seedGate(false);
  const en = await call('POST', '/admin/api/capabilities/preview/execute', mainBody({ language: 'en' }));
  assert.equal(en.status, 503, en.text);
  assert.equal(en.json.code, 'llm_check_required');
  assert.match(String(en.json.error), /AI check/);
  assert.equal(llmCalls.length, 0);
  assert.equal(targetCalls.length, 0);
});

test('LLM-Fehler, ungueltige Antwort und Timeout: klare Fehler, keine Persistenz', async () => {
  installTemplate(mainTemplate());
  seedGate();

  // Ungueltiges JSON -> llm_invalid_response
  resetStubs([{ content: '{"speech":' }]);
  let res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 502, res.text);
  assert.equal(res.json.code, 'llm_invalid_response');
  assert.equal(targetCalls.length, 0);

  // HTTP-Fehler des LLM: keine rohe Fehlermeldung/Secrets in Antwort oder Logs
  resetStubs([{ httpError: { status: 500, body: `upstream ${SECRET_KEY} ${PUBLIC_URL}` } }]);
  const before = dbCounts();
  res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 502, res.text);
  assert.equal(res.json.code, 'llm_error');
  for (const forbidden of [SECRET_KEY, PUBLIC_URL, 'upstream']) {
    assert.equal(res.text.includes(forbidden), false, `Antwort enthaelt ${forbidden} nicht`);
  }
  assert.equal(logLines.join('\n').includes(SECRET_KEY), false);
  assert.equal(targetCalls.length, 0);

  // Timeout (AbortError) -> preview_timeout
  resetStubs([
    { error: { name: 'AbortError', message: 'aborted' } },
    { error: { name: 'AbortError', message: 'aborted' } },
  ]);
  res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 502, res.text);
  assert.equal(res.json.code, 'preview_timeout');
  assert.equal(targetCalls.length, 0);
  assert.deepEqual(dbCounts(), before, 'keine DB-Aenderung trotz Fehlerpfaden');
});

test('Hybrid-LLM-Fehler: sauberer Fehler statt Roh-Fallback', async () => {
  installTemplate(hybridTemplate());
  seedGate();
  resetStubs([{ httpError: { status: 500, body: 'kaputt' } }]);
  targetHandler = () => jsonResponse({ value: 42 });
  const res = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-hybrid',
    title: 'Hybrid',
    params: { base_url: PUBLIC_URL, api_key: SECRET_KEY, triggers: 'hybrid wert' },
  });
  assert.equal(res.status, 502, res.text);
  assert.equal(res.json.code, 'llm_error');
  assert.equal(targetCalls.length, 1, 'feste Funktion lief einmal');
});

test('Sicherheit: schreibende Funktion ohne Ack -> kein Ziel-Fetch; mit Ack kontrolliert', async () => {
  installTemplate(writeTemplate());
  const body = {
    templateId: 'preview-exec-write',
    title: 'Write',
    params: { base_url: PUBLIC_URL, api_key: SECRET_KEY, triggers: 'schreib' },
  };
  let res = await call('POST', '/admin/api/capabilities/preview/execute', body);
  assert.equal(res.status, 400, res.text);
  assert.equal(res.json.code, 'dangerous_ack');
  assert.equal(targetCalls.length, 0, 'ohne Ack kein Ziel-Fetch');
  assert.equal(res.text.includes(SECRET_KEY), false);
  assert.match(res.text, /dangerousAck|Bestaetigung|dangerous_ack/i);

  targetHandler = () => jsonResponse({ ok: true });
  res = await call('POST', '/admin/api/capabilities/preview/execute', { ...body, dangerousAck: true });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.mode, 'deterministic');
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.method, 'POST');
  assert.equal(targetCalls[0]!.url, `${PUBLIC_URL}/api/write`);
  assert.equal(targetCalls[0]!.headers['X-API-Key'], SECRET_KEY);
  assert.equal(res.json.output, '{"ok":true}');
});

test('Sicherheit: MCP-Funktion (sideEffect read) verlangt Ack, ohne Ack kein MCP-Kontext', async () => {
  installTemplate({
    id: 'preview-exec-mcp',
    version: '1.0.0',
    name: 'MCP',
    summary: 'S',
    description: 'D',
    params: [],
    functions: [
      {
        name: '${cap}_run',
        description: 'MCP',
        template: "{{ mcp.call('tool_x') }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    allowTools: ['fn_${cap}_run'],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        trigger_phrases: ['mcp test'],
        function_ref: '${cap}_run',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic'] },
  });
  const body = { templateId: 'preview-exec-mcp', title: 'MCP', params: {} };
  const res = await call('POST', '/admin/api/capabilities/preview/execute', body);
  assert.equal(res.status, 400, res.text);
  assert.equal(res.json.code, 'dangerous_ack');
  assert.equal(targetCalls.length, 0);
});

test('Sicherheit: Shell-Funktion ohne Ack wird nicht ausgefuehrt, mit Ack kontrolliert', async () => {
  installTemplate(shellTemplate());
  const marker = join(tmpdir(), `preview-exec-shell-${process.pid}-${Date.now()}`);
  const shellManifest = shellTemplate();
  shellManifest.id = 'preview-exec-shell-marker';
  shellManifest.functions![0]!.template = "{{ shell('touch " + marker + "') }}";
  installTemplate(shellManifest);
  const body = {
    templateId: 'preview-exec-shell-marker',
    title: 'Shell',
    params: {},
  };
  let res = await call('POST', '/admin/api/capabilities/preview/execute', body);
  assert.equal(res.status, 400, res.text);
  assert.equal(res.json.code, 'dangerous_ack');
  assert.equal(existsSync(marker), false, 'Shell ohne Ack nicht ausgefuehrt');

  res = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-shell',
    title: 'Shell',
    params: {},
    dangerousAck: true,
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.output, 'shell-ok');
});

test('Sicherheit: LAN-Haken/Ack, Loopback/Metadaten blockiert, kein Secret in Antwort', async () => {
  installTemplate(deterministicTemplate());
  const lanParams = { base_url: LAN_URL, api_key: SECRET_KEY, triggers: 'status' };

  const noHook = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-det',
    title: 'Det',
    params: lanParams,
  });
  assert.equal(noHook.status, 400, noHook.text);
  assert.equal(noHook.json.code, 'preview_invalid');
  assert.match((noHook.json.errors as string[]).join('; '), /allowPrivate|privates Ziel/);
  assert.equal(targetCalls.length, 0);

  const noAck = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-det',
    title: 'Det',
    params: lanParams,
    allowPrivate: ['base_url'],
  });
  assert.equal(noAck.status, 400, noAck.text);
  assert.equal(noAck.json.code, 'dangerous_ack');
  assert.equal(targetCalls.length, 0);

  targetHandler = () => jsonResponse({ status: 'lan-ok' });
  const ok = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-det',
    title: 'Det',
    params: lanParams,
    allowPrivate: ['base_url'],
    dangerousAck: true,
  });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.ok, true);
  assert.equal(ok.json.output, '{"status":"lan-ok"}');
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.url, `${LAN_URL}/api/status`);

  for (const blockedUrl of ['http://127.0.0.1:9000', 'http://169.254.169.254']) {
    targetCalls = [];
    const blocked = await call('POST', '/admin/api/capabilities/preview/execute', {
      templateId: 'preview-exec-det',
      title: 'Det',
      params: { base_url: blockedUrl, api_key: SECRET_KEY, triggers: 'status' },
      allowPrivate: ['base_url'],
      dangerousAck: true,
    });
    assert.equal(blocked.status, 400, `${blockedUrl}: ${blocked.text}`);
    assert.equal(blocked.json.code, 'preview_invalid');
    assert.match((blocked.json.errors as string[]).join('; '), /Loopback|Metadaten/);
    assert.equal(targetCalls.length, 0, `${blockedUrl}: kein Fetch`);
  }
});

test('Secret-Echo in finaler Antwort wird redigiert; Fehlermeldungen ohne Secret/URL', async () => {
  installTemplate(mainTemplate());
  seedGate();
  llmQueue = [
    {
      content: JSON.stringify({
        speech: `Key ${SECRET_KEY} unter ${PUBLIC_URL} gespeichert.`,
      }),
    },
  ];
  const before = dbCounts();
  const res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.output, 'Key [redacted] unter gespeichert.');
  for (const forbidden of [SECRET_KEY, PUBLIC_URL]) {
    assert.equal(res.text.includes(forbidden), false, `Antwort enthaelt ${forbidden} nicht`);
  }
  assert.equal(logLines.join('\n').includes(SECRET_KEY), false);
  assert.equal(logLines.join('\n').includes(PUBLIC_URL), false);
  assert.deepEqual(dbCounts(), before);
});

test('Routing: erste Trigger-Phrase, mehrere Aktionen Treffer, no_action ohne Fallback auf DB-Fremdfaehigkeit', async () => {
  installTemplate({
    id: 'preview-exec-route',
    version: '1.0.0',
    name: 'Route',
    summary: 'S',
    description: 'D',
    params: [],
    functions: [
      {
        name: '${cap}_a',
        description: 'A',
        template: 'Antwort A',
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
      {
        name: '${cap}_b',
        description: 'B',
        template: 'Antwort B',
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    actions: [
      {
        name: '${cap}_a',
        mode: 'deterministic',
        trigger_phrases: ['licht an', 'lichter an'],
        function_ref: '${cap}_a',
        side_effect: 'read',
        enabled: true,
      },
      {
        name: '${cap}_b',
        mode: 'deterministic',
        trigger_phrases: ['licht aus'],
        function_ref: '${cap}_b',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic'] },
  });
  const route = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-route',
    title: 'Route',
    params: {},
  });
  assert.equal(route.status, 200, route.text);
  assert.equal(route.json.input, 'licht an');
  assert.equal(route.json.output, 'Antwort A');

  // Fremdfaehigkeit in der DB mit eigenem Ziel: darf nie aufgerufen werden.
  const foreignManifest: PackageManifest = {
    id: 'cap_fremd',
    version: '1.0.0',
    name: 'Fremd',
    summary: 'S',
    description: 'D',
    params: [],
    functions: [
      {
        name: 'fremd_run',
        description: 'Fremd',
        template: "{{ http('https://fremd.example/geheim') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    actions: [
      {
        name: 'fremd',
        mode: 'deterministic',
        trigger_phrases: ['fremd start'],
        function_ref: 'fremd_run',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic'] },
  };
  installPackage(structuredClone(foreignManifest), {
    source: 'registry',
    registryUrl: null,
    capability: {
      templateId: 'fremd-template',
      title: 'Fremd',
      rules: { ...BASE_RULES, modes: ['deterministic'] },
      snapshot: structuredClone(foreignManifest),
    },
  });
  installTemplate({
    id: 'preview-exec-noaction',
    version: '1.0.0',
    name: 'Ohne Treffer',
    summary: 'S',
    description: 'D',
    params: [],
    functions: [
      {
        name: '${cap}_x',
        description: 'X',
        template: 'X',
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
      {
        name: '${cap}_y',
        description: 'Y',
        template: 'Y',
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    actions: [
      {
        name: '${cap}_x',
        mode: 'deterministic',
        function_ref: '${cap}_x',
        side_effect: 'read',
        enabled: true,
      },
      {
        name: '${cap}_y',
        mode: 'deterministic',
        function_ref: '${cap}_y',
        side_effect: 'read',
        enabled: true,
      },
    ],
    rules: { ...BASE_RULES, modes: ['deterministic'] },
  });
  targetCalls = [];
  const before = dbCounts();
  const noAction = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-noaction',
    title: 'Ohne Treffer',
    params: {},
  });
  assert.equal(noAction.status, 400, noAction.text);
  assert.equal(noAction.json.code, 'no_action');
  assert.match(String(noAction.json.error), /Kein passender Vorgang/);
  assert.equal(targetCalls.length, 0, 'kein Fallback auf DB-Fremdfaehigkeit/Agent');
  const noActionResult = await call('POST', '/admin/api/capabilities/preview/execute', {
    templateId: 'preview-exec-noaction',
    title: 'Ohne Treffer',
    params: {},
    language: 'en',
  });
  assert.equal(noActionResult.status, 400, noActionResult.text);
  assert.equal(noActionResult.json.code, 'no_action');
  assert.match(String(noActionResult.json.error), /No matching action/);
  assert.equal(targetCalls.length, 0);
  assert.deepEqual(dbCounts(), before, 'keine DB-Aenderung');
});

test('Rate-Limit 429 preview_rate_limited und Tool-Budget', async () => {
  installTemplate(deterministicTemplate());
  targetHandler = () => jsonResponse({ status: 'ok' });
  const body = {
    templateId: 'preview-exec-det',
    title: 'Det',
    params: { base_url: PUBLIC_URL, api_key: SECRET_KEY, triggers: 'status' },
  };
  for (let i = 0; i < 10; i++) {
    const ok = await call('POST', '/admin/api/capabilities/preview/execute', body);
    assert.equal(ok.status, 200, `Lauf ${i + 1}: ${ok.text}`);
  }
  assert.equal(targetCalls.length, 10);
  const limited = await call('POST', '/admin/api/capabilities/preview/execute', {
    ...body,
    language: 'en',
  });
  assert.equal(limited.status, 429, limited.text);
  assert.equal(limited.json.code, 'preview_rate_limited');
  assert.match(String(limited.json.error), /Too many preview executions/);
  assert.equal(targetCalls.length, 10, 'kein weiterer Ziel-Fetch bei 429');

  resetRateLimitsForTests();
  cleanupDb();
  installTemplate(mainTemplate());
  seedGate();
  llmQueue = [
    {
      content: null,
      toolCalls: [
        { id: 'b1', name: 'fn_test_system', args: '{}' },
        { id: 'b2', name: 'fn_test_system', args: '{}' },
      ],
    },
    { content: JSON.stringify({ speech: 'Budget geprueft.' }) },
  ];
  targetHandler = () => jsonResponse({ Version: '2.19.0' });
  targetCalls = [];
  const budgetRes = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(budgetRes.status, 200, budgetRes.text);
  assert.equal(budgetRes.json.output, 'Budget geprueft.');
  assert.equal(targetCalls.length, 1, 'Funktionsbudget 1 begrenzt auf einen echten Aufruf');
  const tools = budgetRes.json.tools as { name: string; ok: boolean }[];
  assert.equal(tools.length, 2);
  assert.equal(tools.filter((t) => t.ok).length, 1);
});

test('Gesamt-Rundenlimit: Engine-Limit fuehrt zu sauberem Fehler ohne Persistenz', async () => {
  installTemplate(mainTemplate({ budget: 5 }));
  seedGate();
  setSetting('max_tool_iterations', '2');
  llmQueue = [
    toolReply('l1', 'fn_test_system', {}),
    toolReply('l2', 'fn_test_system', {}),
  ];
  targetHandler = () => jsonResponse({ Version: '2.19.0' });
  const before = dbCounts();
  const res = await call('POST', '/admin/api/capabilities/preview/execute', mainBody());
  assert.equal(res.status, 502, res.text);
  assert.equal(res.json.code, 'preview_loop_limit');
  assert.equal(targetCalls.length, 1);
  assert.deepEqual(dbCounts(), before);
});
