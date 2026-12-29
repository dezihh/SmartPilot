// E1: Manifest-Beispiele einer Vorlage (Schema, Grenzen, Verweise).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateManifest, type PackageManifest } from '../src/core/packages.js';

const BASE: PackageManifest = {
  id: 'beispiel-vorlage',
  version: '1.0.0',
  name: 'Beispiel-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'host', label: 'Host', default: 'api.example.org' },
    { key: 'description', label: 'Beschreibung', scope: 'capability' },
    { key: 'command', label: 'Befehl', type: 'command', scope: 'capability' },
  ],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: true,
    shell: true,
    modes: ['deterministic', 'hybrid'],
    followUp: 'inherit',
    followUpKeywords: [],
  },
  functions: [
    { name: '${cap}', description: 'Hauptfunktion', template: "{{ shell('${command}') }}" },
    { name: '${cap}_extra', description: 'Extra', template: 'Hilfe' },
  ],
};

function withExamples(examples: unknown): unknown {
  return { ...structuredClone(BASE), examples };
}

function validExample(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'standard',
    label: 'Standard',
    description: 'Beschreibung',
    title: 'Neue Faehigkeit',
    params: { host: 'api.example.com', command: 'uptime -p' },
    rules: { write: false, modes: ['deterministic'] },
    functions: ['${cap}', '${cap}_extra'],
    ...overrides,
  };
}

function errorsOf(manifest: unknown): string {
  const res = validateManifest(manifest);
  assert.equal(res.ok, false);
  return res.ok ? '' : res.errors.join('; ');
}

test('examples: gueltiges Beispiel wird akzeptiert, ${cap} nur in functions', () => {
  const res = validateManifest(withExamples([validExample()]));
  assert.equal(res.ok, true, res.ok ? '' : res.errors.join('; '));
});

test('examples: nicht-Array, mehr als 10 Eintraege und Nicht-Objekt abgelehnt', () => {
  assert.match(errorsOf(withExamples('x')), /examples muss ein Array sein/);
  const eleven = Array.from({ length: 11 }, (_, i) => validExample({ id: `b${i}` }));
  assert.match(errorsOf(withExamples(eleven)), /hoechstens 10/);
  assert.match(errorsOf(withExamples([null])), /muss ein Objekt sein/);
  assert.match(errorsOf(withExamples([[]])), /muss ein Objekt sein/);
});

test('examples: id, label, description und title Regeln', () => {
  assert.match(errorsOf(withExamples([validExample({ id: 'Gross' })])), /id fehlt oder ungueltig/);
  assert.match(errorsOf(withExamples([validExample({ id: 'a'.repeat(41) })])), /id fehlt oder ungueltig/);
  assert.match(
    errorsOf(withExamples([validExample({ id: 'a' }), validExample({ id: 'a' })])),
    /id "a" ist doppelt/
  );
  assert.match(errorsOf(withExamples([validExample({ label: '' })])), /label fehlt/);
  assert.match(errorsOf(withExamples([validExample({ label: 'x'.repeat(61) })])), /laenger als 60/);
  assert.match(errorsOf(withExamples([validExample({ description: 7 })])), /description muss ein String/);
  assert.match(errorsOf(withExamples([validExample({ description: 'x'.repeat(201) })])), /max. 200/);
  assert.match(errorsOf(withExamples([validExample({ title: '   ' })])), /title fehlt/);
  assert.match(errorsOf(withExamples([validExample({ title: 'x'.repeat(61) })])), /laenger als 60/);
});

test('examples: unbekanntes Feld und ${...} in Beispielwerten abgelehnt', () => {
  assert.match(errorsOf(withExamples([validExample({ extra: 1 })])), /unbekanntes Feld "extra"/);
  const cases: Record<string, unknown>[] = [
    validExample({ label: '${cap}' }),
    validExample({ title: '${cap}' }),
    validExample({ description: '${cap}' }),
    validExample({ params: { host: '${host}' } }),
    validExample({ rules: { followUpKeywords: ['${cap}'] } }),
  ];
  for (const c of cases) {
    assert.match(errorsOf(withExamples([c])), /\$\{\.\.\.\} ist in Beispielwerten nicht erlaubt/, JSON.stringify(c));
  }
});

test('examples: functions muss nicht-leere, eindeutige Teilmenge der Funktionsnamen sein', () => {
  assert.match(errorsOf(withExamples([validExample({ functions: [] })])), /nicht-leeres String-Array/);
  assert.match(errorsOf(withExamples([validExample({ functions: 'x' })])), /nicht-leeres String-Array/);
  assert.match(errorsOf(withExamples([validExample({ functions: [7] })])), /String-Array/);
  assert.match(errorsOf(withExamples([validExample({ functions: ['${cap}', '${cap}'] })])), /doppelt/);
  assert.match(errorsOf(withExamples([validExample({ functions: ['${cap}_fehlt'] })])), /unbekannt/);
  // Teilmenge reicht.
  assert.equal(validateManifest(withExamples([validExample({ functions: ['${cap}_extra'] })])).ok, true);
});

test('examples: params nur bekannte, nicht geheime Schluessel; command geprueft', () => {
  assert.match(errorsOf(withExamples([validExample({ params: { unbekannt: 'x' } })])), /nicht im Manifest definiert/);
  assert.match(errorsOf(withExamples([validExample({ params: { host: 5 } })])), /muss ein String sein/);
  assert.match(errorsOf(withExamples([validExample({ params: 'x' })])), /params muss ein Objekt/);
  assert.match(errorsOf(withExamples([validExample({ params: { command: '' } })])), /darf nicht leer sein/);
  assert.match(errorsOf(withExamples([validExample({ params: { command: 'a\nb' } })])), /Zeilenumbrueche/);
  const secretManifest = {
    ...structuredClone(BASE),
    params: [...BASE.params!, { key: 'api_key', label: 'Key', secret: true }],
    examples: [validExample({ params: { api_key: 'x' } })],
  };
  assert.match(errorsOf(secretManifest), /geheim/);
  const passwordManifest = {
    ...structuredClone(BASE),
    params: [...BASE.params!, { key: 'pw', label: 'PW', type: 'password' }],
    examples: [validExample({ params: { pw: 'x' } })],
  };
  assert.match(errorsOf(passwordManifest), /geheim/);
});

test('examples: rules muessen den Vorlagen-Rahmen einhalten', () => {
  assert.match(errorsOf(withExamples([validExample({ rules: { write: true } })])), /write darf nicht aktiviert/);
  assert.match(errorsOf(withExamples([validExample({ rules: { unbekannt: true } })])), /unbekanntes Feld/);
  const noWrite = {
    ...structuredClone(BASE),
    rules: { ...BASE.rules!, write: true },
    examples: [validExample({ rules: { write: false } })],
  };
  assert.equal(validateManifest(noWrite).ok, true);
});

test('examples: nur fuer Vorlagen (Treiber lehnen ab)', () => {
  const driver = {
    ...structuredClone(BASE),
    servers: [{ name: 'Srv', transport: 'http', url: 'https://mcp.example.org/rpc' }],
    examples: [validExample({ functions: ['${cap}'] })],
  };
  assert.match(errorsOf(driver), /nur fuer Vorlagen/);
});

test('ruleDefaults: Teilmenge von rules, Senken erlaubt, Anheben/Unbekanntes abgelehnt', () => {
  const base = () => structuredClone(BASE);
  const valid = { ...base(), ruleDefaults: { write: false, confirm: false } };
  const ok = validateManifest(valid);
  assert.equal(ok.ok, true, ok.ok ? '' : ok.errors.join('; '));
  assert.deepEqual((ok.ok ? ok.manifest.ruleDefaults : null), { write: false, confirm: false });

  assert.match(errorsOf({ ...base(), ruleDefaults: { write: false } as never, rules: undefined }), /ruleDefaults braucht rules/);
  const templateNoWrite = { ...base(), rules: { ...BASE.rules!, write: false }, ruleDefaults: { write: true } };
  assert.match(errorsOf(templateNoWrite), /ruleDefaults: rules\.write darf nicht aktiviert werden/);
  assert.match(errorsOf({ ...base(), ruleDefaults: { unbekannt: true } }), /ruleDefaults: rules: unbekanntes Feld/);
  assert.match(errorsOf({ ...base(), ruleDefaults: { write: 'nein' } }), /ruleDefaults: rules\.write muss boolean sein/);
  assert.match(errorsOf({ ...base(), ruleDefaults: 'ja' }), /ruleDefaults: rules muss ein Objekt sein/);
  const noDet = { ...base(), rules: { ...BASE.rules!, modes: ['hybrid'] }, ruleDefaults: { modes: ['deterministic'] } };
  assert.match(errorsOf(noDet), /ruleDefaults: rules\.modes enthaelt von der Vorlage nicht erlaubte Modi/);
});
