// Versionsfragen: Der Kurzschluss antwortet nur, wenn das Subjekt erkennbar
// ist (Selbstfrage, Paket, MCP-Server). Fremde Subjekte bleiben beim Agenten.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.ADMIN_TOKEN = 'test-secret';
process.env.API_TOKEN = 'test-query-secret';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'test-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { processQuery } = await import('../src/core/engine.js');
const { GATEWAY_VERSION } = await import('../src/version.js');

let llmCalls = 0;

function stubFetch(): void {
  globalThis.fetch = (async (url: string | URL) => {
    if (String(url).includes('chat/completions')) {
      llmCalls += 1;
      const data = {
        choices: [
          {
            message: {
              role: 'assistant',
              content: '{"needs_clarification":false,"speech":"Agent-Antwort.","keep_open":false}',
            },
          },
        ],
      };
      return { ok: true, status: 200, text: async () => JSON.stringify(data), json: async () => data } as unknown as Response;
    }
    return { ok: true, status: 204, headers: { get: () => null }, text: async () => '', json: async () => ({}) } as unknown as Response;
  }) as typeof fetch;
}

function addPackage(id: string, version: string): void {
  getDb().prepare("INSERT INTO packages (id, version, source) VALUES (?, ?, 'import')").run(id, version);
}

function addMcpServer(name: string): void {
  getDb()
    .prepare("INSERT INTO mcp_servers (name, url, transport, side_effect, enabled) VALUES (?, 'http://127.0.0.1:9/mcp', 'http', 'write', 1)")
    .run(name);
}

function steps(result: { trace: { step: string }[] }): string[] {
  return result.trace.map((t) => t.step);
}

before(() => {
  closeDb();
  initDb(tmpDb('version-engine'));
  getDb().exec('DELETE FROM actions; DELETE FROM tpl_functions;');
});

beforeEach(() => {
  llmCalls = 0;
  stubFetch();
  getDb().exec('DELETE FROM packages; DELETE FROM mcp_servers;');
});

after(() => {
  closeDb();
});

test('Selbstfrage nennt Gateway-Version und installierte Pakete', async () => {
  addPackage('mqtt', '9.9.9');
  addPackage('portainer', '8.8.8');
  const r = await processQuery({ text: 'Welche Version hast du?', sessionId: 'v-self' });
  assert.equal(r.route, 'chat');
  assert.ok(steps(r).includes('version.shortcut'));
  assert.match(r.response.speech, new RegExp(GATEWAY_VERSION.replace(/\./g, '\\.')));
  assert.match(r.response.speech, /mqtt 9\.9\.9/);
  assert.equal(llmCalls, 0, 'kein LLM-Aufruf fuer die Selbstfrage');
});

test('Paketfrage nennt die Paketversion, nicht die Gateway-Version', async () => {
  addPackage('mqtt', '9.9.9');
  const r = await processQuery({ text: 'Welche Version hat das MQTT-Paket?', sessionId: 'v-pkg' });
  assert.ok(steps(r).includes('version.shortcut'));
  assert.match(r.response.speech, /SmartPilot-Paket mqtt/i);
  assert.match(r.response.speech, /9\.9\.9/);
  assert.doesNotMatch(r.response.speech, new RegExp(`Version ${GATEWAY_VERSION.replace(/\./g, '\\.')}`));
});

test('MCP-Server: ehrliche Antwort statt Gateway-Version', async () => {
  addPackage('home-assistant', '1.0.4');
  addMcpServer('Home Assistant MCP');
  const r = await processQuery({ text: 'Welche Version hat das Home Assistant MCP?', sessionId: 'v-mcp' });
  assert.ok(steps(r).includes('version.shortcut'));
  assert.match(r.response.speech, /MCP-Servers Home Assistant MCP/);
  assert.match(r.response.speech, /erfasse ich nicht/);
});

test('Home Assistant ohne MCP: Paketversion, keine Gateway-Version', async () => {
  addPackage('home-assistant', '1.0.4');
  addMcpServer('Home Assistant MCP');
  const r = await processQuery({ text: 'Welche Version hat Home Assistant?', sessionId: 'v-ha' });
  assert.match(r.response.speech, /SmartPilot-Paket home-assistant/i);
  assert.match(r.response.speech, /1\.0\.4/);
});

test('Fremdes Subjekt bleibt beim Agenten (kein Kurzschluss)', async () => {
  addPackage('mqtt', '9.9.9');
  const r = await processQuery({ text: 'Welche Version hat Python?', sessionId: 'v-foreign' });
  assert.equal(steps(r).includes('version.shortcut'), false);
  assert.ok(llmCalls >= 1, 'der Agent formuliert die Antwort');
});

test('Selbstfrage ohne Pakete sagt das ausdruecklich', async () => {
  const r = await processQuery({ text: 'Welche Version hast du?', sessionId: 'v-empty' });
  assert.match(r.response.speech, /keine Pakete installiert/);
});