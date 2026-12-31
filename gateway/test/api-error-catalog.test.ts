// Katalog- und Verhaltenstests fuer die EN-Fehleruebersetzung der Client-Grenze:
// Code-Prioritaet, verankerte Textmuster (jede Regel positiv + Negativprobe),
// unbekannte deutsche Texte -> generische EN-Meldung ohne DE-Rohtext, DE-Pfad
// bytegleich, Sonderzeichen/XSS bleiben reine Strings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatApiError } from '../web/js/api-errors.js';
import { API_ERROR_CODE_MESSAGES, API_ERROR_PATTERNS } from '../web/js/api-error-catalog.js';

const GERMAN_MARKERS = [
  'nicht',
  'und',
  'oder',
  'muss',
  'darf',
  'wird',
  'werden',
  'wurde',
  'konnte',
  'konnen',
  'koennen',
  'fehlt',
  'fehlen',
  'erforderlich',
  'ungueltig',
  'ungültig',
  'gueltig',
  'gültig',
  'vorlage',
  'faehigkeit',
  'fähigkeit',
  'paket',
  'funktion',
  'vorgang',
  'ausloeser',
  'auslöser',
  'bestaetigung',
  'bestätigung',
  'gefaehrlich',
  'gefährlich',
  'sicherung',
  'verbindung',
  'zeichen',
  'erlaubt',
  'bereits',
  'vorhanden',
  'geladen',
  'ladbar',
  'moeglich',
  'möglich',
  'unterstuetzt',
  'unterstützt',
  'abgelehnt',
  'fehlgeschlagen',
  'deaktiviert',
  'unbekannt',
  'keine',
  'kein',
  'nur',
  'fuer',
  'für',
  'ueber',
  'über',
  'ist',
  'sind',
  'haben',
  'hat',
  'leer',
  'befehl',
  'eintrag',
  'eintraege',
  'vergeben',
  'geaendert',
  'geändert',
  'erwartet',
  'aktuell',
];

function assertNoGerman(text: string, label: string): void {
  const lower = text.toLowerCase();
  for (const marker of GERMAN_MARKERS) {
    if (/^[a-z]+$/.test(marker)) {
      const re = new RegExp(`(^|[^a-z])${marker}([^a-z]|$)`);
      assert.equal(re.test(lower), false, `${label}: German word "${marker}" in "${text}"`);
    } else {
      assert.equal(lower.includes(marker), false, `${label}: German word "${marker}" in "${text}"`);
    }
  }
}

function enMessage(status: number, rawText: string, data: unknown = null): string {
  return formatApiError({ status, rawText, data, language: 'en' }).message;
}

// Unabhaengige Platzhalter-Ersetzung (Split/Join, kein $-Muster) fuer die
// erwartete Meldung aus einer Regel und ihren Capture-Gruppen.
function fillTemplate(template: string, match: RegExpExecArray): string {
  let out = template;
  for (let i = match.length - 1; i >= 1; i--) {
    const value = match[i] ?? '';
    out = out.split(`{${i}}`).join(value);
  }
  return out.replace(/\{\d+\}/g, '');
}

const CLASS_SAMPLES: Record<string, string> = {
  '[^"]': 'Wert',
  '[^ ]': 'wert',
  '[^)]': 'cap_x',
  '[^,]*': '1.0.0',
  '[^,]': '1.0.0',
  "[^']": 'wert',
  '[A-Za-z0-9_-]': 'abc',
  '[A-Za-z0-9_.-]': 'abc',
  '[A-Za-z0-9_]': 'abc',
  '[a-z0-9_]': 'abc',
  '[a-z0-9_-]': 'abc',
  '[a-z]': 'abc',
  '[0-9.]': '0.912',
  '[0-9]': '42',
};

function findClose(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === '\\') {
      i++;
      continue;
    }
    if (src[i] === '[') {
      i = src.indexOf(']', i + 1);
      continue;
    }
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Erzeugt aus einer RegEx-Quelle einen passenden Beispieltext (Original-
// schreibweise der Backend-Meldung mit Platzhalterwerten fuer die Captures).
function sampleFromFragment(src: string): string {
  const escapes: Record<string, string> = {
    d: '12',
    '.': '.',
    '(': '(',
    ')': ')',
    '/': '/',
    '?': '?',
    '|': '|',
    '+': '+',
    '[': '[',
    ']': ']',
    $: '$',
    '{': '{',
    '}': '}',
  };
  let out = '';
  let i = 0;
  const consumeQuant = (): void => {
    if (src[i] === '*' || src[i] === '+' || src[i] === '?') i++;
  };
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\\') {
      const next = src[i + 1] ?? '';
      const escaped = Object.hasOwn(escapes, next) ? escapes[next] : undefined;
      out += escaped === undefined ? next : escaped;
      i += 2;
      consumeQuant();
      continue;
    }
    if (ch === '[') {
      const end = src.indexOf(']', i + 1);
      const cls = src.slice(i, end + 1);
      const sample = CLASS_SAMPLES[cls];
      if (sample === undefined) throw new Error(`unbekannte Zeichenklasse ${cls} in ${src}`);
      out += sample;
      i = end + 1;
      consumeQuant();
      continue;
    }
    if (ch === '(') {
      const close = findClose(src, i);
      if (close === -1) throw new Error(`nicht geschlossene Gruppe in ${src}`);
      const nonCapturing = src[i + 1] === '?' && src[i + 2] === ':';
      out += sampleFromFragment(src.slice(i + (nonCapturing ? 3 : 1), close));
      i = close + 1;
      consumeQuant();
      continue;
    }
    if (ch === '.') {
      out += 'wert';
      i++;
      consumeQuant();
      continue;
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function sampleFromPattern(pattern: RegExp): string {
  let src = pattern.source;
  if (src.startsWith('^')) src = src.slice(1);
  if (src.endsWith('$') && src[src.length - 2] !== '\\') src = src.slice(0, -1);
  return sampleFromFragment(src);
}

test('Code-Katalog: alle stabilen Backend-Codes mit EN-Meldung, Lookup sicher', () => {
  const expectedCodes = [
    'invalid_language',
    'invalid_param_value',
    'name_conflict_exact',
    'name_conflict_similar',
    'invalid_action_mode_for_rules',
    'dangerous_ack',
    'preview_stale',
    'hybrid_unavailable',
    'assist_bad_request',
    'assist_unsupported_template',
    'llm_check_required',
    'assist_llm_error',
    'assist_invalid_response',
    'preview_invalid',
    'function_not_found',
    'function_not_testable',
    'invalid_test_args',
    'preview_test_rate_limited',
    'method_not_allowed',
    'render_failed',
    'lan_or_ssrf_blocked',
    'auth_failed',
    'not_found',
    'http_status',
    'timeout',
    'dns_failed',
    'unreachable',
    'connection_not_bound',
  ];
  assert.equal(Object.getPrototypeOf(API_ERROR_CODE_MESSAGES), null);
  const codes = Object.keys(API_ERROR_CODE_MESSAGES);
  for (const code of expectedCodes) {
    assert.equal(codes.includes(code), true, `Code fehlt: ${code}`);
  }
  for (const code of codes) {
    assert.equal(typeof API_ERROR_CODE_MESSAGES[code], 'string', `Werttyp ${code}`);
    assert.notEqual(API_ERROR_CODE_MESSAGES[code], '', `Wert leer ${code}`);
    assertNoGerman(API_ERROR_CODE_MESSAGES[code]!, `Code-Meldung ${code}`);
  }
  assert.equal(codes.length, expectedCodes.length, 'unbekannte Codes im Katalog?');
});

test('EN: bekannte Codes gewinnen und erhalten Properties; DE nutzt weiter Rohtext', () => {
  for (const [code, message] of Object.entries(API_ERROR_CODE_MESSAGES)) {
    const rawText = `{"error":"deutscher Rohtext","code":"${code}"}`;
    const data = { error: 'deutscher Rohtext', code };
    const en = formatApiError({ status: 400, rawText, data, language: 'en' });
    assert.equal(en.message, `400: ${message}`, `code=${code}`);
    assert.equal(en.message.startsWith('400: '), true);
    assert.equal(en.message.includes('deutscher Rohtext'), false);
    assert.equal(en.status, 400);
    assert.equal(en.rawText, rawText);
    assert.deepEqual(en.data, data);

    const de = formatApiError({ status: 400, rawText, data, language: 'de' });
    assert.equal(de.message, `400: ${rawText}`);
    assert.equal(de.rawText, rawText);
  }
});

test('EN: Code hat Vorrang vor Textmuster (DE-Pfad ignoriert Code)', () => {
  const rawText = 'text zu lang (max. 100 Zeichen)';
  const data = { error: rawText, code: 'preview_stale' };
  const en = formatApiError({ status: 413, rawText, data, language: 'en' });
  assert.equal(en.message, `413: ${API_ERROR_CODE_MESSAGES.preview_stale}`);

  const de = formatApiError({ status: 413, rawText, data, language: 'de' });
  assert.equal(de.message, `413: ${rawText}`);
});

test('EN: unbekannter Code/Prototyp-Code -> generische EN-Meldung ohne DE-Rohtext', () => {
  for (const code of ['some_unknown', '__proto__', 'constructor', 'toString']) {
    const rawText = '{"error":"voellig unbekannter interner Text"}';
    const data = { error: 'voellig unbekannter interner Text', code };
    const err = formatApiError({ status: 404, rawText, data, language: 'en' });
    assert.equal(err.message, '404: Not found (HTTP 404).', `code=${code}`);
    assert.equal(err.message.includes('unbekannter'), false);
    assert.equal(err.status, 404);
    assert.equal(err.rawText, rawText);
    assert.deepEqual(err.data, data);
  }
});

test('EN: unbekannter deutscher Rohtext -> generische Statusmeldung, rawText bleibt', () => {
  const rawText = '{"error":"voellig unbekannter interner Text"}';
  const data = { error: 'voellig unbekannter interner Text' };
  const err = formatApiError({ status: 404, rawText, data, language: 'en' });
  assert.equal(err.message, '404: Not found (HTTP 404).');
  assert.equal(err.message.includes('unbekannter'), false);
  assert.equal(err.rawText, rawText);
  assert.deepEqual(err.data, data);

  const plain = formatApiError({ status: 500, rawText: 'kaputt', data: null, language: 'en' });
  assert.equal(plain.message, '500: Server error (HTTP 500).');
  assert.equal(plain.status, 500);
  assert.equal(plain.rawText, 'kaputt');
  assert.equal(plain.data, null);

  // Der bestehende AP1-Pin bleibt: "Paket nicht gefunden" ist kein Muster.
  const paket = formatApiError({
    status: 404,
    rawText: '{"error":"Paket nicht gefunden"}',
    data: { error: 'Paket nicht gefunden' },
    language: 'en',
  });
  assert.equal(paket.message, '404: Not found (HTTP 404).');
  assert.equal(paket.message.includes('Paket'), false);
});

test('DE-Pfad bleibt bytegleich: Muster/Code werden nicht angewendet, Slice(0,200)', () => {
  const matching = 'Funktion "Kitchen" nicht gefunden';
  const deMatch = formatApiError({
    status: 400,
    rawText: matching,
    data: { error: matching, code: 'invalid_language' },
    language: 'de',
  });
  assert.equal(deMatch.message, `400: ${matching}`);

  const longRaw = `${matching} ${'x'.repeat(250)}`;
  const deLong = formatApiError({ status: 404, rawText: longRaw, data: null, language: 'de' });
  assert.equal(deLong.message, `404: ${longRaw.slice(0, 200)}`);
  assert.equal(deLong.rawText, longRaw);
});

test('EN: strukturelle Katalogpruefung (verankert, kein /g, eindeutig, keine DE-Woerter)', () => {
  assert.ok(API_ERROR_PATTERNS.length > 0);
  const seen = new Set<string>();
  for (const entry of API_ERROR_PATTERNS) {
    assert.ok(entry.pattern instanceof RegExp);
    const source = entry.pattern.source;
    assert.equal(source.startsWith('^'), true, `nicht am Anfang verankert: ${source}`);
    assert.equal(source.endsWith('$'), true, `nicht am Ende verankert: ${source}`);
    assert.equal(entry.pattern.flags.includes('g'), false, `/g-Flag verboten: ${source}`);
    assert.equal(typeof entry.message, 'string', `Meldung kein String: ${source}`);
    assert.notEqual(entry.message, '', `leere Meldung: ${source}`);
    assert.equal(seen.has(source), false, `doppelte Regel: ${source}`);
    seen.add(source);
    assertNoGerman(entry.message, `Regelmeldung ${source}`);
  }
});

test('EN: jede Musterregel trifft ihren Originaltext und nur verankert (Negativprobe)', () => {
  for (const entry of API_ERROR_PATTERNS) {
    const source = entry.pattern.source;
    const sample = sampleFromPattern(entry.pattern);
    const match = entry.pattern.exec(sample);
    assert.ok(match, `Beispieltext passt nicht zu ${source}: ${sample}`);
    assert.equal(match[0], sample, `Beispieltext nicht vollstaendig: ${source}`);
    for (const token of entry.message.matchAll(/\{(\d+)\}/g)) {
      const groupIndex = Number(token[1]);
      assert.ok(groupIndex >= 1 && groupIndex < match.length, `Platzhalter ${token[0]} ohne Gruppe in ${source}`);
    }
    const expected = fillTemplate(entry.message, match);
    assertNoGerman(expected, `EN-Meldung ${source}`);

    const err = formatApiError({ status: 400, rawText: sample, data: null, language: 'en' });
    assert.equal(err.message, `400: ${expected}`, `Regel ${source} / Originaltext: ${sample}`);
    assert.equal(err.message.includes(sample), false, `DE-Rohtext in EN-Meldung: ${source}`);
    assert.equal(err.rawText, sample);

    // Aehnlicher, nicht exakt passender Text -> kein falscher Treffer.
    const nearMiss = `vorspann ${sample} nachspann`;
    const missErr = formatApiError({ status: 400, rawText: nearMiss, data: null, language: 'en' });
    assert.equal(missErr.message, '400: Bad request (HTTP 400).', `falscher Treffer fuer ${source}: ${nearMiss}`);
    assert.equal(missErr.message.includes('vorspann'), false);
    assert.equal(missErr.rawText, nearMiss);
  }
});

test('EN: repraesentative Backend-Texte mit Parametern (DE -> EN)', () => {
  const cases: Array<[string, string]> = [
    ['Funktion "Kitchen" nicht gefunden', 'Function "Kitchen" not found'],
    ['Funktion kitchen nicht gefunden oder inaktiv', 'Function kitchen not found or inactive'],
    ['text zu lang (max. 2000 Zeichen)', 'text too long (max. 2000 characters)'],
    ['nicht gefunden', 'Not found'],
    ['ungueltige ID', 'Invalid ID'],
    ['Parameter "Titel" ist erforderlich', 'Parameter "Titel" is required'],
    ['Parameter "Titel": darf hoechstens 2000 Zeichen lang sein', 'Parameter "Titel": must be at most 2000 characters long'],
    ['Vorlage "demo" ist nicht installiert', 'Template "demo" is not installed'],
    ['Vorlage "demo" wird nicht unterstuetzt', 'Template "demo" is not supported'],
    ['"demo" ist keine Faehigkeit (kind=driver)', '"demo" is not a capability (kind=driver)'],
    ['Faehigkeit "cap_demo" ist nicht installiert', 'Capability "cap_demo" is not installed'],
    ['ID "cap_demo" ist bereits vergeben', 'ID "cap_demo" is already taken'],
    [
      'Aehnliche Eintraege vorhanden - Bestaetigung erforderlich (confirmSimilar)',
      'Similar entries exist - confirmation required (confirmSimilar)',
    ],
    ['Paket "demo" ist nicht installiert', 'Package "demo" is not installed'],
    [
      'Paket "demo" ist nicht installiert (erwartet war Version 1.0.0). Bitte Vorschau neu laden.',
      'Package "demo" is not installed (expected version 1.0.0). Please reload the preview.',
    ],
    [
      'Paket "demo" ist in Version 1.0.0 installiert, erwartet war Version 1.1.0. Bitte Vorschau neu laden.',
      'Package "demo" is installed in version 1.0.0, expected version 1.1.0. Please reload the preview.',
    ],
    [
      'Paket demo benoetigt Gateway >= 0.17.0 (installiert: 0.16.0). Bitte zuerst das Gateway aktualisieren.',
      'Package demo requires Gateway >= 0.17.0 (installed: 0.16.0). Please update the gateway first.',
    ],
    ['"demo" ist als driver installiert, das Manifest ist template.', '"demo" is installed as driver, the manifest is template.'],
    ['"demo" ist als driver installiert, das Manifest ist template', '"demo" is installed as driver, the manifest is template'],
    ['"demo" ist als driver installiert, keine Faehigkeit', '"demo" is installed as driver, not a capability'],
    [
      '"demo" ist eine Faehigkeit und wird nicht ueber die Registry-Installation aktualisiert.',
      '"demo" is a capability and cannot be updated via the registry installation.',
    ],
    [
      '"demo" ist eine Faehigkeit und wird nicht ueber die Paket-Konfiguration bearbeitet.',
      '"demo" is a capability and is not edited via the package configuration.',
    ],
    [
      'Befehl nicht in der aktuellen Vorschau gefunden - Vorschau bitte erneut ausfuehren',
      'Command not found in the current preview - please run the preview again',
    ],
    [
      'Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)',
      'Dangerous action: confirmation required (dangerous_ack)',
    ],
    [
      'Gefaehrliche Aktion geaendert: Bestaetigung erforderlich (dangerous_ack)',
      'Dangerous action changed: confirmation required (dangerous_ack)',
    ],
    [
      'KI-Test nicht bestanden; bitte zuerst den KI-Test in den Einstellungen ausfuehren',
      'AI check not passed; please run the AI check in the settings first',
    ],
    ['Vorschau ungueltig', 'Preview is invalid'],
    ['Ungültiger Modus: foo', 'Invalid mode: foo'],
    ['Ungültiger side_effect: foo', 'Invalid side_effect: foo'],
    ['headers: ungültiger Name "Bad Name"', 'headers: invalid name "Bad Name"'],
    ['headers: Zeile ohne "Name: Wert": bad line', 'headers: line without "Name: Value": bad line'],
    ['Paket fehlt im Registry-Index (index.json)', 'Package is missing from the registry index (index.json)'],
    [
      'Manifest von demo passt nicht zum Hash in index.json',
      'Manifest of demo does not match the hash in index.json',
    ],
    [
      'Manifest nicht ladbar (HTTP 404 bei https://example.test/demo/manifest.json)',
      'Manifest could not be loaded (HTTP 404 at https://example.test/demo/manifest.json)',
    ],
    [
      'Diff nicht moeglich (HTTP 503 bei https://example.test/index.json)',
      'Diff not possible (HTTP 503 at https://example.test/index.json)',
    ],
    ['HTTP-Verbindung "api" ist deaktiviert', 'HTTP connection "api" is disabled'],
    ['HTTP-Verbindung "api" hat keine LAN-Freigabe', 'HTTP connection "api" has no LAN permission'],
    ['http_headers: Wert fuer "X-Key" (example.com) muss String sein', 'http_headers: value for "X-Key" (example.com) must be a string'],
    ['query.api muss ein Skalar sein', 'query.api must be a scalar'],
    ['rules: unbekanntes Feld "foo"', 'rules: unknown field "foo"'],
    ['rules.modes enthaelt von der Vorlage nicht erlaubte Modi: hybrid', 'rules.modes contains modes not allowed by the template: hybrid'],
    ['Vorlage: rules: unbekanntes Feld "foo"', 'Template: rules: unknown field "foo"'],
    ['Vorlage: rules.write muss boolean sein', 'Template: rules.write must be a boolean'],
    ['Vorlage: rules.modes muss ein nicht-leeres Array aus deterministic, llm oder hybrid sein', 'Template: rules.modes must be a non-empty array of deterministic, llm, or hybrid'],
    ['Vorlage: rules.followUpKeywords: Eintrag laenger als 40 Zeichen', 'Template: rules.followUpKeywords: entry longer than 40 characters'],
    ['ruleDefaults: rules: unbekanntes Feld "foo"', 'ruleDefaults: rules: unknown field "foo"'],
    ['ruleDefaults: rules.write darf nicht aktiviert werden (Vorlage erlaubt es nicht)', 'ruleDefaults: rules.write must not be enabled (template does not allow it)'],
    ['ruleDefaults: rules.modes enthaelt von der Vorlage nicht erlaubte Modi: deterministic', 'ruleDefaults: rules.modes contains modes not allowed by the template: deterministic'],
    ['ruleDefaults: rules.followUpKeywords: hoechstens 5 Eintraege', 'ruleDefaults: rules.followUpKeywords: at most 5 entries'],
    ['Beispiel "demo": label fehlt oder laenger als 60 Zeichen', 'Example "demo": label is missing or longer than 60 characters'],
    ['Beispiel "demo": title fehlt oder laenger als 60 Zeichen', 'Example "demo": title is missing or longer than 60 characters'],
    ['Beispiel "demo": ${...} ist in Beispielwerten nicht erlaubt', 'Example "demo": ${...} is not allowed in example values'],
    ['Beispiel "demo": Parameter "host" ist geheim und darf nicht im Beispiel stehen', 'Example "demo": Parameter "host" is secret and must not appear in the example'],
    ['Beispiel "demo": Parameter "url": gueltige http(s)-URL erwartet', 'Example "demo": Parameter "url": valid http(s) URL expected'],
    ['Beispiel "demo": Parameter "cmd": darf hoechstens 2000 Zeichen lang sein', 'Example "demo": Parameter "cmd": must be at most 2000 characters long'],
    ['Beispiel "demo": rules: unbekanntes Feld "foo"', 'Example "demo": rules: unknown field "foo"'],
    ['Beispiel "demo": Funktion "f1" unbekannt', 'Example "demo": Function "f1" is unknown'],
    ['param "x": default gueltige http(s)-URL erwartet', 'param "x": default valid http(s) URL expected'],
    ['param "x": default darf hoechstens 2000 Zeichen lang sein', 'param "x": default must be at most 2000 characters long'],
    ['param "x": default Loopback-/Metadaten-Adressen sind nicht erlaubt', 'param "x": default loopback/metadata addresses are not allowed'],
    ['Manifest nicht ladbar (Registry-Eintrag demo ist als driver markiert, das Manifest ist template)', 'Manifest could not be loaded (registry entry demo is marked as driver, the manifest is template)'],
    ['Manifest nicht ladbar (id fehlt oder ungueltig)', 'Manifest could not be loaded (id is missing or invalid)'],
    ['Manifest nicht ladbar (summary fehlt)', 'Manifest could not be loaded (summary is missing)'],
    ['param "x": type muss text, password, number, command oder url sein', 'param "x": type must be text, password, number, command, or url'],
    ['param-key "cap" ist fuer den Platzhalter ${cap} reserviert', 'param-key "cap" is reserved for the ${cap} placeholder'],
    ['command-Parameter "cmd" darf nur als shell(\'cmd\') verwendet werden', 'command parameter "cmd" may only be used as shell(\'cmd\')'],
    ['Draft ohne gueltiges Feld "tool".', 'Draft without a valid "tool" field.'],
    ['Tool weather auf keinem aktivierten MCP-Server gefunden.', 'Tool weather not found on any enabled MCP server.'],
    ['Entity home nicht gefunden (Index default)', 'Entity home not found (index default)'],
    [
      'Faehigkeit "Home" aehnelt Vorgang "Light" (cap_home) - Aehnlichkeit 0.912',
      'Capability "Home" is similar to Action "Light" (cap_home) - similarity 0.912',
    ],
    ['Funktion "fn" kollidiert mit Funktion "fn" (7)', 'Function "fn" conflicts with Function "fn" (7)'],
    ['Der Modellaufruf ist fehlgeschlagen.', 'The model call failed.'],
    [
      'Das Modell lieferte auch nach einem Reparaturversuch keine gueltige Antwort.',
      'The model did not return a valid response even after a repair attempt.',
    ],
  ];
  for (const [raw, expected] of cases) {
    const err = formatApiError({ status: 400, rawText: raw, data: null, language: 'en' });
    assert.equal(err.message, `400: ${expected}`, `raw=${raw}`);
    assertNoGerman(expected, `raw=${raw}`);
  }
});

test('EN: strukturierte data.error wird bevorzugt, rawText bleibt unveraendert', () => {
  const rawText = '{"error":"Funktion \\"Kitchen\\" nicht gefunden"}';
  const data = { error: 'Funktion "Kitchen" nicht gefunden' };
  const err = formatApiError({ status: 404, rawText, data, language: 'en' });
  assert.equal(err.message, '404: Function "Kitchen" not found');
  assert.equal(err.rawText, rawText);
  assert.deepEqual(err.data, data);
});

test('EN: mehrfache Validierungsfehler nur vollstaendig uebersetzt, sonst generisch', () => {
  const joined = 'text erforderlich; Funktion "Kitchen" nicht gefunden';
  assert.equal(enMessage(400, joined), '400: text is required; Function "Kitchen" not found');

  const partial = 'text erforderlich; voellig unbekannter interner Text';
  const err = formatApiError({ status: 400, rawText: partial, data: null, language: 'en' });
  assert.equal(err.message, '400: Bad request (HTTP 400).');
  assert.equal(err.message.includes('erforderlich'), false);
  assert.equal(err.message.includes('Text'), false);
  assert.equal(err.rawText, partial);

  // Unbekannte oder mehrfach verschachtelte Wrapper bleiben generische
  // EN-Grenze (dokumentiert); der deutsche Rohtext bleibt in rawText.
  for (const raw of [
    'Manifest nicht ladbar (id fehlt oder ungueltig; version fehlt oder kein semver)',
    'ruleDefaults: Vorlage: rules muss ein Objekt sein',
    'Beispiel "demo": examples[0]: unbekannt',
  ]) {
    const wrapped = formatApiError({ status: 400, rawText: raw, data: null, language: 'en' });
    assert.equal(wrapped.message, '400: Bad request (HTTP 400).', raw);
    assert.equal(wrapped.message.includes('Manifest'), false);
    assert.equal(wrapped.message.includes('Vorlage'), false);
    assert.equal(wrapped.rawText, raw);
  }
});

test('EN: aehnliche, aber nicht exakte Texte treffen kein Muster', () => {
  const nearMisses = [
    'Bitte Funktion "Kitchen" nicht gefunden',
    'Funktion "Kitchen" nicht gefunden und mehr',
    'text zu lang (max. 10 Einheiten)',
    'text zu lang (max. zehn Zeichen)',
    'Paket "demo" ist nicht installiert.',
    'Paket nicht gefunden',
    'Faehigkeit "x" ist nicht installiert!',
    'nicht gefunden werden',
  ];
  for (const raw of nearMisses) {
    const err = formatApiError({ status: 404, rawText: raw, data: null, language: 'en' });
    assert.equal(err.message, '404: Not found (HTTP 404).', `raw=${raw}`);
    assert.equal(err.message.includes('Funktion'), false);
    assert.equal(err.message.includes('Paket'), false);
    assert.equal(err.rawText, raw);
  }
});

test('XSS/Sonderzeichen: Fehlertext und Parameter bleiben reine Strings, keine Injektion', () => {
  const payload = "$& $1 $` $' <script>alert(1)</script> 'quoted'";
  const raw = `Funktion "${payload}" nicht gefunden`;
  const err = formatApiError({ status: 400, rawText: raw, data: null, language: 'en' });
  assert.equal(typeof err.message, 'string');
  assert.equal(err.message, `400: Function "${payload}" not found`);
  assert.equal(err.message.includes(payload), true);
  assert.equal(err.message.includes('$& $1'), true);
  assert.equal(err.message.includes('<script>alert(1)</script>'), true);

  // $&-Muster duerfen auch in einer Zwischenmeldung nicht als Ersetzung wirken.
  const headerRaw = 'headers: Zeile ohne "Name: Wert": $& $1 <img src=x onerror=alert(1)>';
  const headerErr = formatApiError({ status: 400, rawText: headerRaw, data: null, language: 'en' });
  assert.equal(headerErr.message, '400: headers: line without "Name: Value": $& $1 <img src=x onerror=alert(1)>');

  // Wrapper mit Parametern (Beispiel-ID, Feldname) bleiben reine Strings.
  const exampleRaw = `Beispiel "${payload}": title fehlt oder laenger als 60 Zeichen`;
  const exampleErr = formatApiError({ status: 400, rawText: exampleRaw, data: null, language: 'en' });
  assert.equal(exampleErr.message, `400: Example "${payload}": title is missing or longer than 60 characters`);
  assert.equal(exampleErr.message.includes('$& $1'), true);
  const rulesRaw = `ruleDefaults: rules: unbekanntes Feld "${payload}"`;
  const rulesErr = formatApiError({ status: 400, rawText: rulesRaw, data: null, language: 'en' });
  assert.equal(rulesErr.message, `400: ruleDefaults: rules: unknown field "${payload}"`);
  const templateRaw = `Vorlage: rules: unbekanntes Feld "${payload}"`;
  const templateErr = formatApiError({ status: 400, rawText: templateRaw, data: null, language: 'en' });
  assert.equal(templateErr.message, `400: Template: rules: unknown field "${payload}"`);

  // Unbekannter Rohtext mit Markup landet nicht in der EN-Meldung.
  const unknown = formatApiError({
    status: 400,
    rawText: '<script>alert("x")</script>',
    data: { error: '<script>alert("x")</script>' },
    language: 'en',
  });
  assert.equal(unknown.message, '400: Bad request (HTTP 400).');
  assert.equal(unknown.message.includes('<script>'), false);
  assert.equal(unknown.rawText, '<script>alert("x")</script>');
  assert.deepEqual(unknown.data, { error: '<script>alert("x")</script>' });
});

test('Danger-Ack: Properties und Code bleiben DE/EN fuer den bestehenden Flow erhalten', () => {
  const raw = 'Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)';
  const data = { error: raw, code: 'dangerous_ack' };
  const de = formatApiError({ status: 400, rawText: raw, data, language: 'de' });
  assert.equal(de.message, `400: ${raw}`);
  assert.equal((de.data as { code?: string }).code, 'dangerous_ack');

  const en = formatApiError({ status: 400, rawText: raw, data, language: 'en' });
  assert.equal(en.message, `400: ${API_ERROR_CODE_MESSAGES.dangerous_ack}`);
  assert.equal(en.message.includes('dangerous_ack'), true);
  assert.equal((en.data as { code?: string }).code, 'dangerous_ack');
});
