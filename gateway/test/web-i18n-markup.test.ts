// AP5: Markup- und Login-i18n. Prueft, dass alle data-i18n*-Keys in den
// Dictionaries existieren, DE bestandsgleich bleibt, keine sichtbaren
// deutschen Textknoten ohne data-i18n verbleiben, die Login-Sprachlogik
// deterministisch arbeitet und keine HTML-Injektion stattfindet.
import { test } from 'node:test';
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

test('DE-Werte entsprechen exakt dem bisherigen sichtbaren Markup-Text', () => {
  const attrMap: Record<string, string> = {
    'data-i18n': '',
    'data-i18n-placeholder': 'placeholder',
    'data-i18n-title': 'title',
    'data-i18n-aria-label': 'aria-label',
    'data-i18n-help': 'data-help',
  };
  for (const [file, elements] of [
    ['index.html', indexElements],
    ['login.html', loginElements],
  ] as const) {
    for (const el of elements) {
      for (const [attr, sourceAttr] of Object.entries(attrMap)) {
        const key = el.attrs.get(attr);
        if (!key) continue;
        const actual = sourceAttr === '' ? el.inner : (el.attrs.get(sourceAttr) ?? '');
        assert.equal(
          normalize(actual),
          normalize(dictionaries[key]!.de),
          `${file}: ${attr}=${key} weicht vom sichtbaren DE-Text ab`,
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
  assert.match(LOGIN_HTML, /<html lang="de">/);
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
  documentElement = new FakeElement('html', { lang: 'de' });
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
  langDe: FakeElement;
  langEn: FakeElement;
}

function makeLoginDoc(): { doc: FakeDoc; parts: LoginParts } {
  const doc = new FakeDoc();
  const form = doc.add('login-form', new FakeElement('form'));
  const input = doc.add('token', new FakeElement('input', {
    type: 'password',
    placeholder: 'ADMIN_TOKEN eingeben',
    'data-i18n-placeholder': 'markup.login.tokenPlaceholder',
  }));
  const btn = doc.add('login-send', new FakeElement('button', { 'data-i18n': 'markup.login.submit' }));
  btn.textContent = 'Anmelden';
  const err = doc.add('error', new FakeElement('div'));
  const title = doc.add(null, new FakeElement('h1', { 'data-i18n': 'markup.login.title' }));
  const langDe = doc.add(null, new FakeElement('button', {
    'data-lang': 'de',
    'aria-pressed': 'true',
    'data-i18n': 'markup.login.langDe',
  }));
  const langEn = doc.add(null, new FakeElement('button', {
    'data-lang': 'en',
    'aria-pressed': 'false',
    'data-i18n': 'markup.login.langEn',
  }));
  form.addChild(input);
  return { doc, parts: { form, input, btn, err, title, langDe, langEn } };
}

function makeStorage(initial: Record<string, string> = {}, options: { throwOnGet?: boolean; throwOnSet?: boolean } = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem(key: string) {
      if (options.throwOnGet) throw new Error('storage blocked');
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      if (options.throwOnSet) throw new Error('storage blocked');
      data.set(key, value);
    },
  };
}

test('Login-Sprachlogik: Default de, gespeichertes en -> en, ungueltig/Fehler -> de', () => {
  assert.equal(loginMod.readStoredLanguage(makeStorage()), 'de');
  assert.equal(loginMod.readStoredLanguage(makeStorage({ 'smartpilot.ui_language': 'en' })), 'en');
  assert.equal(loginMod.readStoredLanguage(makeStorage({ 'smartpilot.ui_language': 'EN' })), 'de');
  assert.equal(loginMod.readStoredLanguage(makeStorage({ 'smartpilot.ui_language': 'fr' })), 'de');
  assert.equal(loginMod.readStoredLanguage(makeStorage({ 'smartpilot.ui_language': '' })), 'de');
  assert.equal(loginMod.readStoredLanguage(makeStorage({}, { throwOnGet: true })), 'de');
  assert.equal(loginMod.readStoredLanguage(null), 'de');

  const { doc: docDe, parts: partsDe } = makeLoginDoc();
  loginMod.initLogin(docDe, makeStorage(), { fetchImpl: async () => ({ ok: true }), location: { href: 'http://x/admin/login.html' } });
  assert.equal(i18n.getUiLanguage(), 'de');
  assert.equal(docDe.documentElement.lang, 'de');
  assert.equal(partsDe.btn.textContent, 'Anmelden');
  assert.equal(partsDe.input.placeholder, 'ADMIN_TOKEN eingeben');

  const { doc: docEn, parts: partsEn } = makeLoginDoc();
  loginMod.initLogin(docEn, makeStorage({ 'smartpilot.ui_language': 'en' }), { fetchImpl: async () => ({ ok: true }), location: { href: 'http://x/admin/login.html' } });
  assert.equal(i18n.getUiLanguage(), 'en');
  assert.equal(docEn.documentElement.lang, 'en');
  assert.equal(partsEn.btn.textContent, 'Sign in');
  assert.equal(partsEn.input.placeholder, 'Enter ADMIN_TOKEN');
  assert.equal(partsEn.langEn.getAttribute('aria-pressed'), 'true');
  assert.equal(partsEn.langDe.getAttribute('aria-pressed'), 'false');

  const { doc: docBad, parts: partsBad } = makeLoginDoc();
  loginMod.initLogin(docBad, makeStorage({}, { throwOnGet: true }), { fetchImpl: async () => ({ ok: true }), location: { href: 'http://x/admin/login.html' } });
  assert.equal(i18n.getUiLanguage(), 'de');
  assert.equal(partsBad.btn.textContent, 'Anmelden');
});

test('Login-Umschalten uebersetzt sofort, setzt <html lang> und speichert nur den Sprachcode', async () => {
  const storage = makeStorage({ 'smartpilot.ui_language': 'de' });
  const { doc, parts } = makeLoginDoc();
  loginMod.initLogin(doc, storage, { fetchImpl: async () => ({ ok: true }), location: { href: 'http://x/admin/login.html' } });
  await parts.langEn.dispatch('click');
  assert.equal(i18n.getUiLanguage(), 'en');
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(parts.btn.textContent, 'Sign in');
  assert.equal(parts.input.placeholder, 'Enter ADMIN_TOKEN');
  assert.equal(parts.langEn.getAttribute('aria-pressed'), 'true');
  assert.equal(parts.langDe.getAttribute('aria-pressed'), 'false');
  assert.deepEqual([...storage.data.entries()], [['smartpilot.ui_language', 'en']]);

  await parts.langDe.dispatch('click');
  assert.equal(i18n.getUiLanguage(), 'de');
  assert.equal(doc.documentElement.lang, 'de');
  assert.equal(parts.btn.textContent, 'Anmelden');
  assert.deepEqual([...storage.data.entries()], [['smartpilot.ui_language', 'de']]);
});

test('Login-Fehler ist lokalisiert (DE/EN) und Login speichert kein Token', async () => {
  i18n.setUiLanguage('de');
  const storage = makeStorage();
  const { doc, parts } = makeLoginDoc();
  const calls: Array<{ url: unknown; init: unknown }> = [];
  const location = { href: 'http://x/smartpilot/admin/login.html' };
  loginMod.initLogin(doc, storage, {
    fetchImpl: async (url: unknown, init: unknown) => {
      calls.push({ url, init });
      return { ok: false, status: 401 };
    },
    location,
  });
  i18n.setUiLanguage('en');
  i18n.applyI18n(doc);
  parts.input.value = ' super-secret-token ';
  await parts.form.dispatch('submit');
  assert.equal(parts.err.textContent, 'Sign-in failed');
  assert.equal(parts.btn.disabled, false);
  assert.equal(calls.length, 1);
  assert.equal(String(calls[0]!.url), 'http://x/smartpilot/admin/login');
  assert.equal((calls[0]!.init as { method: string }).method, 'POST');
  assert.equal((calls[0]!.init as { body: string }).body, JSON.stringify({ token: 'super-secret-token' }));
  assert.equal(storage.data.has('token'), false);
  assert.equal([...storage.data.values()].some((v) => v.includes('super-secret-token')), false);

  i18n.setUiLanguage('de');
  i18n.applyI18n(doc);
  await parts.form.dispatch('submit');
  assert.equal(parts.err.textContent, 'Anmeldung fehlgeschlagen');

  // Netzwerkfehler: lokalisierter generischer Text, kein rohes Browser-Deutsch.
  const { doc: docNet, parts: partsNet } = makeLoginDoc();
  const locNet = { href: 'http://x/smartpilot/admin/login.html' };
  loginMod.initLogin(docNet, storage, {
    fetchImpl: async () => {
      throw new Error('Failed to fetch');
    },
    location: locNet,
  });
  i18n.setUiLanguage('en');
  i18n.applyI18n(docNet);
  await partsNet.form.dispatch('submit');
  assert.equal(partsNet.err.textContent, 'Error while signing in');
  i18n.setUiLanguage('de');
  i18n.applyI18n(docNet);
  await partsNet.form.dispatch('submit');
  assert.equal(partsNet.err.textContent, 'Fehler beim Anmelden');

  // Erfolgreicher Login: HttpOnly-Cookie-Verhalten unveraendert, kein Token im Speicher.
  const okStorage = makeStorage();
  const { doc: docOk, parts: partsOk } = makeLoginDoc();
  const locOk = { href: 'http://x/smartpilot/admin/login.html' };
  loginMod.initLogin(docOk, okStorage, {
    fetchImpl: async () => ({ ok: true }),
    location: locOk,
  });
  partsOk.input.value = 'super-secret-token';
  await partsOk.form.dispatch('submit');
  assert.equal(locOk.href, 'http://x/smartpilot/admin/');
  assert.equal(okStorage.data.size, 0);
  i18n.setUiLanguage('de');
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
