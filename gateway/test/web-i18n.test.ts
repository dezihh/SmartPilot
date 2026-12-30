// Verhaltenstests fuer das UI-i18n-Fundament (web/js/i18n.js) und die
// Dict-Paarigkeit der sieben Woerterbuchdateien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMON_MESSAGES } from '../web/js/i18n-dict-common.js';

type MutableDict = Record<string, { de: string; en?: string }>;
const common = COMMON_MESSAGES as MutableDict;
// Testeintraege vor dem Import von i18n.js ergaenzen: fehlender EN-Eintrag,
// XSS-Nutzlast, Platzhalter und Pluralformen. Danach wieder entfernen, damit
// die Paarigkeitspruefung nur die echten Dictionaries sieht.
common['test.deOnly'] = { de: 'Nur Deutsch' };
common['test.xss'] = { de: '<img src=x onerror=alert(1)>', en: '<img src=x onerror=alert(1)>' };
common['test.greet'] = { de: 'Hallo {name}, {count} offen', en: 'Hello {name}, {count} open' };
common['test.items.one'] = { de: '{count} Eintrag', en: '{count} item' };
common['test.items.other'] = { de: '{count} Einträge', en: '{count} items' };
common['test.items'] = { de: '{count} Einträge', en: '{count} items' };
common['test.base'] = { de: '{count} Basis', en: '{count} base' };

// Zugriffe auf Browser-Globals beim Import muessen unterbleiben.
let domTouched = false;
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  get() {
    domTouched = true;
    return undefined;
  },
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    domTouched = true;
    return undefined;
  },
});

const { getUiLanguage, setUiLanguage, t, tp, hasKey, uiLocaleTag, applyI18n } = await import(
  '../web/js/i18n.js'
);

for (const key of ['test.deOnly', 'test.xss', 'test.greet', 'test.items.one', 'test.items.other', 'test.items', 'test.base']) {
  delete common[key];
}
Reflect.deleteProperty(globalThis, 'document');
Reflect.deleteProperty(globalThis, 'localStorage');

test('Import beruehrt weder DOM noch localStorage', () => {
  assert.equal(domTouched, false);
  assert.equal(getUiLanguage(), 'de');
});

test('t: Default ist DE, EN nach setUiLanguage', () => {
  setUiLanguage('de');
  assert.equal(t('common.save'), 'Speichern');
  assert.equal(t('common.language.en'), 'Englisch');

  setUiLanguage('en');
  assert.equal(t('common.save'), 'Save');
  assert.equal(t('common.language.en'), 'English');
  assert.equal(t('common.language.de'), 'Deutsch');
  setUiLanguage('de');
});

test('t: fehlender EN-Eintrag faellt auf DE zurueck', () => {
  setUiLanguage('en');
  assert.equal(t('test.deOnly'), 'Nur Deutsch');
  setUiLanguage('de');
});

test('t: unbekannter Key liefert den Key, Nicht-Strings liefern leer', () => {
  setUiLanguage('de');
  assert.equal(t('does.not.exist'), 'does.not.exist');
  assert.equal(t('does.not.exist', { name: 'x' }), 'does.not.exist');
  assert.equal(t(undefined as unknown as string), '');
  assert.equal(t(null as unknown as string), '');
});

test('t: Platzhalter {name}/{count}; fehlende, null- und undefined-Werte bleiben Platzhalter', () => {
  setUiLanguage('de');
  assert.equal(t('test.greet', { name: 'Anna', count: 3 }), 'Hallo Anna, 3 offen');
  assert.equal(t('test.greet', { name: 'Anna', count: 0 }), 'Hallo Anna, 0 offen');
  assert.equal(t('test.greet', { count: 2 }), 'Hallo {name}, 2 offen');
  assert.equal(t('test.greet', { name: 'Anna' }), 'Hallo Anna, {count} offen');
  assert.equal(t('test.greet', { name: undefined, count: undefined }), 'Hallo {name}, {count} offen');
  assert.equal(t('test.greet', { name: null, count: null }), 'Hallo {name}, {count} offen');
  assert.equal(t('test.greet', { name: 'Anna', count: 3 }).includes('undefined'), false);
  setUiLanguage('en');
  assert.equal(t('test.greet', { name: 'Anna', count: 3 }), 'Hello Anna, 3 open');
  setUiLanguage('de');
});

test('tp: Singular/Plural DE/EN, count fliesst in {count}, 0 ist Plural', () => {
  setUiLanguage('de');
  assert.equal(tp('test.items', 1), '1 Eintrag');
  assert.equal(tp('test.items', 2), '2 Einträge');
  assert.equal(tp('test.items', 0), '0 Einträge');
  assert.equal(tp('test.items', 1, { count: 99 }), '1 Eintrag');

  setUiLanguage('en');
  assert.equal(tp('test.items', 1), '1 item');
  assert.equal(tp('test.items', 2), '2 items');
  assert.equal(tp('test.items', 0), '0 items');
  setUiLanguage('de');
});

test('tp: Rueckfall auf baseKey, unbekannter Key bleibt Key', () => {
  setUiLanguage('de');
  assert.equal(tp('test.base', 1), '1 Basis');
  assert.equal(tp('test.base', 2), '2 Basis');
  setUiLanguage('en');
  assert.equal(tp('test.base', 2), '2 base');
  assert.equal(tp('gibt.es.nicht', 2), 'gibt.es.nicht');
  setUiLanguage('de');
});

test('hasKey: Existenz im Woerterbuch, Prototyp-Namen sind sicher', () => {
  assert.equal(hasKey('common.save'), true);
  assert.equal(hasKey('gibt.es.nicht'), false);
  assert.equal(hasKey('__proto__'), false);
  assert.equal(hasKey('constructor'), false);
  assert.equal(hasKey('toString'), false);
  assert.equal(hasKey(undefined as unknown as string), false);
});

test('t/hasKey: __proto__/constructor greifen nicht in die Prototypenkette', () => {
  setUiLanguage('de');
  assert.equal(t('__proto__'), '__proto__');
  assert.equal(t('constructor'), 'constructor');
  assert.equal(t('toString'), 'toString');
  assert.equal(t('hasOwnProperty'), 'hasOwnProperty');
  assert.equal(hasKey('common.save'), true);
});

test('setUiLanguage: nur exakt de/en, sonst de (Entscheidungstabelle)', () => {
  const cases: [unknown, 'de' | 'en'][] = [
    ['de', 'de'],
    ['en', 'en'],
    ['EN', 'de'],
    ['DE', 'de'],
    ['fr', 'de'],
    [' en', 'de'],
    ['en ', 'de'],
    ['', 'de'],
    [undefined, 'de'],
    [null, 'de'],
    [1, 'de'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(setUiLanguage(input), expected, `setUiLanguage(${JSON.stringify(input)})`);
    assert.equal(getUiLanguage(), expected);
  }
  setUiLanguage('de');
});

test('uiLocaleTag: de-DE fuer de, en-GB fuer en', () => {
  setUiLanguage('de');
  assert.equal(uiLocaleTag(), 'de-DE');
  setUiLanguage('en');
  assert.equal(uiLocaleTag(), 'en-GB');
  setUiLanguage('de');
});

function makeEl(attrsIn: Record<string, string>) {
  const attrs: Record<string, string> = { ...attrsIn };
  const el = {
    attrs,
    textContent: 'alt',
    placeholder: 'alt',
    title: 'alt',
    getAttribute(name: string): string | null {
      return Object.hasOwn(attrs, name) ? (attrs[name] ?? null) : null;
    },
    setAttribute(name: string, value: string) {
      attrs[name] = String(value);
    },
  };
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get() {
      return undefined;
    },
    set() {
      throw new Error('innerHTML darf nicht gesetzt werden');
    },
  });
  return el;
}

function makeRoot(groups: Record<string, unknown[]>) {
  const htmlAttrs: Record<string, string> = {};
  const documentElement = {
    attrs: htmlAttrs,
    setAttribute(name: string, value: string) {
      htmlAttrs[name] = String(value);
    },
  };
  return {
    htmlAttrs,
    root: {
      documentElement,
      querySelectorAll(selector: string): unknown[] {
        return groups[selector] ?? [];
      },
    },
  };
}

test('applyI18n: feste Attributzuordnung, unbekannter Key als Text, kein innerHTML', () => {
  setUiLanguage('de');
  const textEl = makeEl({ 'data-i18n': 'common.save' });
  const phEl = makeEl({ 'data-i18n-placeholder': 'test.xss' });
  const titleEl = makeEl({ 'data-i18n-title': 'common.close' });
  const ariaEl = makeEl({ 'data-i18n-aria-label': 'common.details' });
  const helpEl = makeEl({ 'data-i18n-help': 'common.error' });
  const unknownEl = makeEl({ 'data-i18n': 'missing.key' });
  const htmlOnlyEl = makeEl({ 'data-i18n-html': 'common.save' });
  const { root, htmlAttrs } = makeRoot({
    '[data-i18n]': [textEl, unknownEl],
    '[data-i18n-placeholder]': [phEl],
    '[data-i18n-title]': [titleEl],
    '[data-i18n-aria-label]': [ariaEl],
    '[data-i18n-help]': [helpEl],
  });

  applyI18n(root);

  assert.equal(htmlAttrs.lang, 'de');
  assert.equal(textEl.textContent, 'Speichern');
  assert.equal(unknownEl.textContent, 'missing.key');
  assert.deepEqual(textEl.attrs, { 'data-i18n': 'common.save' });
  assert.equal(phEl.placeholder, '<img src=x onerror=alert(1)>');
  assert.equal(titleEl.title, 'Schließen');
  assert.equal(ariaEl.attrs['aria-label'], 'Details');
  assert.equal(helpEl.attrs['data-help'], 'Fehler');
  assert.equal(htmlOnlyEl.textContent, 'alt', 'data-i18n-html wird nicht verarbeitet');
  assert.equal(htmlOnlyEl.attrs['data-i18n-html'], 'common.save');

  setUiLanguage('en');
  applyI18n(root);
  assert.equal(htmlAttrs.lang, 'en');
  assert.equal(textEl.textContent, 'Save');
  assert.equal(titleEl.title, 'Close');
  assert.equal(ariaEl.attrs['aria-label'], 'Details');
  assert.equal(helpEl.attrs['data-help'], 'Error');
  setUiLanguage('de');
});

test('applyI18n: toleriert fehlende/leere Wurzel und Elemente ohne Treffer', () => {
  applyI18n(null);
  applyI18n(undefined);
  applyI18n({ querySelectorAll: () => [] });
  setUiLanguage('de');
});

test('Dictionaries: jeder Eintrag hat nicht-leere de- und en-Texte', async () => {
  const dicts: Array<[string, Record<string, { de: string; en: string }>]> = [
    ['common', (await import('../web/js/i18n-dict-common.js')).COMMON_MESSAGES],
    ['markup', (await import('../web/js/i18n-dict-markup.js')).MARKUP_MESSAGES],
    ['settings', (await import('../web/js/i18n-dict-settings.js')).SETTINGS_MESSAGES],
    ['packages', (await import('../web/js/i18n-dict-packages.js')).PACKAGES_MESSAGES],
    ['capabilities', (await import('../web/js/i18n-dict-capabilities.js')).CAPABILITIES_MESSAGES],
    ['expert', (await import('../web/js/i18n-dict-expert.js')).EXPERT_MESSAGES],
    ['monitor', (await import('../web/js/i18n-dict-monitor.js')).MONITOR_MESSAGES],
  ];
  for (const [name, dict] of dicts) {
    for (const [key, entry] of Object.entries(dict)) {
      assert.equal(typeof entry, 'object', `${name}:${key} ist ein Objekt`);
      assert.ok(entry !== null, `${name}:${key} ist nicht null`);
      assert.equal(typeof entry.de, 'string', `${name}:${key} de ist String`);
      assert.equal(typeof entry.en, 'string', `${name}:${key} en ist String`);
      assert.ok(entry.de.trim().length > 0, `${name}:${key} de ist nicht leer`);
      assert.ok(entry.en.trim().length > 0, `${name}:${key} en ist nicht leer`);
    }
  }
});

test('common-Dictionary enthaelt die gemeinsamen Basisschluessel', () => {
  const required = [
    'common.save',
    'common.cancel',
    'common.close',
    'common.delete',
    'common.back',
    'common.loading',
    'common.error',
    'common.yes',
    'common.no',
    'common.details',
    'common.language.de',
    'common.language.en',
    'common.assistantLanguage',
    'common.uiLanguage',
  ];
  for (const key of required) {
    assert.equal(hasKey(key), true, `Schluessel fehlt: ${key}`);
  }
});
