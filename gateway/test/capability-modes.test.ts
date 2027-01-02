// Reine Zustandsfunktionen rund um Modus-/Beispielwechsel:
// emptyFormState, exampleFormState und hasLosableValues als vollstaendige
// Uebergangsmatrix. Keine Netz-/LLM-Aufrufe in irgendeiner Zelle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RuleMode } from '../web/js/packages-view.js';
import {
  emptyFormState,
  exampleFormState,
  hasLosableValues,
  clampRulesToTemplate,
} from '../web/js/packages-view.js';

const FUNCTIONS = [
  { name: 'fn_a', description: 'A' },
  { name: 'fn_b', description: 'B' },
];

const PARAMS = [
  { key: 'base_url', label: 'URL', type: 'url', default: 'https://default.example' },
  { key: 'api_key', label: 'Key', type: 'password', secret: true },
  { key: 'token', label: 'Token', secret: true },
  { key: 'endpoint_id', label: 'Endpoint', default: '1' },
  { key: 'count', label: 'Anzahl', type: 'number', default: '2' },
  { key: 'command', label: 'Befehl', type: 'command' },
  { key: 'hybrid_prompt', label: 'Prompt', showWhenMode: 'hybrid', default: 'Standardprompt' },
];

const TEMPLATE_RULES = {
  write: true,
  confirm: true,
  ssml: false,
  askWhenUnsure: true,
  index: false,
  internet: false,
  shell: false,
  modes: ['deterministic', 'hybrid'] as RuleMode[],
  followUp: 'inherit' as const,
  followUpKeywords: [],
};

function withNoFetch(fn: () => void): void {
  const original = globalThis.fetch;
  let fetchCalls = 0;
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async () => {
      fetchCalls += 1;
      throw new Error('fetch darf in reinen Zustandsfunktionen nicht aufgerufen werden');
    },
  });
  try {
    fn();
    assert.equal(fetchCalls, 0, 'kein fetch-Aufruf in der Zustandsfunktion');
  } finally {
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: original });
  }
}

test('emptyFormState: Entscheidungstabelle je Parameterart, Funktionen alle, Regeln Template-Default', () => {
  const state = emptyFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    ruleDefaults: { write: false },
    values: {
      base_url: 'http://192.168.1.10:9000',
      api_key: 'secret-key',
      token: 'secret-token',
      endpoint_id: '9',
      count: '7',
      command: 'rm -rf /',
      hybrid_prompt: 'Prompt',
    },
    allowPrivate: ['base_url'],
  });
  assert.equal(state.title, '');
  assert.equal(state.params.base_url, 'http://192.168.1.10:9000', 'URL aus values uebernommen');
  assert.equal(state.params.api_key, 'secret-key', 'Passwort-Secret aus values uebernommen');
  assert.equal(state.params.token, 'secret-token', 'secret:true aus values uebernommen');
  for (const key of ['endpoint_id', 'count', 'command', 'hybrid_prompt']) {
    assert.equal(state.params[key], '', `${key}: Nicht-URL/Secret startet leer`);
  }
  assert.deepEqual(state.functions, ['fn_a', 'fn_b'], 'alle Funktionen an');
  assert.equal(state.rules.write, false, 'ruleDefaults wirkt');
  assert.equal(state.rules.confirm, true);
  assert.deepEqual(state.rules.modes, ['deterministic']);
  assert.deepEqual(state.allowPrivate, ['base_url'], 'nur URL-LAN-Haken erhalten');

  const emptyValues = emptyFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    values: { base_url: '', api_key: '', token: null },
    allowPrivate: ['base_url', 'api_key', 'endpoint_id'],
  });
  assert.equal(emptyValues.params.base_url, '', 'leere URL bleibt leer');
  assert.equal(emptyValues.params.api_key, '', 'leeres Secret bleibt leer');
  assert.equal(emptyValues.params.token, '');
  assert.deepEqual(emptyValues.allowPrivate, ['base_url'], 'LAN-Haken nur fuer URL-Felder');
});

test('exampleFormState: Uebergangsmatrix je Parameterart und Funktionsauswahl', () => {
  const baseCurrent = {
    params: {
      base_url: 'http://192.168.1.10:9000',
      api_key: 'typed-secret',
      token: 'typed-token',
      endpoint_id: '3',
      count: '7',
      command: 'echo alt',
      hybrid_prompt: 'Eigener Prompt',
    },
    allowPrivate: ['base_url'],
  };
  const example = {
    id: 'ex',
    label: 'Ex',
    title: 'Beispiel',
    params: {
      base_url: 'https://example.org',
      api_key: 'example-secret-darf-nicht-uebernommen-werden',
      token: 'example-token-darf-nicht-uebernommen-werden',
      endpoint_id: '5',
      command: 'echo neu',
      // count und hybrid_prompt fehlen absichtlich
    },
    functions: ['fn_b'],
    rules: { write: false, confirm: false, modes: ['hybrid'] },
  };

  const applied = exampleFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    example,
    current: baseCurrent,
  });
  assert.equal(applied.title, 'Beispiel');
  assert.equal(applied.params.base_url, 'https://example.org', 'URL aus Beispiel');
  assert.equal(applied.params.api_key, 'typed-secret', 'Secret nie aus Beispiel');
  assert.equal(applied.params.token, 'typed-token', 'secret:true nie aus Beispiel');
  assert.equal(applied.params.endpoint_id, '5', 'Beispielwert fuer Text');
  assert.equal(applied.params.count, '2', 'fehlender Beispielwert nutzt Manifest-Default');
  assert.equal(applied.params.command, 'echo neu', 'Beispielwert fuer Command');
  assert.equal(applied.params.hybrid_prompt, 'Standardprompt', 'fehlender showWhenMode-Wert nutzt Default');
  assert.deepEqual(applied.allowPrivate, ['base_url'], 'LAN-Haken bleibt erhalten');
  assert.deepEqual(applied.functions, ['fn_b'], 'Funktionsauswahl aus Beispiel');
  assert.equal(applied.rules.write, false, 'Beispiel-Regel geklemmt');
  assert.equal(applied.rules.confirm, false);
  assert.deepEqual(applied.rules.modes, ['deterministic', 'hybrid'], 'Deterministisch ergaenzt');

  // URL ohne Beispielwert behaelt aktuellen Wert; Nicht-URL/Secret nutzt Default (nie aktuell).
  const partial = exampleFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    example: { ...example, params: { endpoint_id: '5' } },
    current: baseCurrent,
  });
  assert.equal(partial.params.base_url, 'http://192.168.1.10:9000', 'URL ohne Beispiel behaelt aktuellen Wert');
  assert.equal(partial.params.api_key, 'typed-secret');
  assert.equal(partial.params.token, 'typed-token');
  assert.equal(partial.params.endpoint_id, '5');
  assert.equal(partial.params.count, '2', 'Nicht-URL/Secret faellt auf Manifest-Default zurueck');
  assert.equal(partial.params.command, '', 'ohne Default und ohne Beispiel leer');
  assert.equal(partial.params.hybrid_prompt, 'Standardprompt');
  assert.deepEqual(partial.allowPrivate, ['base_url']);

  const noExample = exampleFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    example: null,
    current: baseCurrent,
  });
  assert.equal(noExample.title, '');
  assert.equal(noExample.params.base_url, 'http://192.168.1.10:9000');
  assert.equal(noExample.params.api_key, 'typed-secret');
  assert.equal(noExample.params.token, 'typed-token');
  assert.equal(noExample.params.endpoint_id, '1', 'ohne Beispiel gilt Manifest-Default');
  assert.equal(noExample.params.count, '2');
  assert.equal(noExample.params.command, '');
  assert.equal(noExample.params.hybrid_prompt, 'Standardprompt');
  assert.deepEqual(noExample.functions, ['fn_a', 'fn_b'], 'ohne Beispiel alle Funktionen');

  // Unbekannte und leere Funktionslisten filtern auf bekannte, sonst alle.
  const unknownFunctions = exampleFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    example: { ...example, functions: ['unbekannt'] },
    current: baseCurrent,
  });
  assert.deepEqual(unknownFunctions.functions, ['fn_a', 'fn_b']);
  const emptyFunctions = exampleFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    example: { ...example, functions: [] },
    current: baseCurrent,
  });
  assert.deepEqual(emptyFunctions.functions, ['fn_a', 'fn_b']);
});

test('Uebergang Beispiel -> leer -> Beispiel: URL/Secret/LAN bleiben, Nicht-URL/Secret wechseln deterministisch', () => {
  const current = {
    params: {
      base_url: 'http://192.168.1.10:9000',
      api_key: 'secret',
      token: 'token',
      endpoint_id: '3',
      command: 'echo alt',
    },
    allowPrivate: ['base_url'],
  };
  const example = {
    id: 'ex',
    title: 'Titel',
    params: { endpoint_id: '4', command: 'echo beispiel', base_url: 'https://example.org' },
    functions: ['fn_a'],
  };
  const applied = exampleFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    example,
    current,
  });
  const cleared = emptyFormState({
    params: PARAMS,
    functions: FUNCTIONS,
    templateRules: TEMPLATE_RULES,
    values: applied.params,
    allowPrivate: applied.allowPrivate,
  });
  assert.equal(cleared.params.base_url, 'https://example.org', 'URL aus Beispiel bleibt beim Wechsel');
  assert.equal(cleared.params.api_key, 'secret');
  assert.equal(cleared.params.token, 'token');
  assert.equal(cleared.params.endpoint_id, '', 'Nicht-URL/Secret wird geleert');
  assert.equal(cleared.params.command, '');
  assert.deepEqual(cleared.functions, ['fn_a', 'fn_b'], 'Funktionen wieder alle an');
  assert.deepEqual(cleared.allowPrivate, ['base_url']);
});

test('hasLosableValues: jede Zelle der Entscheidungstabelle (negative Zellen ohne fetch)', () => {
  const defaults = clampRulesToTemplate(TEMPLATE_RULES, undefined, undefined);
  const defaultSelection = {
    write: defaults.write,
    confirm: defaults.confirm,
    ssml: defaults.ssml,
    askWhenUnsure: defaults.askWhenUnsure,
    index: defaults.index,
    internet: defaults.internet,
    shell: defaults.shell,
    modes: [...defaults.modes],
    followUp: defaults.followUp,
    followUpKeywords: [...defaults.followUpKeywords],
  };
  const base = {
    params: PARAMS,
    currentParams: { base_url: '', api_key: '', token: '', endpoint_id: '', count: '', command: '', hybrid_prompt: '' },
    title: '',
    functions: FUNCTIONS,
    currentFunctions: ['fn_a', 'fn_b'],
    templateRules: TEMPLATE_RULES,
    currentRules: defaultSelection,
    exampleId: '',
    assistSuggestion: null,
    previewVisible: false,
  };

  const cases: Array<{ name: string; overrides: Record<string, unknown>; expected: boolean }> = [
    { name: 'leer', overrides: {}, expected: false },
    { name: 'Titel leer mit Leerzeichen', overrides: { title: '   ' }, expected: false },
    { name: 'Titel gefuellt', overrides: { title: 'X' }, expected: true },
    { name: 'nur URL gefuellt', overrides: { currentParams: { ...base.currentParams, base_url: 'http://x' } }, expected: false },
    { name: 'nur Passwort-Secret gefuellt', overrides: { currentParams: { ...base.currentParams, api_key: 'x' } }, expected: false },
    { name: 'nur secret:true gefuellt', overrides: { currentParams: { ...base.currentParams, token: 'x' } }, expected: false },
    { name: 'URL+Secret+LAN', overrides: {
      currentParams: { ...base.currentParams, base_url: 'http://x', api_key: 'k', token: 't' },
      currentAllowPrivate: ['base_url'],
    }, expected: false },
    { name: 'Textfeld gefuellt', overrides: { currentParams: { ...base.currentParams, endpoint_id: '1' } }, expected: true },
    { name: 'Zahlenfeld gefuellt', overrides: { currentParams: { ...base.currentParams, count: '2' } }, expected: true },
    { name: 'Command gefuellt', overrides: { currentParams: { ...base.currentParams, command: 'echo x' } }, expected: true },
    { name: 'showWhenMode-Feld gefuellt', overrides: { currentParams: { ...base.currentParams, hybrid_prompt: 'P' } }, expected: true },
    { name: 'Funktionen alle an', overrides: { currentFunctions: ['fn_a', 'fn_b'] }, expected: false },
    { name: 'Funktion fehlt', overrides: { currentFunctions: ['fn_a'] }, expected: true },
    { name: 'keine Funktionen vorhanden', overrides: { functions: [], currentFunctions: [] }, expected: false },
    { name: 'Regeln Template-Default', overrides: { currentRules: { ...defaultSelection } }, expected: false },
    { name: 'Regel confirm geaendert', overrides: { currentRules: { ...defaultSelection, confirm: !defaultSelection.confirm } }, expected: true },
    { name: 'Regel mode geaendert', overrides: { currentRules: { ...defaultSelection, modes: ['deterministic', 'hybrid'] } }, expected: true },
    { name: 'FollowUpKeywords geaendert', overrides: { currentRules: { ...defaultSelection, followUpKeywords: ['liste'] } }, expected: true },
    { name: 'exampleId leer', overrides: { exampleId: '' }, expected: false },
    { name: 'exampleId gesetzt', overrides: { exampleId: 'ex1' }, expected: true },
    { name: 'KI-Vorschlag null', overrides: { assistSuggestion: null }, expected: false },
    { name: 'KI-Vorschlag offen (Objekt)', overrides: { assistSuggestion: { title: 'T' } }, expected: true },
    { name: 'KI-Vorschlag offen (true)', overrides: { assistSuggestion: true }, expected: true },
    { name: 'Vorschau aus', overrides: { previewVisible: false }, expected: false },
    { name: 'Vorschau sichtbar', overrides: { previewVisible: true }, expected: true },
  ];

  withNoFetch(() => {
    for (const testCase of cases) {
      assert.equal(
        hasLosableValues({ ...base, ...testCase.overrides }),
        testCase.expected,
        `${testCase.name}: erwartet ${testCase.expected}`,
      );
    }
  });
});

test('hasLosableValues: Beispiel-/Moduswechsel-Paare mit fetch-Sperre', () => {
  withNoFetch(() => {
    // Nur URL/API/LAN und Template-Defaults: Wechsel ist verlustfrei.
    const safe = hasLosableValues({
      params: PARAMS,
      currentParams: { base_url: 'http://192.168.1.10', api_key: 'k', token: 't' },
      title: '',
      functions: FUNCTIONS,
      currentFunctions: ['fn_a', 'fn_b'],
      templateRules: TEMPLATE_RULES,
      currentRules: undefined,
      exampleId: '',
      assistSuggestion: null,
      previewVisible: false,
    });
    assert.equal(safe, false);
    // Jede verlierbare Dimension einzeln aktiv.
    for (const overrides of [
      { title: 'T' },
      { currentParams: { endpoint_id: '1' } },
      { currentFunctions: ['fn_a'] },
      { currentRules: { confirm: false } },
      { exampleId: 'ex1' },
      { assistSuggestion: { title: 'KI' } },
      { previewVisible: true },
    ]) {
      assert.equal(
        hasLosableValues({
          params: PARAMS,
          currentParams: { base_url: 'http://x', api_key: 'k' },
          title: '',
          functions: FUNCTIONS,
          currentFunctions: ['fn_a', 'fn_b'],
          templateRules: TEMPLATE_RULES,
          currentRules: undefined,
          exampleId: '',
          assistSuggestion: null,
          previewVisible: false,
          ...overrides,
        }),
        true,
        JSON.stringify(overrides),
      );
    }
  });
});
