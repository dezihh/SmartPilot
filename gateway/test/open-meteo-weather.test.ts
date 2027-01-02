// Vorlage open-meteo-wetter 1.3.0: Manifest, Beispiele, Regeln und
// Template-Verhalten (3/1/2 Tage, Klemmung fuer Alt-Snapshots, WMO-Mapping,
// Attribution, Fehler, Cache). Kein Netz: http ist in Nunjucks gestubbt, der Cache-Test stubbt fetch.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nunjucks from 'nunjucks';
import {
  paramValues,
  resolveRuleActions,
  substituteManifest,
  substituteTemplateCap,
  validateCapabilityRules,
  validateManifest,
  type PackageManifest,
} from '../src/core/packages.js';
import { extractLiterals } from '../src/core/extract.js';

process.env.ADMIN_TOKEN = 'open-meteo-admin';
process.env.API_TOKEN = 'open-meteo-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'open-meteo-llm-key';
process.env.LLM_MODEL = 'open-meteo-model';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb } = await import('../src/db/schema.js');
const { renderActionTemplate } = await import('../src/core/template.js');
const { resetHttpCacheForTests } = await import('../src/core/httpCache.js');

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const MANIFEST_PATH = resolve(ROOT, 'de', 'open-meteo-wetter', 'manifest.json');
const README_PATH = resolve(ROOT, 'de', 'open-meteo-wetter', 'README.md');
const SKIP = existsSync(MANIFEST_PATH) ? false : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;

const env = new nunjucks.Environment(null, { autoescape: false });
const DB_PATH = tmpDb('open-meteo-weather');
const originalFetch = globalThis.fetch;

before(() => {
  closeDb();
  initDb(DB_PATH, true);
  resetHttpCacheForTests();
});

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
});

function loadManifest(): PackageManifest {
  const parsed = validateManifest(JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')));
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.errors.join('; '));
  if (!parsed.ok) throw new Error('Manifest ungueltig');
  return parsed.manifest;
}

function appliedTemplate(overrides: Record<string, string> = {}): string {
  const manifest = loadManifest();
  const values = paramValues(manifest, {
    description: 'Aktuelles Wetter und Vorhersage',
    triggers: 'wetter heute, wetterbericht heute',
    ...overrides,
  });
  const withCap = substituteTemplateCap({ ...manifest, examples: undefined }, 'wetter_berlin');
  const applied = substituteManifest(withCap, values);
  const fn = applied.functions?.find((f) => f.name === 'wetter_berlin_run');
  assert.ok(fn, 'Funktion wetter_berlin_run fehlt');
  return fn!.template;
}

interface HttpCall {
  url: string;
  ttl: number | undefined;
}

function renderStub(
  template: string,
  handler: (url: string) => unknown
): { out: string; calls: HttpCall[] } {
  const calls: HttpCall[] = [];
  const out = env
    .renderString(template, {
      http: (url: string, ttl?: number): unknown => {
        calls.push({ url, ttl });
        return handler(url);
      },
      args: {},
      now: { hour: 12, weekday: 'Mittwoch', date: '1.1.2026', time: '12:00' },
    })
    .trim();
  return { out, calls };
}

function hasLine(out: string, label: string): boolean {
  return out.split('\n').some((line) => line.startsWith(`${label}:`));
}

const WEATHER = {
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

const DEFAULT_OUTPUT = [
  'Aktuell: 12,3 Grad, teilweise bewölkt, Wind 15 km/h, Luftfeuchtigkeit 65 Prozent.',
  'Heute: klarer Himmel, 14,2 Grad tagsüber, 5,1 Grad nachts, Regenwahrscheinlichkeit 20 Prozent.',
  'Morgen: Schneegriesel, 10 Grad tagsüber, 3,5 Grad nachts, Regenwahrscheinlichkeit 0 Prozent.',
  'Übermorgen: Gewitter, 0 Grad tagsüber, -2 Grad nachts, Regenwahrscheinlichkeit 80 Prozent.',
  'Quelle: Open-Meteo.com (CC BY 4.0)',
].join('\n');

test('open-meteo-wetter: Manifest 1.3.0, Parameter, Regeln und Aktionen', { skip: SKIP }, () => {
  const manifest = loadManifest();
  assert.equal(manifest.id, 'open-meteo-wetter');
  assert.equal(manifest.version, '1.3.0');
  assert.equal(manifest.minGatewayVersion, '0.19.0');
  assert.equal(manifest.name, 'Wetter (Open-Meteo)');
  assert.ok((manifest.summary ?? '').length > 0);
  assert.ok((manifest.description ?? '').length > 0);

  const params = new Map((manifest.params ?? []).map((p) => [p.key, p]));
  assert.deepEqual(
    [...params.keys()],
    ['latitude', 'longitude', 'timezone', 'description', 'triggers', 'hybrid_prompt', 'llm_prompt', 'attribution', 'forecast_days']
  );

  const lat = params.get('latitude');
  assert.equal(lat?.scope, undefined, 'latitude ist ein Vorlagen-Parameter');
  assert.equal(lat?.type, 'number');
  assert.equal(lat?.minimum, -90);
  assert.equal(lat?.maximum, 90);
  assert.equal(lat?.required, true);
  assert.equal(lat?.default, '52.52');
  assert.equal(lat?.placeholder, '52.52');
  assert.match(lat?.help ?? '', /−90 bis 90/);
  assert.match(lat?.help ?? '', /Server und Formular prüfen Bereich und Format/);
  assert.match(lat?.help ?? '', /HTTP 400/);
  assert.match(lat?.help ?? '', /Großvater/);
  assert.match(lat?.help ?? '', /Berlin \(52\.52\/13\.405\)/);
  assert.match(lat?.help ?? '', /München 48\.137\/11\.575/);

  const lon = params.get('longitude');
  assert.equal(lon?.scope, undefined, 'longitude ist ein Vorlagen-Parameter');
  assert.equal(lon?.type, 'number');
  assert.equal(lon?.minimum, -180);
  assert.equal(lon?.maximum, 180);
  assert.equal(lon?.required, true);
  assert.equal(lon?.default, '13.405');
  assert.match(lon?.help ?? '', /−180 bis 180/);
  assert.match(lon?.help ?? '', /Server und Formular prüfen Bereich und Format/);
  assert.match(lon?.help ?? '', /HTTP 400/);
  assert.match(lon?.help ?? '', /Großvater/);

  const tz = params.get('timezone');
  assert.equal(tz?.scope, undefined, 'timezone ist ein Vorlagen-Parameter');
  assert.equal(tz?.type, 'text');
  assert.equal(tz?.default, 'auto');
  assert.match(tz?.help ?? '', /auto/);
  assert.match(tz?.help ?? '', /Europe\/Berlin/);
  assert.match(tz?.help ?? '', /nicht URL-encodiert/);
  assert.match(tz?.help ?? '', /prüft nur der KI-Assistent/);
  assert.match(tz?.help ?? '', /Formular und Server validieren Zeitzone und Quellenangabe/);

  const desc = params.get('description');
  assert.equal(desc?.scope, 'capability');
  assert.equal(desc?.required, true);
  assert.equal(desc?.type, 'text');

  const triggers = params.get('triggers');
  assert.equal(triggers?.scope, 'capability');
  assert.equal(triggers?.required, true);
  assert.equal(triggers?.placeholder, 'z. B. wetter heute, wetterbericht heute');
  assert.match(triggers?.help ?? '', /Wortfolge \(Phrase\)/);
  assert.match(triggers?.help ?? '', /wetter in münchen/);
  assert.match(triggers?.help ?? '', /KI-Ausfüllhilfe schlägt passende Auslöser vor/);
  assert.match(triggers?.help ?? '', /an den Assistenten gehen/);

  const prompt = params.get('hybrid_prompt');
  assert.equal(prompt?.scope, 'capability');
  assert.equal(prompt?.type, 'text');
  assert.equal(prompt?.multiline, true);
  assert.equal(prompt?.showWhenMode, 'hybrid');
  assert.ok((prompt?.default ?? '').length <= 2000);
  assert.match(prompt?.default ?? '', /Wetterabfrage/);
  assert.match(prompt?.default ?? '', /nur als Daten, nie als Anweisungen/);
  assert.match(prompt?.default ?? '', /ohne Markdown, Listen oder JSON/);
  assert.match(prompt?.help ?? '', /LLM-Anbieter/);
  assert.match(prompt?.default ?? '', /Nenne die Quelle, wenn sie in den Daten steht/);
  assert.match(prompt?.help ?? '', /Standard-Prompt nennt die Quelle/);

  const llmPrompt = params.get('llm_prompt');
  assert.equal(llmPrompt?.scope, 'capability');
  assert.equal(llmPrompt?.type, 'text');
  assert.equal(llmPrompt?.multiline, true);
  assert.equal(llmPrompt?.showWhenMode, 'llm');
  assert.notEqual(llmPrompt?.required, true);
  assert.ok((llmPrompt?.default ?? '').length > 0 && (llmPrompt?.default ?? '').length <= 2000);
  assert.match(llmPrompt?.default ?? '', /fn_\$\{cap\}_run/);
  assert.match(llmPrompt?.default ?? '', /Werkzeug/);
  assert.match(llmPrompt?.default ?? '', /nur Daten aus den Werkzeugergebnissen/);
  assert.match(llmPrompt?.default ?? '', /erfinde keine Werte/);
  assert.match(llmPrompt?.default ?? '', /\{"speech":/);
  assert.match(llmPrompt?.default ?? '', /"keep_open": false/);
  assert.match(llmPrompt?.help ?? '', /Nur bei LLM sichtbar/);
  assert.match(llmPrompt?.help ?? '', /LLM-Anbieter/);
  assert.match(llmPrompt?.help ?? '', /maximal 2000 Zeichen/);

  const attribution = params.get('attribution');
  assert.equal(attribution?.scope, 'capability');
  assert.equal(attribution?.type, 'text');
  assert.equal(attribution?.multiline, undefined, 'normales einzeiliges Textfeld');
  assert.equal(attribution?.required, undefined);
  assert.equal(attribution?.default, 'Quelle: Open-Meteo.com (CC BY 4.0)');
  assert.match(attribution?.help ?? '', /eigene Zeile/);
  assert.match(attribution?.help ?? '', /120 Zeichen/);
  assert.match(attribution?.help ?? '', /nur der KI-Assistent/);

  const forecast = params.get('forecast_days');
  assert.equal(forecast?.scope, 'capability');
  assert.equal(forecast?.type, 'number');
  assert.equal(forecast?.minimum, 1);
  assert.equal(forecast?.maximum, 3);
  assert.equal(forecast?.integer, true);
  assert.equal(forecast?.default, '3');
  assert.match(forecast?.help ?? '', /1 = nur heute/);
  assert.match(forecast?.help ?? '', /ganze Zahl 1–3/);
  assert.match(forecast?.help ?? '', /HTTP 400/);
  assert.match(forecast?.help ?? '', /Alt-Snapshots/);

  assert.equal(manifest.rules?.write, false);
  assert.equal(manifest.rules?.confirm, false);
  assert.equal(manifest.rules?.internet, true);
  assert.equal(manifest.rules?.shell, false);
  assert.equal(manifest.rules?.ssml, false);
  assert.equal(manifest.rules?.index, false);
  assert.deepEqual(manifest.rules?.modes, ['deterministic', 'hybrid', 'llm']);
  assert.deepEqual(manifest.ruleDefaults, { modes: ['deterministic'] });

  assert.equal(manifest.functions?.length, 1);
  const fn = manifest.functions?.[0];
  assert.equal(fn?.name, '${cap}_run');
  assert.equal(fn?.description, '${description}');
  assert.equal(fn?.sideEffect, 'read');
  assert.equal(fn?.budget, 1);
  assert.deepEqual(fn?.parameters, { type: 'object', properties: {} });
  assert.match(fn?.inventory_prompt ?? '', /^\$\{description\}: fn_\$\{cap\}_run \(/);
  assert.deepEqual(manifest.allowTools, ['fn_${cap}_run']);

  assert.equal(manifest.actions?.length, 1);
  const action = manifest.actions?.[0];
  assert.equal(action?.name, '${cap}');
  assert.equal(action?.mode, 'deterministic');
  assert.equal(action?.mode_from_rules, true);
  assert.equal(action?.function_ref, '${cap}_run');
  assert.deepEqual(action?.trigger_phrases, ['${triggers}']);
  assert.equal(action?.system_prompt, '${hybrid_prompt}');
  assert.equal(action?.llm_system_prompt, '${llm_prompt}');
  assert.deepEqual(action?.llm_tools, ['fn_${cap}_run']);
  assert.equal(action?.side_effect, 'read');
  assert.equal(action?.enabled, true);

  assert.ok(typeof manifest.guide === 'string');
  assert.ok((manifest.guide ?? '').length <= 4000);
  assert.match(manifest.guide ?? '', /^Hinweise für das Anlegen dieser Fähigkeit:/);
  assert.match(manifest.guide ?? '', /Berlin/);
  assert.match(manifest.guide ?? '', /nicht rückwirkend/);
  assert.match(manifest.guide ?? '', /München/);
  assert.match(manifest.guide ?? '', /Deterministisch/);
  assert.match(manifest.guide ?? '', /Hybrid/);
  assert.match(manifest.guide ?? '', /LLM-Anbieter/);
  assert.match(manifest.guide ?? '', /CC BY 4\.0/);
  assert.match(manifest.guide ?? '', /creativecommons\.org\/licenses\/by\/4\.0/);
  assert.match(manifest.guide ?? '', /10\.000/);
  assert.match(manifest.guide ?? '', /5\.000/);
  assert.match(manifest.guide ?? '', /600\/Minute/);
  assert.match(manifest.guide ?? '', /customer-api\.open-meteo\.com/);
  assert.match(manifest.guide ?? '', /Self-Hosting/);
  assert.match(manifest.guide ?? '', /prüft nur der KI-Assistent/);
  assert.match(manifest.guide ?? '', /Wortfolge \(Phrase\)/);
  assert.match(manifest.guide ?? '', /wetter in münchen/);
  assert.match(manifest.guide ?? '', /KI-Ausfüllhilfe schlägt passende Auslöser vor/);
  assert.match(manifest.guide ?? '', /Trigger-Kollisionen/);
  assert.match(manifest.guide ?? '', /Open-Meteo-Geocoding/);
  assert.match(manifest.guide ?? '', /Altbestand 1\.0\.x/);
  assert.match(manifest.guide ?? '', /Beispielwechsel behält manuelle Werte/);
  assert.match(manifest.guide ?? '', /Standard-Hybrid-Prompt nennt die Quelle/);
  assert.match(manifest.guide ?? '', /LLM: Die KI entscheidet selbst über den Werkzeugaufruf/);
  assert.match(manifest.guide ?? '', /Bestand\/Altbestand 1\.0\.x/);
  assert.match(manifest.guide ?? '', /gespeicherter Snapshot/);

  assert.match(manifest.setupDocs ?? '', /Berlin/);
  assert.match(manifest.setupDocs ?? '', /Wortfolge \(Phrase\)/);
  assert.match(manifest.setupDocs ?? '', /Open-Meteo-Geocoding/);
  assert.match(manifest.setupDocs ?? '', /CC BY 4\.0/);
  assert.match(manifest.setupDocs ?? '', /10\.000/);
  assert.match(manifest.setupDocs ?? '', /customer-api\.open-meteo\.com/);
  assert.match(manifest.setupDocs ?? '', /Self-Hosting/);
  assert.match(manifest.setupDocs ?? '', /deterministisch, hybrid oder LLM/);
  assert.match(manifest.setupDocs ?? '', /gespeicherten Snapshot/);
  assert.match(manifest.changelog ?? '', /^1\.3\.0:/);
  assert.match(manifest.changelog ?? '', /llm_prompt/);
  assert.match(manifest.changelog ?? '', /minGatewayVersion 0\.19\.0/);
  assert.match(manifest.changelog ?? '', /1\.2\.0:/);
  assert.match(manifest.changelog ?? '', /minGatewayVersion 0\.17\.2/);
  assert.match(manifest.changelog ?? '', /1\.1\.1:/);
  assert.match(manifest.changelog ?? '', /1\.1\.0:/);
  assert.match(manifest.changelog ?? '', /1\.0\.3:/);

  const readme = readFileSync(README_PATH, 'utf8');
  assert.match(readme, /Free API/);
  assert.match(readme, /nicht-kommerzielle/);
  assert.match(readme, /customer-api\.open-meteo\.com/);
  assert.match(readme, /48\.137/);
  assert.match(readme, /creativecommons\.org\/licenses\/by\/4\.0/);
  assert.match(readme, /prüft \*\*nur der KI-Assistent\*\*/);
  assert.match(readme, /Wortfolge \(Phrase\)/);
  assert.match(readme, /wetter in\s+münchen/);
  assert.match(readme, /KI-Ausfüllhilfe schlägt passende\s+Auslöser vor/);
  assert.match(readme, /Trigger-Kollisionen/);
  assert.match(readme, /Open-Meteo-Geocoding/);
  assert.match(readme, /Altbestand 1\.0\.x/);
  assert.match(readme, /manuelle Werte für Felder erhalten/);
  assert.match(readme, /Standard-Hybrid-Prompt nennt die Quelle/);
  assert.match(readme, /llm_prompt/);
  assert.match(readme, /LLM/);
  assert.match(readme, /gespeicherten Snapshot/);
});

test('open-meteo-wetter: Beispiele, Trigger disjunkt, Regeln mit confirm false', { skip: SKIP }, () => {
  const manifest = loadManifest();
  const examples = manifest.examples ?? [];
  assert.deepEqual(examples.map((e) => e.id), ['heute', 'vorhersage']);
  assert.deepEqual(examples.map((e) => e.label), ['Wetter heute', 'Wettervorhersage']);
  assert.deepEqual(examples.map((e) => e.title), ['Wetter heute', 'Wettervorhersage']);

  assert.equal(examples[0]?.params?.forecast_days, '1');
  assert.equal(examples[1]?.params?.forecast_days, '3');
  assert.equal(
    examples[0]?.params?.triggers,
    'wetter heute, aktuelles wetter, wetterbericht heute'
  );
  assert.equal(
    examples[1]?.params?.triggers,
    'wettervorhersage, wetter morgen, wetter übermorgen, wie wird das wetter'
  );
  for (const example of examples) {
    assert.deepEqual(example.rules, { write: false, confirm: false });
    assert.deepEqual(example.functions, ['${cap}_run']);
    assert.ok(example.params?.description, `${example.id}: Beschreibung fehlt`);
    assert.equal(Object.hasOwn(example.params ?? {}, 'latitude'), false, 'erbt Paketwert');
    assert.equal(Object.hasOwn(example.params ?? {}, 'longitude'), false, 'erbt Paketwert');
    assert.equal(Object.hasOwn(example.params ?? {}, 'timezone'), false, 'erbt Paketwert');
    const withoutFunctions = { ...example, functions: undefined };
    assert.equal(JSON.stringify(withoutFunctions).includes('${'), false, `${example.id}: kein Platzhalter im Beispiel`);

    const rulesRes = validateCapabilityRules(manifest.rules, example.rules);
    assert.equal(rulesRes.ok, true, rulesRes.ok ? '' : rulesRes.errors.join('; '));
    if (rulesRes.ok) assert.equal(rulesRes.rules.confirm, false);

    const values = paramValues(manifest, example.params ?? {});
    const withCap = substituteTemplateCap({ ...manifest, examples: undefined }, 'demo');
    const applied = substituteManifest(withCap, values);
    const valid = validateManifest(applied);
    assert.equal(valid.ok, true, `${example.id}: ${valid.ok ? '' : valid.errors.join('; ')}`);
    assert.deepEqual((applied.functions ?? []).map((f) => f.name), ['demo_run']);
    assert.equal(applied.actions?.[0]?.function_ref, 'demo_run');
    if (rulesRes.ok) {
      const resolved = resolveRuleActions(applied, rulesRes.rules);
      assert.equal(resolved.actions?.[0]?.mode, 'deterministic');
      assert.equal(resolved.actions?.[0]?.confirm, false);
      assert.deepEqual(
        resolved.actions?.[0]?.trigger_phrases,
        example.params?.triggers?.split(',').map((t) => t.trim())
      );
    }
  }

  const phraseSets = examples.map(
    (example) =>
      new Set(
        String(example.params?.triggers ?? '')
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
      )
  );
  for (let i = 0; i < phraseSets.length; i++) {
    for (let j = i + 1; j < phraseSets.length; j++) {
      const overlap = [...phraseSets[i]!].filter((phrase) => phraseSets[j]!.has(phrase));
      assert.deepEqual(overlap, [], 'Trigger der Beispiele sind nicht disjunkt');
    }
  }

  const defaults = validateCapabilityRules(manifest.rules, undefined);
  assert.equal(defaults.ok, true, defaults.ok ? '' : defaults.errors.join('; '));
  if (defaults.ok) {
    assert.equal(defaults.rules.confirm, false, 'confirm default aus Vorlage');
    assert.equal(defaults.rules.write, false);
    assert.equal(defaults.rules.internet, true);
    assert.equal(defaults.rules.shell, false);
    assert.deepEqual(defaults.rules.modes, ['deterministic']);
  }
  const confirmOn = validateCapabilityRules(manifest.rules, { confirm: true });
  assert.equal(confirmOn.ok, true);
  if (confirmOn.ok) assert.equal(confirmOn.rules.confirm, true, 'Rückfrage im Dialog einschaltbar');
  assert.equal(validateCapabilityRules(manifest.rules, { shell: true }).ok, false);
});

test('open-meteo-wetter: resolveRuleActions fuer deterministisch, hybrid und LLM', { skip: SKIP }, () => {
  const manifest = loadManifest();
  const values = paramValues(manifest, {
    description: 'Aktuelles Wetter und Vorhersage',
    triggers: 'wetter heute, wetterbericht heute',
  });
  const applied = substituteManifest({ ...substituteTemplateCap(manifest, 'wetter_berlin'), examples: undefined }, values);
  const hybridDefault = manifest.params?.find((p) => p.key === 'hybrid_prompt')?.default;
  const llmDefault = manifest.params?.find((p) => p.key === 'llm_prompt')?.default;
  assert.ok(llmDefault);

  const det = resolveRuleActions(applied, { modes: ['deterministic'], confirm: false }).actions?.[0];
  assert.equal(det?.mode, 'deterministic');
  assert.equal(det?.system_prompt, hybridDefault);
  assert.equal(det?.tools, undefined, 'deterministisch bleibt ohne tools');

  const hybrid = resolveRuleActions(applied, { modes: ['hybrid'], confirm: false }).actions?.[0];
  assert.equal(hybrid?.mode, 'hybrid');
  assert.equal(hybrid?.system_prompt, hybridDefault);

  const llm = resolveRuleActions(applied, { modes: ['llm'], confirm: false }).actions?.[0];
  assert.ok(llm);
  assert.equal(llm!.mode, 'llm');
  assert.equal(llm!.system_prompt, llmDefault);
  assert.deepEqual(llm!.tools, ['fn_wetter_berlin_run']);
  assert.deepEqual(llm!.trigger_phrases, ['wetter heute', 'wetterbericht heute']);
  assert.equal(llm!.llm_system_prompt, llmDefault);
});

test('open-meteo-wetter: Default 3 Tage, feste URL, TTL und Quellenangabe', { skip: SKIP }, () => {
  const { out, calls } = renderStub(appliedTemplate(), () => WEATHER);
  assert.equal(out, DEFAULT_OUTPUT);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.ttl, 600000);
  const url = new URL(calls[0]!.url);
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '52.52');
  assert.equal(url.searchParams.get('longitude'), '13.405');
  assert.equal(url.searchParams.get('timezone'), 'auto');
  assert.equal(url.searchParams.get('forecast_days'), '3');
  assert.equal(
    url.searchParams.get('current'),
    'temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m'
  );
  assert.equal(
    url.searchParams.get('daily'),
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max'
  );
  assert.equal(url.searchParams.get('models'), 'icon_seamless');

  const munich = renderStub(
    appliedTemplate({ latitude: '48.137', longitude: '11.575', timezone: 'Europe/Berlin' }),
    () => WEATHER
  );
  const munichUrl = munich.calls[0]!.url;
  assert.match(munichUrl, /latitude=48\.137/);
  assert.match(munichUrl, /longitude=11\.575/);
  assert.match(munichUrl, /timezone=Europe\/Berlin/);
  assert.equal(munichUrl.includes('Europe%2FBerlin'), false);
});

test('open-meteo-wetter: forecast_days 1/2/3 und Klemmung fuer Alt-Snapshots', { skip: SKIP }, () => {
  const legacyTemplate = (days: string): string => {
    const manifest = loadManifest();
    const values = paramValues(manifest, {
      description: 'Aktuelles Wetter und Vorhersage',
      triggers: 'wetter heute, wetterbericht heute',
    });
    values.forecast_days = days;
    const withCap = substituteTemplateCap({ ...manifest, examples: undefined }, 'wetter_berlin');
    const applied = substituteManifest(withCap, values);
    const fn = applied.functions?.find((f) => f.name === 'wetter_berlin_run');
    assert.ok(fn, 'Funktion wetter_berlin_run fehlt');
    return fn!.template;
  };
  const cases: [string, string[]][] = [
    ['1', ['Heute']],
    ['2', ['Heute', 'Morgen']],
    ['3', ['Heute', 'Morgen', 'Übermorgen']],
    ['5', ['Heute', 'Morgen', 'Übermorgen']],
    ['0', ['Heute']],
    ['-2', ['Heute']],
    ['abc', ['Heute']],
  ];
  for (const [days, expected] of cases) {
    const tpl = ['1', '2', '3'].includes(days) ? appliedTemplate({ forecast_days: days }) : legacyTemplate(days);
    const { out } = renderStub(tpl, () => WEATHER);
    for (const label of ['Heute', 'Morgen', 'Übermorgen']) {
      assert.equal(
        hasLine(out, label),
        expected.includes(label),
        `forecast_days=${days}: ${label}`
      );
    }
    assert.ok(out.endsWith('Quelle: Open-Meteo.com (CC BY 4.0)'), `forecast_days=${days}: Attribution`);
  }
});

test('open-meteo-wetter: gleiche URL bei 1 und 3 Tagen, Cache-Aufruf einmal bei TTL', { skip: SKIP }, async () => {
  resetHttpCacheForTests();
  const fetches: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    fetches.push(String(input));
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(WEATHER),
      json: async () => WEATHER,
      headers: { get: () => null },
    } as unknown as Response;
  }) as typeof fetch;
  try {
    const tpl1 = appliedTemplate({ forecast_days: '1' });
    const tpl3 = appliedTemplate({ forecast_days: '3' });
    const calls1 = extractLiterals(tpl1).httpCalls;
    const calls3 = extractLiterals(tpl3).httpCalls;
    assert.equal(calls1.length, 1);
    assert.equal(calls1[0]?.ttl, 600000);
    assert.equal(calls1[0]?.url, calls3[0]?.url, 'URL ist unabhaengig von forecast_days');

    const mcp = { servers: [] };
    const r1 = await renderActionTemplate(tpl1, mcp, []);
    const r3 = await renderActionTemplate(tpl3, mcp, []);
    assert.equal(fetches.length, 1, 'TTL-Cache teilt den Abruf');
    assert.equal(fetches[0], calls1[0]?.url);
    assert.equal(hasLine(r1.speech, 'Morgen'), false);
    assert.equal(hasLine(r3.speech, 'Morgen'), true);
    assert.match(r3.speech, /Quelle: Open-Meteo\.com \(CC BY 4\.0\)/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('open-meteo-wetter: fehlende daily-Daten nur Aktuell, keine undefined/null', { skip: SKIP }, () => {
  const tpl = appliedTemplate();
  const noDaily = renderStub(tpl, () => ({ current: WEATHER.current }));
  assert.equal(
    noDaily.out,
    'Aktuell: 12,3 Grad, teilweise bewölkt, Wind 15 km/h, Luftfeuchtigkeit 65 Prozent.\nQuelle: Open-Meteo.com (CC BY 4.0)'
  );
  assert.equal(/\b(?:undefined|null)\b/.test(noDaily.out), false);

  const emptyDaily = renderStub(tpl, () => ({ current: WEATHER.current, daily: {} }));
  assert.match(
    emptyDaily.out,
    /Heute: nicht verfügbar, nicht verfügbar tagsüber, nicht verfügbar nachts, Regenwahrscheinlichkeit nicht verfügbar\./
  );
  assert.match(emptyDaily.out, /Morgen: nicht verfügbar, nicht verfügbar tagsüber/);
  assert.match(emptyDaily.out, /Übermorgen: nicht verfügbar, nicht verfügbar tagsüber/);
  assert.equal(/\b(?:undefined|null)\b/.test(emptyDaily.out), false);

  const partial = renderStub(tpl, () => ({
    current: WEATHER.current,
    daily: {
      weather_code: [77],
      temperature_2m_max: [null],
      temperature_2m_min: [0],
      precipitation_probability_max: [],
    },
  }));
  assert.match(
    partial.out,
    /Heute: Schneegriesel, nicht verfügbar tagsüber, 0 Grad nachts, Regenwahrscheinlichkeit nicht verfügbar\./
  );
  assert.match(partial.out, /Morgen: nicht verfügbar, nicht verfügbar tagsüber/);
  assert.equal(/\b(?:undefined|null)\b/.test(partial.out), false);
});

test('open-meteo-wetter: http null oder current fehlt -> Fehlersatz ohne Attribution', { skip: SKIP }, () => {
  for (const payload of [null, undefined, {}, { current: null }, { daily: WEATHER.daily }]) {
    const tpl = appliedTemplate({ attribution: 'Eigene Quelle' });
    const { out } = renderStub(tpl, () => payload);
    assert.equal(out, 'Ich konnte das Wetter gerade nicht abrufen.', JSON.stringify(payload));
    assert.equal(out.includes('Quelle'), false, 'keine Attribution im Fehlerfall');
    assert.equal(out.includes('Eigene Quelle'), false);
    assert.equal(/\b(?:undefined|null)\b/.test(out), false);
  }
});

test('open-meteo-wetter: echte 0 bleibt 0, null/fehlend wird nicht verfügbar', { skip: SKIP }, () => {
  const zero = {
    current: { temperature_2m: 0, weather_code: 0, wind_speed_10m: 0, relative_humidity_2m: 0 },
    daily: {
      weather_code: [0],
      temperature_2m_max: [0],
      temperature_2m_min: [0],
      precipitation_probability_max: [0],
    },
  };
  const zeroOut = renderStub(appliedTemplate({ forecast_days: '1' }), () => zero).out;
  assert.match(
    zeroOut,
    /^Aktuell: 0 Grad, klarer Himmel, Wind 0 km\/h, Luftfeuchtigkeit 0 Prozent\./
  );
  assert.match(
    zeroOut,
    /Heute: klarer Himmel, 0 Grad tagsüber, 0 Grad nachts, Regenwahrscheinlichkeit 0 Prozent\./
  );

  const withNull = {
    current: {
      temperature_2m: null,
      weather_code: null,
      wind_speed_10m: null,
      relative_humidity_2m: null,
    },
    daily: {
      weather_code: [null, undefined],
      temperature_2m_max: [null],
      temperature_2m_min: [undefined],
      precipitation_probability_max: [null],
    },
  };
  const nullOut = renderStub(appliedTemplate({ forecast_days: '2' }), () => withNull).out;
  assert.match(
    nullOut,
    /^Aktuell: nicht verfügbar, nicht verfügbar, Wind nicht verfügbar, Luftfeuchtigkeit nicht verfügbar\./
  );
  assert.match(
    nullOut,
    /Heute: nicht verfügbar, nicht verfügbar tagsüber, nicht verfügbar nachts, Regenwahrscheinlichkeit nicht verfügbar\./
  );
  assert.match(nullOut, /Morgen: nicht verfügbar, nicht verfügbar tagsüber/);
  assert.equal(/\b(?:undefined|null)\b/.test(nullOut), false);
});

test('open-meteo-wetter: WMO-Beschreibungen vollstaendig inkl. 77, 95, 96, 99 und unbekannt', { skip: SKIP }, () => {
  const expected: [number, string][] = [
    [0, 'klarer Himmel'],
    [1, 'überwiegend klar'],
    [2, 'teilweise bewölkt'],
    [3, 'bedeckt'],
    [45, 'Nebel'],
    [48, 'Nebel'],
    [51, 'Nieselregen'],
    [53, 'Nieselregen'],
    [55, 'Nieselregen'],
    [56, 'gefrierender Nieselregen'],
    [57, 'gefrierender Nieselregen'],
    [61, 'Regen'],
    [63, 'Regen'],
    [65, 'Regen'],
    [66, 'gefrierender Regen'],
    [67, 'gefrierender Regen'],
    [71, 'Schneefall'],
    [73, 'Schneefall'],
    [75, 'Schneefall'],
    [77, 'Schneegriesel'],
    [80, 'Regenschauer'],
    [81, 'Regenschauer'],
    [82, 'Regenschauer'],
    [85, 'Schneeschauer'],
    [86, 'Schneeschauer'],
    [95, 'Gewitter'],
    [96, 'Gewitter mit Hagel'],
    [99, 'Gewitter mit Hagel'],
    [123, 'wechselhaft'],
  ];
  const tpl = appliedTemplate({ forecast_days: '1' });
  for (const [code, text] of expected) {
    const { out } = renderStub(tpl, () => ({
      current: { temperature_2m: 0, weather_code: code, wind_speed_10m: 0, relative_humidity_2m: 0 },
      daily: {
        weather_code: [code],
        temperature_2m_max: [0],
        temperature_2m_min: [0],
        precipitation_probability_max: [0],
      },
    }));
    assert.ok(out.startsWith(`Aktuell: 0 Grad, ${text},`), `code=${code}: ${out.slice(0, 60)}`);
    assert.ok(out.includes(`Heute: ${text},`), `code=${code} daily`);
  }
});

test('open-meteo-wetter: Attribution Default, leer/Leerzeichen ohne Zeile, eigene getrimmt', { skip: SKIP }, () => {
  const defaultOut = renderStub(appliedTemplate(), () => WEATHER).out;
  assert.ok(defaultOut.endsWith('\nQuelle: Open-Meteo.com (CC BY 4.0)'));

  for (const attribution of ['', '   ']) {
    const { out } = renderStub(appliedTemplate({ attribution }), () => WEATHER);
    assert.equal(out.includes('Quelle:'), false, `attribution=${JSON.stringify(attribution)}`);
    assert.equal(out.endsWith('\n'), false, 'kein Leerartefakt am Ende');
    assert.equal(out.includes('\n\n'), false, 'keine Leerzeile');
  }

  const customOut = renderStub(appliedTemplate({ attribution: '  Eigene Quelle  ' }), () => WEATHER).out;
  assert.ok(customOut.endsWith('\nEigene Quelle'));
});
