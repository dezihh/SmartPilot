import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { processQuery, isChatSession } from '../src/core/engine.js';
import { initDb, closeDb, getDb } from '../src/db/schema.js';
import { createFunction } from '../src/db/functions.js';
import { createAction } from '../src/db/actions.js';
import { setSetting, deleteSetting } from '../src/db/settings.js';
import { summarizeUsage } from '../src/db/logs.js';
import { resetSessionsForTests, setPendingConfirm, CONFIRM_TTL_MS } from '../src/core/session.js';
import { indexInvalidationsForTests } from '../src/core/entityIndex.js';
import type { TraceEvent } from '../src/types.js';
import { GATEWAY_VERSION } from '../src/version.js';
import { tmpDb } from './_tmpdb.js';

const DB_PATH = tmpDb('engine');

const originalFetch = globalThis.fetch;
let llmCalls = 0;
let llmFail = false;
let llmScript: unknown[] = [];
let llmBodies: { messages: { role: string; content: string | null }[] }[] = [];

function stubFetchEngine(): void {
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes('chat/completions')) {
      return { ok: false, status: 404, text: async () => '', json: async () => ({}) } as unknown as Response;
    }
    llmBodies.push(JSON.parse(String(init?.body ?? '{}')));
    const i = llmCalls++;
    if (llmFail) {
      return {
        ok: false,
        status: 500,
        text: async () => 'LLM kaputt',
        json: async () => ({}),
      } as unknown as Response;
    }
    const data = llmScript[i] ?? { choices: [{ message: { role: 'assistant', content: 'leer' } }] };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(data),
      json: async () => data,
    } as unknown as Response;
  }) as typeof fetch;
}

function content(txt: string): unknown {
  return { choices: [{ message: { role: 'assistant', content: txt } }], usage: { prompt_tokens: 3, completion_tokens: 2 } };
}

function toolCalls(calls: { name: string; args: string }[]): unknown {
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

async function q(text: string, sessionId: string, userId?: string): Promise<Awaited<ReturnType<typeof processQuery>>> {
  return processQuery({ text, sessionId, userId });
}

function findStep(trace: TraceEvent[], step: string): TraceEvent | undefined {
  return trace.find((t) => t.step === step);
}

before(() => {
  closeDb();
  initDb(DB_PATH);
  resetSessionsForTests();
  const db = getDb();
  db.exec('DELETE FROM actions; DELETE FROM tpl_functions; DELETE FROM logs; DELETE FROM settings;');
  createFunction({
    name: 'test_echo',
    description: 'Echo-Testfunktion',
    template: 'Echo: {{ args.x }}',
    parameters: '{"type":"object","properties":{"x":{"type":"string"}}}',
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_det',
    description: null,
    template: 'Deterministisch: {{ args.wert }}',
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
});

beforeEach(() => {
  llmCalls = 0;
  llmFail = false;
  llmScript = [];
  llmBodies = [];
  stubFetchEngine();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
  initDb(DB_PATH);
  getDb().exec(
    "DELETE FROM actions WHERE name LIKE 'test%'; DELETE FROM tpl_functions WHERE name LIKE 'test%'; DELETE FROM logs; DELETE FROM settings;"
  );
  closeDb();
});

test('Chat-Modus an: deterministischer Schalter, Session offen', async () => {
  const r = await q('chat-modus an', 'chat-on');
  assert.equal(r.route, 'chat');
  assert.equal(r.response.followUp, true);
  assert.equal(isChatSession('chat-on'), true);
});

test('Chat-Modus aus: Session wird geschlossen', async () => {
  await q('chat-modus an', 'chat-off');
  const r = await q('beende chat', 'chat-off');
  assert.equal(r.route, 'chat');
  assert.equal(r.response.followUp, false);
  assert.equal(isChatSession('chat-off'), false);
  assert.equal(llmCalls, 0, 'Modus-Wechsel ohne LLM-Aufruf');
});

// Issue #34: Version deterministisch, ohne LLM und ohne Router-Treffer.
test('Versionsfrage wird ohne LLM-Aufruf beantwortet', async () => {
  const r = await q('Welche Version hast du?', 'version-q');
  assert.equal(r.route, 'chat');
  assert.ok(r.response.speech.includes(GATEWAY_VERSION), `Version ${GATEWAY_VERSION} in der Antwort`);
  assert.equal(llmCalls, 0, 'Versionsfrage ohne LLM-Aufruf');
  assert.ok(findStep(r.trace, 'version.shortcut'));
});

test('Versionsfrage greift nicht bei fremden Versionen', async () => {
  await q('Die Version von Python ist 3.12', 'version-other');
  assert.equal(llmCalls, 1, 'fremde Version laeuft normal durch den Agenten');
});

// Issue #35 (Rezidiv): DeepSeek schickt den Tool-Aufruf als Text. Die Antwort
// wird gefiltert; damit der Nutzer nicht ohne Inhalt dasteht, fragt die letzte
// Runde einmal ohne Tools nach.
test('Roh-Tool-Token in der letzten Runde wird nachgefasst (#35)', async () => {
  setSetting('max_tool_iterations', '2');
  try {
    llmScript = [
      toolCalls([{ name: 'fn_missing', args: '{}' }]),
      content('<｜｜DSML｜｜tool_calls> <｜｜DSML｜｜invoke name="web_url_read"> <｜｜DSML｜｜parameter name="url" string="true"> </｜｜DSML｜｜invoke> </｜｜DSML｜｜tool_calls>'),
      content('Der Taeter wurde gefasst.'),
    ];
    const r = await q('wer hat auf trump geschossen', 'raw-token');
    assert.equal(r.response.speech, 'Der Taeter wurde gefasst.');
    assert.ok(findStep(r.trace, 'tool.raw_call_retry'));
    assert.equal(llmCalls, 3, 'Tool-Runde, letzte Runde, Retry');
  } finally {
    deleteSetting('max_tool_iterations');
  }
});

test('Roh-Tool-Token bleibt auch nach Retry stumm (#35)', async () => {
  setSetting('max_tool_iterations', '2');
  try {
    llmScript = [
      toolCalls([{ name: 'fn_missing', args: '{}' }]),
      content('<｜｜DSML｜｜tool_calls>'),
      content('<｜｜DSML｜｜tool_calls>'),
    ];
    const r = await q('wer hat auf trump geschossen', 'raw-token-2');
    assert.match(r.response.speech, /nichts gefunden/);
    assert.equal(r.response.speech.includes('｜'), false);
  } finally {
    deleteSetting('max_tool_iterations');
  }
});

test('offene Frage -> Agent-Route mit LLM-Antwort', async () => {
  llmScript = [content('Hier ist die Antwort.')];
  const r = await q('erzaehl mir etwas ueber bayern', 'agent1');
  assert.equal(r.route, 'agent');
  assert.match(r.response.speech, /Antwort/);
  assert.ok(findStep(r.trace, 'route.agent'));
  assert.ok(findStep(r.trace, 'llm.usage'));
});

test('Gedaechtnis: identische Wiederholung wird aus dem Kontext gefiltert', async () => {
  llmScript = [content('Auf welchem Geraet?')];
  await q('naechster titel', 'repeat-mem');
  llmScript = [content('Naechster Titel.')];
  const r = await q('naechster titel', 'repeat-mem');
  assert.equal(r.route, 'agent');
  const body = llmBodies[1]!;
  const repeats = body.messages.filter((m) => m.role === 'user' && m.content === 'naechster titel').length;
  assert.equal(repeats, 1, 'nur die aktuelle Anfrage, kein wiederholter Vorlauf');
  assert.ok(
    !body.messages.some((m) => m.role === 'assistant' && /Geraet|Gerät/.test(m.content ?? '')),
    'vorige Rueckfrage nicht im Kontext'
  );
});

test('Gedaechtnis: andere Frage behaelt den Verlauf', async () => {
  llmScript = [content('Antwort eins.')];
  await q('erzaehl was', 'repeat-keep');
  llmScript = [content('Antwort zwei.')];
  await q('und weiter', 'repeat-keep');
  const body = llmBodies[1]!;
  assert.ok(
    body.messages.some((m) => m.role === 'user' && m.content === 'erzaehl was'),
    'Vorlauf bleibt erhalten'
  );
});

test('Agent-Tool-Loop: fn-Tool wird aufgerufen, dann formuliert', async () => {
  llmScript = [
    toolCalls([{ name: 'fn_test_echo', args: '{"x":"wert1"}' }]),
    content('fertig mit wert1'),
  ];
  const r = await q('nutze das echo tool mit wert1', 'loop1');
  assert.equal(r.route, 'agent');
  assert.match(r.response.speech, /fertig mit wert1/);
  const toolCall = findStep(r.trace, 'tool.call');
  assert.ok(toolCall);
  assert.deepEqual((toolCall.detail as { args: Record<string, string> }).args, { x: 'wert1' });
});

test('Tool-Budget-Hit: zweiter Aufruf wird blockiert, Schleife endet sauber', async () => {
  getDb().prepare("UPDATE tpl_functions SET budget = 1 WHERE name = 'test_echo'").run();
  setSetting('max_tool_iterations', '4');
  try {
    llmScript = Array.from({ length: 4 }, () =>
      toolCalls([{ name: 'fn_test_echo', args: '{"x":"mehrfach"}' }])
    );
    const r = await q('spame das echo tool', 'budget1');
    assert.ok(findStep(r.trace, 'tool.budget_hit'), 'budget_hit Trace fehlt');
    // Issue #33: Rundenlimit ist kein Timeout - eigene Meldung, eigener Trace.
    assert.match(r.response.speech, /zu viele Schritte/);
    assert.ok(findStep(r.trace, 'tool.iter_limit'), 'iter_limit Trace fehlt');
    assert.equal(llmCalls, 4, 'Schleife endet nach max_iter');
  } finally {
    getDb().prepare("UPDATE tpl_functions SET budget = NULL WHERE name = 'test_echo'").run();
    deleteSetting('max_tool_iterations');
  }
});

// Regression zu Issue #33: Vorher lief die letzte Runde mit Tool-Specs. Das
// Modell recherchierte weiter, die Schleife endete ohne Antwort und der Nutzer
// bekam die Timeout-Meldung, obwohl nur die Rundenzahl aufgebraucht war.
test('letzte Tool-Runde formuliert mit tool_choice=none', async () => {
  setSetting('max_tool_iterations', '2');
  try {
    llmScript = [
      toolCalls([{ name: 'fn_test_echo', args: '{"x":"recherche"}' }]),
      content('Zwischenstand nach der Recherche.'),
    ];
    const r = await q('recherchiere etwas', 'lastround1');
    assert.match(r.response.speech, /Zwischenstand nach der Recherche/);
    assert.equal(llmCalls, 2);
    const lastBody = llmBodies[1] as { tools?: unknown; tool_choice?: string };
    assert.equal(Array.isArray(lastBody.tools), true, 'Tool-Specs bleiben sichtbar');
    assert.equal(lastBody.tool_choice, 'none', 'Aufrufe sind auf API-Ebene verboten');
    assert.equal(findStep(r.trace, 'tool.iter_limit'), undefined, 'kein Rundenlimit-Abbruch');
  } finally {
    deleteSetting('max_tool_iterations');
  }
});

test('deterministische Action mit function_ref + function_args', async () => {
  createAction({
    name: 'test_det',
    mode: 'deterministic',
    trigger_phrases: '["hausstatus-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"42"}',
    tools: '[]',
    enabled: 1,
  });
  const r = await q('hausstatus-test', 'det1');
  assert.equal(r.route, 'action');
  assert.match(r.response.speech, /Deterministisch: 42/);
  assert.ok(r.actionId);
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS n FROM logs WHERE route = ?').get('action') as { n: number };
  assert.ok(row.n > 0, 'Log geschrieben');
});

test('deterministische Action ohne function_ref -> klarer Hinweis', async () => {
  createAction({
    name: 'test_det_leer',
    mode: 'deterministic',
    trigger_phrases: '["ohne-fn-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: null,
    function_args: null,
    tools: '[]',
    enabled: 1,
  });
  const r = await q('ohne-fn-test', 'det2');
  assert.match(r.response.speech, /keine Funktion zugewiesen/);
  assert.ok(findStep(r.trace, 'action.error'));
});

test('hybrid-Action: Funktion liefert Daten, LLM formuliert', async () => {
  createAction({
    name: 'test_hybrid',
    mode: 'hybrid',
    trigger_phrases: '["hybrid-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: 'Formuliere kurz: {assistant_name}',
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"Datenbasis"}',
    tools: '[]',
    enabled: 1,
  });
  setSetting('assistant_name', 'Dein Helfer');
  // Provider-Antwort mit Token-Usage und serviertem Modell (Proxy-Echo).
  llmScript = [
    {
      choices: [{ message: { role: 'assistant', content: 'Kurzfassung der Datenbasis.' } }],
      usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 },
      model: 'served-hybrid-model',
    },
  ];
  const usageBefore = summarizeUsage();
  const r = await q('hybrid-test', 'hyb1');
  const usageAfter = summarizeUsage();
  assert.equal(r.route, 'action');
  assert.match(r.response.speech, /Kurzfassung/);
  assert.equal(llmCalls, 1, 'genau ein LLM-Call im Hybrid-Zweig');
  const usageEvent = findStep(r.trace, 'llm.usage');
  assert.ok(usageEvent, 'Trace enthaelt llm.usage');
  const usageDetail = usageEvent.detail as { model?: string; prompt_tokens?: number; completion_tokens?: number };
  assert.equal(usageDetail.model, 'served-hybrid-model');
  assert.equal(usageDetail.prompt_tokens, 11);
  assert.equal(usageDetail.completion_tokens, 4);
  const logRow = getDb()
    .prepare('SELECT prompt_tokens, completion_tokens, llm_model, trace FROM logs WHERE session_id = ? ORDER BY id DESC LIMIT 1')
    .get('hyb1') as { prompt_tokens?: number | null; completion_tokens?: number | null; llm_model?: string | null; trace: string };
  assert.equal(logRow.prompt_tokens, 11);
  assert.equal(logRow.completion_tokens, 4);
  assert.equal(logRow.llm_model, 'served-hybrid-model');
  assert.match(logRow.trace, /"step":"llm\.usage"/);
  assert.equal(usageAfter.llmRequests - usageBefore.llmRequests, 1, 'Usage zaehlt genau einen LLM-Call');
  assert.equal(usageAfter.promptTokens - usageBefore.promptTokens, 11);
  assert.equal(usageAfter.completionTokens - usageBefore.completionTokens, 4);
  deleteSetting('assistant_name');
});

test('T9 hybrid-Fallback: LLM-Fehler liefert rendered-Ausgabe mit Trace hybrid.fallback', async () => {
  createAction({
    name: 'test_hybrid_fallback',
    mode: 'hybrid',
    trigger_phrases: '["hybrid-fallback-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: 'Formuliere kurz.',
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"Kurz"}',
    tools: '[]',
    enabled: 1,
  });
  llmFail = true;
  const usageBefore = summarizeUsage();
  const r = await q('hybrid-fallback-test', 'hybf1');
  const usageAfter = summarizeUsage();
  assert.equal(r.route, 'action');
  assert.equal(r.response.speech, 'Deterministisch: Kurz');
  assert.ok(findStep(r.trace, 'hybrid.fallback'), 'Trace hybrid.fallback gesetzt');
  assert.ok(findStep(r.trace, 'route.action'));
  assert.equal(findStep(r.trace, 'llm.usage'), undefined, 'Fallback ohne llm.usage');
  assert.ok(llmCalls >= 1, 'Provider wurde versucht');
  assert.equal(usageAfter.llmRequests - usageBefore.llmRequests, 0, 'Fallback zaehlt keinen LLM-Call');
  assert.equal(usageAfter.promptTokens - usageBefore.promptTokens, 0);
  assert.equal(usageAfter.completionTokens - usageBefore.completionTokens, 0);
  const logRow = getDb()
    .prepare('SELECT prompt_tokens, completion_tokens, llm_model FROM logs WHERE session_id = ? ORDER BY id DESC LIMIT 1')
    .get('hybf1') as { prompt_tokens?: number | null; completion_tokens?: number | null; llm_model?: string | null };
  assert.equal(logRow.prompt_tokens, null);
  assert.equal(logRow.completion_tokens, null);
  assert.equal(logRow.llm_model, null);
});

test('T9 hybrid-Fallback: JSON oder >500 Zeichen ergibt Fehlersatz', async () => {
  createFunction({
    name: 'test_fn_json',
    description: null,
    template: '{"a":1}',
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_long',
    description: null,
    template: 'L'.repeat(501),
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createAction({
    name: 'test_hybrid_json',
    mode: 'hybrid',
    trigger_phrases: '["hybrid-json-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: 'Formuliere kurz.',
    template: null,
    function_ref: 'test_fn_json',
    function_args: null,
    tools: '[]',
    enabled: 1,
  });
  createAction({
    name: 'test_hybrid_long',
    mode: 'hybrid',
    trigger_phrases: '["hybrid-long-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: 'Formuliere kurz.',
    template: null,
    function_ref: 'test_fn_long',
    function_args: null,
    tools: '[]',
    enabled: 1,
  });
  llmFail = true;
  const rj = await q('hybrid-json-test', 'hybf2');
  assert.equal(rj.route, 'action');
  assert.equal(rj.response.speech, 'Entschuldigung, da ist etwas schiefgelaufen.');
  assert.ok(findStep(rj.trace, 'action.error'));
  assert.equal(findStep(rj.trace, 'hybrid.fallback'), undefined, 'JSON darf nicht durchfallen');

  const rl = await q('hybrid-long-test', 'hybf3');
  assert.equal(rl.route, 'action');
  assert.equal(rl.response.speech, 'Entschuldigung, da ist etwas schiefgelaufen.');
  assert.ok(findStep(rl.trace, 'action.error'));
  assert.equal(findStep(rl.trace, 'hybrid.fallback'), undefined, '>500 Zeichen darf nicht durchfallen');
});

test('T9 deterministisch ruft nie den Provider', async () => {
  createAction({
    name: 'test_det_provider',
    mode: 'deterministic',
    trigger_phrases: '["det-provider-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: 'Wird nicht genutzt.',
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"Direkt"}',
    tools: '[]',
    enabled: 1,
  });
  const usageBefore = summarizeUsage();
  const r = await q('det-provider-test', 'detp1');
  const usageAfter = summarizeUsage();
  assert.equal(r.route, 'action');
  assert.equal(r.response.speech, 'Deterministisch: Direkt');
  assert.equal(llmCalls, 0, 'kein LLM-Call im deterministischen Zweig');
  assert.equal(findStep(r.trace, 'llm.usage'), undefined, 'kein llm.usage bei deterministischem Pfad');
  assert.equal(usageAfter.llmRequests - usageBefore.llmRequests, 0);
  assert.equal(usageAfter.promptTokens - usageBefore.promptTokens, 0);
  assert.equal(usageAfter.completionTokens - usageBefore.completionTokens, 0);
  const logRow = getDb()
    .prepare('SELECT prompt_tokens, completion_tokens, llm_model FROM logs WHERE session_id = ? ORDER BY id DESC LIMIT 1')
    .get('detp1') as { prompt_tokens?: number | null; completion_tokens?: number | null; llm_model?: string | null };
  assert.equal(logRow.prompt_tokens, null);
  assert.equal(logRow.completion_tokens, null);
  assert.equal(logRow.llm_model, null);
});

test('llm-Action ohne Tools: System-Prompt + Agent-Antwort', async () => {
  createAction({
    name: 'test_llm_action',
    mode: 'llm',
    trigger_phrases: '["frage-llm-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: 'Antworte als {assistant_name}.',
    template: null,
    function_ref: null,
    function_args: null,
    tools: '[]',
    enabled: 1,
  });
  llmScript = [content('Antwort als Hilfskraft.')];
  const r = await q('frage-llm-test', 'llmact1');
  assert.equal(r.route, 'action');
  assert.match(r.response.speech, /Antwort als/);
});

test('session_followup yes: Nachfrage ist unabhaengig von keep_open und Keywords offen', async () => {
  setSetting('session_followup', 'yes');
  setSetting('session_keywords', 'temperatur');
  try {
    llmScript = [content('Kurz.'), content('{"speech":"Mit Signal.","keep_open":true}')];
    const r1 = await q('beliebige frage eins', 'fu-yes-1');
    assert.equal(r1.response.followUp, true);
    assert.equal(r1.response.followupPrompt, 'Was kann ich noch für Sie tun?');
    const r2 = await q('was ist heute fuer ein tag', 'fu-yes-2');
    assert.equal(r2.response.followUp, true);
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
  }
});

test('session_followup no: keine automatische Nachfrage trotz keep_open und Keyword-Treffer', async () => {
  setSetting('session_followup', 'no');
  setSetting('session_keywords', 'temperatur');
  try {
    llmScript = [
      content('{"speech":"Signal ignoriert.","keep_open":true}'),
      content('Kein Signal, Keyword ignoriert.'),
    ];
    const r1 = await q('wie ist die temperatur im wohnzimmer', 'fu-no-1');
    assert.ok(!r1.response.followUp, 'keep_open und Keyword loesen im Modus no nicht aus');
    const r2 = await q('noch eine frage', 'fu-no-2');
    assert.ok(!r2.response.followUp);
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
  }
});

test('session_followup llm: keep_open oder Keyword-Treffer haelt Session offen, sonst zu', async () => {
  setSetting('session_followup', 'llm');
  setSetting('session_keywords', 'temperatur');
  try {
    llmScript = [
      content('{"speech":"Offen per Signal.","keep_open":true}'),
      content('Offen per Keyword.'),
      content('Geschlossen.'),
    ];
    const r1 = await q('irgendeine frage ohne stichwort', 'fu-llm-1');
    assert.equal(r1.response.followUp, true, 'keep_open haelt offen');
    const r2 = await q('wie ist die temperatur im wohnzimmer', 'fu-llm-2');
    assert.equal(r2.response.followUp, true, 'Keyword-Fallback haelt offen');
    const r3 = await q('was ist heute fuer ein tag', 'fu-llm-3');
    assert.ok(!r3.response.followUp, 'ohne Signal und Keyword bleibt Session zu');
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
  }
});

test('session_followup Altdaten: 0->no, beides->llm, keyword->yes', async () => {
  setSetting('session_keywords', 'temperatur');
  try {
    setSetting('session_followup', '0');
    llmCalls = 0;
    llmScript = [content('{"speech":"Alt 0.","keep_open":true}')];
    const r0 = await q('beliebige frage alt null', 'fu-legacy-0');
    assert.ok(!r0.response.followUp, '0 bildet auf no ab');

    setSetting('session_followup', 'beides');
    llmCalls = 0;
    llmScript = [
      content('{"speech":"Alt beides.","keep_open":true}'),
      content('Alt beides per Keyword.'),
      content('Alt beides ohne Treffer.'),
    ];
    const b1 = await q('irgendeine frage ohne stichwort', 'fu-legacy-b1');
    assert.equal(b1.response.followUp, true, 'beides nutzt keep_open');
    const b2 = await q('wie ist die temperatur im wohnzimmer', 'fu-legacy-b2');
    assert.equal(b2.response.followUp, true, 'beides nutzt Keyword-Fallback');
    const b3 = await q('was ist heute fuer ein tag', 'fu-legacy-b3');
    assert.ok(!b3.response.followUp);

    setSetting('session_followup', 'keyword');
    llmCalls = 0;
    llmScript = [content('Alt keyword ohne Treffer.')];
    const k1 = await q('was ist heute fuer ein tag', 'fu-legacy-k1');
    assert.equal(k1.response.followUp, true, 'keyword bildet auf yes ab');
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
  }
});

test('session_followup llm: keep_open im JSON haelt Session offen', async () => {
  setSetting('session_followup', 'llm');
  try {
    llmScript = [content('{"speech":"Kurzinfo zur Anfrage.","keep_open":true}')];
    const r = await q('noch eine offene frage ueber irgendwas', 'kp1');
    assert.equal(r.response.followUp, true);
  } finally {
    deleteSetting('session_followup');
  }
});

// ---- Nachfrage je Faehigkeit: Entscheidungstabelle ----

function removeCapFollowupFixtures(): void {
  const db = getDb();
  db.prepare("DELETE FROM package_items WHERE package_id GLOB 'capfu_*'").run();
  db.prepare("DELETE FROM packages WHERE id GLOB 'capfu_*'").run();
  db.prepare("DELETE FROM actions WHERE name GLOB 'capfuact_*'").run();
  db.prepare("DELETE FROM tpl_functions WHERE name GLOB 'capfufn_*'").run();
}

function addCapabilityRow(id: string, rules: unknown): void {
  getDb()
    .prepare(
      `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, enabled, kind, template_id, title, rules)
       VALUES (?, '1.0.0', 'capability', NULL, '{}', '{}', 'h', 1, 'capability', 'tpl-followup', ?, ?)`
    )
    .run(id, id, JSON.stringify(rules));
}

function addCapabilityFunction(capId: string, fnName: string): void {
  createFunction({
    name: fnName,
    description: 'Followup-Testfunktion',
    template: 'OK',
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
    side_effect: 'read',
  });
  getDb()
    .prepare("INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES (?, 'function', ?, NULL, 'h')")
    .run(capId, fnName);
}

function addCapabilityAction(capId: string, actionName: string, trigger: string, fnName: string, ownActionItem = true): void {
  createAction({
    name: actionName,
    mode: 'deterministic',
    trigger_phrases: JSON.stringify([trigger]),
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: fnName,
    function_args: '{}',
    tools: '[]',
    enabled: 1,
    side_effect: 'read',
    confirm: 0,
  });
  if (ownActionItem) {
    getDb()
      .prepare("INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES (?, 'action', ?, NULL, 'h')")
      .run(capId, actionName);
  }
}

async function askViaCapabilityFunction(
  fnName: string,
  queryText: string,
  sessionId: string,
  keepOpen: boolean
): Promise<Awaited<ReturnType<typeof processQuery>>> {
  llmCalls = 0;
  llmScript = [
    toolCalls([{ name: `fn_${fnName}`, args: '{}' }]),
    content(JSON.stringify({ speech: 'Antwort aus der Faehigkeit.', keep_open: keepOpen })),
  ];
  return q(queryText, sessionId);
}

test('Faehigkeits-FollowUp: Entscheidungstabelle (inherit/yes/no/llm x global x keepOpen)', async () => {
  const capVariants: { key: string; rules: () => unknown }[] = [
    { key: 'missing', rules: () => ({ write: false }) },
    { key: 'inherit', rules: () => ({ followUp: 'inherit' }) },
    { key: 'yes', rules: () => ({ followUp: 'yes' }) },
    { key: 'no', rules: () => ({ followUp: 'no' }) },
    { key: 'llm', rules: () => ({ followUp: 'llm' }) },
  ];
  const globalModes = ['yes', 'no', 'llm'];
  let caseNo = 0;
  try {
    deleteSetting('session_keywords');
    for (const variant of capVariants) {
      for (const globalMode of globalModes) {
        const capId = `capfu_table_${variant.key}_${globalMode}`;
        const fnName = `capfufn_table_${variant.key}_${globalMode}`;
        addCapabilityRow(capId, variant.rules());
        addCapabilityFunction(capId, fnName);
        setSetting('session_followup', globalMode);
        for (const keepOpen of [false, true]) {
          caseNo++;
          const expectedMode =
            variant.key === 'missing' || variant.key === 'inherit'
              ? globalMode
              : variant.key;
          const expected =
            expectedMode === 'yes' ? true : expectedMode === 'no' ? false : keepOpen;
          const r = await askViaCapabilityFunction(
            fnName,
            'zxqv tabellentest frage',
            `fu-cap-${caseNo}`,
            keepOpen
          );
          assert.equal(r.route, 'agent', `Fall ${caseNo}: Route`);
          assert.equal(
            r.response.followUp === true,
            expected,
            `Fall ${caseNo}: ${variant.key} x global ${globalMode} x keepOpen ${keepOpen}`
          );
          assert.equal(
            r.response.followupPrompt,
            expected ? 'Was kann ich noch für Sie tun?' : undefined,
            `Fall ${caseNo}: Prompt`
          );
        }
      }
    }
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
    removeCapFollowupFixtures();
  }
});

test('Faehigkeits-FollowUp: Weiter-Woerter der Faehigkeit schlagen die globalen (Fallback)', async () => {
  try {
    setSetting('session_keywords', 'globalwort');
    // Faehigkeit mit eigenen Weiter-Woertern: globalwort zaehlt nicht mehr.
    addCapabilityRow('capfu_kw_own', { followUp: 'llm', followUpKeywords: ['eigenwort'] });
    addCapabilityFunction('capfu_kw_own', 'capfufn_kw_own');
    setSetting('session_followup', 'no');
    const ownHit = await askViaCapabilityFunction('capfufn_kw_own', 'zxqv frage mit eigenwort', 'fu-kw-1', false);
    assert.equal(ownHit.response.followUp, true, 'eigenes Weiter-Wort trifft');
    const globalIgnored = await askViaCapabilityFunction('capfufn_kw_own', 'zxqv frage mit globalwort', 'fu-kw-2', false);
    assert.ok(!globalIgnored.response.followUp, 'globales Wort gilt nicht, wenn Faehigkeit eigene setzt');
    const ownKeepOpen = await askViaCapabilityFunction('capfufn_kw_own', 'zxqv frage ohne stichwort', 'fu-kw-3', true);
    assert.equal(ownKeepOpen.response.followUp, true, 'keep_open haelt im Modus llm offen');

    // Faehigkeit ohne eigene Weiter-Woerter: globale session_keywords als Fallback.
    addCapabilityRow('capfu_kw_fallback', { followUp: 'llm', followUpKeywords: [] });
    addCapabilityFunction('capfu_kw_fallback', 'capfufn_kw_fallback');
    const fallbackHit = await askViaCapabilityFunction('capfufn_kw_fallback', 'zxqv frage mit globalwort', 'fu-kw-4', false);
    assert.equal(fallbackHit.response.followUp, true, 'globaler Fallback trifft');
    const fallbackMiss = await askViaCapabilityFunction('capfufn_kw_fallback', 'zxqv frage mit eigenwort', 'fu-kw-5', false);
    assert.ok(!fallbackMiss.response.followUp, 'ohne Treffer bleibt zu');

    // inherit + global llm: globale Keywords greifen.
    addCapabilityRow('capfu_kw_inherit', { followUp: 'inherit' });
    addCapabilityFunction('capfu_kw_inherit', 'capfufn_kw_inherit');
    setSetting('session_followup', 'llm');
    const inheritHit = await askViaCapabilityFunction('capfufn_kw_inherit', 'zxqv frage mit globalwort', 'fu-kw-6', false);
    assert.equal(inheritHit.response.followUp, true, 'inherit nutzt globalen Modus + globale Keywords');

    // yes/no ignorieren Keywords und keep_open.
    addCapabilityRow('capfu_kw_yes', { followUp: 'yes', followUpKeywords: ['eigenwort'] });
    addCapabilityFunction('capfu_kw_yes', 'capfufn_kw_yes');
    setSetting('session_followup', 'no');
    const yesNoKw = await askViaCapabilityFunction('capfufn_kw_yes', 'zxqv frage ohne stichwort', 'fu-kw-7', false);
    assert.equal(yesNoKw.response.followUp, true, 'yes haelt immer offen');
    addCapabilityRow('capfu_kw_no', { followUp: 'no', followUpKeywords: ['eigenwort'] });
    addCapabilityFunction('capfu_kw_no', 'capfufn_kw_no');
    setSetting('session_followup', 'yes');
    const noWithKw = await askViaCapabilityFunction('capfufn_kw_no', 'zxqv frage mit eigenwort', 'fu-kw-8', true);
    assert.ok(!noWithKw.response.followUp, 'no schliesst trotz keep_open und Keyword');
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
    removeCapFollowupFixtures();
  }
});

test('Faehigkeits-FollowUp: Aktionsroute ueber actionId/function_ref, Chat-Session bleibt offen', async () => {
  try {
    deleteSetting('session_keywords');
    // Aktionsroute: Vorgang gehoert zur Faehigkeit.
    addCapabilityRow('capfu_action_yes', { followUp: 'yes' });
    addCapabilityFunction('capfu_action_yes', 'capfufn_action_yes');
    addCapabilityAction('capfu_action_yes', 'capfuact_yes', 'capfu aktionsbefehl eins', 'capfufn_action_yes');
    setSetting('session_followup', 'no');
    const yesAction = await q('capfu aktionsbefehl eins', 'fu-act-1');
    assert.equal(yesAction.route, 'action');
    assert.equal(yesAction.response.followUp, true, 'Faehigkeit yes schlaegt global no');

    addCapabilityRow('capfu_action_no', { followUp: 'no' });
    addCapabilityFunction('capfu_action_no', 'capfufn_action_no');
    addCapabilityAction('capfu_action_no', 'capfuact_no', 'capfu aktionsbefehl zwei', 'capfufn_action_no');
    setSetting('session_followup', 'yes');
    const noAction = await q('capfu aktionsbefehl zwei', 'fu-act-2');
    assert.equal(noAction.route, 'action');
    assert.ok(!noAction.response.followUp, 'Faehigkeit no schlaegt global yes');

    // Fallback ueber function_ref, wenn nur die Funktion der Faehigkeit zugeordnet ist.
    addCapabilityRow('capfu_action_fnref', { followUp: 'yes' });
    addCapabilityFunction('capfu_action_fnref', 'capfufn_action_fnref');
    addCapabilityAction(
      'capfu_action_fnref',
      'capfuact_fnref',
      'capfu aktionsbefehl drei',
      'capfufn_action_fnref',
      false
    );
    setSetting('session_followup', 'no');
    const fnRefAction = await q('capfu aktionsbefehl drei', 'fu-act-3');
    assert.equal(fnRefAction.route, 'action');
    assert.equal(fnRefAction.response.followUp, true, 'Herkunft ueber function_ref');

    // Zwei Faehigkeiten in einer Agent-Antwort -> mehrdeutig -> globaler Fallback.
    addCapabilityRow('capfu_multi_a', { followUp: 'no' });
    addCapabilityFunction('capfu_multi_a', 'capfufn_multi_a');
    addCapabilityRow('capfu_multi_b', { followUp: 'no' });
    addCapabilityFunction('capfu_multi_b', 'capfufn_multi_b');
    setSetting('session_followup', 'yes');
    llmCalls = 0;
    llmScript = [
      toolCalls([
        { name: 'fn_capfufn_multi_a', args: '{}' },
        { name: 'fn_capfufn_multi_b', args: '{}' },
      ]),
      content(JSON.stringify({ speech: 'Beide.', keep_open: false })),
    ];
    const multi = await q('zxqv mehrdeutige frage', 'fu-multi');
    assert.equal(multi.route, 'agent');
    assert.equal(multi.response.followUp, true, 'mehrdeutige Herkunft nutzt global yes');

    // Chat-Session bleibt in allen Kombinationen offen (auch Faehigkeit no).
    let chatCase = 0;
    for (const capMode of ['inherit', 'yes', 'no', 'llm']) {
      const capId = `capfu_chat_${capMode}`;
      const fnName = `capfufn_chat_${capMode}`;
      addCapabilityRow(capId, { followUp: capMode });
      addCapabilityFunction(capId, fnName);
      for (const globalMode of ['yes', 'no', 'llm']) {
        chatCase++;
        const sid = `fu-cap-chat-${chatCase}`;
        setSetting('session_followup', globalMode);
        await q('chat-modus an', sid);
        const r = await askViaCapabilityFunction(fnName, 'zxqv frage im chat', sid, false);
        assert.equal(r.response.followUp, true, `Chat ${capMode} x ${globalMode}`);
        assert.equal(r.response.followupPrompt, 'Was möchtest du noch wissen?');
      }
    }
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
    removeCapFollowupFixtures();
  }
});

test('Chat-Session bleibt in jedem Nachfrage-Modus offen', async () => {
  for (const [idx, mode] of ['yes', 'no', 'llm'].entries()) {
    const sid = `fu-chat-${idx}`;
    setSetting('session_followup', mode);
    try {
      await q('chat-modus an', sid);
      llmCalls = 0;
      llmScript = [content('Antwort im Chat.')];
      const r = await q('beliebige frage jetzt', sid);
      assert.equal(r.response.followUp, true, `Chat-Session ignoriert Modus ${mode}`);
      assert.equal(r.response.followupPrompt, 'Was möchtest du noch wissen?');
    } finally {
      deleteSetting('session_followup');
    }
  }
});

test('Chat-Session haelt JEDE Antwort offen (Modus schlaegt Keyword)', async () => {
  await q('chat-modus an', 'chat-sticky');
  llmScript = [content('Irgendeine Antwort.')];
  const r = await q('beliebige frage jetzt', 'chat-sticky');
  assert.equal(r.response.followUp, true);
  assert.equal(isChatSession('chat-sticky'), true);
});

function userMessages(body: { messages: { role: string; content: string | null }[] }): string[] {
  return body.messages.filter((m) => m.role === 'user').map((m) => m.content ?? '');
}

test('memory_turns: Kontext-Tiefe konfigurierbar (Default 4)', async () => {
  setSetting('memory_turns', '1');
  try {
    llmScript = [content('antwort eins'), content('antwort zwei'), content('antwort drei')];
    await q('erste frage', 'mem1');
    await q('zweite frage', 'mem1');
    await q('dritte frage', 'mem1');
    // 3. LLM-Call: system + letzte Pair (1 Turn) + aktuelle Frage
    const third = llmBodies[2]!;
    const users = userMessages(third);
    assert.deepEqual(users, ['zweite frage', 'dritte frage']);
  } finally {
    deleteSetting('memory_turns');
  }
});

test('memory_turns: mit Default sieht der 3. Aufruf beide frueheren Pairs', async () => {
  llmScript = [content('antwort eins'), content('antwort zwei'), content('antwort drei')];
  await q('erste frage', 'mem2');
  await q('zweite frage', 'mem2');
  await q('dritte frage', 'mem2');
  const users = userMessages(llmBodies[2]!);
  assert.deepEqual(users, ['erste frage', 'zweite frage', 'dritte frage']);
});

test('memory_minutes: DB-Recall ueber Session-Grenzen mit Zeitfenster', async () => {
  const db = getDb();
  db.exec("DELETE FROM logs WHERE route = 'agent'");
  try {
    setSetting('memory_turns', '2');
    setSetting('memory_minutes', '30');
    // Frisch (< 5 min): Recall OHNE ALT-Hinweis, Pairs kommen direkt
    db.prepare(
      "INSERT INTO logs (session_id, query, route, response, ts) VALUES ('alt', 'alte frage frisch', 'agent', 'frische Antwort', datetime('now', '-2 minutes'))"
    ).run();
    resetSessionsForTests(); // In-Memory leer -> DB-Recall greift
    llmScript = [content('neue antwort')];
    await q('neue frage', 'mem-recall');
    let msgs = llmBodies[0]!.messages;
    assert.ok(!msgs.some((m) => m.role === 'system' && (m.content ?? '').includes('fruehere Unterhaltungen')), 'frischer Turn ohne ALT-Hinweis');
    assert.ok(msgs.some((m) => m.role === 'user' && m.content === 'alte frage frisch'), 'frischer Turn im Recall');
    assert.ok(msgs.some((m) => m.role === 'assistant' && m.content === 'frische Antwort'), 'frische Antwort im Recall');
    // Aelter als 5 min (aber im Fenster): ALT-Hinweis kommt dazu
    db.exec("DELETE FROM logs WHERE route = 'agent'");
    db.prepare(
      "INSERT INTO logs (session_id, query, route, response, ts) VALUES ('alt', 'alte frage alt', 'agent', 'alte Antwort', datetime('now', '-6 minutes'))"
    ).run();
    db.prepare(
      "INSERT INTO logs (session_id, query, route, response, ts) VALUES ('alt', 'alte frage uralt', 'agent', 'urale Antwort', datetime('now', '-35 minutes'))"
    ).run();
    resetSessionsForTests();
    llmBodies = [];
    llmScript = [content('neue antwort 2')];
    await q('neue frage zwei', 'mem-recall-2');
    msgs = llmBodies[0]!.messages;
    assert.ok(msgs.some((m) => m.role === 'system' && (m.content ?? '').includes('fruehere Unterhaltungen')), 'ALT-Hinweis bei >5min fehlt');
    assert.ok(msgs.some((m) => m.role === 'user' && m.content === 'alte frage alt'), 'Turn im Fenster (6 min) drin');
    assert.ok(!msgs.some((m) => (m.content ?? '').includes('alte frage uralt')), 'Turn ausserhalb des Fensters (35 min) raus');
  } finally {
    deleteSetting('memory_turns');
    deleteSetting('memory_minutes');
    db.exec("DELETE FROM logs WHERE route = 'agent'");
  }
});

test('Index-Cache: nach Funktions-/MCP-Call invalidiert, nach Basis-Lesetool nicht', async () => {
  const vorher = indexInvalidationsForTests();
  // Funktion (kind 'function') kann den Zustand aendern -> Cache verwerfen.
  llmScript = [toolCalls([{ name: 'fn_test_echo', args: '{"x":"a"}' }]), content('ok')];
  await q('echo bitte', 'inv-fn');
  assert.ok(indexInvalidationsForTests() > vorher, 'nach Funktions-Call invalidiert');

  const nachFn = indexInvalidationsForTests();
  // Basis-Lesetool (kind 'index_find') hat gerade gelesen -> nicht invalidieren.
  llmScript = [toolCalls([{ name: 'fn_find_entities', args: '{"query":"x"}' }]), content('ok')];
  await q('suche x', 'inv-index');
  assert.equal(indexInvalidationsForTests(), nachFn, 'Basis-Lesetool invalidiert nicht');

  // Explizit lesende Funktion (side_effect 'read') verwirft den Cache nicht.
  getDb().prepare("UPDATE tpl_functions SET side_effect = 'read' WHERE name = 'test_echo'").run();
  try {
    const nachRead = indexInvalidationsForTests();
    llmScript = [toolCalls([{ name: 'fn_test_echo', args: '{"x":"a"}' }]), content('ok')];
    await q('echo lesend', 'inv-read');
    assert.equal(indexInvalidationsForTests(), nachRead, 'read-Funktion invalidiert nicht');
  } finally {
    getDb().prepare("UPDATE tpl_functions SET side_effect = 'write' WHERE name = 'test_echo'").run();
  }
});

test('Issue #4: schreibender Vorgang mit Bestaetigung fragt nach und fuehrt nach ja aus', async () => {
  createAction({
    name: 'test_confirm_yes',
    mode: 'deterministic',
    trigger_phrases: '["schalter-um-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"bestaetigt"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
  const r1 = await q('schalter-um-test', 'conf-yes');
  assert.equal(r1.route, 'action');
  assert.match(r1.response.speech, /Soll ich/);
  assert.equal(r1.response.followUp, true);
  assert.ok(findStep(r1.trace, 'action.confirm_pending'), 'Nachfrage im Trace');

  const r2 = await q('ja', 'conf-yes');
  assert.equal(r2.route, 'action');
  assert.match(r2.response.speech, /Deterministisch: bestaetigt/);
  assert.ok(findStep(r2.trace, 'action.confirmed'), 'Bestaetigung im Trace');
});

test('Issue #4: nein verwirft den schreibenden Vorgang', async () => {
  createAction({
    name: 'test_confirm_no',
    mode: 'deterministic',
    trigger_phrases: '["schalter-aus-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"nie"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
  const r1 = await q('schalter-aus-test', 'conf-no');
  assert.match(r1.response.speech, /Soll ich/);
  const r2 = await q('nein', 'conf-no');
  assert.match(r2.response.speech, /Okay, ich mache nichts/);
  assert.ok(findStep(r2.trace, 'action.cancelled'));
  assert.equal(findStep(r2.trace, 'action.confirmed'), undefined, 'nichts ausgefuehrt');
});

test('Issue #4: abgelaufene Bestaetigung wird nicht eingeloest', async () => {
  const action = createAction({
    name: 'test_confirm_expired',
    mode: 'deterministic',
    trigger_phrases: '["schalter-expire-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"abgelaufen"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
  setPendingConfirm('conf-expired', action.id, 'schalter-expire-test', Date.now() - CONFIRM_TTL_MS - 1);
  const r = await q('ja', 'conf-expired');
  assert.ok(findStep(r.trace, 'action.confirm_expired'), 'Ablauf im Trace');
  assert.equal(findStep(r.trace, 'action.confirmed'), undefined, 'nichts eingeloest');
  assert.doesNotMatch(r.response.speech, /Deterministisch/);
});

test('Issue #4: geloeschter Vorgang beim ja wird sauber gemeldet', async () => {
  setPendingConfirm('conf-missing', 999_999, 'geloeschter vorgang');
  const r = await q('ja', 'conf-missing');
  assert.ok(findStep(r.trace, 'action.confirm_missing'));
  assert.match(r.response.speech, /existiert nicht mehr/);
});

test('Issue #4: andere Aeusserung verwirft die offene Bestaetigung', async () => {
  const action = createAction({
    name: 'test_confirm_discard',
    mode: 'deterministic',
    trigger_phrases: '["schalter-discard-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"verworfen"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
  setPendingConfirm('conf-discard', action.id, 'schalter-discard-test');
  llmScript = [content('Morgen wird es sonnig.')];
  const r = await q('wie wird das wetter morgen', 'conf-discard');
  assert.ok(findStep(r.trace, 'action.confirm_discarded'));
  assert.equal(findStep(r.trace, 'action.confirmed'), undefined, 'nichts ausgefuehrt');
  assert.match(r.response.speech, /sonnig/);
});

test('Issue #4: bestaetigte Aktion folgt der session_followup-Regel', async () => {
  createAction({
    name: 'test_confirm_followup',
    mode: 'deterministic',
    trigger_phrases: '["schalter-followup-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"folgt"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
  setSetting('session_followup', 'yes');
  setSetting('session_keywords', 'ja');
  try {
    const r1 = await q('schalter-followup-test', 'conf-follow');
    assert.match(r1.response.speech, /Soll ich/);
    const r2 = await q('ja', 'conf-follow');
    assert.match(r2.response.speech, /Deterministisch: folgt/);
    assert.equal(r2.response.followUp, true, 'session_followup greift auch nach Bestaetigung');
    assert.ok(r2.response.followupPrompt);
  } finally {
    deleteSetting('session_followup');
    deleteSetting('session_keywords');
  }
});

test('Issue #4: fremde userId kann die Bestaetigung nicht einloesen', async () => {
  const action = createAction({
    name: 'test_confirm_user',
    mode: 'deterministic',
    trigger_phrases: '["schalter-user-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"fremd"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'write',
    confirm: 1,
  });
  setPendingConfirm('conf-user', action.id, 'schalter-user-test', Date.now(), 'alice');
  const r = await q('ja', 'conf-user', 'bob');
  assert.ok(findStep(r.trace, 'action.confirm_foreign'), 'Bindung im Trace');
  assert.equal(findStep(r.trace, 'action.confirmed'), undefined, 'nichts ausgefuehrt');
  assert.doesNotMatch(r.response.speech, /Deterministisch/);
});

test('Issue #4: nur lesender Vorgang fragt auch mit confirm-Flag nicht nach', async () => {
  createAction({
    name: 'test_confirm_read',
    mode: 'deterministic',
    trigger_phrases: '["status-lese-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: 'test_fn_det',
    function_args: '{"wert":"gelesen"}',
    tools: '[]',
    enabled: 1,
    side_effect: 'read',
    confirm: 1,
  });
  const r = await q('status-lese-test', 'conf-read');
  assert.match(r.response.speech, /Deterministisch: gelesen/);
  assert.equal(findStep(r.trace, 'action.confirm_pending'), undefined);
});

test('Issue #4 Stufe 3: Tool-Parameter-Allowlist blockt zusaetzliche Argumente', async () => {
  createAction({
    name: 'test_param_limit',
    mode: 'llm',
    trigger_phrases: '["param-limit-test"]',
    fuzzy_threshold: 0.85,
    system_prompt: null,
    template: null,
    function_ref: null,
    function_args: null,
    tools: '["fn_test_echo"]',
    enabled: 1,
    tool_params: '{"fn_test_echo":["x"]}',
  });

  llmScript = [
    toolCalls([{ name: 'fn_test_echo', args: '{"x":"ok","y":"blockiert"}' }]),
    content('Erledigt.'),
  ];
  const r = await q('param-limit-test', 'param1');
  assert.ok(findStep(r.trace, 'tool.param_blocked'), 'Blockade im Trace');
  assert.equal(findStep(r.trace, 'tool.call'), undefined, 'kein Tool-Aufruf mit Extras');

  llmCalls = 0;
  llmScript = [
    toolCalls([{ name: 'fn_test_echo', args: '{"x":"ok"}' }]),
    content('Erledigt.'),
  ];
  const r2 = await q('param-limit-test', 'param2');
  assert.equal(findStep(r2.trace, 'tool.param_blocked'), undefined);
  assert.ok(findStep(r2.trace, 'tool.call'), 'erlaubter Aufruf laeuft');

  // F-017: verschachtelte Schluessel muessen ebenfalls in der Allowlist stehen.
  llmCalls = 0;
  llmScript = [
    toolCalls([{ name: 'fn_test_echo', args: '{"x":{"y":"blockiert"}}' }]),
    content('Erledigt.'),
  ];
  const r3 = await q('param-limit-test', 'param3');
  assert.ok(findStep(r3.trace, 'tool.param_blocked'), 'verschachtelter Key blockiert');
  assert.equal(findStep(r3.trace, 'tool.call'), undefined, 'kein Aufruf mit verschachteltem Extra-Key');
});
