// Verhaltenstests fuer die Paketverwaltung (web/js/packages.js) mit
// minimalem DOM-Stub: deckt die echten Klickpfade von Registry-Pruefung und
// Dialog-Update ohne Browser ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
  parent: FakeElement | null = null;
  children: FakeElement[] = [];
  classList = {
    toggle: () => {},
    contains: () => false,
    add: () => {},
    remove: () => {},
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
    const tagRe = /<([a-zA-Z][\w-]*)([^>]*)>/g;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = tagRe.exec(html))) {
      const tag = tagMatch[1] ?? 'div';
      const attrText = tagMatch[2] ?? '';
      const attrs: FakeAttrs = {};
      for (const attrMatch of attrText.matchAll(/([a-zA-Z_:][\w:.-]*)(?:="([^"]*)")?/g)) {
        const key = attrMatch[1] ?? '';
        if (!key) continue;
        attrs[key] = attrMatch[2] ?? '';
      }
      const child = new FakeElement(tag, attrs);
      child.parent = this;
      const rest = html.slice(tagRe.lastIndex);
      const nextTag = rest.indexOf('<');
      const text = nextTag >= 0 ? rest.slice(0, nextTag) : rest;
      if (text) child.textContent = text;
      this.children.push(child);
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
    const results: unknown[] = [];
    if (type === 'click' && typeof this.onclick === 'function') results.push(this.onclick());
    for (const fn of this.listeners.get(type) ?? []) results.push(fn({ target: event.target ?? this }));
    return results;
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
    if (name === 'open') this.open = true;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
    if (name === 'open') this.open = false;
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  showModal(): void {
    this.open = true;
  }

  close(): void {
    this.open = false;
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

const refreshBtn = new FakeElement('button', { id: 'pkg-refresh', class: 'btn', type: 'button' });
refreshBtn.textContent = 'Registry prüfen';
const registryStatus = new FakeElement('div', { id: 'pkg-registry-status', class: 'field-help' });
const searchInput = new FakeElement('input', { id: 'pkg-search' });
const updateFilter = new FakeElement('button', { id: 'pkg-only-updates' });
const installedGrid = new FakeElement('div', { id: 'pkg-installed' });
const availableGrid = new FakeElement('div', { id: 'pkg-available' });
const dialog = new FakeElement('dialog', { id: 'pkg-dialog' });
const dialogTitle = new FakeElement('h3', { id: 'pkg-dialog-title' });
const dialogBody = new FakeElement('div', { id: 'pkg-dialog-body' });
const dialogClose = new FakeElement('button', { id: 'pkg-dialog-close' });

const byId = new Map<string, FakeElement>([
  ['pkg-refresh', refreshBtn],
  ['pkg-registry-status', registryStatus],
  ['pkg-search', searchInput],
  ['pkg-only-updates', updateFilter],
  ['pkg-installed', installedGrid],
  ['pkg-available', availableGrid],
  ['pkg-dialog', dialog],
  ['pkg-dialog-title', dialogTitle],
  ['pkg-dialog-body', dialogBody],
  ['pkg-dialog-close', dialogClose],
]);

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    getElementById: (id: string) => byId.get(id) ?? null,
    body: { dataset: { token: '' } },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  },
});

const alerts: string[] = [];
Object.defineProperty(globalThis, 'alert', {
  configurable: true,
  value: (msg: unknown) => { alerts.push(String(msg)); },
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

const { loadMaintenance } = await import('../web/js/packages.js');
const { emptyDiffMessage } = await import('../web/js/packages-view.js');

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
  await new Promise<void>((resolve) => setImmediate(resolve));
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const INSTALLED = [
  { id: 'shell-command', name: 'Shell-Befehl', version: '1.1.3', kind: 'template', summary: 'Shell.', source: 'registry', items: [] },
  { id: 'music-assistant', name: 'Music Assistant', version: '1.0.0', kind: 'driver', summary: 'MA', source: 'registry', items: [] },
  { id: 'searxng', name: 'SearXNG', version: '1.0.0', kind: 'driver', summary: 'SX', source: 'registry', items: [] },
];

const REGISTRY_UPDATES = [
  { id: 'shell-command', name: 'Shell-Befehl', version: '1.1.3', kind: 'template', summary: 'Shell.' },
  { id: 'music-assistant', name: 'Music Assistant', version: '1.0.1', kind: 'driver', summary: 'MA' },
  { id: 'searxng', name: 'SearXNG', version: '1.0.1', kind: 'driver', summary: 'SX' },
];

const REGISTRY_CURRENT = [
  { id: 'shell-command', name: 'Shell-Befehl', version: '1.1.3', kind: 'template', summary: 'Shell.' },
  { id: 'music-assistant', name: 'Music Assistant', version: '1.0.0', kind: 'driver', summary: 'MA' },
  { id: 'searxng', name: 'SearXNG', version: '1.0.0', kind: 'driver', summary: 'SX' },
];

let packagesData: Record<string, unknown> = { installed: INSTALLED, registry: REGISTRY_UPDATES, language: 'de' };

function forceCalls(): RecordedCall[] {
  return calls.filter((c) => c.method === 'GET' && pathOf(c.url) === '/packages?force=1');
}

test('pkg-refresh: Ladezustand, force=1, Ergebnisstatus und kein Doppel-Request', async () => {
  packagesData = { installed: INSTALLED, registry: REGISTRY_UPDATES, language: 'de' };
  calls = [];
  alerts.length = 0;
  const pending = deferred<MockResult>();
  handler = (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages') return { json: packagesData };
    if (call.method === 'GET' && path === '/packages?force=1') return pending.promise;
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
  await loadMaintenance();
  calls = [];

  const firstClick = refreshBtn.dispatch('click')[0] as Promise<void>;
  await settle();
  assert.equal(refreshBtn.disabled, true, 'Button waehrend Request deaktiviert');
  assert.equal(refreshBtn.textContent, 'Prüfe …');
  assert.equal(registryStatus.textContent, 'Registry wird abgefragt …');
  assert.equal(forceCalls().length, 1, 'genau ein force=1-Request');

  refreshBtn.dispatch('click');
  await settle();
  assert.equal(forceCalls().length, 1, 'zweiter Klick startet keinen parallelen Request');

  pending.resolve({ json: packagesData });
  await firstClick;
  assert.equal(refreshBtn.disabled, false);
  assert.equal(refreshBtn.textContent, 'Registry prüfen');
  assert.equal(registryStatus.textContent, 'Registry geprüft: 2 Updates verfügbar.');
  assert.equal(forceCalls().length, 1);
});

test('pkg-refresh: meldet alles aktuell, wenn keine Updates offen sind', async () => {
  packagesData = { installed: INSTALLED, registry: REGISTRY_CURRENT, language: 'de' };
  calls = [];
  handler = (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages') return { json: packagesData };
    if (call.method === 'GET' && path === '/packages?force=1') return { json: packagesData };
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
  await loadMaintenance();
  calls = [];

  const clickResult = refreshBtn.dispatch('click')[0] as Promise<void>;
  await clickResult;
  assert.equal(registryStatus.textContent, 'Registry geprüft: alles aktuell.');
  assert.equal(refreshBtn.disabled, false);
  assert.equal(refreshBtn.textContent, 'Registry prüfen');
});

test('pkg-refresh: Fehler zeigt Meldung und stellt den Button wieder her', async () => {
  packagesData = { installed: INSTALLED, registry: REGISTRY_UPDATES, language: 'de' };
  calls = [];
  handler = (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages') return { json: packagesData };
    if (call.method === 'GET' && path === '/packages?force=1') return { status: 502, json: { error: 'Registry kaputt' } };
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
  await loadMaintenance();
  calls = [];

  const clickResult = refreshBtn.dispatch('click')[0] as Promise<void>;
  await clickResult;
  assert.match(registryStatus.textContent, /^Registry prüfen fehlgeschlagen: 502/);
  assert.equal(refreshBtn.disabled, false);
  assert.equal(refreshBtn.textContent, 'Registry prüfen');
  assert.equal(forceCalls().length, 1);
});

test('Toolbar-Button ist als Registry-Pruefung beschriftet und Statusbereich ist aria-live', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  assert.match(html, /<button id="pkg-refresh"[^>]*>Registry prüfen<\/button>/);
  assert.match(html, /<button id="pkg-refresh"[^>]*title="Registry neu abfragen und Update-Hinweise aktualisieren"/);
  assert.match(html, /<button id="pkg-refresh"[^>]*aria-label="Registry prüfen: Registry neu abfragen und Update-Hinweise aktualisieren"/);
  assert.match(html, /<div id="pkg-registry-status"[^>]*aria-live="polite"/);
});

test('emptyDiffMessage: Versionssprung ohne Diff-Eintraege behauptet nicht Registry-Stand', () => {
  assert.equal(
    emptyDiffMessage({ mode: 'update', installedVersion: '1.0.2', targetVersion: '1.0.3' }),
    'Keine inhaltlichen Änderungen zwischen v1.0.2 und v1.0.3 – nur Version/Metadaten.',
  );
  assert.equal(
    emptyDiffMessage({ mode: 'update', installedVersion: '1.0.3', targetVersion: '1.0.3' }),
    'Keine inhaltlichen Änderungen — bereits auf Registry-Stand.',
  );
  assert.equal(
    emptyDiffMessage({ mode: 'reinstall', installedVersion: '1.0.3', targetVersion: '1.0.3' }),
    'Keine inhaltlichen Änderungen — bereits auf Registry-Stand.',
  );
  assert.equal(
    emptyDiffMessage({ mode: 'update' }),
    'Keine inhaltlichen Änderungen — bereits auf Registry-Stand.',
  );
});

async function openShellUpdateDialog(): Promise<FakeElement> {
  await loadMaintenance();
  await settle();
  const tileBtn = [...installedGrid.querySelectorAll('[data-pkg-open]')].find((b) => b.dataset.pkgOpen === 'shell-command');
  assert.ok(tileBtn, 'Shell-Kachel gerendert');
  const openResult = tileBtn.dispatch('click')[0];
  await openResult;
  await settle();
  const section = dialogBody.querySelector('#pkg-update-section');
  assert.ok(section, 'Update-Abschnitt im Dialog');
  assert.equal(section.innerHTML.includes('bereits auf Registry-Stand'), false, 'Versionssprung nicht als Registry-Stand gemeldet');
  assert.match(section.innerHTML, /Keine inhaltlichen Änderungen zwischen v1\.1\.3 und v1\.1\.4 – nur Version\/Metadaten\./);
  const go = section.querySelector('#pkg-diff-go');
  assert.ok(go, 'Update-Button im Dialog');
  return go;
}

const CONFIG = {
  id: 'shell-command',
  title: 'Shell-Befehl',
  version: '1.1.3',
  source: 'registry',
  params: [],
  values: {},
  dangerous: false,
  dangerousItems: [],
};

const MANIFEST_PREVIEW = {
  manifest: { id: 'shell-command', version: '1.1.4', kind: 'template', name: 'Shell-Befehl', params: [] },
  dangerous: false,
  dangerousItems: [],
  infoItems: [],
};

const UPDATE_DATA = {
  installed: [INSTALLED[0]],
  registry: [{ id: 'shell-command', name: 'Shell-Befehl', version: '1.1.4', kind: 'template', summary: 'Shell.' }],
  language: 'de',
};

function updateHandler(installResponse: (call: RecordedCall) => MockResult | Promise<MockResult>): (call: RecordedCall) => MockResult | Promise<MockResult> {
  return (call) => {
    const path = pathOf(call.url);
    if (call.method === 'GET' && path === '/packages') return { json: UPDATE_DATA };
    if (call.method === 'GET' && path === '/packages/shell-command/config') return { json: CONFIG };
    if (call.method === 'GET' && path === '/packages/manifest/shell-command') return { json: MANIFEST_PREVIEW };
    if (call.method === 'POST' && path === '/packages/shell-command/diff') {
      return { json: { diffs: [], restartRequired: false, npmServers: [], effects: { capabilities: [] } } };
    }
    if (call.method === 'POST' && path === '/packages/shell-command/install') return installResponse(call);
    return { status: 404, json: { error: `unerwartet: ${call.method} ${path}` } };
  };
}

test('pkg-diff-go: Vorlagen-Update sendet expectedVersion ohne Ack, zeigt Busy-Zustand und aktualisiert danach', async () => {
  calls = [];
  alerts.length = 0;
  const pending = deferred<MockResult>();
  handler = updateHandler(() => pending.promise);

  const go = await openShellUpdateDialog();
  assert.equal(dialogBody.querySelector('#pkg-diff-ack'), null, 'Vorlage braucht keine Gefahrenbestaetigung');
  assert.equal(go.disabled, false);

  calls = [];
  const installPromise = go.dispatch('click')[0] as Promise<void>;
  await settle();
  assert.equal(go.disabled, true, 'Button waehrend Update deaktiviert');
  assert.equal(go.textContent, 'Wird aktualisiert …');
  const diffStatus = dialogBody.querySelector('#pkg-update-section')?.querySelector('#pkg-diff-status');
  assert.equal(diffStatus?.textContent, 'Update läuft …');
  const installCalls = () => calls.filter((c) => c.method === 'POST' && pathOf(c.url) === '/packages/shell-command/install');
  assert.equal(installCalls().length, 1);

  go.dispatch('click');
  await settle();
  assert.equal(installCalls().length, 1, 'Doppelklick sendet kein zweites Update');

  pending.resolve({
    json: { report: { updated: ['function:foo'], created: [], removed: [], restored: [], keptLocal: [], keptShared: [], unchanged: [] } },
  });
  await installPromise;
  await settle();
  assert.equal(installCalls().length, 1);
  assert.equal(installCalls()[0]?.body?.expectedVersion, '1.1.3');
  assert.equal(Object.hasOwn(installCalls()[0]?.body ?? {}, 'dangerousAck'), false, 'kein Ack fuer Vorlage');
  assert.equal(alerts.length, 1);
  assert.match(alerts[0] ?? '', /^v1\.1\.4 installiert/);
  assert.equal(dialogBody.innerHTML, '', 'Dialog nach Erfolg geschlossen');
  assert.ok(calls.some((c) => c.method === 'GET' && pathOf(c.url) === '/packages'), 'Liste nach Erfolg neu geladen');
});

test('pkg-diff-go: Fehler zeigt Status und stellt Button samt Beschriftung wieder her', async () => {
  calls = [];
  alerts.length = 0;
  handler = updateHandler(() => ({ status: 409, json: { error: 'Paket ist in Version 1.1.4 installiert' } }));

  const go = await openShellUpdateDialog();
  const label = go.textContent;
  calls = [];
  const installPromise = go.dispatch('click')[0] as Promise<void>;
  await installPromise;
  assert.equal(go.disabled, false);
  assert.equal(go.textContent, label);
  const diffStatus = dialogBody.querySelector('#pkg-update-section')?.querySelector('#pkg-diff-status');
  assert.equal(diffStatus?.textContent, '409: {"error":"Paket ist in Version 1.1.4 installiert"}');
  assert.equal(alerts.length, 0);
  assert.ok(calls.some((c) => c.method === 'POST' && pathOf(c.url) === '/packages/shell-command/install'));
});
