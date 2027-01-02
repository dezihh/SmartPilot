// Verhaltenstests fuer die exklusive Arbeitsweise-Umschaltung im
// Faehigkeiten-Dialog: drei Radio-Slots, Singleton-Persistenz, Werteerhalt,
// Alt-Snapshot-Hinweise, Shell-LLM-Warnung und Testtool-Haken. Hermetisch mit
// DOM-/fetch-Stubs, keine echten Netz-/LLM-Aufrufe.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Listener = (event?: { target?: FakeElement; type?: string }) => unknown;

interface FakeAttrs {
  [key: string]: string;
}

interface FakeNodeList {
  readonly length: number;
  [index: number]: FakeElement;
  item(index: number): FakeElement | null;
  forEach(cb: (value: FakeElement, key: number, list: FakeNodeList) => void, thisArg?: unknown): void;
  entries(): IterableIterator<[number, FakeElement]>;
  keys(): IterableIterator<number>;
  values(): IterableIterator<FakeElement>;
  [Symbol.iterator](): Iterator<FakeElement>;
}

function makeNodeList(items: FakeElement[]): FakeNodeList {
  const list: Record<PropertyKey, unknown> = {
    length: items.length,
    item: (index: number) => items[index] ?? null,
    forEach: (cb: (value: FakeElement, key: number, parent: FakeNodeList) => void, thisArg?: unknown) => {
      items.forEach((value, key) => cb.call(thisArg, value, key, list as unknown as FakeNodeList));
    },
    entries: () => items.entries(),
    keys: () => items.keys(),
    values: () => items.values(),
    [Symbol.iterator]: () => items[Symbol.iterator](),
  };
  items.forEach((item, index) => {
    list[index] = item;
  });
  return list as unknown as FakeNodeList;
}

function camel(name: string): string {
  return name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
}

function attrMatches(el: FakeElement, selector: string): boolean {
  if (selector.startsWith('#')) return el.id === selector.slice(1);
  if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
  const m = selector.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
  if (!m) return false;
  const key = m[1] ?? '';
  if (!(key in el.attrs)) return false;
  return m[2] === undefined || el.attrs[key] === m[2];
}

class FakeClassList {
  constructor(private readonly el: FakeElement) {}
  private names(): string[] {
    return this.el.className.split(/\s+/).filter(Boolean);
  }
  private save(names: string[]): void {
    this.el.className = names.join(' ');
  }
  add(...names: string[]): void {
    const current = this.names();
    for (const name of names) if (name && !current.includes(name)) current.push(name);
    this.save(current);
  }
  remove(...names: string[]): void {
    this.save(this.names().filter((name) => !names.includes(name)));
  }
  contains(name: string): boolean {
    return this.names().includes(name);
  }
  toggle(name: string, force?: boolean): boolean {
    const has = this.contains(name);
    const next = force === undefined ? !has : Boolean(force);
    if (next && !has) this.add(name);
    else if (!next && has) this.remove(name);
    return next;
  }
}

class FakeElement {
  tagName: string;
  attrs: FakeAttrs;
  dataset: Record<string, string> = {};
  id = '';
  value = '';
  checked = false;
  disabled = false;
  hidden = false;
  textContent = '';
  className = '';
  open = false;
  scrollCalls: unknown[] = [];
  focusCalls: unknown[] = [];
  focus(opts?: unknown): void {
    this.focusCalls.push(opts);
  }
  scrollIntoView(opts?: unknown): void {
    this.scrollCalls.push(opts);
  }
  onclick: (() => unknown) | null = null;
  parent: FakeElement | null = null;
  children: FakeElement[] = [];
  classList: FakeClassList;
  private listeners = new Map<string, Listener[]>();
  private html = '';

  constructor(tag = 'div', attrs: FakeAttrs = {}) {
    this.tagName = tag.toLowerCase();
    this.attrs = { ...attrs };
    this.id = attrs.id ?? '';
    if (attrs.class) this.className = attrs.class;
    this.classList = new FakeClassList(this);
    for (const [key, val] of Object.entries(attrs)) {
      if (key.startsWith('data-')) this.dataset[camel(key.slice(5))] = val;
    }
    if ('checked' in attrs) this.checked = true;
    if ('disabled' in attrs) this.disabled = true;
    if ('hidden' in attrs) this.hidden = true;
    if ('value' in attrs) this.value = attrs.value ?? '';
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(html: string) {
    this.html = html;
    this.children = [];
    const voidTags = new Set([
      'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
      'link', 'meta', 'param', 'source', 'track', 'wbr',
    ]);
    const stack: FakeElement[] = [this];
    for (const tagMatch of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g)) {
      const closing = tagMatch[1] === '/';
      const tag = (tagMatch[2] ?? 'div').toLowerCase();
      const attrText = tagMatch[3] ?? '';
      if (closing) {
        for (let i = stack.length - 1; i > 0; i -= 1) {
          if (stack[i]!.tagName === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const attrs: FakeAttrs = {};
      for (const attrMatch of attrText.matchAll(/([a-zA-Z_:][\w:.-]*)(?:="([^"]*)")?/g)) {
        const key = attrMatch[1] ?? '';
        if (!key) continue;
        attrs[key] = attrMatch[2] ?? '';
      }
      const child = new FakeElement(tag, attrs);
      const parent = stack[stack.length - 1]!;
      child.parent = parent;
      parent.children.push(child);
      if (!voidTags.has(tag) && !attrText.trim().endsWith('/')) stack.push(child);
    }
  }

  closest(selector: string): FakeElement | null {
    if (attrMatches(this, selector)) return this;
    return this.parent ? this.parent.closest(selector) : null;
  }

  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }

  dispatch(type: string, event: { target?: FakeElement } = {}): unknown[] {
    return (this.listeners.get(type) ?? []).map((fn) => fn({ target: event.target ?? this, type }));
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  querySelector(selector: string): FakeElement | null {
    for (const child of this.children) {
      if (attrMatches(child, selector)) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  querySelectorAll(selector: string): FakeNodeList {
    const out: FakeElement[] = [];
    for (const child of this.children) {
      if (attrMatches(child, selector)) out.push(child);
      for (const nested of child.querySelectorAll(selector)) out.push(nested);
    }
    return makeNodeList(out);
  }
}

const dialog = new FakeElement('dialog', { id: 'cap-dialog' });
const dialogTitle = new FakeElement('h3', { id: 'cap-dialog-title' });
const dialogBody = new FakeElement('div', { id: 'cap-dialog-body' });
const grid = new FakeElement('div', { id: 'cap-grid' });
const byId = new Map<string, FakeElement>([
  ['cap-dialog', dialog],
  ['cap-dialog-title', dialogTitle],
  ['cap-dialog-body', dialogBody],
  ['cap-grid', grid],
]);

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    getElementById: (id: string) => byId.get(id) ?? null,
    body: { dataset: { token: '' } },
    querySelector: () => null,
  },
});

let alerts: string[] = [];
Object.defineProperty(globalThis, 'alert', {
  configurable: true,
  value: (message: unknown) => { alerts.push(String(message)); },
});
Object.defineProperty(globalThis, 'confirm', { configurable: true, value: () => true });

interface RecordedCall {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}

interface MockResult {
  status?: number;
  json: unknown;
}

let calls: RecordedCall[] = [];
let handler: (call: RecordedCall) => MockResult | Promise<MockResult> = () => ({ json: {} });

function pathOf(url: string): string {
  const idx = url.indexOf('/api');
  return idx >= 0 ? url.slice(idx + 4) : url;
}

function mockResponse(data: unknown, status = 200): Response {
  return {
    ok: status < 400,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
  } as Response;
}

Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  value: async (input: string | URL, init?: RequestInit) => {
    const method = String(init?.method ?? 'GET').toUpperCase();
    const raw = init?.body && typeof init.body === 'string' ? init.body : null;
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const call = { url: String(input), method, body };
    calls.push(call);
    const result = await handler(call);
    return mockResponse(result.json, result.status ?? 200);
  },
});

const view = await import('../web/js/packages-view.js');
const { setUiLanguage, hasKey } = await import('../web/js/i18n.js');
const { PACKAGES_MESSAGES } = await import('../web/js/i18n-dict-packages.js');
const { CAPABILITIES_MESSAGES } = await import('../web/js/i18n-dict-capabilities.js');
const { loadCapabilities, openCapabilityCreate } = await import('../web/js/capabilities.js');

const BASE_RULES = {
  write: false,
  confirm: true,
  ssml: false,
  askWhenUnsure: true,
  index: false,
  internet: false,
  shell: false,
  modes: ['deterministic', 'hybrid', 'llm'],
  followUp: 'inherit',
  followUpKeywords: [],
};

const TEMPLATE = {
  id: 'shell-command',
  kind: 'template',
  title: 'Shell-Befehl',
  version: '2.0.0',
  summary: 'Vorlage',
};

const PREVIEW_OK = {
  ok: true,
  errors: [],
  title: 'Test',
  slug: 'test',
  functions: [],
  actions: [],
  httpConnections: [],
  indexes: [],
  rules: null,
  similar: [],
  confirmRequired: false,
  dangerous: false,
  dangerousItems: [],
  infoItems: [],
  commands: [],
};

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

function fireBubbling(el: FakeElement, type: string): unknown[] {
  const results: unknown[] = [];
  for (let current: FakeElement | null = el; current; current = current.parent) {
    results.push(...current.dispatch(type, { target: el }));
  }
  return results;
}

function isHidden(el: FakeElement): boolean {
  return el.hidden || el.classList.contains('hidden');
}

function openCreateHandler(cfg: Record<string, unknown>, extra?: (call: RecordedCall) => MockResult | null) {
  return (call: RecordedCall): MockResult => {
    const specific = extra?.(call) ?? null;
    if (specific) return specific;
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE] } };
    }
    if (call.method === 'GET' && path.endsWith('/config')) return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: { ...PREVIEW_OK, rules: cfg.rules } };
    if (call.method === 'POST' && path === '/capabilities') return { json: { title: 'Test' } };
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
}

function configWith(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'shell-command',
    title: 'Shell-Befehl',
    version: '2.0.0',
    params: [],
    functions: [],
    examples: [],
    values: {},
    guide: '',
    allowPrivate: [],
    manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
    rules: { ...BASE_RULES },
    manifestRules: { ...BASE_RULES },
    ...overrides,
  };
}

async function openCreate(cfg: Record<string, unknown>, templateId = 'shell-command', extra?: (call: RecordedCall) => MockResult | null): Promise<void> {
  calls = [];
  alerts = [];
  handler = openCreateHandler(cfg, extra);
  await loadCapabilities();
  openCapabilityCreate(templateId);
  await settle();
  const title = dialogBody.querySelector('#cap-title');
  assert.ok(title, 'Create-Formular gerendert');
  title.value = 'Test';
}

function radios(): FakeElement[] {
  return Array.from(dialogBody.querySelectorAll('[data-rule-mode-radio]'));
}

function radio(mode: string): FakeElement {
  const el = dialogBody.querySelector(`[data-rule-mode-radio="${mode}"]`);
  assert.ok(el, `Radio ${mode} vorhanden`);
  return el;
}

function workModeHtml(): string {
  const box = dialogBody.querySelector('#cap-work-mode');
  assert.ok(box, 'Arbeitsweise-Block vorhanden');
  return box.innerHTML;
}

afterEach(() => {
  setUiLanguage('de');
  alerts = [];
});

test('DE/EN-Paritaet: neue Arbeitsweise- und Aktionseditor-Keys, alte Texte entfernt', () => {
  const keys = [
    'packages.rules.mode.deterministic',
    'packages.rules.mode.hybrid',
    'packages.rules.mode.llm',
    'packages.rules.modeDesc.deterministic',
    'packages.rules.modeDesc.hybrid',
    'packages.rules.modeDesc.llm',
    'packages.rules.modeScopeNote',
    'packages.rules.modeFixedStatus',
    'packages.rules.fixedReason.portainer',
    'packages.rules.fixedReason.aufgabenliste',
    'packages.rules.fixedReason.beispielLlm',
    'packages.rules.fixedReason.generic',
    'packages.rules.legacyFixedMode',
    'packages.rules.legacyMixedModes',
    'packages.rules.legacyFunctionsOnly',
    'packages.rules.legacyNoSnapshot',
    'packages.rules.shellLlmWarning',
    'packages.rules.modeNotAllowed',
    'packages.rules.modeSnapshotNotAllowed',
    'packages.action.rulesSynced',
    'packages.action.modeNotAllowedByRules',
    'packages.action.modeNotAllowedNoList',
    'packages.action.rulesModeHelp',
    'capabilities.rules.shellLlmWarning',
  ];
  const dict = PACKAGES_MESSAGES as Record<string, { de?: string; en?: string } | undefined>;
  const capDict = CAPABILITIES_MESSAGES as Record<string, { de?: string; en?: string } | undefined>;
  for (const key of keys) {
    const entry = (dict[key] ?? capDict[key]) as { de?: string; en?: string } | undefined;
    assert.ok(entry, `${key} fehlt`);
    assert.ok((entry.de ?? '').trim().length > 0, `${key}: de fehlt`);
    assert.ok((entry.en ?? '').trim().length > 0, `${key}: en fehlt`);
  }
  for (const oldKey of [
    'packages.rules.modeFixedHint',
    'packages.rules.alwaysActive',
    'packages.rules.onlyMode',
  ]) {
    assert.equal(hasKey(oldKey), false, `${oldKey} ist entfernt`);
  }
  setUiLanguage('de');
  assert.equal(view.MODE_LABELS.deterministic, 'Deterministisch');
  assert.equal(view.MODE_LABELS.hybrid, 'Hybrid');
  assert.equal(view.MODE_LABELS.llm, 'KI (LLM)');
  setUiLanguage('en');
  assert.equal(view.MODE_LABELS.deterministic, 'Deterministic');
  assert.equal(view.MODE_LABELS.hybrid, 'Hybrid');
  assert.equal(view.MODE_LABELS.llm, 'AI (LLM)');
  assert.match(view.MODE_DESCRIPTIONS.hybrid, /exactly one LLM call without tools/);
  assert.equal(view.MODES_HELP.includes('Hybrid LLM support'), false);
});

test('Vorbelegung: ruleDefaults.modes vor Vorlagen-Default, nie ungefragt deterministisch', () => {
  const allowedAll = { ...BASE_RULES, modes: ['deterministic', 'hybrid', 'llm'] };
  assert.deepEqual(view.clampRulesToTemplate(allowedAll, undefined, { modes: ['hybrid'] }).modes, ['hybrid']);
  assert.deepEqual(view.clampRulesToTemplate({ ...BASE_RULES, modes: ['hybrid', 'llm'] }, undefined, undefined).modes, ['hybrid']);
  assert.deepEqual(view.clampRulesToTemplate({ ...BASE_RULES, modes: ['llm'] }, undefined, undefined).modes, ['llm']);
  assert.deepEqual(view.clampRulesToTemplate(allowedAll, undefined, undefined).modes, ['deterministic']);
  assert.deepEqual(
    view.clampRulesToTemplate({ ...BASE_RULES, modes: ['hybrid', 'llm'] }, { modes: ['deterministic'] }).modes,
    ['hybrid'],
    'nicht erlaubter Det wird nie beigemischt',
  );
  const state = view.workModeState({
    templateRules: { ...BASE_RULES, modes: ['hybrid', 'llm'] },
    manifest: { actions: [{ mode: 'hybrid', mode_from_rules: true }] },
    hasRuleActions: true,
    templateId: 'x',
  });
  assert.equal(state.selectedMode, 'hybrid');
  assert.equal(state.slots.find((s) => s.checked)?.mode, 'hybrid');
  assert.deepEqual(state.slots.filter((s) => s.checked).map((s) => s.mode), ['hybrid']);
  assert.equal(state.slots.find((s) => s.mode === 'deterministic')?.locked, true);
  assert.match(String(state.slots.find((s) => s.mode === 'deterministic')?.lockReason), /nicht erlaubt/);
});

test('Tabelle D: drei Radio-Slots, exklusiv, Payload nur ein Modus, kein Checkbox-Modell', async () => {
  const cfg = configWith();
  await openCreate(cfg);
  assert.equal(dialogBody.querySelectorAll('[data-rule-mode]').length, 0, 'kein altes Checkbox-Modell');
  assert.equal(dialogBody.querySelector('[data-rule-modes-fixed]'), null, 'kein verstecktes Fixed-Feld');
  const list = radios();
  assert.equal(list.length, 3, 'drei Slots immer sichtbar');
  assert.deepEqual(list.map((r) => r.dataset.ruleModeRadio), ['deterministic', 'hybrid', 'llm']);
  assert.ok(list.every((r) => r.attrs.name === 'cap-work-mode' && r.attrs.type === 'radio'));
  assert.ok(list.every((r) => r.disabled === false), 'alle erlaubten Slots aktiv');
  assert.equal(radio('deterministic').checked, true);
  assert.equal(radio('hybrid').checked, false);
  assert.equal(radio('llm').checked, false);
  assert.match(dialogBody.innerHTML, /<fieldset class="cap-work-modes" role="radiogroup"/);
  assert.equal(dialogBody.querySelectorAll('[data-rule-mode-radio]').length, 3);
  assert.equal(/type="checkbox"[^>]*data-rule-mode=/.test(workModeHtml()), false);

  const hybrid = radio('hybrid');
  hybrid.checked = true;
  fireBubbling(hybrid, 'change');
  assert.equal(radio('deterministic').checked, false, 'exklusiv: genau einer checked');
  assert.equal(radio('hybrid').checked, true);
  assert.equal(radio('llm').checked, false);
  assert.equal(dialogBody.querySelector('#cap-work-mode')!.dataset.effectiveMode, 'hybrid');

  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created);
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['hybrid']);
});

test('Werteerhalt: beide Prompts bleiben ueber alle Wechsel in Vorschau und Anlegen erhalten', async () => {
  const cfg = configWith({
    params: [
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
      {
        key: 'hybrid_prompt',
        label: 'Hybrid-Prompt',
        type: 'text',
        scope: 'capability',
        required: true,
        showWhenMode: 'hybrid',
      },
      {
        key: 'llm_prompt',
        label: 'LLM-Prompt',
        type: 'text',
        scope: 'capability',
        required: true,
        showWhenMode: 'llm',
      },
    ],
  });
  await openCreate(cfg);
  const hybridPrompt = dialogBody.querySelector('#param-hybrid_prompt')!;
  const llmPrompt = dialogBody.querySelector('#param-llm_prompt')!;
  const hybridField = hybridPrompt.closest('.field')!;
  const llmField = llmPrompt.closest('.field')!;
  assert.equal(isHidden(hybridPrompt), true, 'Hybrid-Prompt anfangs verborgen');
  assert.equal(isHidden(llmPrompt), true, 'LLM-Prompt anfangs verborgen');
  assert.equal(hybridPrompt.disabled, false, 'Felder werden nie deaktiviert');
  assert.equal(llmPrompt.disabled, false);
  assert.equal(hybridPrompt.attrs['data-show-when-mode'], 'hybrid');
  assert.equal(llmPrompt.attrs['data-show-when-mode'], 'llm');
  hybridPrompt.value = 'H-Prompt';
  llmPrompt.value = 'L-Prompt';

  const hybrid = radio('hybrid');
  hybrid.checked = true;
  fireBubbling(hybrid, 'change');
  assert.equal(isHidden(hybridPrompt), false);
  assert.equal(isHidden(llmPrompt), true);
  assert.deepEqual(hybridField.scrollCalls, [{ block: 'center', behavior: 'smooth' }], 'sichtbares Pflichtfeld gescrollt');
  assert.deepEqual(hybridPrompt.focusCalls, [{ preventScroll: true }], 'sichtbares Pflichtfeld fokussiert');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  let preview = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').at(-1)!;
  assert.deepEqual(preview.body?.params, {
    triggers: '',
    hybrid_prompt: 'H-Prompt',
    llm_prompt: 'L-Prompt',
  }, 'beide Prompt-Werte im Hybrid-Payload');
  assert.deepEqual((preview.body?.rules as Record<string, unknown>).modes, ['hybrid']);

  const llm = radio('llm');
  llm.checked = true;
  fireBubbling(llm, 'change');
  assert.equal(isHidden(hybridPrompt), true);
  assert.equal(isHidden(llmPrompt), false);
  assert.deepEqual(llmField.scrollCalls, [{ block: 'center', behavior: 'smooth' }], 'LLM-Pflichtfeld gescrollt');
  assert.deepEqual(llmPrompt.focusCalls, [{ preventScroll: true }], 'LLM-Pflichtfeld fokussiert');
  assert.equal(hybridPrompt.value, 'H-Prompt', 'Hybrid-Wert bleibt erhalten');
  assert.equal(llmPrompt.value, 'L-Prompt', 'LLM-Wert bleibt erhalten');

  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  preview = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').at(-1)!;
  assert.deepEqual(preview.body?.params, {
    triggers: '',
    hybrid_prompt: 'H-Prompt',
    llm_prompt: 'L-Prompt',
  }, 'beide Prompt-Werte im LLM-Payload');
  assert.deepEqual((preview.body?.rules as Record<string, unknown>).modes, ['llm']);
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities')!;
  assert.deepEqual(created.body?.params, {
    triggers: '',
    hybrid_prompt: 'H-Prompt',
    llm_prompt: 'L-Prompt',
  }, 'beide Prompt-Werte im Create-Payload');
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['llm']);
});

test('Re-Render nach Beispiel: erster Radio-Klick wirkt genau einmal, kein stale previewModel', async () => {
  const cfg = configWith({
    params: [
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
      { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
    ],
    examples: [
      {
        id: 'ex1',
        label: 'Beispiel',
        title: 'Beispiel-Titel',
        params: { triggers: 'beispiel' },
        rules: { write: false },
        functions: [],
      },
    ],
  });
  await openCreate(cfg);
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'ex1';
  fireBubbling(select, 'change');
  assert.equal(radio('deterministic').checked, true, 'Beispiel setzt Radio neu');
  assert.equal(dialogBody.querySelectorAll('[data-rule-mode-radio]').length, 3, 'nach Re-Render drei Radios');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length, 1);
  assert.notEqual(dialogBody.querySelector('#cap-preview')!.innerHTML, '');

  const llm = radio('llm');
  llm.checked = true;
  fireBubbling(llm, 'change');
  assert.equal(radio('deterministic').checked, false, 'erster Klick nach Re-Render greift');
  assert.equal(radio('llm').checked, true);
  assert.equal(dialogBody.querySelector('#cap-preview')!.innerHTML, '', 'Moduswechsel leert Vorschau');

  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const previews = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.equal(previews.length, 2, 'stale previewModel wurde verworfen; frische Vorschau angefragt');
  assert.deepEqual((previews.at(-1)!.body?.rules as Record<string, unknown>).modes, ['llm']);
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities')!;
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['llm']);
});

test('LLM-only: sichtbarer Festmodus mit Begruendung, deaktivierte Klicks aendern nichts', async () => {
  const cfg = configWith({
    id: 'portainer',
    title: 'Portainer',
    manifest: { actions: [{ name: '${cap}', mode: 'llm', mode_from_rules: true }] },
    rules: { ...BASE_RULES, modes: ['llm'] },
    manifestRules: { ...BASE_RULES, modes: ['llm'] },
  });
  const tpl = { ...TEMPLATE, id: 'portainer', title: 'Portainer' };
  calls = [];
  handler = (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) return { json: { installed: [tpl] } };
    return openCreateHandler(cfg)(call);
  };
  await loadCapabilities();
  openCapabilityCreate('portainer');
  await settle();
  dialogBody.querySelector('#cap-title')!.value = 'Test';
  const list = radios();
  assert.equal(list.length, 3);
  assert.ok(list.every((r) => r.disabled === true), 'nur ein Modus: alle Radios gesperrt');
  assert.equal(radio('llm').checked, true);
  assert.match(workModeHtml(), /id="cap-work-mode-fixed"[^>]*>Feste Arbeitsweise: KI \(LLM\) – /);
  assert.match(workModeHtml(), /Mehrere Werkzeuge und Container-Details brauchen die Endpoint- bzw\. Container-ID/);

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewHtml = dialogBody.querySelector('#cap-preview')!.innerHTML;
  assert.notEqual(previewHtml, '');
  const beforePreviews = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length;

  const det = radio('deterministic');
  det.checked = true;
  fireBubbling(det, 'change');
  assert.equal(det.checked, false, 'deaktivierter Klick wird verworfen');
  assert.equal(radio('llm').checked, true, 'Festmodus bleibt aktiv');
  assert.equal(dialogBody.querySelector('#cap-preview')!.innerHTML, previewHtml, 'Vorschau bleibt unveraendert');
  assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length, beforePreviews);

  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities')!;
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['llm']);
});

async function openEdit(cap: Record<string, unknown>, cfg: Record<string, unknown>): Promise<void> {
  calls = [];
  handler = (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [cap] } };
    if (call.method === 'GET' && path === `/packages/${String(cap.id)}/config`) return { json: cfg };
    if (call.method === 'PATCH' && path === `/capabilities/${String(cap.id)}`) return { json: { title: cap.title } };
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
  await loadCapabilities();
  const tile = grid.querySelector(`[data-cap-open="${String(cap.id)}"]`);
  assert.ok(tile, 'Faehigkeitskachel vorhanden');
  await tile.dispatch('click')[0];
  await settle();
}

test('Alt-Snapshot ohne llm: Slot sichtbar deaktiviert mit Snapshot-Hinweis, gespeicherter Modus vorbelegt', async () => {
  const snapshotRules = { ...BASE_RULES, modes: ['deterministic', 'hybrid'] };
  const cap = {
    id: 'cap_wetter_alt',
    title: 'Wetter alt',
    template_id: 'open-meteo-wetter',
    template_title: 'Wetter',
    template_installed: true,
    template_version: '1.2.0',
    template_update_available: false,
    enabled: true,
    attention: 0,
    version: '1.0.0',
    rules: null,
    items: [],
  };
  const cfg = configWith({
    id: 'cap_wetter_alt',
    template_id: 'open-meteo-wetter',
    manifest: { actions: [{ name: 'wetter', mode: 'hybrid', mode_from_rules: true }] },
    rules: JSON.stringify({ ...snapshotRules, modes: ['hybrid'] }),
    manifestRules: snapshotRules,
  });
  await openEdit(cap, cfg);
  const list = radios();
  assert.equal(list.length, 3, 'auch ohne llm bleibt der LLM-Slot sichtbar');
  const llm = radio('llm');
  assert.equal(llm.disabled, true, 'llm im Alt-Snapshot gesperrt');
  assert.match(workModeHtml(), /Durch gespeicherten Vorlagenstand nicht freigegeben, ggf\. neu anlegen/);
  const hybrid = radio('hybrid');
  assert.equal(hybrid.checked, true, 'gespeicherter Modus aus cfg.rules-String ist Vorbelegung');
  assert.equal(hybrid.disabled, false);
  assert.equal(radio('deterministic').checked, false);
  assert.equal(radio('deterministic').disabled, false);

  await dialogBody.querySelector('#cap-edit-save')!.dispatch('click')[0];
  await settle();
  const patch = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_wetter_alt');
  assert.ok(patch);
  assert.deepEqual((patch.body?.rules as Record<string, unknown>).modes, ['hybrid']);
});

test('Alt-Snapshot ohne mode_from_rules: Ist-Hinweis ohne aktives Schein-Radio', async () => {
  const cases: Array<{
    name: string;
    manifest: unknown;
    legacy?: boolean;
    expectChecked: boolean;
    expectText: RegExp;
  }> = [
    {
      name: 'gleicher Festmodus',
      manifest: { actions: [{ name: 'a', mode: 'deterministic' }] },
      expectChecked: true,
      expectText: /Fest: Deterministisch \(durch gespeicherten Vorlagenstand vorgegeben\)/,
    },
    {
      name: 'gemischte feste Vorgaenge',
      manifest: { actions: [{ name: 'a', mode: 'deterministic' }, { name: 'b', mode: 'hybrid' }] },
      expectChecked: false,
      expectText: /Mehrere fest verdrahtete Vorgänge mit eigenen Arbeitsweisen; zum gemeinsamen Umschalten aus aktualisierter Vorlage neu anlegen\./,
    },
    {
      name: 'nur Funktionen',
      manifest: { functions: [{ name: 'f' }] },
      expectChecked: false,
      expectText: /Funktion für den Assistenten, kein eigener Vorgang; für Umschaltung neu anlegen\./,
    },
    {
      name: 'Legacy ohne Snapshot',
      manifest: { functions: [{ name: 'f' }] },
      legacy: true,
      expectChecked: false,
      expectText: /Arbeitsweise je Vorgang im Expertenmenü\./,
    },
  ];
  let index = 0;
  for (const entry of cases) {
    index += 1;
    const cap = {
      id: `cap_alt_${index}`,
      title: `Alt ${index}`,
      template_id: 'shell-command',
      template_title: 'Shell-Befehl',
      template_installed: true,
      template_version: '1.0.0',
      template_update_available: false,
      enabled: true,
      attention: 0,
      version: '1.0.0',
      rules: { ...BASE_RULES, modes: ['deterministic'] },
      items: [],
    };
    const cfg = configWith({
      id: cap.id,
      template_id: 'shell-command',
      manifest: entry.manifest,
      legacy: entry.legacy === true,
      manifestSource: entry.legacy === true ? 'none' : 'stored',
      rules: { ...BASE_RULES, modes: ['deterministic'] },
      manifestRules: { ...BASE_RULES, modes: ['deterministic', 'hybrid'] },
    });
    await openEdit(cap, cfg);
    const list = radios();
    assert.equal(list.length, 3, `${entry.name}: drei Slots sichtbar`);
    assert.ok(list.every((r) => r.disabled === true), `${entry.name}: kein aktives Schein-Radio`);
    assert.equal(list.some((r) => r.checked === true), entry.expectChecked, `${entry.name}: checked-Zustand`);
    assert.match(workModeHtml(), entry.expectText, `${entry.name}: Ist-Hinweis`);
  }
});

test('Moduswechsel leert Vorschau und verhindert stale previewModel beim Anlegen', async () => {
  const cfg = configWith();
  await openCreate(cfg);
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length, 1);
  assert.notEqual(dialogBody.querySelector('#cap-preview')!.innerHTML, '');

  const hybrid = radio('hybrid');
  hybrid.checked = true;
  fireBubbling(hybrid, 'change');
  assert.equal(dialogBody.querySelector('#cap-preview')!.innerHTML, '', 'Vorschau nach Moduswechsel geleert');

  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const previews = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.equal(previews.length, 2, 'neue Vorschau statt stale Modell');
  assert.deepEqual((previews.at(-1)!.body?.rules as Record<string, unknown>).modes, ['hybrid']);
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities')!;
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['hybrid']);
});

test('Shell+LLM-Warnung erscheint nur bei LLM mit aktivem Shell', async () => {
  const cfg = configWith({
    rules: { ...BASE_RULES, shell: true },
    manifestRules: { ...BASE_RULES, shell: true },
  });
  await openCreate(cfg);
  const warn = dialogBody.querySelector('#cap-work-shell-llm-warning');
  assert.ok(warn, 'Warnzeile vorhanden, wenn Shell erlaubt ist');
  assert.equal(isHidden(warn), true, 'bei Deterministisch verborgen');
  assert.match(workModeHtml(), /KI-Arbeitsweise mit Shell/);

  const hybrid = radio('hybrid');
  hybrid.checked = true;
  fireBubbling(hybrid, 'change');
  assert.equal(isHidden(warn), true, 'bei Hybrid verborgen');

  const llm = radio('llm');
  llm.checked = true;
  fireBubbling(llm, 'change');
  assert.equal(isHidden(warn), false, 'bei LLM sichtbar');
  assert.match(workModeHtml(), /Die KI entscheidet, ob der fest hinterlegte Shell-Befehl ausgeführt wird/);
  assert.match(workModeHtml(), /Ausgabe und Anfrage gehen an den KI-Anbieter/);
  assert.match(workModeHtml(), /keine weitere Einzelbestätigung/);

  const det = radio('deterministic');
  det.checked = true;
  fireBubbling(det, 'change');
  assert.equal(isHidden(warn), true, 'zurueck auf Deterministisch wieder verborgen');

  await openCreate(configWith());
  assert.equal(dialogBody.querySelector('#cap-work-shell-llm-warning'), null, 'ohne Shell keine Warnzeile');
});

test('KI-Testtool-Haken nur bei Portainer/Wetter, nicht bei Shell; context.dangerousAck nur relevant', async () => {
  const shellCfg = {
    ...configWith({ dangerous: true, assist: { status: 'passed' } }),
    params: [{ key: 'base_url', type: 'url', required: true }, { key: 'command', type: 'command' }],
  };
  assert.equal(
    view.assistSectionHtml(shellCfg, { templateId: 'shell-command' }).includes('cap-assist-dangerous-ack'),
    false,
    'Shell hat kein Testwerkzeug -> kein Haken',
  );
  assert.equal(
    view.assistSectionHtml({ ...shellCfg, id: 'portainer' }, { templateId: 'portainer' }).includes('cap-assist-dangerous-ack'),
    true,
    'Portainer zeigt Haken',
  );
  assert.equal(
    view.assistSectionHtml({ ...shellCfg, id: 'open-meteo-wetter' }, { templateId: 'open-meteo-wetter' }).includes('cap-assist-dangerous-ack'),
    true,
    'Wetter zeigt Haken',
  );
  assert.equal(
    view.buildAssistRequest({
      templateId: 'shell-command',
      wish: 'x',
      context: { params: {}, functions: [], allowPrivate: [], dangerousAck: true },
    }).context.dangerousAck,
    undefined,
    'Shell sendet dangerousAck nicht',
  );
  assert.equal(
    view.buildAssistRequest({
      templateId: 'portainer',
      wish: 'x',
      context: { params: {}, functions: [], allowPrivate: [], dangerousAck: true },
    }).context.dangerousAck,
    true,
    'Portainer behaelt dangerousAck',
  );

  await openCreate({
    ...shellCfg,
    manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
  }, 'shell-command', (call) => {
    const path = pathOf(call.url);
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion: { title: 'T' }, explanation: 'E', warnings: [] } };
    }
    return null;
  });
  assert.equal(dialogBody.querySelector('#cap-assist-dangerous-ack'), null, 'kein Haken im Shell-Formular');
  assert.equal(dialogBody.querySelector('#cap-assist-wish') !== null, true, 'KI-Panel bleibt vorhanden');
  dialogBody.querySelector('#cap-assist-wish')!.value = 'Wunsch';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const assist = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/assist')!;
  assert.ok(assist);
  const context = assist.body?.context as Record<string, unknown>;
  assert.equal(Object.hasOwn(context, 'dangerousAck'), false, 'Shell-Request ohne dangerousAck');
});

test('EN-Renderpfad: Arbeitsweise-Texte und Begruendungen zweisprachig', async () => {
  setUiLanguage('en');
  const cfg = configWith({
    rules: { ...BASE_RULES, modes: ['deterministic', 'hybrid'] },
    manifestRules: { ...BASE_RULES, modes: ['deterministic', 'hybrid'] },
  });
  await openCreate(cfg);
  assert.match(dialogBody.innerHTML, /<h4>Mode of operation<\/h4>/);
  assert.match(dialogBody.innerHTML, /aria-label="Help on mode of operation"/);
  assert.match(workModeHtml(), /Deterministic/);
  assert.match(workModeHtml(), /Hybrid/);
  assert.match(workModeHtml(), /AI \(LLM\)/);
  assert.match(workModeHtml(), /Not allowed by the template/);
  assert.match(workModeHtml(), /No AI: the fixed function or raw data provides the answer directly/);
  assert.match(workModeHtml(), /The choice controls the generated action when a trigger matches/);
  assert.equal(workModeHtml().includes('Von der Vorlage nicht erlaubt'), false);
});

test('Aktionseditor: Modusfehler-Meldung mit erlaubten Modi DE/EN und Quelle fuer Sync-Hinweis', () => {
  const err = {
    code: 'invalid_action_mode_for_rules',
    message: 'Modus llm ist von den Regeln der Faehigkeit nicht erlaubt (deterministic, hybrid).',
    data: { code: 'invalid_action_mode_for_rules', error: 'Modus llm ist von den Regeln der Faehigkeit nicht erlaubt (deterministic, hybrid).' },
  };
  setUiLanguage('de');
  assert.equal(
    view.actionSaveErrorText(err),
    'Diese Arbeitsweise ist für den Vorgang nicht erlaubt. Erlaubt: deterministic, hybrid.',
  );
  setUiLanguage('en');
  assert.equal(
    view.actionSaveErrorText(err),
    'This mode is not allowed for the action. Allowed: deterministic, hybrid.',
  );
  assert.equal(
    view.actionSaveErrorText({ code: 'invalid_action_mode_for_rules', data: { code: 'invalid_action_mode_for_rules', allowedModes: ['hybrid'] } }),
    'This mode is not allowed for the action. Allowed: hybrid.',
  );
  assert.equal(view.actionSaveErrorText({ data: { code: 'invalid_action_mode_for_rules' } }), 'This mode is not allowed by the capability rules.');
  assert.equal(view.actionSaveErrorText({ code: 'other', message: 'x' }), '');

  const appSource = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  const saveFn = appSource.slice(appSource.indexOf('async function saveAction()'), appSource.indexOf('async function deleteActionUi()'));
  assert.match(saveFn, /try \{[\s\S]*catch \(e\)/);
  assert.match(saveFn, /actionSaveErrorText\(e\)/);
  assert.match(saveFn, /setActionStatus\(t\('packages\.action\.rulesSynced'\)\)/);
  assert.match(saveFn, /res\?\.rulesSynced === true/);
  assert.equal((saveFn.match(/alert\(/g) ?? []).length, 2, 'nur lokale Validierungs-Alerts, kein Alert fuer rulesSynced');
  const modeFn = appSource.slice(
    appSource.indexOf('function updateFunctionFieldVisibility()'),
    appSource.indexOf('function actionPayload()'),
  );
  assert.match(modeFn, /classList\.toggle\('hidden', \$\('action-mode'\)\.value === 'llm'\)/);
  assert.equal(/action-function'\)\.value\s*=/.test(modeFn), false, 'Moduswechsel loescht function_ref nicht');
  const openFn = appSource.slice(appSource.indexOf('function openActionEditor(id)'), appSource.indexOf('function updateFunctionFieldVisibility()'));
  assert.match(openFn, /fillFunctionSelect\(a\?\.function_ref \?\? ''\)/);
  assert.match(openFn, /rulesHelp\.textContent = t\('packages\.action\.rulesModeHelp'\)/);
  assert.match(appSource, /function actionPayload\(\)[\s\S]*function_ref: \$\('action-function'\)\.value \|\| null/);
  assert.match(html, /id="action-status"/);
  assert.match(html, /id="action-mode-rules-help"/);
});
