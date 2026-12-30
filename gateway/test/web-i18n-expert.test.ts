// AP9: UI-i18n fuer Experten-View, Server- und Index-UI.
// Prueft DE/EN-Renderpfade, Sprachwechsel nach Modulimport (keine
// eingefrorenen Maps), XSS-sichere HTML-Ausgabe, Key-Paarigkeit der eigenen
// Dict-Datei und verbliebene hartkodierte DE-UI-Literale in den eigenen
// Dateien.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXPERT_MESSAGES } from '../web/js/i18n-dict-expert.js';
import { hasKey, setUiLanguage, t } from '../web/js/i18n.js';
import {
  EXPERT_ITEM_LABELS,
  EXPERT_KIND_LABELS,
  SIDEBAR_GROUPS,
  expertContextLines,
  expertItemLabel,
  expertItemsList,
  expertKindLabel,
  expertSections,
} from '../web/js/expert-view.js';

const WEB_JS = join(process.cwd(), 'web', 'js');
const OWN_FILES = ['expert.js', 'expert-view.js', 'servers.js', 'indexes.js', 'i18n-dict-expert.js'];

interface ServersModule {
  renderServers(): void;
  openServerEditor(id: number | null): void;
  healthServer(): Promise<void>;
  deleteServer(): Promise<void>;
}
interface IndexesModule {
  renderIndexes(): Promise<unknown[]>;
  openIndexEditor(key: string | null): void;
  saveIndexUi(): Promise<void>;
  deleteIndexUi(): Promise<void>;
  previewIndex(): Promise<void>;
}
interface StateModule {
  state: { bootstrap: { servers: Array<Record<string, unknown>> } };
}

const loadWeb = (name: string): Promise<unknown> =>
  import(pathToFileURL(join(WEB_JS, name)).href);

const serversMod = (await loadWeb('servers.js')) as ServersModule;
const indexesMod = (await loadWeb('indexes.js')) as IndexesModule;
const stateMod = (await loadWeb('state.js')) as StateModule;

// --- Fake-DOM fuer die Renderpfade von servers.js und indexes.js -----------

class FakeClassList {
  private readonly set = new Set<string>();
  add(name: string): void {
    this.set.add(name);
  }
  remove(name: string): void {
    this.set.delete(name);
  }
  toggle(name: string, force?: boolean): void {
    if (force === undefined) {
      if (this.set.has(name)) this.set.delete(name);
      else this.set.add(name);
    } else if (force) {
      this.set.add(name);
    } else {
      this.set.delete(name);
    }
  }
  contains(name: string): boolean {
    return this.set.has(name);
  }
}

class FakeElement {
  id: string;
  tagName: string;
  textContent = '';
  value = '';
  checked = false;
  disabled = false;
  dataset: Record<string, string> = {};
  classList = new FakeClassList();
  children: FakeElement[] = [];
  onclick: (() => unknown) | null = null;
  private tbody: FakeElement | null = null;
  private button: FakeElement | null = null;
  private html = '';

  constructor(id = '', tagName = 'div') {
    this.id = id;
    this.tagName = tagName.toUpperCase();
  }
  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(value: string) {
    this.html = String(value);
    if (this.html === '') this.children = [];
  }
  querySelector(selector: string): FakeElement | null {
    if (selector === 'tbody') {
      if (!this.tbody) this.tbody = new FakeElement('', 'tbody');
      return this.tbody;
    }
    if (selector === 'button') {
      if (!this.button) this.button = new FakeElement('', 'button');
      return this.button;
    }
    return null;
  }
  append(child: FakeElement): void {
    this.children.push(child);
  }
  querySelectorAll(): FakeElement[] {
    return [];
  }
}

class FakeDocument {
  readonly elements = new Map<string, FakeElement>();
  readonly body = new FakeElement('body', 'body');
  getElementById(id: string): FakeElement | null {
    let el = this.elements.get(id);
    if (!el) {
      el = new FakeElement(id);
      this.elements.set(id, el);
    }
    return el;
  }
  createElement(tag: string): FakeElement {
    return new FakeElement('', tag);
  }
}

interface FetchCall {
  url: string;
  init: unknown;
}

function overrideGlobal(name: string, value: unknown): () => void {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  return () => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  };
}

interface DomContext {
  doc: FakeDocument;
  alerts: string[];
  confirms: string[];
  calls: FetchCall[];
}

async function withDom<T>(
  fetchHandler: ((url: string, init: unknown, doc: FakeDocument) => unknown) | null,
  fn: (ctx: DomContext) => Promise<T> | T,
): Promise<T> {
  const doc = new FakeDocument();
  const alerts: string[] = [];
  const confirms: string[] = [];
  const calls: FetchCall[] = [];
  const restores = [
    overrideGlobal('document', doc),
    overrideGlobal('alert', (msg: unknown) => {
      alerts.push(String(msg));
    }),
    overrideGlobal('confirm', (msg: unknown) => {
      confirms.push(String(msg));
      return false;
    }),
    overrideGlobal('fetch', async (url: unknown, init: unknown) => {
      const text = String(url);
      calls.push({ url: text, init });
      if (fetchHandler) return fetchHandler(text, init, doc);
      return { ok: true, json: async () => ({}) };
    }),
  ];
  try {
    return await fn({ doc, alerts, confirms, calls });
  } finally {
    for (const restore of restores.reverse()) restore();
    setUiLanguage('de');
  }
}

const jsonResponse = (data: unknown) => ({ ok: true, json: async () => data });
const errorResponse = (status: number, text: string) => ({
  ok: false,
  status,
  text: async () => text,
});

// --- Dictionary und statische Pruefungen -----------------------------------

test('eigenes Dictionary: alle Keys expert.*, de/en nicht leer, keine Duplikate, alle t()-Keys existieren', () => {
  const dict = EXPERT_MESSAGES as Record<string, { de: string; en: string }>;
  const keys = Object.keys(dict);
  assert.ok(keys.length >= 40, `zu wenige Keys: ${keys.length}`);
  for (const key of keys) {
    const entry = dict[key]!;
    assert.ok(key.startsWith('expert.'), `${key}: eigener Namensraum`);
    assert.equal(typeof entry.de, 'string', `${key}: de ist String`);
    assert.equal(typeof entry.en, 'string', `${key}: en ist String`);
    assert.ok(entry.de.trim().length > 0, `${key}: de ist nicht leer`);
    assert.ok(entry.en.trim().length > 0, `${key}: en ist nicht leer`);
    assert.equal(hasKey(key), true, `${key}: im Laufzeit-Dictionary vorhanden`);
  }

  const dictSource = readFileSync(join(WEB_JS, 'i18n-dict-expert.js'), 'utf8');
  const declared = [...dictSource.matchAll(/^\s*'(expert\.[^']+)':\s*\{/gm)].map((m) => m[1]!);
  assert.equal(new Set(declared).size, declared.length, 'keine doppelten Keys in der Dict-Datei');
  assert.deepEqual([...declared].sort(), [...keys].sort(), 'Quell-Keys und exportiertes Dictionary decken sich');

  let referenced = 0;
  for (const file of ['expert.js', 'expert-view.js', 'servers.js', 'indexes.js']) {
    const source = readFileSync(join(WEB_JS, file), 'utf8');
    for (const match of source.matchAll(/\bt\('([^']+)'/g)) {
      const key = match[1]!;
      referenced++;
      assert.equal(hasKey(key), true, `${file}: i18n-Key fehlt ${key}`);
    }
  }
  assert.ok(referenced >= 40, `zu wenige t()-Aufrufe: ${referenced}`);
});

test('statisch: kein data-i18n-html, kein t() in innerHTML-Zeilen, kein ungeschuetztes ${t()', () => {
  for (const file of OWN_FILES) {
    const source = readFileSync(join(WEB_JS, file), 'utf8');
    assert.equal(source.includes('data-i18n-html'), false, `${file}: data-i18n-html verboten`);
    for (const line of source.split('\n')) {
      if (!line.includes('innerHTML')) continue;
      assert.equal(/\bt\(/.test(line), false, `${file}: t() in innerHTML-Zeile: ${line.trim()}`);
    }
    assert.equal(source.includes('${t('), false, `${file}: unescaptes t( in HTML/Template`);
  }
});

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

function stringLiterals(source: string): string[] {
  const out: string[] = [];
  const re = /(['"`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    out.push(match[2] ?? '');
  }
  return out;
}

// Begruendete Allowlist: rein technische Tokens/Symbole/IDs, keine UI-Texte.
const ALLOWED_LITERALS = new Set([
  '[stdio] ',
  '[trace] ',
  '✔',
  '✖',
]);

const GERMAN_LITERAL =
  /[äöüÄÖÜß]|\b(?:Anwenderbereich|Expertenmenü|Experten-Sicht|Bearbeiten|Speichern|Löschen|Abbrechen|Schließen|Zurück|Fehler|Paket|Vorlage|Fähigkeit|Funktion|Vorgang|Beschreibung|Erlaubte|Wirkung|Modus|Befehl|Verbindung|Quelle|Standard|Abfrage|läuft|Bitte|keine|nicht|Neue|Neuer|wirklich|gültiges|braucht|Rendere|Der|Die|Das|ist|wird|kann|muss|oder|und|für|über|mit|von|zu|ein|eine)\b/i;

test('statisch: keine hartkodierten DE-UI-Literale in den eigenen Dateien (ausser Allowlist)', () => {
  const violations: string[] = [];
  for (const file of ['expert.js', 'expert-view.js', 'servers.js', 'indexes.js']) {
    const source = stripComments(readFileSync(join(WEB_JS, file), 'utf8'));
    for (const literal of stringLiterals(source)) {
      if (!literal || ALLOWED_LITERALS.has(literal)) continue;
      // Schluessel und Ausdruecke in Template-Interpolationen sind Technik.
      if (/^[a-z0-9]+(?:\.[a-z0-9]+)+$/i.test(literal)) continue;
      const text = literal.replace(/\$\{[\s\S]*?\}/g, ' ');
      if (GERMAN_LITERAL.test(text)) violations.push(`${file}: '${literal}'`);
    }
  }
  assert.deepEqual(violations, [], `hartkodierte DE-Literale: ${violations.join(' | ')}`);
});

// --- Experten-View: DE/EN und Sprachwechsel nach Modulimport ----------------

test('Experten-View: DE-Default und EN nach setUiLanguage wirken auf Maps/Getter und Renderpfade', () => {
  setUiLanguage('de');
  try {
    assert.equal(SIDEBAR_GROUPS[0]?.title, 'Anwenderbereich');
    assert.equal(SIDEBAR_GROUPS[1]?.title, 'Expertenmenü');
    assert.equal(EXPERT_KIND_LABELS['driver'], 'Treiber');
    assert.equal(EXPERT_KIND_LABELS['template'], 'Vorlage');
    assert.equal(EXPERT_KIND_LABELS['capability'], 'Fähigkeit');
    assert.equal(expertKindLabel('anderes'), 'Paket');
    assert.equal(EXPERT_ITEM_LABELS['function'], 'Funktion');
    assert.equal(EXPERT_ITEM_LABELS['action'], 'Vorgang');
    assert.equal(EXPERT_ITEM_LABELS['httpConnection'], 'HTTP-Verbindung');
    assert.equal(EXPERT_ITEM_LABELS['index'], 'Index-Quelle');
    assert.equal(EXPERT_ITEM_LABELS['server'], 'MCP-Server');
    assert.equal(EXPERT_ITEM_LABELS['allowTools'], 'Allowlist');
    assert.equal(expertItemLabel(undefined), 'Element');
    assert.deepEqual(expertItemsList([{ kind: 'function', name: 'f1' }]), ['Funktion f1']);
    assert.deepEqual(
      expertContextLines({
        kind: 'capability',
        id: 'cap_x',
        title: 'Titel',
        version: '1.0.0',
        templateId: 'tpl',
        templateVersion: '2.0.0',
      }),
      [
        ['Art', 'Fähigkeit'],
        ['ID', 'cap_x'],
        ['Titel', 'Titel'],
        ['Version', '1.0.0'],
        ['Vorlage', 'tpl'],
        ['Vorlagenversion', '2.0.0'],
      ],
    );

    const manifest = {
      functions: [{ name: 'f1', template: 'tpl' }],
      actions: [{ name: 'a1', mode: 'llm' }],
      httpConnections: [{ name: 'c1', baseUrl: 'https://x', allowPrivate: true }],
      indexes: [{ key: '', config: { tool: 't' } }],
      servers: [{ name: 's1', transport: 'stdio', command: 'node', args: ['--port', '1'] }],
      allowTools: ['f1'],
    };
    const de = expertSections({ kind: 'capability', id: 'cap_x', manifest, live: {}, items: [{ kind: 'index', name: 'x' }] });
    assert.deepEqual(de.items, ['Index-Quelle x']);
    const section = (model: typeof de, key: string) => model.sections.find((s) => s.key === key)!;
    assert.equal(section(de, 'functions').title, 'Funktionen (Nunjucks-Templates)');
    assert.equal(section(de, 'functions').entries[0]!.blocks[0]!.heading, 'Nunjucks-Template');
    assert.equal(section(de, 'actions').title, 'Vorgänge (Trigger, Modus, function_ref)');
    assert.equal(section(de, 'actions').entries[0]!.blocks[1]!.heading, 'Trigger-Phrasen');
    assert.equal(section(de, 'actions').entries[0]!.blocks[1]!.text, '(keine)');
    assert.equal(section(de, 'httpConnections').title, 'HTTP-Verbindungen');
    assert.equal(section(de, 'httpConnections').entries[0]!.blocks[1]!.heading, 'LAN-Freigabe');
    assert.equal(section(de, 'httpConnections').entries[0]!.blocks[1]!.text, 'ja');
    assert.equal(section(de, 'indexes').title, 'Index-Quellen');
    assert.equal(section(de, 'indexes').entries[0]!.name, '(Standard)');
    assert.equal(section(de, 'servers').title, 'MCP-Server');
    assert.equal(section(de, 'servers').entries[0]!.blocks[1]!.heading, 'Befehl');
    assert.equal(section(de, 'allowTools').title, 'Tool-Liste (Agent-Allowlist)');
    assert.equal(section(de, 'allowTools').entries[0]!.name, 'Agent-Tool-Allowlist');
    assert.equal(section(de, 'allowTools').entries[0]!.blocks[0]!.heading, 'Erlaubte Tools');

    setUiLanguage('en');
    assert.equal(SIDEBAR_GROUPS[0]?.title, 'User area');
    assert.equal(SIDEBAR_GROUPS[1]?.title, 'Expert menu');
    assert.equal(EXPERT_KIND_LABELS['driver'], 'Driver');
    assert.equal(EXPERT_KIND_LABELS['template'], 'Template');
    assert.equal(EXPERT_KIND_LABELS['capability'], 'Capability');
    assert.equal(expertKindLabel('anderes'), 'Package');
    assert.equal(EXPERT_ITEM_LABELS['function'], 'Function');
    assert.equal(EXPERT_ITEM_LABELS['action'], 'Action');
    assert.equal(EXPERT_ITEM_LABELS['httpConnection'], 'HTTP connection');
    assert.equal(EXPERT_ITEM_LABELS['index'], 'Index source');
    assert.equal(EXPERT_ITEM_LABELS['server'], 'MCP server');
    assert.equal(EXPERT_ITEM_LABELS['allowTools'], 'Allowlist');
    assert.equal(expertItemLabel(undefined), 'Element');
    assert.deepEqual(expertItemsList([{ kind: 'function', name: 'f1' }]), ['Function f1']);
    assert.deepEqual(
      expertContextLines({
        kind: 'capability',
        id: 'cap_x',
        title: 'Titel',
        version: '1.0.0',
        templateId: 'tpl',
        templateVersion: '2.0.0',
      }),
      [
        ['Kind', 'Capability'],
        ['ID', 'cap_x'],
        ['Title', 'Titel'],
        ['Version', '1.0.0'],
        ['Template', 'tpl'],
        ['Template version', '2.0.0'],
      ],
    );

    const en = expertSections({ kind: 'capability', id: 'cap_x', manifest, live: {}, items: [{ kind: 'index', name: 'x' }] });
    assert.deepEqual(en.items, ['Index source x']);
    assert.equal(section(en, 'functions').title, 'Functions (Nunjucks templates)');
    assert.equal(section(en, 'functions').entries[0]!.blocks[0]!.heading, 'Nunjucks template');
    assert.equal(section(en, 'actions').title, 'Actions (trigger, mode, function_ref)');
    assert.equal(section(en, 'actions').entries[0]!.blocks[1]!.heading, 'Trigger phrases');
    assert.equal(section(en, 'actions').entries[0]!.blocks[1]!.text, '(none)');
    assert.equal(section(en, 'httpConnections').title, 'HTTP connections');
    assert.equal(section(en, 'httpConnections').entries[0]!.blocks[1]!.heading, 'LAN access');
    assert.equal(section(en, 'httpConnections').entries[0]!.blocks[1]!.text, 'yes');
    assert.equal(section(en, 'indexes').title, 'Index sources');
    assert.equal(section(en, 'indexes').entries[0]!.name, '(default)');
    assert.equal(section(en, 'servers').title, 'MCP servers');
    assert.equal(section(en, 'servers').entries[0]!.blocks[1]!.heading, 'Command');
    assert.equal(section(en, 'allowTools').title, 'Tool list (agent allowlist)');
    assert.equal(section(en, 'allowTools').entries[0]!.name, 'Agent tool allowlist');
    assert.equal(section(en, 'allowTools').entries[0]!.blocks[0]!.heading, 'Allowed tools');
  } finally {
    setUiLanguage('de');
  }
  assert.equal(t('expert.kind.driver'), 'Treiber');
});

// --- Server-UI: DE/EN, Statusmeldungen und XSS -------------------------------

test('Server-UI: DE/EN-Renderpfade, Status/Alert/Confirm und Escaping von Name/URL', async () => {
  await withDom(null, async ({ doc, alerts, confirms }) => {
    const evilName = 'Srv <b>"x"';
    const evilUrl = 'https://x/"><img src=x onerror="alert(1)">';
    stateMod.state.bootstrap.servers = [
      { id: 1, name: evilName, transport: 'http', url: evilUrl, enabled: true },
    ];

    setUiLanguage('de');
    serversMod.renderServers();
    const rows = doc.getElementById('mcp-table')!.querySelector('tbody')!.children;
    assert.equal(rows.length, 1);
    const html = rows[0]!.innerHTML;
    assert.ok(html.includes('Bearbeiten'));
    assert.ok(html.includes('Srv &lt;b&gt;&quot;x&quot;'), 'Name escaped');
    assert.ok(html.includes('https://x/&quot;&gt;&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'), 'URL escaped');
    assert.equal(html.includes('<img'), false, 'kein rohes Tag in der Ausgabe');
    assert.equal(html.includes('Srv <b>'), false, 'kein rohes <b> in der Ausgabe');

    serversMod.openServerEditor(1);
    assert.equal(doc.getElementById('mcp-editor-title')!.textContent, 'MCP-Server: Srv <b>"x"');
    serversMod.openServerEditor(null);
    assert.equal(doc.getElementById('mcp-editor-title')!.textContent, 'Neuer MCP-Server');

    doc.getElementById('mcp-id')!.value = '';
    await serversMod.healthServer();
    assert.equal(alerts.at(-1), 'Bitte zuerst speichern.');
    doc.getElementById('mcp-id')!.value = '1';
    await serversMod.deleteServer();
    assert.equal(confirms.at(-1), 'MCP-Server wirklich löschen?');

    setUiLanguage('en');
    serversMod.renderServers();
    const rowsEn = doc.getElementById('mcp-table')!.querySelector('tbody')!.children;
    assert.equal(rowsEn.length, 1);
    assert.ok(rowsEn[0]!.innerHTML.includes('Edit'));
    assert.equal(rowsEn[0]!.innerHTML.includes('Bearbeiten'), false);
    serversMod.openServerEditor(1);
    assert.equal(doc.getElementById('mcp-editor-title')!.textContent, 'MCP server: Srv <b>"x"');
    serversMod.openServerEditor(null);
    assert.equal(doc.getElementById('mcp-editor-title')!.textContent, 'New MCP server');

    doc.getElementById('mcp-id')!.value = '';
    await serversMod.healthServer();
    assert.equal(alerts.at(-1), 'Please save first.');
    doc.getElementById('mcp-id')!.value = '1';
    await serversMod.deleteServer();
    assert.equal(confirms.at(-1), 'Really delete MCP server?');
  });

  // Abfrage-Status wird waehrend des Health-Aufrufs gesetzt (DE/EN).
  for (const [lang, expected] of [
    ['de', 'Abfrage läuft…'],
    ['en', 'Query running…'],
  ] as const) {
    const seen: string[] = [];
    await withDom(
      (_url, _init, doc) => {
        seen.push(doc.getElementById('mcp-tools')!.textContent);
        return jsonResponse({ ok: true, tools: ['tool_a'] });
      },
      async ({ doc }) => {
        setUiLanguage(lang);
        doc.getElementById('mcp-id')!.value = '1';
        await serversMod.healthServer();
      },
    );
    assert.equal(seen[0], expected);
  }
  stateMod.state.bootstrap.servers = [];
});

// --- Index-UI: DE/EN, Alerts/Confirm und Vorschau ----------------------------

test('Index-UI: DE/EN-Renderpfade, Editor-Titel, Alerts/Confirm und Vorschau', async () => {
  const indexesData = {
    indexes: [
      { key: '', config: '{"tool":"t"}' },
      { key: 'idx_1', config: '{"tool":"t2","desc":"D"}' },
    ],
  };

  await withDom(
    () => jsonResponse(indexesData),
    async ({ doc, alerts, confirms }) => {
      setUiLanguage('de');
      await indexesMod.renderIndexes();
      let rows = doc.getElementById('indexes-table')!.querySelector('tbody')!.children;
      assert.equal(rows.length, 2);
      assert.ok(rows[0]!.innerHTML.includes('(Standard)'));
      assert.ok(rows[0]!.innerHTML.includes('Bearbeiten'));
      assert.ok(rows[1]!.innerHTML.includes('idx_1'));

      indexesMod.openIndexEditor('idx_1');
      assert.equal(doc.getElementById('idx-editor-title')!.textContent, 'Index-Quelle: idx_1');
      indexesMod.openIndexEditor('');
      assert.equal(doc.getElementById('idx-editor-title')!.textContent, 'Index-Quelle: Standard');
      indexesMod.openIndexEditor(null);
      assert.equal(doc.getElementById('idx-editor-title')!.textContent, 'Neue Index-Quelle');

      doc.getElementById('idx-key')!.value = '';
      doc.getElementById('idx-config')!.value = 'nope';
      await indexesMod.saveIndexUi();
      assert.equal(alerts.at(-1), 'Speichern fehlgeschlagen: Config ist kein gültiges JSON');

      doc.getElementById('idx-key')!.value = '';
      await indexesMod.deleteIndexUi();
      assert.equal(
        alerts.at(-1),
        'Der Standard-Index kann nicht gelöscht werden — leere das Config-JSON statt dessen (per Speichern) oder lösche über die Settings-API.',
      );
      doc.getElementById('idx-key')!.value = 'idx_1';
      await indexesMod.deleteIndexUi();
      assert.equal(confirms.at(-1), 'Index-Quelle "idx_1" löschen?');

      setUiLanguage('en');
      await indexesMod.renderIndexes();
      rows = doc.getElementById('indexes-table')!.querySelector('tbody')!.children;
      assert.equal(rows.length, 2);
      assert.ok(rows[0]!.innerHTML.includes('(default)'));
      assert.ok(rows[0]!.innerHTML.includes('Edit'));
      assert.equal(rows[0]!.innerHTML.includes('Bearbeiten'), false);

      indexesMod.openIndexEditor('idx_1');
      assert.equal(doc.getElementById('idx-editor-title')!.textContent, 'Index source: idx_1');
      indexesMod.openIndexEditor('');
      assert.equal(doc.getElementById('idx-editor-title')!.textContent, 'Index source: default');
      indexesMod.openIndexEditor(null);
      assert.equal(doc.getElementById('idx-editor-title')!.textContent, 'New index source');

      doc.getElementById('idx-key')!.value = '';
      doc.getElementById('idx-config')!.value = 'nope';
      await indexesMod.saveIndexUi();
      assert.equal(alerts.at(-1), 'Save failed: Config is not valid JSON');

      doc.getElementById('idx-key')!.value = '';
      await indexesMod.deleteIndexUi();
      assert.match(alerts.at(-1) ?? '', /^The default index cannot be deleted/);
      doc.getElementById('idx-key')!.value = 'idx_1';
      await indexesMod.deleteIndexUi();
      assert.equal(confirms.at(-1), 'Delete index source "idx_1"?');
    },
  );

  // Regression: saveIndexUi liest die Config aus dem Feld (nicht aus einem
  // Buchstaben-/Klammerfehler) und sendet gueltiges JSON an PUT /indexes.
  await withDom(
    (url) => (url.endsWith('/indexes') ? jsonResponse({ indexes: [] }) : jsonResponse({ ok: true })),
    async ({ doc, alerts, calls }) => {
      doc.getElementById('idx-key')!.value = 'idx_test';
      doc.getElementById('idx-desc')!.value = 'Beschreibung';
      doc.getElementById('idx-config')!.value = '{"tool":"ha_eval_template","args":{"x":1},"ttlMs":60000}';
      await indexesMod.saveIndexUi();
      assert.deepEqual(alerts, []);
      const put = calls.find((call) => (call.init as { method?: string } | undefined)?.method === 'PUT');
      assert.ok(put, 'PUT /indexes wurde aufgerufen');
      assert.match(put!.url, /\/indexes\/idx_test$/);
      const body = JSON.parse(String((put!.init as { body?: string }).body)) as { config: string };
      const cfg = JSON.parse(body.config) as Record<string, unknown>;
      assert.equal(cfg.tool, 'ha_eval_template');
      assert.deepEqual(cfg.args, { x: 1 });
      assert.equal(cfg.desc, 'Beschreibung');
      assert.equal(doc.getElementById('idx-editor')!.classList.contains('hidden'), true);
    },
  );

  // Vorschau: Status waehrend des Aufrufs, Erfolg mit leerem Trace, Fehler.
  for (const [lang, running, noTrace, errorPrefix] of [
    ['de', 'Rendere …', 'Hallo\n\n[trace] (keine Datenabrufe)', 'Fehler: '],
    ['en', 'Rendering …', 'Hallo\n\n[trace] (no data fetches)', 'Error: '],
  ] as const) {
    const seen: string[] = [];
    let mode: 'ok' | 'fail' = 'ok';
    await withDom(
      (_url, _init, doc) => {
        seen.push(doc.getElementById('idx-preview-out')!.textContent);
        return mode === 'ok' ? jsonResponse({ rendered: { speech: 'Hallo' }, trace: [] }) : errorResponse(500, 'boom');
      },
      async ({ doc }) => {
        setUiLanguage(lang);
        doc.getElementById('idx-key')!.value = '';
        doc.getElementById('idx-probe')!.value = 'lampe';
        await indexesMod.previewIndex();
        assert.equal(seen[0], running);
        assert.equal(doc.getElementById('idx-preview-out')!.textContent, noTrace);
        mode = 'fail';
        await indexesMod.previewIndex();
        assert.ok(doc.getElementById('idx-preview-out')!.textContent.startsWith(errorPrefix));
      },
    );
  }
});
