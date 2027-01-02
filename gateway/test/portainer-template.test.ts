// Portainer-Vorlage 1.5.1: DE/EN-Paritaet, konfigurierbare Ausloeser
// (triggers, kommagetrennt), feste LLM-Aktion mit exakt sechs fn_-Werkzeugen,
// Funktionsauswahl, Platzhalter-Substitution und verstaendliche Fallback-Texte
// ohne Secrets/URLs. Kein Netz, kein DB-Zugriff.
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
import { selectFunctions } from '../src/core/functionSelection.js';
import { capabilityNameCandidates, checkCapabilityNames } from '../src/core/capabilities.js';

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

// Bisherige feste Ausloeser je Sprache; sie sind jetzt der Default des
// Parameters triggers und muessen exakt erhalten bleiben.
const LEGACY_TRIGGERS = {
  de: [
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
  en: [
    'portainer',
    'portainer status',
    'portainer system status',
    'which containers are running',
    'what containers are running',
    'list containers',
    'container status',
    'list images',
    'images list',
    'list stacks',
    'stack status',
    'list endpoints',
    'portainer containers',
    'portainer images',
    'portainer stacks',
    'portainer endpoints',
  ],
} as const;

const DEFAULT_TRIGGERS = {
  de: LEGACY_TRIGGERS.de.join(', '),
  en: LEGACY_TRIGGERS.en.join(', '),
} as const;

function readManifest(lang: 'de' | 'en'): PackageManifest {
  return JSON.parse(readFileSync(resolve(ROOT, lang, 'portainer', 'manifest.json'), 'utf8')) as PackageManifest;
}

function applyCapability(
  lang: 'de' | 'en',
  overrides: Record<string, string> = {},
  cap = 'demo'
): PackageManifest {
  const raw = readManifest(lang);
  const withCap = substituteTemplateCap(raw, cap);
  const values = paramValues(withCap, {
    base_url: 'https://portainer.example.com:9443',
    api_key: 'test-key',
    endpoint_id: '4',
    triggers: DEFAULT_TRIGGERS[lang],
    ...overrides,
  });
  return resolveRuleActions(substituteManifest(withCap, values), {
    confirm: raw.rules?.confirm ?? false,
    modes: raw.rules?.modes ?? [],
  });
}

function resolvedManifest(lang: 'de' | 'en'): PackageManifest {
  const raw = readManifest(lang);
  const withCap = substituteTemplateCap(raw, 'demo');
  const values = paramValues(withCap, {
    base_url: 'https://portainer.example.com:9443',
    api_key: 'test-key',
    endpoint_id: '4',
  });
  const applied = substituteManifest(withCap, values);
  // Faehigkeits-Snapshots tragen keine Beispiele (und substituteManifest
  // entfernt params; Beispiel-Params waeren dann ohne Definition).
  delete applied.examples;
  return applied;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function gatewayVersion(): string {
  const candidates = [
    resolve(process.cwd(), 'package.json'),
    resolve(ROOT, '..', 'gateway', 'package.json'),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: string; version?: string };
    if (pkg.name === 'smartpilot-gateway' && pkg.version) return pkg.version;
  }
  throw new Error('Gateway package.json nicht gefunden');
}

const env = new nunjucks.Environment(null, { autoescape: false });

test('Portainer DE/EN: Version 1.5.1, Paritaet, triggers-Parameter und feste LLM-Aktion', { skip: SKIP }, () => {
  const manifests = { de: readManifest('de'), en: readManifest('en') } as const;
  const gwVersion = gatewayVersion();
  for (const lang of ['de', 'en'] as const) {
    const raw = manifests[lang];
    const parsed = validateManifest(raw);
    assert.equal(parsed.ok, true, `${lang}: ${parsed.ok ? '' : parsed.errors.join('; ')}`);
    const m = parsed.manifest;

    assert.equal(m.version, '1.5.1', `${lang}: Version`);
    assert.ok((m.changelog ?? '').startsWith('1.5.1'), `${lang}: Changelog beginnt nicht mit 1.5.1`);
    assert.equal(typeof m.minGatewayVersion, 'string', `${lang}: minGatewayVersion fehlt`);
    assert.match(m.minGatewayVersion!, /^\d+\.\d+\.\d+$/, `${lang}: minGatewayVersion kein Semver`);
    assert.ok(
      compareSemver(m.minGatewayVersion!, gwVersion) <= 0,
      `${lang}: minGatewayVersion ${m.minGatewayVersion} > Gateway ${gwVersion}`
    );

    assert.deepEqual(
      (m.functions ?? []).map((f) => f.name).sort(),
      [...FUNCTION_NAMES].sort(),
      `${lang}: Funktionsnamen`
    );
    assert.deepEqual([...(m.allowTools ?? [])].sort(), [...TOOL_NAMES].sort(), `${lang}: allowTools`);
    assert.equal(m.allowTools?.length, 6, `${lang}: allowTools-Anzahl`);
    assert.ok((m.allowTools ?? []).every((tool) => !tool.includes('*')), `${lang}: Wildcard in allowTools`);

    const triggerParam = m.params?.find((p) => p.key === 'triggers');
    assert.ok(triggerParam, `${lang}: Parameter triggers fehlt`);
    assert.equal(triggerParam!.type, 'text', `${lang}: triggers type`);
    assert.equal(triggerParam!.scope, 'capability', `${lang}: triggers scope`);
    assert.equal(triggerParam!.required, true, `${lang}: triggers required`);
    assert.equal(triggerParam!.multiline, undefined, `${lang}: triggers darf nicht mehrzeilig sein`);
    assert.equal(typeof triggerParam!.default, 'string', `${lang}: triggers default fehlt`);
    assert.deepEqual(
      triggerParam!.default!.split(',').map((t) => t.trim()),
      [...LEGACY_TRIGGERS[lang]],
      `${lang}: triggers default weicht von den bisherigen festen Ausloesern ab`
    );
    const triggersText = `${triggerParam!.label ?? ''}\n${triggerParam!.help ?? ''}`;
    if (lang === 'de') {
      assert.match(triggersText, /kommagetrennt/, 'de: Label/Help nennt kommagetrennt');
      assert.match(triggersText, /Kollision/, 'de: Help nennt Kollision');
      assert.match(triggersText, /zweite Portainer-Instanz/, 'de: Help nennt zweite Portainer-Instanz');
    } else {
      assert.match(triggersText, /comma-separated/i, 'en: Label/Help nennt comma-separated');
      assert.match(triggersText, /collision/i, 'en: Help nennt collision');
      assert.match(triggersText, /second Portainer instance/i, 'en: Help nennt second Portainer instance');
    }

    assert.deepEqual(m.rules?.modes, ['llm'], `${lang}: rules.modes exakt llm`);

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

    assert.deepEqual(action.trigger_phrases, ['${triggers}'], `${lang}: trigger_phrases exakt ${'${triggers}'}`);

    const tools = action.tools ?? [];
    assert.deepEqual([...tools].sort(), [...TOOL_NAMES].sort(), `${lang}: action.tools`);
    assert.equal(tools.length, 6, `${lang}: action.tools-Anzahl`);
    assert.equal(new Set(tools).size, 6, `${lang}: doppelte action.tools`);
    assert.ok(tools.every((tool) => tool.startsWith('fn_${cap}_')), `${lang}: action.tools Praefix`);
    assert.ok(tools.every((tool) => !tool.includes('*')), `${lang}: Wildcard in action.tools`);

    const prompt = action.system_prompt ?? '';
    assert.ok(prompt.trim().length > 0, `${lang}: System-Prompt leer`);
    assert.ok(prompt.includes('${endpoint_id}'), `${lang}: ${'${endpoint_id}'} fehlt im Prompt`);
    for (const tool of TOOL_NAMES) {
      assert.equal(prompt.includes(tool), false, `${lang}: ${tool} starr im Prompt`);
    }
    assert.match(
      prompt,
      lang === 'de' ? /Werkzeugliste/ : /tool list/,
      `${lang}: Prompt verweist nicht auf die Werkzeugliste`
    );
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
  assert.deepEqual(de.actions?.[0]?.trigger_phrases, en.actions?.[0]?.trigger_phrases, 'trigger_phrases DE/EN');
  assert.deepEqual(de.rules?.modes, en.rules?.modes, 'rules.modes DE/EN');
  assert.equal(de.minGatewayVersion, en.minGatewayVersion, 'minGatewayVersion DE/EN');
  const deDefault = de.params?.find((p) => p.key === 'triggers')?.default;
  const enDefault = en.params?.find((p) => p.key === 'triggers')?.default;
  assert.notDeepEqual(deDefault, enDefault, 'triggers-Default ist sprachspezifisch');
});

test('Portainer DE/EN: Beispiel-Triggers vorhanden, paarweise disjunkt und ohne Secrets', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const raw = readManifest(lang);
    const examples = raw.examples ?? [];
    assert.equal(examples.length, 4, `${lang}: vier Beispiele erwartet`);
    const phraseSets = new Map<string, Set<string>>();
    for (const example of examples) {
      const params = (example.params ?? {}) as Record<string, unknown>;
      assert.deepEqual(Object.keys(params), ['triggers'], `${lang}/${example.id}: nur triggers`);
      assert.equal(typeof params.triggers, 'string', `${lang}/${example.id}: triggers String`);
      const text = String(params.triggers);
      assert.ok(text.trim().length > 0, `${lang}/${example.id}: triggers leer`);
      assert.equal(/\$\{/.test(text), false, `${lang}/${example.id}: Platzhalter in triggers`);
      assert.doesNotMatch(text, /https?:\/\/|secret|api[_-]?key/i, `${lang}/${example.id}: Secret/URL in triggers`);
      const phrases = text.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
      assert.equal(
        new Set(phrases).size,
        phrases.length,
        `${lang}/${example.id}: doppelte Phrase innerhalb des Beispiels`
      );
      phraseSets.set(example.id, new Set(phrases));
    }
    const ids = [...phraseSets.keys()];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = phraseSets.get(ids[i]!)!;
        const b = phraseSets.get(ids[j]!)!;
        const overlap = [...a].filter((p) => b.has(p));
        assert.deepEqual(overlap, [], `${lang}: Trigger-Überschneidung ${ids[i]}/${ids[j]}`);
      }
    }
  }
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

test('Portainer DE/EN: triggers wird kommagetrennt aufgeloest (Standard und eigene Werte)', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const def = applyCapability(lang);
    assert.deepEqual(
      def.actions?.[0]?.trigger_phrases,
      [...LEGACY_TRIGGERS[lang]],
      `${lang}: Default-Trigger nicht in Einzelphrasen getrennt`
    );
    assert.ok(
      def.actions![0]!.trigger_phrases!.every((t) => t.trim().length > 0 && !t.includes(',')),
      `${lang}: Default-Trigger enthaelt leere/kommagetrennte Eintraege`
    );

    const custom = applyCapability(lang, { triggers: 'portainer eins, welche container laufen,  container status ' });
    assert.deepEqual(
      custom.actions?.[0]?.trigger_phrases,
      ['portainer eins', 'welche container laufen', 'container status'],
      `${lang}: eigene Trigger nicht getrimmt/getrennt`
    );
  }

  assert.throws(
    () => applyCapability('de', { triggers: ',\n' }),
    /trigger_phrases/,
    'de: nur Komma/Zeilenumbruch muss einen Fehler ergeben'
  );
  assert.throws(
    () => applyCapability('en', { triggers: ',\n' }),
    /trigger_phrases/,
    'en: nur Komma/Zeilenumbruch muss einen Fehler ergeben'
  );
});

test('Portainer DE/EN: zwei Instanzen mit disjunkten Triggern kollidieren nicht, geteilte Phrase kollidiert', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const a = applyCapability(lang, { triggers: 'portainer eins, container eins' }, 'portainer_eins');
    const b = applyCapability(lang, { triggers: 'portainer zwei, container zwei' }, 'portainer_zwei');
    const aCandidates = capabilityNameCandidates('Portainer Eins', a, 'cap_portainer_eins');
    const bCandidates = capabilityNameCandidates('Portainer Zwei', b, 'cap_portainer_zwei');
    const disjoint = checkCapabilityNames(bCandidates, aCandidates);
    assert.equal(
      disjoint.exact.filter((m) => m.kind === 'trigger').length,
      0,
      `${lang}: disjunkte Trigger duerfen nicht exakt kollidieren`
    );

    // Andere Schreibweise, aber eine gemeinsame Einzelphrase (nur nach dem
    // Trennen sichtbar): exakte Trigger-Kollision.
    const c = applyCapability(lang, { triggers: 'portainer drei, container eins' }, 'portainer_drei');
    const cCandidates = capabilityNameCandidates('Portainer Drei', c, 'cap_portainer_drei');
    const shared = checkCapabilityNames(cCandidates, aCandidates);
    assert.ok(
      shared.exact.some((m) => m.kind === 'trigger' && m.value === 'container eins'),
      `${lang}: geteilte Einzelphrase muss exakt kollidieren`
    );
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
      triggers: DEFAULT_TRIGGERS[lang],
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
    assert.match(
      prompt,
      lang === 'de' ? /Werkzeugliste/ : /tool list/,
      `${lang}: Prompt verweist nicht auf die Werkzeugliste`
    );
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
