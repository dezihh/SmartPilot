// KI-Ausfuellhilfe fuer Faehigkeiten: Route, Gate, Validierung, Reparatur,
// Sicherheitsgrenzen (keine DB-Aenderung, keine Ausfuehrung, keine Inhalte im
// Log, keine Secrets im Modell-Request) und assist-Status in der Config-Ansicht.
import { test, after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ADMIN_TOKEN = 'assist-admin-token';
process.env.API_TOKEN = 'assist-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'assist-llm-key';
process.env.LLM_MODEL = 'assist-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { setSetting, deleteSetting } = await import('../src/db/settings.js');
const { installPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { setLogSink } = await import('../src/core/logger.js');
const { LLM_CHECK_VERSION, computeLlmFingerprint } = await import('../src/core/llmCheck.js');
const { getCapabilityAssistSpec, runCapabilityAssist } = await import('../src/core/capabilityAssist.js');

closeDb();
initDb(tmpDb('capability-assist'), true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'assist-model';
const ADMIN = 'assist-admin-token';

const originalFetch = globalThis.fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

interface Res {
  status: number;
  json: unknown;
  text: string;
}

function call(
  method: string,
  path: string,
  body?: unknown,
  opts: { token?: string | null } = {}
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = opts.token === undefined ? ADMIN : opts.token;
    if (token !== null) headers.authorization = `Bearer ${token}`;
    if (payload !== null) headers['Content-Length'] = String(Buffer.byteLength(payload));
    const req = request({ host: '127.0.0.1', port: PORT, path, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (text += c));
      res.on('end', () => {
        let json: unknown = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* kein JSON */
        }
        resolve({ status: res.statusCode ?? 0, json, text });
      });
    });
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

type MockReply =
  | { content: string | null }
  | { status: number; text?: string }
  | { error: { name: string; message: string } };

let queue: MockReply[] = [];
let calls: { url: string; body: Record<string, unknown> }[] = [];

function fakeResponse(content: string | null): Response {
  const payload = { choices: [{ message: { role: 'assistant', content } }] };
  return {
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

function stubLlm(replies: MockReply[]): void {
  queue = [...replies];
  calls = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({ url: String(input), body });
    const next = queue.shift();
    if (!next) throw new Error('unerwarteter LLM-Aufruf');
    if ('error' in next) {
      const err = new Error(next.error.message);
      err.name = next.error.name;
      throw err;
    }
    if ('status' in next) {
      return {
        ok: false,
        status: next.status,
        text: async () => next.text ?? 'fehler',
        json: async () => ({}),
      } as unknown as Response;
    }
    return fakeResponse(next.content);
  }) as typeof fetch;
}

const SHELL_TEMPLATE = {
  id: 'shell-command',
  version: '1.1.2',
  name: 'Shell-Aufrufe',
  summary: 'Shell',
  params: [
    { key: 'description', label: 'Beschreibung', type: 'text', required: true, scope: 'capability' },
    { key: 'command', label: 'Shell-Befehl', type: 'command', required: true, scope: 'capability' },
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

const OTHER_TEMPLATE = {
  id: 'andere-vorlage',
  version: '1.0.0',
  name: 'Andere Vorlage',
  summary: 'Andere',
};

function installTemplate(template: Record<string, unknown> = SHELL_TEMPLATE): void {
  installPackage(template as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: {},
  });
}

function seedResult(passed: boolean, fingerprint = computeLlmFingerprint(MODEL, BASE_URL)): void {
  setSetting(
    'llm_check_result',
    JSON.stringify({
      version: LLM_CHECK_VERSION,
      model: MODEL,
      fingerprint,
      testedAt: '2026-12-29T00:00:00.000Z',
      passed,
      score: passed ? 5 : 0,
      results: [],
    })
  );
}

const VALID_SUGGESTION = {
  ok: true,
  title: 'System-Uptime',
  description: 'System-Uptime in Tagen abfragen',
  command: "cat /proc/uptime | awk '{print int($1/86400)}'",
  triggers: 'uptime, laufzeit, wie lange laeuft der server',
  explanation: 'Liest die Uptime aus /proc/uptime.',
  warnings: [],
};
const VALID_CONTENT = JSON.stringify(VALID_SUGGESTION);

const VALID_BODY = {
  templateId: 'shell-command',
  wish: 'Wie lange läuft der Container schon?',
  current: {
    title: 'Alt',
    description: 'Alte Beschreibung',
    command: 'cat /etc/hostname',
  },
};

function dbSnapshot(): Record<string, number> {
  const tables = getDb()
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];
  const out: Record<string, number> = {};
  for (const table of tables) {
    const row = getDb().prepare(`SELECT COUNT(*) AS c FROM "${table.name}"`).get() as { c: number };
    out[table.name] = row.c;
  }
  return out;
}

beforeEach(() => {
  config.llm.baseUrl = BASE_URL;
  config.llm.apiKey = 'assist-llm-key';
  config.llm.model = MODEL;
  deleteSetting('llm_check_result');
  deleteSetting('test_secret_setting');
  getDb().exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM mcp_servers;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM http_connections;
    DELETE FROM settings WHERE key LIKE 'entity_index%';
  `);
  stubLlm([]);
});

afterEach(() => {
  setLogSink(undefined);
  globalThis.fetch = originalFetch;
});

test('ohne Auth: 401, kein Modellaufruf', async () => {
  installTemplate();
  seedResult(true);
  stubLlm([{ content: VALID_CONTENT }]);
  const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY, { token: null });
  assert.equal(r.status, 401);
  assert.equal(calls.length, 0);
});

test('Gate-Tabelle: missing/unchecked/failed/stale -> 422 llm_check_required, 0 Aufrufe', async () => {
  installTemplate();
  const cases: { status: string; setup: () => void }[] = [
    {
      status: 'missing',
      setup: () => {
        config.llm.model = '';
      },
    },
    { status: 'unchecked', setup: () => deleteSetting('llm_check_result') },
    { status: 'failed', setup: () => seedResult(false) },
    { status: 'stale', setup: () => seedResult(true, 'veralteter-fingerprint') },
  ];
  for (const item of cases) {
    config.llm.model = MODEL;
    config.llm.baseUrl = BASE_URL;
    deleteSetting('llm_check_result');
    stubLlm([{ content: VALID_CONTENT }]);
    item.setup();
    const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
    assert.equal(r.status, 422, item.status);
    const j = r.json as { code?: string; status?: string };
    assert.equal(j.code, 'llm_check_required', item.status);
    assert.equal(j.status, item.status);
    assert.equal(calls.length, 0, `kein Modellaufruf bei ${item.status}`);
  }
});

test('passed: 200 mit Vorschlag, ein Aufruf, LLM_MODEL/2000/ohne Tools, keine Secrets im Request', async () => {
  installTemplate();
  seedResult(true);
  setSetting('test_secret_setting', 'SUPER-SECRET-VALUE');
  stubLlm([{ content: VALID_CONTENT }]);
  const body = {
    ...VALID_BODY,
    unbekannt: 'wird ignoriert',
    current: { ...VALID_BODY.current, extra: 'wird ignoriert' },
  };
  const r = await call('POST', '/admin/api/capabilities/assist', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    suggestion: {
      title: VALID_SUGGESTION.title,
      description: VALID_SUGGESTION.description,
      command: VALID_SUGGESTION.command,
      triggers: VALID_SUGGESTION.triggers,
    },
    explanation: VALID_SUGGESTION.explanation,
    warnings: [],
  });
  assert.equal(calls.length, 1);
  const reqBody = calls[0]!.body;
  assert.equal(reqBody.model, MODEL);
  assert.equal(reqBody.max_tokens, 2000);
  assert.equal('tools' in reqBody, false);
  const messages = reqBody.messages as { role: string; content: string }[];
  assert.equal(messages.length, 2);
  assert.equal(messages[0]!.role, 'system');
  assert.match(messages[0]!.content, /awk/);
  assert.match(messages[0]!.content, /Nicht vorhanden/);
  assert.match(messages[0]!.content, /triggers/);
  assert.match(messages[0]!.content, /kommagetrennter String/);
  assert.match(messages[0]!.content, /kein Array/);
  assert.equal(messages[0]!.content.includes('hybrid_prompt'), false, 'kein hybrid_prompt vom Modell');
  assert.equal(
    messages[1]!.content,
    JSON.stringify({ wunsch: VALID_BODY.wish, aktuell: VALID_BODY.current })
  );
  const serialized = JSON.stringify(reqBody);
  assert.equal(serialized.includes('assist-llm-key'), false, 'kein API-Key im Request');
  assert.equal(serialized.includes(ADMIN), false, 'kein Admin-Token im Request');
  assert.equal(serialized.includes('SUPER-SECRET-VALUE'), false, 'keine Secret-Werte im Request');
  assert.equal(r.text.includes('assist-llm-key'), false);
});

test('triggers: optional im Vorschlag toleriert, current wird mitgeschickt, ungueltige triggers verworfen', async () => {
  installTemplate();
  seedResult(true);
  stubLlm([{ content: VALID_CONTENT }]);
  const withCurrent = await call('POST', '/admin/api/capabilities/assist', {
    ...VALID_BODY,
    current: { ...VALID_BODY.current, triggers: 'alt, ausloeser' },
  });
  assert.equal(withCurrent.status, 200, withCurrent.text);
  const messages = calls[0]!.body.messages as { role: string; content: string }[];
  assert.deepEqual(JSON.parse(messages[1]!.content), {
    wunsch: VALID_BODY.wish,
    aktuell: { ...VALID_BODY.current, triggers: 'alt, ausloeser' },
  });

  // Ohne triggers im Modell bleibt der Vorschlag gueltig (aeltere Vorlagen).
  const noTriggers = JSON.stringify({
    ok: true,
    title: 'Titel',
    description: 'Beschreibung',
    command: 'cat /proc/uptime',
    explanation: 'Erklaerung',
    warnings: [],
  });
  stubLlm([{ content: noTriggers }]);
  const without = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(without.status, 200, without.text);
  assert.deepEqual(without.json, {
    suggestion: { title: 'Titel', description: 'Beschreibung', command: 'cat /proc/uptime' },
    explanation: 'Erklaerung',
    warnings: [],
  });
  assert.equal('triggers' in ((without.json as { suggestion: object }).suggestion), false);

  // Leere Komma-Teile und String-Arrays werden normalisiert statt verworfen.
  const normalizedCases: { raw: unknown; expected: string }[] = [
    { raw: 'a,,b,', expected: 'a, b' },
    { raw: ['uptime', ' laufzeit, ', ''], expected: 'uptime, laufzeit' },
    { raw: [' cpu ', 'prozessor'], expected: 'cpu, prozessor' },
  ];
  for (const item of normalizedCases) {
    const reply = JSON.stringify({
      ok: true,
      title: 'Titel',
      description: 'Beschreibung',
      command: 'cat /proc/uptime',
      triggers: item.raw,
      explanation: 'Erklaerung',
      warnings: [],
    });
    stubLlm([{ content: reply }]);
    const ok = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
    assert.equal(ok.status, 200, JSON.stringify(item.raw));
    assert.equal(
      ((ok.json as { suggestion: { triggers?: string } }).suggestion).triggers,
      item.expected,
      JSON.stringify(item.raw)
    );
  }

  // Ungueltige triggers (Nicht-String im Array) werden ueber die Reparatur verworfen.
  const bad = JSON.stringify({
    ok: true,
    title: 'Titel',
    description: 'Beschreibung',
    command: 'cat /proc/uptime',
    triggers: ['a', 5],
    explanation: 'Erklaerung',
    warnings: [],
  });
  stubLlm([{ content: bad }, { content: bad }]);
  const rejected = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(rejected.status, 502);
  assert.equal((rejected.json as { code?: string }).code, 'assist_invalid_response');
});

test('Ablehnung des Modells: 200 mit suggestion:null und message', async () => {
  installTemplate();
  seedResult(true);
  stubLlm([{ content: JSON.stringify({ ok: false, reason: 'Braucht Zugangsdaten.' }) }]);
  const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { suggestion: null, message: 'Braucht Zugangsdaten.' });
  assert.equal(calls.length, 1);
});

test('ungueltiges JSON, dann gueltig: 200 mit 2 Aufrufen und Reparaturhinweis', async () => {
  installTemplate();
  seedResult(true);
  stubLlm([{ content: 'kein JSON' }, { content: VALID_CONTENT }]);
  const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(r.status, 200, r.text);
  assert.equal(calls.length, 2);
  const secondMessages = calls[1]!.body.messages as { role: string; content: string }[];
  assert.equal(secondMessages.length, 4);
  assert.deepEqual(
    secondMessages.map((m) => m.role),
    ['system', 'user', 'assistant', 'user']
  );
  assert.equal(secondMessages[2]!.content, 'kein JSON');
  assert.match(secondMessages[3]!.content, /ungueltig/);
});

test('zweimal ungueltig: 502 assist_invalid_response, 2 Aufrufe, kein Modelltext', async () => {
  installTemplate();
  seedResult(true);
  stubLlm([{ content: 'ROHANTWORT-1' }, { content: 'ROHANTWORT-2' }]);
  const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(r.status, 502);
  const j = r.json as { code?: string; error?: string };
  assert.equal(j.code, 'assist_invalid_response');
  assert.equal(r.text.includes('ROHANTWORT'), false);
  assert.equal(calls.length, 2);
});

test('mehrzeiliger, zu langer oder Bidi-Befehl wird nicht ausgeliefert', async () => {
  installTemplate();
  seedResult(true);
  const badCommands: { label: string; command: string; marker: string }[] = [
    { label: 'mehrzeilig', command: 'echo BADMARKER\necho x', marker: 'BADMARKER' },
    { label: 'zu lang', command: `echo ${'x'.repeat(2000)}`, marker: '' },
    { label: 'Bidi', command: 'echo \u202EABC', marker: '\u202E' },
  ];
  for (const item of badCommands) {
    stubLlm([
      {
        content: JSON.stringify({
          ok: true,
          title: 'Titel',
          description: 'Beschreibung',
          command: item.command,
          explanation: 'Erklaerung',
          warnings: [],
        }),
      },
      {
        content: JSON.stringify({
          ok: true,
          title: 'Titel',
          description: 'Beschreibung',
          command: item.command,
          explanation: 'Erklaerung',
          warnings: [],
        }),
      },
    ]);
    const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
    assert.equal(r.status, 502, item.label);
    assert.equal((r.json as { code?: string }).code, 'assist_invalid_response', item.label);
    assert.equal(calls.length, 2, item.label);
    if (item.marker) assert.equal(r.text.includes(item.marker), false, item.label);
  }
});

test('HTTP-Fehler und Timeout: 502 assist_llm_error, 1 Aufruf, kein Providertext im Body/Log', async () => {
  installTemplate();
  seedResult(true);
  const logLines: string[] = [];
  setLogSink((line) => logLines.push(line));

  stubLlm([{ status: 500, text: 'GEHEIMER-PROVIDERTEXT assist-llm-key' }]);
  const httpErr = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(httpErr.status, 502);
  assert.equal((httpErr.json as { code?: string }).code, 'assist_llm_error');
  assert.equal(calls.length, 1);
  assert.equal(httpErr.text.includes('GEHEIMER-PROVIDERTEXT'), false);
  assert.equal(httpErr.text.includes('assist-llm-key'), false);

  stubLlm([{ error: { name: 'TimeoutError', message: 'timeout GEHEIMER-PROVIDERTEXT' } }]);
  const timeout = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(timeout.status, 502);
  assert.equal((timeout.json as { code?: string }).code, 'assist_llm_error');
  assert.equal(calls.length, 1, 'kein Retry bei Timeout');
  assert.equal(timeout.text.includes('GEHEIMER-PROVIDERTEXT'), false);
  const logs = logLines.join('\n');
  assert.equal(logs.includes('GEHEIMER-PROVIDERTEXT'), false);
  assert.equal(logs.includes('assist-llm-key'), false);
});

test('Validierung der Modellantwort: ungueltige Formen werden verworfen', async () => {
  const spec = getCapabilityAssistSpec('shell-command');
  if (!spec) throw new Error('shell-command muss unterstuetzt sein');
  const payload = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    ok: true,
    title: 'Titel',
    description: 'Beschreibung',
    command: 'cat /proc/uptime',
    explanation: 'Erklaerung',
    warnings: [],
    ...overrides,
  });
  const badPayloads: Record<string, unknown>[] = [
    {},
    payload({ ok: 'ja' }),
    payload({ title: undefined }),
    payload({ title: 5 }),
    payload({ title: '   ' }),
    payload({ title: 'x'.repeat(61) }),
    payload({ title: 'Titel\u200B' }),
    payload({ description: undefined }),
    payload({ description: '' }),
    payload({ description: 'x'.repeat(301) }),
    payload({ description: 'Be\tschreibung' }),
    payload({ command: undefined }),
    payload({ command: 5 }),
    payload({ command: '' }),
    payload({ command: 'x'.repeat(2001) }),
    payload({ triggers: 5 }),
    payload({ triggers: '   ' }),
    payload({ triggers: 'x'.repeat(301) }),
    payload({ triggers: 'uptime\nlaufzeit' }),
    payload({ triggers: 'uptime\u200Blaufzeit' }),
    payload({ triggers: ['uptime', 5] }),
    payload({ triggers: [null] }),
    payload({ triggers: [] }),
    payload({ triggers: ['', '  '] }),
    payload({ triggers: ['x'.repeat(301)] }),
    payload({ explanation: undefined }),
    payload({ explanation: '' }),
    payload({ explanation: 'x'.repeat(501) }),
    payload({ warnings: undefined }),
    payload({ warnings: 'keine' }),
    payload({ warnings: ['a', 'b', 'c', 'd', 'e', 'f'] }),
    payload({ warnings: [1] }),
    payload({ warnings: ['   '] }),
    payload({ warnings: ['x'.repeat(201)] }),
    payload({ extra: true }),
    { ok: false },
    { ok: false, reason: '' },
    { ok: false, reason: 'x'.repeat(501) },
    { ok: false, reason: 'ok', extra: 1 },
  ];
  for (const bad of badPayloads) {
    const content = JSON.stringify(bad);
    stubLlm([{ content }, { content }]);
    const outcome = await runCapabilityAssist(
      { templateId: 'shell-command', wish: 'Test', current: {} },
      spec
    );
    assert.equal(outcome.ok, false, content.slice(0, 80));
    if (!outcome.ok) {
      assert.equal(outcome.code, 'assist_invalid_response', content.slice(0, 80));
      assert.equal(outcome.calls, 2, content.slice(0, 80));
    }
  }
});

test('Request-Validierung: 400 assist_bad_request, 0 Modellaufrufe', async () => {
  installTemplate();
  seedResult(true);
  stubLlm([{ content: VALID_CONTENT }]);
  const badBodies: { label: string; body?: unknown; code?: string | null }[] = [
    { label: 'ohne Body' },
    { label: 'kein Objekt', body: 'text', code: null },
    { label: 'Array', body: [] },
    { label: 'templateId fehlt', body: { wish: 'x' } },
    { label: 'templateId leer', body: { templateId: '  ', wish: 'x' } },
    { label: 'templateId zu lang', body: { templateId: 'x'.repeat(41), wish: 'x' } },
    { label: 'wish fehlt', body: { templateId: 'shell-command' } },
    { label: 'wish leer', body: { templateId: 'shell-command', wish: '   ' } },
    { label: 'wish zu lang', body: { templateId: 'shell-command', wish: 'x'.repeat(501) } },
    { label: 'current kein Objekt', body: { templateId: 'shell-command', wish: 'x', current: 'y' } },
    {
      label: 'current.title kein String',
      body: { templateId: 'shell-command', wish: 'x', current: { title: 5 } },
    },
    {
      label: 'current.title zu lang',
      body: { templateId: 'shell-command', wish: 'x', current: { title: 'x'.repeat(61) } },
    },
    {
      label: 'current.description zu lang',
      body: {
        templateId: 'shell-command',
        wish: 'x',
        current: { description: 'x'.repeat(301) },
      },
    },
    {
      label: 'current.command zu lang',
      body: {
        templateId: 'shell-command',
        wish: 'x',
        current: { command: 'x'.repeat(2001) },
      },
    },
    {
      label: 'current.triggers kein String',
      body: { templateId: 'shell-command', wish: 'x', current: { triggers: 5 } },
    },
    {
      label: 'current.triggers zu lang',
      body: { templateId: 'shell-command', wish: 'x', current: { triggers: 'x'.repeat(301) } },
    },
  ];
  for (const item of badBodies) {
    const r = await call('POST', '/admin/api/capabilities/assist', item.body);
    assert.equal(r.status, 400, item.label);
    if (item.code !== null) {
      assert.equal((r.json as { code?: string }).code, 'assist_bad_request', item.label);
    }
    assert.equal(calls.length, 0, item.label);
  }
});

test('fremde oder nicht installierte Vorlage: 422 assist_unsupported_template, 0 Aufrufe', async () => {
  installTemplate(OTHER_TEMPLATE);
  seedResult(true);
  stubLlm([{ content: VALID_CONTENT }]);
  const foreign = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'andere-vorlage',
    wish: 'Etwas tun',
  });
  assert.equal(foreign.status, 422);
  assert.equal((foreign.json as { code?: string }).code, 'assist_unsupported_template');
  assert.equal(calls.length, 0);

  const notInstalled = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish: 'Etwas tun',
  });
  assert.equal(notInstalled.status, 422);
  assert.equal((notInstalled.json as { code?: string }).code, 'assist_unsupported_template');
  assert.equal(calls.length, 0);
});

test('nie DB-Aenderung, keine Ausfuehrung (Marker), kein Wunsch/Befehl im Log', async () => {
  installTemplate();
  seedResult(true);
  const marker = join(tmpdir(), `assist-marker-${process.pid}-${Date.now()}`);
  const wish = 'WUNSCH-ACHTUNG';
  const description = 'BESCHREIBUNG-ACHTUNG';
  const command = `touch ${marker}`;
  const explanation = 'ERKLAERUNG-ACHTUNG';
  const reply = JSON.stringify({
    ok: true,
    title: 'TITEL-ACHTUNG',
    description,
    command,
    explanation,
    warnings: ['WARNUNG-ACHTUNG'],
  });
  stubLlm([{ content: reply }]);
  const logLines: string[] = [];
  setLogSink((line) => logLines.push(line));
  const before = dbSnapshot();
  const r = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish,
    current: {},
  });
  const after = dbSnapshot();
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    suggestion: { title: 'TITEL-ACHTUNG', description, command },
    explanation,
    warnings: ['WARNUNG-ACHTUNG'],
  });
  assert.equal(existsSync(marker), false, 'Befehl darf nicht ausgefuehrt werden');
  assert.deepEqual(after, before, 'keine DB-Aenderung');
  const logs = logLines.join('\n');
  assert.match(logs, /Capability-Assist/);
  assert.match(logs, /shell-command/);
  for (const secret of [wish, command, description, explanation, 'TITEL-ACHTUNG', 'WARNUNG-ACHTUNG', 'assist-llm-key']) {
    assert.equal(logs.includes(secret), false, `Log enthaelt "${secret}" nicht`);
  }
});

test('GET config: assist nur bei unterstuetzter Vorlage und nur mit status', async () => {
  installTemplate();
  installTemplate(OTHER_TEMPLATE);
  deleteSetting('llm_check_result');
  const unchecked = await call('GET', '/admin/api/packages/shell-command/config');
  assert.equal(unchecked.status, 200, unchecked.text);
  const uncheckedBody = unchecked.json as Record<string, unknown>;
  assert.deepEqual(uncheckedBody.assist, { status: 'unchecked' });
  assert.deepEqual(Object.keys(uncheckedBody.assist as object), ['status']);
  const serializedAssist = JSON.stringify(uncheckedBody.assist);
  assert.equal(serializedAssist.includes(BASE_URL), false);
  assert.equal(serializedAssist.includes('assist-llm-key'), false);

  const other = await call('GET', '/admin/api/packages/andere-vorlage/config');
  assert.equal(other.status, 200, other.text);
  assert.equal('assist' in (other.json as Record<string, unknown>), false);

  seedResult(true);
  const passed = await call('GET', '/admin/api/packages/shell-command/config');
  assert.equal(passed.status, 200, passed.text);
  assert.deepEqual((passed.json as Record<string, unknown>).assist, { status: 'passed' });
});
