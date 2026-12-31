// ${triggers}-Platzhalter in trigger_phrases: generische Trennung auch ohne
// mode_from_rules (z. B. mode llm), Split-Regeln, keep-Sonderfall und
// Reverse-Mapping. Hermetische synthetische Manifeste, kein Netz.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PackageAction, PackageManifest, PackageParam, PackageRules } from '../src/core/packages.js';
import {
  MAX_TRIGGER_PHRASES,
  resolveRuleActions,
  splitTriggerPhrases,
  substituteManifest,
  templateKeepKeys,
  usesTriggersPlaceholder,
} from '../src/core/packages.js';
import { capabilityNameCandidates } from '../src/core/capabilities.js';
import { tmpDb } from './_tmpdb.js';
import { initDb, closeDb } from '../src/db/schema.js';
import { existingParams, installPackage } from '../src/db/packages.js';

const DB_PATH = tmpDb('package-trigger-param');
closeDb();
initDb(DB_PATH, true);

after(() => {
  closeDb();
});

const TRIGGER_PARAM: PackageParam = {
  key: 'triggers',
  label: 'Auslöser',
  required: true,
  scope: 'capability',
};

function manifestWithActions(
  actions: PackageAction[],
  params: PackageParam[] = [TRIGGER_PARAM],
  rules?: Partial<PackageRules>
): PackageManifest {
  return {
    id: 'synthetic-trigger',
    version: '1.0.0',
    name: 'Synthetic',
    summary: 'S',
    description: 'D',
    params,
    actions,
    ...(rules ? { rules } : {}),
  };
}

const llmAction: PackageAction = {
  name: 'ask',
  mode: 'llm',
  trigger_phrases: ['${triggers}'],
  system_prompt: 'Antworte kurz.',
  enabled: true,
};

test('splitTriggerPhrases: Komma/CRLF/LF, Trim, Leeres, Dedupe case-insensitiv', () => {
  assert.deepEqual(
    splitTriggerPhrases([' a, b ', 'c\r\nd', ' e\n\n f ']),
    ['a', 'b', 'c', 'd', 'e', 'f']
  );
  assert.deepEqual(splitTriggerPhrases(['Foo, foo\n FOO, bar']), ['Foo', 'bar']);

  const exactlyMax = Array.from({ length: MAX_TRIGGER_PHRASES }, (_, i) => `p${i}`).join(', ');
  assert.equal(splitTriggerPhrases([exactlyMax]).length, MAX_TRIGGER_PHRASES);
  const tooMany = Array.from({ length: MAX_TRIGGER_PHRASES + 1 }, (_, i) => `p${i}`).join(', ');
  assert.throws(() => splitTriggerPhrases([tooMany]), /hoechstens 50/);

  for (const raw of [[''], [' ,\n'], [',\n'], [' , \r\n , '], []]) {
    assert.throws(() => splitTriggerPhrases(raw), /trigger_phrases/, JSON.stringify(raw));
  }
});

test('usesTriggersPlaceholder: nur exakt ["${triggers}"]', () => {
  assert.equal(usesTriggersPlaceholder({ trigger_phrases: ['${triggers}'] }), true);
  assert.equal(usesTriggersPlaceholder({ trigger_phrases: ['foo', '${triggers}'] }), false);
  assert.equal(usesTriggersPlaceholder({ trigger_phrases: ['${triggers}', 'foo'] }), false);
  assert.equal(usesTriggersPlaceholder({ trigger_phrases: ['foo'] }), false);
  assert.equal(usesTriggersPlaceholder({ trigger_phrases: [] }), false);
  assert.equal(usesTriggersPlaceholder({}), false);
  assert.equal(usesTriggersPlaceholder(undefined), false);
});

test('substituteManifest: ${triggers} mit mode llm ohne mode_from_rules wird getrennt', () => {
  const m = manifestWithActions([llmAction]);
  const applied = substituteManifest(m, { triggers: 'eins, zwei\nDrei\r\neins' });
  const action = applied.actions?.[0];
  assert.ok(action);
  assert.deepEqual(action!.trigger_phrases, ['eins', 'zwei', 'Drei']);
  assert.equal(action!.mode, 'llm');
  assert.equal(action!.mode_from_rules, undefined);
  // Rohes Manifest bleibt unveraendert.
  assert.deepEqual(m.actions![0]!.trigger_phrases, ['${triggers}']);

  const triggerValues = capabilityNameCandidates('Titel', applied)
    .filter((c) => c.kind === 'trigger')
    .map((c) => c.value);
  assert.deepEqual(triggerValues, ['eins', 'zwei', 'Drei']);
});

test('substituteManifest: keep-Sonderfall laesst ["${triggers}"] roh stehen', () => {
  const m = manifestWithActions([llmAction]);
  const kept = substituteManifest(m, { triggers: 'eins, zwei' }, { keep: templateKeepKeys(m) });
  assert.deepEqual(kept.actions?.[0]?.trigger_phrases, ['${triggers}']);
});

test('substituteManifest: feste und gemischte Trigger-Arrays bleiben unangetastet', () => {
  const fixed = manifestWithActions([
    { name: 'fixed', mode: 'llm', trigger_phrases: ['Statischer, Trigger!'], enabled: true },
  ]);
  assert.deepEqual(
    substituteManifest(fixed, { triggers: 'eins, zwei' }).actions?.[0]?.trigger_phrases,
    ['Statischer, Trigger!']
  );

  const mixed = manifestWithActions([
    { name: 'mixed', mode: 'llm', trigger_phrases: ['foo', '${triggers}'], enabled: true },
  ]);
  assert.deepEqual(
    substituteManifest(mixed, { triggers: 'eins, zwei' }).actions?.[0]?.trigger_phrases,
    ['foo', 'eins, zwei']
  );
});

test('substituteManifest: Split-Fehler nennen Aktion und trigger_phrases', () => {
  const m = manifestWithActions([llmAction]);
  assert.throws(
    () => substituteManifest(m, { triggers: ',\n' }),
    /action "ask": trigger_phrases darf nach dem Trennen nicht leer sein/
  );
  const tooMany = Array.from({ length: MAX_TRIGGER_PHRASES + 1 }, (_, i) => `p${i}`).join(', ');
  assert.throws(() => substituteManifest(m, { triggers: tooMany }), /action "ask": trigger_phrases darf hoechstens 50/);
});

test('mode_from_rules-Fall (Shell/Wetter-artig) bleibt korrekt; llm-Aktion bleibt unberuehrt', () => {
  const shellAction: PackageAction = {
    name: 'shell',
    mode: 'deterministic',
    mode_from_rules: true,
    function_ref: 'demo_run',
    trigger_phrases: ['${triggers}'],
    enabled: true,
  };
  const shellManifest = manifestWithActions([shellAction]);
  const applied = substituteManifest(shellManifest, { triggers: 'uptime, laufzeit' });
  assert.deepEqual(applied.actions?.[0]?.trigger_phrases, ['uptime', 'laufzeit']);
  const resolved = resolveRuleActions(applied, { modes: ['deterministic', 'hybrid'], confirm: true });
  assert.equal(resolved.actions?.[0]?.mode, 'hybrid');
  assert.equal(resolved.actions?.[0]?.confirm, true);
  assert.deepEqual(resolved.actions?.[0]?.trigger_phrases, ['uptime', 'laufzeit']);

  const genericClosed = resolveRuleActions(
    substituteManifest(manifestWithActions([llmAction]), { triggers: 'eins, zwei' }),
    { modes: ['hybrid'], confirm: true }
  );
  assert.equal(genericClosed.actions?.[0]?.mode, 'llm');
  assert.equal(genericClosed.actions?.[0]?.confirm, undefined);
  assert.deepEqual(genericClosed.actions?.[0]?.trigger_phrases, ['eins', 'zwei']);
});

test('existingParams: ${triggers}-Aktion ohne mode_from_rules bleibt volle Nutzerliste', () => {
  const raw: PackageManifest = {
    id: 'cap_trigger_param',
    version: '1.0.0',
    name: 'Trigger-Param',
    summary: 'S',
    description: 'D',
    params: [TRIGGER_PARAM],
    actions: [llmAction],
  };
  const rules: PackageRules = {
    write: false,
    confirm: false,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic', 'llm'],
    followUp: 'inherit',
    followUpKeywords: [],
  };
  installPackage(raw, {
    source: 'capability',
    registryUrl: null,
    values: { triggers: 'alpha, beta' },
    capability: { templateId: 'tpl', title: 'Trigger-Param', rules, snapshot: raw },
  });
  const params = existingParams('cap_trigger_param', raw);
  assert.equal(params.triggers, 'alpha, beta');
});
