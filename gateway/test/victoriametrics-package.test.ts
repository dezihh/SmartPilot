// Victoriametrics-Paket: Manifest-Paritaet DE/EN, URL-Parameter und
// SSRF-Pruefung bei Vorschau/Anlage (Loopback/Metadaten immer gesperrt,
// private LAN-Ziele nur mit Haken und Ack).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateManifest, type PackageManifest } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'vm-pkg-admin';
process.env.API_TOKEN = 'vm-pkg-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'vm-pkg-key';
process.env.LLM_MODEL = 'vm-pkg-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');

function rawManifest(lang: string): PackageManifest {
  return JSON.parse(
    readFileSync(resolve(ROOT, lang, 'victoriametrics-telegraf', 'manifest.json'), 'utf8')
  ) as PackageManifest;
}

function readme(lang: string): string {
  return readFileSync(resolve(ROOT, lang, 'victoriametrics-telegraf', 'README.md'), 'utf8');
}

const EXPECTED_PROMQL = [
  'cpu_usage_user{cpu="cpu-total",host="${host}"}',
  'mem_used_percent{host="${host}"}',
  'disk_used_percent{host="${host}",path="/"}',
  'system_uptime{host="${host}"}',
];

const EXPECTED_NODE_PROMQL = [
  '100 * (1 - avg(rate(node_cpu_seconds_total{job="\' ~ job ~ \'"\' ~ inst ~ \',mode="idle"}[5m])))',
  '100 * (1 - avg(node_memory_MemAvailable_bytes{job="\' ~ job ~ \'"\' ~ inst ~ \'}) / avg(node_memory_MemTotal_bytes{job="\' ~ job ~ \'"\' ~ inst ~ \'}))',
  '100 * (1 - node_filesystem_avail_bytes{job="\' ~ job ~ \'"\' ~ inst ~ \',mountpoint="\' ~ mountpoint ~ \'"} / node_filesystem_size_bytes{job="\' ~ job ~ \'"\' ~ inst ~ \',mountpoint="\' ~ mountpoint ~ \'"})',
  'time() - avg(node_boot_time_seconds{job="\' ~ job ~ \'"\' ~ inst ~ \'})',
];

const DE = rawManifest('de');
const EN = rawManifest('en');

test('victoriametrics Manifest DE/EN: Version, minGatewayVersion, changelog und Paritaet', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    assert.equal(m.version, '1.3.0', `${lang}: version`);
    assert.equal(m.minGatewayVersion, '0.19.0', `${lang}: minGatewayVersion`);
    assert.ok((m.changelog ?? '').startsWith('1.3.0'), `${lang}: changelog beginnt mit 1.3.0`);
    assert.equal(validateManifest(m).ok, true, `${lang}: Manifest ungueltig`);
  }
  const paramMeta = (m: PackageManifest): unknown[] =>
    (m.params ?? [])
      .map((p) => ({
        key: p.key,
        type: p.type,
        scope: p.scope,
        required: p.required,
        multiline: p.multiline,
        showWhenMode: p.showWhenMode,
        placeholder: p.key === 'triggers' ? '(sprachspezifisch)' : p.placeholder,
        // Sprachspezifische Texte duerfen sich DE/EN unterscheiden.
        default: ['triggers', 'hybrid_prompt', 'llm_prompt'].includes(p.key) ? '(sprachspezifisch)' : p.default,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  const connMeta = (m: PackageManifest): unknown[] =>
    (m.httpConnections ?? []).map((c) => ({ name: c.name, baseUrl: c.baseUrl }));
  const fnMeta = (m: PackageManifest): unknown[] =>
    (m.functions ?? []).map((f) => ({
      name: f.name,
      budget: f.budget,
      sideEffect: f.sideEffect,
      parameters: f.parameters,
    }));
  assert.deepEqual(paramMeta(EN), paramMeta(DE), 'Param-Metadaten DE/EN');
  assert.deepEqual(connMeta(EN), connMeta(DE), 'httpConnections DE/EN');
  assert.deepEqual(fnMeta(EN), fnMeta(DE), 'Funktionen DE/EN');
  assert.deepEqual(EN.rules, DE.rules, 'rules DE/EN');
  assert.deepEqual(EN.ruleDefaults, DE.ruleDefaults, 'ruleDefaults DE/EN');
  assert.deepEqual(
    (EN.actions ?? []).map((a) => ({
      name: a.name,
      mode: a.mode,
      mode_from_rules: a.mode_from_rules,
      function_ref: a.function_ref,
      trigger_phrases: a.trigger_phrases,
      fuzzy_threshold: a.fuzzy_threshold,
      system_prompt: a.system_prompt,
      llm_system_prompt: a.llm_system_prompt,
      llm_tools: a.llm_tools,
      side_effect: a.side_effect,
      enabled: a.enabled,
    })),
    (DE.actions ?? []).map((a) => ({
      name: a.name,
      mode: a.mode,
      mode_from_rules: a.mode_from_rules,
      function_ref: a.function_ref,
      trigger_phrases: a.trigger_phrases,
      fuzzy_threshold: a.fuzzy_threshold,
      system_prompt: a.system_prompt,
      llm_system_prompt: a.llm_system_prompt,
      llm_tools: a.llm_tools,
      side_effect: a.side_effect,
      enabled: a.enabled,
    })),
    'Aktionen DE/EN'
  );
  assert.deepEqual([...(EN.allowTools ?? [])].sort(), [...(DE.allowTools ?? [])].sort(), 'allowTools DE/EN');
  assert.deepEqual(
    (EN.functions ?? []).map((f) => f.name).sort(),
    (DE.functions ?? []).map((f) => f.name).sort(),
    'Funktionsnamen DE/EN'
  );
});

test('victoriametrics Manifest: Vorgang ${cap}, triggers und drei Arbeitsweisen', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    assert.deepEqual(m.rules?.modes, ['deterministic', 'hybrid', 'llm'], `${lang}: rules.modes`);
    assert.deepEqual(m.ruleDefaults, { modes: ['deterministic'], confirm: false }, `${lang}: ruleDefaults`);
    const triggers = (m.params ?? []).find((p) => p.key === 'triggers');
    assert.ok(triggers, `${lang}: triggers fehlt`);
    assert.equal(triggers!.type, 'text', `${lang}: triggers type`);
    assert.equal(triggers!.scope, 'capability', `${lang}: triggers scope`);
    assert.equal(triggers!.required, true, `${lang}: triggers required`);
    assert.ok((triggers!.default ?? '').length > 0, `${lang}: triggers default`);
    for (const key of ['hybrid_prompt', 'llm_prompt'] as const) {
      const p = (m.params ?? []).find((x) => x.key === key);
      assert.ok(p, `${lang}: ${key} fehlt`);
      assert.equal(p!.multiline, true, `${lang}: ${key} multiline`);
      assert.equal(p!.scope, 'capability', `${lang}: ${key} scope`);
      assert.equal(p!.showWhenMode, key === 'llm_prompt' ? 'llm' : 'hybrid', `${lang}: ${key} showWhenMode`);
      assert.notEqual(p!.required, true, `${lang}: ${key} optional`);
      assert.ok((p!.default ?? '').length > 0 && (p!.default ?? '').length <= 2000, `${lang}: ${key} default`);
      assert.match(p!.default ?? '', /VictoriaMetrics/, `${lang}: ${key} nennt Quelle`);
    }
    const llmDefault = (m.params ?? []).find((p) => p.key === 'llm_prompt')?.default ?? '';
    assert.match(llmDefault, /\{"speech":/, `${lang}: llm_prompt JSON`);
    assert.match(llmDefault, /keep_open/, `${lang}: llm_prompt keep_open`);
    assert.deepEqual(
      (m.actions ?? []).map((a) => ({
        name: a.name,
        mode: a.mode,
        mode_from_rules: a.mode_from_rules,
        function_ref: a.function_ref,
        trigger_phrases: a.trigger_phrases,
        fuzzy_threshold: a.fuzzy_threshold,
        system_prompt: a.system_prompt,
        llm_system_prompt: a.llm_system_prompt,
        llm_tools: a.llm_tools,
        side_effect: a.side_effect,
        enabled: a.enabled,
      })),
      [
        {
          name: '${cap}',
          mode: 'deterministic',
          mode_from_rules: true,
          function_ref: '${cap}',
          trigger_phrases: ['${triggers}'],
          fuzzy_threshold: 0.85,
          system_prompt: '${hybrid_prompt}',
          llm_system_prompt: '${llm_prompt}',
          llm_tools: ['fn_${cap}'],
          side_effect: 'read',
          enabled: true,
        },
      ],
      `${lang}: Vorgang ${'${cap}'}`
    );
    assert.match(m.setupDocs ?? '', /\$\{cap\}/, `${lang}: setupDocs nennt Vorgang`);
    assert.match(m.guide ?? '', /\$\{cap\}/, `${lang}: guide nennt Vorgang`);
    assert.match(m.guide ?? '', /Deterministisch|Deterministic/, `${lang}: guide Antwortarten`);
    assert.match(m.guide ?? '', /LLM/, `${lang}: guide LLM`);
  }
});

test('victoriametrics Manifest: metrics_url ist URL-Parameter ohne Default, Verbindung ohne allowPrivate', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    const param = (m.params ?? []).find((p) => p.key === 'metrics_url');
    assert.ok(param, `${lang}: metrics_url fehlt`);
    assert.equal(param!.type, 'url', `${lang}: type`);
    assert.equal(param!.scope, 'capability', `${lang}: scope`);
    assert.equal(param!.required, true, `${lang}: required`);
    assert.equal(Object.hasOwn(param!, 'default'), false, `${lang}: metrics_url darf keinen Default haben`);
    assert.equal(param!.placeholder, 'http://vm:8428', `${lang}: placeholder`);
    assert.ok((param!.label ?? '').length > 0, `${lang}: label fehlt`);
    assert.ok((param!.help ?? '').length > 0, `${lang}: help fehlt`);
    assert.match(param!.help ?? '', /Loopback/i, `${lang}: help nennt Loopback`);
    assert.match(param!.help ?? '', /LAN/i, `${lang}: help nennt LAN`);
    assert.deepEqual(m.httpConnections, [
      {
        name: '${cap}_api',
        baseUrl: '${metrics_url}',
        description:
          lang === 'de' ? 'VictoriaMetrics-Abfrage-API (/api/v1/query)' : 'VictoriaMetrics query API (/api/v1/query)',
      },
    ], `${lang}: httpConnections`);
    assert.equal(
      Object.hasOwn(m.httpConnections![0]!, 'allowPrivate'),
      false,
      `${lang}: kein allowPrivate im Manifest`
    );
  }
});

test('victoriametrics Manifest: allowPrivate an der URL-Verbindung wird abgelehnt', () => {
  for (const lang of ['de', 'en']) {
    for (const value of [true, false]) {
      const m = structuredClone(lang === 'de' ? DE : EN);
      (m.httpConnections![0] as { allowPrivate?: boolean }).allowPrivate = value;
      const res = validateManifest(m);
      assert.equal(res.ok, false, `${lang}/${value}`);
      assert.match(
        res.ok ? '' : res.errors.join('; '),
        /darf kein allowPrivate setzen/,
        `${lang}/${value}`
      );
    }
  }
});

test('victoriametrics Template: 8x http.request (4 Telegraf, 4 node-exporter), kein literaler http()-Aufruf, Telegraf-PromQL unveraendert', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    const tpl = m.functions?.[0]?.template ?? '';
    assert.equal(/\bhttp\s*\(/.test(tpl), false, `${lang}: literaler http()-Aufruf im Template`);
    assert.equal(
      tpl.split("http.request('${cap}_api', '/api/v1/query', { query: { query: '").length - 1,
      8,
      `${lang}: 8 http.request-Aufrufe ueber ${'${cap}'}_api erwartet (4 Telegraf, 4 node-exporter)`
    );
    assert.equal(/%7B|%22|%3D/.test(tpl), false, `${lang}: PromQL darf nicht vor-kodiert sein`);
    for (const q of EXPECTED_PROMQL) {
      assert.ok(tpl.includes(`query: '${q}'`), `${lang}: Telegraf-PromQL unveraendert: ${q}`);
    }
    for (const q of EXPECTED_NODE_PROMQL) {
      assert.ok(tpl.includes(`query: '${q}'`), `${lang}: node-exporter-PromQL: ${q}`);
    }
    for (const needle of [
      "if profile == 'node-exporter'",
      "set inst = (',instance=\"' ~ instance ~ '\"') if instance != '' else ''",
      '${profile}',
      '${job}',
      '${instance}',
      '${mountpoint}',
      '${host}',
    ]) {
      assert.ok(tpl.includes(needle), `${lang}: Template-Teil fehlt: ${needle}`);
    }
  }
  assert.equal(EN.functions?.[0]?.template !== DE.functions?.[0]?.template, true, 'Ausgabetexte DE/EN verschieden');
});

test('victoriametrics Template: Profil node-exporter nutzt job/instance/mountpoint, unbekanntes Profil faellt auf Telegraf zurueck', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    const tpl = m.functions?.[0]?.template ?? '';
    assert.match(tpl, /\{%- if profile == 'node-exporter' -%\}/, `${lang}: Profil-Weiche`);
    assert.match(tpl, /\{%- else -%\}[\s\S]*cpu_usage_user\{cpu="cpu-total",host="\$\{host\}"\}/, `${lang}: Telegraf-Fallback`);
    assert.ok(tpl.includes("node-exporter (' ~ (instance if instance != '' else"), `${lang}: Label Aggregat/Instanz`);
  }
});

test('victoriametrics Manifest: Profile/Params DE/EN und Beispiel playground', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    const param = (key: string) => {
      const p = (m.params ?? []).find((x) => x.key === key);
      assert.ok(p, `${lang}: param ${key} fehlt`);
      return p!;
    };
    const profile = param('profile');
    assert.equal(profile.type, 'text', `${lang}: profile type`);
    assert.equal(profile.scope, 'capability', `${lang}: profile scope`);
    assert.equal(profile.default, 'telegraf', `${lang}: profile default`);
    assert.equal(profile.required, true, `${lang}: profile required`);
    assert.equal(profile.placeholder, 'telegraf', `${lang}: profile placeholder`);
    assert.match(profile.help ?? '', /telegraf/, `${lang}: profile help telegraf`);
    assert.match(profile.help ?? '', /node-exporter/, `${lang}: profile help node-exporter`);
    assert.match(profile.help ?? '', /zurück|fall back/i, `${lang}: profile help Fallback`);

    const host = param('host');
    assert.equal(host.default, 'hotel', `${lang}: host default`);
    assert.equal(host.placeholder, 'hotel', `${lang}: host placeholder`);
    assert.notEqual(host.required, true, `${lang}: host nicht mehr Pflicht`);

    const job = param('job');
    assert.equal(job.type, 'text', `${lang}: job type`);
    assert.equal(job.scope, 'capability', `${lang}: job scope`);
    assert.equal(job.default, 'node-exporter', `${lang}: job default`);
    assert.equal(job.placeholder, 'node-exporter', `${lang}: job placeholder`);

    const instance = param('instance');
    assert.equal(instance.type, 'text', `${lang}: instance type`);
    assert.equal(instance.scope, 'capability', `${lang}: instance scope`);
    assert.equal(instance.default, '', `${lang}: instance default leer`);
    assert.notEqual(instance.required, true, `${lang}: instance optional`);
    assert.match(instance.help ?? '', /Aggregat|aggregate/i, `${lang}: instance help Aggregat`);

    const mountpoint = param('mountpoint');
    assert.equal(mountpoint.type, 'text', `${lang}: mountpoint type`);
    assert.equal(mountpoint.scope, 'capability', `${lang}: mountpoint scope`);
    assert.equal(mountpoint.default, '/', `${lang}: mountpoint default`);
    assert.equal(mountpoint.placeholder, '/home', `${lang}: mountpoint placeholder`);

    const examples = m.examples ?? [];
    assert.equal(examples.length, 1, `${lang}: ein Beispiel`);
    const ex = examples[0]!;
    assert.equal(ex.id, 'playground', `${lang}: Beispiel-ID`);
    assert.ok(ex.label.trim().length > 0 && ex.title.trim().length > 0, `${lang}: Beispiel label/title`);
    assert.ok((ex.description ?? '').length > 0, `${lang}: Beispiel description`);
    assert.deepEqual(ex.functions, ['${cap}'], `${lang}: Beispiel-Funktion`);
    assert.equal(ex.rules?.write, false, `${lang}: Beispiel write false`);
    assert.deepEqual(ex.params, {
      metrics_url: 'https://play.victoriametrics.com/select/0/prometheus',
      profile: 'node-exporter',
      job: 'node-exporter',
      mountpoint: '/home',
      instance: '',
    }, `${lang}: Beispiel-Params`);
  }
  assert.deepEqual(
    EN.examples?.map((e) => ({ id: e.id, functions: e.functions, params: Object.keys(e.params ?? {}).sort() })),
    DE.examples?.map((e) => ({ id: e.id, functions: e.functions, params: Object.keys(e.params ?? {}).sort() })),
    'Beispiele DE/EN Metadaten'
  );
});

test('victoriametrics Texte: alte LAN-Rechtfertigung entfernt, Härtung und Migration dokumentiert', () => {
  for (const [lang, m] of [['de', DE], ['en', EN]] as const) {
    const setup = m.setupDocs ?? '';
    const doc = readme(lang);
    assert.doesNotMatch(setup, /Absicht|intentional|SSRF-Schutz blockiert|SSRF guard/i, `${lang}: Alttext setupDocs`);
    assert.doesNotMatch(doc, /URL-kodiert.*Absicht|URL-encoded.*intentional|SSRF-Schutz blockiert/i, `${lang}: Alttext README`);
    assert.doesNotMatch(doc, /not blocked by the SSRF guard/i, `${lang}: Alttext README`);
    assert.match(setup, /Loopback/i, `${lang}: setupDocs Loopback`);
    assert.match(setup, /allowPrivate/, `${lang}: setupDocs allowPrivate`);
    assert.match(setup, /http\(\)/, `${lang}: setupDocs Bestands-Snapshot`);
    assert.match(doc, /http\(\)/, `${lang}: README Bestands-Snapshot`);
    assert.match(doc, /Loopback/i, `${lang}: README Loopback`);
    assert.match(doc, /allowPrivate/, `${lang}: README allowPrivate`);
    assert.match(doc, /0\.12\.0/, `${lang}: README minGatewayVersion-Hinweis`);
    assert.match(doc, /minGatewayVersion/, `${lang}: README minGatewayVersion`);
    assert.match(doc, /http\.request/, `${lang}: README http.request`);
    if (lang === 'de') {
      assert.match(setup, /kein(en)? Standardwert/i);
      assert.match(setup, /neu anlegen/i);
      assert.match(doc, /kein(en)? Standardwert/i);
      assert.match(doc, /nicht automatisch umgeschrieben/i);
      assert.match(doc, /Fähigkeits-Parameter/);
    } else {
      assert.match(setup, /no default value/i);
      assert.match(setup, /new capability/i);
      assert.match(doc, /no default value/i);
      assert.match(doc, /no automatic rewrite/i);
      assert.match(doc, /capability parameter/i);
    }
  }
});

// ---- Vorschau/Anlage mit dem echten Paket ----

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { deleteSetting } = await import('../src/db/settings.js');
const { getInstalledPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');

const DB_PATH = tmpDb('victoriametrics-package');
closeDb();
initDb(DB_PATH, true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => {
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

function call(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown>; text: string }> {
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
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(text) as Record<string, unknown>;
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

async function installTemplate(): Promise<void> {
  const res = await call('POST', '/admin/api/packages/victoriametrics-telegraf/install', {
    manifest: structuredClone(DE),
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(getInstalledPackage('victoriametrics-telegraf')?.kind, 'template');
  assert.equal((getDb().prepare('SELECT count(*) c FROM http_connections').get() as { c: number }).c, 0);
}

function createBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'victoriametrics-telegraf',
    title: 'Host Status',
    params: { metrics_url: 'https://vm.example.com:8428', host: 'hotel' },
    ...overrides,
  };
}

function countRows(table: 'http_connections' | 'package_items' | 'packages'): number {
  return (getDb().prepare(`SELECT count(*) c FROM ${table}`).get() as { c: number }).c;
}

beforeEach(() => {
  cleanup();
});

test('Oeffentliche URL ohne Haken: Vorschau/Anlage ok, Verbindung ohne LAN-Freigabe, http.request im Template', async () => {
  await installTemplate();
  const body = createBody();
  const preview = await call('POST', '/admin/api/capabilities/preview', body);
  assert.equal(preview.status, 200, preview.text);
  assert.equal(preview.json.ok, true, preview.text);
  assert.equal(preview.json.dangerous, false);
  assert.deepEqual(preview.json.connections, [
    { name: 'host_status_api', baseUrl: 'https://vm.example.com:8428', allowPrivate: false },
  ]);
  assert.equal(getInstalledPackage('cap_host_status'), undefined, 'Vorschau schreibt nichts');

  const created = await call('POST', '/admin/api/capabilities', body);
  assert.equal(created.status, 200, created.text);
  const conn = getDb()
    .prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?')
    .get('host_status_api') as { base_url: string; allow_private: number };
  assert.equal(conn.base_url, 'https://vm.example.com:8428');
  assert.equal(conn.allow_private, 0);
  const fn = getDb().prepare('SELECT template FROM tpl_functions WHERE name = ?').get('host_status') as {
    template: string;
  };
  assert.match(fn.template, /http\.request\('host_status_api', '\/api\/v1\/query', \{ query: \{ query: 'cpu_usage_user/);
  assert.match(fn.template, /host="hotel"/);
  assert.equal(/\bhttp\s*\(/.test(fn.template), false, 'kein literaler http()-Aufruf im gespeicherten Template');
});

test('Loopback/Metadaten werden auch mit LAN-Haken und Ack abgelehnt (Vorschau/Anlage)', async () => {
  await installTemplate();
  for (const url of ['http://localhost:8428', 'http://169.254.169.254:8428']) {
    const body = createBody({
      title: 'Sensibel',
      params: { metrics_url: url, host: 'hotel' },
      allowPrivate: ['metrics_url'],
      dangerousAck: true,
    });
    const preview = await call('POST', '/admin/api/capabilities/preview', body);
    assert.equal(preview.json.ok, false, url);
    assert.match((preview.json.errors as string[]).join('; '), /Loopback|Metadaten/, url);
    const created = await call('POST', '/admin/api/capabilities', body);
    assert.equal(created.status, 400, url);
    assert.equal(getInstalledPackage('cap_sensibel'), undefined, url);
  }
  assert.equal(countRows('http_connections'), 0);
  assert.equal(countRows('package_items'), 0);
});

test('Private LAN-URL ohne Haken abgelehnt, nichts geschrieben', async () => {
  await installTemplate();
  const url = 'http://192.168.1.5:8428';
  const body = createBody({ params: { metrics_url: url, host: 'hotel' } });
  const preview = await call('POST', '/admin/api/capabilities/preview', body);
  assert.equal(preview.json.ok, false, preview.text);
  assert.match((preview.json.errors as string[]).join('; '), /LAN-Freigabe|allowPrivate/);
  const created = await call('POST', '/admin/api/capabilities', body);
  assert.equal(created.status, 400, created.text);
  assert.equal(getInstalledPackage('cap_host_status'), undefined);
  assert.equal(countRows('http_connections'), 0);
  assert.equal(countRows('package_items'), 0);
});

test('Private LAN-URL mit Haken ohne Ack: Vorschau warnt, Anlage verlangt Ack und schreibt nichts', async () => {
  await installTemplate();
  const url = 'http://192.168.1.5:8428';
  const body = createBody({
    params: { metrics_url: url, host: 'hotel' },
    allowPrivate: ['metrics_url'],
  });
  const preview = await call('POST', '/admin/api/capabilities/preview', body);
  assert.equal(preview.json.ok, true, preview.text);
  assert.equal(preview.json.dangerous, true);
  assert.ok((preview.json.dangerousItems as string[]).some((item) => item.includes(url)));
  assert.deepEqual(preview.json.connections, [
    { name: 'host_status_api', baseUrl: url, allowPrivate: true },
  ]);
  const denied = await call('POST', '/admin/api/capabilities', body);
  assert.equal(denied.status, 400, denied.text);
  assert.equal(denied.json.code, 'dangerous_ack');
  assert.equal(getInstalledPackage('cap_host_status'), undefined);
  assert.equal(countRows('http_connections'), 0);
});

test('Private LAN-URL mit Haken und Ack akzeptiert', async () => {
  await installTemplate();
  const url = 'http://192.168.1.5:8428';
  const created = await call('POST', '/admin/api/capabilities', createBody({
    params: { metrics_url: url, host: 'hotel' },
    allowPrivate: ['metrics_url'],
    dangerousAck: true,
  }));
  assert.equal(created.status, 200, created.text);
  const conn = getDb()
    .prepare('SELECT base_url, allow_private FROM http_connections WHERE name = ?')
    .get('host_status_api') as { base_url: string; allow_private: number };
  assert.equal(conn.base_url, url);
  assert.equal(conn.allow_private, 1);
  const cfg = await call('GET', '/admin/api/packages/cap_host_status/config');
  assert.deepEqual(cfg.json.allowPrivate, ['metrics_url']);
  const snap = JSON.parse(getInstalledPackage('cap_host_status')!.manifest ?? '{}') as {
    httpConnections: { name: string; allowPrivate?: boolean }[];
  };
  assert.equal(snap.httpConnections.find((c) => c.name === '${cap}_api')?.allowPrivate, true);
  assert.equal(countRows('http_connections'), 1);
});
