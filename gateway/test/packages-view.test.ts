// Verhaltenstests fuer das reine Zustandsmodul der Paket-Kachelansicht
// (web/js/packages-view.js): Entscheidungstabelle der Zustaende, Filter,
// Logo-Fallback und die Update-Vorschau-Helfer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RuleMode } from '../web/js/packages-view.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGES_MESSAGES } from '../web/js/i18n-dict-packages.js';
import { setUiLanguage } from '../web/js/i18n.js';
import {
  ASSIST_DISABLED_HINT,
  ASSIST_PRIVACY_HINT,
  ASSIST_UNVERIFIED_LABEL,
  CONFIG_DANGER_ACK_LABEL,
  HYBRID_SENDER_HINT,
  MODE_FIXED_HINT,
  MODES_HELP,
  MULTILINE_PARAM_MAX_LENGTH,
  RULE_DEFS,
  assistApplyValues,
  assistBlocked,
  assistCardNotesHtml,
  assistFields,
  assistOverwrittenFields,
  assistOverwrittenFunctions,
  assistSectionHtml,
  assistSuggestedFunctions,
  assistSuggestionHtml,
  assistSuggestFunctions,
  assistSupported,
  assistWishPlaceholder,
  buildAssistRequest,
  buildCapabilityCreateBody,
  buildCapabilityPatchBody,
  buildInstallBody,
  capabilityAckSignature,
  capabilityTitlePlaceholder,
  capabilityEffectLines,
  capabilityPreviewModel,
  capabilityQuestionsHtml,
  clampRulesToTemplate,
  commandRiskHtml,
  configDangerHtml,
  configHasRuleActions,
  configSaveControl,
  connectionTestErrorText,
  connectionTestResultHtml,
  connectionTestSectionHtml,
  confirmSimilarSatisfied,
  dangerAckRequired,
  dangerAckSatisfied,
  dependentLines,
  deriveCapabilityTiles,
  derivePackageState,
  derivePackageTiles,
  describeNameMatch,
  diffPreview,
  defaultConflictDecisions,
  emptyFormState,
  exampleFormState,
  filterCapabilities,
  filterPackageTiles,
  followUpLabel,
  guideHtml,
  initialFor,
  installPreview,
  isCapabilityOnlyParam,
  isDangerAckRejection,
  isLogoDataUri,
  isLongTextParam,
  isMultilineParam,
  LEGACY_CAPABILITY_HINT,
  localDeviationCount,
  manifestHasRuleActions,
  newDangerItems,
  normalizeFollowUpKeywords,
  normalizeRuleInput,
  packageGuideHtml,
  packageKindOf,
  packageKindLabel,
  paramForm,
  parseFollowUpKeywords,
  previewCreateLines,
  restartHint,
  ruleControls,
  ruleSummary,
  singleLineValue,
  templateDescriptionHtml,
  templateHeadHtml,
  rulesSelectionError,
  similarHints,
  TEMPLATE_DIALOG_HINT,
  TEMPLATE_SHELL_HINT,
  templateDangerHtml,
  templateParamList,
  testRunButtonLabel,
  testRunResultHtml,
  testRunSectionHtml,
  tileStatusText,
  updateNotice,
  updatePreview,
} from '../web/js/packages-view.js';

const LOGO_SVG = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=';
const LOGO_PNG = 'data:image/png;base64,iVBORw0KGgo=';

const INSTALLED = { id: 'demo', version: '1.0.0', name: 'Demo Paket', summary: 'Kurzbeschreibung', category: 'function' };
const ENTRY = { id: 'demo', version: '1.0.0', name: 'Demo Paket', summary: 'Kurzbeschreibung', category: 'function' };

test('Zustand: Registry neuer -> update (mit Von/Nach-Version)', () => {
  const res = derivePackageState(INSTALLED, { ...ENTRY, version: '1.1.0' }, { gatewayVersion: '0.6.4' });
  assert.equal(res.state, 'update');
  assert.deepEqual(res.update, { from: '1.0.0', to: '1.1.0' });
});

test('Zustand: Registry neuer, aber Gateway zu alt -> blocked mit Grund', () => {
  const res = derivePackageState(
    INSTALLED,
    { ...ENTRY, version: '1.1.0', minGatewayVersion: '0.7.0' },
    { gatewayVersion: '0.6.4' },
  );
  assert.equal(res.state, 'blocked');
  assert.match(String(res.reason), /Gateway >= 0\.7\.0/);
  assert.match(String(res.reason), /0\.6\.4/);
});

test('Zustand: Registry neuer und Gateway ausreichend -> update (nicht blocked)', () => {
  const res = derivePackageState(
    INSTALLED,
    { ...ENTRY, version: '1.1.0', minGatewayVersion: '0.6.0' },
    { gatewayVersion: '0.6.4' },
  );
  assert.equal(res.state, 'update');
});

test('Zustand: gleiche Version -> current', () => {
  assert.equal(derivePackageState(INSTALLED, ENTRY, { gatewayVersion: '0.6.4' }).state, 'current');
});

test('Zustand: Registry aelter -> current, kein Downgrade', () => {
  const res = derivePackageState(INSTALLED, { ...ENTRY, version: '0.9.0' }, { gatewayVersion: '0.6.4' });
  assert.equal(res.state, 'current');
  assert.equal(res.update, undefined);
});

test('Zustand: kein Registry-Eintrag -> local (Import/Seed)', () => {
  const res = derivePackageState(INSTALLED, undefined, { gatewayVersion: '0.6.4' });
  assert.equal(res.state, 'local');
});

test('Zustand: Registry nicht erreichbar -> unknown (nie aktuell)', () => {
  const viaError = derivePackageState(INSTALLED, ENTRY, { registryError: 'HTTP 500', gatewayVersion: '0.6.4' });
  assert.equal(viaError.state, 'unknown');
  assert.match(String(viaError.reason), /nicht erreichbar/);
  const viaNull = derivePackageState(INSTALLED, ENTRY, { registry: null, gatewayVersion: '0.6.4' });
  assert.equal(viaNull.state, 'unknown');
});

test('Kacheln: installierte und verfuegbare Pakete getrennt, Update-Badge', () => {
  const view = derivePackageTiles({
    installed: [{ ...INSTALLED, version: '1.0.0', logo: LOGO_PNG, source: 'registry' }],
    registry: [
      { ...ENTRY, version: '1.1.0', logo: LOGO_SVG },
      { id: 'neu', version: '2.0.0', name: 'Neues Paket', summary: 'Noch nicht installiert' },
    ],
    registryError: null,
    gatewayVersion: '0.6.4',
  });
  assert.equal(view.installed.length, 1);
  assert.equal(view.available.length, 1);
  assert.equal(view.updateCount, 1);
  const inst = view.installed[0]!;
  assert.equal(inst.state, 'update');
  assert.equal(inst.stateLabel, 'Update verfügbar');
  assert.equal(inst.updateAvailable, true);
  assert.equal(inst.updateTo, '1.1.0');
  assert.equal(inst.updateLabel, 'Update verfügbar: v1.0.0 → v1.1.0');
  assert.equal(inst.logo, LOGO_PNG, 'eigenes Manifest-Logo gewinnt');
  assert.equal(inst.initial, 'D');
  const avail = view.available[0]!;
  assert.equal(avail.id, 'neu');
  assert.equal(avail.state, 'available');
  assert.equal(avail.installed, false);
  assert.equal(avail.version, '2.0.0');
  assert.equal(avail.logo, null);
  assert.equal(avail.initial, 'N');
});

test('Kacheln: Registry-Logo als Fallback, ungueltiges Logo wird verworfen', () => {
  const view = derivePackageTiles({
    installed: [{ ...INSTALLED, logo: 'https://example.org/logo.svg' }],
    registry: [{ ...ENTRY, version: '1.0.0', logo: LOGO_SVG }],
    gatewayVersion: '0.6.4',
  });
  assert.equal(view.installed[0]!.logo, LOGO_SVG);
  const invalid = derivePackageTiles({
    installed: [INSTALLED],
    registry: [{ ...ENTRY, version: '1.0.0', logo: 'data:image/gif;base64,R0lGODlh' }],
    gatewayVersion: '0.6.4',
  });
  assert.equal(invalid.installed[0]!.logo, null);
});

test('Kacheln: Registry nicht erreichbar -> unknown, keine verfuegbaren Kacheln', () => {
  const view = derivePackageTiles({
    installed: [INSTALLED],
    registry: [ENTRY],
    registryError: 'offline',
    gatewayVersion: '0.6.4',
  });
  assert.equal(view.installed[0]!.state, 'unknown');
  assert.equal(view.installed[0]!.updateAvailable, false);
  assert.equal(view.available.length, 0);
  assert.equal(view.registryError, 'offline');
});

test('Kacheln: verfuegbares Paket mit zu hoher minGatewayVersion ist blocked', () => {
  const view = derivePackageTiles({
    installed: [],
    registry: [{ id: 'future', version: '1.0.0', name: 'Future', minGatewayVersion: '9.0.0' }],
    gatewayVersion: '0.6.4',
  });
  assert.equal(view.available[0]!.state, 'blocked');
  assert.match(String(view.available[0]!.blockedReason), /Gateway >= 9\.0\.0/);
});

test('Filter: Textsuche ueber Name, Summary, Id und optional nur Updates', () => {
  const view = derivePackageTiles({
    installed: [
      { ...INSTALLED, id: 'alpha', name: 'Alpha', version: '1.0.0' },
      { ...INSTALLED, id: 'beta', name: 'Beta', summary: 'Wetter', version: '2.0.0' },
    ],
    registry: [
      { id: 'alpha', version: '1.1.0', name: 'Alpha', summary: 'Kurzbeschreibung' },
      { id: 'beta', version: '2.0.0', name: 'Beta', summary: 'Wetter' },
    ],
    gatewayVersion: '0.6.4',
  });
  const all = [...view.installed, ...view.available];
  assert.equal(filterPackageTiles(all).length, 2);
  assert.deepEqual(filterPackageTiles(all, { query: 'WETTER' }).map((t) => t.id), ['beta']);
  assert.deepEqual(filterPackageTiles(all, { query: 'alpha' }).map((t) => t.id), ['alpha']);
  assert.deepEqual(filterPackageTiles(all, { onlyUpdates: true }).map((t) => t.id), ['alpha']);
  assert.deepEqual(filterPackageTiles(all, { query: 'wetter', onlyUpdates: true }).map((t) => t.id), []);
  assert.deepEqual(filterPackageTiles(undefined), []);
});

test('Kachel-Statustext: unknown nennt Update-Status unbekannt, nie aktuell', () => {
  const view = derivePackageTiles({
    installed: [{ ...INSTALLED, version: '1.0.0' }],
    registry: [ENTRY],
    registryError: 'offline',
    gatewayVersion: '0.6.4',
  });
  const tile = view.installed[0]!;
  assert.equal(tile.state, 'unknown');
  assert.equal(tileStatusText(tile), 'Update-Status unbekannt');
  assert.equal(tileStatusText(null), '');
});

test('Kachel-Statustext: blocked nennt Grund, update/current/available den Zustand', () => {
  const blocked = derivePackageTiles({
    installed: [{ ...INSTALLED, version: '1.0.0' }],
    registry: [{ ...ENTRY, version: '1.1.0', minGatewayVersion: '9.0.0' }],
    gatewayVersion: '0.6.4',
  }).installed[0]!;
  assert.match(tileStatusText(blocked), /^Gesperrt: .*Gateway >= 9\.0\.0/);
  const update = derivePackageTiles({
    installed: [{ ...INSTALLED, version: '1.0.0' }],
    registry: [{ ...ENTRY, version: '1.1.0' }],
    gatewayVersion: '0.6.4',
  }).installed[0]!;
  assert.equal(tileStatusText(update), 'Update verfügbar');
  const current = derivePackageTiles({
    installed: [{ ...INSTALLED, version: '1.0.0' }],
    registry: [ENTRY],
    gatewayVersion: '0.6.4',
  }).installed[0]!;
  assert.equal(tileStatusText(current), 'aktuell');
  const available = derivePackageTiles({
    installed: [],
    registry: [ENTRY],
    gatewayVersion: '0.6.4',
  }).available[0]!;
  assert.equal(tileStatusText(available), 'verfügbar');
});

test('Initial-Fallback und Logo-Regel', () => {
  assert.equal(initialFor('Home Assistant'), 'H');
  assert.equal(initialFor('  ', 'demo'), 'D');
  assert.equal(initialFor('', ''), '?');
  assert.equal(initialFor(undefined), '?');
  assert.equal(isLogoDataUri(LOGO_SVG), true);
  assert.equal(isLogoDataUri(LOGO_PNG), true);
  assert.equal(isLogoDataUri('https://example.org/x.png'), false);
  assert.equal(isLogoDataUri(`data:image/png;base64,${'A'.repeat(16384)}`), false);
});

test('Konfliktentscheidungen: Standard keep, explizit take gewinnt', () => {
  assert.deepEqual(defaultConflictDecisions(['function:a', 'server:b']), {
    'function:a': 'keep',
    'server:b': 'keep',
  });
  assert.deepEqual(defaultConflictDecisions(['function:a', 'server:b'], { 'function:a': 'take' }), {
    'function:a': 'take',
    'server:b': 'keep',
  });
  assert.deepEqual(defaultConflictDecisions(['x:y'], { 'x:y': 'irgendwas' }), { 'x:y': 'keep' });
});

test('Neustart-Hinweis nennt npm-Server und ist ohne Pflicht leer', () => {
  assert.equal(restartHint(false, ['x']), '');
  const generic = restartHint(true, []);
  assert.match(generic, /Container-Neustart erforderlich/);
  const named = restartHint(true, ['mcp-foo', 'mcp-bar']);
  assert.match(named, /mcp-foo, mcp-bar/);
  assert.match(named, /compose\.sh restart/);
});

test('Diff-Vorschau: Status-Zeilen, Zusammenfassung und Konflikte', () => {
  const preview = diffPreview({
    diffs: [
      { key: 'server:srv', kind: 'server', name: 'Srv', status: 'new', fields: [] },
      { key: 'function:fn', kind: 'function', name: 'fn', status: 'changed', fields: [] },
      { key: 'action:act', kind: 'action', name: 'act', status: 'removed', fields: [] },
      { key: 'function:rest', kind: 'function', name: 'rest', status: 'restored', fields: [] },
      { key: 'function:conf', kind: 'function', name: 'conf', status: 'conflict', fields: [] },
      { key: 'server:localshared', kind: 'server', name: 'shared', status: 'keptLocal', fields: [] },
      { key: 'server:shared', kind: 'server', name: 'shared2', status: 'keptShared', fields: [] },
      { key: 'function:same', kind: 'function', name: 'same', status: 'unchanged', fields: [] },
    ],
    restartRequired: true,
    npmServers: ['mcp-x'],
  });
  assert.deepEqual(preview.counts, {
    added: 1, changed: 1, removed: 1, restored: 1, keptLocal: 1, keptShared: 1,
    kept: 0, conflicts: 1, unchanged: 1,
  });
  assert.ok(preview.lines.includes('Neu: Server Srv'));
  assert.ok(preview.lines.includes('Geändert: Funktion fn'));
  assert.ok(preview.lines.includes('Entfernt: Vorgang act'));
  assert.ok(preview.lines.includes('Wiederhergestellt: Funktion rest'));
  assert.ok(preview.lines.some((l) => /Konflikt \(lokal\): Funktion conf/.test(l)));
  assert.ok(preview.lines.some((l) => /Lokal behalten: Server shared$/.test(l)));
  assert.ok(preview.lines.some((l) => /Von anderen Paketen genutzt, behalten: Server shared2/.test(l)));
  assert.equal(preview.conflicts[0]!.key, 'function:conf');
  assert.equal(preview.conflicts[0]!.decision, 'keep');
  assert.deepEqual(preview.decisions, { 'function:conf': 'keep' });
  assert.equal(preview.restartRequired, true);
  assert.match(preview.restartHint, /mcp-x/);
  assert.match(preview.summary, /1 neu/);
  assert.match(preview.summary, /1 Konflikt/);
});

test('Diff-Vorschau: Status added und konfliktfreier Lauf', () => {
  const p = diffPreview({ diffs: [{ key: 'index:', kind: 'index', name: '', status: 'added', fields: [] }] });
  assert.equal(p.counts.added, 1);
  assert.ok(p.lines.includes('Neu: Index'));
  assert.deepEqual(p.conflicts, []);
  assert.equal(p.restartHint, '');
});

test('Install-Vorschau: Report-Listen, behaltene verwaiste Items und Neustart', () => {
  const preview = installPreview({
    report: {
      created: ['server:neu'],
      updated: ['function:fn'],
      removed: ['action:alt'],
      restored: ['server:zurueck'],
      keptLocal: ['function:lokal'],
      keptShared: ['httpConnection:conn'],
      kept: ['function:behalten'],
      conflicts: ['function:lokal'],
      unchanged: ['server:unveraendert'],
      restartRequired: true,
      npmServers: ['pkg-npm'],
    },
  });
  assert.equal(preview.counts.added, 1);
  assert.equal(preview.counts.changed, 1);
  assert.equal(preview.counts.removed, 1);
  assert.equal(preview.counts.restored, 1);
  assert.equal(preview.counts.keptLocal, 1);
  assert.equal(preview.counts.keptShared, 1);
  assert.equal(preview.counts.kept, 1);
  assert.equal(preview.counts.unchanged, 1);
  assert.equal(preview.counts.conflicts, 1);
  assert.ok(preview.lines.includes('Neu: Server neu'));
  assert.ok(preview.lines.includes('Entfernt: Vorgang alt'));
  assert.ok(preview.lines.includes('Von anderen Paketen genutzt, behalten: HTTP-Verbindung conn'));
  assert.deepEqual(preview.conflicts.map((c) => [c.key, c.kind, c.name, c.decision]), [
    ['function:lokal', 'function', 'lokal', 'keep'],
  ]);
  assert.deepEqual(preview.decisions, { 'function:lokal': 'keep' });
  assert.match(preview.restartHint, /pkg-npm/);
});

test('dangerAckRequired: Treiber verlangen Bestaetigung, Vorlagen nicht', () => {
  assert.equal(dangerAckRequired({ dangerous: true }), true);
  assert.equal(dangerAckRequired({ dangerous: false, dangerousItems: ['shell()'] }), true);
  assert.equal(dangerAckRequired({ dangerous: false, dangerousItems: [] }), false);
  assert.equal(dangerAckRequired({}), false);
  assert.equal(dangerAckRequired(null), false);
  assert.equal(dangerAckRequired(undefined), false);
  assert.equal(dangerAckRequired({ dangerous: true }, 'driver'), true);
  assert.equal(dangerAckRequired({ dangerous: true, dangerousItems: ['shell()'] }, 'driver'), true);
  assert.equal(dangerAckRequired({ dangerous: true }, 'template'), false, 'Vorlage: kein Install-Ack');
  assert.equal(dangerAckRequired({ dangerous: true, dangerousItems: ['shell()'] }, 'template'), false);
});

test('dangerAckSatisfied: ohne Pflicht erlaubt, mit Pflicht nur bei checked=true', () => {
  assert.equal(dangerAckSatisfied(false, false), true);
  assert.equal(dangerAckSatisfied(false, undefined), true);
  assert.equal(dangerAckSatisfied(true, true), true);
  assert.equal(dangerAckSatisfied(true, false), false);
  assert.equal(dangerAckSatisfied(true, undefined), false);
  assert.equal(dangerAckSatisfied(true, 'true'), false, 'nur echtes true zaehlt');
});

test('newDangerItems markiert nur Gegenueber-neue Gefahrenhinweise', () => {
  assert.deepEqual(newDangerItems(['a', 'b'], ['b', 'c', 'd']), ['c', 'd']);
  assert.deepEqual(newDangerItems([], ['x']), ['x']);
  assert.deepEqual(newDangerItems(['a'], ['a']), []);
  assert.deepEqual(newDangerItems(null, ['a']), ['a']);
  assert.deepEqual(newDangerItems(['a'], null), []);
});

test('configDangerHtml: konkrete dangerousItems als maskierte Liste', () => {
  const html = configDangerHtml({
    dangerous: true,
    dangerousItems: [
      'Server "Brave" laeuft als stdio-Prozess (command "npx") - fuehrt Programme im Gateway-Container aus',
      'Token <script> fliesst in env',
    ],
  });
  assert.match(html, /⚠️ Sicherheitsrelevante Einstellungen:<ul class="pkg-danger-list">/);
  assert.match(html, /<li>Server &quot;Brave&quot; laeuft als stdio-Prozess/);
  assert.match(html, /&lt;script&gt;/);
  assert.equal(html.includes('<script>'), false, 'Manifest-Texte werden maskiert');
  assert.match(html, /Beim Ändern dieser Felder \(z\. B\. Befehl oder Umgebung\)/);
  assert.equal(html.includes('— Bestätigung erforderlich'), false, 'Ueberschrift neutral');
  assert.equal(html.includes('API-Key'), false, 'kein API-Key-Zusatz im Hilfetext');
  assert.equal(html.includes('Dieses Paket führt Befehle im Container aus'), false);
});

test('configDangerHtml: Fallback ohne Liste und leer bei ungefaehrlich', () => {
  for (const cfg of [{ dangerous: true, dangerousItems: [] }, { dangerous: true }, { dangerous: true, dangerousItems: ['  ', ''] }]) {
    const html = configDangerHtml(cfg);
    assert.match(html, /Dieses Paket führt Befehle im Container aus/);
    assert.equal(html.includes('pkg-danger-list'), false, 'keine leere Liste');
  }
  assert.equal(configDangerHtml({ dangerous: false, dangerousItems: ['x'] }), '');
  assert.equal(configDangerHtml(null), '');
  assert.equal(configDangerHtml(undefined), '');
});

test('isDangerAckRejection erkennt danger_ack-Code und -Meldung', () => {
  assert.equal(isDangerAckRejection({ data: { code: 'dangerous_ack' } }), true);
  assert.equal(isDangerAckRejection({ code: 'dangerous_ack' }), true);
  assert.equal(isDangerAckRejection({ data: { error: 'Gefaehrliche Aktion (dangerous_ack)' } }), true);
  assert.equal(isDangerAckRejection({ message: '400: {"error":"... (dangerous_ack)"}' }), true);
  assert.equal(isDangerAckRejection({ data: { code: 'other' }, message: '400: kaputt' }), false);
  assert.equal(isDangerAckRejection({ data: { error: 'andere Ablehnung' }, message: '400' }), false);
  assert.equal(isDangerAckRejection(new Error('x')), false);
  assert.equal(isDangerAckRejection(null), false);
  assert.equal(isDangerAckRejection(undefined), false);
});

test('configSaveControl: Checkbox erst nach Ablehnung, Speichern bis zum Haken gesperrt', () => {
  assert.deepEqual(configSaveControl(false, false), { showAck: false, saveDisabled: false });
  assert.deepEqual(configSaveControl(false, true), { showAck: false, saveDisabled: false });
  assert.deepEqual(configSaveControl(true, false), { showAck: true, saveDisabled: true });
  assert.deepEqual(configSaveControl(true, true), { showAck: true, saveDisabled: false });
  assert.deepEqual(configSaveControl(undefined, undefined), { showAck: false, saveDisabled: false });
  assert.deepEqual(configSaveControl(true, 'true'), { showAck: true, saveDisabled: true }, 'nur echtes true zaehlt');
});

test('Konfigdialog: Hinweis, Liste und Checkbox anfangs verborgen, Lazy-Ack verdrahtet', () => {
  assert.equal(CONFIG_DANGER_ACK_LABEL, 'Ich bestätige diese Änderung ausdrücklich');
  const src = readFileSync(join(process.cwd(), 'web', 'js', 'packages.js'), 'utf8');
  const boxStart = src.indexOf('<div id="pkg-config-ack-box" class="hidden">');
  const boxEnd = src.indexOf('<div class="pkg-dialog-actions">', boxStart);
  assert.ok(boxStart > 0 && boxEnd > boxStart, 'verborgener Ack-Block vorhanden');
  const box = src.slice(boxStart, boxEnd);
  assert.match(box, /\$\{configDangerHtml\(cfg\)\}/, 'Gefahrenliste im verborgenen Block');
  assert.match(box, /t\('packages\.config\.dangerDetected'\)/);
  assert.match(PACKAGES_MESSAGES['packages.config.dangerDetected']!.de, /Sicherheitsrelevante Änderung erkannt/);
  assert.match(box, /<input id="pkg-config-ack" type="checkbox"> \$\{esc\(CONFIG_DANGER_ACK_LABEL\)\}/);
  assert.equal(src.split('configDangerHtml(cfg)').length, 2, 'Gefahrenhinweis nur im verborgenen Block');
  assert.match(src, /configSaveControl\(ackRequired, ackBox \? ackBox\.checked === true : false\)/);
  assert.match(src, /if \(isDangerAckRejection\(e\)\)/);
});

test('Diff-Details: aufklappbare Beschriftung nennt Abweichungen statt Felddetails', () => {
  const src = readFileSync(join(process.cwd(), 'web', 'js', 'packages.js'), 'utf8');
  assert.match(src, /const summary = t\('packages\.diff\.showDeviations', \{ count: withFields\.length \}\);/);
  assert.match(src, /<details><summary>\$\{esc\(summary\)\}<\/summary>/);
  assert.equal(PACKAGES_MESSAGES['packages.diff.showDeviations']?.de, 'Abweichungen anzeigen ({count})');
  assert.equal(src.includes('Felddetails'), false);
});

test('updateNotice: Version plus Anzahl lokal abweichender Elemente', () => {
  const none = { counts: { keptLocal: 0, keptShared: 0, kept: 0 } };
  assert.equal(updateNotice('1.2.0', none), 'v1.2.0 installiert');
  const one = { counts: { keptLocal: 1, keptShared: 0, kept: 0 } };
  assert.equal(updateNotice('1.2.0', one), 'v1.2.0 installiert, 1 Element lokal abweichend');
  const many = { counts: { keptLocal: 1, keptShared: 1, kept: 1 } };
  assert.equal(localDeviationCount(many), 3);
  assert.equal(updateNotice('1.2.0', many), 'v1.2.0 installiert, 3 Elemente lokal abweichend');
  assert.equal(localDeviationCount(null), 0);
  assert.equal(updateNotice('', none), 'v? installiert');
});

test('buildInstallBody setzt dangerousAck nie still, nur explizit true', () => {
  assert.deepEqual(buildInstallBody({ params: { a: '1' } }), { params: { a: '1' } });
  assert.deepEqual(buildInstallBody({ params: {}, dangerousAck: false }), { params: {} });
  assert.deepEqual(buildInstallBody({ params: {}, dangerousAck: 'true' }), { params: {} });
  assert.deepEqual(buildInstallBody({ params: {}, dangerousAck: true }), { params: {}, dangerousAck: true });
});

test('buildInstallBody fuehrt decisions, expectedVersion und manifest nur bei Angabe mit', () => {
  const full = buildInstallBody({
    params: { x: 'y' },
    decisions: { 'function:a': 'take' },
    expectedVersion: '1.0.0',
    manifest: { id: 'demo' },
  });
  assert.deepEqual(full, {
    params: { x: 'y' },
    decisions: { 'function:a': 'take' },
    expectedVersion: '1.0.0',
    manifest: { id: 'demo' },
  });
  assert.deepEqual(buildInstallBody({ decisions: {} }), { params: {} });
  assert.deepEqual(buildInstallBody(), { params: {} });
});

test('Kacheln: deaktiviertes Paket ist gekennzeichnet, Update-Badge bleibt, Suche findet es', () => {
  const view = derivePackageTiles({
    installed: [
      { ...INSTALLED, id: 'off', name: 'Aus', summary: 'Schlafend', enabled: false },
      { ...INSTALLED, id: 'on', name: 'An', summary: 'Laeuft', enabled: true },
    ],
    registry: [
      { ...ENTRY, id: 'off', name: 'Aus', summary: 'Schlafend', version: '1.1.0' },
      { ...ENTRY, id: 'on', name: 'An', summary: 'Laeuft', version: '1.1.0' },
    ],
    gatewayVersion: '0.6.4',
  });
  const off = view.installed.find((t) => t.id === 'off')!;
  const on = view.installed.find((t) => t.id === 'on')!;
  assert.equal(off.enabled, false);
  assert.equal(on.enabled, true);
  assert.equal(tileStatusText(off), 'Deaktiviert', 'Status nennt Deaktiviert statt Update-Status');
  assert.equal(off.updateAvailable, true, 'Update-Badge bleibt erhalten');
  assert.equal(off.state, 'update');
  assert.equal(tileStatusText(on), 'Update verfügbar');
  assert.equal(filterPackageTiles(view.installed, { query: 'deaktiviert' }).map((t) => t.id).join(','), 'off');
  assert.equal(filterPackageTiles(view.installed, { query: 'schlafend' }).map((t) => t.id).join(','), 'off');
  // Altdaten ohne enabled-Feld gelten als aktiv.
  const old = derivePackageTiles({ installed: [INSTALLED], registry: [ENTRY], gatewayVersion: '0.6.4' }).installed[0]!;
  assert.equal(old.enabled, true);
  assert.equal(tileStatusText(old), 'aktuell');
  // Verfuegbare Kacheln sind nie deaktiviert.
  const avail = derivePackageTiles({ installed: [], registry: [ENTRY], gatewayVersion: '0.6.4' }).available[0]!;
  assert.equal(avail.enabled, true);
  assert.equal(dependentLines(null).stops.length, 0);
});

test('dependentLines: geteilte Items, Sperren und Referenzen als Klartext', () => {
  const lines = dependentLines({
    stops: [{ kind: 'function', name: 'wetter' }, { kind: 'index', name: 'entity_index' }],
    shared: [{ kind: 'server', name: 'ha', packages: ['home-assistant'] }],
    dependents: [
      { action: 'aufgabenliste', via: 'function_ref', target: 'todo_read' },
      { action: 'aufgabenliste', via: 'mcp.call', target: 'ha_get_todo' },
    ],
  });
  assert.deepEqual(lines.stops, ['Funktion wetter', 'Index entity_index']);
  assert.match(lines.shared[0]!, /^Server ha - bleibt aktiv, weil home-assistant es ebenfalls besitzt$/);
  assert.equal(lines.dependents[0], 'Vorgang aufgabenliste nutzt todo_read (Funktion)');
  assert.equal(lines.dependents[1], 'Vorgang aufgabenliste nutzt ha_get_todo (mcp.call)');
  assert.deepEqual(dependentLines({}), { stops: [], shared: [], dependents: [] });
});

test('updatePreview erkennt Diff- und Install-Antwort und leeres Ergebnis', () => {
  const diff = updatePreview({ diffs: [{ key: 'server:a', kind: 'server', name: 'a', status: 'new', fields: [] }] });
  assert.equal(diff.counts.added, 1);
  const report = updatePreview({ report: { created: [], updated: [] } });
  assert.deepEqual(report.lines, []);
  assert.equal(report.summary, '');
  assert.equal(report.restartHint, '');
  assert.equal(report.restartRequired, false);
});

// ---- Vorlagen auf der Pakete-Seite (Art, Filter, Treiber-Wirkung) ----

test('Art: Treiber und Vorlagen werden gekennzeichnet, Faehigkeiten sind keine Paket-Kacheln', () => {
  const view = derivePackageTiles({
    installed: [
      { ...INSTALLED, id: 'ha', kind: 'driver' },
      { ...INSTALLED, id: 'wetter-vorlage', kind: 'template', name: 'Wetter-Vorlage' },
      { ...INSTALLED, id: 'cap_wetter_berlin', kind: 'capability', title: 'Wetter Berlin' },
    ],
    registry: [
      { id: 'ha', version: '1.0.0', name: 'HA', kind: 'driver' },
      { id: 'neu-tpl', version: '1.0.0', name: 'Neue Vorlage', kind: 'template' },
    ],
    gatewayVersion: '0.6.4',
  });
  assert.deepEqual(view.installed.map((t) => t.id), ['ha', 'wetter-vorlage'], 'Faehigkeit nicht als Paket');
  const tpl = view.installed[1]!;
  assert.equal(tpl.kind, 'template');
  assert.equal(tpl.kindLabel, 'Vorlage');
  assert.equal(view.installed[0]!.kind, 'driver');
  assert.equal(view.installed[0]!.kindLabel, 'Treiber');
  assert.equal(view.available[0]!.kind, 'template');
  assert.equal(view.available[0]!.kindLabel, 'Vorlage');
  assert.equal(packageKindOf('template'), 'template');
  assert.equal(packageKindOf(undefined), 'driver');
  assert.equal(packageKindOf('capability'), 'driver');
  assert.equal(packageKindLabel('template'), 'Vorlage');
  assert.equal(packageKindLabel('irgendwas'), 'Treiber');
});

test('Filter: Art (Treiber/Vorlagen) und Suche nach der Art', () => {
  const view = derivePackageTiles({
    installed: [
      { ...INSTALLED, id: 'ha', kind: 'driver', name: 'Home Assistant' },
      { ...INSTALLED, id: 'wetter', kind: 'template', name: 'Wetter-Vorlage', summary: 'Wetter abfragen' },
    ],
    registry: [
      { id: 'ha', version: '1.0.0', name: 'Home Assistant', kind: 'driver' },
      { id: 'wetter', version: '1.0.0', name: 'Wetter-Vorlage', kind: 'template' },
      { id: 'portainer', version: '1.0.0', name: 'Portainer', kind: 'template' },
    ],
    gatewayVersion: '0.6.4',
  });
  const all = [...view.installed, ...view.available];
  assert.deepEqual(filterPackageTiles(all, { kind: 'template' }).map((t) => t.id), ['wetter', 'portainer']);
  assert.deepEqual(filterPackageTiles(all, { kind: 'driver' }).map((t) => t.id), ['ha']);
  assert.equal(filterPackageTiles(all, { kind: 'capability' }).length, all.length, 'unbekannter Filter zaehlt nicht');
  assert.deepEqual(filterPackageTiles(all, { kind: 'template', query: 'wetter' }).map((t) => t.id), ['wetter']);
  assert.deepEqual(filterPackageTiles(all, { query: 'vorlage' }).map((t) => t.id), ['wetter', 'portainer'], 'Suche trifft auch die Art');
  assert.deepEqual(filterPackageTiles(all, { query: 'treiber' }).map((t) => t.id), ['ha']);
});

test('capabilityEffectLines: warnen / bleibt nutzbar / Hinweis mit Aenderungen und Grund', () => {
  const lines = capabilityEffectLines({
    capabilities: [
      { id: 'cap_a', title: 'Wetter Berlin', category: 'warn', changes: ['Tool "ha_get_state" geändert'], reason: 'Server geändert' },
      { id: 'cap_b', title: 'Licht', category: 'stays_usable', changes: ['Tool "ha_call" geändert', 'Tool "ha_call" geändert'] },
      { id: 'cap_c', title: 'Alt', category: 'hint', changes: [] },
    ],
  });
  assert.deepEqual(lines.warn, ['„Wetter Berlin“: Tool "ha_get_state" geändert · Server geändert']);
  assert.deepEqual(lines.stays, ['„Licht“: Tool "ha_call" geändert']);
  assert.deepEqual(lines.hint, ['„Alt“']);
  const viaEffects = capabilityEffectLines({ effects: { capabilities: [{ id: 'cap_x', title: 'X', category: 'warn', changes: ['a'] }] } });
  assert.deepEqual(viaEffects.warn, ['„X“: a']);
  assert.deepEqual(capabilityEffectLines(null), { warn: [], stays: [], hint: [] });
  assert.deepEqual(capabilityEffectLines({ capabilities: 'kaputt' }), { warn: [], stays: [], hint: [] });
});

// ---- Regeln in der Anwender-Sicht ----

const ALL_FALSE_RULES = {
  write: false, confirm: true, ssml: false, askWhenUnsure: true,
  index: false, internet: false, shell: false,
  modes: ['deterministic', 'llm', 'hybrid'] as RuleMode[],
  followUp: 'inherit' as const,
  followUpKeywords: [] as string[],
};

test('normalizeRuleInput: Defaults, Teilangaben und ungueltige Modi', () => {
  const defaults = normalizeRuleInput(undefined);
  assert.deepEqual(defaults, {
    write: false, confirm: true, ssml: false, askWhenUnsure: true,
    index: false, internet: false, shell: false,
    modes: ['deterministic', 'llm', 'hybrid'],
    followUp: 'inherit',
    followUpKeywords: [],
  });
  assert.equal(normalizeRuleInput({ write: true, internet: 'ja' }).write, true);
  assert.equal(normalizeRuleInput({ internet: 'ja' }).internet, false);
  assert.deepEqual(normalizeRuleInput({ modes: ['hybrid', 'quatsch'] }).modes, ['hybrid']);
  assert.deepEqual(normalizeRuleInput({ modes: [] }).modes, ['deterministic', 'llm', 'hybrid']);
  const merged = normalizeRuleInput({ internet: false }, { ...ALL_FALSE_RULES, internet: true, modes: ['deterministic', 'hybrid'] });
  assert.equal(merged.internet, false);
  assert.deepEqual(merged.modes, ['deterministic', 'hybrid']);
  assert.deepEqual(normalizeRuleInput({ modes: ['llm'] }, { modes: ['deterministic'] }).modes, ['deterministic'], 'nur zulaessige Basis-Modi');
  // Nachfrage-Regeln: Werte pruefen, keywords normalisieren, ungueltig -> Basis.
  assert.equal(normalizeRuleInput({ followUp: 'llm' }).followUp, 'llm');
  assert.equal(normalizeRuleInput({ followUp: 'quatsch' }).followUp, 'inherit');
  assert.equal(
    normalizeRuleInput({ followUp: 'inherit' }, { ...ALL_FALSE_RULES, followUp: 'yes' }).followUp,
    'inherit',
    'explizit inherit schlaegt Vorlagen-Vorgabe'
  );
  assert.equal(
    normalizeRuleInput({}, { ...ALL_FALSE_RULES, followUp: 'yes' }).followUp,
    'yes',
    'fehlend erbt Vorlagen-Vorgabe'
  );
  assert.deepEqual(
    normalizeRuleInput({ followUpKeywords: [' Liste ', 'LISTE', '', 'Noch mehr'] }).followUpKeywords,
    ['liste', 'noch mehr']
  );
  assert.deepEqual(
    normalizeRuleInput({ followUpKeywords: 'liste, mehr' }).followUpKeywords,
    [],
    'String ist kein gueltiges Regelfeld'
  );
  assert.deepEqual(
    normalizeRuleInput({}, { ...ALL_FALSE_RULES, followUpKeywords: ['liste'] }).followUpKeywords,
    ['liste']
  );
});

test('parseFollowUpKeywords / normalizeFollowUpKeywords / followUpLabel', () => {
  assert.deepEqual(parseFollowUpKeywords(' Liste, liste ,  Noch MEHR ,,'), ['liste', 'noch mehr']);
  assert.deepEqual(parseFollowUpKeywords(['A', ' b ', 7, null, 'a']), ['a', 'b']);
  assert.deepEqual(parseFollowUpKeywords(null), []);
  assert.deepEqual(normalizeFollowUpKeywords(' x, y '), ['x', 'y']);
  assert.deepEqual(normalizeFollowUpKeywords(['x']), ['x']);
  assert.deepEqual(normalizeFollowUpKeywords(42), []);
  assert.equal(followUpLabel(undefined), 'Standard (global)');
  assert.equal(followUpLabel({ followUp: 'yes' }), 'Ja');
  assert.equal(followUpLabel({ followUp: 'no' }), 'Nein');
  assert.equal(followUpLabel({ followUp: 'llm' }), 'Modell entscheidet');
  assert.equal(followUpLabel({ followUp: 'unbekannt' }), 'Standard (global)');
});

test('ruleControls: Vorlage erlaubt/Vorgabe, gesperrte Schalter mit Begruendung', () => {
  const narrow = ruleControls(ALL_FALSE_RULES, undefined);
  const byKey = Object.fromEntries(narrow.switches.map((s) => [s.key, s]));
  assert.equal(byKey.write!.locked, true);
  assert.equal(byKey.write!.checked, false);
  assert.match(String(byKey.write!.lockReason), /Vorlage erlaubt das nicht/);
  assert.equal(byKey.confirm!.locked, false, 'Vorher nachfragen ist frei schaltbar');
  assert.equal(byKey.confirm!.checked, true, 'Vorgabe aus der Vorlage');
  assert.equal(byKey.confirm!.lockReason, null);
  assert.equal(byKey.askWhenUnsure!.locked, false);
  assert.equal(byKey.askWhenUnsure!.checked, true);
  assert.equal(byKey.shell!.risky, true);
  assert.deepEqual(narrow.modes.map((m) => [m.mode, m.checked, m.locked]), [
    ['deterministic', true, true], ['llm', false, false], ['hybrid', false, false],
  ]);
  assert.match(String(narrow.modes[0]!.lockReason), /Standard, immer aktiv/);
  assert.equal(narrow.modes[0]!.label, 'Deterministisch');
  assert.equal(narrow.modes[2]!.label, 'Hybrid-LLM-Unterstützung');
  assert.equal(narrow.modes[1]!.label, 'KI');

  // Deterministisch bleibt gesperrt+an, auch wenn gespeicherte Werte etwas anderes sagen.
  const legacyHybrid = ruleControls(ALL_FALSE_RULES, { modes: ['hybrid'] });
  assert.deepEqual(legacyHybrid.modes.map((m) => [m.mode, m.checked, m.locked]), [
    ['deterministic', true, true], ['llm', false, false], ['hybrid', true, false],
  ]);
  const explicit = ruleControls(ALL_FALSE_RULES, { modes: ['deterministic', 'hybrid'] });
  assert.deepEqual(explicit.modes.map((m) => [m.mode, m.checked, m.locked]), [
    ['deterministic', true, true], ['llm', false, false], ['hybrid', true, false],
  ]);
  const detOnly = ruleControls(ALL_FALSE_RULES, { modes: ['deterministic'] });
  assert.deepEqual(detOnly.modes.map((m) => [m.mode, m.checked, m.locked]), [
    ['deterministic', true, true], ['llm', false, false], ['hybrid', false, false],
  ]);
  // Ohne gespeicherte Modi bleiben die optionalen Modi aus.
  const fresh = ruleControls(ALL_FALSE_RULES, {});
  assert.deepEqual(fresh.modes.map((m) => [m.mode, m.checked, m.locked]), [
    ['deterministic', true, true], ['llm', false, false], ['hybrid', false, false],
  ]);

  const wide = ruleControls({ ...ALL_FALSE_RULES, confirm: false, write: true, shell: true, modes: ['hybrid'] }, undefined);
  const wideByKey = Object.fromEntries(wide.switches.map((s) => [s.key, s]));
  assert.equal(wideByKey.write!.locked, false);
  assert.equal(wideByKey.write!.checked, true, 'Vorgabe der Vorlage');
  assert.equal(wideByKey.shell!.locked, false);
  assert.equal(wideByKey.confirm!.locked, false);
  assert.equal(wideByKey.confirm!.checked, false);
  const confirmOff = ruleControls(ALL_FALSE_RULES, { confirm: false });
  const confirmOffByKey = Object.fromEntries(confirmOff.switches.map((s) => [s.key, s]));
  assert.equal(confirmOffByKey.confirm!.locked, false);
  assert.equal(confirmOffByKey.confirm!.checked, false, 'Nutzer darf Nachfragen abschalten');
  assert.deepEqual(wide.modes.map((m) => [m.mode, m.checked, m.locked]), [
    ['deterministic', false, true], ['llm', false, true], ['hybrid', true, true],
  ]);
  assert.match(String(wide.modes[0]!.lockReason), /erlaubt diese Arbeitsweise nicht/);
  assert.match(String(wide.modes[2]!.lockReason), /nur diese Arbeitsweise/);

  const restricted = ruleControls({ ...ALL_FALSE_RULES, write: true, internet: true }, { write: false, internet: true, modes: ['deterministic'] });
  const rByKey = Object.fromEntries(restricted.switches.map((s) => [s.key, s]));
  assert.equal(rByKey.write!.checked, false, 'Nutzer darf einschraenken');
  assert.equal(rByKey.write!.locked, false);
  assert.equal(rByKey.internet!.checked, true);
  assert.deepEqual(restricted.modes.filter((m) => m.checked).map((m) => m.mode), ['deterministic']);
  // Nachfrage: Vorgabe aus der Vorlage, alle vier Optionen waehlbar.
  const followTemplate = { ...ALL_FALSE_RULES, followUp: 'yes' as const, followUpKeywords: ['liste'] };
  const followControls = ruleControls(followTemplate, undefined);
  assert.equal(followControls.followUp.value, 'yes');
  assert.equal(followControls.followUp.templateValue, 'yes');
  assert.deepEqual(followControls.followUp.options.map((o) => o.value), ['inherit', 'yes', 'no', 'llm']);
  assert.deepEqual(followControls.current.followUpKeywords, ['liste']);
  assert.equal(
    ruleControls(followTemplate, { followUp: 'no' }).followUp.value,
    'no',
    'Nutzer darf frei umstellen'
  );
});

test('clampRulesToTemplate: nur einschraenken, nie erweitern; Nachfragen frei waehlbar', () => {
  const template = { ...ALL_FALSE_RULES, write: true, internet: true, confirm: true, modes: ['deterministic', 'hybrid'] };
  assert.deepEqual(clampRulesToTemplate(template, { write: true, internet: false, confirm: false, ssml: true, shell: true, modes: ['llm'] }), {
    write: true, confirm: false, ssml: false, askWhenUnsure: true,
    index: false, internet: false, shell: false,
    modes: ['deterministic'],
    followUp: 'inherit',
    followUpKeywords: [],
  });
  assert.deepEqual(clampRulesToTemplate(template, { modes: ['hybrid'] }).modes, ['deterministic', 'hybrid']);
  assert.deepEqual(clampRulesToTemplate(template, { modes: ['hybrid', 'llm'] }).modes, ['deterministic', 'hybrid'], 'nicht erlaubte Modi fallen weg, Det bleibt');
  assert.deepEqual(clampRulesToTemplate(template, { modes: ['deterministic', 'hybrid'] }).modes, ['deterministic', 'hybrid']);
  assert.deepEqual(clampRulesToTemplate(template, {}).modes, ['deterministic'], 'Default ohne Auswahl = deterministisch');
  assert.deepEqual(clampRulesToTemplate(template, { modes: [] }).modes, ['deterministic'], 'leere Auswahl ergibt deterministisch');
  const allThree = { ...ALL_FALSE_RULES, modes: ['deterministic', 'llm', 'hybrid'] as RuleMode[] };
  assert.deepEqual(clampRulesToTemplate(allThree, {}).modes, ['deterministic']);
  assert.deepEqual(clampRulesToTemplate(allThree, { modes: ['llm', 'hybrid'] }).modes, ['deterministic', 'llm', 'hybrid']);
  const noDet = { ...ALL_FALSE_RULES, modes: ['hybrid', 'llm'] as RuleMode[] };
  assert.deepEqual(clampRulesToTemplate(noDet, {}).modes, ['llm', 'hybrid'], 'ohne Det gilt der Vorlagen-Stand');
  assert.deepEqual(clampRulesToTemplate(noDet, { modes: ['hybrid'] }).modes, ['hybrid']);
  assert.deepEqual(clampRulesToTemplate(noDet, { modes: ['deterministic'] }).modes, ['llm', 'hybrid'], 'Det wird nie ergaenzt');
  assert.equal(clampRulesToTemplate(template, { confirm: false }).confirm, false, 'Nachfragen frei abwaehlbar');
  assert.equal(clampRulesToTemplate(template, {}).confirm, true, 'ohne Auswahl gilt die Vorlagen-Vorgabe');
  const looseConfirm = clampRulesToTemplate({ ...ALL_FALSE_RULES, confirm: false }, { confirm: true });
  assert.equal(looseConfirm.confirm, true, 'Nachfragen darf man immer einschalten');
  assert.equal(clampRulesToTemplate({ ...ALL_FALSE_RULES, confirm: true }, { confirm: false }).confirm, false, 'Nachfragen darf man abschalten');
  assert.equal(clampRulesToTemplate(undefined, undefined).confirm, true);
  assert.deepEqual(clampRulesToTemplate({ ...ALL_FALSE_RULES, shell: true }, { shell: true }).shell, true);
  // Nachfrage-Regeln sind frei waehlbar (auch gegen die Vorlagen-Vorgabe).
  const followTemplate = { ...ALL_FALSE_RULES, followUp: 'yes' as const, followUpKeywords: ['liste'] };
  const follow = clampRulesToTemplate(followTemplate, { followUp: 'no', followUpKeywords: [' Neu ', 'neu', 'Mehr'] });
  assert.equal(follow.followUp, 'no');
  assert.deepEqual(follow.followUpKeywords, ['neu', 'mehr']);
  const followDefault = clampRulesToTemplate(followTemplate, {});
  assert.equal(followDefault.followUp, 'yes', 'ohne Auswahl gilt die Vorlagen-Vorgabe');
  assert.deepEqual(followDefault.followUpKeywords, ['liste']);
  const cleared = clampRulesToTemplate(followTemplate, { followUpKeywords: [] });
  assert.deepEqual(cleared.followUpKeywords, [], 'Leeren erlaubt (globaler Fallback)');
  const invalidFollow = clampRulesToTemplate(followTemplate, { followUp: 'quatsch' });
  assert.equal(invalidFollow.followUp, 'yes', 'ungueltiger Wert faellt auf die Vorlage zurueck');
});

test('ruleDefaults: Voreinstellung aus, innerhalb der Vorlage einschaltbar', () => {
  const template = { ...ALL_FALSE_RULES, write: true, modes: ['deterministic', 'hybrid'] as RuleMode[] };
  const controls = ruleControls(template, undefined, { write: false });
  const byKey = Object.fromEntries(controls.switches.map((s) => [s.key, s]));
  assert.equal(byKey.write!.locked, false, 'Vorlage erlaubt write');
  assert.equal(byKey.write!.checked, false, 'neue Faehigkeit startet mit write aus');
  assert.equal(controls.current.write, false);

  const explicit = ruleControls(template, { write: true }, { write: false });
  assert.equal(explicit.current.write, true, 'gespeicherte/gewaehlte true bleibt');
  assert.equal(Object.fromEntries(explicit.switches.map((s) => [s.key, s]))['write']!.checked, true);

  const clampedDefault = clampRulesToTemplate(template, undefined, { write: false });
  assert.equal(clampedDefault.write, false);
  const clampedOn = clampRulesToTemplate(template, { write: true }, { write: false });
  assert.equal(clampedOn.write, true, 'einschalten bleibt erlaubt');
  const clampedOff = clampRulesToTemplate(template, { write: false }, { write: false });
  assert.equal(clampedOff.write, false);

  const exampleApplied = exampleFormState({
    templateRules: template,
    ruleDefaults: { write: false },
    example: { id: 'x', label: 'X', title: 'X', params: {}, rules: undefined, functions: [] },
  });
  assert.equal(exampleApplied.rules.write, false, 'Beispiel ohne write erbt ruleDefaults');
  const exampleWrite = exampleFormState({
    templateRules: template,
    ruleDefaults: { write: false },
    example: { id: 'x', label: 'X', title: 'X', params: {}, rules: { write: true }, functions: [] },
  });
  assert.equal(exampleWrite.rules.write, true, 'Beispiel darf write true setzen, wenn Vorlage es erlaubt');
});

test('rulesSelectionError: mindestens eine erlaubte Arbeitsweise, Det-Vorlagen nie leer', () => {
  const noDet = { ...ALL_FALSE_RULES, modes: ['hybrid'] as RuleMode[] };
  assert.equal(rulesSelectionError(noDet, { modes: [] }), 'Bitte mindestens eine Arbeitsweise wählen.');
  assert.equal(rulesSelectionError(noDet, { modes: ['llm'] }), 'Bitte eine von der Vorlage erlaubte Arbeitsweise wählen.');
  assert.equal(rulesSelectionError(noDet, { modes: ['hybrid'] }), null);
  assert.equal(rulesSelectionError(noDet, {}), null);
  assert.equal(rulesSelectionError(ALL_FALSE_RULES, { modes: [] }), null, 'Det-Vorlage ist nie leer');
  assert.equal(rulesSelectionError(ALL_FALSE_RULES, { modes: ['llm'] }), null);
  assert.equal(rulesSelectionError({ ...ALL_FALSE_RULES, modes: ['deterministic', 'hybrid'] }, { modes: [] }), null);
  assert.equal(rulesSelectionError(ALL_FALSE_RULES, {}), null);
});

test('ruleSummary: Klartext statt Schalter', () => {
  assert.deepEqual(ruleSummary(undefined), [
    'Nur lesen', 'Vorher nachfragen: Ja', 'Sprachausgabe mit Betonung: Nein',
    'Bei Unsicherheit nachfragen',
    'Arbeitsweise: Deterministisch / KI / Hybrid-LLM-Unterstützung', 'Nachfrage offen halten: Standard (global)',
  ]);
  assert.deepEqual(ruleSummary({
    write: true, confirm: false, ssml: true, askWhenUnsure: false,
    index: true, internet: true, shell: true, modes: ['hybrid'],
    followUp: 'llm', followUpKeywords: ['liste', 'noch mehr'],
  }), [
    'Darf auch schalten', 'Vorher nachfragen: Nein', 'Sprachausgabe mit Betonung: Ja',
    'Nutzt Geräteliste (Angabe der Vorlage)', 'Nutzt Internet (Angabe der Vorlage)',
    'Kommando/Shell erlauben', 'Arbeitsweise: Hybrid-LLM-Unterstützung',
    'Nachfrage offen halten: Modell entscheidet', 'Weiter-Wörter: liste, noch mehr',
  ]);
  assert.deepEqual(ruleSummary({ modes: ['deterministic', 'hybrid'], followUp: 'yes' }), [
    'Nur lesen', 'Vorher nachfragen: Ja', 'Sprachausgabe mit Betonung: Nein',
    'Bei Unsicherheit nachfragen',
    'Arbeitsweise: Deterministisch / Hybrid-LLM-Unterstützung', 'Nachfrage offen halten: Ja',
  ]);
  assert.deepEqual(ruleSummary({ followUp: 'yes' }), [
    'Nur lesen', 'Vorher nachfragen: Ja', 'Sprachausgabe mit Betonung: Nein',
    'Bei Unsicherheit nachfragen',
    'Arbeitsweise: Deterministisch / KI / Hybrid-LLM-Unterstützung', 'Nachfrage offen halten: Ja',
  ]);
  assert.deepEqual(ruleSummary({ followUp: 'no' }).at(-1), 'Nachfrage offen halten: Nein');
  const confirmOff = ruleSummary({ confirm: false, ssml: true });
  assert.ok(confirmOff.includes('Vorher nachfragen: Nein'));
  assert.ok(confirmOff.includes('Sprachausgabe mit Betonung: Ja'));
  const defaults = ruleSummary({ confirm: true, ssml: false });
  assert.ok(defaults.includes('Vorher nachfragen: Ja'));
  assert.ok(defaults.includes('Sprachausgabe mit Betonung: Nein'));
  assert.ok(!ruleSummary({ index: false, internet: false }).some((line) => /Geräteliste|Internet/.test(line)));
  for (const line of [...confirmOff, ...defaults]) {
    assert.doesNotMatch(line, /erzwingt|verhindert|garantiert|enforce|prevent|guarantee/i, 'neutrale Regel-Beschreibung');
  }
});

// ---- Faehigkeiten-Ansicht, Namenspruefung, Vorschau ----

test('deriveCapabilityTiles: Titel, Vorlage, Status, attention und Abweichungs-Hinweis', () => {
  const tiles = deriveCapabilityTiles({
    capabilities: [
      {
        id: 'cap_wetter', title: 'Wetter Berlin', template_id: 'wetter-vorlage', template_title: 'Wetter-Vorlage',
        template_installed: true, template_version: '1.1.0', template_update_available: true,
        enabled: true, attention: 1, rules: { ...ALL_FALSE_RULES }, version: '1.0.0', installed_at: '2026-12-27',
        items: [{ kind: 'function', name: 'f' }],
      },
      {
        id: 'cap_licht', title: 'Licht', template_id: 'weg', template_title: null,
        template_installed: false, template_update_available: false, enabled: false, attention: 0, rules: null,
      },
    ],
  });
  assert.equal(tiles.length, 2);
  const wetter = tiles[0]!;
  assert.equal(wetter.initial, 'W');
  assert.equal(wetter.templateTitle, 'Wetter-Vorlage');
  assert.equal(wetter.statusText, 'Aktiv');
  assert.equal(wetter.attention, true);
  assert.equal(wetter.attentionLabel, 'bitte prüfen');
  assert.equal(wetter.deviation, 'Vorlage ist neuer');
  assert.ok(wetter.hints.some((h) => /Vorlage ist neuer/.test(h)));
  assert.equal(wetter.followUpLabel, 'Standard (global)');
  const licht = tiles[1]!;
  assert.equal(licht.templateTitle, 'weg');
  assert.equal(licht.statusText, 'Deaktiviert');
  assert.equal(licht.attention, false);
  assert.equal(licht.attentionLabel, '');
  assert.equal(licht.deviation, 'Vorlage fehlt');
  assert.equal(licht.followUpLabel, null, 'ohne Regeln kein Nachfrage-Label');
  assert.ok(licht.hints.some((h) => /nicht mehr installiert/.test(h)));
  assert.equal(deriveCapabilityTiles() .length, 0);
  assert.equal(deriveCapabilityTiles([]).length, 0);
});

test('filterCapabilities: Suche ueber Titel, Vorlage, Status und Hinweise', () => {
  const tiles = deriveCapabilityTiles({
    capabilities: [
      { id: 'a', title: 'Wetter Berlin', template_title: 'Wetter', enabled: true, attention: 1 },
      { id: 'b', title: 'Garage', template_title: 'Portainer', enabled: false, attention: 0 },
    ],
  });
  assert.equal(filterCapabilities(tiles).length, 2);
  assert.equal(filterCapabilities(tiles, { query: '  ' }).length, 2);
  assert.deepEqual(filterCapabilities(tiles, { query: 'wetter' }).map((t) => t.id), ['a']);
  assert.deepEqual(filterCapabilities(tiles, { query: 'deaktiviert' }).map((t) => t.id), ['b']);
  assert.deepEqual(filterCapabilities(tiles, { query: 'prüfen' }).map((t) => t.id), ['a']);
  assert.deepEqual(filterCapabilities(tiles, { query: 'gibt es nicht' }), []);
  assert.deepEqual(filterCapabilities(null, { query: 'x' }), []);
});

test('describeNameMatch / similarHints: Klartext-Hinweise fuer Kollisionen und Aehnlichkeiten', () => {
  assert.equal(
    describeNameMatch({ kind: 'capability', value: 'Wetter Berlin', existingKind: 'action', existingValue: 'Wetter Berlin' }),
    'Fähigkeit „Wetter Berlin“ ist schon vergeben (Vorgang „Wetter Berlin“)',
  );
  assert.equal(
    describeNameMatch({ kind: 'capability', value: 'Wetter Berlin', existingKind: 'capability', existingValue: 'Wetter Bern', score: 0.9 }),
    'Fähigkeit „Wetter Berlin“ ist sehr ähnlich wie Fähigkeit „Wetter Bern“ (Ähnlichkeit 0,90)',
  );
  assert.equal(describeNameMatch(null), 'Eintrag „“ ist schon vergeben (Eintrag „“)');
  assert.deepEqual(similarHints([{ kind: 'trigger', value: 'licht an', existingKind: 'trigger', existingValue: 'licht aus', score: 0.87 }]), [
    'Auslöser „licht an“ ist sehr ähnlich wie Auslöser „licht aus“ (Ähnlichkeit 0,87)',
  ]);
  assert.deepEqual(similarHints(null), []);
});

test('capabilityPreviewModel + previewCreateLines: was entsteht, Fehler, Bestaetigung, Hinweise', () => {
  const model = capabilityPreviewModel({
    ok: true,
    errors: [],
    title: 'Wetter Berlin',
    slug: 'wetter_berlin',
    functions: ['wetter_berlin'],
    actions: [{ name: 'wetter_berlin', mode: 'hybrid', trigger_phrases: ['wetter berlin'] }],
    httpConnections: ['conn_wetter_berlin'],
    indexes: ['idx_wetter_berlin'],
    rules: { ...ALL_FALSE_RULES },
    similar: [{ kind: 'capability', value: 'Wetter Berlin', existingKind: 'capability', existingValue: 'Wetter Bern', score: 0.91 }],
    confirmRequired: true,
    dangerous: false,
    dangerousItems: ['shell()'],
    infoItems: ['http()'],
  });
  assert.equal(model.ok, true);
  assert.equal(model.needsConfirm, true);
  assert.match(model.similar[0]!, /sehr ähnlich/);
  assert.deepEqual(model.dangerousItems, ['shell()']);
  assert.deepEqual(previewCreateLines(model), [
    'Funktion „wetter_berlin“',
    'Vorgang „wetter_berlin“ (Modus: hybrid) — Auslöser: „wetter berlin“',
    'Verbindung „conn_wetter_berlin“',
    'Nachschlageliste „idx_wetter_berlin“',
    'Regeln: Nur lesen · Vorher nachfragen: Ja · Sprachausgabe mit Betonung: Nein · '
      + 'Bei Unsicherheit nachfragen · Arbeitsweise: Deterministisch / KI / Hybrid-LLM-Unterstützung · '
      + 'Nachfrage offen halten: Standard (global)',
  ]);
  const plain = capabilityPreviewModel({ ok: true, actions: [{ name: 'a', mode: 'deterministic' }] });
  assert.equal(plain.needsConfirm, false);
  assert.deepEqual(previewCreateLines(plain), ['Vorgang „a“ (Modus: deterministisch)']);
  assert.deepEqual(previewCreateLines(null), []);
  assert.deepEqual(
    previewCreateLines(capabilityPreviewModel({ ok: true, rules: {} })),
    [],
    'leere Regeln erzeugen keine Regel-Zeile',
  );
  assert.deepEqual(
    previewCreateLines(capabilityPreviewModel({ ok: true, rules: null })),
    [],
    'null-Regeln erzeugen keine Regel-Zeile',
  );
  assert.deepEqual(
    previewCreateLines(capabilityPreviewModel({ ok: true, rules: { unbekannt: true } })),
    [],
    'nur bekannte Regel-Schluessel erzeugen eine Zeile',
  );
  const allOn = capabilityPreviewModel({
    ok: true,
    rules: {
      write: true, confirm: false, ssml: true, askWhenUnsure: false,
      index: true, internet: true, shell: true, modes: ['hybrid'],
      followUp: 'llm', followUpKeywords: ['liste', 'mehr'],
    },
  });
  assert.deepEqual(previewCreateLines(allOn), [
    'Regeln: Darf auch schalten · Vorher nachfragen: Nein · Sprachausgabe mit Betonung: Ja · '
      + 'Nutzt Geräteliste (Angabe der Vorlage) · Nutzt Internet (Angabe der Vorlage) · '
      + 'Kommando/Shell erlauben · Arbeitsweise: Hybrid-LLM-Unterstützung · '
      + 'Nachfrage offen halten: Modell entscheidet · Weiter-Wörter: liste, mehr',
  ]);
  const subset = capabilityPreviewModel({ ok: true, rules: { write: true, confirm: true } });
  assert.deepEqual(previewCreateLines(subset), [
    'Regeln: Darf auch schalten · Vorher nachfragen: Ja · Sprachausgabe mit Betonung: Nein · '
      + 'Bei Unsicherheit nachfragen · Arbeitsweise: Deterministisch / KI / Hybrid-LLM-Unterstützung · '
      + 'Nachfrage offen halten: Standard (global)',
  ]);
  try {
    setUiLanguage('en');
    const enLines = previewCreateLines(capabilityPreviewModel({
      ok: true,
      actions: [{ name: 'a', mode: 'deterministic' }],
      rules: { write: true, confirm: false, ssml: true, modes: ['hybrid'] },
    }));
    assert.deepEqual(enLines, [
      'Action “a” (mode: deterministic)',
      'Rules: May also switch · Ask before running: No · Speech output with emphasis: Yes · '
        + 'Ask when unsure · Mode: Hybrid LLM support · Keep follow-up open: Default (global)',
    ]);
    const enRuleLine = enLines.at(-1)!;
    assert.doesNotMatch(enRuleLine, /Nur lesen|Vorher nachfragen|Sprachausgabe|Bei Unsicherheit|Arbeitsweise|Nachfrage|Weiter-Wörter|Regeln:/);
  } finally {
    setUiLanguage('de');
  }
  const broken = capabilityPreviewModel({ ok: false, errors: ['title fehlt', 'Kollision'] });
  assert.equal(broken.ok, false);
  assert.deepEqual(broken.errors, ['title fehlt', 'Kollision']);
  assert.equal(capabilityPreviewModel(null).ok, true, 'leere Antwort ist unschuldig');
  const onlySimilar = capabilityPreviewModel({ confirmRequired: false, similar: [{ kind: 'capability', value: 'a', existingKind: 'action', existingValue: 'b', score: 0.9 }] });
  assert.equal(onlySimilar.needsConfirm, true, 'similar-Liste verlangt Bestaetigung');
});

test('confirmSimilarSatisfied: gleiche Regel wie Gefahren-Bestaetigung', () => {
  assert.equal(confirmSimilarSatisfied(false, false), true);
  assert.equal(confirmSimilarSatisfied(true, true), true);
  assert.equal(confirmSimilarSatisfied(true, false), false);
  assert.equal(confirmSimilarSatisfied(true, 'true'), false);
});

test('buildCapabilityCreateBody/PatchBody: Felder, Regeln-Kopie und confirmSimilar nur explizit', () => {
  const rules = { ...ALL_FALSE_RULES, modes: ['hybrid'] as RuleMode[] };
  const create = buildCapabilityCreateBody({ templateId: 'tpl', title: '  Wetter  ', params: { host: 'a', leer: null }, rules });
  assert.deepEqual(create, {
    templateId: 'tpl', title: 'Wetter', params: { host: 'a' },
    rules: { ...ALL_FALSE_RULES, modes: ['hybrid'] },
  });
  assert.notEqual(create.rules, rules, 'Regeln werden kopiert');
  assert.equal(buildCapabilityCreateBody({ templateId: 't', title: 'x', confirmSimilar: true }).confirmSimilar, true);
  assert.equal(buildCapabilityCreateBody({ templateId: 't', title: 'x', confirmSimilar: 'ja' }).confirmSimilar, undefined);
  assert.deepEqual(buildCapabilityCreateBody(), { templateId: '', title: '', params: {} });

  const patch = buildCapabilityPatchBody({
    title: ' Neuer Titel ', params: { a: 1 }, rules,
    confirmSimilar: true, expectedManifestHash: 'h', dangerousAck: true,
  });
  assert.deepEqual(patch, {
    title: 'Neuer Titel', params: { a: '1' }, rules: { ...ALL_FALSE_RULES, modes: ['hybrid'] },
    confirmSimilar: true, expectedManifestHash: 'h', dangerousAck: true,
  });
  assert.deepEqual(buildCapabilityPatchBody({ confirmSimilar: 'ja', dangerousAck: 'ja' }), {});
});

test('guideHtml mit open-Option bleibt maskiert und klappt sonst zu', () => {
  assert.match(guideHtml('Hinweis', { open: true }), /^<details class="pkg-guide" open><summary>/);
  assert.doesNotMatch(guideHtml('Hinweis'), /open>/);
  assert.equal(guideHtml('<b>x</b>', { open: true }).includes('<b>'), false);
});

test('guideHtml: Einleitung als Absatz, "- "-Zeilen als echte Liste, HTML maskiert', () => {
  const guide = 'Hinweise für das Anlegen:\n- Erster <b>Punkt</b>\n- Zweiter Punkt & mehr\nAbschluss ${x}';
  const html = guideHtml(guide, { open: true });
  assert.match(html, /<summary>Leitlinien \/ Hinweise<\/summary><div class="pkg-guide-body">/);
  assert.match(html, /<p class="pkg-guide-intro">Hinweise für das Anlegen:<\/p>/);
  assert.match(html, /<ul><li>Erster &lt;b&gt;Punkt&lt;\/b&gt;<\/li><li>Zweiter Punkt &amp; mehr<\/li><\/ul>/);
  assert.match(html, /<p>Abschluss \$\{x\}<\/p>/);
  assert.equal(html.includes('<pre'), false, 'kein Monospace-Pre mehr');
  assert.equal(html.includes('<b>'), false, 'kein rohes HTML aus dem Manifest');
  assert.equal(html.includes('- Erster'), false, 'keine wörtlichen Bullet-Striche');
  // Zwei getrennte Listenblöcke bleiben getrennt, leere Zeilen werden verworfen.
  const split = guideHtml('Intro:\n- a\n\n- b\nZwischentext\n- c');
  assert.match(split, /<ul><li>a<\/li><li>b<\/li><\/ul><p>Zwischentext<\/p><ul><li>c<\/li><\/ul>/);
  assert.equal(guideHtml('   ', { open: true }), '');
});

test('Paketdialog-Leitlinien: Vorlagen zeigen keinen guide-Block, Treiber schon', () => {
  const guide = 'Entscheidungen und Rückfragen';
  assert.equal(packageGuideHtml('template', guide), '', 'Vorlage: kein guide-Block im Paketdialog');
  assert.equal(packageGuideHtml('template', undefined), '');
  assert.equal(packageGuideHtml('driver', guide), guideHtml(guide), 'Treiber: Leitlinien wie bisher');
  assert.match(packageGuideHtml('driver', guide), /^<details class="pkg-guide">/);
  assert.match(packageGuideHtml('capability', guide), /<details class="pkg-guide">/, 'unbekannte Art wie Treiber');
  assert.equal(packageGuideHtml(undefined, guide), guideHtml(guide));
  assert.equal(packageGuideHtml('driver', ''), '');
  // Alt-Faehigkeit: GET config liefert weder guide noch params.
  assert.equal(packageGuideHtml('capability', undefined), '', 'fehlender guide ergibt keinen Block');
  assert.equal(paramForm({ params: [] }, {}), '', 'leere params ergeben keine Felder');
});

test('Faehigkeiten-Dialog: Legacy zeigt Hinweis statt Parameterfelder', () => {
  const legacy = capabilityQuestionsHtml({
    legacy: true,
    params: [{ key: 'host', label: 'Host' }],
    values: { host: 'alt.example' },
    allowPrivate: ['host'],
  });
  assert.match(legacy, /Fragen der Vorlage/);
  assert.ok(legacy.includes(LEGACY_CAPABILITY_HINT));
  assert.match(LEGACY_CAPABILITY_HINT, /Alt-Fähigkeit ohne gespeicherte Konfiguration/);
  assert.match(LEGACY_CAPABILITY_HINT, /Experten-Sicht bearbeiten/);
  assert.match(LEGACY_CAPABILITY_HINT, /Neuanlage nur möglich, wenn eine passende Vorlage existiert/);
  assert.equal(legacy.includes('data-param'), false, 'keine Parameterfelder bei Legacy');
  assert.equal(legacy.includes('form-grid'), false);
  assert.equal(legacy.includes('param-host'), false);

  const normal = capabilityQuestionsHtml({
    params: [{ key: 'host', label: 'Host' }],
    values: { host: 'alt.example' },
    allowPrivate: [],
  });
  assert.match(normal, /data-param="host"/);
  assert.equal(normal.includes(LEGACY_CAPABILITY_HINT), false, 'kein Legacy-Hinweis bei normaler Faehigkeit');
  assert.match(capabilityQuestionsHtml({ params: [] }), /Diese Vorlage stellt keine Fragen/);
  const src = readFileSync(join(process.cwd(), 'web', 'js', 'capabilities.js'), 'utf8');
  assert.equal(src.split('${capabilityQuestionsHtml(cfg)}').length - 1, 1, 'Bearbeiten-Dialog nutzt den Legacy-Zweig');
});

test('Paketdialoge: Vorlagen-Hinweis, kein guide-Block; Faehigkeiten-Dialog behaelt guide', () => {
  assert.match(TEMPLATE_DIALOG_HINT, /nur das Rezept/);
  assert.match(TEMPLATE_DIALOG_HINT, /legt noch keine Funktion an/);
  assert.match(TEMPLATE_DIALOG_HINT, /Seite „Fähigkeiten“/);
  assert.match(TEMPLATE_DIALOG_HINT, /Leitlinien der Vorlage gelten für diese Fähigkeit/);
  assert.match(TEMPLATE_SHELL_HINT, /Sicherheitshinweis/);
  assert.match(TEMPLATE_SHELL_HINT, /Gateway-Container/);
  assert.match(TEMPLATE_SHELL_HINT, /sicherheitskritisch/);
  assert.doesNotMatch(TEMPLATE_SHELL_HINT, /beim Anlegen|beim Installieren/);
  const packagesSrc = readFileSync(join(process.cwd(), 'web', 'js', 'packages.js'), 'utf8');
  assert.equal(packagesSrc.includes('guideHtml('), false, 'kein direkter guide-Aufruf in den Paketdialogen');
  assert.equal(packagesSrc.split('packageGuideHtml(').length - 1, 2, 'beide Paketdialoge nutzen packageGuideHtml');
  assert.match(packagesSrc, /packageGuideHtml\(m\.kind \?\? tile\?\.kind, m\.guide\)/, 'Verfuegbar-Dialog');
  assert.match(packagesSrc, /packageGuideHtml\(tile\.kind \?\? row\?\.kind, cfg\?\.guide \?\? m\.guide\)/, 'installierter Dialog');
  assert.equal(packagesSrc.split('${TEMPLATE_DIALOG_HINT}').length - 1, 2, 'Hinweis in beiden Dialogen');
  assert.match(packagesSrc, /dangerAckRequired\(preview, kindRaw\)/, 'Verfuegbar-Dialog: Art beruecksichtigt');
  assert.match(packagesSrc, /dangerAckRequired\(manifestPreview, kindRaw\)/, 'Diff-Dialog: Art beruecksichtigt');
  assert.equal(packagesSrc.includes('TEMPLATE_SHELL_HINT'), false, 'Shell-Hinweis nur ueber templateDangerHtml');
  assert.equal(packagesSrc.split('templateDangerHtml(').length - 1, 2, 'beide Paketdialoge nutzen templateDangerHtml');
  const capabilitiesSrc = readFileSync(join(process.cwd(), 'web', 'js', 'capabilities.js'), 'utf8');
  assert.equal(capabilitiesSrc.split('guideHtml(cfg.guide)').length - 1, 2, 'Faehigkeiten-Dialog zeigt guide weiterhin (default zugeklappt)');
  assert.equal(capabilitiesSrc.includes('guideHtml(cfg.guide, { open: true })'), false, 'Guide nicht mehr aufgeklappt');
});

test('Vorlagen-Paketdialog: Shell-Hinweis nur bei usesShell, dangerousItems auch ohne Shell', () => {
  setUiLanguage('de');
  const packagesSrc = readFileSync(join(process.cwd(), 'web', 'js', 'packages.js'), 'utf8');
  const availStart = packagesSrc.indexOf('const dangerHtml = isTemplate');
  const availInfo = packagesSrc.indexOf('const infoHtml =', availStart);
  assert.ok(availStart > 0 && availInfo > availStart, 'Verfuegbar-Dialog: dangerHtml gefunden');
  const availDanger = packagesSrc.slice(availStart, availInfo);
  assert.match(availDanger, /templateDangerHtml\(preview, isTemplate\)/, 'Vorlage nutzt die abgeleitete Gefahrenanzeige');
  assert.equal(availDanger.includes('TEMPLATE_SHELL_HINT'), false, 'kein direkter Shell-Hinweis im Dialog');
  assert.match(availDanger, /pkg-danger-list/, 'Treiber behalten die Gefahrenliste');
  assert.match(availDanger, /dangerItems\.map/, 'Treiber zeigen die konkreten Gefahrenpunkte');
  assert.match(packagesSrc, /dangerAckRequired\(preview, kindRaw\)/, 'Treiber-Checkbox bleibt artabhaengig');

  const diffStart = packagesSrc.indexOf('const dangerHtml = isTemplate', availInfo);
  const diffEnd = packagesSrc.indexOf('const linesHtml =', diffStart);
  assert.ok(diffStart > availInfo && diffEnd > diffStart, 'Diff-Dialog: dangerHtml gefunden');
  const diffDanger = packagesSrc.slice(diffStart, diffEnd);
  assert.match(diffDanger, /templateDangerHtml\(manifestPreview, isTemplate\)/, 'Diff-Dialog nutzt die abgeleitete Gefahrenanzeige');
  assert.equal(diffDanger.includes('TEMPLATE_SHELL_HINT'), false, 'kein direkter Shell-Hinweis im Diff-Dialog');
  assert.match(diffDanger, /nextDangers\.map/, 'Diff-Dialog: Treiber behalten die Gefahrenliste');

  assert.equal(TEMPLATE_SHELL_HINT.includes('${cap}'), false);

  // Shell-Vorlage: Shell-Hinweis und konkrete Gefahrenhinweise.
  const shellHtml = templateDangerHtml({
    dangerous: true,
    dangerousItems: ['Funktion "uptime" nutzt shell() - fuehrt Befehle im Gateway-Container aus'],
    usesShell: true,
  }, true);
  assert.match(shellHtml, /Sicherheitshinweis/);
  assert.match(shellHtml, /Gateway-Container/);
  assert.match(shellHtml, /pkg-danger-list/);
  assert.match(shellHtml, /nutzt shell\(\)/);

  // Aufgabenliste (ohne Shell): konkrete Warnung maskiert, kein Shell-Hinweis.
  const todoHtml = templateDangerHtml({
    dangerous: true,
    dangerousItems: ['Vorgang "Aufgabenliste" entfernt und ändert Todo-Einträge <script>'],
    usesShell: false,
  }, true);
  assert.match(todoHtml, /pkg-danger-list/);
  assert.match(todoHtml, /Aufgabenliste/);
  assert.match(todoHtml, /&lt;script&gt;/);
  assert.equal(todoHtml.includes('<script>'), false, 'Gefahrenhinweise werden maskiert');
  assert.equal(todoHtml.includes('Sicherheitshinweis'), false, 'kein Shell-Hinweis ohne Shell');
  assert.equal(todoHtml.includes('Gateway-Container'), false, 'kein Shell-Hinweis ohne Shell');

  // Parameterlose/andere Vorlagen ohne Shell: kein Shell-Hinweis, kein Block.
  assert.equal(templateDangerHtml({ dangerous: false, dangerousItems: [], usesShell: false }, true), '');
  assert.equal(templateDangerHtml({ dangerous: true, dangerousItems: [], usesShell: false }, true), '');
  assert.equal(
    templateDangerHtml({ dangerous: true, dangerousItems: ['x'] }, true).includes('Sicherheitshinweis'),
    false,
    'fehlendes usesShell gilt als false',
  );
  assert.equal(
    templateDangerHtml({ dangerous: true, dangerousItems: [], usesShell: 'true' }, true).includes('Sicherheitshinweis'),
    false,
    'nur echtes usesShell === true zeigt den Shell-Hinweis',
  );
  assert.match(
    templateDangerHtml({ dangerous: true, dangerousItems: [], usesShell: true }, true),
    /Sicherheitshinweis/,
    'Shell-Vorlage mit usesShell zeigt den Hinweis auch ohne Einzelpunkte',
  );
  assert.equal(
    templateDangerHtml({ dangerous: true, dangerousItems: ['x'], usesShell: true }, false),
    '',
    'Nicht-Vorlagen nutzen den Treiber-Zweig',
  );

  const capabilitiesSrc = readFileSync(join(process.cwd(), 'web', 'js', 'capabilities.js'), 'utf8');
  assert.match(
    capabilitiesSrc,
    /commandRiskHtml\(\{ commands, reasons: model\.dangerousItems, ackId: 'cap-danger-ack' \}\)/,
    'Faehigkeiten-Dialog zeigt weiterhin Befehle samt aufgeloester Namen',
  );
});

test('Paketdialog bricht lange Texte/URLs um statt horizontal zu scrollen', () => {
  const css = readFileSync(join(process.cwd(), 'web', 'css', 'style.css'), 'utf8');
  const rule = (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  };
  const body = rule('.pkg-dialog-body');
  assert.match(body, /overflow-y:\s*auto/, 'vertikales Scrollen bleibt erlaubt');
  assert.match(body, /overflow-x:\s*hidden/, 'kein horizontaler Scrollbalken');
  assert.match(body, /overflow-wrap:\s*anywhere/, 'lange Tokens umbrechen');
  assert.match(rule('.pkg-docs'), /overflow-wrap:\s*anywhere/, 'pre-Bloecke ohne horizontales Ueberlaufen');
  assert.match(rule('.form-grid > *'), /min-width:\s*0/, 'Grid-Kinder schrumpfen koennen');
});

test('CSS: URL-Eingabefelder nutzen die Basisregel fuer Text-Inputs', () => {
  const css = readFileSync(join(process.cwd(), 'web', 'css', 'style.css'), 'utf8');
  const base = css.match(/input\[type="text"\][^{]*\{[^}]*\}/)?.[0] ?? '';
  assert.match(base, /input\[type="url"\]/, 'URL-Felder erhalten Theme-Breite/Hintergrund/Rahmen/Padding/Schrift');
});

test('paramForm bleibt ueber das View-Modul verfuegbar (Vorschau-Formular)', () => {
  const html = paramForm({ params: [{ key: 'host', label: 'Host', default: 'a.example' }] }, {});
  assert.match(html, /value="a\.example"/);
});

test('paramForm: command wird als vollbreite Textarea dargestellt, Platzhalter und Hilfe bleiben', () => {
  const html = paramForm(
    {
      params: [
        {
          key: 'command',
          label: 'Shell-Befehl',
          type: 'command',
          required: true,
          placeholder: 'z. B. cat /proc/uptime',
          help: 'Läuft im Container.',
        },
      ],
    },
    { command: 'df -h / && echo "<ok>"' }
  );
  assert.match(html, /<div class="field span-full">/);
  assert.match(html, /<textarea id="param-command" data-param="command" rows="3" class="mono" placeholder="z\. B\. cat \/proc\/uptime" data-single-line>/);
  assert.match(html, />df -h \/ &amp;&amp; echo &quot;&lt;ok&gt;&quot;<\/textarea>/);
  assert.equal(html.includes('<input'), false, 'command nutzt kein einzeiliges input');
  assert.match(html, /class="help" data-help="Läuft im Container\."/);
  const empty = paramForm(
    { params: [{ key: 'command', label: 'Shell-Befehl', type: 'command', placeholder: 'z. B. cat /proc/uptime' }] },
    {}
  );
  assert.match(empty, /placeholder="z\. B\. cat \/proc\/uptime"/);
});

test('paramForm: beschreibungsartige Textfelder als Textarea, andere Textfelder mit Werte-Titel', () => {
  assert.equal(isLongTextParam({ key: 'description', label: 'Beschreibung', type: 'text' }), true);
  assert.equal(isLongTextParam({ key: 'url_description', label: 'URL' }), true);
  assert.equal(isLongTextParam({ key: 'host', label: 'Host', type: 'text' }), false);
  assert.equal(isLongTextParam({ key: 'description', label: 'Beschreibung', type: 'text', secret: true }), false);
  const html = paramForm(
    {
      params: [
        { key: 'description', label: 'Beschreibung', type: 'text', placeholder: 'z. B. System-Uptime in Tagen abfragen' },
        { key: 'host', label: 'Host', type: 'text', default: 'a.example' },
      ],
    },
    { description: 'System-/Host-Uptime des Kernels in Tagen (im Container nicht zwingend die Gateway-Laufzeit)' }
  );
  assert.match(html, /<div class="field span-full"><div class="field-head"><label for="param-description">Beschreibung<\/label><\/div><textarea id="param-description" data-param="description" rows="2" class="plain" placeholder="z\. B\. System-Uptime in Tagen abfragen" data-single-line>System-\/Host-Uptime/);
  assert.match(html, /<div class="field"><div class="field-head"><label for="param-host">Host<\/label><\/div><input id="param-host" data-param="host" type="text" placeholder="a\.example" value="a\.example" title="a\.example">/);
});

test('paramForm: multiline-Textarea ohne data-single-line, maxlength 2000, Umbrueche und Hilfe bleiben', () => {
  assert.equal(MULTILINE_PARAM_MAX_LENGTH, 2000);
  assert.equal(isMultilineParam({ key: 'hybrid_prompt', type: 'text', multiline: true }), true);
  assert.equal(isMultilineParam({ key: 'hybrid_prompt', type: 'text', multiline: false }), false);
  assert.equal(isMultilineParam({ key: 'p', type: 'text', multiline: true, secret: true }), false);
  assert.equal(isMultilineParam({ key: 'p', type: 'password', multiline: true }), false);
  assert.equal(isMultilineParam({ key: 'p', type: 'command', multiline: true }), false);
  assert.equal(isMultilineParam(null), false);

  const value = 'Zeile eins\nZeile zwei\n\nEnde <x>';
  const html = paramForm(
    {
      params: [
        {
          key: 'hybrid_prompt',
          label: 'Hybrid-Prompt',
          type: 'text',
          required: true,
          multiline: true,
          showWhenMode: 'hybrid',
          placeholder: 'Prompt-Text',
          help: 'Nur bei Hybrid.',
        },
      ],
    },
    { hybrid_prompt: value },
  );
  assert.match(html, /<div class="field span-full" data-show-when-mode-field="hybrid">/);
  assert.match(html, /<textarea id="param-hybrid_prompt" data-param="hybrid_prompt" rows="5" class="plain" maxlength="2000" placeholder="Prompt-Text" data-show-when-mode="hybrid" data-required="1">/);
  assert.equal(html.includes('data-single-line'), false, 'multiline ist nicht einzeilig markiert');
  assert.match(html, />Zeile eins\nZeile zwei\n\nEnde &lt;x&gt;<\/textarea>/);
  assert.match(html, /class="help" data-help="Nur bei Hybrid\."/);
  assert.match(html, new RegExp(HYBRID_SENDER_HINT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(html.includes('data-required="1"'), true);

  // multiline hat Vorrang vor der description-Heuristik.
  const description = paramForm(
    { params: [{ key: 'description', label: 'Beschreibung', type: 'text', multiline: true }] },
    { description: 'a\nb' },
  );
  assert.match(description, /rows="5" class="plain" maxlength="2000"/);
  assert.equal(description.includes('data-single-line'), false);
});

test('singleLineValue normalisiert Zeilenumbrueche fuer einzeilige Felder', () => {
  assert.equal(singleLineValue('echo a\nrm -rf /'), 'echo a rm -rf /');
  assert.equal(singleLineValue('a\r\nb\rc'), 'a b c');
  assert.equal(singleLineValue(''), '');
  assert.equal(singleLineValue(undefined), '');
  assert.equal(singleLineValue(42), '42');
});

test('templateDescriptionHtml zeigt manifest.description mit Fallback summary, maskiert und Legacy-sicher', () => {
  const desc = templateDescriptionHtml({
    manifest: { description: 'Shell-Aufrufe: <b>Beschreibung</b>', summary: 'Kurz' },
  });
  assert.match(desc, /^<p class="field-help pkg-template-desc">/);
  assert.ok(desc.includes('Shell-Aufrufe: &lt;b&gt;Beschreibung&lt;/b&gt;'));
  assert.equal(desc.includes('<b>'), false);
  const fallback = templateDescriptionHtml({ manifest: { summary: 'Nur Kurzfassung' } });
  assert.ok(fallback.includes('Nur Kurzfassung'));
  assert.equal(templateDescriptionHtml({ manifest: { description: '   ', summary: 'Kurz' } }), '');
  assert.equal(templateDescriptionHtml({ manifest: { description: 42 } }), '');
  assert.equal(templateDescriptionHtml({ manifest: {} }), '');
  assert.equal(templateDescriptionHtml({ legacy: true, manifest: { id: 'alt', functions: [] } }), '');
  assert.equal(templateDescriptionHtml(null), '');
  const src = readFileSync(join(process.cwd(), 'web', 'js', 'capabilities.js'), 'utf8');
  assert.equal(src.split('${templateHeadHtml(').length - 1, 2, 'Create- und Bearbeiten-Dialog zeigen den Vorlagen-Kopf');
});

test('templateHeadHtml: Name/Version optional, Beschreibung im Kopfblock, Legacy-sicher', () => {
  const cfg = { manifest: { description: 'Kurzbeschreibung <x>', summary: 'Kurz' } };
  const withMeta = templateHeadHtml(cfg, { name: 'Shell <Vorlage>', version: '1.2.3' });
  assert.match(withMeta, /^<div class="cap-template-head">/);
  assert.match(withMeta, /Vorlage: <strong>Shell &lt;Vorlage&gt;<\/strong> · v1\.2\.3/);
  assert.match(withMeta, /<p class="field-help pkg-template-desc">Kurzbeschreibung &lt;x&gt;<\/p>/);
  assert.equal(withMeta.includes('<x>'), false);
  assert.equal(templateHeadHtml(cfg, { name: 'Nur Name' }).includes('· v'), false, 'ohne Version kein v-Suffix');
  assert.equal(templateHeadHtml(cfg, { name: 'Nur Name', version: '  ' }).includes('· v'), false);
  assert.equal(templateHeadHtml({ legacy: true, manifest: { id: 'alt', functions: [] } }), '');
  assert.equal(templateHeadHtml(null), '');
});


// ---- Shell-Befehl: Warnbox, Parameter-Scope, Create-Ack ----

test('commandRiskHtml: vollstaendiger Befehl, alt -> neu, alles HTML-maskiert', () => {
  const html = commandRiskHtml({
    commands: [{ name: 'cmd_run', command: `echo "<b>&'"` }],
    reasons: ['Funktion "cmd_run" nutzt shell()'],
  });
  assert.match(html, /<code>echo &quot;&lt;b&gt;&amp;&#39;&quot;<\/code>/);
  assert.match(html, /id="cap-danger-ack"/);
  assert.match(html, /shell\(\)/);
  assert.equal(html.includes('<b>'), false);

  const changed = commandRiskHtml({
    changes: [{ name: 'cmd_run', from: 'df -h', to: 'df -h -P' }],
    ackId: 'cap-command-ack',
  });
  assert.match(changed, /<code>df -h<\/code> → <code>df -h -P<\/code>/);
  assert.match(changed, /id="cap-command-ack"/);
  assert.equal(changed.includes('alt'), false);
});

test('Parameter-Scope: capability-only Parameter werden fuer Vorlagen gefiltert', () => {
  assert.equal(isCapabilityOnlyParam({ key: 'command', type: 'command' }), true);
  assert.equal(isCapabilityOnlyParam({ key: 'description', type: 'text', scope: 'capability' }), true);
  assert.equal(isCapabilityOnlyParam({ key: 'host', type: 'text' }), false);
  assert.equal(isCapabilityOnlyParam(null), false);
  const list = templateParamList([
    { key: 'host' },
    { key: 'description', scope: 'capability' },
    { key: 'command', type: 'command' },
  ]) as { key?: string }[];
  assert.deepEqual(list.map((p) => p.key ?? ''), ['host']);
});

test('Portainer-Manifest: alle Verbindungsparameter sind Faehigkeits-Parameter (Template-Dialog blendet aus)', () => {
  const manifest = JSON.parse(
    readFileSync(join(process.env.PACKAGES_DIR ?? '../packages', 'de/portainer/manifest.json'), 'utf8')
  ) as {
    params: { key: string; type?: string; scope?: string; default?: string; placeholder?: string; secret?: boolean }[];
    httpConnections: { name: string; baseUrl: string; allowPrivate?: boolean }[];
  };
  const templateParams = templateParamList(manifest.params) as { key: string }[];
  assert.deepEqual(templateParams.map((p) => p.key), [], 'Vorlagen-Dialog zeigt keine Portainer-Parameter');
  const base = manifest.params.find((p) => p.key === 'base_url')!;
  assert.equal(base.type, 'url');
  assert.equal(base.scope, 'capability');
  const key = manifest.params.find((p) => p.key === 'api_key')!;
  assert.equal(key.secret, true);
  assert.equal(key.scope, 'capability');
  const endpoint = manifest.params.find((p) => p.key === 'endpoint_id')!;
  assert.equal(endpoint.scope, 'capability');
  const conn = manifest.httpConnections.find((c) => c.name === '${cap}_api')!;
  assert.equal(Object.hasOwn(conn, 'allowPrivate'), false, 'kein allowPrivate im Manifest');
  const html = paramForm({ params: manifest.params }, {});
  assert.match(html, /data-param="base_url"[^>]*type="url"/);
  assert.match(html, /data-lan-param="base_url"> Ziel liegt im lokalen Netz/);
  assert.match(html, /data-param="api_key"[^>]*type="password"/);
  assert.match(html, /data-param="endpoint_id"/);
  assert.match(html, /id="param-endpoint_id"[^>]*placeholder="1"[^>]*value="1"/);
});

test('capabilityPreviewModel: commands werden abgebildet; Create-Body dangerousAck nur explizit', () => {
  const model = capabilityPreviewModel({
    ok: true,
    dangerous: true,
    dangerousItems: ['nutzt shell()'],
    commands: [{ name: 'speicher_run', command: 'df -h' }],
  });
  assert.equal(model.dangerous, true);
  assert.deepEqual(model.commands, [{ name: 'speicher_run', command: 'df -h' }]);
  assert.deepEqual(capabilityPreviewModel({ ok: true }).commands, []);

  assert.deepEqual(
    buildCapabilityCreateBody({ templateId: 't', title: 'X', params: { command: 'df -h' }, dangerousAck: true }),
    { templateId: 't', title: 'X', params: { command: 'df -h' }, dangerousAck: true }
  );
  assert.deepEqual(
    buildCapabilityCreateBody({ templateId: 't', title: 'X', dangerousAck: 'ja' }),
    { templateId: 't', title: 'X', params: {} }
  );
});

// ---- Beispiele, Funktionsauswahl, freie URL-Felder ----

const EXAMPLE_PARAMS = [
  { key: 'url', label: 'URL', type: 'url', default: 'https://example.com' },
  { key: 'ip_url', label: 'IP-URL', type: 'url', default: 'https://ifconfig.me/all.json' },
  { key: 'label', label: 'Label', default: 'IP' },
  { key: 'secret', label: 'Geheim', type: 'password', secret: true },
];
const EXAMPLE_FUNCTIONS = [
  { name: '${cap}_abruf', description: 'Abruf', params: ['url'] },
  { name: '${cap}_ip', description: 'IP', params: ['ip_url', 'label'] },
];
const EXAMPLE_RULES = { write: false, confirm: true, internet: true, shell: false };

test('emptyFormState: startet leer, uebernimmt nur URL/Secret aus values, alle Funktionen, Regeln Template-Default', () => {
  const params = [
    { key: 'url', label: 'URL', type: 'url', default: 'https://example.com' },
    { key: 'secret', label: 'Geheim', type: 'password', secret: true },
    { key: 'endpoint_id', label: 'Endpoint', default: '1' },
    { key: 'triggers', label: 'Ausloeser', default: 'alt' },
  ];
  const state = emptyFormState({
    params,
    functions: EXAMPLE_FUNCTIONS,
    templateRules: EXAMPLE_RULES,
    values: { url: 'https://from-cfg', secret: 'tok', endpoint_id: '9', triggers: 'x' },
    allowPrivate: ['url'],
  });
  assert.equal(state.title, '');
  assert.equal(state.params.url, 'https://from-cfg', 'URL aus values uebernommen');
  assert.equal(state.params.secret, 'tok', 'Secret aus values uebernommen');
  assert.equal(state.params.endpoint_id, '', 'Nicht-URL/Secret startet leer');
  assert.equal(state.params.triggers, '', 'Vorgabewert wird nicht still angewendet');
  assert.deepEqual(state.functions, ['${cap}_abruf', '${cap}_ip'], 'alle Funktionen an');
  assert.equal(state.rules.write, false);
  assert.equal(state.rules.internet, true);
  assert.deepEqual(state.rules.modes, ['deterministic']);
  assert.deepEqual(state.allowPrivate, ['url'], 'LAN-Haken nur fuer URL-Felder erhalten');

  const empty = emptyFormState({
    params,
    functions: EXAMPLE_FUNCTIONS,
    templateRules: EXAMPLE_RULES,
    values: { url: '', secret: '' },
  });
  assert.equal(empty.params.url, '');
  assert.equal(empty.params.secret, '');
  assert.deepEqual(empty.allowPrivate, []);
});

test('exampleFormState: URL/Secret/LAN erhalten, triggers aus Beispiel, Regeln clamp, keine Fallbacks', () => {
  const params = [
    ...EXAMPLE_PARAMS,
    { key: 'triggers', label: 'Ausloeser', default: 'alt' },
  ];
  const templateRules = { ...EXAMPLE_RULES, modes: ['deterministic', 'hybrid'] as RuleMode[] };
  const example = {
    id: 'eigene-url',
    label: 'Eigene URL',
    title: 'Eigene URL',
    params: {
      url: 'https://jsonplaceholder.typicode.com/todos/1',
      triggers: 'eigene, url',
      secret: 'nie-aus-beispiel',
    },
    rules: { write: false, confirm: true, internet: true, modes: ['hybrid'] },
    functions: ['${cap}_abruf'],
  };
  const current = {
    params: {
      url: 'http://192.168.1.10/old',
      ip_url: 'http://192.168.1.10/ip',
      label: 'Eigener Wert',
      secret: 'getipptes-secret',
      triggers: 'alt',
    },
    allowPrivate: ['url', 'ip_url'],
  };
  const applied = exampleFormState({
    params,
    functions: EXAMPLE_FUNCTIONS,
    templateRules,
    example,
    current,
  });
  assert.equal(applied.title, 'Eigene URL');
  assert.equal(applied.params.url, 'https://jsonplaceholder.typicode.com/todos/1', 'URL aus Beispiel');
  assert.equal(applied.params.ip_url, 'http://192.168.1.10/ip', 'URL ohne Beispiel behaelt aktuellen Wert');
  assert.equal(applied.params.label, 'IP', 'sonstiger Parameter ohne Beispiel nutzt Manifest-Default');
  assert.equal(applied.params.triggers, 'eigene, url', 'triggers kommt aus ex.params');
  assert.equal(applied.params.secret, 'getipptes-secret', 'Secret bleibt aktueller Feldwert, nie aus Beispiel');
  assert.deepEqual(applied.allowPrivate, ['url', 'ip_url'], 'LAN-Haken bleiben erhalten');
  assert.deepEqual(applied.functions, ['${cap}_abruf']);
  assert.equal(applied.rules.internet, true);
  assert.equal(applied.rules.write, false);
  assert.deepEqual(applied.rules.modes, ['deterministic', 'hybrid'], 'Beispiel-Regeln werden auf die Vorlage geklemmt');

  const withoutExample = exampleFormState({
    params,
    functions: EXAMPLE_FUNCTIONS,
    templateRules,
    example: null,
    current: { params: { url: 'http://keep', secret: 's', ip_url: 'http://ip' }, allowPrivate: ['url'] },
  });
  assert.equal(withoutExample.title, '');
  assert.equal(withoutExample.params.url, 'http://keep', 'ohne Beispiel bleibt aktueller URL-Wert');
  assert.equal(withoutExample.params.ip_url, 'http://ip');
  assert.equal(withoutExample.params.secret, 's');
  assert.equal(withoutExample.params.label, 'IP');
  assert.equal(withoutExample.params.triggers, 'alt');
  assert.deepEqual(withoutExample.allowPrivate, ['url']);
  assert.deepEqual(withoutExample.functions, ['${cap}_abruf', '${cap}_ip'], 'ohne Beispiel alle Funktionen');

  const unknownFunctions = exampleFormState({
    params,
    functions: EXAMPLE_FUNCTIONS,
    templateRules,
    example: { ...example, functions: ['gibt_es_nicht'] },
    current: { params: {}, allowPrivate: [] },
  });
  assert.deepEqual(unknownFunctions.functions, ['${cap}_abruf', '${cap}_ip'], 'unbekannte Funktionen werden ignoriert');
});

test('paramForm: url-Parameter mit type=url und LAN-Checkbox, Vorgabe aus allowPrivate', () => {
  const html = paramForm({ params: EXAMPLE_PARAMS }, {}, { allowPrivate: ['url'] });
  assert.match(html, /id="param-url"[^>]*type="url"/);
  assert.match(html, /data-lan-param="url" checked> Ziel liegt im lokalen Netz/);
  assert.match(html, /data-lan-param="ip_url"> Ziel liegt im lokalen Netz/);
  const ipField = html.split('<div class="field">').find((f) => f.includes('param-ip_url')) ?? '';
  assert.doesNotMatch(ipField, /checked/, 'LAN-Vorgabe aus');
  const labelField = html.split('<div class="field">').find((f) => f.includes('param-label')) ?? '';
  assert.equal(labelField.includes('data-lan-param'), false, 'nur url-Parameter haben die LAN-Checkbox');
});

test('Body-Builder: Create und PATCH fuehren functions und allowPrivate durch', () => {
  const create = buildCapabilityCreateBody({
    templateId: 'tpl',
    title: 'Abruf',
    params: { url: 'http://192.168.1.10' },
    functions: ['${cap}_abruf'],
    allowPrivate: ['url'],
  });
  assert.deepEqual(create.functions, ['${cap}_abruf']);
  assert.deepEqual(create.allowPrivate, ['url']);
  assert.deepEqual(buildCapabilityCreateBody({ templateId: 't', title: 'x' }).functions, undefined);

  const patch = buildCapabilityPatchBody({
    title: 'Abruf',
    params: { url: 'http://192.168.1.10' },
    functions: ['${cap}_abruf'],
    allowPrivate: [],
  });
  assert.deepEqual(patch.functions, ['${cap}_abruf']);
  assert.deepEqual(patch.allowPrivate, [], 'leere LAN-Liste wird ausdruecklich gesendet');
  assert.deepEqual(buildCapabilityPatchBody({ title: 'x' }).allowPrivate, undefined);
});

test('capabilityPreviewModel: Verbindungen mit URL/LAN und urlChanges abgebildet und angezeigt', () => {
  const preview = capabilityPreviewModel({
    ok: true,
    functions: ['abruf_test_abruf'],
    httpConnections: ['abruf_test_url'],
    connections: [
      { name: 'abruf_test_url', baseUrl: 'http://192.168.1.10/x', allowPrivate: true },
      { name: 'abruf_test_ip', baseUrl: 'https://ifconfig.me/all.json', allowPrivate: false },
    ],
    urlChanges: [{ name: 'abruf_test_url', from: 'https://example.com/a', to: 'https://example.com/b' }],
  });
  assert.deepEqual(preview.connections, [
    { name: 'abruf_test_url', baseUrl: 'http://192.168.1.10/x', allowPrivate: true },
    { name: 'abruf_test_ip', baseUrl: 'https://ifconfig.me/all.json', allowPrivate: false },
  ]);
  assert.deepEqual(preview.urlChanges, [
    { name: 'abruf_test_url', from: 'https://example.com/a', to: 'https://example.com/b' },
  ]);
  const lines = previewCreateLines(preview);
  assert.ok(lines.includes('Verbindung „abruf_test_url“: http://192.168.1.10/x · LAN'));
  assert.ok(lines.includes('Verbindung „abruf_test_ip“: https://ifconfig.me/all.json'));
  const urlOnly = previewCreateLines(capabilityPreviewModel({ ok: true, httpConnections: ['alt'] }));
  assert.deepEqual(urlOnly, ['Verbindung „alt“'], 'Fallback ohne connections bleibt');
});

test('commandRiskHtml: URL-Aenderung alt -> neu, ohne Befehle kein Shell-Befehl-Text', () => {
  const html = commandRiskHtml({
    urlChanges: [{ name: 'abruf_test_url', from: 'http://192.168.1.10/a', to: 'http://192.168.1.10/b' }],
    reasons: ['HTTP-Verbindung "abruf_test_url" darf ins private Netz'],
    ackId: 'cap-command-ack',
  });
  assert.match(html, /<code>http:\/\/192\.168\.1\.10\/a<\/code> → <code>http:\/\/192\.168\.1\.10\/b<\/code>/);
  assert.match(html, /id="cap-command-ack"/);
  assert.equal(/Shell-Befehl/.test(html), false, 'ohne Befehle kein Shell-Befehl-Text');
  assert.match(html, /Bestätigung erforderlich/);
  const withCommand = commandRiskHtml({
    commands: [{ name: 'cmd_run', command: 'uptime' }],
    urlChanges: [{ name: 'conn', from: 'a', to: 'b' }],
  });
  assert.match(withCommand, /Shell-Befehl/);
  assert.match(withCommand, /<code>a<\/code> → <code>b<\/code>/);
});

test('capabilityAckSignature: URL-/LAN-Aenderung aendert die Signatur, gleicher Stand bleibt gleich', () => {
  const base = {
    commands: [{ name: 'run', command: 'uptime' }],
    connections: [{ name: 'conn', baseUrl: 'https://example.com', allowPrivate: false }],
    dangerousItems: ['shell()'],
  };
  const sig = capabilityAckSignature(base);
  assert.equal(capabilityAckSignature({ ...base }), sig);
  const urlChanged = capabilityAckSignature({
    ...base,
    connections: [{ name: 'conn', baseUrl: 'https://example.org', allowPrivate: false }],
  });
  assert.notEqual(urlChanged, sig, 'URL-Wechsel darf alten Ack nicht ueberleben');
  const lanChanged = capabilityAckSignature({
    ...base,
    connections: [{ name: 'conn', baseUrl: 'https://example.com', allowPrivate: true }],
  });
  assert.notEqual(lanChanged, sig, 'LAN-Haken aendert die Signatur');
  const dangerChanged = capabilityAckSignature({ ...base, dangerousItems: ['shell()', 'LAN'] });
  assert.notEqual(dangerChanged, sig);
});

test('Faehigkeiten-UI: Beispiel-Dropdown, Funktionen, LAN-Feld, PATCH-urlChanges verdrahtet', () => {
  const src = readFileSync(join(process.cwd(), 'web', 'js', 'capabilities.js'), 'utf8');
  assert.match(src, /data-example-select/);
  assert.match(src, /capabilities\.example\.note/);
  assert.match(src, /exampleFormState\(/);
  assert.match(src, /emptyFormState\(/);
  assert.match(src, /hasLosableValues\(/);
  assert.match(src, /data-fn-check/);
  assert.equal(src.includes('visibleParamKeys'), false, 'keine Funktions-Sichtbarkeitsfilterung mehr');
  assert.match(src, /data-lan-param/);
  assert.match(src, /allowPrivate: collectAllowPrivate\(body\)/);
  assert.match(src, /urlChanges: serverUrlChanges/);
  assert.match(src, /capabilityAckSignature\(/);
  assert.equal(src.includes('dangerSig === sig'), true);
});

test('testRunSectionHtml: nur bei ok und Befehlen, deaktiviert ohne Haken, Name bei mehreren', () => {
  assert.equal(testRunSectionHtml({ ok: false, commands: [{ name: 'a', command: 'echo' }] }), '');
  assert.equal(testRunSectionHtml({ ok: true, commands: [] }), '');
  assert.equal(testRunSectionHtml(null), '');
  assert.equal(testRunButtonLabel(1, 'run'), 'Befehl testweise ausführen');
  assert.equal(testRunButtonLabel(2, 'run'), 'Befehl testweise ausführen (run)');

  const one = testRunSectionHtml({ ok: true, commands: [{ name: 'run', command: 'echo <x>' }] });
  assert.match(one, /<h4>Testlauf<\/h4>/);
  assert.match(one, /Führt den Befehl jetzt wirklich im Gateway-Container aus\. Änderungen, die er vornimmt, bleiben bestehen\. Angelegt wird nichts\./);
  assert.match(one, /<button[^>]*data-test-run="0"[^>]* disabled>Befehl testweise ausführen<\/button>/);
  assert.match(one, /Erst die Bestätigung oben setzen\./);
  assert.match(one, /id="cap-testrun-result"/);

  const acked = testRunSectionHtml({ ok: true, commands: [{ name: 'run', command: 'echo hi' }] }, { ackChecked: true });
  assert.doesNotMatch(acked, /data-test-run="0" disabled/);
  assert.match(acked, /id="cap-testrun-hint"[^>]* hidden/);

  const many = testRunSectionHtml(
    { ok: true, commands: [{ name: 'eins', command: 'echo 1' }, { name: 'zwei', command: 'echo 2' }] },
    { ackChecked: true },
  );
  assert.match(many, /data-test-run="0"[^>]*>Befehl testweise ausführen \(eins\)<\/button>/);
  assert.match(many, /data-test-run="1"[^>]*>Befehl testweise ausführen \(zwei\)<\/button>/);
});

test('capabilityPreviewModel erkennt Hybrid-Aktion (Modus/Trigger/Prompt), deterministisch ohne hybrid', () => {
  const hybrid = capabilityPreviewModel({
    ok: true,
    actions: [
      { name: 'hybrid_a', mode: 'hybrid', trigger_phrases: ['erster auslöser', 'zweiter'], system_prompt: 'Prompt {assistant_name}' },
    ],
  });
  assert.deepEqual(hybrid.hybrid, {
    name: 'hybrid_a',
    triggers: ['erster auslöser', 'zweiter'],
    trigger: 'erster auslöser',
    systemPrompt: 'Prompt {assistant_name}',
  });
  assert.equal(capabilityPreviewModel({ ok: true, actions: [{ name: 'det', mode: 'deterministic' }] }).hybrid, null);
  assert.equal(capabilityPreviewModel(null).hybrid, null);
});

test('testRunButtonLabel/testRunSectionHtml Hybrid: Testfrage-Feld, Hinweis, Label; deterministisch unveraendert', () => {
  assert.equal(testRunButtonLabel(1, 'run', true), 'Befehl testweise ausführen + Hybrid-Antwort');
  assert.equal(testRunButtonLabel(2, 'run', true), 'Befehl testweise ausführen + Hybrid-Antwort (run)');
  assert.equal(testRunButtonLabel(1, 'run', false), 'Befehl testweise ausführen');

  const model = capabilityPreviewModel({
    ok: true,
    commands: [{ name: 'hybrid_run', command: 'echo <x>' }],
    actions: [{ name: 'hybrid', mode: 'hybrid', trigger_phrases: ['erster <auslöser>'] }],
  });
  const html = testRunSectionHtml(model);
  assert.match(html, /<button[^>]*data-test-run="0"[^>]* disabled>Befehl testweise ausführen \+ Hybrid-Antwort<\/button>/);
  assert.match(html, /Testfrage für die Hybrid-Formulierung/);
  assert.match(html, /id="cap-testrun-question"[^>]*maxlength="500"[^>]*placeholder="erster &lt;auslöser&gt;"/);
  assert.match(html, /Leer = erster Auslöser\. Befehlsausgabe und Testfrage gehen an den LLM-Anbieter – keine Secrets/);
  assert.match(html, /Hybrid: Der Testlauf führt den Befehl einmal aus und lässt die Ausgabe vom LLM als Antwort formulieren\./);

  const det = testRunSectionHtml({ ok: true, commands: [{ name: 'det_run', command: 'echo hi' }], hybrid: null }, { ackChecked: true });
  assert.match(det, /data-test-run="0"[^>]*>Befehl testweise ausführen<\/button>/);
  assert.doesNotMatch(det, /cap-testrun-question/);
  assert.doesNotMatch(det, /Hybrid-Antwort/);
});

test('testRunResultHtml Hybrid: Rohausgabe plus formulierte Antwort (escaped), Fallback-Hinweis, generischer Fehler', () => {
  const ok = testRunResultHtml({
    name: 'hybrid_run',
    command: 'echo <b>',
    ok: true,
    output: '<b>roh</b>',
    error: '',
    durationMs: 4,
    hybrid: {
      attempted: true,
      ok: true,
      fallback: false,
      testQuestion: '<frage>',
      answer: '<script>alert(1)</script>\nZeile 2',
      durationMs: 3,
    },
  });
  assert.match(ok, /Das hier wurde ausgeführt:/);
  assert.match(ok, /<pre class="preview-result">&lt;b&gt;roh&lt;\/b&gt;<\/pre>/);
  assert.match(ok, /<h4>So antwortet der Assistent \(Hybrid\):<\/h4>/);
  assert.match(ok, /Testfrage: &lt;frage&gt;/);
  assert.match(ok, /<pre class="preview-result">&lt;script&gt;alert\(1\)&lt;\/script&gt;\nZeile 2<\/pre>/);
  assert.equal(ok.includes('<script>'), false, 'Antwort escaped');

  const fallback = testRunResultHtml({
    command: 'echo roh',
    ok: true,
    output: 'roh',
    error: '',
    hybrid: { attempted: true, ok: true, fallback: true, testQuestion: 'q', answer: 'roh', durationMs: 1 },
  });
  assert.match(fallback, /LLM nicht erreichbar – unveränderte Ausgabe/);
  assert.match(fallback, /<pre class="preview-result">roh<\/pre>/);

  const failed = testRunResultHtml({
    command: 'echo roh',
    ok: true,
    output: 'roh',
    error: '',
    hybrid: { attempted: true, ok: false, fallback: false, testQuestion: 'q', answer: '', durationMs: 1, error: 'Providertext' },
  });
  assert.match(failed, /Hybrid-Formulierung fehlgeschlagen\./);
  assert.equal(failed.includes('Providertext'), false, 'kein Providertext');
  assert.match(failed, /<pre class="preview-result error-text">Hybrid-Formulierung fehlgeschlagen\.<\/pre>/);

  const notAttempted = testRunResultHtml({
    command: 'false',
    ok: false,
    output: '',
    error: 'Exit-Code 1',
    hybrid: { attempted: false, ok: false, fallback: false, testQuestion: 'q', answer: '', durationMs: 0 },
  });
  assert.doesNotMatch(notAttempted, /So antwortet der Assistent/);
  assert.match(notAttempted, /Fehlgeschlagen: Exit-Code 1/);
});

test('testRunResultHtml: Erfolg, keine Ausgabe, Fehler, HTTP-Fehler, alles escaped', () => {
  const ok = testRunResultHtml({
    name: 'run',
    command: 'echo <b>',
    ok: true,
    output: '<script>alert(1)</script>',
    error: '',
    durationMs: 3,
  });
  assert.match(ok, /Das hier wurde ausgeführt:/);
  assert.match(ok, /<pre class="preview-result">echo &lt;b&gt;<\/pre>/);
  assert.match(ok, /Ergebnis:/);
  assert.match(ok, /<pre class="preview-result">&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/pre>/);
  assert.equal(ok.includes('<script>'), false);

  const empty = testRunResultHtml({ command: 'true', ok: true, output: '', error: '' });
  assert.match(empty, /<pre class="preview-result">\(keine Ausgabe\)<\/pre>/);

  const failed = testRunResultHtml({ command: 'false', ok: false, output: '', error: 'Exit-Code 1: <kaputt>' });
  assert.match(failed, /Fehlgeschlagen: Exit-Code 1: &lt;kaputt&gt;/);
  assert.equal(failed.includes('<kaputt>'), false);

  const http = testRunResultHtml({ httpError: true, command: 'x', error: '<b>kaputt</b>' });
  assert.match(http, /<pre class="preview-result error-text">&lt;b&gt;kaputt&lt;\/b&gt;<\/pre>/);
  assert.equal(testRunResultHtml(null), '');
});

test('capabilityPreviewModel: testableFunctions werden abgebildet, fehlend = leer', () => {
  const model = capabilityPreviewModel({
    ok: true,
    testableFunctions: [
      { name: 'portainer_status', title: 'Container-Status', description: 'Listet Container' },
      { name: '' },
      { title: 'ohne Name' },
    ],
  });
  assert.deepEqual(model.testableFunctions, [
    { name: 'portainer_status', title: 'Container-Status', description: 'Listet Container' },
  ]);
  assert.deepEqual(capabilityPreviewModel({ ok: true }).testableFunctions, []);
  assert.deepEqual(capabilityPreviewModel(null).testableFunctions, []);
});

test('connectionTestSectionHtml: nur bei ok+testableFunctions, Select/Button/Hinweis, Escaping', () => {
  assert.equal(connectionTestSectionHtml({ ok: false, testableFunctions: [{ name: 'a' }] }), '');
  assert.equal(connectionTestSectionHtml({ ok: true }), '');
  assert.equal(connectionTestSectionHtml({ ok: true, testableFunctions: [] }), '');
  assert.equal(connectionTestSectionHtml(null), '');

  const html = connectionTestSectionHtml({
    ok: true,
    commands: [],
    testableFunctions: [
      { name: 'portainer_status', title: 'Container <Status>', description: 'desc' },
      { name: 'portainer_health' },
    ],
  });
  assert.match(html, /<h4>Verbindung testen<\/h4>/);
  assert.match(html, /Führt eine reine Lese-Anfrage \(GET\) mit den aktuellen Formularwerten aus, ohne etwas zu speichern\./);
  assert.match(html, /<label for="cap-connection-test-function">Testziel \(Funktion\)<\/label>/);
  assert.match(html, /Testet die aktuell eingetragenen Formularwerte mit der gewählten Funktion \(nur lesend\/GET\)\./);
  assert.match(html, /<select id="cap-connection-test-function"[^>]*>/);
  assert.match(html, /<option value="portainer_status" selected>portainer_status<\/option>/);
  assert.match(html, /<option value="portainer_health">portainer_health<\/option>/);
  assert.equal(html.includes('Container &lt;Status&gt;'), false, 'kurzer Funktionsname statt Titel');
  assert.match(html, /<button id="cap-connection-test-go"[^>]*>Verbindung testen<\/button>/);
  assert.match(html, /id="cap-connection-test-result"/);
  assert.equal(html.includes('<Status>'), false, 'Titel escaped');

  const picked = connectionTestSectionHtml(
    { ok: true, testableFunctions: [{ name: 'a' }, { name: 'b' }] },
    { selected: 'b' },
  );
  assert.match(picked, /<option value="b" selected>b<\/option>/);
  assert.doesNotMatch(picked, /<option value="a" selected>/);
});

test('connectionTestResultHtml: OK-Zeile, Output escaped, Fehlercodes DE/EN, Fallback error.message', () => {
  const ok = connectionTestResultHtml({
    ok: true,
    functionName: 'portainer_status',
    output: '<script>alert(1)</script>\nfertig',
    durationMs: 12,
  });
  assert.match(ok, /<p>OK · portainer_status · 12 ms<\/p>/);
  assert.match(ok, /<pre class="preview-result">&lt;script&gt;alert\(1\)&lt;\/script&gt;\nfertig<\/pre>/);
  assert.equal(ok.includes('<script>'), false, 'Output escaped');

  const empty = connectionTestResultHtml({ ok: true, functionName: 'f', output: '', durationMs: 0 });
  assert.match(empty, /<pre class="preview-result">\(keine Ausgabe\)<\/pre>/);

  const codes = [
    'lan_or_ssrf_blocked', 'auth_failed', 'not_found', 'http_status', 'timeout',
    'dns_failed', 'unreachable', 'connection_not_bound', 'function_not_testable', 'dangerous_ack',
  ];
  try {
    for (const code of codes) {
      setUiLanguage('de');
      const de = connectionTestResultHtml({ ok: false, functionName: 'f', error: { code, message: 'roh' } });
      assert.match(de, /<pre class="preview-result error-text">/);
      assert.notEqual(de, '<pre class="preview-result error-text">roh</pre>', `${code} DE uebersetzt`);
      assert.equal(de.includes('roh'), false, `${code} DE nutzt nicht die Rohmeldung`);
      setUiLanguage('en');
      const en = connectionTestResultHtml({ ok: false, functionName: 'f', error: { code, message: 'raw' } });
      assert.match(en, /<pre class="preview-result error-text">/);
      assert.notEqual(en, '<pre class="preview-result error-text">raw</pre>', `${code} EN uebersetzt`);
      assert.equal(en.includes('raw'), false, `${code} EN nutzt nicht die Rohmeldung`);
    }
  } finally {
    setUiLanguage('de');
  }

  const unknown = connectionTestResultHtml({
    ok: false,
    functionName: 'f',
    error: { code: 'unbekannt', message: '<b>kaputt</b>' },
  });
  assert.match(unknown, /<pre class="preview-result error-text">&lt;b&gt;kaputt&lt;\/b&gt;<\/pre>/);
  assert.equal(unknown.includes('<b>kaputt</b>'), false, 'Fallback escaped');

  const noMessage = connectionTestResultHtml({ ok: false, functionName: 'f', error: { code: 'unbekannt' } });
  assert.match(noMessage, /Verbindungstest fehlgeschlagen\./);
  assert.equal(connectionTestResultHtml(null), '');
  assert.equal(
    connectionTestErrorText('timeout'),
    'Zeitüberschreitung – der Server hat nicht rechtzeitig geantwortet.',
  );
});

// ---- KI-Ausfuellhilfe (reine Helfer) ----

test('assistSupported/assistBlocked: nur mit assist-Objekt, gesperrt ausser passed', () => {
  assert.equal(assistSupported({}), false);
  assert.equal(assistSupported(null), false);
  assert.equal(assistSupported({ assist: { status: 'passed' } }), true);
  assert.equal(assistBlocked({ assist: { status: 'passed' } }), false);
  for (const status of ['missing', 'unchecked', 'failed', 'stale']) {
    assert.equal(assistBlocked({ assist: { status } }), true, `${status} ist gesperrt`);
  }
  assert.equal(assistBlocked({}), false);
});

test('assistSectionHtml: nur bei unterstuetzter Vorlage, Hinweise und Sperre', () => {
  assert.equal(assistSectionHtml({}), '');
  const cfg = { assist: { status: 'passed' } };
  const html = assistSectionHtml(cfg);
  assert.match(html, /id="cap-assist" class="cap-prefill-block cap-assist" data-fill-panel="assist">/);
  assert.equal(html.includes('cap-prefill-title'), false, 'kein doppelter Panel-Titel');
  assert.match(html, /Was soll die Fähigkeit tun\?/);
  assert.match(html, /maxlength="500"/);
  assert.match(html, new RegExp(ASSIST_PRIVACY_HINT));
  assert.match(html, /id="cap-assist-go"[^>]*>Vorschlag erzeugen<\/button>/);
  assert.equal(/id="cap-assist-go"[^>]* disabled/.test(html), false);

  const blocked = assistSectionHtml({ assist: { status: 'failed' } });
  assert.match(blocked, /id="cap-assist-go"[^>]* disabled/);
  assert.match(blocked, new RegExp(ASSIST_DISABLED_HINT.slice(0, 40)));
  assert.match(blocked, /KI-Akzeptanztest/);
  assert.match(blocked, /Einstellungen/);
  assert.match(blocked, /id="cap-assist-blocked"/);
  const hidden = assistSectionHtml(cfg, { hidden: true });
  assert.match(hidden, /id="cap-assist"[^>]* data-fill-panel="assist" hidden>/);
});

const EMPTY_ASSIST_CONTEXT = { params: {}, functions: [], allowPrivate: [], dangerousAck: false };

test('buildAssistRequest: current nur mit gefuellten Feldern, Wunsch getrimmt, context immer dabei', () => {
  assert.deepEqual(
    buildAssistRequest({ templateId: 'shell-command', wish: '  Speicherplatz  ' }),
    { templateId: 'shell-command', wish: 'Speicherplatz', context: EMPTY_ASSIST_CONTEXT },
  );
  assert.deepEqual(
    buildAssistRequest({
      templateId: 'shell-command',
      wish: 'kuerzer',
      current: { title: 'Alt', description: '   ', command: 'df -h /' },
    }),
    {
      templateId: 'shell-command',
      wish: 'kuerzer',
      current: { title: 'Alt', command: 'df -h /' },
      context: EMPTY_ASSIST_CONTEXT,
    },
  );
  assert.deepEqual(
    buildAssistRequest({
      templateId: 'shell-command',
      wish: 'kuerzer',
      current: { title: 'Triggers', triggers: 'speicherplatz, festplatte' },
    }),
    {
      templateId: 'shell-command',
      wish: 'kuerzer',
      current: { title: 'Triggers', triggers: 'speicherplatz, festplatte' },
      context: EMPTY_ASSIST_CONTEXT,
    },
  );
  assert.deepEqual(
    buildAssistRequest({ templateId: 'shell-command', wish: 'x', current: { title: '', description: ' ' } }),
    { templateId: 'shell-command', wish: 'x', context: EMPTY_ASSIST_CONTEXT },
  );
});

test('buildAssistRequest: context trennt Spec-Felder, enthaelt Secrets nur fuer den Server, functions/dangerousAck', () => {
  const fields = [
    { key: 'title', label: 'Titel' },
    { key: 'triggers', label: 'Auslöser' },
  ];
  const manifestParams = [
    { key: 'base_url', type: 'url' },
    { key: 'api_key', type: 'password', secret: true },
    { key: 'endpoint_id', type: 'text' },
    { key: 'triggers', type: 'text' },
    { key: 'title', type: 'text' },
  ];
  const body = buildAssistRequest({
    templateId: 'portainer',
    wish: '  Status  ',
    fields,
    params: manifestParams,
    current: {
      title: 'Alt',
      triggers: 'a, b',
      base_url: 'http://192.168.1.10:9000',
      api_key: 'secret-token',
      endpoint_id: '3',
      fremd: 'weg',
    },
    functions: ['portainer_system', 'portainer_containers'],
    context: {
      params: {
        title: 'Alt',
        triggers: 'a, b',
        base_url: 'http://192.168.1.10:9000',
        api_key: 'secret-token',
        endpoint_id: '3',
        fremd: 'weg',
      },
      functions: ['portainer_system', 'portainer_containers'],
      allowPrivate: ['base_url'],
      dangerousAck: true,
    },
  });
  assert.deepEqual(body.current, {
    title: 'Alt',
    triggers: 'a, b',
    functions: ['portainer_system', 'portainer_containers'],
  }, 'current nur Spec-Felder und functions, keine Secrets');
  assert.deepEqual(body.context, {
    params: {
      base_url: 'http://192.168.1.10:9000',
      api_key: 'secret-token',
      endpoint_id: '3',
    },
    functions: ['portainer_system', 'portainer_containers'],
    allowPrivate: ['base_url'],
    dangerousAck: true,
  }, 'context.params enthaelt nur Nicht-Spec-Manifest-Params, inkl. Secrets fuer den eigenen Server');
  assert.equal(Object.hasOwn(body.context.params, 'triggers'), false, 'Spec-Felder nicht in context.params');
  assert.equal(Object.hasOwn(body.context.params, 'fremd'), false, 'fremde Keys nicht in context.params');
});

test('Portainer: Assist-Fallback nur title und triggers, Platzhalter, Uebernehmen ohne Verbindungsdaten', () => {
  setUiLanguage('de');
  assert.deepEqual(assistFields({ id: 'portainer' }).map((field) => field.key), ['title', 'triggers']);
  assert.deepEqual(assistFields({ id: 'portainer' }).map((field) => field.label), ['Titel', 'Auslöser']);
  assert.deepEqual(
    assistFields({ id: 'portainer', assist: { status: 'passed' } }).map((field) => field.key),
    ['title', 'triggers'],
    'ohne Server-Feldliste gilt der Portainer-Fallback (nicht die neutralen Felder)',
  );
  assert.equal(
    assistSupported({ id: 'portainer', assist: { status: 'passed', fields: [{ key: 'title', label: 'Titel' }, { key: 'triggers', label: 'Auslöser' }] } }),
    true,
    'Server-Config mit assist blendet das Radio ein',
  );
  assert.match(
    assistSectionHtml({ id: 'portainer', assist: { status: 'passed' } }),
    /placeholder="z\. B\. Zeige den Status meiner Container"/,
  );
  assert.match(
    assistSectionHtml({ id: 'portainer', assist: { status: 'passed' } }),
    /id="cap-assist-wish"/,
    'ohne assist-Felder im Server-Cfg wird der Assistent trotzdem angeboten',
  );
  assert.equal(assistSectionHtml({ id: 'portainer' }), '', 'kein assist ohne Server-Spec');

  const suggestion = {
    title: 'Container-Status',
    triggers: 'container, container status',
    description: 'darf nicht uebernommen werden',
    base_url: 'http://192.168.1.10:9000',
    api_key: 'geheim',
    endpoint_id: '1',
  };
  assert.deepEqual(assistApplyValues(suggestion, { templateId: 'portainer' }), {
    title: 'Container-Status',
    triggers: 'container, container status',
  });
  assert.deepEqual(
    assistOverwrittenFields({ title: 'Alt', triggers: 'alt', description: 'd' }, suggestion, { templateId: 'portainer' }),
    ['title', 'triggers'],
  );
  assert.deepEqual(
    buildAssistRequest({
      templateId: 'portainer',
      wish: '  Container-Status  ',
      current: { title: 'T', triggers: 'a, b', base_url: 'http://x', api_key: 'k', endpoint_id: '1' },
    }),
    {
      templateId: 'portainer',
      wish: 'Container-Status',
      current: { title: 'T', triggers: 'a, b' },
      context: EMPTY_ASSIST_CONTEXT,
    },
  );
  const html = paramForm(
    {
      params: [
        { key: 'base_url', type: 'url', scope: 'capability' },
        { key: 'api_key', type: 'password', secret: true, scope: 'capability' },
        { key: 'endpoint_id', type: 'text', scope: 'capability' },
        { key: 'triggers', type: 'text', scope: 'capability' },
      ],
    },
    {},
  );
  assert.match(html, /data-param="triggers"/, 'Ziel fuer den Trigger-String beim Uebernehmen');
  assert.equal(html.includes('data-param="description"'), false);
  const card = assistSuggestionHtml(
    { suggestion: { title: 'Container-Status', triggers: 'container' }, explanation: 'E', warnings: [] },
    { templateId: 'portainer' },
  );
  assert.match(card, /id="cap-assist-title"/);
  assert.match(card, /id="cap-assist-triggers"/);
  assert.equal(card.includes('id="cap-assist-desc"'), false, 'keine description-Karte');
  assert.equal(card.includes('api_key'), false);

  setUiLanguage('en');
  assert.deepEqual(assistFields({ id: 'portainer' }).map((field) => field.key), ['title', 'triggers']);
  assert.deepEqual(assistFields({ id: 'portainer' }).map((field) => field.label), ['Title', 'Triggers']);
  assert.equal(assistWishPlaceholder(undefined, 'portainer'), 'e.g. Show the status of my containers');
  setUiLanguage('de');
  assert.equal(assistWishPlaceholder(undefined, 'portainer'), 'z. B. Zeige den Status meiner Container');
});

test('Manuelle Parameter: Hinweis und Sprung-Button nur bei nicht abgedeckten Parametern (DE/EN)', () => {
  const portainerParams = [
    { key: 'base_url', label: 'Portainer-URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'Portainer API-Key', type: 'password', secret: true, scope: 'capability', required: true },
    { key: 'endpoint_id', label: 'Endpoint-ID', scope: 'capability', required: true, default: '1' },
    { key: 'triggers', label: 'Auslöser', type: 'text', scope: 'capability', required: true },
  ];
  const portainerFields = [
    { key: 'title', label: 'Titel' },
    { key: 'triggers', label: 'Auslöser' },
  ];
  const portainerCfg = {
    id: 'portainer',
    params: portainerParams,
    assist: { status: 'passed', fields: portainerFields },
  };
  assert.equal(PACKAGES_MESSAGES['packages.assist.gotoManualFields']!.de, 'Zu den manuellen Feldern');
  assert.equal(PACKAGES_MESSAGES['packages.assist.gotoManualFields']!.en, 'Go to manual fields');
  assert.match(PACKAGES_MESSAGES['packages.assist.manualConnectionHint']!.de, /werden nicht an die KI gesendet/);
  assert.match(PACKAGES_MESSAGES['packages.assist.manualConnectionHint']!.de, /Fragen der Vorlage/);
  assert.match(PACKAGES_MESSAGES['packages.assist.manualConnectionHint']!.en, /not sent to the AI/);
  assert.match(PACKAGES_MESSAGES['packages.assist.manualConnectionHint']!.en, /Template questions/);
  assert.match(PACKAGES_MESSAGES['packages.config.templateCapabilityParams']!.de, /pro Fähigkeit/);
  assert.match(PACKAGES_MESSAGES['packages.config.templateCapabilityParams']!.en, /per capability/);

  setUiLanguage('de');
  const panel = assistSectionHtml(portainerCfg);
  assert.match(panel, /Einige Angaben \(z\. B\. URL, API-Key\) werden nicht an die KI gesendet/);
  assert.match(panel, /id="cap-assist-goto-manual"[^>]*type="button"[^>]*>Zu den manuellen Feldern<\/button>/);
  assert.match(panel, /id="cap-assist-goto-manual-wrap"/);
  const card = assistSuggestionHtml(
    { suggestion: { title: '<script>x</script>', triggers: 'container' }, explanation: 'E', warnings: [] },
    { fields: portainerFields, cfg: portainerCfg },
  );
  assert.match(card, /werden nicht an die KI gesendet/);
  assert.match(card, /id="cap-assist-goto-manual-card"[^>]*type="button"[^>]*>Zu den manuellen Feldern<\/button>/);
  assert.equal(card.includes('<script>x</script>'), false, 'Vorschlag bleibt maskiert');

  setUiLanguage('en');
  const panelEn = assistSectionHtml(portainerCfg);
  assert.match(panelEn, /Some details \(e\.g\. URL, API key\) are not sent to the AI/);
  assert.match(panelEn, /id="cap-assist-goto-manual"[^>]*type="button"[^>]*>Go to manual fields<\/button>/);
  const cardEn = assistSuggestionHtml(
    { suggestion: { title: 'T', triggers: 'container' }, explanation: 'E', warnings: [] },
    { fields: portainerFields, cfg: portainerCfg },
  );
  assert.match(cardEn, /not sent to the AI/);
  assert.match(cardEn, /Go to manual fields/);
  setUiLanguage('de');

  const shellParams = [
    { key: 'description', scope: 'capability', required: true },
    { key: 'command', type: 'command', scope: 'capability', required: true },
    { key: 'triggers', scope: 'capability', required: true },
    { key: 'hybrid_prompt', scope: 'capability', showWhenMode: 'hybrid', default: 'x' },
  ];
  const shellCfg = { id: 'shell-command', params: shellParams, assist: { status: 'passed' } };
  const shellPanel = assistSectionHtml(shellCfg);
  assert.equal(shellPanel.includes('Einige Angaben'), false, 'Shell ohne manuelle Parameter');
  assert.equal(shellPanel.includes('cap-assist-goto-manual'), false, 'Shell ohne Sprung-Button');
  const shellCard = assistSuggestionHtml(
    { suggestion: { title: 'T', description: 'D', command: 'echo x' }, explanation: 'E', warnings: [] },
    { templateId: 'shell-command', fields: assistFields(shellCfg, 'shell-command'), cfg: shellCfg },
  );
  assert.equal(shellCard.includes('werden nicht an die KI gesendet'), false, 'Shell-Karte ohne Hinweis');

  const weatherParams = [
    { key: 'latitude', required: true, default: '52.52' },
    { key: 'longitude', required: true, default: '13.405' },
    { key: 'timezone', default: 'auto' },
    { key: 'description', scope: 'capability', required: true },
    { key: 'triggers', scope: 'capability', required: true },
    { key: 'attribution', scope: 'capability', default: 'Quelle: Open-Meteo.com' },
    { key: 'forecast_days', scope: 'capability', default: '3' },
    { key: 'hybrid_prompt', scope: 'capability', showWhenMode: 'hybrid', default: 'x' },
  ];
  const weatherCfg = { id: 'open-meteo-wetter', params: weatherParams, assist: { status: 'passed' } };
  const weatherPanel = assistSectionHtml(weatherCfg, { templateId: 'open-meteo-wetter' });
  assert.equal(weatherPanel.includes('Einige Angaben'), false, 'Wetter ohne manuelle Parameter');
  assert.equal(weatherPanel.includes('cap-assist-goto-manual'), false, 'Wetter ohne Sprung-Button');

  const hiddenManual = assistSectionHtml({
    id: 'andere-vorlage',
    params: [{ key: 'hidden_url', type: 'url', scope: 'capability', required: true, hidden: true }],
    assist: { status: 'passed' },
  });
  assert.equal(hiddenManual.includes('Einige Angaben'), false, 'hidden-Parameter zaehlt nicht als manuell');
  const optionalManual = assistSectionHtml({
    id: 'andere-vorlage',
    params: [{ key: 'optional_url', type: 'url', scope: 'capability' }],
    assist: { status: 'passed' },
  });
  assert.match(optionalManual, /Einige Angaben/);
});

test('Vorlagen-Konfig: Capability-Params zeigen Hinweis, templateHelp nur mit Werten', async () => {
  const view = await import('../web/js/packages-view.js') as unknown as {
    configParamsHtml?: (opts: Record<string, unknown>) => string;
    templateHasCapabilityParams?: (params: unknown) => boolean;
  };
  assert.equal(typeof view.configParamsHtml, 'function');
  assert.equal(typeof view.templateHasCapabilityParams, 'function');
  const htmlFor = view.configParamsHtml!;
  const hasCapability = view.templateHasCapabilityParams!;
  setUiLanguage('de');

  const portainerParams = [
    { key: 'base_url', label: 'Portainer-URL', type: 'url', scope: 'capability', required: true },
    { key: 'api_key', label: 'API-Key', type: 'password', scope: 'capability', required: true },
  ];
  assert.equal(hasCapability(portainerParams), true);
  assert.deepEqual(templateParamList(portainerParams), []);
  const capabilityHint = htmlFor({ isTemplate: true, params: portainerParams, values: {} });
  assert.match(capabilityHint, /<p class="field-help pkg-template-capability-params">/);
  assert.match(capabilityHint, /Verbindungsdaten und weitere Angaben \(URL, API-Key, …\) werden pro Fähigkeit beim Anlegen auf der Seite „Fähigkeiten“ erfasst\./);
  assert.equal(capabilityHint.includes('Neue Fähigkeiten übernehmen'), false, 'templateHelp nicht bei leerer Liste');
  assert.equal(capabilityHint.includes('keine einstellbaren Werte'), false, 'kein templateNoValues bei Capability-Params');
  assert.equal(capabilityHint.includes('data-param'), false, 'keine Felder im Vorlagen-Dialog');

  const noValues = htmlFor({ isTemplate: true, params: [], values: {} });
  assert.match(noValues, /Diese Vorlage hat keine einstellbaren Werte\./);
  const driverHtml = htmlFor({ isTemplate: false, params: [], values: {} });
  assert.match(driverHtml, /Dieses Paket hat keine konfigurierbaren Parameter\./);

  const mixed = [
    { key: 'host', label: '<b>Host</b>', default: 'example' },
    { key: 'base_url', scope: 'capability', required: true },
  ];
  const withValues = htmlFor({ isTemplate: true, params: mixed, values: { host: 'a"b' } });
  assert.match(withValues, /data-param="host"/);
  assert.equal(withValues.includes('data-param="base_url"'), false, 'Capability-Parameter bleiben gefiltert');
  assert.equal(withValues.includes('<b>Host</b>'), false, 'Label wird maskiert');
  assert.match(withValues, /&lt;b&gt;Host&lt;\/b&gt;/);
  assert.match(withValues, /value="a&quot;b"/);
  assert.equal(withValues.includes('pro Fähigkeit'), false, 'kein Capability-Hinweis bei Vorlagenwerten');

  const packagesSrc = readFileSync(join(process.cwd(), 'web', 'js', 'packages.js'), 'utf8');
  assert.match(
    packagesSrc,
    /const configHelp = isTemplate && hasParams \? t\('packages\.config\.templateHelp'\) : '';/,
    'templateHelp nur bei einstellbaren Vorlagenwerten',
  );
  assert.match(packagesSrc, /configParamsHtml\(\{ isTemplate, params: rawParams, values: cfg\.values \?\? \{\} \}\)/);
  assert.match(packagesSrc, /configParamsHtml\(\{ isTemplate, params: m\.params \?\? \[\], values: \{\} \}\)/);
  setUiLanguage('de');
});

test('assistApplyValues/assistOverwrittenFields/assistCardNotesHtml', () => {
  const shellFields = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
    { key: 'command', label: 'Befehl' },
    { key: 'triggers', label: 'Auslöser' },
  ];
  assert.deepEqual(assistApplyValues({ title: 'T', description: 'D', command: 'C', extra: 'x' }, { fields: shellFields }), {
    title: 'T',
    description: 'D',
    command: 'C',
    triggers: '',
  });
  assert.deepEqual(
    assistApplyValues({ title: 'T', functions: ['f1'] }, { fields: shellFields }),
    { title: 'T', description: '', command: '', triggers: '' },
    'functions ist kein String-Spec-Feld',
  );
  assert.deepEqual(assistApplyValues({ title: 'T', description: 'D', command: 'C', triggers: 'a, b' }, { fields: shellFields }), {
    title: 'T',
    description: 'D',
    command: 'C',
    triggers: 'a, b',
  });
  assert.deepEqual(
    assistApplyValues({ title: 'T', description: 'D', command: 'C' }),
    { title: 'T', description: 'D' },
    'unbekannte Vorlage: nur neutrale Felder, kein command',
  );
  assert.deepEqual(
    assistOverwrittenFields({ title: ' ', description: 'D', command: 'C' }, undefined, { fields: shellFields }),
    ['description', 'command'],
  );
  assert.deepEqual(
    assistOverwrittenFields({ title: 'T', triggers: 'alt' }, { title: 'Neu', triggers: '' }, { fields: shellFields }),
    ['title'],
    'ohne Vorschlag fuer triggers wird es nicht als ersetzt gemeldet',
  );
  assert.deepEqual(
    assistOverwrittenFields({ title: 'T', command: 'df -h /' }),
    ['title'],
    'ohne Vorlage gilt der neutrale Fallback ohne command',
  );
  assert.equal(assistCardNotesHtml({ overwritten: [], overwrittenFunctions: [] }), '');
  const notes = assistCardNotesHtml({
    overwritten: ['title', 'command'],
    overwrittenFunctions: ['portainer_system'],
    fields: shellFields,
  });
  assert.match(notes, /Beim Übernehmen werden ersetzt: Titel, Befehl\./);
  assert.match(notes, /Funktionsauswahl gesetzt: portainer_system\./);
  const neutralNotes = assistCardNotesHtml({ overwritten: ['title', 'command'], overwrittenFunctions: [] });
  assert.match(neutralNotes, /Beim Übernehmen werden ersetzt: Titel\./);
});

test('assistSuggestFunctions/assistSuggestedFunctions/assistOverwrittenFunctions: nur Portainer oder opt-in', () => {
  const fns = [
    { name: 'portainer_system', description: 'Sys', params: [] },
    { name: 'portainer_endpoints', description: 'Endp', params: [] },
  ];
  assert.equal(assistSuggestFunctions({ id: 'portainer' }), true);
  assert.equal(assistSuggestFunctions({ id: 'portainer' }, 'portainer'), true);
  assert.equal(assistSuggestFunctions({ id: 'shell-command' }), false);
  assert.equal(assistSuggestFunctions({ assist: { suggestFunctions: true } }), true);
  assert.deepEqual(
    assistSuggestedFunctions({ functions: ['portainer_system', 'unbekannt'] }, { templateId: 'portainer', functions: fns }),
    ['portainer_system'],
  );
  assert.deepEqual(
    assistSuggestedFunctions({ functions: ['portainer_system'] }, { templateId: 'shell-command', functions: fns }),
    [],
    'ohne Portainer/opt-in wird functions nicht uebernommen',
  );
  assert.deepEqual(
    assistOverwrittenFunctions(['portainer_system', 'portainer_endpoints'], { functions: ['portainer_system'] }, { templateId: 'portainer', functions: fns }),
    ['portainer_system'],
  );
  assert.deepEqual(
    assistOverwrittenFunctions(['portainer_system'], { functions: ['portainer_system'] }, { templateId: 'portainer', functions: fns }),
    [],
    'gleiche Auswahl meldet keine Aenderung',
  );
});

test('assistSuggestionHtml: Karte, Meldung, Escaping aller LLM-Felder', () => {
  assert.equal(assistSuggestionHtml(null), '');
  const msg = assistSuggestionHtml({ suggestion: null, message: '<nicht machbar> & so' });
  assert.match(msg, /&lt;nicht machbar&gt; &amp; so/);
  assert.equal(msg.includes('<nicht machbar>'), false);
  assert.equal(msg.includes('id="cap-assist-apply"'), false);

  const shellFields = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
    { key: 'command', label: 'Befehl' },
    { key: 'triggers', label: 'Auslöser' },
  ];
  const card = assistSuggestionHtml(
    {
      suggestion: {
        title: '<script>alert(1)</script>',
        description: 'Beschreibung <b>fett</b>',
        command: "echo '<img src=x>' && df -h /",
        triggers: 'speicherplatz, <b>festplatte</b>',
        functions: ['portainer_system'],
      },
      explanation: 'Erklaerung <i>kursiv</i>',
      warnings: ['Aendert <u>Dateien</u>', 'Zweite Warnung'],
      testRuns: [
        { functionName: 'portainer_system', ok: true },
        { functionName: 'portainer_health', ok: false, code: 'timeout' },
      ],
    },
    {
      overwritten: ['title'],
      overwrittenFunctions: ['portainer_system'],
      templateId: 'portainer',
      functions: [{ name: 'portainer_system' }, { name: 'portainer_health' }],
      fields: shellFields,
    },
  );
  assert.match(card, /KI-Vorschlag/);
  assert.match(card, /id="cap-assist-pending">Noch nicht übernommen – mit „In Felder übernehmen“ in das Formular schreiben\.<\/p>/);
  assert.equal(card.includes('<script>alert(1)</script>'), false);
  assert.match(card, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(card, /Beschreibung &lt;b&gt;fett&lt;\/b&gt;/);
  assert.match(card, /<pre class="cap-assist-command mono" id="cap-assist-cmd">echo &#39;&lt;img src=x&gt;&#39; &amp;&amp; df -h \/<\/pre>/);
  assert.match(card, /<strong>Auslöser:<\/strong> <span id="cap-assist-triggers">speicherplatz, &lt;b&gt;festplatte&lt;\/b&gt;<\/span>/);
  assert.equal(card.includes('<b>festplatte</b>'), false, 'Auslöser maskiert');
  assert.match(card, /Erklaerung &lt;i&gt;kursiv&lt;\/i&gt;/);
  assert.equal(card.includes('<img src=x>'), false);
  assert.equal(card.includes('<u>Dateien</u>'), false);
  assert.match(card, /Aendert &lt;u&gt;Dateien&lt;\/u&gt;/);
  assert.match(card, /<strong>Funktionen:<\/strong> <span id="cap-assist-functions">portainer_system<\/span>/);
  assert.match(card, /id="cap-assist-testruns"[^>]*>.*Testabfragen.*1 Testabfragen ausgeführt, 1 fehlgeschlagen\./);
  assert.match(card, /portainer_health: timeout/);
  assert.match(card, /Beim Übernehmen werden ersetzt: Titel\./);
  assert.match(card, /Funktionsauswahl gesetzt: portainer_system\./);
  assert.match(card, /id="cap-assist-apply"[^>]*>In Felder übernehmen<\/button>/);
  assert.match(card, /id="cap-assist-discard"[^>]*>Verwerfen<\/button>/);

  const allOk = assistSuggestionHtml({
    suggestion: { title: 'T' },
    explanation: 'E',
    warnings: [],
    testRuns: [
      { functionName: 'a', ok: true },
      { functionName: 'b', ok: true },
    ],
  });
  assert.match(allOk, /2 Testabfragen ausgeführt\./);

  const noTriggers = assistSuggestionHtml({
    suggestion: { title: 'T', description: 'D', command: 'C' },
    explanation: 'E',
    warnings: [],
  });
  assert.equal(noTriggers.includes('cap-assist-triggers'), false, 'ohne Vorschlag keine Auslöser-Zeile');
  assert.equal(noTriggers.includes('cap-assist-cmd'), false, 'unbekannte Vorlage rendert kein command');
});

test('assistFields: cfg.assist.fields generisch, Fallback je Vorlage ohne Shell-Leck, ungueltige Eintraege weg', () => {
  setUiLanguage('de');
  const neutral = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
  ];
  const shellFallback = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
    { key: 'command', label: 'Befehl' },
    { key: 'triggers', label: 'Auslöser' },
  ];
  const weatherFallback = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
    { key: 'triggers', label: 'Auslöser' },
    { key: 'latitude', label: 'Breitengrad (Standort)' },
    { key: 'longitude', label: 'Längengrad (Standort)' },
    { key: 'timezone', label: 'Zeitzone' },
    { key: 'attribution', label: 'Quellenangabe' },
  ];
  assert.deepEqual(assistFields({}), neutral);
  assert.deepEqual(assistFields(null), neutral);
  assert.deepEqual(assistFields({ assist: { status: 'passed' } }), neutral, 'alte Config ohne Vorlage: neutral');
  assert.deepEqual(assistFields({ assist: { status: 'passed', fields: [] } }), neutral, 'leere Felder fallen zurueck');
  assert.deepEqual(
    assistFields({ id: 'shell-command', assist: { status: 'passed' } }),
    shellFallback,
    'Shell ohne fields behaelt ihre Feldliste',
  );
  assert.deepEqual(
    assistFields({ assist: { status: 'passed' } }, 'shell-command'),
    shellFallback,
    'Shell ueber explizite templateId',
  );
  assert.deepEqual(
    assistFields({ id: 'open-meteo-wetter', assist: { status: 'passed' } }),
    weatherFallback,
    'Wetter ohne fields: Spec-Felder statt Shell-Felder',
  );
  assert.deepEqual(
    assistFields({ assist: { status: 'passed', fields: [] } }, 'open-meteo-wetter'),
    weatherFallback,
    'Wetter mit leerer Feldliste und templateId',
  );
  assert.equal(weatherFallback.some((field) => field.key === 'command'), false, 'kein command bei Wetter');
  assert.deepEqual(
    buildAssistRequest({
      templateId: 'open-meteo-wetter',
      wish: 'Wetter Berlin',
      current: { title: 'Wetter', command: 'df -h /', latitude: '52.52' },
    }),
    {
      templateId: 'open-meteo-wetter',
      wish: 'Wetter Berlin',
      current: { title: 'Wetter', latitude: '52.52' },
      context: EMPTY_ASSIST_CONTEXT,
    },
    'Wetter ohne fields sendet kein command',
  );
  assert.deepEqual(
    buildAssistRequest({
      templateId: 'shell-command',
      wish: 'Speicherplatz',
      current: { title: 'Speicher', command: 'df -h /' },
    }),
    {
      templateId: 'shell-command',
      wish: 'Speicherplatz',
      current: { title: 'Speicher', command: 'df -h /' },
      context: EMPTY_ASSIST_CONTEXT,
    },
    'Shell ohne fields unveraendert',
  );

  const weather = {
    assist: {
      status: 'passed',
      fields: [
        { key: 'title', label: 'Titel' },
        { key: 'description', label: 'Beschreibung' },
        { key: 'triggers', label: 'Auslöser' },
        { key: 'latitude', label: 'Breitengrad (Standort)' },
        { key: 'longitude', label: 'Längengrad (Standort)' },
        { key: 'timezone', label: 'Zeitzone' },
        { key: 'attribution', label: 'Quellenangabe' },
      ],
    },
  };
  const fields = assistFields(weather);
  assert.deepEqual(fields.map((field) => field.key), [
    'title', 'description', 'triggers', 'latitude', 'longitude', 'timezone', 'attribution',
  ]);
  assert.equal(fields.some((field) => field.key === 'command'), false);
  assert.equal(fields[3]!.label, 'Breitengrad (Standort)');

  const cleaned = assistFields({
    assist: {
      status: 'passed',
      fields: [
        { key: ' title ', label: ' Titel ' },
        { key: 'title', label: 'Doppelt' },
        { key: '', label: 'Leer' },
        { key: 'latitude' },
      ],
    },
  });
  assert.deepEqual(cleaned, [
    { key: 'title', label: 'Titel' },
    { key: 'latitude', label: 'latitude' },
  ]);
});

test('Platzhalter je Vorlage (DE/EN): Titel und KI-Wunsch, unbekannt neutral', () => {
  setUiLanguage('de');
  assert.equal(capabilityTitlePlaceholder('shell-command'), 'z. B. Speicherplatz prüfen');
  assert.equal(capabilityTitlePlaceholder('open-meteo-wetter'), 'z. B. Wetter Berlin');
  const titlePlaceholdersDe: Array<[string, string]> = [
    ['beispiel-http', 'z. B. Öffentliche IP'],
    ['victoriametrics-telegraf', 'z. B. Server-Status'],
    ['aufgabenliste', 'z. B. Einkaufsliste'],
    ['beispiel-home-assistant', 'z. B. Hausstatus'],
    ['beispiel-llm', 'z. B. Allgemeine Frage'],
    ['portainer', 'z. B. Container-Status'],
    ['strompreis', 'z. B. Strompreis heute'],
  ];
  for (const [id, expected] of titlePlaceholdersDe) {
    assert.equal(capabilityTitlePlaceholder(id), expected, `DE ${id}`);
    assert.notEqual(capabilityTitlePlaceholder(id), 'z. B. Titel der Fähigkeit', `DE ${id} nicht neutral`);
  }
  assert.equal(capabilityTitlePlaceholder('unbekannt'), 'z. B. Titel der Fähigkeit');
  assert.equal(capabilityTitlePlaceholder(), 'z. B. Titel der Fähigkeit');
  assert.equal(assistWishPlaceholder(undefined, 'shell-command'), 'z. B. Zeige den freien Speicherplatz auf /');
  assert.equal(assistWishPlaceholder(undefined, 'open-meteo-wetter'), 'z. B. Wie wird das Wetter morgen in Berlin?');
  assert.equal(assistWishPlaceholder(undefined, 'unbekannt'), 'z. B. Beschreibe, was die Fähigkeit tun soll');
  assert.equal(assistWishPlaceholder(), 'z. B. Beschreibe, was die Fähigkeit tun soll');
  assert.match(
    assistSectionHtml({ id: 'shell-command', assist: { status: 'passed' } }),
    /placeholder="z\. B\. Zeige den freien Speicherplatz auf \/"/,
  );
  assert.match(
    assistSectionHtml({ id: 'open-meteo-wetter', assist: { status: 'passed' } }),
    /placeholder="z\. B\. Wie wird das Wetter morgen in Berlin\?"/,
  );
  assert.match(
    assistSectionHtml({ assist: { status: 'passed' } }, { templateId: 'open-meteo-wetter' }),
    /placeholder="z\. B\. Wie wird das Wetter morgen in Berlin\?"/,
    'templateId aus dem Dialogzustand wirkt auch ohne cfg.id',
  );
  assert.match(
    assistSectionHtml({ id: 'andere-vorlage', assist: { status: 'passed' } }),
    /placeholder="z\. B\. Beschreibe, was die Fähigkeit tun soll"/,
  );

  setUiLanguage('en');
  assert.equal(capabilityTitlePlaceholder('shell-command'), 'e.g. Check disk space');
  assert.equal(capabilityTitlePlaceholder('open-meteo-wetter'), 'e.g. Weather Berlin');
  const titlePlaceholdersEn: Array<[string, string]> = [
    ['beispiel-http', 'e.g. Public IP'],
    ['victoriametrics-telegraf', 'e.g. Server status'],
    ['aufgabenliste', 'e.g. Shopping list'],
    ['beispiel-home-assistant', 'e.g. Home status'],
    ['beispiel-llm', 'e.g. General question'],
    ['portainer', 'e.g. Container status'],
    ['strompreis', 'e.g. Electricity price today'],
  ];
  for (const [id, expected] of titlePlaceholdersEn) {
    assert.equal(capabilityTitlePlaceholder(id), expected, `EN ${id}`);
    assert.notEqual(capabilityTitlePlaceholder(id), 'e.g. Capability title', `EN ${id} nicht neutral`);
  }
  assert.equal(capabilityTitlePlaceholder('unbekannt'), 'e.g. Capability title');
  assert.equal(assistWishPlaceholder(undefined, 'shell-command'), 'e.g. Show free disk space on /');
  assert.equal(
    assistWishPlaceholder(undefined, 'open-meteo-wetter'),
    'e.g. What will the weather be like tomorrow in Berlin?',
  );
  assert.equal(assistWishPlaceholder(undefined, 'unbekannt'), 'e.g. Describe what the capability should do');
  assert.match(
    assistSectionHtml({ id: 'shell-command', assist: { status: 'passed' } }),
    /placeholder="e\.g\. Show free disk space on \/"/,
  );
  assert.match(
    assistSectionHtml({ id: 'open-meteo-wetter', assist: { status: 'passed' } }),
    /placeholder="e\.g\. What will the weather be like tomorrow in Berlin\?"/,
  );
  assert.match(
    assistSectionHtml({ id: 'andere-vorlage', assist: { status: 'passed' } }),
    /placeholder="e\.g\. Describe what the capability should do"/,
  );
  setUiLanguage('de');
});

test('Assist-Helfer generisch ueber Wetter-Felder: unbekannte Keys weg, leere Strings erhalten', () => {
  const fields = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
    { key: 'triggers', label: 'Auslöser' },
    { key: 'latitude', label: 'Breitengrad (Standort)' },
    { key: 'longitude', label: 'Längengrad (Standort)' },
    { key: 'timezone', label: 'Zeitzone' },
    { key: 'attribution', label: 'Quellenangabe' },
  ];
  assert.deepEqual(
    buildAssistRequest({
      templateId: 'open-meteo-wetter',
      wish: '  Wetter München ',
      fields,
      current: {
        title: 'Wetter',
        latitude: '48.137',
        attribution: '',
        forecast_days: '4',
        command: 'echo x',
      },
    }),
    {
      templateId: 'open-meteo-wetter',
      wish: 'Wetter München',
      current: { title: 'Wetter', latitude: '48.137' },
      context: EMPTY_ASSIST_CONTEXT,
    },
  );
  assert.deepEqual(
    assistApplyValues(
      {
        title: 'T',
        description: 'D',
        triggers: 'wetter',
        latitude: '48.137',
        longitude: '11.575',
        timezone: 'Europe/Berlin',
        attribution: '',
        forecast_days: '4',
        hybrid_prompt: 'geheim',
      },
      { fields },
    ),
    {
      title: 'T',
      description: 'D',
      triggers: 'wetter',
      latitude: '48.137',
      longitude: '11.575',
      timezone: 'Europe/Berlin',
      attribution: '',
    },
  );
  assert.deepEqual(
    assistOverwrittenFields(
      { title: 'Alt', latitude: '53.6653', command: 'echo x', attribution: 'Alt' },
      { title: 'Neu', latitude: '48.137', attribution: '' },
      { fields },
    ),
    ['title', 'latitude'],
    'nur gefuellte Spec-Felder gelten als ersetzt',
  );
  assert.equal(assistCardNotesHtml({ overwritten: [], overwrittenFunctions: [], fields }), '');
  const notes = assistCardNotesHtml({ overwritten: ['latitude', 'longitude'], fields });
  assert.match(notes, /Beim Übernehmen werden ersetzt: Breitengrad \(Standort\), Längengrad \(Standort\)\./);
  assert.match(assistSuggestionHtml({ suggestion: { title: 'T', latitude: '48.137' }, explanation: 'E', warnings: [] }, { fields }), /Breitengrad \(Standort\)/);
});

test('assistSuggestionHtml: Wetter-Spec ohne Befehl, leere Quellenangabe, Warnungen, Escaping, kein undefined', () => {
  const fields = [
    { key: 'title', label: 'Titel' },
    { key: 'description', label: 'Beschreibung' },
    { key: 'triggers', label: 'Auslöser' },
    { key: 'latitude', label: 'Breitengrad (Standort)' },
    { key: 'longitude', label: 'Längengrad (Standort)' },
    { key: 'timezone', label: 'Zeitzone' },
    { key: 'attribution', label: 'Quellenangabe' },
  ];
  const warning = 'Koordinaten für den gewünschten Ort von der KI geschätzt – bitte im Formular prüfen.';
  const card = assistSuggestionHtml(
    {
      suggestion: {
        title: '<script>alert(1)</script>',
        description: 'Wetter <b>München</b>',
        triggers: 'wetter, <i>regen</i>',
        latitude: '48.137',
        longitude: '11.575',
        timezone: 'Europe/Berlin',
        attribution: '',
      },
      explanation: 'Ort <script>',
      warnings: [warning],
    },
    { fields },
  );
  assert.match(card, /<strong>Breitengrad \(Standort\):<\/strong> <span id="cap-assist-latitude">48\.137<\/span>/);
  assert.match(card, /<strong>Längengrad \(Standort\):<\/strong> <span id="cap-assist-longitude">11\.575<\/span>/);
  assert.match(card, /<strong>Zeitzone:<\/strong> <span id="cap-assist-timezone">Europe\/Berlin<\/span>/);
  assert.match(card, /<strong>Quellenangabe:<\/strong> <span id="cap-assist-attribution">\(leer – wird ausgeblendet\)<\/span>/);
  assert.match(card, /<strong>Auslöser:<\/strong> <span id="cap-assist-triggers">wetter, &lt;i&gt;regen&lt;\/i&gt;<\/span>/);
  assert.match(card, /Warnungen:<\/strong><ul class="pkg-danger-list"><li>Koordinaten für den gewünschten Ort/);
  assert.equal(card.includes('cap-assist-cmd'), false, 'kein Befehl-Block bei Wetter');
  assert.equal(card.includes('<pre'), false, 'kein Monospace-Block ohne command');
  assert.equal(card.includes('Befehl:'), false);
  assert.equal(card.includes('undefined'), false);
  assert.equal(card.includes('<script>'), false);
  assert.match(card, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(card, /Wetter &lt;b&gt;München&lt;\/b&gt;/);
  assert.match(card, /Ort &lt;script&gt;/);
  assert.equal(card.includes('<b>München</b>'), false);

  const partial = assistSuggestionHtml(
    { suggestion: { title: 'Nur Titel', latitude: '53.6653' }, explanation: 'E', warnings: [] },
    { fields },
  );
  assert.equal(partial.includes('cap-assist-attribution'), false, 'nicht geliefertes Feld wird nicht gerendert');
  assert.equal(partial.includes('cap-assist-description') || partial.includes('cap-assist-desc'), false);
  assert.equal(partial.includes('undefined'), false);
});

test('exampleFormState: Nicht-URL/Secret nutzt Beispiel oder Manifest-Default, nie cfg.values; Secret/URL/LAN bleiben', () => {
  const params = [
    { key: 'latitude', label: 'Breitengrad', default: '53.6653' },
    { key: 'longitude', label: 'Längengrad', default: '10.2826' },
    { key: 'timezone', label: 'Zeitzone', default: 'Europe%2FBerlin' },
    { key: 'secret', label: 'Token', type: 'password', secret: true, default: 'manifest-secret' },
    { key: 'base_url', label: 'URL', type: 'url' },
  ];
  const current = {
    params: {
      latitude: '48.137',
      longitude: '11.575',
      timezone: 'Europe/Berlin',
      secret: 'paket-secret',
      base_url: 'http://192.168.1.10:9000',
    },
    allowPrivate: ['base_url'],
  };
  const withDefaults = exampleFormState({
    params,
    current,
    example: { id: 'muc', label: 'München', title: 'Wetter München', params: {}, functions: [] },
  });
  assert.equal(withDefaults.params.latitude, '53.6653', 'fehlendes Beispiel nutzt Manifest-Default');
  assert.equal(withDefaults.params.longitude, '10.2826');
  assert.equal(withDefaults.params.timezone, 'Europe%2FBerlin');
  assert.equal(withDefaults.params.secret, 'paket-secret', 'Secret bleibt aktueller Feldwert');
  assert.equal(withDefaults.params.base_url, 'http://192.168.1.10:9000', 'URL ohne Beispiel bleibt aktueller Wert');
  assert.deepEqual(withDefaults.allowPrivate, ['base_url'], 'LAN-Haken bleibt erhalten');

  const withExample = exampleFormState({
    params,
    current,
    example: {
      id: 'berlin',
      label: 'Berlin',
      title: 'Wetter Berlin',
      params: { latitude: '52.52', base_url: 'https://example.org' },
      functions: [],
    },
  });
  assert.equal(withExample.params.latitude, '52.52', 'Beispielwert schlaegt Manifest-Default');
  assert.equal(withExample.params.longitude, '10.2826', 'fehlender Beispielwert nutzt Manifest-Default');
  assert.equal(withExample.params.base_url, 'https://example.org', 'Beispiel-URL ersetzt aktuellen Wert');
  assert.deepEqual(withExample.allowPrivate, ['base_url'], 'LAN-Haken bleibt trotz Beispiel-URL erhalten');
  assert.equal(withExample.params.secret, 'paket-secret', 'Secret nie aus Beispiel');
});

test('Regel-Marker: mode_from_rules wird erkannt, fixed-Hinweis ist Text', () => {
  assert.equal(manifestHasRuleActions({ actions: [{ mode_from_rules: true }] }), true);
  assert.equal(manifestHasRuleActions({ actions: [{ mode: 'llm' }] }), false);
  assert.equal(manifestHasRuleActions({ actions: [{ mode_from_rules: false }] }), false);
  assert.equal(manifestHasRuleActions(null), false);
  assert.equal(configHasRuleActions({ manifest: { actions: [{ mode_from_rules: true }] } }), true);
  assert.equal(configHasRuleActions({ manifest: { actions: [] } }), false);
  assert.equal(configHasRuleActions({}), false);
  assert.equal(MODE_FIXED_HINT, 'Die Arbeitsweise legt die Vorlage je Vorgang fest.');
});

test('Help-Texte: Arbeitsweise und Vorher nachfragen ohne Vermerk-Altlast', () => {
  assert.match(MODES_HELP, /Deterministisch: Antwort ist die Ausgabe der Funktion bzw\. des Befehls, schnell, ohne LLM/);
  assert.match(MODES_HELP, /Hybrid \(hybrid\): LLM formuliert aus der Ausgabe – mit dem Hybrid-Prompt/);
  assert.match(MODES_HELP, /KI \(LLM\)/);
  assert.match(MODES_HELP, /mode_from_rules-Aktion steuert die Arbeitsweise den erzeugten Vorgang und die Antwortart/);
  assert.match(MODES_HELP, /ohne mode_from_rules-Aktion bleibt die Auswahl ein zulässiger Rahmen/);
  assert.equal(MODES_HELP.includes('Vermerk'), false);

  const confirmHelp = RULE_DEFS.find((d) => d.key === 'confirm')!.help;
  assert.match(confirmHelp, /mode_from_rules-Aktion/);
  assert.match(confirmHelp, /bei erkanntem Auslöser/);
  assert.match(confirmHelp, /Freie Fragen des Assistenten fragen nicht nach/);
  assert.match(confirmHelp, /Vorlagen-Beispiele setzen die Rückfrage aus \(confirm:false\)/);
  assert.match(confirmHelp, /eigene Befehle erben die Vorgabe der Vorlage/);
  assert.equal(confirmHelp.includes('Vermerk'), false);
  assert.equal(RULE_DEFS.some((d) => d.help.includes('Vermerk') || d.label.includes('Vermerk')), false);
});

test('paramForm: KI-Kennzeichnung am Befehlsfeld nur mit Option', () => {
  const manifest = {
    params: [
      { key: 'description', label: 'Beschreibung', type: 'text', scope: 'capability' },
      { key: 'command', label: 'Shell-Befehl', type: 'command', scope: 'capability' },
    ],
  };
  const without = paramForm(manifest, {}, { allowPrivate: [] });
  assert.equal(without.includes('cap-assist-command-note'), false);
  const withNote = paramForm(manifest, {}, { allowPrivate: [], assistCommandNote: true });
  assert.match(withNote, /id="cap-assist-command-note"[^>]*hidden/);
  assert.match(withNote, new RegExp(ASSIST_UNVERIFIED_LABEL));
});

// ---- Paket-Sprache: Entscheidungstabelle fuer languageMismatch ----
const LANG_INSTALLED = { id: 'demo', version: '1.0.0', name: 'Demo', kind: 'driver', language: 'de' };
const LANG_ENTRY = { id: 'demo', version: '1.0.0', name: 'Demo', kind: 'driver' };

function langView(overrides: Record<string, unknown> = {}) {
  return derivePackageTiles({
    installed: [LANG_INSTALLED],
    registry: [LANG_ENTRY],
    language: 'de',
    gatewayVersion: '0.6.4',
    ...overrides,
  });
}

test('Sprache: gleiche Basis und de vs de-DE/de-DE -> kein Mismatch', () => {
  for (const [installedLang, registryLang] of [
    ['de', 'de'],
    ['de', 'de-DE'],
    ['de-DE', 'de'],
    ['DE', 'de'],
  ] as const) {
    const view = langView({
      installed: [{ ...LANG_INSTALLED, language: installedLang }],
      language: registryLang,
    });
    const tile = view.installed[0]!;
    assert.equal(tile.installedLanguage, 'de', `${installedLang}/${registryLang}`);
    assert.equal(tile.registryLanguage, 'de', `${installedLang}/${registryLang}`);
    assert.equal(tile.languageMismatch, false, `${installedLang}/${registryLang}`);
    assert.equal(view.languageMismatchCount, 0, `${installedLang}/${registryLang}`);
  }
});

test('Sprache: verschieden mit Registry-Eintrag -> Mismatch, Felder und Count', () => {
  const view = langView({ installed: [{ ...LANG_INSTALLED, language: 'de' }], language: 'en' });
  const tile = view.installed[0]!;
  assert.equal(tile.installedLanguage, 'de');
  assert.equal(tile.registryLanguage, 'en');
  assert.equal(tile.languageMismatch, true);
  assert.equal(tile.state, 'current');
  assert.equal(view.languageMismatchCount, 1);
  const avail = langView({ installed: [], language: 'en' }).available[0]!;
  assert.equal(avail.installedLanguage, null);
  assert.equal(avail.registryLanguage, 'en');
  assert.equal(avail.languageMismatch, false);
});

test('Sprache: exotischer Code fr ist mismatch, invalid/leer wird null', () => {
  const fr = langView({ installed: [{ ...LANG_INSTALLED, language: 'fr' }], language: 'de' }).installed[0]!;
  assert.equal(fr.installedLanguage, 'fr');
  assert.equal(fr.registryLanguage, 'de');
  assert.equal(fr.languageMismatch, true);

  for (const bad of ['', 'english', 'de_AT', ' d ', 42, null, undefined]) {
    const view = langView({ installed: [{ ...LANG_INSTALLED, language: bad }], language: 'de' });
    const tile = view.installed[0]!;
    assert.equal(tile.installedLanguage, null, String(bad));
    assert.equal(tile.languageMismatch, false, String(bad));
    assert.equal(view.languageMismatchCount, 0, String(bad));
  }
});

test('Sprache: fehlende/ungueltige Registry-Sprache -> kein Mismatch', () => {
  for (const lang of [undefined, null, '', 'english', 'de_AT', 42]) {
    const view = derivePackageTiles({
      installed: [{ ...LANG_INSTALLED, language: 'de' }],
      registry: [LANG_ENTRY],
      ...(lang === undefined ? {} : { language: lang as string | null }),
      gatewayVersion: '0.6.4',
    });
    const tile = view.installed[0]!;
    assert.equal(tile.installedLanguage, 'de', String(lang));
    assert.equal(tile.registryLanguage, null, String(lang));
    assert.equal(tile.languageMismatch, false, String(lang));
    assert.equal(view.languageMismatchCount, 0, String(lang));
  }
});

test('Sprache: Altbestand language null oder fehlend -> kein Mismatch', () => {
  for (const legacy of [{ ...LANG_INSTALLED, language: null }, { id: 'demo', version: '1.0.0', kind: 'driver' }]) {
    const view = derivePackageTiles({
      installed: [legacy],
      registry: [LANG_ENTRY],
      language: 'en',
      gatewayVersion: '0.6.4',
    });
    const tile = view.installed[0]!;
    assert.equal(tile.installedLanguage, null);
    assert.equal(tile.languageMismatch, false);
    assert.equal(view.languageMismatchCount, 0);
  }
});

test('Sprache: lokales Paket ohne Registry-Eintrag -> kein Mismatch', () => {
  const view = derivePackageTiles({
    installed: [{ ...LANG_INSTALLED, id: 'local-only', language: 'de' }],
    registry: [LANG_ENTRY],
    language: 'en',
    gatewayVersion: '0.6.4',
  });
  const tile = view.installed[0]!;
  assert.equal(tile.state, 'local');
  assert.equal(tile.languageMismatch, false);
  assert.equal(view.languageMismatchCount, 0);
});

test('Sprache: registryError oder registry=null -> kein Mismatch', () => {
  const viaError = langView({ language: 'en', registryError: 'offline' });
  assert.equal(viaError.installed[0]!.languageMismatch, false);
  assert.equal(viaError.installed[0]!.registryLanguage, null);
  assert.equal(viaError.languageMismatchCount, 0);
  const viaNull = langView({ language: 'en', registry: null });
  assert.equal(viaNull.installed[0]!.languageMismatch, false);
  assert.equal(viaNull.installed[0]!.registryLanguage, null);
  assert.equal(viaNull.languageMismatchCount, 0);
});

test('Sprache: Capability gefiltert, Mischbestand zaehlt nur passende Kacheln', () => {
  const view = derivePackageTiles({
    installed: [
      { id: 'cap', kind: 'capability', language: 'en' },
      { ...LANG_INSTALLED, id: 'a', language: 'de' },
      { ...LANG_INSTALLED, id: 'b', language: 'de' },
      { ...LANG_INSTALLED, id: 'c', language: 'en' },
    ],
    registry: [
      { id: 'cap', version: '1.0.0' },
      { id: 'a', version: '1.0.0' },
      { id: 'b', version: '1.0.0' },
      { id: 'c', version: '1.0.0' },
    ],
    language: 'en',
    gatewayVersion: '0.6.4',
  });
  assert.equal(view.installed.length, 3, 'Capability erscheint nicht als Kachel');
  assert.deepEqual(
    view.installed.filter((t) => t.languageMismatch).map((t) => t.id).sort(),
    ['a', 'b'],
  );
  assert.equal(view.languageMismatchCount, 2);
});

test('Sprache: Aufruf ohne language bleibt kompatibel (Count 0, Felder null/false)', () => {
  const view = derivePackageTiles({
    installed: [LANG_INSTALLED],
    registry: [LANG_ENTRY, { id: 'neu', version: '2.0.0', name: 'Neu' }],
    gatewayVersion: '0.6.4',
  });
  const tile = view.installed[0]!;
  assert.equal(tile.installedLanguage, 'de');
  assert.equal(tile.registryLanguage, null);
  assert.equal(tile.languageMismatch, false);
  assert.equal(view.languageMismatchCount, 0);
  const avail = view.available[0]!;
  assert.equal(avail.installedLanguage, null);
  assert.equal(avail.registryLanguage, null);
  assert.equal(avail.languageMismatch, false);
});
