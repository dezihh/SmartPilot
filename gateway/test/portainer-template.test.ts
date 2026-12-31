// Portainer-Vorlage 1.4.0: DE/EN-Parität, neue LLM-Aktion mit exakt sechs
// fn_-Werkzeugen, Funktionsauswahl, Platzhalter-Substitution und verständliche
// Fallback-Texte ohne Secrets/URLs. Kein Netz, kein DB-Zugriff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nunjucks from 'nunjucks';
import {
  paramValues,
  substituteManifest,
  substituteTemplateCap,
  validateManifest,
  type PackageManifest,
} from '../src/core/packages.js';
import { selectFunctions } from '../src/core/functionSelection.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const DE_FILE = resolve(ROOT, 'de', 'portainer', 'manifest.json');
const EN_FILE = resolve(ROOT, 'en', 'portainer', 'manifest.json');
const SKIP =
  existsSync(DE_FILE) && existsSync(EN_FILE)
    ? false
    : `Portainer-Manifeste fehlen unter ${ROOT} (PACKAGES_DIR setzen)`;

const FUNCTION_NAMES = [
  '${cap}_system',
  '${cap}_endpoints',
  '${cap}_containers',
  '${cap}_stacks',
  '${cap}_images',
  '${cap}_container_inspect',
];

const TOOL_NAMES = [
  'fn_${cap}_system',
  'fn_${cap}_endpoints',
  'fn_${cap}_containers',
  'fn_${cap}_stacks',
  'fn_${cap}_images',
  'fn_${cap}_container_inspect',
];

function readManifest(lang: 'de' | 'en'): PackageManifest {
  return JSON.parse(readFileSync(resolve(ROOT, lang, 'portainer', 'manifest.json'), 'utf8')) as PackageManifest;
}

function resolvedManifest(lang: 'de' | 'en'): PackageManifest {
  const raw = readManifest(lang);
  const withCap = substituteTemplateCap(raw, 'demo');
  const values = paramValues(withCap, {
    base_url: 'https://portainer.example.com:9443',
    api_key: 'test-key',
    endpoint_id: '4',
  });
  return substituteManifest(withCap, values);
}

const env = new nunjucks.Environment(null, { autoescape: false });

test('Portainer DE/EN: Version 1.4.0, Parität und neue LLM-Aktion', { skip: SKIP }, () => {
  const manifests = { de: readManifest('de'), en: readManifest('en') } as const;
  for (const lang of ['de', 'en'] as const) {
    const raw = manifests[lang];
    const parsed = validateManifest(raw);
    assert.equal(parsed.ok, true, `${lang}: ${parsed.ok ? '' : parsed.errors.join('; ')}`);
    const m = parsed.manifest;

    assert.equal(m.version, '1.4.0', `${lang}: Version`);
    assert.ok((m.changelog ?? '').startsWith('1.4.0'), `${lang}: Changelog beginnt nicht mit 1.4.0`);

    assert.deepEqual(
      (m.functions ?? []).map((f) => f.name).sort(),
      [...FUNCTION_NAMES].sort(),
      `${lang}: Funktionsnamen`
    );
    assert.deepEqual([...(m.allowTools ?? [])].sort(), [...TOOL_NAMES].sort(), `${lang}: allowTools`);
    assert.equal(m.allowTools?.length, 6, `${lang}: allowTools-Anzahl`);
    assert.ok((m.allowTools ?? []).every((tool) => !tool.includes('*')), `${lang}: Wildcard in allowTools`);

    assert.equal(m.actions?.length, 1, `${lang}: genau ein Vorgang erwartet`);
    const action = m.actions![0]!;
    assert.equal(action.name, '${cap}');
    assert.equal(action.mode, 'llm');
    assert.equal(action.side_effect, 'read');
    assert.equal(action.confirm, false);
    assert.equal(action.enabled, true);
    assert.equal(action.mode_from_rules, undefined, `${lang}: mode_from_rules ist bei llm nicht erlaubt`);
    assert.equal(typeof action.fuzzy_threshold, 'number');
    assert.ok(
      action.fuzzy_threshold! > 0 && action.fuzzy_threshold! <= 1,
      `${lang}: fuzzy_threshold ausserhalb (0,1]`
    );

    const tools = action.tools ?? [];
    assert.deepEqual([...tools].sort(), [...TOOL_NAMES].sort(), `${lang}: action.tools`);
    assert.equal(tools.length, 6, `${lang}: action.tools-Anzahl`);
    assert.equal(new Set(tools).size, 6, `${lang}: doppelte action.tools`);
    assert.ok(tools.every((tool) => tool.startsWith('fn_${cap}_')), `${lang}: action.tools Praefix`);
    assert.ok(tools.every((tool) => !tool.includes('*')), `${lang}: Wildcard in action.tools`);

    const triggers = action.trigger_phrases ?? [];
    assert.ok(triggers.length >= 6, `${lang}: zu wenige Trigger`);
    assert.ok(triggers.every((t) => t.trim().length > 0), `${lang}: leerer Trigger`);
    assert.ok(triggers.every((t) => !t.includes('${')), `${lang}: Platzhalter im Trigger`);
    assert.ok(triggers.includes('portainer'), `${lang}: Trigger "portainer" fehlt`);
    if (lang === 'de') {
      assert.ok(triggers.some((t) => /welche|gibt es/.test(t)), 'de: deutsche Frage-Trigger fehlen');
    } else {
      assert.ok(triggers.some((t) => /which|list /.test(t)), 'en: englische Frage-Trigger fehlen');
      assert.ok(triggers.every((t) => !/welche|gibt es/.test(t)), 'en: deutsche Trigger');
    }

    const prompt = action.system_prompt ?? '';
    assert.ok(prompt.trim().length > 0, `${lang}: System-Prompt leer`);
    assert.ok(prompt.includes('${cap}'), `${lang}: ${'${cap}'} fehlt im Prompt`);
    assert.ok(prompt.includes('${endpoint_id}'), `${lang}: ${'${endpoint_id}'} fehlt im Prompt`);
    for (const tool of TOOL_NAMES) {
      assert.ok(prompt.includes(tool), `${lang}: ${tool} fehlt im Prompt`);
    }
  }

  const de = manifests.de;
  const en = manifests.en;
  assert.equal(de.version, en.version, 'Version DE/EN');
  assert.deepEqual(de.params?.map((p) => p.key), en.params?.map((p) => p.key), 'Param-Keys DE/EN');
  assert.deepEqual(de.allowTools, en.allowTools, 'allowTools DE/EN');
  assert.deepEqual(
    de.functions?.map((f) => f.name),
    en.functions?.map((f) => f.name),
    'Funktionsnamen DE/EN'
  );
  assert.deepEqual(de.actions?.[0]?.name, en.actions?.[0]?.name, 'Aktionsname DE/EN');
  assert.deepEqual(de.actions?.[0]?.tools, en.actions?.[0]?.tools, 'action.tools DE/EN');
  assert.equal(de.actions?.[0]?.mode, en.actions?.[0]?.mode, 'action.mode DE/EN');
  assert.equal(de.actions?.[0]?.side_effect, en.actions?.[0]?.side_effect, 'action.side_effect DE/EN');
  assert.equal(de.actions?.[0]?.confirm, en.actions?.[0]?.confirm, 'action.confirm DE/EN');
  assert.notDeepEqual(
    de.actions?.[0]?.trigger_phrases,
    en.actions?.[0]?.trigger_phrases,
    'Trigger sind sprachspezifisch'
  );
});

test('Portainer DE/EN: Manifest-Validierung nach vollstaendiger Substitution', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const applied = resolvedManifest(lang);
    const valid = validateManifest(applied);
    assert.equal(valid.ok, true, `${lang}: ${valid.ok ? '' : valid.errors.join('; ')}`);
    const action = applied.actions?.[0];
    assert.ok(action, `${lang}: Vorgang nach Substitution fehlt`);
    const actionText = JSON.stringify(action);
    assert.equal(/\$\{[a-z0-9_]+\}/i.test(actionText), false, `${lang}: unaufgeloester Platzhalter im Vorgang`);
  }
});

test('selectFunctions filtert action.tools und allowTools auf die gewaehlten Funktionen', { skip: SKIP }, () => {
  const subset = ['${cap}_system', '${cap}_containers'];
  for (const lang of ['de', 'en'] as const) {
    const raw = readManifest(lang);
    const result = selectFunctions(raw, subset);
    assert.equal(result.ok, true, `${lang}: ${result.ok ? '' : result.errors.join('; ')}`);
    if (!result.ok) continue;
    const selected = [...subset].sort();
    const selectedTools = selected.map((name) => `fn_${name}`).sort();
    assert.deepEqual(
      (result.manifest.functions ?? []).map((f) => f.name).sort(),
      selected,
      `${lang}: Funktionen nach Auswahl`
    );
    assert.deepEqual([...(result.manifest.allowTools ?? [])].sort(), selectedTools, `${lang}: allowTools nach Auswahl`);
    const action = result.manifest.actions?.[0];
    assert.ok(action, `${lang}: Vorgang nach Auswahl fehlt`);
    assert.equal(action.name, '${cap}', `${lang}: Aktionsname bleibt erhalten`);
    assert.deepEqual([...(action.tools ?? [])].sort(), selectedTools, `${lang}: action.tools nach Auswahl`);
  }
});

test('substituteManifest loest ${cap} und ${endpoint_id} in Aktion, Prompt und Tools auf', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const raw = readManifest(lang);
    const applied = substituteManifest(raw, {
      cap: 'homelab',
      endpoint_id: '7',
      base_url: 'http://portainer.local:9000',
      api_key: 'secret-key',
    });
    const action = applied.actions?.[0];
    assert.ok(action, `${lang}: Vorgang fehlt`);
    assert.equal(action.name, 'homelab', `${lang}: Aktionsname`);
    assert.deepEqual(
      action.tools,
      TOOL_NAMES.map((tool) => tool.split('${cap}').join('homelab')),
      `${lang}: action.tools`
    );
    assert.ok((action.tools ?? []).every((tool) => !tool.includes('${')), `${lang}: Platzhalter in Tools`);
    const prompt = action.system_prompt ?? '';
    assert.ok(prompt.includes('fn_homelab_system'), `${lang}: Werkzeugname im Prompt nicht aufgeloest`);
    assert.ok(prompt.includes('fn_homelab_container_inspect'), `${lang}: Inspect-Werkzeug im Prompt nicht aufgeloest`);
    assert.equal(prompt.includes('${cap}'), false, `${lang}: ${'${cap}'} im Prompt nicht aufgeloest`);
    assert.equal(prompt.includes('${endpoint_id}'), false, `${lang}: ${'${endpoint_id}'} im Prompt nicht aufgeloest`);
    assert.match(
      prompt,
      lang === 'de' ? /Endpoint-ID 7/ : /endpoint ID 7/,
      `${lang}: Standard-Endpoint nicht im Prompt angewandt`
    );
    assert.equal(applied.httpConnections?.[0]?.name, 'homelab_api', `${lang}: Verbindungsname`);
    const containers = applied.functions?.find((f) => f.name === 'homelab_containers');
    assert.ok(containers?.template.includes('args.endpoint or 7'), `${lang}: Endpoint-ID im Template nicht aufgeloest`);
  }
});

test('Portainer-Fallback-Texte DE/EN: aussagekraeftig, ohne URL/Secret und ohne alte Kurzform', { skip: SKIP }, () => {
  const baseUrl = 'http://secret-portainer.invalid:9000';
  const apiKey = 'super-secret-key';
  const fallback = {
    de: 'Portainer antwortet nicht oder verweigert den Zugriff (URL, LAN-Haken und API-Key prüfen).',
    en: 'Portainer does not respond or denies access (check URL, LAN checkbox and API key).',
  } as const;

  for (const lang of ['de', 'en'] as const) {
    const raw = readManifest(lang);
    const withCap = substituteTemplateCap(raw, 'demo');
    const values = paramValues(withCap, { base_url: baseUrl, api_key: apiKey, endpoint_id: '4' });
    const applied = substituteManifest(withCap, values);
    const fns = new Map((applied.functions ?? []).map((f) => [f.name, f]));
    const outputs = new Map<string, string>();

    for (const name of FUNCTION_NAMES) {
      const fnName = name.split('${cap}').join('demo');
      const fn = fns.get(fnName);
      assert.ok(fn, `${lang}: Funktion ${fnName} fehlt`);
      const args = fnName.endsWith('_container_inspect') ? { id: 'missing' } : {};
      const out = env
        .renderString(fn!.template, {
          http: (): unknown => null,
          args,
        })
        .trim();
      assert.ok(out.length > 0, `${lang}/${fnName}: leere Ausgabe`);
      assert.equal(out.includes('secret-portainer.invalid'), false, `${lang}/${fnName}: URL in Ausgabe`);
      assert.equal(out.includes(apiKey), false, `${lang}/${fnName}: Secret in Ausgabe`);
      assert.equal(/https?:\/\//.test(out), false, `${lang}/${fnName}: URL in Ausgabe`);
      assert.equal(/\$\{[a-z0-9_]+\}/i.test(out), false, `${lang}/${fnName}: Platzhalter in Ausgabe`);
      if (lang === 'de') {
        assert.equal(out.includes('Portainer ist nicht erreichbar.'), false, `${lang}/${fnName}: alte Kurzform`);
        assert.equal(out.includes('Antwort fehlerhaft'), false, `${lang}/${fnName}: alte Kurzform`);
        assert.ok(out.includes('Portainer antwortet nicht'), `${lang}/${fnName}: Ursache fehlt`);
        assert.ok(out.includes('verweigert den Zugriff'), `${lang}/${fnName}: Zugriffshinweis fehlt`);
        assert.ok(out.includes('LAN-Haken'), `${lang}/${fnName}: LAN-Hinweis fehlt`);
        assert.ok(out.includes('API-Key prüfen'), `${lang}/${fnName}: API-Key-Hinweis fehlt`);
      } else {
        assert.equal(out.includes('Portainer is not reachable.'), false, `${lang}/${fnName}: alte Kurzform`);
        assert.equal(out.includes('invalid response'), false, `${lang}/${fnName}: alte Kurzform`);
        assert.ok(out.includes('Portainer does not respond'), `${lang}/${fnName}: Ursache fehlt`);
        assert.ok(out.includes('denies access'), `${lang}/${fnName}: Zugriffshinweis fehlt`);
        assert.ok(out.includes('LAN checkbox'), `${lang}/${fnName}: LAN-Hinweis fehlt`);
        assert.ok(out.includes('API key'), `${lang}/${fnName}: API-Key-Hinweis fehlt`);
      }
      outputs.set(fnName, out);
    }

    for (const fnName of ['demo_system', 'demo_endpoints', 'demo_stacks']) {
      assert.equal(outputs.get(fnName), fallback[lang], `${lang}/${fnName}: Fallback-Text`);
    }

    // Ungueltige Objekt-Antwort bei _endpoints faellt ebenfalls auf den Text.
    const endpoints = fns.get('demo_endpoints');
    assert.ok(endpoints, `${lang}: demo_endpoints fehlt`);
    const invalid = env
      .renderString(endpoints!.template, {
        http: (): unknown => ({ message: 'Unauthorized' }),
        args: {},
      })
      .trim();
    assert.equal(invalid, fallback[lang], `${lang}: _endpoints bei ungueltiger Antwort`);
    assert.equal(invalid.includes(apiKey), false, `${lang}: Secret in _endpoints-Fehler`);
  }
});
