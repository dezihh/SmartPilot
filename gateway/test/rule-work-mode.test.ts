// Arbeitsweise-Umschaltung deterministic | hybrid | llm:
// Tabellen A/B (selectedRuleMode, validateCapabilityRules), Manifest-Validierung,
// resolveRuleActions und Engine-Laufzeit (LLM-Calls, Tool-Loop, E7, confirm).
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.ADMIN_TOKEN = 'rwm-admin-token';
process.env.API_TOKEN = 'rwm-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'rwm-llm-key';
process.env.LLM_MODEL = 'rwm-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { createFunction } = await import('../src/db/functions.js');
const { createAction } = await import('../src/db/actions.js');
const { processQuery } = await import('../src/core/engine.js');
const { resetSessionsForTests } = await import('../src/core/session.js');
const {
  selectedRuleMode,
  validateCapabilityRules,
  validateManifest,
  validateStoredManifest,
  substituteManifest,
  resolveRuleActions,
} = await import('../src/core/packages.js');
const { selectFunctions } = await import('../src/core/functionSelection.js');
import type { PackageAction, PackageManifest } from '../src/core/packages.js';
import type { TraceEvent } from '../src/types.js';

const DB_PATH = tmpDb('rule-work-mode');
closeDb();
initDb(DB_PATH, true);
resetSessionsForTests();

// ---- Tabellen A/B (rein) ----

test('Tabelle A selectedRuleMode: Prioritaet llm > hybrid > deterministic, Fallback deterministic', () => {
  const cases: Array<{ modes: unknown; expected: 'deterministic' | 'hybrid' | 'llm' }> = [
    { modes: ['deterministic'], expected: 'deterministic' },
    { modes: ['hybrid'], expected: 'hybrid' },
    { modes: ['llm'], expected: 'llm' },
    { modes: ['deterministic', 'hybrid'], expected: 'hybrid' },
    { modes: ['deterministic', 'llm'], expected: 'llm' },
    { modes: ['hybrid', 'llm'], expected: 'llm' },
    { modes: ['deterministic', 'hybrid', 'llm'], expected: 'llm' },
    { modes: ['llm', 'hybrid', 'deterministic'], expected: 'llm' },
    { modes: [], expected: 'deterministic' },
    { modes: ['unbekannt'], expected: 'deterministic' },
    { modes: ['LLM'], expected: 'deterministic' },
    { modes: [123, null], expected: 'deterministic' },
    { modes: 'llm', expected: 'deterministic' },
    { modes: null, expected: 'deterministic' },
    { modes: undefined, expected: 'deterministic' },
  ];
  for (const c of cases) {
    assert.equal(selectedRuleMode(c.modes), c.expected, JSON.stringify(c.modes));
  }
});

test('Tabelle B validateCapabilityRules: Singletons, Legacy-Arrays, Defaults, unerlaubte Modi ohne Nebenwirkung', () => {
  const all = {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic', 'hybrid', 'llm'],
  };
  // Erlaubte Anfragen werden als Singleton gespeichert.
  const allowedCases: Array<{ requested: Record<string, unknown> | undefined; defaults?: unknown; expected: string[] }> = [
    { requested: { modes: ['deterministic'] }, expected: ['deterministic'] },
    { requested: { modes: ['hybrid'] }, expected: ['hybrid'] },
    { requested: { modes: ['llm'] }, expected: ['llm'] },
    { requested: { modes: ['deterministic', 'hybrid'] }, expected: ['hybrid'] },
    { requested: { modes: ['hybrid', 'llm'] }, expected: ['llm'] },
    { requested: { modes: ['deterministic', 'hybrid', 'llm'] }, expected: ['llm'] },
    { requested: { modes: ['hybrid', 'hybrid'] }, expected: ['hybrid'] },
    { requested: undefined, expected: ['deterministic'] },
    { requested: { confirm: false }, expected: ['deterministic'] },
    { requested: undefined, defaults: { modes: ['llm'] }, expected: ['llm'] },
    { requested: undefined, defaults: { modes: ['deterministic', 'hybrid'] }, expected: ['hybrid'] },
    { requested: { confirm: false }, defaults: { modes: ['llm'] }, expected: ['llm'] },
  ];
  for (const c of allowedCases) {
    const res = validateCapabilityRules(all, c.requested, c.defaults);
    assert.equal(res.ok, true, JSON.stringify(c));
    if (res.ok) assert.deepEqual(res.rules.modes, c.expected, JSON.stringify(c));
  }

  // Template ohne deterministic: Default = erster erlaubter Modus (Singleton).
  const noDet = validateCapabilityRules({ modes: ['hybrid', 'llm'] }, undefined);
  assert.equal(noDet.ok, true);
  if (noDet.ok) assert.deepEqual(noDet.rules.modes, ['hybrid']);
  const noDetRequested = validateCapabilityRules({ modes: ['hybrid', 'llm'] }, { modes: ['llm', 'hybrid'] });
  assert.equal(noDetRequested.ok, true);
  if (noDetRequested.ok) assert.deepEqual(noDetRequested.rules.modes, ['llm']);

  // Unerlaubte/leere/falsche Typen -> ok:false, keine stille Korrektur.
  const badRequested: Array<{ template: Record<string, unknown>; requested: unknown }> = [
    { template: all, requested: { modes: [] } },
    { template: all, requested: { modes: ['frei'] } },
    { template: all, requested: { modes: ['llm', 'frei'] } },
    { template: all, requested: { modes: 'llm' } },
    { template: all, requested: { modes: null } },
    { template: all, requested: null },
    { template: all, requested: [] },
    { template: all, requested: 'ja' },
    { template: { modes: ['deterministic', 'hybrid'] }, requested: { modes: ['llm'] } },
    { template: { modes: ['deterministic'] }, requested: { modes: ['hybrid'] } },
    { template: { modes: ['hybrid'] }, requested: { modes: ['deterministic'] } },
    { template: { modes: ['hybrid'] }, requested: { modes: ['llm'] } },
    { template: { modes: ['llm'] }, requested: { modes: ['deterministic'] } },
  ];
  for (const c of badRequested) {
    const templateBefore = JSON.stringify(c.template);
    const requestedBefore = JSON.stringify(c.requested);
    const res = validateCapabilityRules(c.template, c.requested);
    assert.equal(res.ok, false, JSON.stringify(c));
    assert.equal(JSON.stringify(c.template), templateBefore, 'Template unveraendert');
    assert.equal(JSON.stringify(c.requested), requestedBefore, 'Anfrage unveraendert');
  }
  const badDefaults = validateCapabilityRules(all, undefined, { modes: ['frei'] });
  assert.equal(badDefaults.ok, false);
  assert.ok(!('rules' in badDefaults));
});

// ---- Manifest-Typen/Validierung ----

function manifestWithAction(action: Record<string, unknown>, rules?: Record<string, unknown>) {
  return {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    ...(rules ? { rules } : {}),
    actions: [action],
  };
}

function manifestWithParam(param: Record<string, unknown>) {
  return {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    params: [param],
  };
}

test('Manifest-Validierung: mode_from_rules mit/ohne function_ref, Startmodi det/hybrid/llm, llm-Felder', () => {
  for (const mode of ['deterministic', 'hybrid', 'llm']) {
    const res = validateManifest(
      manifestWithAction({ name: 'a', mode, mode_from_rules: true, function_ref: 'f' })
    );
    assert.equal(res.ok, true, `Startmodus ${mode}: ${res.ok ? '' : res.errors.join('; ')}`);
    assert.equal(validateStoredManifest(manifestWithAction({ name: 'a', mode, mode_from_rules: true, function_ref: 'f' })).ok, true);
  }
  const noRef = validateManifest(manifestWithAction({ name: 'a', mode: 'llm', mode_from_rules: true }));
  assert.equal(noRef.ok, false);
  if (!noRef.ok) assert.ok(noRef.errors.some((e) => /mode_from_rules braucht function_ref/.test(e)));

  // llm_system_prompt/llm_tools nur mit mode_from_rules.
  const promptWithoutMarker = validateManifest(
    manifestWithAction({ name: 'a', mode: 'llm', llm_system_prompt: 'P' })
  );
  assert.equal(promptWithoutMarker.ok, false);
  const toolsWithoutMarker = validateManifest(
    manifestWithAction({ name: 'a', mode: 'llm', llm_tools: ['fn_f'] })
  );
  assert.equal(toolsWithoutMarker.ok, false);
  const validLlm = validateManifest(
    manifestWithAction({
      name: 'a',
      mode: 'llm',
      mode_from_rules: true,
      function_ref: 'f',
      llm_system_prompt: 'Prompt',
      llm_tools: ['fn_f', 'mcp_tool-1'],
    })
  );
  assert.equal(validLlm.ok, true, validLlm.ok ? '' : validLlm.errors.join('; '));
  // llm_system_prompt falscher Typ.
  assert.equal(
    validateManifest(
      manifestWithAction({ name: 'a', mode: 'llm', mode_from_rules: true, function_ref: 'f', llm_system_prompt: 5 })
    ).ok,
    false
  );
  // llm_tools leer / falscher Typ / ungueltiger Tool-Name.
  for (const badTools of [[], ['BAD TOOL'], ['UPPER'], [123], 'fn_f', null] as unknown[]) {
    assert.equal(
      validateManifest(
        manifestWithAction({ name: 'a', mode: 'llm', mode_from_rules: true, function_ref: 'f', llm_tools: badTools })
      ).ok,
      false,
      JSON.stringify(badTools)
    );
  }
});

test('Manifest-Validierung: rules.modes llm verlangt bestimmbare Tool-Liste je mode_from_rules-Aktion', () => {
  const rules = { modes: ['llm'] };
  // Fallback fn_<function_ref> reicht.
  const fallback = validateManifest(
    manifestWithAction({ name: 'a', mode: 'deterministic', mode_from_rules: true, function_ref: 'f' }, rules)
  );
  assert.equal(fallback.ok, true, fallback.ok ? '' : fallback.errors.join('; '));
  // Ohne function_ref weder llm_tools noch Fallback -> Fehler.
  const missingRef = validateManifest(
    manifestWithAction({ name: 'a', mode: 'deterministic', mode_from_rules: true }, rules)
  );
  assert.equal(missingRef.ok, false);
  // llm_tools explizit leer -> Fehler (nicht stiller Fallback auf leer).
  const emptyTools = validateManifest(
    manifestWithAction(
      { name: 'a', mode: 'deterministic', mode_from_rules: true, function_ref: 'f', llm_tools: [] },
      rules
    )
  );
  assert.equal(emptyTools.ok, false);
  // Ohne llm in rules.modes genuegt function_ref weiterhin.
  const detOnly = validateManifest(
    manifestWithAction(
      { name: 'a', mode: 'deterministic', mode_from_rules: true, function_ref: 'f' },
      { modes: ['deterministic'] }
    )
  );
  assert.equal(detOnly.ok, true);
});

test('Manifest-Validierung: showWhenMode hybrid/llm nur scope capability und nicht secret', () => {
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', showWhenMode: 'hybrid' })).ok,
    true
  );
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', showWhenMode: 'llm' })).ok,
    true
  );
  for (const bad of [
    { key: 'p', label: 'P', showWhenMode: 'llm' },
    { key: 'p', label: 'P', showWhenMode: 'hybrid' },
    { key: 'p', label: 'P', scope: 'capability', secret: true, showWhenMode: 'llm' },
    { key: 'p', label: 'P', scope: 'capability', type: 'password', showWhenMode: 'llm' },
    { key: 'p', label: 'P', scope: 'capability', showWhenMode: 'deterministic' },
    { key: 'p', label: 'P', scope: 'capability', showWhenMode: true },
  ]) {
    assert.equal(validateManifest(manifestWithParam(bad)).ok, false, JSON.stringify(bad));
  }
});

test('substituteManifest substituiert llm_system_prompt und llm_tools automatisch', () => {
  const manifest = {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'prompt', label: 'Prompt' },
      { key: 'tool', label: 'Tool' },
    ],
    actions: [
      {
        name: 'a',
        mode: 'deterministic',
        mode_from_rules: true,
        function_ref: 'f',
        llm_system_prompt: 'Prompt: ${prompt}',
        llm_tools: ['${tool}', 'fn_f'],
      },
    ],
  } as unknown as PackageManifest;
  const s = substituteManifest(manifest, { prompt: 'Hallo', tool: 'mcp_x' });
  assert.equal(s.actions![0]!.llm_system_prompt, 'Prompt: Hallo');
  assert.deepEqual(s.actions![0]!.llm_tools, ['mcp_x', 'fn_f']);
  // Rohes Manifest bleibt unveraendert.
  assert.equal((manifest.actions![0] as PackageAction).llm_system_prompt, 'Prompt: ${prompt}');
});

// ---- resolveRuleActions (rein) ----

test('resolveRuleActions: alle drei Modi, llm-Prompt/Tools, Fallback, Marker synchron, Roh-Manifest invariant', () => {
  const marked: PackageAction = {
    name: 'marked',
    mode: 'deterministic',
    mode_from_rules: true,
    function_ref: 'f',
    system_prompt: 'SYSTEM',
    tools: ['hybrid_tool'],
    llm_system_prompt: 'LLM-SYSTEM',
    llm_tools: ['llm_tool'],
    trigger_phrases: ['a, b'],
    confirm: false,
    enabled: true,
  };
  const second: PackageAction = { ...marked, name: 'marked2', llm_tools: undefined, llm_system_prompt: undefined };
  const manifest: PackageManifest = {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    actions: [marked, second],
  };
  const before = JSON.stringify(manifest);

  const det = resolveRuleActions(manifest, { modes: ['deterministic'], confirm: true });
  const detA = det.actions![0]!;
  assert.equal(detA.mode, 'deterministic');
  assert.equal(detA.system_prompt, 'SYSTEM');
  assert.deepEqual(detA.tools, ['hybrid_tool']);
  assert.equal(detA.confirm, true);
  assert.equal(detA.function_ref, 'f');
  assert.deepEqual(detA.trigger_phrases, ['a', 'b']);

  const hyb = resolveRuleActions(manifest, { modes: ['hybrid'], confirm: false });
  const hybA = hyb.actions![0]!;
  assert.equal(hybA.mode, 'hybrid');
  assert.equal(hybA.system_prompt, 'SYSTEM');
  assert.deepEqual(hybA.tools, ['hybrid_tool']);

  const llm = resolveRuleActions(manifest, { modes: ['llm'], confirm: true });
  for (const a of llm.actions!) {
    assert.equal(a.mode, 'llm');
    assert.equal(a.confirm, true);
    assert.equal(typeof a.system_prompt, 'string');
    assert.ok(Array.isArray(a.tools) && a.tools.length > 0, 'Tools nie leer/null');
  }
  const llmA = llm.actions!.find((a) => a.name === 'marked')!;
  assert.equal(llmA.system_prompt, 'LLM-SYSTEM');
  assert.deepEqual(llmA.tools, ['llm_tool']);
  const llmB = llm.actions!.find((a) => a.name === 'marked2')!;
  assert.equal(llmB.system_prompt, 'SYSTEM', 'Fallback system_prompt');
  assert.deepEqual(llmB.tools, ['fn_f'], 'Fallback fn_<function_ref>');

  // Legacy-Array mit llm+hybrid -> llm (Prioritaet); leere llm_tools fallen auf fn_<ref>.
  const legacy = resolveRuleActions(
    { ...manifest, actions: [{ ...marked, llm_tools: [] }] },
    { modes: ['hybrid', 'llm'], confirm: false }
  );
  assert.equal(legacy.actions![0]!.mode, 'llm');
  assert.deepEqual(legacy.actions![0]!.tools, ['fn_f']);

  assert.equal(JSON.stringify(manifest), before, 'Eingabe-Manifest unveraendert');
});

test('resolveRuleActions: Direktaufruf ohne rules.modes nutzt Manifest-Regeln (det falls erlaubt, sonst Prioritaet)', () => {
  const marked: PackageAction = {
    name: 'marked',
    mode: 'deterministic',
    mode_from_rules: true,
    function_ref: 'f',
    enabled: true,
  };
  const withRules = (modes?: ('deterministic' | 'hybrid' | 'llm')[]): PackageManifest => ({
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    ...(modes ? { rules: { modes } } : {}),
    actions: [marked],
  });
  assert.equal(resolveRuleActions(withRules(undefined), undefined).actions![0]!.mode, 'deterministic');
  assert.equal(
    resolveRuleActions(withRules(['deterministic', 'llm']), undefined).actions![0]!.mode,
    'deterministic',
    'deterministic erlaubt -> deterministic'
  );
  assert.equal(resolveRuleActions(withRules(['hybrid']), undefined).actions![0]!.mode, 'hybrid');
  assert.equal(resolveRuleActions(withRules(['hybrid', 'llm']), undefined).actions![0]!.mode, 'llm');
  assert.equal(resolveRuleActions(withRules(['llm']), undefined).actions![0]!.mode, 'llm');
});

test('functionSelection: llm_tools werden wie tools um abgewaehlte fn_*-Funktionen gefiltert', () => {
  const manifest = {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    functions: [
      { name: 'a', template: 'A' },
      { name: 'b', template: 'B' },
    ],
    actions: [
      {
        name: 'marked',
        mode: 'deterministic',
        mode_from_rules: true,
        function_ref: 'b',
        tools: ['fn_a', 'fn_b', 'mcp_tool'],
        llm_tools: ['fn_a', 'fn_b', 'mcp_tool'],
      },
    ],
    allowTools: ['fn_a', 'fn_b', 'mcp_tool'],
  } as unknown as PackageManifest;
  const res = selectFunctions(manifest, ['b']);
  assert.equal(res.ok, true, res.ok ? '' : res.errors.join('; '));
  if (!res.ok) return;
  const action = res.manifest.actions![0]!;
  assert.deepEqual(action.tools, ['fn_b', 'mcp_tool'], 'tools ohne abgewaehlte fn_a');
  assert.deepEqual(action.llm_tools, ['fn_b', 'mcp_tool'], 'llm_tools ohne abgewaehlte fn_a');
  assert.equal(action.function_ref, 'b');
  assert.deepEqual(res.manifest.allowTools, ['fn_b', 'mcp_tool']);
  assert.equal(JSON.stringify(res.manifest).includes('fn_a'), false, 'keine geloeschten Tool-Referenzen');
});

// ---- Engine-/Runtime-Verhalten ----

const originalFetch = globalThis.fetch;
let llmCalls = 0;
let llmFail = false;
let llmScript: unknown[] = [];
let llmBodies: { messages: { role: string; content: string | null }[]; tools?: unknown[] }[] = [];

function stubFetch(): void {
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (!String(url).includes('chat/completions')) {
      return { ok: false, status: 404, text: async () => '', json: async () => ({}) } as unknown as Response;
    }
    llmBodies.push(JSON.parse(String(init?.body ?? '{}')));
    const i = llmCalls++;
    if (llmFail) {
      return { ok: false, status: 500, text: async () => 'LLM kaputt', json: async () => ({}) } as unknown as Response;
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
            function: { name: c.name, args: c.args },
          })),
        },
      },
    ],
    usage: { prompt_tokens: 5, completion_tokens: 1 },
  };
}

function findStep(trace: TraceEvent[], step: string): TraceEvent | undefined {
  return trace.find((t) => t.step === step);
}

const MARKER_TEMPLATE: PackageManifest = {
  id: 'rwm',
  version: '1.0.0',
  name: 'RWM',
  summary: 'S',
  description: 'D',
  rules: { modes: ['deterministic', 'hybrid', 'llm'] },
  actions: [
    {
      name: 'rwm_action',
      mode: 'deterministic',
      mode_from_rules: true,
      function_ref: 'rwm_fn',
      system_prompt: 'HYBRID-PROMPT',
      llm_system_prompt: 'LLM-PROMPT',
      tools: ['hybrid_tool'],
      llm_tools: ['fn_rwm_fn'],
      trigger_phrases: ['rwm-trigger'],
      side_effect: 'write',
      enabled: true,
    },
  ],
};

function createResolvedAction(
  mode: 'deterministic' | 'hybrid' | 'llm',
  opts: { confirm?: boolean; trigger?: string; side_effect?: 'read' | 'write' } = {}
): void {
  const resolved = resolveRuleActions(MARKER_TEMPLATE, { modes: [mode], confirm: opts.confirm === true });
  const a = resolved.actions![0]!;
  createAction({
    name: a.name,
    mode: a.mode,
    trigger_phrases: JSON.stringify([opts.trigger ?? 'rwm-trigger']),
    fuzzy_threshold: null,
    system_prompt: a.system_prompt ?? null,
    template: a.template ?? null,
    function_ref: a.function_ref ?? null,
    function_args: null,
    tools: a.tools === undefined ? null : JSON.stringify(a.tools),
    enabled: 1,
    side_effect: opts.side_effect ?? a.side_effect ?? 'write',
    confirm: a.confirm ? 1 : 0,
  });
}

before(() => {
  createFunction({
    name: 'rwm_fn',
    description: 'RWM Testfunktion',
    template: 'Wert: fest',
    parameters: '{"type":"object","properties":{}}',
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
  stubFetch();
  getDb().exec('DELETE FROM actions; DELETE FROM logs; DELETE FROM settings;');
  resetSessionsForTests();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
});

async function q(text: string, sessionId: string) {
  return processQuery({ text, sessionId });
}

test('Engine: deterministic aus mode_from_rules ruft nie das LLM', async () => {
  createResolvedAction('deterministic', { trigger: 'rwm-det' });
  const r = await q('rwm-det', 'rwm-det-1');
  assert.equal(r.route, 'action');
  assert.equal(r.response.speech, 'Wert: fest');
  assert.equal(llmCalls, 0, 'kein LLM-Call deterministisch');
  assert.equal(findStep(r.trace, 'llm.usage'), undefined);
});

test('Engine: hybrid aus mode_from_rules ruft genau einmal LLM ohne Tools', async () => {
  createResolvedAction('hybrid', { trigger: 'rwm-hyb' });
  llmScript = [content('Hybrid formulierte Antwort.')];
  const r = await q('rwm-hyb', 'rwm-hyb-1');
  assert.equal(r.route, 'action');
  assert.equal(r.response.speech, 'Hybrid formulierte Antwort.');
  assert.equal(llmCalls, 1, 'genau ein LLM-Call hybrid');
  assert.equal(llmBodies[0]!.tools, undefined, 'hybrid sendet keine Tool-Specs');
  const systemMsg = llmBodies[0]!.messages.find((m) => m.role === 'system');
  assert.match(systemMsg?.content ?? '', /HYBRID-PROMPT/);
});

test('Engine: llm aus mode_from_rules macht Tool-Loop; Modell waehlt das Funktionstool', async () => {
  createResolvedAction('llm', { trigger: 'rwm-llm' });
  llmScript = [
    toolCalls([{ name: 'fn_rwm_fn', args: '{}' }]),
    content('Tool-Ergebnis verarbeitet.'),
  ];
  const r = await q('rwm-llm', 'rwm-llm-1');
  assert.equal(r.route, 'action');
  assert.equal(r.response.speech, 'Tool-Ergebnis verarbeitet.');
  assert.equal(llmCalls, 2, 'Tool-Runde + Antwort');
  const firstBody = llmBodies[0]!;
  const toolNames = (firstBody.tools ?? []).map(
    (t) => (t as { function?: { name?: string } }).function?.name
  );
  assert.ok(toolNames.includes('fn_rwm_fn'), `Tool-Specs enthalten fn_rwm_fn: ${JSON.stringify(toolNames)}`);
  const systemMsg = firstBody.messages.find((m) => m.role === 'system');
  assert.match(systemMsg?.content ?? '', /LLM-PROMPT/);
  const toolMsg = llmBodies[1]!.messages.find((m) => m.role === 'tool');
  assert.match(toolMsg?.content ?? '', /Wert: fest/);
  const toolCall = findStep(r.trace, 'tool.call');
  assert.ok(toolCall, 'Trace tool.call');
  assert.equal((toolCall!.detail as { tool?: string }).tool, 'fn_rwm_fn');
});

test('Engine: E7-Fallback bei Hybrid aus mode_from_rules liefert rohe Funktionsausgabe', async () => {
  createResolvedAction('hybrid', { trigger: 'rwm-e7' });
  llmFail = true;
  const r = await q('rwm-e7', 'rwm-e7-1');
  assert.equal(r.route, 'action');
  assert.equal(r.response.speech, 'Wert: fest');
  assert.ok(findStep(r.trace, 'hybrid.fallback'), 'Trace hybrid.fallback gesetzt');
  assert.ok(llmCalls >= 1, 'Provider wurde versucht');
});

test('Engine: write+confirm fragt vor der Ausfuehrung in allen drei Modi nach', async () => {
  for (const mode of ['deterministic', 'hybrid', 'llm'] as const) {
    llmCalls = 0;
    llmBodies = [];
    getDb().exec('DELETE FROM actions; DELETE FROM logs;');
    resetSessionsForTests();
    const trigger = `rwm-confirm-${mode}`;
    createResolvedAction(mode, { trigger, confirm: true, side_effect: 'write' });
    const r = await q(trigger, `rwm-confirm-${mode}-1`);
    assert.equal(r.route, 'action', mode);
    assert.match(r.response.speech, /Soll ich/, `${mode}: Rueckfrage`);
    assert.equal(r.response.followUp, true, mode);
    assert.ok(findStep(r.trace, 'action.confirm_pending'), `${mode}: confirm_pending`);
    assert.equal(llmCalls, 0, `${mode}: kein LLM vor Bestaetigung`);
    assert.equal(findStep(r.trace, 'tool.call'), undefined, `${mode}: kein Tool vor Bestaetigung`);
  }
});
