// Iteration 3: Faehigkeiten aus Vorlagen (Vorschau, Anlegen, Regeln,
// Namens-/Aehnlichkeitspruefung, Bearbeiten, Umbenennen, Loeschen, Deaktivieren).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.ADMIN_TOKEN = 'cap-admin-token';
process.env.API_TOKEN = 'cap-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'cap-llm-key';
process.env.LLM_MODEL = 'cap-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { getSetting, deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage, listPackageItems, listInstalledPackages } = await import(
  '../src/db/packages.js'
);
const { listActions } = await import('../src/db/actions.js');
const { listFunctions, getFunctionByName } = await import('../src/db/functions.js');
const { listHttpConnections } = await import('../src/db/httpConnections.js');
const { createApp } = await import('../src/app.js');
const { validateCapabilityRules, normalizeRules } = await import('../src/core/packages.js');
const {
  slugifyCapabilityTitle,
  checkCapabilityNames,
  SIMILARITY_THRESHOLD,
} = await import('../src/core/capabilities.js');

const DB_PATH = tmpDb('capability-management');
closeDb();
initDb(DB_PATH, true);

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
// Keine echten Netzanfragen (z. B. Registry-Abruf in GET /admin/api/packages).
globalThis.fetch = (async () => {
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          ...AUTH,
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* kein JSON */
          }
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      }
    );
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

const TEMPLATE = {
  id: 'wetter-vorlage',
  version: '1.0.0',
  name: 'Wetter-Vorlage',
  summary: 'S',
  description: 'D',
  params: [{ key: 'host', label: 'Host', default: 'api.example.org', required: true }],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: true,
    shell: false,
    modes: ['deterministic', 'hybrid'],
  },
  functions: [
    { name: '${cap}', description: 'Wetter', template: "{{ http('https://${host}/${cap}') }}" },
    { name: '${cap}_extra', description: 'Extra', template: 'Hilfe ${host}' },
  ],
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      function_ref: '${cap}',
      trigger_phrases: ['wetter ${cap}'],
      tools: ['fn_${cap}'],
    },
  ],
  httpConnections: [{ name: '${cap}_conn', baseUrl: 'https://${host}', allowPrivate: false }],
  indexes: [{ key: '${cap}_idx', config: { tool: 't', args: {} } }],
  allowTools: ['fn_${cap}'],
};

const STATIC_TEMPLATE = {
  id: 'static-vorlage',
  version: '1.0.0',
  name: 'Statisch',
  summary: 'S',
  description: 'D',
  rules: { write: false, confirm: true, ssml: false, askWhenUnsure: true, index: false, internet: false, shell: false, modes: ['llm'] },
  functions: [{ name: '${cap}_f', template: 'statisch' }],
  actions: [
    {
      name: '${cap}_a',
      mode: 'llm',
      trigger_phrases: ['statischer trigger'],
      tools: [],
    },
  ],
  allowTools: ['fn_${cap}_f'],
};

const TRIGGER_TEMPLATE = {
  ...TEMPLATE,
  id: 'trigger-vorlage',
  version: '1.0.0',
  name: 'Trigger',
  functions: [{ name: '${cap}_trig', template: 'x' }],
  actions: [
    { name: '${cap}_trig', mode: 'deterministic', trigger_phrases: ['Statischer, Trigger!'], tools: [] },
  ],
  httpConnections: [],
  indexes: [],
  allowTools: [],
};

function cleanup(): void {
  const db = getDb();
  db.exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM mcp_servers;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM http_connections;
    DELETE FROM settings WHERE key LIKE 'entity_index%';
  `);
  deleteSetting('agent_tools');
  deleteSetting('registry_language');
}

function installTemplate(template: Record<string, unknown> = TEMPLATE, values: Record<string, string> = { host: 'api.example.org' }): void {
  installPackage(template as never, { source: 'registry', registryUrl: 'https://registry.example/packages/de', values });
}

beforeEach(() => {
  cleanup();
});

// ---- Reine Kernlogik: Slug, Regeln, Namenspruefung ----

test('slugifyCapabilityTitle: ASCII, Umlaute, Trennzeichen, stabile Grenzen', () => {
  assert.deepEqual(slugifyCapabilityTitle('Wetter Berlin'), { ok: true, slug: 'wetter_berlin' });
  assert.deepEqual(slugifyCapabilityTitle('  Wetter   Berlin!  '), { ok: true, slug: 'wetter_berlin' });
  assert.deepEqual(slugifyCapabilityTitle('Größe & Maß'), { ok: true, slug: 'groesse_mass' });
  assert.deepEqual(slugifyCapabilityTitle('Café-Öl'), { ok: true, slug: 'cafe_oel' });
  assert.equal(slugifyCapabilityTitle('___').ok, false);
  const empty = slugifyCapabilityTitle('!!!');
  assert.equal(empty.ok, false);
  const long = slugifyCapabilityTitle('a'.repeat(37));
  assert.equal(long.ok, false);
  assert.deepEqual(slugifyCapabilityTitle('A'.repeat(36)), { ok: true, slug: 'a'.repeat(36) });
});

test('validateCapabilityRules: Entscheidungstabelle (einschraenken, verbieten, Defaults)', () => {
  const allTrue = {
    write: true, confirm: true, ssml: true, askWhenUnsure: true,
    index: true, internet: true, shell: true,
    modes: ['deterministic', 'llm', 'hybrid'],
  };
  const allFalse = {
    write: false, confirm: false, ssml: false, askWhenUnsure: false,
    index: false, internet: false, shell: false,
    modes: ['deterministic'],
  };
  const restrictable = ['write', 'ssml', 'askWhenUnsure', 'index', 'internet', 'shell'] as const;
  for (const key of restrictable) {
    const off = validateCapabilityRules(allTrue, { [key]: false });
    assert.equal(off.ok, true, key);
    if (off.ok) assert.equal(off.rules[key], false, `${key} false erlaubt`);
    const on = validateCapabilityRules(allTrue, { [key]: true });
    assert.equal(on.ok, true, key);
    if (on.ok) assert.equal(on.rules[key], true, `${key} true bei Vorlage true`);
    const forbidden = validateCapabilityRules(allFalse, { [key]: true });
    assert.equal(forbidden.ok, false, `${key} true bei Vorlage false`);
  }
  // Fehlende Angaben = Vorlagen-Defaults.
  const defaults = validateCapabilityRules({ write: false, internet: true, modes: ['hybrid'] }, undefined);
  assert.equal(defaults.ok, true);
  if (defaults.ok) {
    assert.equal(defaults.rules.internet, true);
    assert.equal(defaults.rules.confirm, true);
    assert.deepEqual(defaults.rules.modes, ['hybrid']);
  }
  // confirm: frei waehlbar (keine Sicherheitsgrenze), ein/aus beide erlaubt.
  const confirmOff = validateCapabilityRules({ confirm: true }, { confirm: false });
  assert.equal(confirmOff.ok, true, 'confirm abschalten erlaubt');
  if (confirmOff.ok) assert.equal(confirmOff.rules.confirm, false);
  const confirmOn = validateCapabilityRules({ confirm: false }, { confirm: true });
  assert.equal(confirmOn.ok, true, 'confirm einschalten erlaubt');
  if (confirmOn.ok) assert.equal(confirmOn.rules.confirm, true);
  const confirmDefault = validateCapabilityRules({ confirm: false }, undefined);
  assert.equal(confirmDefault.ok, true);
  if (confirmDefault.ok) assert.equal(confirmDefault.rules.confirm, false, 'fehlend = Vorlage');
  // modes nur Teilmenge der Vorlage; nicht leer, gueltige Werte; kanonisch
  // als Singleton gespeichert (Prioritaet llm > hybrid > deterministic).
  const subset = validateCapabilityRules(allTrue, { modes: ['llm', 'hybrid', 'llm'] });
  assert.equal(subset.ok, true);
  if (subset.ok) assert.deepEqual(subset.rules.modes, ['llm']);
  assert.equal(validateCapabilityRules(allFalse, { modes: ['deterministic'] }).ok, true);
  for (const bad of [{ modes: ['llm'] }, { modes: [] }, { modes: ['frei'] }, { modes: 'llm' }, null, [], 'ja']) {
    assert.equal(validateCapabilityRules(allFalse, bad).ok, false, JSON.stringify(bad));
  }
  for (const bad of [{ write: 'ja' }, { write: 1 }, { confirm: 'ja' }, { unbekannt: true }, { modes: ['llm', 'x'] }]) {
    assert.equal(validateCapabilityRules(allTrue, bad).ok, false, JSON.stringify(bad));
  }
  // Nachfrage-Regeln: Vorlage liefert Vorgabe, Faehigkeit waehlt frei (auch umstellen/leeren).
  const followTemplate = { ...allTrue, followUp: 'yes', followUpKeywords: ['liste', 'aufgaben'] };
  const followDefault = validateCapabilityRules(followTemplate, undefined);
  assert.equal(followDefault.ok, true);
  if (followDefault.ok) {
    assert.equal(followDefault.rules.followUp, 'yes');
    assert.deepEqual(followDefault.rules.followUpKeywords, ['liste', 'aufgaben']);
  }
  for (const followUp of ['inherit', 'yes', 'no', 'llm']) {
    const res = validateCapabilityRules(followTemplate, { followUp });
    assert.equal(res.ok, true, `${followUp} frei waehlbar`);
    if (res.ok) assert.equal(res.rules.followUp, followUp);
  }
  const followNoTemplate = validateCapabilityRules(allFalse, { followUp: 'yes' });
  assert.equal(followNoTemplate.ok, true, 'keine Sicherheitsgrenze: auch gegen Vorlage waehlbar');
  if (followNoTemplate.ok) assert.equal(followNoTemplate.rules.followUp, 'yes');
  const followKw = validateCapabilityRules(followTemplate, { followUpKeywords: [' Neu ', 'NEU', 'Mehr'] });
  assert.equal(followKw.ok, true);
  if (followKw.ok) assert.deepEqual(followKw.rules.followUpKeywords, ['neu', 'mehr']);
  const followCleared = validateCapabilityRules(followTemplate, { followUpKeywords: [] });
  assert.equal(followCleared.ok, true);
  if (followCleared.ok) assert.deepEqual(followCleared.rules.followUpKeywords, []);
  for (const bad of [
    { followUp: 'manchmal' },
    { followUp: true },
    { followUpKeywords: 'liste' },
    { followUpKeywords: [1] },
    { followUpKeywords: ['x'.repeat(61)] },
    { followUpKeywords: Array.from({ length: 51 }, (_, i) => `w${i}`) },
  ]) {
    assert.equal(validateCapabilityRules(followTemplate, bad).ok, false, JSON.stringify(bad).slice(0, 120));
  }
  // ruleDefaults: neue Faehigkeiten starten mit der Voreinstellung, duerfen
  // aber innerhalb der Vorlage (write:true) wieder auf true gestellt werden.
  const withDefaults = validateCapabilityRules(allTrue, undefined, { write: false });
  assert.equal(withDefaults.ok, true);
  if (withDefaults.ok) {
    assert.equal(withDefaults.rules.write, false, 'Default aus');
    assert.equal(withDefaults.rules.confirm, true);
  }
  const enabled = validateCapabilityRules(allTrue, { write: true }, { write: false });
  assert.equal(enabled.ok, true);
  if (enabled.ok) assert.equal(enabled.rules.write, true, 'einschalten erlaubt');
  const otherDefaults = validateCapabilityRules(allTrue, { confirm: false }, { write: false });
  assert.equal(otherDefaults.ok, true);
  if (otherDefaults.ok) {
    assert.equal(otherDefaults.rules.write, false, 'fehlendes Feld erbt Default');
    assert.equal(otherDefaults.rules.confirm, false, 'gesetztes Feld schlaegt Default');
  }
  const defaultsForbidden = validateCapabilityRules(allFalse, undefined, { write: true });
  assert.equal(defaultsForbidden.ok, false, 'Defaults duerfen nicht ueber die Vorlage hinausgehen');
});

test('checkCapabilityNames: exakt, aehnlich, unterscheidbar, Trigger-Gruppen, Schwelle 0.85', () => {
  assert.equal(SIMILARITY_THRESHOLD, 0.85);
  const existing = [
    { kind: 'capability' as const, value: 'Wetter Berlin', id: 'cap_wetter_berlin' },
    { kind: 'action' as const, value: 'wetter_berlin', id: 'wetter_berlin' },
    { kind: 'function' as const, value: 'wetter_berlin' },
    { kind: 'trigger' as const, value: 'wetter heute', owner: 'action:a1' },
    { kind: 'trigger' as const, value: 'statischer trigger', owner: 'action:a2' },
  ];
  const distinct = checkCapabilityNames(
    [{ kind: 'capability', value: 'Wetter Hamburg', id: 'cap_wetter_hamburg' }],
    existing
  );
  assert.deepEqual(distinct.exact, []);
  assert.deepEqual(distinct.similar, [], 'Wetter Berlin/Hamburg sind klar unterscheidbar');
  const exact = checkCapabilityNames(
    [{ kind: 'capability', value: '  wetter, BERLIN! ', id: 'cap_x' }],
    existing
  );
  assert.equal(exact.exact.length, 1);
  assert.equal(exact.similar.length, 0);
  const similar = checkCapabilityNames(
    [{ kind: 'capability', value: 'Weter Berlin', id: 'cap_x' }],
    existing
  );
  assert.equal(similar.exact.length, 0);
  assert.equal(similar.similar.length, 1);
  assert.ok((similar.similar[0]!.score ?? 0) >= 0.85);
  // Trigger im selben Vorgang duerfen aehnlich sein; in fremdem Vorgang nicht.
  const sameOwner = checkCapabilityNames(
    [{ kind: 'trigger', value: 'wetter heute', owner: 'action:a1' }],
    existing
  );
  assert.deepEqual(sameOwner.similar, []);
  const otherOwner = checkCapabilityNames(
    [{ kind: 'trigger', value: 'wetter heut', owner: 'action:b' }],
    existing
  );
  assert.equal(otherOwner.similar.length, 1);
  // Trigger exakt (normalisiert) in anderem Vorgang -> ablehnen.
  const exactTrigger = checkCapabilityNames(
    [{ kind: 'trigger', value: 'Statischer Trigger', owner: 'action:b' }],
    existing
  );
  assert.equal(exactTrigger.exact.length, 1);
  // Technische Namen werden je Tabelle verglichen (Funktion vs Vorgang nicht).
  const cross = checkCapabilityNames([{ kind: 'function', value: 'wetter_berlin' }], existing);
  assert.equal(cross.exact.length, 1);
});

// ---- Vorschau + Anlegen ----

test('Vorschau schreibt nichts und meldet alle Artefakte/Regeln; Anlegen legt Faehigkeit an', async () => {
  installTemplate();
  const body = {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'api.berlin.example' },
    rules: { write: false, internet: false, askWhenUnsure: false, modes: ['hybrid'] },
  };
  const preview = await call('POST', '/admin/api/capabilities/preview', body);
  assert.equal(preview.status, 200, preview.text);
  const pv = preview.json as Record<string, unknown>;
  assert.equal(pv.ok, true);
  assert.equal(pv.title, 'Wetter Berlin');
  assert.equal(pv.slug, 'wetter_berlin');
  assert.equal(pv.id, 'cap_wetter_berlin');
  assert.deepEqual(pv.functions, ['wetter_berlin', 'wetter_berlin_extra']);
  assert.deepEqual(pv.httpConnections, ['wetter_berlin_conn']);
  assert.deepEqual(pv.indexes, ['wetter_berlin_idx']);
  assert.deepEqual(pv.actions, [{ name: 'wetter_berlin', mode: 'deterministic', trigger_phrases: ['wetter wetter_berlin'] }]);
  assert.deepEqual(pv.allowTools, ['fn_wetter_berlin']);
  assert.deepEqual(pv.similar, []);
  assert.equal(pv.confirmRequired, false);
  const rules = pv.rules as Record<string, unknown>;
  assert.equal(rules.write, false);
  assert.equal(rules.internet, false);
  assert.equal(rules.askWhenUnsure, false);
  assert.deepEqual(rules.modes, ['hybrid']);

  // Nichts geschrieben.
  assert.equal(getInstalledPackage('cap_wetter_berlin'), undefined);
  assert.deepEqual(listPackageItems('cap_wetter_berlin'), []);
  assert.equal((getDb().prepare('SELECT count(*) c FROM tpl_functions').get() as { c: number }).c, 0);
  assert.equal((getDb().prepare('SELECT count(*) c FROM actions').get() as { c: number }).c, 0);
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
  assert.equal(getSetting('entity_index_wetter_berlin_idx'), undefined);
  assert.equal(getSetting('agent_tools'), undefined);

  const created = await call('POST', '/admin/api/capabilities', body);
  assert.equal(created.status, 200, created.text);
  const cj = created.json as Record<string, unknown>;
  assert.equal(cj.id, 'cap_wetter_berlin');
  assert.equal(cj.slug, 'wetter_berlin');
  const row = getInstalledPackage('cap_wetter_berlin')!;
  assert.equal(row.kind, 'capability');
  assert.equal(row.template_id, TEMPLATE.id);
  assert.equal(row.title, 'Wetter Berlin');
  assert.equal(row.enabled, 1);
  assert.equal(row.attention, 0);
  assert.equal(row.version, '1.0.0');
  assert.equal(row.source, 'capability');
  assert.deepEqual(JSON.parse(row.rules ?? '{}'), pv.rules);
  assert.equal((JSON.parse(row.params) as Record<string, string>).host, 'api.berlin.example');
  assert.match(row.manifest ?? '', /\$\{cap\}/, 'Snapshot behaelt ${cap}');
  assert.match(row.manifest ?? '', /\$\{host\}/, 'Snapshot behaelt ${host}');
  assert.ok(row.manifest_hash);

  const items = listPackageItems('cap_wetter_berlin');
  assert.deepEqual(
    items.map((i) => `${i.kind}:${i.name}`).sort(),
    [
      'action:wetter_berlin',
      'allowTools:fn_wetter_berlin',
      'function:wetter_berlin_extra',
      'function:wetter_berlin',
      'httpConnection:wetter_berlin_conn',
      'index:entity_index_wetter_berlin_idx',
    ].sort()
  );
  const fn = getDb()
    .prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_berlin'")
    .get() as { template: string };
  assert.match(fn.template, /api\.berlin\.example\/wetter_berlin/);
  const conn = getDb()
    .prepare("SELECT base_url FROM http_connections WHERE name = 'wetter_berlin_conn'")
    .get() as { base_url: string };
  assert.equal(conn.base_url, 'https://api.berlin.example');

  // Liste + Filter.
  const list = await call('GET', '/admin/api/capabilities');
  assert.equal(list.status, 200);
  const caps = (list.json as { capabilities: Record<string, unknown>[] }).capabilities;
  assert.equal(caps.length, 1);
  assert.equal(caps[0]!.id, 'cap_wetter_berlin');
  assert.equal(caps[0]!.title, 'Wetter Berlin');
  assert.equal(caps[0]!.template_id, TEMPLATE.id);
  assert.equal(caps[0]!.kind, 'capability');
  assert.equal(caps[0]!.enabled, true);
  assert.equal(caps[0]!.attention, 0);
  assert.deepEqual(caps[0]!.rules, pv.rules);
  assert.equal(caps[0]!.template_installed, true);
  assert.equal(caps[0]!.template_update_available, false);

  const tplOnly = await call('GET', '/admin/api/packages?kind=template');
  assert.equal(tplOnly.status, 200);
  const tplInstalled = (tplOnly.json as { installed: Record<string, unknown>[] }).installed;
  assert.deepEqual(tplInstalled.map((p) => p.id), [TEMPLATE.id]);
  const capOnly = await call('GET', '/admin/api/packages?kind=capability');
  assert.deepEqual(
    (capOnly.json as { installed: Record<string, unknown>[] }).installed.map((p) => p.id),
    ['cap_wetter_berlin']
  );
  assert.equal((await call('GET', '/admin/api/packages?kind=quatsch')).status, 400);
});

test('Vorschau meldet Fehler (Vorlage/Titel/Regeln/Parameter) ohne zu schreiben', async () => {
  installTemplate();
  const missingTpl = await call('POST', '/admin/api/capabilities/preview', { templateId: 'fehlt', title: 'X' });
  assert.equal(missingTpl.status, 200);
  const mj = missingTpl.json as { ok: boolean; errors: string[] };
  assert.equal(mj.ok, false);
  assert.ok(mj.errors.some((e) => /nicht installiert/.test(e)));

  const wrongKind = await call('POST', '/admin/api/capabilities/preview', { templateId: 'wetter-vorlage', title: '' });
  assert.equal((wrongKind.json as { ok: boolean }).ok, false);
  assert.ok((wrongKind.json as { errors: string[] }).errors.some((e) => /title fehlt/.test(e)));

  const badRules = await call('POST', '/admin/api/capabilities/preview', {
    templateId: 'wetter-vorlage',
    title: 'Wetter Test',
    rules: { write: true },
  });
  assert.equal((badRules.json as { ok: boolean }).ok, false);
  assert.ok((badRules.json as { errors: string[] }).errors.some((e) => /write/.test(e)));

  const badParams = await call('POST', '/admin/api/capabilities/preview', {
    templateId: 'wetter-vorlage',
    title: 'Wetter Test',
    params: 'kaputt',
  });
  assert.equal((badParams.json as { ok: boolean }).ok, false);

  const required = await call('POST', '/admin/api/capabilities/preview', {
    templateId: 'wetter-vorlage',
    title: 'Wetter Test',
    params: { host: '   ' },
  });
  // Template-Default host greift, solange der Parameter default hat.
  assert.equal((required.json as { ok: boolean }).ok, true);

  // Ohne Vorlage: Create liefert 400, nichts geschrieben.
  const create = await call('POST', '/admin/api/capabilities', {
    templateId: 'fehlt',
    title: 'Wetter Test',
  });
  assert.equal(create.status, 400);
  assert.deepEqual(listInstalledPackages().filter((p) => p.kind === 'capability'), []);
});

test('Parameter/Entscheidungen: Randfaelle validieren ohne zu schreiben', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'a.example' },
  });
  assert.equal(created.status, 200, created.text);
  const base = '/admin/api/capabilities/cap_wetter_berlin';

  // Vorschau: Body fehlt/kein Objekt, templateId fehlt, params kein Objekt.
  const notObject = await call('POST', '/admin/api/capabilities/preview', []);
  assert.equal(notObject.status, 200);
  assert.ok((notObject.json as { errors: string[] }).errors.some((e) => /Body muss ein JSON-Objekt sein/.test(e)));
  const noTpl = await call('POST', '/admin/api/capabilities/preview', { title: 'X' });
  assert.ok((noTpl.json as { errors: string[] }).errors.some((e) => /templateId fehlt/.test(e)));

  for (const params of [null, [], 'x']) {
    const r = await call('POST', '/admin/api/capabilities/preview', {
      templateId: TEMPLATE.id,
      title: 'Andere',
      params,
    });
    assert.equal(r.status, 200);
    assert.ok(
      (r.json as { errors: string[] }).errors.some((e) => /params muss ein Objekt sein/.test(e)),
      JSON.stringify(params)
    );
  }
  const objValue = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Andere',
    params: { host: { a: 1 } },
  });
  assert.ok(
    (objValue.json as { errors: string[] }).errors.some((e) => /params\.host muss ein Text- oder Zahlenwert sein/.test(e))
  );
  const mixed = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Andere',
    params: { host: null, extra: 7 },
  });
  assert.equal((mixed.json as { errors: string[] }).errors.some((e) => /params\./.test(e)), false, 'null/extra ok');
  assert.equal((mixed.json as { ok: boolean }).ok, true);

  // PATCH: ungueltige params -> 400, gespeicherte Werte bleiben unveraendert.
  for (const params of [null, [], { host: { a: 1 } }]) {
    const r = await call('PATCH', base, { params });
    assert.equal(r.status, 400, JSON.stringify(params));
  }
  assert.equal(JSON.parse(getInstalledPackage('cap_wetter_berlin')!.params).host, 'a.example');
  const nullPatch = await call('PATCH', base, { params: { host: null } });
  assert.equal(nullPatch.status, 200, nullPatch.text);
  assert.equal(JSON.parse(getInstalledPackage('cap_wetter_berlin')!.params).host, 'a.example');
  const boolPatch = await call('PATCH', base, { params: { host: true } });
  assert.equal(boolPatch.status, 200, boolPatch.text);
  assert.equal(JSON.parse(getInstalledPackage('cap_wetter_berlin')!.params).host, 'true');

  // decisions: ungueltige Werte/Typen -> 400; gueltig (leer/take/keep) -> 200.
  for (const decisions of [
    null,
    [],
    'take',
    { 'function:x': 'egal' },
    { 'function:x': true },
    { 'function:x': null },
  ]) {
    const r = await call('PATCH', base, { decisions });
    assert.equal(r.status, 400, JSON.stringify(decisions));
  }
  for (const decisions of [{}, { 'function:x': 'keep' }, { 'function:x': 'take' }]) {
    const r = await call('PATCH', base, { decisions });
    assert.equal(r.status, 200, JSON.stringify(decisions));
  }
  const emptyTitle = await call('PATCH', base, { title: '   ' });
  assert.equal(emptyTitle.status, 400);
  assert.equal(getInstalledPackage('cap_wetter_berlin')!.title, 'Wetter Berlin');

  // Titel ohne Slug, falsche Art, unlesbares Vorlagen-Manifest -> Fehler in Vorschau.
  const badSlug = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: '!!!',
  });
  assert.ok((badSlug.json as { errors: string[] }).errors.some((e) => /Slug leer/.test(e)));
  installPackage(
    {
      id: 'drv-x',
      version: '1.0.0',
      name: 'Treiber',
      summary: 'S',
      description: 'D',
      servers: [{ name: 'Srv', transport: 'http', url: 'https://mcp.example.org/rpc' }],
    } as never,
    { source: 'import', dangerousAck: true }
  );
  const wrongKind = await call('POST', '/admin/api/capabilities/preview', {
    templateId: 'drv-x',
    title: 'Wetter Test',
  });
  assert.ok((wrongKind.json as { errors: string[] }).errors.some((e) => /keine Vorlage \(kind=driver\)/.test(e)));

  // Fehlende gespeicherte Regeln an der Faehigkeit fallen auf den Snapshot zurueck.
  getDb().prepare("UPDATE packages SET rules = NULL WHERE id = 'cap_wetter_berlin'").run();
  const rulesFallback = await call('PATCH', base, { title: 'Wetter Berlin Zwei' });
  assert.equal(rulesFallback.status, 200, rulesFallback.text);
  assert.ok(getInstalledPackage('cap_wetter_berlin')!.rules);

  // Unlesbares Vorlagen-Manifest wird in der Vorschau gemeldet.
  getDb().prepare("UPDATE packages SET manifest = '{kaputt' WHERE id = ?").run(TEMPLATE.id);
  const brokenTpl = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Kaputte Vorlage',
  });
  assert.ok((brokenTpl.json as { errors: string[] }).errors.some((e) => /Manifest der Vorlage/.test(e)));
});

test('Explizit leere optionale Faehigkeits-Parameter bleiben leer (Create/PATCH); Pflicht, Secret und Template erben weiter', async () => {
  const clearTemplate = {
    id: 'clear-vorlage',
    version: '1.0.0',
    name: 'Clear',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'host', label: 'Host', default: 'api.example.org', required: true },
      { key: 'description', label: 'Beschreibung', required: true, scope: 'capability' },
      { key: 'attribution', label: 'Quellenangabe', default: 'Quelle: Standard', scope: 'capability' },
      { key: 'api_secret', label: 'Secret', type: 'password', secret: true, scope: 'capability' },
    ],
    rules: {
      write: false,
      confirm: true,
      ssml: false,
      askWhenUnsure: true,
      index: false,
      internet: true,
      shell: false,
      modes: ['deterministic'],
    },
    httpConnections: [
      { name: '${cap}_conn', baseUrl: 'https://${host}', headers: { 'X-Secret': '${api_secret}' } },
    ],
    functions: [
      {
        name: '${cap}_run',
        description: '${description}',
        template: "{%- set attribution = '${attribution}' -%}{% if attribution and attribution | trim %}Quelle: {{ attribution }}{% endif %}|${host}",
      },
    ],
    actions: [
      {
        name: '${cap}',
        mode: 'deterministic',
        function_ref: '${cap}_run',
        trigger_phrases: ['${description}'],
        system_prompt: '${attribution}',
        tools: ['fn_${cap}_run'],
      },
    ],
    allowTools: ['fn_${cap}_run'],
  };
  installTemplate(clearTemplate, { host: 'api.example.org' });

  // Vorschau: Default-Quelle wird eingesetzt, explizit leere attribution nicht.
  const previewDefault = await call('POST', '/admin/api/capabilities/preview', {
    templateId: clearTemplate.id,
    title: 'Wetter Default',
    params: { description: 'Wetter' },
  });
  assert.equal(previewDefault.status, 200, previewDefault.text);
  const pd = previewDefault.json as { ok: boolean; actions: { system_prompt?: string }[] };
  assert.equal(pd.ok, true);
  assert.equal(pd.actions[0]!.system_prompt, 'Quelle: Standard');

  const previewEmpty = await call('POST', '/admin/api/capabilities/preview', {
    templateId: clearTemplate.id,
    title: 'Wetter Leer',
    params: { description: 'Wetter', attribution: '', host: '' },
  });
  assert.equal(previewEmpty.status, 200, previewEmpty.text);
  const pe = previewEmpty.json as { ok: boolean; actions: { system_prompt?: string }[] };
  assert.equal(pe.ok, true);
  assert.equal('system_prompt' in pe.actions[0]!, false, 'leere attribution ergibt keine Quellenzeile in der Vorschau');

  // Pflichtfeld leer bleibt Fehler.
  const requiredPreview = await call('POST', '/admin/api/capabilities/preview', {
    templateId: clearTemplate.id,
    title: 'Wetter Pflicht',
    params: { description: '', attribution: '' },
  });
  assert.equal(requiredPreview.status, 200);
  assert.equal((requiredPreview.json as { ok: boolean }).ok, false);
  assert.ok((requiredPreview.json as { errors: string[] }).errors.some((e) => /erforderlich/.test(e)));
  const requiredCreate = await call('POST', '/admin/api/capabilities', {
    templateId: clearTemplate.id,
    title: 'Wetter Pflicht',
    params: { description: '', attribution: '' },
  });
  assert.equal(requiredCreate.status, 400);
  assert.equal(getInstalledPackage('cap_wetter_pflicht'), undefined);

  // Anlegen mit attribution:"" speichert leer; Template-Parameter host erbt Paketwert.
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: clearTemplate.id,
    title: 'Wetter Leer',
    params: { description: 'Wetter', attribution: '', host: '' },
  });
  assert.equal(created.status, 200, created.text);
  const base = '/admin/api/capabilities/cap_wetter_leer';
  const stored = JSON.parse(getInstalledPackage('cap_wetter_leer')!.params) as Record<string, string>;
  assert.equal(stored.attribution, '');
  assert.equal(stored.host, 'api.example.org');
  const fnRow = getDb()
    .prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_leer_run'")
    .get() as { template: string };
  assert.match(fnRow.template, /set attribution = ''/);
  assert.match(fnRow.template, /\|api\.example\.org$/);
  assert.equal(
    (getDb().prepare("SELECT system_prompt FROM actions WHERE name = 'wetter_leer'").get() as { system_prompt: string | null }).system_prompt ?? '',
    ''
  );

  // PATCH ohne attribution behaelt den leeren Wert.
  const keepEmpty = await call('PATCH', base, { params: { description: 'Wetter neu' } });
  assert.equal(keepEmpty.status, 200, keepEmpty.text);
  assert.equal((JSON.parse(getInstalledPackage('cap_wetter_leer')!.params) as Record<string, string>).attribution, '');

  // PATCH attribution setzt und leert dauerhaft.
  const setAttr = await call('PATCH', base, { params: { attribution: 'Eigene Quelle' } });
  assert.equal(setAttr.status, 200, setAttr.text);
  assert.equal((JSON.parse(getInstalledPackage('cap_wetter_leer')!.params) as Record<string, string>).attribution, 'Eigene Quelle');
  assert.equal(
    (getDb().prepare("SELECT system_prompt FROM actions WHERE name = 'wetter_leer'").get() as { system_prompt: string | null }).system_prompt,
    'Eigene Quelle'
  );
  const clearAttr = await call('PATCH', base, { params: { attribution: '' } });
  assert.equal(clearAttr.status, 200, clearAttr.text);
  assert.equal((JSON.parse(getInstalledPackage('cap_wetter_leer')!.params) as Record<string, string>).attribution, '');
  assert.equal(
    (getDb().prepare("SELECT system_prompt FROM actions WHERE name = 'wetter_leer'").get() as { system_prompt: string | null }).system_prompt ?? '',
    ''
  );

  // Leerer Secret-Wert behaelt das gespeicherte Secret (Capability-Parameter).
  const secretCreated = await call('POST', '/admin/api/capabilities', {
    templateId: clearTemplate.id,
    title: 'Secret Clear',
    params: { description: 'Secret', attribution: '', api_secret: 'geheim-1' },
  });
  assert.equal(secretCreated.status, 200, secretCreated.text);
  const header = () =>
    (getDb()
      .prepare("SELECT headers FROM http_connections WHERE name = 'secret_clear_conn'")
      .get() as { headers: string }).headers;
  assert.match(header(), /geheim-1/);
  const emptySecret = await call('PATCH', '/admin/api/capabilities/cap_secret_clear', {
    params: { api_secret: '' },
  });
  assert.equal(emptySecret.status, 200, emptySecret.text);
  assert.match(header(), /geheim-1/);
  const noSecret = await call('PATCH', '/admin/api/capabilities/cap_secret_clear', {
    params: { attribution: '' },
  });
  assert.equal(noSecret.status, 200, noSecret.text);
  assert.match(header(), /geheim-1/);
});

test('Portainer: base_url/api_key/endpoint_id sind Faehigkeits-Parameter (Install, Pflicht, Default, Override)', async () => {
  const root = resolve(process.env.PACKAGES_DIR ?? '../packages');
  const manifest = JSON.parse(
    readFileSync(resolve(root, 'de/portainer/manifest.json'), 'utf8'),
  ) as Record<string, unknown>;
  installTemplate(manifest, {
    base_url: 'http://portainer.local:9000',
    api_key: 'synthetic-key',
    endpoint_id: '5',
  });
  const pkg = getInstalledPackage('portainer')!;
  const stored = JSON.parse(pkg.params) as Record<string, string>;
  assert.deepEqual(stored, {}, 'Vorlagen-Install speichert keine Portainer-Parameter');
  assert.match(pkg.manifest ?? '', /\$\{base_url\}/, 'Vorlagen-Manifest behaelt ${base_url} literal');
  assert.match(pkg.manifest ?? '', /\$\{api_key\}/, 'Vorlagen-Manifest behaelt ${api_key} literal');
  assert.match(pkg.manifest ?? '', /\$\{endpoint_id\}/, 'Vorlagen-Manifest behaelt ${endpoint_id} literal');

  // Pflichtfelder base_url und api_key fehlen -> 400, nichts geschrieben.
  for (const missing of ['base_url', 'api_key'] as const) {
    const res = await call('POST', '/admin/api/capabilities', {
      templateId: 'portainer',
      title: `Portainer Ohne ${missing}`,
      params:
        missing === 'base_url'
          ? { api_key: 'synthetic-key' }
          : { base_url: 'https://portainer.example.com:9443' },
    });
    assert.equal(res.status, 400, `${missing}: ${res.text}`);
    assert.match(String((res.json as Record<string, unknown>).error), /ist erforderlich/, `${missing}: Pflichtfeldfehler`);
    assert.equal(getInstalledPackage(`cap_portainer_ohne_${missing}`), undefined, `${missing}: nichts geschrieben`);
  }

  const base = 'https://portainer.example.com:9443';
  const create = async (title: string, params: Record<string, string>) => {
    const res = await call('POST', '/admin/api/capabilities', {
      templateId: 'portainer',
      title,
      params: { base_url: base, api_key: 'synthetic-key', ...params },
    });
    assert.equal(res.status, 200, `${title}: ${res.text}`);
    assert.equal(res.text.includes('synthetic-key'), false, `${title}: Antwort leakt kein Secret`);
    const slug = title.toLowerCase().replace(/\s+/g, '_');
    const row = getInstalledPackage(`cap_${slug}`)!;
    const values = JSON.parse(row.params) as Record<string, string>;
    const fn = getDb()
      .prepare('SELECT template FROM tpl_functions WHERE name = ?')
      .get(`${slug}_containers`) as { template: string };
    const conn = getDb()
      .prepare('SELECT base_url, headers, allow_private FROM http_connections WHERE name = ?')
      .get(`${slug}_api`) as { base_url: string; headers: string; allow_private: number };
    const action = getDb()
      .prepare('SELECT mode, trigger_phrases FROM actions WHERE name = ?')
      .get(slug) as { mode: string; trigger_phrases: string };
    return { values, template: fn.template, conn, action, snapshot: row.manifest ?? '', res: res.text };
  };

  const def = await create('Portainer Default', {});
  assert.equal(def.values.base_url, base, 'base_url wird in der Faehigkeit gespeichert');
  assert.equal(def.values.api_key, '(gesetzt)', 'api_key wird maskiert gespeichert');
  assert.equal(def.values.endpoint_id, '1', 'ohne Angabe greift Default 1');
  assert.equal(def.action.mode, 'llm', 'LLM-Vorgang ist fest');
  assert.deepEqual(
    JSON.parse(def.action.trigger_phrases) as string[],
    [
      'portainer',
      'portainer status',
      'portainer systemstatus',
      'welche container laufen',
      'welche container gibt es',
      'container status',
      'welche images gibt es',
      'images liste',
      'welche stacks gibt es',
      'stacks status',
      'welche endpoints gibt es',
      'portainer container',
      'portainer images',
      'portainer stacks',
      'portainer endpoints',
    ],
    'ohne Angabe greifen die bisherigen Default-Ausloeser',
  );
  assert.equal(def.conn.base_url, base, 'Verbindung enthaelt die substituierte URL');
  assert.match(def.conn.headers, /X-API-Key/, 'Verbindung enthaelt den X-API-Key-Header');
  assert.match(def.conn.headers, /synthetic-key/, 'Header enthaelt den substituierten API-Key');
  assert.equal(def.conn.allow_private, 0, 'oeffentliche URL ohne LAN-Freigabe');
  assert.match(def.template, /\(args\.endpoint or 1\)/);
  assert.doesNotMatch(def.template, /\$\{endpoint_id\}/);
  assert.doesNotMatch(def.snapshot, /synthetic-key/, 'Snapshot enthaelt keinen Klartext-Key');
  assert.equal(def.res.length > 0, true, 'Anlegen liefert eine Antwort');

  const cfg = await call('GET', '/admin/api/packages/cap_portainer_default/config');
  assert.equal(cfg.status, 200, cfg.text);
  assert.equal(cfg.text.includes('synthetic-key'), false, 'Config gibt das Secret nicht preis');
  const cfgValues = (cfg.json as { values: Record<string, string> }).values;
  assert.equal(cfgValues.base_url, base);
  assert.equal(cfgValues.api_key, '(gesetzt)');
  assert.equal(cfgValues.endpoint_id, '1');

  // Leerer Secret-Wert beim Bearbeiten behaelt das gespeicherte Secret.
  const patched = await call('PATCH', '/admin/api/capabilities/cap_portainer_default', {
    params: { api_key: '' },
  });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.text.includes('synthetic-key'), false);
  const connAfter = getDb()
    .prepare('SELECT headers FROM http_connections WHERE name = ?')
    .get('portainer_default_api') as { headers: string };
  assert.equal(connAfter.headers, def.conn.headers, 'leerer Secret-Wert laesst den Header unveraendert');

  // Ausloeser sind pro Faehigkeit konfigurierbar: eine zweite Instanz mit
  // disjunkten Ausloesern ist neben der ersten erlaubt, exakt gleiche
  // Ausloeser kollidieren (409) und schreiben nichts.
  const custom = await create('Portainer Zwei', {
    endpoint_id: '2',
    triggers: 'portainer zwei, container zwei, images zwei',
  });
  assert.equal(custom.values.endpoint_id, '2', 'explizite Endpoint-ID wird gespeichert');
  assert.equal(
    custom.values.triggers,
    'portainer zwei, container zwei, images zwei',
    'eigene Ausloeser werden gespeichert',
  );
  assert.deepEqual(
    JSON.parse(custom.action.trigger_phrases) as string[],
    ['portainer zwei', 'container zwei', 'images zwei'],
    'eigene Ausloeser werden fuer den Vorgang getrennt',
  );
  assert.match(custom.template, /\(args\.endpoint or 2\)/);

  const collision = await call('POST', '/admin/api/capabilities', {
    templateId: 'portainer',
    title: 'Portainer Kollision',
    params: { base_url: base, api_key: 'synthetic-key' },
  });
  assert.equal(collision.status, 409, collision.text);
  assert.equal(getInstalledPackage('cap_portainer_kollision'), undefined, 'Kollision schreibt nichts');

  // Vor dem Default-Ausloeser-Anlegen die bestehende Faehigkeit entfernen,
  // damit der Endpoint-Default isoliert geprueft wird.
  for (const slug of ['portainer_default', 'portainer_zwei']) {
    const del = await call('DELETE', `/admin/api/capabilities/cap_${slug}`);
    assert.equal(del.status, 200, del.text);
  }
  const empty = await create('Portainer Leer', { endpoint_id: '' });
  assert.equal(empty.values.endpoint_id, '1', 'leerer Pflichtwert faellt auf Default 1 zurueck');
  assert.match(empty.template, /\(args\.endpoint or 1\)/);
  assert.doesNotMatch(empty.template, /\(args\.endpoint or \)/);
});

test('Portainer: LAN-URL braucht Haken und Ack, Loopback ist gesperrt', async () => {
  const root = resolve(process.env.PACKAGES_DIR ?? '../packages');
  const manifest = JSON.parse(
    readFileSync(resolve(root, 'de/portainer/manifest.json'), 'utf8'),
  ) as Record<string, unknown>;
  installTemplate(manifest, {});

  // Oeffentliche URL braucht keinen Haken und kein Ack.
  const publicPreview = await call('POST', '/admin/api/capabilities/preview', {
    templateId: 'portainer',
    title: 'Portainer Public',
    params: { base_url: 'https://portainer.example.com:9443', api_key: 'pub-key' },
  });
  assert.equal(publicPreview.status, 200, publicPreview.text);
  const publicPv = publicPreview.json as Record<string, unknown>;
  assert.equal(publicPv.ok, true, publicPreview.text);
  assert.equal(publicPv.dangerous, false);
  assert.deepEqual(publicPv.connections, [
    { name: 'portainer_public_api', baseUrl: 'https://portainer.example.com:9443', allowPrivate: false },
  ]);

  // Private LAN-URL ohne Haken -> abgelehnt, nichts geschrieben.
  const lan = 'http://192.168.1.10:9000';
  const lanBase = {
    templateId: 'portainer',
    title: 'Portainer Lan',
    params: { base_url: lan, api_key: 'lan-key' },
  };
  const noHaken = await call('POST', '/admin/api/capabilities', lanBase);
  assert.equal(noHaken.status, 400, noHaken.text);
  assert.match(String((noHaken.json as Record<string, unknown>).error), /LAN-Freigabe|allowPrivate/);
  assert.equal(getInstalledPackage('cap_portainer_lan'), undefined, 'ohne Haken nichts geschrieben');

  // Mit Haken ohne Ack -> dangerous_ack, nichts geschrieben.
  const withHaken = { ...lanBase, allowPrivate: ['base_url'] };
  const preview = await call('POST', '/admin/api/capabilities/preview', withHaken);
  assert.equal(preview.status, 200, preview.text);
  const pv = preview.json as Record<string, unknown>;
  assert.equal(pv.ok, true, preview.text);
  assert.equal(pv.dangerous, true);
  assert.deepEqual(pv.connections, [
    { name: 'portainer_lan_api', baseUrl: lan, allowPrivate: true },
  ]);
  const denied = await call('POST', '/admin/api/capabilities', withHaken);
  assert.equal(denied.status, 400, denied.text);
  assert.equal((denied.json as Record<string, unknown>).code, 'dangerous_ack');
  assert.equal(getInstalledPackage('cap_portainer_lan'), undefined, 'ohne Ack nichts geschrieben');

  // Mit Haken + Ack -> Verbindung allow_private=1, Config kennt die LAN-Freigabe.
  const created = await call('POST', '/admin/api/capabilities', { ...withHaken, dangerousAck: true });
  assert.equal(created.status, 200, created.text);
  assert.equal(created.text.includes('lan-key'), false, 'Antwort leakt kein Secret');
  const conn = getDb()
    .prepare('SELECT base_url, headers, allow_private FROM http_connections WHERE name = ?')
    .get('portainer_lan_api') as { base_url: string; headers: string; allow_private: number };
  assert.equal(conn.base_url, lan);
  assert.equal(conn.allow_private, 1);
  assert.match(conn.headers, /lan-key/);
  const cfg = await call('GET', '/admin/api/packages/cap_portainer_lan/config');
  assert.equal(cfg.status, 200, cfg.text);
  assert.equal(cfg.text.includes('lan-key'), false, 'Config leakt kein Secret');
  const cfgBody = cfg.json as { allowPrivate?: unknown; values?: Record<string, string> };
  assert.deepEqual(cfgBody.allowPrivate, ['base_url']);
  assert.equal((cfgBody.values as Record<string, string>).api_key, '(gesetzt)');
  assert.equal((cfgBody.values as Record<string, string>).base_url, lan);

  // Leerer Secret-Wert beim Bearbeiten behaelt das gespeicherte Secret.
  const patched = await call('PATCH', '/admin/api/capabilities/cap_portainer_lan', {
    params: { api_key: '' },
  });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.text.includes('lan-key'), false);
  const connAfter = getDb()
    .prepare('SELECT headers FROM http_connections WHERE name = ?')
    .get('portainer_lan_api') as { headers: string };
  assert.equal(connAfter.headers, conn.headers, 'leerer Secret-Wert laesst den Header unveraendert');

  // Loopback/localhost wird auch mit Haken und Ack abgelehnt.
  for (const [title, url] of [
    ['Portainer Loopback', 'http://127.0.0.1:9000'],
    ['Portainer Localhost', 'http://localhost:9000'],
  ] as const) {
    const res = await call('POST', '/admin/api/capabilities', {
      templateId: 'portainer',
      title,
      params: { base_url: url, api_key: 'loop-key' },
      allowPrivate: ['base_url'],
      dangerousAck: true,
    });
    assert.equal(res.status, 400, `${url}: ${res.text}`);
    assert.match(String((res.json as Record<string, unknown>).error), /Loopback|Metadaten/);
  }
  assert.equal(
    (getDb().prepare('SELECT count(*) c FROM http_connections WHERE base_url LIKE ?').get('http://127.%') as { c: number }).c,
    0,
    'Loopback-Verbindung nicht geschrieben',
  );
});

test('Regeln per API: einschraenken erlaubt, verbieten/ungueltig 400, fehlend = Vorlage', async () => {
  installTemplate();
  for (const rules of [
    { write: true },
    { ssml: true },
    { index: true },
    { shell: true },
    { modes: ['llm'] },
    { modes: [] },
    { modes: 'hybrid' },
    { write: 'ja' },
    { unbekannt: true },
  ]) {
    const res = await call('POST', '/admin/api/capabilities', {
      templateId: TEMPLATE.id,
      title: 'Wetter Regeln',
      rules,
    });
    assert.equal(res.status, 400, `${JSON.stringify(rules)}: ${res.text}`);
    assert.equal(getInstalledPackage('cap_wetter_regeln'), undefined);
  }
  const ok = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Regeln',
    rules: { internet: false, askWhenUnsure: false, modes: ['deterministic'] },
  });
  assert.equal(ok.status, 200, ok.text);
  const stored = JSON.parse(getInstalledPackage('cap_wetter_regeln')!.rules ?? '{}') as Record<string, unknown>;
  assert.equal(stored.internet, false);
  assert.equal(stored.askWhenUnsure, false);
  assert.equal(stored.confirm, true, 'fehlend = Vorlage');
  assert.equal(stored.write, false);
  assert.deepEqual(stored.modes, ['deterministic']);

  // confirm ist frei waehlbar (Vorlage true -> false erlaubt, PATCH ebenso).
  const confirmOff = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Licht Confirm',
    rules: { confirm: false },
  });
  assert.equal(confirmOff.status, 200, confirmOff.text);
  const confirmStored = JSON.parse(getInstalledPackage('cap_licht_confirm')!.rules ?? '{}') as Record<string, unknown>;
  assert.equal(confirmStored.confirm, false);
  const confirmOn = await call('PATCH', '/admin/api/capabilities/cap_licht_confirm', {
    rules: { confirm: true },
  });
  assert.equal(confirmOn.status, 200, confirmOn.text);
  const confirmOnStored = JSON.parse(getInstalledPackage('cap_licht_confirm')!.rules ?? '{}') as Record<string, unknown>;
  assert.equal(confirmOnStored.confirm, true);

  const defaults = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Default',
  });
  assert.equal(defaults.status, 200, defaults.text);
  const defRules = normalizeRules(JSON.parse(getInstalledPackage('cap_wetter_default')!.rules ?? '{}'));
  assert.equal(defRules.ok, true);
  if (defRules.ok) {
    assert.equal(defRules.rules.internet, true);
    assert.equal(defRules.rules.askWhenUnsure, true);
    // API-Default: fehlendes rules.modes ergibt deterministic (Opt-in hybrid).
    assert.deepEqual(defRules.rules.modes, ['deterministic']);
    assert.equal(defRules.rules.followUp, 'inherit');
    assert.deepEqual(defRules.rules.followUpKeywords, []);
  }
  // Nachfrage-Regeln ueber die API: frei waehlbar, in Vorschau/Anlegen/PATCH gespeichert.
  const followPreview = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Wetter Nachfrage',
    rules: { followUp: 'yes', followUpKeywords: [' Liste ', 'mehr', 'MEHR'] },
  });
  assert.equal(followPreview.status, 200, followPreview.text);
  const fp = followPreview.json as { rules: Record<string, unknown> };
  assert.equal(fp.rules.followUp, 'yes');
  assert.deepEqual(fp.rules.followUpKeywords, ['liste', 'mehr']);
  const followOk = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Nachfrage',
    rules: { followUp: 'llm', followUpKeywords: ['liste', 'mehr'] },
  });
  assert.equal(followOk.status, 200, followOk.text);
  const followPatch = await call('PATCH', '/admin/api/capabilities/cap_wetter_nachfrage', {
    rules: { followUp: 'no', followUpKeywords: [] },
  });
  assert.equal(followPatch.status, 200, followPatch.text);
  const storedFollow = normalizeRules(JSON.parse(getInstalledPackage('cap_wetter_nachfrage')!.rules ?? '{}'));
  assert.equal(storedFollow.ok, true);
  if (storedFollow.ok) {
    assert.equal(storedFollow.rules.followUp, 'no');
    assert.deepEqual(storedFollow.rules.followUpKeywords, []);
  }
  for (const rules of [{ followUp: 'manchmal' }, { followUpKeywords: 'liste' }, { followUpKeywords: ['x'.repeat(61)] }]) {
    const res = await call('PATCH', '/admin/api/capabilities/cap_wetter_nachfrage', { rules });
    assert.equal(res.status, 400, JSON.stringify(rules));
  }
});

// ---- Kollisionen und Aehnlichkeit ----

test('ID-/Titel-Kollision -> 409 ohne Fremdschaden; exakter Titel normalisiert abgelehnt', async () => {
  installTemplate();
  const first = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'a.example' },
  });
  assert.equal(first.status, 200, first.text);
  const beforeRow = getInstalledPackage('cap_wetter_berlin');
  const beforeItems = listPackageItems('cap_wetter_berlin');

  const duplicate = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'wetter, BERLIN!',
    params: { host: 'b.example' },
  });
  assert.equal(duplicate.status, 409);
  const dj = duplicate.json as { collisions: string[]; exact: unknown[] };
  assert.ok(dj.collisions.some((c) => /bereits vergeben/.test(c)));
  assert.ok(dj.exact.length >= 1);
  assert.deepEqual(getInstalledPackage('cap_wetter_berlin'), beforeRow);
  assert.deepEqual(listPackageItems('cap_wetter_berlin'), beforeItems);
  assert.equal(
    (getDb().prepare("SELECT base_url FROM http_connections WHERE name = 'wetter_berlin_conn'").get() as { base_url: string }).base_url,
    'https://a.example'
  );
});

test('Fremde Zeilen werden bei Anlage nie ueberschrieben oder geteilt (409)', async () => {
  installTemplate(STATIC_TEMPLATE, {});
  const db = getDb();
  db.prepare("INSERT INTO tpl_functions (name, template) VALUES ('neu_f', 'LOKAL')").run();
  db.prepare("INSERT INTO actions (name, mode, trigger_phrases, enabled) VALUES ('neu_a', 'llm', '[\"fremd\"]', 1)").run();
  const before = db.prepare("SELECT * FROM tpl_functions WHERE name = 'neu_f'").get();
  const collision = await call('POST', '/admin/api/capabilities', {
    templateId: STATIC_TEMPLATE.id,
    title: 'Neu',
  });
  assert.equal(collision.status, 409, collision.text);
  const cj = collision.json as { collisions: string[] };
  assert.ok(cj.collisions.some((c) => /function:neu_f/.test(c)));
  assert.ok(cj.collisions.some((c) => /action:neu_a/.test(c)));
  assert.deepEqual(db.prepare("SELECT * FROM tpl_functions WHERE name = 'neu_f'").get(), before);
  assert.equal(getInstalledPackage('cap_neu'), undefined);
  assert.deepEqual(listPackageItems('cap_neu'), []);
  assert.equal(getSetting('agent_tools'), undefined);

  // Titel exakt gegen eine bestehende Faehigkeit mit anderer ID.
  installTemplate();
  db.prepare("INSERT INTO packages (id, version, source, manifest, manifest_hash, enabled, kind, template_id, title, rules) VALUES ('cap_fremd', '1.0.0', 'capability', '{}', 'h', 1, 'capability', 'x', 'Wetter Berlin', '{}')").run();
  const titleClash = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
  });
  // ID-Kollision cap_wetter_berlin existiert nicht, aber Titel kollidiert.
  assert.equal(titleClash.status, 409);
  assert.ok((titleClash.json as { exact: unknown[] }).exact.length >= 1);
  assert.equal(getInstalledPackage('cap_wetter_berlin'), undefined);
});

test('Trigger-Kollision -> 409 ohne Fremdschaden', async () => {
  installTemplate(TRIGGER_TEMPLATE, {});
  const db = getDb();
  db.prepare(
    "INSERT INTO actions (name, mode, trigger_phrases, enabled) VALUES ('bestehend', 'llm', ?, 1)"
  ).run(JSON.stringify(['Statischer, Trigger!']));
  const before = db.prepare("SELECT * FROM actions WHERE name = 'bestehend'").get();
  const res = await call('POST', '/admin/api/capabilities', {
    templateId: TRIGGER_TEMPLATE.id,
    title: 'Neue Faehigkeit',
  });
  assert.equal(res.status, 409);
  assert.ok((res.json as { exact: unknown[] }).exact.some((m) => (m as { kind: string }).kind === 'trigger'));
  assert.deepEqual(db.prepare("SELECT * FROM actions WHERE name = 'bestehend'").get(), before);
  assert.equal(getInstalledPackage('cap_neue_faehigkeit'), undefined);
  assert.deepEqual(db.prepare("SELECT * FROM actions WHERE name = 'neue_faehigkeit_trig'").all(), []);
});

test('Aehnlichkeit: Warnung + confirmSimilar; klar unterscheidbar ohne Warnung', async () => {
  installTemplate();
  assert.equal(
    (
      await call('POST', '/admin/api/capabilities', {
        templateId: TEMPLATE.id,
        title: 'Wetter Berlin',
        params: { host: 'berlin.example' },
      })
    ).status,
    200
  );
  const preview = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Weter Berlin',
    params: { host: 'weter.example' },
  });
  assert.equal(preview.status, 200);
  const pj = preview.json as { ok: boolean; confirmRequired: boolean; similar: Record<string, unknown>[] };
  assert.equal(pj.ok, true);
  assert.equal(pj.confirmRequired, true);
  assert.ok(pj.similar.some((m) => m.existingKind === 'capability' && m.existingValue === 'Wetter Berlin'));
  assert.equal(getInstalledPackage('cap_weter_berlin'), undefined);

  const blocked = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Weter Berlin',
    params: { host: 'weter.example' },
  });
  assert.equal(blocked.status, 409);
  assert.equal((blocked.json as { needsConfirmation: boolean }).needsConfirmation, true);
  assert.ok((blocked.json as { similar: unknown[] }).similar.length >= 1);
  assert.equal(getInstalledPackage('cap_weter_berlin'), undefined);

  const confirmed = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Weter Berlin',
    params: { host: 'weter.example' },
    confirmSimilar: true,
  });
  assert.equal(confirmed.status, 200, confirmed.text);

  // Klar unterscheidbarer Name (gleicher Anfang) ohne Warnung.
  const hamburgPreview = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Wetter Hamburg',
    params: { host: 'hamburg.example' },
  });
  const hj = hamburgPreview.json as { ok: boolean; confirmRequired: boolean; similar: unknown[] };
  assert.equal(hj.ok, true);
  assert.equal(hj.confirmRequired, false);
  assert.deepEqual(hj.similar, []);
  const hamburg = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Hamburg',
    params: { host: 'hamburg.example' },
  });
  assert.equal(hamburg.status, 200, hamburg.text);
  // Unterschiedliche technische Namen, Berlin unveraendert.
  assert.ok(getInstalledPackage('cap_wetter_hamburg'));
  assert.ok(getFunctionByName('wetter_hamburg'));
  assert.ok(getFunctionByName('wetter_berlin'));
  assert.equal(
    (getDb().prepare("SELECT base_url FROM http_connections WHERE name = 'wetter_hamburg_conn'").get() as { base_url: string }).base_url,
    'https://hamburg.example'
  );
  assert.equal(
    (getDb().prepare("SELECT base_url FROM http_connections WHERE name = 'wetter_berlin_conn'").get() as { base_url: string }).base_url,
    'https://berlin.example'
  );
});

// ---- Bearbeiten / Umbenennen ----

test('Bearbeiten: Parameter, lokal geaendertes Item bleibt (kept), Umbenennen haelt ID/Slug', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'alt.example' },
  });
  assert.equal(created.status, 200, created.text);
  const oldHash = getInstalledPackage('cap_wetter_berlin')!.manifest_hash;
  const installedAt = getInstalledPackage('cap_wetter_berlin')!.installed_at;
  getDb().prepare("UPDATE tpl_functions SET template = 'LOKAL' WHERE name = 'wetter_berlin'").run();

  const patched = await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', {
    params: { host: 'neu.example' },
  });
  assert.equal(patched.status, 200, patched.text);
  const pj = patched.json as {
    id: string;
    slug: string;
    report: { kept: string[]; updated: string[]; conflicts: string[] };
    manifestHash: string;
    restartRequired: boolean;
  };
  assert.equal(pj.id, 'cap_wetter_berlin');
  assert.equal(pj.slug, 'wetter_berlin');
  assert.ok(pj.report.kept.includes('function:wetter_berlin'));
  assert.ok(pj.report.conflicts.includes('function:wetter_berlin'));
  assert.ok(pj.report.updated.includes('httpConnection:wetter_berlin_conn'));
  assert.equal(pj.restartRequired, false);
  assert.notEqual(pj.manifestHash, oldHash);
  assert.equal(
    (getDb().prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_berlin'").get() as { template: string }).template,
    'LOKAL'
  );
  assert.equal(
    (getDb().prepare("SELECT base_url FROM http_connections WHERE name = 'wetter_berlin_conn'").get() as { base_url: string }).base_url,
    'https://neu.example'
  );
  const row = getInstalledPackage('cap_wetter_berlin')!;
  assert.equal(row.version, '1.0.0');
  assert.equal(row.source, 'capability');
  assert.equal(row.installed_at, installedAt);
  assert.equal((JSON.parse(row.params) as Record<string, string>).host, 'neu.example');
  assert.match(row.manifest ?? '', /\$\{cap\}/);
  assert.match(row.manifest ?? '', /\$\{host\}/);

  // Regeln aendern (nur einschraenken erlaubt); ungueltig -> 400.
  const badRules = await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', { rules: { write: true } });
  assert.equal(badRules.status, 400);
  const goodRules = await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', {
    rules: { internet: false, modes: ['deterministic'] },
  });
  assert.equal(goodRules.status, 200, goodRules.text);
  const gr = JSON.parse(getInstalledPackage('cap_wetter_berlin')!.rules ?? '{}') as Record<string, unknown>;
  assert.equal(gr.internet, false);
  assert.deepEqual(gr.modes, ['deterministic']);

  // Umbenennen: ID/Slug und technische Namen bleiben, Titel/Snapshot aendern.
  const beforeItems = listPackageItems('cap_wetter_berlin').map((i) => `${i.kind}:${i.name}`).sort();
  const renamed = await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', { title: 'Wetter Berlin Neu' });
  assert.equal(renamed.status, 200, renamed.text);
  assert.equal((renamed.json as { id: string }).id, 'cap_wetter_berlin');
  assert.equal((renamed.json as { slug: string }).slug, 'wetter_berlin');
  const rowAfter = getInstalledPackage('cap_wetter_berlin')!;
  assert.equal(rowAfter.title, 'Wetter Berlin Neu');
  assert.match(rowAfter.manifest ?? '', /"name":"Wetter Berlin Neu"/);
  assert.match(rowAfter.manifest ?? '', /\$\{cap\}/);
  assert.deepEqual(listPackageItems('cap_wetter_berlin').map((i) => `${i.kind}:${i.name}`).sort(), beforeItems);
  assert.ok(getFunctionByName('wetter_berlin'));

  // Umbenennen auf exakt vorhandenen Namen -> 409; aehnlich -> confirmSimilar.
  await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Hamburg',
    params: { host: 'hamburg.example' },
  });
  const clash = await call('PATCH', '/admin/api/capabilities/cap_wetter_hamburg', { title: 'wetter, berlin neu!' });
  assert.equal(clash.status, 409);
  const sim = await call('PATCH', '/admin/api/capabilities/cap_wetter_hamburg', { title: 'Wetter Berlin Ne' });
  assert.equal(sim.status, 409);
  assert.equal((sim.json as { needsConfirmation: boolean }).needsConfirmation, true);
  const simOk = await call('PATCH', '/admin/api/capabilities/cap_wetter_hamburg', {
    title: 'Wetter Berlin Ne',
    confirmSimilar: true,
  });
  assert.equal(simOk.status, 200, simOk.text);
  assert.equal(getInstalledPackage('cap_wetter_hamburg')!.title, 'Wetter Berlin Ne');
  assert.equal(getInstalledPackage('cap_wetter_hamburg')!.id, 'cap_wetter_hamburg');

  // Optimistische Hash-Sperre optional.
  const stale = await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', {
    title: 'Egal',
    expectedManifestHash: 'veraltet',
  });
  assert.equal(stale.status, 409);
  const unknown = await call('PATCH', '/admin/api/capabilities/cap_fehlt', { title: 'X' });
  assert.equal(unknown.status, 404);
  const notCap = await call('PATCH', `/admin/api/capabilities/${TEMPLATE.id}`, { title: 'X' });
  assert.equal(notCap.status, 409);
});

test('Bearbeiten nutzt den gespeicherten Snapshot, nie ein Vorlagen-Update', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'v1.example' },
  });
  assert.equal(created.status, 200, created.text);

  // Vorlage auf v2 aktualisieren: andere Templates/Regeln, neue Version.
  const updatedTemplate = {
    ...TEMPLATE,
    version: '2.0.0',
    rules: { ...TEMPLATE.rules, write: true, ssml: true },
    functions: [
      { name: '${cap}', template: 'V2 ${host}' },
      { name: '${cap}_extra', template: 'V2 extra' },
    ],
  };
  installPackage(updatedTemplate as never, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: { host: 'v2.example' },
  });
  assert.equal(getInstalledPackage(TEMPLATE.id)!.version, '2.0.0');

  const patched = await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', {
    params: { host: 'v3.example' },
  });
  assert.equal(patched.status, 200, patched.text);
  const fn = getDb()
    .prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_berlin'")
    .get() as { template: string };
  assert.match(fn.template, /v3\.example\/wetter_berlin/, 'v1-Snapshot mit neuen Parametern');
  assert.doesNotMatch(fn.template, /V2/);
  const extra = getDb()
    .prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_berlin_extra'")
    .get() as { template: string };
  assert.equal(extra.template, 'Hilfe v3.example');
  assert.equal(getInstalledPackage('cap_wetter_berlin')!.version, '1.0.0');

  // Regeln bleiben am Snapshot begrenzt (write/ssml in v1 verboten).
  assert.equal((await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', { rules: { write: true } })).status, 400);
  assert.equal((await call('PATCH', '/admin/api/capabilities/cap_wetter_berlin', { rules: { ssml: true } })).status, 400);

  const list = await call('GET', '/admin/api/capabilities');
  const cap = (list.json as { capabilities: Record<string, unknown>[] }).capabilities.find(
    (c) => c.id === 'cap_wetter_berlin'
  )!;
  assert.equal(cap.template_installed, true);
  assert.equal(cap.template_version, '2.0.0');
  assert.equal(cap.template_update_available, true);
});

test('Geheime Vorlagen-Parameter bleiben maskiert, werden nicht in Antworten gespiegelt und beim Bearbeiten erhalten', async () => {
  const secretTemplate = {
    id: 'secret-vorlage',
    version: '1.0.0',
    name: 'Secret',
    summary: 'S',
    description: 'D',
    params: [{ key: 'api_key', label: 'Key', type: 'password', secret: true, required: true }],
    rules: { write: false, confirm: true, ssml: false, askWhenUnsure: true, index: false, internet: true, shell: false, modes: ['deterministic'] },
    httpConnections: [
      { name: '${cap}_conn', baseUrl: 'https://api.example.org', headers: { 'X-Key': '${api_key}' } },
    ],
    functions: [{ name: '${cap}_s', template: 'x' }],
    allowTools: [],
  };
  installTemplate(secretTemplate, { api_key: 'template-secret' });
  const preview = await call('POST', '/admin/api/capabilities/preview', {
    templateId: secretTemplate.id,
    title: 'Secret Cap',
    params: { api_key: 'cap-secret-123' },
  });
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.text.includes('cap-secret-123'), false, 'Preview leakt kein Secret');
  assert.equal(preview.text.includes('template-secret'), false, 'Preview leakt kein Vorlagen-Secret');
  const create = await call('POST', '/admin/api/capabilities', {
    templateId: secretTemplate.id,
    title: 'Secret Cap',
    params: { api_key: 'cap-secret-123' },
  });
  assert.equal(create.status, 200, create.text);
  assert.equal(create.text.includes('cap-secret-123'), false, 'Create-Antwort leakt kein Secret');
  const row = getInstalledPackage('cap_secret_cap')!;
  assert.equal(row.params, JSON.stringify({ api_key: '(gesetzt)' }));
  assert.match(row.manifest ?? '', /\$\{api_key\}/);
  const conn = getDb()
    .prepare("SELECT headers FROM http_connections WHERE name = 'secret_cap_conn'")
    .get() as { headers: string };
  assert.match(conn.headers, /cap-secret-123/);

  // Bearbeiten ohne neuen Secret-Wert behaelt das gespeicherte Secret.
  const patched = await call('PATCH', '/admin/api/capabilities/cap_secret_cap', { title: 'Secret Cap 2' });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.text.includes('cap-secret-123'), false);
  const connAfter = getDb()
    .prepare("SELECT headers FROM http_connections WHERE name = 'secret_cap_conn'")
    .get() as { headers: string };
  assert.equal(connAfter.headers, conn.headers);
  const list = await call('GET', '/admin/api/capabilities');
  assert.equal(list.text.includes('cap-secret-123'), false);
  const cfg = await call('GET', '/admin/api/packages/cap_secret_cap/config');
  assert.equal(cfg.status, 200, cfg.text);
  const cfgBody = cfg.json as { values: Record<string, string>; kind: string; title: string };
  assert.equal(cfgBody.kind, 'capability');
  assert.equal(cfgBody.title, 'Secret Cap 2');
  assert.equal(cfgBody.values.api_key, '(gesetzt)');
  assert.equal(cfg.text.includes('cap-secret-123'), false);

  // Leerer Secret-Wert erhaelt das gespeicherte Secret; ueberzaehliger Parameter bleibt wirkungslos.
  const emptySecret = await call('PATCH', '/admin/api/capabilities/cap_secret_cap', { params: { api_key: '' } });
  assert.equal(emptySecret.status, 200, emptySecret.text);
  assert.equal(emptySecret.text.includes('cap-secret-123'), false);
  assert.equal(
    (getDb().prepare("SELECT headers FROM http_connections WHERE name = 'secret_cap_conn'").get() as { headers: string }).headers,
    conn.headers
  );
  const extraSecret = await call('PATCH', '/admin/api/capabilities/cap_secret_cap', {
    params: { api_key: 'neu-secret-456', extra: 'egal' },
  });
  assert.equal(extraSecret.status, 200, extraSecret.text);
  assert.equal(extraSecret.text.includes('neu-secret-456'), false);
  const connNew = getDb()
    .prepare("SELECT headers FROM http_connections WHERE name = 'secret_cap_conn'")
    .get() as { headers: string };
  assert.match(connNew.headers, /neu-secret-456/);
  assert.equal(getInstalledPackage('cap_secret_cap')!.params, JSON.stringify({ api_key: '(gesetzt)' }));
});

// ---- Loeschen / Deaktivieren ----

test('Deaktivieren sperrt Faehigkeits-Items zentral; Reaktivieren stellt sie wieder her', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'a.example' },
  });
  assert.equal(created.status, 200, created.text);
  assert.ok(getFunctionByName('wetter_berlin'));
  assert.ok(listActions(true).some((a) => a.name === 'wetter_berlin'));
  assert.ok(listHttpConnections(true, false).some((c) => c.name === 'wetter_berlin_conn'));

  const disable = await call('PATCH', '/admin/api/packages/cap_wetter_berlin/enabled', { enabled: false });
  assert.equal(disable.status, 200, disable.text);
  assert.equal(getFunctionByName('wetter_berlin'), undefined);
  assert.equal(listFunctions(true).some((f) => f.name === 'wetter_berlin'), false);
  assert.equal(listActions(true).some((a) => a.name === 'wetter_berlin'), false);
  assert.equal(listHttpConnections(true, false).some((c) => c.name === 'wetter_berlin_conn'), false);
  assert.equal((await call('GET', '/admin/api/capabilities')).json && true, true);
  const list = await call('GET', '/admin/api/capabilities');
  const cap = (list.json as { capabilities: Record<string, unknown>[] }).capabilities[0]!;
  assert.equal(cap.enabled, false);

  const enable = await call('PATCH', '/admin/api/packages/cap_wetter_berlin/enabled', { enabled: true });
  assert.equal(enable.status, 200, enable.text);
  assert.ok(getFunctionByName('wetter_berlin'));
  assert.ok(listActions(true).some((a) => a.name === 'wetter_berlin'));
});

test('Loeschen entfernt Faehigkeit, lokal geaenderte Items bleiben und werden gemeldet', async () => {
  installTemplate();
  await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'a.example' },
  });
  getDb().prepare("UPDATE tpl_functions SET template = 'LOKAL' WHERE name = 'wetter_berlin'").run();
  const del = await call('DELETE', '/admin/api/capabilities/cap_wetter_berlin');
  assert.equal(del.status, 200, del.text);
  const report = (del.json as { report: { removed: string[]; kept: string[] } }).report;
  assert.ok(report.removed.includes('action:wetter_berlin'));
  assert.ok(report.removed.includes('httpConnection:wetter_berlin_conn'));
  assert.ok(report.kept.some((k) => k.startsWith('function:wetter_berlin')));
  assert.equal(getInstalledPackage('cap_wetter_berlin'), undefined);
  assert.deepEqual(listPackageItems('cap_wetter_berlin'), []);
  assert.equal(
    (getDb().prepare("SELECT template FROM tpl_functions WHERE name = 'wetter_berlin'").get() as { template: string }).template,
    'LOKAL'
  );
  assert.equal(getDb().prepare("SELECT 1 FROM actions WHERE name = 'wetter_berlin'").get(), undefined);

  assert.equal((await call('DELETE', '/admin/api/capabilities/cap_fehlt')).status, 404);
  assert.equal((await call('DELETE', `/admin/api/capabilities/${TEMPLATE.id}`)).status, 409);
});

test('Konfigurationsansicht liefert die Regeln des Manifests (Vorlagen-Rahmen fuer die UI)', async () => {
  installTemplate();
  const tplCfg = await call('GET', `/admin/api/packages/${TEMPLATE.id}/config`);
  assert.equal(tplCfg.status, 200, tplCfg.text);
  const tplBody = tplCfg.json as { manifestRules: Record<string, unknown> };
  const expectedRules = normalizeRules(TEMPLATE.rules);
  assert.equal(expectedRules.ok, true);
  assert.deepEqual(tplBody.manifestRules, expectedRules.ok ? expectedRules.rules : null);

  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Wetter Berlin',
    params: { host: 'a.example' },
    rules: { internet: false, modes: ['hybrid'] },
  });
  assert.equal(created.status, 200, created.text);
  const capCfg = await call('GET', '/admin/api/packages/cap_wetter_berlin/config');
  assert.equal(capCfg.status, 200, capCfg.text);
  const capBody = capCfg.json as {
    manifestRules: Record<string, unknown>;
    rules: string;
    manifest: Record<string, unknown>;
    templateVersion: string;
  };
  assert.deepEqual(capBody.manifestRules, expectedRules.ok ? expectedRules.rules : null, 'Rahmen kommt vom gespeicherten Vorlagen-Snapshot');
  assert.equal(JSON.parse(capBody.rules).internet, false);
  assert.deepEqual(JSON.parse(capBody.rules).modes, ['hybrid']);
  assert.equal(capBody.templateVersion, TEMPLATE.version, 'Vorlagenversion fuer die Experten-Sicht');
  assert.equal(capBody.manifest.id, 'cap_wetter_berlin');
  assert.ok(Array.isArray(capBody.manifest.functions));
});
