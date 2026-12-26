// Verhaltenstests fuer das reine Zustandsmodul der Paket-Kachelansicht
// (web/js/packages-view.js): Entscheidungstabelle der Zustaende, Filter,
// Logo-Fallback und die Update-Vorschau-Helfer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInstallBody,
  dangerAckRequired,
  dangerAckSatisfied,
  dependentLines,
  derivePackageState,
  derivePackageTiles,
  diffPreview,
  defaultConflictDecisions,
  filterPackageTiles,
  initialFor,
  installPreview,
  isLogoDataUri,
  localDeviationCount,
  newDangerItems,
  restartHint,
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

test('dangerAckRequired: Gefahr oder Gefahrenliste verlangt Bestaetigung', () => {
  assert.equal(dangerAckRequired({ dangerous: true }), true);
  assert.equal(dangerAckRequired({ dangerous: false, dangerousItems: ['shell()'] }), true);
  assert.equal(dangerAckRequired({ dangerous: false, dangerousItems: [] }), false);
  assert.equal(dangerAckRequired({}), false);
  assert.equal(dangerAckRequired(null), false);
  assert.equal(dangerAckRequired(undefined), false);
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
