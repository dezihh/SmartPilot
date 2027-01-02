// P0: Gemeinsame Abhaengigkeitsanalyse fuer Funktionsauswahl und Konfigurations-
// ansicht. Haelt benoetigte HTTP-Verbindungen und Parameter auch bei
// dynamischen http()-Aufrufen und bei unbekannten Verbindungsverweisen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PackageManifest } from '../src/core/packages.js';
import { selectFunctions } from '../src/core/functionSelection.js';
import { functionParamKeys } from '../src/core/functionDependencies.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const SKIP =
  existsSync(resolve(ROOT, 'de', 'portainer', 'manifest.json')) &&
  existsSync(resolve(ROOT, 'en', 'portainer', 'manifest.json'))
    ? false
    : `Portainer-Manifeste fehlen unter ${ROOT}`;

function portainer(lang: 'de' | 'en'): PackageManifest {
  return JSON.parse(
    readFileSync(resolve(ROOT, lang, 'portainer', 'manifest.json'), 'utf8')
  ) as PackageManifest;
}

const PORT_KEYS = ['base_url', 'api_key', 'endpoint_id', 'triggers'];

const SUBSETS: { label: string; names: string[] }[] = [
  { label: 'nur containes', names: ['${cap}_containers'] },
  { label: 'nur images', names: ['${cap}_images'] },
  { label: 'nur inspect', names: ['${cap}_container_inspect'] },
  {
    label: 'Mischmenge ohne system',
    names: [
      '${cap}_containers',
      '${cap}_images',
      '${cap}_container_inspect',
      '${cap}_stacks',
      '${cap}_endpoints',
    ],
  },
];

test('Portainer-Teilauswahl ohne _system behaelt Verbindung und alle Parameter', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const raw = portainer(lang);
    for (const subset of SUBSETS) {
      const res = selectFunctions(raw, subset.names);
      assert.equal(res.ok, true, `${lang}/${subset.label}: ${res.ok ? '' : res.errors.join('; ')}`);
      if (!res.ok) continue;
      const m = res.manifest;
      assert.deepEqual(
        (m.httpConnections ?? []).map((c) => c.name),
        ['${cap}_api'],
        `${lang}/${subset.label}: Verbindung ${'${cap}_api'} fehlt`
      );
      assert.deepEqual(
        (m.params ?? []).map((p) => p.key).sort(),
        [...PORT_KEYS].sort(),
        `${lang}/${subset.label}: Parameter verloren`
      );
    }
  }
});

test('functionParamKeys liefert fuer Portainer-Funktionen basis/Funktionsparameter', { skip: SKIP }, () => {
  for (const lang of ['de', 'en'] as const) {
    const raw = portainer(lang);
    for (const name of ['${cap}_system', '${cap}_containers', '${cap}_images', '${cap}_container_inspect', '${cap}_stacks', '${cap}_endpoints']) {
      const index = (raw.functions ?? []).findIndex((f) => f.name === name);
      assert.ok(index >= 0, `${lang}: Funktion ${name} fehlt`);
      const expected = ['api_key', 'base_url'];
      if (name === '${cap}_containers' || name === '${cap}_images' || name === '${cap}_container_inspect') {
        expected.push('endpoint_id');
      }
      assert.deepEqual(
        functionParamKeys(raw, index).sort(),
        expected.sort(),
        `${lang}/${name}: Parameter der Funktion`
      );
    }
  }
});

function dynamicManifest(template: string, extra: Partial<PackageManifest> = {}): PackageManifest {
  return {
    id: 'dyn-test',
    version: '1.0.0',
    name: 'Dyn',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'a_url', label: 'A', type: 'url', scope: 'capability' },
      { key: 'b_url', label: 'B', type: 'url', scope: 'capability' },
      { key: 'a_key', label: 'AKey', type: 'password', secret: true, scope: 'capability' },
      { key: 'b_key', label: 'BKey', type: 'password', secret: true, scope: 'capability' },
      { key: 'other', label: 'Other', scope: 'capability' },
    ],
    httpConnections: [
      { name: '${cap}_a', baseUrl: '${a_url}', headers: { Authorization: '${a_key}' } },
      { name: '${cap}_b', baseUrl: '${b_url}', headers: { Authorization: '${b_key}' } },
    ],
    functions: [
      { name: '${cap}_fn', description: '${other}', template, sideEffect: 'read' },
      { name: '${cap}_other', description: 'X', template: 'ok', sideEffect: 'read' },
    ],
    ...extra,
  };
}

test('dynamischer http()-Aufruf ohne statischen Verbindungsnamen behaelt alle Verbindungen und Parameter', () => {
  const m = dynamicManifest("{%- set d = http(dynamicUrl) -%}{{ d }}");
  const res = selectFunctions(m, ['${cap}_fn']);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(
    (res.manifest.httpConnections ?? []).map((c) => c.name).sort(),
    ['${cap}_a', '${cap}_b']
  );
  assert.deepEqual(
    (res.manifest.params ?? []).map((p) => p.key).sort(),
    ['a_key', 'a_url', 'b_key', 'b_url', 'other']
  );
});

test('dynamischer http.request()-Aufruf ohne literalen Verbindungsnamen behaelt alle Verbindungen', () => {
  const m = dynamicManifest("{%- set d = http.request(nameVar, '/x') -%}{{ d }}");
  const res = selectFunctions(m, ['${cap}_fn']);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(
    (res.manifest.httpConnections ?? []).map((c) => c.name).sort(),
    ['${cap}_a', '${cap}_b']
  );
  assert.deepEqual(
    (res.manifest.params ?? []).map((p) => p.key).sort(),
    ['a_key', 'a_url', 'b_key', 'b_url', 'other']
  );
});

test('dynamischer http()-Ausdruck mit statischem Namensanfang filtert auf die Verbindung', () => {
  const m = dynamicManifest("{%- set d = http('${cap}_a:/api/' ~ other) -%}{{ d }}");
  const res = selectFunctions(m, ['${cap}_fn']);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(
    (res.manifest.httpConnections ?? []).map((c) => c.name),
    ['${cap}_a']
  );
  assert.deepEqual(
    (res.manifest.params ?? []).map((p) => p.key).sort(),
    ['a_key', 'a_url', 'other']
  );
});

test('literale Teilmengen filtern weiterhin korrekt', () => {
  const m = dynamicManifest("{%- set d = http('${cap}_b:/api/x') -%}{{ d }}");
  const res = selectFunctions(m, ['${cap}_fn']);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(
    (res.manifest.httpConnections ?? []).map((c) => c.name),
    ['${cap}_b']
  );
  assert.deepEqual(
    (res.manifest.params ?? []).map((p) => p.key).sort(),
    ['b_key', 'b_url', 'other']
  );
});

test('unbekannter Verbindungsverweis fuehrt nicht zu stillem Verlust aller Verbindungen', () => {
  const m = dynamicManifest("{%- set d = http('${cap}_missing:/api/x') -%}{{ d }}");
  const res = selectFunctions(m, ['${cap}_fn']);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(
    (res.manifest.httpConnections ?? []).map((c) => c.name).sort(),
    ['${cap}_a', '${cap}_b']
  );
  assert.deepEqual(
    (res.manifest.params ?? []).map((p) => p.key).sort(),
    ['a_key', 'a_url', 'b_key', 'b_url', 'other']
  );
});
