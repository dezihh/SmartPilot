// AP7: UI-i18n fuer die Paket-UI (packages.js, packages-view.js,
// i18n-dict-packages.js). Prueft DE/EN-Labels zentraler Helfer, den
// Sprachwechsel nach Modulimport (keine eingefrorenen Texte), Escaping
// unbekannter Namen, die Assist-Feldlabel-Anbindung an assistFieldLabel,
// Key-Paarigkeit der eigenen Dict-Datei und verbliebene hartkodierte
// DE-UI-Literale in den eigenen Dateien.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Modulimport bewusst im DE-Default: der spaetere Wechsel auf EN muss live
// wirken (keine t()-Einfrierung auf Modulebene).
const { hasKey, setUiLanguage } = await import('../web/js/i18n.js');
const { PACKAGES_MESSAGES } = await import('../web/js/i18n-dict-packages.js');
const view = await import('../web/js/packages-view.js');

type DictEntry = { de: string; en: string };
const dict = PACKAGES_MESSAGES as Record<string, DictEntry>;

// Minimaler DOM-Stub fuer die Modul-Ebene von packages.js/capabilities.js
// (sie verbinden Buttons per getElementById; hier ist nichts davon noetig).
const nullDocument = {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  documentElement: null,
  body: { dataset: {} },
};
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: nullDocument,
});
const pkgUi = await import('../web/js/packages.js');
const { assistFieldLabel } = await import('../web/js/capabilities.js');

const WEB_JS = join(process.cwd(), 'web', 'js');

afterEach(() => {
  setUiLanguage('de');
});

test('Dict: Paarigkeit, nicht-leere DE/EN-Werte und alle verwendeten Keys existieren', () => {
  const keys = Object.keys(PACKAGES_MESSAGES);
  assert.ok(keys.length > 100, 'Paket-Dict deckt die UI-Texte ab');
  for (const key of keys) {
    assert.ok(key.startsWith('packages.'), `${key} liegt im packages-Namensraum`);
    const entry = dict[key]!;
    assert.equal(typeof entry.de, 'string', `${key}: de ist String`);
    assert.equal(typeof entry.en, 'string', `${key}: en ist String`);
    assert.ok(entry.de.trim().length > 0, `${key}: de nicht leer`);
    assert.ok(entry.en.trim().length > 0, `${key}: en nicht leer`);
  }
  for (const file of ['packages.js', 'packages-view.js']) {
    const source = readFileSync(join(WEB_JS, file), 'utf8');
    const referenced = new Set<string>();
    for (const m of source.matchAll(/'(packages\.[A-Za-z0-9_.]+|common\.[A-Za-z0-9_.]+)'/g)) {
      if (m[1]) referenced.add(m[1]);
    }
    for (const key of referenced) {
      const pluralOk = hasKey(`${key}.one`) && hasKey(`${key}.other`);
      assert.ok(hasKey(key) || pluralOk, `${file}: Key fehlt im Dict: ${key}`);
    }
  }
});

test('DE-Default: Status, Art, Modus, Followup, Tiles, Diff und Assist-Karte', () => {
  setUiLanguage('de');
  assert.equal(view.STATE_LABELS.update, 'Update verfügbar');
  assert.equal(view.STATE_LABELS.blocked, 'gesperrt');
  assert.equal(view.PACKAGE_KIND_LABELS.driver, 'Treiber');
  assert.equal(view.PACKAGE_KIND_LABELS.template, 'Vorlage');
  assert.equal(view.tileStatusText({ enabled: false }), 'Deaktiviert');
  assert.equal(view.tileStatusText({ state: 'unknown' }), 'Update-Status unbekannt');
  assert.equal(
    view.tileStatusText({ state: 'blocked', blockedReason: 'zu alt', reason: 'zu alt' }),
    'Gesperrt: zu alt',
  );

  const tiles = view.derivePackageTiles({
    installed: [{ id: 'ha', name: 'Home Assistant', version: '1.0.0', kind: 'driver' }],
    registry: [{ id: 'ha', name: 'Home Assistant', version: '1.1.0', kind: 'driver' }],
    gatewayVersion: '0.6.4',
  });
  const tile = tiles.installed[0]!;
  assert.equal(tile.stateLabel, 'Update verfügbar');
  assert.equal(tile.updateLabel, 'Update verfügbar: v1.0.0 → v1.1.0');
  assert.equal(tile.kindLabel, 'Treiber');

  const caps = view.deriveCapabilityTiles({
    capabilities: [
      { id: 'cap', title: 'Wetter', template_id: 'tpl', template_title: 'Wetter-Vorlage', enabled: false, rules: {} },
    ],
  });
  assert.equal(caps[0]!.statusText, 'Deaktiviert');
  assert.equal(caps[0]!.followUpLabel, 'Standard (global)');

  assert.equal(view.MODE_LABELS.deterministic, 'Deterministisch');
  assert.equal(view.MODE_LABELS.llm, 'KI');
  assert.equal(view.FOLLOWUP_LABELS.inherit, 'Standard (global)');
  assert.equal(view.FOLLOWUP_LABELS.yes, 'Ja');
  assert.equal(view.FOLLOWUP_LABELS.no, 'Nein');
  assert.equal(view.FOLLOWUP_LABELS.llm, 'Modell entscheidet');
  assert.equal(view.followUpLabel({ followUp: 'yes' }), 'Ja');

  const preview = view.diffPreview({
    diffs: [
      { key: 'server:srv', kind: 'server', name: 'Srv', status: 'new', fields: [] },
      { key: 'function:conf', kind: 'function', name: 'conf', status: 'conflict', fields: [] },
    ],
  });
  assert.ok(preview.lines.includes('Neu: Server Srv'));
  assert.match(preview.summary, /1 neu/);
  assert.match(preview.summary, /1 Konflikt/);
  assert.equal(
    view.emptyDiffMessage({ mode: 'update', installedVersion: '1.0.2', targetVersion: '1.0.3' }),
    'Keine inhaltlichen Änderungen zwischen v1.0.2 und v1.0.3 – nur Version/Metadaten.',
  );

  const card = view.assistSuggestionHtml(
    { suggestion: { title: 'T' }, explanation: 'E', warnings: ['W'] },
  );
  assert.match(card, /KI-Vorschlag/);
  assert.match(card, /Erklärung:/);
  assert.match(card, /Warnungen:/);
});

test('EN nach Modulimport: Status, Art, Modus, Followup, Tiles, Diff und Assist-Karte', () => {
  setUiLanguage('en');
  assert.equal(view.STATE_LABELS.update, 'Update available');
  assert.equal(view.STATE_LABELS.blocked, 'blocked');
  assert.equal(view.PACKAGE_KIND_LABELS.driver, 'Driver');
  assert.equal(view.PACKAGE_KIND_LABELS.template, 'Template');
  assert.equal(view.packageKindLabel('template'), 'Template');
  assert.equal(view.tileStatusText({ enabled: false }), 'Disabled');
  assert.equal(view.tileStatusText({ state: 'unknown' }), 'Update status unknown');
  assert.equal(
    view.tileStatusText({ state: 'blocked', blockedReason: 'too old', reason: 'too old' }),
    'Blocked: too old',
  );

  const tiles = view.derivePackageTiles({
    installed: [{ id: 'ha', name: 'Home Assistant', version: '1.0.0', kind: 'driver' }],
    registry: [{ id: 'ha', name: 'Home Assistant', version: '1.1.0', kind: 'driver' }],
    gatewayVersion: '0.6.4',
  });
  const tile = tiles.installed[0]!;
  assert.equal(tile.stateLabel, 'Update available');
  assert.equal(tile.updateLabel, 'Update available: v1.0.0 → v1.1.0');
  assert.equal(tile.kindLabel, 'Driver');

  const html = pkgUi.tileHtml({ ...tile, summary: 'Kurz', initial: 'H', logo: null } as never);
  assert.match(html, /Update v1\.1\.0 available/);
  assert.match(html, /Driver/);

  const caps = view.deriveCapabilityTiles({
    capabilities: [
      { id: 'cap', title: 'Weather', template_id: 'tpl', template_title: 'Weather template', enabled: false, rules: {} },
    ],
  });
  assert.equal(caps[0]!.statusText, 'Disabled');
  assert.equal(caps[0]!.followUpLabel, 'Default (global)');

  assert.equal(view.MODE_LABELS.deterministic, 'Deterministic');
  assert.equal(view.MODE_LABELS.llm, 'AI');
  assert.equal(view.MODE_LABELS.hybrid, 'Hybrid LLM support');
  assert.equal(view.FOLLOWUP_LABELS.inherit, 'Default (global)');
  assert.equal(view.FOLLOWUP_LABELS.yes, 'Yes');
  assert.equal(view.FOLLOWUP_LABELS.no, 'No');
  assert.equal(view.FOLLOWUP_LABELS.llm, 'Model decides');
  assert.equal(view.followUpLabel({ followUp: 'yes' }), 'Yes');
  assert.equal(view.followUpLabel({ followUp: 'llm' }), 'Model decides');
  const yesOption = view.FOLLOWUP_OPTIONS.find((o) => o.value === 'yes');
  assert.equal(yesOption?.label, 'Yes');

  const controls = view.ruleControls(
    { modes: ['deterministic'], write: true },
    { followUp: 'llm' },
  );
  assert.equal(controls.modes[0]!.label, 'Deterministic');
  assert.match(String(controls.switches.find((s) => s.key === 'shell')!.lockReason), /does not allow this/);
  assert.match(String(controls.modes[2]!.lockReason), /does not allow this mode/);
  assert.equal(view.MODE_FIXED_HINT, 'The template sets the mode per action.');
  assert.match(view.MODES_HELP, /^Deterministic: the answer is the output/);
  assert.match(view.FOLLOWUP_HELP, /^Whether SmartPilot asks a follow-up/);
  assert.match(view.FOLLOWUP_KEYWORDS_HELP, /^Comma-separated continue words/);
  assert.ok(view.ruleSummary({ write: true, followUp: 'yes' }).includes('May also switch'));
  assert.ok(view.ruleSummary({}).some((line) => line.startsWith('Mode: ')));

  const preview = view.diffPreview({
    diffs: [
      { key: 'server:srv', kind: 'server', name: 'Srv', status: 'new', fields: [] },
      { key: 'function:conf', kind: 'function', name: 'conf', status: 'conflict', fields: [] },
    ],
  });
  assert.ok(preview.lines.includes('New: Server Srv'));
  assert.ok(preview.lines.some((l) => l.startsWith('Conflict (local): Function conf')));
  assert.match(preview.summary, /1 new/);
  assert.match(preview.summary, /1 conflict/);
  assert.equal(
    view.emptyDiffMessage({ mode: 'update', installedVersion: '1.0.2', targetVersion: '1.0.3' }),
    'No content changes between v1.0.2 and v1.0.3 – version/metadata only.',
  );
  assert.equal(view.updateNotice('1.2.0', { counts: {} }), 'v1.2.0 installed');
  assert.equal(
    view.updateNotice('1.2.0', { counts: { keptLocal: 1, kept: 1 } }),
    'v1.2.0 installed, 2 elements differ locally',
  );
  assert.match(view.restartHint(true, ['mcp-x']), /Container restart required/);

  const section = view.assistSectionHtml({ assist: { status: 'passed' } });
  assert.match(section, /What should the capability do\?/);
  assert.match(section, /Generate suggestion/);
  assert.match(view.assistSectionHtml({ assist: { status: 'failed' } }), /AI acceptance test/);

  const card = view.assistSuggestionHtml(
    { suggestion: { title: 'T', command: 'echo ok', attribution: '' }, explanation: 'E', warnings: ['W'] },
    { overwritten: ['title'], exampleSelected: true },
  );
  assert.match(card, /AI suggestion/);
  assert.match(card, /Replaced on apply: Title\./);
  assert.match(card, /Apply to fields/);
  assert.match(card, /Discard/);
  assert.match(card, /Explanation:/);
  assert.match(card, /Warnings:/);
  const emptyAttribution = view.assistSuggestionHtml(
    { suggestion: { attribution: '' }, explanation: 'E', warnings: [] },
    { fields: [{ key: 'attribution', label: 'Attribution' }] },
  );
  assert.match(emptyAttribution, /\(empty – will be hidden\)/);

  const notes = view.assistCardNotesHtml({ overwritten: ['title', 'command'], resetExample: true });
  assert.match(notes, /Replaced on apply: Title, Command\./);
  assert.match(notes, /rules are reset to the template default/);
  assert.equal(view.assistFields({})[2]!.label, 'Command');

  assert.match(view.templateHeadHtml({ manifest: {} }, { name: 'Tpl', version: '1.0.0' }), /Template: <strong>Tpl<\/strong>/);
  const risk = view.commandRiskHtml({ commands: [{ name: 'run', command: 'echo x' }] });
  assert.match(risk, /Shell command in the gateway container/);
  assert.match(risk, /Confirmation required|Shell-Befehl|Shell command/);
  const run = view.testRunSectionHtml(
    { ok: true, commands: [{ name: 'run', command: 'echo x' }] },
    { ackChecked: true },
  );
  assert.match(run, /Test run/);
  assert.match(run, /Run command as test/);
  const result = view.testRunResultHtml({ ok: true, command: 'echo x', output: 'x' });
  assert.match(result, /This was executed:/);
  assert.match(result, /Result:/);
  const danger = view.configDangerHtml({ dangerous: true, dangerousItems: ['Shell x'] });
  assert.match(danger, /Security-relevant settings:/);
  assert.match(view.configDangerHtml({ dangerous: true, dangerousItems: [] }), /runs commands in the container/);
  assert.match(view.derivePackageState(null, null, { registry: null }).reason ?? '', /Registry unreachable/);
});

test('Sprachwechsel wirkt zurueck auf DE (kein Zustand haengen)', () => {
  setUiLanguage('en');
  assert.equal(view.STATE_LABELS.current, 'up to date');
  setUiLanguage('de');
  assert.equal(view.STATE_LABELS.current, 'aktuell');
  assert.equal(view.tileStatusText({ enabled: false }), 'Deaktiviert');
  assert.equal(view.assistFields({})[2]!.label, 'Befehl');
  view.ruleControls({}, {});
  assert.equal(view.MODE_FIXED_HINT, 'Die Arbeitsweise legt die Vorlage je Vorgang fest.');
});

test('Escaping: unbekannter Paket-/Faehigkeitsname mit < und " bleibt maskiert', () => {
  setUiLanguage('de');
  const evil = 'Böses <img src=x onerror="alert(1)"> "Paket"';
  const html = pkgUi.tileHtml({
    id: 'evil',
    name: evil,
    version: '1.0.0',
    registryVersion: null,
    kind: 'template',
    kindLabel: 'Vorlage',
    category: null,
    logo: null,
    initial: 'B',
    source: null,
    installed: true,
    installedAt: null,
    items: [],
    enabled: true,
    state: 'current',
    stateLabel: 'aktuell',
    summary: 'Kurz <b>"x"</b>',
    updateAvailable: false,
    updateTo: null,
    updateLabel: '',
    blockedReason: null,
    reason: null,
    registryName: null,
  } as never);
  assert.equal(html.includes('<img src=x'), false, 'Name wird escaped');
  assert.equal(html.includes('<b>"x"</b>'), false, 'Summary wird escaped');
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /Böses &lt;img/);

  const head = view.templateHeadHtml({ manifest: {} }, { name: evil, version: '1.0.0' });
  assert.equal(head.includes('<img src=x'), false, 'Vorlagenname wird escaped');
  assert.match(head, /Vorlage: <strong>Böses &lt;img/);

  const card = view.assistSuggestionHtml({
    suggestion: { title: '<script>alert(1)</script>', custom: '"<b>x</b>"' },
    explanation: '<i>E</i>',
    warnings: ['<u>W</u>'],
  }, {
    fields: [
      { key: 'title', label: 'Titel' },
      { key: 'custom', label: 'Feld <b>"x"</b>' },
    ],
  });
  assert.equal(card.includes('<script>'), false);
  assert.equal(card.includes('<b>x</b>'), false);
  assert.equal(card.includes('<u>W</u>'), false);
  assert.match(card, /Feld &lt;b&gt;&quot;x&quot;&lt;\/b&gt;/);
});

test('assistFieldLabel aus capabilities.js: Schluessel DE/EN, Serverlabel nur Fallback', () => {
  setUiLanguage('de');
  assert.equal(assistFieldLabel('title', 'Server-Titel'), 'Titel');
  assert.equal(assistFieldLabel('description', 'Server'), 'Beschreibung');
  assert.equal(assistFieldLabel('commands_unknown', 'Server <Label>'), 'Server <Label>');
  assert.equal(assistFieldLabel('commands_unknown', '   '), 'commands_unknown');
  setUiLanguage('en');
  assert.equal(assistFieldLabel('title', 'Server-Titel'), 'Title');
  assert.equal(assistFieldLabel('latitude', 'Breitengrad (Standort)'), 'Latitude (location)');
  assert.equal(assistFieldLabel('attribution', 'Quellenangabe'), 'Attribution');
  assert.equal(assistFieldLabel('commands_unknown', 'Server Label'), 'Server Label');

  // Integration in der Paket-UI: aufgeloeste Labels landen escaped in der Karte.
  const fields = [
    { key: 'title', label: assistFieldLabel('title', 'Titel') },
    { key: 'latitude', label: assistFieldLabel('latitude', 'Breitengrad (Standort)') },
    { key: 'custom', label: assistFieldLabel('custom', 'Server <Label>') },
  ];
  const card = view.assistSuggestionHtml(
    { suggestion: { title: 'T', latitude: '48.137', custom: 'X' }, explanation: 'E', warnings: [] },
    { fields },
  );
  assert.match(card, /<strong>Title:<\/strong>/);
  assert.match(card, /<strong>Latitude \(location\):<\/strong>/);
  assert.match(card, /<strong>Server &lt;Label&gt;:<\/strong>/);
  assert.equal(card.includes('Server <Label>'), false);
  assert.match(view.assistCardNotesHtml({ overwritten: ['latitude', 'custom'], fields }), /Replaced on apply: Latitude \(location\), Server &lt;Label&gt;\./);
});

// ---- Statischer Check: keine verbliebenen hartkodierten DE-UI-Literale ----
// Kleine Allowlist fuer technische Tokens/IDs/Platzhalter (keine UI-Texte).
const ALLOWED_LITERALS: Record<string, string[]> = {
  'packages.js': [],
  'packages-view.js': ['https://…'],
};

const GERMAN_WORDS = /\b(Vorlage|Paket|Treiber|Vorgang|Auslöser|Enthält|Lade|Keine|Bitte|Funktion|Konfiguration|Quelle|Schalter|Regeln|Arbeitsweise|Nachfrage|Speichern|Entfernen|Deaktivieren|Aktivieren|Installieren|Sicherung|Hinweis|Fehler|Prüfen|Auswirkung|Abhängigkeit|Verbindung|Nachschlageliste|Beschreibung|Titel|Aktiv|Deaktiviert|Gesperrt|aktuell|verfügbar|unbekannt|lokal|gesperrt|Ja|Nein)\b/;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

test('statisch: packages.js und packages-view.js enthalten keine hartkodierten DE-UI-Literale', () => {
  for (const file of ['packages.js', 'packages-view.js']) {
    const code = stripComments(readFileSync(join(WEB_JS, file), 'utf8'));
    assert.equal(code.includes('data-i18n-html'), false, `${file}: kein data-i18n-html`);
    assert.equal(/[äöüÄÖÜß„“]/.test(code), false, `${file}: deutsche Sonderzeichen im Code`);
    for (const m of code.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) {
      const literal = m[1] ?? m[2] ?? '';
      if (!literal || (ALLOWED_LITERALS[file] ?? []).includes(literal)) continue;
      if (/^packages\.|^common\./.test(literal) || /^https?:/.test(literal)) continue;
      assert.equal(GERMAN_WORDS.test(literal), false, `${file}: hartkodiertes DE-Literal: ${literal}`);
    }
    // Template-Literale: statische Textteile ohne DE-Woerter (Platzhalter und
    // Markup duerfen stehen bleiben, sichtbare Texte kommen ueber t()).
    assert.equal(GERMAN_WORDS.test(code.replace(/'[^'\n]*'|"[^"\n]*"/g, "''")), false, `${file}: DE-Wort ausserhalb von Literalen`);
  }
});
