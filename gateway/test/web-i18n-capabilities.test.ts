// Verhaltenstests fuer die i18n-Umstellung der Faehigkeiten-UI (AP8):
// EN-Renderpfad, zentrale Assist-Feldlabels, Escaping und statischer
// Literal-Check der eigenen Datei.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CAPABILITIES_MESSAGES } from '../web/js/i18n-dict-capabilities.js';

type Listener = (event?: { target?: FakeElement }) => unknown;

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
const status = new FakeElement('div', { id: 'cap-status' });
const byId = new Map<string, FakeElement>([
  ['cap-dialog', dialog],
  ['cap-dialog-title', dialogTitle],
  ['cap-dialog-body', dialogBody],
  ['cap-grid', grid],
  ['cap-status', status],
]);

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    getElementById: (id: string) => byId.get(id) ?? null,
    body: { dataset: { token: '' } },
    querySelector: () => null,
  },
});

const alerts: string[] = [];
const confirms: string[] = [];
let confirmResult = true;
Object.defineProperty(globalThis, 'alert', {
  configurable: true,
  value: (message: unknown) => { alerts.push(String(message)); },
});
Object.defineProperty(globalThis, 'confirm', {
  configurable: true,
  value: (message: unknown) => {
    confirms.push(String(message));
    return confirmResult;
  },
});

interface RecordedCall {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}

let calls: RecordedCall[] = [];

function pathOf(url: string): string {
  const idx = url.indexOf('/api');
  return idx >= 0 ? url.slice(idx + 4) : url;
}

function mockResponse(data: unknown, statusCode = 200): Response {
  return {
    ok: statusCode < 400,
    status: statusCode,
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
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/capabilities') {
      return mockResponse({
        capabilities: [
          {
            id: 'cap_xss',
            title: 'Cap "<img src=x>"',
            template_id: 'shell-command',
            template_title: '<b>Tpl</b>',
            enabled: true,
            rules: { followUp: 'inherit' },
            items: [],
          },
        ],
      });
    }
    if (call.method === 'GET' && path.startsWith('/packages?kind=template')) {
      return mockResponse({
        installed: [
          {
            id: 'shell-command',
            kind: 'template',
            title: 'Shell <Befehl> "X"',
            version: '1.0.0',
            summary: 'Summary',
          },
        ],
      });
    }
    if (
      call.method === 'GET' &&
      (path === '/packages/shell-command/config' || path === '/packages/cap_xss/config')
    ) {
      return mockResponse(TEMPLATE_CONFIG);
    }
    if (call.method === 'POST' && path === '/capabilities/assist') {
      return mockResponse({
        suggestion: {
          title: 'Title "X" <b>',
          description: 'Desc',
          command: 'echo <b>"x"</b>',
          triggers: 'trigger',
          custom_x: 'value <tag>',
        },
        explanation: 'Explain',
        warnings: [],
      });
    }
    return mockResponse({ error: `unexpected ${call.method} ${path}` }, 404);
  },
});

const TEMPLATE_CONFIG = {
  id: 'shell-command',
  title: 'Shell <Befehl> "X"',
  version: '1.0.0',
  enabled: true,
  params: [
    { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
    { key: 'command', label: 'Shell-Befehl', type: 'command', scope: 'capability' },
  ],
  functions: [],
  examples: [
    {
      id: 'ex1',
      label: 'Uptime',
      title: 'Uptime',
      description: 'Uptime text',
      params: { description: 'Uptime text', command: 'cat /proc/uptime' },
      functions: [],
    },
  ],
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
  assist: {
    status: 'passed',
    fields: [
      { key: 'title', label: 'Titel' },
      { key: 'description', label: 'Beschreibung' },
      { key: 'command', label: 'Shell-Befehl' },
      { key: 'triggers', label: 'Auslöser' },
      { key: 'custom_x', label: 'Server <b>"X"</b>' },
    ],
  },
};

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

const { loadCapabilities, openCapabilityCreate, assistFieldLabel } = await import(
  '../web/js/capabilities.js'
);
const { setUiLanguage, hasKey } = await import('../web/js/i18n.js');

afterEach(() => {
  setUiLanguage('de');
  confirmResult = true;
  calls = [];
  alerts.length = 0;
  confirms.length = 0;
});

test('assistFieldLabel: alle bekannten Keys DE/EN, unbekannter Key -> Serverlabel, leerer Fallback', () => {
  const expected: Array<[string, string, string]> = [
    ['title', 'Titel', 'Title'],
    ['description', 'Beschreibung', 'Description'],
    ['command', 'Shell-Befehl', 'Shell command'],
    ['triggers', 'Auslöser', 'Triggers'],
    ['latitude', 'Breitengrad (Standort)', 'Latitude (location)'],
    ['longitude', 'Längengrad (Standort)', 'Longitude (location)'],
    ['timezone', 'Zeitzone', 'Time zone'],
    ['attribution', 'Quellenangabe', 'Attribution'],
  ];
  for (const [key, de, en] of expected) {
    assert.equal(hasKey(`assist.field.${key}`), true, `assist.field.${key} fehlt`);
    setUiLanguage('de');
    assert.equal(assistFieldLabel(key, 'Server'), de, `${key} DE`);
    setUiLanguage('en');
    assert.equal(assistFieldLabel(key, 'Server'), en, `${key} EN`);
  }
  setUiLanguage('de');
  assert.equal(assistFieldLabel('unknown_key', 'Server Label'), 'Server Label');
  assert.equal(assistFieldLabel('unknown_key', '  Server Label  '), 'Server Label');
  assert.equal(assistFieldLabel('unknown_key', ''), 'unknown_key');
  assert.equal(assistFieldLabel('unknown_key'), 'unknown_key');
  assert.equal(assistFieldLabel('', ''), '');
});

test('Titel-Platzhalter: alle Vorlagen-Keys DE/EN vorhanden, vollstaendig und nicht neutral', () => {
  const dict = CAPABILITIES_MESSAGES as Record<string, { de?: unknown; en?: unknown }>;
  const neutral = dict['capabilities.title.placeholder'];
  assert.equal(typeof neutral?.de, 'string');
  assert.equal(typeof neutral?.en, 'string');
  const expected: Array<[string, string, string]> = [
    ['shell', 'z. B. Speicherplatz prüfen', 'e.g. Check disk space'],
    ['weather', 'z. B. Wetter Berlin', 'e.g. Weather Berlin'],
    ['http', 'z. B. Öffentliche IP', 'e.g. Public IP'],
    ['metrics', 'z. B. Server-Status', 'e.g. Server status'],
    ['todo', 'z. B. Einkaufsliste', 'e.g. Shopping list'],
    ['home', 'z. B. Hausstatus', 'e.g. Home status'],
    ['llm', 'z. B. Allgemeine Frage', 'e.g. General question'],
    ['portainer', 'z. B. Container-Status', 'e.g. Container status'],
    ['electricity', 'z. B. Strompreis heute', 'e.g. Electricity price today'],
  ];
  for (const [suffix, de, en] of expected) {
    const key = `capabilities.title.placeholder.${suffix}`;
    assert.equal(hasKey(key), true, `${key} fehlt`);
    const entry = dict[key];
    assert.equal(entry?.de, de, `${key} DE`);
    assert.equal(entry?.en, en, `${key} EN`);
    assert.notEqual(entry?.de, neutral?.de, `${key} DE nicht neutral`);
    assert.notEqual(entry?.en, neutral?.en, `${key} EN nicht neutral`);
  }
});

test('EN: Renderpfad nach Modulimport (keine eingefrorene Sprache), Assist-Labels, Escaping', async () => {
  // Modul ist bereits mit DE importiert; der Wechsel muss live wirken.
  setUiLanguage('de');
  assert.equal(assistFieldLabel('title'), 'Titel');
  setUiLanguage('en');
  assert.equal(assistFieldLabel('title'), 'Title');

  calls = [];
  await loadCapabilities();
  const tileHtml = grid.innerHTML;
  assert.match(tileHtml, /Template: &lt;b&gt;Tpl&lt;\/b&gt;/);
  assert.match(tileHtml, /Cap &quot;&lt;img src=x&gt;&quot;/);
  assert.equal(tileHtml.includes('<img src=x>'), false, 'Faehigkeitsname bleibt escaped');
  assert.equal(tileHtml.includes('<b>Tpl</b>'), false, 'Vorlagentitel bleibt escaped');

  openCapabilityCreate('shell-command');
  await settle();
  assert.match(dialogTitle.textContent, /^New capability from “Shell <Befehl> "X"”$/);
  const formHtml = dialogBody.innerHTML;
  assert.match(formHtml, /Fill from template/);
  assert.match(formHtml, /Template example/);
  assert.match(formHtml, /Suggest with AI/);
  assert.match(formHtml, /Write it yourself/);
  assert.match(formHtml, /e.g. Check disk space/);
  assert.match(formHtml, /e.g. Show free disk space on \//);
  assert.equal(formHtml.includes('e.g. Weather Berlin'), false, 'kein Wetter-Platzhalter in der Shell-Vorlage');
  assert.match(formHtml, /Fill in the fields within the template manually \(fields are empty except URL and API key\) and check them with “Preview”\./);
  assert.equal(formHtml.includes('description and command'), false, 'selfHint ohne Befehl');
  assert.match(formHtml, /Template questions/);
  assert.match(formHtml, /Create capability/);

  // Dirty + Beispielwechsel: EN-Confirm und EN-Beispielhinweis.
  const titleInput = dialogBody.querySelector('#cap-title')!;
  const select = dialogBody.querySelector('#cap-example')!;
  titleInput.value = 'Eigen';
  dialogBody.dispatch('input', { target: titleInput });
  select.value = 'ex1';
  confirmResult = false;
  select.dispatch('change');
  assert.deepEqual(confirms, ['Apply example? Inputs except URL, API key and LAN checkbox will be replaced.']);
  assert.equal(select.value, '', 'Abbruch stellt die Vorauswahl wieder her');
  confirmResult = true;
  select.value = 'ex1';
  select.dispatch('change');
  const desc = dialogBody.querySelector('#cap-example-desc')!;
  assert.equal(desc.textContent, 'Uptime text · Example – check before creating');

  // KI-Karte: bekannte Labels aus dem Woerterbuch, unbekannter Key mit
  // Serverlabel-Fallback, alle Werte/Serverlabels escaped.
  const wish = dialogBody.querySelector('#cap-assist-wish')!;
  wish.value = 'Wunsch';
  await dialogBody.querySelector('#cap-assist-go')!.dispatch('click')[0];
  await settle();
  const resultEl = dialogBody.querySelector('#cap-assist-result')!;
  const card = resultEl.innerHTML;
  assert.match(card, /<strong>Title:<\/strong>/);
  assert.match(card, /<strong>Shell command:<\/strong>/);
  assert.match(card, /<strong>Triggers:<\/strong>/);
  assert.match(card, /<strong>Server &lt;b&gt;&quot;X&quot;&lt;\/b&gt;:<\/strong>/);
  assert.match(card, /value &lt;tag&gt;/);
  assert.match(card, /echo &lt;b&gt;&quot;x&quot;&lt;\/b&gt;/);
  assert.equal(card.includes('<b>'), false, 'Serverlabel nicht roh im HTML');
  assert.equal(card.includes('<tag>'), false, 'Vorschlagswert nicht roh im HTML');

  resultEl.querySelector('#cap-assist-apply')!.dispatch('click');
  assert.equal(dialogBody.querySelector('#cap-assist-status')!.textContent, 'Suggestion applied.');
  assert.equal(dialogBody.querySelector('#cap-title')!.value, 'Title "X" <b>');

  // Bearbeiten-Dialog: Status-/Vorlagenlabel EN, Aktionen EN.
  calls = [];
  await (grid.querySelector('[data-cap-open="cap_xss"]')!.dispatch('click')[0] as Promise<void>);
  await settle();
  const editHtml = dialogBody.innerHTML;
  assert.match(editHtml, /<span class="pkg-state">Active<\/span>/);
  assert.match(editHtml, /Template: &lt;b&gt;Tpl&lt;\/b&gt;/);
  assert.match(editHtml, /Expert view/);
  assert.match(editHtml, /Disable/);
  assert.match(editHtml, /Remove/);
  assert.match(editHtml, /Current:/);
  assert.match(editHtml, /Save/);
  assert.match(editHtml, /Expert view/);
  assert.equal(editHtml.includes('<b>Tpl</b>'), false, 'Vorlagentitel im Dialog escaped');
});

test('statisch: capabilities.js enthaelt keine hartkodierten deutschen UI-Literale', () => {
  const source = readFileSync(join(process.cwd(), 'web', 'js', 'capabilities.js'), 'utf8');
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  // Erlaubt bleiben technische Tokens/IDs (z. B. dangerous_ack, CSS-Klassen).
  const allowlist = ['dangerous_ack'];
  let checked = withoutComments;
  for (const allowed of allowlist) checked = checked.split(allowed).join('');
  const german = /[äöüÄÖÜß]|\b(Fähigkeit|Faehigkeit|Vorlage|Vorlagen|Nachfrage|Arbeitsweise|Regeln|Vorschau|Titel|Hinweis|Bitte|Wird|Speichern|Entfernen|Deaktivieren|Aktivieren|Beispiel|Auslöser|Kommando|Bestätigung|ähnlich|gesperrt|angelegt|gespeichert|entfernt|Laden|Wähle|Fülle|Aktiv|Deaktiviert|Erledigt|Aktuell|Experten)\b/;
  const lines = checked.split('\n');
  const offenders = lines.filter((line) => german.test(line));
  assert.deepEqual(offenders, [], 'deutsche UI-Literale ausserhalb des Woerterbuchs');
  assert.equal(source.includes('data-i18n-html'), false, 'kein data-i18n-html');
  assert.equal(/\$\{\s*t\(/.test(source), false, 'kein rohes t() in HTML-Templates');
});
