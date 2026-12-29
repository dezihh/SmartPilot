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
  hidden = false;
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
  return el.className.split(/\s+/).includes('hidden');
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
    dialogBody.querySelectorAll('[data-rule]').map((i) => [i.dataset.rule, i]),
  );
  for (const key of ['write', 'confirm', 'askWhenUnsure', 'shell']) {
    const el = inputs[key];
    assert.ok(el, `${key} Checkbox vorhanden`);
    assert.equal(isHidden(el), false, `${key} sichtbar`);
  }
  for (const key of ['ssml', 'index', 'internet']) {
    const el = inputs[key];
    assert.ok(el, `${key} versteckte Checkbox vorhanden`);
    assert.equal(isHidden(el), true, `${key} ausgeblendet`);
  }
  assert.equal(inputs.confirm!.disabled, false, 'confirm nicht gesperrt');
  assert.equal(inputs.confirm!.checked, true, 'confirm uebernimmt Vorlagen-Vorgabe');
  assert.equal(inputs.ssml!.checked, true, 'versteckte ssml uebernimmt Vorlagenwert');
  assert.equal(inputs.index!.checked, true, 'versteckte index uebernimmt Vorlagenwert');
  assert.equal(inputs.internet!.checked, true, 'versteckte internet uebernimmt Vorlagenwert');
  assert.match(dialogBody.innerHTML, /Derzeit nur Vermerk/, 'confirm-Hinweis sichtbar');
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
    dialogBody.querySelectorAll('[data-rule]').map((i) => [i.dataset.rule, i]),
  );
  for (const key of ['ssml', 'index', 'internet']) {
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

test('Arbeitsweise: nicht erlaubte Modi ausgeblendet, Teilmenge waehlbar, leere Auswahl blockiert', async () => {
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
  const modeInputs = dialogBody.querySelectorAll('[data-rule-mode]');
  assert.equal(modeInputs.length, 2, 'genau zwei erlaubte Arbeitsweisen sichtbar');
  assert.deepEqual(modeInputs.map((i) => i.dataset.ruleMode), ['deterministic', 'hybrid']);
  assert.equal(modeInputs.every((i) => i.checked), true, 'erlaubte Arbeitsweisen starten angehakt');
  assert.equal(modeInputs.every((i) => i.disabled === false), true, 'mehrere erlaubte Arbeitsweisen sind frei waehlbar');
  assert.equal(dialogBody.querySelector('[data-rule-mode="llm"]'), null, 'nicht erlaubtes KI-Feld fehlt');
  assert.doesNotMatch(dialogBody.innerHTML, /KI/, 'kein KI-Text im Dialog');
  assert.doesNotMatch(dialogBody.innerHTML, /erlaubt diese Arbeitsweise nicht/, 'kein Sperrgrund fuer nicht erlaubte Modi');

  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');
  for (const input of modeInputs) input.checked = false;
  await createBtn.dispatch('click')[0];
  await settle();
  assert.equal(
    dialogBody.querySelector('#cap-create-status')?.textContent,
    'Bitte mindestens eine Arbeitsweise wählen.',
    'leere Arbeitsweise nennt den Fehler',
  );
  assert.equal(
    calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities').length,
    0,
    'ohne Arbeitsweise wird nichts angelegt',
  );

  for (const input of modeInputs) input.checked = input.dataset.ruleMode === 'deterministic';
  await createBtn.dispatch('click')[0];
  await settle();
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created, 'Anlegen wird abgeschickt');
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['deterministic'], 'nur gewaehlte Teilmenge gesendet');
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

  const createBtn = dialogBody.querySelector('#cap-create-go');
  assert.ok(createBtn, 'Anlegen-Knopf vorhanden');
  await createBtn.dispatch('click')[0];
  await settle();
  const created = calls.find((c) => c.method === 'POST' && pathOf(c.url) === '/capabilities');
  assert.ok(created, 'Anlegen wird abgeschickt');
  assert.deepEqual((created.body?.rules as Record<string, unknown>).modes, ['llm']);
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
