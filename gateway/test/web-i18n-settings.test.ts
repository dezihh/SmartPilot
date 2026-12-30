// Verhaltenstests fuer AP6: Settings-Felder (DE/EN-Getter), UI-Sprachwechsel,
// localStorage-Komfort-Cache und XSS-sichere i18n-Nutzung in der Admin-UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { SETTINGS_MESSAGES } from '../web/js/i18n-dict-settings.js';

type DictEntry = { de: string; en?: string };
type MutableDict = Record<string, DictEntry>;
const settingsDict = SETTINGS_MESSAGES as MutableDict;
const XSS_PAYLOAD = '<img src=x onerror="alert(1)">';
// Testeintrag vor dem Import von i18n.js ergaenzen; danach wieder entfernen,
// damit nur die echte Laufzeit-Sicht den XSS-Fall prueft.
settingsDict['test.settingsXss'] = { de: XSS_PAYLOAD, en: XSS_PAYLOAD };

const { t, setUiLanguage, hasKey, applyI18n } = await import('../web/js/i18n.js');
const {
  normalizeUiLanguage,
  readStoredUiLanguage,
  writeStoredUiLanguage,
  uiLanguageChanged,
  UI_LANGUAGE_STORAGE_KEY,
  esc,
} = await import('../web/js/lib.js');

delete settingsDict['test.settingsXss'];

interface SettingFieldLike {
  key: string;
  label: string;
  help: string;
  section: string;
  type: string;
  options?: string[][];
  aliases?: Record<string, string>;
}

function loadSettingsFields(): SettingFieldLike[] {
  const source = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  const start = source.indexOf('const SETTINGS_FIELDS = [');
  assert.ok(start >= 0, 'SETTINGS_FIELDS fehlt in app.js');
  const end = source.indexOf('\n];', start);
  assert.ok(end > start, 'SETTINGS_FIELDS-Ende fehlt in app.js');
  const block = source.slice(start, end + 3);
  const context = vm.createContext({ t });
  const raw = vm.runInContext(`${block}\n;SETTINGS_FIELDS;`, context) as SettingFieldLike[];
  // Getter bleiben live; Arrays/Objekte in die Host-Realm kopieren, damit
  // deepEqual nicht an realm-fremden Prototypen scheitert.
  return Array.from(raw, (field) => ({
    key: field.key,
    section: field.section,
    type: field.type,
    get label() {
      return field.label;
    },
    get help() {
      return field.help;
    },
    get options() {
      const options = field.options;
      return options ? Array.from(options, (entry) => [String(entry[0]), String(entry[1])]) : undefined;
    },
    get aliases() {
      return field.aliases ? { ...field.aliases } : undefined;
    },
  }));
}

function fieldByKey(fields: SettingFieldLike[], key: string): SettingFieldLike {
  const field = fields.find((f) => f.key === key);
  assert.ok(field, `Feld fehlt: ${key}`);
  return field;
}

function technicalShape(fields: SettingFieldLike[]) {
  return fields.map((field) => ({
    key: field.key,
    section: field.section,
    type: field.type,
    aliases: field.aliases ?? null,
    optionValues: field.options ? field.options.map(([value]) => value) : null,
  }));
}

test('SETTINGS_FIELDS: DE-Default-Labels/Hilfen, Getter wirken nach setUiLanguage', () => {
  setUiLanguage('de');
  const fields = loadSettingsFields();

  const assistantLanguage = fieldByKey(fields, 'assistant_language');
  const uiLanguage = fieldByKey(fields, 'ui_language');
  for (const field of [assistantLanguage, uiLanguage]) {
    assert.equal(field.section, 'basic');
    assert.equal(field.type, 'select');
    assert.deepEqual(field.options, [['de', 'Deutsch'], ['en', 'English']]);
  }
  assert.equal(assistantLanguage.label, 'Antwortsprache');
  assert.equal(uiLanguage.label, 'Sprache der Oberfläche');
  assert.match(assistantLanguage.help, /Engine-Sprechtexte/);
  assert.match(assistantLanguage.help, /Prompts/);
  assert.match(assistantLanguage.help, /Router/);
  assert.match(assistantLanguage.help, /LLM-Check/);
  assert.match(assistantLanguage.help, /Alexa bleibt bis Schritt 4 auf de-DE/);
  assert.match(assistantLanguage.help, /nicht rückwirkend übersetzt/);
  assert.match(uiLanguage.help, /Admin-Oberfläche/);
  assert.match(uiLanguage.help, /KI-Ausfüllhilfe/);
  assert.match(uiLanguage.help, /Paketkanal/);
  assert.match(uiLanguage.help, /lädt die Seite neu/);
  assert.match(uiLanguage.help, /„Defaults wiederherstellen" setzt beide Sprachen auf de/);
  assert.match(uiLanguage.help, /nicht rückwirkend übersetzt/);
  assert.match(uiLanguage.help, /Login-Seite/);
  assert.match(uiLanguage.help, /bei fehlendem oder ungültigem Wert ist der Login englisch/);

  // Bestehende Felder behalten ihre DE-Defaults exakt.
  const fuzzy = fieldByKey(fields, 'fuzzy_global');
  assert.equal(fuzzy.label, 'Ähnlichkeitserkennung');
  assert.deepEqual(fuzzy.options, [['1', 'An'], ['0', 'Aus']]);
  const followup = fieldByKey(fields, 'session_followup');
  assert.equal(followup.label, 'Nachfrage offen halten');
  assert.deepEqual(followup.options, [['yes', 'Ja'], ['no', 'Nein'], ['llm', 'LLM entscheidet']]);
  const debug = fieldByKey(fields, 'debug_logging');
  assert.deepEqual(debug.options, [['0', 'Aus (Betrieb)'], ['1', 'An (Fehlersuche)']]);
  assert.match(fieldByKey(fields, 'session_keywords').help, /Nachfragethema/);
  for (const field of fields) {
    assert.equal(field.label, settingsDict[`settings.field.${field.key}.label`]?.de, `DE-Label ${field.key}`);
    assert.equal(field.help, settingsDict[`settings.field.${field.key}.help`]?.de, `DE-Hilfe ${field.key}`);
  }
  assert.deepEqual(
    fields.filter((f) => f.section === 'basic').map((f) => f.key),
    ['assistant_name', 'assistant_language', 'ui_language', 'display_title', 'fuzzy_global', 'session_followup', 'memory_turns', 'memory_minutes']
  );

  const before = technicalShape(fields);

  setUiLanguage('en');
  assert.equal(assistantLanguage.label, 'Answer language');
  assert.equal(uiLanguage.label, 'Interface language');
  assert.match(assistantLanguage.help, /engine speech texts/);
  assert.match(assistantLanguage.help, /English language instruction/);
  assert.match(assistantLanguage.help, /Alexa remains on de-DE until step 4/);
  assert.match(assistantLanguage.help, /not translated retroactively/);
  assert.match(uiLanguage.help, /admin interface/);
  assert.match(uiLanguage.help, /AI fill-in assistant/);
  assert.match(uiLanguage.help, /reloads the page/);
  assert.match(uiLanguage.help, /“Restore defaults” resets both languages to de/);
  assert.match(uiLanguage.help, /login page/);
  assert.match(uiLanguage.help, /without a valid value the login is in English/);
  assert.deepEqual(assistantLanguage.options, [['de', 'Deutsch'], ['en', 'English']], 'Endonyme bleiben invariant');
  assert.deepEqual(uiLanguage.options, [['de', 'Deutsch'], ['en', 'English']], 'Endonyme bleiben invariant');
  assert.deepEqual(fuzzy.options, [['1', 'On'], ['0', 'Off']]);
  assert.deepEqual(followup.options, [['yes', 'Yes'], ['no', 'No'], ['llm', 'LLM decides']]);
  assert.deepEqual(debug.options, [['0', 'Off (production)'], ['1', 'On (troubleshooting)']]);
  for (const field of fields) {
    assert.equal(field.label, settingsDict[`settings.field.${field.key}.label`]?.en, `EN-Label ${field.key}`);
    assert.equal(field.help, settingsDict[`settings.field.${field.key}.help`]?.en, `EN-Hilfe ${field.key}`);
  }
  assert.deepEqual(technicalShape(fields), before, 'technische Werte/Optionswerte bleiben unveraendert');

  setUiLanguage('de');
});

test('Prompt-Referenzhinweis: seedPrompts bleibt DE-Baseline, EN-Instruktion zur Laufzeit', () => {
  setUiLanguage('de');
  const de = t('prompt.help');
  assert.match(de, /seedPrompts/);
  assert.match(de, /deutsche Referenz-Baseline/);
  assert.match(de, /englische Sprachinstruktion/);
  assert.match(de, /Basis-Prompts können hier bearbeitet werden/);
  assert.equal(de.includes('{assistant_name}'), true, 'Platzhalter bleibt unangetastet');

  setUiLanguage('en');
  const en = t('prompt.help');
  assert.match(en, /seedPrompts/);
  assert.match(en, /German reference baseline/);
  assert.match(en, /English language instruction/);
  assert.match(en, /base prompts can be edited here/);
  assert.equal(en.includes('{assistant_name}'), true, 'Platzhalter bleibt unangetastet');
  setUiLanguage('de');
});

test('Restore-Hinweise DE/EN und alle app.js-i18n-Keys existieren', () => {
  setUiLanguage('de');
  assert.equal(t('settings.restore.confirm'), 'Alle Einstellungen auf die Defaults der Installation zuruecksetzen? (Index-Konfiguration bleibt unangetastet)');
  assert.equal(t('settings.restore.done'), 'Einstellungen auf Defaults zurueckgesetzt.');
  setUiLanguage('en');
  assert.notEqual(t('settings.restore.confirm'), 'Alle Einstellungen auf die Defaults der Installation zuruecksetzen? (Index-Konfiguration bleibt unangetastet)');
  assert.notEqual(t('settings.restore.done'), 'Einstellungen auf Defaults zurueckgesetzt.');
  setUiLanguage('de');

  const files = ['app.js', 'dialog.js', 'state.js', 'lib.js'];
  for (const file of files) {
    const source = readFileSync(join(process.cwd(), 'web', 'js', file), 'utf8');
    const keys = new Set<string>();
    for (const match of source.matchAll(/'((?:settings|app|prompt|common)\.[A-Za-z0-9_.]+)'/g)) {
      if (match[1]) keys.add(match[1]);
    }
    for (const key of keys) {
      assert.equal(hasKey(key), true, `${file}: i18n-Key fehlt ${key}`);
    }
  }
});

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem(key: string): string | null {
      return data.has(key) ? (data.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      data.set(String(key), String(value));
    },
  };
}

test('UI-Sprach-Cache: nur de/en unter festem Key, kein Token, try/catch', () => {
  assert.equal(UI_LANGUAGE_STORAGE_KEY, 'smartpilot.ui_language');
  const storage = makeStorage();
  assert.equal(writeStoredUiLanguage('en', storage), 'en');
  assert.equal(storage.data.get('smartpilot.ui_language'), 'en');
  assert.deepEqual([...storage.data.keys()], ['smartpilot.ui_language']);
  assert.equal(readStoredUiLanguage(storage), 'en');

  for (const [input, expected] of [
    ['de', 'de'],
    ['EN', 'de'],
    ['fr', 'de'],
    [' en', 'de'],
    ['en ', 'de'],
    ['', 'de'],
    [undefined, 'de'],
    [null, 'de'],
    [1, 'de'],
  ] as Array<[unknown, string]>) {
    assert.equal(normalizeUiLanguage(input), expected, `normalizeUiLanguage(${JSON.stringify(input)})`);
    const target = makeStorage();
    assert.equal(writeStoredUiLanguage(input, target), expected, `write(${JSON.stringify(input)})`);
    assert.deepEqual([...target.data.entries()], [['smartpilot.ui_language', expected]]);
  }

  const broken = {
    getItem(): string | null {
      throw new Error('blocked');
    },
    setItem(): void {
      throw new Error('blocked');
    },
  };
  assert.equal(readStoredUiLanguage(broken), 'de');
  assert.equal(writeStoredUiLanguage('en', broken), 'en', 'Schreibfehler bricht nicht');

  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });
  try {
    assert.equal(readStoredUiLanguage(undefined), 'de');
    assert.equal(writeStoredUiLanguage('en', undefined), 'en');
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }

  assert.equal(readStoredUiLanguage({}), 'de');

  const stored = makeStorage({ 'smartpilot.ui_language': 'EN' });
  assert.equal(readStoredUiLanguage(stored), 'de', 'ungueltiger Cache-Wert faellt auf de');
});

test('Settings-Speicherflow: Reload nur bei geaenderter ui_language', () => {
  const cases: Array<[unknown, unknown, boolean]> = [
    [undefined, 'de', false],
    ['de', 'de', false],
    ['de', 'en', true],
    ['en', 'de', true],
    ['en', 'en', false],
    ['fr', 'de', false],
    ['fr', 'en', true],
    ['EN', 'en', true],
    [null, 'de', false],
  ];
  for (const [previous, next, expected] of cases) {
    assert.equal(
      uiLanguageChanged(previous, next),
      expected,
      `uiLanguageChanged(${JSON.stringify(previous)}, ${JSON.stringify(next)})`
    );
  }

  const app = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  const bootStart = app.indexOf('async function loadBootstrap');
  const bootEnd = app.indexOf('function replaceHash', bootStart);
  assert.ok(bootStart >= 0 && bootEnd > bootStart, 'loadBootstrap in app.js gefunden');
  const boot = app.slice(bootStart, bootEnd);
  const apiIndex = boot.indexOf("await api('/bootstrap')");
  const applyIndex = boot.indexOf('applyUiLanguageFromSettings(state.bootstrap.settings)');
  const settingsIndex = boot.indexOf('renderSettings()');
  assert.ok(apiIndex >= 0 && applyIndex > apiIndex, 'Sprache wird nach /bootstrap gesetzt');
  assert.ok(settingsIndex > applyIndex, 'applyI18n laeuft vor dem ersten Formular-Rendern');

  const applyStart = app.indexOf('function applyUiLanguageFromSettings');
  const apply = app.slice(applyStart, app.indexOf('function renderPromptHelp', applyStart));
  assert.match(apply, /setUiLanguage\(normalizeUiLanguage\(settings\?\.ui_language\)\)/);
  assert.match(apply, /writeStoredUiLanguage\(language\)/);
  assert.ok(apply.indexOf('writeStoredUiLanguage') < apply.indexOf('applyI18n(document)'), 'Cache vor Rendern aktualisieren');
  assert.match(apply, /applyI18n\(document\)/);

  const saveStart = app.indexOf('async function saveSettingsSection');
  const saveEnd = app.indexOf('function showLlmCheckError', saveStart);
  assert.ok(saveStart >= 0 && saveEnd > saveStart, 'saveSettingsSection gefunden');
  const save = app.slice(saveStart, saveEnd);
  const apiSave = save.indexOf("await api('/settings'");
  const changed = save.indexOf('if (uiLanguageChanged(previousUi, nextUi))');
  const write = save.indexOf('writeStoredUiLanguage(nextUi)');
  const reload = save.indexOf('reloadPage()');
  assert.ok(apiSave >= 0 && changed > apiSave, 'Sprachwechsel erst nach erfolgreichem Speichern');
  assert.ok(write > changed && reload > write, 'Cache-Update vor dem Reload');
  assert.match(save, /const nextUi = Object\.hasOwn\(settings, 'ui_language'\) \? settings\.ui_language : previousUi;/);

  const restoreStart = app.indexOf("$('settings-restore').onclick");
  const restoreEnd = app.indexOf("$('prompt-restore').onclick", restoreStart);
  const restore = app.slice(restoreStart, restoreEnd);
  assert.match(restore, /uiLanguageChanged\(beforeUi, afterUi\)/);
  assert.match(restore, /writeStoredUiLanguage\(afterUi\)/);
  assert.match(restore, /reloadPage\(\)/);
  assert.match(restore, /t\('settings\.restore\.confirm'\)/);
  assert.match(restore, /t\('settings\.restore\.done'\)/);
});

function makeEl(attrsIn: Record<string, string>) {
  const attrs: Record<string, string> = { ...attrsIn };
  return {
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
    get innerHTML(): never {
      throw new Error('innerHTML darf nicht gelesen werden');
    },
    set innerHTML(_value: string) {
      throw new Error('innerHTML darf nicht gesetzt werden');
    },
  };
}

test('t/applyI18n/XSS: Nutzer- und Serverstrings bleiben escaped bzw. reiner Text', () => {
  setUiLanguage('de');
  const el = makeEl({ 'data-i18n': 'test.settingsXss' });
  const root = {
    documentElement: {
      attrs: {} as Record<string, string>,
      setAttribute(name: string, value: string) {
        this.attrs[name] = String(value);
      },
    },
    querySelectorAll(selector: string) {
      return selector === '[data-i18n]' ? [el] : [];
    },
  };
  applyI18n(root);
  assert.equal(el.textContent, XSS_PAYLOAD, 'applyI18n nutzt textContent, kein HTML-Parsing');
  assert.deepEqual(el.attrs, { 'data-i18n': 'test.settingsXss' });

  const payloadLabel = t('app.action.editTitle', { name: XSS_PAYLOAD });
  const escaped = esc(payloadLabel);
  assert.equal(escaped.includes('<img'), false);
  assert.match(escaped, /&lt;img/);
  assert.match(escaped, /&quot;alert\(1\)&quot;/);

  const app = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  for (const line of app.split('\n')) {
    if (!line.includes('innerHTML')) continue;
    assert.equal(/\bt\(/.test(line), false, `kein t() in innerHTML: ${line.trim()}`);
  }
  setUiLanguage('de');
});
