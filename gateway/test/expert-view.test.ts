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
  formatManifestJson,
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
  assert.match(html, /<a data-tab="monitor" class="active">/, 'Standard-Tab ist Monitor / Test');
  assert.match(html, /<section id="tab-monitor" class="tab active">/);
});

test('Expertenmenue: Default zu, Aufklappen bei aktivem Experten-Tab', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  assert.match(html, /<details id="nav-expert-group" class="nav-expert-details">/);
  assert.doesNotMatch(html, /<details[^>]*id="nav-expert-group"[^>]*\bopen\b/);
  assert.match(html, /<summary class="nav-group-title">Expertenmenü<\/summary>/);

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

  const idxSection = model.sections.find((s) => s.key === 'indexes')!;
  const idxEntry = idxSection.entries[0]!;
  assert.equal(idxEntry.name, 'idx_berlin');
  assert.match(idxEntry.blocks.find((b) => b.heading === 'Config (JSON)')?.text ?? '', /"tool": "live_tool"/);
  assert.deepEqual(idxEntry.target, { tab: 'indexes', ref: 'idx_berlin' });

  const allowSection = model.sections.find((s) => s.key === 'allowTools')!;
  assert.equal(allowSection.entries[0]!.blocks[0]!.text, 'fn_wetter_berlin');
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
