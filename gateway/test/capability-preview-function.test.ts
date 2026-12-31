// Live-Verbindungstest fuer Funktionen aus der Faehigkeiten-Vorschau:
// ephemere Verbindungen, GET-Zwang, Fehlerdiagnose, keine DB-Schreibungen,
// keine Secrets/URLs/Traces in Antwort oder Logs.
import { test, before, after, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { promises as dns } from 'node:dns';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PackageManifest } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'preview-fn-admin';
process.env.API_TOKEN = 'preview-fn-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'preview-fn-llm-key';
process.env.LLM_MODEL = 'preview-fn-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb } = await import('../src/db/schema.js');
const { getDb } = await import('../src/db.js');
const { installPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { setLogSink } = await import('../src/core/logger.js');
const { resetRateLimitsForTests } = await import('../src/rateLimit.js');
const { resetHttpCacheForTests } = await import('../src/core/httpCache.js');

const DB_PATH = tmpDb('capability-preview-function');
closeDb();
initDb(DB_PATH, true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
let dnsMock: { mock: { restore(): void } } | null = null;
let logLines: string[] = [];

before(() => {
  globalThis.fetch = (async () => {
    throw new Error('Netz im Test gesperrt');
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = originalFetch;
  setLogSink(undefined);
  dnsMock?.mock.restore();
  server.close();
  closeDb();
});

const BASE_RULES = {
  write: true,
  confirm: true,
  ssml: false,
  askWhenUnsure: true,
  index: false,
  internet: true,
  shell: false,
  modes: ['deterministic', 'llm', 'hybrid'] as ('deterministic' | 'llm' | 'hybrid')[],
  followUp: 'inherit' as const,
  followUpKeywords: [],
};

const MAIN_TEMPLATE: PackageManifest = {
  id: 'preview-fn-main',
  version: '1.0.0',
  name: 'Preview Fn Main',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
    { key: 'endpoint_id', label: 'Endpoint', scope: 'capability', required: true, default: '1' },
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
      template: "{%- set d = http('${cap}_api:/api/system/status') -%}{%- if d -%}Version {{ d.Version }}{%- endif -%}",
      parameters: { type: 'object', properties: {} },
      sideEffect: 'read',
    },
    {
      name: '${cap}_endpoints',
      description: 'Endpunkte',
      template: "{{ http('${cap}_api:/api/endpoints') | dump }}",
      parameters: { type: 'object', properties: {} },
      sideEffect: 'read',
    },
    {
      name: '${cap}_containers',
      description: 'Container',
      template:
        "{{ http('${cap}_api:/api/endpoints/' ~ (args.endpoint or ${endpoint_id}) ~ '/docker/containers/json?all=1') | dump }}",
      parameters: {
        type: 'object',
        properties: { endpoint: { type: 'number' } },
      },
      sideEffect: 'read',
    },
    {
      name: '${cap}_cached',
      description: 'Gecacht',
      template: "{{ http('${cap}_api:/api/cached', 60000) | dump }}",
      parameters: { type: 'object', properties: {} },
      sideEffect: 'read',
    },
    {
      name: '${cap}_inspect',
      description: 'Inspect',
      template: "{{ http('${cap}_api:/api/containers/' ~ args.id) | dump }}",
      parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      sideEffect: 'read',
    },
    {
      name: '${cap}_post',
      description: 'Post',
      template: "{{ http.request('${cap}_api', '/api/x', { method: 'POST', body: { a: 1 } }) | dump }}",
      parameters: { type: 'object', properties: {} },
      sideEffect: 'read',
    },
    {
      name: '${cap}_write',
      description: 'Write',
      template: "{{ http.request('${cap}_api', '/api/x', { method: 'DELETE' }) | dump }}",
      parameters: { type: 'object', properties: {} },
      sideEffect: 'write',
    },
  ],
  allowTools: [
    'fn_${cap}_system',
    'fn_${cap}_endpoints',
    'fn_${cap}_containers',
    'fn_${cap}_cached',
    'fn_${cap}_inspect',
    'fn_${cap}_post',
  ],
  rules: BASE_RULES,
};

const UNSAFE_TEMPLATE: PackageManifest = {
  id: 'preview-fn-unsafe',
  version: '1.0.0',
  name: 'Preview Fn Unsafe',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'base_url', label: 'Base URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'API Key', type: 'password', secret: true, scope: 'capability', required: true },
  ],
  httpConnections: [{ name: '${cap}_api', baseUrl: '${base_url}', headers: { 'X-API-Key': '${api_key}' } }],
  functions: [
    {
      name: '${cap}_read',
      description: 'Read',
      template: "{{ http('${cap}_api:/api/x') | dump }}",
      sideEffect: 'read',
    },
    {
      name: '${cap}_write',
      description: 'Write',
      template: "{{ http('${cap}_api:/api/x') | dump }}",
      sideEffect: 'write',
    },
    {
      name: '${cap}_mcp',
      description: 'MCP',
      template: "{{ mcp.call('tool_x') }}",
      sideEffect: 'read',
    },
    {
      name: '${cap}_shell',
      description: 'Shell',
      template: "{{ shell('echo hi') }}",
      sideEffect: 'read',
    },
  ],
  rules: { ...BASE_RULES, shell: true },
};

function cleanup(): void {
  const db = getDb();
  db.exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM http_connections;
    DELETE FROM logs;
    DELETE FROM actions;
    DELETE FROM tpl_functions;
    DELETE FROM mcp_servers;
  `);
}

function installTemplates(): void {
  installPackage(structuredClone(MAIN_TEMPLATE), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
  });
  installPackage(structuredClone(UNSAFE_TEMPLATE), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    dangerousAck: true,
  });
}

beforeEach(() => {
  cleanup();
  installTemplates();
  resetRateLimitsForTests();
  resetHttpCacheForTests();
  globalThis.fetch = (async () => {
    throw new Error('Netz im Test gesperrt');
  }) as typeof fetch;
  logLines = [];
  setLogSink((line) => {
    logLines.push(line);
  });
  dnsMock = mock.method(dns, 'lookup', async () => [{ address: '203.0.113.5', family: 4 }]) as unknown as {
    mock: { restore(): void };
  };
});

afterEach(() => {
  dnsMock?.mock.restore();
  dnsMock = null;
  setLogSink(undefined);
});

function call(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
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

interface FetchCall {
  url: string;
  init: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    body: null,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function stubFetch(body: unknown, status = 200): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return jsonResponse(body, status);
  }) as typeof fetch;
  return calls;
}

function requestBody(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'preview-fn-main',
    title: 'Test',
    params: {
      base_url: 'https://portainer.example',
      api_key: 'secret-api-key-123',
      endpoint_id: '1',
    },
    ...extra,
  };
}

function unsafeBody(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'preview-fn-unsafe',
    title: 'Unsafe',
    params: {
      base_url: 'https://portainer.example',
      api_key: 'secret-api-key-123',
    },
    dangerousAck: true,
    ...extra,
  };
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
  for (const t of tables) {
    out[t] = (db.prepare(`SELECT count(*) c FROM ${t}`).get() as { c: number }).c;
  }
  return out;
}

test('Erfolg: GET mit X-API-Key-Header, Key bleibt aus Antwort und Logs', async () => {
  const calls = stubFetch({ Version: '2.19.0' });
  const res = await call('POST', '/admin/api/capabilities/preview/function', requestBody({ functionName: 'test_system' }));
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.functionName, 'test_system');
  assert.equal(res.json.output, 'Version 2.19.0');
  assert.equal(typeof res.json.durationMs, 'number');
  assert.equal('error' in res.json, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'https://portainer.example/api/system/status');
  assert.equal(calls[0]!.init.method, 'GET');
  assert.equal((calls[0]!.init.headers as Record<string, string>)['X-API-Key'], 'secret-api-key-123');
  assert.equal(res.text.includes('secret-api-key-123'), false, 'Key nicht in Antwort');
  assert.equal(logLines.join('\n').includes('secret-api-key-123'), false, 'Key nicht in Logs');
  const logs = getDb().prepare('SELECT count(*) c FROM logs').get() as { c: number };
  assert.equal(logs.c, 0, 'kein addLog mit Testinhalten');
});

test('Fehlerdiagnose: 401/403 -> auth_failed, 404 -> not_found, 500 -> http_status ohne Body', async () => {
  const cases: { status: number; code: string }[] = [
    { status: 401, code: 'auth_failed' },
    { status: 403, code: 'auth_failed' },
    { status: 404, code: 'not_found' },
    { status: 500, code: 'http_status' },
  ];
  for (const c of cases) {
    stubFetch({ leak: 'upstream-body-geheim' }, c.status);
    const res = await call(
      'POST',
      '/admin/api/capabilities/preview/function',
      requestBody({ functionName: 'test_endpoints' })
    );
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.ok, false, `status=${c.status}`);
    assert.equal(res.json.output, '');
    const err = res.json.error as { code: string; message: string };
    assert.equal(err.code, c.code, `status=${c.status}`);
    assert.equal(res.text.includes('upstream-body-geheim'), false, 'Upstream-Body nie im Ergebnis');
    if (c.status === 500) assert.match(err.message, /500/);
  }
});

test('Fehlerdiagnose: Timeout -> timeout', async () => {
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const signal = init?.signal;
    await new Promise<never>((_resolve, reject) => {
      const abort = () =>
        reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    });
    throw new Error('unreachable');
  }) as typeof fetch;
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_system' })
  );
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.output, '');
  assert.equal((res.json.error as { code: string }).code, 'timeout');
});

test('Fehlerdiagnose: Netzwerkfehler -> unreachable', async () => {
  globalThis.fetch = (async () => {
    throw new TypeError('fetch failed');
  }) as typeof fetch;
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_system' })
  );
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.ok, false);
  assert.equal(res.json.output, '');
  assert.equal((res.json.error as { code: string }).code, 'unreachable');
});

test('LAN/SSRF: private IP ohne allowPrivate -> Validierungsfehler; DNS ins private Netz -> lan_or_ssrf_blocked', async () => {
  const denied = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({
      functionName: 'test_system',
      params: { base_url: 'http://192.168.1.10:9000', api_key: 'secret-api-key-123', endpoint_id: '1' },
    })
  );
  assert.equal(denied.status, 400, denied.text);
  assert.equal(denied.json.code, 'preview_invalid');
  assert.match((denied.json.errors as string[]).join('; '), /allowPrivate|privates Ziel/);

  stubFetch({ Version: '2.19.0' });
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return jsonResponse({ Version: '2.19.0' });
  }) as typeof fetch;
  dnsMock?.mock.restore();
  dnsMock = mock.method(dns, 'lookup', async () => [{ address: '10.0.0.5', family: 4 }]) as unknown as {
    mock: { restore(): void };
  };
  const blocked = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_system' })
  );
  assert.equal(blocked.status, 200, blocked.text);
  assert.equal(blocked.json.ok, false);
  assert.equal((blocked.json.error as { code: string }).code, 'lan_or_ssrf_blocked');
  assert.equal(calls.length, 0, 'kein Fetch bei privater DNS-Aufloesung');
});

test('LAN/SSRF: private IP mit allowPrivate + Ack erlaubt; fehlender Ack -> 400 dangerous_ack', async () => {
  const privateBody = requestBody({
    functionName: 'test_system',
    params: { base_url: 'http://192.168.1.10:9000', api_key: 'secret-api-key-123', endpoint_id: '1' },
    allowPrivate: ['base_url'],
  });
  const noAck = await call('POST', '/admin/api/capabilities/preview/function', privateBody);
  assert.equal(noAck.status, 400, noAck.text);
  assert.equal(noAck.json.code, 'dangerous_ack');

  dnsMock?.mock.restore();
  dnsMock = mock.method(dns, 'lookup', async () => [{ address: '192.168.1.10', family: 4 }]) as unknown as {
    mock: { restore(): void };
  };
  const calls = stubFetch({ Version: '2.19.0' });
  const ok = await call('POST', '/admin/api/capabilities/preview/function', {
    ...privateBody,
    dangerousAck: true,
  });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.ok, true, ok.text);
  assert.equal(ok.json.output, 'Version 2.19.0');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'http://192.168.1.10:9000/api/system/status');
});

test('Loopback/localhost wird ueber die bestehende URL-Validierung abgelehnt', async () => {
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({
      functionName: 'test_system',
      params: { base_url: 'http://127.0.0.1:9000', api_key: 'secret-api-key-123', endpoint_id: '1' },
    })
  );
  assert.equal(res.status, 400, res.text);
  assert.equal(res.json.code, 'preview_invalid');
  assert.match((res.json.errors as string[]).join('; '), /Loopback/);
});

test('GET-Zwang: POST-Template trotz sideEffect read -> 422, keine Ausfuehrung', async () => {
  const calls = stubFetch({ ok: true });
  const res = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_post' })
  );
  assert.equal(res.status, 422, res.text);
  assert.equal(res.json.code, 'function_not_testable');
  assert.equal(calls.length, 0);
});

test('Schreib-, MCP- und Shell-Funktion -> 422 oder passend nicht testbar; unbekannt -> 404', async () => {
  const calls = stubFetch({ ok: true });
  for (const name of ['unsafe_write', 'unsafe_mcp', 'unsafe_shell']) {
    const res = await call(
      'POST',
      '/admin/api/capabilities/preview/function',
      unsafeBody({ functionName: name })
    );
    assert.equal(res.status, 422, `${name}: ${res.text}`);
    assert.equal(res.json.code, 'function_not_testable', name);
  }
  assert.equal(calls.length, 0);
  const unknown = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_gibt_es_nicht' })
  );
  assert.equal(unknown.status, 404, unknown.text);
  assert.equal(unknown.json.code, 'function_not_found');
});

test('Namenskollision blockiert Test nicht; 0 DB-Schreibungen; HTTP-Cache wird umgangen', async () => {
  const created = await call('POST', '/admin/api/capabilities', requestBody());
  assert.equal(created.status, 200, created.text);

  let n = 0;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    n += 1;
    return jsonResponse({ Version: `V${n}` });
  }) as typeof fetch;

  const before = dbCounts();
  const first = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_cached' })
  );
  const second = await call(
    'POST',
    '/admin/api/capabilities/preview/function',
    requestBody({ functionName: 'test_cached' })
  );
  const after = dbCounts();
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.ok, true, first.text);
  assert.equal(second.status, 200, second.text);
  assert.equal(second.json.ok, true, second.text);
  assert.equal(calls.length, 2, 'kein HTTP-Cache im Testlauf');
  assert.equal((second.json.output as string), '{"Version":"V2"}');
  assert.deepEqual(after, before, '0 DB-Schreibungen durch den Testlauf');
});

test('preview liefert testbare Funktionen gefiltert; Default = erste testbare', async () => {
  const preview = await call('POST', '/admin/api/capabilities/preview', requestBody());
  assert.equal(preview.status, 200, preview.text);
  const testable = preview.json.testableFunctions as { name: string; title: string; description?: string }[];
  assert.deepEqual(
    testable.map((f) => f.name),
    ['test_system', 'test_endpoints', 'test_containers', 'test_cached']
  );
  for (const f of testable) {
    assert.equal(typeof f.title, 'string');
    assert.ok(f.title.length > 0);
  }
  const containers = testable.find((f) => f.name === 'test_containers')!;
  assert.equal(containers.title, 'Container');
  assert.equal(containers.description, 'Container');

  const calls = stubFetch({ Version: '3.0.0' });
  const res = await call('POST', '/admin/api/capabilities/preview/function', requestBody());
  assert.equal(res.status, 200, res.text);
  assert.equal(res.json.functionName, 'test_system');
  assert.equal(res.json.ok, true, res.text);
  assert.equal(calls[0]!.url, 'https://portainer.example/api/system/status');
});
