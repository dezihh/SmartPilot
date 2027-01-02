// Verhaltenstests fuer die Faehigkeiten-Seite (web/js/capabilities.js) mit
// minimalem DOM-Stub: deckt den echten Klick-/Render-Pfad ohne Browser ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';

type Listener = (event?: { target?: FakeElement }) => unknown;

interface FakeAttrs {
  [key: string]: string;
}

// Browser-NodeList: iterierbar und mit Index/forEach, aber ohne Array-Methoden
// wie find/filter/map/every. Der DOM-Stub muss das realistisch nachbilden.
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
    return (this.listeners.get(type) ?? []).map((fn) => fn({ target: event.target ?? this }));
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
const expertDialog = new FakeElement('dialog', { id: 'expert-dialog' });
const expertDialogTitle = new FakeElement('h3', { id: 'expert-dialog-title' });
const expertDialogBody = new FakeElement('div', { id: 'expert-dialog-body' });
const expertDialogClose = new FakeElement('button', { id: 'expert-dialog-close' });
const byId = new Map<string, FakeElement>([
  ['cap-dialog', dialog],
  ['cap-dialog-title', dialogTitle],
  ['cap-dialog-body', dialogBody],
  ['cap-grid', grid],
  ['expert-dialog', expertDialog],
  ['expert-dialog-title', expertDialogTitle],
  ['expert-dialog-body', expertDialogBody],
  ['expert-dialog-close', expertDialogClose],
]);

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    getElementById: (id: string) => byId.get(id) ?? null,
    body: { dataset: { token: '' } },
    querySelector: () => null,
  },
});

Object.defineProperty(globalThis, 'alert', { configurable: true, value: () => {} });
Object.defineProperty(globalThis, 'confirm', { configurable: true, value: () => true });

const { loadCapabilities, openCapabilityCreate } = await import('../web/js/capabilities.js');
const { setUiLanguage } = await import('../web/js/i18n.js');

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

const TEMPLATE = {
  id: 'shell-command',
  kind: 'template',
  title: 'Shell-Befehl',
  version: '1.0.0',
  summary: 'Führt Shell-Befehle aus.',
};

const TEMPLATE_CONFIG = {
  id: 'shell-command',
  title: 'Shell-Befehl',
  version: '1.0.0',
  params: [],
  functions: [],
  examples: [],
  values: {},
  guide: '',
  manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic'],
    followUp: 'inherit',
    followUpKeywords: [],
  },
};

const SIMILAR_PREVIEW = {
  ok: true,
  errors: [],
  title: 'Wetter Berlin',
  slug: 'wetter_berlin',
  functions: [],
  actions: [],
  httpConnections: [],
  indexes: [],
  rules: TEMPLATE_CONFIG.rules,
  similar: [
    { kind: 'capability', value: 'Wetter Berlin', existingKind: 'capability', existingValue: 'Wetter Bern', score: 0.9 },
  ],
  confirmRequired: true,
  dangerous: false,
  dangerousItems: [],
  infoItems: [],
  commands: [],
};

function baseHandler(extra: (call: RecordedCall) => MockResult | null): (call: RecordedCall) => MockResult {
  return (call) => {
    const specific = extra(call);
    if (specific) return specific;
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE] } };
    }
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
}

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

async function openCreateForm(): Promise<FakeElement> {
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  const title = dialogBody.querySelector('#cap-title');
  assert.ok(title, 'Create-Formular rendert');
  title.value = 'Wetter Berlin';
  return title;
}

test('Vorlagenkachel-Klick laedt die Paket-Konfiguration und oeffnet das Create-Formular', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: TEMPLATE_CONFIG };
    }
    return null;
  });

  await loadCapabilities();
  openCapabilityCreate();
  assert.match(dialogBody.innerHTML, /data-cap-template="shell-command"/, 'Vorlagenauswahl sichtbar');

  const tiles = dialogBody.querySelectorAll('[data-cap-template]');
  assert.equal(tiles.length, 1, 'eine Vorlagenkachel');
  const tile = tiles[0]!;
  const clickResult = tile.dispatch('click')[0];
  await Promise.all([clickResult, settle()]);

  assert.ok(
    calls.some((c) => c.method === 'GET' && pathOf(c.url) === '/packages/shell-command/config'),
    'Klick loest GET /packages/shell-command/config aus',
  );
  assert.ok(dialogBody.querySelector('#cap-title'), 'Create-Formular wird gerendert');
  assert.match(dialogTitle.textContent, /Shell-Befehl/, 'Dialogtitel zeigt die Vorlage');
});

test('Create-Formular zeigt Vorlagenbeschreibung, Command-Textarea und befuellt Beispiele weiter', async () => {
  calls = [];
  const cfg = {
    ...TEMPLATE_CONFIG,
    manifest: { description: 'Shell-Aufrufe: Vorlagenbeschreibung sichtbar.', summary: 'Kurz' },
    params: [
      { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability', placeholder: 'z. B. System-Uptime in Tagen abfragen' },
      { key: 'command', label: 'Shell-Befehl', type: 'command', scope: 'capability', placeholder: 'z. B. cat /proc/uptime' },
    ],
    examples: [
      {
        id: 'uptime',
        label: 'Uptime',
        title: 'System-Uptime',
        params: { description: 'System-Uptime in Tagen', command: 'cat /proc/uptime' },
        functions: [],
      },
    ],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: cfg };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: SIMILAR_PREVIEW };
    }
    return null;
  });

  await openCreateForm();
  assert.match(dialogBody.innerHTML, /Vorlage: <strong>Shell-Befehl<\/strong>/);
  assert.match(dialogBody.innerHTML, /<p class="field-help pkg-template-desc">Shell-Aufrufe: Vorlagenbeschreibung sichtbar\.<\/p>/);

  const desc = dialogBody.querySelector('#param-description');
  const command = dialogBody.querySelector('#param-command');
  assert.ok(desc, 'Beschreibungsfeld vorhanden');
  assert.ok(command, 'Befehlsfeld vorhanden');
  assert.equal(desc.tagName, 'textarea', 'Beschreibung als Textarea');
  assert.equal(desc.attrs.rows, '2');
  assert.equal(desc.attrs.class, 'plain');
  assert.equal(desc.attrs.placeholder, 'z. B. System-Uptime in Tagen abfragen');
  assert.equal(command.tagName, 'textarea', 'command als Textarea');
  assert.equal(command.attrs.rows, '3');
  assert.equal(command.attrs.class, 'mono');
  assert.notEqual(command.attrs['data-single-line'], undefined, 'command ist einzeilig markiert');
  assert.equal(command.attrs.placeholder, 'z. B. cat /proc/uptime');

  const select = dialogBody.querySelector('[data-example-select]');
  assert.ok(select, 'Beispielauswahl vorhanden');
  select.value = 'uptime';
  select.dispatch('change');
  assert.equal(desc.value, 'System-Uptime in Tagen', 'Beispiel fuellt die Beschreibung');
  assert.equal(command.value, 'cat /proc/uptime', 'Beispiel fuellt den Befehl');

  command.value = 'cat\n/proc/uptime';
  const previewBtn = dialogBody.querySelector('#cap-preview-go');
  assert.ok(previewBtn, 'Vorschau-Knopf vorhanden');
  await previewBtn.dispatch('click')[0];
  const previewCall = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').pop();
  assert.ok(previewCall, 'Vorschau wird angefragt');
  assert.deepEqual(previewCall.body?.params, {
    description: 'System-Uptime in Tagen',
    command: 'cat /proc/uptime',
  }, 'Zeilenumbrueche werden beim Sammeln zu Leerzeichen normalisiert');
});

test('Similar-Ack ueberlebt das erneute Vorschau-Rendern beim Anlegen', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: TEMPLATE_CONFIG };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: SIMILAR_PREVIEW };
    }
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { title: 'Wetter Berlin' } };
    }
    return null;
  });

  await openCreateForm();
  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');

  await createBtn.dispatch('click')[0];
  const previewEl = dialogBody.querySelector('#cap-preview');
  assert.ok(previewEl, 'Vorschau gerendert');
  let ack = previewEl.querySelector('#cap-similar-ack');
  assert.ok(ack, 'Similar-Ack gerendert');
  assert.equal(ack.checked, false, 'Ack startet ohne Haken');
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length,
    0,
    'ohne Haken wird nichts angelegt',
  );

  ack.checked = true;
  ack.dispatch('change');
  await createBtn.dispatch('click')[0];

  ack = previewEl.querySelector('#cap-similar-ack');
  assert.ok(ack, 'Ack nach Neu-Rendern vorhanden');
  assert.equal(ack.checked, true, 'Haken bleibt bei gleicher Similar-Signatur erhalten');
  await settle();
  const created = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.equal(created.length, 1, 'Anlegen wird genau einmal abgeschickt');
  assert.equal(created[0]!.body?.confirmSimilar, true, 'confirmSimilar wird nicht umgangen');
});

test('Similar-Ack wird nach Formularaenderung zurueckgesetzt', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: TEMPLATE_CONFIG };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: SIMILAR_PREVIEW };
    }
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { title: 'Wetter Berlin' } };
    }
    return null;
  });

  const title = await openCreateForm();
  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');

  await createBtn.dispatch('click')[0];
  const previewEl = dialogBody.querySelector('#cap-preview');
  assert.ok(previewEl, 'Vorschau gerendert');
  let ack = previewEl.querySelector('#cap-similar-ack');
  assert.ok(ack, 'Similar-Ack gerendert');
  ack.checked = true;
  ack.dispatch('change');

  title.value = 'Wetter Hamburg';
  dialogBody.dispatch('input', { target: title });
  assert.equal(previewEl.querySelector('#cap-similar-ack'), null, 'Formularaenderung leert die Vorschau');

  await createBtn.dispatch('click')[0];
  ack = previewEl.querySelector('#cap-similar-ack');
  assert.ok(ack, 'Ack neu gerendert');
  assert.equal(ack.checked, false, 'Haken nach Formularaenderung zurueckgesetzt');
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length,
    0,
    'ohne neuen Haken wird nichts angelegt',
  );
});

const ALL_TRUE_TEMPLATE_RULES = {
  write: false,
  confirm: true,
  ssml: true,
  askWhenUnsure: true,
  index: true,
  internet: true,
  shell: false,
  modes: ['deterministic'],
  followUp: 'inherit',
  followUpKeywords: [],
};

const PREVIEW_OK = {
  ok: true,
  errors: [],
  title: 'Wetter Berlin',
  slug: 'wetter_berlin',
  functions: [],
  actions: [],
  httpConnections: [],
  indexes: [],
  rules: TEMPLATE_CONFIG.rules,
  similar: [],
  confirmRequired: false,
  dangerous: false,
  dangerousItems: [],
  infoItems: [],
  commands: [],
};

function isHidden(el: FakeElement): boolean {
  return el.hidden || el.classList.contains('hidden');
}

// Browser-Events bubbeln vom Ziel zu den Vorfahren (die Handler der UI
// haengen u. a. am Dialog-Body). Der Stub bildet das fuer neue Tests nach.
function fireBubbling(el: FakeElement, type: string, event: { target?: FakeElement } = {}): unknown[] {
  const results: unknown[] = [];
  for (let current: FakeElement | null = el; current; current = current.parent) {
    results.push(...current.dispatch(type, { target: event.target ?? el }));
  }
  return results;
}

test('Regeln: confirm frei sichtbar, ssml/index/internet ausgeblendet; Anlegen sendet Vorlagenwerte', async () => {
  calls = [];
  const templateRules = ALL_TRUE_TEMPLATE_RULES;
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: { ...TEMPLATE_CONFIG, rules: templateRules } };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: { ...PREVIEW_OK, rules: templateRules } };
    }
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { title: 'Wetter Berlin' } };
    }
    return null;
  });

  await openCreateForm();
  const inputs = Object.fromEntries(
    Array.from(dialogBody.querySelectorAll('[data-rule]')).map((i) => [i.dataset.rule, i]),
  );
  for (const key of ['write', 'confirm', 'askWhenUnsure']) {
    const el = inputs[key];
    assert.ok(el, `${key} Checkbox vorhanden`);
    assert.equal(isHidden(el), false, `${key} sichtbar`);
  }
  for (const key of ['ssml', 'index', 'internet', 'shell']) {
    const el = inputs[key];
    assert.ok(el, `${key} versteckte Checkbox vorhanden`);
    assert.equal(isHidden(el), true, `${key} ausgeblendet`);
  }
  assert.equal(inputs.shell!.checked, false, 'shell uebernimmt den Vorlagenwert (false)');
  assert.doesNotMatch(dialogBody.innerHTML, />\s*Kommando\/Shell erlauben\s*</, 'kein sichtbarer Shell-Regelschalter');
  assert.equal(inputs.confirm!.disabled, false, 'confirm nicht gesperrt');
  assert.equal(inputs.confirm!.checked, true, 'confirm uebernimmt Vorlagen-Vorgabe');
  assert.equal(inputs.ssml!.checked, true, 'versteckte ssml uebernimmt Vorlagenwert');
  assert.equal(inputs.index!.checked, true, 'versteckte index uebernimmt Vorlagenwert');
  assert.equal(inputs.internet!.checked, true, 'versteckte internet uebernimmt Vorlagenwert');
  assert.match(dialogBody.innerHTML, /mode_from_rules-Aktion/, 'confirm-Hinweis nennt die verdrahtete Wirkung');
  assert.match(dialogBody.innerHTML, /Freie Fragen des Assistenten fragen nicht nach/, 'confirm-Hinweis grenzt Agent-Fragen ab');
  assert.match(dialogBody.innerHTML, /Vorlagen-Beispiele setzen die Rückfrage aus/, 'confirm-Hinweis nennt Beispiele');
  assert.doesNotMatch(dialogBody.innerHTML, /Vermerk|Derzeit nur/, 'kein Vermerk-Alttext mehr');
  assert.match(dialogBody.innerHTML, /metadaten/i, 'übrige Regelschalter ehrlich als Metadaten');
  assert.doesNotMatch(dialogBody.innerHTML, /Sprachausgabe mit Betonung|Geräteliste benutzen|Internet benutzen/);

  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');
  await createBtn.dispatch('click')[0];
  await settle();
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created, 'Anlegen wird abgeschickt');
  const sent = created.body?.rules as Record<string, unknown>;
  assert.equal(sent.confirm, true);
  assert.equal(sent.index, true);
  assert.equal(sent.internet, true);
  assert.equal(sent.ssml, true);
});

test('confirm ist frei umschaltbar: Anlegen sendet false ohne Klemme oder Fehler', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: TEMPLATE_CONFIG };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: PREVIEW_OK };
    }
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { title: 'Wetter Berlin' } };
    }
    return null;
  });

  await openCreateForm();
  const confirmBox = dialogBody.querySelector('[data-rule="confirm"]');
  assert.ok(confirmBox, 'confirm Checkbox vorhanden');
  assert.equal(confirmBox.checked, true);
  confirmBox.checked = false;
  confirmBox.dispatch('change');

  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');
  await createBtn.dispatch('click')[0];
  await settle();
  const previewCall = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.ok(previewCall, 'Vorschau wird angefragt');
  assert.equal((previewCall.body?.rules as Record<string, unknown>).confirm, false, 'confirm false in Vorschau');
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created, 'Anlegen wird abgeschickt');
  assert.equal((created.body?.rules as Record<string, unknown>).confirm, false, 'confirm false wird gesendet');
});

test('Bearbeiten erhaelt gespeicherte ausgeblendete Werte (internet:false bei Vorlage true)', async () => {
  calls = [];
  const templateRules = { ...ALL_TRUE_TEMPLATE_RULES, write: false, shell: false };
  const cap = {
    id: 'cap_shell_test',
    title: 'Shell Test',
    template_id: 'shell-command',
    template_title: 'Shell-Befehl',
    template_installed: true,
    template_version: '1.0.0',
    template_update_available: false,
    enabled: true,
    attention: 0,
    version: '1.0.0',
    rules: {
      ...templateRules,
      confirm: true,
      ssml: false,
      index: false,
      internet: false,
    },
    items: [],
  };
  const cfg = {
    id: cap.id,
    title: cap.title,
    version: '1.0.0',
    enabled: true,
    template_id: 'shell-command',
    params: [],
    values: {},
    examples: [],
    guide: '',
    allowPrivate: [],
    rules: templateRules,
    manifestRules: templateRules,
    manifest: { description: 'Shell-Aufrufe', summary: 'Kurz' },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [cap] } };
    if (call.method === 'GET' && path === '/packages/cap_shell_test/config') return { json: cfg };
    if (call.method === 'PATCH' && path === '/capabilities/cap_shell_test') return { json: { title: cap.title } };
    return null;
  });

  await loadCapabilities();
  const tileBtn = grid.querySelector('[data-cap-open="cap_shell_test"]');
  assert.ok(tileBtn, 'Faehigkeitskachel vorhanden');
  await tileBtn.dispatch('click')[0];
  await settle();

  const inputs = Object.fromEntries(
    Array.from(dialogBody.querySelectorAll('[data-rule]')).map((i) => [i.dataset.rule, i]),
  );
  for (const key of ['ssml', 'index', 'internet', 'shell']) {
    assert.ok(inputs[key], `${key} versteckte Checkbox vorhanden`);
    assert.equal(isHidden(inputs[key]!), true, `${key} ausgeblendet`);
    assert.equal(inputs[key]!.checked, false, `${key} behaelt gespeicherten Wert false`);
  }
  assert.equal(inputs.confirm!.checked, true);
  assert.equal(isHidden(inputs.confirm!), false);

  const saveBtn = dialogBody.querySelector('#cap-edit-save');
  assert.ok(saveBtn, 'Speichern-Knopf vorhanden');
  await saveBtn.dispatch('click')[0];
  await settle();
  const patch = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_shell_test');
  assert.ok(patch, 'PATCH wird gesendet');
  const sent = patch.body?.rules as Record<string, unknown>;
  assert.equal(sent.internet, false, 'gespeichertes internet:false bleibt erhalten');
  assert.equal(sent.index, false, 'gespeichertes index:false bleibt erhalten');
  assert.equal(sent.ssml, false, 'gespeichertes ssml:false bleibt erhalten');
  assert.equal(sent.confirm, true, 'gespeichertes confirm:true bleibt erhalten');
});

test('Arbeitsweise: Deterministisch ist gesperrter Standard, Hybrid-LLM-Unterstützung optional', async () => {
  calls = [];
  const templateRules = { ...TEMPLATE_CONFIG.rules, modes: ['deterministic', 'hybrid'] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: { ...TEMPLATE_CONFIG, rules: templateRules } };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: { ...PREVIEW_OK, rules: templateRules } };
    }
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { title: 'Wetter Berlin' } };
    }
    return null;
  });

  await openCreateForm();
  const modeInputs = Array.from(dialogBody.querySelectorAll('[data-rule-mode]'));
  assert.equal(modeInputs.length, 2, 'genau zwei erlaubte Arbeitsweisen sichtbar');
  assert.deepEqual(modeInputs.map((i) => i.dataset.ruleMode), ['deterministic', 'hybrid']);
  const det = dialogBody.querySelector('[data-rule-mode="deterministic"]')!;
  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  assert.equal(det.checked, true, 'Deterministisch ist angehakt');
  assert.equal(det.disabled, true, 'Deterministisch ist nicht abwaehlbar');
  assert.equal(hybrid.checked, false, 'Hybrid-LLM-Unterstützung startet aus');
  assert.equal(hybrid.disabled, false, 'Hybrid-LLM-Unterstützung ist frei waehlbar');
  assert.equal(dialogBody.querySelector('[data-rule-mode="llm"]'), null, 'nicht erlaubtes KI-Feld fehlt');
  const modeSection =
    dialogBody.innerHTML.match(/<h4>Arbeitsweise<\/h4>[\s\S]*?<div class="cap-rules">([\s\S]*?)<\/div>/)?.[1] ?? '';
  assert.match(
    modeSection,
    /data-rule-mode="deterministic"[^>]*> Deterministisch \(Standard, immer aktiv\)</,
    'Checkbox-Label Deterministisch mit Standard-Hinweis',
  );
  assert.match(
    modeSection,
    /data-rule-mode="hybrid"[^>]*> Hybrid-LLM-Unterstützung</,
    'Checkbox-Label Hybrid-LLM-Unterstützung',
  );
  assert.doesNotMatch(modeSection, /KI/, 'kein KI-Label bei den Checkboxen');
  assert.doesNotMatch(dialogBody.innerHTML, /erlaubt diese Arbeitsweise nicht/, 'kein Sperrgrund fuer nicht erlaubte Modi');

  assert.match(
    dialogBody.innerHTML,
    /<div class="field-head">\s*<h4>Arbeitsweise<\/h4>\s*<button type="button" class="help" data-help="[^"]+" aria-label="Hilfe zu Arbeitsweise">\?<\/button>\s*<\/div>/,
    'Arbeitsweise traegt einen Hilfe-Button im field-head',
  );
  const modesHelp = dialogBody.querySelector('[aria-label="Hilfe zu Arbeitsweise"]');
  assert.ok(modesHelp, 'Hilfe-Button zu Arbeitsweise vorhanden');
  assert.equal(modesHelp.tagName, 'button');
  assert.match(modesHelp.getAttribute('class') ?? '', /\bhelp\b/);
  const modesHelpText = modesHelp.getAttribute('data-help') ?? '';
  assert.match(modesHelpText, /Deterministisch/);
  assert.match(modesHelpText, /deterministisch/);
  assert.match(modesHelpText, /hybrid/);
  assert.match(modesHelpText, /LLM/);
  assert.match(modesHelpText, /KI/);
  assert.match(modesHelpText, /Hybrid-Prompt/);
  assert.match(modesHelpText, /mode_from_rules-Aktion steuert die Arbeitsweise den erzeugten Vorgang/);
  assert.match(modesHelpText, /ohne mode_from_rules-Aktion bleibt die Auswahl ein zulässiger Rahmen/);
  assert.equal(modesHelpText.includes('Vermerk'), false, 'kein Vermerk-Alttext im Hilfe-Text');

  // Hybrid anhaken sendet Det + Hybrid.
  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');
  hybrid.checked = true;
  await createBtn.dispatch('click')[0];
  await settle();
  const withHybrid = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(withHybrid, 'Anlegen mit Hybrid wird abgeschickt');
  assert.deepEqual(
    (withHybrid.body?.rules as Record<string, unknown>).modes,
    ['deterministic', 'hybrid'],
    'Hybrid wird zusaetzlich zu Deterministisch gesendet',
  );

  // Ohne Haken bleibt es bei Deterministisch.
  calls = [];
  await openCreateForm();
  const hybridFresh = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  assert.equal(hybridFresh.checked, false, 'Hybrid startet wieder aus');
  hybridFresh.checked = false;
  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const detOnly = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(detOnly, 'Anlegen ohne Hybrid wird abgeschickt');
  assert.deepEqual(
    (detOnly.body?.rules as Record<string, unknown>).modes,
    ['deterministic'],
    'ohne Haken nur Deterministisch gesendet',
  );

  // Auch eine geleerte Auswahl bleibt nicht leer.
  calls = [];
  await openCreateForm();
  for (const input of dialogBody.querySelectorAll('[data-rule-mode]')) input.checked = false;
  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const forced = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(forced, 'Anlegen klappt auch bei geleerter Auswahl');
  assert.deepEqual(
    (forced.body?.rules as Record<string, unknown>).modes,
    ['deterministic'],
    'Deterministisch wird beim Speichern immer ergaenzt',
  );
});

test('Arbeitsweise: einzelne erlaubte Arbeitsweise sichtbar, angehakt und gesperrt', async () => {
  calls = [];
  const templateRules = { ...TEMPLATE_CONFIG.rules, modes: ['llm'] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: { ...TEMPLATE_CONFIG, rules: templateRules } };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: { ...PREVIEW_OK, rules: templateRules } };
    }
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { title: 'Wetter Berlin' } };
    }
    return null;
  });

  await openCreateForm();
  const modeInputs = dialogBody.querySelectorAll('[data-rule-mode]');
  assert.equal(modeInputs.length, 1, 'genau eine Arbeitsweise sichtbar');
  const modeInput = modeInputs[0]!;
  assert.equal(modeInput.dataset.ruleMode, 'llm');
  assert.equal(modeInput.checked, true, 'einzige Arbeitsweise ist angehakt');
  assert.equal(modeInput.disabled, true, 'einzige Arbeitsweise ist gesperrt');
  assert.match(dialogBody.innerHTML, /erlaubt nur diese Arbeitsweise/);
  assert.doesNotMatch(dialogBody.innerHTML, /erlaubt diese Arbeitsweise nicht/);
  assert.match(
    dialogBody.innerHTML,
    /data-rule-mode="llm"[^>]*> KI \(Die Vorlage erlaubt nur diese Arbeitsweise\.\)</,
    'llm-only bleibt gesperrter KI-Modus',
  );

  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');
  await createBtn.dispatch('click')[0];
  await settle();
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created, 'Anlegen wird abgeschickt');
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['llm']);
});

test('Arbeitsweise: Portainer-Vorlage mit allen drei Modi (Det gesperrt, Hybrid/KI optional)', async () => {
  calls = [];
  const portainer = { id: 'portainer', kind: 'template', title: 'Portainer', version: '1.0.0', summary: 'Container' };
  const templateRules = { ...TEMPLATE_CONFIG.rules, modes: ['deterministic', 'hybrid', 'llm'] };
  const cfg = { ...TEMPLATE_CONFIG, id: 'portainer', title: 'Portainer', rules: templateRules };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE, portainer] } };
    }
    if (call.method === 'GET' && path === '/packages/portainer/config') return { json: cfg };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('portainer');
  await settle();

  const inputs = Array.from(dialogBody.querySelectorAll('[data-rule-mode]'));
  assert.deepEqual(inputs.map((i) => i.dataset.ruleMode), ['deterministic', 'llm', 'hybrid']);
  const det = dialogBody.querySelector('[data-rule-mode="deterministic"]')!;
  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  const llm = dialogBody.querySelector('[data-rule-mode="llm"]')!;
  assert.equal(det.checked, true);
  assert.equal(det.disabled, true);
  assert.equal(hybrid.checked, false);
  assert.equal(hybrid.disabled, false);
  assert.equal(llm.checked, false);
  assert.equal(llm.disabled, false);
  assert.match(dialogBody.innerHTML, /data-rule-mode="deterministic"[^>]*> Deterministisch \(Standard, immer aktiv\)</);
  assert.match(dialogBody.innerHTML, /data-rule-mode="hybrid"[^>]*> Hybrid-LLM-Unterstützung</);
  assert.match(dialogBody.innerHTML, /data-rule-mode="llm"[^>]*> KI</);
});

test('Create-Formular: Portainer zeigt base_url, api_key und endpoint_id leer (kein stiller Default)', async () => {
  calls = [];
  const portainer = { id: 'portainer', kind: 'template', title: 'Portainer', version: '1.3.0', summary: 'Container' };
  const cfg = {
    ...TEMPLATE_CONFIG,
    id: 'portainer',
    title: 'Portainer',
    version: '1.3.0',
    params: [
      {
        key: 'base_url',
        label: 'Portainer-URL',
        type: 'url',
        scope: 'capability',
        required: true,
        placeholder: 'http://192.168.1.10:9000',
      },
      {
        key: 'api_key',
        label: 'Portainer API-Key',
        type: 'password',
        secret: true,
        scope: 'capability',
        required: true,
      },
      {
        key: 'endpoint_id',
        label: 'Endpoint-ID',
        scope: 'capability',
        required: true,
        default: '1',
        placeholder: '1',
      },
    ],
    values: {},
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE, portainer] } };
    }
    if (call.method === 'GET' && path === '/packages/portainer/config') return { json: cfg };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('portainer');
  await settle();

  const base = dialogBody.querySelector('[data-param="base_url"]');
  assert.ok(base, 'base_url im Erstellen-Dialog sichtbar');
  assert.equal(base.attrs.type, 'url', 'base_url ist ein URL-Feld');
  assert.equal(base.value, '', 'base_url nicht aus der Vorlage vorbelegt');
  assert.equal(base.attrs.placeholder, 'http://192.168.1.10:9000');
  const lan = dialogBody.querySelector('[data-lan-param="base_url"]');
  assert.ok(lan, 'LAN-Haken fuer base_url sichtbar');
  assert.equal(lan.checked, false, 'LAN-Haken nicht vorausgewaehlt');
  const key = dialogBody.querySelector('[data-param="api_key"]');
  assert.ok(key, 'api_key im Erstellen-Dialog sichtbar');
  assert.equal(key.attrs.type, 'password', 'api_key ist ein Passwortfeld');
  assert.equal(key.value, '', 'Passwortfeld leer');
  assert.match(dialogBody.innerHTML, /Portainer API-Key \*/);
  assert.doesNotMatch(dialogBody.innerHTML, /\(gesetzt\)/, 'kein gespeichertes Secret vorbelegt');
  const endpoint = dialogBody.querySelector('[data-param="endpoint_id"]');
  assert.ok(endpoint, 'endpoint_id im Erstellen-Dialog sichtbar');
  assert.equal(endpoint.value, '', 'Default 1 wird nicht still vorbelegt');
  assert.equal(endpoint.attrs.placeholder, '1');
  assert.match(dialogBody.innerHTML, /Endpoint-ID \*/);
});

test('Create-Formular Portainer 1.5.0: manuelle Felder, KI-Hinweis/Sprung und Secret-Ausschluss', async () => {
  calls = [];
  const portainer = { id: 'portainer', kind: 'template', title: 'Portainer', version: '1.5.0', summary: 'Container' };
  const portainerCfg = {
    ...TEMPLATE_CONFIG,
    id: 'portainer',
    title: 'Portainer',
    version: '1.5.0',
    manifest: { actions: [{ name: '${cap}', mode: 'llm' }] },
    rules: { ...TEMPLATE_CONFIG.rules, modes: ['llm'] },
    params: [
      {
        key: 'base_url',
        label: 'Portainer-URL',
        type: 'url',
        scope: 'capability',
        required: true,
        placeholder: 'http://192.168.1.10:9000',
      },
      {
        key: 'api_key',
        label: 'Portainer API-Key',
        type: 'password',
        secret: true,
        scope: 'capability',
        required: true,
      },
      {
        key: 'endpoint_id',
        label: 'Endpoint-ID',
        scope: 'capability',
        required: true,
        default: '1',
        placeholder: '1',
      },
      {
        key: 'triggers',
        label: 'Auslöser',
        type: 'text',
        scope: 'capability',
        required: true,
        default: 'portainer, container status',
      },
    ],
    functions: [
      { name: 'portainer_system', description: 'Systemstatus', params: [] },
      { name: 'portainer_endpoints', description: 'Endpunkte', params: [] },
      { name: 'portainer_containers', description: 'Container', params: ['endpoint_id'] },
    ],
    examples: [
      {
        id: 'system-status',
        label: 'Portainer-Status',
        title: 'Portainer-Status',
        params: {},
        functions: ['portainer_system', 'portainer_endpoints'],
        rules: { write: false },
      },
    ],
    assist: {
      status: 'passed',
      fields: [
        { key: 'title', label: 'Titel' },
        { key: 'triggers', label: 'Auslöser' },
      ],
    },
    values: {},
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE, portainer] } };
    }
    if (call.method === 'GET' && path === '/packages/portainer/config') return { json: portainerCfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return {
        json: {
          suggestion: {
            title: 'Container-Status',
            triggers: 'container status, container',
            functions: ['portainer_system'],
          },
          explanation: 'E',
          warnings: [],
          testRuns: [{ functionName: 'portainer_system', ok: true }],
        },
      };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('portainer');
  await settle();

  for (const mode of ['example', 'assist', 'self']) {
    const radio = dialogBody.querySelector(`[data-fill-mode="${mode}"]`);
    assert.ok(radio, `${mode}: Füllmodus vorhanden`);
    radio.checked = true;
    radio.dispatch('change');
    for (const key of ['base_url', 'api_key', 'endpoint_id', 'triggers']) {
      const input = dialogBody.querySelector(`[data-param="${key}"]`);
      assert.ok(input, `${mode}: ${key} gerendert`);
      assert.equal(isHidden(input), false, `${mode}: ${key} nicht hidden`);
      const field = input.closest('.field');
      if (field) assert.equal(isHidden(field), false, `${mode}: ${key} Feld nicht hidden`);
    }
  }

  assert.match(
    dialogBody.innerHTML,
    /Einige Angaben \(z\. B\. URL, API-Key\) werden nicht an die KI gesendet – bitte unten im Abschnitt „Fragen der Vorlage“ manuell eintragen\./,
  );
  assert.match(dialogBody.innerHTML, /id="cap-assist-goto-manual"[^>]*type="button"[^>]*>Zu den manuellen Feldern<\/button>/);
  const gotoBtn = dialogBody.querySelector('#cap-assist-goto-manual');
  assert.ok(gotoBtn, 'Sprung-Button im KI-Panel vorhanden');

  const base = dialogBody.querySelector('[data-param="base_url"]')!;
  const baseField = base.closest('.field')!;
  base.focusCalls.length = 0;
  baseField.scrollCalls.length = 0;
  gotoBtn.dispatch('click');
  assert.deepEqual(base.focusCalls, [{ preventScroll: true }], 'Sprung fokussiert base_url');
  assert.ok(
    baseField.scrollCalls.some((opts) => (opts as { block?: string } | null)?.block === 'center'),
    'Sprung scrollt base_url in die Mitte',
  );

  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  base.value = 'http://192.168.1.50:9000';
  dialogBody.querySelector('[data-param="api_key"]')!.value = 'secret-token';
  dialogBody.querySelector('[data-param="endpoint_id"]')!.value = '3';
  const lanBox = dialogBody.querySelector('[data-lan-param="base_url"]')!;
  lanBox.checked = true;
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Zeige Container';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();

  assert.equal(assistCalls().length, 1, 'genau eine KI-Anfrage');
  const requestBody = assistCalls()[0]!.body ?? {};
  const current = (requestBody.current ?? {}) as Record<string, unknown>;
  for (const key of ['base_url', 'api_key', 'endpoint_id', 'triggers']) {
    assert.equal(Object.hasOwn(requestBody, key), false, `${key} nicht top-level im KI-Request`);
    assert.equal(Object.hasOwn(current, key), false, `${key} nicht in current des KI-Requests`);
  }
  const context = (requestBody.context ?? {}) as Record<string, unknown>;
  assert.deepEqual(context.params, {
    base_url: 'http://192.168.1.50:9000',
    api_key: 'secret-token',
    endpoint_id: '3',
  }, 'context.params traegt Nicht-Spec-Verbindungsdaten nur fuer den eigenen Server');
  assert.deepEqual(context.functions, ['portainer_system', 'portainer_endpoints', 'portainer_containers']);
  assert.deepEqual(context.allowPrivate, ['base_url']);
  assert.equal(context.dangerousAck, false, 'ohne Haken keine Testfreigabe');
  assert.ok(dialogBody.querySelector('#cap-assist-dangerous-ack'), 'Bestaetigungs-Checkbox im KI-Panel vorhanden');

  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  assert.match(resultEl.innerHTML, /werden nicht an die KI gesendet/);
  assert.match(resultEl.innerHTML, /<span id="cap-assist-functions">portainer_system<\/span>/);
  assert.match(resultEl.innerHTML, /1 Testabfrage ausgeführt\./);
  assert.match(resultEl.innerHTML, /id="cap-assist-goto-manual-card"[^>]*type="button"[^>]*>Zu den manuellen Feldern<\/button>/);
  const cardBtn = resultEl.querySelector('#cap-assist-goto-manual-card');
  assert.ok(cardBtn, 'Sprung-Button in der Vorschlagskarte vorhanden');
  base.focusCalls.length = 0;
  baseField.scrollCalls.length = 0;
  cardBtn.dispatch('click');
  assert.deepEqual(base.focusCalls, [{ preventScroll: true }], 'Karten-Sprung fokussiert base_url');

  base.focusCalls.length = 0;
  baseField.scrollCalls.length = 0;
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Container-Status');
  assert.equal(dialogBody.querySelector('[data-param="triggers"]')!.value, 'container status, container');
  assert.deepEqual(base.focusCalls, [{ preventScroll: true }], 'Übernehmen fokussiert base_url');
  assert.ok(
    baseField.scrollCalls.some((opts) => (opts as { block?: string } | null)?.block === 'center'),
    'Übernehmen scrollt base_url in die Mitte',
  );
  assert.equal(
    dialogBody.querySelector('#cap-assist-status')!.textContent,
    'Vorschlag übernommen.',
  );
  assert.equal(dialogBody.querySelector('[data-param="base_url"]')!.value, 'http://192.168.1.50:9000', 'URL bleibt beim Uebernehmen');
  assert.equal(dialogBody.querySelector('[data-param="api_key"]')!.value, 'secret-token', 'Secret bleibt beim Uebernehmen');
  assert.equal(dialogBody.querySelector('[data-param="endpoint_id"]')!.value, '3', 'Endpoint bleibt beim Uebernehmen');
  assert.equal(lanBox.checked, true, 'LAN-Haken bleibt beim Uebernehmen');
  assert.deepEqual(
    Object.fromEntries(Array.from(dialogBody.querySelectorAll('[data-fn-check]')).map((cb) => [cb.dataset.fnCheck, cb.checked])),
    { portainer_system: true, portainer_endpoints: false, portainer_containers: false },
    'Uebernehmen setzt Funktions-Checkboxen aus suggestion.functions',
  );

  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'system-status';
  select.dispatch('change');
  assert.equal(isHidden(dialogBody.querySelector('[data-param="endpoint_id"]')!), false, 'Funktions-Teilmenge blendet keine Felder mehr aus');
  assert.equal(isHidden(dialogBody.querySelector('[data-param="base_url"]')!), false, 'base_url bleibt sichtbar');
  assert.equal(isHidden(dialogBody.querySelector('[data-param="api_key"]')!), false, 'api_key bleibt sichtbar');
  assert.equal(dialogBody.querySelector('[data-param="base_url"]')!.value, 'http://192.168.1.50:9000', 'URL bleibt beim Beispiel erhalten');
  assert.equal(dialogBody.querySelector('[data-param="api_key"]')!.value, 'secret-token', 'Secret bleibt beim Beispiel erhalten');
  assert.equal(dialogBody.querySelector('[data-param="endpoint_id"]')!.value, '1', 'nicht im Beispiel enthaltener Parameter nutzt Manifest-Default');
  assert.equal(dialogBody.querySelector('[data-lan-param="base_url"]')!.checked, true, 'LAN-Haken bleibt beim Beispiel erhalten');
  const fnBoxes = Array.from(dialogBody.querySelectorAll('[data-fn-check]'));
  assert.deepEqual(
    Object.fromEntries(fnBoxes.map((cb) => [cb.dataset.fnCheck, cb.checked])),
    { portainer_system: true, portainer_endpoints: true, portainer_containers: false },
    'Beispiel setzt Funktions-Checkboxen',
  );
});

test('Arbeitsweise bearbeiten: Altmodus hybrid wird mit Deterministisch gespeichert, Det-only laesst Hybrid aus', async () => {
  const templateRules = { ...TEMPLATE_CONFIG.rules, modes: ['deterministic', 'hybrid'] };
  const openWith = async (modes: string[]) => {
    calls = [];
    const cap = {
      id: 'cap_mode', title: 'Alte Fähigkeit', template_id: 'shell-command', template_title: 'Shell-Befehl',
      template_installed: true, template_version: '1.0.0', template_update_available: false,
      enabled: true, attention: 0, version: '1.0.0', rules: { ...templateRules, modes }, items: [],
    };
    const editCfg = {
      id: cap.id, title: cap.title, version: '1.0.0', enabled: true, template_id: 'shell-command',
      params: [], values: {}, examples: [], guide: '', allowPrivate: [],
      manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
      rules: templateRules, manifestRules: templateRules,
    };
    handler = baseHandler((call) => {
      const path = pathOf(call.url);
      if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [cap] } };
      if (call.method === 'GET' && path === '/packages/cap_mode/config') return { json: editCfg };
      if (call.method === 'GET' && path === '/packages/shell-command/config') {
        return { json: { ...TEMPLATE_CONFIG, rules: templateRules } };
      }
      if (call.method === 'PATCH' && path === '/capabilities/cap_mode') return { json: { title: cap.title } };
      return null;
    });
    await loadCapabilities();
    const tile = grid.querySelector('[data-cap-open="cap_mode"]');
    assert.ok(tile, 'Faehigkeitskachel vorhanden');
    await tile.dispatch('click')[0];
    await settle();
  };

  await openWith(['hybrid']);
  const det = dialogBody.querySelector('[data-rule-mode="deterministic"]')!;
  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  assert.equal(det.checked, true, 'Deterministisch wird gesperrt ergaenzt');
  assert.equal(det.disabled, true);
  assert.equal(hybrid.checked, true, 'gespeichertes Hybrid bleibt angehakt');
  assert.equal(hybrid.disabled, false);
  await dialogBody.querySelector('#cap-edit-save')!.dispatch('click')[0];
  await settle();
  const patch = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_mode');
  assert.ok(patch, 'Speichern mit Altwert sendet PATCH');
  assert.deepEqual(
    (patch.body?.rules as Record<string, unknown>).modes,
    ['deterministic', 'hybrid'],
    'Altwert hybrid wird mit Deterministisch gespeichert',
  );

  await openWith(['deterministic']);
  const det2 = dialogBody.querySelector('[data-rule-mode="deterministic"]')!;
  const hybrid2 = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  assert.equal(det2.checked, true);
  assert.equal(det2.disabled, true);
  assert.equal(hybrid2.checked, false, 'gespeichert Det-only laesst Hybrid aus');
  assert.equal(hybrid2.disabled, false);
  await dialogBody.querySelector('#cap-edit-save')!.dispatch('click')[0];
  await settle();
  const patch2 = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_mode');
  assert.ok(patch2, 'Speichern mit Det-only sendet PATCH');
  assert.deepEqual((patch2.body?.rules as Record<string, unknown>).modes, ['deterministic']);
});

test('Arbeitsweise: Beispiel ohne Modi startet deterministisch, Hybrid-Haken faellt zurueck', async () => {
  calls = [];
  const templateRules = { ...TEMPLATE_CONFIG.rules, modes: ['deterministic', 'hybrid'] };
  const cfg = {
    ...TEMPLATE_CONFIG,
    rules: templateRules,
    examples: [{ id: 'uptime', label: 'Uptime', title: 'Uptime', params: {}, functions: [] }],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    return null;
  });
  await openCreateForm();
  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  hybrid.checked = true;
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'uptime';
  select.dispatch('change');
  await settle();
  const det = dialogBody.querySelector('[data-rule-mode="deterministic"]')!;
  const hybridAfter = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  assert.equal(det.checked, true, 'Deterministisch bleibt aktiv');
  assert.equal(det.disabled, true, 'Deterministisch bleibt gesperrt');
  assert.equal(hybridAfter.checked, false, 'Beispiel setzt Hybrid zurueck');
});

// ---- Testlauf in der Vorschau ----

const SHELL_RULES = {
  ...TEMPLATE_CONFIG.rules,
  shell: true,
  write: true,
  modes: ['deterministic', 'hybrid'],
};

const SHELL_TEMPLATE_CONFIG = { ...TEMPLATE_CONFIG, rules: SHELL_RULES };

const SHELL_COMMAND_PREVIEW = {
  ok: true,
  errors: [],
  title: 'Wetter Berlin',
  slug: 'wetter_berlin',
  functions: ['wetter_berlin_run'],
  actions: [],
  httpConnections: [],
  indexes: [],
  rules: SHELL_RULES,
  similar: [],
  confirmRequired: false,
  dangerous: true,
  dangerousItems: ['Funktion "wetter_berlin_run" nutzt shell()'],
  infoItems: [],
  commands: [{ name: 'wetter_berlin_run', command: 'echo hallo' }],
};

async function openShellForm(): Promise<void> {
  await openCreateForm();
  const shellAck = dialogBody.querySelector('#cap-shell-ack');
  assert.ok(shellAck, 'Shell-Ack vorhanden');
  shellAck.checked = true;
  shellAck.dispatch('change');
}

function shellBaseHandler(
  preview: unknown,
  extra: (call: RecordedCall) => MockResult | null = () => null,
): (call: RecordedCall) => MockResult {
  return baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: SHELL_TEMPLATE_CONFIG };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: preview };
    }
    return extra(call);
  });
}

function runCalls(): RecordedCall[] {
  return calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview/run');
}

function connectionTestCalls(): RecordedCall[] {
  return calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview/function');
}

const HTTP_TEMPLATE_CONFIG = {
  ...TEMPLATE_CONFIG,
  params: [
    { key: 'base_url', label: 'Basis-URL', type: 'url', required: true },
    { key: 'api_key', label: 'API-Schlüssel', type: 'password', secret: true },
    { key: 'endpoint_id', label: 'Endpunkt-ID', type: 'text' },
  ],
  values: { base_url: 'https://portainer.example', endpoint_id: '1' },
};

const HTTP_PREVIEW = {
  ok: true,
  errors: [],
  title: 'Portainer Status',
  slug: 'portainer_status',
  functions: ['portainer_status'],
  actions: [],
  httpConnections: ['conn_portainer'],
  indexes: [],
  rules: TEMPLATE_CONFIG.rules,
  similar: [],
  confirmRequired: false,
  dangerous: false,
  dangerousItems: [],
  infoItems: [],
  commands: [],
  testableFunctions: [
    { name: 'portainer_status', title: 'Container-Status', description: 'Listet Container' },
    { name: 'portainer_health', title: 'Health', description: 'Health check' },
  ],
};

test('Testlauf: Abschnitt nur bei ok+Befehlen, deaktiviert ohne Haken, Vorschau allein fuehrt nichts aus', async () => {
  calls = [];
  handler = shellBaseHandler(SHELL_COMMAND_PREVIEW);
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();

  assert.equal(runCalls().length, 0, 'Vorschau allein ruft /preview/run nie auf');
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.match(previewEl.innerHTML, /<h4>Testlauf<\/h4>/);
  assert.match(previewEl.innerHTML, /Erst die Bestätigung oben setzen\./);
  const buttons = previewEl.querySelectorAll('[data-test-run]');
  assert.equal(buttons.length, 1, 'ein Knopf je Befehl');
  const runBtn = buttons[0]!;
  assert.equal(runBtn.disabled, true, 'ohne Haken deaktiviert');

  await runBtn.dispatch('click')[0];
  assert.equal(runCalls().length, 0, 'Klick ohne Haken sendet keinen Request');

  const ack = previewEl.querySelector('#cap-danger-ack');
  assert.ok(ack, 'Gefahren-Haken vorhanden');
  ack.checked = true;
  ack.dispatch('change');
  assert.equal(runBtn.disabled, false, 'mit Haken aktiv');
  assert.equal(previewEl.querySelector('#cap-testrun-hint')!.hidden, true, 'Hinweis ausgeblendet');
});

test('Testlauf: kein Abschnitt bei Fehlern oder ohne Befehle', async () => {
  calls = [];
  handler = shellBaseHandler({ ...SHELL_COMMAND_PREVIEW, ok: false, errors: ['kaputt'] });
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.equal(previewEl.querySelectorAll('[data-test-run]').length, 0, 'kein Testlauf bei ok=false');
  assert.doesNotMatch(previewEl.innerHTML, /<h4>Testlauf<\/h4>/);

  calls = [];
  handler = shellBaseHandler({ ...PREVIEW_OK, commands: [] });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  const shellAck = dialogBody.querySelector('#cap-shell-ack');
  if (shellAck) {
    shellAck.checked = true;
    shellAck.dispatch('change');
  }
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(dialogBody.querySelector('#cap-preview')!.querySelectorAll('[data-test-run]').length, 0);
});

test('Testlauf: Klick sendet Vorschau-Payload + Ack + run, Ergebnis escaped, waehrend Lauf gesperrt, Formularaenderung leert Ergebnis', async () => {
  calls = [];
  let releaseRun!: (r: MockResult) => void;
  const pendingRun = new Promise<MockResult>((resolve) => {
    releaseRun = resolve;
  });
  handler = async (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) return { json: { installed: [TEMPLATE] } };
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: SHELL_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SHELL_COMMAND_PREVIEW };
    if (call.method === 'POST' && path === '/capabilities/preview/run') return pendingRun;
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };

  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const ack = previewEl.querySelector('#cap-danger-ack')!;
  ack.checked = true;
  ack.dispatch('change');
  const runBtn = previewEl.querySelectorAll('[data-test-run]')[0]!;
  assert.equal(runBtn.disabled, false);

  const pending = runBtn.dispatch('click')[0] as Promise<void>;
  assert.equal(runBtn.disabled, true, 'waehrend des Laufs deaktiviert');
  assert.equal(runBtn.textContent, 'Wird ausgeführt …');
  const previewCall = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview')!;
  const runCall = runCalls()[0]!;
  assert.ok(runCall, 'Testlauf wird angefragt');
  const { dangerousAck, run, ...rest } = runCall.body!;
  assert.deepEqual(rest, previewCall.body, 'genau der Vorschau-Payload');
  assert.equal(dangerousAck, true);
  assert.deepEqual(run, { name: 'wetter_berlin_run', command: 'echo hallo' });

  releaseRun({
    json: {
      name: 'wetter_berlin_run',
      command: 'echo hallo',
      ok: true,
      output: '<b>hallo</b>\nwelt',
      error: '',
      durationMs: 5,
    },
  });
  await pending;
  await settle();
  const resultEl = previewEl.querySelector('#cap-testrun-result')!;
  assert.match(resultEl.innerHTML, /Das hier wurde ausgeführt:/);
  assert.match(resultEl.innerHTML, /<pre class="preview-result">echo hallo<\/pre>/);
  assert.match(resultEl.innerHTML, /Ergebnis:/);
  assert.match(resultEl.innerHTML, /&lt;b&gt;hallo&lt;\/b&gt;\nwelt/);
  assert.equal(resultEl.innerHTML.includes('<b>hallo'), false, 'Ausgabe escaped');
  assert.equal(runBtn.disabled, false, 'nach dem Lauf wieder aktiv');
  assert.equal(runBtn.textContent, 'Befehl testweise ausführen');

  const title = dialogBody.querySelector('#cap-title')!;
  title.value = 'Wetter Hamburg';
  dialogBody.dispatch('input', { target: title });
  assert.equal(previewEl.querySelector('#cap-testrun-result'), null, 'Formularaenderung entfernt Ergebnis');
  assert.equal(previewEl.innerHTML, '', 'Vorschau samt Ergebnis geleert');
});

test('Testlauf HTTP-Fehler: 409 nennt Vorschau erneut, 400 zeigt Meldung escaped, Fehlerantwort zeigt Fehlgeschlagen', async () => {
  calls = [];
  let runResult: MockResult = { status: 409, json: { error: 'stale' } };
  handler = shellBaseHandler(SHELL_COMMAND_PREVIEW, (call) => {
    const path = pathOf(call.url);
    if (call.method === 'POST' && path === '/capabilities/preview/run') return runResult;
    return null;
  });
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const ack = previewEl.querySelector('#cap-danger-ack')!;
  ack.checked = true;
  ack.dispatch('change');
  const runBtn = previewEl.querySelectorAll('[data-test-run]')[0]!;

  await runBtn.dispatch('click')[0];
  let resultEl = previewEl.querySelector('#cap-testrun-result')!;
  assert.match(resultEl.innerHTML, /Bitte Vorschau erneut ausführen\./);

  runResult = { status: 400, json: { error: '<ungueltig>' } };
  await runBtn.dispatch('click')[0];
  resultEl = previewEl.querySelector('#cap-testrun-result')!;
  assert.match(resultEl.innerHTML, /&lt;ungueltig&gt;/);
  assert.equal(resultEl.innerHTML.includes('<ungueltig>'), false);

  runResult = { json: { name: 'wetter_berlin_run', command: 'echo hallo', ok: false, output: '', error: 'Exit-Code 3: <kaputt>', durationMs: 2 } };
  await runBtn.dispatch('click')[0];
  resultEl = previewEl.querySelector('#cap-testrun-result')!;
  assert.match(resultEl.innerHTML, /Fehlgeschlagen: Exit-Code 3: &lt;kaputt&gt;/);
});

test('Testlauf bei mehreren Befehlen: Funktionsname im Knopf, gewaehlter Befehl wird gesendet', async () => {
  calls = [];
  const twoCommands = {
    ...SHELL_COMMAND_PREVIEW,
    commands: [
      { name: 'wetter_berlin_eins', command: 'echo eins' },
      { name: 'wetter_berlin_zwei', command: 'echo zwei' },
    ],
  };
  handler = shellBaseHandler(twoCommands, (call) => {
    const path = pathOf(call.url);
    if (call.method === 'POST' && path === '/capabilities/preview/run') {
      return { json: { name: 'wetter_berlin_zwei', command: 'echo zwei', ok: true, output: 'zwei', error: '', durationMs: 1 } };
    }
    return null;
  });
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.match(previewEl.innerHTML, /Befehl testweise ausführen \(wetter_berlin_eins\)/);
  assert.match(previewEl.innerHTML, /Befehl testweise ausführen \(wetter_berlin_zwei\)/);
  const buttons = previewEl.querySelectorAll('[data-test-run]');
  assert.equal(buttons.length, 2);
  const ack = previewEl.querySelector('#cap-danger-ack')!;
  ack.checked = true;
  ack.dispatch('change');
  await buttons[1]!.dispatch('click')[0];
  await settle();
  assert.deepEqual(runCalls()[0]!.body?.run, { name: 'wetter_berlin_zwei', command: 'echo zwei' });
  assert.match(previewEl.querySelector('#cap-testrun-result')!.innerHTML, /Ergebnis:/);
});

test('Testlauf Hybrid: Testfrage/Hybrid-Button, Request mit formulateHybrid+testQuestion, Antwort escaped, Fallback/Fehler, Tippen leert Vorschau/Ack nicht', async () => {
  calls = [];
  const hybridPreview = {
    ...SHELL_COMMAND_PREVIEW,
    actions: [{ name: 'wetter_berlin', mode: 'hybrid', trigger_phrases: ['wetter berlin'], system_prompt: 'Prompt {assistant_name}' }],
  };
  let runResult: Record<string, unknown> = {
    name: 'wetter_berlin_run',
    command: 'echo hallo',
    ok: true,
    output: '<i>roh</i>',
    error: '',
    durationMs: 4,
    hybrid: {
      attempted: true,
      ok: true,
      fallback: false,
      testQuestion: 'Wie warm ist es?',
      answer: '<b>antwort</b>\nZeile 2',
      durationMs: 3,
    },
  };
  handler = shellBaseHandler(hybridPreview, (call) => {
    const path = pathOf(call.url);
    if (call.method === 'POST' && path === '/capabilities/preview/run') return { json: runResult };
    return null;
  });
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(runCalls().length, 0, 'Vorschau allein ruft kein LLM');
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.match(previewEl.innerHTML, /Testfrage für die Hybrid-Formulierung/);
  assert.match(previewEl.innerHTML, /maxlength="500"[^>]*placeholder="wetter berlin"/);
  assert.match(previewEl.innerHTML, /Leer = erster Auslöser\. Befehlsausgabe und Testfrage gehen an den LLM-Anbieter/);
  assert.match(previewEl.innerHTML, /Befehl testweise ausführen \+ Hybrid-Antwort/);
  const ack = previewEl.querySelector('#cap-danger-ack')!;
  const runBtn = previewEl.querySelectorAll('[data-test-run]')[0]!;
  assert.equal(runBtn.disabled, true, 'ohne Haken deaktiviert');
  await runBtn.dispatch('click')[0];
  assert.equal(runCalls().length, 0, 'Klick ohne Haken sendet keinen Request');

  ack.checked = true;
  ack.dispatch('change');
  assert.equal(runBtn.disabled, false, 'mit Haken aktiv');
  const question = previewEl.querySelector('#cap-testrun-question')!;
  question.value = '  Wie warm ist es?  ';
  dialogBody.dispatch('input', { target: question });
  dialogBody.dispatch('change', { target: question });
  assert.equal(previewEl.querySelector('#cap-testrun-question'), question, 'Vorschau bleibt erhalten');
  assert.equal(ack.checked, true, 'Danger-Ack bleibt erhalten');
  assert.equal(runBtn.disabled, false, 'Knopf bleibt aktiv');

  await runBtn.dispatch('click')[0];
  await settle();
  assert.equal(runCalls().length, 1);
  const previewCall = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview')!;
  const firstRun = runCalls()[0]!;
  const { dangerousAck, run, formulateHybrid, testQuestion, ...rest } = firstRun.body!;
  assert.deepEqual(rest, previewCall.body, 'Vorschau-Payload bleibt Basis');
  assert.equal(dangerousAck, true);
  assert.deepEqual(run, { name: 'wetter_berlin_run', command: 'echo hallo' });
  assert.equal(formulateHybrid, true);
  assert.equal(testQuestion, 'Wie warm ist es?');
  const resultEl = previewEl.querySelector('#cap-testrun-result')!;
  assert.match(resultEl.innerHTML, /Das hier wurde ausgeführt:/);
  assert.match(resultEl.innerHTML, /<pre class="preview-result">&lt;i&gt;roh&lt;\/i&gt;<\/pre>/);
  assert.match(resultEl.innerHTML, /<h4>So antwortet der Assistent \(Hybrid\):<\/h4>/);
  assert.match(resultEl.innerHTML, /Testfrage: Wie warm ist es\?/);
  assert.match(resultEl.innerHTML, /<pre class="preview-result">&lt;b&gt;antwort&lt;\/b&gt;\nZeile 2<\/pre>/);
  assert.equal(resultEl.innerHTML.includes('<b>antwort'), false, 'Hybrid-Antwort escaped');
  assert.equal(runBtn.disabled, false, 'nach dem Lauf wieder aktiv');
  assert.equal(runBtn.textContent, 'Befehl testweise ausführen + Hybrid-Antwort');

  question.value = '';
  dialogBody.dispatch('input', { target: question });
  await runBtn.dispatch('click')[0];
  await settle();
  const secondRun = runCalls()[1]!;
  assert.equal(secondRun.body?.formulateHybrid, true);
  assert.equal('testQuestion' in secondRun.body!, false, 'leere Testfrage wird nicht gesendet');

  runResult = {
    name: 'wetter_berlin_run',
    command: 'echo hallo',
    ok: true,
    output: 'roh',
    error: '',
    durationMs: 2,
    hybrid: { attempted: true, ok: true, fallback: true, testQuestion: 'wetter berlin', answer: 'roh', durationMs: 1 },
  };
  await runBtn.dispatch('click')[0];
  await settle();
  assert.match(previewEl.querySelector('#cap-testrun-result')!.innerHTML, /LLM nicht erreichbar – unveränderte Ausgabe/);

  runResult = {
    name: 'wetter_berlin_run',
    command: 'echo hallo',
    ok: true,
    output: 'roh',
    error: '',
    durationMs: 2,
    hybrid: { attempted: true, ok: false, fallback: false, testQuestion: 'wetter berlin', answer: '', durationMs: 1, error: 'Providertext' },
  };
  await runBtn.dispatch('click')[0];
  await settle();
  const failedHtml = previewEl.querySelector('#cap-testrun-result')!.innerHTML;
  assert.match(failedHtml, /Hybrid-Formulierung fehlgeschlagen\./);
  assert.equal(failedHtml.includes('Providertext'), false, 'kein Providertext in der UI');
});

test('Verbindungstest: HTTP-only-Vorschau zeigt Block, Vorschau allein sendet nichts, Shell bleibt unveraendert', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HTTP_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: HTTP_PREVIEW };
    return null;
  });
  await openCreateForm();
  const baseUrl = dialogBody.querySelector('#param-base_url')!;
  const apiKey = dialogBody.querySelector('#param-api_key')!;
  const endpoint = dialogBody.querySelector('#param-endpoint_id')!;
  baseUrl.value = 'https://portainer.example';
  apiKey.value = 'secret-token';
  endpoint.value = '1';
  const lan = dialogBody.querySelector('[data-lan-param="base_url"]')!;
  lan.checked = true;
  dialogBody.dispatch('change', { target: lan });

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();

  assert.equal(connectionTestCalls().length, 0, 'Vorschau allein ruft /preview/function nie auf');
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.match(previewEl.innerHTML, /<h4>Verbindung testen<\/h4>/);
  assert.match(previewEl.innerHTML, /Führt eine reine Lese-Anfrage \(GET\) mit den aktuellen Formularwerten aus, ohne etwas zu speichern\./);
  assert.match(previewEl.innerHTML, /Testziel \(Funktion\)/);
  assert.match(previewEl.innerHTML, /Testet die aktuell eingetragenen Formularwerte mit der gewählten Funktion \(nur lesend\/GET\)\./);
  assert.match(previewEl.innerHTML, /<option value="portainer_status" selected>portainer_status<\/option>/);
  assert.match(previewEl.innerHTML, /<option value="portainer_health">portainer_health<\/option>/);
  assert.ok(previewEl.querySelector('#cap-connection-test-function'), 'Select vorhanden');
  assert.ok(previewEl.querySelector('#cap-connection-test-go'), 'Button vorhanden');
  assert.ok(previewEl.querySelector('#cap-connection-test-result'), 'Ergebnisbereich vorhanden');
  assert.equal(previewEl.querySelectorAll('[data-test-run]').length, 0, 'kein Shell-Testlauf bei HTTP-only');

  calls = [];
  handler = shellBaseHandler({ ...SHELL_COMMAND_PREVIEW, testableFunctions: [] });
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const shellPreviewEl = dialogBody.querySelector('#cap-preview')!;
  assert.doesNotMatch(shellPreviewEl.innerHTML, /Verbindung testen/);
  assert.match(shellPreviewEl.innerHTML, /<h4>Testlauf<\/h4>/);
  assert.equal(shellPreviewEl.querySelectorAll('[data-test-run]').length, 1, 'Shell-Testlauf unveraendert');
  assert.equal(connectionTestCalls().length, 0);
});

test('Verbindungstest: Klick sendet Vorschau-Payload + functionName + allowPrivate + dangerousAck, Ergebnis escaped, Formularaenderung leert', async () => {
  calls = [];
  let release!: (r: MockResult) => void;
  const pending = new Promise<MockResult>((resolve) => {
    release = resolve;
  });
  handler = async (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE] } };
    }
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HTTP_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: HTTP_PREVIEW };
    if (call.method === 'POST' && path === '/capabilities/preview/function') return pending;
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
  await openCreateForm();
  const baseUrl = dialogBody.querySelector('#param-base_url')!;
  const apiKey = dialogBody.querySelector('#param-api_key')!;
  const endpoint = dialogBody.querySelector('#param-endpoint_id')!;
  baseUrl.value = 'https://portainer.example';
  apiKey.value = 'secret-token';
  endpoint.value = '1';
  const lan = dialogBody.querySelector('[data-lan-param="base_url"]')!;
  lan.checked = true;
  dialogBody.dispatch('change', { target: lan });

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const select = previewEl.querySelector('#cap-connection-test-function')!;
  select.value = 'portainer_health';
  const btn = previewEl.querySelector('#cap-connection-test-go')!;

  const clickPromise = btn.dispatch('click')[0] as Promise<void>;
  assert.equal(btn.disabled, true, 'waehrend des Laufs deaktiviert');
  assert.equal(btn.textContent, 'Wird getestet …');
  const previewCall = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview')!;
  const testCall = connectionTestCalls()[0]!;
  assert.ok(testCall, 'Verbindungstest wird angefragt');
  const { functionName, dangerousAck, ...rest } = testCall.body!;
  assert.equal(functionName, 'portainer_health');
  assert.equal(dangerousAck, false, 'ohne Haken nie automatisch true');
  assert.deepEqual(rest, previewCall.body, 'genau der Vorschau-Payload');
  assert.deepEqual(rest.allowPrivate, ['base_url']);
  assert.equal((rest.params as Record<string, string>).api_key, 'secret-token');

  release({ json: { ok: true, functionName: 'portainer_health', output: '<script>alert(1)</script>\nok', durationMs: 7 } });
  await clickPromise;
  await settle();
  const resultEl = previewEl.querySelector('#cap-connection-test-result')!;
  assert.match(resultEl.innerHTML, /<p>OK · portainer_health · 7 ms<\/p>/);
  assert.match(resultEl.innerHTML, /<pre class="preview-result">&lt;script&gt;alert\(1\)&lt;\/script&gt;\nok<\/pre>/);
  assert.equal(resultEl.innerHTML.includes('<script>'), false, 'Output escaped');
  assert.equal(btn.disabled, false, 'nach dem Lauf wieder aktiv');
  assert.equal(btn.textContent, 'Verbindung testen');

  const title = dialogBody.querySelector('#cap-title')!;
  title.value = 'Portainer Hamburg';
  dialogBody.dispatch('input', { target: title });
  assert.equal(previewEl.querySelector('#cap-connection-test-result'), null, 'Formularaenderung entfernt Ergebnis');
  assert.equal(previewEl.innerHTML, '', 'Vorschau samt Testblock geleert');
  assert.equal(connectionTestCalls().length, 1, 'kein weiterer Aufruf durch Formularaenderung');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.ok(previewEl.querySelector('#cap-connection-test-go'), 'Testblock nach erneuter Vorschau neu aufgebaut');
});

test('Verbindungstest: dangerousAck nur aus Haken, 400 dangerous_ack verstaendlich, Fehlercodes DE/EN, Fallback escaped', async () => {
  calls = [];
  const dangerousPreview = {
    ...HTTP_PREVIEW,
    dangerous: true,
    dangerousItems: ['nutzt http()'],
  };
  let testResult: MockResult = { status: 400, json: { error: 'dangerous_ack', code: 'dangerous_ack' } };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HTTP_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: dangerousPreview };
    if (call.method === 'POST' && path === '/capabilities/preview/function') return testResult;
    return null;
  });
  await openCreateForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const ack = previewEl.querySelector('#cap-danger-ack')!;
  assert.ok(ack, 'Gefahren-Haken vorhanden');
  const btn = previewEl.querySelector('#cap-connection-test-go')!;
  await btn.dispatch('click')[0];
  await settle();
  assert.equal(connectionTestCalls()[0]!.body?.dangerousAck, false, 'ohne Haken false');
  let resultEl = previewEl.querySelector('#cap-connection-test-result')!;
  assert.match(resultEl.innerHTML, /Bitte zuerst die Gefahren-Bestätigung oben setzen\./);
  assert.match(resultEl.innerHTML, /<pre class="preview-result error-text">/);

  ack.checked = true;
  ack.dispatch('change');
  testResult = {
    json: {
      ok: false,
      functionName: 'portainer_status',
      output: '',
      durationMs: 2,
      error: { code: 'timeout', message: 'roh' },
    },
  };
  await btn.dispatch('click')[0];
  await settle();
  assert.equal(connectionTestCalls()[1]!.body?.dangerousAck, true, 'mit Haken true');
  resultEl = previewEl.querySelector('#cap-connection-test-result')!;
  assert.match(resultEl.innerHTML, /Zeitüberschreitung – der Server hat nicht rechtzeitig geantwortet\./);

  const { setUiLanguage } = await import('../web/js/i18n.js');
  try {
    setUiLanguage('en');
    testResult = {
      json: {
        ok: false,
        functionName: 'portainer_status',
        output: '',
        durationMs: 2,
        error: { code: 'auth_failed', message: 'raw' },
      },
    };
    await btn.dispatch('click')[0];
    await settle();
    resultEl = previewEl.querySelector('#cap-connection-test-result')!;
    assert.match(resultEl.innerHTML, /Authentication failed – check API key or credentials\./);
    assert.equal(resultEl.innerHTML.includes('raw'), false);

    testResult = {
      json: {
        ok: false,
        functionName: 'portainer_status',
        output: '',
        durationMs: 2,
        error: { code: 'unbekannt', message: '<b>kaputt</b>' },
      },
    };
    await btn.dispatch('click')[0];
    await settle();
    resultEl = previewEl.querySelector('#cap-connection-test-result')!;
    assert.match(resultEl.innerHTML, /&lt;b&gt;kaputt&lt;\/b&gt;/);
    assert.equal(resultEl.innerHTML.includes('<b>kaputt</b>'), false);
  } finally {
    setUiLanguage('de');
  }
});

test('Anlegen verlangt weiterhin den Gefahren-Haken; Testlauf ersetzt ihn nicht', async () => {
  calls = [];
  handler = shellBaseHandler(SHELL_COMMAND_PREVIEW, (call) => {
    const path = pathOf(call.url);
    if (call.method === 'POST' && path === '/capabilities') return { json: { title: 'Wetter Berlin' } };
    return null;
  });
  await openShellForm();
  const createBtn = dialogBody.querySelector('#cap-create-go')!;

  await createBtn.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.equal(runCalls().length, 0, 'Anlegen startet keinen Testlauf');
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length,
    0,
    'ohne Haken wird nichts angelegt',
  );
  assert.equal(
    dialogBody.querySelector('#cap-create-status')!.textContent,
    'Bitte die Warnung zum Shell-Befehl lesen und bestätigen.',
  );

  const ack = previewEl.querySelector('#cap-danger-ack')!;
  ack.checked = true;
  ack.dispatch('change');
  await createBtn.dispatch('click')[0];
  await settle();
  const created = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.equal(created.length, 1, 'mit Haken wird angelegt');
  assert.equal(created[0]!.body?.dangerousAck, true);
});

test('Regression: Vorschau -> Danger-Ack -> Anlegen speichert direkt ohne zweiten Preview-Aufruf', async () => {
  calls = [];
  handler = shellBaseHandler(SHELL_COMMAND_PREVIEW, (call) => {
    const path = pathOf(call.url);
    if (call.method === 'POST' && path === '/capabilities') return { status: 201, json: { title: 'Wetter Berlin' } };
    return null;
  });
  await openShellForm();
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewCalls = () => calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length;
  const createCalls = () => calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.equal(previewCalls(), 1, 'Vorschau wird einmal angefragt');
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const ack = previewEl.querySelector('#cap-danger-ack')!;
  assert.ok(ack, 'Danger-Ack gerendert');

  const createBtn = dialogBody.querySelector('#cap-create-go')!;
  await createBtn.dispatch('click')[0];
  await settle();
  assert.equal(createCalls().length, 0, 'ohne Danger-Ack wird nichts angelegt');
  assert.equal(previewCalls(), 1, 'ohne Ack wird die vorhandene Vorschau nicht neu geladen');
  assert.equal(
    dialogBody.querySelector('#cap-create-status')!.textContent,
    'Bitte die Warnung zum Shell-Befehl lesen und bestätigen.',
  );

  ack.checked = true;
  ack.dispatch('change');
  await createBtn.dispatch('click')[0];
  await settle();
  assert.equal(previewCalls(), 1, 'Anlegen nutzt die bestaetigte Vorschau ohne erneuten Preview-Aufruf');
  const created = createCalls();
  assert.equal(created.length, 1, 'Anlegen wird genau einmal abgeschickt');
  assert.equal(created[0]!.body?.dangerousAck, true, 'dangerousAck wird mitgesendet');
  assert.equal(dialogBody.querySelector('#cap-danger-ack'), null, 'Dialog ist geschlossen');
});

test('Regression: alter Bearbeiten-Listener setzt den Danger-Ack im Anlegen-Dialog nicht zurueck', async () => {
  calls = [];
  const existing = {
    id: 'cap_bestand',
    title: 'Bestand',
    template_id: 'shell-command',
    template_title: 'Shell-Befehl',
    template_installed: true,
    template_version: '1.1.3',
    template_update_available: false,
    enabled: true,
    attention: 0,
    version: '1.0.0',
    rules: SHELL_RULES,
    items: [],
  };
  const editCfg = {
    id: existing.id,
    title: existing.title,
    version: '1.0.0',
    enabled: true,
    template_id: 'shell-command',
    params: [],
    values: {},
    examples: [],
    guide: '',
    allowPrivate: [],
    rules: SHELL_RULES,
    manifestRules: SHELL_RULES,
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [existing] } };
    if (call.method === 'GET' && path === '/packages/cap_bestand/config') return { json: editCfg };
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: SHELL_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SHELL_COMMAND_PREVIEW };
    return null;
  });

  await loadCapabilities();
  const editTile = grid.querySelector('[data-cap-open="cap_bestand"]')!;
  await editTile.dispatch('click')[0];
  await settle();
  assert.ok(dialogBody.querySelector('#cap-edit-save'), 'Bearbeiten-Dialog geoeffnet');
  const editModesHelp = dialogBody.querySelector('[aria-label="Hilfe zu Arbeitsweise"]');
  assert.ok(editModesHelp, 'Bearbeiten-Formular zeigt Hilfe zu Arbeitsweise');
  assert.match(editModesHelp.getAttribute('data-help') ?? '', /Deterministisch/);

  openCapabilityCreate('shell-command');
  await settle();
  const title = dialogBody.querySelector('#cap-title')!;
  title.value = 'Wetter Berlin';
  const shellAck = dialogBody.querySelector('#cap-shell-ack')!;
  shellAck.checked = true;
  shellAck.dispatch('change');
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();

  const ack = dialogBody.querySelector('#cap-preview')!.querySelector('#cap-danger-ack')!;
  ack.checked = true;
  ack.dispatch('change');
  dialogBody.dispatch('change', { target: ack });

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const refreshed = dialogBody.querySelector('#cap-preview')!.querySelector('#cap-danger-ack')!;
  assert.ok(refreshed, 'Vorschau erneut gerendert');
  assert.equal(refreshed.checked, true, 'Danger-Ack bleibt trotz altem Bearbeiten-Listener erhalten');
});

// ---- KI-Ausfuellhilfe im Create-Dialog ----

const ASSIST_RULES_TEMPLATE = { ...TEMPLATE_CONFIG.rules, write: true };

const ASSIST_PARAMS_CONFIG = {
  ...TEMPLATE_CONFIG,
  manifest: { description: 'Shell-Aufrufe mit KI-Unterstuetzung.', summary: 'Kurz' },
  params: [
    { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
    { key: 'command', label: 'Shell-Befehl', type: 'command', scope: 'capability' },
  ],
  rules: ASSIST_RULES_TEMPLATE,
};

function assistCalls(): RecordedCall[] {
  return calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/assist');
}

async function openAssistCreate(cfg: unknown): Promise<void> {
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  assert.ok(dialogBody.querySelector('#cap-title'), 'Create-Formular rendert');
  const request = calls.filter((c) => c.method === 'GET' && pathOf(c.url) === '/packages/shell-command/config');
  assert.ok(request.length > 0);
  // cfg wird ueber den Handler geliefert; hier nur als Marker genutzt.
  void cfg;
}

test('KI-Abschnitt: nur bei assist, Reihenfolge Kopf -> Vorlage ausfüllen -> Radiowahl, Sperre bei nicht passed (0 Requests)', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: TEMPLATE_CONFIG };
    return null;
  });
  await openAssistCreate(TEMPLATE_CONFIG);
  assert.equal(dialogBody.querySelector('#cap-assist'), null, 'ohne assist kein Abschnitt');
  assert.equal(dialogBody.querySelector('#cap-prefill'), null, 'ohne Beispiel und KI kein Abschnitt');
  assert.equal(dialogBody.innerHTML.includes('Mit der KI vorschlagen'), false);
  assert.equal(dialogBody.innerHTML.includes('Oder manuell ausfüllen'), false);

  calls = [];
  const withExamples = {
    ...ASSIST_PARAMS_CONFIG,
    assist: { status: 'passed' },
    examples: [{ id: 'uptime', label: 'Uptime', title: 'Uptime', params: {}, functions: [] }],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: withExamples };
    return null;
  });
  await openAssistCreate(withExamples);
  const html = dialogBody.innerHTML;
  const headIdx = html.indexOf('cap-template-head');
  const prefillIdx = html.indexOf('id="cap-prefill"');
  const radioIdx = html.indexOf('data-fill-mode="example"');
  const exampleIdx = html.indexOf('data-example-select');
  const assistIdx = html.indexOf('id="cap-assist"');
  assert.ok(headIdx >= 0 && prefillIdx > headIdx && radioIdx > prefillIdx && exampleIdx > radioIdx && assistIdx > exampleIdx, 'Kopf -> Vorlage ausfüllen (Radio, dann Beispiel-Panel vor KI-Panel)');
  assert.match(html, /<h4>Vorlage ausfüllen<\/h4>/);
  assert.match(html, /Wähle, wie du das Formular vorbefüllen möchtest – alles bleibt danach änderbar\./);
  assert.match(html, /data-fill-mode="example"[^>]*> Beispiel der Vorlage<\/label>/);
  assert.match(html, /data-fill-mode="assist"[^>]*> Mit der KI vorschlagen<\/label>/);
  assert.match(html, /data-fill-mode="self"[^>]*> Selbst entwerfen<\/label>/);
  assert.equal(html.includes('cap-prefill-title'), false, 'keine doppelten Untertitel in den Panels');
  assert.match(html, /Was soll die Fähigkeit tun\?/);
  assert.match(html, /maxlength="500"/);
  assert.match(html, /Wunsch und aktuelle Formularwerte der genannten Felder gehen an das Sprachmodell\. URL, API-Key und Secrets werden nicht an die KI gesendet\./);
  assert.match(html, /führt der Server lesende Testabfragen mit der Verbindung aus und gibt nur gekürzte Ergebnisse an die KI zurück\./);
  assert.equal(dialogBody.querySelector('[data-fill-mode="example"]')!.checked, true, 'Default: Beispiel');
  assert.equal(dialogBody.querySelector('#cap-example-block')!.hidden, false, 'Beispiel-Panel sichtbar');
  assert.equal(dialogBody.querySelector('#cap-assist')!.hidden, true, 'KI-Panel verborgen');
  assert.equal(dialogBody.querySelector('#cap-fill-self')!.hidden, true, 'Selbst-Panel verborgen');
  const goBtn = dialogBody.querySelector('#cap-assist-go')!;
  assert.equal(goBtn.disabled, false);
  assert.match(html, /id="cap-assist-go"[^>]*>Vorschlag erzeugen<\/button>/);

  for (const status of ['missing', 'unchecked', 'failed', 'stale']) {
    calls = [];
    const blockedCfg = { ...withExamples, assist: { status } };
    handler = baseHandler((call) => {
      const path = pathOf(call.url);
      if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: blockedCfg };
      return null;
    });
    await openAssistCreate(blockedCfg);
    const blockedBtn = dialogBody.querySelector('#cap-assist-go')!;
    assert.equal(blockedBtn.disabled, true, `${status}: Button gesperrt`);
    assert.match(dialogBody.innerHTML, /KI-Akzeptanztest/);
    assert.match(dialogBody.innerHTML, /Einstellungen/);
    const wish = dialogBody.querySelector('#cap-assist-wish')!;
    wish.value = 'Zeige Speicherplatz';
    await blockedBtn.dispatch('click')[0];
    assert.equal(assistCalls().length, 0, `${status}: kein Request`);
  }
});

test('Vorlage ausfüllen: Radio wählt Vorbefüllweg, nur passendes Panel sichtbar, Guide als Liste zugeklappt', async () => {
  const example = { id: 'uptime', label: 'Uptime', title: 'Uptime', params: {}, functions: [] };
  const guide = 'Hinweise für das Anlegen:\n- Erster Punkt <b>roh</b>\n- Zweiter Punkt';
  const cases = [
    { name: 'beide', cfg: { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, examples: [example], guide }, modes: ['example', 'assist', 'self'], selected: 'example' },
    { name: 'nur Beispiel', cfg: { ...ASSIST_PARAMS_CONFIG, examples: [example], guide }, modes: ['example', 'self'], selected: 'example' },
    { name: 'nur KI', cfg: { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, guide }, modes: ['assist', 'self'], selected: 'assist' },
    { name: 'keiner', cfg: { ...ASSIST_PARAMS_CONFIG, guide }, modes: [], selected: null },
  ];
  for (const { name, cfg, modes, selected } of cases) {
    handler = baseHandler((call) => {
      const path = pathOf(call.url);
      if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
      return null;
    });
    await openAssistCreate(cfg);
    const html = dialogBody.innerHTML;
    if (!modes.length) {
      assert.equal(dialogBody.querySelector('#cap-prefill'), null, `${name}: kein Abschnitt`);
      assert.equal(html.includes('data-fill-mode'), false, `${name}: keine Radiowahl`);
    } else {
      assert.ok(dialogBody.querySelector('#cap-prefill'), `${name}: Abschnitt vorhanden`);
      assert.match(
        html,
        /Wähle, wie du das Formular vorbefüllen möchtest – alles bleibt danach änderbar\./,
        `${name}: Intro nennt die Wege`,
      );
      const radios = Array.from(dialogBody.querySelectorAll('[data-fill-mode]'));
      assert.deepEqual(radios.map((r) => r.dataset.fillMode), modes, `${name}: Radio-Reihenfolge`);
      assert.equal(dialogBody.querySelector('[data-fill-mode="self"]')!.checked, selected === 'self', `${name}: Selbst nie stiller Default`);
      assert.equal(
        dialogBody.querySelector(`[data-fill-mode="${selected}"]`)!.checked,
        true,
        `${name}: erste verfügbare Hilfe ist Default`,
      );
      for (const mode of ['example', 'assist', 'self']) {
        const panel = dialogBody.querySelector(mode === 'example' ? '#cap-example-block' : mode === 'assist' ? '#cap-assist' : '#cap-fill-self');
        if (!panel) continue;
        assert.equal(panel.hidden, mode !== selected, `${name}: Panel ${mode} nur bei passender Auswahl sichtbar`);
      }
    }
    assert.equal(html.includes('Oder manuell ausfüllen'), false, `${name}: kein manueller Trenner mehr`);
    assert.equal(html.includes('cap-manual-divider'), false, `${name}: kein Trenner-Markup`);
    assert.match(html, /<details class="pkg-guide"><summary>Leitlinien \/ Hinweise<\/summary><div class="pkg-guide-body">/, `${name}: Guide standardmäßig zugeklappt`);
    assert.equal(html.includes('<details class="pkg-guide" open'), false, `${name}: Guide nicht offen`);
    assert.match(html, /<ul><li>Erster Punkt &lt;b&gt;roh&lt;\/b&gt;<\/li><li>Zweiter Punkt<\/li><\/ul>/, `${name}: Guide als Liste maskiert`);
    assert.equal(html.includes('<pre class="pkg-docs">'), false, `${name}: kein Monospace-Pre`);
  }
});

test('Radio-Umschaltung: Abbruch laesst alles; Bestaetigung leert Felder, Vorschau und Acks', async () => {
  calls = [];
  const example = { id: 'uptime', label: 'Uptime', title: 'Uptime', params: {}, functions: [] };
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, examples: [example] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SIMILAR_PREVIEW };
    return null;
  });
  await openAssistCreate(cfg);
  const panel = (mode: string) => dialogBody.querySelector(mode === 'example' ? '#cap-example-block' : mode === 'assist' ? '#cap-assist' : '#cap-fill-self')!;
  const selfRadio = dialogBody.querySelector('[data-fill-mode="self"]')!;
  selfRadio.checked = true;
  selfRadio.dispatch('change');
  assert.equal(panel('self').hidden, false, 'Selbst-Panel sichtbar');
  assert.equal(panel('example').hidden, true, 'Beispiel-Panel verborgen');
  assert.equal(panel('assist').hidden, true, 'KI-Panel verborgen');
  assert.match(dialogBody.innerHTML, /Fülle die Felder innerhalb der Vorlage manuell aus/);
  assert.match(dialogBody.innerHTML, /prüfe sie mit „Vorschau“/);

  const title = dialogBody.querySelector('#cap-title')!;
  const desc = dialogBody.querySelector('[data-param="description"]')!;
  const command = dialogBody.querySelector('[data-param="command"]')!;
  title.value = 'Mein Titel';
  desc.value = 'Meine Beschreibung';
  command.value = 'echo hallo';
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const ack = previewEl.querySelector('#cap-similar-ack')!;
  assert.ok(ack, 'Vorschau mit Ack gerendert');
  ack.checked = true;
  ack.dispatch('change');

  const originalConfirm = (globalThis as unknown as { confirm: () => boolean }).confirm;
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  try {
    Object.defineProperty(globalThis, 'confirm', { configurable: true, value: () => false });
    assistRadio.checked = true;
    assistRadio.dispatch('change');
    assert.equal(selfRadio.checked, true, 'Abbruch stellt Radio auf vorherigen Modus zurueck');
    assert.equal(assistRadio.checked, false, 'neues Radio nicht aktiv');
    assert.equal(panel('self').hidden, false, 'Panel bleibt beim Abbruch');
    assert.equal(title.value, 'Mein Titel', 'Titel bleibt beim Abbruch');
    assert.equal(previewEl.innerHTML.includes('cap-similar-ack'), true, 'Vorschau bleibt beim Abbruch');
    assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/assist').length, 0);

    Object.defineProperty(globalThis, 'confirm', { configurable: true, value: () => true });
    assistRadio.checked = true;
    assistRadio.dispatch('change');
    assert.equal(assistRadio.checked, true, 'Bestaetigung wechselt Modus');
    assert.equal(panel('assist').hidden, false, 'KI-Panel sichtbar');
    assert.equal(panel('self').hidden, true, 'Selbst-Panel verborgen');
    assert.equal(title.value, '', 'Titel geleert');
    assert.equal(desc.value, '', 'Beschreibung geleert');
    assert.equal(command.value, '', 'Befehl geleert');
    assert.equal(previewEl.innerHTML, '', 'Vorschau geleert');
    assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/assist').length, 0, 'Moduswechsel ruft keine KI');
  } finally {
    Object.defineProperty(globalThis, 'confirm', { configurable: true, value: originalConfirm });
  }
});

test('Regression: Wechsel von Beispiel zu KI/Selbst setzt Beispielwerte, Dropdown und Vorschau zurueck', async () => {
  calls = [];
  const example = {
    id: 'uptime',
    label: 'Uptime',
    title: 'System-Uptime',
    params: { description: 'System-Uptime in Tagen', command: 'cat /proc/uptime' },
    functions: [],
    rules: { ...TEMPLATE_CONFIG.rules, write: false },
  };
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, examples: [example] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SIMILAR_PREVIEW };
    return null;
  });
  await openAssistCreate(cfg);
  const select = dialogBody.querySelector('[data-example-select]')!;
  const title = dialogBody.querySelector('#cap-title')!;
  const desc = dialogBody.querySelector('[data-param="description"]')!;
  const command = dialogBody.querySelector('[data-param="command"]')!;
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const panel = (mode: string) => dialogBody.querySelector(mode === 'example' ? '#cap-example-block' : mode === 'assist' ? '#cap-assist' : '#cap-fill-self')!;

  for (const target of ['assist', 'self']) {
    select.value = 'uptime';
    select.dispatch('change');
    assert.equal(title.value, 'System-Uptime');
    assert.equal(desc.value, 'System-Uptime in Tagen');
    assert.equal(command.value, 'cat /proc/uptime');
    assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Beispiel setzt write:false');
    await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
    await settle();
    assert.notEqual(previewEl.innerHTML, '', 'Vorschau gerendert');

    const radio = dialogBody.querySelector(`[data-fill-mode="${target}"]`)!;
    radio.checked = true;
    radio.dispatch('change');
    assert.equal(panel(target).hidden, false, `${target}: Panel sichtbar`);
    assert.equal(panel('example').hidden, true, `${target}: Beispiel-Panel verborgen`);
    assert.equal(title.value, '', `${target}: Titel geleert`);
    assert.equal(desc.value, '', `${target}: Beschreibung geleert`);
    assert.equal(command.value, '', `${target}: Befehl geleert`);
    assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, true, `${target}: Regeln auf Vorlagen-Standard`);
    assert.equal(select.value, '', `${target}: Beispiel-Dropdown auf leer`);
    assert.equal(dialogBody.querySelector('#cap-example-desc')!.textContent, '', `${target}: Beispielbeschreibung geleert`);
    assert.equal(previewEl.innerHTML, '', `${target}: Vorschau geleert`);

    const exampleRadio = dialogBody.querySelector('[data-fill-mode="example"]')!;
    exampleRadio.checked = true;
    exampleRadio.dispatch('change');
    assert.equal(panel('example').hidden, false, 'Beispiel-Panel wieder sichtbar');
    assert.equal(select.value, '', 'Dropdown bleibt leer bis zur Auswahl');
  }
});

test('Regression: Beispiel mit eigenen Aenderungen fragt beim Moduswechsel nach; Abbruch laesst alles, OK setzt zurueck', async () => {
  calls = [];
  const example = {
    id: 'uptime',
    label: 'Uptime',
    title: 'System-Uptime',
    params: { description: 'System-Uptime in Tagen', command: 'cat /proc/uptime' },
    functions: [],
  };
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, examples: [example] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    return null;
  });
  await openAssistCreate(cfg);
  const select = dialogBody.querySelector('[data-example-select]')!;
  const title = dialogBody.querySelector('#cap-title')!;
  select.value = 'uptime';
  select.dispatch('change');
  title.value = 'Eigener Titel';
  fireBubbling(title, 'input');
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  const exampleRadio = dialogBody.querySelector('[data-fill-mode="example"]')!;
  const originalConfirm = (globalThis as unknown as { confirm: () => boolean }).confirm;
  let asked = 0;
  try {
    Object.defineProperty(globalThis, 'confirm', {
      configurable: true,
      value: () => {
        asked += 1;
        return false;
      },
    });
    assistRadio.checked = true;
    assistRadio.dispatch('change');
    assert.equal(asked, 1, 'Rueckfrage gestellt');
    assert.equal(exampleRadio.checked, true, 'Radio bleibt auf Beispiel');
    assert.equal(assistRadio.checked, false, 'KI-Radio nicht aktiv');
    assert.equal(title.value, 'Eigener Titel', 'Titel unveraendert');
    assert.equal(select.value, 'uptime', 'Beispiel bleibt gewaehlt');
    assert.equal(dialogBody.querySelector('#cap-example-block')!.hidden, false, 'Beispiel-Panel bleibt sichtbar');
    assert.equal(dialogBody.querySelector('#cap-assist')!.hidden, true, 'KI-Panel bleibt verborgen');

    Object.defineProperty(globalThis, 'confirm', {
      configurable: true,
      value: () => {
        asked += 1;
        return true;
      },
    });
    assistRadio.checked = true;
    assistRadio.dispatch('change');
    assert.equal(asked, 2, 'zweite Rueckfrage gestellt');
    assert.equal(assistRadio.checked, true);
    assert.equal(title.value, '', 'Titel zurueckgesetzt');
    assert.equal(select.value, '', 'Beispiel geleert');
    assert.equal(dialogBody.querySelector('#cap-assist')!.hidden, false, 'KI-Panel sichtbar');
  } finally {
    Object.defineProperty(globalThis, 'confirm', { configurable: true, value: originalConfirm });
  }
});

test('Regression: Create-Dialog bindet Radios, Beispiel, Vorschau und Anlegen bei echter NodeList (ohne Array.find)', async () => {
  calls = [];
  const example = {
    id: 'uptime',
    label: 'Uptime',
    title: 'System-Uptime',
    params: { description: 'System-Uptime in Tagen', command: 'cat /proc/uptime' },
    functions: [],
  };
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, examples: [example] };
  const okPreview = { ...SIMILAR_PREVIEW, similar: [], confirmRequired: false, title: 'System-Uptime', slug: 'system_uptime' };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: okPreview };
    if (call.method === 'POST' && path === '/capabilities') return { json: { title: 'System-Uptime' } };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  assert.ok(dialogBody.querySelector('#cap-title'), 'Create-Formular rendert');

  const selfRadio = dialogBody.querySelector('[data-fill-mode="self"]')!;
  selfRadio.checked = true;
  selfRadio.dispatch('change');
  assert.equal(dialogBody.querySelector('#cap-fill-self')!.hidden, false, 'Radio-Umschaltung zeigt Selbst-Panel');
  assert.equal(dialogBody.querySelector('#cap-example-block')!.hidden, true, 'Radio-Umschaltung verbirgt Beispiel-Panel');

  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'uptime';
  select.dispatch('change');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'System-Uptime', 'Beispielauswahl füllt den Titel');
  assert.equal(dialogBody.querySelector('[data-param="command"]')!.value, 'cat /proc/uptime', 'Beispielauswahl füllt den Befehl');

  const previewBtn = dialogBody.querySelector('#cap-preview-go')!;
  await previewBtn.dispatch('click')[0];
  await settle();
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length,
    1,
    'Vorschau-Knopf löst Vorschau-Anfrage aus',
  );
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.notEqual(previewEl.innerHTML, '', 'Vorschau wird gerendert');

  const title = dialogBody.querySelector('#cap-title')!;
  title.value = 'Eigener Titel';
  dialogBody.dispatch('input', { target: title });
  assert.equal(previewEl.innerHTML, '', 'Formularänderung leert die Vorschau (onFormChange gebunden)');

  const createBtn = dialogBody.querySelector('#cap-create-go')!;
  await createBtn.dispatch('click')[0];
  await settle();
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length,
    1,
    'Anlegen-Knopf löst Anlegen-Anfrage aus',
  );
});

test('Radio-Wechsel verwirft offene KI-Karte; Beispielwahl leert offene KI-Karte; veraltete Antwort wird verworfen', async () => {
  calls = [];
  const example = { id: 'uptime', label: 'Uptime', title: 'Uptime', params: {}, functions: [] };
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' }, examples: [example] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion: { title: 'T', description: 'D', command: 'echo t' }, explanation: 'E', warnings: [] } };
    }
    return null;
  });
  await openAssistCreate(cfg);
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  wish.value = 'Wunsch';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.ok(resultEl.querySelector('#cap-assist-card'), 'Karte offen');

  const selfRadio = dialogBody.querySelector('[data-fill-mode="self"]')!;
  selfRadio.checked = true;
  selfRadio.dispatch('change');
  assert.equal(resultEl.innerHTML, '', 'Wechsel zu Selbst leert die KI-Karte');
  assert.equal(dialogBody.querySelector('#cap-assist-status')!.textContent, '');

  assistRadio.checked = true;
  assistRadio.dispatch('change');
  wish.value = 'Noch ein Wunsch';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.ok(resultEl.querySelector('#cap-assist-card'), 'Karte wieder offen');
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'uptime';
  select.dispatch('change');
  assert.equal(resultEl.innerHTML, '', 'Beispielwahl leert offene KI-Karte');

  // Laufender Request, dann Wechsel weg von KI: Antwort darf keine Karte mehr schreiben.
  calls = [];
  let release!: (r: MockResult) => void;
  const wait = new Promise<MockResult>((resolve) => {
    release = resolve;
  });
  let phase = 0;
  handler = async (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) return { json: { installed: [TEMPLATE] } };
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      phase += 1;
      if (phase === 1) return await wait;
      return { json: { suggestion: { title: 'T', description: 'D', command: 'echo t' }, explanation: 'E', warnings: [] } };
    }
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
  await openAssistCreate(cfg);
  const assistRadio2 = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  const selfRadio2 = dialogBody.querySelector('[data-fill-mode="self"]')!;
  const wish2 = dialogBody.querySelector('#cap-assist-wish')!;
  const resultEl2 = dialogBody.querySelector('#cap-assist-result')!;
  assistRadio2.checked = true;
  assistRadio2.dispatch('change');
  wish2.value = 'Laufend';
  const running = dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0] as Promise<void>;
  selfRadio2.checked = true;
  selfRadio2.dispatch('change');
  release({ json: { suggestion: { title: 'Alt', description: 'Alt', command: 'echo alt' }, explanation: 'Alt', warnings: [] } });
  await running;
  await settle();
  assert.equal(resultEl2.innerHTML, '', 'veraltete Antwort nach Radio-Wechsel verworfen');
});

test('KI-Anfrage: Ladezustand, Request-Body ohne current, Karte, Verfeinern mit current, kein Chatverlauf', async () => {
  calls = [];
  let release!: (r: MockResult) => void;
  const pending = new Promise<MockResult>((resolve) => {
    release = resolve;
  });
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' } };
  const suggestion1 = { title: 'Speicherplatz', description: 'Freier Speicher auf /', command: 'df -h /' };
  let phase = 0;
  handler = async (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) return { json: { installed: [TEMPLATE] } };
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      phase += 1;
      if (phase === 1) return pending;
      return {
        json: {
          suggestion: { title: 'Speicherplatz kurz', description: 'Kurz', command: 'df -h / | tail -1' },
          explanation: 'Zweiter Vorschlag',
          warnings: [],
        },
      };
    }
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };

  await openAssistCreate(cfg);
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  const goBtn = dialogBody.querySelector('#cap-assist-go')!;
  const statusEl = dialogBody.querySelector('#cap-assist-status')!;
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  assert.equal(dialogBody.querySelector('#cap-title')!.value, '');

  wish.value = '  Zeige freien Speicherplatz  ';
  const clickPromise = goBtn.dispatch('click')[0] as Promise<void>;
  assert.equal(goBtn.disabled, true, 'waehrend Laden gesperrt');
  assert.equal(goBtn.textContent, 'Wird erzeugt …');
  assert.equal(statusEl.textContent, 'Wird erzeugt … (bis zu 60 s)');
  assert.equal(wish.value, '  Zeige freien Speicherplatz  ', 'Formular bleibt bedienbar');
  assert.equal(dialogBody.querySelector('#cap-title')!.disabled, false);
  assert.equal(assistCalls().length, 1);
  assert.deepEqual(assistCalls()[0]!.body, {
    templateId: 'shell-command',
    wish: 'Zeige freien Speicherplatz',
    context: { params: {}, functions: [], allowPrivate: [], dangerousAck: false },
  }, 'ohne current, wenn Felder leer sind; context immer dabei');

  release({ json: { suggestion: suggestion1, explanation: 'Liest /\\.', warnings: ['Nur lesend pruefen'] } });
  await clickPromise;
  await settle();
  assert.equal(goBtn.disabled, false);
  assert.equal(goBtn.textContent, 'Neu vorschlagen');
  assert.equal(statusEl.textContent, '');
  assert.match(resultEl.innerHTML, /KI-Vorschlag/);
  assert.match(resultEl.innerHTML, /Noch nicht übernommen – mit „In Felder übernehmen“ in das Formular schreiben\./);
  assert.match(resultEl.innerHTML, /id="cap-assist-apply"[^>]*>In Felder übernehmen<\/button>/);
  assert.match(resultEl.innerHTML, /Speicherplatz/);
  assert.match(resultEl.innerHTML, /Freier Speicher auf \//);
  assert.match(resultEl.innerHTML, /<pre class="cap-assist-command mono" id="cap-assist-cmd">df -h \/<\/pre>/);
  assert.match(resultEl.innerHTML, /Liest \/\\\./);
  assert.match(resultEl.innerHTML, /Nur lesend pruefen/);
  assert.equal(dialogBody.querySelector('#cap-title')!.value, '', 'kein Auto-Uebernehmen');

  wish.value = 'kürzer';
  await goBtn.dispatch('click')[0];
  await settle();
  const second = assistCalls()[1]!;
  assert.deepEqual(second.body, {
    templateId: 'shell-command',
    wish: 'kürzer',
    current: suggestion1,
    context: { params: {}, functions: [], allowPrivate: [], dangerousAck: false },
  }, 'current = offene Karte, kein Verlauf');
  assert.equal(Object.keys(second.body ?? {}).sort().join(','), 'context,current,templateId,wish');
});

test('KI-current: ohne offene Karte gehen die Formularwerte mit', async () => {
  calls = [];
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' } };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return {
        json: {
          suggestion: { title: 'T', description: 'D', command: 'C' },
          explanation: 'E',
          warnings: [],
        },
      };
    }
    return null;
  });
  await openAssistCreate(cfg);
  dialogBody.querySelector('#cap-title')!.value = 'Mein Titel';
  dialogBody.querySelector('[data-param="description"]')!.value = 'Meine Beschreibung';
  dialogBody.querySelector('[data-param="command"]')!.value = 'echo hallo';
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wunsch';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.deepEqual(assistCalls()[0]!.body?.current, {
    title: 'Mein Titel',
    description: 'Meine Beschreibung',
    command: 'echo hallo',
  });
});

test('KI-Uebernehmen ohne Beispiel: genau drei Felder, Vorschau+Acks geleert, Regeln bleiben, Kennzeichnung am Befehl', async () => {
  calls = [];
  const cfg = {
    ...ASSIST_PARAMS_CONFIG,
    assist: { status: 'passed' },
    examples: [{ id: 'ex1', label: 'Beispiel 1', title: 'Anderes', params: {}, functions: [] }],
  };
  const suggestion = { title: 'Neu Titel', description: 'Neue Beschreibung', command: 'df -h /' };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion, explanation: 'Erk.', warnings: ['Achtung'] } };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: SIMILAR_PREVIEW };
    }
    return null;
  });
  await openAssistCreate(cfg);
  const title = dialogBody.querySelector('#cap-title')!;
  const desc = dialogBody.querySelector('[data-param="description"]')!;
  const command = dialogBody.querySelector('[data-param="command"]')!;
  title.value = 'Alt';
  desc.value = 'Alt Beschreibung';
  command.value = 'echo alt';
  const note = dialogBody.querySelector('#cap-assist-command-note')!;
  assert.ok(note, 'Kennzeichnung am Befehlsfeld vorhanden');
  assert.equal(note.hidden, true, 'anfangs verborgen');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const ack = previewEl.querySelector('#cap-similar-ack')!;
  assert.ok(ack, 'Similar-Ack gerendert');
  ack.checked = true;
  ack.dispatch('change');

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Zeige Speicherplatz';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  assert.match(resultEl.innerHTML, /Beim Übernehmen werden ersetzt: Titel, Beschreibung, Befehl\./);

  const writeBox = dialogBody.querySelector('[data-rule="write"]')!;
  assert.equal(writeBox.checked, true, 'Vorlagen-Standard write:true');
  writeBox.checked = false;

  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(title.value, 'Neu Titel');
  assert.equal(desc.value, 'Neue Beschreibung');
  assert.equal(command.value, 'df -h /');
  assert.equal(previewEl.innerHTML, '', 'Vorschau geleert');
  assert.equal(resultEl.innerHTML, '', 'Karte nach Uebernehmen entfernt');
  assert.equal(note.hidden, false, 'Kennzeichnung sichtbar');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'ohne Beispiel bleiben Regeln');
  assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length, 0, 'kein POST /capabilities');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const freshAck = previewEl.querySelector('#cap-similar-ack');
  assert.ok(freshAck, 'Vorschau neu gerendert');
  assert.equal(freshAck.checked, false, 'Ack wurde geleert');

  command.value = 'df -h /neu';
  dialogBody.dispatch('input', { target: command });
  assert.equal(note.hidden, true, 'Kennzeichnung verschwindet nach Befehlsaenderung');
  assert.equal(previewEl.innerHTML, '', 'Befehlsaenderung leert Vorschau');
});

test('KI-Uebernehmen laesst Beispiel und Regeln unangetastet (kein Beispiel-Reset)', async () => {
  calls = [];
  const cfg = {
    ...ASSIST_PARAMS_CONFIG,
    assist: { status: 'passed' },
    examples: [
      {
        id: 'ex1',
        label: 'Beispiel 1',
        title: 'Beispiel Titel',
        params: { description: 'Beispiel Beschreibung', command: 'echo beispiel' },
        functions: [],
        rules: { ...TEMPLATE_CONFIG.rules, write: false },
      },
    ],
  };
  const suggestion = { title: 'Neu Titel', description: 'Neue Beschreibung', command: 'ls -la' };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion, explanation: 'Erk.', warnings: [] } };
    }
    return null;
  });
  await openAssistCreate(cfg);
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'ex1';
  select.dispatch('change');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Beispiel Titel');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Beispiel setzt write:false');
  const descText = dialogBody.querySelector('#cap-example-desc')!.textContent;
  assert.ok(descText.length > 0, 'Beispielbeschreibung sichtbar');

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Liste Dateien';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  assert.equal(resultEl.innerHTML.includes('Beispiel auf „leer“ gesetzt'), false, 'kein Beispiel-Reset-Hinweis');

  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(select.value, 'ex1', 'Beispiel-Dropdown bleibt gewaehlt');
  assert.equal(dialogBody.querySelector('#cap-example-desc')!.textContent, descText, 'Beispielbeschreibung bleibt');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Neu Titel');
  assert.equal(dialogBody.querySelector('[data-param="description"]')!.value, 'Neue Beschreibung');
  assert.equal(dialogBody.querySelector('[data-param="command"]')!.value, 'ls -la');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Regeln bleiben unveraendert');
  const note = dialogBody.querySelector('#cap-assist-command-note')!;
  assert.equal(note.hidden, false, 'Kennzeichnung sichtbar');

  select.value = 'ex1';
  select.dispatch('change');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Neu Titel', 'gleiches Beispiel erneut setzt nichts zurueck');
  assert.equal(note.hidden, false, 'Kennzeichnung bleibt');
});

test('KI: Verwerfen, Fehler und suggestion:null aendern keine Felder; leerer/zu langer Wunsch sendet nicht', async () => {
  calls = [];
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' } };
  let assistResult: MockResult = {
    json: { suggestion: { title: 'T', description: 'D', command: 'C' }, explanation: 'E', warnings: [] },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') return assistResult;
    return null;
  });
  await openAssistCreate(cfg);
  const title = dialogBody.querySelector('#cap-title')!;
  const desc = dialogBody.querySelector('[data-param="description"]')!;
  const command = dialogBody.querySelector('[data-param="command"]')!;
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  const goBtn = dialogBody.querySelector('#cap-assist-go')!;
  const statusEl = dialogBody.querySelector('#cap-assist-status')!;
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  title.value = 'Bleibt Titel';
  desc.value = 'Bleibt Beschreibung';
  command.value = 'echo bleibt';

  wish.value = '   ';
  await goBtn.dispatch('click')[0];
  assert.equal(assistCalls().length, 0, 'leerer Wunsch sendet nicht');
  assert.equal(statusEl.textContent, 'Bitte einen Wunsch eingeben.');

  wish.value = 'x'.repeat(501);
  await goBtn.dispatch('click')[0];
  assert.equal(assistCalls().length, 0, 'zu langer Wunsch sendet nicht');
  assert.equal(statusEl.textContent, 'Der Wunsch darf höchstens 500 Zeichen lang sein.');

  wish.value = 'Wunsch';
  await goBtn.dispatch('click')[0];
  await settle();
  assert.ok(resultEl.querySelector('#cap-assist-card'), 'Karte sichtbar');
  resultEl.querySelector('#cap-assist-discard')!.dispatch('click');
  assert.equal(resultEl.innerHTML, '', 'Verwerfen entfernt Karte');
  assert.equal(title.value, 'Bleibt Titel');
  assert.equal(desc.value, 'Bleibt Beschreibung');
  assert.equal(command.value, 'echo bleibt');

  assistResult = { status: 502, json: { error: 'Provider kaputt <x>', code: 'assist_llm_error' } };
  await goBtn.dispatch('click')[0];
  await settle();
  assert.equal(statusEl.textContent, 'Provider kaputt <x>');
  assert.equal(resultEl.innerHTML, '', 'Fehler zeigt keine Karte');
  assert.equal(title.value, 'Bleibt Titel');
  assert.equal(desc.value, 'Bleibt Beschreibung');
  assert.equal(command.value, 'echo bleibt');
  assert.equal(goBtn.disabled, false);
  assert.equal(goBtn.textContent, 'Neu vorschlagen');

  assistResult = { json: { suggestion: null, message: 'Braucht <Passwort>' } };
  await goBtn.dispatch('click')[0];
  await settle();
  assert.match(resultEl.innerHTML, /Braucht &lt;Passwort&gt;/);
  assert.equal(resultEl.innerHTML.includes('<Passwort>'), false);
  assert.equal(resultEl.querySelector('#cap-assist-apply'), null, 'keine Uebernehmen-Aktion bei Ablehnung');
  assert.equal(title.value, 'Bleibt Titel');
  assert.equal(desc.value, 'Bleibt Beschreibung');
  assert.equal(command.value, 'echo bleibt');
});

test('KI: Tippen im Wunschfeld leert keine Vorschau', async () => {
  calls = [];
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' } };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SIMILAR_PREVIEW };
    return null;
  });
  await openAssistCreate(cfg);
  dialogBody.querySelector('#cap-title')!.value = 'Alt';
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.notEqual(previewEl.innerHTML, '', 'Vorschau gerendert');

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Zeige Speicherplatz';
  dialogBody.dispatch('input', { target: wish });
  assert.notEqual(previewEl.innerHTML, '', 'Wunsch-Eingabe leert Vorschau nicht');
  assert.ok(previewEl.querySelector('#cap-similar-ack'), 'Ack bleibt erhalten');
});

test('KI-Antwort verwerfen, wenn die Vorlage gewechselt hat', async () => {
  calls = [];
  const cfg = { ...ASSIST_PARAMS_CONFIG, assist: { status: 'passed' } };
  const OTHER = { ...TEMPLATE, id: 'other-template', title: 'Andere Vorlage' };
  const OTHER_CONFIG = { ...TEMPLATE_CONFIG, id: 'other-template', title: 'Andere Vorlage' };
  let release!: (r: MockResult) => void;
  const pending = new Promise<MockResult>((resolve) => {
    release = resolve;
  });
  handler = async (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [] } };
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return { json: { installed: [TEMPLATE, OTHER] } };
    }
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'GET' && path === '/packages/other-template/config') return { json: OTHER_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/assist') return pending;
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };

  await openAssistCreate(cfg);
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  const oldGo = dialogBody.querySelector('#cap-assist-go')!;
  const oldResult = dialogBody.querySelector('#cap-assist-result')!;
  const oldStatus = dialogBody.querySelector('#cap-assist-status')!;
  wish.value = 'Wunsch';
  const clickPromise = oldGo.dispatch('click')[0] as Promise<void>;

  openCapabilityCreate('other-template');
  await settle();
  assert.equal(dialogBody.querySelector('#cap-assist'), null, 'neue Vorlage ohne KI-Abschnitt');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, '');

  release({
    json: {
      suggestion: { title: 'Alt Titel', description: 'Alt', command: 'echo alt' },
      explanation: 'Alt',
      warnings: [],
    },
  });
  await clickPromise;
  await settle();
  assert.equal(oldResult.innerHTML, '', 'veraltete Antwort schreibt keine Karte');
  assert.equal(oldStatus.textContent, 'Wird erzeugt … (bis zu 60 s)', 'veraltete Antwort aendert Status nicht');
  assert.equal(oldGo.textContent, 'Wird erzeugt …');
  assert.equal(dialogBody.querySelector('#cap-assist-card'), null);
  assert.equal(dialogBody.querySelector('#cap-title')!.value, '', 'neue Vorlage bleibt unberuehrt');
});

test('Faehigkeitskachel: kein Experten-Button, Detaildialog behaelt Experten-Sicht', async () => {
  calls = [];
  const cap = {
    id: 'cap_shell_test',
    title: 'Shell Test',
    template_id: 'shell-command',
    template_title: 'Shell-Befehl',
    template_installed: true,
    template_version: '1.0.0',
    template_update_available: false,
    enabled: true,
    attention: 0,
    version: '1.0.0',
    rules: TEMPLATE_CONFIG.rules,
    items: [],
  };
  const cfg = {
    id: cap.id,
    title: cap.title,
    version: '1.0.0',
    enabled: true,
    template_id: 'shell-command',
    params: [],
    values: {},
    examples: [],
    guide: '',
    allowPrivate: [],
    rules: TEMPLATE_CONFIG.rules,
    manifestRules: TEMPLATE_CONFIG.rules,
    manifest: { description: 'Shell-Aufrufe', summary: 'Kurz' },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [cap] } };
    if (call.method === 'GET' && path === '/packages/cap_shell_test/config') return { json: cfg };
    if (call.method === 'GET' && path === '/bootstrap') return { json: {} };
    if (call.method === 'GET' && path === '/indexes') return { json: { indexes: [] } };
    return null;
  });

  await loadCapabilities();
  assert.ok(grid.querySelector('[data-cap-open="cap_shell_test"]'), 'Faehigkeitskachel vorhanden');
  assert.equal(grid.querySelectorAll('[data-cap-expert]').length, 0, 'kein Experten-Einstieg an der Kachel');
  assert.equal(grid.innerHTML.includes('data-cap-expert'), false, 'kein data-cap-expert im Grid');
  assert.equal(grid.innerHTML.includes('pkg-expert-btn'), false, 'kein Experten-Button an der Kachel');
  assert.equal(grid.innerHTML.includes('>Experten</button>'), false, 'kein Experten-Button-Text an der Kachel');

  const tileBtn = grid.querySelector('[data-cap-open="cap_shell_test"]')!;
  await tileBtn.dispatch('click')[0];
  await settle();
  const expertBtn = dialogBody.querySelector('#cap-edit-expert');
  assert.ok(expertBtn, 'Experten-Sicht im Detaildialog vorhanden');

  const before = calls.length;
  await expertBtn!.dispatch('click')[0];
  await settle();
  const expertCalls = calls.slice(before);
  assert.ok(
    expertCalls.some((c) => c.method === 'GET' && pathOf(c.url) === '/packages/cap_shell_test/config'),
    'openExpert laedt die Faehigkeit',
  );
  assert.ok(
    expertCalls.some((c) => c.method === 'GET' && pathOf(c.url) === '/bootstrap'),
    'openExpert laedt Bootstrap-Kontext',
  );
});

// ---- Hybrid-Arbeitsweise: multiline/showWhenMode, Checkboxen nach E8, Vorschau ----

const HYBRID_PARAMS_CONFIG = {
  ...TEMPLATE_CONFIG,
  rules: { ...TEMPLATE_CONFIG.rules, modes: ['deterministic', 'hybrid'] },
  params: [
    { key: 'triggers', label: 'Auslöser', type: 'text', required: true, scope: 'capability' },
    {
      key: 'hybrid_prompt',
      label: 'Hybrid-Prompt',
      type: 'text',
      required: true,
      multiline: true,
      showWhenMode: 'hybrid',
      scope: 'capability',
      default: 'Standardprompt\nZeile zwei',
      help: 'Nur bei Hybrid wirksam.',
    },
  ],
};

test('T11 Anlegen: showWhenMode nur bei Hybrid, live umschaltbar, Wert bleibt und wird auch ausgeblendet gesendet', async () => {
  calls = [];
  const templateRules = HYBRID_PARAMS_CONFIG.rules;
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: HYBRID_PARAMS_CONFIG };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return {
        json: {
          ...PREVIEW_OK,
          actions: [{ name: 'wetter_berlin', mode: 'hybrid', trigger_phrases: ['wetter', 'berlin'] }],
          rules: templateRules,
        },
      };
    }
    return null;
  });
  await openCreateForm();
  const field = dialogBody.querySelector('[data-show-when-mode-field="hybrid"]')!;
  const prompt = dialogBody.querySelector('#param-hybrid_prompt')!;
  const triggers = dialogBody.querySelector('#param-triggers')!;
  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  assert.ok(field && prompt && triggers && hybrid);
  assert.equal(prompt.tagName, 'textarea');
  assert.equal(prompt.attrs['data-single-line'], undefined, 'multiline ohne data-single-line');
  assert.equal(prompt.attrs.rows, '5');
  assert.equal(prompt.attrs.maxlength, '2000');
  assert.match(dialogBody.innerHTML, /data-help="Nur bei Hybrid wirksam\."/);
  assert.equal(prompt.value, '', 'Prompt startet leer (kein stiller Default)');
  assert.equal(prompt.hidden, true, 'Prompt anfangs ausgeblendet');
  assert.ok(field, 'Feld-Wrapper ist mit showWhenMode ausgezeichnet');
  assert.equal(prompt.getAttribute('required'), null, 'Pflichtpruefung macht der Server');
  assert.equal(field.scrollCalls.length, 0, 'initiales Rendern scrollt nicht');
  assert.equal(prompt.focusCalls.length, 0, 'initiales Rendern fokussiert nicht');

  triggers.value = 'wetter, regen';
  prompt.value = 'Eigener Prompt\nZeile zwei';
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  let previewCalls = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.deepEqual(previewCalls.at(-1)!.body?.params, {
    triggers: 'wetter, regen',
    hybrid_prompt: 'Eigener Prompt\nZeile zwei',
  }, 'ausgeblendeter Prompt wird trotzdem gesendet');
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  assert.match(previewEl.innerHTML, /Vorgang „wetter_berlin“ \(Modus: hybrid\) — Auslöser: „wetter“, „berlin“/);

  hybrid.checked = true;
  dialogBody.dispatch('change', { target: hybrid });
  assert.equal(prompt.hidden, false, 'Prompt bei Hybrid sichtbar');
  assert.ok(field);
  assert.equal(prompt.getAttribute('required'), null, 'kein required-Toggle im Client');
  assert.equal(prompt.value, 'Eigener Prompt\nZeile zwei', 'Prompt-Wert bleibt erhalten');
  assert.equal(previewEl.innerHTML, '', 'Regeländerung leert Vorschau wie bisher');
  assert.deepEqual(field.scrollCalls, [{ block: 'center', behavior: 'smooth' }], 'Prompt-Feld wird ins Sichtfeld gescrollt');
  assert.deepEqual(prompt.focusCalls, [{ preventScroll: true }], 'Prompt wird fokussiert');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  previewCalls = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.deepEqual(previewCalls.at(-1)!.body?.params, {
    triggers: 'wetter, regen',
    hybrid_prompt: 'Eigener Prompt\nZeile zwei',
  }, 'mehrzeiliger Prompt bleibt mit Umbrüchen erhalten');

  hybrid.checked = false;
  dialogBody.dispatch('change', { target: hybrid });
  assert.equal(prompt.hidden, true);
  assert.equal(prompt.value, 'Eigener Prompt\nZeile zwei', 'Wert bleibt beim Ausblenden erhalten');
  assert.equal(field.scrollCalls.length, 1, 'Ausblenden scrollt nicht');
  assert.equal(prompt.focusCalls.length, 1, 'Ausblenden fokussiert nicht');
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  previewCalls = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.deepEqual(previewCalls.at(-1)!.body?.params, {
    triggers: 'wetter, regen',
    hybrid_prompt: 'Eigener Prompt\nZeile zwei',
  }, 'ausgeblendeter Prompt bleibt im Payload');
});

test('T11 Bearbeiten: showWhenMode nur bei Hybrid, Wert bleibt und wird auch ausgeblendet im PATCH gesendet', async () => {
  calls = [];
  const templateRules = HYBRID_PARAMS_CONFIG.rules;
  const cap = {
    id: 'cap_hybrid_edit',
    title: 'Hybrid Edit',
    template_id: 'shell-command',
    template_title: 'Shell-Befehl',
    template_installed: true,
    template_version: '1.0.0',
    template_update_available: false,
    enabled: true,
    attention: 0,
    version: '1.0.0',
    rules: { ...templateRules, modes: ['deterministic', 'hybrid'], confirm: true },
    items: [],
  };
  const editCfg = {
    id: cap.id,
    title: cap.title,
    version: '1.0.0',
    enabled: true,
    template_id: 'shell-command',
    params: HYBRID_PARAMS_CONFIG.params,
    values: { triggers: 'uptime', hybrid_prompt: 'Gespeichert\nPrompt' },
    examples: [],
    guide: '',
    allowPrivate: [],
    manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
    rules: templateRules,
    manifestRules: templateRules,
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [cap] } };
    if (call.method === 'GET' && path === '/packages/cap_hybrid_edit/config') return { json: editCfg };
    if (call.method === 'PATCH' && path === '/capabilities/cap_hybrid_edit') return { json: { title: cap.title } };
    return null;
  });
  const openEdit = async () => {
    await loadCapabilities();
    const tile = grid.querySelector('[data-cap-open="cap_hybrid_edit"]');
    assert.ok(tile, 'Fähigkeitskachel vorhanden');
    await tile.dispatch('click')[0];
    await settle();
    const prompt = dialogBody.querySelector('#param-hybrid_prompt')!;
    prompt.value = 'Gespeichert\nPrompt';
    return prompt;
  };

  let prompt = await openEdit();
  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  const field = dialogBody.querySelector('[data-show-when-mode-field="hybrid"]')!;
  assert.equal(hybrid.checked, true, 'gespeicherte Hybrid-Wahl aktiv');
  assert.equal(prompt.hidden, false);
  assert.ok(field);
  assert.equal(prompt.getAttribute('required'), null, 'kein required-Toggle im Client');
  assert.equal(field.scrollCalls.length, 0, 'initiales Rendern scrollt nicht');
  assert.equal(prompt.focusCalls.length, 0, 'initiales Rendern fokussiert nicht');
  hybrid.checked = false;
  dialogBody.dispatch('change', { target: hybrid });
  assert.equal(prompt.hidden, true, 'ausgeblendet');
  assert.equal(prompt.getAttribute('required'), null, 'kein required-Toggle beim Ausblenden');
  assert.equal(prompt.value, 'Gespeichert\nPrompt', 'Wert bleibt erhalten');
  hybrid.checked = true;
  dialogBody.dispatch('change', { target: hybrid });
  assert.equal(prompt.hidden, false);
  assert.equal(prompt.value, 'Gespeichert\nPrompt');
  assert.deepEqual(field.scrollCalls, [{ block: 'center', behavior: 'smooth' }], 'Prompt-Feld wird im Bearbeiten-Dialog gescrollt');
  assert.deepEqual(prompt.focusCalls, [{ preventScroll: true }], 'Prompt wird im Bearbeiten-Dialog fokussiert');
  hybrid.checked = false;
  dialogBody.dispatch('change', { target: hybrid });
  assert.equal(field.scrollCalls.length, 1, 'Ausblenden scrollt nicht');
  await dialogBody.querySelector('#cap-edit-save')!.dispatch('click')[0];
  await settle();
  let patch = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_hybrid_edit');
  assert.ok(patch, 'PATCH gesendet');
  assert.deepEqual(patch.body?.params, { triggers: 'uptime', hybrid_prompt: 'Gespeichert\nPrompt' }, 'ausgeblendeter Prompt bleibt im PATCH');

  calls = [];
  prompt = await openEdit();
  prompt.value = 'Neu\nZeile';
  await dialogBody.querySelector('#cap-edit-save')!.dispatch('click')[0];
  await settle();
  patch = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_hybrid_edit');
  assert.ok(patch, 'zweiter PATCH gesendet');
  assert.deepEqual(patch.body?.params, { triggers: 'uptime', hybrid_prompt: 'Neu\nZeile' });
});

test('E8: ohne mode_from_rules keine Checkboxen, Hinweis statt Arbeitsweise, Regeln/Preview bleiben funktional', async () => {
  calls = [];
  const templateRules = { ...TEMPLATE_CONFIG.rules, modes: ['deterministic', 'hybrid'] };
  const cfg = {
    ...TEMPLATE_CONFIG,
    manifest: { actions: [{ name: '${cap}_a', mode: 'deterministic', function_ref: '${cap}_f' }] },
    rules: templateRules,
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: { ...PREVIEW_OK, rules: templateRules } };
    if (call.method === 'POST' && path === '/capabilities') return { json: { title: 'Wetter Berlin' } };
    return null;
  });
  await openCreateForm();
  assert.equal(dialogBody.querySelectorAll('[data-rule-mode]').length, 0, 'keine Arbeitsweise-Checkboxen');
  assert.match(dialogBody.innerHTML, /Die Arbeitsweise legt die Vorlage je Vorgang fest\./);
  assert.match(dialogBody.innerHTML, /ohne mode_from_rules-Aktion bleibt die Arbeitsweise ein zulässiger Rahmen/);
  assert.match(dialogBody.innerHTML, /übrigen Regelschalter .* bleiben Metadaten/);
  assert.equal(dialogBody.innerHTML.includes('Vermerk'), false);
  assert.ok(dialogBody.querySelector('[aria-label="Hilfe zu Arbeitsweise"]'), 'Hilfe bleibt');
  const fixed = dialogBody.querySelector('[data-rule-modes-fixed]')!;
  assert.ok(fixed);
  assert.equal(fixed.dataset.ruleModesFixed, 'deterministic');
  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  let created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created, 'Anlegen funktioniert');
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['deterministic']);

  // LLM-only ohne Marker bleibt funktional (Modus wird fest mitgesendet).
  calls = [];
  const llmRules = { ...TEMPLATE_CONFIG.rules, modes: ['llm'] };
  const llmCfg = {
    ...TEMPLATE_CONFIG,
    manifest: { actions: [{ name: '${cap}_a', mode: 'llm' }] },
    rules: llmRules,
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: llmCfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: { ...PREVIEW_OK, rules: llmRules } };
    if (call.method === 'POST' && path === '/capabilities') return { json: { title: 'Wetter Berlin' } };
    return null;
  });
  await openCreateForm();
  assert.equal(dialogBody.querySelectorAll('[data-rule-mode]').length, 0);
  assert.equal(dialogBody.querySelector('[data-rule-modes-fixed]')!.dataset.ruleModesFixed, 'llm');
  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created);
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['llm']);

  // Bearbeiten einer Bestands-Fähigkeit: gespeicherte Modi bleiben erhalten.
  calls = [];
  const cap = {
    id: 'cap_plain_bestand',
    title: 'Bestand',
    template_id: 'shell-command',
    template_title: 'Shell-Befehl',
    template_installed: true,
    template_version: '1.0.0',
    template_update_available: false,
    enabled: true,
    attention: 0,
    version: '1.0.0',
    rules: { ...templateRules, modes: ['deterministic', 'hybrid'] },
    items: [],
  };
  const editCfg = {
    id: cap.id,
    title: cap.title,
    version: '1.0.0',
    enabled: true,
    template_id: 'shell-command',
    params: [],
    values: {},
    examples: [],
    guide: '',
    allowPrivate: [],
    manifest: { actions: [{ name: 'bestand_a', mode: 'deterministic' }] },
    rules: templateRules,
    manifestRules: templateRules,
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [cap] } };
    if (call.method === 'GET' && path === '/packages/cap_plain_bestand/config') return { json: editCfg };
    if (call.method === 'PATCH' && path === '/capabilities/cap_plain_bestand') return { json: { title: cap.title } };
    return null;
  });
  await loadCapabilities();
  const tile = grid.querySelector('[data-cap-open="cap_plain_bestand"]')!;
  assert.ok(tile);
  await tile.dispatch('click')[0];
  await settle();
  assert.equal(dialogBody.querySelectorAll('[data-rule-mode]').length, 0);
  assert.match(dialogBody.innerHTML, /Die Arbeitsweise legt die Vorlage je Vorgang fest\./);
  assert.match(dialogBody.innerHTML, /Bei Vorlagen mit mode_from_rules-Aktion steuert die Arbeitsweise den erzeugten Vorgang/);
  assert.match(dialogBody.innerHTML, /übrigen Regelschalter .* bleiben Metadaten/);
  assert.equal(dialogBody.innerHTML.includes('Vermerk'), false);
  assert.equal(dialogBody.querySelector('[data-rule-modes-fixed]')!.dataset.ruleModesFixed, 'deterministic,hybrid');
  await dialogBody.querySelector('#cap-edit-save')!.dispatch('click')[0];
  await settle();
  const patch = calls.find((c) => c.method === 'PATCH' && pathOf(c.url) === '/capabilities/cap_plain_bestand');
  assert.ok(patch);
  assert.deepEqual((patch.body?.rules as Record<string, unknown>).modes, ['deterministic', 'hybrid']);
});

test('KI-Vorschlag: triggers in current/Karte/Übernehmen, ohne triggers toleriert; Beispiel füllt triggers', async () => {
  calls = [];
  const cfg = {
    ...ASSIST_PARAMS_CONFIG,
    params: [
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
      ...ASSIST_PARAMS_CONFIG.params,
    ],
    assist: { status: 'passed' },
  };
  let reply: Record<string, unknown> = {
    suggestion: {
      title: 'Speicherplatz',
      description: 'Freier Speicher auf /',
      command: 'df -h /',
      triggers: 'speicherplatz, <festplatte>',
    },
    explanation: 'Liest /.',
    warnings: [],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') return { json: reply };
    return null;
  });
  await openAssistCreate(cfg);
  const triggers = dialogBody.querySelector('[data-param="triggers"]')!;
  const title = dialogBody.querySelector('#cap-title')!;
  const desc = dialogBody.querySelector('[data-param="description"]')!;
  const command = dialogBody.querySelector('[data-param="command"]')!;
  triggers.value = 'alt, auslöser';
  title.value = 'Alt';
  desc.value = 'Alt';
  command.value = 'echo alt';
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Zeige Speicherplatz';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.deepEqual(assistCalls()[0]!.body?.current, {
    title: 'Alt',
    description: 'Alt',
    command: 'echo alt',
    triggers: 'alt, auslöser',
  }, 'triggers geht als current mit');
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  assert.match(resultEl.innerHTML, /<strong>Auslöser:<\/strong> <span id="cap-assist-triggers">speicherplatz, &lt;festplatte&gt;<\/span>/);
  assert.match(resultEl.innerHTML, /Beim Übernehmen werden ersetzt: Titel, Beschreibung, Befehl, Auslöser\./);
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(triggers.value, 'speicherplatz, <festplatte>', 'Auslöser werden übernommen');
  assert.equal(title.value, 'Speicherplatz');
  assert.equal(desc.value, 'Freier Speicher auf /');
  assert.equal(command.value, 'df -h /');

  // Ohne triggers im Vorschlag bleibt der vorhandene Auslöser unveraendert.
  triggers.value = 'bleibt';
  reply = {
    suggestion: { title: 'Neu', description: 'Neu', command: 'uptime' },
    explanation: 'Ohne Auslöser.',
    warnings: [],
  };
  wish.value = 'Nochmal';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.equal(resultEl.innerHTML.includes('cap-assist-triggers'), false);
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(triggers.value, 'bleibt', 'fehlender triggers-Vorschlag leert das Feld nicht');

  // Beispiel der Vorlage füllt triggers automatisch mit.
  calls = [];
  const exampleCfg = {
    ...cfg,
    examples: [
      {
        id: 'speicher',
        label: 'Speicherplatz',
        title: 'Speicherplatz',
        params: { triggers: 'speicherplatz, festplatte', description: 'Speicher', command: 'df -h /' },
        functions: [],
      },
    ],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: exampleCfg };
    return null;
  });
  await openAssistCreate(exampleCfg);
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'speicher';
  select.dispatch('change');
  assert.equal(dialogBody.querySelector('[data-param="triggers"]')!.value, 'speicherplatz, festplatte');
  assert.equal(dialogBody.querySelector('[data-param="description"]')!.value, 'Speicher');
  assert.equal(dialogBody.querySelector('[data-param="command"]')!.value, 'df -h /');
});

// ---- Testfeedback: Shell-Schalter hidden, write-Default, Hybrid-Prompt ----

test('Shell-Regelschalter ist ausgeblendet; Warnbox und #cap-shell-ack bleiben Pflicht-Gate', async () => {
  calls = [];
  const rules = { ...TEMPLATE_CONFIG.rules, shell: true, write: true, modes: ['deterministic', 'hybrid'] };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') {
      return { json: { ...TEMPLATE_CONFIG, rules } };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SHELL_COMMAND_PREVIEW };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  const title = dialogBody.querySelector('#cap-title')!;
  title.value = 'Wetter Berlin';

  const shellInput = dialogBody.querySelector('[data-rule="shell"]');
  assert.ok(shellInput, 'shell-Wert bleibt als hidden input erhalten');
  assert.equal(isHidden(shellInput), true, 'shell-Regelschalter ist ausgeblendet');
  assert.equal(shellInput.checked, true, 'hidden input uebernimmt den Vorlagenwert');
  assert.equal(
    dialogBody.innerHTML.includes('>Kommando/Shell erlauben<'),
    false,
    'kein sichtbarer Shell-Regelschalter',
  );
  const warn = dialogBody.querySelector('#cap-shell-warning');
  assert.ok(warn, 'Shell-Warnbox vorhanden');
  assert.equal(isHidden(warn), false, 'Shell-Warnbox sichtbar, weil die Vorlage Shell erlaubt');
  const ack = dialogBody.querySelector('#cap-shell-ack');
  assert.ok(ack, 'Risiko-Haken vorhanden');
  assert.equal(ack.checked, false);

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').length,
    0,
    'ohne Shell-Risiko-Haken keine Vorschau',
  );
  assert.equal(
    dialogBody.querySelector('#cap-create-status')!.textContent,
    'Bitte das Risiko für Kommando/Shell bestätigen.',
  );

  ack.checked = true;
  ack.dispatch('change');
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewCall = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.ok(previewCall, 'mit Haken startet die Vorschau');
  assert.equal((previewCall.body?.rules as Record<string, unknown>).shell, true, 'shell true bleibt erhalten');
});

test('Darf auch schalten: neue shell-command-Faehigkeit startet aus und ist einschaltbar', async () => {
  calls = [];
  const rules = { ...TEMPLATE_CONFIG.rules, shell: true, write: true, modes: ['deterministic', 'hybrid'] };
  const cfg = {
    ...TEMPLATE_CONFIG,
    rules,
    ruleDefaults: { write: false },
    params: [
      { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
      { key: 'command', label: 'Shell-Befehl', type: 'command', scope: 'capability' },
    ],
    manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') {
      return { json: { ...SHELL_COMMAND_PREVIEW, rules } };
    }
    return null;
  });
  await openCreateForm();
  const writeBox = dialogBody.querySelector('[data-rule="write"]')!;
  assert.ok(writeBox);
  assert.equal(isHidden(writeBox), false, 'Darf auch schalten ist sichtbar');
  assert.equal(writeBox.disabled, false, 'Vorlage erlaubt write -> einschaltbar');
  assert.equal(writeBox.checked, false, 'Default ist aus (ruleDefaults.write:false)');
  const shellAck = dialogBody.querySelector('#cap-shell-ack')!;
  shellAck.checked = true;
  shellAck.dispatch('change');

  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  let preview = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').at(-1);
  assert.ok(preview);
  assert.equal((preview.body?.rules as Record<string, unknown>).write, false, 'Vorschau sendet write false');

  writeBox.checked = true;
  fireBubbling(writeBox, 'change');
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  preview = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').at(-1);
  assert.ok(preview);
  assert.equal((preview.body?.rules as Record<string, unknown>).write, true, 'Anhaken sendet write true');
});

test('Sequenz Beispiel -> KI-Uebernehmen -> Hybrid anhaken zeigt den Hybrid-Prompt', async () => {
  calls = [];
  const rules = { ...TEMPLATE_CONFIG.rules, shell: true, write: true, modes: ['deterministic', 'hybrid'] };
  const params = [
    { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
    { key: 'command', label: 'Shell-Befehl', type: 'command', scope: 'capability' },
    { key: 'triggers', label: 'Auslöser', type: 'text', required: true, scope: 'capability' },
    {
      key: 'hybrid_prompt',
      label: 'Prompt für KI-Formulierung (Hybrid)',
      type: 'text',
      required: true,
      multiline: true,
      showWhenMode: 'hybrid',
      scope: 'capability',
      default: 'Standardprompt\nZeile zwei',
      help: 'Nur bei Hybrid wirksam.',
    },
  ];
  const example = {
    id: 'uptime',
    label: 'Uptime',
    title: 'Beispiel-Titel',
    params: { description: 'Beispiel-Beschreibung', command: 'cat /proc/uptime', triggers: 'uptime, laufzeit' },
    rules: { write: false, confirm: false },
    functions: [],
  };
  const cfg = {
    ...TEMPLATE_CONFIG,
    rules,
    ruleDefaults: { write: false },
    params,
    examples: [example],
    assist: { status: 'passed' },
    manifest: { actions: [{ name: '${cap}', mode: 'deterministic', mode_from_rules: true }] },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return {
        json: {
          suggestion: {
            title: 'Speicherplatz',
            description: 'Freier Speicher auf /',
            command: 'df -h /',
            triggers: 'speicherplatz, festplatte',
          },
          explanation: 'Liest /.',
          warnings: [],
        },
      };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: { ...PREVIEW_OK, rules } };
    return null;
  });
  await openAssistCreate(cfg);
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'uptime';
  fireBubbling(select, 'change');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Beispiel-Titel');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Beispiel setzt write:false');

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Zeige Speicherplatz';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');

  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Speicherplatz');
  assert.equal(dialogBody.querySelector('[data-param="description"]')!.value, 'Freier Speicher auf /');
  assert.equal(dialogBody.querySelector('[data-param="command"]')!.value, 'df -h /');
  assert.equal(dialogBody.querySelector('[data-param="triggers"]')!.value, 'speicherplatz, festplatte');
  assert.equal(dialogBody.querySelector('[data-example-select]')!.value, 'uptime', 'Beispiel-Dropdown bleibt (kein Reset)');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Regeln bleiben unveraendert');

  const hybrid = dialogBody.querySelector('[data-rule-mode="hybrid"]')!;
  const prompt = dialogBody.querySelector('#param-hybrid_prompt')!;
  assert.equal(hybrid.checked, false);
  assert.equal(isHidden(prompt), true, 'Prompt vor Hybrid ausgeblendet');
  hybrid.checked = true;
  fireBubbling(hybrid, 'change');
  assert.equal(isHidden(prompt), false, 'Prompt nach Hybrid sichtbar');
  const field = prompt.closest('.field');
  assert.ok(field, 'Feld-Wrapper im DOM');
  assert.equal(field.classList.contains('hidden'), false, 'Feld-Wrapper nicht mehr hidden');
  assert.equal(field.hidden, false);
  assert.equal(prompt.getAttribute('required'), null, 'kein required-Toggle im Client');
  assert.equal(prompt.value, 'Standardprompt\nZeile zwei', 'Default-Prompt bleibt erhalten');
  prompt.value = 'Eigener Prompt\nZeile zwei';
  fireBubbling(prompt, 'input');

  const shellAck = dialogBody.querySelector('#cap-shell-ack')!;
  shellAck.checked = true;
  shellAck.dispatch('change');
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewCall = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview').at(-1);
  assert.ok(previewCall, 'Vorschau gesendet');
  assert.deepEqual(previewCall.body?.params, {
    description: 'Freier Speicher auf /',
    command: 'df -h /',
    triggers: 'speicherplatz, festplatte',
    hybrid_prompt: 'Eigener Prompt\nZeile zwei',
  });
  const sentRules = previewCall.body?.rules as Record<string, unknown>;
  assert.deepEqual(sentRules.modes, ['deterministic', 'hybrid']);
  assert.equal(sentRules.write, false);
});


// ---- Wetter-Vorlage: Spec-Felder, Paketwerte-Vererbung, KI-Uebernahme ----

const WEATHER_ASSIST_FIELDS = [
  { key: 'title', label: 'Titel' },
  { key: 'description', label: 'Beschreibung' },
  { key: 'triggers', label: 'Auslöser' },
  { key: 'latitude', label: 'Breitengrad (Standort)' },
  { key: 'longitude', label: 'Längengrad (Standort)' },
  { key: 'timezone', label: 'Zeitzone' },
  { key: 'attribution', label: 'Quellenangabe' },
];

const WEATHER_ASSIST_CONFIG = {
  ...ASSIST_PARAMS_CONFIG,
  id: 'open-meteo-wetter',
  title: 'Open-Meteo Wetter',
  manifest: { description: 'Wetter über Open-Meteo.', summary: 'Wetter' },
  params: [
    { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
    { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
    { key: 'attribution', label: 'Quellenangabe', type: 'text', scope: 'capability', default: 'Quelle: Open-Meteo.com (CC BY 4.0)' },
    { key: 'forecast_days', label: 'Forecast-Tage', type: 'text', scope: 'capability', default: '4' },
    { key: 'hybrid_prompt', label: 'Hybrid-Prompt', type: 'text', scope: 'capability', multiline: true, showWhenMode: 'hybrid', default: 'Standardprompt' },
    { key: 'latitude', label: 'Breitengrad (Standort)', type: 'text', default: '53.6653' },
    { key: 'longitude', label: 'Längengrad (Standort)', type: 'text', default: '10.2826' },
    { key: 'timezone', label: 'Zeitzone', type: 'text', default: 'Europe%2FBerlin' },
  ],
  values: { latitude: '48.137', longitude: '11.575', timezone: 'Europe%2FBerlin' },
  examples: [
    {
      id: 'muenchen',
      label: 'München',
      title: 'Wetter München',
      params: { description: 'Wetter in München', triggers: 'wetter münchen' },
      functions: [],
      rules: { ...TEMPLATE_CONFIG.rules, write: false },
    },
  ],
  assist: { status: 'passed', fields: WEATHER_ASSIST_FIELDS },
  rules: { ...ASSIST_RULES_TEMPLATE },
};

test('Wetter: Start leer; Beispiel nutzt Manifest-Defaults statt cfg.values; Leeren setzt zurueck', async () => {
  let cfg: Record<string, unknown> = WEATHER_ASSIST_CONFIG;
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: cfg };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const title = dialogBody.querySelector('#cap-title')!;
  const lat = dialogBody.querySelector('[data-param="latitude"]')!;
  const lon = dialogBody.querySelector('[data-param="longitude"]')!;
  const tz = dialogBody.querySelector('[data-param="timezone"]')!;
  const attr = dialogBody.querySelector('[data-param="attribution"]')!;
  assert.equal(title.value, '', 'Titel startet leer (kein stilles Beispiel)');
  assert.equal(lat.value, '', 'Nicht-URL/Secret startet leer (kein cfg.values)');
  assert.equal(lon.value, '');
  assert.equal(tz.value, '');
  assert.equal(attr.value, '', 'kein stiller Manifest-Default beim Oeffnen');
  assert.equal(dialogBody.querySelector('[data-example-select]')!.value, '', 'Beispiel-Dropdown startet auf Platzhalter');
  assert.match(dialogBody.innerHTML, /Beispiel wählen …/);

  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'muenchen';
  select.dispatch('change');
  assert.equal(title.value, 'Wetter München');
  assert.equal(lat.value, '53.6653', 'Beispiel ohne latitude nutzt Manifest-Default');
  assert.equal(lon.value, '10.2826');
  assert.equal(tz.value, 'Europe%2FBerlin');
  assert.equal(attr.value, 'Quelle: Open-Meteo.com (CC BY 4.0)', 'Manifest-Default');
  assert.equal(dialogBody.querySelector('[data-param="description"]')!.value, 'Wetter in München', 'Beispielwert');
  assert.equal(dialogBody.querySelector('[data-param="triggers"]')!.value, 'wetter münchen', 'Beispielwert');

  select.value = '';
  select.dispatch('change');
  assert.equal(title.value, '', 'Leeren setzt Titel zurueck');
  assert.equal(lat.value, '', 'Leeren setzt Nicht-URL/Secret auf leer');
  assert.equal(lon.value, '');
  assert.equal(attr.value, '');

  cfg = { ...WEATHER_ASSIST_CONFIG, values: {} };
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const select2 = dialogBody.querySelector('[data-example-select]')!;
  const lat2 = dialogBody.querySelector('[data-param="latitude"]')!;
  const lon2 = dialogBody.querySelector('[data-param="longitude"]')!;
  assert.equal(lat2.value, '', 'Start leer');
  select2.value = 'muenchen';
  select2.dispatch('change');
  assert.equal(lat2.value, '53.6653', 'Beispiel ohne Paketwert nutzt Manifest-Default');
  assert.equal(lon2.value, '10.2826');
});

test('Wetter: Beispiel ersetzt Nicht-URL/Secret, behaelt Secret; Leeren behaelt Secret', async () => {
  const cfg = {
    ...WEATHER_ASSIST_CONFIG,
    values: { latitude: '52.52', longitude: '13.405', timezone: 'Europe/Berlin' },
    params: [
      ...WEATHER_ASSIST_CONFIG.params,
      { key: 'api_token', label: 'Token', type: 'password', secret: true },
    ],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: cfg };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const lat = dialogBody.querySelector('[data-param="latitude"]')!;
  const lon = dialogBody.querySelector('[data-param="longitude"]')!;
  const attr = dialogBody.querySelector('[data-param="attribution"]')!;
  const token = dialogBody.querySelector('[data-param="api_token"]')!;
  const select = dialogBody.querySelector('[data-example-select]')!;
  assert.equal(lat.value, '', 'initial leer');
  assert.equal(lon.value, '');
  assert.equal(attr.value, '');

  lat.value = '48.137';
  lon.value = '11.575';
  attr.value = '';
  token.value = 'geheim';
  lat.dispatch('input');
  select.value = 'muenchen';
  select.dispatch('change');
  assert.equal(lat.value, '53.6653', 'Beispiel ersetzt manuelle Koordinaten mit Manifest-Default');
  assert.equal(lon.value, '10.2826');
  assert.equal(attr.value, 'Quelle: Open-Meteo.com (CC BY 4.0)', 'Beispiel nutzt Manifest-Default');
  assert.equal(token.value, 'geheim', 'Secret bleibt aktueller Feldwert');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Wetter München', 'Beispiel setzt Titel');

  select.value = '';
  select.dispatch('change');
  assert.equal(lat.value, '', 'Leeren setzt Koordinaten zurueck');
  assert.equal(lon.value, '');
  assert.equal(attr.value, '');
  assert.equal(token.value, 'geheim', 'Secret bleibt beim Leeren erhalten');
});

test('Wetter-KI: Moduswechsel leert Beispielwerte; Uebernehmen setzt nur Vorschlagsfelder', async () => {
  calls = [];
  const suggestion = {
    title: 'Wetter Berlin',
    description: 'Wetter in Berlin',
    triggers: 'wetter berlin',
    latitude: '52.52',
    longitude: '13.405',
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: WEATHER_ASSIST_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return {
        json: {
          suggestion,
          explanation: 'Ort Berlin',
          warnings: ['Koordinaten für den gewünschten Ort von der KI geschätzt – bitte im Formular prüfen.'],
        },
      };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SIMILAR_PREVIEW };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'muenchen';
  select.dispatch('change');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Beispiel setzt write:false');

  const attribution = dialogBody.querySelector('[data-param="attribution"]')!;
  const timezone = dialogBody.querySelector('[data-param="timezone"]')!;
  const forecast = dialogBody.querySelector('[data-param="forecast_days"]')!;
  const hybridPrompt = dialogBody.querySelector('[data-param="hybrid_prompt"]')!;
  attribution.value = 'Eigene Quelle';
  timezone.value = 'Europe/Paris';
  forecast.value = '7';
  hybridPrompt.value = 'Eigener Prompt';

  const previewEl = dialogBody.querySelector('#cap-preview')!;
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.ok(previewEl.querySelector('#cap-similar-ack'), 'Vorschau mit Ack gerendert');

  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, '', 'Moduswechsel leert Beispielwerte');
  assert.equal(attribution.value, '');
  assert.equal(timezone.value, '', 'Nicht-URL/Secret wird beim Wechsel geleert');
  assert.equal(forecast.value, '');
  assert.equal(hybridPrompt.value, '');
  assert.equal(select.value, '', 'Beispiel-Dropdown zurueckgesetzt');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, true, 'Regeln auf Vorlagen-Standard');
  assert.equal(previewEl.innerHTML, '', 'Vorschau/Acks verworfen');

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wetter in Berlin';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const requestBody = assistCalls()[0]!.body ?? {};
  assert.equal(Object.hasOwn(requestBody, 'current'), false, 'geleertes Formular sendet kein current');
  assert.deepEqual(requestBody.context, {
    params: { forecast_days: '', hybrid_prompt: '' },
    functions: [],
    allowPrivate: [],
    dangerousAck: false,
  }, 'context.params enthaelt nur Nicht-Spec-Params');

  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Wetter Berlin');
  assert.equal(dialogBody.querySelector('[data-param="latitude"]')!.value, '52.52');
  assert.equal(dialogBody.querySelector('[data-param="longitude"]')!.value, '13.405');
  assert.equal(attribution.value, '', 'nicht vorgeschlagenes Feld bleibt leer (kein Default-Reset)');
  assert.equal(timezone.value, '', 'nicht vorgeschlagenes Feld bleibt leer');
  assert.equal(forecast.value, '', 'forecast_days bleibt leer');
  assert.equal(hybridPrompt.value, '', 'hybrid_prompt bleibt leer');
  assert.equal(select.value, '', 'Beispiel-Dropdown bleibt leer');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, true, 'Regeln bleiben');
  assert.equal(previewEl.innerHTML, '', 'Vorschau geleert');
  assert.equal(resultEl.innerHTML, '', 'Karte entfernt');
  assert.equal(dialogBody.querySelector('#cap-assist-command-note'), null, 'kein Befehl-Feld bei Wetter');
  assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length, 0, 'kein POST /capabilities');
});

test('Regression: Wetter-KI-Uebernahme bei aktivem Beispiel setzt weder Beispiel noch Regeln zurueck', async () => {
  calls = [];
  const suggestion = {
    title: 'Wetter Berlin',
    description: 'Wetter in Berlin',
    triggers: 'wetter berlin',
    latitude: '52.52',
    longitude: '13.405',
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: WEATHER_ASSIST_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion, explanation: 'Ort Berlin', warnings: [] } };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const select = dialogBody.querySelector('[data-example-select]')!;
  select.value = 'muenchen';
  select.dispatch('change');
  const attribution = dialogBody.querySelector('[data-param="attribution"]')!;
  const timezone = dialogBody.querySelector('[data-param="timezone"]')!;
  const forecast = dialogBody.querySelector('[data-param="forecast_days"]')!;
  const hybridPrompt = dialogBody.querySelector('[data-param="hybrid_prompt"]')!;
  attribution.value = 'Eigene Quelle';
  timezone.value = 'Europe/Paris';
  forecast.value = '7';
  hybridPrompt.value = 'Eigener Prompt';

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wetter in Berlin';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');

  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Wetter Berlin');
  assert.equal(dialogBody.querySelector('[data-param="latitude"]')!.value, '52.52');
  assert.equal(dialogBody.querySelector('[data-param="longitude"]')!.value, '13.405');
  assert.equal(attribution.value, 'Eigene Quelle', 'nicht vorgeschlagene attribution bleibt');
  assert.equal(timezone.value, 'Europe/Paris', 'nicht vorgeschlagene timezone bleibt');
  assert.equal(forecast.value, '7', 'forecast_days bleibt');
  assert.equal(hybridPrompt.value, 'Eigener Prompt', 'hybrid_prompt bleibt');
  assert.equal(dialogBody.querySelector('[data-rule="write"]')!.checked, false, 'Beispiel-Regeln bleiben');
  assert.equal(select.value, 'muenchen', 'Beispiel-Dropdown bleibt');
  assert.ok(dialogBody.querySelector('#cap-example-desc')!.textContent.length > 0, 'Beispielbeschreibung bleibt');
});

test('Wetter-KI ohne Beispiel: attribution:"" leert das Feld, nicht vorgeschlagene Felder bleiben, Vorschau/Acks geleert', async () => {
  calls = [];
  const suggestion = {
    title: 'Wetter Berlin',
    description: 'Wetter in Berlin',
    triggers: 'wetter berlin',
    latitude: '52.52',
    longitude: '13.405',
    attribution: '',
    command: 'echo darf-nicht-geschrieben-werden',
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: WEATHER_ASSIST_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion, explanation: 'Ohne Quelle', warnings: [] } };
    }
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: SIMILAR_PREVIEW };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  const title = dialogBody.querySelector('#cap-title')!;
  const desc = dialogBody.querySelector('[data-param="description"]')!;
  const triggers = dialogBody.querySelector('[data-param="triggers"]')!;
  const attribution = dialogBody.querySelector('[data-param="attribution"]')!;
  const timezone = dialogBody.querySelector('[data-param="timezone"]')!;
  const forecast = dialogBody.querySelector('[data-param="forecast_days"]')!;
  const hybridPrompt = dialogBody.querySelector('[data-param="hybrid_prompt"]')!;
  title.value = 'Alt';
  desc.value = 'Alt';
  triggers.value = 'alt';
  attribution.value = 'Alte Quelle';
  timezone.value = 'Europe/Paris';
  forecast.value = '7';
  hybridPrompt.value = 'Eigener Prompt';

  const previewEl = dialogBody.querySelector('#cap-preview')!;
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.ok(previewEl.querySelector('#cap-similar-ack'), 'Vorschau mit Ack gerendert');

  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wetter Berlin ohne Quelle';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(title.value, 'Wetter Berlin');
  assert.equal(desc.value, 'Wetter in Berlin');
  assert.equal(triggers.value, 'wetter berlin');
  assert.equal(dialogBody.querySelector('[data-param="latitude"]')!.value, '52.52');
  assert.equal(dialogBody.querySelector('[data-param="longitude"]')!.value, '13.405');
  assert.equal(attribution.value, '', 'leerer Vorschlagswert leert das Feld');
  assert.equal(timezone.value, 'Europe/Paris', 'nicht gelieferte timezone bleibt');
  assert.equal(forecast.value, '7', 'forecast_days bleibt');
  assert.equal(hybridPrompt.value, 'Eigener Prompt', 'hybrid_prompt bleibt');
  assert.equal(previewEl.innerHTML, '', 'Vorschau geleert');
  assert.equal(previewEl.querySelector('#cap-similar-ack'), null, 'Ack entfernt');
  assert.equal(dialogBody.querySelector('#cap-assist-command-note'), null);
  assert.equal(calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length, 0, 'kein POST /capabilities');
});

test('Wetter-KI-Karte: Labels, Koordinaten, Warnungen, kein Befehl-Block, kein undefined, Escaping', async () => {
  calls = [];
  const handlerCfg = WEATHER_ASSIST_CONFIG;
  const warning = 'Koordinaten für den gewünschten Ort von der KI geschätzt – bitte im Formular prüfen.';
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: handlerCfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return {
        json: {
          suggestion: {
            title: '<script>alert(1)</script>',
            description: 'Wetter <b>München</b>',
            triggers: 'wetter, <i>regen</i>',
            latitude: '48.137',
            longitude: '11.575',
            timezone: 'Europe/Berlin',
            attribution: '',
          },
          explanation: 'Erklaerung <u>roh</u>',
          warnings: [warning],
        },
      };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wetter München';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const html = dialogBody.querySelector('#cap-assist-result')!.innerHTML;
  assert.match(html, /Breitengrad \(Standort\):<\/strong> <span id="cap-assist-latitude">48\.137<\/span>/);
  assert.match(html, /Längengrad \(Standort\):<\/strong> <span id="cap-assist-longitude">11\.575<\/span>/);
  assert.match(html, /Zeitzone:<\/strong> <span id="cap-assist-timezone">Europe\/Berlin<\/span>/);
  assert.match(html, /Quellenangabe:<\/strong> <span id="cap-assist-attribution">\(leer – wird ausgeblendet\)<\/span>/);
  assert.match(html, /Koordinaten für den gewünschten Ort von der KI geschätzt/);
  assert.equal(html.includes('cap-assist-cmd'), false, 'kein Befehl-Block');
  assert.equal(html.includes('<pre'), false, 'kein Monospace-Block');
  assert.equal(html.includes('Befehl:'), false, 'kein Befehl-Label');
  assert.equal(html.includes('<script>'), false, 'Titel maskiert');
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.equal(html.includes('<b>München</b>'), false, 'Beschreibung maskiert');
  assert.equal(html.includes('<i>regen</i>'), false, 'Auslöser maskiert');
  assert.equal(html.includes('undefined'), false, 'keine undefined-Ausgabe');
  assert.match(html, /Erklaerung &lt;u&gt;roh&lt;\/u&gt;/);
  assert.equal(dialogBody.querySelector('#cap-title')!.value, '', 'kein Auto-Uebernehmen');
});

test('Dialog-Platzhalter je Vorlage: Shell, Wetter und unbekannt in DE und EN', async () => {
  const { setUiLanguage } = await import('../web/js/i18n.js');
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: TEMPLATE_CONFIG };
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: WEATHER_ASSIST_CONFIG };
    if (call.method === 'GET' && path === '/packages/unbekannte-vorlage/config') {
      return { json: { ...TEMPLATE_CONFIG, id: 'unbekannte-vorlage', assist: { status: 'passed' } } };
    }
    return null;
  });

  const open = async (templateId: string) => {
    await loadCapabilities();
    openCapabilityCreate(templateId);
    await settle();
    return {
      title: dialogBody.querySelector('#cap-title')!.getAttribute('placeholder'),
      wish: dialogBody.querySelector('#cap-assist-wish')?.getAttribute('placeholder') ?? null,
    };
  };

  try {
    setUiLanguage('de');
    await loadCapabilities();
    const shell = await open('shell-command');
    assert.equal(shell.title, 'z. B. Speicherplatz prüfen');
    const weather = await open('open-meteo-wetter');
    assert.equal(weather.title, 'z. B. Wetter Berlin');
    assert.equal(weather.wish, 'z. B. Wie wird das Wetter morgen in Berlin?');
    const unknown = await open('unbekannte-vorlage');
    assert.equal(unknown.title, 'z. B. Titel der Fähigkeit');
    assert.equal(unknown.wish, 'z. B. Beschreibe, was die Fähigkeit tun soll');

    setUiLanguage('en');
    const shellEn = await open('shell-command');
    assert.equal(shellEn.title, 'e.g. Check disk space');
    const weatherEn = await open('open-meteo-wetter');
    assert.equal(weatherEn.title, 'e.g. Weather Berlin');
    assert.equal(weatherEn.wish, 'e.g. What will the weather be like tomorrow in Berlin?');
    const unknownEn = await open('unbekannte-vorlage');
    assert.equal(unknownEn.title, 'e.g. Capability title');
    assert.equal(unknownEn.wish, 'e.g. Describe what the capability should do');
  } finally {
    setUiLanguage('de');
  }
});

test('Wetter-KI ohne assist.fields: kein Shell-Feld in UI/Request, Wetter-Felder anzeigen und uebernehmen', async () => {
  calls = [];
  const cfg = { ...WEATHER_ASSIST_CONFIG, assist: { status: 'passed' } };
  const suggestion = {
    title: 'Wetter Hamburg',
    description: 'Wetter in Hamburg',
    triggers: 'wetter hamburg',
    latitude: '53.5511',
    longitude: '9.9937',
    timezone: 'Europe/Berlin',
    attribution: '',
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/open-meteo-wetter/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion, explanation: 'Hamburg', warnings: [] } };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('open-meteo-wetter');
  await settle();
  assert.equal(dialogBody.querySelector('[data-param="command"]'), null, 'kein Shell-Befehl im Wetter-Dialog');
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wetter in Hamburg';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const body = assistCalls()[0]!.body ?? {};
  assert.equal(body.templateId, 'open-meteo-wetter');
  assert.equal(Object.hasOwn(body, 'current'), false, 'leeres Formular sendet kein current');
  assert.equal(JSON.stringify(body).includes('command'), false, 'kein command im Request');
  assert.deepEqual(body.context, {
    params: { forecast_days: '', hybrid_prompt: '' },
    functions: [],
    allowPrivate: [],
    dangerousAck: false,
  });

  const html = dialogBody.querySelector('#cap-assist-result')!.innerHTML;
  assert.match(html, /Breitengrad \(Standort\):<\/strong> <span id="cap-assist-latitude">53\.5511<\/span>/);
  assert.match(html, /Längengrad \(Standort\):<\/strong> <span id="cap-assist-longitude">9\.9937<\/span>/);
  assert.equal(html.includes('cap-assist-cmd'), false, 'kein Befehl-Block');

  dialogBody.querySelector('#cap-assist-result')!.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Wetter Hamburg');
  assert.equal(dialogBody.querySelector('[data-param="description"]')!.value, 'Wetter in Hamburg');
  assert.equal(dialogBody.querySelector('[data-param="triggers"]')!.value, 'wetter hamburg');
  assert.equal(dialogBody.querySelector('[data-param="latitude"]')!.value, '53.5511');
  assert.equal(dialogBody.querySelector('[data-param="longitude"]')!.value, '9.9937');
  assert.equal(dialogBody.querySelector('[data-param="timezone"]')!.value, 'Europe/Berlin');
  assert.equal(dialogBody.querySelector('[data-param="attribution"]')!.value, '', 'leere attribution wird geleert');
});

// ---- Moduswechsel, Beispielwechsel, Funktions-Payload, Fehlerfokus ----

const MODE_SWITCH_CFG = {
  ...TEMPLATE_CONFIG,
  params: [
    { key: 'base_url', label: 'Portainer-URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'Portainer API-Key', type: 'password', secret: true, scope: 'capability', required: true },
    { key: 'endpoint_id', label: 'Endpoint-ID', scope: 'capability', required: true, default: '1' },
  ],
  functions: [
    { name: 'fn_a', description: 'A', params: [] },
    { name: 'fn_b', description: 'B', params: [] },
  ],
  examples: [
    { id: 'ex1', label: 'Beispiel 1', title: 'Bsp-Titel', params: { endpoint_id: '2' }, functions: ['fn_a'], rules: { ...TEMPLATE_CONFIG.rules, confirm: false } },
  ],
  assist: { status: 'passed' },
  values: {},
};

test('Moduswechsel-Entscheidungstabelle: Warnung nur bei verlierbaren Werten, keine Netz-/LLM-Aufrufe, URL/API/LAN bleiben', async () => {
  let confirmMessages: string[] = [];
  let confirmAnswer = false;
  const originalConfirm = (globalThis as unknown as { confirm: (m?: unknown) => boolean }).confirm;
  Object.defineProperty(globalThis, 'confirm', {
    configurable: true,
    value: (message: unknown) => {
      confirmMessages.push(String(message));
      return confirmAnswer;
    },
  });
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: MODE_SWITCH_CFG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: PREVIEW_OK };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion: { title: 'KI Titel' }, explanation: 'E', warnings: [] } };
    }
    return null;
  });
  const setup = async () => {
    calls = [];
    await loadCapabilities();
    openCapabilityCreate('shell-command');
    await settle();
    confirmMessages = [];
    const input = (key: string) => dialogBody.querySelector(`[data-param="${key}"]`)!;
    return {
      title: dialogBody.querySelector('#cap-title')!,
      base: input('base_url'),
      api: input('api_key'),
      endpoint: input('endpoint_id'),
      lan: dialogBody.querySelector('[data-lan-param="base_url"]')!,
      fnA: dialogBody.querySelector('[data-fn-check="fn_a"]')!,
      fnB: dialogBody.querySelector('[data-fn-check="fn_b"]')!,
      confirmBox: dialogBody.querySelector('[data-rule="confirm"]')!,
      select: dialogBody.querySelector('[data-example-select]')!,
      selfRadio: dialogBody.querySelector('[data-fill-mode="self"]')!,
      assistRadio: dialogBody.querySelector('[data-fill-mode="assist"]')!,
      exampleRadio: dialogBody.querySelector('[data-fill-mode="example"]')!,
    };
  };
  try {
    // Zelle: nur URL, API-Key und LAN-Haken gefuellt -> keine Warnung, keine Aenderung dieser Werte
    let el = await setup();
    let beforeCalls = calls.length;
    el.base.value = 'http://192.168.1.10:9000';
    el.api.value = 'token';
    el.lan.checked = true;
    confirmAnswer = false;
    el.selfRadio.checked = true;
    el.selfRadio.dispatch('change');
    assert.equal(confirmMessages.length, 0, 'nur URL/API/LAN loest keine Warnung aus');
    assert.equal(el.base.value, 'http://192.168.1.10:9000');
    assert.equal(el.api.value, 'token');
    assert.equal(el.lan.checked, true);
    assert.equal(el.title.value, '');
    assert.equal(calls.length, beforeCalls, 'Moduswechsel ohne Netz-/LLM-Aufruf');

    // Zellen mit verlierbaren Werten: Titel, Endpoint, Funktionen, Regeln, Beispiel
    const cases: Array<{ name: string; prep: (e: typeof el) => void }> = [
      { name: 'Titel', prep: (e) => { e.title.value = 'Eigener Titel'; } },
      { name: 'Endpoint', prep: (e) => { e.endpoint.value = '3'; } },
      { name: 'Funktionen', prep: (e) => { e.fnB.checked = false; } },
      { name: 'Regeln', prep: (e) => { e.confirmBox.checked = false; } },
      {
        name: 'Beispiel',
        prep: (e) => {
          e.select.value = 'ex1';
          e.select.dispatch('change');
        },
      },
    ];
    for (const entry of cases) {
      el = await setup();
      el.base.value = 'http://192.168.1.10:9000';
      el.api.value = 'token';
      el.lan.checked = true;
      entry.prep(el);
      const ruleBox = () => dialogBody.querySelector('[data-rule="confirm"]')!;
      const beforeState = {
        title: el.title.value,
        endpoint: el.endpoint.value,
        fnB: el.fnB.checked,
        confirm: ruleBox().checked,
        select: el.select.value,
      };
      beforeCalls = calls.length;
      confirmMessages = [];
      confirmAnswer = false;
      el.selfRadio.checked = true;
      el.selfRadio.dispatch('change');
      assert.equal(confirmMessages.length, 1, `${entry.name}: Rueckfrage gestellt`);
      assert.match(confirmMessages[0]!, /Modus wechseln\? Eingaben außer URL, API-Key und LAN-Haken werden geleert\./);
      assert.equal(el.selfRadio.checked, false, `${entry.name}: Abbruch setzt Radio zurueck`);
      assert.equal(el.exampleRadio.checked, true, `${entry.name}: vorheriger Modus bleibt`);
      assert.deepEqual({
        title: el.title.value,
        endpoint: el.endpoint.value,
        fnB: el.fnB.checked,
        confirm: ruleBox().checked,
        select: el.select.value,
      }, beforeState, `${entry.name}: Abbruch laesst alles unveraendert`);
      assert.equal(calls.length, beforeCalls, `${entry.name}: Abbruch ohne Netz-/LLM-Aufruf`);

      confirmMessages = [];
      confirmAnswer = true;
      el.selfRadio.checked = true;
      el.selfRadio.dispatch('change');
      assert.equal(el.base.value, 'http://192.168.1.10:9000', `${entry.name}: URL bleibt`);
      assert.equal(el.api.value, 'token', `${entry.name}: Secret bleibt`);
      assert.equal(el.lan.checked, true, `${entry.name}: LAN-Haken bleibt`);
      assert.equal(el.title.value, '', `${entry.name}: Titel geleert`);
      assert.equal(el.endpoint.value, '', `${entry.name}: Endpoint geleert`);
      assert.equal(el.fnA.checked, true, `${entry.name}: alle Funktionen an`);
      assert.equal(el.fnB.checked, true, `${entry.name}: alle Funktionen an`);
      assert.equal(ruleBox().checked, true, `${entry.name}: Regeln auf Template-Default`);
      assert.equal(el.select.value, '', `${entry.name}: Beispiel-Dropdown verworfen`);
      assert.equal(dialogBody.querySelector('#cap-preview')!.innerHTML, '', `${entry.name}: Vorschau leer`);
      assert.equal(calls.length, beforeCalls, `${entry.name}: bestaetigter Wechsel ohne Netz-/LLM-Aufruf`);
    }

    // Zelle: Vorschau sichtbar
    el = await setup();
    el.title.value = 'Titel';
    await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
    await settle();
    assert.notEqual(dialogBody.querySelector('#cap-preview')!.innerHTML, '');
    beforeCalls = calls.length;
    confirmMessages = [];
    confirmAnswer = false;
    el.selfRadio.checked = true;
    el.selfRadio.dispatch('change');
    assert.equal(confirmMessages.length, 1, 'Vorschau loest Warnung aus');
    assert.notEqual(dialogBody.querySelector('#cap-preview')!.innerHTML, '', 'Abbruch behaelt Vorschau');
    confirmMessages = [];
    confirmAnswer = true;
    el.selfRadio.checked = true;
    el.selfRadio.dispatch('change');
    assert.equal(dialogBody.querySelector('#cap-preview')!.innerHTML, '', 'Bestaetigung leert Vorschau/Acks');
    assert.equal(calls.length, beforeCalls, 'Wechsel mit Vorschau ohne Netz-/LLM-Aufruf');

    // Zelle: offene KI-Karte
    el = await setup();
    confirmAnswer = true;
    el.assistRadio.checked = true;
    el.assistRadio.dispatch('change');
    const wish = dialogBody.querySelector('#cap-assist-wish')!;
    wish.value = 'Status';
    await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
    await settle();
    assert.ok(dialogBody.querySelector('#cap-assist-card'), 'KI-Karte offen');
    beforeCalls = calls.length;
    confirmMessages = [];
    confirmAnswer = false;
    el.selfRadio.checked = true;
    el.selfRadio.dispatch('change');
    assert.equal(confirmMessages.length, 1, 'offene KI-Karte loest Warnung aus');
    assert.ok(dialogBody.querySelector('#cap-assist-card'), 'Abbruch behaelt KI-Karte');
    confirmMessages = [];
    confirmAnswer = true;
    el.selfRadio.checked = true;
    el.selfRadio.dispatch('change');
    assert.equal(dialogBody.querySelector('#cap-assist-card'), null, 'Bestaetigung verwirft KI-Karte');
    assert.equal(dialogBody.querySelector('#cap-assist-wish')!.value, '', 'KI-Wunsch verworfen');
    assert.equal(calls.length, beforeCalls, 'Wechsel mit KI-Karte ohne Netz-/LLM-Aufruf');
  } finally {
    Object.defineProperty(globalThis, 'confirm', { configurable: true, value: originalConfirm });
  }
});

test('Beispiel A->B: Warnung, Abbruch stellt Auswahl zurueck, gleiches Beispiel erneut setzt nicht zurueck', async () => {
  let confirmMessages: string[] = [];
  let confirmAnswer = false;
  const originalConfirm = (globalThis as unknown as { confirm: (m?: unknown) => boolean }).confirm;
  Object.defineProperty(globalThis, 'confirm', {
    configurable: true,
    value: (message: unknown) => {
      confirmMessages.push(String(message));
      return confirmAnswer;
    },
  });
  const cfg = {
    ...TEMPLATE_CONFIG,
    params: [
      { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
      { key: 'command', label: 'Befehl', type: 'command', scope: 'capability' },
    ],
    examples: [
      { id: 'ex1', label: 'Beispiel 1', title: 'Titel E1', params: { description: 'D1', command: 'echo 1' }, functions: [] },
      { id: 'ex2', label: 'Beispiel 2', title: 'Titel E2', params: { description: 'D2', command: 'echo 2' }, functions: [] },
    ],
    assist: { status: 'passed' },
  };
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    return null;
  });
  try {
    await loadCapabilities();
    openCapabilityCreate('shell-command');
    await settle();
    const select = dialogBody.querySelector('[data-example-select]')!;
    const title = dialogBody.querySelector('#cap-title')!;
    const desc = dialogBody.querySelector('[data-param="description"]')!;
    const beforeCalls = calls.length;

    select.value = 'ex1';
    select.dispatch('change');
    assert.equal(title.value, 'Titel E1');
    assert.equal(desc.value, 'D1');

    title.value = 'Eigene Aenderung';
    title.dispatch('input');
    confirmMessages = [];
    confirmAnswer = false;
    select.value = 'ex2';
    select.dispatch('change');
    assert.equal(confirmMessages.length, 1, 'A->B fragt nach');
    assert.match(confirmMessages[0]!, /Beispiel anwenden\?/);
    assert.equal(select.value, 'ex1', 'Abbruch stellt vorherige Auswahl wieder her');
    assert.equal(title.value, 'Eigene Aenderung', 'Abbruch laesst Werte unveraendert');
    assert.equal(desc.value, 'D1');
    assert.equal(calls.length, beforeCalls, 'Beispielwechsel ohne Netz-/LLM-Aufruf');

    confirmMessages = [];
    confirmAnswer = true;
    select.value = 'ex2';
    select.dispatch('change');
    assert.equal(select.value, 'ex2');
    assert.equal(title.value, 'Titel E2');
    assert.equal(desc.value, 'D2');
    assert.equal(calls.length, beforeCalls, 'bestaetigter Beispielwechsel ohne Netz-/LLM-Aufruf');

    title.value = 'Eigene Aenderung 2';
    title.dispatch('input');
    confirmMessages = [];
    confirmAnswer = false;
    select.value = 'ex1';
    select.dispatch('change');
    assert.equal(confirmMessages.length, 1, 'B->A fragt nach');
    assert.equal(select.value, 'ex2');
    assert.equal(title.value, 'Eigene Aenderung 2');

    confirmMessages = [];
    select.value = 'ex2';
    select.dispatch('change');
    assert.equal(confirmMessages.length, 0, 'gleiches Beispiel erneut fragt nicht und setzt nichts zurueck');
    assert.equal(title.value, 'Eigene Aenderung 2');
  } finally {
    Object.defineProperty(globalThis, 'confirm', { configurable: true, value: originalConfirm });
  }
});

test('Funktionsabwahl entfernt base_url/api_key nicht aus dem Vorschau-Payload', async () => {
  calls = [];
  const cfg = {
    ...TEMPLATE_CONFIG,
    params: [
      { key: 'base_url', label: 'Basis-URL', type: 'url', scope: 'capability', required: true },
      { key: 'api_key', label: 'API-Key', type: 'password', secret: true, scope: 'capability', required: true },
      { key: 'endpoint_id', label: 'Endpoint-ID', type: 'text', scope: 'capability' },
    ],
    functions: [
      { name: 'fn_a', description: 'A', params: ['base_url'] },
      { name: 'fn_b', description: 'B', params: ['api_key'] },
    ],
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: PREVIEW_OK };
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  dialogBody.querySelector('#cap-title')!.value = 'Test';
  dialogBody.querySelector('[data-param="base_url"]')!.value = 'http://192.168.1.10';
  dialogBody.querySelector('[data-param="api_key"]')!.value = 'secret';
  dialogBody.querySelector('[data-param="endpoint_id"]')!.value = '3';
  const lan = dialogBody.querySelector('[data-lan-param="base_url"]')!;
  lan.checked = true;
  const fnB = dialogBody.querySelector('[data-fn-check="fn_b"]')!;
  assert.equal(fnB.checked, true);
  fnB.checked = false;
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewCall = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities/preview');
  assert.ok(previewCall, 'Vorschau gesendet');
  const params = (previewCall.body?.params ?? {}) as Record<string, string>;
  assert.equal(params.base_url, 'http://192.168.1.10', 'base_url bleibt trotz Funktionsabwahl');
  assert.equal(params.api_key, 'secret', 'api_key bleibt trotz Funktionsabwahl');
  assert.equal(params.endpoint_id, '3');
  assert.deepEqual(previewCall.body?.functions, ['fn_a'], 'nur angehakte Funktionen');
  assert.deepEqual(previewCall.body?.allowPrivate, ['base_url']);
  assert.equal(isHidden(dialogBody.querySelector('[data-param="base_url"]')!), false, 'Felder werden nicht ausgeblendet');
  assert.equal(isHidden(dialogBody.querySelector('[data-param="api_key"]')!), false);
});

test('Fehler aus /preview und /preview/function: Statusmeldung und Fokus auf betroffenes Feld', async () => {
  // 400-Param-Fehler fuer showWhenMode-Feld (optisch ausgeblendet)
  calls = [];
  let previewResult: MockResult = {
    status: 400,
    json: { error: 'Parameter "Hybrid-Prompt" ist erforderlich', code: 'param_required', param: 'hybrid_prompt' },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HYBRID_PARAMS_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return previewResult;
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  dialogBody.querySelector('#cap-title')!.value = 'Test';
  const prompt = dialogBody.querySelector('#param-hybrid_prompt')!;
  assert.equal(prompt.hidden, true, 'Hybrid-Prompt ist ausgeblendet');
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(dialogBody.querySelector('#cap-create-status')!.textContent, 'Parameter "Hybrid-Prompt" ist erforderlich');
  assert.deepEqual(prompt.focusCalls, [{ preventScroll: true }], 'Fokus trotz optisch verborgenem Feld');
  assert.ok(prompt.scrollCalls.some((opts) => (opts as { block?: string } | null)?.block === 'center'));

  // 200 mit errors aus /preview: Fokus ueber Parameterlabel
  calls = [];
  previewResult = { status: 200, json: { ...PREVIEW_OK, ok: false, errors: ['Parameter "Basis-URL" ist erforderlich'] } };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HTTP_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return previewResult;
    if (call.method === 'POST' && path === '/capabilities/preview/function') {
      return { status: 400, json: { error: 'Parameter "Endpunkt-ID" ist erforderlich', code: 'param_required', param: 'endpoint_id' } };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  dialogBody.querySelector('#cap-title')!.value = 'Test';
  const baseUrl = dialogBody.querySelector('#param-base_url')!;
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(dialogBody.querySelector('#cap-create-status')!.textContent, 'Parameter "Basis-URL" ist erforderlich');
  assert.ok(baseUrl.focusCalls.length > 0, 'Fokus auf betroffenes Parameterfeld');

  // /preview/function-Fehler: Status + Fokus
  calls = [];
  previewResult = { status: 200, json: HTTP_PREVIEW };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HTTP_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return previewResult;
    if (call.method === 'POST' && path === '/capabilities/preview/function') {
      return { status: 400, json: { error: 'Parameter "Endpunkt-ID" ist erforderlich', code: 'param_required', param: 'endpoint_id' } };
    }
    return null;
  });
  openCapabilityCreate('shell-command');
  await settle();
  dialogBody.querySelector('#cap-title')!.value = 'Test';
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const endpoint = dialogBody.querySelector('#param-endpoint_id')!;
  endpoint.focusCalls.length = 0;
  await dialogBody.querySelector('#cap-connection-test-go')!.dispatch('click')[0];
  await settle();
  assert.equal(dialogBody.querySelector('#cap-create-status')!.textContent, 'Parameter "Endpunkt-ID" ist erforderlich');
  assert.ok(endpoint.focusCalls.length > 0, 'Fokus auf betroffenes Feld beim Verbindungstest');

  // Client-Pflichtfeld Titel: Fokus auf #cap-title
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: TEMPLATE_CONFIG };
    return null;
  });
  openCapabilityCreate('shell-command');
  await settle();
  const title = dialogBody.querySelector('#cap-title')!;
  title.focusCalls.length = 0;
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  assert.equal(dialogBody.querySelector('#cap-create-status')!.textContent, 'Bitte einen Titel angeben.');
  assert.ok(title.focusCalls.length > 0, 'Fokus auf Titel');
});

test('KI-Panel: Bestaetigungs-Checkbox setzt context.dangerousAck, KI laeuft auch ohne Haken', async () => {
  calls = [];
  const cfg = {
    ...TEMPLATE_CONFIG,
    id: 'portainer',
    title: 'Portainer',
    params: [
      { key: 'base_url', label: 'Portainer-URL', type: 'url', scope: 'capability', required: true },
      { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability' },
    ],
    functions: [{ name: 'portainer_system', description: 'Sys', params: [] }],
    assist: { status: 'passed', fields: [{ key: 'title', label: 'Titel' }, { key: 'triggers', label: 'Auslöser' }] },
  };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: cfg };
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return { json: { suggestion: { title: 'Status' }, explanation: 'E', warnings: [] } };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  const assistRadio = dialogBody.querySelector('[data-fill-mode="assist"]')!;
  assert.ok(assistRadio, 'KI-Radio vorhanden');
  assistRadio.checked = true;
  assistRadio.dispatch('change');
  const ackBox = dialogBody.querySelector('#cap-assist-dangerous-ack')!;
  assert.ok(ackBox, 'Bestaetigungs-Checkbox fuer Testabfragen vorhanden');
  assert.equal(ackBox.checked, false);
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Status';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.equal(assistCalls().length, 1, 'KI laeuft auch ohne Bestaetigungshaken');
  assert.equal((assistCalls()[0]!.body?.context as Record<string, unknown>).dangerousAck, false);

  ackBox.checked = true;
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  assert.equal(assistCalls().length, 2);
  assert.equal((assistCalls()[1]!.body?.context as Record<string, unknown>).dangerousAck, true);
});

test('Testziel-Wechsel leert nur das Testergebnis, nicht die Vorschau- oder Acks', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: HTTP_TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: { ...HTTP_PREVIEW, similar: SIMILAR_PREVIEW.similar, confirmRequired: true } };
    if (call.method === 'POST' && path === '/capabilities/preview/function') {
      return { json: { ok: true, functionName: 'portainer_status', output: 'ok', durationMs: 1 } };
    }
    return null;
  });
  await loadCapabilities();
  openCapabilityCreate('shell-command');
  await settle();
  dialogBody.querySelector('#cap-title')!.value = 'Test';
  await dialogBody.querySelector('#cap-preview-go')!.dispatch('click')[0];
  await settle();
  const previewEl = dialogBody.querySelector('#cap-preview')!;
  const select = previewEl.querySelector('#cap-connection-test-function')!;
  assert.match(previewEl.innerHTML, /<option value="portainer_status" selected>portainer_status<\/option>/, 'erster Eintrag vorausgewaehlt');
  assert.match(previewEl.innerHTML, /<option value="portainer_health">portainer_health<\/option>/);
  const previewHtml = previewEl.innerHTML;
  const resultEl = previewEl.querySelector('#cap-connection-test-result')!;
  resultEl.innerHTML = '<p>altes Ergebnis</p>';
  select.value = 'portainer_health';
  select.dispatch('change');
  assert.equal(resultEl.innerHTML, '', 'Wechsel des Testziels leert altes Ergebnis');
  assert.equal(previewEl.innerHTML, previewHtml, 'Vorschau/Acks bleiben erhalten');
  assert.equal(connectionTestCalls().length, 0, 'Wechsel loest keinen Test aus');
});

// ---- Experten-UI: HTTP-Verbindung inline und Funktionsabwahl ----------------

const EXPERT_CAP = {
  id: 'cap_wetter_berlin',
  title: 'Wetter Berlin',
  template_id: 'wetter',
  template_title: 'Wetter',
  template_installed: true,
  template_version: '1.0.0',
  template_update_available: false,
  enabled: true,
  attention: 0,
  version: '1.0.0',
  rules: TEMPLATE_CONFIG.rules,
  items: [],
};

const EXPERT_CFG = {
  id: 'cap_wetter_berlin',
  kind: 'capability',
  title: 'Wetter Berlin',
  version: '1.0.0',
  enabled: true,
  template_id: 'wetter',
  params: [],
  values: {},
  examples: [],
  guide: '',
  allowPrivate: [],
  rules: TEMPLATE_CONFIG.rules,
  manifestRules: TEMPLATE_CONFIG.rules,
  manifestHash: 'hash-1',
  functions: [
    { name: 'wetter_${cap}', description: '', params: [] },
    { name: 'wetter_${cap}_extra', description: '', params: [] },
  ],
  manifest: {
    id: 'cap_wetter_berlin',
    functions: [
      { name: 'wetter_${cap}', template: 'tpl' },
      { name: 'wetter_${cap}_extra', template: 'tpl2' },
    ],
    httpConnections: [
      {
        name: 'api_${cap}',
        baseUrl: 'https://manifest.example',
        headers: { 'X-API-Key': '(gesetzt)', 'X-Trace': '${trace}' },
      },
    ],
  },
};

const EXPERT_BOOT = {
  functions: [{ id: 1, name: 'wetter_berlin', template: 'live' }],
  actions: [],
  httpConnections: [
    {
      id: 5,
      name: 'api_wetter_berlin',
      base_url: 'https://old.example',
      allow_private: 0,
      timeout_ms: 5000,
      description: 'Alt',
      enabled: 1,
      headers: null,
    },
  ],
  servers: [],
};

async function openExpertDialogFor(
  extra: (call: RecordedCall) => MockResult | null,
  cfg: Record<string, unknown> = EXPERT_CFG,
  boot: Record<string, unknown> = EXPERT_BOOT,
): Promise<void> {
  calls = [];
  handler = baseHandler((call) => {
    const specific = extra(call);
    if (specific) return specific;
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [EXPERT_CAP] } };
    if (call.method === 'GET' && path === '/packages/cap_wetter_berlin/config') return { json: cfg };
    if (call.method === 'GET' && path === '/bootstrap') return { json: boot };
    if (call.method === 'GET' && path === '/indexes') return { json: { indexes: [] } };
    return null;
  });
  await loadCapabilities();
  const tile = grid.querySelector('[data-cap-open="cap_wetter_berlin"]');
  assert.ok(tile, 'Faehigkeitskachel vorhanden');
  await tile.dispatch('click')[0];
  await settle();
  const expertBtn = dialogBody.querySelector('#cap-edit-expert');
  assert.ok(expertBtn, 'Experten-Sicht-Knopf vorhanden');
  await expertBtn.dispatch('click')[0];
  await settle();
}

test('Experten-UI: HTTP-Verbindung inline bearbeiten (Werte, PUT-Payload, Header-Leeren, Timeout, allow_private)', async () => {
  const putCalls: RecordedCall[] = [];
  await openExpertDialogFor((call) => {
    const path = pathOf(call.url);
    if (call.method === 'PUT' && path === '/http-connections/5') {
      putCalls.push(call);
      const body = call.body ?? {};
      return {
        json: {
          connection: {
            id: 5,
            name: 'api_wetter_berlin',
            base_url: body.base_url,
            allow_private: body.allow_private ? 1 : 0,
            timeout_ms: body.timeout_ms,
            description: body.description,
            enabled: 1,
            headers: null,
          },
        },
      };
    }
    return null;
  });

  const wrapper = expertDialogBody.querySelector('[data-http-conn="5"]');
  assert.ok(wrapper, 'Inline-Formular fuer die Verbindung vorhanden');
  assert.match(expertDialogBody.innerHTML, /\(gesetzt\)/, 'maskierter Header sichtbar');
  assert.match(expertDialogBody.innerHTML, /X-API-Key/);
  assert.match(expertDialogBody.innerHTML, /\$\{trace\}/);
  const baseUrl = wrapper.querySelector('[data-http-field="base_url"]')!;
  const allow = wrapper.querySelector('[data-http-field="allow_private"]')!;
  const timeout = wrapper.querySelector('[data-http-field="timeout_ms"]')!;
  const desc = wrapper.querySelector('[data-http-field="description"]')!;
  const headers = wrapper.querySelector('[data-http-field="headers"]')!;
  assert.equal(baseUrl.value, 'https://old.example');
  assert.equal(allow.checked, false);
  assert.equal(timeout.value, '5000');
  assert.equal(desc.value, 'Alt');
  assert.match(expertDialogBody.innerHTML, /Maskierte Werte unverändert lassen/, 'DE-Hilfe zu Headern');
  assert.match(expertDialogBody.innerHTML, /Änderungen wirken direkt auf die Verbindung/, 'DE-Hilfe zur Verbindung');

  baseUrl.value = 'https://new.example';
  allow.checked = true;
  timeout.value = '';
  desc.value = 'Neu';
  headers.value = '{}';
  await wrapper.querySelector('[data-http-save]')!.dispatch('click')[0];
  await settle();

  assert.equal(putCalls.length, 1, 'PUT wird genau einmal gesendet');
  assert.equal(pathOf(putCalls[0]!.url), '/http-connections/5');
  assert.deepEqual(putCalls[0]!.body, {
    name: 'api_wetter_berlin',
    base_url: 'https://new.example',
    allow_private: true,
    timeout_ms: null,
    description: 'Neu',
    headers: {},
    enabled: true,
  });
  assert.match(expertDialogBody.innerHTML, /https:\/\/new\.example/, 'Eintrag nach Speichern aktualisiert');
  assert.equal(
    expertDialogBody.querySelector('[data-http-status="5"]')!.textContent,
    'Verbindung gespeichert.',
  );

  const wrapper2 = expertDialogBody.querySelector('[data-http-conn="5"]')!;
  const timeout2 = wrapper2.querySelector('[data-http-field="timeout_ms"]')!;
  const headers2 = wrapper2.querySelector('[data-http-field="headers"]')!;
  timeout2.value = '2500';
  headers2.value = JSON.stringify({ 'X-API-Key': '(gesetzt)', 'X-Trace': '${trace}' }, null, 2);
  await wrapper2.querySelector('[data-http-save]')!.dispatch('click')[0];
  await settle();
  assert.equal(putCalls.length, 2);
  assert.equal(putCalls[1]!.body?.timeout_ms, 2500);
  assert.equal(putCalls[1]!.body?.headers, null, 'unveraenderte maskierte Header behalten den Bestand');
});

test('Experten-UI: ungueltiges Header-JSON wird clientseitig abgelehnt (DE/EN)', async () => {
  const putCalls: RecordedCall[] = [];
  await openExpertDialogFor((call) => {
    const path = pathOf(call.url);
    if (call.method === 'PUT' && path === '/http-connections/5') {
      putCalls.push(call);
      return { json: { connection: EXPERT_BOOT.httpConnections[0] } };
    }
    return null;
  });
  try {
    setUiLanguage('de');
    const wrapper = expertDialogBody.querySelector('[data-http-conn="5"]')!;
    const headers = wrapper.querySelector('[data-http-field="headers"]')!;
    headers.value = '{kaputt';
    await wrapper.querySelector('[data-http-save]')!.dispatch('click')[0];
    await settle();
    assert.equal(putCalls.length, 0, 'kein PUT bei ungueltigem JSON');
    assert.equal(wrapper.querySelector('[data-http-status]')!.textContent, 'Header sind kein gültiges JSON-Objekt.');

    headers.value = '["liste"]';
    await wrapper.querySelector('[data-http-save]')!.dispatch('click')[0];
    await settle();
    assert.equal(putCalls.length, 0, 'kein PUT bei JSON-Array');
    assert.equal(wrapper.querySelector('[data-http-status]')!.textContent, 'Header sind kein gültiges JSON-Objekt.');

    setUiLanguage('en');
    await dialogBody.querySelector('#cap-edit-expert')!.dispatch('click')[0];
    await settle();
    const wrapperEn = expertDialogBody.querySelector('[data-http-conn="5"]')!;
    const headersEn = wrapperEn.querySelector('[data-http-field="headers"]')!;
    assert.match(expertDialogBody.innerHTML, /Leave masked values unchanged/);
    assert.match(expertDialogBody.innerHTML, /Changes apply directly to the connection/);
    headersEn.value = 'nope';
    await wrapperEn.querySelector('[data-http-save]')!.dispatch('click')[0];
    await settle();
    assert.equal(putCalls.length, 0);
    assert.equal(wrapperEn.querySelector('[data-http-status]')!.textContent, 'Headers are not a valid JSON object.');
  } finally {
    setUiLanguage('de');
  }
});

test('Experten-UI: Funktionsabwahl sendet PATCH mit functions/title/expectedManifestHash und aktualisiert die Ansicht', async () => {
  const patches: RecordedCall[] = [];
  let cfg = structuredClone(EXPERT_CFG);
  await openExpertDialogFor((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/cap_wetter_berlin/config') return { json: cfg };
    if (call.method === 'PATCH' && path === '/capabilities/cap_wetter_berlin') {
      patches.push(call);
      const selected = Array.isArray(call.body?.functions) ? (call.body!.functions as string[]) : [];
      cfg = { ...cfg, functions: cfg.functions.filter((f) => selected.includes(f.name)) };
      return { json: { id: 'cap_wetter_berlin', title: 'Wetter Berlin' } };
    }
    return null;
  });
  const boxes = Array.from(expertDialogBody.querySelectorAll('[data-fn-choice]'));
  assert.equal(boxes.length, 2, 'nur Snapshot-Funktionen als Checkboxen');
  assert.deepEqual(
    boxes.map((b) => b.getAttribute('data-fn-choice')),
    ['wetter_${cap}', 'wetter_${cap}_extra'],
  );
  assert.equal(boxes.every((b) => b.checked === true), true, 'alle vorhandenen Funktionen starten aktiv');
  assert.match(expertDialogBody.innerHTML, /Funktionen dieser Fähigkeit/);

  boxes[0]!.checked = false;
  await expertDialogBody.querySelector('#expert-functions-save')!.dispatch('click')[0];
  await settle();
  assert.equal(patches.length, 1);
  assert.equal(patches[0]!.body?.dangerousAck, undefined, 'ohne Bestaetigung kein dangerousAck');
  assert.deepEqual(patches[0]!.body, {
    functions: ['wetter_${cap}_extra'],
    title: 'Wetter Berlin',
    expectedManifestHash: 'hash-1',
  });
  assert.equal(
    expertDialogBody.querySelector('#expert-functions-status')!.textContent,
    'Funktionsauswahl gespeichert.',
  );
  const boxesAfter = Array.from(expertDialogBody.querySelectorAll('[data-fn-choice]'));
  assert.equal(boxesAfter.length, 1, 'Ansicht nach Speichern aktualisiert');
  assert.equal(boxesAfter[0]!.getAttribute('data-fn-choice'), 'wetter_${cap}_extra');
});

test('Experten-UI: Funktionsabwahl blockiert leere Auswahl und zeigt Fehler nicht als Erfolg', async () => {
  const patches: RecordedCall[] = [];
  let failStatus = 0;
  await openExpertDialogFor((call) => {
    const path = pathOf(call.url);
    if (call.method === 'PATCH' && path === '/capabilities/cap_wetter_berlin') {
      patches.push(call);
      if (failStatus === 409) return { status: 409, json: { error: 'Manifest-Hash weicht ab' } };
      if (failStatus === 400) return { status: 400, json: { error: 'functions ungueltig' } };
      return { json: { id: 'cap_wetter_berlin' } };
    }
    return null;
  });
  for (const box of Array.from(expertDialogBody.querySelectorAll('[data-fn-choice]'))) box.checked = false;
  await expertDialogBody.querySelector('#expert-functions-save')!.dispatch('click')[0];
  await settle();
  assert.equal(patches.length, 0, 'leere Auswahl sendet kein PATCH');
  assert.equal(
    expertDialogBody.querySelector('#expert-functions-status')!.textContent,
    'Bitte mindestens eine Funktion auswählen.',
  );

  for (const box of Array.from(expertDialogBody.querySelectorAll('[data-fn-choice]'))) box.checked = true;
  failStatus = 409;
  await expertDialogBody.querySelector('#expert-functions-save')!.dispatch('click')[0];
  await settle();
  assert.equal(patches.length, 1);
  const status409 = expertDialogBody.querySelector('#expert-functions-status')!.textContent;
  assert.match(status409, /409/);
  assert.equal(status409.includes('gespeichert'), false, 'kein Erfolgstext bei 409');
  assert.equal(expertDialogBody.querySelectorAll('[data-fn-choice]').length, 2, 'Auswahl nicht faelschlich als gespeichert');

  failStatus = 400;
  await expertDialogBody.querySelector('#expert-functions-save')!.dispatch('click')[0];
  await settle();
  assert.equal(patches.length, 2);
  const status400 = expertDialogBody.querySelector('#expert-functions-status')!.textContent;
  assert.match(status400, /400/);
  assert.equal(status400.includes('gespeichert'), false);
});

test('Experten-UI: Funktionsabwahl mit dangerous_ack-Ablehnung sendet nach Bestaetigung erneut mit dangerousAck', async () => {
  const patches: RecordedCall[] = [];
  let first = true;
  await openExpertDialogFor((call) => {
    const path = pathOf(call.url);
    if (call.method === 'PATCH' && path === '/capabilities/cap_wetter_berlin') {
      patches.push(call);
      if (first) {
        first = false;
        return {
          status: 409,
          json: {
            error: 'Gefaehrliche Aktion geaendert: Bestaetigung erforderlich (dangerous_ack)',
            code: 'dangerous_ack',
            dangerous: true,
            dangerousItems: ['Shell-Befehl geaendert'],
            changes: [{ name: 'cmd', from: 'alt', to: 'neu' }],
            urlChanges: [],
            commands: [],
          },
        };
      }
      return { json: { id: 'cap_wetter_berlin' } };
    }
    return null;
  });
  const boxes = Array.from(expertDialogBody.querySelectorAll('[data-fn-choice]'));
  boxes[0]!.checked = false;
  await expertDialogBody.querySelector('#expert-functions-save')!.dispatch('click')[0];
  await settle();
  assert.equal(patches.length, 1);
  assert.equal(patches[0]!.body?.dangerousAck, undefined);
  const danger = expertDialogBody.querySelector('#expert-functions-danger')!;
  const ack = danger.querySelector('#cap-fn-danger-ack');
  assert.ok(ack, 'lokaler Bestaetigungshinweis mit Checkbox');
  assert.match(danger.innerHTML, /cmd/);
  assert.equal(
    expertDialogBody.querySelector('#expert-functions-status')!.textContent,
    'Änderung bestätigen und erneut speichern.',
  );

  ack.checked = true;
  ack.dispatch('change');
  await expertDialogBody.querySelector('#expert-functions-save')!.dispatch('click')[0];
  await settle();
  assert.equal(patches.length, 2);
  assert.equal(patches[1]!.body?.dangerousAck, true);
  assert.deepEqual(patches[1]!.body?.functions, ['wetter_${cap}_extra']);
  assert.equal(
    expertDialogBody.querySelector('#expert-functions-status')!.textContent,
    'Funktionsauswahl gespeichert.',
  );
});

test('Anlegen oeffnet nach Erfolg direkt den Bearbeiten-Dialog der neuen Faehigkeit', async () => {
  calls = [];
  const cfg = { ...EXPERT_CFG, manifest: { description: 'Wetter', summary: 'Kurz' } };
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: PREVIEW_OK };
    if (call.method === 'POST' && path === '/capabilities') {
      return { json: { id: 'cap_wetter_berlin', title: 'Wetter Berlin' } };
    }
    if (call.method === 'GET' && path === '/capabilities') return { json: { capabilities: [EXPERT_CAP] } };
    if (call.method === 'GET' && path === '/packages/cap_wetter_berlin/config') return { json: cfg };
    return null;
  });
  await openCreateForm();
  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  const created = calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.equal(created.length, 1);
  assert.ok(
    calls.some((c) => c.method === 'GET' && pathOf(c.url) === '/packages/cap_wetter_berlin/config'),
    'Bearbeiten-Dialog laedt die neue Faehigkeit',
  );
  assert.ok(dialogBody.querySelector('#cap-edit-expert'), 'Experten-Button im Bearbeiten-Dialog sofort erreichbar');
  assert.equal(dialogTitle.textContent, 'Wetter Berlin');
});

test('Anlegen: Fehler oeffnet keinen Bearbeiten-Dialog', async () => {
  calls = [];
  handler = baseHandler((call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: TEMPLATE_CONFIG };
    if (call.method === 'POST' && path === '/capabilities/preview') return { json: PREVIEW_OK };
    if (call.method === 'POST' && path === '/capabilities') return { status: 400, json: { error: 'Titel ungueltig' } };
    return null;
  });
  await openCreateForm();
  await dialogBody.querySelector('#cap-create-go')!.dispatch('click')[0];
  await settle();
  assert.equal(
    calls.some((c) => c.method === 'GET' && pathOf(c.url).startsWith('/packages/cap_')),
    false,
    'kein Bearbeiten-Dialog',
  );
  assert.equal(dialogBody.querySelector('#cap-create-status')!.textContent, 'Titel ungueltig');
});
