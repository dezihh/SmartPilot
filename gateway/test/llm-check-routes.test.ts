// Routen-Tests fuer GET/POST /admin/api/llm/check: Auth, Status, gemockter
// Modellaufruf (kein Netz), Ergebnis ohne Secrets/Endpoint und 422 bei
// fehlender LLM-Konfiguration.
import { test, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'test-secret';
process.env.API_TOKEN = 'test-query-secret';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'test-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb } = await import('../src/db/schema.js');
const { deleteSetting } = await import('../src/db/settings.js');
const { config } = await import('../src/config.js');
const { createApp } = await import('../src/app.js');

closeDb();
initDb(tmpDb('llm-check-routes'));

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

after(() => {
  server.close();
  closeDb();
});

interface Res {
  status: number;
  text: string;
  json: unknown;
}

function call(method: string, path: string, token?: string): Promise<Res> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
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
        resolve({ status: res.statusCode ?? 0, text: body, json });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const GOOD = [
  '{"answer":"Paris","confidence":0.95}',
  '{"ort":"München","einheit":"Celsius"}',
  '{"id":"light"}',
  '{"needs_clarification":true,"question":"Wann soll ich dich an den Müll erinnern?"}',
  '{"status":"ok","message":"Temperatur: 21 Grad"}',
];

let queue: (string | null)[] = [];
let llmCalls = 0;
const originalFetch = globalThis.fetch;

function stubLlm(contents: (string | null)[]): void {
  queue = [...contents];
  llmCalls = 0;
  globalThis.fetch = (async () => {
    llmCalls++;
    const content = queue.shift() ?? null;
    const payload = { choices: [{ message: { role: 'assistant', content } }] };
    return {
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    } as unknown as Response;
  }) as typeof fetch;
}

beforeEach(() => {
  config.llm.model = 'test-model';
  config.llm.baseUrl = 'http://127.0.0.1:9/v1';
  config.llm.apiKey = 'test-key';
  deleteSetting('llm_check_result');
  queue = [];
  llmCalls = 0;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('ohne Auth: GET und POST liefern 401', async () => {
  assert.equal((await call('GET', '/admin/api/llm/check')).status, 401);
  assert.equal((await call('POST', '/admin/api/llm/check')).status, 401);
});

test('GET: ungeprueft mit konfiguriertem Modell', async () => {
  const r = await call('GET', '/admin/api/llm/check', 'test-secret');
  assert.equal(r.status, 200);
  const j = r.json as { configured: boolean; status: string; model: string; result: unknown };
  assert.equal(j.configured, true);
  assert.equal(j.status, 'unchecked');
  assert.equal(j.model, 'test-model');
  assert.equal(j.result, null);
});

test('POST: startet Test mit gemocktem Modell und liefert bestandenes Ergebnis', async () => {
  stubLlm(GOOD);
  const r = await call('POST', '/admin/api/llm/check', 'test-secret');
  assert.equal(r.status, 200);
  assert.equal(llmCalls, 5);
  const j = r.json as {
    configured: boolean;
    status: string;
    result: { passed: boolean; score: number; model: string; results: { id: string; passed: boolean }[] };
  };
  assert.equal(j.configured, true);
  assert.equal(j.status, 'passed');
  assert.equal(j.result.passed, true);
  assert.equal(j.result.score, 5);
  assert.equal(j.result.model, 'test-model');
  assert.equal(j.result.results.length, 5);
  assert.equal(r.text.includes('http://127.0.0.1:9/v1'), false, 'keine Endpoint-URL an die UI');
  assert.equal(r.text.includes('test-key'), false, 'kein API-Key');

  const get = await call('GET', '/admin/api/llm/check', 'test-secret');
  assert.equal((get.json as { status: string }).status, 'passed');
});

test('POST: nicht bestandenes Ergebnis wird gespeichert und gemeldet', async () => {
  stubLlm(['kein json', 'kein json', 'kein json', 'kein json', 'kein json']);
  const r = await call('POST', '/admin/api/llm/check', 'test-secret');
  assert.equal(r.status, 200);
  const j = r.json as { status: string; result: { passed: boolean; score: number } };
  assert.equal(j.status, 'failed');
  assert.equal(j.result.passed, false);
  assert.equal(j.result.score, 0);
});

test('fehlende LLM-Konfiguration: GET missing, POST 422 ohne Modellaufruf', async () => {
  config.llm.model = '';
  const get = await call('GET', '/admin/api/llm/check', 'test-secret');
  assert.equal(get.status, 200);
  assert.equal((get.json as { configured: boolean; status: string }).configured, false);
  assert.equal((get.json as { status: string }).status, 'missing');

  stubLlm(GOOD);
  const post = await call('POST', '/admin/api/llm/check', 'test-secret');
  assert.equal(post.status, 422);
  assert.match(String((post.json as { error?: string }).error ?? ''), /Kein KI-Modell konfiguriert/);
  assert.equal(llmCalls, 0, 'kein Testlauf ohne Konfiguration');
});
