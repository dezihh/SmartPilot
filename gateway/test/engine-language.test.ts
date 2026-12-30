// Engine-Sprachpfade DE/EN: Sprechtexte (Chat, Version, Bestaetigung, Hilfe,
// Fehler/Timeout/Limits), EN-Hilfe-Trigger in-memory, Write-Negation mit
// Null-Ausfuehrung, Sprach-Cache und parallele Requests ohne Sprachmischung.
import { test, before, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Language } from '../src/language.js';

process.env.ADMIN_TOKEN = 'test-secret';
process.env.API_TOKEN = 'test-query-secret';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'test-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { createAction, getAction } = await import('../src/db/actions.js');
const { createFunction } = await import('../src/db/functions.js');
const { setSetting, setPrompt } = await import('../src/db/settings.js');
const { resetSessionsForTests } = await import('../src/core/session.js');
const { processQuery } = await import('../src/core/engine.js');
const { parseAgentAnswer } = await import('../src/core/response.js');
const { runtimeMessages } = await import('../src/core/runtimeMessages.js');
const { agentFnAllowlist } = await import('../src/core/inventory.js');
const { GATEWAY_VERSION } = await import('../src/version.js');

const originalFetch = globalThis.fetch;

interface ChatMsg {
  role: string;
  content: string | null;
  tool_calls?: { id: string; type: string; function: { name: string; arguments: string } }[];
}
interface ChatBody {
  messages: ChatMsg[];
}
interface Deferred {
  body: ChatBody;
  resolve: (data: unknown) => void;
}

let llmMode: 'content' | 'script' | 'fail' | 'timeout' | 'defer' = 'content';
let llmContent = '{"speech":"Agent-Antwort."}';
let llmScript: unknown[] = [];
let llmBodies: ChatBody[] = [];
const deferredRequests: Deferred[] = [];
const arrivalWaiters: { target: number; resolve: () => void }[] = [];

function responseFor(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(data),
    json: async () => data,
  } as unknown as Response;
}

function contentData(txt: string): unknown {
  return { choices: [{ message: { role: 'assistant', content: txt } }], usage: { prompt_tokens: 3, completion_tokens: 2 } };
}

function toolCallsData(calls: { name: string; args: string }[]): unknown {
  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: calls.map((c, idx) => ({
            id: `call_${idx}`,
            type: 'function',
            function: { name: c.name, arguments: c.args },
          })),
        },
      },
    ],
    usage: { prompt_tokens: 5, completion_tokens: 1 },
  };
}

function notifyArrival(): void {
  for (const w of [...arrivalWaiters]) {
    if (deferredRequests.length >= w.target) {
      arrivalWaiters.splice(arrivalWaiters.indexOf(w), 1);
      w.resolve();
    }
  }
}

function waitForArrivals(target: number): Promise<void> {
  if (deferredRequests.length >= target) return Promise.resolve();
  return new Promise((resolve) => arrivalWaiters.push({ target, resolve }));
}

function stubFetch(): void {
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes('chat/completions')) {
      return { ok: true, status: 204, headers: { get: () => null }, text: async () => '', json: async () => ({}) } as unknown as Response;
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as ChatBody;
    llmBodies.push(body);
    if (llmMode === 'fail') {
      return { ok: false, status: 500, text: async () => 'LLM kaputt', json: async () => ({}) } as unknown as Response;
    }
    if (llmMode === 'timeout') {
      const e = new Error('timeout');
      e.name = 'TimeoutError';
      throw e;
    }
    if (llmMode === 'defer') {
      return await new Promise<Response>((resolve) => {
        deferredRequests.push({ body, resolve: (data) => resolve(responseFor(data)) });
        notifyArrival();
      });
    }
    if (llmMode === 'script') {
      return responseFor(llmScript.shift() ?? contentData('{"speech":"Skript-Ende."}'));
    }
    return responseFor(contentData(llmContent));
  }) as typeof fetch;
}

function resetLlmState(): void {
  llmMode = 'content';
  llmContent = '{"speech":"Agent-Antwort."}';
  llmScript = [];
  llmBodies = [];
  deferredRequests.length = 0;
  arrivalWaiters.length = 0;
}

function cleanup(): void {
  getDb().exec(
    'DELETE FROM actions; DELETE FROM tpl_functions; DELETE FROM packages; DELETE FROM mcp_servers; DELETE FROM settings; DELETE FROM prompts; DELETE FROM logs;'
  );
  resetSessionsForTests();
}

async function q(text: string, sessionId: string, language?: Language): Promise<Awaited<ReturnType<typeof processQuery>>> {
  return processQuery({ text, sessionId, ...(language ? { language } : {}) });
}

function steps(result: { trace: { step: string }[] }): string[] {
  return result.trace.map((t) => t.step);
}

function countStep(result: { trace: { step: string }[] }, step: string): number {
  return steps(result).filter((s) => s === step).length;
}

function addFunction(name: string, description: string | null, template = 'x'): void {
  createFunction({ name, description, template, parameters: null, budget: null, inventory_prompt: null, enabled: 1 });
}

function addConfirmAction(): void {
  addFunction('confirm_fn', null, 'Ausgefuehrt.');
  createAction({
    name: 'Licht an',
    mode: 'deterministic',
    trigger_phrases: JSON.stringify(['turn on the light', 'schalte licht']),
    fuzzy_threshold: null,
    system_prompt: null,
    template: null,
    function_ref: 'confirm_fn',
    function_args: null,
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
}

function addSeededHelp(systemPrompt?: string): number {
  const created = createAction({
    name: 'hilfe',
    mode: 'llm',
    trigger_phrases: JSON.stringify(['hilfe']),
    fuzzy_threshold: null,
    system_prompt:
      systemPrompt ?? 'Hilfe-Anfrage: Der Nutzer will wissen, was {assistant_name} kann. {agent_inventory} {channel_hint}',
    template: null,
    function_ref: null,
    function_args: null,
    tools: '[]',
    enabled: 1,
  });
  return created.id;
}

function addPackage(id: string, version: string): void {
  getDb().prepare("INSERT INTO packages (id, version, source) VALUES (?, ?, 'import')").run(id, version);
}

function addMcpServer(name: string): void {
  getDb()
    .prepare("INSERT INTO mcp_servers (name, url, transport, side_effect, enabled) VALUES (?, 'http://127.0.0.1:9/mcp', 'http', 'write', 1)")
    .run(name);
}

before(() => {
  closeDb();
  initDb(tmpDb('engine-language'));
});

beforeEach(() => {
  cleanup();
  resetLlmState();
  stubFetch();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
});

test('DE-Regression: Chat, Version, No-Answer ohne Sprachparameter unveraendert', async () => {
  const on = await q('chat-modus an', 'de-chat');
  assert.equal(on.route, 'chat');
  assert.equal(on.response.speech, 'Gut, ich bleibe im Gespräch. Was möchtest du noch wissen?');
  assert.equal(on.response.followUp, true);
  assert.equal(on.response.followupPrompt, 'Was möchtest du noch wissen?');
  const off = await q('beende chat', 'de-chat');
  assert.equal(off.route, 'chat');
  assert.equal(off.response.speech, 'Okay, ich beantworte die nächsten Fragen wieder einzeln.');
  assert.equal(off.response.followUp, false);

  const version = await q('Welche Version hast du?', 'de-version');
  assert.equal(version.response.speech, `Ich bin SmartPilot, Version ${GATEWAY_VERSION}. Es sind keine Pakete installiert.`);

  assert.equal(parseAgentAnswer('', []).speech, 'Entschuldigung, dazu habe ich gerade nichts gefunden.');
  assert.equal(parseAgentAnswer('', [], 'de').speech, 'Entschuldigung, dazu habe ich gerade nichts gefunden.');
});

test('EN Chat-Modus: an/aus mit EN-Followups, DE bleibt unberuehrt', async () => {
  const on = await q('start chat mode', 'en-chat', 'en');
  assert.equal(on.route, 'chat');
  assert.equal(on.response.speech, "Good, I'll stay in the conversation. What else would you like to know?");
  assert.equal(on.response.followUp, true);
  assert.equal(on.response.followupPrompt, 'What else would you like to know?');
  const off = await q('chat mode off', 'en-chat', 'en');
  assert.equal(off.route, 'chat');
  assert.equal(off.response.speech, "Okay, I'll answer the next questions one at a time again.");
  assert.equal(off.response.followUp, false);
  const off2 = await q('end chat', 'en-chat-2', 'en');
  assert.equal(off2.response.speech, "Okay, I'll answer the next questions one at a time again.");
});

test('EN Version: Self leer/Liste, Paket, MCP, fremdes Subjekt bleibt beim Agenten', async () => {
  const selfNone = await q('what is your version', 'v-none', 'en');
  assert.ok(steps(selfNone).includes('version.shortcut'));
  assert.equal(selfNone.response.speech, `I am SmartPilot, version ${GATEWAY_VERSION}. No packages are installed.`);

  addPackage('wetter', '1.2.3');
  const pkg = await q('what version is wetter', 'v-pkg', 'en');
  assert.equal(pkg.response.speech, 'The SmartPilot package wetter is installed in version 1.2.3.');

  const selfList = await q('what is your version', 'v-list', 'en');
  assert.equal(selfList.response.speech, `I am SmartPilot, version ${GATEWAY_VERSION}. Installed: wetter 1.2.3.`);

  addMcpServer('mqtt-broker');
  const mcp = await q('what version is the mcp mqtt broker', 'v-mcp', 'en');
  assert.equal(mcp.response.speech, 'I do not track the version of the MCP server mqtt-broker.');

  for (let i = 1; i <= 6; i++) addPackage(`p${i}`, `1.0.${i}`);
  const more = await q('your version', 'v-more', 'en');
  assert.match(more.response.speech, /^I am SmartPilot, version .*\. Installed: .* and 2 more\.$/);

  const agentBefore = llmBodies.length;
  const foreign = await q('what version is python', 'v-foreign', 'en');
  assert.equal(steps(foreign).includes('version.shortcut'), false);
  assert.equal(foreign.route, 'agent');
  assert.ok(llmBodies.length > agentBefore, 'der Agent formuliert die Antwort');
});

test('EN Bestaetigung: Frage mit Aktionsname, yes/okay genau 1 Ausfuehrung, no/cancel/unklar 0', async () => {
  addConfirmAction();
  const ask = await q('turn on the light', 'c-ask', 'en');
  assert.equal(ask.response.speech, 'Should I run “Licht an”? Say yes or no.');
  assert.equal(ask.response.followUp, true);
  assert.equal(ask.response.followupPrompt, 'Say yes or no.');
  assert.equal(countStep(ask, 'action.confirmed'), 0);

  const yes = await q('yes', 'c-ask', 'en');
  assert.equal(yes.response.speech, 'Ausgefuehrt.');
  assert.equal(countStep(yes, 'action.confirmed'), 1);

  await q('turn on the light', 'c-okay', 'en');
  const okay = await q('okay', 'c-okay', 'en');
  assert.equal(okay.response.speech, 'Ausgefuehrt.');
  assert.equal(countStep(okay, 'action.confirmed'), 1);

  for (const answer of ['no', 'cancel']) {
    const sid = `c-${answer}`;
    await q('turn on the light', sid, 'en');
    const res = await q(answer, sid, 'en');
    assert.equal(res.response.speech, "Okay, I won't do anything.");
    assert.ok(steps(res).includes('action.cancelled'));
    assert.equal(countStep(res, 'action.confirmed'), 0);
  }

  await q('turn on the light', 'c-unclear', 'en');
  const unclear = await q('maybe', 'c-unclear', 'en');
  assert.ok(steps(unclear).includes('action.confirm_discarded'));
  assert.equal(countStep(unclear, 'action.confirmed'), 0);
});

test('DE Bestaetigung unveraendert: ja fuehrt aus, nein bricht ab', async () => {
  addConfirmAction();
  const ask = await q('schalte licht', 'de-c-ask');
  assert.equal(ask.response.speech, 'Soll ich „Licht an“ ausführen? Sag ja oder nein.');
  assert.equal(ask.response.followUp, true);
  assert.equal(ask.response.followupPrompt, 'Sag ja oder nein.');
  const ja = await q('ja', 'de-c-ask');
  assert.equal(ja.response.speech, 'Ausgefuehrt.');
  assert.equal(countStep(ja, 'action.confirmed'), 1);

  await q('schalte licht', 'de-c-no');
  const nein = await q('nein', 'de-c-no');
  assert.equal(nein.response.speech, 'Okay, ich mache nichts.');
  assert.equal(countStep(nein, 'action.confirmed'), 0);
});

test('Write-Negation via Engine: negierte Anfrage fuehrt schreibenden Vorgang nicht aus', async () => {
  addFunction('write_fn', null, 'Geschaltet.');
  createAction({
    name: 'Licht',
    mode: 'deterministic',
    trigger_phrases: JSON.stringify(['turn on the light', 'licht']),
    fuzzy_threshold: null,
    system_prompt: null,
    template: null,
    function_ref: 'write_fn',
    function_args: null,
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 0,
  });
  for (const [text, language] of [
    ["don't turn on the light", 'en'],
    ['never turn on the light', 'en'],
    ['licht nicht', 'de'],
  ] as [string, Language][]) {
    const res = await q(text, `neg-${text}-${language}`, language);
    assert.equal(res.route, 'agent', `kein Einzel-Routing: ${text}`);
    assert.notEqual(res.response.speech, 'Geschaltet.', `keine Ausfuehrung: ${text}`);
  }
  const positive = await q('turn on the light', 'neg-positive', 'en');
  assert.equal(positive.route, 'action');
  assert.equal(positive.response.speech, 'Geschaltet.');
});

test('EN Hilfe mit Katalog: EN-Abschnitte, EN-Instruktion, Trigger nur in-memory', async () => {
  addFunction('wetter', 'Wetter und Vorhersage');
  const id = addSeededHelp();
  const dbTriggers = getAction(id)?.trigger_phrases;
  llmContent = '{"speech":"I can help with weather.","keep_open":true}';

  const res = await q('what can you do', 'h-en', 'en');
  assert.ok(steps(res).includes('help.catalog'));
  assert.equal(res.response.speech, 'I can help with weather.');
  assert.equal(res.response.followUp, true);
  assert.equal(res.response.followupPrompt, 'What are you interested in?');

  const system = llmBodies[0]!.messages.find((m) => m.role === 'system')?.content ?? '';
  assert.ok(system.includes('## Tools'));
  assert.ok(system.includes('- wetter: Wetter und Vorhersage'));
  assert.equal(system.includes('## Werkzeuge'), false);
  assert.ok(system.includes('[assistant-language:en]'));
  assert.ok(system.includes('State examples as plain commands'));
  assert.ok(system.trim().endsWith('## Systems" are the relevant ones.'), 'EN-Sprachinstruktion am Ende');
  assert.equal(getAction(id)?.trigger_phrases, dbTriggers, 'DB-Trigger unveraendert');

  // DE-Modus kennt den EN-Trigger nicht (nur in-memory im EN-Routing).
  llmBodies = [];
  const deRes = await q('what can you do', 'h-de', 'de');
  assert.equal(steps(deRes).includes('help.catalog'), false);
  assert.ok(steps(deRes).includes('route.agent'));

  // Bestehender DE-Trigger 'hilfe' funktioniert auch im EN-Modus.
  llmBodies = [];
  const deTriggerEn = await q('hilfe', 'h-en-hilfe', 'en');
  assert.ok(steps(deTriggerEn).includes('help.catalog'));
});

test('EN Hilfe leer: EN-Fallback ohne LLM-Aufruf', async () => {
  addSeededHelp();
  const res = await q('help me', 'h-empty', 'en');
  assert.ok(steps(res).includes('help.empty'));
  assert.equal(steps(res).includes('help.catalog'), false);
  assert.ok(res.response.speech.includes('No capabilities are set up yet'));
  assert.ok(res.response.speech.includes('what is your name'));
  assert.ok(res.response.speech.includes('What are you interested in?'));
  assert.ok(res.response.speech.includes('</speak>') || res.response.speech.endsWith('What are you interested in?'));
  assert.equal(res.response.followUp, true);
  assert.equal(res.response.followupPrompt, 'What are you interested in?');
  assert.equal(llmBodies.length, 0, 'kein LLM-Aufruf');
});

test('Eigene Hilfe ohne Seed-Marker bleibt LLM; EN-Trigger nur fuer geseedete Hilfe', async () => {
  createAction({
    name: 'hilfe',
    mode: 'llm',
    trigger_phrases: JSON.stringify(['hilfe']),
    fuzzy_threshold: null,
    system_prompt: 'Eigener Hilfe-Prompt',
    template: null,
    function_ref: null,
    function_args: null,
    tools: '[]',
    enabled: 1,
  });
  llmContent = '{"speech":"Eigene Antwort."}';

  const viaEnTrigger = await q('help', 'own-1', 'en');
  assert.ok(steps(viaEnTrigger).includes('route.agent'));
  assert.equal(steps(viaEnTrigger).includes('help.catalog'), false);

  llmBodies = [];
  const viaOwnTrigger = await q('hilfe', 'own-2', 'en');
  assert.ok(steps(viaOwnTrigger).includes('route.action'));
  assert.equal(steps(viaOwnTrigger).includes('help.catalog'), false);
  const system = llmBodies[0]!.messages.find((m) => m.role === 'system')?.content ?? '';
  assert.ok(system.startsWith('Eigener Hilfe-Prompt'));
  assert.ok(system.includes('[assistant-language:en]'));
  assert.equal(system.includes('## Tools\n'), false);
});

test('EN Fehler/Timeout/Loop-Limit/No-Answer/nicht eingerichtet', async () => {
  llmMode = 'fail';
  const failed = await q('irgendwas', 'err-fail', 'en');
  assert.equal(failed.response.speech, 'Sorry, something went wrong.');
  assert.ok(steps(failed).includes('agent.error'));

  llmMode = 'timeout';
  const timedOut = await q('irgendwas', 'err-timeout', 'en');
  assert.equal(timedOut.response.speech, 'That took too long just now, please try again in a moment.');
  assert.ok(steps(timedOut).includes('tool.deadline'));

  llmMode = 'script';
  setSetting('max_tool_iterations', '2');
  llmScript = [
    toolCallsData([{ name: 'fn_find_entities', args: '{"query":"x"}' }]),
    toolCallsData([{ name: 'fn_find_entities', args: '{"query":"x"}' }]),
  ];
  const looped = await q('irgendwas', 'err-loop', 'en');
  assert.equal(
    looped.response.speech,
    'I needed too many steps to answer the question. Please ask more specifically or try again.'
  );
  assert.ok(steps(looped).includes('tool.iter_limit'));
  const secondBody = llmBodies[llmBodies.length - 1]!;
  const toolMsg = secondBody.messages.find((m) => m.role === 'tool')?.content ?? '';
  assert.ok(toolMsg.includes('Index not available'), 'Basis-Tool-Ergebnis EN');
  const systemText = secondBody.messages.filter((m) => m.role === 'system').map((m) => m.content ?? '').join('\n');
  assert.ok(systemText.includes('Last round: formulate the final answer NOW'));

  llmMode = 'content';
  llmContent = '';
  const empty = await q('irgendwas', 'err-empty', 'en');
  assert.equal(empty.response.speech, "Sorry, I couldn't find anything on that right now.");
  assert.equal(parseAgentAnswer('', [], 'en').speech, "Sorry, I couldn't find anything on that right now.");

  createAction({
    name: 'ohne funk',
    mode: 'deterministic',
    trigger_phrases: JSON.stringify(['turn it on']),
    fuzzy_threshold: null,
    system_prompt: null,
    template: null,
    function_ref: null,
    function_args: null,
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 0,
  });
  const noFn = await q('turn it on', 'err-nofn', 'en');
  assert.equal(noFn.response.speech, 'This action is not set up correctly: no function is assigned.');
});

test('runtimeMessages: Tool-Limits und Basis-Fehler DE/EN', () => {
  const de = runtimeMessages('de');
  const en = runtimeMessages('en');
  assert.equal(
    de.toolBudgetLimit('fn_x', 2),
    'Limit erreicht (fn_x: max. 2 pro Frage). Antworte JETZT mit den vorhandenen Informationen.'
  );
  assert.equal(
    en.toolBudgetLimit('fn_x', 2),
    'Limit reached (fn_x: max. 2 per question). Answer NOW with the information you have.'
  );
  assert.equal(de.toolParamNotAllowed('a', 'b'), 'Parameter nicht erlaubt: a. Erlaubt: b.');
  assert.equal(en.toolParamNotAllowed('a', 'b'), 'Parameter not allowed: a. Allowed: b.');
  assert.equal(de.toolTimeout, 'Das hat gerade zu lange gedauert, bitte versuche es gleich noch einmal.');
  assert.equal(
    de.toolLoopLimit,
    'Ich habe zu viele Schritte gebraucht, um die Frage zu beantworten. Bitte frage konkreter oder versuche es noch einmal.'
  );
  assert.equal(en.toolRawCallRetry.includes('Tool calls are no longer possible'), true);
  assert.equal(de.toolLastRound.includes('Letzte Runde'), true);
  assert.equal(en.indexUnavailable, 'Index not available');
  assert.equal(de.indexUnavailable, 'Index nicht verfuegbar');
  assert.equal(en.functionNotFound('f'), 'Function f not found or inactive');
  assert.equal(de.functionNotFound('f'), 'Funktion f nicht gefunden oder inaktiv');
});

test('agentFnAllowlist: all/none zusaetzlich, DE-Sonderwerte unveraendert', () => {
  setSetting('agent_tools', 'alle');
  assert.equal(agentFnAllowlist(), null);
  setSetting('agent_tools', 'all');
  assert.equal(agentFnAllowlist(), null);
  setSetting('agent_tools', 'ALL');
  assert.equal(agentFnAllowlist(), null);
  setSetting('agent_tools', 'keine');
  assert.deepEqual(agentFnAllowlist(), []);
  setSetting('agent_tools', 'none');
  assert.deepEqual(agentFnAllowlist(), []);
  setSetting('agent_tools', 'EndpointList, fn_x');
  assert.deepEqual(agentFnAllowlist(), ['EndpointList', 'fn_x']);
});

test('Parallel/Mid-flight: de/en mischen nicht, Settings-Wechsel aendert laufenden Call nicht', async () => {
  setPrompt('agent_system', 'Du bist {assistant_name}, ein Assistent.');
  setSetting('assistant_language', 'de');
  llmMode = 'defer';
  const marker = '[assistant-language:en]';
  const hasMarker = (body: ChatBody): boolean =>
    body.messages.some((m) => m.role === 'system' && (m.content ?? '').includes(marker));

  const p1 = q('hello', 'par-1');
  await waitForArrivals(1);
  setSetting('assistant_language', 'en');
  const p2 = q('hello', 'par-2');
  await waitForArrivals(2);
  setSetting('assistant_language', 'de');

  assert.equal(hasMarker(deferredRequests[0]!.body), false, 'erster Call bleibt DE');
  assert.equal(hasMarker(deferredRequests[1]!.body), true, 'zweiter Call ist EN');

  // Antworten in umgekehrter Reihenfolge: jede nur in ihrer Sprache.
  const answer = (body: ChatBody): unknown =>
    contentData(hasMarker(body) ? '{"speech":"English answer."}' : '{"speech":"Deutsche Antwort."}');
  deferredRequests[1]!.resolve(answer(deferredRequests[1]!.body));
  deferredRequests[0]!.resolve(answer(deferredRequests[0]!.body));
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.response.speech, 'Deutsche Antwort.');
  assert.equal(r2.response.speech, 'English answer.');
});
