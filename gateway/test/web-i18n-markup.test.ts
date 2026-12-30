// AP5: Markup- und Login-i18n. Prueft, dass alle data-i18n*-Keys in den
// Dictionaries existieren, DE bestandsgleich bleibt, keine sichtbaren
// deutschen Textknoten ohne data-i18n verbleiben, die Login-Sprachlogik
// deterministisch arbeitet und keine HTML-Injektion stattfindet.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARKUP_MESSAGES } from '../web/js/i18n-dict-markup.js';
import { COMMON_MESSAGES } from '../web/js/i18n-dict-common.js';

type Dict = Record<string, { de: string; en: string }>;
const markup = MARKUP_MESSAGES as Record<string, { de: string; en: string }>;
const common = COMMON_MESSAGES as Record<string, { de: string; en: string }>;
const dictionaries: Dict = { ...common, ...markup };

// Testnutzlast vor dem Import von i18n.js/login.js einspeisen (MESSAGES wird
// beim Modulimport kopiert); danach aus der Quelldatei wieder entfernen.
const XSS_PAYLOAD = '<img src=x onerror="alert(1)">';
markup['test.xss.markup'] = { de: XSS_PAYLOAD, en: XSS_PAYLOAD };

// Beim Import duerfen weder DOM noch localStorage angefasst werden.
let importTouchedDom = false;
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  get() {
    importTouchedDom = true;
    return undefined;
  },
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    importTouchedDom = true;
    return undefined;
  },
});
const i18n = await import('../web/js/i18n.js');
const loginMod = await import('../web/js/login.js');
Reflect.deleteProperty(globalThis, 'document');
Reflect.deleteProperty(globalThis, 'localStorage');
delete markup['test.xss.markup'];

const INDEX_HTML = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
const LOGIN_HTML = readFileSync(join(process.cwd(), 'web', 'login.html'), 'utf8');
const LOGIN_JS = readFileSync(join(process.cwd(), 'web', 'js', 'login.js'), 'utf8');
const LOGIN_CSS = readFileSync(join(process.cwd(), 'web', 'css', 'login.css'), 'utf8');

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const IGNORED_TEXT_TAGS = new Set(['script', 'style', 'code', 'pre']);
// Begruendete Allowlist: Markenname ist sprachneutral und wird von app.js
// aus display_title gesetzt; die bestehende Regex-Annahme im Markup bleibt.
const ALLOWED_TEXTS = new Set(['SmartPilot']);

type Token = { type: 'tag' | 'text'; value: string };

// Einfacher Tokenizer, der Anfuehrungszeichen in Attributen beachtet und
// Kommentare ueberspringt (Attribute enthalten z. B. https://<host>).
function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let buf = '';
  const flush = () => {
    if (buf) {
      tokens.push({ type: 'text', value: buf });
      buf = '';
    }
  };
  while (i < html.length) {
    if (html[i] === '<') {
      if (html.startsWith('<!--', i)) {
        flush();
        const end = html.indexOf('-->', i + 4);
        i = end === -1 ? html.length : end + 3;
        continue;
      }
      const next = html[i + 1] ?? '';
      if (next === '/' || /[A-Za-z!?]/.test(next)) {
        flush();
        let j = i + 1;
        let quote: string | null = null;
        while (j < html.length) {
          const c = html[j]!;
          if (quote) {
            if (c === quote) quote = null;
          } else if (c === '"' || c === "'") {
            quote = c;
          } else if (c === '>') {
            j++;
            break;
          }
          j++;
        }
        tokens.push({ type: 'tag', value: html.slice(i, j) });
        i = j;
        continue;
      }
    }
    buf += html[i];
    i++;
  }
  flush();
  return tokens;
}

function parseAttrs(tagToken: string, tagName: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let body = tagToken.slice(1 + tagName.length);
  body = body.replace(/\/?>$/, '');
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const m of body.matchAll(attrRe)) {
    const key = m[1]!.toLowerCase();
    if (key === '/') continue;
    const raw = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.set(key, decodeEntities(raw));
  }
  return attrs;
}

interface ParsedElement {
  tag: string;
  attrs: Map<string, string>;
  inner: string;
  childTags: string[];
}

function parseElements(html: string): ParsedElement[] {
  const elements: ParsedElement[] = [];
  const stack: Array<{ tag: string; element: ParsedElement }> = [];
  for (const token of tokenize(html)) {
    if (token.type === 'tag') {
      const closeMatch = /^<\s*\/\s*([A-Za-z0-9-]+)/.exec(token.value);
      if (closeMatch) {
        const name = closeMatch[1]!.toLowerCase();
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i]!.tag === name) {
            stack.splice(i);
            break;
          }
        }
        continue;
      }
      const openMatch = /^<\s*([A-Za-z0-9-]+)/.exec(token.value);
      if (!openMatch || token.value.startsWith('<!')) continue;
      const tag = openMatch[1]!.toLowerCase();
      const element: ParsedElement = { tag, attrs: parseAttrs(token.value, openMatch[1]!), inner: '', childTags: [] };
      elements.push(element);
      const parent = stack[stack.length - 1];
      if (parent) parent.element.childTags.push(tag);
      if (!VOID_TAGS.has(tag) && !token.value.endsWith('/>')) stack.push({ tag, element });
      continue;
    }
    const open = stack[stack.length - 1];
    if (!open) continue;
    if (stack.some((entry) => IGNORED_TEXT_TAGS.has(entry.tag))) continue;
    open.element.inner += decodeEntities(token.value);
  }
  return elements;
}

const indexElements = parseElements(INDEX_HTML);
const loginElements = parseElements(LOGIN_HTML);

function i18nKeyAttrs(attrs: Map<string, string>): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (const [name, value] of attrs) {
    if (name.startsWith('data-i18n')) pairs.push([name, value]);
  }
  return pairs;
}

test('Import von i18n.js/login.js beruehrt weder DOM noch localStorage', () => {
  assert.equal(importTouchedDom, false);
});

test('alle data-i18n*-Keys aus index.html und login.html existieren mit de und en', () => {
  let count = 0;
  for (const [file, elements] of [
    ['index.html', indexElements],
    ['login.html', loginElements],
  ] as const) {
    for (const el of elements) {
      for (const [attr, key] of i18nKeyAttrs(el.attrs)) {
        count++;
        const entry = dictionaries[key];
        assert.ok(entry, `${file}: Key '${key}' (${attr}) fehlt im Dictionary`);
        assert.equal(typeof entry.de, 'string', `${key}: de fehlt`);
        assert.equal(typeof entry.en, 'string', `${key}: en fehlt`);
        assert.notEqual(entry.de.trim(), '', `${key}: de ist leer`);
        assert.notEqual(entry.en.trim(), '', `${key}: en ist leer`);
      }
    }
  }
  assert.ok(count >= 150, `zu wenige migrierte i18n-Attribute: ${count}`);
});

test('sichtbare Markup-Texte entsprechen den Dict-Werten (index DE, login EN-Fallback)', () => {
  const attrMap: Record<string, string> = {
    'data-i18n': '',
    'data-i18n-placeholder': 'placeholder',
    'data-i18n-title': 'title',
    'data-i18n-aria-label': 'aria-label',
    'data-i18n-help': 'data-help',
  };
  for (const [file, elements, lang] of [
    ['index.html', indexElements, 'de'],
    ['login.html', loginElements, 'en'],
  ] as const) {
    for (const el of elements) {
      for (const [attr, sourceAttr] of Object.entries(attrMap)) {
        const key = el.attrs.get(attr);
        if (!key) continue;
        const actual = sourceAttr === '' ? el.inner : (el.attrs.get(sourceAttr) ?? '');
        assert.equal(
          normalize(actual),
          normalize(dictionaries[key]![lang]),
          `${file}: ${attr}=${key} weicht vom sichtbaren ${lang.toUpperCase()}-Text ab`,
        );
      }
    }
  }
});

test('keine sichtbaren deutschen Textknoten ohne data-i18n (Skript/Style/Code ausgenommen)', () => {
  const violations: string[] = [];
  for (const [file, html] of [
    ['index.html', INDEX_HTML],
    ['login.html', LOGIN_HTML],
  ] as const) {
    const stack: Array<{ tag: string; hasI18n: boolean }> = [];
    for (const token of tokenize(html)) {
      if (token.type === 'tag') {
        const closeMatch = /^<\s*\/\s*([A-Za-z0-9-]+)/.exec(token.value);
        if (closeMatch) {
          const name = closeMatch[1]!.toLowerCase();
          for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i]!.tag === name) {
              stack.splice(i);
              break;
            }
          }
          continue;
        }
        const openMatch = /^<\s*([A-Za-z0-9-]+)/.exec(token.value);
        if (!openMatch || token.value.startsWith('<!')) continue;
        const tag = openMatch[1]!.toLowerCase();
        if (!VOID_TAGS.has(tag) && !token.value.endsWith('/>')) {
          stack.push({ tag, hasI18n: /\bdata-i18n=/.test(token.value) });
        }
        continue;
      }
      if (stack.some((el) => IGNORED_TEXT_TAGS.has(el.tag))) continue;
      if (stack.some((el) => el.hasI18n)) continue;
      const normalized = normalize(decodeEntities(token.value));
      if (!normalized) continue;
      if (!/[\p{L}\p{N}]/u.test(normalized)) continue;
      if (ALLOWED_TEXTS.has(normalized)) continue;
      violations.push(`${file}: '${normalized}'`);
    }
  }
  assert.deepEqual(violations, [], `nicht migrierte Texte: ${violations.join(' | ')}`);
});

test('Attribute placeholder/title/aria-label/data-help sind migriert', () => {
  const pairs: Array<[string, string]> = [
    ['placeholder', 'data-i18n-placeholder'],
    ['title', 'data-i18n-title'],
    ['aria-label', 'data-i18n-aria-label'],
    ['data-help', 'data-i18n-help'],
  ];
  for (const [file, elements] of [
    ['index.html', indexElements],
    ['login.html', loginElements],
  ] as const) {
    for (const el of elements) {
      for (const [source, target] of pairs) {
        if (!el.attrs.has(source)) continue;
        assert.ok(el.attrs.has(target), `${file}: ${source} ohne ${target}: ${el.attrs.get(source)}`);
      }
    }
  }
});

test('Elemente mit data-i18n enthalten keine Kind-Elemente (textContent wuerde sie entfernen)', () => {
  for (const [file, elements] of [
    ['index.html', indexElements],
    ['login.html', loginElements],
  ] as const) {
    for (const el of elements) {
      if (!el.attrs.has('data-i18n')) continue;
      assert.deepEqual(el.childTags, [], `${file}: data-i18n-Element enthaelt Kind-Tag`);
    }
  }
});

test('wichtige IDs, Klassen und Tab-Selektoren in index.html bleiben erhalten', () => {
  const ids = [
    'brand', 'nav', 'nav-expert-group', 'app-version', 'tab-title', 'token', 'token-save',
    'expert-target-hint', 'tab-settings', 'settings-form-basic', 'settings-save-basic', 'llm-check-card',
    'settings-form-advanced', 'settings-save-advanced', 'settings-restore', 'prompt-help-btn', 'prompt-key',
    'prompt-content', 'prompt-save', 'prompt-restore', 'tab-monitor', 'test-text', 'test-send', 'test-raw',
    'test-trace-toggle', 'test-trace-card', 'tab-actions', 'actions-table', 'action-editor', 'action-mode',
    'action-triggers', 'action-threshold', 'action-system', 'action-function', 'action-tools-picker',
    'action-tool-params', 'action-side-effect', 'action-confirm', 'action-enabled', 'tab-functions',
    'functions-table', 'fn-editor', 'fn-test-args', 'fn-preview', 'tab-indexes', 'indexes-table', 'idx-editor',
    'idx-key', 'idx-probe', 'tab-mcp', 'mcp-table', 'mcp-editor', 'mcp-transport', 'mcp-stdio-hint',
    'mcp-url', 'mcp-token', 'mcp-headers', 'mcp-command', 'mcp-args', 'mcp-env', 'mcp-npm-spec',
    'mcp-inventory-prompt', 'tab-maintenance', 'pkg-search', 'pkg-kind-all', 'pkg-kind-driver',
    'pkg-kind-template', 'pkg-only-updates', 'pkg-refresh', 'pkg-registry-status', 'pkg-installed',
    'pkg-available', 'pkg-dialog', 'pkg-dialog-close', 'pkg-dialog-body', 'pkg-import-manifest',
    'pkg-import-preview', 'backup-download', 'backup-with-tokens', 'backup-file', 'backup-restore',
    'tab-capabilities', 'cap-new', 'cap-search', 'cap-refresh', 'cap-status', 'cap-grid', 'tab-logs',
    'logs-refresh', 'logs-table', 'cap-dialog', 'cap-dialog-close', 'expert-dialog', 'expert-dialog-close',
  ];
  for (const id of ids) {
    assert.ok(INDEX_HTML.includes(`id="${id}"`), `ID fehlt: ${id}`);
  }
  const tabs = [...INDEX_HTML.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, [
    'monitor', 'capabilities', 'settings', 'maintenance',
    'settings-advanced', 'actions', 'functions', 'indexes', 'mcp', 'logs',
  ]);
  assert.match(INDEX_HTML, /<a data-tab="monitor" class="active"/);
  assert.match(INDEX_HTML, /<section id="tab-monitor" class="tab active">/);
  assert.match(INDEX_HTML, /<details id="nav-expert-group" class="nav-expert-details">/);
  assert.match(INDEX_HTML, /<div class="brand" id="brand">/);
  assert.match(INDEX_HTML, /<button id="pkg-refresh"[^>]*data-i18n-aria-label=/);
  assert.match(INDEX_HTML, /<input id="test-raw" type="checkbox">/);
  assert.match(INDEX_HTML, /<script type="module" src="js\/app\.js"><\/script>/);
  assert.match(LOGIN_HTML, /href="css\/login\.css"/);
  assert.match(LOGIN_HTML, /<script type="module" src="js\/login\.js"><\/script>/);
  assert.match(LOGIN_HTML, /<html lang="en">/);
  assert.match(INDEX_HTML, /<html lang="de">/);
});

test('kein data-i18n-html und kein innerHTML in Markup/Login', () => {
  for (const [name, src] of [
    ['index.html', INDEX_HTML],
    ['login.html', LOGIN_HTML],
    ['login.js', LOGIN_JS],
  ] as const) {
    assert.equal(src.includes('data-i18n-html'), false, `${name}: data-i18n-html verboten`);
    assert.equal(src.includes('innerHTML'), false, `${name}: innerHTML verboten`);
  }
});

// --- Fake-DOM fuer Login-Verhalten -----------------------------------------

class FakeElement {
  tagName: string;
  attrs: Map<string, string>;
  textContent = '';
  placeholder = '';
  title = '';
  disabled = false;
  value = '';
  lang = '';
  innerHtmlAssigned = false;
  private listeners = new Map<string, Array<(e?: unknown) => unknown>>();
  private children: FakeElement[] = [];

  constructor(tag: string, attrs: Record<string, string> = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = new Map(Object.entries(attrs));
    this.placeholder = this.attrs.get('placeholder') ?? '';
    this.title = this.attrs.get('title') ?? '';
  }
  set innerHTML(_v: string) {
    this.innerHtmlAssigned = true;
  }
  addChild(el: FakeElement) {
    this.children.push(el);
  }
  getAttribute(name: string): string | null {
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, String(value));
    if (name === 'lang') this.lang = String(value);
    if (name === 'placeholder') this.placeholder = String(value);
    if (name === 'title') this.title = String(value);
  }
  addEventListener(type: string, cb: (e?: unknown) => unknown) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), cb]);
  }
  dispatch(type: string, event: unknown = { preventDefault() {} }) {
    const cbs = this.listeners.get(type) ?? [];
    return Promise.all(cbs.map((cb) => cb(event)));
  }
  descendants(): FakeElement[] {
    const out: FakeElement[] = [];
    for (const c of this.children) out.push(c, ...c.descendants());
    return out;
  }
}

class FakeDoc {
  documentElement = new FakeElement('html', { lang: 'en' });
  elements: FakeElement[] = [];
  byId = new Map<string, FakeElement>();
  add(id: string | null, el: FakeElement): FakeElement {
    this.elements.push(el);
    if (id) this.byId.set(id, el);
    return el;
  }
  getElementById(id: string): FakeElement | null {
    return this.byId.get(id) ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const m = /^\[([^\]]+)\]$/.exec(selector);
    if (!m) return [];
    const attr = m[1]!;
    return this.elements.filter((el) => el.attrs.has(attr));
  }
}

interface LoginParts {
  form: FakeElement;
  input: FakeElement;
  btn: FakeElement;
  err: FakeElement;
  title: FakeElement;
}

function makeLoginDoc(): { doc: FakeDoc; parts: LoginParts } {
  const doc = new FakeDoc();
  const form = doc.add('login-form', new FakeElement('form'));
  const input = doc.add('token', new FakeElement('input', {
    type: 'password',
    placeholder: 'Enter ADMIN_TOKEN',
    'data-i18n-placeholder': 'markup.login.tokenPlaceholder',
  }));
  const btn = doc.add('login-send', new FakeElement('button', { 'data-i18n': 'markup.login.submit' }));
  btn.textContent = 'Sign in';
  const err = doc.add('error', new FakeElement('div'));
  const title = doc.add(null, new FakeElement('h1', { 'data-i18n': 'markup.login.title' }));
  form.addChild(input);
  return { doc, parts: { form, input, btn, err, title } };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test('applyLoginLanguage: nur exakt de ist de, alles andere en (nicht Roh-Fallback de)', () => {
  assert.equal(loginMod.initLogin(null), null);
  const cases: Array<[unknown, 'de' | 'en']> = [
    ['de', 'de'],
    ['en', 'en'],
    ['DE', 'en'],
    ['fr', 'en'],
    ['', 'en'],
    [null, 'en'],
    [undefined, 'en'],
  ];
  for (const [input, expected] of cases) {
    const { doc, parts } = makeLoginDoc();
    i18n.setUiLanguage('de');
    assert.equal(loginMod.applyLoginLanguage(input, { doc }), expected, `applyLoginLanguage(${JSON.stringify(input)})`);
    assert.equal(i18n.getUiLanguage(), expected);
    assert.equal(doc.documentElement.lang, expected);
    assert.equal(parts.btn.textContent, expected === 'de' ? 'Anmelden' : 'Sign in');
    assert.equal(parts.input.placeholder, expected === 'de' ? 'ADMIN_TOKEN eingeben' : 'Enter ADMIN_TOKEN');
  }
});

test('Login-Config: de -> de, en -> en, fehlend/falsch/ungueltig -> en', async () => {
  const location = { href: 'http://x/admin/login.html' };
  const cases: Array<[string, unknown, 'de' | 'en']> = [
    ['de', { ui_language: 'de' }, 'de'],
    ['en', { ui_language: 'en' }, 'en'],
    ['missing', {}, 'en'],
    ['uppercase', { ui_language: 'DE' }, 'en'],
    ['other lang', { ui_language: 'fr' }, 'en'],
    ['empty', { ui_language: '' }, 'en'],
    ['null', { ui_language: null }, 'en'],
    ['number', { ui_language: 1 }, 'en'],
    ['null body', null, 'en'],
  ];
  for (const [name, body, expected] of cases) {
    const { doc, parts } = makeLoginDoc();
    const handle = loginMod.initLogin(doc, {
      fetchImpl: async () => ({ ok: true, json: async () => body }),
      location,
    });
    assert.ok(handle, name);
    assert.equal(await handle.languageReady, expected, name);
    assert.equal(i18n.getUiLanguage(), expected, name);
    assert.equal(doc.documentElement.lang, expected, name);
    assert.equal(parts.btn.textContent, expected === 'de' ? 'Anmelden' : 'Sign in', name);
    assert.equal(parts.input.placeholder, expected === 'de' ? 'ADMIN_TOKEN eingeben' : 'Enter ADMIN_TOKEN', name);
    assert.equal(parts.title.textContent, 'SmartPilot Admin', name);
  }
});

test('Login-Config-Fehler (HTTP 500, Netzwerk, ungueltiges JSON) -> en, Submit funktioniert', async () => {
  const location = { href: 'http://x/admin/login.html' };
  const failures: Array<[string, (url: string) => Promise<unknown>]> = [
    [
      'http 500',
      async (url) => (url.endsWith('/login-config') ? { ok: false, status: 500 } : { ok: false, status: 401 }),
    ],
    [
      'network reject',
      async (url) => {
        if (url.endsWith('/login-config')) throw new Error('Failed to fetch');
        return { ok: false, status: 401 };
      },
    ],
    [
      'invalid json',
      async (url) =>
        url.endsWith('/login-config')
          ? {
              ok: true,
              json: async () => {
                throw new SyntaxError('bad json');
              },
            }
          : { ok: false, status: 401 },
    ],
  ];
  for (const [name, fetchImpl] of failures) {
    i18n.setUiLanguage('de');
    const { doc, parts } = makeLoginDoc();
    const handle = loginMod.initLogin(doc, {
      fetchImpl: (url: unknown) => fetchImpl(String(url)),
      location,
    });
    assert.ok(handle, name);
    assert.equal(await handle.languageReady, 'en', name);
    assert.equal(i18n.getUiLanguage(), 'en', name);
    assert.equal(doc.documentElement.lang, 'en', name);
    assert.equal(parts.btn.textContent, 'Sign in', name);
    parts.input.value = 'secret';
    await parts.form.dispatch('submit');
    assert.equal(parts.err.textContent, 'Sign-in failed', name);
    assert.equal(parts.btn.disabled, false, name);
  }
});

test('Login-Config-Timeout (Mock-Timer) -> en, Submit funktioniert', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    i18n.setUiLanguage('de');
    const { doc, parts } = makeLoginDoc();
    const location = { href: 'http://x/admin/login.html' };
    const calls: string[] = [];
    const handle = loginMod.initLogin(doc, {
      fetchImpl: (url: unknown) => {
        const target = String(url);
        calls.push(target);
        if (target.endsWith('/login-config')) return new Promise(() => {});
        return Promise.resolve({ ok: false, status: 401 });
      },
      location,
      configTimeoutMs: 50,
    });
    assert.ok(handle);
    let settled = false;
    handle.languageReady.then(() => {
      settled = true;
    });
    mock.timers.tick(49);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(settled, false, 'noch nicht aufgeloest vor Ablauf');
    mock.timers.tick(1);
    assert.equal(await handle.languageReady, 'en');
    assert.equal(settled, true);
    assert.equal(doc.documentElement.lang, 'en');
    assert.equal(parts.btn.textContent, 'Sign in');
    assert.equal(calls.length, 1);
    parts.input.value = 'secret';
    await parts.form.dispatch('submit');
    assert.equal(parts.err.textContent, 'Sign-in failed');
    assert.deepEqual(calls, ['http://x/admin/login-config', 'http://x/admin/login']);
  } finally {
    mock.timers.reset();
  }
});

test('Login-Submit wartet nicht auf Config: sofortiger Klick nutzt aktive Sprache', async () => {
  i18n.setUiLanguage('de');
  const pending = deferred<unknown>();
  const { doc, parts } = makeLoginDoc();
  const location = { href: 'http://x/smartpilot/admin/login.html' };
  const calls: string[] = [];
  const handle = loginMod.initLogin(doc, {
    fetchImpl: (url: unknown) => {
      const target = String(url);
      calls.push(target);
      if (target.endsWith('/login-config')) return pending.promise;
      return Promise.resolve({ ok: false, status: 401 });
    },
    location,
  });
  assert.ok(handle);
  // Synchron vor jedem await: DOM, i18n-Zustand und t() sind englisch.
  assert.equal(i18n.getUiLanguage(), 'en');
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(parts.btn.textContent, 'Sign in');
  parts.input.value = 'secret';
  await parts.form.dispatch('submit');
  assert.equal(parts.err.textContent, 'Sign-in failed');
  assert.equal(parts.btn.disabled, false);
  assert.deepEqual(calls, [
    'http://x/smartpilot/admin/login-config',
    'http://x/smartpilot/admin/login',
  ]);
  pending.resolve({ ok: true, json: async () => ({ ui_language: 'de' }) });
  assert.equal(await handle.languageReady, 'de');
  assert.equal(i18n.getUiLanguage(), 'de');
  assert.equal(doc.documentElement.lang, 'de');
  assert.equal(parts.btn.textContent, 'Anmelden');
  assert.equal(parts.input.placeholder, 'ADMIN_TOKEN eingeben');
});

test('Login: Config-URL/POST-URL relativ (BASE_PATH), Erfolg redirected, kein Token gespeichert', async () => {
  const location = { href: 'http://x/smartpilot/admin/login.html' };
  const calls: Array<{ url: string; init: unknown }> = [];
  const { doc, parts } = makeLoginDoc();
  const handle = loginMod.initLogin(doc, {
    fetchImpl: async (url: unknown, init: unknown) => {
      const target = String(url);
      calls.push({ url: target, init });
      if (target.endsWith('/login-config')) {
        return { ok: true, json: async () => ({ ui_language: 'de' }) };
      }
      return { ok: true };
    },
    location,
  });
  assert.ok(handle);
  await handle.languageReady;
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'http://x/smartpilot/admin/login-config');
  const configInit = calls[0]!.init as { cache?: string; signal?: unknown };
  assert.equal(configInit.cache, 'no-store');
  assert.ok(configInit.signal, 'AbortController-Signal gesetzt');

  parts.input.value = ' super-secret-token ';
  await parts.form.dispatch('submit');
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.url, 'http://x/smartpilot/admin/login');
  const loginInit = calls[1]!.init as { method: string; headers?: Record<string, string>; body: string };
  assert.equal(loginInit.method, 'POST');
  assert.equal(loginInit.headers?.['Content-Type'], 'application/json');
  assert.equal(loginInit.body, JSON.stringify({ token: 'super-secret-token' }));
  assert.equal(location.href, 'http://x/smartpilot/admin/');
});

test('Login-Fehler ist lokalisiert (DE/EN)', async () => {
  const location = { href: 'http://x/smartpilot/admin/login.html' };
  const init = async (language: 'de' | 'en', loginResult: () => Promise<unknown>) => {
    const { doc, parts } = makeLoginDoc();
    const handle = loginMod.initLogin(doc, {
      fetchImpl: (url: unknown) => {
        if (String(url).endsWith('/login-config')) {
          return Promise.resolve({ ok: true, json: async () => ({ ui_language: language }) });
        }
        return loginResult();
      },
      location,
    });
    assert.ok(handle);
    assert.equal(await handle.languageReady, language);
    return parts;
  };

  for (const [language, failed, error] of [
    ['de', 'Anmeldung fehlgeschlagen', 'Fehler beim Anmelden'],
    ['en', 'Sign-in failed', 'Error while signing in'],
  ] as const) {
    const parts401 = await init(language, async () => ({ ok: false, status: 401 }));
    parts401.input.value = 'super-secret-token';
    await parts401.form.dispatch('submit');
    assert.equal(parts401.err.textContent, failed, `${language} 401`);
    assert.equal(parts401.btn.disabled, false, `${language} 401`);

    const partsNet = await init(language, async () => {
      throw new Error('Failed to fetch');
    });
    await partsNet.form.dispatch('submit');
    assert.equal(partsNet.err.textContent, error, `${language} network`);
    assert.equal(partsNet.btn.disabled, false, `${language} network`);
  }
});

test('Login beruehrt localStorage nicht (0 Zugriffe, kein Token)', async () => {
  let accesses = 0;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      accesses++;
      return {
        getItem() {
          accesses++;
          return null;
        },
        setItem() {
          accesses++;
        },
      };
    },
  });
  try {
    const location = { href: 'http://x/smartpilot/admin/login.html' };
    const { doc, parts } = makeLoginDoc();
    const handle = loginMod.initLogin(doc, {
      fetchImpl: async (url: unknown) =>
        String(url).endsWith('/login-config')
          ? { ok: true, json: async () => ({ ui_language: 'de' }) }
          : { ok: true },
      location,
    });
    assert.ok(handle);
    await handle.languageReady;
    parts.input.value = 'super-secret-token';
    await parts.form.dispatch('submit');
    assert.equal(accesses, 0);
    assert.equal(location.href, 'http://x/smartpilot/admin/');
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('Login-Dateien: kein Sprachumschalter, keine localStorage-Nutzung', () => {
  for (const [name, source] of [
    ['login.html', LOGIN_HTML],
    ['login.js', LOGIN_JS],
    ['login.css', LOGIN_CSS],
  ] as const) {
    assert.equal(source.includes('localStorage'), false, `${name}: localStorage verboten`);
  }
  assert.equal(/data-lang\b/.test(LOGIN_HTML), false, 'login.html: data-lang verboten');
  assert.equal(LOGIN_HTML.includes('lang-switch'), false, 'login.html: lang-switch verboten');
  assert.equal(LOGIN_HTML.includes('aria-pressed'), false, 'login.html: aria-pressed verboten');
  assert.equal(LOGIN_HTML.includes('languageSwitchAria'), false, 'login.html: Switch-Key verboten');
  assert.equal(LOGIN_JS.includes('data-lang'), false, 'login.js: data-lang verboten');
  assert.equal(LOGIN_JS.includes('lang-switch'), false, 'login.js: lang-switch verboten');
  assert.equal(LOGIN_CSS.includes('lang-switch'), false, 'login.css: lang-switch verboten');
  assert.equal(LOGIN_CSS.includes('aria-pressed'), false, 'login.css: aria-pressed verboten');
  assert.equal(LOGIN_JS.includes('readStoredLanguage'), false);
  assert.equal(LOGIN_JS.includes('storeLanguage'), false);
  assert.equal(LOGIN_JS.includes('UI_LANGUAGE_STORAGE_KEY'), false);
});

test('login.html: genau 7 Login-Keys, EN-Fallbackwerte exakt aus dem Dict', () => {
  const keys = Object.keys(markup)
    .filter((key) => key.startsWith('markup.login.'))
    .sort();
  assert.deepEqual(keys, [
    'markup.login.accessTokenLabel',
    'markup.login.error',
    'markup.login.failed',
    'markup.login.pageTitle',
    'markup.login.submit',
    'markup.login.title',
    'markup.login.tokenPlaceholder',
  ]);
  assert.equal(LOGIN_HTML.includes('Access token'), true);
  assert.equal(LOGIN_HTML.includes('Enter ADMIN_TOKEN'), true);
  assert.equal(LOGIN_HTML.includes('Sign in'), true);
});

test('XSS: uebersetzte Werte landen per textContent, nicht per innerHTML', () => {
  const { doc, parts } = makeLoginDoc();
  const evil = doc.add(null, new FakeElement('div', { 'data-i18n': 'test.xss.markup' }));
  i18n.setUiLanguage('en');
  i18n.applyI18n(doc);
  assert.equal(evil.textContent, XSS_PAYLOAD);
  assert.equal(evil.innerHtmlAssigned, false);
  assert.equal(evil.textContent.startsWith('<img'), true);
  parts.title.textContent = '<b>t</b>';
  i18n.applyI18n(doc);
  assert.equal(parts.title.textContent, 'SmartPilot Admin');
  i18n.setUiLanguage('de');
});
