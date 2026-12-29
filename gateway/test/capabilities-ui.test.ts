// Verhaltenstests fuer die Faehigkeiten-Seite (web/js/capabilities.js) mit
// minimalem DOM-Stub: deckt den echten Klick-/Render-Pfad ohne Browser ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';

type Listener = (event?: { target?: FakeElement }) => unknown;

interface FakeAttrs {
  [key: string]: string;
}

function camel(name: string): string {
  return name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
}

function attrMatches(el: FakeElement, selector: string): boolean {
  if (selector.startsWith('#')) return el.id === selector.slice(1);
  const m = selector.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
  if (!m) return false;
  const key = m[1] ?? '';
  if (!(key in el.attrs)) return false;
  return m[2] === undefined || el.attrs[key] === m[2];
}

class FakeElement {
  tagName: string;
  attrs: FakeAttrs;
  dataset: Record<string, string> = {};
  id = '';
  value = '';
  checked = false;
  disabled = false;
  textContent = '';
  className = '';
  open = false;
  onclick: (() => unknown) | null = null;
  children: FakeElement[] = [];
  classList = {
    toggle: () => {},
    contains: () => false,
  };
  private listeners = new Map<string, Listener[]>();
  private html = '';

  constructor(tag = 'div', attrs: FakeAttrs = {}) {
    this.tagName = tag.toLowerCase();
    this.attrs = { ...attrs };
    this.id = attrs.id ?? '';
    if (attrs.class) this.className = attrs.class;
    for (const [key, val] of Object.entries(attrs)) {
      if (key.startsWith('data-')) this.dataset[camel(key.slice(5))] = val;
    }
    if ('checked' in attrs) this.checked = true;
    if ('value' in attrs) this.value = attrs.value ?? '';
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(html: string) {
    this.html = html;
    this.children = [];
    for (const tagMatch of html.matchAll(/<([a-zA-Z][\w-]*)([^>]*)>/g)) {
      const tag = tagMatch[1] ?? 'div';
      const attrText = tagMatch[2] ?? '';
      const attrs: FakeAttrs = {};
      for (const attrMatch of attrText.matchAll(/([a-zA-Z_:][\w:.-]*)(?:="([^"]*)")?/g)) {
        const key = attrMatch[1] ?? '';
        if (!key) continue;
        attrs[key] = attrMatch[2] ?? '';
      }
      this.children.push(new FakeElement(tag, attrs));
    }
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

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    for (const child of this.children) {
      if (attrMatches(child, selector)) out.push(child);
      out.push(...child.querySelectorAll(selector));
    }
    return out;
  }
}

const dialog = new FakeElement('dialog', { id: 'cap-dialog' });
const dialogTitle = new FakeElement('h3', { id: 'cap-dialog-title' });
const dialogBody = new FakeElement('div', { id: 'cap-dialog-body' });
const byId = new Map<string, FakeElement>([
  ['cap-dialog', dialog],
  ['cap-dialog-title', dialogTitle],
  ['cap-dialog-body', dialogBody],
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
let handler: (call: RecordedCall) => MockResult = () => ({ json: {} });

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
    const result = handler(call);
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
