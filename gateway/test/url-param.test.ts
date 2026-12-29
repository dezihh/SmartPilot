// E6: url-Parameter, Basis-URL-Validierung, Manifest-Regeln, Verbindungs-Pfad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  URL_PARAM_MAX_LENGTH,
  dangerSignature,
  isCapabilityOnlyParam,
  manifestDangerous,
  paramValues,
  templateKeepKeys,
  validateManifest,
  validateUrlValue,
  type PackageManifest,
} from '../src/core/packages.js';
import { buildConnectionUrl, normalizeBaseUrl } from '../src/core/httpConnections.js';
import { isSensitiveHost } from '../src/core/ssrf.js';

const BASE: PackageManifest = {
  id: 'url-vorlage',
  version: '1.0.0',
  name: 'URL-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'url', label: 'URL', type: 'url', scope: 'capability', default: 'https://jsonplaceholder.typicode.com/todos/1' },
    { key: 'url_description', label: 'Beschreibung', scope: 'capability' },
  ],
  httpConnections: [{ name: '${cap}_url', baseUrl: '${url}' }],
  functions: [
    {
      name: '${cap}_abruf',
      description: '${url_description}',
      template: "{%- set d = http.request('${cap}_url', '') -%}{{ d }}",
      inventory_prompt: 'Abruf: fn_${cap}_abruf',
    },
  ],
  allowTools: ['fn_${cap}_abruf'],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: true,
    shell: false,
    modes: ['deterministic', 'llm', 'hybrid'],
    followUp: 'inherit',
    followUpKeywords: [],
  },
};

function manifestWith(overrides: Partial<PackageManifest> = {}): PackageManifest {
  return { ...structuredClone(BASE), ...overrides };
}

function errorsOf(m: unknown): string {
  const res = validateManifest(m);
  assert.equal(res.ok, false);
  return res.ok ? '' : res.errors.join('; ');
}

test('url-Parameter: gueltiges Manifest + capability-only + Template-Schutz', () => {
  const res = validateManifest(BASE);
  assert.equal(res.ok, true, res.ok ? '' : res.errors.join('; '));
  assert.equal(isCapabilityOnlyParam({ type: 'url' }), true);
  assert.equal(isCapabilityOnlyParam({ type: 'url', scope: 'capability' }), true);
  assert.equal(isCapabilityOnlyParam({ type: 'text' }), false);
  assert.deepEqual(templateKeepKeys(BASE), ['cap', 'url', 'url_description']);
});

test('url-Parameter: scope, secret und default werden geprueft', () => {
  const noScope = manifestWith({
    params: [{ key: 'url', label: 'URL', type: 'url' }],
  });
  assert.match(errorsOf(noScope), /braucht scope capability/);
  const secret = manifestWith({
    params: [{ key: 'url', label: 'URL', type: 'url', scope: 'capability', secret: true }],
  });
  assert.match(errorsOf(secret), /url-Parameter darf nicht secret sein/);
  const badDefault = manifestWith({
    params: [{ key: 'url', label: 'URL', type: 'url', scope: 'capability', default: 'ftp://example.com' }],
  });
  assert.match(errorsOf(badDefault), /nur http\/https/);
  const sensitiveDefault = manifestWith({
    params: [{ key: 'url', label: 'URL', type: 'url', scope: 'capability', default: 'http://127.0.0.1/x' }],
  });
  assert.match(errorsOf(sensitiveDefault), /Loopback/);
  const unknownType = manifestWith({
    // @ts-expect-error absichtlich ungueltiger Typ
    params: [{ key: 'url', label: 'URL', type: 'quatsch' }],
  });
  assert.match(errorsOf(unknownType), /type muss text, password, number, command oder url sein/);
});

test('url-Parameter: nur als vollstaendige Verbindungs-baseUrl erlaubt', () => {
  const inFunction = manifestWith({
    functions: [
      { name: '${cap}_abruf', template: "{{ http('${url}') }}" },
    ],
    httpConnections: [],
  });
  assert.match(errorsOf(inFunction), /nur einmal als vollstaendige httpConnections\[\]\.baseUrl/);
  const inHeader = manifestWith({
    httpConnections: [
      { name: '${cap}_url', baseUrl: '${url}' },
      { name: '${cap}_other', baseUrl: 'https://example.org', headers: { 'X-Url': '${url}' } },
    ],
  });
  assert.match(errorsOf(inHeader), /nur einmal als vollstaendige httpConnections\[\]\.baseUrl/);
  const secondConnection = manifestWith({
    httpConnections: [
      { name: '${cap}_url', baseUrl: '${url}' },
      { name: '${cap}_other', baseUrl: '${url}' },
    ],
  });
  assert.match(errorsOf(secondConnection), /nur einmal als vollstaendige httpConnections\[\]\.baseUrl/);
  const prefixConnection = manifestWith({
    httpConnections: [{ name: '${cap}_url', baseUrl: 'https://${url}/x' }],
  });
  assert.match(errorsOf(prefixConnection), /nur einmal als vollstaendige httpConnections\[\]\.baseUrl/);
  const inDescription = manifestWith({
    functions: [{ name: '${cap}_abruf', description: '${url}', template: 'x' }],
  });
  assert.match(errorsOf(inDescription), /nur einmal als vollstaendige httpConnections\[\]\.baseUrl/);
  const withAllow = manifestWith({
    httpConnections: [{ name: '${cap}_url', baseUrl: '${url}', allowPrivate: true }],
  });
  assert.match(errorsOf(withAllow), /darf kein allowPrivate setzen/);
  const withAllowFalse = manifestWith({
    httpConnections: [{ name: '${cap}_url', baseUrl: '${url}', allowPrivate: false }],
  });
  assert.match(errorsOf(withAllowFalse), /darf kein allowPrivate setzen/);
  // Vertrauenswuerdiger Snapshot darf die Laufzeit-Freigabe tragen.
  const trusted = validateManifest(
    manifestWith({ httpConnections: [{ name: '${cap}_url', baseUrl: '${url}', allowPrivate: true }] }),
    { trustUrlPrivate: true }
  );
  assert.equal(trusted.ok, true, trusted.ok ? '' : trusted.errors.join('; '));
});

test('validateUrlValue: gueltige oeffentliche/private URLs werden normalisiert', () => {
  const cases: [string, string][] = [
    ['https://example.com/api/', 'https://example.com/api'],
    ['https://example.com', 'https://example.com'],
    ['http://example.com/a/b', 'http://example.com/a/b'],
    ['http://192.168.1.5:8080/api/', 'http://192.168.1.5:8080/api'],
    ['https://printer.local/x', 'https://printer.local/x'],
  ];
  for (const [input, expected] of cases) {
    const res = validateUrlValue(input);
    assert.equal(res.ok, true, input);
    assert.equal(res.ok ? res.value : '', expected);
  }
  // 20 Zeichen Praefix + 1981 = 2001 > 2000.
  assert.equal(validateUrlValue('https://example.com/' + 'a'.repeat(URL_PARAM_MAX_LENGTH - 19)).ok, false);
  assert.equal(validateUrlValue('https://example.com/' + 'a'.repeat(URL_PARAM_MAX_LENGTH - 20)).ok, true);
});

test('validateUrlValue: Schema, Zeichen und sensible Ziele abgelehnt', () => {
  const invalid: [unknown, RegExp][] = [
    [5, /muss ein String sein/],
    ['', /darf nicht leer sein/],
    ['   ', /darf nicht leer sein/],
    ['ftp://example.com/x', /nur http\/https/],
    ['file:///etc/passwd', /nur http\/https/],
    ['https://user:pass@example.com', /Zugangsdaten/],
    ['https://user@example.com', /Zugangsdaten/],
    ['https://example.com/x?a=1', /ohne Query\/Fragment/],
    ['https://example.com/x?', /ohne Query\/Fragment/],
    ['https://example.com/x#frag', /ohne Query\/Fragment/],
    ['https://example.com/a b', /Steuer-\/Leerzeichen/],
    [' https://example.com', /Steuer-\/Leerzeichen/],
    ['https://example.com/a\tb', /Steuer-\/Leerzeichen/],
    ["https://example.com/a'b", /Anfuehrungszeichen/],
    ['https://example.com/${x}', /\$\{\.\.\.\}/],
    ['kein-url', /gueltige http\(s\)-URL/],
    ['https://' + 'a'.repeat(URL_PARAM_MAX_LENGTH), /hoechstens 2000/],
  ];
  for (const [input, pattern] of invalid) {
    const res = validateUrlValue(input);
    assert.equal(res.ok, false, String(input));
    assert.match(res.ok ? '' : res.error, pattern, String(input));
  }
  const sensitive = [
    'http://127.0.0.1/x',
    'https://127.1/x',
    'http://localhost/x',
    'http://localhost./x',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/x',
    'http://[::ffff:127.0.0.1]/x',
    'http://[::ffff:169.254.169.254]/x',
    'http://0.0.0.0/x',
    'http://255.255.255.255/x',
  ];
  for (const input of sensitive) {
    const res = validateUrlValue(input);
    assert.equal(res.ok, false, input);
    assert.match(res.ok ? '' : res.error, /Loopback|Metadaten/, input);
  }
});

test('isSensitiveHost/isPrivateHost: Trailing-Dot-Namen werden erkannt', () => {
  assert.equal(isSensitiveHost('localhost.'), true);
  assert.equal(isSensitiveHost('LOCALHOST.'), true);
  assert.equal(isSensitiveHost('127.1'), true);
  assert.equal(isSensitiveHost('::ffff:7f00:1'), true);
});

test('paramValues: url-Werte validiert und normalisiert, Default inklusive', () => {
  const values = paramValues(BASE, { url: 'https://example.com/api/' });
  assert.equal(values.url, 'https://example.com/api');
  const fromDefault = paramValues(BASE, {});
  assert.equal(fromDefault.url, 'https://jsonplaceholder.typicode.com/todos/1');
  assert.throws(() => paramValues(BASE, { url: 'ftp://x' }), /Parameter "URL":/);
  assert.throws(() => paramValues(BASE, { url: 'http://127.0.0.1/x' }), /Loopback/);
  assert.equal(
    paramValues(BASE, { url: 'http://192.168.1.5/x' }).url,
    'http://192.168.1.5/x',
    'private URL ist syntaktisch erlaubt (Haken/Ack entscheidet)'
  );
  const required = manifestWith({
    params: [{ key: 'url', label: 'URL', type: 'url', scope: 'capability', required: true }],
  });
  assert.throws(() => paramValues(required, {}), /erforderlich/);
});

test('examples: url-Werte werden mit validateUrlValue geprueft', () => {
  const ok = manifestWith({
    examples: [
      { id: 'a', label: 'A', title: 'T', params: { url: 'https://example.com/x' }, functions: ['${cap}_abruf'] },
    ],
  });
  assert.equal(validateManifest(ok).ok, true);
  for (const url of ['ftp://x', 'http://127.0.0.1/x', 'https://example.com/?x=1']) {
    const bad = manifestWith({
      examples: [{ id: 'a', label: 'A', title: 'T', params: { url }, functions: ['${cap}_abruf'] }],
    });
    assert.match(errorsOf(bad), /Beispiel "a": Parameter "url":/, url);
  }
});

test('manifestDangerous/dangerSignature: Verbindungstext mit URL, URL-Aenderung aendert Signatur', () => {
  const a = manifestWith({
    httpConnections: [{ name: 'conn', baseUrl: 'http://192.168.1.5/x', allowPrivate: true }],
  });
  const b = manifestWith({
    httpConnections: [{ name: 'conn', baseUrl: 'http://192.168.1.6/x', allowPrivate: true }],
  });
  const danger = manifestDangerous(a);
  assert.ok(danger.dangerous);
  assert.ok(danger.items.some((i) => i.includes('http://192.168.1.5/x')));
  assert.notEqual(dangerSignature(a), dangerSignature(b));
});

test('buildConnectionUrl: path "" = exakt Base-URL, query bleibt erhalten', () => {
  const bare = buildConnectionUrl('https://example.com', '');
  assert.equal(bare.toString(), 'https://example.com/');
  const withPath = buildConnectionUrl('https://example.com/api', '');
  assert.equal(withPath.toString(), 'https://example.com/api');
  withPath.searchParams.set('limit', '3');
  assert.equal(withPath.toString(), 'https://example.com/api?limit=3');
  // Bestehende Pfadpruefung bleibt aktiv.
  assert.throws(() => buildConnectionUrl('https://example.com', '//evil.example'), /genau einem \//);
  assert.throws(() => buildConnectionUrl('https://example.com', '/../etc'), /\.\.-Segmente/);
  assert.equal(normalizeBaseUrl('https://example.com/api/'), 'https://example.com/api');
});