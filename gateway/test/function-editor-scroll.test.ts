// AP7: Bearbeiten einer Funktion in der Funktionen-Liste muss den Editor
// sichtbar in den Blick ruecken und fokussieren. Deckt den Aufruf im
// Funktion-Bearbeiten-Pfad statisch und den echten Klickpfad mit DOM-Stub ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
const CSS = readFileSync(join(process.cwd(), 'web', 'css', 'style.css'), 'utf8');

function sliceBetween(source: string, startNeedle: string, endNeedle: string): string {
  const start = source.indexOf(startNeedle);
  assert.ok(start >= 0, `${startNeedle} fehlt`);
  const end = source.indexOf(endNeedle, start);
  assert.ok(end > start, `${endNeedle} fehlt nach ${startNeedle}`);
  return source.slice(start, end);
}

test('Funktion-Bearbeiten-Pfad nutzt den vorhandenen Reveal-Helfer nach dem Sichtbarmachen', () => {
  const openFn = sliceBetween(APP, 'function openFunctionEditor(id, opts = {})', 'function functionPayload()');
  assert.match(openFn, /revealExpertEditor\('fn-editor'\)/, 'Editor wird gescrollt und fokussiert');
  assert.match(openFn, /if \(opts\.reveal !== false\)/, 'Experten-Sprung kann doppelten Reveal vermeiden');

  const showIdx = openFn.indexOf("$('fn-editor').classList.remove('hidden')");
  const lastFieldIdx = openFn.indexOf("$('fn-enabled').checked =");
  const revealIdx = openFn.indexOf("revealExpertEditor('fn-editor')");
  assert.ok(showIdx >= 0, 'Panel wird sichtbar gemacht');
  assert.ok(lastFieldIdx > showIdx, 'Felder werden befuellt');
  assert.ok(revealIdx > lastFieldIdx, 'Reveal laeuft nach Sichtbarmachen und letztem Feld-Update');
  assert.match(openFn, /if \(opts\.reveal !== false\) revealExpertEditor\('fn-editor'\);\s*\}\s*$/, 'Reveal ist letzter Schritt');
  assert.doesNotMatch(openFn, /setTimeout\(/, 'kein setTimeout-Fixsleep');

  const list = sliceBetween(APP, 'function renderFunctions()', 'let currentFunctionParameters');
  assert.match(list, /editBtn\.onclick = \(\) => openFunctionEditor\(f\.id\)/, 'Bearbeiten-Button oeffnet den Editor');
  assert.match(APP, /\$\('fn-new'\)\.onclick = \(\) => openFunctionEditor\(null\)/, 'Neu-Button oeffnet den Editor');
});

test('Experten-Sprung bleibt einmalig: Reveal nach Hash-Update, kein Doppelaufruf', () => {
  const expert = sliceBetween(APP, 'async function openExpertTarget', 'async function applyInitialHash');
  assert.match(expert, /openFunctionEditor\(Number\(ref\), \{ reveal: false \}\)/, 'Expertenpfad uebernimmt den Reveal selbst');
  const openFnIdx = expert.indexOf("openFunctionEditor(Number(ref), { reveal: false })");
  const revealIdx = expert.indexOf('revealExpertEditor(editorId)');
  assert.ok(openFnIdx >= 0 && revealIdx > openFnIdx, 'ein Reveal nach dem Oeffnen');
  assert.equal(expert.split('revealExpertEditor(editorId)').length - 1, 1, 'genau ein Reveal im Expertenpfad');
});

test('Reveal-Helfer: scrollIntoView, Fokus ohne Nachscrollen und Reduced-Motion', () => {
  const reveal = sliceBetween(APP, 'function revealExpertEditor(', '// Sprung aus der Experten-Sicht');
  assert.match(reveal, /scrollIntoView\(\{ block: 'start' \}\)/);
  assert.match(reveal, /focus\(\{ preventScroll: true \}\)/);
  assert.match(reveal, /classList\.add\('expert-target-highlight'\)/);
  assert.match(reveal, /setTimeout\(/, 'Hervorhebung wird entfernt');
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)/);
});

interface Listener {
  (event?: unknown): unknown;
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
  attrs: Record<string, string>;
  dataset: Record<string, string> = {};
  id = '';
  value = '';
  checked = false;
  disabled = false;
  textContent = '';
  className = '';
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  scrollCalls: unknown[] = [];
  focusCalls: unknown[] = [];
  onclick: (() => unknown) | null = null;
  onchange: (() => unknown) | null = null;
  oninput: (() => unknown) | null = null;
  classList: FakeClassList;
  private html = '';

  constructor(tag = 'div', attrs: Record<string, string> = {}) {
    this.tagName = tag.toLowerCase();
    this.attrs = { ...attrs };
    this.id = attrs.id ?? '';
    if (attrs.class) this.className = attrs.class;
    this.classList = new FakeClassList(this);
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(html: string) {
    this.html = html;
    this.children = [];
  }

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  addEventListener(_type: string, _fn: Listener): void {
    // Fuer den Stub nicht noetig; nur Aufrufe duerfen nicht scheitern.
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }

  closest(_selector: string): FakeElement | null {
    return null;
  }

  querySelectorAll(_selector: string): FakeElement[] {
    return [];
  }

  querySelector(selector: string): FakeElement | null {
    const parts = selector.split(',').map((s) => s.trim());
    for (const child of this.children) {
      if (parts.some((part) => matches(child, part))) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  scrollIntoView(opts?: unknown): void {
    this.scrollCalls.push(opts);
  }

  focus(opts?: unknown): void {
    this.focusCalls.push(opts);
  }
}

function matches(el: FakeElement, selector: string): boolean {
  if (selector === 'input:not([type="hidden"])') {
    return el.tagName === 'input' && el.attrs.type !== 'hidden';
  }
  return el.tagName === selector.toLowerCase();
}

function findButtons(root: FakeElement): FakeElement[] {
  const out: FakeElement[] = [];
  for (const child of root.children) {
    if (child.tagName === 'button' && typeof child.onclick === 'function') out.push(child);
    out.push(...findButtons(child));
  }
  return out;
}

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

test('Bearbeiten-Klick in der Funktionen-Liste scrollt und fokussiert #fn-editor (DOM-Stub)', async () => {
  const byId = new Map<string, FakeElement>();
  const getEl = (id: string): FakeElement => {
    let el = byId.get(id);
    if (!el) {
      el = new FakeElement('div', { id });
      byId.set(id, el);
    }
    return el;
  };
  for (const tableId of ['functions-table', 'actions-table', 'indexes-table', 'mcp-table']) {
    getEl(tableId).append(new FakeElement('tbody'));
  }
  const fnEditor = getEl('fn-editor');
  fnEditor.className = 'card hidden';
  const fnName = getEl('fn-name');
  fnName.tagName = 'input';
  fnEditor.append(fnName);
  getEl('fn-id').tagName = 'input';
  getEl('fn-id').attrs.type = 'hidden';

  const body = new FakeElement('body');
  body.dataset.token = '';
  const documentElement = new FakeElement('html');
  const listeners: Listener[] = [];
  const fakeDocument = {
    title: '',
    body,
    documentElement,
    visibilityState: 'visible',
    getElementById: (id: string) => byId.get(id) ?? getEl(id),
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => {
      const node = new FakeElement('#text');
      node.textContent = text;
      return node;
    },
    querySelector: () => null,
    querySelectorAll: () => [] as FakeElement[],
    addEventListener: (type: string, fn: Listener) => {
      if (type === 'click') listeners.push(fn);
    },
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: () => {},
      location: { hash: '', pathname: '/', search: '' },
      history: { replaceState: () => {} },
      innerWidth: 1024,
      innerHeight: 768,
    },
  });
  Object.defineProperty(globalThis, 'alert', { configurable: true, value: () => {} });
  Object.defineProperty(globalThis, 'confirm', { configurable: true, value: () => true });

  const bootstrap = {
    version: '0.17.2',
    settings: { ui_language: 'de' },
    functions: [
      { id: 7, name: 'wetter', description: 'Wetter abfragen', enabled: true, template: 'ok', side_effect: 'read' },
    ],
    actions: [],
    servers: [],
    prompts: [],
    settingSet: {},
  };
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/bootstrap')) {
        return { ok: true, status: 200, json: async () => bootstrap, text: async () => JSON.stringify(bootstrap) };
      }
      // Uebrige Bootstrap-Nebenladungen (Tools/Indexe/LLM-Check) offenhalten.
      return new Promise(() => {});
    },
  });

  // @ts-expect-error app.js ist ein untypisiertes Browser-Modul ohne d.ts
  await import('../web/js/app.js');
  await settle();

  const buttons = findButtons(getEl('functions-table')).filter((b) => b.textContent.length > 0);
  assert.equal(buttons.length, 1, 'ein Bearbeiten-Button in der Funktionszeile');
  const editBtn = buttons[0]!;
  assert.equal(editBtn.textContent, 'Bearbeiten');

  const timers: Array<() => void> = [];
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  Object.defineProperty(globalThis, 'setTimeout', {
    configurable: true,
    writable: true,
    value: (fn: () => void) => {
      timers.push(fn);
      return 1;
    },
  });
  Object.defineProperty(globalThis, 'clearTimeout', { configurable: true, writable: true, value: () => {} });
  try {
    editBtn.onclick?.();
  } finally {
    Object.defineProperty(globalThis, 'setTimeout', { configurable: true, writable: true, value: realSetTimeout });
    Object.defineProperty(globalThis, 'clearTimeout', { configurable: true, writable: true, value: realClearTimeout });
  }

  assert.equal(fnEditor.classList.contains('hidden'), false, 'Editor ist sichtbar');
  assert.equal(getEl('fn-name').value, 'wetter', 'Bearbeiten laedt die gewaehlte Funktion');
  assert.deepEqual(fnEditor.scrollCalls, [{ block: 'start' }], 'Panel wird in den Blick gescrollt');
  assert.deepEqual(fnName.focusCalls, [{ preventScroll: true }], 'erstes Feld wird ohne Nachscrollen fokussiert');
  assert.equal(fnEditor.classList.contains('expert-target-highlight'), true, 'Ziel wird hervorgehoben');
  assert.equal(timers.length, 1, 'genau ein Highlight-Timer');
  timers[0]?.();
  assert.equal(fnEditor.classList.contains('expert-target-highlight'), false, 'Hervorhebung endet');
});
