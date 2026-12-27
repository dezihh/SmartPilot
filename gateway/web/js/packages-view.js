// Reine Zustands- und View-Helfer fuer die Paket-Kachelansicht.
// Keine DOM-Zugriffe: alle Funktionen leiten aus den API-Antworten einen
// testbaren Zustand ab. Die UI setzt spaeter nur noch Markup darauf auf.
import { cmpVersion } from './lib.js';

export const STATE_LABELS = {
  update: 'Update verfügbar',
  blocked: 'gesperrt',
  current: 'aktuell',
  local: 'lokal',
  unknown: 'unbekannt',
  available: 'verfügbar',
};

// Statuszeile einer Kachel als Klartext (nie nur Farbe). Ohne erreichbare
// Registry heisst der Zustand ausdruecklich "unbekannt", nie "aktuell".
export function tileStatusText(tile) {
  if (!tile) return '';
  if (tile.enabled === false) return 'Deaktiviert';
  if (tile.state === 'unknown') return 'Update-Status unbekannt';
  if (tile.state === 'blocked') return `Gesperrt: ${tile.blockedReason ?? tile.reason ?? 'Voraussetzung fehlt'}`;
  return tile.stateLabel ?? tile.state ?? '';
}

export const LOGO_MAX_LENGTH = 16384;
const LOGO_DATA_URI = /^data:image\/(?:svg\+xml|png);base64,[A-Za-z0-9+/]+={0,2}$/;

// Gleiche Regel wie die Manifest-Validierung im Gateway (CSP img-src 'self' data:).
export function isLogoDataUri(value) {
  return typeof value === 'string' && value.length <= LOGO_MAX_LENGTH && LOGO_DATA_URI.test(value);
}

export function initialFor(name, fallback = '?') {
  const first = String(name ?? '').trim() || String(fallback ?? '').trim();
  return first ? first.charAt(0).toUpperCase() : '?';
}

function logoOrNull(value) {
  return isLogoDataUri(value) ? value : null;
}

// Zustandsentscheidung eines installierten Pakets gegenueber der Registry:
// update | blocked | current | local | unknown. Kein Downgrade, und ohne
// erreichbare Registry nie "aktuell".
export function derivePackageState(installedPkg, registryEntry, opts = {}) {
  const registryUnavailable = opts.registryAvailable === false || Boolean(opts.registryError) || opts.registry === null;
  if (registryUnavailable) {
    return { state: 'unknown', reason: 'Registry nicht erreichbar' };
  }
  if (!registryEntry) {
    return { state: 'local', reason: null };
  }
  const installedVersion = installedPkg?.version;
  const registryVersion = registryEntry.version;
  if (cmpVersion(installedVersion, registryVersion) < 0) {
    const min = registryEntry.minGatewayVersion;
    const gatewayVersion = opts.gatewayVersion;
    if (min && gatewayVersion && cmpVersion(gatewayVersion, min) < 0) {
      return {
        state: 'blocked',
        reason: `Paket benötigt Gateway >= ${min} (installiert: ${gatewayVersion})`,
      };
    }
    return { state: 'update', update: { from: installedVersion, to: registryVersion } };
  }
  // Gleichstand oder Registry aelter: kein Update-Hinweis, kein Downgrade.
  return { state: 'current' };
}

function blockedReasonFor(entry, gatewayVersion) {
  const min = entry?.minGatewayVersion;
  if (min && gatewayVersion && cmpVersion(gatewayVersion, min) < 0) {
    return `Paket benötigt Gateway >= ${min} (installiert: ${gatewayVersion})`;
  }
  return null;
}

function installedTile(pkg, entry, decision) {
  const name = pkg.name ?? entry?.name ?? pkg.id;
  const updateAvailable = decision.state === 'update';
  const version = pkg.version ?? entry?.version ?? '';
  const registryVersion = entry?.version ?? null;
  return {
    id: pkg.id,
    name,
    summary: pkg.summary ?? entry?.summary ?? '',
    version,
    registryVersion,
    category: pkg.category ?? entry?.category ?? null,
    logo: logoOrNull(pkg.logo) ?? logoOrNull(entry?.logo),
    initial: initialFor(name, pkg.id),
    source: pkg.source ?? null,
    installed: true,
    installedAt: pkg.installed_at ?? null,
    items: pkg.items ?? [],
    enabled: pkg.enabled !== false,
    state: decision.state,
    stateLabel: STATE_LABELS[decision.state] ?? decision.state,
    updateAvailable,
    updateTo: updateAvailable ? registryVersion : null,
    updateLabel: updateAvailable ? `Update verfügbar: v${version} → v${registryVersion}` : '',
    blockedReason: decision.state === 'blocked' ? decision.reason : null,
    reason: decision.reason ?? null,
    registryName: entry?.name ?? null,
  };
}

function availableTile(entry, gatewayVersion) {
  const name = entry.name ?? entry.id;
  const blockedReason = blockedReasonFor(entry, gatewayVersion);
  const state = blockedReason ? 'blocked' : 'available';
  return {
    id: entry.id,
    name,
    summary: entry.summary ?? '',
    version: entry.version ?? '',
    registryVersion: entry.version ?? null,
    category: entry.category ?? null,
    logo: logoOrNull(entry.logo),
    initial: initialFor(name, entry.id),
    source: null,
    installed: false,
    installedAt: null,
    items: [],
    enabled: true,
    state,
    stateLabel: STATE_LABELS[state],
    updateAvailable: false,
    updateTo: null,
    updateLabel: '',
    blockedReason,
    reason: blockedReason,
    minGatewayVersion: entry.minGatewayVersion ?? null,
    registryName: null,
  };
}

// Leitet aus GET /admin/api/packages + Gateway-Version die beiden Kachel-
// bereiche ab: installierte Pakete (mit Update-Badge) und verfuegbare
// Registry-Pakete ohne Installation.
export function derivePackageTiles({ installed = [], registry = [], registryError = null, gatewayVersion = '' } = {}) {
  const registryList = Array.isArray(registry) ? registry : [];
  const registryAvailable = Array.isArray(registry) && !registryError;
  const entryById = new Map(registryList.map((e) => [e.id, e]));
  const installedList = Array.isArray(installed) ? installed : [];
  const installedIds = new Set(installedList.map((p) => p.id));
  const installedTiles = installedList.map((pkg) => {
    const entry = entryById.get(pkg.id);
    const decision = derivePackageState(pkg, entry, { registryError, gatewayVersion, registryAvailable });
    return installedTile(pkg, entry, decision);
  });
  const availableTiles = registryAvailable
    ? registryList.filter((e) => !installedIds.has(e.id)).map((e) => availableTile(e, gatewayVersion))
    : [];
  return {
    installed: installedTiles,
    available: availableTiles,
    registryError: registryError ?? null,
    gatewayVersion: gatewayVersion ?? null,
    updateCount: installedTiles.filter((t) => t.updateAvailable).length,
  };
}

// Textsuche ueber Name, Kurzbeschreibung, Id, Version und Kategorie; optional
// nur Kacheln mit verfuegbarem Update.
export function filterPackageTiles(tiles, { query = '', onlyUpdates = false } = {}) {
  const needle = String(query ?? '').trim().toLowerCase();
  return (Array.isArray(tiles) ? tiles : []).filter((tile) => {
    if (onlyUpdates && !tile?.updateAvailable) return false;
    if (!needle) return true;
    return [tile?.name, tile?.summary, tile?.id, tile?.version, tile?.category, tile?.enabled === false ? 'deaktiviert' : '']
      .some((v) => String(v ?? '').toLowerCase().includes(needle));
  });
}

const DEPENDENT_KIND_LABELS = {
  server: 'Server',
  function: 'Funktion',
  action: 'Vorgang',
  index: 'Index',
  httpConnection: 'HTTP-Verbindung',
  allowTools: 'Allowlist',
};

function dependentKind(kind) {
  return DEPENDENT_KIND_LABELS[kind] ?? String(kind ?? 'Element');
}

// Klartext-Zeilen fuer die Warnung vor dem Deaktivieren: was gesperrt wird,
// was geteilt aktiv bleibt und welche eigenen Vorgaenge referenzieren.
export function dependentLines(info) {
  const stops = (Array.isArray(info?.stops) ? info.stops : [])
    .map((s) => `${dependentKind(s?.kind)} ${s?.name ?? ''}`.trim());
  const shared = (Array.isArray(info?.shared) ? info.shared : [])
    .map((s) => {
      const others = (Array.isArray(s?.packages) ? s.packages : []).map(String).filter(Boolean);
      const suffix = others.length ? ` - bleibt aktiv, weil ${others.join(', ')} es ebenfalls besitzt` : ' - bleibt aktiv';
      return `${dependentKind(s?.kind)} ${s?.name ?? ''}${suffix}`.trim();
    });
  const dependents = (Array.isArray(info?.dependents) ? info.dependents : [])
    .map((d) => {
      const via = d?.via === 'mcp.call' ? 'mcp.call' : 'Funktion';
      return `Vorgang ${d?.action ?? ''} nutzt ${d?.target ?? ''} (${via})`.trim();
    });
  return { stops, shared, dependents };
}

// Gefahren-Bestaetigung: Sobald ein Paket oder eine Aenderung Gefahren meldet,
// muss der Nutzer die Checkbox ausdruecklich setzen. Ohne Gefahren ist keine
// Bestaetigung noetig.
export function dangerAckRequired(danger) {
  if (!danger) return false;
  if (danger.dangerous === true) return true;
  return Array.isArray(danger.dangerousItems) && danger.dangerousItems.length > 0;
}

export function dangerAckSatisfied(required, checked) {
  return required !== true || checked === true;
}

// Gegenueber der installierten Fassung neue Gefahrenhinweise heben sich
// einzeln hervor; bereits bekannte bleiben unmarkiert.
export function newDangerItems(installedItems, nextItems) {
  const known = new Set((Array.isArray(installedItems) ? installedItems : []).map(String));
  return (Array.isArray(nextItems) ? nextItems : [])
    .map(String)
    .filter((item) => !known.has(item));
}

// Anzahl lokal abweichender Elemente aus einer Vorschau (Diff oder Report).
export function localDeviationCount(preview) {
  const c = preview?.counts ?? {};
  return Number(c.keptLocal ?? 0) + Number(c.keptShared ?? 0) + Number(c.kept ?? 0);
}

export function updateNotice(version, preview) {
  const v = String(version ?? '').trim() || '?';
  const n = localDeviationCount(preview);
  const base = `v${v} installiert`;
  if (!n) return base;
  return `${base}, ${n} ${n === 1 ? 'Element' : 'Elemente'} lokal abweichend`;
}

// Request-Body fuer Install/Update/Reinstall. dangerousAck wird nur gesetzt,
// wenn der Aufrufer die ausdrueckliche Bestaetigung als true uebergibt.
export function buildInstallBody(opts = {}) {
  const body = { params: opts.params && typeof opts.params === 'object' ? opts.params : {} };
  if (opts.dangerousAck === true) body.dangerousAck = true;
  const decisions = opts.decisions && typeof opts.decisions === 'object' ? opts.decisions : {};
  if (Object.keys(decisions).length) body.decisions = { ...decisions };
  if (opts.expectedVersion) body.expectedVersion = String(opts.expectedVersion);
  if (opts.manifest) body.manifest = opts.manifest;
  return body;
}

// Konfliktentscheidungen: Standard ist 'keep' (lokale Aenderung behalten);
// nur ein ausdrueckliches 'take' uebernimmt die Paket-Version.
export function defaultConflictDecisions(conflictKeys, decisions = {}) {
  const out = {};
  for (const key of Array.isArray(conflictKeys) ? conflictKeys : []) {
    const k = String(key);
    out[k] = decisions?.[k] === 'take' ? 'take' : 'keep';
  }
  return out;
}

export function restartHint(required, npmServers) {
  if (!required) return '';
  const names = (Array.isArray(npmServers) ? npmServers : []).filter((n) => typeof n === 'string' && n);
  if (names.length) {
    return `Container-Neustart erforderlich: npm-Paket ${names.join(', ')} wird erst beim nächsten Start provisioniert (z. B. ./compose.sh restart).`;
  }
  return 'Container-Neustart erforderlich, damit das npm-Paket provisioniert wird (z. B. ./compose.sh restart).';
}

const KIND_LABELS = {
  server: 'Server',
  function: 'Funktion',
  action: 'Vorgang',
  index: 'Index',
  httpConnection: 'HTTP-Verbindung',
  allowTools: 'Allowlist',
};

function kindLabel(kind) {
  return KIND_LABELS[kind] ?? String(kind ?? 'Element');
}

function splitKey(key) {
  const s = String(key ?? '');
  const i = s.indexOf(':');
  if (i < 0) return { kind: 'element', name: s };
  return { kind: s.slice(0, i), name: s.slice(i + 1) };
}

function formatKey(key) {
  const { kind, name } = splitKey(key);
  return `${kindLabel(kind)} ${name}`;
}

function emptyCounts() {
  return { added: 0, changed: 0, removed: 0, restored: 0, keptLocal: 0, keptShared: 0, kept: 0, conflicts: 0, unchanged: 0 };
}

function summarizeCounts(counts) {
  const parts = [];
  if (counts.added) parts.push(`${counts.added} neu`);
  if (counts.changed) parts.push(`${counts.changed} geändert`);
  if (counts.removed) parts.push(`${counts.removed} entfernt`);
  if (counts.restored) parts.push(`${counts.restored} wiederhergestellt`);
  if (counts.keptLocal) parts.push(`${counts.keptLocal} lokal behalten`);
  if (counts.keptShared) parts.push(`${counts.keptShared} von anderen Paketen genutzt`);
  if (counts.kept) parts.push(`${counts.kept} behalten`);
  if (counts.conflicts) parts.push(`${counts.conflicts} ${counts.conflicts === 1 ? 'Konflikt' : 'Konflikte'}`);
  return parts.join(' · ');
}

function buildPreview(lines, counts, conflictKeys, source) {
  const decisions = defaultConflictDecisions(conflictKeys);
  const conflicts = conflictKeys.map((key) => {
    const { kind, name } = splitKey(key);
    return { key, kind, name, decision: decisions[key] };
  });
  counts.conflicts = conflicts.length;
  const npmServers = (Array.isArray(source?.npmServers) ? source.npmServers : []).map(String);
  const restartRequired = source?.restartRequired === true;
  return {
    lines,
    counts,
    conflicts,
    decisions,
    restartRequired,
    npmServers,
    restartHint: restartHint(restartRequired, npmServers),
    summary: summarizeCounts(counts),
  };
}

// Vorschau aus POST /packages/:id/diff (Status new|added, changed, removed,
// restored, conflict, keptLocal, keptShared, unchanged).
export function diffPreview(diff) {
  const diffs = Array.isArray(diff?.diffs) ? diff.diffs : Array.isArray(diff) ? diff : [];
  const counts = emptyCounts();
  const lines = [];
  const conflictKeys = [];
  for (const item of diffs) {
    const label = `${kindLabel(item?.kind)} ${item?.name ?? ''}`.trim();
    switch (item?.status) {
      case 'new':
      case 'added':
        counts.added++;
        lines.push(`Neu: ${label}`);
        break;
      case 'changed':
        counts.changed++;
        lines.push(`Geändert: ${label}`);
        break;
      case 'removed':
        counts.removed++;
        lines.push(`Entfernt: ${label}`);
        break;
      case 'restored':
        counts.restored++;
        lines.push(`Wiederhergestellt: ${label}`);
        break;
      case 'conflict': {
        const key = String(item?.key ?? `${item?.kind ?? ''}:${item?.name ?? ''}`);
        conflictKeys.push(key);
        lines.push(`Konflikt (lokal): ${label} — Standard: lokale Änderung behalten`);
        break;
      }
      case 'keptLocal':
        counts.keptLocal++;
        lines.push(`Lokal behalten: ${label}`);
        break;
      case 'keptShared':
        counts.keptShared++;
        lines.push(`Von anderen Paketen genutzt, behalten: ${label}`);
        break;
      case 'unchanged':
        counts.unchanged++;
        break;
      default:
        if (item?.status) lines.push(`${item.status}: ${label}`);
        break;
    }
  }
  return buildPreview(lines, counts, conflictKeys, diff);
}

// Vorschau aus der Install-Antwort ({ report } oder direkt der Report).
export function installPreview(input) {
  const report = input?.report && typeof input.report === 'object' ? input.report : (input ?? {});
  const counts = emptyCounts();
  const lines = [];
  const add = (keys, bucket, prefix) => {
    for (const key of Array.isArray(keys) ? keys : []) {
      counts[bucket]++;
      lines.push(`${prefix}: ${formatKey(key)}`);
    }
  };
  add(report.created, 'added', 'Neu');
  add(report.updated, 'changed', 'Geändert');
  add(report.removed, 'removed', 'Entfernt');
  add(report.restored, 'restored', 'Wiederhergestellt');
  add(report.keptLocal, 'keptLocal', 'Lokal behalten');
  add(report.keptShared, 'keptShared', 'Von anderen Paketen genutzt, behalten');
  add(report.kept, 'kept', 'Lokal behalten');
  if (Array.isArray(report.unchanged)) counts.unchanged += report.unchanged.length;
  const conflictKeys = (Array.isArray(report.conflicts) ? report.conflicts : []).map(String);
  return buildPreview(lines, counts, conflictKeys, report);
}

// Einheitlicher Einstieg fuer Diff- oder Install-Antwort.
export function updatePreview(payload) {
  if (payload && (Array.isArray(payload.diffs) || Array.isArray(payload))) return diffPreview(payload);
  return installPreview(payload);
}
