// Verhaltenstests fuer die Frontend-Helfer aus `web/js/` (F-007).
// `web-modules.test.ts` prueft nur den Modulgraphen; hier geht es um das
// tatsaechliche Verhalten von `esc`, `cmpVersion` und `diffValue`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, brandTitle } from '../web/js/lib.js';

// `packages.js` verdrahtet beim Laden Event-Handler auf UI-Elemente. Fuer den
// Verhaltenstest genuegt ein minimaler DOM-Stub; die getesteten Helfer selbst
// sind reine Funktionen.
const stubElement = new Proxy(
  {},
  {
    get: () => () => {},
    set: () => true,
  }
);
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { getElementById: () => stubElement, body: { dataset: {} } },
});
const { cmpVersion, diffValue, paramForm, guideHtml, tileHtml } = await import('../web/js/packages.js');

test('esc maskiert alle HTML-Sonderzeichen', () => {
  assert.equal(esc(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
});

test('esc behandelt null/undefined/numerische Werte', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
  assert.equal(esc(0), '0');
});

test('brandTitle nimmt den Display-Titel', () => {
  assert.equal(brandTitle({ display_title: 'Wohnzimmer-Pilot' }), 'Wohnzimmer-Pilot');
  assert.equal(brandTitle({ display_title: '  Wohnzimmer-Pilot  ' }), 'Wohnzimmer-Pilot');
});

test('brandTitle faellt auf SmartPilot zurueck', () => {
  assert.equal(brandTitle({}), 'SmartPilot');
  assert.equal(brandTitle({ display_title: '' }), 'SmartPilot');
  assert.equal(brandTitle(undefined), 'SmartPilot');
});

test('Admin-UI traegt nicht mehr die alte Marke VoiceAssist', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  assert.equal(html.includes('VoiceAssist'), false);
  assert.match(html, /<div class="brand" id="brand">/);
});

test('cmpVersion vergleicht Ziffernteile numerisch', () => {
  assert.equal(cmpVersion('1.2.3', '1.2.3'), 0);
  assert.ok(cmpVersion('1.2.3', '1.2.4') < 0);
  assert.ok(cmpVersion('1.2.4', '1.2.3') > 0);
  assert.ok(cmpVersion('1.10.0', '1.9.0') > 0, '10 ist groesser als 9, nicht alphabetisch');
});

test('cmpVersion ist robust gegen fehlende oder unsinnige Teile', () => {
  assert.equal(cmpVersion('1.2', '1.2.0'), 0);
  assert.equal(cmpVersion('1', '1.0.0.0'), 0);
  assert.equal(cmpVersion(undefined, '0.0.0'), 0);
  assert.equal(cmpVersion('1.x.3', '1.0.3'), 0, 'Nicht-Ziffern zaehlen als 0');
});

test('diffValue zeigt kurze Werte inline und maskiert HTML', () => {
  const html = diffValue('<b>alt</b>', '<i>neu</i>');
  assert.match(html, /<code>&lt;b&gt;alt&lt;\/b&gt;<\/code>/);
  assert.match(html, /→/);
  assert.equal(html.includes('<b>'), false, 'kein rohes HTML aus dem Wert');
});

test('diffValue klappt lange Werte und Zeilenumbrueche ein', () => {
  const long = 'x'.repeat(120);
  const html = diffValue(long, 'kurz');
  assert.match(html, /^<details>/);
  assert.match(html, /120\/4 Zeichen/);
  assert.match(diffValue('a\nb', 'c'), /^<details>/);
});

test('diffValue stellt leere Werte und Objekte lesbar dar', () => {
  assert.match(diffValue(null, ''), /\(leer\).*\(leer\)/);
  assert.match(diffValue({ a: 1 }, { a: 2 }), /&quot;a&quot;:1/);
});

// Regression: Label, Eingabe und Hilfe eines Parameters landeten als eigene
// Grid-Zellen nebeneinander, dadurch stand die Hilfe beim falschen Feld.
test('paramForm haelt Label, Eingabe und Hilfe je Parameter in einer Zelle', () => {
  const html = paramForm({
    params: [
      { key: 'mqtt_url', label: 'Broker-URL', required: true, placeholder: 'mqtt://host:1883', help: 'Port 1883 fuer MQTT.' },
      { key: 'mqtt_password', label: 'Passwort', type: 'password', secret: true, help: 'Nur bei Bedarf.' },
    ],
  });
  const cells = html.split('<div class="field">').slice(1);
  assert.equal(cells.length, 2, 'ein Feld je Parameter');
  const [urlCell = '', pwCell = ''] = cells;
  assert.match(urlCell, /^<div class="field-head"><label for="param-mqtt_url">Broker-URL \*<\/label><button type="button" class="help" data-help="Port 1883 fuer MQTT\."/);
  assert.match(urlCell, /<input id="param-mqtt_url" data-param="mqtt_url" type="text" placeholder="mqtt:\/\/host:1883"/);
  assert.doesNotMatch(urlCell, /class="field-help"/, 'Hilfe nicht mehr als lose Zeile');
  assert.match(pwCell, /data-help="Nur bei Bedarf\."/);
  assert.match(pwCell, /type="password"/);
});

test('paramForm setzt den Pflicht-Stern nicht bei schon gesetztem Passwort', () => {
  const html = paramForm(
    { params: [{ key: 'secret', label: 'Geheim', type: 'password', required: true }] },
    { secret: 'gesetzt' }
  );
  assert.match(html, /<label for="param-secret">Geheim<\/label>/);
  assert.match(html, /\(gesetzt – leer lassen zum Behalten\)/);
});

test('guideHtml: leerer guide ergibt nichts, Text wird einklappbar und maskiert gerendert', () => {
  assert.equal(guideHtml(undefined), '');
  assert.equal(guideHtml(''), '');
  assert.equal(guideHtml('   '), '');
  assert.equal(guideHtml(42), '');
  const html = guideHtml('Zeile 1\n<b>Hinweis</b> & ${x}');
  assert.match(html, /^<details class="pkg-guide"><summary>Leitlinien \/ Hinweise<\/summary><div class="pkg-guide-body">/);
  assert.match(html, /<p class="pkg-guide-intro">Zeile 1<\/p><p>&lt;b&gt;Hinweis&lt;\/b&gt; &amp; \$\{x\}<\/p>/);
  assert.equal(html.includes('<b>'), false, 'kein rohes HTML aus dem Manifest');
  assert.equal(html.includes('<pre'), false, 'kein Monospace-Pre mehr');
});

test('Paketkachel: kein Experten-Button, Kachel oeffnet weiter den Detaildialog', () => {
  const html = tileHtml({
    id: 'demo',
    name: 'Demo',
    version: '1.0.0',
    registryVersion: null,
    kind: 'driver',
    kindLabel: 'Treiber',
    category: null,
    logo: null,
    initial: 'D',
    source: null,
    installed: true,
    installedAt: null,
    items: [],
    enabled: true,
    state: 'current',
    stateLabel: 'aktuell',
    summary: 'Testpaket',
    updateAvailable: false,
    updateTo: null,
    updateLabel: '',
    blockedReason: null,
    reason: null,
    registryName: null,
  });
  assert.match(html, /data-pkg-open="demo"/);
  assert.equal(html.includes('data-pkg-expert'), false, 'kein Experten-Einstieg an der Kachel');
  assert.equal(html.includes('>Experten</button>'), false, 'kein Experten-Button an der Kachel');
});

test('Paketdialog: Experten-Sicht bleibt im Detaildialog erreichbar', async () => {
  const src = readFileSync(join(process.cwd(), 'web', 'js', 'packages.js'), 'utf8');
  assert.match(src, /<button id="pkg-dialog-expert" class="btn" type="button">\$\{esc\(t\('packages\.dialog\.expert'\)\)\}<\/button>/);
  const dict = (await import('../web/js/i18n-dict-packages.js')).PACKAGES_MESSAGES;
  assert.equal(dict['packages.dialog.expert']?.de, 'Experten-Sicht');
  assert.match(src, /body\.querySelector\('#pkg-dialog-expert'\)/);
  assert.match(src, /openExpert\(id, \{ items \}\)/);
  assert.equal(src.includes('data-pkg-expert'), false, 'kein Kachel-Handler mehr');
});
