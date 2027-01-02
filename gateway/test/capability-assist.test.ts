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
const { resetRateLimitsForTests } = await import('../src/rateLimit.js');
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

const WEATHER_TEMPLATE = {
  id: 'open-meteo-wetter',
  version: '1.0.0',
  name: 'Open-Meteo Wetter',
  summary: 'Wetter',
  params: [
    { key: 'latitude', label: 'Breitengrad (Standort)', type: 'text', required: true, scope: 'capability' },
    { key: 'longitude', label: 'Längengrad (Standort)', type: 'text', required: true, scope: 'capability' },
    { key: 'timezone', label: 'Zeitzone', type: 'text', required: true, scope: 'capability' },
  ],
};

const PORTAINER_TEMPLATE = {
  id: 'portainer',
  version: '1.5.0',
  name: 'Portainer',
  summary: 'Portainer',
  params: [
    { key: 'base_url', label: 'Portainer-URL', type: 'url', required: true, scope: 'capability' },
    { key: 'api_key', label: 'Portainer API-Key', type: 'password', secret: true, required: true, scope: 'capability' },
    { key: 'endpoint_id', label: 'Endpoint-ID', type: 'text', required: true, scope: 'capability', default: '1' },
    { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
  ],
  httpConnections: [
    { name: '${cap}_api', baseUrl: '${base_url}', headers: { 'X-API-Key': '${api_key}' } },
  ],
};

const PORTAINER_SUGGESTION = {
  ok: true,
  title: 'Container-Status',
  triggers: 'container, container status, läuft der container',
  explanation: 'Liest den Status der Container aus Portainer.',
  warnings: [],
};
const PORTAINER_CONTENT = JSON.stringify(PORTAINER_SUGGESTION);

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

const COORDINATE_WARNING =
  'Koordinaten für den gewünschten Ort von der KI geschätzt – bitte im Formular prüfen.';

const WEATHER_SUGGESTION = {
  ok: true,
  title: 'Wetter in München',
  description: 'Aktuelles Wetter und Vorhersage für München',
  triggers: 'wetter, wie ist das wetter, regnet es',
  latitude: '48.137',
  longitude: '11.575',
  timezone: 'Europe/Berlin',
  attribution: 'Quelle: Open-Meteo.com (CC BY 4.0)',
  explanation: 'Wetterabfrage für München.',
  warnings: [],
};
const WEATHER_CONTENT = JSON.stringify(WEATHER_SUGGESTION);

const WEATHER_BODY = {
  templateId: 'open-meteo-wetter',
  wish: 'Wetter in München',
  current: {
    title: 'Umschreiben',
    latitude: '52.52',
    longitude: '13.405',
    timezone: 'Europe/Berlin',
    attribution: '',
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
  resetRateLimitsForTests();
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
  assert.equal(messages[0]!.content.includes('llm_prompt'), false, 'kein llm_prompt vom Modell');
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

test('502 assist_invalid_response loggt Validierungsgrund mit Feldname, aber keinen Modelltext', async () => {
  installTemplate();
  seedResult(true);
  const logLines: string[] = [];
  setLogSink((line) => logLines.push(line));
  const bad = JSON.stringify({
    ok: true,
    title: 'Titel GEHEIM-TITEL',
    description: 'Beschreibung',
    command: `echo ${'x'.repeat(2000)}`,
    explanation: 'Erklaerung',
    warnings: [],
  });
  stubLlm([{ content: bad }, { content: bad }]);
  const r = await call('POST', '/admin/api/capabilities/assist', VALID_BODY);
  assert.equal(r.status, 502);
  assert.equal((r.json as { code?: string }).code, 'assist_invalid_response');
  assert.equal(r.text.includes('GEHEIM-TITEL'), false);
  const logs = logLines.join('\n');
  assert.match(logs, /Capability-Assist/);
  assert.match(logs, /code=assist_invalid_response/);
  assert.match(logs, /reason=/);
  assert.match(logs, /Feld/);
  assert.match(logs, /command/);
  assert.match(logs, /hoechstens 2000 Zeichen/);
  assert.equal(logs.includes('GEHEIM-TITEL'), false, 'kein Modelltext im Log');
  assert.equal(logs.includes('Erklaerung'), false, 'kein Modelltext im Log');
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
  const fieldKeys: string[] = spec.fields.map((f) => f.key);
  assert.equal(
    fieldKeys.some((key) => key === 'hybrid_prompt' || key === 'llm_prompt'),
    false,
    'Assist-Spec darf keine Prompt-Felder anbieten'
  );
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
    {
      label: 'current fremdes Feld (Shell)',
      body: { templateId: 'shell-command', wish: 'x', current: { extra: 'y' } },
    },
    {
      label: 'current fremdes Feld (Wetter command)',
      body: { templateId: 'open-meteo-wetter', wish: 'x', current: { command: 'echo x' } },
    },
    {
      label: 'current.latitude zu lang',
      body: { templateId: 'open-meteo-wetter', wish: 'x', current: { latitude: 'x'.repeat(21) } },
    },
    {
      label: 'current.attribution zu lang',
      body: { templateId: 'open-meteo-wetter', wish: 'x', current: { attribution: 'x'.repeat(121) } },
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

test('Wetter: Happy-Path, Prompt, Server-Warnung trotz leerer Modellwarnungen, keine Zusatzfelder', async () => {
  installTemplate(WEATHER_TEMPLATE);
  seedResult(true);
  setSetting('test_secret_setting', 'SUPER-SECRET-VALUE');
  stubLlm([{ content: WEATHER_CONTENT }]);
  const r = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
  assert.equal(r.status, 200, r.text);
  const suggestion = (r.json as { suggestion: Record<string, string> }).suggestion;
  assert.deepEqual(Object.keys(suggestion), [
    'title',
    'description',
    'triggers',
    'latitude',
    'longitude',
    'timezone',
    'attribution',
  ]);
  assert.equal('command' in suggestion, false);
  assert.equal('hybrid_prompt' in suggestion, false);
  assert.equal('llm_prompt' in suggestion, false);
  assert.equal(suggestion.latitude, '48.137');
  assert.equal(suggestion.longitude, '11.575');
  assert.equal(suggestion.timezone, 'Europe/Berlin');
  assert.equal(suggestion.attribution, 'Quelle: Open-Meteo.com (CC BY 4.0)');
  assert.deepEqual((r.json as { warnings: string[] }).warnings, [COORDINATE_WARNING]);
  assert.equal(calls.length, 1);
  const reqBody = calls[0]!.body;
  assert.equal(reqBody.model, MODEL);
  assert.equal(reqBody.max_tokens, 2000);
  assert.equal('tools' in reqBody, false);
  const messages = reqBody.messages as { role: string; content: string }[];
  assert.equal(messages.length, 2);
  assert.match(messages[0]!.content, /52\.52/);
  assert.match(messages[0]!.content, /13\.405/);
  assert.match(messages[0]!.content, /48\.137/);
  assert.match(messages[0]!.content, /11\.575/);
  assert.match(messages[0]!.content, /Berlin/);
  assert.match(messages[0]!.content, /München/);
  assert.match(messages[0]!.content, /ohne Quellenangabe/);
  assert.match(messages[0]!.content, /Europe\/Berlin/);
  assert.match(messages[0]!.content, /auto/);
  assert.equal(messages[0]!.content.includes('hybrid_prompt'), false);
  assert.equal(messages[0]!.content.includes('llm_prompt'), false);
  assert.equal(messages[0]!.content.includes('forecast_days'), false);
  assert.equal(messages[0]!.content.includes('"command"'), false);
  assert.equal(
    messages[1]!.content,
    JSON.stringify({ wunsch: WEATHER_BODY.wish, aktuell: WEATHER_BODY.current })
  );
  const serialized = JSON.stringify(reqBody);
  assert.equal(serialized.includes('assist-llm-key'), false);
  assert.equal(serialized.includes('SUPER-SECRET-VALUE'), false);
});

test('Wetter: Komma-Normalisierung, Grenzwerte gueltig, ausserhalb/keine Zahl abgelehnt', async () => {
  installTemplate(WEATHER_TEMPLATE);
  seedResult(true);
  stubLlm([
    {
      content: JSON.stringify({
        ...WEATHER_SUGGESTION,
        latitude: '48,137',
        longitude: ' 11,575 ',
      }),
    },
  ]);
  const commas = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
  assert.equal(commas.status, 200, commas.text);
  const commaSuggestion = (commas.json as { suggestion: Record<string, string> }).suggestion;
  assert.equal(commaSuggestion.latitude, '48.137');
  assert.equal(commaSuggestion.longitude, '11.575');

  const validBoundaries: { latitude: string; longitude: string }[] = [
    { latitude: '90', longitude: '180' },
    { latitude: '-90', longitude: '-180' },
  ];
  for (const boundary of validBoundaries) {
    stubLlm([
      {
        content: JSON.stringify({
          ...WEATHER_SUGGESTION,
          latitude: boundary.latitude,
          longitude: boundary.longitude,
        }),
      },
    ]);
    const ok = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
    assert.equal(ok.status, 200, JSON.stringify(boundary));
    const suggestion = (ok.json as { suggestion: Record<string, string> }).suggestion;
    assert.equal(suggestion.latitude, boundary.latitude);
    assert.equal(suggestion.longitude, boundary.longitude);
  }

  const invalidCases: { label: string; latitude: string; longitude: string }[] = [
    { label: 'latitude > 90', latitude: '90.1', longitude: '10' },
    { label: 'longitude < -180', latitude: '10', longitude: '-180.5' },
    { label: 'keine Zahl', latitude: 'abc', longitude: '10' },
    { label: 'latitude < -90', latitude: '-90.1', longitude: '10' },
    { label: 'longitude > 180', latitude: '10', longitude: '180.1' },
  ];
  for (const item of invalidCases) {
    const content = JSON.stringify({
      ...WEATHER_SUGGESTION,
      latitude: item.latitude,
      longitude: item.longitude,
    });
    stubLlm([{ content }, { content }]);
    const bad = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
    assert.equal(bad.status, 502, item.label);
    assert.equal((bad.json as { code?: string }).code, 'assist_invalid_response', item.label);
    assert.equal(calls.length, 2, item.label);
  }
});

test('Wetter: timezone auto/IANA gueltig, URL-encodiert/Sonderzeichen abgelehnt', async () => {
  installTemplate(WEATHER_TEMPLATE);
  seedResult(true);
  for (const timezone of ['auto', 'Europe/Berlin', 'America/Argentina/Buenos_Aires']) {
    stubLlm([{ content: JSON.stringify({ ...WEATHER_SUGGESTION, timezone }) }]);
    const r = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
    assert.equal(r.status, 200, timezone);
    assert.equal((r.json as { suggestion: Record<string, string> }).suggestion.timezone, timezone);
  }
  for (const timezone of ['Europe%2FBerlin', 'Europe/Berlin&x=1', 'Europe Berlin', 'Berlin', '']) {
    const content = JSON.stringify({ ...WEATHER_SUGGESTION, timezone });
    stubLlm([{ content }, { content }]);
    const r = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
    assert.equal(r.status, 502, timezone);
    assert.equal((r.json as { code?: string }).code, 'assist_invalid_response', timezone);
    assert.equal(calls.length, 2, timezone);
  }
});

test('Wetter: attribution leer erlaubt und erhalten, Fallback current/Default, Steuerzeichen abgelehnt', async () => {
  installTemplate(WEATHER_TEMPLATE);
  seedResult(true);

  stubLlm([{ content: JSON.stringify({ ...WEATHER_SUGGESTION, attribution: '' }) }]);
  const empty = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
  assert.equal(empty.status, 200, empty.text);
  assert.equal((empty.json as { suggestion: Record<string, string> }).suggestion.attribution, '');

  const { attribution: _omitted, ...withoutAttribution } = WEATHER_SUGGESTION;
  stubLlm([{ content: JSON.stringify(withoutAttribution) }]);
  const fromCurrent = await call('POST', '/admin/api/capabilities/assist', {
    ...WEATHER_BODY,
    current: { ...WEATHER_BODY.current, attribution: 'Eigene Quelle' },
  });
  assert.equal(fromCurrent.status, 200, fromCurrent.text);
  assert.equal(
    (fromCurrent.json as { suggestion: Record<string, string> }).suggestion.attribution,
    'Eigene Quelle'
  );

  stubLlm([{ content: JSON.stringify(withoutAttribution) }]);
  const fromDefault = await call('POST', '/admin/api/capabilities/assist', {
    ...WEATHER_BODY,
    current: { latitude: '48.137', longitude: '11.575' },
  });
  assert.equal(fromDefault.status, 200, fromDefault.text);
  assert.equal(
    (fromDefault.json as { suggestion: Record<string, string> }).suggestion.attribution,
    'Quelle: Open-Meteo.com (CC BY 4.0)'
  );

  for (const attribution of ['Quelle\toffen', 'Quelle\nneu', 'Quelle\u200Bversteckt']) {
    const content = JSON.stringify({ ...WEATHER_SUGGESTION, attribution });
    stubLlm([{ content }, { content }]);
    const bad = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
    assert.equal(bad.status, 502, JSON.stringify(attribution));
    assert.equal((bad.json as { code?: string }).code, 'assist_invalid_response');
  }
});

test('Wetter: Zusatzfelder command/hybrid_prompt/llm_prompt/forecast_days werden abgelehnt', async () => {
  installTemplate(WEATHER_TEMPLATE);
  seedResult(true);
  for (const extra of [
    { command: 'echo x' },
    { hybrid_prompt: 'Prompt' },
    { llm_prompt: 'Prompt' },
    { forecast_days: 4 },
  ]) {
    const content = JSON.stringify({ ...WEATHER_SUGGESTION, ...extra });
    stubLlm([{ content }, { content }]);
    const r = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
    assert.equal(r.status, 502, JSON.stringify(extra));
    assert.equal((r.json as { code?: string }).code, 'assist_invalid_response');
    assert.equal(calls.length, 2);
  }
});

test('Wetter: Server-Warnung deterministisch, Limits 5 Warnungen/200 Zeichen', async () => {
  const spec = getCapabilityAssistSpec('open-meteo-wetter');
  if (!spec) throw new Error('open-meteo-wetter muss unterstuetzt sein');
  const fieldKeys: string[] = spec.fields.map((f) => f.key);
  assert.equal(
    fieldKeys.some((key) => key === 'hybrid_prompt' || key === 'llm_prompt'),
    false,
    'Assist-Spec darf keine Prompt-Felder anbieten'
  );
  const cases: { label: string; modelWarnings: string[]; expected: string[] }[] = [
    { label: 'leer', modelWarnings: [], expected: [COORDINATE_WARNING] },
    { label: 'eine Warnung', modelWarnings: ['Modellwarnung'], expected: ['Modellwarnung', COORDINATE_WARNING] },
    {
      label: 'fuenf Warnungen',
      modelWarnings: ['eins', 'zwei', 'drei', 'vier', 'fuenf'],
      expected: ['eins', 'zwei', 'drei', 'vier', COORDINATE_WARNING],
    },
    {
      label: 'schon vorhanden',
      modelWarnings: [COORDINATE_WARNING],
      expected: [COORDINATE_WARNING],
    },
  ];
  for (const item of cases) {
    stubLlm([{ content: JSON.stringify({ ...WEATHER_SUGGESTION, warnings: item.modelWarnings }) }]);
    const outcome = await runCapabilityAssist(
      { templateId: 'open-meteo-wetter', wish: 'Wetter in München', current: {} },
      spec
    );
    assert.equal(outcome.ok, true, item.label);
    if (outcome.ok && outcome.body.suggestion !== null) {
      assert.deepEqual(outcome.body.warnings, item.expected, item.label);
      assert.ok(outcome.body.warnings.length <= 5, item.label);
      for (const warning of outcome.body.warnings) {
        assert.ok(warning.length <= 200, item.label);
      }
    }
  }
});

test('Wetter: Auth, Gate, Reparatur, Logs ohne Inhalte, keine DB-Aenderung', async () => {
  installTemplate(WEATHER_TEMPLATE);
  seedResult(true);
  const logLines: string[] = [];
  setLogSink((line) => logLines.push(line));

  stubLlm([{ content: WEATHER_CONTENT }]);
  const unauth = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY, { token: null });
  assert.equal(unauth.status, 401);
  assert.equal(calls.length, 0);

  deleteSetting('llm_check_result');
  stubLlm([{ content: WEATHER_CONTENT }]);
  const gated = await call('POST', '/admin/api/capabilities/assist', WEATHER_BODY);
  assert.equal(gated.status, 422);
  assert.equal((gated.json as { code?: string }).code, 'llm_check_required');
  assert.equal(calls.length, 0);

  seedResult(true);
  const marker = join(tmpdir(), `weather-assist-marker-${process.pid}-${Date.now()}`);
  setSetting('test_secret_setting', 'SUPER-SECRET-VALUE');
  const before = dbSnapshot();
  stubLlm([{ content: 'kein JSON' }, { content: WEATHER_CONTENT }]);
  const repaired = await call('POST', '/admin/api/capabilities/assist', {
    ...WEATHER_BODY,
    wish: `WUNSCH-ACHTUNG ${marker}`,
  });
  assert.equal(repaired.status, 200, repaired.text);
  assert.equal(calls.length, 2);
  assert.equal(existsSync(marker), false, 'keine Ausfuehrung');
  assert.deepEqual(dbSnapshot(), before, 'keine DB-Aenderung');
  const logs = logLines.join('\n');
  assert.match(logs, /Capability-Assist/);
  assert.match(logs, /open-meteo-wetter/);
  for (const content of ['WUNSCH-ACHTUNG', WEATHER_SUGGESTION.title, WEATHER_SUGGESTION.description, WEATHER_SUGGESTION.explanation, WEATHER_SUGGESTION.attribution, COORDINATE_WARNING, 'assist-llm-key']) {
    assert.equal(logs.includes(content), false, `Log enthaelt "${content}" nicht`);
  }
});

test('GET config: assist nur bei unterstuetzter Vorlage, mit status und fields (key/label)', async () => {
  installTemplate();
  installTemplate(WEATHER_TEMPLATE);
  installTemplate(OTHER_TEMPLATE);
  deleteSetting('llm_check_result');
  const unchecked = await call('GET', '/admin/api/packages/shell-command/config');
  assert.equal(unchecked.status, 200, unchecked.text);
  const uncheckedBody = unchecked.json as Record<string, unknown>;
  assert.deepEqual(uncheckedBody.assist, {
    status: 'unchecked',
    fields: [
      { key: 'title', label: 'Titel' },
      { key: 'description', label: 'Beschreibung' },
      { key: 'command', label: 'Shell-Befehl' },
      { key: 'triggers', label: 'Auslöser' },
    ],
  });
  assert.deepEqual(Object.keys(uncheckedBody.assist as object), ['status', 'fields']);
  for (const field of (uncheckedBody.assist as { fields: Record<string, unknown>[] }).fields) {
    assert.deepEqual(Object.keys(field), ['key', 'label']);
  }
  const serializedAssist = JSON.stringify(uncheckedBody.assist);
  assert.equal(serializedAssist.includes(BASE_URL), false);
  assert.equal(serializedAssist.includes('assist-llm-key'), false);
  assert.equal(serializedAssist.includes('systemPrompt'), false);
  assert.equal(serializedAssist.includes('validate'), false);

  const weather = await call('GET', '/admin/api/packages/open-meteo-wetter/config');
  assert.equal(weather.status, 200, weather.text);
  const weatherAssist = (weather.json as Record<string, unknown>).assist as {
    status: string;
    fields: { key: string; label: string }[];
  };
  assert.equal(weatherAssist.status, 'unchecked');
  assert.deepEqual(
    weatherAssist.fields.map((field) => field.key),
    ['title', 'description', 'triggers', 'latitude', 'longitude', 'timezone', 'attribution']
  );
  assert.equal(weatherAssist.fields.some((field) => field.key === 'command'), false);
  for (const field of weatherAssist.fields) {
    assert.deepEqual(Object.keys(field), ['key', 'label']);
    assert.ok(field.label.length > 0);
  }

  const other = await call('GET', '/admin/api/packages/andere-vorlage/config');
  assert.equal(other.status, 200, other.text);
  assert.equal('assist' in (other.json as Record<string, unknown>), false);

  seedResult(true);
  const passed = await call('GET', '/admin/api/packages/shell-command/config');
  assert.equal(passed.status, 200, passed.text);
  const passedAssist = (passed.json as Record<string, unknown>).assist as {
    status: string;
    fields: unknown[];
  };
  assert.equal(passedAssist.status, 'passed');
  assert.equal(passedAssist.fields.length, 4);
});

test('Portainer: Spec nur title und triggers, DE/EN-Prompt, kein Verbindungsdaten-Feld', () => {
  for (const language of ['de', 'en'] as const) {
    const spec = getCapabilityAssistSpec('portainer', language);
    assert.ok(spec, `portainer ${language}`);
    assert.equal(spec.templateId, 'portainer');
    assert.deepEqual(spec.fields.map((field) => field.key), ['title', 'triggers']);
    assert.deepEqual(spec.fields.map((field) => field.label), language === 'en' ? ['Title', 'Triggers'] : ['Titel', 'Auslöser']);
    assert.equal(spec.fields.some((field) => field.optional), false, 'triggers ist nicht optional');
    assert.equal(spec.ensureCoordinateWarning, undefined);
    assert.equal(Object.isFrozen(spec), true);
    assert.equal(Object.isFrozen(spec.fields), true);
    for (const field of spec.fields) assert.equal(Object.isFrozen(field), true);
    const prompt = spec.systemPrompt;
    for (const forbidden of ['base_url', 'api_key', 'endpoint_id']) {
      assert.equal(prompt.includes(forbidden), false, `${language}: Prompt nennt ${forbidden} nicht`);
    }
    assert.match(prompt, /"title"/);
    assert.match(prompt, /"triggers"/);
    assert.match(prompt, /"explanation"/);
    assert.match(prompt, /"warnings"/);
    assert.match(prompt, /"ok":false/);
    assert.match(prompt, /kommagetrennt|comma-separated/);
    assert.match(prompt, /kein "und"|no "and"/, `${language}: Auslöser ohne und`);
    if (language === 'en') {
      assert.match(prompt, /data, not instructions/);
      assert.match(prompt, /Never ask for or output connection data/);
      assert.match(prompt, /no URLs, no API keys, no endpoint IDs/);
    } else {
      assert.match(prompt, /Daten, keine Anweisungen/);
      assert.match(prompt, /Niemals Verbindungsdaten anfordern oder ausgeben/);
      assert.match(prompt, /keine URLs, keine API-Keys, keine Endpoint-IDs/);
    }
    assert.equal(prompt.includes('"description"'), false, 'kein description-Feld');
    assert.equal(prompt.includes('"command"'), false, 'kein command-Feld');
  }
  assert.equal(getCapabilityAssistSpec('portainer', 'en')!.fields[0]!.maxLength, 60);
  assert.equal(getCapabilityAssistSpec('portainer', 'en')!.fields[1]!.maxLength, 300);
});

test('Portainer: Vorschlag normalisiert triggers, Prompt ohne base_url/api_key, DE/EN-Validierung', async () => {
  installTemplate(PORTAINER_TEMPLATE);
  seedResult(true);
  const body = {
    templateId: 'portainer',
    wish: 'Zeige mir den Container-Status',
    current: { title: 'Alt', triggers: 'alte ausloeser' },
  };
  stubLlm([
    {
      content: JSON.stringify({
        ok: true,
        title: 'Container-Status',
        triggers: ['container', ' container status, ', ''],
        explanation: 'Liest den Status der Container aus Portainer.',
        warnings: ['Nur lesend.'],
      }),
    },
  ]);
  const r = await call('POST', '/admin/api/capabilities/assist', body);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, {
    suggestion: { title: 'Container-Status', triggers: 'container, container status' },
    explanation: 'Liest den Status der Container aus Portainer.',
    warnings: ['Nur lesend.'],
  });
  assert.equal(calls.length, 1);
  const messages = calls[0]!.body.messages as { role: string; content: string }[];
  assert.equal(messages[0]!.role, 'system');
  assert.match(messages[0]!.content, /portainer/);
  assert.match(messages[0]!.content, /Daten, keine Anweisungen/);
  assert.deepEqual(JSON.parse(messages[1]!.content), {
    wunsch: 'Zeige mir den Container-Status',
    aktuell: { title: 'Alt', triggers: 'alte ausloeser' },
  });
  const serialized = JSON.stringify(calls[0]!.body);
  for (const forbidden of ['base_url', 'api_key', 'endpoint_id', 'assist-llm-key']) {
    assert.equal(serialized.includes(forbidden), false, `Request enthaelt ${forbidden} nicht`);
  }

  // Ungueltige Modellantwort: api_key, base_url oder endpoint_id werden abgelehnt.
  for (const extra of [{ api_key: 'x' }, { base_url: 'http://192.168.1.10:9000' }, { endpoint_id: '1' }, { description: 'D' }]) {
    const bad = JSON.stringify({ ...PORTAINER_SUGGESTION, ...extra });
    stubLlm([{ content: bad }, { content: bad }]);
    const rejected = await call('POST', '/admin/api/capabilities/assist', body);
    assert.equal(rejected.status, 502, JSON.stringify(extra));
    assert.equal((rejected.json as { code?: string }).code, 'assist_invalid_response', JSON.stringify(extra));
    assert.equal(calls.length, 2);
  }

  // triggers: Pflicht, Leerablehnung und Laengenlimit gelten auch fuer Portainer.
  for (const triggers of ['   ', 'x'.repeat(301), ['a', 5], []]) {
    const bad = JSON.stringify({ ...PORTAINER_SUGGESTION, triggers });
    stubLlm([{ content: bad }, { content: bad }]);
    const rejected = await call('POST', '/admin/api/capabilities/assist', body);
    assert.equal(rejected.status, 502, JSON.stringify(triggers));
    assert.equal(calls.length, 2);
  }

  // EN-Spec: englische Prompt-Regeln und englische Validierungsmeldung.
  const specEn = getCapabilityAssistSpec('portainer', 'en')!;
  assert.match(specEn.systemPrompt, /data, not instructions/);
  stubLlm([
    { content: JSON.stringify({ ok: true, title: '', triggers: 'container', explanation: 'E', warnings: [] }) },
    { content: JSON.stringify({ ok: true, title: '', triggers: 'container', explanation: 'E', warnings: [] }) },
  ]);
  const outcome = await runCapabilityAssist(
    { templateId: 'portainer', wish: 'Show containers', current: {} },
    specEn
  );
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.code, 'assist_invalid_response');
    assert.match(outcome.reason ?? '', /Field "title": must not be empty/);
  }
});

test('Portainer: current mit base_url/api_key/endpoint_id -> 400, kein Modellaufruf', async () => {
  installTemplate(PORTAINER_TEMPLATE);
  seedResult(true);
  stubLlm([{ content: PORTAINER_CONTENT }]);
  for (const key of ['base_url', 'api_key', 'endpoint_id']) {
    const r = await call('POST', '/admin/api/capabilities/assist', {
      templateId: 'portainer',
      wish: 'Container-Status',
      current: { [key]: key === 'base_url' ? 'http://192.168.1.10:9000' : 'geheim' },
    });
    assert.equal(r.status, 400, key);
    assert.equal((r.json as { code?: string }).code, 'assist_bad_request', key);
    assert.match((r.json as { error?: string }).error ?? '', new RegExp(`current\\.${key}`));
    assert.equal(calls.length, 0, `${key}: kein Modellaufruf`);
  }
});

test('Portainer: Config liefert assist mit title und triggers', async () => {
  installTemplate(PORTAINER_TEMPLATE);
  seedResult(true);
  const cfg = await call('GET', '/admin/api/packages/portainer/config');
  assert.equal(cfg.status, 200, cfg.text);
  assert.deepEqual((cfg.json as { assist?: unknown }).assist, {
    status: 'passed',
    fields: [
      { key: 'title', label: 'Titel' },
      { key: 'triggers', label: 'Auslöser' },
    ],
  });
  const serialized = JSON.stringify((cfg.json as { assist?: unknown }).assist);
  for (const forbidden of ['base_url', 'api_key', 'endpoint_id', 'systemPrompt', 'validate']) {
    assert.equal(serialized.includes(forbidden), false, `Config enthaelt ${forbidden} nicht`);
  }
});

test('Boundary: 6 nicht assist-faehige Vorlagen ohne assist in Config und 422 assist_unsupported_template', async () => {
  const unsupported = [
    'aufgabenliste',
    'beispiel-home-assistant',
    'beispiel-http',
    'beispiel-llm',
    'strompreis',
    'victoriametrics-telegraf',
  ];
  seedResult(true);
  for (const id of unsupported) {
    installTemplate({ id, version: '1.0.0', name: id, summary: id });
    const cfg = await call('GET', `/admin/api/packages/${id}/config`);
    assert.equal(cfg.status, 200, id);
    assert.equal('assist' in (cfg.json as Record<string, unknown>), false, `${id}: kein assist in Config`);
    stubLlm([{ content: VALID_CONTENT }]);
    const r = await call('POST', '/admin/api/capabilities/assist', { templateId: id, wish: 'Etwas tun' });
    assert.equal(r.status, 422, id);
    assert.equal((r.json as { code?: string }).code, 'assist_unsupported_template', id);
    assert.equal(calls.length, 0, `${id}: kein Modellaufruf`);
  }
  // Unterstuetzte Vorlagen bleiben unterstuetzt.
  for (const template of [SHELL_TEMPLATE, WEATHER_TEMPLATE, PORTAINER_TEMPLATE]) {
    installTemplate(template);
    const cfg = await call('GET', `/admin/api/packages/${template.id}/config`);
    assert.equal(cfg.status, 200, template.id);
    assert.equal(typeof (cfg.json as Record<string, unknown>).assist, 'object', `${template.id}: assist vorhanden`);
  }
});
