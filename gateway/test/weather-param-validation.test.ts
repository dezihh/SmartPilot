// AP2: generische numerische Param-Validierung (minimum/maximum/integer),
// ParamValueError/HTTP-400-Mapping, Grossvater fuer Altwerte und Wetterpaket
// open-meteo-wetter 1.3.0 (DE/EN). Keine echten Netzaufrufe.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import nunjucks from 'nunjucks';
import type { PackageManifest, PackageParam } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'weather-admin-token';
process.env.API_TOKEN = 'weather-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'weather-llm-key';
process.env.LLM_MODEL = 'weather-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { installPackage, getInstalledPackage } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const {
  ParamValueError,
  paramValues,
  substituteManifest,
  substituteTemplateCap,
  validateManifest,
} = await import('../src/core/packages.js');
const { formatApiError } = await import('../web/js/api-errors.js');
const { API_ERROR_CODE_MESSAGES } = await import('../web/js/api-error-catalog.js');
const { paramForm } = await import('../web/js/packages-view.js');

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const DE_MANIFEST_PATH = resolve(ROOT, 'de', 'open-meteo-wetter', 'manifest.json');
const EN_MANIFEST_PATH = resolve(ROOT, 'en', 'open-meteo-wetter', 'manifest.json');
const SKIP = existsSync(DE_MANIFEST_PATH) && existsSync(EN_MANIFEST_PATH)
  ? false
  : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;

const DB_PATH = tmpDb('weather-param-validation');
closeDb();
initDb(DB_PATH, true);

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolveReady) => server.once('listening', () => resolveReady()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };
const originalFetch = globalThis.fetch;
// Keine echten Netzanfragen (z. B. Registry-Abruf).
globalThis.fetch = (async () => {
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;

after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

beforeEach(() => {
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
});

function call(
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> | null; text: string }> {
  return new Promise((resolveCall, reject) => {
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
        res.on('data', (chunk: string) => (text += chunk));
        res.on('end', () => {
          let json: Record<string, unknown> | null = null;
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            /* kein JSON */
          }
          resolveCall({ status: res.statusCode ?? 0, json, text });
        });
      }
    );
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

function loadWeatherManifest(path: string): PackageManifest {
  const parsed = validateManifest(JSON.parse(readFileSync(path, 'utf8')));
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.errors.join('; '));
  if (!parsed.ok) throw new Error('Manifest ungueltig');
  return parsed.manifest;
}

function weatherParams(extra: Record<string, string> = {}): Record<string, string> {
  return {
    description: 'Aktuelles Wetter und Vorhersage',
    triggers: 'wetter heute, wetterbericht heute',
    ...extra,
  };
}

function installWeatherTemplate(): PackageManifest {
  const manifest = loadWeatherManifest(DE_MANIFEST_PATH);
  installPackage(manifest, {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
    values: { latitude: '52.52', longitude: '13.405', timezone: 'auto' },
  });
  return manifest;
}

function mutateStoredParams(id: string, mutate: (params: Record<string, string>) => void): void {
  const row = getInstalledPackage(id);
  assert.ok(row, `Paket ${id} fehlt`);
  const params = JSON.parse(row!.params) as Record<string, string>;
  mutate(params);
  getDb().prepare('UPDATE packages SET params = ? WHERE id = ?').run(JSON.stringify(params), id);
}

function expectParamError(fn: () => unknown, param: string): InstanceType<typeof ParamValueError> {
  let caught: unknown;
  try {
    fn();
  } catch (e) {
    caught = e;
  }
  assert.ok(caught instanceof ParamValueError, `ParamValueError erwartet, erhalten: ${String(caught)}`);
  const err = caught as InstanceType<typeof ParamValueError>;
  assert.equal(err.code, 'invalid_param_value');
  assert.equal(err.param, param);
  assert.match(err.message, /^Parameter "[^"]+": .+/);
  return err;
}

function expectHttpParamError(
  res: { status: number; json: Record<string, unknown> | null; text: string },
  param: string
): void {
  assert.equal(res.status, 400, res.text);
  assert.ok(res.json, `JSON-Body erwartet: ${res.text}`);
  assert.equal(res.json!.code, 'invalid_param_value');
  assert.equal(res.json!.param, param);
  assert.equal(typeof res.json!.error, 'string');
  assert.match(String(res.json!.error), /^Parameter "[^"]+": .+/);
}

const BASE_MANIFEST = {
  id: 'num-test',
  version: '1.0.0',
  name: 'Num',
  summary: 'S',
  description: 'D',
};

function withParam(param: PackageParam): unknown {
  return { ...BASE_MANIFEST, params: [param] };
}

test('validateManifest: numerische Constraints gueltig und ungueltig', () => {
  assert.equal(
    validateManifest(withParam({ key: 'value', label: 'Wert', type: 'number', minimum: -90, maximum: 90, default: '52.52' })).ok,
    true
  );
  assert.equal(
    validateManifest(withParam({ key: 'days', label: 'Tage', type: 'number', minimum: 1, maximum: 3, integer: true, default: '3' })).ok,
    true
  );
  // Bestandsmanifest ohne neue Felder unveraendert gueltig.
  assert.equal(validateManifest(withParam({ key: 'text', label: 'Text', type: 'text', default: 'x' })).ok, true);

  const cases: [string, unknown, RegExp][] = [
    [
      'minimum > maximum',
      withParam({ key: 'value', label: 'Wert', type: 'number', minimum: 10, maximum: 5 }),
      /minimum darf nicht groesser als maximum/,
    ],
    [
      'minimum String',
      withParam({ key: 'value', label: 'Wert', type: 'number', minimum: '1' as unknown as number }),
      /minimum muss eine endliche Zahl/,
    ],
    [
      'maximum Infinity',
      withParam({ key: 'value', label: 'Wert', type: 'number', maximum: Number.POSITIVE_INFINITY }),
      /maximum muss eine endliche Zahl/,
    ],
    [
      'minimum NaN',
      withParam({ key: 'value', label: 'Wert', type: 'number', minimum: Number.NaN }),
      /minimum muss eine endliche Zahl/,
    ],
    [
      'integer Nicht-Boolean',
      withParam({ key: 'value', label: 'Wert', type: 'number', integer: 'yes' as unknown as boolean }),
      /integer muss boolean/,
    ],
    [
      'Constraints ohne type number (Text)',
      withParam({ key: 'value', label: 'Wert', type: 'text', minimum: 1 }),
      /nur fuer type number erlaubt/,
    ],
    [
      'Constraints ohne type',
      withParam({ key: 'value', label: 'Wert', maximum: 3 }),
      /nur fuer type number erlaubt/,
    ],
    [
      'integer ohne type number',
      withParam({ key: 'value', label: 'Wert', type: 'text', integer: true }),
      /nur fuer type number erlaubt/,
    ],
    [
      'pattern nicht unterstuetzt',
      withParam({ key: 'value', label: 'Wert', type: 'number', pattern: '^[0-9]+$' } as unknown as PackageParam),
      /pattern wird nicht unterstuetzt/,
    ],
    [
      'default ausserhalb des Bereichs',
      withParam({ key: 'days', label: 'Tage', type: 'number', minimum: 1, maximum: 3, integer: true, default: '9' }),
      /default darf hoechstens 3 sein/,
    ],
    [
      'default kein Punkt-Dezimal',
      withParam({ key: 'value', label: 'Wert', type: 'number', default: '52,52' }),
      /default gueltige Dezimalzahl mit Punkt erwartet/,
    ],
  ];
  for (const [label, manifest, pattern] of cases) {
    const res = validateManifest(manifest);
    assert.equal(res.ok, false, label);
    if (!res.ok) assert.match(res.errors.join(' | '), pattern, label);
  }
});

test('validateManifest: Beispielwerte fuer Zahlenfelder werden geprueft', () => {
  const example = (value: string) => ({
    id: 'ex',
    label: 'Beispiel',
    title: 'Titel',
    params: { forecast_days: value },
  });
  const manifest = {
    ...BASE_MANIFEST,
    params: [
      { key: 'forecast_days', label: 'Tage', type: 'number', minimum: 1, maximum: 3, integer: true },
    ],
    examples: [example('3')],
  };
  assert.equal(validateManifest(manifest).ok, true);
  const bad = validateManifest({ ...manifest, examples: [example('9')] });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.errors.join(' | '), /Beispiel "ex": Parameter "forecast_days": darf hoechstens 3 sein/);
  const fractional = validateManifest({ ...manifest, examples: [example('1.5')] });
  assert.equal(fractional.ok, false);
  if (!fractional.ok) assert.match(fractional.errors.join(' | '), /muss eine Ganzzahl sein/);
});

test('paramValues: Wettergrenzen exakt, Format und Fehlerklasse', { skip: SKIP }, () => {
  const manifest = loadWeatherManifest(DE_MANIFEST_PATH);

  const defaults = paramValues(manifest, weatherParams());
  assert.equal(defaults.latitude, '52.52');
  assert.equal(defaults.longitude, '13.405');
  assert.equal(defaults.forecast_days, '3');
  assert.equal(defaults.timezone, 'auto');

  // Grenzen inklusiv.
  const bounds = paramValues(
    manifest,
    weatherParams({ latitude: '-90', longitude: '-180', forecast_days: '1' })
  );
  assert.equal(bounds.latitude, '-90');
  assert.equal(bounds.longitude, '-180');
  assert.equal(bounds.forecast_days, '1');
  const upper = paramValues(
    manifest,
    weatherParams({ latitude: '90', longitude: '180', forecast_days: '3' })
  );
  assert.equal(upper.latitude, '90');
  assert.equal(upper.longitude, '180');
  assert.equal(upper.forecast_days, '3');
  // Trimmen bei gueltigem Wert.
  const trimmed = paramValues(manifest, weatherParams({ latitude: ' 48.137 ' }));
  assert.equal(trimmed.latitude, '48.137');

  // Pflicht/leer wie bisher (bestehende Error-Klasse bleibt).
  assert.throws(
    () => paramValues(manifest, weatherParams({ latitude: '   ' })),
    (e: unknown) => e instanceof Error && !(e instanceof ParamValueError) && /erforderlich/.test(e.message)
  );

  const invalid: [string, string][] = [
    ['latitude', '-90.01'],
    ['latitude', '90.01'],
    ['longitude', '-180.5'],
    ['longitude', '180.5'],
    ['forecast_days', '0'],
    ['forecast_days', '4'],
    ['forecast_days', '1.5'],
    ['latitude', 'NaN'],
    ['latitude', 'Infinity'],
    ['latitude', '1e2'],
    ['latitude', '52,52'],
    ['forecast_days', ''],
    ['longitude', '0x10'],
    ['forecast_days', '  '],
  ];
  for (const [key, value] of invalid) {
    const err = expectParamError(
      () => paramValues(manifest, weatherParams({ [key]: value })),
      key
    );
    assert.match(err.message, /^Parameter "(Breitengrad|Längengrad|Vorhersage-Tage)[^"]*": /);
  }
});

test('paramValues: changedKeys-Grossvater und unveraenderte Pflicht-/Textpruefung', { skip: SKIP }, () => {
  const manifest = loadWeatherManifest(DE_MANIFEST_PATH);
  const legacy = weatherParams({ forecast_days: '9' });

  // Leere changedKeys: neue Zahlenpruefung aus, Altwert bleibt erhalten.
  const skipped = paramValues(manifest, legacy, { changedKeys: new Set() });
  assert.equal(skipped.forecast_days, '9');
  // Andere geaenderte Keys zaehlen nicht fuer forecast_days.
  const otherChanged = paramValues(manifest, legacy, { changedKeys: new Set(['timezone']) });
  assert.equal(otherChanged.forecast_days, '9');
  // Geaenderter Key wird geprueft.
  expectParamError(
    () => paramValues(manifest, legacy, { changedKeys: new Set(['forecast_days']) }),
    'forecast_days'
  );
  // Pflicht bleibt fuer alle Keys aktiv.
  assert.throws(
    () => paramValues(manifest, { ...legacy, description: '' }, { changedKeys: new Set() }),
    /erforderlich/
  );
  // command-Parameter bleibt trotz changedKeys aktiv.
  const commandManifest = {
    ...BASE_MANIFEST,
    params: [{ key: 'cmd', label: 'Befehl', type: 'command' as const }],
  };
  assert.throws(
    () => paramValues(commandManifest, { cmd: 'a\nb' }, { changedKeys: new Set() }),
    /Zeilenumbr/
  );
  // Textparameter unveraendert (kein Trim).
  const textManifest = {
    ...BASE_MANIFEST,
    params: [{ key: 'text', label: 'Text', type: 'text' as const }],
  };
  assert.deepEqual(paramValues(textManifest, { text: '  x  ' }), { text: '  x  ' });
});

test('Capabilities Preview/Create: ungueltige Zahlen -> 400 vor Persistenz, gueltig ok', { skip: SKIP }, async () => {
  installWeatherTemplate();
  const base = {
    templateId: 'open-meteo-wetter',
    title: 'Wetter Test',
    params: {
      description: 'Aktuelles Wetter',
      triggers: 'wetter test',
    },
  };

  for (const [key, value] of [
    ['latitude', '95'],
    ['longitude', '-180.5'],
    ['forecast_days', '4'],
    ['forecast_days', '1.5'],
    ['forecast_days', ''],
  ] as [string, string][]) {
    const invalidBody = { ...base, params: { ...base.params, [key]: value } };
    const preview = await call('POST', '/admin/api/capabilities/preview', invalidBody);
    expectHttpParamError(preview, key);
    const create = await call('POST', '/admin/api/capabilities', invalidBody);
    expectHttpParamError(create, key);
    assert.equal(getInstalledPackage('cap_wetter_test'), undefined, 'keine Persistenz bei 400');
  }

  const ok = await call('POST', '/admin/api/capabilities', {
    ...base,
    params: {
      ...base.params,
      latitude: '-90',
      longitude: '180',
      forecast_days: '1',
      timezone: 'auto',
    },
  });
  assert.equal(ok.status, 200, ok.text);
  const row = getInstalledPackage('cap_wetter_test');
  assert.ok(row);
  const stored = JSON.parse(row!.params) as Record<string, string>;
  assert.equal(stored.latitude, '-90');
  assert.equal(stored.longitude, '180');
  assert.equal(stored.forecast_days, '1');
});

test('Capabilities PATCH: Grossvater fuer Alt-forecast_days=9, echte Aenderung -> 400', { skip: SKIP }, async () => {
  installWeatherTemplate();
  const create = await call('POST', '/admin/api/capabilities', {
    templateId: 'open-meteo-wetter',
    title: 'Wetter Alt',
    params: {
      description: 'Aktuelles Wetter',
      triggers: 'wetter alt',
      latitude: '52.52',
      longitude: '13.405',
      forecast_days: '3',
      timezone: 'auto',
    },
  });
  assert.equal(create.status, 200, create.text);
  const id = 'cap_wetter_alt';
  mutateStoredParams(id, (p) => {
    p.forecast_days = '9';
  });

  // timezone aendern ohne forecast_days im Body -> 200, Altwert bleibt 9.
  const tzOnly = await call('PATCH', `/admin/api/capabilities/${id}`, {
    params: { timezone: 'Europe/Berlin' },
  });
  assert.equal(tzOnly.status, 200, tzOnly.text);
  assert.equal((JSON.parse(getInstalledPackage(id)!.params) as Record<string, string>).forecast_days, '9');

  // Vollformular mit unveraendertem "9" -> 200 (kein Fehler).
  const full = await call('PATCH', `/admin/api/capabilities/${id}`, {
    params: {
      timezone: 'Europe/Berlin',
      forecast_days: '9',
      description: 'Aktuelles Wetter',
      triggers: 'wetter alt',
      latitude: '52.52',
      longitude: '13.405',
    },
  });
  assert.equal(full.status, 200, full.text);
  assert.equal((JSON.parse(getInstalledPackage(id)!.params) as Record<string, string>).forecast_days, '9');

  // Echte Aenderung auf ungueltig 4 oder 8 -> 400, DB unveraendert.
  const before = getInstalledPackage(id)!;
  for (const bad of ['4', '8']) {
    const res = await call('PATCH', `/admin/api/capabilities/${id}`, {
      params: { forecast_days: bad },
    });
    expectHttpParamError(res, 'forecast_days');
    const afterRow = getInstalledPackage(id)!;
    assert.equal(afterRow.params, before.params);
    assert.equal(afterRow.manifest_hash, before.manifest_hash);
  }

  // 9 -> gueltig 3 -> 200; danach greift die normale Pruefung.
  const fixed = await call('PATCH', `/admin/api/capabilities/${id}`, {
    params: { forecast_days: '3' },
  });
  assert.equal(fixed.status, 200, fixed.text);
  assert.equal((JSON.parse(getInstalledPackage(id)!.params) as Record<string, string>).forecast_days, '3');
  const afterFix = await call('PATCH', `/admin/api/capabilities/${id}`, {
    params: { forecast_days: '4' },
  });
  expectHttpParamError(afterFix, 'forecast_days');
});

test('Packages Install/Update/Config: Grossvater, frischer Install und ungueltiger neuer Wert', { skip: SKIP }, async () => {
  const manifest = loadWeatherManifest(DE_MANIFEST_PATH);

  // Frischer Install prueft alle Werte/Defaults: ungueltiger Wert -> 400, nichts angelegt.
  const freshBad = await call('POST', '/admin/api/packages/open-meteo-wetter/install', {
    manifest,
    params: { latitude: '90.01', longitude: '13.405', timezone: 'auto' },
  });
  expectHttpParamError(freshBad, 'latitude');
  assert.equal(getInstalledPackage('open-meteo-wetter'), undefined);

  // Frischer Install mit Grenzwerten gueltig.
  const freshOk = await call('POST', '/admin/api/packages/open-meteo-wetter/install', {
    manifest,
    params: { latitude: '-90', longitude: '180', timezone: 'auto' },
  });
  assert.equal(freshOk.status, 200, freshOk.text);
  assert.equal((JSON.parse(getInstalledPackage('open-meteo-wetter')!.params) as Record<string, string>).latitude, '-90');

  // Altbestand simulieren: gespeicherter latitude-Wert ausserhalb des Bereichs.
  mutateStoredParams('open-meteo-wetter', (p) => {
    p.latitude = '95';
  });

  // Unveraendertes Update (Altwert mitgesendet) bleibt erlaubt.
  const updateOk = await call('POST', '/admin/api/packages/open-meteo-wetter/install', {
    manifest,
    params: { latitude: '95', longitude: '180', timezone: 'Europe/Berlin' },
  });
  assert.equal(updateOk.status, 200, updateOk.text);
  const updatedParams = JSON.parse(getInstalledPackage('open-meteo-wetter')!.params) as Record<string, string>;
  assert.equal(updatedParams.latitude, '95');
  assert.equal(updatedParams.timezone, 'Europe/Berlin');

  // Unveraendertes Update (Altwert weggelassen, gemergt) bleibt erlaubt.
  const updateKept = await call('POST', '/admin/api/packages/open-meteo-wetter/install', {
    manifest,
    params: { timezone: 'UTC' },
  });
  assert.equal(updateKept.status, 200, updateKept.text);
  assert.equal((JSON.parse(getInstalledPackage('open-meteo-wetter')!.params) as Record<string, string>).latitude, '95');

  // Ungueltiger neuer Wert -> 400, DB unveraendert.
  const before = getInstalledPackage('open-meteo-wetter')!;
  const updateBad = await call('POST', '/admin/api/packages/open-meteo-wetter/install', {
    manifest,
    params: { latitude: '91', timezone: 'UTC' },
  });
  expectHttpParamError(updateBad, 'latitude');
  assert.equal(getInstalledPackage('open-meteo-wetter')!.params, before.params);

  // Paket-Konfiguration: unveraenderter Altwert + neue timezone -> 200.
  const configOk = await call('PATCH', '/admin/api/packages/open-meteo-wetter/config', {
    params: { latitude: '95', longitude: '180', timezone: 'Europe/Berlin' },
  });
  assert.equal(configOk.status, 200, configOk.text);
  assert.equal((JSON.parse(getInstalledPackage('open-meteo-wetter')!.params) as Record<string, string>).latitude, '95');

  // Neue ungueltige Koordinate -> 400, DB unveraendert.
  const beforeConfigBad = getInstalledPackage('open-meteo-wetter')!;
  const configBad = await call('PATCH', '/admin/api/packages/open-meteo-wetter/config', {
    params: { latitude: '91' },
  });
  expectHttpParamError(configBad, 'latitude');
  assert.equal(getInstalledPackage('open-meteo-wetter')!.params, beforeConfigBad.params);
});

test('Wetter DE/EN: Version 1.3.0, minGatewayVersion 0.19.0, Constraints und Beispiele paritaetisch', { skip: SKIP }, () => {
  const de = loadWeatherManifest(DE_MANIFEST_PATH);
  const en = loadWeatherManifest(EN_MANIFEST_PATH);

  for (const manifest of [de, en]) {
    assert.equal(manifest.id, 'open-meteo-wetter');
    assert.equal(manifest.version, '1.3.0');
    assert.equal(manifest.minGatewayVersion, '0.19.0');
    assert.match(manifest.changelog ?? '', /^1\.3\.0:/);
    assert.match(manifest.changelog ?? '', /0\.19\.0/);
    assert.match(manifest.changelog ?? '', /1\.2\.0:/);
    assert.match(manifest.changelog ?? '', /0\.17\.2/);
    assert.match(manifest.changelog ?? '', /1\.1\.1:/);
  }

  const keyOf = (m: PackageManifest) => (m.params ?? []).map((p) => p.key);
  assert.deepEqual(keyOf(de), keyOf(en));
  for (const key of keyOf(de)) {
    const dp = de.params!.find((p) => p.key === key)!;
    const ep = en.params!.find((p) => p.key === key)!;
    assert.equal(dp.type, ep.type, `${key}: type`);
    assert.equal(dp.minimum, ep.minimum, `${key}: minimum`);
    assert.equal(dp.maximum, ep.maximum, `${key}: maximum`);
    assert.equal(dp.integer, ep.integer, `${key}: integer`);
    assert.equal(dp.scope, ep.scope, `${key}: scope`);
    assert.equal(dp.required, ep.required, `${key}: required`);
    assert.equal(dp.multiline, ep.multiline, `${key}: multiline`);
    assert.equal(dp.showWhenMode, ep.showWhenMode, `${key}: showWhenMode`);
    if (['latitude', 'longitude', 'timezone', 'forecast_days'].includes(key)) {
      assert.equal(dp.default, ep.default, `${key}: default`);
    }
  }

  const deParams = new Map((de.params ?? []).map((p) => [p.key, p]));
  assert.equal(deParams.get('latitude')?.type, 'number');
  assert.equal(deParams.get('latitude')?.minimum, -90);
  assert.equal(deParams.get('latitude')?.maximum, 90);
  assert.equal(deParams.get('longitude')?.type, 'number');
  assert.equal(deParams.get('longitude')?.minimum, -180);
  assert.equal(deParams.get('longitude')?.maximum, 180);
  assert.equal(deParams.get('forecast_days')?.type, 'number');
  assert.equal(deParams.get('forecast_days')?.minimum, 1);
  assert.equal(deParams.get('forecast_days')?.maximum, 3);
  assert.equal(deParams.get('forecast_days')?.integer, true);

  // Defaults und Beispiele beider Sprachen sind gueltig.
  for (const manifest of [de, en]) {
    const defaults = paramValues(manifest, {
      description: 'D',
      triggers: 'T',
    });
    assert.equal(defaults.latitude, '52.52');
    assert.equal(defaults.longitude, '13.405');
    assert.equal(defaults.forecast_days, '3');
    for (const example of manifest.examples ?? []) {
      const values = paramValues(manifest, example.params ?? {});
      assert.ok(values.forecast_days === '1' || values.forecast_days === '3');
    }
  }

  // DE/EN-Render mit Grenzwerten (kein Netz).
  const env = new nunjucks.Environment(null, { autoescape: false });
  const fixture = {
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
  for (const [lang, manifest] of [['de', de], ['en', en]] as const) {
    const values = paramValues(manifest, {
      description: 'D',
      triggers: 'T',
      latitude: '-90',
      longitude: '180',
      forecast_days: '1',
    });
    const withCap = substituteTemplateCap({ ...manifest, examples: undefined }, 'demo');
    const applied = substituteManifest(withCap, values);
    const fn = applied.functions?.find((f) => f.name === 'demo_run');
    assert.ok(fn, `${lang}: demo_run fehlt`);
    const calls: string[] = [];
    const out = env
      .renderString(fn!.template, {
        http: (url: string) => {
          calls.push(url);
          return fixture;
        },
        args: {},
        now: { hour: 12, weekday: 'Mittwoch', date: '1.1.2026', time: '12:00' },
      })
      .trim();
    assert.equal(calls.length, 1);
    const url = new URL(calls[0]!);
    assert.equal(url.searchParams.get('latitude'), '-90');
    assert.equal(url.searchParams.get('longitude'), '180');
    assert.equal(url.searchParams.get('forecast_days'), '3');
    assert.equal(out.includes('${'), false);
    assert.match(out, lang === 'de' ? /^Aktuell:/ : /^Current:/);
  }

  // Doku-Hinweise DE/EN.
  const deReadme = readFileSync(resolve(ROOT, 'de', 'open-meteo-wetter', 'README.md'), 'utf8');
  const enReadme = readFileSync(resolve(ROOT, 'en', 'open-meteo-wetter', 'README.md'), 'utf8');
  assert.match(deReadme, /HTTP 400/);
  assert.match(deReadme, /Großvater/);
  assert.match(enReadme, /HTTP 400/);
  assert.match(enReadme, /grandfather/i);
});

test('Fehlerkatalog: invalid_param_value mit EN-Meldung, keine Patterns', () => {
  assert.equal(
    API_ERROR_CODE_MESSAGES.invalid_param_value,
    'Parameter value is out of range or not a valid number.'
  );
  const rawText = JSON.stringify({
    error: 'Parameter "Vorhersage-Tage": darf hoechstens 3 sein',
    code: 'invalid_param_value',
    param: 'forecast_days',
  });
  const data = {
    error: 'Parameter "Vorhersage-Tage": darf hoechstens 3 sein',
    code: 'invalid_param_value',
    param: 'forecast_days',
  };
  const en = formatApiError({ status: 400, rawText, data, language: 'en' });
  assert.equal(en.message, `400: ${API_ERROR_CODE_MESSAGES.invalid_param_value}`);
  assert.equal(en.message.includes('Vorhersage-Tage'), false);
  const de = formatApiError({ status: 400, rawText, data, language: 'de' });
  assert.equal(de.message, `400: ${rawText}`);
});

test('UI: Number-Input erhaelt min/max/step, Textfeld unveraendert', () => {
  const html = paramForm(
    {
      params: [
        { key: 'forecast_days', label: 'Tage', type: 'number', minimum: 1, maximum: 3, integer: true, default: '3' },
        { key: 'latitude', label: 'Breite', type: 'number', minimum: -90, maximum: 90, default: '52.52' },
        { key: 'plain', label: 'Text', type: 'text', default: 'x' },
      ],
    },
    {}
  );
  const days = /<input[^>]*data-param="forecast_days"[^>]*>/.exec(html)?.[0] ?? '';
  assert.match(days, /type="number"/);
  assert.match(days, / min="1"/);
  assert.match(days, / max="3"/);
  assert.match(days, / step="1"/);
  const lat = /<input[^>]*data-param="latitude"[^>]*>/.exec(html)?.[0] ?? '';
  assert.match(lat, / min="-90"/);
  assert.match(lat, / max="90"/);
  assert.match(lat, / step="any"/);
  const plain = /<input[^>]*data-param="plain"[^>]*>/.exec(html)?.[0] ?? '';
  assert.equal(plain.includes('min='), false);
  assert.equal(plain.includes('step='), false);
});
