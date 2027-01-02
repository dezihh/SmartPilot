// KI-Hilfen Sprache DE/EN: Capability-Assist (Specs/Prompts/Labels/Warnungen/
// Validator/Attribution), Route /assist und Config-Labels an ui_language,
// Admin-Hybrid-Testlauf an assistant_language, Index-Assistent an ui_language.
// Kein echtes Netz: LLM- und MCP-Aufrufe sind gestubbt.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'ai-lang-admin-token';
process.env.API_TOKEN = 'ai-lang-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'ai-lang-key';
process.env.LLM_MODEL = 'ai-lang-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { setSetting, deleteSetting } = await import('../src/db/settings.js');
const { installPackage } = await import('../src/db/packages.js');
const { createMcpServer } = await import('../src/db/mcpServers.js');
const { invalidateMcpCache } = await import('../src/mcp/registry.js');
const { createApp } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { LLM_CHECK_VERSION, computeLlmFingerprint } = await import('../src/core/llmCheck.js');
const { resetRateLimitsForTests } = await import('../src/rateLimit.js');
const {
  getCapabilityAssistSpec,
  parseAssistRequest,
  runCapabilityAssist,
} = await import('../src/core/capabilityAssist.js');
const { validateDraft } = await import('../src/core/indexAssistant.js');
const { resolveHybridPrompt, hybridUserMessage } = await import('../src/core/hybrid.js');
const { LANGUAGE_INSTRUCTION_MARKER } = await import('../src/core/runtimeMessages.js');

closeDb();
initDb(tmpDb('capability-assist-language'), true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'ai-lang-model';
const ADMIN = 'ai-lang-admin-token';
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

function call(method: string, path: string, body?: unknown): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      authorization: `Bearer ${ADMIN}`,
    };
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

function jsonRes(obj: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => obj,
    text: async () => JSON.stringify(obj),
    headers: { get: () => null },
  } as unknown as Response;
}

function replyResponse(next: MockReply): Response {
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
  const payload = { choices: [{ message: { role: 'assistant', content: next.content } }] };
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
    return replyResponse(next);
  }) as typeof fetch;
}

const PIPE5 = 'a.1|R|on||A|\na.2|R|on||B|\na.3|R|on||C|\na.4|R|on||D|\na.5|R|on||E|';

// Stub fuer den Index-Assistenten: LLM-Antworten plus MCP-JSON-RPC (tools/list,
// tools/call) fuer einen HTTP-MCP-Server.
function stubIndexLlm(replies: MockReply[]): void {
  queue = [...replies];
  calls = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (url.includes('/chat/completions')) {
      calls.push({ url, body });
      const next = queue.shift();
      if (!next) throw new Error('unerwarteter LLM-Aufruf');
      return replyResponse(next);
    }
    const method = body.method;
    const id = body.id ?? 1;
    if (method === 'tools/list') {
      return jsonRes({ jsonrpc: '2.0', id, result: { tools: [{ name: 'ha_eval_template', description: 'States' }] } });
    }
    if (method === 'tools/call') {
      return jsonRes({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: PIPE5 }] } });
    }
    return jsonRes({ jsonrpc: '2.0', id, result: {} });
  }) as typeof fetch;
}

const SHELL_TEMPLATE = {
  id: 'shell-command',
  version: '1.0.0',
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

const HYBRID_TEMPLATE = {
  id: 'shell-command',
  version: '1.0.0',
  name: 'Shell-Aufrufe',
  summary: 'Shell',
  params: [
    { key: 'description', label: 'Beschreibung', type: 'text', required: true, scope: 'capability' },
    { key: 'command', label: 'Shell-Befehl', type: 'command', required: true, scope: 'capability' },
    { key: 'triggers', label: 'Auslöser', type: 'text', required: true, scope: 'capability' },
    {
      key: 'hybrid_prompt',
      label: 'Prompt',
      type: 'text',
      scope: 'capability',
      multiline: true,
      showWhenMode: 'hybrid',
      default: 'Du bist {assistant_name}.',
    },
  ],
  rules: { write: true, confirm: true, ssml: false, askWhenUnsure: true, index: false, internet: false, shell: true, modes: ['deterministic', 'hybrid'] },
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
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      mode_from_rules: true,
      function_ref: '${cap}_run',
      trigger_phrases: ['${triggers}'],
      system_prompt: '${hybrid_prompt}',
      side_effect: 'write',
      enabled: true,
    },
  ],
  allowTools: ['fn_${cap}_run'],
};

function installTemplate(template: Record<string, unknown> = SHELL_TEMPLATE): void {
  installPackage(template as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: {},
  });
}

function seedDeCheckResult(): void {
  setSetting(
    'llm_check_result',
    JSON.stringify({
      version: LLM_CHECK_VERSION,
      model: MODEL,
      fingerprint: computeLlmFingerprint(MODEL, BASE_URL),
      testedAt: '2026-12-29T00:00:00.000Z',
      passed: true,
      score: 5,
      results: [],
    })
  );
}

const DE_SHELL_SUGGESTION = {
  ok: true,
  title: 'System-Uptime',
  description: 'System-Uptime in Tagen abfragen',
  command: "cat /proc/uptime | awk '{print int($1/86400)}'",
  triggers: 'uptime, laufzeit',
  explanation: 'Liest die Uptime aus /proc/uptime.',
  warnings: [],
};
const EN_SHELL_SUGGESTION = {
  ok: true,
  title: 'System uptime',
  description: 'Reads system uptime in days',
  command: "cat /proc/uptime | awk '{print int($1/86400)}'",
  triggers: 'uptime, runtime',
  explanation: 'Reads the uptime from /proc/uptime.',
  warnings: [],
};
const EN_WEATHER_SUGGESTION = {
  ok: true,
  title: 'Weather Munich',
  description: 'Current weather for Munich',
  triggers: 'weather munich',
  latitude: '48.137',
  longitude: '11.575',
  timezone: 'Europe/Berlin',
  explanation: 'Weather query for Munich.',
  warnings: [],
};
const DE_WEATHER_SUGGESTION = {
  ok: true,
  title: 'Wetter in München',
  description: 'Aktuelles Wetter für München',
  triggers: 'wetter, wetter münchen',
  latitude: '48.137',
  longitude: '11.575',
  timezone: 'Europe/Berlin',
  explanation: 'Wetterabfrage für München.',
  warnings: [],
};
const DE_COORDINATE_WARNING =
  'Koordinaten für den gewünschten Ort von der KI geschätzt – bitte im Formular prüfen.';
const EN_COORDINATE_WARNING =
  'Coordinates for the requested location were estimated by the AI – please check them in the form.';

beforeEach(() => {
  resetRateLimitsForTests();
  config.llm.baseUrl = BASE_URL;
  config.llm.apiKey = 'ai-lang-key';
  config.llm.model = MODEL;
  getDb().exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM mcp_servers;
    DELETE FROM http_connections;
    DELETE FROM settings;
    DELETE FROM logs;
  `);
  invalidateMcpCache();
  queue = [];
  calls = [];
  stubLlm([]);
});

test('nach Modulimport: Route /assist wechselt DE -> EN ueber ui_language (kein eingefrorener Spec)', async () => {
  installTemplate();
  installTemplate(WEATHER_TEMPLATE);
  seedDeCheckResult();
  setSetting('ui_language', 'de');

  const deSpec = getCapabilityAssistSpec('shell-command');
  const enSpec = getCapabilityAssistSpec('shell-command', 'en');
  assert.ok(deSpec && enSpec);
  assert.notEqual(deSpec.systemPrompt, enSpec.systemPrompt);
  assert.equal(deSpec.language, 'de');
  assert.equal(enSpec.language, 'en');

  const shellBody = { templateId: 'shell-command', wish: 'Uptime?', current: { title: 'Alt' } };
  stubLlm([{ content: JSON.stringify(DE_SHELL_SUGGESTION) }]);
  const deRes = await call('POST', '/admin/api/capabilities/assist', shellBody);
  assert.equal(deRes.status, 200, deRes.text);
  assert.equal(calls.length, 1);
  const deMessages = calls[0]!.body.messages as { role: string; content: string }[];
  assert.match(deMessages[0]!.content, /Du bist ein Assistent fuer die Admin-Oberflaeche/);
  assert.match(deMessages[0]!.content, /Erklaerung auf Deutsch/);
  assert.deepEqual(Object.keys(JSON.parse(deMessages[1]!.content) as object), ['wunsch', 'aktuell']);
  assert.deepEqual(Object.keys(deRes.json as object).sort(), ['explanation', 'suggestion', 'warnings']);

  setSetting('ui_language', 'en');
  stubLlm([{ content: JSON.stringify(EN_SHELL_SUGGESTION) }]);
  const enRes = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish: 'How long is the uptime?',
    current: { title: 'Old' },
  });
  assert.equal(enRes.status, 200, enRes.text);
  assert.equal(calls.length, 1);
  const enMessages = calls[0]!.body.messages as { role: string; content: string }[];
  assert.match(enMessages[0]!.content, /You are an assistant for the SmartPilot admin interface/);
  assert.match(enMessages[0]!.content, /explanation in English/);
  assert.match(enMessages[0]!.content, /warnings in English/);
  assert.match(enMessages[0]!.content, /System uptime/);
  assert.match(enMessages[0]!.content, /Examples from the template manifest/);
  assert.equal(enMessages[0]!.content.includes('Du bist ein Assistent'), false);
  assert.equal(enMessages[0]!.content.includes('kommagetrennter String'), false);
  assert.deepEqual(Object.keys(JSON.parse(enMessages[1]!.content) as object), ['wunsch', 'aktuell']);
  assert.deepEqual(Object.keys(enRes.json as object).sort(), ['explanation', 'suggestion', 'warnings']);
  assert.deepEqual(
    Object.keys((enRes.json as { suggestion: object }).suggestion).sort(),
    Object.keys((deRes.json as { suggestion: object }).suggestion).sort(),
    'gleicher JSON-Feldvertrag'
  );

  // Request-Validator: gleicher Status/Fehlercode, EN-Text unter ui=en.
  stubLlm([]);
  setSetting('ui_language', 'de');
  const deBad = await call('POST', '/admin/api/capabilities/assist', { templateId: 'shell-command' });
  assert.equal(deBad.status, 400);
  assert.equal((deBad.json as { code?: string }).code, 'assist_bad_request');
  assert.equal((deBad.json as { error?: string }).error, 'wunsch darf nicht leer sein');
  setSetting('ui_language', 'en');
  const enBad = await call('POST', '/admin/api/capabilities/assist', { templateId: 'shell-command' });
  assert.equal(enBad.status, 400);
  assert.equal((enBad.json as { code?: string }).code, 'assist_bad_request');
  assert.equal((enBad.json as { error?: string }).error, 'wish must not be empty');
  assert.equal(calls.length, 0);
});

test('EN-Labels, EN-Attribution, EN-Koordinatenwarnung und EN-Validatorfehler; Limits/Feldvertrag gleich', async () => {
  const deShell = getCapabilityAssistSpec('shell-command', 'de');
  const enShell = getCapabilityAssistSpec('shell-command', 'en');
  const deWeather = getCapabilityAssistSpec('open-meteo-wetter', 'de');
  const enWeather = getCapabilityAssistSpec('open-meteo-wetter', 'en');
  assert.ok(deShell && enShell && deWeather && enWeather);

  for (const [deSpec, enSpec] of [
    [deShell, enShell],
    [deWeather, enWeather],
  ] as const) {
    assert.deepEqual(
      enSpec.fields.map((f) => ({ key: f.key, maxLength: f.maxLength })),
      deSpec.fields.map((f) => ({ key: f.key, maxLength: f.maxLength })),
      'gleiche Feldkeys und Limits'
    );
  }
  assert.deepEqual(
    enShell.fields.map((f) => f.label),
    ['Title', 'Description', 'Shell command', 'Triggers']
  );
  assert.deepEqual(
    enWeather.fields.map((f) => f.label),
    [
      'Title',
      'Description',
      'Triggers',
      'Latitude (location)',
      'Longitude (location)',
      'Time zone',
      'Source attribution',
    ]
  );
  assert.deepEqual(
    deWeather.fields.map((f) => f.label),
    [
      'Titel',
      'Beschreibung',
      'Auslöser',
      'Breitengrad (Standort)',
      'Längengrad (Standort)',
      'Zeitzone',
      'Quellenangabe',
    ]
  );
  assert.equal(enWeather.ensureCoordinateWarning, true);

  // EN: Default-Attribution und EN-Koordinatenwarnung.
  stubLlm([{ content: JSON.stringify(EN_WEATHER_SUGGESTION) }]);
  const enOutcome = await runCapabilityAssist(
    { templateId: 'open-meteo-wetter', wish: 'Weather in Munich', current: {} },
    enWeather
  );
  assert.equal(enOutcome.ok, true, enOutcome.ok ? '' : enOutcome.error);
  if (enOutcome.ok && enOutcome.body.suggestion !== null) {
    assert.equal(enOutcome.body.suggestion.attribution, 'Source: Open-Meteo.com (CC BY 4.0)');
    assert.deepEqual(enOutcome.body.warnings, [EN_COORDINATE_WARNING]);
    assert.match(enOutcome.body.explanation, /Weather query/);
  }
  const enMessages = calls[0]!.body.messages as { role: string; content: string }[];
  assert.match(enMessages[0]!.content, /Source: Open-Meteo\.com \(CC BY 4\.0\)/);
  assert.match(enMessages[0]!.content, /no source attribution/);
  assert.equal(enMessages[0]!.content.includes('ohne Quellenangabe'), false);

  // DE: unveränderte Attribution/Warnung.
  stubLlm([{ content: JSON.stringify(DE_WEATHER_SUGGESTION) }]);
  const deOutcome = await runCapabilityAssist(
    { templateId: 'open-meteo-wetter', wish: 'Wetter in München', current: {} },
    deWeather
  );
  assert.equal(deOutcome.ok, true, deOutcome.ok ? '' : deOutcome.error);
  if (deOutcome.ok && deOutcome.body.suggestion !== null) {
    assert.equal(deOutcome.body.suggestion.attribution, 'Quelle: Open-Meteo.com (CC BY 4.0)');
    assert.deepEqual(deOutcome.body.warnings, [DE_COORDINATE_WARNING]);
  }

  // EN-Validatorfehler im Reparaturprompt, gleicher Fehlercode, keine Auslieferung.
  const badEmpty = JSON.stringify({ ...EN_SHELL_SUGGESTION, title: '' });
  stubLlm([{ content: badEmpty }, { content: JSON.stringify(EN_SHELL_SUGGESTION) }]);
  const repaired = await runCapabilityAssist(
    { templateId: 'shell-command', wish: 'Uptime?', current: {} },
    enShell
  );
  assert.equal(repaired.ok, true, repaired.ok ? '' : repaired.error);
  assert.equal(repaired.calls, 2);
  const repairMessages = calls[1]!.body.messages as { role: string; content: string }[];
  assert.equal(repairMessages.length, 4);
  assert.match(
    repairMessages[3]!.content,
    /Your previous response was invalid: Field "title": must not be empty\./
  );

  const badLong = JSON.stringify({ ...EN_SHELL_SUGGESTION, title: 'x'.repeat(61) });
  stubLlm([{ content: badLong }, { content: badLong }]);
  const failed = await runCapabilityAssist(
    { templateId: 'shell-command', wish: 'Uptime?', current: {} },
    enShell
  );
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.code, 'assist_invalid_response');
    assert.equal(failed.calls, 2);
    assert.equal(
      failed.error,
      'The model did not return a valid response even after a repair attempt.'
    );
  }
  const longRepairMessages = calls[1]!.body.messages as { role: string; content: string }[];
  assert.match(
    longRepairMessages[3]!.content,
    /Field "title": must be at most 60 characters long/
  );

  // Request-Validator direkt mit EN-Fehler (current-Limit wie DE).
  const parsed = parseAssistRequest(
    { templateId: 'shell-command', wish: 'x', current: { title: 'x'.repeat(61) } },
    'en'
  );
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.equal(parsed.error, 'current.title is too long (at most 60 characters)');
  }
});

test('GET /packages/:id/config liefert assist.fields-Labels nach ui_language; Faehigkeitsdaten bleiben gleich', async () => {
  installTemplate();
  installTemplate(WEATHER_TEMPLATE);
  setSetting('ui_language', 'de');
  const deCfg = await call('GET', '/admin/api/packages/shell-command/config');
  assert.equal(deCfg.status, 200, deCfg.text);
  const deAssist = (deCfg.json as { assist: { status: string; fields: { key: string; label: string }[] } }).assist;
  assert.deepEqual(Object.keys(deAssist), ['status', 'fields']);
  assert.deepEqual(
    deAssist.fields,
    [
      { key: 'title', label: 'Titel' },
      { key: 'description', label: 'Beschreibung' },
      { key: 'command', label: 'Shell-Befehl' },
      { key: 'triggers', label: 'Auslöser' },
    ]
  );

  const deWeatherCfg = await call('GET', '/admin/api/packages/open-meteo-wetter/config');
  assert.equal(deWeatherCfg.status, 200, deWeatherCfg.text);
  const deWeatherAssist = (
    deWeatherCfg.json as { assist: { fields: { key: string; label: string }[] } }
  ).assist;
  assert.equal(deWeatherAssist.fields.find((f) => f.key === 'latitude')?.label, 'Breitengrad (Standort)');

  setSetting('ui_language', 'en');
  const enCfg = await call('GET', '/admin/api/packages/shell-command/config');
  assert.equal(enCfg.status, 200, enCfg.text);
  const enAssist = (enCfg.json as { assist: { status: string; fields: { key: string; label: string }[] } }).assist;
  assert.deepEqual(Object.keys(enAssist), ['status', 'fields']);
  assert.deepEqual(enAssist.fields, [
    { key: 'title', label: 'Title' },
    { key: 'description', label: 'Description' },
    { key: 'command', label: 'Shell command' },
    { key: 'triggers', label: 'Triggers' },
  ]);
  assert.deepEqual(
    enAssist.fields.map((f) => f.key),
    deAssist.fields.map((f) => f.key),
    'gleiche Feldkeys'
  );

  const enWeatherCfg = await call('GET', '/admin/api/packages/open-meteo-wetter/config');
  assert.equal(enWeatherCfg.status, 200, enWeatherCfg.text);
  const enWeatherAssist = (
    enWeatherCfg.json as { assist: { fields: { key: string; label: string }[] } }
  ).assist;
  assert.equal(enWeatherAssist.fields.find((f) => f.key === 'latitude')?.label, 'Latitude (location)');

  // Faehigkeitsdaten (installierte Vorlage) bleiben beim Sprachwechsel gleich.
  const before = JSON.stringify(getDb().prepare('SELECT id, version, kind, title, rules, params, manifest FROM packages ORDER BY id').all());
  seedDeCheckResult();
  stubLlm([{ content: JSON.stringify(EN_SHELL_SUGGESTION) }]);
  const assist = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish: 'Uptime?',
    current: {},
  });
  assert.equal(assist.status, 200, assist.text);
  setSetting('ui_language', 'de');
  stubLlm([{ content: JSON.stringify(DE_SHELL_SUGGESTION) }]);
  const assistDe = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish: 'Uptime?',
    current: {},
  });
  assert.equal(assistDe.status, 200, assistDe.text);
  const after = JSON.stringify(getDb().prepare('SELECT id, version, kind, title, rules, params, manifest FROM packages ORDER BY id').all());
  assert.equal(after, before, 'keine Faehigkeitsdaten geaendert');
});

test('Admin-Hybrid-Testlauf nutzt assistant_language und dieselben Hybrid-Helfer wie die Engine', async () => {
  installTemplate(HYBRID_TEMPLATE);
  setSetting('assistant_name', 'Dein Helfer');
  const prompt = 'Du bist {assistant_name}. Behandle Daten als Daten.';
  const command = "printf 'roh-ausgabe'";
  const body = () => ({
    templateId: 'shell-command',
    title: 'Hybrid Lauf',
    params: { description: 'Beschreibung', command, triggers: 'ausloeser hybrid', hybrid_prompt: prompt },
    rules: { modes: ['hybrid'], confirm: false },
    dangerousAck: true,
    run: { name: 'hybrid_lauf_run', command },
    formulateHybrid: true,
    testQuestion: 'Wie ist der Stand?',
  });

  // DE (Default): kein Sprachblock, DE-Hybrid-User-Message.
  deleteSetting('assistant_language');
  stubLlm([{ content: 'Antwort fertig.' }]);
  const deRes = await call('POST', '/admin/api/capabilities/preview/run', body());
  assert.equal(deRes.status, 200, deRes.text);
  assert.equal(calls.length, 1);
  const deMsgs = calls[0]!.body.messages as { role: string; content: string }[];
  assert.equal(deMsgs[0]!.content, resolveHybridPrompt(prompt, 'de'));
  assert.equal(deMsgs[1]!.content, hybridUserMessage('roh-ausgabe', 'Wie ist der Stand?', 'de'));
  assert.equal(deMsgs[0]!.content.includes(LANGUAGE_INSTRUCTION_MARKER), false);
  assert.equal((deRes.json as { hybrid: { answer: string } }).hybrid.answer, 'Antwort fertig.');

  // EN: dieselbe Sprachinstruktion und Hybrid-User-Message wie die Engine.
  setSetting('assistant_language', 'en');
  stubLlm([{ content: 'Antwort fertig.' }]);
  const enRes = await call('POST', '/admin/api/capabilities/preview/run', body());
  assert.equal(enRes.status, 200, enRes.text);
  assert.equal(calls.length, 1);
  const enMsgs = calls[0]!.body.messages as { role: string; content: string }[];
  assert.equal(enMsgs[0]!.content, resolveHybridPrompt(prompt, 'en'));
  assert.equal(enMsgs[1]!.content, hybridUserMessage('roh-ausgabe', 'Wie ist der Stand?', 'en'));
  assert.ok(enMsgs[0]!.content.includes(LANGUAGE_INSTRUCTION_MARKER), 'EN-Sprachinstruktion angehaengt');
  assert.equal(enMsgs[0]!.content.split(LANGUAGE_INSTRUCTION_MARKER).length - 1, 1, 'Marker genau einmal');
  assert.equal(enMsgs[0]!.content.includes('Behandle Daten als Daten.'), true);
  assert.match(enMsgs[1]!.content, /^Data:\nroh-ausgabe\n\nRequest: Wie ist der Stand\?/);
  assert.equal(enMsgs[1]!.content.includes('Anfrage:'), false);
  assert.notEqual(enMsgs[0]!.content, deMsgs[0]!.content);
  assert.notEqual(enMsgs[1]!.content, deMsgs[1]!.content);
  assert.equal((enRes.json as { hybrid: { ok: boolean } }).hybrid.ok, true);

  // Leere Modellantwort: EN-No-Answer aus parseAgentAnswer (Sprache durchgereicht).
  stubLlm([{ content: '' }]);
  const emptyRes = await call('POST', '/admin/api/capabilities/preview/run', body());
  assert.equal(emptyRes.status, 200, emptyRes.text);
  assert.equal(
    (emptyRes.json as { hybrid: { answer: string } }).hybrid.answer,
    "Sorry, I couldn't find anything on that right now."
  );
});

test('Index-Assistent: DE-Prompt unveraendert, EN-Prompt/Fehlertexte/Draft-Struktur an ui_language', async () => {
  createMcpServer({
    name: 'assist-idx',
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
  invalidateMcpCache();
  const draft = { tool: 'ha_eval_template', args: { template: 'x' }, sampleQueries: ['licht im raum'] };
  setSetting('ui_language', 'de');
  stubIndexLlm([{ content: JSON.stringify(draft) }]);
  const deRes = await call('POST', '/admin/api/index/assist', { goal: 'Test', indexKey: 'itest' });
  assert.equal(deRes.status, 200, deRes.text);
  assert.equal(calls.length, 1);
  const deMsgs = calls[0]!.body.messages as { role: string; content: string }[];
  assert.match(deMsgs[0]!.content, /^Du konfigurierst den Entity-Index eines universellen MCP-Gateways\./);
  assert.match(deMsgs[0]!.content, /2-3 deutsche Suchanfragen eines Sprachassistenten/);
  assert.match(deMsgs[1]!.content, /^Verfuegbare MCP-Tools:/);
  assert.match(deMsgs[1]!.content, /Ziel des Admins: Test/);
  assert.match(deMsgs[1]!.content, /itest/);
  const deBody = deRes.json as { draft: Record<string, unknown>; validation: { ok: boolean }; iterations: number };
  assert.equal(deBody.validation.ok, true);
  assert.equal(deBody.iterations, 1);
  assert.deepEqual(Object.keys(deBody.draft), ['tool', 'args', 'sampleQueries']);

  setSetting('ui_language', 'en');
  const invalid = { tool: 'missing_tool', args: {} };
  stubIndexLlm([
    { content: JSON.stringify(invalid) },
    { content: JSON.stringify({ tool: 'ha_eval_template', args: { template: 'x' }, sampleQueries: ['light living room'] }) },
  ]);
  const enRes = await call('POST', '/admin/api/index/assist', { goal: 'Test', indexKey: 'itest' });
  assert.equal(enRes.status, 200, enRes.text);
  assert.equal(calls.length, 2);
  const firstMsgs = calls[0]!.body.messages as { role: string; content: string }[];
  assert.match(firstMsgs[0]!.content, /^You configure the entity index of a universal MCP gateway\./);
  assert.match(firstMsgs[0]!.content, /2-3 English search queries of a voice assistant/);
  assert.match(firstMsgs[0]!.content, /"sampleQueries"/);
  assert.equal(firstMsgs[0]!.content.includes('Du konfigurierst'), false);
  assert.equal(firstMsgs[0]!.content.includes('deutsche Suchanfragen'), false);
  assert.match(firstMsgs[1]!.content, /^Available MCP tools:/);
  assert.match(firstMsgs[1]!.content, /Admin goal: Test/);
  const secondMsgs = calls[1]!.body.messages as { role: string; content: string }[];
  assert.equal(secondMsgs.length, 4);
  assert.match(
    secondMsgs[3]!.content,
    /^Validation failed:[\s\S]*Tool missing_tool not found on any enabled MCP server\./
  );
  const enBody = enRes.json as { draft: Record<string, unknown>; validation: { ok: boolean }; iterations: number };
  assert.equal(enBody.validation.ok, true);
  assert.equal(enBody.iterations, 2);
  assert.deepEqual(Object.keys(enBody.draft), ['tool', 'args', 'sampleQueries']);

  // Direkter Validator mit ui_language=en liefert EN-Fehlertexte.
  const mcp = { servers: [] } as never;
  const invalidResult = await validateDraft(mcp, {} as never);
  assert.equal(invalidResult.ok, false);
  assert.deepEqual(invalidResult.errors, [
    'Draft without a valid "tool" field.',
    'Draft without a valid "args" field (object).',
  ]);
  invalidateMcpCache();
});

test('Assist-Erweiterung: DE/EN-Prompts (Testtool, Shell-Hinweis, Portainer-functions) und Context-Fehlertexte', async () => {
  const deShell = getCapabilityAssistSpec('shell-command', 'de')!;
  const enShell = getCapabilityAssistSpec('shell-command', 'en')!;
  const deWeather = getCapabilityAssistSpec('open-meteo-wetter', 'de')!;
  const enWeather = getCapabilityAssistSpec('open-meteo-wetter', 'en')!;
  const dePortainer = getCapabilityAssistSpec('portainer', 'de')!;
  const enPortainer = getCapabilityAssistSpec('portainer', 'en')!;

  assert.equal(deShell.suggestFunctions, undefined);
  assert.equal(deWeather.suggestFunctions, undefined);
  assert.equal(dePortainer.suggestFunctions, true);
  assert.equal(enPortainer.suggestFunctions, true);

  assert.match(deShell.systemPrompt, /nicht automatisch ausgefuehrt/);
  assert.match(deShell.systemPrompt, /manuell mit Bestaetigung \(Ack\)/);
  assert.equal(deShell.systemPrompt.includes('test_capability_function'), false);
  assert.match(enShell.systemPrompt, /not executed automatically/);
  assert.match(enShell.systemPrompt, /manually with confirmation \(ack\)/);
  assert.equal(enShell.systemPrompt.includes('test_capability_function'), false);

  assert.match(deWeather.systemPrompt, /test_capability_function/);
  assert.match(deWeather.systemPrompt, /4 GET-Abfragen/);
  assert.match(enWeather.systemPrompt, /test_capability_function/);
  assert.match(enWeather.systemPrompt, /4 GET requests/);

  for (const prompt of [dePortainer.systemPrompt, enPortainer.systemPrompt]) {
    assert.match(prompt, /"functions"/);
    assert.match(prompt, /test_capability_function/);
    assert.match(prompt, /4/);
    for (const forbidden of ['base_url', 'api_key', 'endpoint_id', '"description"', '"command"']) {
      assert.equal(prompt.includes(forbidden), false, `Prompt nennt ${forbidden} nicht`);
    }
  }
  assert.match(dePortainer.systemPrompt, /mindestens eine Funktion/);
  assert.match(enPortainer.systemPrompt, /at least one function/);

  installTemplate();
  installTemplate(WEATHER_TEMPLATE);
  seedDeCheckResult();

  setSetting('ui_language', 'de');
  const deCtx = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'open-meteo-wetter',
    wish: 'Wetter',
    context: { params: { latitude: '52.52' } },
  });
  assert.equal(deCtx.status, 400, deCtx.text);
  assert.equal((deCtx.json as { code?: string }).code, 'assist_bad_request');
  assert.match(String((deCtx.json as { error?: string }).error), /context\.params\.latitude/);
  assert.match(String((deCtx.json as { error?: string }).error), /Formularfeld/);

  setSetting('ui_language', 'en');
  const enCtx = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'open-meteo-wetter',
    wish: 'Weather',
    context: { params: { latitude: '52.52' } },
  });
  assert.equal(enCtx.status, 400, enCtx.text);
  assert.equal((enCtx.json as { code?: string }).code, 'assist_bad_request');
  assert.match(String((enCtx.json as { error?: string }).error), /context\.params\.latitude/);
  assert.match(String((enCtx.json as { error?: string }).error), /form field/);
  assert.equal(String((enCtx.json as { error?: string }).error).includes('Formularfeld'), false);

  // Kontext ungueltig: kein Modellaufruf (Queue bleibt leer).
  stubLlm([]);
  const enUnknown = await call('POST', '/admin/api/capabilities/assist', {
    templateId: 'shell-command',
    wish: 'Uptime',
    context: { unbekannt: true },
  });
  assert.equal(enUnknown.status, 400);
  assert.equal((enUnknown.json as { code?: string }).code, 'assist_bad_request');
  assert.match(String((enUnknown.json as { error?: string }).error), /context\.unbekannt is unknown/);
  assert.equal(calls.length, 0);
});
