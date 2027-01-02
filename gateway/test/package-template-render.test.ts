// Rendern der Fehler-/Grenzfaelle ausgelieferter Paket-Templates:
// strompreis (CET/CEST + leerer Abruf), victoriametrics-telegraf (normal,
// leer, partiell), beispiel-http (alle Funktionen über http.request,
// fehlendes pm2_5) und music-assistant/ma_players (Spielerliste aus JSON).
// Kein Netz: http()/http.request()/mcp sind als Nunjucks-Funktionen gestubbt
// (gleiche Umgebung wie src/core/template.ts), Zeitstempel sind feste Fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nunjucks from 'nunjucks';
import {
  paramValues,
  resolveRuleActions,
  substituteManifest,
  substituteTemplateCap,
  validateManifest,
  type PackageManifest,
} from '../src/core/packages.js';
import { decodeShellCommand } from '../src/core/shell.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const SKIP_MANIFEST = (lang: string, pkg: string): string | false => {
  const file = resolve(ROOT, lang, pkg, 'manifest.json');
  return existsSync(file) ? false : `Paket ${lang}/${pkg} fehlt unter ${ROOT} (PACKAGES_DIR setzen)`;
};
const skipUnlessEn = (...pkgs: string[]): string | false => {
  for (const pkg of pkgs) {
    const skip = SKIP_MANIFEST('en', pkg);
    if (skip) return skip;
  }
  return false;
};

const env = new nunjucks.Environment(null, { autoescape: false });

interface ManifestLike {
  params?: { key: string; default?: string }[];
  functions?: { name: string; template: string }[];
  servers?: { name?: string; transport?: string; command?: string; url?: string; env?: Record<string, string>; inventory_prompt?: string }[];
  allowTools?: string[];
}

function manifestOf(lang: string, pkg: string): ManifestLike {
  const file = resolve(ROOT, lang, pkg, 'manifest.json');
  return JSON.parse(readFileSync(file, 'utf8')) as ManifestLike;
}

function templateOf(lang: string, pkg: string, name: string): string {
  const raw = manifestOf(lang, pkg);
  const fn = raw.functions?.find((f) => f.name === name);
  assert.ok(fn, `${lang}/${pkg}: Funktion ${name} fehlt im Manifest`);
  return fn.template;
}

function render(
  template: string,
  onHttp: (url: string) => unknown,
  args: Record<string, unknown> = {},
  onRequest: (name: string, path: string, opts?: Record<string, unknown>) => unknown = () => null
): string {
  const http = Object.assign((url: string): unknown => onHttp(url), {
    request: (name: string, path: string, opts?: Record<string, unknown>): unknown =>
      onRequest(name, path, opts),
  });
  return env
    .renderString(template, {
      http,
      args,
      now: { hour: 12, weekday: 'Mittwoch', date: '1.1.2026', time: '12:00' },
    })
    .trim();
}

function renderMcp(template: string, onCall: (tool: string) => unknown): string {
  const mcp = {
    call: (tool: string): unknown => {
      assert.equal(tool, 'players_list_players');
      return onCall(tool);
    },
  };
  return env
    .renderString(template, {
      mcp,
      args: {},
      now: { hour: 12, weekday: 'Mittwoch', date: '1.1.2026', time: '12:00' },
    })
    .trim();
}

interface RenderExtras {
  http?: ((url: string) => unknown) & {
    request?: (name: string, path: string, opts?: Record<string, unknown>) => unknown;
  };
  mcp?: {
    call: (tool: string, callArgs?: Record<string, unknown>, opts?: Record<string, unknown>) => unknown;
  };
  shell?: (cmd: string) => string | null;
  index?: { state: (entityId: string) => string | null };
  args?: Record<string, unknown>;
  now?: { hour: number; weekday: string; date: string; time: string };
}

function renderWith(template: string, ctx: RenderExtras = {}): string {
  const http = ctx.http ?? Object.assign((): unknown => null, { request: (): unknown => null });
  return env
    .renderString(template, {
      http,
      mcp: ctx.mcp ?? { call: (): unknown => null },
      shell: ctx.shell ?? ((): string | null => null),
      index: ctx.index ?? { state: (): string | null => null },
      args: ctx.args ?? {},
      now: ctx.now ?? { hour: 12, weekday: 'Wednesday', date: '1/1/2026', time: '12:00' },
    })
    .trim();
}

function rawManifest(lang: string, pkg: string): PackageManifest {
  const file = resolve(ROOT, lang, pkg, 'manifest.json');
  return JSON.parse(readFileSync(file, 'utf8')) as PackageManifest;
}

// Loest eine Funktions-Vorlage wie das Gateway auf (cap + params) und stellt
// sicher, dass kein ${...}-Platzhalter uebrig bleibt.
function langFunctionTemplate(
  lang: string,
  pkg: string,
  fnName: string,
  params: Record<string, string> = {},
  cap = 'demo'
): string {
  const raw = rawManifest(lang, pkg);
  const values: Record<string, string> = {};
  for (const p of raw.params ?? []) values[p.key] = p.default ?? '';
  Object.assign(values, params);
  const withCap = substituteTemplateCap(raw, cap);
  const applied = substituteManifest(withCap, values);
  const resolvedName = fnName.split('${cap}').join(cap);
  const fn = applied.functions?.find((f) => f.name === resolvedName);
  assert.ok(fn, `${lang}/${pkg}: Funktion ${resolvedName} fehlt`);
  assert.equal(
    /\$\{[a-z0-9_]+\}/i.test(fn.template),
    false,
    `${lang}/${pkg}/${resolvedName}: unaufgeloester Platzhalter`
  );
  return fn.template;
}

function enFunctionTemplate(
  pkg: string,
  fnName: string,
  params: Record<string, string> = {},
  cap = 'demo'
): string {
  return langFunctionTemplate('en', pkg, fnName, params, cap);
}

// Typische deutsche Restwoerter in EN-Ausgaben/Prompt-Defaults. URLs werden
// vorher entfernt, damit Host-/Pfadnamen nicht faelschlich treffen.
const EN_GERMAN_RESIDUE =
  /\b(?:und|oder|nicht|keine?n?|wird|werden|wurde|sind|ist|für|über|ohne|mit|beim|zum|zur|vom|eine|einen|einem|dieser|diese|dieses|wenn|dann|aber|auch|nur|sich|bitte|hinweis|hinweise|quelle|quellenangabe|vorlage|faehigkeit|fähigkeit|vorgang|funktion|funktionen|aktion|aktionen|beschreibung|einstellung|einstellungen|beispiel|beispiele|werkzeug|regel|regeln|strompreis|temperatur|verfügbar|verfuegbar|abrufbar|ermitteln|legt|anlegen|antwort|anfrage|fehler|schalter|unbekannt|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\b/i;

function assertEnglishOutput(out: string, where: string): void {
  assert.ok(out.trim().length > 0, `${where}: Ausgabe ist leer`);
  assert.doesNotMatch(out, /\d+,\d+/, `${where}: Dezimalkomma`);
  assert.doesNotMatch(
    out.replace(/https?:\/\/\S+/g, ' '),
    EN_GERMAN_RESIDUE,
    `${where}: deutsches Restwort`
  );
  assert.doesNotMatch(out, /\$\{[a-z0-9_]+\}/i, `${where}: unaufgeloester Platzhalter`);
}

// ---- strompreis ----

function marketSlot(isoSeconds: number, marketprice: number): { start_timestamp: number; marketprice: number } {
  return { start_timestamp: isoSeconds * 1000, marketprice };
}

test('strompreis: Sommerdatum (CEST, UTC+2) rechnet Slot-Zeiten lokal', { skip: SKIP_MANIFEST('de', 'strompreis') }, () => {
  const tpl = templateOf('de', 'strompreis', '${cap}');
  const fixture = {
    data: [
      marketSlot(1782900000, 105), // 10:00Z -> 12:00 CEST
      marketSlot(1782903600, 55), // 11:00Z -> 13:00 CEST (min)
      marketSlot(1782907200, 205), // 12:00Z -> 14:00 CEST (max)
    ],
  };
  assert.equal(
    render(tpl, () => fixture),
    'Strompreis DE (aWATTar): aktuell 10,5 ct/kWh; günstigster Slot 13:00 Uhr mit 5,5 ct/kWh, teuerster Slot 14:00 Uhr mit 20,5 ct/kWh.',
  );
});

test('strompreis: Winterdatum (CET, UTC+1) rechnet Slot-Zeiten lokal', { skip: SKIP_MANIFEST('de', 'strompreis') }, () => {
  const tpl = templateOf('de', 'strompreis', '${cap}');
  const fixture = {
    data: [
      marketSlot(1768471200, 85), // 10:00Z -> 11:00 CET
      marketSlot(1768474800, 35), // 11:00Z -> 12:00 CET (min)
      marketSlot(1768478400, 155), // 12:00Z -> 13:00 CET (max)
    ],
  };
  assert.equal(
    render(tpl, () => fixture),
    'Strompreis DE (aWATTar): aktuell 8,5 ct/kWh; günstigster Slot 12:00 Uhr mit 3,5 ct/kWh, teuerster Slot 13:00 Uhr mit 15,5 ct/kWh.',
  );
});

test('strompreis: leerer/fehlerhafter Abruf -> klare Meldung statt Exception', { skip: SKIP_MANIFEST('de', 'strompreis') }, () => {
  const tpl = templateOf('de', 'strompreis', '${cap}');
  const expected = 'Strompreis DE (aWATTar): der Preis ist gerade nicht abrufbar.';
  for (const payload of [null, {}, { data: [] }, { data: [{}] }]) {
    assert.equal(render(tpl, () => payload), expected, `payload=${JSON.stringify(payload)}`);
  }
});

// ---- victoriametrics-telegraf ----

function vmTemplate(params: Record<string, string> = {}, lang = 'de', cap = 'vm'): string {
  const raw = rawManifest(lang, 'victoriametrics-telegraf');
  const withCap = substituteTemplateCap(raw, cap);
  const values: Record<string, string> = {};
  for (const p of withCap.params ?? []) values[p.key] = p.default ?? '';
  Object.assign(values, { host: 'hotel' }, params);
  const applied = substituteManifest(withCap, values);
  const fn = applied.functions?.find((f) => f.name === cap);
  assert.ok(fn, `${lang}/victoriametrics-telegraf: Funktion ${cap} fehlt`);
  assert.equal(
    /\$\{[a-z0-9_]+\}/i.test(fn.template),
    false,
    `${lang}/victoriametrics-telegraf: unaufgeloester Platzhalter`
  );
  return fn.template;
}

function vmExampleTemplate(exampleId: string, lang = 'de', cap = 'vm'): string {
  const raw = rawManifest(lang, 'victoriametrics-telegraf');
  const example = (raw.examples ?? []).find((e) => e.id === exampleId);
  assert.ok(example, `${lang}/victoriametrics-telegraf: Beispiel ${exampleId} fehlt`);
  const withCap = substituteTemplateCap(raw, cap);
  const values = paramValues(withCap, example.params ?? {});
  const applied = substituteManifest(withCap, values);
  const fn = applied.functions?.find((f) => f.name === cap);
  assert.ok(fn, `${lang}/victoriametrics-telegraf: Funktion ${cap} fehlt`);
  return fn.template;
}

function vmMetric(value: string | null): unknown {
  if (value === null) return { status: 'success', data: { result: [] } };
  return { status: 'success', data: { result: [{ metric: {}, value: [0, value] }] } };
}

type VmRequestHandler = (name: string, path: string, opts?: Record<string, unknown>) => unknown;

function vmRequestHandler(
  values: { cpu?: string | null; ram?: string | null; disk?: string | null; up?: string | null },
  connection = 'vm_api'
): VmRequestHandler {
  return (name, path, opts) => {
    assert.equal(name, connection);
    assert.equal(path, '/api/v1/query');
    const query = (opts?.query ?? {}) as { query?: unknown };
    assert.equal(typeof query.query, 'string', 'PromQL muss als query-Objekt uebergeben werden');
    const promql = String(query.query);
    const url = new URL('http://vm:8428' + path);
    url.searchParams.set('query', promql);
    assert.equal(url.searchParams.get('query'), promql);
    assert.equal(/%25/.test(url.search), false, 'keine doppelte URL-Kodierung');
    if (promql.startsWith('cpu_usage_user')) return values.cpu === undefined ? null : vmMetric(values.cpu);
    if (promql.startsWith('mem_used_percent')) return values.ram === undefined ? null : vmMetric(values.ram);
    if (promql.startsWith('disk_used_percent')) return values.disk === undefined ? null : vmMetric(values.disk);
    if (promql.startsWith('system_uptime')) return values.up === undefined ? null : vmMetric(values.up);
    assert.fail(`unerwartete PromQL: ${promql}`);
  };
}

function nodeRequestHandler(
  values: { cpu?: string | null; ram?: string | null; disk?: string | null; up?: string | null },
  calls: string[] = [],
  connection = 'vm_api'
): VmRequestHandler {
  return (name, path, opts) => {
    assert.equal(name, connection);
    assert.equal(path, '/api/v1/query');
    const query = (opts?.query ?? {}) as { query?: unknown };
    assert.equal(typeof query.query, 'string', 'PromQL muss als query-Objekt uebergeben werden');
    const promql = String(query.query);
    calls.push(promql);
    const url = new URL('http://vm:8428' + path);
    url.searchParams.set('query', promql);
    assert.equal(url.searchParams.get('query'), promql);
    assert.equal(/%25/.test(url.search), false, 'keine doppelte URL-Kodierung');
    if (promql.startsWith('100 * (1 - avg(rate(node_cpu_seconds_total')) {
      return values.cpu === undefined ? null : vmMetric(values.cpu);
    }
    if (promql.startsWith('100 * (1 - avg(node_memory_MemAvailable_bytes')) {
      return values.ram === undefined ? null : vmMetric(values.ram);
    }
    if (promql.startsWith('100 * (1 - node_filesystem_avail_bytes')) {
      return values.disk === undefined ? null : vmMetric(values.disk);
    }
    if (promql.startsWith('time() - avg(node_boot_time_seconds')) {
      return values.up === undefined ? null : vmMetric(values.up);
    }
    assert.fail(`unerwartete node-exporter-PromQL: ${promql}`);
  };
}

const NODE_AGGREGATE_QUERIES = [
  '100 * (1 - avg(rate(node_cpu_seconds_total{job="node-exporter",mode="idle"}[5m])))',
  '100 * (1 - avg(node_memory_MemAvailable_bytes{job="node-exporter"}) / avg(node_memory_MemTotal_bytes{job="node-exporter"}))',
  '100 * (1 - node_filesystem_avail_bytes{job="node-exporter",mountpoint="/"} / node_filesystem_size_bytes{job="node-exporter",mountpoint="/"})',
  'time() - avg(node_boot_time_seconds{job="node-exporter"})',
];

const NODE_INSTANCE_QUERIES = [
  '100 * (1 - avg(rate(node_cpu_seconds_total{job="node-exporter",instance="10.142.0.117:9100",mode="idle"}[5m])))',
  '100 * (1 - avg(node_memory_MemAvailable_bytes{job="node-exporter",instance="10.142.0.117:9100"}) / avg(node_memory_MemTotal_bytes{job="node-exporter",instance="10.142.0.117:9100"}))',
  '100 * (1 - node_filesystem_avail_bytes{job="node-exporter",instance="10.142.0.117:9100",mountpoint="/home"} / node_filesystem_size_bytes{job="node-exporter",instance="10.142.0.117:9100",mountpoint="/home"})',
  'time() - avg(node_boot_time_seconds{job="node-exporter",instance="10.142.0.117:9100"})',
];

function renderVm(tpl: string, onRequest: VmRequestHandler): string {
  return render(
    tpl,
    (url) => assert.fail(`literaler http()-Aufruf: ${url}`),
    {},
    onRequest,
  );
}

test('victoriametrics: alle Metriken vorhanden', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const out = renderVm(
    vmTemplate(),
    vmRequestHandler({ cpu: '42.3', ram: '63.5', disk: '71.6', up: '216000' }),
  );
  assert.equal(out, '[VictoriaMetrics] hotel: CPU 42,3 %, RAM 63,5 %, Disk / 72 %, Uptime 2,5 Tage');
});

test('victoriametrics: leere/fehlerhafte Antworten -> keine Werte verfügbar', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const tpl = vmTemplate();
  const expected = '[VictoriaMetrics] hotel: keine Werte verfügbar.';
  for (const handler of [
    () => null,
    () => ({ status: 'error', data: { result: [] } }),
    vmRequestHandler({ cpu: null, ram: null, disk: null, up: null }),
  ]) {
    assert.equal(renderVm(tpl, handler), expected);
  }
});

test('victoriametrics: partielle Antwort nennt nur vorhandene Werte', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const out = renderVm(vmTemplate(), vmRequestHandler({ cpu: '42.3', ram: null, disk: null, up: '216000' }));
  assert.equal(
    out,
    '[VictoriaMetrics] hotel: CPU 42,3 %, RAM nicht verfügbar, Disk / nicht verfügbar, Uptime 2,5 Tage',
  );
});

test('victoriametrics: 4 Abfragen ueber benannte Verbindung, PromQL unveraendert und einmal kodiert', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const tpl = vmTemplate();
  assert.equal(/\bhttp\s*\(/.test(tpl), false, 'kein literaler http()-Aufruf mehr');
  // Beide Profilzweige stehen im aufgeloesten Template (8 Aufrufstellen, 4 ausgefuehrt).
  assert.equal((tpl.match(/\bhttp\.request\('vm_api', '\/api\/v1\/query'/g) ?? []).length, 8);
  const calls: { name: string; path: string; promql: string; encoded: string }[] = [];
  const out = renderVm(tpl, (name, path, opts) => {
    const query = (opts?.query ?? {}) as { query?: unknown };
    assert.equal(typeof query.query, 'string');
    const promql = String(query.query);
    const url = new URL('http://vm:8428' + path);
    url.searchParams.set('query', promql);
    assert.equal(url.searchParams.get('query'), promql);
    assert.equal(/%25/.test(url.search), false);
    calls.push({ name, path, promql, encoded: url.search });
    return vmMetric('1');
  });
  assert.deepEqual(
    calls.map((c) => ({ name: c.name, path: c.path, promql: c.promql })),
    [
      { name: 'vm_api', path: '/api/v1/query', promql: 'cpu_usage_user{cpu="cpu-total",host="hotel"}' },
      { name: 'vm_api', path: '/api/v1/query', promql: 'mem_used_percent{host="hotel"}' },
      { name: 'vm_api', path: '/api/v1/query', promql: 'disk_used_percent{host="hotel",path="/"}' },
      { name: 'vm_api', path: '/api/v1/query', promql: 'system_uptime{host="hotel"}' },
    ],
  );
  for (const call of calls) {
    assert.match(call.encoded, /%7B/);
    assert.match(call.encoded, /%22/);
  }
  assert.equal(out, '[VictoriaMetrics] hotel: CPU 1 %, RAM 1 %, Disk / 1 %, Uptime 0 Tage');
});

test('victoriametrics node-exporter: Aggregat-Defaults, Queries und Ausgabe', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const calls: string[] = [];
  const out = renderVm(
    vmTemplate({ profile: 'node-exporter' }),
    nodeRequestHandler({ cpu: '14.83', ram: '19.24', disk: '9.86', up: '1672991.43' }, calls),
  );
  assert.equal(
    out,
    '[VictoriaMetrics] node-exporter (Aggregat): CPU 14,8 %, RAM 19,2 %, Disk / 10 %, Uptime 19,4 Tage',
  );
  assert.equal(out.includes('hotel'), false, 'node-exporter zeigt keinen Telegraf-Host');
  assert.deepEqual(calls, NODE_AGGREGATE_QUERIES);
  assert.equal(calls.some((q) => q.includes('instance=')), false, 'Aggregat ohne instance-Filter');
});

test('victoriametrics node-exporter: Instanz und Mountpoint setzen Label und Queries', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const calls: string[] = [];
  const out = renderVm(
    vmTemplate({
      profile: 'node-exporter',
      job: 'node-exporter',
      instance: '10.142.0.117:9100',
      mountpoint: '/home',
    }),
    nodeRequestHandler({ cpu: '14.83', ram: '19.24', disk: '9.86', up: '1672991.43' }, calls),
  );
  assert.equal(
    out,
    '[VictoriaMetrics] node-exporter (10.142.0.117:9100): CPU 14,8 %, RAM 19,2 %, Disk /home 10 %, Uptime 19,4 Tage',
  );
  assert.deepEqual(calls, NODE_INSTANCE_QUERIES);
});

test('victoriametrics node-exporter: leere und partielle Antworten', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const tpl = vmTemplate({ profile: 'node-exporter', mountpoint: '/home' });
  const expected = '[VictoriaMetrics] node-exporter (Aggregat): keine Werte verfügbar.';
  for (const handler of [
    () => null,
    () => ({ status: 'error', data: { result: [] } }),
    nodeRequestHandler({ cpu: null, ram: null, disk: null, up: null }),
  ]) {
    assert.equal(renderVm(tpl, handler), expected);
  }
  const partial = renderVm(tpl, nodeRequestHandler({ cpu: '14.83', ram: null, disk: null, up: '1672991.43' }));
  assert.equal(
    partial,
    '[VictoriaMetrics] node-exporter (Aggregat): CPU 14,8 %, RAM nicht verfügbar, Disk /home nicht verfügbar, Uptime 19,4 Tage',
  );
});

test('victoriametrics: unbekanntes Profil faellt auf Telegraf zurueck', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const calls: string[] = [];
  const out = renderVm(vmTemplate({ profile: 'unbekannt' }), (_name, _path, opts) => {
    calls.push(String(((opts?.query ?? {}) as { query?: unknown }).query));
    return vmMetric('1');
  });
  assert.equal(out, '[VictoriaMetrics] hotel: CPU 1 %, RAM 1 %, Disk / 1 %, Uptime 0 Tage');
  assert.deepEqual(calls, [
    'cpu_usage_user{cpu="cpu-total",host="hotel"}',
    'mem_used_percent{host="hotel"}',
    'disk_used_percent{host="hotel",path="/"}',
    'system_uptime{host="hotel"}',
  ]);
});

test('victoriametrics Beispiel playground: rendert node-exporter-Aggregat mit Disk /home', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const calls: string[] = [];
  const out = renderVm(
    vmExampleTemplate('playground'),
    nodeRequestHandler({ cpu: '14.83', ram: '19.24', disk: '9.86', up: '1672991.43' }, calls),
  );
  assert.equal(
    out,
    '[VictoriaMetrics] node-exporter (Aggregat): CPU 14,8 %, RAM 19,2 %, Disk /home 10 %, Uptime 19,4 Tage',
  );
  assert.equal(calls.length, 4);
  assert.equal(calls.every((q) => q.includes('job="node-exporter"') && !q.includes('instance=')), true);
  assert.ok(calls[2]!.includes('mountpoint="/home"'));
});

// ---- beispiel-http ----

interface RequestCall {
  name?: string;
  path?: string;
  opts?: Record<string, unknown>;
}

function requestStub(payload: unknown, calls: RequestCall[] = []): (name: string, path: string, opts?: Record<string, unknown>) => unknown {
  return (name, path, opts) => {
    calls.push({ name, path, opts });
    return payload;
  };
}

test('beispiel-http: meine_ip liest ip_addr über Verbindung ${cap}_ip', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_meine_ip');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ ip_addr: '203.0.113.5' }, calls));
  assert.equal(out, 'Deine öffentliche IP-Adresse ist 203.0.113.5.');
  assert.deepEqual(calls, [{ name: '${cap}_ip', path: '', opts: undefined }]);
  for (const payload of [null, {}, { ip_addr: '' }]) {
    assert.equal(
      render(tpl, () => null, {}, () => payload),
      'Die öffentliche IP-Adresse konnte ich gerade nicht ermitteln.'
    );
  }
});

test('beispiel-http: Luftqualitaet mit AQI und PM2,5', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_luftqualitaet');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ current: { european_aqi: 42, pm2_5: 12.3 } }, calls));
  assert.equal(out, 'Luftqualitaet (europaeischer AQI): 42; PM2,5: 12.3 µg/m³.');
  assert.equal(calls[0]?.name, '${cap}_luft');
  assert.equal(calls[0]?.path, '');
  assert.deepEqual(calls[0]?.opts, {
    query: { latitude: 53.5511, longitude: 9.9937, current: 'european_aqi,pm2_5' },
  });
});

test('beispiel-http: fehlendes pm2_5 erzeugt keine leere Einheit', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_luftqualitaet');
  for (const current of [{ european_aqi: 42 }, { european_aqi: 42, pm2_5: null }]) {
    const out = render(tpl, () => null, {}, () => ({ current }));
    assert.equal(out, 'Luftqualitaet (europaeischer AQI): 42.');
    assert.equal(out.includes('PM2,5'), false);
    assert.equal(out.includes('µg/m³'), false);
  }
});

test('beispiel-http: leerer/fehlerhafter Abruf -> Hinweis', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_luftqualitaet');
  for (const payload of [null, {}, { current: {} }]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Die Luftqualitaet konnte ich gerade nicht ermitteln.');
  }
});

test('beispiel-http: posts liest GET /posts?_limit=3 über ${cap}_api', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_posts');
  const calls: RequestCall[] = [];
  const posts = [
    { id: 1, title: 'Eins' },
    { id: 2, title: 'Zwei' },
    { id: 3, title: 'Drei' },
  ];
  const out = render(tpl, () => null, {}, requestStub(posts, calls));
  assert.equal(out, '1: Eins; 2: Zwei; 3: Drei');
  assert.deepEqual(calls, [{ name: '${cap}_api', path: '/posts', opts: { query: { _limit: 3 } } }]);
  for (const payload of [null, [], {}]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Keine Beitraege gefunden.');
  }
});

test('beispiel-http: neuer_post sendet POST /posts über dieselbe Verbindung', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_neuer_post');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, { title: 'Titel', body: 'Text' }, requestStub({ id: 101 }, calls));
  assert.equal(out, 'Demo-API hat Beitrag 101 angenommen (wird nicht gespeichert).');
  assert.deepEqual(calls, [
    {
      name: '${cap}_api',
      path: '/posts',
      opts: { method: 'POST', body: { title: 'Titel', body: 'Text', userId: 1 } },
    },
  ]);
  assert.equal(render(tpl, () => null, {}, () => null), 'Der Demo-Beitrag konnte nicht gesendet werden.');
});

test('beispiel-http: abruf gibt Antwort als Text zurück', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_abruf');
  const calls: RequestCall[] = [];
  assert.equal(render(tpl, () => null, {}, requestStub('Hallo Welt', calls)), 'Hallo Welt');
  assert.deepEqual(calls, [{ name: '${cap}_url', path: '', opts: undefined }]);
  assert.equal(render(tpl, () => null, {}, () => ({ ok: true, n: 1 })), '{"ok":true,"n":1}');
  for (const payload of [null, '', undefined]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Der Abruf konnte gerade nicht ermittelt werden.');
  }
});

// ---- music-assistant/ma_players ----

function renderMaPlayers(raw: string | null): string {
  return renderMcp(templateOf('de', 'music-assistant', 'ma_players'), () => raw);
}

test('ma_players: normale Antwort mit zwei Spielern', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
  const raw = JSON.stringify([
    { player_id: 'Echo Wohnzimmer', name: 'Echo Wohnzimmer', state: 'playing', volume_level: 42, available: true },
    { player_id: '2050883107', name: 'Kueche', state: 'idle', volume_level: null, available: true },
  ]);
  assert.equal(
    renderMaPlayers(raw),
    'player_id=Echo Wohnzimmer | Echo Wohnzimmer | playing | vol=42\nplayer_id=2050883107 | Kueche | idle | vol=null',
  );
});

test('ma_players: leerer/fehlerhafter Abruf -> kein Player', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
  for (const raw of [null, '', '[]', '{"error":"boom"}', 'kein json']) {
    assert.equal(renderMaPlayers(raw), 'kein Player', `Antwort ${JSON.stringify(raw)}`);
  }
});

test('ma_players: inaktiver Spieler bleibt, HA-Kopie wird ausgeblendet', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
  const raw = JSON.stringify([
    { player_id: 'Echo Bad', name: 'Echo Bad', state: 'idle', volume_level: 0, available: false },
    { player_id: 'media_player.echo_bad', name: 'Echo Bad HA', state: 'idle', volume_level: 1, available: true },
  ]);
  assert.equal(renderMaPlayers(raw), 'player_id=Echo Bad | Echo Bad | idle | vol=0');
  assert.equal(
    renderMaPlayers(JSON.stringify([{ player_id: 'media_player.nur_ha', name: 'HA', state: 'idle' }])),
    'kein Player',
  );
});

test('ma_players: abweichende Formatierung, Feldreihenfolge und fehlende Felder', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
  const raw = `[
    {
      "name": "Wohnzimmer \\"Ost\\"",
      "state": "paused",
      "volume_level": 12.5,
      "available": false,
      "player_id": "abc-1"
    },
    {
      "player_id": "p2"
    }
  ]`;
  assert.equal(
    renderMaPlayers(raw),
    'player_id=abc-1 | Wohnzimmer "Ost" | paused | vol=12.5\nplayer_id=p2 | p2 | unbekannt | vol=null',
  );
});

// ---- open-meteo-wetter EN ----

const EN_WEATHER_SKIP = SKIP_MANIFEST('en', 'open-meteo-wetter');

function weatherTemplate(lang: string, overrides: Record<string, string> = {}): string {
  const raw = manifestOf(lang, 'open-meteo-wetter');
  const values: Record<string, string> = {};
  for (const p of raw.params ?? []) values[p.key] = p.default ?? '';
  Object.assign(values, overrides);
  let tpl = templateOf(lang, 'open-meteo-wetter', '${cap}_run');
  for (const [key, value] of Object.entries(values)) {
    tpl = tpl.split(`\${${key}}`).join(value);
  }
  assert.equal(/\$\{[a-z0-9_]+\}/i.test(tpl), false, 'unaufgeloester Platzhalter im Wetter-Template');
  return tpl;
}

const EN_WEATHER_FIXTURE = {
  current: {
    temperature_2m: 12.3,
    weather_code: 2,
    wind_speed_10m: 15,
    relative_humidity_2m: 65,
  },
  daily: {
    weather_code: [0, 77, 95],
    temperature_2m_max: [14.2, 10, 0],
    temperature_2m_min: [5.1, 3.5, -2.04],
    precipitation_probability_max: [20, 0, 80],
  },
};

const EN_WEATHER_OUTPUT = [
  'Current: 12.3 degrees, partly cloudy, wind 15 km/h, humidity 65 percent.',
  'Today: clear sky, 14.2 degrees during the day, 5.1 degrees at night, chance of rain 20 percent.',
  'Tomorrow: snow grains, 10 degrees during the day, 3.5 degrees at night, chance of rain 0 percent.',
  'Day after tomorrow: thunderstorm, 0 degrees during the day, -2 degrees at night, chance of rain 80 percent.',
  'Source: Open-Meteo.com (CC BY 4.0)',
].join('\n');

function enWeatherCurrent(code: number | null): unknown {
  return {
    current: {
      temperature_2m: 10,
      weather_code: code,
      wind_speed_10m: 1,
      relative_humidity_2m: 50,
    },
  };
}

test('open-meteo-wetter EN: 3 Tage englisch, Dezimalpunkt, Einheiten und Quelle am Ende', { skip: EN_WEATHER_SKIP }, () => {
  const out = render(weatherTemplate('en'), () => EN_WEATHER_FIXTURE);
  assert.equal(out, EN_WEATHER_OUTPUT);
  assertEnglishOutput(out, 'open-meteo-wetter EN 3 Tage');
  assert.doesNotMatch(out, /\d,\d/, 'kein Dezimalkomma');
  assert.match(out, /degrees/);
  assert.match(out, /percent/);
  assert.match(out, /km\/h/);
  assert.match(out, /^Today:/m);
  assert.match(out, /^Tomorrow:/m);
  assert.match(out, /^Day after tomorrow:/m);
  assert.equal(out.endsWith('Source: Open-Meteo.com (CC BY 4.0)'), true);
  assert.equal(out.split('\n').at(-1), 'Source: Open-Meteo.com (CC BY 4.0)');
});

test('open-meteo-wetter EN: forecast_days 1/2/3 und Klemmung 0/9/negativ/ungueltig', { skip: EN_WEATHER_SKIP }, () => {
  const cases: [string, string[]][] = [
    ['1', ['Today']],
    ['2', ['Today', 'Tomorrow']],
    ['3', ['Today', 'Tomorrow', 'Day after tomorrow']],
    ['0', ['Today']],
    ['9', ['Today', 'Tomorrow', 'Day after tomorrow']],
    ['-2', ['Today']],
    ['abc', ['Today']],
  ];
  for (const [days, expected] of cases) {
    const out = render(
      weatherTemplate('en', { forecast_days: days, attribution: '' }),
      () => EN_WEATHER_FIXTURE,
    );
    const labels = out.split('\n').map((line) => line.split(':')[0]);
    assert.deepEqual(labels, ['Current', ...expected], `forecast_days=${days}`);
    assertEnglishOutput(out, `open-meteo-wetter EN forecast_days=${days}`);
  }
});

test('open-meteo-wetter EN: WMO-Codes englisch inkl. 77, Gewitter und unbekanntem Code', { skip: EN_WEATHER_SKIP }, () => {
  const samples: [number, string][] = [
    [0, 'clear sky'],
    [1, 'mainly clear'],
    [2, 'partly cloudy'],
    [3, 'overcast'],
    [45, 'fog'],
    [48, 'fog'],
    [51, 'drizzle'],
    [53, 'drizzle'],
    [55, 'drizzle'],
    [56, 'freezing drizzle'],
    [57, 'freezing drizzle'],
    [61, 'rain'],
    [63, 'rain'],
    [65, 'rain'],
    [66, 'freezing rain'],
    [67, 'freezing rain'],
    [71, 'snowfall'],
    [73, 'snowfall'],
    [75, 'snowfall'],
    [77, 'snow grains'],
    [80, 'rain showers'],
    [81, 'rain showers'],
    [82, 'rain showers'],
    [85, 'snow showers'],
    [86, 'snow showers'],
    [95, 'thunderstorm'],
    [96, 'thunderstorm with hail'],
    [97, 'thunderstorm with hail'],
    [99, 'thunderstorm with hail'],
    [42, 'changeable conditions'],
  ];
  for (const [code, label] of samples) {
    const out = render(
      weatherTemplate('en', { attribution: '', forecast_days: '1' }),
      () => enWeatherCurrent(code),
    );
    assert.equal(
      out,
      `Current: 10 degrees, ${label}, wind 1 km/h, humidity 50 percent.`,
      `WMO ${code}`,
    );
    assertEnglishOutput(out, `open-meteo-wetter EN WMO ${code}`);
  }
});

test('open-meteo-wetter EN: 0 bleibt 0, null wird not available, fehlende Tagesdaten', { skip: EN_WEATHER_SKIP }, () => {
  const zero = render(
    weatherTemplate('en', { attribution: '', forecast_days: '1' }),
    () => ({
      current: { temperature_2m: 0, weather_code: 0, wind_speed_10m: 0, relative_humidity_2m: 0 },
      daily: {
        weather_code: [0],
        temperature_2m_max: [0],
        temperature_2m_min: [0],
        precipitation_probability_max: [0],
      },
    }),
  );
  assert.equal(
    zero,
    'Current: 0 degrees, clear sky, wind 0 km/h, humidity 0 percent.\n' +
      'Today: clear sky, 0 degrees during the day, 0 degrees at night, chance of rain 0 percent.',
  );
  assertEnglishOutput(zero, 'open-meteo-wetter EN Nullwerte');

  const nulls = render(
    weatherTemplate('en', { attribution: '', forecast_days: '1' }),
    () => ({
      current: {
        temperature_2m: null,
        weather_code: null,
        wind_speed_10m: null,
        relative_humidity_2m: null,
      },
      daily: {
        weather_code: [null],
        temperature_2m_max: [null],
        temperature_2m_min: [null],
        precipitation_probability_max: [null],
      },
    }),
  );
  assert.equal(
    nulls,
    'Current: not available, not available, wind not available, humidity not available.\n' +
      'Today: not available, not available during the day, not available at night, chance of rain not available.',
  );
  assertEnglishOutput(nulls, 'open-meteo-wetter EN nulls');

  const noDaily = render(
    weatherTemplate('en', { attribution: '', forecast_days: '3' }),
    () => ({
      current: { temperature_2m: 0, weather_code: 0, wind_speed_10m: 0, relative_humidity_2m: 0 },
    }),
  );
  assert.equal(noDaily, 'Current: 0 degrees, clear sky, wind 0 km/h, humidity 0 percent.');
  assertEnglishOutput(noDaily, 'open-meteo-wetter EN ohne Tagesdaten');
});

test('open-meteo-wetter EN: fehlender current oder leerer Abruf -> englischer Fehlersatz ohne Attribution', { skip: EN_WEATHER_SKIP }, () => {
  const expected = "I couldn't retrieve the weather right now.";
  const payloads: unknown[] = [
    null,
    {},
    { daily: EN_WEATHER_FIXTURE.daily },
  ];
  for (const payload of payloads) {
    const out = render(weatherTemplate('en'), () => payload);
    assert.equal(out, expected, `payload=${JSON.stringify(payload)}`);
    assertEnglishOutput(out, `open-meteo-wetter EN Fehler payload=${JSON.stringify(payload)}`);
    assert.equal(out.includes('Source: Open-Meteo.com'), false, 'keine Attribution als Ersatz');
  }
});

test('open-meteo-wetter EN: leere Attribution erzeugt keine Quellenzeile oder Leerzeilen', { skip: EN_WEATHER_SKIP }, () => {
  const expected = EN_WEATHER_OUTPUT.split('\n').slice(0, -1).join('\n');
  for (const attribution of ['', '   ']) {
    const out = render(
      weatherTemplate('en', { attribution }),
      () => EN_WEATHER_FIXTURE,
    );
    assert.equal(out, expected, `attribution=${JSON.stringify(attribution)}`);
    assertEnglishOutput(out, `open-meteo-wetter EN attribution=${JSON.stringify(attribution)}`);
    assert.equal(out.includes('Source:'), false);
    assert.equal(out.includes('\n\n'), false);
    assert.equal(out.trim(), out);
  }
});

test('searxng EN: inventory_prompt englisch mit language "en", technische Namen unveraendert', {
  skip: SKIP_MANIFEST('en', 'searxng') || SKIP_MANIFEST('de', 'searxng'),
}, () => {
  const de = manifestOf('de', 'searxng');
  const en = manifestOf('en', 'searxng');
  assert.equal(en.servers?.length, de.servers?.length);
  const enServer = en.servers?.[0];
  const deServer = de.servers?.[0];
  assert.ok(enServer, 'EN-Server fehlt');
  assert.ok(deServer, 'DE-Server fehlt');
  assert.match(enServer?.inventory_prompt ?? '', /language "en"/);
  assert.equal((enServer?.inventory_prompt ?? '').includes('language "de"'), false);
  assertEnglishOutput(enServer?.inventory_prompt ?? '', 'searxng EN inventory_prompt');
  assert.equal(enServer?.name, deServer?.name);
  assert.equal(enServer?.transport, deServer?.transport);
  assert.equal(enServer?.command, deServer?.command);
  assert.equal(enServer?.url, deServer?.url);
  assert.deepEqual(Object.keys(enServer?.env ?? {}), Object.keys(deServer?.env ?? {}));
  assert.deepEqual(en.allowTools, de.allowTools);
});

// ---- EN: beispiel-http ----

test('beispiel-http EN: technische Funktions- und Verbindungsnamen unveraendert', {
  skip: skipUnlessEn('beispiel-http') || SKIP_MANIFEST('de', 'beispiel-http'),
}, () => {
  const de = rawManifest('de', 'beispiel-http');
  const en = rawManifest('en', 'beispiel-http');
  assert.deepEqual(
    (en.functions ?? []).map((f) => f.name),
    (de.functions ?? []).map((f) => f.name),
  );
  assert.ok((en.functions ?? []).some((f) => f.name === '${cap}_meine_ip'));
  assert.ok((en.functions ?? []).some((f) => f.name === '${cap}_luftqualitaet'));
  assert.deepEqual(
    (en.httpConnections ?? []).map((c) => c.name),
    (de.httpConnections ?? []).map((c) => c.name),
  );
  assert.deepEqual(en.allowTools, de.allowTools);
});

test('beispiel-http EN: meine_ip liest ip_addr ueber Verbindung demo_ip', {
  skip: skipUnlessEn('beispiel-http'),
}, () => {
  const tpl = enFunctionTemplate('beispiel-http', '${cap}_meine_ip');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ ip_addr: '203.0.113.5' }, calls));
  assert.equal(out, 'Your public IP address is 203.0.113.5.');
  assertEnglishOutput(out, 'beispiel-http EN meine_ip');
  assert.deepEqual(calls, [{ name: 'demo_ip', path: '', opts: undefined }]);
  for (const payload of [null, {}, { ip_addr: '' }]) {
    const fail = render(tpl, () => null, {}, () => payload);
    assert.equal(fail, "I couldn't determine the public IP address right now.");
    assertEnglishOutput(fail, 'beispiel-http EN meine_ip Fehler');
  }
});

test('beispiel-http EN: Luftqualitaet mit AQI und PM2.5, fehlende Teile', {
  skip: skipUnlessEn('beispiel-http'),
}, () => {
  const tpl = enFunctionTemplate('beispiel-http', '${cap}_luftqualitaet');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ current: { european_aqi: 42, pm2_5: 12.3 } }, calls));
  assert.equal(out, 'Air quality (European AQI): 42; PM2.5: 12.3 µg/m³.');
  assertEnglishOutput(out, 'beispiel-http EN Luftqualitaet');
  assert.equal(calls[0]?.name, 'demo_luft');
  assert.equal(calls[0]?.path, '');
  assert.deepEqual(calls[0]?.opts, {
    query: { latitude: 53.5511, longitude: 9.9937, current: 'european_aqi,pm2_5' },
  });
  for (const current of [{ european_aqi: 42 }, { european_aqi: 42, pm2_5: null }]) {
    const missing = render(tpl, () => null, {}, () => ({ current }));
    assert.equal(missing, 'Air quality (European AQI): 42.');
    assertEnglishOutput(missing, 'beispiel-http EN Luftqualitaet ohne PM2.5');
    assert.equal(missing.includes('PM2.5'), false);
    assert.equal(missing.includes('µg/m³'), false);
  }
  const pmOnly = render(tpl, () => null, {}, () => ({ current: { pm2_5: 12.3 } }));
  assert.ok(pmOnly.includes('PM2.5: 12.3 µg/m³'));
  assert.equal(pmOnly.includes('European AQI'), false);
  assertEnglishOutput(pmOnly, 'beispiel-http EN Luftqualitaet nur PM2.5');
  for (const payload of [null, {}, { current: {} }]) {
    const fail = render(tpl, () => null, {}, () => payload);
    assert.equal(fail, "I couldn't determine the air quality right now.");
    assertEnglishOutput(fail, 'beispiel-http EN Luftqualitaet Fehler');
  }
});

test('beispiel-http EN: posts liest GET /posts?_limit=3 ueber demo_api', {
  skip: skipUnlessEn('beispiel-http'),
}, () => {
  const tpl = enFunctionTemplate('beispiel-http', '${cap}_posts');
  const calls: RequestCall[] = [];
  const posts = [
    { id: 1, title: 'First' },
    { id: 2, title: 'Second' },
    { id: 3, title: 'Third' },
  ];
  const out = render(tpl, () => null, {}, requestStub(posts, calls));
  assert.equal(out, '1: First; 2: Second; 3: Third');
  assertEnglishOutput(out, 'beispiel-http EN posts');
  assert.deepEqual(calls, [{ name: 'demo_api', path: '/posts', opts: { query: { _limit: 3 } } }]);
  for (const payload of [null, [], {}]) {
    const empty = render(tpl, () => null, {}, () => payload);
    assert.equal(empty, 'No posts found.');
    assertEnglishOutput(empty, 'beispiel-http EN posts leer');
  }
});

test('beispiel-http EN: neuer_post sendet POST /posts ueber demo_api', {
  skip: skipUnlessEn('beispiel-http'),
}, () => {
  const tpl = enFunctionTemplate('beispiel-http', '${cap}_neuer_post');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, { title: 'Title', body: 'Text' }, requestStub({ id: 101 }, calls));
  assert.equal(out, 'Demo API accepted post 101 (not stored).');
  assertEnglishOutput(out, 'beispiel-http EN neuer_post');
  assert.deepEqual(calls, [
    {
      name: 'demo_api',
      path: '/posts',
      opts: { method: 'POST', body: { title: 'Title', body: 'Text', userId: 1 } },
    },
  ]);
  const fail = render(tpl, () => null, {}, () => null);
  assert.equal(fail, 'The demo post could not be sent.');
  assertEnglishOutput(fail, 'beispiel-http EN neuer_post Fehler');
});

test('beispiel-http EN: abruf gibt Antwort als Text zurueck', {
  skip: skipUnlessEn('beispiel-http'),
}, () => {
  const tpl = enFunctionTemplate('beispiel-http', '${cap}_abruf');
  const calls: RequestCall[] = [];
  const text = render(tpl, () => null, {}, requestStub('Hello World', calls));
  assert.equal(text, 'Hello World');
  assertEnglishOutput(text, 'beispiel-http EN abruf Text');
  assert.deepEqual(calls, [{ name: 'demo_url', path: '', opts: undefined }]);
  const json = render(tpl, () => null, {}, () => ({ ok: true, n: 1 }));
  assert.equal(json, '{"ok":true,"n":1}');
  assertEnglishOutput(json, 'beispiel-http EN abruf JSON');
  for (const payload of [null, '', undefined]) {
    const fail = render(tpl, () => null, {}, () => payload);
    assert.equal(fail, "The fetch didn't return a result right now.");
    assertEnglishOutput(fail, 'beispiel-http EN abruf Fehler');
  }
});

// ---- EN: beispiel-home-assistant ----

function renderHomeAssistant(states: Record<string, string | null>, hour: number): string {
  const tpl = enFunctionTemplate('beispiel-home-assistant', '${cap}');
  return renderWith(tpl, {
    index: { state: (id) => states[id] ?? null },
    now: { hour, weekday: 'Wednesday', date: '1/1/2026', time: '12:00' },
  });
}

test('beispiel-home-assistant EN: Begruessung nach now.hour', {
  skip: skipUnlessEn('beispiel-home-assistant'),
}, () => {
  const cases: [number, string][] = [
    [4, 'Hello'],
    [5, 'Good morning'],
    [10, 'Good morning'],
    [11, 'Hello'],
    [16, 'Hello'],
    [17, 'Good evening'],
    [23, 'Good evening'],
  ];
  for (const [hour, greeting] of cases) {
    const out = renderHomeAssistant({ 'sun.sun': 'above_horizon', 'zone.home': '0' }, hour);
    assert.equal(out, `${greeting}. The sun is above the horizon. Nobody is home.`, `hour=${hour}`);
    assertEnglishOutput(out, `beispiel-home-assistant EN hour=${hour}`);
  }
});

test('beispiel-home-assistant EN: Sonne und Belegung inkl. Leer-/Fehlerpfad', {
  skip: skipUnlessEn('beispiel-home-assistant'),
}, () => {
  const one = renderHomeAssistant({ 'sun.sun': 'above_horizon', 'zone.home': '1' }, 12);
  assert.equal(one, 'Hello. The sun is above the horizon. One person is home.');
  assertEnglishOutput(one, 'beispiel-home-assistant EN eine Person');

  const many = renderHomeAssistant({ 'sun.sun': 'below_horizon', 'zone.home': '3' }, 12);
  assert.equal(many, 'Hello. The sun is below the horizon. 3 people are home.');
  assertEnglishOutput(many, 'beispiel-home-assistant EN drei Personen');

  for (const value of ['unknown', 'unavailable', '']) {
    const out = renderHomeAssistant({ 'sun.sun': 'above_horizon', 'zone.home': value }, 12);
    assert.equal(out, 'Hello. The sun is above the horizon. Occupancy is unknown.');
    assertEnglishOutput(out, `beispiel-home-assistant EN zone=${JSON.stringify(value)}`);
  }

  const empty = renderHomeAssistant({ 'sun.sun': null, 'zone.home': '0' }, 12);
  assert.equal(empty, 'Hello. The sun is below the horizon. Nobody is home.');
  assertEnglishOutput(empty, 'beispiel-home-assistant EN fehlender Sonnenstatus');
});

// ---- EN: brave-search ----

function renderBrave(
  args: Record<string, unknown>,
  handlers: Record<string, string | null | undefined>
): { out: string; calls: { tool: string; args: Record<string, unknown> }[] } {
  const tpl = enFunctionTemplate('brave-search', 'recherche');
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  const mcp = {
    call: (
      tool: string,
      callArgs: Record<string, unknown> = {},
      opts: Record<string, unknown> = {}
    ): string | null => {
      const when = typeof opts.when === 'string' ? opts.when : '';
      if (when) {
        const queryOk = !when.includes('args.query') || Boolean(args.query && String(args.query).trim());
        const urlOk = !when.includes('args.url') || Boolean(args.url && String(args.url).trim());
        if (!queryOk || !urlOk) return null;
      }
      calls.push({ tool, args: callArgs });
      let result = handlers[tool] ?? null;
      if ((result === null || result.trim() === '') && typeof opts.fallback === 'string') {
        const fallback = opts.fallback;
        const fallbackValue = handlers[fallback] ?? null;
        calls.push({ tool: fallback, args: callArgs });
        if (fallbackValue !== null && fallbackValue.trim() !== '') result = fallbackValue;
      }
      return result;
    },
  };
  const out = renderWith(tpl, { mcp, args });
  return { out, calls };
}

test('brave-search EN: Suche-only liefert Treffer und Auswertungsregel ohne Feed-Abruf', {
  skip: skipUnlessEn('brave-search'),
}, () => {
  const { out, calls } = renderBrave(
    { query: 'latest news Germany' },
    { searxng_web_search: 'Result: example.org/news' },
  );
  assert.ok(out.includes('Result: example.org/news'));
  assert.ok(out.includes('[Evaluation:'));
  assert.equal(out.includes('--- FEED-PROBE ---'), false);
  assertEnglishOutput(out, 'brave-search EN Suche-only');
  assert.deepEqual(calls, [
    { tool: 'searxng_web_search', args: { query: 'latest news Germany' } },
  ]);
});

test('brave-search EN: Suche plus Feed liest https://<domain>/rss', {
  skip: skipUnlessEn('brave-search'),
}, () => {
  const { out, calls } = renderBrave(
    { query: 'latest at heise', url: 'heise.de' },
    {
      searxng_web_search: 'Hit: heise.de/article',
      web_url_read: '<rss><title>Heise</title></rss>',
    },
  );
  assert.ok(out.includes('Hit: heise.de/article'));
  assert.ok(out.includes('--- FEED-PROBE ---'));
  assert.ok(out.includes('<rss><title>Heise</title></rss>'));
  assert.ok(out.includes('[Evaluation:'));
  assertEnglishOutput(out, 'brave-search EN Suche+Feed');
  assert.deepEqual(calls, [
    { tool: 'searxng_web_search', args: { query: 'latest at heise' } },
    { tool: 'web_url_read', args: { url: 'https://heise.de/rss', maxLength: 6000 } },
  ]);

  const feedOnly = renderBrave({ url: 'heise.de' }, { web_url_read: '<rss/>' });
  assert.ok(feedOnly.out.includes('--- FEED-PROBE ---'));
  assert.ok(feedOnly.out.includes('<rss/>'));
  assert.ok(feedOnly.out.includes('[Evaluation:'));
  assertEnglishOutput(feedOnly.out, 'brave-search EN Feed-only');
  assert.deepEqual(feedOnly.calls, [
    { tool: 'web_url_read', args: { url: 'https://heise.de/rss', maxLength: 6000 } },
  ]);
});

test('brave-search EN: Fallback auf Brave und leere Antwort -> Hinweis ohne Auswertung', {
  skip: skipUnlessEn('brave-search'),
}, () => {
  const fallback = renderBrave(
    { query: 'test' },
    { searxng_web_search: '', brave_web_search: 'Brave hit' },
  );
  assert.ok(fallback.out.includes('Brave hit'));
  assert.ok(fallback.out.includes('[Evaluation:'));
  assertEnglishOutput(fallback.out, 'brave-search EN Fallback');
  assert.deepEqual(fallback.calls.map((c) => c.tool), ['searxng_web_search', 'brave_web_search']);

  for (const handlers of [
    { searxng_web_search: '   ', brave_web_search: '' },
    {},
  ]) {
    const { out } = renderBrave({ query: 'test' }, handlers);
    assert.equal(out, 'recherche: no hits or search tools not available.');
    assert.equal(out.includes('[Evaluation:'), false);
    assert.equal(out.includes('--- FEED-PROBE ---'), false);
    assertEnglishOutput(out, 'brave-search EN leer');
  }
});

test('brave-search EN: fehlender Suchbegriff -> Hinweis ohne Werkzeugaufruf', {
  skip: skipUnlessEn('brave-search'),
}, () => {
  for (const args of [{}, { query: '   ' }]) {
    const { out, calls } = renderBrave(args, {});
    assert.equal(out, 'recherche: search term missing. Please provide a search term (query).');
    assertEnglishOutput(out, 'brave-search EN fehlende query');
    assert.deepEqual(calls, []);
  }
});

// ---- EN: shell-command ----

test('shell-command EN: Beispiel-IDs/functions unveraendert und sichtbare Ausgabesaetze mit Dezimalpunkt', {
  skip: skipUnlessEn('shell-command') || SKIP_MANIFEST('de', 'shell-command'),
}, () => {
  const de = rawManifest('de', 'shell-command');
  const en = rawManifest('en', 'shell-command');
  assert.deepEqual(
    (en.examples ?? []).map((e) => ({ id: e.id, functions: e.functions })),
    (de.examples ?? []).map((e) => ({ id: e.id, functions: e.functions })),
  );
  const expected: Record<string, string[]> = {
    uptime: [
      'The system uptime is ',
      'The system uptime is 1 day.',
      'I could not determine the system uptime.',
      '%.1f',
    ],
    'cpu-type': ['The CPU is ', 'I could not determine the CPU type.'],
    speicherplatz: ['Disk space on /: ', 'I could not determine the disk space.'],
  };
  for (const [id, needles] of Object.entries(expected)) {
    const ex = (en.examples ?? []).find((e) => e.id === id);
    assert.ok(ex, `EN-Beispiel ${id} fehlt`);
    const command = ex.params?.command ?? '';
    for (const needle of needles) {
      assert.ok(command.includes(needle), `shell-command EN ${id}: "${needle}" fehlt`);
    }
    assert.equal(
      /replace(?:All)?\(\s*['"]\.['"]\s*,\s*['"],['"]\s*\)/.test(command),
      false,
      `shell-command EN ${id}: Dezimalkomma-Ersetzung`,
    );
  }
});

test('shell-command EN: shell-Stub liefert Beispielsatz und Fehlersatz, Befehl wird durchgereicht', {
  skip: skipUnlessEn('shell-command'),
}, () => {
  const examples = rawManifest('en', 'shell-command').examples ?? [];
  const cases: [string, string][] = [
    ['uptime', 'The system uptime is 12.5 days.'],
    ['uptime', 'I could not determine the system uptime.'],
    ['cpu-type', 'The CPU is Example CPU.'],
    ['speicherplatz', 'Disk space on /: 12G free of 50G (24% used).'],
  ];
  for (const [id, output] of cases) {
    const ex = examples.find((e) => e.id === id);
    assert.ok(ex);
    const command = ex.params?.command ?? '';
    const tpl = enFunctionTemplate('shell-command', '${cap}_run', { command });
    let seen = '';
    const out = renderWith(tpl, {
      shell: (cmd) => {
        seen = decodeShellCommand(cmd);
        return output;
      },
    });
    assert.equal(seen, command, `shell-command EN ${id}: Befehl nicht durchgereicht`);
    assert.equal(out, output);
    assertEnglishOutput(out, `shell-command EN ${id}`);
  }
});

// ---- EN: strompreis ----

test('strompreis EN: Sommerdatum (CEST) mit Dezimalpunkt und ct/kWh', {
  skip: skipUnlessEn('strompreis'),
}, () => {
  const tpl = enFunctionTemplate('strompreis', '${cap}');
  const fixture = {
    data: [
      marketSlot(1782900000, 105),
      marketSlot(1782903600, 55),
      marketSlot(1782907200, 205),
    ],
  };
  const out = render(tpl, () => fixture);
  assert.equal(
    out,
    'Electricity price in Germany (aWATTar): current 10.5 ct/kWh; cheapest slot at 13:00 with 5.5 ct/kWh, most expensive slot at 14:00 with 20.5 ct/kWh.',
  );
  assertEnglishOutput(out, 'strompreis EN CEST');
  assert.ok(out.includes('ct/kWh'));
});

test('strompreis EN: Winterdatum (CET) mit Dezimalpunkt und ct/kWh', {
  skip: skipUnlessEn('strompreis'),
}, () => {
  const tpl = enFunctionTemplate('strompreis', '${cap}');
  const fixture = {
    data: [
      marketSlot(1768471200, 85),
      marketSlot(1768474800, 35),
      marketSlot(1768478400, 155),
    ],
  };
  const out = render(tpl, () => fixture);
  assert.equal(
    out,
    'Electricity price in Germany (aWATTar): current 8.5 ct/kWh; cheapest slot at 12:00 with 3.5 ct/kWh, most expensive slot at 13:00 with 15.5 ct/kWh.',
  );
  assertEnglishOutput(out, 'strompreis EN CET');
});

test('strompreis EN: leerer/fehlerhafter Abruf -> englische Meldung', {
  skip: skipUnlessEn('strompreis'),
}, () => {
  const tpl = enFunctionTemplate('strompreis', '${cap}');
  const expected = 'Electricity price in Germany (aWATTar): the price is currently not available.';
  for (const payload of [null, {}, { data: [] }, { data: [{}] }]) {
    const out = render(tpl, () => payload);
    assert.equal(out, expected, `payload=${JSON.stringify(payload)}`);
    assertEnglishOutput(out, 'strompreis EN Fehler');
  }
});

// ---- EN: victoriametrics-telegraf ----

function vmTemplateEn(): string {
  return enFunctionTemplate('victoriametrics-telegraf', '${cap}');
}

test('victoriametrics EN: alle Metriken vorhanden mit Dezimalpunkt', {
  skip: skipUnlessEn('victoriametrics-telegraf'),
}, () => {
  const out = renderVm(
    vmTemplateEn(),
    vmRequestHandler({ cpu: '42.3', ram: '63.5', disk: '71.6', up: '216000' }, 'demo_api'),
  );
  assert.equal(out, '[VictoriaMetrics] hotel: CPU 42.3 %, RAM 63.5 %, Disk / 72 %, Uptime 2.5 days');
  assertEnglishOutput(out, 'victoriametrics EN alle Metriken');
});

test('victoriametrics EN: leere/fehlerhafte Antworten -> no values available ohne Fake-0%', {
  skip: skipUnlessEn('victoriametrics-telegraf'),
}, () => {
  const tpl = vmTemplateEn();
  const expected = '[VictoriaMetrics] hotel: no values available.';
  for (const handler of [
    () => null,
    () => ({ status: 'error', data: { result: [] } }),
    vmRequestHandler({ cpu: null, ram: null, disk: null, up: null }, 'demo_api'),
  ]) {
    const out = renderVm(tpl, handler);
    assert.equal(out, expected);
    assert.equal(out.includes('0 %'), false);
    assert.equal(out.includes('0 days'), false);
    assertEnglishOutput(out, 'victoriametrics EN leer');
  }
});

test('victoriametrics EN: partielle Antwort nennt nur vorhandene Werte, keine Fake-0%', {
  skip: skipUnlessEn('victoriametrics-telegraf'),
}, () => {
  const out = renderVm(
    vmTemplateEn(),
    vmRequestHandler({ cpu: '42.3', ram: null, disk: null, up: '216000' }, 'demo_api'),
  );
  assert.equal(
    out,
    '[VictoriaMetrics] hotel: CPU 42.3 %, RAM not available, Disk / not available, Uptime 2.5 days',
  );
  assert.equal(out.includes('RAM 0'), false);
  assert.equal(out.includes('Disk / 0'), false);
  assertEnglishOutput(out, 'victoriametrics EN partiell');
});

test('victoriametrics EN node-exporter: Aggregat und Instanz mit Dezimalpunkt und Fallback', {
  skip: skipUnlessEn('victoriametrics-telegraf'),
}, () => {
  const calls: string[] = [];
  const aggregate = renderVm(
    enFunctionTemplate('victoriametrics-telegraf', '${cap}', { profile: 'node-exporter' }),
    nodeRequestHandler({ cpu: '14.83', ram: '19.24', disk: '9.86', up: '1672991.43' }, calls, 'demo_api'),
  );
  assert.equal(
    aggregate,
    '[VictoriaMetrics] node-exporter (aggregate): CPU 14.8 %, RAM 19.2 %, Disk / 10 %, Uptime 19.4 days',
  );
  assert.equal(aggregate.includes('hotel'), false);
  assertEnglishOutput(aggregate, 'victoriametrics EN node aggregate');
  assert.deepEqual(calls, NODE_AGGREGATE_QUERIES);

  const instanceCalls: string[] = [];
  const instance = renderVm(
    enFunctionTemplate('victoriametrics-telegraf', '${cap}', {
      profile: 'node-exporter',
      instance: '10.142.0.117:9100',
      mountpoint: '/home',
    }),
    nodeRequestHandler({ cpu: '14.83', ram: '19.24', disk: '9.86', up: '1672991.43' }, instanceCalls, 'demo_api'),
  );
  assert.equal(
    instance,
    '[VictoriaMetrics] node-exporter (10.142.0.117:9100): CPU 14.8 %, RAM 19.2 %, Disk /home 10 %, Uptime 19.4 days',
  );
  assertEnglishOutput(instance, 'victoriametrics EN node instance');
  assert.deepEqual(instanceCalls, NODE_INSTANCE_QUERIES);

  const fallback = renderVm(
    enFunctionTemplate('victoriametrics-telegraf', '${cap}', { profile: 'unknown' }),
    vmRequestHandler({ cpu: '42.3', ram: '63.5', disk: '71.6', up: '216000' }, 'demo_api'),
  );
  assert.equal(fallback, '[VictoriaMetrics] hotel: CPU 42.3 %, RAM 63.5 %, Disk / 72 %, Uptime 2.5 days');
  assertEnglishOutput(fallback, 'victoriametrics EN node fallback');
});

test('victoriametrics EN node-exporter: leere/partielle Antworten und Beispiel playground', {
  skip: skipUnlessEn('victoriametrics-telegraf'),
}, () => {
  const tpl = enFunctionTemplate('victoriametrics-telegraf', '${cap}', {
    profile: 'node-exporter',
    mountpoint: '/home',
  });
  const expected = '[VictoriaMetrics] node-exporter (aggregate): no values available.';
  for (const handler of [
    () => null,
    () => ({ status: 'error', data: { result: [] } }),
    nodeRequestHandler({ cpu: null, ram: null, disk: null, up: null }, [], 'demo_api'),
  ]) {
    const out = renderVm(tpl, handler);
    assert.equal(out, expected);
    assert.equal(out.includes('0 %'), false);
    assert.equal(out.includes('0 days'), false);
    assertEnglishOutput(out, 'victoriametrics EN node leer');
  }
  const partial = renderVm(
    tpl,
    nodeRequestHandler({ cpu: '14.83', ram: null, disk: null, up: '1672991.43' }, [], 'demo_api'),
  );
  assert.equal(
    partial,
    '[VictoriaMetrics] node-exporter (aggregate): CPU 14.8 %, RAM not available, Disk /home not available, Uptime 19.4 days',
  );
  assertEnglishOutput(partial, 'victoriametrics EN node partiell');

  const calls: string[] = [];
  const playground = renderVm(
    vmExampleTemplate('playground', 'en', 'demo'),
    nodeRequestHandler({ cpu: '14.83', ram: '19.24', disk: '9.86', up: '1672991.43' }, calls, 'demo_api'),
  );
  assert.equal(
    playground,
    '[VictoriaMetrics] node-exporter (aggregate): CPU 14.8 %, RAM 19.2 %, Disk /home 10 %, Uptime 19.4 days',
  );
  assertEnglishOutput(playground, 'victoriametrics EN playground');
  assert.equal(calls.length, 4);
  assert.ok(calls[2]!.includes('mountpoint="/home"'));
});

// ---- EN: portainer ----

function portainerTemplate(fnName: string): string {
  return enFunctionTemplate('portainer', fnName, {
    base_url: 'http://portainer.local:9000',
    api_key: 'test-key',
  });
}

test('portainer EN: System/Endpoints/Stacks/Images Happy Path und Fehlerpfad', {
  skip: skipUnlessEn('portainer'),
}, () => {
  const urls: string[] = [];
  const system = render(
    portainerTemplate('${cap}_system'),
    (url) => {
      urls.push(url);
      return { Version: '2.19.1', InstanceID: 'abc' };
    },
  );
  assert.equal(system, 'Portainer 2.19.1 (instance abc).');
  assertEnglishOutput(system, 'portainer EN system');
  assert.equal(urls.at(-1), 'demo_api:/api/system/status');

  const systemDown = render(portainerTemplate('${cap}_system'), () => null);
  assert.equal(systemDown, 'Portainer does not respond or denies access (check URL, LAN checkbox and API key).');
  assertEnglishOutput(systemDown, 'portainer EN system Fehler');

  const endpoints = render(portainerTemplate('${cap}_endpoints'), () => [
    { Id: 1, Name: 'local', URL: 'http://portainer.local:9000', Status: 1 },
    { Id: 2, Name: 'remote', URL: 'http://remote.example:9000', Status: 2 },
  ]);
  assert.equal(
    endpoints,
    '#1: local (http://portainer.local:9000, online); #2: remote (http://remote.example:9000, offline)',
  );
  assertEnglishOutput(endpoints, 'portainer EN endpoints');
  const endpointsEmpty = render(portainerTemplate('${cap}_endpoints'), () => []);
  assert.equal(endpointsEmpty, 'No endpoints found.');
  assertEnglishOutput(endpointsEmpty, 'portainer EN endpoints leer');
  const endpointsNull = render(portainerTemplate('${cap}_endpoints'), () => null);
  assert.equal(endpointsNull, 'Portainer does not respond or denies access (check URL, LAN checkbox and API key).');
  assertEnglishOutput(endpointsNull, 'portainer EN endpoints Fehler');
  const endpointsInvalid = render(portainerTemplate('${cap}_endpoints'), () => ({ message: 'Unauthorized' }));
  assert.equal(endpointsInvalid, 'Portainer does not respond or denies access (check URL, LAN checkbox and API key).');
  assertEnglishOutput(endpointsInvalid, 'portainer EN endpoints ungueltige Antwort');

  const stacks = render(portainerTemplate('${cap}_stacks'), () => [{ Name: 'app', Status: 1 }]);
  assert.equal(stacks, 'app (1)');
  assertEnglishOutput(stacks, 'portainer EN stacks');
  const stacksEmpty = render(portainerTemplate('${cap}_stacks'), () => null);
  assert.equal(stacksEmpty, 'Portainer does not respond or denies access (check URL, LAN checkbox and API key).');
  assertEnglishOutput(stacksEmpty, 'portainer EN stacks leer');

  const images = render(portainerTemplate('${cap}_images'), () => [
    { RepoTags: ['nginx:latest'], Id: 'sha256:1' },
    { Id: 'sha256:2' },
  ]);
  assert.equal(images, 'nginx:latest, sha256:2');
  assertEnglishOutput(images, 'portainer EN images');
  const imagesEmpty = render(portainerTemplate('${cap}_images'), () => []);
  assert.equal(imagesEmpty, 'No images found on endpoint 1 (or Portainer does not respond/denies access; check URL, LAN checkbox and API key).');
  assertEnglishOutput(imagesEmpty, 'portainer EN images leer');

  // Leere/null/fehlende RepoTags fallen auf die Image-ID zurueck.
  const imagesNullTags = render(portainerTemplate('${cap}_images'), () => [
    { RepoTags: null, Id: 'sha256:a' },
    { RepoTags: [], Id: 'sha256:b' },
    { RepoTags: [''], Id: 'sha256:c' },
    { Id: 'sha256:d' },
  ]);
  assert.equal(imagesNullTags, 'sha256:a, sha256:b, sha256:c, sha256:d');
  assert.doesNotMatch(imagesNullTags, /undefined|null/);
  assertEnglishOutput(imagesNullTags, 'portainer EN images leere RepoTags');

  // Fehlende URL: Fallback PublicURL, sonst neutraler Text.
  const endpointsNoUrl = render(portainerTemplate('${cap}_endpoints'), () => [
    { Id: 1, Name: 'local', URL: null, PublicURL: 'http://public.example:9000', Status: 1 },
    { Id: 2, Name: 'edge', URL: null, PublicURL: null, Status: 2 },
  ]);
  assert.equal(
    endpointsNoUrl,
    '#1: local (http://public.example:9000, online); #2: edge (no URL, offline)',
  );
  assert.doesNotMatch(endpointsNoUrl, /undefined|null/);
  assertEnglishOutput(endpointsNoUrl, 'portainer EN endpoints ohne URL');

  // Fehlender State/Name: neutraler Platzhalter bzw. ID-Fallback.
  const containersMissing = render(portainerTemplate('${cap}_containers'), () => [
    { Names: ['/web'], State: 'running', Id: 'a' },
    { Id: 'b' },
  ]);
  assert.equal(containersMissing, 'web (running), b (unknown)');
  assert.doesNotMatch(containersMissing, /undefined|null/);
  assertEnglishOutput(containersMissing, 'portainer EN containers fehlende Felder');
});

test('portainer EN: containers und container_inspect mit Endpoint/ID und Fehlerpfad', {
  skip: skipUnlessEn('portainer'),
}, () => {
  const containerUrls: string[] = [];
  const containers = render(
    portainerTemplate('${cap}_containers'),
    (url) => {
      containerUrls.push(url);
      return [
        { Names: ['/web'], State: 'running', Id: 'a' },
        { Names: ['/db'], State: 'exited', Id: 'b' },
      ];
    },
  );
  assert.equal(containers, 'web (running), db (exited)');
  assertEnglishOutput(containers, 'portainer EN containers');
  assert.equal(containerUrls.at(-1), 'demo_api:/api/endpoints/1/docker/containers/json?all=1');

  const containersCustom = render(
    portainerTemplate('${cap}_containers'),
    () => [{ Names: ['/api'], State: 'running', Id: 'c' }],
    { endpoint: 2 },
  );
  assert.equal(containersCustom, 'api (running)');
  assertEnglishOutput(containersCustom, 'portainer EN containers endpoint=2');

  const containersEmpty = render(portainerTemplate('${cap}_containers'), () => [], { endpoint: 2 });
  assert.equal(containersEmpty, 'No containers found on endpoint 2 (or Portainer does not respond/denies access; check URL, LAN checkbox and API key).');
  assertEnglishOutput(containersEmpty, 'portainer EN containers leer');

  const inspectUrls: string[] = [];
  const inspect = render(
    portainerTemplate('${cap}_container_inspect'),
    (url) => {
      inspectUrls.push(url);
      return { Id: 'x', Name: '/web', State: { Status: 'running' }, Config: { Image: 'nginx' } };
    },
    { id: 'web app', endpoint: 3 },
  );
  assert.equal(inspect, 'Container /web: status running, image nginx (endpoint 3).');
  assertEnglishOutput(inspect, 'portainer EN container_inspect');
  assert.equal(inspectUrls.at(-1), 'demo_api:/api/endpoints/3/docker/containers/web%20app/json');

  const inspectMissing = render(
    portainerTemplate('${cap}_container_inspect'),
    () => null,
    { id: 'web' },
  );
  assert.equal(inspectMissing, 'Container not found on endpoint 1 (or Portainer does not respond/denies access; check URL, LAN checkbox and API key).');
  assertEnglishOutput(inspectMissing, 'portainer EN container_inspect Fehler');
});

test('portainer DE: Grenzfaelle leere RepoTags, URL/PublicURL null, fehlender State', {
  skip: SKIP_MANIFEST('de', 'portainer'),
}, () => {
  const portainerDe = (fnName: string): string =>
    langFunctionTemplate('de', 'portainer', fnName, {
      base_url: 'http://portainer.local:9000',
      api_key: 'test-key',
    });

  const images = render(portainerDe('${cap}_images'), () => [
    { RepoTags: ['nginx:latest'], Id: 'sha256:1' },
    { RepoTags: null, Id: 'sha256:a' },
    { RepoTags: [], Id: 'sha256:b' },
    { RepoTags: [''], Id: 'sha256:c' },
    { Id: 'sha256:d' },
  ]);
  assert.equal(images, 'nginx:latest, sha256:a, sha256:b, sha256:c, sha256:d');
  assert.doesNotMatch(images, /undefined|null/);

  const endpoints = render(portainerDe('${cap}_endpoints'), () => [
    { Id: 1, Name: 'local', URL: 'http://portainer.local:9000', Status: 1 },
    { Id: 2, Name: 'public', URL: null, PublicURL: 'http://public.example:9000', Status: 1 },
    { Id: 3, Name: 'edge', URL: null, PublicURL: null, Status: 2 },
  ]);
  assert.equal(
    endpoints,
    '#1: local (http://portainer.local:9000, online); #2: public (http://public.example:9000, online); #3: edge (keine URL, offline)',
  );
  assert.doesNotMatch(endpoints, /undefined|null/);

  const endpointsEmpty = render(portainerDe('${cap}_endpoints'), () => []);
  assert.equal(endpointsEmpty, 'Keine Endpunkte gefunden.');
  const endpointsNull = render(portainerDe('${cap}_endpoints'), () => null);
  assert.equal(endpointsNull, 'Portainer antwortet nicht oder verweigert den Zugriff (URL, LAN-Haken und API-Key prüfen).');
  const endpointsInvalid = render(portainerDe('${cap}_endpoints'), () => ({ message: 'Unauthorized' }));
  assert.equal(endpointsInvalid, 'Portainer antwortet nicht oder verweigert den Zugriff (URL, LAN-Haken und API-Key prüfen).');

  const containers = render(portainerDe('${cap}_containers'), () => [
    { Names: ['/web'], State: 'running', Id: 'a' },
    { Id: 'b' },
  ]);
  assert.equal(containers, 'web (running), b (unbekannt)');
  assert.doesNotMatch(containers, /undefined|null/);
});

// ---- EN: music-assistant/ma_players ----

function renderMaPlayersEn(raw: string | null): string {
  return renderMcp(enFunctionTemplate('music-assistant', 'ma_players'), () => raw);
}

test('ma_players EN: normale Antwort, leerer Abruf und HA-Kopie', {
  skip: skipUnlessEn('music-assistant'),
}, () => {
  const raw = JSON.stringify([
    { player_id: 'Echo Living Room', name: 'Echo Living Room', state: 'playing', volume_level: 42, available: true },
    { player_id: '2050883107', name: 'Kitchen', state: 'idle', volume_level: null, available: true },
  ]);
  const out = renderMaPlayersEn(raw);
  assert.equal(
    out,
    'player_id=Echo Living Room | Echo Living Room | playing | vol=42\nplayer_id=2050883107 | Kitchen | idle | vol=null',
  );
  assertEnglishOutput(out, 'ma_players EN normal');

  for (const bad of [null, '', '[]', '{"error":"boom"}', 'not json']) {
    const empty = renderMaPlayersEn(bad);
    assert.equal(empty, 'no player', `Antwort ${JSON.stringify(bad)}`);
    assertEnglishOutput(empty, 'ma_players EN leer');
  }

  const hidden = renderMaPlayersEn(
    JSON.stringify([
      { player_id: 'Echo Bath', name: 'Echo Bath', state: 'idle', volume_level: 0, available: false },
      { player_id: 'media_player.echo_bath', name: 'Echo Bath HA', state: 'idle', volume_level: 1, available: true },
    ])
  );
  assert.equal(hidden, 'player_id=Echo Bath | Echo Bath | idle | vol=0');
  assertEnglishOutput(hidden, 'ma_players EN inaktiv/HA-Kopie');
});

test('ma_players EN: abweichende Formatierung und fehlende Felder -> unknown', {
  skip: skipUnlessEn('music-assistant'),
}, () => {
  const raw = `[
    {
      "name": "Living Room \\"East\\"",
      "state": "paused",
      "volume_level": 12.5,
      "available": false,
      "player_id": "abc-1"
    },
    {
      "player_id": "p2"
    }
  ]`;
  const out = renderMaPlayersEn(raw);
  assert.equal(
    out,
    'player_id=abc-1 | Living Room "East" | paused | vol=12.5\nplayer_id=p2 | p2 | unknown | vol=null',
  );
  assertEnglishOutput(out, 'ma_players EN Formatierung');
});

// ---- EN: Prompt-Defaults ----

const EN_ALL_PKGS = [
  'aufgabenliste',
  'beispiel-home-assistant',
  'beispiel-http',
  'beispiel-llm',
  'brave-search',
  'home-assistant',
  'mqtt',
  'music-assistant',
  'open-meteo-wetter',
  'portainer',
  'searxng',
  'shell-command',
  'strompreis',
  'victoriametrics-telegraf',
];

test('EN-Prompt-Defaults: englisch, keine Dezimalkommas oder Platzhalter', {
  skip: skipUnlessEn(...EN_ALL_PKGS),
}, () => {
  let checked = 0;
  for (const pkg of EN_ALL_PKGS) {
    const m = rawManifest('en', pkg);
    for (const p of m.params ?? []) {
      if ((p.key !== 'hybrid_prompt' && p.key !== 'llm_prompt') || typeof p.default !== 'string') continue;
      assertEnglishOutput(p.default.split('${cap}').join('demo'), `en/${pkg} param ${p.key}.default`);
      checked++;
    }
    for (const a of m.actions ?? []) {
      if (typeof a.system_prompt !== 'string' || /\$\{/.test(a.system_prompt)) continue;
      assertEnglishOutput(a.system_prompt, `en/${pkg} action ${a.name} system_prompt`);
      checked++;
    }
  }
  assert.ok(checked >= 8, `zu wenige EN-Prompts geprueft: ${checked}`);
});

test('Drei Arbeitsweisen: resolveRuleActions je Vorlage DE/EN (deterministic/hybrid/llm)', {
  skip: skipUnlessEn(...EN_ALL_PKGS),
}, () => {
  const pkgs = [
    'open-meteo-wetter',
    'shell-command',
    'beispiel-home-assistant',
    'beispiel-http',
    'strompreis',
    'victoriametrics-telegraf',
  ];
  for (const lang of ['de', 'en'] as const) {
    for (const pkg of pkgs) {
      const raw = rawManifest(lang, pkg);
      const snapshot = JSON.stringify(raw);
      const values: Record<string, string> = {};
      for (const p of raw.params ?? []) values[p.key] = p.default ?? '';
      values.description = values.description || 'Beschreibung';
      values.triggers = values.triggers || 'demo trigger';
      values.command = values.command || 'uptime';
      values.metrics_url = values.metrics_url || 'https://vm.example.com:8428';
      const withCap = substituteTemplateCap({ ...raw, examples: undefined }, 'demo');
      const applied = substituteManifest(withCap, values);
      const hybridDefaults = new Set<string>();
      for (const p of raw.params ?? []) {
        if (p.key === 'hybrid_prompt') hybridDefaults.add(p.default ?? '');
      }
      const llmDefault = (raw.params ?? []).find((p) => p.key === 'llm_prompt')?.default ?? '';
      assert.ok(llmDefault.length > 0, `${lang}/${pkg}: llm_prompt default fehlt`);

      const det = resolveRuleActions(applied, { modes: ['deterministic'], confirm: false });
      const hyb = resolveRuleActions(applied, { modes: ['hybrid'], confirm: false });
      const llm = resolveRuleActions(applied, { modes: ['llm'], confirm: false });
      assert.equal(det.actions?.length, applied.actions?.length, `${lang}/${pkg}: Aktionen bleiben`);
      for (const a of det.actions ?? []) {
        assert.equal(a.mode, 'deterministic', `${lang}/${pkg}/${a.name}: deterministisch`);
        assert.equal(a.confirm, false, `${lang}/${pkg}/${a.name}: confirm false`);
      }
      for (const a of hyb.actions ?? []) {
        assert.equal(a.mode, 'hybrid', `${lang}/${pkg}/${a.name}: hybrid`);
      }
      for (const a of llm.actions ?? []) {
        assert.equal(a.mode, 'llm', `${lang}/${pkg}/${a.name}: llm`);
        assert.equal(a.system_prompt, llmDefault, `${lang}/${pkg}/${a.name}: LLM-System-Prompt`);
        assert.ok((a.tools ?? []).length > 0, `${lang}/${pkg}/${a.name}: LLM-Tools`);
        for (const tool of a.tools ?? []) {
          assert.ok(tool.startsWith('fn_demo'), `${lang}/${pkg}/${a.name}: Tool ${tool} eigene Funktion`);
        }
        assert.equal(
          hybridDefaults.has(a.system_prompt ?? ''),
          false,
          `${lang}/${pkg}/${a.name}: LLM nutzt nicht den Hybrid-Prompt`
        );
      }
      // Rohes Manifest bleibt unveraendert (Snapshot-Invarianz).
      assert.equal(JSON.stringify(raw), snapshot, `${lang}/${pkg}: Manifest unveraendert`);
      assert.equal((raw.params ?? []).some((p) => p.key === 'llm_prompt'), true, `${lang}/${pkg}: llm_prompt`);
    }
  }
});

test('Alt-Snapshot ohne LLM-Felder bleibt gueltig und verhaelt sich wie vorher', () => {
  const old = structuredClone(rawManifest('de', 'open-meteo-wetter'));
  old.version = '1.2.0';
  old.minGatewayVersion = '0.17.2';
  old.params = (old.params ?? []).filter((p) => p.key !== 'llm_prompt');
  for (const a of old.actions ?? []) {
    delete a.llm_system_prompt;
    delete a.llm_tools;
  }
  old.rules = { ...old.rules!, modes: ['deterministic', 'hybrid'] };
  delete old.ruleDefaults;
  const valid = validateManifest(old);
  assert.equal(valid.ok, true, valid.ok ? '' : valid.errors.join('; '));
  const values: Record<string, string> = {};
  for (const p of old.params ?? []) values[p.key] = p.default ?? '';
  values.description = 'D';
  values.triggers = 'wetter heute';
  const applied = substituteManifest(substituteTemplateCap(old, 'demo'), values);
  const det = resolveRuleActions(applied, { modes: ['deterministic'], confirm: false }).actions?.[0];
  assert.equal(det?.mode, 'deterministic');
  assert.equal(det?.tools, undefined);
  const hyb = resolveRuleActions(applied, { modes: ['hybrid'], confirm: false }).actions?.[0];
  assert.equal(hyb?.mode, 'hybrid');
  const hybridDefault = old.params?.find((p) => p.key === 'hybrid_prompt')?.default;
  assert.equal(hyb?.system_prompt, hybridDefault);
  assert.deepEqual(applied.functions?.map((f) => f.name), ['demo_run']);
});
