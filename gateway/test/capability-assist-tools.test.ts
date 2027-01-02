// KI-Ausfuellhilfe mit begrenztem Read-only-Testwerkzeug: Happy Path,
// Entscheidungstabelle ohne Ziel-Fetch, Budgets/Protokoll, Rate-Limits,
// Secret-Redaktion/Echo-Schutz, Funktionen-Vorschlag und Shell-Grenze.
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

process.env.ADMIN_TOKEN = 'assist-tools-admin';
process.env.API_TOKEN = 'assist-tools-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'assist-tools-llm-key';
process.env.LLM_MODEL = 'assist-tools-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb } = await import('../src/db/schema.js');
const { getDb } = await import('../src/db.js');
const { setSetting, deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage, parseStoredManifest } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { setLogSink } = await import('../src/core/logger.js');
const { LLM_CHECK_VERSION, computeLlmFingerprint } = await import('../src/core/llmCheck.js');
const { resetRateLimitsForTests, checkRateLimit } = await import('../src/rateLimit.js');
const { resetHttpCacheForTests } = await import('../src/core/httpCache.js');
const { hasBlockedSideEffectStep } = await import('../src/core/capabilityTestRun.js');
const { getCapabilityAssistSpec, runCapabilityAssist } = await import('../src/core/capabilityAssist.js');

closeDb();
initDb(tmpDb('capability-assist-tools'), true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'assist-tools-model';
const ADMIN = 'assist-tools-admin';
const SECRET_KEY = 'SECRET-API-KEY-123';
const LAN_URL = 'http://192.168.1.10:9000';
const PUBLIC_URL = 'https://portainer.example';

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
  | { error: { name: string; message: string } };

let llmQueue: LlmReply[] = [];
let llmCalls: { url: string; body: Record<string, unknown> }[] = [];
let targetCalls: { url: string; method: string; headers: Record<string, string> }[] = [];
let targetHandler: (url: string, init?: RequestInit) => Response | Promise<Response> = () =>
  jsonResponse({});

function fakeLlmResponse(reply: LlmReply): Response {
  if ('error' in reply) {
    const err = new Error(reply.error.message);
    err.name = reply.error.name;
    throw err;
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

function resetStubs(replies: LlmReply[] = []): void {
  llmQueue = [...replies];
  llmCalls = [];
  targetCalls = [];
  targetHandler = () => jsonResponse({});
}

function toolReply(id: string, name: string, args: unknown): LlmReply {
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

function toolCall(id: string, functionName: string, args?: unknown): LlmToolCall {
  return {
    id,
    name: 'test_capability_function',
    args: JSON.stringify(args === undefined ? { functionName } : { functionName, args }),
  };
}

function installTemplate(manifest: PackageManifest): void {
  installPackage(structuredClone(manifest), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
  });
}

function seedGate(): void {
  setSetting(
    'llm_check_result',
    JSON.stringify({
      version: LLM_CHECK_VERSION,
      model: MODEL,
      fingerprint: computeLlmFingerprint(MODEL, BASE_URL),
      testedAt: '2027-01-01T00:00:00.000Z',
      passed: true,
      score: 5,
      results: [],
    })
  );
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
};

function portainerManifest(): PackageManifest {
  return {
    id: 'portainer',
    version: '1.5.0',
    name: 'Portainer',
    summary: 'Portainer',
    description: 'Portainer',
    params: [
      { key: 'base_url', label: 'Portainer-URL', type: 'url', scope: 'capability', required: true },
      {
        key: 'api_key',
        label: 'Portainer API-Key',
        type: 'password',
        secret: true,
        scope: 'capability',
        required: true,
      },
      {
        key: 'endpoint_id',
        label: 'Endpoint-ID',
        type: 'text',
        scope: 'capability',
        required: true,
        default: '1',
      },
      {
        key: 'triggers',
        label: 'Auslöser',
        type: 'text',
        scope: 'capability',
        required: true,
        default: 'portainer',
      },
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
        description: 'Systemstatus (Version, Instanz-ID)',
        template:
          "{%- set d = http('${cap}_api:/api/system/status') -%}Version {{ d.Version if d else '?' }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
      {
        name: '${cap}_containers',
        description: 'Container auf der Portainer-Umgebung',
        template:
          "{{ http('${cap}_api:/api/endpoints/' ~ (args.endpoint or ${endpoint_id}) ~ '/docker/containers/json?all=1') | dump }}",
        parameters: { type: 'object', properties: { endpoint: { type: 'number' } } },
        sideEffect: 'read',
      },
      {
        name: '${cap}_container_inspect',
        description: 'Details zu einem Container',
        template: "{{ http('${cap}_api:/api/containers/' ~ args.id) | dump }}",
        parameters: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        },
        sideEffect: 'read',
      },
      {
        name: '${cap}_post',
        description: 'POST-Funktion',
        template: "{{ http.request('${cap}_api', '/api/x', { method: 'POST', body: { a: 1 } }) | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
      {
        name: '${cap}_write',
        description: 'Schreibfunktion',
        template: "{{ http('${cap}_api:/api/x') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'write',
      },
    ],
    allowTools: ['fn_${cap}_system'],
    rules: BASE_RULES,
  };
}

const SHELL_TEMPLATE: PackageManifest = {
  id: 'shell-command',
  version: '1.1.2',
  name: 'Shell-Aufrufe',
  summary: 'Shell',
  description: 'Shell',
  params: [
    { key: 'description', label: 'Beschreibung', type: 'text', required: true, scope: 'capability' },
    { key: 'command', label: 'Shell-Befehl', type: 'command', required: true, scope: 'capability' },
    { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
  ],
  rules: {
    write: true,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: true,
    modes: ['deterministic', 'hybrid'],
  },
  functions: [
    {
      name: '${cap}_run',
      description: '${description}',
      template: "{{ shell('${command}') }}",
      parameters: { type: 'object', properties: {} },
      inventory_prompt: '${description}',
      budget: 1,
      sideEffect: 'write',
    },
  ],
  allowTools: ['fn_${cap}_run'],
};

function weatherManifest(): PackageManifest {
  return {
    id: 'open-meteo-wetter',
    version: '1.0.0',
    name: 'Open-Meteo Wetter',
    summary: 'Wetter',
    description: 'Wetter',
    params: [
      {
        key: 'latitude',
        label: 'Breitengrad',
        type: 'number',
        scope: 'capability',
        required: true,
        default: '52.52',
        minimum: -90,
        maximum: 90,
      },
      {
        key: 'longitude',
        label: 'Längengrad',
        type: 'number',
        scope: 'capability',
        required: true,
        default: '13.405',
        minimum: -180,
        maximum: 180,
      },
      { key: 'timezone', label: 'Zeitzone', type: 'text', scope: 'capability', default: 'auto' },
      { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability', required: true },
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability', required: true },
      {
        key: 'attribution',
        label: 'Quellenangabe',
        type: 'text',
        scope: 'capability',
        default: 'Quelle: Open-Meteo.com (CC BY 4.0)',
      },
      {
        key: 'forecast_days',
        label: 'Vorhersage-Tage',
        type: 'number',
        scope: 'capability',
        default: '3',
        minimum: 1,
        maximum: 3,
        integer: true,
      },
    ],
    functions: [
      {
        name: '${cap}_run',
        description: '${description}',
        template:
          "{{ http('https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&timezone=${timezone}&forecast_days=${forecast_days}') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    rules: BASE_RULES,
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
    if (init?.headers && typeof init.headers === 'object') {
      for (const [key, value] of Object.entries(init.headers as Record<string, string>)) {
        headers[key] = String(value);
      }
    }
    targetCalls.push({ url, method, headers });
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
  config.llm.apiKey = 'assist-tools-llm-key';
  config.llm.model = MODEL;
  cleanupDb();
  resetRateLimitsForTests();
  resetHttpCacheForTests();
  resetStubs();
  deleteSetting('llm_check_result');
  deleteSetting('ui_language');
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

function baseContext(params: Record<string, string> = {}, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    params: {
      base_url: PUBLIC_URL,
      api_key: SECRET_KEY,
      endpoint_id: '1',
      ...params,
    },
    ...extra,
  };
}

function assistBody(context?: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'portainer',
    wish: 'Zeige mir die Container',
    current: { title: 'Alt', triggers: 'alt' },
    ...(context !== undefined ? { context } : {}),
    ...extra,
  };
}

const PORTAINER_FINAL = {
  ok: true,
  title: 'Container-Status',
  triggers: 'container, container status',
  functions: ['${cap}_containers', '${cap}_container_inspect'],
  explanation: 'Liest Container aus Portainer.',
  warnings: [],
};

function llmRequestText(): string {
  return JSON.stringify(llmCalls.map((entry) => entry.body));
}

function toolResultsOf(requestBody: Record<string, unknown>): Record<string, unknown>[] {
  const messages = (requestBody.messages ?? []) as { role?: string; content?: string | null }[];
  return messages
    .filter((m) => m.role === 'tool' && typeof m.content === 'string')
    .map((m) => JSON.parse(m.content as string) as Record<string, unknown>);
}

function toolIdsOf(requestBody: Record<string, unknown>): string[] {
  const messages = (requestBody.messages ?? []) as { role?: string; tool_call_id?: string }[];
  return messages.filter((m) => m.role === 'tool').map((m) => String(m.tool_call_id ?? ''));
}

test('Happy Path Portainer LAN+Ack: 2 GETs, Redaktion, Secret-freie LLM-Requests/Response, functions Create-Format', async () => {
  installTemplate(portainerManifest());
  seedGate();
  llmQueue = [
    {
      content: null,
      toolCalls: [
        toolCall('call_1', '${cap}_containers'),
        toolCall('call_2', '${cap}_container_inspect', { id: 'abc123' }),
      ],
    },
    { content: JSON.stringify(PORTAINER_FINAL) },
  ];
  targetHandler = (url) => {
    if (url.includes('/docker/containers/json')) {
      return jsonResponse({
        containers: [
          { Id: 'abc123', Names: ['/web'], SecretEcho: SECRET_KEY, UrlEcho: LAN_URL },
        ],
      });
    }
    return jsonResponse({ Id: 'abc123', Name: '/web' });
  };
  const beforeCounts = JSON.stringify(getDb().prepare('SELECT count(*) AS c FROM packages').get());

  const res = await call(
    'POST',
    '/admin/api/capabilities/assist',
    assistBody(baseContext({ base_url: LAN_URL }, { allowPrivate: ['base_url'], dangerousAck: true }))
  );
  assert.equal(res.status, 200, res.text);
  const suggestion = res.json.suggestion as { functions?: string[] };
  assert.deepEqual(suggestion.functions, PORTAINER_FINAL.functions);
  const testRuns = res.json.testRuns as { functionName: string; ok: boolean; code?: string }[];
  assert.deepEqual(testRuns, [
    { functionName: '${cap}_containers', ok: true },
    { functionName: '${cap}_container_inspect', ok: true },
  ]);
  assert.equal(res.json.explanation, PORTAINER_FINAL.explanation);

  assert.equal(targetCalls.length, 2);
  assert.equal(targetCalls[0]!.method, 'GET');
  assert.equal(targetCalls[1]!.method, 'GET');
  assert.equal(targetCalls[0]!.url, `${LAN_URL}/api/endpoints/1/docker/containers/json?all=1`);
  assert.equal(targetCalls[1]!.url, `${LAN_URL}/api/containers/abc123`);
  assert.equal(targetCalls[0]!.headers['X-API-Key'], SECRET_KEY);

  const secondReq = llmCalls[1]!.body;
  const toolResults = toolResultsOf(secondReq);
  assert.equal(toolResults.length, 2);
  assert.equal(toolResults[0]!.ok, true);
  assert.equal(toolResults[0]!.truncated, false);
  assert.match(String(toolResults[0]!.output), /\[redacted\]/);
  assert.equal(String(toolResults[0]!.output).includes(SECRET_KEY), false);
  assert.equal(String(toolResults[0]!.output).includes(LAN_URL), false);

  const allReqs = llmRequestText();
  for (const forbidden of ['api_key', 'base_url', 'endpoint_id', SECRET_KEY, LAN_URL]) {
    assert.equal(allReqs.includes(forbidden), false, `LLM-Request enthaelt ${forbidden} nicht`);
  }
  for (const forbidden of ['api_key', 'base_url', 'endpoint_id', SECRET_KEY, LAN_URL, 'Sehr geheimer Body']) {
    assert.equal(res.text.includes(forbidden), false, `Antwort enthaelt ${forbidden} nicht`);
  }
  assert.equal(existsSync(join(tmpdir(), 'capability-assist-marker-never')), false);
  assert.equal(
    JSON.stringify(getDb().prepare('SELECT count(*) AS c FROM packages').get()),
    beforeCounts,
    'keine DB-Aenderung durch /assist'
  );
  const logs = logLines.join('\n');
  assert.match(logs, /Capability-Assist/);
  assert.match(logs, /toolCalls=2/);
  for (const forbidden of [SECRET_KEY, LAN_URL, 'Zeige mir die Container', 'Sehr geheimer Body']) {
    assert.equal(logs.includes(forbidden), false, `Log enthaelt ${forbidden} nicht`);
  }

  // suggestion.functions ist im Create-Format des Anlege-Endpunkts verwendbar.
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: 'portainer',
    title: 'Container-Status',
    params: {
      base_url: PUBLIC_URL,
      api_key: 'create-secret-key',
      endpoint_id: '1',
      triggers: 'container, container status',
    },
    functions: suggestion.functions,
  });
  assert.equal(created.status, 200, created.text);
});

test('Wetter: Testwerkzeug sparsam nutzbar, Koordinaten aus current/context, kein Secret im Request', async () => {
  installTemplate(weatherManifest());
  seedGate();
  llmQueue = [
    toolReply('w1', 'test_capability_function', { functionName: '${cap}_run' }),
    {
      content: JSON.stringify({
        ok: true,
        title: 'Wetter in München',
        description: 'Aktuelles Wetter in München',
        triggers: 'wetter, wetter münchen',
        latitude: '48.137',
        longitude: '11.575',
        timezone: 'Europe/Berlin',
        attribution: 'Quelle: Open-Meteo.com (CC BY 4.0)',
        explanation: 'Wetterabfrage für München.',
        warnings: [],
      }),
    },
  ];
  targetHandler = () =>
    jsonResponse({
      current: { temperature_2m: 12.5, weather_code: 0, wind_speed_10m: 5, relative_humidity_2m: 50 },
      daily: {},
    });
  const res = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'open-meteo-wetter',
    wish: 'Wetter in München',
    current: {
      title: 'Alt',
      latitude: '48.137',
      longitude: '11.575',
      timezone: 'Europe/Berlin',
      description: 'Wetter München',
      triggers: 'wetter',
    },
    context: { params: { forecast_days: '2' } },
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(targetCalls.length, 1);
  assert.equal(targetCalls[0]!.method, 'GET');
  assert.match(targetCalls[0]!.url, /api\.open-meteo\.com/);
  assert.match(targetCalls[0]!.url, /latitude=48\.137/);
  assert.match(targetCalls[0]!.url, /longitude=11\.575/);
  assert.match(targetCalls[0]!.url, /forecast_days=2/);
  const toolResults = toolResultsOf(llmCalls[1]!.body);
  assert.equal(toolResults[0]!.ok, true);
  assert.match(llmCalls[0]!.body.messages ? JSON.stringify(llmCalls[0]!.body.messages) : '', /"role":"system"/);
  const systemPrompt = (llmCalls[0]!.body.messages as { role: string; content: string }[])[0]!.content;
  assert.match(systemPrompt, /test_capability_function/);
  assert.match(systemPrompt, /4 GET/);
  assert.equal(systemPrompt.includes('forecast_days'), false);
  assert.match(JSON.stringify(res.json), /Wetter in München/);
});

test('Shell-Vorlage: tools nie gesendet, kein runShell, Tool-Aufruf wird abgelehnt', async () => {
  installTemplate(SHELL_TEMPLATE);
  seedGate();
  const marker = join(tmpdir(), `assist-shell-marker-${process.pid}-${Date.now()}`);
  const command = `touch ${marker}`;
  const finalShell = {
    ok: true,
    title: 'Marker',
    description: 'Legt eine Markerdatei an',
    command,
    triggers: 'marker, datei',
    explanation: 'Legt eine Datei an.',
    warnings: [],
  };
  llmQueue = [
    toolReply('s1', 'test_capability_function', { functionName: '${cap}_run' }),
    { content: JSON.stringify(finalShell) },
  ];
  const res = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish: 'Lege eine Datei an',
    current: {},
    context: { params: {} },
    dangerousAck: true,
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(existsSync(marker), false, 'Shell-Befehl darf nicht ausgefuehrt werden');
  assert.equal(targetCalls.length, 0);
  assert.equal(llmCalls.length, 2);
  for (const entry of llmCalls) assert.equal('tools' in entry.body, false);
  const toolResults = toolResultsOf(llmCalls[1]!.body);
  assert.equal(toolResults[0]!.code, 'tool_not_allowed');
  const systemPrompt = (llmCalls[0]!.body.messages as { role: string; content: string }[])[0]!.content;
  assert.match(systemPrompt, /nicht automatisch ausgefuehrt/);
  assert.equal(systemPrompt.includes('test_capability_function'), false);
});

test('Entscheidungstabelle Negativzellen: jeweils 0 Ziel-Fetches und passender Fehlercode', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const final = JSON.stringify({
    ok: true,
    title: 'T',
    triggers: 't',
    functions: ['${cap}_system'],
    explanation: 'E',
    warnings: [],
  });

  const runNegative = async (
    label: string,
    reply: LlmReply,
    expectedCode: string,
    body: unknown = assistBody(baseContext())
  ): Promise<Res> => {
    resetRateLimitsForTests();
    resetStubs([reply, { content: final }]);
    const res = await call('POST', '/admin/api/capabilities/assist', body);
    assert.equal(res.status, 200, `${label}: ${res.text}`);
    assert.equal(targetCalls.length, 0, `${label}: kein Ziel-Fetch`);
    const toolResults = toolResultsOf(llmCalls[1]!.body);
    assert.equal(toolResults.length, 1, `${label}: genau eine Tool-Antwort`);
    assert.equal(toolResults[0]!.code, expectedCode, `${label}: ${JSON.stringify(toolResults[0])}`);
    assert.equal(String(toolResults[0]!.message ?? '').includes(SECRET_KEY), false, `${label}: kein Secret`);
    return res;
  };

  // Halluzinierter Toolname -> tool_not_allowed
  await runNegative(
    'fremdes Tool',
    toolReply('n1', 'shell_exec', { command: 'id' }),
    'tool_not_allowed'
  );

  // Funktion nicht im effektiven Umfang -> function_not_allowed (unbekannt und abgewaehlt)
  await runNegative(
    'unbekannte Funktion',
    toolReply('n2', 'test_capability_function', { functionName: 'gibt_es_nicht' }),
    'function_not_allowed'
  );
  await runNegative(
    'nicht ausgewaehlte Funktion',
    toolReply('n3', 'test_capability_function', { functionName: '${cap}_containers' }),
    'function_not_allowed',
    assistBody(baseContext({}, { functions: ['${cap}_system'] }))
  );

  // Ungueltige Argumente -> invalid_args (verschiedene Dimensionen)
  const invalidArgsReplies: { label: string; reply: LlmReply }[] = [
    { label: 'kein JSON', reply: toolReply('a1', 'test_capability_function', '{kein json') },
    {
      label: 'fehlende Pflicht',
      reply: toolReply('a2', 'test_capability_function', { functionName: '${cap}_container_inspect' }),
    },
    {
      label: 'leere Pflicht',
      reply: toolReply('a3', 'test_capability_function', {
        functionName: '${cap}_container_inspect',
        args: { id: '   ' },
      }),
    },
    {
      label: 'unbekanntes Argument',
      reply: toolReply('a4', 'test_capability_function', {
        functionName: '${cap}_containers',
        args: { nope: 'x' },
      }),
    },
    {
      label: 'Nicht-String-Argument',
      reply: toolReply('a5', 'test_capability_function', {
        functionName: '${cap}_containers',
        args: { endpoint: 1 },
      }),
    },
    {
      label: 'zu grosse Args',
      reply: toolReply('a6', 'test_capability_function', {
        functionName: '${cap}_containers',
        args: { endpoint: 'x'.repeat(2049) },
      }),
    },
    {
      label: 'unbekanntes Top-Level-Feld',
      reply: toolReply('a7', 'test_capability_function', {
        functionName: '${cap}_system',
        extra: 'x',
      }),
    },
    {
      label: 'fehlender Funktionsname',
      reply: toolReply('a8', 'test_capability_function', {}),
    },
  ];
  for (const item of invalidArgsReplies) {
    await runNegative(item.label, item.reply, 'invalid_args');
  }

  // Nicht read-only/GET -> function_not_testable
  await runNegative('POST-Funktion', toolReply('n4', 'test_capability_function', { functionName: '${cap}_post' }), 'function_not_testable');
  await runNegative('write-Funktion', toolReply('n5', 'test_capability_function', { functionName: '${cap}_write' }), 'function_not_testable');

  // Verbindungsdaten fehlen/ungueltig -> invalid_connection_params
  const badConnections: { label: string; params: Record<string, string> }[] = [
    { label: 'fehlende Pflicht', params: {} },
    { label: 'leerer Key', params: { base_url: PUBLIC_URL, api_key: '' } },
    { label: 'ungueltige URL', params: { base_url: 'keine-url', api_key: SECRET_KEY } },
    { label: 'Loopback', params: { base_url: 'http://127.0.0.1:9000', api_key: SECRET_KEY } },
    { label: 'Metadaten', params: { base_url: 'http://169.254.169.254', api_key: SECRET_KEY } },
    { label: 'falsches Schema', params: { base_url: 'ftp://portainer.example', api_key: SECRET_KEY } },
  ];
  for (const item of badConnections) {
    await runNegative(
      item.label,
      toolReply('c1', 'test_capability_function', { functionName: '${cap}_system' }),
      'invalid_connection_params',
      assistBody({ params: item.params })
    );
  }

  // Privates Ziel ohne allowPrivate -> lan_not_allowed (auch mit Ack)
  const lanDenied = await runNegative(
    'LAN ohne Freigabe',
    toolReply('l1', 'test_capability_function', { functionName: '${cap}_system' }),
    'lan_not_allowed',
    assistBody(baseContext({ base_url: LAN_URL }, { dangerousAck: true }))
  );
  assert.ok(
    ((lanDenied.json.warnings as string[]) ?? []).some((w) => /LAN-Freigabe/.test(w)),
    'Server-Warnung bei fehlender LAN-Freigabe'
  );

  // LAN/gefaehrlich ohne Ack -> lan_ack_required (privat mit Freigabe sowie oeffentliche LAN-Freigabe)
  const ackMissing = await runNegative(
    'LAN ohne Ack',
    toolReply('l2', 'test_capability_function', { functionName: '${cap}_system' }),
    'lan_ack_required',
    assistBody(baseContext({ base_url: LAN_URL }, { allowPrivate: ['base_url'] }))
  );
  assert.ok(
    ((ackMissing.json.warnings as string[]) ?? []).some((w) => /Bestaetigung/.test(w)),
    'Server-Warnung bei fehlendem Ack'
  );
  await runNegative(
    'LAN-Freigabe gesetzt ohne Ack',
    toolReply('l3', 'test_capability_function', { functionName: '${cap}_system' }),
    'lan_ack_required',
    assistBody(baseContext({}, { allowPrivate: ['base_url'] }))
  );
});

test('Seiteneffekt-Trace: Shell-/MCP-Steps blockieren, HTTP-Steps nicht', () => {
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.shell', detail: {} }]), true);
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.shell.error', detail: {} }]), true);
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.mcp', detail: {} }]), true);
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.mcp.error', detail: {} }]), true);
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.mcp.dyn', detail: {} }]), true);
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.http' }]), false);
  assert.equal(hasBlockedSideEffectStep([{ ts: 1, step: 'template.http.error' }]), false);
  assert.equal(hasBlockedSideEffectStep([]), false);
});

test('Budget: 10 Tool-Calls in einer Antwort -> max. 4 echte Tests, jede id genau eine Antwort', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const calls = Array.from({ length: 10 }, (_, i) => toolCall(`t${i + 1}`, '${cap}_system'));
  llmQueue = [
    { content: null, toolCalls: calls },
    { content: JSON.stringify({ ...PORTAINER_FINAL, functions: ['${cap}_system'] }) },
  ];
  targetHandler = () => jsonResponse({ Version: '2.19.0' });
  const res = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(res.status, 200, res.text);
  assert.equal(llmCalls.length, 2);
  assert.equal(targetCalls.length, 4, 'maximal 4 echte Netz-Tests');
  const secondBody = llmCalls[1]!.body;
  const ids = toolIdsOf(secondBody);
  assert.equal(ids.length, 10, 'jede tool_call_id bekommt genau eine Tool-Antwort');
  assert.deepEqual(ids, calls.map((c) => c.id));
  const results = toolResultsOf(secondBody);
  for (let i = 0; i < 4; i++) assert.equal(results[i]!.ok, true, `Call ${i + 1} ok`);
  for (let i = 4; i < 10; i++) {
    assert.equal(results[i]!.code, 'tool_budget_exceeded', `Call ${i + 1} Budget`);
  }
  const testRuns = res.json.testRuns as unknown[];
  assert.equal(testRuns.length, 5, 'testRuns hoechstens 5');
  assert.match(logLines.join('\n'), /toolCalls=10/);
});

test('Budget: dauerhafte Tool-Calls -> max. 6 LLM-Calls, Schlussaufruf tool_choice none + tools', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const replies: LlmReply[] = [];
  for (let i = 1; i <= 5; i++) {
    replies.push(toolReply(`p${i}`, 'test_capability_function', { functionName: '${cap}_system' }));
  }
  replies.push({ content: JSON.stringify({ ...PORTAINER_FINAL, functions: ['${cap}_system'] }) });
  llmQueue = replies;
  targetHandler = () => jsonResponse({ Version: '2.19.0' });
  const res = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(res.status, 200, res.text);
  assert.equal(llmCalls.length, 6, 'maximal 6 LLM-Calls');
  assert.equal(targetCalls.length, 4, 'maximal 4 echte Netz-Tests');
  for (let i = 0; i < 5; i++) {
    const body = llmCalls[i]!.body;
    assert.equal('tools' in body, true);
    assert.equal(body.tool_choice, 'auto');
  }
  const lastBody = llmCalls[5]!.body;
  assert.equal('tools' in lastBody, true, 'Tools bleiben im Schlussaufruf');
  assert.equal(lastBody.tool_choice, 'none', 'Schlussaufruf verbietet Tool-Calls');
  for (let i = 1; i < llmCalls.length; i++) {
    const ids = toolIdsOf(llmCalls[i]!.body);
    assert.equal(new Set(ids).size, ids.length, `Request ${i + 1}: keine doppelte Tool-Antwort`);
  }
  const lastResults = toolResultsOf(lastBody);
  const lastForC5 = lastResults[lastResults.length - 1]!;
  assert.equal(lastForC5.code, 'tool_budget_exceeded');
});

test('Zeitbudget injizierbar: knappes Restbudget -> finaler Call mit toolChoice none, Tools bleiben', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const spec = getCapabilityAssistSpec('portainer', 'de');
  assert.ok(spec);
  const stored = getInstalledPackage('portainer');
  assert.ok(stored?.manifest);
  const manifest = parseStoredManifest(stored.manifest);
  assert.ok(manifest);
  let nowValue = 0;
  let fetched = 0;
  llmQueue = [
    toolReply('z1', 'test_capability_function', { functionName: '${cap}_system' }),
    { content: JSON.stringify({ ...PORTAINER_FINAL, functions: ['${cap}_system'] }) },
  ];
  targetHandler = () => {
    fetched++;
    nowValue = 9_900;
    return jsonResponse({ Version: '2.19.0' });
  };
  const outcome = await runCapabilityAssist(
    { templateId: 'portainer', wish: 'Status', current: { title: 'Alt', triggers: 'alt' } },
    spec,
    {
      manifest,
      context: {
        params: { base_url: PUBLIC_URL, api_key: SECRET_KEY, endpoint_id: '1' },
      },
      now: () => nowValue,
      deadlineAt: 10_000,
    }
  );
  assert.equal(outcome.ok, true);
  assert.equal(fetched, 1);
  assert.equal(llmCalls.length, 2);
  assert.equal(llmCalls[0]!.body.tool_choice, 'auto');
  assert.equal(llmCalls[1]!.body.tool_choice, 'none');
  assert.equal('tools' in llmCalls[1]!.body, true);
  assert.equal(llmCalls[1]!.body.max_tokens, 2000);
});

test('Ungueltige Final-Antwort: 1 Repair, dann 502 assist_invalid_response; Timeout -> 502 assist_llm_error ohne Retry', async () => {
  installTemplate(portainerManifest());
  seedGate();
  resetStubs([{ content: 'kein JSON' }, { content: 'kein JSON' }]);
  const invalid = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(invalid.status, 502, invalid.text);
  assert.equal(invalid.json.code, 'assist_invalid_response');
  assert.equal(llmCalls.length, 2);
  assert.equal(targetCalls.length, 0);
  const repairMsgs = (llmCalls[1]!.body.messages as { role: string; content: string }[]);
  assert.equal(repairMsgs[repairMsgs.length - 1]!.role, 'user');
  assert.match(repairMsgs[repairMsgs.length - 1]!.content, /ungueltig/);

  resetRateLimitsForTests();
  resetStubs([{ error: { name: 'TimeoutError', message: 'timeout GEHEIMER-PROVIDERTEXT' } }]);
  const timeout = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(timeout.status, 502, timeout.text);
  assert.equal(timeout.json.code, 'assist_llm_error');
  assert.equal(llmCalls.length, 1, 'kein Retry bei Timeout');
  assert.equal(targetCalls.length, 0);
  assert.equal(timeout.text.includes('GEHEIMER-PROVIDERTEXT'), false);
  assert.equal(logLines.join('\n').includes('GEHEIMER-PROVIDERTEXT'), false);
});

test('Secret-Echo-Schutz: 1 Repair mit neutralem Grund ohne Wert in Prompt/Log/Response, doppelt -> 502', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const echo = JSON.stringify({
    ok: true,
    title: 'Titel',
    triggers: 'container',
    functions: ['${cap}_system'],
    explanation: `Key ${SECRET_KEY} unter ${PUBLIC_URL}`,
    warnings: [],
  });
  resetStubs([{ content: echo }, { content: JSON.stringify({ ...PORTAINER_FINAL, functions: ['${cap}_system'] }) }]);
  const repaired = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(repaired.status, 200, repaired.text);
  assert.equal(llmCalls.length, 2);
  assert.equal(targetCalls.length, 0);
  const repairMessages = llmCalls[1]!.body.messages as { role: string; content: string }[];
  const secondRequest = JSON.stringify(repairMessages);
  assert.equal(secondRequest.includes(SECRET_KEY), false, 'Secret nie im Repair-Prompt');
  assert.equal(secondRequest.includes(PUBLIC_URL), false, 'URL nie im Repair-Prompt');
  assert.match(repairMessages[repairMessages.length - 1]!.content, /geschuetzte Verbindungsdaten/);
  assert.equal(repaired.text.includes(SECRET_KEY), false);
  assert.equal(repaired.text.includes(PUBLIC_URL), false);
  assert.equal(logLines.join('\n').includes(SECRET_KEY), false);
  assert.equal(logLines.join('\n').includes(PUBLIC_URL), false);

  resetRateLimitsForTests();
  resetStubs([{ content: echo }, { content: echo }]);
  const failed = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(failed.status, 502, failed.text);
  assert.equal(failed.json.code, 'assist_invalid_response');
  assert.equal(llmCalls.length, 2);
  assert.equal(failed.text.includes(SECRET_KEY), false);
  assert.equal(failed.text.includes(PUBLIC_URL), false);
  assert.equal(logLines.join('\n').includes(SECRET_KEY), false);
  assert.equal(logLines.join('\n').includes(PUBLIC_URL), false);
});

test('Rate-Limit aussen: 10/min -> 429 assist_rate_limited DE/EN, kein 11. Modellaufruf', async () => {
  installTemplate(portainerManifest());
  seedGate();
  setSetting('ui_language', 'de');
  resetStubs(Array.from({ length: 10 }, () => ({ content: JSON.stringify(PORTAINER_FINAL) })));
  for (let i = 0; i < 10; i++) {
    const res = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
    assert.equal(res.status, 200, `Call ${i + 1}: ${res.text}`);
  }
  const llmCallsBeforeDe = llmCalls.length;
  assert.equal(llmCallsBeforeDe, 10);
  const limitedDe = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
  assert.equal(limitedDe.status, 429, limitedDe.text);
  assert.equal(limitedDe.json.code, 'assist_rate_limited');
  assert.match(String(limitedDe.json.error), /Zu viele KI-Anfragen/);
  assert.equal(llmCalls.length, llmCallsBeforeDe, '11. Call erreicht das Modell nicht');

  resetRateLimitsForTests();
  setSetting('ui_language', 'en');
  resetStubs(Array.from({ length: 10 }, () => ({ content: JSON.stringify(PORTAINER_FINAL) })));
  for (let i = 0; i < 10; i++) {
    const res = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
    assert.equal(res.status, 200, `EN Call ${i + 1}: ${res.text}`);
  }
  const llmCallsBeforeEn = llmCalls.length;
  assert.equal(llmCallsBeforeEn, 10);
  const limitedEn = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
  assert.equal(limitedEn.status, 429, limitedEn.text);
  assert.equal(limitedEn.json.code, 'assist_rate_limited');
  assert.match(String(limitedEn.json.error), /Too many AI requests/);
  assert.equal(llmCalls.length, llmCallsBeforeEn, '11. EN-Call erreicht das Modell nicht');
});

test('Rate-Limit innen: capability-assist-test 30/min getrennt vom manuellen Bucket', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const now = Date.now();
  for (let i = 0; i < 30; i++) {
    assert.equal(checkRateLimit('capability-assist-test', now, 60_000, 30), true);
  }
  assert.equal(checkRateLimit('capability-assist-test', now, 60_000, 30), false);
  assert.equal(checkRateLimit('capability-preview-function', now, 60_000, 20), true, 'manueller Bucket getrennt');

  llmQueue = [
    toolReply('r1', 'test_capability_function', { functionName: '${cap}_system' }),
    { content: JSON.stringify({ ...PORTAINER_FINAL, functions: ['${cap}_system'] }) },
  ];
  const res = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(res.status, 200, res.text);
  assert.equal(targetCalls.length, 0, 'kein Ziel-Fetch bei Rate-Limit');
  const toolResults = toolResultsOf(llmCalls[1]!.body);
  assert.equal(toolResults[0]!.code, 'tool_budget_exceeded');
});

test('Fallback ohne context: kein tools, alte Antwortform, Modell ohne Tool-Nutzung', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const oldReply = {
    ok: true,
    title: 'Alt-Titel',
    triggers: 'container',
    explanation: 'Alt.',
    warnings: [],
  };
  resetStubs([{ content: JSON.stringify(oldReply) }]);
  const fallback = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
  assert.equal(fallback.status, 200, fallback.text);
  assert.deepEqual(fallback.json, {
    suggestion: { title: 'Alt-Titel', triggers: 'container' },
    explanation: 'Alt.',
    warnings: [],
  });
  assert.equal(llmCalls.length, 1);
  assert.equal('tools' in llmCalls[0]!.body, false);
  const userMessage = (llmCalls[0]!.body.messages as { role: string; content: string }[])[1]!;
  assert.equal(userMessage.content, JSON.stringify({ wunsch: 'Zeige mir die Container', aktuell: { title: 'Alt', triggers: 'alt' } }));

  resetRateLimitsForTests();
  resetStubs([{ content: JSON.stringify(PORTAINER_FINAL) }]);
  const noTool = await call('POST', '/admin/api/capabilities/assist', assistBody(baseContext()));
  assert.equal(noTool.status, 200, noTool.text);
  assert.equal(llmCalls.length, 1);
  assert.equal(targetCalls.length, 0);
  assert.equal('tools' in llmCalls[0]!.body, true);
  assert.equal(llmCalls[0]!.body.tool_choice, 'auto');
  assert.equal('testRuns' in noTool.json, false, 'ohne Tool-Nutzung kein testRuns');
  assert.deepEqual((noTool.json.suggestion as { functions?: string[] }).functions, PORTAINER_FINAL.functions);
});

test('functions-Validierung: unbekannt/leer/doppelt/Typ -> 1 Repair, dann 502; gueltig -> Suggestion', async () => {
  installTemplate(portainerManifest());
  seedGate();
  const badResponses: unknown[] = [
    { ...PORTAINER_FINAL, functions: ['gibt_es_nicht'] },
    { ...PORTAINER_FINAL, functions: [] },
    { ...PORTAINER_FINAL, functions: ['${cap}_system', '${cap}_system'] },
    { ...PORTAINER_FINAL, functions: '${cap}_system' },
    { ...PORTAINER_FINAL, functions: [1] },
    { ...PORTAINER_FINAL, functions: [''] },
  ];
  for (const bad of badResponses) {
    resetRateLimitsForTests();
    const content = JSON.stringify(bad);
    resetStubs([{ content }, { content }]);
    const res = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
    assert.equal(res.status, 502, content);
    assert.equal(res.json.code, 'assist_invalid_response', content);
    assert.equal(llmCalls.length, 2, content);
    assert.equal(targetCalls.length, 0, content);
    assert.equal(res.text.includes('gibt_es_nicht'), false, 'kein Wert in der Antwort');
  }

  resetRateLimitsForTests();
  resetStubs([
    { content: JSON.stringify({ ...PORTAINER_FINAL, functions: ['nope'] }) },
    { content: JSON.stringify(PORTAINER_FINAL) },
  ]);
  const repaired = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined));
  assert.equal(repaired.status, 200, repaired.text);
  assert.equal(llmCalls.length, 2);
  assert.deepEqual((repaired.json.suggestion as { functions: string[] }).functions, PORTAINER_FINAL.functions);
});

test('Context-/current-Validierung: 400 assist_bad_request, 0 Modellaufrufe', async () => {
  installTemplate(portainerManifest());
  installTemplate(SHELL_TEMPLATE);
  installTemplate(weatherManifest());
  seedGate();
  const cases: { label: string; body: unknown }[] = [
    { label: 'context kein Objekt', body: assistBody('x') },
    { label: 'context unbekanntes Feld', body: assistBody({ ...baseContext(), extra: true }) },
    { label: 'params kein Objekt', body: assistBody({ params: 'x' }) },
    { label: 'params unbekannter Key', body: assistBody({ params: { nope: 'x' } }) },
    { label: 'params Spec-Key triggers', body: assistBody({ params: { triggers: 'x' } }) },
    { label: 'params Wert kein String', body: assistBody({ params: { base_url: 5 } }) },
    { label: 'params URL zu lang', body: assistBody({ params: { base_url: `https://x.example/${'a'.repeat(2001)}` } }) },
    { label: 'functions leer', body: assistBody(baseContext({}, { functions: [] })) },
    { label: 'functions unbekannt', body: assistBody(baseContext({}, { functions: ['gibt_es_nicht'] })) },
    { label: 'functions kein Array', body: assistBody(baseContext({}, { functions: '${cap}_system' })) },
    { label: 'allowPrivate unbekannter Key', body: assistBody(baseContext({}, { allowPrivate: ['triggers'] })) },
    { label: 'allowPrivate kein Array', body: assistBody(baseContext({}, { allowPrivate: 'base_url' })) },
    { label: 'dangerousAck kein Bool', body: assistBody(baseContext({}, { dangerousAck: 'ja' })) },
    { label: 'current.functions kein Array', body: assistBody(undefined, { current: { functions: '${cap}_system' } }) },
    { label: 'current.functions unbekannt', body: assistBody(undefined, { current: { functions: ['nope'] } }) },
    { label: 'current.functions leerer Eintrag', body: assistBody(undefined, { current: { functions: [''] } }) },
    {
      label: 'current.functions bei Weather',
      body: {
        templateId: 'open-meteo-wetter',
        wish: 'Wetter',
        current: { functions: ['${cap}_run'] },
      },
    },
    {
      label: 'current.functions bei Shell',
      body: {
        templateId: 'shell-command',
        wish: 'Shell',
        current: { functions: ['${cap}_run'] },
      },
    },
    {
      label: 'weather context Spec-Key',
      body: {
        templateId: 'open-meteo-wetter',
        wish: 'Wetter',
        current: { latitude: '52.52' },
        context: { params: { latitude: '52.52' } },
      },
    },
  ];
  for (const item of cases) {
    resetStubs([]);
    const res = await call('POST', '/admin/api/capabilities/assist', item.body);
    assert.equal(res.status, 400, `${item.label}: ${res.text}`);
    assert.equal(res.json.code, 'assist_bad_request', item.label);
    assert.equal(llmCalls.length, 0, `${item.label}: kein Modellaufruf`);
  }

  // Gültige current.functions-Auswahl: Request akzeptiert, kein Secret/URL im Request.
  resetRateLimitsForTests();
  resetStubs([{ content: JSON.stringify(oldReplyWithoutFunctions()) }]);
  const okCurrent = await call('POST', '/admin/api/capabilities/assist', assistBody(undefined, {
    current: {
      title: 'Alt',
      triggers: 'alt',
      functions: ['${cap}_system'],
    },
  }));
  assert.equal(okCurrent.status, 200, okCurrent.text);
  assert.equal(llmCalls.length, 1);
  const reqText = JSON.stringify(llmCalls[0]!.body);
  assert.equal(reqText.includes(SECRET_KEY), false);
  assert.equal(reqText.includes('base_url'), false);
  assert.equal(reqText.includes('api_key'), false);
  assert.equal(reqText.includes('endpoint_id'), false);
});

function oldReplyWithoutFunctions(): unknown {
  return {
    ok: true,
    title: 'Alt-Titel',
    triggers: 'container',
    explanation: 'Alt.',
    warnings: [],
  };
}
