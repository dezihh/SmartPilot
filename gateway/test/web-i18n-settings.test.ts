// Verhaltenstests fuer AP6: Settings-Felder (DE/EN-Getter), UI-Sprachwechsel,
// localStorage-Komfort-Cache und XSS-sichere i18n-Nutzung in der Admin-UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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
  api,
  resolveUiLanguageSave,
  createLatestLoader,
} = await import('../web/js/lib.js');
const { state } = (await import(
  pathToFileURL(join(process.cwd(), 'web', 'js', 'state.js')).href
)) as { state: { bootstrap: { version?: string; settings: Record<string, string> } } };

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
  assert.equal(assistantLanguage.help, 'Sprache der Antworten des Assistenten.');
  for (const artifact of ['Engine-Sprechtexte', 'Prompts', 'Router', 'LLM-Check', 'Alexa', 'Schritt 4', 'nicht rückwirkend übersetzt']) {
    assert.equal(assistantLanguage.help.includes(artifact), false, `DE-Artefakt '${artifact}' in assistant_language.help`);
  }
  assert.equal(uiLanguage.help, 'Sprache der Oberfläche und der Login-Seite.');
  for (const artifact of ['KI-Ausfüllhilfe', 'lädt die Seite neu', 'Paketkanal', 'Defaults wiederherstellen', 'nicht rückwirkend übersetzt', 'englisch']) {
    assert.equal(uiLanguage.help.includes(artifact), false, `DE-Artefakt '${artifact}' in ui_language.help`);
  }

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
  const enAssistantHelp = String(assistantLanguage.help);
  const enUiHelp = String(uiLanguage.help);
  assert.equal(enAssistantHelp, "Language of the assistant's answers.");
  for (const artifact of ['engine speech texts', 'prompts', 'English language instruction', 'router', 'LLM check', 'Alexa', 'step 4', 'retroactively']) {
    assert.equal(enAssistantHelp.includes(artifact), false, `EN artefact '${artifact}' in assistant_language.help`);
  }
  assert.equal(enUiHelp, 'Language of the interface and the login page.');
  for (const artifact of ['admin interface', 'AI fill-in assistant', 'reloads the page', 'Restore defaults', 'package channel', 'package registry', 'retroactively', 'login is in English']) {
    assert.equal(enUiHelp.includes(artifact), false, `EN artefact '${artifact}' in ui_language.help`);
  }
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

test('SETTINGS_FIELDS: registry_language ist DE/EN-Select mit Kernaussagen in der Hilfe', () => {
  setUiLanguage('de');
  const field = fieldByKey(loadSettingsFields(), 'registry_language');
  assert.equal(field.section, 'advanced');
  assert.equal(field.type, 'select');
  assert.deepEqual(field.options, [['de', 'Deutsch'], ['en', 'English']]);
  assert.equal(field.label, 'Paket-Registry-Sprache');
  const deHelp = field.help;
  assert.ok(deHelp.trim().length > 0, 'DE-Hilfe nicht leer');
  assert.match(deHelp, /Paket-Registry/);
  assert.match(deHelp, /Sprachkanal/);
  assert.match(deHelp, /nicht automatisch/);
  assert.match(deHelp, /neu installieren/);

  setUiLanguage('en');
  assert.equal(field.label, 'Package registry language');
  const enHelp = field.help;
  assert.ok(enHelp.trim().length > 0, 'EN-Hilfe nicht leer');
  assert.notEqual(enHelp, deHelp);
  assert.match(enHelp, /package registry/i);
  assert.match(enHelp, /language channel/i);
  assert.match(enHelp, /do not change automatically/i);
  assert.match(enHelp, /reinstall/i);
  assert.deepEqual(field.options, [['de', 'Deutsch'], ['en', 'English']], 'Endonyme bleiben invariant');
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
  const bootStart = app.indexOf('const runBootstrapLoad = createLatestLoader({');
  const bootEnd = app.indexOf('async function loadBootstrap', bootStart);
  assert.ok(bootStart >= 0 && bootEnd > bootStart, 'Bootstrap-Loader in app.js gefunden');
  const boot = app.slice(bootStart, bootEnd);
  const apiIndex = boot.indexOf("load: () => api('/bootstrap')");
  const stateIndex = boot.indexOf('state.bootstrap = bootstrap;');
  const applyIndex = boot.indexOf('applyUiLanguageFromSettings(state.bootstrap.settings)');
  const settingsIndex = boot.indexOf('renderSettings()');
  assert.ok(apiIndex >= 0 && stateIndex > apiIndex, 'State wird aus /bootstrap gesetzt');
  assert.ok(applyIndex > stateIndex, 'Sprache wird nach /bootstrap gesetzt');
  assert.ok(settingsIndex > applyIndex, 'applyI18n laeuft vor dem ersten Formular-Rendern');
  const bootFnEnd = app.indexOf('function replaceHash', bootEnd);
  assert.ok(bootFnEnd > bootEnd, 'loadBootstrap-Funktion gefunden');
  assert.match(app.slice(bootEnd, bootFnEnd), /await runBootstrapLoad\(\)/);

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
  const apiSave = save.indexOf("const res = await api('/settings'");
  const resolved = save.indexOf('resolveUiLanguageSave(previousUi, nextUi, res)');
  const changed = save.indexOf('if (savedUi.changed)');
  const write = save.indexOf('writeStoredUiLanguage(savedUi.language)');
  const reload = save.indexOf('reloadPage()');
  assert.ok(apiSave >= 0 && resolved > apiSave, 'Sprachwechsel erst nach serverbestaetigter Antwort');
  assert.ok(changed > resolved, 'Vergleich mit der Serverantwort');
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

function jsonApiResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

async function withStubbedApiFetch(
  handler: (url: string, init?: RequestInit) => Promise<unknown> | unknown,
  fn: (calls: Array<{ url: string; init?: RequestInit }>) => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { body: { dataset: {} } },
  });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url);
    calls.push({ url: target, init });
    return handler(target, init);
  }) as unknown as typeof fetch;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
}

test('Header- und Admin-Token-Markup: EN/DE fuer Logout, Token-Block und Token speichern', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  const header = /<header>([\s\S]*?)<\/header>/.exec(html)?.[1] ?? '';
  const tagFor = (markup: string, id: string): string => {
    const match = new RegExp(`<[^>]*\\bid="${id}"[^>]*>`).exec(markup);
    assert.ok(match, `Element #${id} im Markup`);
    return match[0];
  };
  const attrsFor = (tag: string): Record<string, string> => {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/([a-z0-9-]+)="([^"]*)"/g)) attrs[m[1]!] = m[2]!;
    return attrs;
  };
  const tokenCard = /<div class="card" id="settings-token-card">([\s\S]*?)<\/div>\s*<\/div>/.exec(html)?.[0] ?? '';
  assert.ok(tokenCard, 'Admin-Token-Block in den Basiseinstellungen');
  const tokenTitleEl = makeEl({
    'data-i18n': /<(?:h2)[^>]*data-i18n="([^"]*)"[^>]*>/.exec(tokenCard)?.[1] ?? '',
  });
  const logoutEl = makeEl(attrsFor(tagFor(header, 'logout')));
  const tokenEl = makeEl(attrsFor(tagFor(tokenCard, 'token')));
  const saveEl = makeEl(attrsFor(tagFor(tokenCard, 'token-save')));
  const root = {
    documentElement: { setAttribute() {} },
    querySelectorAll(selector: string) {
      if (selector === '[data-i18n]') return [logoutEl, tokenTitleEl, saveEl].filter((el) => el.getAttribute('data-i18n'));
      if (selector === '[data-i18n-placeholder]') {
        return [tokenEl].filter((el) => el.getAttribute('data-i18n-placeholder'));
      }
      return [];
    },
  };

  setUiLanguage('en');
  applyI18n(root);
  assert.equal(logoutEl.textContent, 'Sign out');
  assert.equal(tokenTitleEl.textContent, 'Admin token');
  assert.equal(saveEl.textContent, 'Save token');
  assert.equal(tokenEl.placeholder, 'Admin token');

  setUiLanguage('de');
  applyI18n(root);
  assert.equal(logoutEl.textContent, 'Abmelden');
  assert.equal(tokenTitleEl.textContent, 'Admin-Token');
  assert.equal(saveEl.textContent, 'Token speichern');
  assert.equal(tokenEl.placeholder, 'Admin-Token');
});

test('Settings-Save: PUT-Response ui_language bestimmt Cache und Reload, DE-Antwort laesst kein EN stehen', async () => {
  const cases: Array<{
    previous: 'de' | 'en';
    requested: 'de' | 'en';
    server?: 'de' | 'en';
    expected: 'de' | 'en';
    changed: boolean;
  }> = [
    { previous: 'de', requested: 'en', server: 'en', expected: 'en', changed: true },
    { previous: 'en', requested: 'de', server: 'de', expected: 'de', changed: true },
    { previous: 'de', requested: 'en', server: 'de', expected: 'de', changed: false },
    { previous: 'en', requested: 'de', server: 'en', expected: 'en', changed: false },
    { previous: 'de', requested: 'en', expected: 'en', changed: true },
  ];
  for (const c of cases) {
    const responseBody = c.server === undefined ? { settings: {} } : { settings: { ui_language: c.server } };
    await withStubbedApiFetch(async () => jsonApiResponse(responseBody), async (calls) => {
      const storage = makeStorage({ [UI_LANGUAGE_STORAGE_KEY]: c.previous });
      const res = await api('/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings: { ui_language: c.requested } }),
      });
      const saved = resolveUiLanguageSave(c.previous, c.requested, res);
      assert.equal(saved.language, c.expected, `${c.previous}->${c.requested}/${c.server ?? 'missing'}`);
      assert.equal(saved.changed, c.changed, `${c.previous}->${c.requested}/${c.server ?? 'missing'}`);
      if (saved.changed) writeStoredUiLanguage(saved.language, storage);
      assert.equal(storage.data.get(UI_LANGUAGE_STORAGE_KEY), c.expected);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]!.init?.method, 'PUT');
      assert.equal(calls[0]!.init?.cache, 'no-store', 'api() liest Settings-Antworten nicht aus dem Cache');
    });
  }
});

test('Bootstrap-Race: aeltere Antwort ueberschreibt Sprache und State nicht', async () => {
  setUiLanguage('de');
  const storage = makeStorage({ [UI_LANGUAGE_STORAGE_KEY]: 'de' });
  const resolvers: Array<(body: unknown) => void> = [];
  const handler = () =>
    new Promise((resolve) => {
      resolvers.push((body) => resolve(jsonApiResponse(body)));
    });
  await withStubbedApiFetch(handler, async () => {
    const applied: string[] = [];
    const errors: unknown[] = [];
    interface BootstrapLike {
      version: string;
      settings: { ui_language: string };
    }
    const run = createLatestLoader<BootstrapLike>({
      load: async () => (await api('/bootstrap')) as BootstrapLike,
      apply: (bootstrap: BootstrapLike) => {
        applied.push(bootstrap.version);
        state.bootstrap = bootstrap;
        const language = setUiLanguage(normalizeUiLanguage(bootstrap.settings.ui_language));
        writeStoredUiLanguage(language, storage);
      },
      onError: (e: unknown) => errors.push(e),
    });

    // Newer request resolves first: the slower older response must be ignored.
    const first = run();
    const second = run();
    assert.equal(resolvers.length, 2);
    resolvers[1]!({ version: 'new', settings: { ui_language: 'en' } });
    await second;
    assert.deepEqual(applied, ['new']);
    assert.equal(state.bootstrap.version, 'new');
    assert.equal(state.bootstrap.settings.ui_language, 'en');
    assert.equal(storage.data.get(UI_LANGUAGE_STORAGE_KEY), 'en');

    resolvers[0]!({ version: 'old', settings: { ui_language: 'de' } });
    await first;
    assert.deepEqual(applied, ['new'], 'alte Antwort darf nicht angewandt werden');
    assert.equal(state.bootstrap.version, 'new');
    assert.equal(state.bootstrap.settings.ui_language, 'en');
    assert.equal(storage.data.get(UI_LANGUAGE_STORAGE_KEY), 'en');

    // Older response resolves before the newer one is done: still ignored.
    resolvers.length = 0;
    const third = run();
    const fourth = run();
    assert.equal(resolvers.length, 2);
    resolvers[0]!({ version: 'stale-first', settings: { ui_language: 'de' } });
    await third;
    assert.deepEqual(applied, ['new'], 'ueberholte Antwort wird auch zuerst nicht angewandt');
    assert.equal(state.bootstrap.version, 'new');
    resolvers[1]!({ version: 'fresh', settings: { ui_language: 'de' } });
    await fourth;
    assert.deepEqual(applied, ['new', 'fresh']);
    assert.equal(state.bootstrap.version, 'fresh');
    assert.equal(state.bootstrap.settings.ui_language, 'de');
    assert.equal(storage.data.get(UI_LANGUAGE_STORAGE_KEY), 'de');
    assert.equal(errors.length, 0);
  });
});

test('Latest-Loader: nur der neueste Fehler wird gemeldet, alte Fehler ignoriert', async () => {
  const pending: Array<{ resolve: (value: string) => void; reject: (reason: unknown) => void }> = [];
  const applied: string[] = [];
  const errors: unknown[] = [];
  const run = createLatestLoader({
    load: () => new Promise<string>((resolve, reject) => pending.push({ resolve, reject })),
    apply: (value: string) => applied.push(value),
    onError: (e: unknown) => errors.push(e),
  });
  const first = run();
  const second = run();
  pending[0]!.reject(new Error('stale'));
  await first;
  assert.equal(errors.length, 0, 'alter Fehler wird ignoriert');
  pending[1]!.resolve('fresh');
  await second;
  assert.deepEqual(applied, ['fresh']);

  const third = run();
  const fourth = run();
  pending[2]!.resolve('stale');
  await third;
  assert.deepEqual(applied, ['fresh'], 'ueberholter Erfolg wird ignoriert');
  pending[3]!.reject(new Error('newest'));
  await fourth;
  assert.equal(errors.length, 1, 'neuester Fehler wird gemeldet');
  assert.equal((errors[0] as Error).message, 'newest');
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
