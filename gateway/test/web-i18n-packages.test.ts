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
  assert.equal(view.MODE_LABELS.hybrid, 'Hybrid');
  assert.equal(view.MODE_LABELS.llm, 'KI (LLM)');
  assert.match(view.MODE_DESCRIPTIONS.llm, /Werkzeuge/);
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
  assert.equal(view.MODE_LABELS.hybrid, 'Hybrid');
  assert.equal(view.MODE_LABELS.llm, 'AI (LLM)');
  assert.match(view.MODE_DESCRIPTIONS.llm, /tools/);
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
  assert.equal(controls.modes[1]!.label, 'Hybrid');
  assert.equal(controls.modes[2]!.label, 'AI (LLM)');
  assert.match(String(controls.switches.find((s) => s.key === 'shell')!.lockReason), /does not allow this/);
  assert.match(String(controls.modes[1]!.lockReason), /Not allowed by the template/);
  assert.match(String(controls.modes[2]!.lockReason), /Not allowed by the template/);
  assert.match(view.MODES_HELP, /^Mode of operation for the generated action/);
  assert.match(view.fixedModeReason('portainer'), /container ID/);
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

  const shellFields = [
    { key: 'title', label: 'Title' },
    { key: 'description', label: 'Description' },
    { key: 'command', label: 'Command' },
    { key: 'triggers', label: 'Triggers' },
  ];
  const card = view.assistSuggestionHtml(
    {
      suggestion: { title: 'T', command: 'echo ok', attribution: '', functions: ['f1'] },
      explanation: 'E',
      warnings: ['W'],
      testRuns: [{ functionName: 'f1', ok: true }],
    },
    { overwritten: ['title'], overwrittenFunctions: ['f1'], templateId: 'portainer', fields: shellFields },
  );
  assert.match(card, /AI suggestion/);
  assert.match(card, /Replaced on apply: Title\./);
  assert.match(card, /On apply, the function selection is set to: f1\./);
  assert.match(card, /Functions:.*f1/);
  assert.match(card, /1 test query executed\./);
  assert.match(card, /Apply to fields/);
  assert.match(card, /Discard/);
  assert.match(card, /Explanation:/);
  assert.match(card, /Warnings:/);
  const emptyAttribution = view.assistSuggestionHtml(
    { suggestion: { attribution: '' }, explanation: 'E', warnings: [] },
    { fields: [{ key: 'attribution', label: 'Attribution' }] },
  );
  assert.match(emptyAttribution, /\(empty – will be hidden\)/);

  const notes = view.assistCardNotesHtml({
    overwritten: ['title', 'command'],
    overwrittenFunctions: ['f1'],
    fields: shellFields,
  });
  assert.match(notes, /Replaced on apply: Title, Command\./);
  assert.match(notes, /On apply, the function selection is set to: f1\./);
  assert.equal(notes.includes('template default'), false, 'kein Beispiel-Reset-Hinweis mehr');
  assert.match(String(dict['packages.assist.dangerousAck']!.en), /Read-only test queries/);
  assert.match(String(dict['packages.assist.dangerousAck']!.de), /Lesende Testabfragen/);
  assert.match(String(dict['packages.previewRun.outputHeading']!.en), /output/i);
  assert.match(String(dict['packages.previewRun.outputHeading']!.de), /Antwort|Ausgabe/);
  assert.equal(dict['packages.previewRun.inputHeading']!.de, 'Testanfrage');
  assert.equal(dict['packages.previewRun.inputHeading']!.en, 'Test request');
  assert.equal(dict['packages.previewRun.toolsHeading']!.de, 'Verwendete Funktionen');
  assert.equal(dict['packages.previewRun.toolsHeading']!.en, 'Functions used');
  const rawDict = dict as Record<string, DictEntry | undefined>;
  assert.equal(rawDict['packages.connectionTest.functionLabel'], undefined, 'alter Verbindungstest-Key entfernt');
  assert.equal(rawDict['packages.testRun.heading'], undefined, 'alter Testlauf-Key entfernt');
  assert.equal(view.assistFields({ id: 'shell-command' })[2]!.label, 'Command');
  assert.deepEqual(view.assistFields({}).map((field) => field.key), ['title', 'description'], 'neutrale Felder ohne Vorlage');
  assert.equal(
    view.assistWishPlaceholder(undefined, 'open-meteo-wetter'),
    'e.g. What will the weather be like tomorrow in Berlin?',
  );
  assert.equal(view.assistWishPlaceholder(undefined, 'shell-command'), 'e.g. Show free disk space on /');
  assert.equal(view.assistWishPlaceholder(undefined, 'portainer'), 'e.g. Show the status of my containers');
  assert.equal(dict['packages.assist.wishPlaceholder.portainer']!.en, 'e.g. Show the status of my containers');
  assert.ok(dict['packages.assist.wishPlaceholder.portainer']!.de.trim().length > 0);
  assert.deepEqual(view.assistFields({ id: 'portainer' }).map((field) => field.key), ['title', 'triggers']);
  assert.deepEqual(view.assistFields({ id: 'portainer' }).map((field) => field.label), ['Title', 'Triggers']);
  assert.equal(view.capabilityTitlePlaceholder('open-meteo-wetter'), 'e.g. Weather Berlin');
  assert.equal(view.capabilityTitlePlaceholder('shell-command'), 'e.g. Check disk space');
  assert.equal(view.capabilityTitlePlaceholder('unbekannt'), 'e.g. Capability title');

  assert.match(view.templateHeadHtml({ manifest: {} }, { name: 'Tpl', version: '1.0.0' }), /Template: <strong>Tpl<\/strong>/);
  const risk = view.commandRiskHtml({ commands: [{ name: 'run', command: 'echo x' }] });
  assert.match(risk, /Shell command in the gateway container/);
  assert.match(risk, /Confirmation required|Shell-Befehl|Shell command/);
  const executed = view.previewRunResultHtml({
    ok: true,
    mode: 'llm',
    input: 'Status?',
    output: 'Alles ok',
    tools: [{ name: 'status_fn', ok: true, durationMs: 3 }],
    durationMs: 7,
  });
  assert.match(executed, /Capability output/);
  assert.match(executed, /Test request/);
  assert.match(executed, /Functions used/);
  assert.match(executed, /Duration: 7 ms/);
  assert.match(executed, /status_fn · succeeded · 3 ms/);
  assert.match(executed, /Alles ok/);
  assert.match(view.previewRunResultHtml({ ok: false, error: { code: 'rate_limited' } }), /Too many preview runs/);
  assert.match(view.previewRunErrorText('dangerous_ack_required'), /danger confirmation/i);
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
  assert.equal(view.assistFields({ id: 'shell-command' })[2]!.label, 'Befehl');
  assert.deepEqual(view.assistFields({}).map((field) => field.key), ['title', 'description']);
  assert.equal(view.assistWishPlaceholder(undefined, 'open-meteo-wetter'), 'z. B. Wie wird das Wetter morgen in Berlin?');
  assert.equal(view.assistWishPlaceholder(undefined, 'shell-command'), 'z. B. Zeige den freien Speicherplatz auf /');
  assert.equal(view.assistWishPlaceholder(undefined, 'portainer'), 'z. B. Zeige den Status meiner Container');
  assert.equal(dict['packages.assist.wishPlaceholder.portainer']!.de, 'z. B. Zeige den Status meiner Container');
  assert.ok(dict['packages.assist.wishPlaceholder.portainer']!.en.trim().length > 0);
  assert.deepEqual(view.assistFields({ id: 'portainer' }).map((field) => field.key), ['title', 'triggers']);
  assert.deepEqual(view.assistFields({ id: 'portainer' }).map((field) => field.label), ['Titel', 'Auslöser']);
  assert.equal(view.capabilityTitlePlaceholder('open-meteo-wetter'), 'z. B. Wetter Berlin');
  assert.equal(view.capabilityTitlePlaceholder('shell-command'), 'z. B. Speicherplatz prüfen');
  assert.equal(view.capabilityTitlePlaceholder('unbekannt'), 'z. B. Titel der Fähigkeit');
  assert.equal(view.assistSectionHtml({ assist: { status: 'passed' } }).includes('placeholder="z. B. Beschreibe, was die Fähigkeit tun soll"'), true);
  view.ruleControls({}, {});
  assert.match(view.fixedModeReason('portainer'), /Container-ID/);
  assert.match(view.MODE_DESCRIPTIONS.hybrid, /genau ein LLM-Aufruf ohne Werkzeuge/);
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


// ---- Paket-Sprache: Kachel-Chip, Banner, Umschalter, Dialog ----

type MiniListener = (event?: { target?: MiniElement }) => unknown;

function parseTags(html: string, parent: MiniElement): MiniElement[] {
  const out: MiniElement[] = [];
  const tagRe = /<([a-zA-Z][\w-]*)([^>]*)>/g;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = tagRe.exec(html))) {
    const tag = tagMatch[1] ?? 'div';
    const attrs: Record<string, string> = {};
    for (const attrMatch of (tagMatch[2] ?? '').matchAll(/([a-zA-Z_:][\w:.-]*)(?:="([^"]*)")?/g)) {
      const key = attrMatch[1] ?? '';
      if (key) attrs[key] = attrMatch[2] ?? '';
    }
    const child = new MiniElement(tag, attrs);
    child.parent = parent;
    out.push(child);
  }
  return out;
}

function matchesSelector(el: MiniElement, selector: string): boolean {
  if (selector.startsWith('#')) return el.id === selector.slice(1);
  const m = selector.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
  if (!m) return false;
  const key = m[1] ?? '';
  if (!(key in el.attrs)) return false;
  return m[2] === undefined || el.attrs[key] === m[2];
}

class MiniElement {
  tagName: string;
  attrs: Record<string, string>;
  dataset: Record<string, string> = {};
  id = '';
  value = '';
  checked = false;
  disabled = false;
  textContent = '';
  open = false;
  onclick: (() => unknown) | null = null;
  children: MiniElement[] = [];
  parent: MiniElement | null = null;
  private cssClasses = new Set<string>();
  private listeners = new Map<string, MiniListener[]>();
  private html = '';

  constructor(tag = 'div', attrs: Record<string, string> = {}) {
    this.tagName = tag.toLowerCase();
    this.attrs = { ...attrs };
    this.id = attrs.id ?? '';
    if (attrs.class) this.className = attrs.class;
    for (const [key, val] of Object.entries(attrs)) {
      if (key.startsWith('data-')) this.dataset[camel(key.slice(5))] = val;
    }
    if ('disabled' in attrs) this.disabled = true;
  }

  get className(): string {
    return [...this.cssClasses].join(' ');
  }

  set className(value: string) {
    this.cssClasses = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get classList() {
    return {
      add: (...names: string[]) => { for (const n of names) this.cssClasses.add(n); },
      remove: (...names: string[]) => { for (const n of names) this.cssClasses.delete(n); },
      contains: (name: string) => this.cssClasses.has(name),
      toggle: (name: string, force?: boolean) => {
        const on = force === undefined ? !this.cssClasses.has(name) : force;
        if (on) this.cssClasses.add(name);
        else this.cssClasses.delete(name);
        return on;
      },
    };
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(value: string) {
    this.html = value;
    this.children = parseTags(value, this);
  }

  addEventListener(type: string, fn: MiniListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }

  dispatch(type: string): unknown[] {
    const results: unknown[] = [];
    if (type === 'click' && typeof this.onclick === 'function') results.push(this.onclick());
    for (const fn of this.listeners.get(type) ?? []) results.push(fn({ target: this }));
    return results;
  }

  click(): unknown {
    return this.onclick ? this.onclick() : undefined;
  }

  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }

  showModal(): void {
    this.open = true;
  }

  close(): void {
    this.open = false;
  }

  querySelector(selector: string): MiniElement | null {
    for (const child of this.children) {
      if (matchesSelector(child, selector)) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }

  querySelectorAll(selector: string): MiniElement[] {
    const out: MiniElement[] = [];
    for (const child of this.children) {
      if (matchesSelector(child, selector)) out.push(child);
      out.push(...child.querySelectorAll(selector));
    }
    return out;
  }
}

function camel(name: string): string {
  return name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
}

interface MiniDom {
  status: MiniElement;
  notice: MiniElement;
  installedGrid: MiniElement;
  availableGrid: MiniElement;
  dialog: MiniElement;
  dialogTitle: MiniElement;
  dialogBody: MiniElement;
}

function installDom(): MiniDom {
  const status = new MiniElement('div', { id: 'pkg-registry-status', class: 'field-help' });
  const notice = new MiniElement('div', { id: 'pkg-language-notice', class: 'field-help pkg-language-notice hidden' });
  const installedGrid = new MiniElement('div', { id: 'pkg-installed', class: 'pkg-grid' });
  const availableGrid = new MiniElement('div', { id: 'pkg-available', class: 'pkg-grid' });
  const updateFilter = new MiniElement('button', { id: 'pkg-only-updates' });
  const dialog = new MiniElement('dialog', { id: 'pkg-dialog' });
  const dialogTitle = new MiniElement('h3', { id: 'pkg-dialog-title' });
  const dialogBody = new MiniElement('div', { id: 'pkg-dialog-body' });
  const dialogClose = new MiniElement('button', { id: 'pkg-dialog-close' });
  const byId = new Map<string, MiniElement>([
    ['pkg-registry-status', status],
    ['pkg-language-notice', notice],
    ['pkg-installed', installedGrid],
    ['pkg-available', availableGrid],
    ['pkg-only-updates', updateFilter],
    ['pkg-dialog', dialog],
    ['pkg-dialog-title', dialogTitle],
    ['pkg-dialog-body', dialogBody],
    ['pkg-dialog-close', dialogClose],
  ]);
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      getElementById: (id: string) => byId.get(id) ?? null,
      body: { dataset: { token: '' } },
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
  });
  return { status, notice, installedGrid, availableGrid, dialog, dialogTitle, dialogBody };
}

interface FetchCall {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

interface FetchReply {
  status?: number;
  json: unknown;
}

let fetchCalls: FetchCall[] = [];
let fetchHandler: (call: FetchCall) => FetchReply | Promise<FetchReply> = () => ({ json: {} });

function pathOf(url: string): string {
  const idx = url.indexOf('/api');
  return idx >= 0 ? url.slice(idx + 4) : url;
}

function installFetch(): void {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (input: string | URL, init?: RequestInit) => {
      const method = String(init?.method ?? 'GET').toUpperCase();
      const raw = typeof init?.body === 'string' ? init.body : null;
      const call: FetchCall = {
        method,
        path: pathOf(String(input)),
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
      };
      fetchCalls.push(call);
      const reply = await fetchHandler(call);
      const status = reply.status ?? 200;
      return {
        ok: status < 400,
        status,
        json: async () => reply.json,
        text: async () => JSON.stringify(reply.json),
      } as Response;
    },
  });
}

async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

interface PackageFixture {
  id: string;
  name?: string;
  version?: string;
  kind?: string;
  language?: string | null;
  summary?: string;
  items?: unknown[];
}

function installFixture(id: string, language: string | null): PackageFixture {
  return { id, name: id, version: '1.0.0', kind: 'driver', summary: id, language, items: [] };
}

function registryFixture(id: string): Record<string, unknown> {
  return { id, name: id, version: '1.0.0', kind: 'driver' };
}

async function loadFixture(
  uiLanguage: 'de' | 'en',
  data: {
    installed?: PackageFixture[];
    registry?: Record<string, unknown>[] | null;
    language?: string | null;
    registryError?: string | null;
  },
): Promise<MiniDom> {
  setUiLanguage(uiLanguage);
  const dom = installDom();
  installFetch();
  fetchCalls = [];
  const payload = {
    installed: data.installed ?? [],
    registry: data.registry ?? [],
    language: data.language ?? 'de',
    registryError: data.registryError ?? null,
  };
  fetchHandler = (call) => {
    if (call.method === 'GET' && call.path === '/packages') return { json: payload };
    return { status: 404, json: { error: `unexpected: ${call.method} ${call.path}` } };
  };
  await pkgUi.loadMaintenance();
  fetchCalls = [];
  return dom;
}

test('Sprache: Dict-Keys inkl. Singular/Plural sind DE/EN vorhanden', () => {
  const expected: Record<string, { de: string; en: string }> = {
    'packages.tile.languageMismatch': {
      de: 'Installiert: {installed} · Registry: {registry}',
      en: 'Installed: {installed} · Registry: {registry}',
    },
    'packages.languageNotice.channelDiff': {
      de: 'Registry-Sprache ({registry}) weicht von der Oberflächen-Sprache ({ui}) ab. Neue Pakete kommen aus dem Kanal {registry}.',
      en: 'Registry language ({registry}) differs from the UI language ({ui}). New packages come from the {registry} channel.',
    },
    'packages.languageNotice.installedMismatch.one': {
      de: '{count} installiertes Paket hat eine andere Sprache als der Registry-Kanal ({registry}). Im Paketdialog neu installieren, um die Sprache zu wechseln.',
      en: '{count} installed package has a different language than the registry channel ({registry}). Reinstall it from the package dialog to switch.',
    },
    'packages.languageNotice.installedMismatch.other': {
      de: '{count} installierte Pakete haben eine andere Sprache als der Registry-Kanal ({registry}). Im Paketdialog neu installieren, um die Sprache zu wechseln.',
      en: '{count} installed packages have a different language than the registry channel ({registry}). Reinstall them from the package dialog to switch.',
    },
    'packages.languageNotice.switchToUi': {
      de: 'Registry auf {ui} umstellen',
      en: 'Switch registry to {ui}',
    },
    'packages.languageNotice.switched': {
      de: 'Registry-Sprache auf {language} umgestellt. Installierte Pakete sind unverändert.',
      en: 'Registry language switched to {language}. Installed packages are unchanged.',
    },
    'packages.languageNotice.switchFailed': {
      de: 'Registry-Sprache konnte nicht umgestellt werden: {error}',
      en: 'Could not switch registry language: {error}',
    },
    'packages.dialog.languageMismatchLine': {
      de: 'Installierte Sprache: {installed} · Registry-Sprache: {registry}',
      en: 'Installed language: {installed} · Registry language: {registry}',
    },
    'packages.dialog.reinstallLanguage': {
      de: 'Auf {language} neu installieren',
      en: 'Reinstall in {language}',
    },
  };
  for (const [key, pair] of Object.entries(expected)) {
    assert.ok(hasKey(key), `${key} fehlt`);
    assert.equal(dict[key]?.de, pair.de, `${key}: de`);
    assert.equal(dict[key]?.en, pair.en, `${key}: en`);
  }
});

test('Sprache: Kachel-Chip DE/EN, kein zweiter Button, kein Chip ohne Mismatch', () => {
  const tile = {
    id: 'demo',
    name: 'Demo',
    version: '1.0.0',
    registryVersion: '1.0.0',
    kind: 'driver',
    kindLabel: 'Treiber',
    category: null,
    logo: null,
    initial: 'D',
    source: 'registry',
    installed: true,
    installedAt: null,
    items: [],
    enabled: true,
    state: 'current',
    stateLabel: 'aktuell',
    summary: 'Kurz',
    updateAvailable: false,
    updateTo: null,
    updateLabel: '',
    blockedReason: null,
    reason: null,
    registryName: null,
    installedLanguage: 'de',
    registryLanguage: 'en',
    languageMismatch: true,
  };
  setUiLanguage('de');
  const deHtml = pkgUi.tileHtml(tile);
  assert.match(deHtml, /<span class="chip language-mismatch">Installiert: DE · Registry: EN<\/span>/);
  assert.equal((deHtml.match(/<button\b/g) ?? []).length, 1, 'Kachel bleibt ein einziger Button');
  assert.match(deHtml, /aria-label="[^"]*Installiert: DE · Registry: EN/);
  assert.match(deHtml, /data-pkg-open="demo"/);
  setUiLanguage('en');
  const enHtml = pkgUi.tileHtml(tile);
  assert.match(enHtml, /<span class="chip language-mismatch">Installed: DE · Registry: EN<\/span>/);
  assert.match(enHtml, /aria-label="[^"]*Installed: DE · Registry: EN/);

  const escaped = pkgUi.tileHtml({
    ...tile,
    installedLanguage: '<b>de</b>',
    registryLanguage: '<i>en</i>',
  });
  assert.equal(escaped.includes('<b>de</b>'), false, 'Chip-Text wird escaped');
  assert.equal(escaped.includes('<i>en</i>'), false, 'Chip-Text wird escaped');

  const noMismatch = pkgUi.tileHtml({ ...tile, languageMismatch: false });
  assert.equal(noMismatch.includes('language-mismatch'), false);
  assert.equal(noMismatch.includes('Registry: EN'), false);
});

test('Sprache: Banner hidden bei UI=Registry und mismatchCount=0', async () => {
  const dom = await loadFixture('de', {
    installed: [installFixture('a', 'de')],
    registry: [registryFixture('a')],
    language: 'de',
  });
  assert.equal(dom.notice.innerHTML, '');
  assert.equal(dom.notice.className.includes('hidden'), true);
  assert.equal(dom.notice.classList.contains('hidden'), true);
  assert.equal(dom.status.textContent, '');
});

test('Sprache: Banner UI!=Registry zeigt Kanal-Hinweis und Switch-Button (EN)', async () => {
  const dom = await loadFixture('en', { language: 'de' });
  assert.equal(dom.notice.classList.contains('hidden'), false);
  assert.equal(dom.notice.className.includes('hidden'), false);
  assert.match(dom.notice.innerHTML, /Registry language \(DE\) differs from the UI language \(EN\)\. New packages come from the DE channel\./);
  assert.match(dom.notice.innerHTML, /<button id="pkg-language-switch" class="btn small" type="button">Switch registry to EN<\/button>/);
  assert.equal(dom.notice.innerHTML.includes('installed package'), false, 'keine Mismatch-Zeile ohne Mismatch');
  assert.equal(dom.status.textContent, '', 'Registry-Status bleibt reserviert');
});

test('Sprache: Banner Singular/Plural ohne Switch-Button (DE)', async () => {
  const singular = await loadFixture('de', {
    installed: [installFixture('a', 'en')],
    registry: [registryFixture('a')],
    language: 'de',
  });
  assert.match(singular.notice.innerHTML, /1 installiertes Paket hat eine andere Sprache als der Registry-Kanal \(DE\)\. Im Paketdialog neu installieren, um die Sprache zu wechseln\./);
  assert.equal(singular.notice.innerHTML.includes('pkg-language-switch'), false);
  assert.equal(singular.notice.querySelector('#pkg-language-switch'), null);

  const plural = await loadFixture('de', {
    installed: [installFixture('a', 'en'), installFixture('b', 'en')],
    registry: [registryFixture('a'), registryFixture('b')],
    language: 'de',
  });
  assert.match(plural.notice.innerHTML, /2 installierte Pakete haben eine andere Sprache als der Registry-Kanal \(DE\)\. Im Paketdialog neu installieren, um die Sprache zu wechseln\./);
  assert.equal(plural.notice.innerHTML.includes('pkg-language-switch'), false);
});

test('Sprache: Banner RegistryError mit UI!=Registry zeigt Kanal-Hinweis/Button, Status getrennt', async () => {
  const dom = await loadFixture('en', {
    installed: [installFixture('a', 'en')],
    registry: [registryFixture('a')],
    registryError: 'offline',
    language: 'de',
  });
  assert.match(dom.notice.innerHTML, /Registry language \(DE\) differs from the UI language \(EN\)/);
  assert.match(dom.notice.innerHTML, /Switch registry to EN/);
  assert.equal(dom.notice.innerHTML.includes('installed package'), false, 'kein Mismatch bei Registry-Fehler');
  assert.match(dom.status.textContent, /offline/);
  assert.equal(dom.status.textContent.includes('differs'), false);
});

test('Sprache: Switch-Button sendet PUT /settings, Bootstrap-Refresh, GET /packages und Status', async () => {
  const dom = await loadFixture('en', { language: 'de' });
  const btn = dom.notice.querySelector('#pkg-language-switch');
  assert.ok(btn, 'Switch-Button sichtbar');

  const order: string[] = [];
  let switched = false;
  pkgUi.setBootstrapRefreshHandler(async () => { order.push('bootstrap'); });
  fetchHandler = (call) => {
    if (call.method === 'PUT' && call.path === '/settings') {
      order.push('put');
      switched = true;
      return { json: { settings: {} } };
    }
    if (call.method === 'GET' && call.path === '/packages') {
      order.push('packages');
      return {
        json: {
          installed: [],
          registry: [],
          registryError: null,
          language: switched ? 'en' : 'de',
        },
      };
    }
    return { status: 404, json: { error: `unexpected: ${call.method} ${call.path}` } };
  };
  fetchCalls = [];
  await btn.click();
  assert.deepEqual(fetchCalls[0], {
    method: 'PUT',
    path: '/settings',
    body: { settings: { registry_language: 'en' } },
  });
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[1]?.method, 'GET');
  assert.equal(fetchCalls[1]?.path, '/packages');
  assert.deepEqual(order, ['put', 'bootstrap', 'packages']);
  assert.equal(dom.status.textContent, 'Registry language switched to EN. Installed packages are unchanged.');
  assert.equal(dom.notice.classList.contains('hidden'), true, 'Banner nach Umstellung versteckt');
  assert.equal(dom.notice.innerHTML, '');
  pkgUi.setBootstrapRefreshHandler(async () => {});
});

test('Sprache: Doppelklick sendet nur ein PUT /settings', async () => {
  const dom = await loadFixture('en', { language: 'de' });
  const btn = dom.notice.querySelector('#pkg-language-switch');
  assert.ok(btn, 'Switch-Button sichtbar');
  let resolvePut!: (reply: FetchReply) => void;
  const pending = new Promise<FetchReply>((resolve) => { resolvePut = resolve; });
  let putCount = 0;
  fetchHandler = (call) => {
    if (call.method === 'PUT' && call.path === '/settings') {
      putCount++;
      return pending;
    }
    if (call.method === 'GET' && call.path === '/packages') {
      return { json: { installed: [], registry: [], language: 'de', registryError: null } };
    }
    return { status: 404, json: { error: `unexpected: ${call.method} ${call.path}` } };
  };
  fetchCalls = [];
  const first = btn.click() as Promise<void>;
  await settle();
  const second = btn.click();
  await settle();
  assert.equal(putCount, 1, 'zweiter Klick startet kein zweites PUT');
  resolvePut({ json: { settings: {} } });
  await first;
  await second;
  await settle();
  assert.equal(putCount, 1);
  assert.equal(fetchCalls.filter((c) => c.method === 'PUT').length, 1);
});

test('Sprache: Fehlerpfad setzt Statuszeile, kein Reload, kein unhandled rejection', async () => {
  const dom = await loadFixture('en', { language: 'de' });
  const btn = dom.notice.querySelector('#pkg-language-switch');
  assert.ok(btn, 'Switch-Button sichtbar');
  pkgUi.setBootstrapRefreshHandler(async () => {});
  fetchHandler = (call) => {
    if (call.method === 'PUT' && call.path === '/settings') {
      return { status: 500, json: { error: 'kaputt' } };
    }
    return { status: 404, json: { error: `unexpected: ${call.method} ${call.path}` } };
  };
  fetchCalls = [];
  await btn.click();
  assert.equal(fetchCalls.length, 1, 'kein GET /packages nach Fehler');
  assert.equal(fetchCalls[0]?.method, 'PUT');
  assert.match(dom.status.textContent, /^Could not switch registry language: 500/);
  assert.equal(dom.notice.classList.contains('hidden'), false, 'Banner bleibt sichtbar');
  const fresh = dom.notice.querySelector('#pkg-language-switch');
  assert.ok(fresh, 'Button nach Fehler wieder da');
  assert.equal(fresh.disabled, false);
});

async function openDialogFor(uiLanguage: 'de' | 'en', installedLang: string | null, registryLang: string | null) {
  const dom = await loadFixture(uiLanguage, {
    installed: [installFixture('demo', installedLang)],
    registry: [registryFixture('demo')],
    language: registryLang,
  });
  fetchHandler = (call) => {
    if (call.method === 'GET' && call.path === '/packages') {
      return {
        json: {
          installed: [installFixture('demo', installedLang)],
          registry: [registryFixture('demo')],
          language: registryLang,
          registryError: null,
        },
      };
    }
    if (call.method === 'GET' && call.path === '/packages/demo/config') {
      return {
        json: {
          id: 'demo', title: 'Demo', version: '1.0.0', source: 'registry',
          params: [], values: {}, dangerous: false, dangerousItems: [],
        },
      };
    }
    if (call.method === 'GET' && call.path === '/packages/manifest/demo') {
      return {
        json: {
          manifest: { id: 'demo', version: '1.0.0', kind: 'driver', name: 'Demo', params: [] },
          dangerous: false,
          dangerousItems: [],
          infoItems: [],
        },
      };
    }
    return { status: 404, json: { error: `unexpected: ${call.method} ${call.path}` } };
  };
  const tileBtn = dom.installedGrid.querySelectorAll('[data-pkg-open]')[0];
  assert.ok(tileBtn, 'Kachel gerendert');
  tileBtn.dispatch('click');
  await settle();
  await settle();
  await settle();
  return dom;
}

test('Sprache: Dialog mit Mismatch zeigt Meta-Zeile und Sprach-Reinstall-Label DE/EN', async () => {
  const de = await openDialogFor('de', 'de', 'en');
  assert.match(de.dialogBody.innerHTML, /<p class="field-help pkg-language-mismatch-line">Installierte Sprache: DE · Registry-Sprache: EN<\/p>/);
  assert.match(de.dialogBody.innerHTML, /<button id="pkg-dialog-reinstall" class="btn" type="button">Auf EN neu installieren<\/button>/);
  assert.ok(de.dialogBody.querySelector('#pkg-dialog-reinstall'), 'Reinstall-Button vorhanden');

  const en = await openDialogFor('en', 'de', 'en');
  assert.match(en.dialogBody.innerHTML, /<p class="field-help pkg-language-mismatch-line">Installed language: DE · Registry language: EN<\/p>/);
  assert.match(en.dialogBody.innerHTML, /<button id="pkg-dialog-reinstall" class="btn" type="button">Reinstall in EN<\/button>/);
});

test('Sprache: Dialog ohne Mismatch nutzt Standardlabel und keine Meta-Zeile', async () => {
  const en = await openDialogFor('en', 'en', 'en');
  assert.equal(en.dialogBody.innerHTML.includes('pkg-language-mismatch-line'), false);
  assert.equal(en.dialogBody.innerHTML.includes('Reinstall in'), false);
  assert.match(en.dialogBody.innerHTML, /<button id="pkg-dialog-reinstall" class="btn" type="button">Reinstall<\/button>/);

  const legacy = await openDialogFor('de', null, 'en');
  assert.equal(legacy.dialogBody.innerHTML.includes('pkg-language-mismatch-line'), false);
  assert.match(legacy.dialogBody.innerHTML, /<button id="pkg-dialog-reinstall" class="btn" type="button">Neu installieren<\/button>/);
});

test('Vorlagen-Konfigdialog: Capability-Parameter zeigen Hinweis statt templateHelp/templateNoValues', async () => {
  const portainer = { id: 'portainer', name: 'Portainer', version: '1.5.0', kind: 'template', summary: 'Container', language: 'de', items: [] };
  const params = [
    { key: 'base_url', label: 'Portainer-URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'Portainer API-Key', type: 'password', secret: true, scope: 'capability', required: true },
    { key: 'endpoint_id', label: 'Endpoint-ID', scope: 'capability', required: true, default: '1' },
    { key: 'triggers', label: 'Auslöser', scope: 'capability', required: true },
  ];
  const dom = await loadFixture('de', {
    installed: [portainer],
    registry: [{ id: 'portainer', name: 'Portainer', version: '1.5.0', kind: 'template' }],
    language: 'de',
  });
  fetchHandler = (call) => {
    if (call.method === 'GET' && call.path === '/packages') {
      return {
        json: {
          installed: [portainer],
          registry: [{ id: 'portainer', name: 'Portainer', version: '1.5.0', kind: 'template' }],
          language: 'de',
          registryError: null,
        },
      };
    }
    if (call.method === 'GET' && call.path === '/packages/portainer/config') {
      return {
        json: {
          id: 'portainer', title: 'Portainer', version: '1.5.0', source: 'registry',
          kind: 'template', params, values: {}, rules: {}, dangerous: false, dangerousItems: [],
        },
      };
    }
    if (call.method === 'GET' && call.path === '/packages/manifest/portainer') {
      return {
        json: {
          manifest: { id: 'portainer', name: 'Portainer', version: '1.5.0', kind: 'template', params },
          dangerous: false,
          dangerousItems: [],
          infoItems: [],
        },
      };
    }
    return { status: 404, json: { error: `unexpected: ${call.method} ${call.path}` } };
  };
  const tileBtn = dom.installedGrid.querySelectorAll('[data-pkg-open]')[0];
  assert.ok(tileBtn, 'Kachel gerendert');
  tileBtn.dispatch('click');
  await settle();
  await settle();
  await settle();
  assert.match(
    dom.dialogBody.innerHTML,
    /<p class="field-help pkg-template-capability-params">Verbindungsdaten und weitere Angaben \(URL, API-Key, …\) werden pro Fähigkeit beim Anlegen auf der Seite „Fähigkeiten“ erfasst\.<\/p>/,
  );
  assert.equal(dom.dialogBody.innerHTML.includes('Neue Fähigkeiten übernehmen diese Werte'), false, 'irrefuehrender templateHelp fehlt');
  assert.equal(dom.dialogBody.innerHTML.includes('Diese Vorlage hat keine einstellbaren Werte'), false, 'kein templateNoValues');
  assert.equal(dom.dialogBody.innerHTML.includes('data-param="base_url"'), false, 'Verbindungsparameter nicht im Vorlagen-Dialog');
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
