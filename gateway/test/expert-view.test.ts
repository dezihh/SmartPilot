// Reine Helfer fuer Seitenleisten-Gruppen und die Experten-Sicht
// (web/js/expert-view.js): Zuordnung, Manifest-Formatierung, Item-Liste und
// Baustein-Ableitung aus Manifest + Live-Bestand (ohne DOM, ohne Netz).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EXPERT_KIND_LABELS,
  SIDEBAR_GROUPS,
  expertContextLines,
  expertGroupOpenState,
  expertItemLabel,
  expertItemsList,
  expertKindLabel,
  expertSections,
  expertTargetExists,
  formatExpertHash,
  formatManifestJson,
  parseExpertHash,
  sidebarGroupOf,
} from '../web/js/expert-view.js';

test('Seitenleiste: Anwenderbereich und Expertenmenue decken alle Tabs ab', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  const tabs = [...html.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(tabs.length >= 9, 'alle bisherigen Tabs bleiben erhalten');
  assert.equal(new Set(tabs).size, tabs.length, 'keine doppelte Tab-ID');
  for (const tab of tabs) {
    assert.ok(sidebarGroupOf(tab), `${tab} ist einer Gruppe zugeordnet`);
  }
  assert.deepEqual(SIDEBAR_GROUPS.find((g) => g.id === 'user')?.tabs, ['monitor', 'capabilities', 'settings', 'maintenance']);
  assert.equal(sidebarGroupOf('monitor'), 'user');
  assert.equal(sidebarGroupOf('capabilities'), 'user');
  assert.equal(sidebarGroupOf('settings'), 'user');
  assert.equal(sidebarGroupOf('maintenance'), 'user');
  for (const expertTab of ['settings-advanced', 'actions', 'functions', 'indexes', 'mcp', 'logs']) {
    assert.equal(sidebarGroupOf(expertTab), 'expert');
  }
  assert.equal(sidebarGroupOf('unbekannt'), null);
  assert.match(html, /Expertenmenü/);
  assert.match(html, /Anwenderbereich/);
  assert.match(html, /Basiseinstellungen/);
  assert.match(html, /Erweiterte Einstellungen/);
  assert.match(html, /Paketmanagement/);
  assert.doesNotMatch(html, /Wartung und Pakete/);
  assert.doesNotMatch(html, /Grundeinstellungen/);
  const firstTab = html.match(/data-tab="([^"]+)"/);
  assert.equal(firstTab?.[1], 'monitor', 'Monitor / Test steht ganz oben');
  assert.match(html, /<a data-tab="monitor" class="active"[^>]*>/, 'Standard-Tab ist Monitor / Test');
  assert.match(html, /<section id="tab-monitor" class="tab active">/);
});

test('Expertenmenue: Default zu, Aufklappen bei aktivem Experten-Tab', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  assert.match(html, /<details id="nav-expert-group" class="nav-expert-details">/);
  assert.doesNotMatch(html, /<details[^>]*id="nav-expert-group"[^>]*\bopen\b/);
  assert.match(html, /<summary class="nav-group-title"[^>]*>Expertenmenü<\/summary>/);

  assert.equal(expertGroupOpenState('monitor'), false);
  assert.equal(expertGroupOpenState('capabilities', false), false);
  assert.equal(expertGroupOpenState(undefined), false);
  assert.equal(expertGroupOpenState('settings', false), false, 'Basiseinstellungen sind Anwenderbereich');
  assert.equal(expertGroupOpenState('settings-advanced'), true);
  assert.equal(expertGroupOpenState('actions', false), true);
  assert.equal(expertGroupOpenState('logs', false), true);
  assert.equal(expertGroupOpenState('monitor', true), true, 'manuelles Aufklappen bleibt erhalten');
});

test('Labels fuer Art und Elemente mit Fallback', () => {
  assert.equal(expertKindLabel('driver'), 'Treiber');
  assert.equal(expertKindLabel('template'), 'Vorlage');
  assert.equal(expertKindLabel('capability'), 'Fähigkeit');
  assert.equal(expertKindLabel('anderes'), 'Paket');
  assert.deepEqual(Object.keys(EXPERT_KIND_LABELS), ['driver', 'template', 'capability']);
  assert.equal(expertItemLabel('function'), 'Funktion');
  assert.equal(expertItemLabel('action'), 'Vorgang');
  assert.equal(expertItemLabel('httpConnection'), 'HTTP-Verbindung');
  assert.equal(expertItemLabel('index'), 'Index-Quelle');
  assert.equal(expertItemLabel('server'), 'MCP-Server');
  assert.equal(expertItemLabel('allowTools'), 'Allowlist');
  assert.equal(expertItemLabel('x'), 'x');
  assert.deepEqual(expertItemsList([{ kind: 'function', name: 'f1' }, { kind: 'index', name: '(Standard)' }]), [
    'Funktion f1',
    'Index-Quelle (Standard)',
  ]);
  assert.deepEqual(expertItemsList(null), []);
});

test('Manifest-JSON wird pretty-printed und robust formatiert', () => {
  assert.equal(formatManifestJson({ id: 'x', nested: { a: 1 } }), '{\n  "id": "x",\n  "nested": {\n    "a": 1\n  }\n}');
  assert.equal(formatManifestJson('{"a":1}'), '{\n  "a": 1\n}');
  assert.equal(formatManifestJson('kein json'), 'kein json');
  assert.equal(formatManifestJson(null), '{}');
  assert.equal(formatManifestJson(undefined), '{}');
  assert.equal(formatManifestJson(42), '42');
});

test('Kontextzeilen nennen Art, ID, Titel, Version und Vorlagenversion', () => {
  const capLines = expertContextLines({
    kind: 'capability',
    id: 'cap_wetter',
    title: 'Wetter Berlin',
    version: '1.2.0',
    templateId: 'wetter-vorlage',
    templateVersion: '2.0.0',
  });
  assert.deepEqual(capLines, [
    ['Art', 'Fähigkeit'],
    ['ID', 'cap_wetter'],
    ['Titel', 'Wetter Berlin'],
    ['Version', '1.2.0'],
    ['Vorlage', 'wetter-vorlage'],
    ['Vorlagenversion', '2.0.0'],
  ]);
  const tplLines = expertContextLines({ kind: 'template', id: 'wetter-vorlage', title: 'Vorlage', version: '1.0.0' });
  assert.deepEqual(tplLines, [
    ['Art', 'Vorlage'],
    ['ID', 'wetter-vorlage'],
    ['Titel', 'Vorlage'],
    ['Version', '1.0.0'],
  ]);
  assert.deepEqual(expertContextLines({}), []);
});

test('Faehigkeit: Bausteine verbinden Manifest mit tatsaechlichem Live-Code', () => {
  const manifest = {
    id: 'cap_berlin',
    functions: [
      { name: 'wetter_${cap}', template: 'manifest-tpl ${cap}', description: 'Beschreibung', parameters: { type: 'object' } },
    ],
    actions: [
      {
        name: 'wetter_${cap}',
        mode: 'deterministic',
        trigger_phrases: ['wetter'],
        function_ref: 'wetter_${cap}',
      },
    ],
    httpConnections: [{ name: 'api_${cap}', baseUrl: 'https://manifest.example', description: 'API' }],
    indexes: [{ key: 'idx_${cap}', config: { tool: 'manifest_tool' } }],
    allowTools: ['fn_wetter_${cap}'],
  };
  const live = {
    functions: [{ id: 7, name: 'wetter_berlin', template: 'echtes-template {{ x }}', description: 'Live', enabled: true }],
    actions: [
      {
        id: 3,
        name: 'wetter_berlin',
        mode: 'hybrid',
        triggers: ['wetter', 'wie ist das wetter'],
        function_ref: 'wetter_berlin',
        system_prompt: 'Antworte kurz.',
        toolList: ['fn_wetter_berlin'],
        toolParams: { tool_a: ['x'] },
        enabled: true,
      },
    ],
    httpConnections: [{ id: 1, name: 'api_berlin', base_url: 'https://live.example', allow_private: 1, description: 'Live-API' }],
    indexes: [{ key: 'idx_berlin', config: '{"tool":"live_tool","ttlMs":100}' }],
    servers: [],
  };
  const model = expertSections({
    kind: 'capability',
    id: 'cap_berlin',
    manifest,
    live,
    items: [{ kind: 'function', name: 'wetter_berlin' }],
  });
  assert.match(model.manifestJson, /"id": "cap_berlin"/);
  assert.deepEqual(model.items, ['Funktion wetter_berlin']);

  const fnSection = model.sections.find((s) => s.key === 'functions')!;
  const fnEntry = fnSection.entries[0]!;
  assert.equal(fnEntry.name, 'wetter_berlin');
  assert.equal(fnEntry.blocks.find((b) => b.heading === 'Nunjucks-Template')?.text, 'echtes-template {{ x }}');
  assert.equal(fnEntry.blocks.find((b) => b.heading === 'Beschreibung')?.text, 'Live');
  assert.deepEqual(fnEntry.target, { tab: 'functions', ref: 7 });

  const actionSection = model.sections.find((s) => s.key === 'actions')!;
  const actionEntry = actionSection.entries[0]!;
  assert.equal(actionEntry.name, 'wetter_berlin');
  assert.equal(actionEntry.blocks.find((b) => b.heading === 'Modus')?.text, 'hybrid');
  assert.equal(actionEntry.blocks.find((b) => b.heading === 'Trigger-Phrasen')?.text, 'wetter\nwie ist das wetter');
  assert.equal(actionEntry.blocks.find((b) => b.heading === 'Funktion (function_ref)')?.text, 'wetter_berlin');
  assert.equal(actionEntry.blocks.find((b) => b.heading === 'System-Prompt')?.text, 'Antworte kurz.');
  assert.equal(actionEntry.blocks.find((b) => b.heading === 'Erlaubte Tools')?.text, 'fn_wetter_berlin');
  assert.match(actionEntry.blocks.find((b) => b.heading === 'Tool-Parameter (JSON)')?.text ?? '', /"tool_a"/);
  assert.deepEqual(actionEntry.target, { tab: 'actions', ref: 3 });

  const httpSection = model.sections.find((s) => s.key === 'httpConnections')!;
  const httpEntry = httpSection.entries[0]!;
  assert.equal(httpEntry.name, 'api_berlin');
  assert.equal(httpEntry.blocks.find((b) => b.heading === 'Basis-URL')?.text, 'https://live.example');
  assert.equal(httpEntry.blocks.find((b) => b.heading === 'LAN-Freigabe')?.text, 'ja');
  assert.equal(httpEntry.target, null);
  assert.equal(httpEntry.connectionId, 1);
  assert.equal(httpEntry.connection?.base_url, 'https://live.example');
  assert.equal(httpEntry.connection?.allow_private, true);
  assert.equal(httpEntry.connection?.description, 'Live-API');
  assert.equal(httpEntry.connection?.enabled, true);

  const idxSection = model.sections.find((s) => s.key === 'indexes')!;
  const idxEntry = idxSection.entries[0]!;
  assert.equal(idxEntry.name, 'idx_berlin');
  assert.match(idxEntry.blocks.find((b) => b.heading === 'Config (JSON)')?.text ?? '', /"tool": "live_tool"/);
  assert.deepEqual(idxEntry.target, { tab: 'indexes', ref: 'idx_berlin' });

  const allowSection = model.sections.find((s) => s.key === 'allowTools')!;
  assert.equal(allowSection.entries[0]!.blocks[0]!.text, 'fn_wetter_berlin');
});

test('HTTP-Verbindung: Inline-Daten enthalten ID, Werte und maskierte Header', () => {
  const model = expertSections({
    kind: 'capability',
    id: 'cap_x',
    manifest: {
      httpConnections: [
        { name: 'api_${cap}', baseUrl: 'https://m.example', headers: { 'X-Key': '(gesetzt)' } },
      ],
    },
    live: {
      httpConnections: [
        {
          id: 42,
          name: 'api_x',
          base_url: 'https://live.example',
          allow_private: 0,
          timeout_ms: 1500,
          description: 'Live',
          enabled: 1,
        },
      ],
    },
  });
  const entry = model.sections.find((s) => s.key === 'httpConnections')!.entries[0]!;
  assert.equal(entry.connectionId, 42);
  assert.deepEqual(entry.connection, {
    id: 42,
    name: 'api_x',
    base_url: 'https://live.example',
    allow_private: false,
    timeout_ms: 1500,
    description: 'Live',
    headers: { 'X-Key': '(gesetzt)' },
    enabled: true,
  });
});

test('Vorlage ohne Live-Elemente: Manifest-Rezept mit Platzhaltern, keine Editor-Ziele', () => {
  const model = expertSections({
    kind: 'template',
    id: 'wetter-vorlage',
    manifest: {
      functions: [{ name: 'wetter_${cap}', template: "{{ http('https://x/${host}') }}" }],
      actions: [{ name: 'wetter_${cap}', mode: 'deterministic', trigger_phrases: ['wetter'], function_ref: 'wetter_${cap}' }],
      httpConnections: [{ name: 'api_${cap}', baseUrl: 'https://example.org' }],
      indexes: [{ key: 'idx_${cap}', config: { tool: 't' } }],
    },
    live: {},
  });
  const fn = model.sections.find((s) => s.key === 'functions')!.entries[0]!;
  assert.equal(fn.name, 'wetter_${cap}');
  assert.equal(fn.blocks.find((b) => b.heading === 'Nunjucks-Template')?.text, "{{ http('https://x/${host}') }}");
  assert.equal(fn.target, null);
  const action = model.sections.find((s) => s.key === 'actions')!.entries[0]!;
  assert.equal(action.blocks.find((b) => b.heading === 'Modus')?.text, 'deterministic');
  assert.equal(action.blocks.find((b) => b.heading === 'Trigger-Phrasen')?.text, 'wetter');
  assert.equal(action.target, null);
  const idx = model.sections.find((s) => s.key === 'indexes')!.entries[0]!;
  assert.match(idx.blocks.find((b) => b.heading === 'Config (JSON)')?.text ?? '', /"tool": "t"/);
  assert.equal(idx.target, null);
});

test('Weitere Bausteine und Grenzfaelle: Server, Header, leere Eingaben', () => {
  const driver = expertSections({
    kind: 'driver',
    id: 'mqtt',
    manifest: {
      servers: [
        { name: 'mqtt', transport: 'http', url: 'https://broker.example', inventory_prompt: 'MQTT nutzen.' },
        { name: 'local', transport: 'stdio', command: 'node_modules/.bin/mcp-x', args: ['--port', '1'] },
      ],
      httpConnections: [{ name: 'conn', baseUrl: 'https://a.example', headers: { 'X-Key': '${key}', Authorization: '(gesetzt)' }, allowPrivate: true }],
      actions: [{ name: 'leer', mode: 'llm' }],
    },
    live: { servers: [{ id: 9, name: 'mqtt', transport: 'http', url: 'https://live-broker.example' }] },
  });
  const servers = driver.sections.find((s) => s.key === 'servers')!.entries;
  const httpServer = servers.find((e) => e.name === 'mqtt')!;
  assert.equal(httpServer.blocks.find((b) => b.heading === 'URL')?.text, 'https://live-broker.example');
  assert.deepEqual(httpServer.target, { tab: 'mcp', ref: 9 });
  const stdioServer = servers.find((e) => e.name === 'local')!;
  assert.equal(stdioServer.blocks.find((b) => b.heading === 'Transport')?.text, 'stdio');
  assert.equal(stdioServer.blocks.find((b) => b.heading === 'Befehl')?.text, 'node_modules/.bin/mcp-x --port 1');
  assert.equal(stdioServer.target, null);

  const conn = driver.sections.find((s) => s.key === 'httpConnections')!.entries[0]!;
  assert.match(conn.blocks.find((b) => b.heading === 'Header (maskiert)')?.text ?? '', /"X-Key": "\$\{key\}"/);
  assert.equal(conn.blocks.find((b) => b.heading === 'LAN-Freigabe')?.text, 'ja');
  assert.equal(conn.connectionId, null);
  assert.equal(conn.connection, null);

  const action = driver.sections.find((s) => s.key === 'actions')!.entries[0]!;
  assert.equal(action.blocks.find((b) => b.heading === 'Trigger-Phrasen')?.text, '(keine)');
  assert.equal(action.blocks.find((b) => b.heading === 'Funktion (function_ref)')?.text, '(keine)');

  const empty = expertSections({});
  assert.deepEqual(empty.sections, []);
  assert.equal(empty.manifestJson, '{}');
  assert.deepEqual(empty.items, []);
  const broken = expertSections({ manifest: { functions: 'nope', actions: null, indexes: 5, allowTools: {} } });
  assert.deepEqual(broken.sections, []);
});

test('Deep-Link: Hash parsen und serialisieren je Ziel-Tab', () => {
  assert.deepEqual(parseExpertHash('#tab=functions&ref=7'), { tab: 'functions', ref: 7 });
  assert.deepEqual(parseExpertHash('#tab=actions&ref=3'), { tab: 'actions', ref: 3 });
  assert.deepEqual(parseExpertHash('#tab=mcp&ref=9'), { tab: 'mcp', ref: 9 });
  assert.deepEqual(parseExpertHash('#tab=indexes&ref=idx_berlin'), { tab: 'indexes', ref: 'idx_berlin' });
  assert.deepEqual(parseExpertHash('#tab=indexes&ref='), { tab: 'indexes', ref: '' }, 'leerer Ref = Standard-Index');
  assert.deepEqual(parseExpertHash('#tab=functions'), { tab: 'functions', ref: null });

  assert.equal(formatExpertHash({ tab: 'functions', ref: 7 }), '#tab=functions&ref=7');
  assert.equal(formatExpertHash({ tab: 'actions', ref: 3 }), '#tab=actions&ref=3');
  assert.equal(formatExpertHash({ tab: 'mcp', ref: 9 }), '#tab=mcp&ref=9');
  assert.equal(formatExpertHash({ tab: 'indexes', ref: 'idx_berlin' }), '#tab=indexes&ref=idx_berlin');
  assert.equal(formatExpertHash({ tab: 'indexes', ref: '' }), '#tab=indexes&ref=');
  assert.equal(formatExpertHash({ tab: 'functions', ref: null }), '#tab=functions');
  assert.equal(formatExpertHash({ tab: 'functions' }), '#tab=functions');

  for (const target of [
    { tab: 'functions', ref: 7 },
    { tab: 'actions', ref: 3 },
    { tab: 'mcp', ref: 9 },
    { tab: 'indexes', ref: 'idx_berlin' },
    { tab: 'indexes', ref: '' },
  ]) {
    assert.deepEqual(parseExpertHash(formatExpertHash(target)), target, 'Roundtrip');
  }
});

test('Deep-Link: unbekannter Tab und ungueltige oder fehlende Ref', () => {
  assert.equal(parseExpertHash('#tab=unbekannt&ref=1'), null);
  assert.equal(parseExpertHash('#tab=settings'), null);
  assert.equal(parseExpertHash('#foo=bar'), null);
  assert.equal(parseExpertHash(''), null);
  assert.equal(parseExpertHash(undefined), null);
  assert.equal(parseExpertHash('#'), null);

  for (const ref of ['abc', '-1', '0', '1.5', '']) {
    assert.deepEqual(parseExpertHash(`#tab=functions&ref=${ref}`), { tab: 'functions', ref: null }, `Ref ${ref}`);
  }
  assert.deepEqual(parseExpertHash('#tab=mcp'), { tab: 'mcp', ref: null }, 'fehlende Ref');
  assert.equal(formatExpertHash({ tab: 'unbekannt', ref: 1 }), '');
  assert.equal(formatExpertHash(null), '');
});

test('Deep-Link: Ziel-Validierung gegen Live-Daten inkl. Nicht-gefunden-Fall', () => {
  const data = {
    functions: [{ id: 7, name: 'wetter_berlin' }],
    actions: [{ id: 3, name: 'wetter' }],
    servers: [{ id: 9, name: 'mqtt' }],
    indexes: [{ key: '' }, { key: 'idx_berlin' }],
  };
  assert.equal(expertTargetExists({ tab: 'functions', ref: 7 }, data), true);
  assert.equal(expertTargetExists({ tab: 'actions', ref: 3 }, data), true);
  assert.equal(expertTargetExists({ tab: 'mcp', ref: 9 }, data), true);
  assert.equal(expertTargetExists({ tab: 'indexes', ref: 'idx_berlin' }, data), true);
  assert.equal(expertTargetExists({ tab: 'indexes', ref: '' }, data), true, 'Standard-Index existiert');

  assert.equal(expertTargetExists({ tab: 'functions', ref: 8 }, data), false, 'Funktion fehlt');
  assert.equal(expertTargetExists({ tab: 'actions', ref: 99 }, data), false, 'Vorgang fehlt');
  assert.equal(expertTargetExists({ tab: 'mcp', ref: 1 }, data), false, 'Server fehlt');
  assert.equal(expertTargetExists({ tab: 'indexes', ref: 'weg' }, data), false, 'Index fehlt');
  assert.equal(expertTargetExists({ tab: 'indexes', ref: '' }, { indexes: [] }), false, 'Standard-Index fehlt');
  assert.equal(expertTargetExists({ tab: 'functions', ref: null }, data), false, 'fehlende Ref');
  assert.equal(expertTargetExists({ tab: 'unbekannt', ref: 1 }, data), false);
  assert.equal(expertTargetExists(null, data), false);
  assert.equal(expertTargetExists({ tab: 'functions', ref: 7 }, undefined), false);
});

test('Experten-Sprung: App validiert, scrollt, fokussiert und hebt hervor', () => {
  const app = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  const css = readFileSync(join(process.cwd(), 'web', 'css', 'style.css'), 'utf8');
  const start = app.indexOf('async function openExpertTarget');
  assert.ok(start >= 0, 'openExpertTarget fehlt');
  const body = app.slice(start, app.indexOf('async function applyInitialHash', start));
  assert.match(body, /await showTab\(tab, \{ reload: opts\.reload !== false \}\)/, 'kein doppeltes Bootstrap');
  assert.match(body, /expertTargetExists\(/, 'Validierung gegen Live-Daten');
  const guard = body.indexOf('if (!exists)');
  assert.ok(guard >= 0, 'Nicht-gefunden-Zweig fehlt');
  assert.ok(guard < body.indexOf('revealExpertEditor(editorId)'), 'kein Sprung bei fehlender Ref');
  assert.match(body.slice(guard), /showExpertTargetHint\(/);
  assert.match(body.slice(guard), /formatExpertHash\(\{ tab, ref: null \}\)/);
  assert.match(body.slice(guard), /classList\.add\('hidden'\)/, 'kein leeres Neu-Formular');
  assert.match(body, /revealExpertEditor\(editorId\)/);
  assert.match(app, /function revealExpertEditor\(/);
  const revealStart = app.indexOf('function revealExpertEditor');
  const reveal = app.slice(revealStart, app.indexOf('async function openExpertTarget', revealStart));
  assert.match(reveal, /scrollIntoView\(\{ block: 'start' \}\)/);
  assert.match(reveal, /focus\(\{ preventScroll: true \}\)/);
  assert.match(reveal, /classList\.add\('expert-target-highlight'\)/);
  assert.match(reveal, /setTimeout\(/, 'Hervorhebung wird entfernt');
  assert.match(html, /id="expert-target-hint"[^>]*role="status"/);
  assert.match(css, /\.expert-target-highlight/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(app, /parseExpertHash\(window\.location\.hash\)/);
  assert.match(app, /window\.history\.replaceState\(/, 'Hash wird per replaceState gesetzt');
  assert.match(app, /await loadBootstrap\(\);\s*await applyInitialHash\(\);/);
  const showStart = app.indexOf('function showTab');
  const show = app.slice(showStart, app.indexOf('const SETTINGS_FIELDS', showStart));
  assert.match(show, /replaceHash\(`#tab=\$\{name\}`\)/, 'manueller Tab-Wechsel entfernt alte Ref');
});
