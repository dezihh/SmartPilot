// Reine Zustands- und View-Helfer fuer die Paket-Kachelansicht.
// Keine DOM-Zugriffe: alle Funktionen leiten aus den API-Antworten einen
// testbaren Zustand ab. Die UI setzt spaeter nur noch Markup darauf auf.
import { cmpVersion, esc } from './lib.js';
import { getUiLanguage, hasKey, t } from './i18n.js';

// Zustandslabels als Getter: der Sprachwechsel wirkt ohne Neuimport.
export const STATE_LABELS = {
  get update() { return t('packages.state.update'); },
  get blocked() { return t('packages.state.blocked'); },
  get current() { return t('packages.state.current'); },
  get local() { return t('packages.state.local'); },
  get unknown() { return t('packages.state.unknown'); },
  get available() { return t('packages.state.available'); },
};

// Statuszeile einer Kachel als Klartext (nie nur Farbe). Ohne erreichbare
// Registry heisst der Zustand ausdruecklich "unbekannt", nie "aktuell".
export function tileStatusText(tile) {
  if (!tile) return '';
  if (tile.enabled === false) return t('packages.tile.disabled');
  if (tile.state === 'unknown') return t('packages.tile.updateStatusUnknown');
  if (tile.state === 'blocked') {
    const reason = tile.blockedReason ?? tile.reason ?? t('packages.tile.missingRequirement');
    return t('packages.tile.blockedWithReason', { reason });
  }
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
    return { state: 'unknown', reason: t('packages.reason.registryUnavailable') };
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
        reason: t('packages.reason.needsGateway', { min, gateway: gatewayVersion }),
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
    return t('packages.reason.needsGateway', { min, gateway: gatewayVersion });
  }
  return null;
}

export const PACKAGE_KIND_LABELS = {
  get driver() { return t('packages.kind.driver'); },
  get template() { return t('packages.kind.template'); },
};

// Art eines Pakets: Treiber oder Vorlage (Faehigkeiten sind keine Paket-Kacheln).
export function packageKindOf(raw) {
  return raw === 'template' ? 'template' : 'driver';
}

export function packageKindLabel(kind) {
  return PACKAGE_KIND_LABELS[packageKindOf(kind)];
}

// Basis-Sprachkennung ("de-DE" -> "de"); nur exakte ISO-639-1-Basen, sonst null.
export function baseLanguageTag(value) {
  if (typeof value !== 'string') return null;
  const base = value.trim().toLowerCase().split('-')[0];
  return /^[a-z]{2}$/.test(base) ? base : null;
}

function installedTile(pkg, entry, decision, opts = {}) {
  const name = pkg.name ?? entry?.name ?? pkg.id;
  const updateAvailable = decision.state === 'update';
  const version = pkg.version ?? entry?.version ?? '';
  const registryVersion = entry?.version ?? null;
  const kind = packageKindOf(pkg.kind ?? entry?.kind);
  const installedLanguage = baseLanguageTag(pkg?.language);
  const registryLanguage = opts.registryLanguage ?? null;
  const languageMismatch = Boolean(
    opts.registryAvailable
    && entry
    && installedLanguage !== null
    && registryLanguage !== null
    && installedLanguage !== registryLanguage
  );
  return {
    id: pkg.id,
    name,
    summary: pkg.summary ?? entry?.summary ?? '',
    version,
    registryVersion,
    kind,
    kindLabel: packageKindLabel(kind),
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
    updateLabel: updateAvailable
      ? t('packages.tile.updateLabel', { from: version, to: registryVersion })
      : '',
    blockedReason: decision.state === 'blocked' ? decision.reason : null,
    reason: decision.reason ?? null,
    registryName: entry?.name ?? null,
    installedLanguage,
    registryLanguage,
    languageMismatch,
  };
}

function availableTile(entry, gatewayVersion, registryLanguage) {
  const name = entry.name ?? entry.id;
  const blockedReason = blockedReasonFor(entry, gatewayVersion);
  const state = blockedReason ? 'blocked' : 'available';
  const kind = packageKindOf(entry.kind);
  return {
    id: entry.id,
    name,
    summary: entry.summary ?? '',
    version: entry.version ?? '',
    registryVersion: entry.version ?? null,
    kind,
    kindLabel: packageKindLabel(kind),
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
    installedLanguage: null,
    registryLanguage,
    languageMismatch: false,
  };
}

// Leitet aus GET /admin/api/packages + Gateway-Version die beiden Kachel-
// bereiche ab: installierte Pakete (mit Update-Badge) und verfuegbare
// Registry-Pakete ohne Installation. language ist die aktive Registry-Sprache.
export function derivePackageTiles({ installed = [], registry = [], registryError = null, gatewayVersion = '', language = null } = {}) {
  const registryList = Array.isArray(registry) ? registry : [];
  const registryAvailable = Array.isArray(registry) && !registryError;
  const entryById = new Map(registryList.map((e) => [e.id, e]));
  const registryBase = baseLanguageTag(language);
  // Faehigkeiten sind keine Pakete und erscheinen nie als installierbare Kachel.
  const installedList = (Array.isArray(installed) ? installed : []).filter((p) => p?.kind !== 'capability');
  const installedIds = new Set(installedList.map((p) => p.id));
  const installedTiles = installedList.map((pkg) => {
    const entry = entryById.get(pkg.id);
    const decision = derivePackageState(pkg, entry, { registryError, gatewayVersion, registryAvailable });
    return installedTile(pkg, entry, decision, {
      registryAvailable,
      registryLanguage: registryAvailable ? registryBase : null,
    });
  });
  const availableTiles = registryAvailable
    ? registryList.filter((e) => !installedIds.has(e.id)).map((e) => availableTile(e, gatewayVersion, registryBase))
    : [];
  return {
    installed: installedTiles,
    available: availableTiles,
    registryError: registryError ?? null,
    gatewayVersion: gatewayVersion ?? null,
    updateCount: installedTiles.filter((t) => t.updateAvailable).length,
    languageMismatchCount: installedTiles.filter((t) => t.languageMismatch).length,
  };
}

// Textsuche ueber Name, Kurzbeschreibung, Id, Version, Kategorie und Art;
// optional nur Kacheln mit verfuegbarem Update und/oder Art (driver|template).
export function filterPackageTiles(tiles, { query = '', onlyUpdates = false, kind = '' } = {}) {
  const needle = String(query ?? '').trim().toLowerCase();
  const kindFilter = kind === 'driver' || kind === 'template' ? kind : '';
  return (Array.isArray(tiles) ? tiles : []).filter((tile) => {
    if (onlyUpdates && !tile?.updateAvailable) return false;
    if (kindFilter && packageKindOf(tile?.kind) !== kindFilter) return false;
    if (!needle) return true;
    return [tile?.name, tile?.summary, tile?.id, tile?.version, tile?.category, tile?.kindLabel, tile?.enabled === false ? t('packages.search.disabled') : '']
      .some((v) => String(v ?? '').toLowerCase().includes(needle));
  });
}

// Werte dieser Parameter bleiben einzeilig; Zeilenumbrueche werden beim
// Sammeln zu Leerzeichen normalisiert (der Server prueft weiterhin).
export function singleLineValue(raw) {
  return String(raw ?? '').replace(/[\r\n]+/g, ' ');
}

// Mehrzeilige Text-Parameter (multiline: true) behalten Umbrueche und sind auf
// dieselbe Laenge begrenzt wie die serverseitige Validierung.
export const MULTILINE_PARAM_MAX_LENGTH = 2000;

export function isMultilineParam(param) {
  if (!param || typeof param !== 'object' || param.secret === true) return false;
  if (param.type === 'password') return false;
  return param.multiline === true && (param.type ?? 'text') === 'text';
}

// Exportierte Textkonstanten fuer Fremdmodule (capabilities.js, packages.js)
// werden in syncPackageTexts() an die aktive UI-Sprache angepasst; intern
// liefern die Helfer die Texte direkt ueber t().
export let HYBRID_SENDER_HINT = '';

let syncedLanguage = null;
export function syncPackageTexts() {
  const language = getUiLanguage();
  if (language === syncedLanguage) return;
  syncedLanguage = language;
  HYBRID_SENDER_HINT = t('packages.param.hybridSenderHint');
  ASSIST_PRIVACY_HINT = t('packages.assist.privacyHint');
  ASSIST_DISABLED_HINT = t('packages.assist.disabledHint');
  ASSIST_UNVERIFIED_LABEL = t('packages.assist.unverified');
  ASSIST_WISH_EMPTY_ERROR = t('packages.assist.wishEmpty');
  ASSIST_WISH_TOO_LONG_ERROR = t('packages.assist.wishTooLong', { max: ASSIST_WISH_MAX_LENGTH });
  TEMPLATE_DIALOG_HINT = t('packages.hint.templateDialog');
  TEMPLATE_SHELL_HINT = t('packages.hint.templateShell');
  LEGACY_CAPABILITY_HINT = t('packages.hint.legacyCapability');
  CONFIG_DANGER_ACK_LABEL = t('packages.config.dangerAckLabel');
  FOLLOWUP_HELP = t('packages.rules.followUpHelp');
  FOLLOWUP_KEYWORDS_HELP = t('packages.rules.followUpKeywordsHelp');
  MODES_HELP = t('packages.rules.modesHelp');
}

// Lange freie Textfelder (z. B. Beschreibung) als mehrzeiliges Feld, damit der
// Wert auch im Grid vollstaendig lesbar ist. Kein eigener Param-Typ.
export function isLongTextParam(param) {
  if (!param || typeof param !== 'object' || param.secret === true) return false;
  const type = param.type ?? 'text';
  if (type !== 'text') return false;
  const key = String(param.key ?? '');
  const label = String(param.label ?? '');
  return /(^|_)(description|beschreibung)$/i.test(key) || /beschreibung/i.test(label);
}

// Ein Parameter = eine Grid-Zelle. Label, Eingabe und Hilfe muessen zusammen
// bleiben, sonst legt das Formular-Grid sie als eigene Zellen nebeneinander
// und die Hilfe steht beim falschen Feld. Lange Hilfetexte liegen wie in den
// Einstellungen hinter einem "?"-Button (globaler Overlay-Handler in app.js).
export function paramForm(manifest, current = {}, opts = {}) {
  const lanKeys = Array.isArray(opts?.allowPrivate) ? opts.allowPrivate : [];
  const allowPrivate = new Set(lanKeys.map((k) => String(k)));
  const assistCommandNote = opts?.assistCommandNote === true;
  return (manifest?.params ?? []).map((p) => {
    const isSet = current[p.key] != null && current[p.key] !== '';
    const isUrl = p.type === 'url';
    const isCommand = p.type === 'command';
    const isMultiline = isMultilineParam(p);
    const isLongText = !isMultiline && isLongTextParam(p);
    const type = p.type === 'password' || p.secret ? 'password' : p.type === 'number' ? 'number' : isUrl ? 'url' : 'text';
    const placeholder = p.placeholder ?? p.default ?? (isUrl ? 'https://…' : '');
    const required = p.required && !(type === 'password' && isSet) ? ' *' : '';
    const help = p.help
      ? `<button type="button" class="help" data-help="${esc(p.help)}" aria-label="${esc(t('packages.param.helpAria', { label: p.label }))}">?</button>`
      : '';
    const head = `<div class="field-head"><label for="param-${esc(p.key)}">${esc(p.label)}${required}</label>${help}</div>`;
    const showWhen = p.showWhenMode === 'hybrid' || p.showWhenMode === 'llm' ? p.showWhenMode : '';
    const modeAttrs = showWhen
      ? ` data-show-when-mode="${showWhen}"${p.required ? ' data-required="1"' : ''}`
      : '';
    const fieldAttrs = showWhen ? ` data-show-when-mode-field="${showWhen}"` : '';
    const modeHint = showWhen
      ? `<div class="field-help cap-hybrid-hint">${esc(t('packages.param.hybridSenderHint'))}</div>`
      : '';
    if (type === 'password') {
      const ph = isSet ? t('packages.param.secretSet') : placeholder;
      return `<div class="field"${fieldAttrs}>${head}<input id="param-${esc(p.key)}" data-param="${esc(p.key)}" type="password" placeholder="${esc(ph)}" value=""></div>`;
    }
    const val = isSet ? current[p.key] : (p.default ?? '');
    if (isCommand) {
      const note = assistCommandNote
        ? `<div id="cap-assist-command-note" class="field-help cap-assist-command-note" hidden>${esc(t('packages.assist.unverified'))}</div>`
        : '';
      return `<div class="field span-full"${fieldAttrs}>${head}<textarea id="param-${esc(p.key)}" data-param="${esc(p.key)}" rows="3" class="mono" placeholder="${esc(placeholder)}" data-single-line${modeAttrs}>${esc(val)}</textarea>${note}${modeHint}</div>`;
    }
    if (isMultiline) {
      return `<div class="field span-full"${fieldAttrs}>${head}<textarea id="param-${esc(p.key)}" data-param="${esc(p.key)}" rows="5" class="plain" maxlength="${MULTILINE_PARAM_MAX_LENGTH}" placeholder="${esc(placeholder)}"${modeAttrs}>${esc(val)}</textarea>${modeHint}</div>`;
    }
    if (isLongText) {
      return `<div class="field span-full"${fieldAttrs}>${head}<textarea id="param-${esc(p.key)}" data-param="${esc(p.key)}" rows="2" class="plain" placeholder="${esc(placeholder)}" data-single-line${modeAttrs}>${esc(val)}</textarea>${modeHint}</div>`;
    }
    const lan = isUrl
      ? `<label class="pkg-check"><input type="checkbox" data-lan-param="${esc(p.key)}"${allowPrivate.has(String(p.key)) ? ' checked' : ''}> ${esc(t('packages.param.lanTarget'))}</label>`
      : '';
    const numberAttrs = type === 'number'
      ? `${typeof p.minimum === 'number' && Number.isFinite(p.minimum) ? ` min="${esc(String(p.minimum))}"` : ''}${typeof p.maximum === 'number' && Number.isFinite(p.maximum) ? ` max="${esc(String(p.maximum))}"` : ''} step="${p.integer === true ? '1' : 'any'}"`
      : '';
    return `<div class="field"${fieldAttrs}>${head}<input id="param-${esc(p.key)}" data-param="${esc(p.key)}" type="${type}" placeholder="${esc(placeholder)}" value="${esc(val)}" title="${esc(val)}"${modeAttrs}${numberAttrs}>${lan}${modeHint}</div>`;
  }).join('');
}

// Kurzbeschreibung der Vorlage im Create-/Bearbeiten-Dialog (nur UI, dezent
// unter der Kopfzeile). Alt-Faehigkeiten ohne Manifest liefern ''.
export function templateDescriptionHtml(cfg) {
  const manifest = cfg?.manifest && typeof cfg.manifest === 'object' ? cfg.manifest : null;
  const raw = manifest?.description ?? manifest?.summary ?? '';
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return '';
  return `<p class="field-help pkg-template-desc">${esc(text)}</p>`;
}

// Kopfblock des Create-/Bearbeiten-Dialogs: optional Name/Version der Vorlage
// plus Kurzbeschreibung in einer Karte. Ohne beides liefert er ''.
export function templateHeadHtml(cfg, opts = {}) {
  const name = String(opts?.name ?? '').trim();
  const version = String(opts?.version ?? '').trim();
  const meta = name
    ? `<p class="field-help cap-template-meta">${esc(t('packages.template.label'))} <strong>${esc(name)}</strong>${version ? ` · v${esc(version)}` : ''}</p>`
    : '';
  const desc = templateDescriptionHtml(cfg);
  if (!meta && !desc) return '';
  return `<div class="cap-template-head">${meta}${desc}</div>`;
}

// ---- KI-Ausfuellhilfe (nur Vorschlag, nichts wird gespeichert) ----

export const ASSIST_WISH_MAX_LENGTH = 500;
export let ASSIST_PRIVACY_HINT = '';
export let ASSIST_DISABLED_HINT = '';
export let ASSIST_UNVERIFIED_LABEL = '';
export let ASSIST_WISH_EMPTY_ERROR = '';
export let ASSIST_WISH_TOO_LONG_ERROR = '';
// Vorlagenneutrale Felder fuer unbekannte Vorlagen ohne Server-Feldliste
// (kein command, damit kein Shell-Feld in andere Vorlagen leckt).
const NEUTRAL_ASSIST_FIELDS = [
  { key: 'title', labelKey: 'packages.assist.field.title' },
  { key: 'description', labelKey: 'packages.assist.field.description' },
];
const SHELL_ASSIST_FIELDS = [
  ...NEUTRAL_ASSIST_FIELDS,
  { key: 'command', labelKey: 'packages.assist.field.command' },
  { key: 'triggers', labelKey: 'packages.assist.field.triggers' },
];
const WEATHER_ASSIST_FIELDS = [
  ...NEUTRAL_ASSIST_FIELDS,
  { key: 'triggers', labelKey: 'packages.assist.field.triggers' },
  { key: 'latitude', labelKey: 'packages.assist.field.latitude' },
  { key: 'longitude', labelKey: 'packages.assist.field.longitude' },
  { key: 'timezone', labelKey: 'packages.assist.field.timezone' },
  { key: 'attribution', labelKey: 'packages.assist.field.attribution' },
];
// Portainer hat kein description-Feld (und keine Verbindungsdaten im Vorschlag).
const PORTAINER_ASSIST_FIELDS = [
  { key: 'title', labelKey: 'packages.assist.field.title' },
  { key: 'triggers', labelKey: 'packages.assist.field.triggers' },
];
const TEMPLATE_ASSIST_FIELDS = {
  'shell-command': SHELL_ASSIST_FIELDS,
  'open-meteo-wetter': WEATHER_ASSIST_FIELDS,
  'portainer': PORTAINER_ASSIST_FIELDS,
};
const CAPABILITY_TITLE_PLACEHOLDER_KEYS = {
  'shell-command': 'capabilities.title.placeholder.shell',
  'open-meteo-wetter': 'capabilities.title.placeholder.weather',
  'beispiel-http': 'capabilities.title.placeholder.http',
  'victoriametrics-telegraf': 'capabilities.title.placeholder.metrics',
  'aufgabenliste': 'capabilities.title.placeholder.todo',
  'beispiel-home-assistant': 'capabilities.title.placeholder.home',
  'beispiel-llm': 'capabilities.title.placeholder.llm',
  'portainer': 'capabilities.title.placeholder.portainer',
  'strompreis': 'capabilities.title.placeholder.electricity',
};
const ASSIST_WISH_PLACEHOLDER_KEYS = {
  'shell-command': 'packages.assist.wishPlaceholder.shell',
  'open-meteo-wetter': 'packages.assist.wishPlaceholder.weather',
  'portainer': 'packages.assist.wishPlaceholder.portainer',
};
const ASSIST_FIELD_IDS = {
  title: 'cap-assist-title',
  description: 'cap-assist-desc',
  command: 'cap-assist-cmd',
  triggers: 'cap-assist-triggers',
};

function templateIdOf(cfg, templateId) {
  const explicit = typeof templateId === 'string' ? templateId.trim() : '';
  if (explicit) return explicit;
  const fromCfg = cfg?.template_id ?? cfg?.id;
  return typeof fromCfg === 'string' ? fromCfg.trim() : '';
}

// Titel-Platzhalter im Erstellen-Dialog je Vorlage; unbekannt -> neutral.
export function capabilityTitlePlaceholder(templateId) {
  const id = typeof templateId === 'string' ? templateId.trim() : '';
  return t(Object.hasOwn(CAPABILITY_TITLE_PLACEHOLDER_KEYS, id)
    ? CAPABILITY_TITLE_PLACEHOLDER_KEYS[id]
    : 'capabilities.title.placeholder');
}

// KI-Wunsch-Platzhalter je Vorlage; unbekannt -> neutral.
export function assistWishPlaceholder(cfg, templateId) {
  const id = templateIdOf(cfg, templateId);
  return t(Object.hasOwn(ASSIST_WISH_PLACEHOLDER_KEYS, id)
    ? ASSIST_WISH_PLACEHOLDER_KEYS[id]
    : 'packages.assist.wishPlaceholder');
}

function normalizeAssistFields(input) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(input) ? input : []) {
    const rawKey = typeof item === 'string' ? item : item?.key;
    const key = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!key || seen.has(key)) continue;
    const rawLabel = item && typeof item === 'object' ? item.label : '';
    const label = typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim() : key;
    seen.add(key);
    out.push({ key, label });
  }
  return out;
}

function defaultAssistFields(templateId) {
  const id = typeof templateId === 'string' ? templateId.trim() : '';
  const defs = Object.hasOwn(TEMPLATE_ASSIST_FIELDS, id) ? TEMPLATE_ASSIST_FIELDS[id] : NEUTRAL_ASSIST_FIELDS;
  return defs.map((field) => ({ key: field.key, label: t(field.labelKey) }));
}

function resolveAssistFields(source) {
  const raw = Array.isArray(source)
    ? source
    : source && typeof source === 'object'
      ? source.fields
        ?? source.fieldKeys
        ?? source.assistFields
        ?? (source.cfg ? assistFields(source.cfg, source.templateId) : undefined)
      : undefined;
  const normalized = normalizeAssistFields(raw);
  if (normalized.length) return normalized;
  const fallbackId = source && typeof source === 'object' ? source.templateId : undefined;
  return defaultAssistFields(fallbackId);
}

// Feldliste der KI-Ausfuellhilfe aus der Server-Config; ohne fields gilt die
// vorlagenspezifische Liste (Shell unveraendert, Wetter ohne command, unbekannt
// nur neutrale Felder).
export function assistFields(cfg, templateId) {
  const fromCfg = assistSupported(cfg) ? normalizeAssistFields(cfg.assist.fields) : [];
  return fromCfg.length ? fromCfg : defaultAssistFields(templateIdOf(cfg, templateId));
}

// Abschnitt nur bei unterstuetzter Vorlage (cfg.assist vom Server).
export function assistSupported(cfg) {
  return Boolean(cfg && typeof cfg === 'object' && cfg.assist && typeof cfg.assist === 'object');
}

// Sperre, solange der KI-Akzeptanztest nicht bestanden ist.
export function assistBlocked(cfg) {
  return assistSupported(cfg) && cfg.assist.status !== 'passed';
}

// Manuelle Parameter: nicht von der KI-Feldsliste abgedeckt, nicht bedingt
// ausgeblendet und ohne reinen Vorgabewert (z. B. Verbindungsdaten wie URL
// oder API-Key). Generisch aus den Parametern der Vorlage abgeleitet.
export function assistManualParams(source, opts = {}) {
  const params = Array.isArray(source?.params)
    ? source.params
    : Array.isArray(opts?.params)
      ? opts.params
      : [];
  const fields = Array.isArray(opts?.fields) && opts.fields.length
    ? normalizeAssistFields(opts.fields)
    : assistFields(source, opts?.templateId);
  const assistKeys = new Set(fields.map(({ key }) => key));
  const out = [];
  const seen = new Set();
  for (const p of params) {
    const key = typeof p?.key === 'string' ? p.key.trim() : '';
    if (!key || seen.has(key) || assistKeys.has(key)) continue;
    if (p.hidden === true || p.showWhenMode) continue;
    const hasDefault = p.default !== undefined && p.default !== null && String(p.default) !== '';
    if (p.required !== true && hasDefault) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

function manualHintHtml(buttonId) {
  return `<div class="cap-assist-manual" id="${esc(buttonId)}-wrap">
      <p class="field-help">${esc(t('packages.assist.manualConnectionHint'))}</p>
      <button id="${esc(buttonId)}" class="btn small" type="button" data-goto-manual="1">${esc(t('packages.assist.gotoManualFields'))}</button>
    </div>`;
}

// Der Bestaetigungs-Haken fuer lesende Testabfragen betrifft nur die
// Assist-Specs mit Testwerkzeug/Funktionsvorschlaegen (Portainer, Wetter).
export function assistSupportsTestTool(cfg, templateId) {
  const id = templateIdOf(cfg, templateId);
  if (id === 'portainer' || id === 'open-meteo-wetter') return true;
  return Boolean(cfg && typeof cfg === 'object' && cfg.assist && cfg.assist.suggestFunctions === true);
}

function assistDangerousAckRelevant(cfg, templateId) {
  return assistSupportsTestTool(cfg, templateId);
}

// Markup des Panels „Mit KI vorschlagen“ im Create-Dialog (Teil von
// #cap-prefill; die Radio-Auswahl in capabilities.js blendet es ein/aus).
export function assistSectionHtml(cfg, opts = {}) {
  if (!assistSupported(cfg)) return '';
  const blocked = assistBlocked(cfg);
  const hidden = opts?.hidden === true ? ' hidden' : '';
  const wishPlaceholder = assistWishPlaceholder(cfg, opts?.templateId);
  const manualHtml = assistManualParams(cfg, opts).length
    ? manualHintHtml('cap-assist-goto-manual')
    : '';
  const dangerousAckHtml = assistDangerousAckRelevant(cfg, opts?.templateId)
    ? `<label class="pkg-check cap-assist-dangerous-ack-wrap"><input id="cap-assist-dangerous-ack" type="checkbox"> ${esc(t('packages.assist.dangerousAck'))}</label>`
    : '';
  return `<div id="cap-assist" class="cap-prefill-block cap-assist" data-fill-panel="assist"${hidden}>
    <div class="field">
      <div class="field-head"><label for="cap-assist-wish">${esc(t('packages.assist.wishLabel'))}</label></div>
      <textarea id="cap-assist-wish" data-cap-assist="1" rows="2" maxlength="${ASSIST_WISH_MAX_LENGTH}" placeholder="${esc(wishPlaceholder)}"></textarea>
      <div class="field-help">${esc(t('packages.assist.privacyHint'))}</div>
    </div>
    ${manualHtml}
    ${dangerousAckHtml}
    ${blocked ? `<p id="cap-assist-blocked" class="field-help">${esc(t('packages.assist.disabledHint'))}</p>` : ''}
    <div class="pkg-dialog-actions">
      <button id="cap-assist-go" class="btn" type="button"${blocked ? ' disabled' : ''}>${esc(t('packages.assist.generate'))}</button>
    </div>
    <div id="cap-assist-status" class="field-help"></div>
    <div id="cap-assist-result"></div>
  </div>`;
}

function normalizeFunctionNames(input) {
  const out = [];
  for (const item of Array.isArray(input) ? input : []) {
    const raw = typeof item === 'string' ? item : item?.name;
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

// Vorlagen, bei denen die KI eine Funktionsauswahl vorschlagen darf.
export function assistSuggestFunctions(cfg, templateId) {
  if (templateIdOf(cfg, templateId) === 'portainer') return true;
  return Boolean(cfg && typeof cfg === 'object' && cfg.assist && cfg.assist.suggestFunctions === true);
}

// Gewaehlte Funktionsnamen eines Vorschlags (nur bekannte, im cfg-Format).
export function assistSuggestedFunctions(suggestion, opts = {}) {
  if (!suggestion || typeof suggestion !== 'object') return [];
  const enabled = opts?.suggestFunctions === true
    || assistSuggestFunctions(opts?.cfg ?? opts, opts?.templateId ?? opts?.cfg?.id);
  if (!enabled) return [];
  const raw = normalizeFunctionNames(suggestion.functions);
  if (!raw.length) return [];
  const knownRaw = Array.isArray(opts?.functions)
    ? opts.functions
    : Array.isArray(opts?.cfg?.functions)
      ? opts.cfg.functions
      : [];
  const known = new Set(normalizeFunctionNames(knownRaw));
  if (!known.size) return raw;
  return raw.filter((name) => known.has(name));
}

// Funktionsnamen, die beim Uebernehmen eine abweichende Auswahl setzen.
export function assistOverwrittenFunctions(currentNames, suggestion, opts = {}) {
  const suggested = assistSuggestedFunctions(suggestion, opts);
  if (!suggested.length) return [];
  const current = new Set(normalizeFunctionNames(currentNames));
  if (suggested.length === current.size && suggested.every((name) => current.has(name))) return [];
  return suggested;
}

// Request-Body fuer POST /admin/api/capabilities/assist. `current` enthaelt
// nur Spec-Felder (Strings) und optional die Funktionsauswahl; `context`
// traegt Verbindungsdaten fuer den eigenen Server (nie ans LLM).
export function buildAssistRequest(opts = {}) {
  const body = {
    templateId: String(opts?.templateId ?? ''),
    wish: String(opts?.wish ?? '').trim(),
  };
  const fields = resolveAssistFields(opts);
  const specKeys = new Set(fields.map(({ key }) => key));
  const current = opts?.current && typeof opts.current === 'object' ? opts.current : null;
  const selectedFunctions = normalizeFunctionNames(
    Array.isArray(opts?.functions)
      ? opts.functions
      : current && Array.isArray(current.functions)
        ? current.functions
        : [],
  );
  if (current) {
    const picked = {};
    for (const { key } of fields) {
      const value = current[key];
      if (typeof value === 'string' && value.trim()) picked[key] = value;
    }
    if (selectedFunctions.length) picked.functions = selectedFunctions;
    if (Object.keys(picked).length) body.current = picked;
  }
  const contextIn = opts?.context && typeof opts.context === 'object' ? opts.context : null;
  const rawForm = contextIn?.params && typeof contextIn.params === 'object' ? contextIn.params : {};
  const manifestParams = Array.isArray(opts?.params)
    ? opts.params
    : Array.isArray(opts?.cfg?.params)
      ? opts.cfg.params
      : [];
  const contextParams = {};
  for (const p of manifestParams) {
    const key = typeof p?.key === 'string' ? p.key.trim() : '';
    if (!key || specKeys.has(key) || !Object.hasOwn(rawForm, key)) continue;
    contextParams[key] = String(rawForm[key] ?? '');
  }
  const contextFunctions = Array.isArray(contextIn?.functions)
    ? normalizeFunctionNames(contextIn.functions)
    : selectedFunctions;
  const allowPrivateRaw = Array.isArray(contextIn?.allowPrivate)
    ? contextIn.allowPrivate
    : Array.isArray(opts?.allowPrivate)
      ? opts.allowPrivate
      : [];
  const context = {
    params: contextParams,
    functions: contextFunctions,
    allowPrivate: allowPrivateRaw.map(String).filter(Boolean),
  };
  if (assistSupportsTestTool(opts?.cfg ?? opts, opts?.templateId)) {
    context.dangerousAck = contextIn?.dangerousAck === true;
  }
  body.context = context;
  return body;
}

// Die Felder, die „Uebernehmen“ ersetzt, generisch ueber die Feldliste der
// Vorlage. Unbekannte Schluessel werden verworfen, leere Strings bleiben.
export function assistApplyValues(suggestion, opts) {
  const s = suggestion && typeof suggestion === 'object' ? suggestion : {};
  const values = {};
  for (const { key } of resolveAssistFields(opts)) {
    const value = s[key];
    values[key] = value === undefined || value === null ? '' : String(value);
  }
  return values;
}

// Gefuellte Felder, die beim Uebernehmen ueberschrieben werden (Schluessel).
// Mit suggestion werden nur Felder genannt, die der Vorschlag auch fuellt.
export function assistOverwrittenFields(fields = {}, suggestion, opts) {
  const useSuggestion = suggestion && typeof suggestion === 'object';
  return resolveAssistFields(opts)
    .map(({ key }) => key)
    .filter((key) => {
      if (String(fields?.[key] ?? '').trim() === '') return false;
      if (useSuggestion && String(suggestion?.[key] ?? '').trim() === '') return false;
      return true;
    });
}

// Hinweise in der Vorschlagskarte: ueberschriebene Felder und Funktionsauswahl.
export function assistCardNotesHtml(opts = {}) {
  const labelsByKey = new Map(resolveAssistFields(opts).map(({ key, label }) => [key, label]));
  const labels = (Array.isArray(opts?.overwritten) ? opts.overwritten : [])
    .map((key) => labelsByKey.get(key))
    .filter(Boolean);
  const parts = [];
  if (labels.length) {
    parts.push(`<p class="field-help cap-assist-replace">${esc(t('packages.assist.replacedNote', { labels: labels.join(', ') }))}</p>`);
  }
  const fnNames = (Array.isArray(opts?.overwrittenFunctions) ? opts.overwrittenFunctions : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean);
  if (fnNames.length) {
    parts.push(`<p class="field-help cap-assist-functions-note">${esc(t('packages.assist.functionsNote', { functions: fnNames.join(', ') }))}</p>`);
  }
  return parts.join('');
}

function assistTestRunsHtml(response) {
  const runs = (Array.isArray(response?.testRuns) ? response.testRuns : [])
    .map((run) => ({
      functionName: String(run?.functionName ?? '').trim(),
      ok: run?.ok === true,
      code: typeof run?.code === 'string' ? run.code.trim() : '',
    }))
    .filter((run) => run.functionName || run.code || run.ok);
  if (!runs.length) return '';
  const okCount = runs.filter((run) => run.ok).length;
  const failed = runs.filter((run) => !run.ok);
  const summary = failed.length === 0
    ? t(okCount === 1 ? 'packages.assist.testRuns.okOne' : 'packages.assist.testRuns.okOther', { count: okCount })
    : t('packages.assist.testRuns.mixed', { ok: okCount, failed: failed.length });
  const failureParts = failed
    .map((run) => [run.functionName, run.code].filter(Boolean).join(': '))
    .filter(Boolean);
  const failures = failureParts.length
    ? ` <span class="cap-assist-testrun-failures">${esc(failureParts.join(', '))}</span>`
    : '';
  return `<p class="field-help cap-assist-testruns" id="cap-assist-testruns"><strong>${esc(t('packages.assist.testRuns.heading'))}</strong> ${esc(summary)}${failures}</p>`;
}

// Karte „KI-Vorschlag“ bzw. Ablehnungsmeldung. Alle LLM-Felder werden maskiert.
export function assistSuggestionHtml(response, opts = {}) {
  if (!response || typeof response !== 'object') return '';
  const suggestion = response.suggestion;
  if (suggestion === null || suggestion === undefined) {
    const message = String(response.message ?? '').trim() || t('packages.assist.noSuggestion');
    return `<div class="cap-assist-message" id="cap-assist-message"><p class="field-help">${esc(message)}</p></div>`;
  }
  if (typeof suggestion !== 'object') return '';
  const specs = resolveAssistFields(opts);
  const manualHtml = assistManualParams(opts?.cfg ?? opts, { fields: specs, templateId: opts?.templateId }).length
    ? manualHintHtml('cap-assist-goto-manual-card')
    : '';
  const explanation = String(response.explanation ?? '');
  const warnings = (Array.isArray(response.warnings) ? response.warnings : [])
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  const notes = assistCardNotesHtml({
    overwritten: opts?.overwritten,
    overwrittenFunctions: opts?.overwrittenFunctions,
    fields: specs,
  });
  const warningHtml = warnings.length
    ? `<div class="cap-assist-warnings" id="cap-assist-warnings"><strong>${esc(t('packages.assist.warnings'))}</strong><ul class="pkg-danger-list">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>`
    : '';
  const suggestedFunctions = assistSuggestedFunctions(suggestion, opts);
  const functionsHtml = suggestedFunctions.length
    ? `<p class="cap-assist-field" id="cap-assist-functions-line"><strong>${esc(t('packages.assist.functionsLabel'))}</strong> <span id="cap-assist-functions">${esc(suggestedFunctions.join(', '))}</span></p>`
    : '';
  const testRunsHtml = assistTestRunsHtml(response);
  const fieldHtml = specs.map(({ key, label }) => {
    if (!Object.hasOwn(suggestion, key)) return '';
    const rawValue = suggestion[key];
    if (rawValue === undefined || rawValue === null) return '';
    const value = String(rawValue);
    if (key === 'triggers' && value.trim() === '') return '';
    const id = ASSIST_FIELD_IDS[key] ?? `cap-assist-${key}`;
    if (key === 'command') {
      return `<div class="cap-assist-field"><strong>${esc(label)}:</strong><pre class="cap-assist-command mono" id="${esc(id)}">${esc(value)}</pre></div>`;
    }
    const shown = key === 'attribution' && value === '' ? t('packages.assist.emptyHidden') : value;
    return `<p class="cap-assist-field"><strong>${esc(label)}:</strong> <span id="${esc(id)}">${esc(shown)}</span></p>`;
  }).join('\n    ');
  return `<div class="cap-assist-card" id="cap-assist-card">
    <h4>${esc(t('packages.assist.cardTitle'))}</h4>
    <p class="field-help cap-assist-pending" id="cap-assist-pending">${esc(t('packages.assist.pending'))}</p>
    ${fieldHtml}
    ${functionsHtml}
    ${testRunsHtml}
    <p class="cap-assist-field" id="cap-assist-explanation"><strong>${esc(t('packages.assist.explanation'))}</strong> <span>${esc(explanation)}</span></p>
    ${warningHtml}
    ${manualHtml}
    <div id="cap-assist-notes">${notes}</div>
    <div class="pkg-dialog-actions">
      <button id="cap-assist-apply" class="btn primary" type="button">${esc(t('packages.assist.apply'))}</button>
      <button id="cap-assist-discard" class="btn" type="button">${esc(t('packages.assist.discard'))}</button>
    </div>
  </div>`;
}

// Parameter, die nur zur Faehigkeit gehoeren (scope "capability" oder
// type "command"): werden beim Vorlagen-Install/-Konfig nicht angezeigt.
export function isCapabilityOnlyParam(param) {
  if (!param || typeof param !== 'object') return false;
  return param.scope === 'capability' || param.type === 'command';
}

export function templateParamList(params) {
  return (Array.isArray(params) ? params : []).filter((p) => !isCapabilityOnlyParam(p));
}

export function templateHasCapabilityParams(params) {
  return (Array.isArray(params) ? params : [])
    .some((p) => p && typeof p === 'object' && p.scope === 'capability');
}

// Parameterbereich im Vorlagen-Konfig-/Install-Dialog: stellt einstellbare
// Vorlagenwerte dar oder erklaert fehlende Werte (bei Faehigkeits-Parametern
// mit Verweis auf die Faehigkeits-Seite statt des irrefuehrenden Vorlagen-Hilfetexts).
export function configParamsHtml({ isTemplate = false, params = [], values = {} } = {}) {
  const raw = Array.isArray(params) ? params : [];
  const visible = isTemplate ? templateParamList(raw) : raw;
  if (visible.length) {
    return `<div class="form-grid">${paramForm({ params: visible }, values)}</div>`;
  }
  if (isTemplate) {
    if (templateHasCapabilityParams(raw)) {
      return `<p class="field-help pkg-template-capability-params">${esc(t('packages.config.templateCapabilityParams'))}</p>`;
    }
    return `<p class="field-help">${esc(t('packages.config.templateNoValues'))}</p>`;
  }
  return `<p class="field-help">${esc(t('packages.dialog.noParams'))}</p>`;
}

// Warnbox fuer Shell-Befehle: vollstaendiger Befehl (bzw. alt -> neu) und
// Bestaetigungs-Checkbox. Texte werden HTML-maskiert.
export function commandRiskHtml({ commands = [], reasons = [], changes = [], urlChanges = [], ackId = 'cap-danger-ack' } = {}) {
  const cmds = (Array.isArray(commands) ? commands : []).map((c) => ({
    name: String(c?.name ?? ''),
    command: String(c?.command ?? ''),
  }));
  const chg = (Array.isArray(changes) ? changes : []).map((c) => ({
    name: String(c?.name ?? ''),
    from: String(c?.from ?? ''),
    to: String(c?.to ?? ''),
  }));
  const urlChg = (Array.isArray(urlChanges) ? urlChanges : []).map((c) => ({
    name: String(c?.name ?? ''),
    from: String(c?.from ?? ''),
    to: String(c?.to ?? ''),
  }));
  const rs = (Array.isArray(reasons) ? reasons : []).map((r) => String(r ?? '').trim()).filter(Boolean);
  const hasCommand = chg.length > 0 || cmds.length > 0;
  const parts = [];
  if (chg.length) {
    parts.push(`<ul class="pkg-items-list">${chg.map((c) => `<li>${esc(c.name)}: <code>${esc(c.from)}</code> → <code>${esc(c.to)}</code></li>`).join('')}</ul>`);
  } else if (cmds.length) {
    parts.push(`<ul class="pkg-items-list">${cmds.map((c) => `<li>${esc(c.name)}: <code>${esc(c.command)}</code></li>`).join('')}</ul>`);
  }
  if (urlChg.length) {
    parts.push(`<ul class="pkg-items-list">${urlChg.map((c) => `<li>${esc(c.name)}: <code>${esc(c.from)}</code> → <code>${esc(c.to)}</code></li>`).join('')}</ul>`);
  }
  if (rs.length) {
    parts.push(`<ul class="pkg-danger-list">${rs.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`);
  }
  const body = parts.length
    ? parts.join('')
    : `<p class="field-help">${hasCommand
      ? esc(t('packages.risk.shellExecuted'))
      : esc(t('packages.risk.confirmAction'))}</p>`;
  if (hasCommand) {
    return `<div class="error-text pkg-danger">${esc(t('packages.risk.shellTitle'))}
    ${body}
    <label class="pkg-check"><input id="${esc(ackId)}" type="checkbox"> ${esc(t('packages.risk.shellAck'))}</label>
  </div>`;
  }
  return `<div class="error-text pkg-danger">${esc(t('packages.risk.confirmTitle'))}
    ${body}
    <label class="pkg-check"><input id="${esc(ackId)}" type="checkbox"> ${esc(t('packages.risk.confirmAck'))}</label>
  </div>`;
}

// Anzeige einer Vorschau-Ausfuehrung (POST /capabilities/preview/execute).
// Erfolg zeigt die tatsaechliche Antwort prominent in <pre>, dazu Testanfrage,
// Modus, verwendete Funktionen und Dauer. Fehler werden inline und DE/EN
// uebersetzt dargestellt; alles HTML-maskiert.
const PREVIEW_RUN_ERROR_KEYS = {
  dangerous_ack: 'packages.previewRun.error.dangerousAck',
  dangerous_ack_required: 'packages.previewRun.error.dangerousAck',
  rate_limited: 'packages.previewRun.error.rateLimited',
  preview_test_rate_limited: 'packages.previewRun.error.rateLimited',
  preview_rate_limited: 'packages.previewRun.error.rateLimited',
  too_many_requests: 'packages.previewRun.error.rateLimited',
  preview_stale: 'packages.previewRun.error.stale',
  preview_invalid: 'packages.previewRun.error.invalid',
  timeout: 'packages.previewRun.error.timeout',
  preview_timeout: 'packages.previewRun.error.timeout',
  preview_execute_failed: 'packages.previewRun.failed',
  network_error: 'packages.previewRun.error.network',
};

export function previewRunErrorText(code, message = '') {
  const c = String(code ?? '').trim();
  const key = c ? PREVIEW_RUN_ERROR_KEYS[c] : '';
  if (key && hasKey(key)) return t(key);
  const fallback = String(message ?? '').trim();
  return fallback || t('packages.previewRun.failed');
}

function previewRunModeLabel(mode) {
  const value = String(mode ?? '').trim();
  if (!value) return '';
  const key = `packages.rules.modePreview.${value}`;
  return hasKey(key) ? t(key) : value;
}

export function previewRunResultHtml(result) {
  if (!result || typeof result !== 'object') return '';
  if (result.ok !== true) {
    const rawError = result.error;
    const errorObj = rawError && typeof rawError === 'object' ? rawError : {};
    const code = String(errorObj.code ?? result.code ?? '').trim();
    const message = String(
      (typeof rawError === 'string' ? rawError : '')
      || (typeof errorObj.message === 'string' ? errorObj.message : '')
      || (typeof result.message === 'string' ? result.message : '')
    ).trim();
    const text = previewRunErrorText(code, message);
    const errors = (Array.isArray(result.errors) ? result.errors : [])
      .map((entry) => String(entry ?? '').trim())
      .filter(Boolean);
    const errorList = errors.length
      ? `<ul class="pkg-items-list">${errors.map((entry) => `<li class="error-text">${esc(entry)}</li>`).join('')}</ul>`
      : '';
    return `<div class="cap-preview-run-result"><pre class="preview-result error-text">${esc(text)}</pre>${errorList}</div>`;
  }
  const output = String(result.output ?? '');
  const input = String(result.input ?? '');
  const mode = String(result.mode ?? '').trim();
  const durationValue = Number(result.durationMs);
  const durationMs = Number.isFinite(durationValue) && durationValue >= 0 ? durationValue : 0;
  const tools = (Array.isArray(result.tools) ? result.tools : [])
    .map((tool) => ({
      name: String(tool?.name ?? '').trim(),
      ok: tool?.ok === true,
      durationMs: Number.isFinite(Number(tool?.durationMs)) ? Number(tool.durationMs) : null,
    }))
    .filter((tool) => tool.name);
  const parts = [];
  parts.push(`<h4>${esc(t('packages.previewRun.outputHeading'))}</h4>`);
  parts.push(output
    ? `<pre class="preview-result" id="cap-preview-output">${esc(output)}</pre>`
    : `<p class="field-help" id="cap-preview-output">${esc(t('packages.previewRun.noOutput'))}</p>`);
  const meta = [];
  if (mode) meta.push(`${t('packages.previewRun.modeLabel')}: ${previewRunModeLabel(mode)}`);
  meta.push(t('packages.previewRun.duration', { durationMs }));
  parts.push(`<p class="field-help cap-preview-run-meta">${esc(meta.join(' · '))}</p>`);
  parts.push(`<h4>${esc(t('packages.previewRun.inputHeading'))}</h4>`);
  parts.push(input
    ? `<pre class="preview-result" id="cap-preview-input">${esc(input)}</pre>`
    : `<p class="field-help">${esc(t('packages.previewRun.noInput'))}</p>`);
  parts.push(`<h4>${esc(t('packages.previewRun.toolsHeading'))}</h4>`);
  if (tools.length) {
    parts.push(`<ul class="pkg-items-list">${tools.map((tool) => {
      const status = tool.ok ? t('packages.previewRun.toolOk') : t('packages.previewRun.toolFailed');
      const duration = tool.durationMs !== null ? ` · ${tool.durationMs} ms` : '';
      return `<li>${esc(tool.name)} · ${esc(status)}${esc(duration)}</li>`;
    }).join('')}</ul>`);
  } else {
    parts.push(`<p class="field-help">${esc(t('packages.previewRun.noTools'))}</p>`);
  }
  return `<div class="cap-preview-run-result">${parts.join('')}</div>`;
}

// Leitlinien des Rezepts (nur UI-Anzeige, nie Agent-Prompt): einklappbar,
// Zeilen als Absaetze und "- "-Eintraege als echte Liste. Alles wird
// HTML-maskiert, damit Manifest-Texte kein Markup ausfuehren koennen.
export function guideHtml(guide, opts = {}) {
  const text = typeof guide === 'string' ? guide.trim() : '';
  if (!text) return '';
  const open = opts?.open === true ? ' open' : '';
  const blocks = [];
  let listItems = [];
  const flushList = () => {
    if (!listItems.length) return;
    blocks.push(`<ul>${listItems.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`);
    listItems = [];
  };
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('- ')) {
      const item = line.slice(2).trim();
      if (item) listItems.push(item);
      continue;
    }
    flushList();
    const cls = blocks.length === 0 ? ' class="pkg-guide-intro"' : '';
    blocks.push(`<p${cls}>${esc(line)}</p>`);
  }
  flushList();
  return `<details class="pkg-guide"${open}><summary>${esc(t('packages.guide.heading'))}</summary><div class="pkg-guide-body">${blocks.join('')}</div></details>`;
}

// Hinweis fuer Vorlagen in den Paketdialogen (verfuegbar und installiert).
export let TEMPLATE_DIALOG_HINT = '';

// Unverbindlicher Hinweis bei gefaehrlichen Vorlagen: kein Install-Ack.
export let TEMPLATE_SHELL_HINT = '';

// Leitlinien in den Paketdialogen: nur fuer Treiber-Pakete. Bei Vorlagen
// gehoeren sie zur daraus angelegten Faehigkeit und werden im
// Faehigkeiten-Dialog gezeigt.
export function packageGuideHtml(kind, guide) {
  if (packageKindOf(kind) === 'template') return '';
  return guideHtml(guide);
}

// Hinweis im Faehigkeiten-Dialog fuer Alt-Faehigkeiten ohne lesbares Manifest:
// Parameter sind dort nicht aenderbar, weil die gespeicherte Vorlage fehlt.
export let LEGACY_CAPABILITY_HINT = '';

// Abschnitt „Fragen der Vorlage“ im Faehigkeiten-Dialog: bei Legacy nur der
// Hinweis, sonst die Parameterfelder der Vorlage (oder der Leer-Hinweis).
export function capabilityQuestionsHtml(cfg) {
  const heading = `<h4>${esc(t('packages.questions.heading'))}</h4>`;
  if (cfg?.legacy) {
    return `${heading}\n    <p class="field-help">${esc(t('packages.hint.legacyCapability'))}</p>`;
  }
  const params = cfg?.params ?? [];
  return `${heading}\n    ${params.length
    ? `<div class="form-grid">${paramForm({ params }, cfg?.values ?? {}, { allowPrivate: cfg?.allowPrivate ?? [] })}</div>`
    : `<p class="field-help">${esc(t('packages.questions.none'))}</p>`}`;
}

const DEPENDENT_KIND_LABELS = {
  get server() { return t('packages.kind.server'); },
  get function() { return t('packages.kind.function'); },
  get action() { return t('packages.kind.action'); },
  get index() { return t('packages.kind.index'); },
  get httpConnection() { return t('packages.kind.httpConnection'); },
  get allowTools() { return t('packages.kind.allowTools'); },
};

function dependentKind(kind) {
  return DEPENDENT_KIND_LABELS[kind] ?? String(kind ?? t('packages.kind.element'));
}

// Klartext-Zeilen fuer die Warnung vor dem Deaktivieren: was gesperrt wird,
// was geteilt aktiv bleibt und welche eigenen Vorgaenge referenzieren.
export function dependentLines(info) {
  const stops = (Array.isArray(info?.stops) ? info.stops : [])
    .map((s) => `${dependentKind(s?.kind)} ${s?.name ?? ''}`.trim());
  const shared = (Array.isArray(info?.shared) ? info.shared : [])
    .map((s) => {
      const others = (Array.isArray(s?.packages) ? s.packages : []).map(String).filter(Boolean);
      const suffix = others.length
        ? t('packages.dep.staysActiveBecause', { others: others.join(', ') })
        : t('packages.dep.staysActive');
      return `${dependentKind(s?.kind)} ${s?.name ?? ''}${suffix}`.trim();
    });
  const dependents = (Array.isArray(info?.dependents) ? info.dependents : [])
    .map((d) => {
      const via = d?.via === 'mcp.call' ? 'mcp.call' : t('packages.kind.function');
      return t('packages.dep.via', {
        action: d?.action ?? '',
        target: d?.target ?? '',
        via,
      }).trim();
    });
  return { stops, shared, dependents };
}

// Gefahren-Bestaetigung: Sobald ein Treiber oder eine Aenderung Gefahren
// meldet, muss der Nutzer die Checkbox ausdruecklich setzen. Vorlagen sind
// ausgenommen: Sie speichern nur das Manifest, die Bestaetigung erfolgt erst
// beim Anlegen/Aendern einer Faehigkeit. Ohne Gefahren ist keine Bestaetigung
// noetig.
export function dangerAckRequired(danger, kind) {
  if (packageKindOf(kind) === 'template') return false;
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

// Gefahrenanzeige fuer Vorlagen im Paketdialog: konkrete dangerousItems
// werden fuer jede Vorlage maskiert aufgelistet; der Shell-Hinweis erscheint
// nur bei tatsaechlich shell-faehigen Vorlagen (usesShell === true). Kein
// Rueckfall von usesShell auf dangerous; fehlendes usesShell gilt als false.
export function templateDangerHtml(preview, isTemplate) {
  if (isTemplate !== true) return '';
  const p = preview && typeof preview === 'object' ? preview : {};
  const items = (Array.isArray(p.dangerousItems) ? p.dangerousItems : [])
    .map((item) => String(item).trim())
    .filter(Boolean);
  const blocks = [];
  if (items.length) {
    blocks.push(`<div class="error-text pkg-danger">${esc(t('packages.dialog.warnPrefix'))}<ul class="pkg-danger-list">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></div>`);
  }
  if (p.usesShell === true) {
    blocks.push(`<div class="field-help">${esc(t('packages.dialog.warnPrefix'))} ${esc(TEMPLATE_SHELL_HINT)}</div>`);
  }
  return blocks.join('');
}

// Gefahrenhinweis im Konfigurationsdialog: konkrete Manifest-Hinweise als
// Liste; ohne Einzelpunkte bleibt der allgemeine Satz. Die Texte stammen aus
// dem Manifest und werden maskiert; Parameterwerte tauchen hier nie auf.
export function configDangerHtml(cfg) {
  if (cfg?.dangerous !== true) return '';
  const items = (Array.isArray(cfg.dangerousItems) ? cfg.dangerousItems : [])
    .map((item) => String(item).trim())
    .filter(Boolean);
  if (!items.length) {
    return `<div class="error-text pkg-danger">${esc(t('packages.config.dangerIntro'))}</div>`;
  }
  return `<div class="error-text pkg-danger">${esc(t('packages.config.dangerHeading'))}<ul class="pkg-danger-list">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></div>`
    + `<p class="field-help">${esc(t('packages.config.dangerHelp'))}</p>`;
}

export let CONFIG_DANGER_ACK_LABEL = '';

// Erkennt die Ablehnung der Konfig-Route wegen fehlender Gefahren-Bestätigung
// (stabiler Code `dangerous_ack` oder Hinweis in der Fehlermeldung).
export function isDangerAckRejection(err) {
  if (!err) return false;
  const data = err.data && typeof err.data === 'object' ? err.data : null;
  if (err.code === 'dangerous_ack' || data?.code === 'dangerous_ack') return true;
  const text = [data?.error, err.message].filter((v) => typeof v === 'string').join(' ');
  return /dangerous_ack/.test(text);
}

// Steuerung der Bestaetigungs-Checkbox im Konfigurationsdialog: anfangs
// verborgen und Speichern aktiv; erst nach einer danger_ack-Ablehnung sichtbar
// und gesperrt, bis der Haken gesetzt ist.
export function configSaveControl(ackRequired, ackChecked) {
  const required = ackRequired === true;
  return {
    showAck: required,
    saveDisabled: required && ackChecked !== true,
  };
}

// Anzahl lokal abweichender Elemente aus einer Vorschau (Diff oder Report).
export function localDeviationCount(preview) {
  const c = preview?.counts ?? {};
  return Number(c.keptLocal ?? 0) + Number(c.keptShared ?? 0) + Number(c.kept ?? 0);
}

export function updateNotice(version, preview) {
  const v = String(version ?? '').trim() || '?';
  const n = localDeviationCount(preview);
  if (!n) return t('packages.update.installed', { version: v });
  const baseKey = n === 1 ? 'packages.update.notice.one' : 'packages.update.notice.other';
  return t(baseKey, { version: v, count: n });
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
    return t('packages.restart.requiredNamed', { names: names.join(', ') });
  }
  return t('packages.restart.required');
}

const KIND_LABELS = {
  get server() { return t('packages.kind.server'); },
  get function() { return t('packages.kind.function'); },
  get action() { return t('packages.kind.action'); },
  get index() { return t('packages.kind.index'); },
  get httpConnection() { return t('packages.kind.httpConnection'); },
  get allowTools() { return t('packages.kind.allowTools'); },
};

function kindLabel(kind) {
  return KIND_LABELS[kind] ?? String(kind ?? t('packages.kind.element'));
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
  if (counts.added) parts.push(t('packages.summary.added', { count: counts.added }));
  if (counts.changed) parts.push(t('packages.summary.changed', { count: counts.changed }));
  if (counts.removed) parts.push(t('packages.summary.removed', { count: counts.removed }));
  if (counts.restored) parts.push(t('packages.summary.restored', { count: counts.restored }));
  if (counts.keptLocal) parts.push(t('packages.summary.keptLocal', { count: counts.keptLocal }));
  if (counts.keptShared) parts.push(t('packages.summary.keptShared', { count: counts.keptShared }));
  if (counts.kept) parts.push(t('packages.summary.kept', { count: counts.kept }));
  if (counts.conflicts) {
    const key = counts.conflicts === 1 ? 'packages.summary.conflicts.one' : 'packages.summary.conflicts.other';
    parts.push(t(key, { count: counts.conflicts }));
  }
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
        lines.push(t('packages.line.new', { label }));
        break;
      case 'changed':
        counts.changed++;
        lines.push(t('packages.line.changed', { label }));
        break;
      case 'removed':
        counts.removed++;
        lines.push(t('packages.line.removed', { label }));
        break;
      case 'restored':
        counts.restored++;
        lines.push(t('packages.line.restored', { label }));
        break;
      case 'conflict': {
        const key = String(item?.key ?? `${item?.kind ?? ''}:${item?.name ?? ''}`);
        conflictKeys.push(key);
        lines.push(t('packages.line.conflict', { label }));
        break;
      }
      case 'keptLocal':
        counts.keptLocal++;
        lines.push(t('packages.line.keptLocal', { label }));
        break;
      case 'keptShared':
        counts.keptShared++;
        lines.push(t('packages.line.keptShared', { label }));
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
  const add = (keys, bucket, lineKey) => {
    for (const key of Array.isArray(keys) ? keys : []) {
      counts[bucket]++;
      lines.push(t(lineKey, { label: formatKey(key) }));
    }
  };
  add(report.created, 'added', 'packages.line.new');
  add(report.updated, 'changed', 'packages.line.changed');
  add(report.removed, 'removed', 'packages.line.removed');
  add(report.restored, 'restored', 'packages.line.restored');
  add(report.keptLocal, 'keptLocal', 'packages.line.keptLocal');
  add(report.keptShared, 'keptShared', 'packages.line.keptShared');
  add(report.kept, 'kept', 'packages.line.keptLocal');
  if (Array.isArray(report.unchanged)) counts.unchanged += report.unchanged.length;
  const conflictKeys = (Array.isArray(report.conflicts) ? report.conflicts : []).map(String);
  return buildPreview(lines, counts, conflictKeys, report);
}

// Einheitlicher Einstieg fuer Diff- oder Install-Antwort.
export function updatePreview(payload) {
  if (payload && (Array.isArray(payload.diffs) || Array.isArray(payload))) return diffPreview(payload);
  return installPreview(payload);
}

// Leermeldung der Diff-Vorschau: ein Versionssprung ohne inhaltliche
// Diff-Eintraege ist kein "bereits auf Registry-Stand".
export function emptyDiffMessage({ mode, installedVersion, targetVersion } = {}) {
  const from = String(installedVersion ?? '');
  const to = String(targetVersion ?? '');
  if (mode === 'update' && from && to && from !== to) {
    return t('packages.diff.emptyBetween', { from, to });
  }
  return t('packages.diff.empty');
}

// ---- Regeln (Anwender-Sicht: Schalter innerhalb des Vorlagen-Rahmens) ----

export const RULE_MODES = ['deterministic', 'llm', 'hybrid'];
// Anzeige-Reihenfolge der exklusiven Arbeitsweise-Slots.
export const WORK_MODES = ['deterministic', 'hybrid', 'llm'];
export const MODE_LABELS = {
  get deterministic() { return t('packages.rules.mode.deterministic'); },
  get hybrid() { return t('packages.rules.mode.hybrid'); },
  get llm() { return t('packages.rules.mode.llm'); },
};
export const MODE_DESCRIPTIONS = {
  get deterministic() { return t('packages.rules.modeDesc.deterministic'); },
  get hybrid() { return t('packages.rules.modeDesc.hybrid'); },
  get llm() { return t('packages.rules.modeDesc.llm'); },
};
export const FOLLOWUP_MODES = ['inherit', 'yes', 'no', 'llm'];
export const FOLLOWUP_LABELS = {
  get inherit() { return t('packages.rules.followUp.inherit'); },
  get yes() { return t('common.yes'); },
  get no() { return t('common.no'); },
  get llm() { return t('packages.rules.followUp.llm'); },
};
export const FOLLOWUP_OPTIONS = FOLLOWUP_MODES.map((value) => ({
  value,
  get label() { return Object.hasOwn(FOLLOWUP_LABELS, value) ? FOLLOWUP_LABELS[value] : value; },
}));
export let FOLLOWUP_HELP = '';
export let FOLLOWUP_KEYWORDS_HELP = '';
export let MODES_HELP = '';
export function manifestHasRuleActions(manifest) {
  const actions = Array.isArray(manifest?.actions) ? manifest.actions : [];
  return actions.some((a) => a?.mode_from_rules === true);
}
export function configHasRuleActions(cfg) {
  if (cfg?.hasRuleActions === true) return true;
  return manifestHasRuleActions(cfg?.manifest);
}
export const DEFAULT_RULES = {
  write: false,
  confirm: true,
  ssml: false,
  askWhenUnsure: true,
  index: false,
  internet: false,
  shell: false,
  modes: ['deterministic', 'llm', 'hybrid'],
  followUp: 'inherit',
  followUpKeywords: [],
};

// Schalter-Definitionen mit Gettern, damit der Sprachwechsel live wirkt.
export const RULE_DEFS = [
  {
    key: 'write',
    get label() { return t('packages.rules.write.label'); },
    get help() { return t('packages.rules.write.help'); },
  },
  {
    key: 'confirm',
    get label() { return t('packages.rules.confirm.label'); },
    get help() { return t('packages.rules.confirm.help'); },
  },
  {
    key: 'ssml',
    get label() { return t('packages.rules.ssml.label'); },
    get help() { return t('packages.rules.ssml.help'); },
  },
  {
    key: 'askWhenUnsure',
    get label() { return t('packages.rules.askWhenUnsure.label'); },
    get help() { return t('packages.rules.askWhenUnsure.help'); },
  },
  {
    key: 'index',
    get label() { return t('packages.rules.index.label'); },
    get help() { return t('packages.rules.index.help'); },
  },
  {
    key: 'internet',
    get label() { return t('packages.rules.internet.label'); },
    get help() { return t('packages.rules.internet.help'); },
  },
  {
    key: 'shell',
    get label() { return t('packages.rules.shell.label'); },
    get help() { return t('packages.rules.shell.help'); },
    risky: true,
  },
];

function rulesObject(raw) {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

// Komma-getrennte Eingabe (UI) oder String-Liste (API) -> normalisierte Liste:
// trimmen, klein schreiben, leere verwerfen, Duplikate entfernen.
export function parseFollowUpKeywords(raw) {
  const parts = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  const out = [];
  for (const part of parts) {
    if (typeof part !== 'string') continue;
    const word = part.trim().toLowerCase();
    if (word && !out.includes(word)) out.push(word);
  }
  return out;
}

export function normalizeFollowUpKeywords(raw) {
  if (Array.isArray(raw) || typeof raw === 'string') return parseFollowUpKeywords(raw);
  return [];
}

function rulesBases(raw) {
  const base = rulesObject(raw);
  const out = { ...DEFAULT_RULES, modes: [...DEFAULT_RULES.modes], followUpKeywords: [] };
  for (const def of RULE_DEFS) {
    if (typeof base[def.key] === 'boolean') out[def.key] = base[def.key];
  }
  if (Array.isArray(base.modes)) {
    const picked = base.modes.filter(
      (m, i) => RULE_MODES.includes(m) && base.modes.indexOf(m) === i
    );
    if (picked.length) out.modes = picked;
  }
  if (typeof base.followUp === 'string' && FOLLOWUP_MODES.includes(base.followUp)) {
    out.followUp = base.followUp;
  }
  if (Array.isArray(base.followUpKeywords)) {
    out.followUpKeywords = parseFollowUpKeywords(base.followUpKeywords);
  }
  return out;
}

// Regeln mit sicheren Vorgaben auffuellen (gleiches Verhalten wie die
// Manifest-Normalisierung im Gateway). `base` liefert fehlende Felder.
export function normalizeRuleInput(raw, base) {
  const fallback = base === undefined ? rulesBases(undefined) : normalizeRuleInput(base);
  const source = rulesObject(raw);
  const out = { ...fallback, modes: [...fallback.modes], followUpKeywords: [...fallback.followUpKeywords] };
  for (const def of RULE_DEFS) {
    if (typeof source[def.key] === 'boolean') out[def.key] = source[def.key];
  }
  if (Array.isArray(source.modes)) {
    const picked = source.modes.filter(
      (m, i) => RULE_MODES.includes(m)
        && fallback.modes.includes(m)
        && source.modes.indexOf(m) === i
    );
    if (picked.length) out.modes = picked;
  }
  if (typeof source.followUp === 'string' && FOLLOWUP_MODES.includes(source.followUp)) {
    out.followUp = source.followUp;
  }
  if (Array.isArray(source.followUpKeywords)) {
    out.followUpKeywords = parseFollowUpKeywords(source.followUpKeywords);
  }
  return out;
}

// Kurz-Label fuer die Uebersicht ("Standard (global)" / "Ja" / ...).
export function followUpLabel(rulesRaw) {
  const r = normalizeRuleInput(rulesRaw);
  return FOLLOWUP_LABELS[r.followUp] ?? FOLLOWUP_LABELS.inherit;
}

// Gleiche Prioritaet wie selectedRuleMode im Gateway: llm > hybrid > deterministic.
function pickStoredMode(modes) {
  if (!Array.isArray(modes) || !modes.length) return null;
  if (modes.includes('llm')) return 'llm';
  if (modes.includes('hybrid')) return 'hybrid';
  if (modes.includes('deterministic')) return 'deterministic';
  return null;
}

function pickDefaultMode(template, defaultsRaw) {
  const allowed = template.modes;
  const rawDefaults = defaultsRaw && typeof defaultsRaw === 'object' && !Array.isArray(defaultsRaw) ? defaultsRaw : null;
  if (rawDefaults && Array.isArray(rawDefaults.modes)) {
    const fromDefaults = rawDefaults.modes.filter(
      (m, i) => RULE_MODES.includes(m) && allowed.includes(m) && rawDefaults.modes.indexOf(m) === i
    );
    if (fromDefaults.length) return fromDefaults[0];
  }
  if (allowed.length === 1) return allowed[0];
  if (allowed.includes('deterministic')) return 'deterministic';
  return allowed[0] ?? null;
}

function selectedModeFor(templateRaw, currentRaw, defaultsRaw) {
  const template = normalizeRuleInput(templateRaw);
  const allowed = template.modes;
  const rawCurrent = rulesObject(currentRaw);
  if (Array.isArray(rawCurrent.modes)) {
    const picked = rawCurrent.modes.filter(
      (m, i) => RULE_MODES.includes(m) && allowed.includes(m) && rawCurrent.modes.indexOf(m) === i
    );
    const stored = pickStoredMode(picked);
    if (stored) return stored;
  }
  return pickDefaultMode(template, defaultsRaw);
}

function isRuleMode(value) {
  return RULE_MODES.includes(value);
}

export function fixedModeReason(templateId) {
  const id = String(templateId ?? '').trim();
  let key = 'packages.rules.fixedReason.generic';
  if (id === 'portainer') key = 'packages.rules.fixedReason.portainer';
  else if (id === 'aufgabenliste') key = 'packages.rules.fixedReason.aufgabenliste';
  else if (id === 'beispiel-llm') key = 'packages.rules.fixedReason.beispielLlm';
  return t(key);
}

// Schalter und exklusive Arbeitsweise, die der Nutzer innerhalb der Vorlage
// waehlen darf. Was die Vorlage nicht erlaubt, ist gesperrt und nennt den
// Grund. Nachfragen (`confirm`) ist frei waehlbar.
export function ruleControls(templateRaw, currentRaw, defaultsRaw) {
  // Fremdmodule (capabilities.js) lesen die exportierten Textkonstanten nach
  // diesem Aufruf; daher hier an die aktive Sprache angleichen.
  syncPackageTexts();
  const template = normalizeRuleInput(templateRaw);
  const defaults = normalizeRuleInput(defaultsRaw, template);
  const selectedMode = selectedModeFor(templateRaw, currentRaw, defaultsRaw);
  const current = normalizeRuleInput(currentRaw, defaults);
  if (selectedMode) current.modes = [selectedMode];
  const switches = RULE_DEFS.map((def) => {
    if (def.key === 'confirm') {
      return {
        key: def.key,
        label: def.label,
        help: def.help,
        risky: false,
        checked: current.confirm === true,
        locked: false,
        lockReason: null,
      };
    }
    const allowed = template[def.key] === true;
    return {
      key: def.key,
      label: def.label,
      help: def.help,
      risky: def.risky === true,
      checked: allowed && current[def.key] === true,
      locked: !allowed,
      lockReason: allowed ? null : t('packages.rules.lockedByTemplate'),
    };
  });
  const singleAllowed = template.modes.length === 1;
  const modes = WORK_MODES.map((mode) => {
    const allowed = template.modes.includes(mode);
    return {
      mode,
      label: MODE_LABELS[mode] ?? mode,
      checked: allowed && mode === selectedMode,
      locked: !allowed || singleAllowed,
      lockReason: allowed ? null : t('packages.rules.modeNotAllowed'),
    };
  });
  const followUp = {
    value: current.followUp,
    templateValue: template.followUp,
    options: FOLLOWUP_OPTIONS.map((o) => ({ ...o })),
  };
  return { template, current, switches, modes, followUp, selectedMode };
}

// Auswahl auf den Vorlagen-Rahmen begrenzen: Arbeitsweise ist ein Singleton,
// Determinismus wird nie ungefragt beigemischt. Nachfragen, Nachfrage-Modus
// und Weiter-Woerter sind frei waehlbar (Vorgabe aus der Vorlage, sofern
// nichts gewaehlt wurde).
export function clampRulesToTemplate(templateRaw, selectionRaw, defaultsRaw) {
  const template = normalizeRuleInput(templateRaw);
  const defaults = normalizeRuleInput(defaultsRaw, template);
  const sel = rulesObject(selectionRaw);
  const out = { ...defaults, modes: ['deterministic'], followUpKeywords: [...defaults.followUpKeywords] };
  for (const def of RULE_DEFS) {
    if (def.key === 'confirm') {
      out.confirm = typeof sel.confirm === 'boolean' ? sel.confirm : defaults.confirm;
      continue;
    }
    const chosen = sel[def.key] === undefined ? defaults[def.key] === true : sel[def.key] === true;
    out[def.key] = template[def.key] === true && chosen;
  }
  const picked = Array.isArray(sel.modes)
    ? sel.modes.filter(
        (m, i) => RULE_MODES.includes(m) && template.modes.includes(m) && sel.modes.indexOf(m) === i
      )
    : [];
  const selected = pickStoredMode(picked) ?? pickDefaultMode(template, defaultsRaw) ?? 'deterministic';
  out.modes = [selected];
  out.followUp = typeof sel.followUp === 'string' && FOLLOWUP_MODES.includes(sel.followUp)
    ? sel.followUp
    : defaults.followUp;
  if (sel.followUpKeywords !== undefined) {
    out.followUpKeywords = normalizeFollowUpKeywords(sel.followUpKeywords);
  }
  return out;
}

// Klartext-Fehlermeldung wenn die Auswahl keine zulaessige Arbeitsweise hat.
export function rulesSelectionError(templateRaw, selectionRaw) {
  const template = normalizeRuleInput(templateRaw);
  const sel = rulesObject(selectionRaw);
  if (template.modes.includes('deterministic')) return null;
  if (Array.isArray(sel.modes) && sel.modes.length === 0) return t('packages.rules.selectAtLeastOne');
  const picked = (Array.isArray(sel.modes) ? sel.modes : template.modes).filter((m) => template.modes.includes(m));
  if (!picked.length) return t('packages.rules.selectAllowed');
  return null;
}

// Regeln einer Faehigkeit als Klartext-Zeilen (nie nur Schalter-Zustand).
export function ruleSummary(rulesRaw) {
  const raw = rulesObject(rulesRaw);
  const r = normalizeRuleInput(rulesRaw);
  const out = [r.write ? t('packages.rules.write.label') : t('packages.rules.readOnly')];
  out.push(t('packages.rules.summary.confirm', { label: r.confirm ? t('common.yes') : t('common.no') }));
  out.push(t('packages.rules.summary.ssml', { label: r.ssml ? t('common.yes') : t('common.no') }));
  if (r.askWhenUnsure) out.push(t('packages.rules.askWhenUnsure.label'));
  if (r.index) out.push(t('packages.rules.summary.usesDevices'));
  if (r.internet) out.push(t('packages.rules.summary.usesInternet'));
  if (r.shell) out.push(t('packages.rules.shell.label'));
  let mode = 'deterministic';
  if (Array.isArray(raw.modes) && raw.modes.length) {
    const valid = raw.modes.filter((m, i) => RULE_MODES.includes(m) && raw.modes.indexOf(m) === i);
    const stored = pickStoredMode(valid);
    if (stored) mode = stored;
  } else if (r.modes.length && !r.modes.includes('deterministic')) {
    const stored = pickStoredMode(r.modes);
    if (stored) mode = stored;
  }
  out.push(t('packages.rules.summary.modes', { modes: MODE_LABELS[mode] ?? mode }));
  out.push(t('packages.rules.summary.followUp', { label: FOLLOWUP_LABELS[r.followUp] ?? r.followUp }));
  if (r.followUpKeywords.length) {
    out.push(t('packages.rules.summary.keywords', { words: r.followUpKeywords.join(', ') }));
  }
  return out;
}

// Zustand des Arbeitsweise-Blocks: drei exklusive Slots, Festmodus mit
// Begruendung, Alt-Snapshot-Hinweise (ohne Schein-Radio) und Shell-LLM-Warnung.
export function workModeState(opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const templateId = String(o.templateId ?? '').trim();
  const manifest = o.manifest && typeof o.manifest === 'object' ? o.manifest : null;
  const legacy = o.legacy === true;
  const editing = o.editing === true;
  const controls = ruleControls(o.templateRules, o.currentRules, o.ruleDefaults);
  const template = controls.template;
  const allowed = WORK_MODES.filter((mode) => template.modes.includes(mode));
  const selectedByRules = controls.modes.find((control) => control.checked)?.mode ?? null;
  const hasRuleActions = o.hasRuleActions === true
    || (o.hasRuleActions !== false && manifestHasRuleActions(manifest));
  const actions = Array.isArray(manifest?.actions) ? manifest.actions : [];
  const fixedActions = actions.filter((a) => a && typeof a === 'object' && a.mode_from_rules !== true);
  const fixedModes = fixedActions.map((a) => a.mode).filter(isRuleMode);
  const allFixedSame = actions.length > 0
    && fixedActions.length === actions.length
    && fixedModes.length === actions.length
    && new Set(fixedModes).size === 1;
  let interactive = false;
  let selectedMode = null;
  let statusLine = '';
  let hint = '';
  if (hasRuleActions) {
    if (allowed.length === 1) {
      selectedMode = allowed[0];
      statusLine = t('packages.rules.modeFixedStatus', {
        mode: MODE_LABELS[selectedMode] ?? selectedMode,
        reason: fixedModeReason(templateId),
      });
    } else if (allowed.length > 1) {
      interactive = true;
      selectedMode = selectedByRules ?? allowed[0];
    }
  } else if (legacy || !manifest) {
    hint = t('packages.rules.legacyNoSnapshot');
  } else if (actions.length === 0) {
    hint = t('packages.rules.legacyFunctionsOnly');
  } else if (allFixedSame) {
    selectedMode = fixedModes[0];
    statusLine = allowed.length === 1
      ? t('packages.rules.modeFixedStatus', {
          mode: MODE_LABELS[selectedMode] ?? selectedMode,
          reason: fixedModeReason(templateId),
        })
      : t('packages.rules.legacyFixedMode', { mode: MODE_LABELS[selectedMode] ?? selectedMode });
  } else {
    hint = t('packages.rules.legacyMixedModes');
  }
  const snapshotReason = editing === true;
  const slots = WORK_MODES.map((mode) => {
    const allowedMode = template.modes.includes(mode);
    let lockReason = null;
    if (!allowedMode) {
      lockReason = snapshotReason ? t('packages.rules.modeSnapshotNotAllowed') : t('packages.rules.modeNotAllowed');
    }
    return {
      mode,
      label: MODE_LABELS[mode] ?? mode,
      description: MODE_DESCRIPTIONS[mode] ?? '',
      allowed: allowedMode,
      checked: selectedMode === mode,
      locked: !interactive || !allowedMode,
      lockReason,
    };
  });
  const shellAllowed = template.shell === true;
  const shellOn = shellAllowed && controls.current.shell === true;
  return {
    template: controls.template,
    current: controls.current,
    switches: controls.switches,
    followUp: controls.followUp,
    modeControls: controls.modes,
    slots,
    selectedMode,
    interactive,
    statusLine,
    hint,
    shellAllowed,
    shellWarning: shellOn && selectedMode === 'llm',
    templateId,
  };
}

// Verstaendliche Meldung fuer die Modus-Sperre des Aktionseditors.
export function actionSaveErrorText(error) {
  const data = error?.data && typeof error.data === 'object' ? error.data : {};
  const code = String(data.code ?? error?.code ?? '').trim();
  if (code !== 'invalid_action_mode_for_rules') return '';
  const list = Array.isArray(data.allowedModes) ? data.allowedModes.map(String).filter(Boolean) : [];
  let allowed = list.join(', ');
  if (!allowed) {
    const raw = String(data.error ?? error?.message ?? '');
    const match = raw.match(/\(([^)]+)\)/);
    allowed = match && match[1] ? match[1].trim() : '';
  }
  return allowed
    ? t('packages.action.modeNotAllowedByRules', { allowed })
    : t('packages.action.modeNotAllowedNoList');
}

// ---- Faehigkeiten (Ansicht, Namenspruefung, Vorschau) ----

const NAME_KIND_LABELS = {
  get capability() { return t('packages.name.capability'); },
  get action() { return t('packages.kind.action'); },
  get function() { return t('packages.kind.function'); },
  get trigger() { return t('packages.name.trigger'); },
};

export function describeNameMatch(match) {
  const kind = NAME_KIND_LABELS[match?.kind] ?? t('packages.name.entry');
  const existing = NAME_KIND_LABELS[match?.existingKind] ?? t('packages.name.entry');
  const value = t('packages.quote', { value: match?.value ?? '' });
  const other = t('packages.quote', { value: match?.existingValue ?? '' });
  const score = match?.score;
  if (score !== undefined && score !== null && Number.isFinite(Number(score))) {
    const text = getUiLanguage() === 'en'
      ? Number(score).toFixed(2)
      : Number(score).toFixed(2).replace('.', ',');
    return t('packages.similar.scored', { kind, value, existing, other, score: text });
  }
  return t('packages.similar.taken', { kind, value, existing, other });
}

export function similarHints(similar) {
  return (Array.isArray(similar) ? similar : []).map(describeNameMatch);
}

// Zustandsmodell der Faehigkeiten-Kacheln aus GET /admin/api/capabilities.
export function deriveCapabilityTiles(input = {}) {
  const list = Array.isArray(input?.capabilities)
    ? input.capabilities
    : Array.isArray(input) ? input : [];
  return list.map((cap) => {
    const title = cap.title ?? cap.id;
    const enabled = cap.enabled !== false;
    const rawAttention = cap.attention;
    const attention = rawAttention === true || rawAttention === 1 || rawAttention === '1';
    const templateInstalled = cap.template_installed !== false;
    const templateTitle = cap.template_title ?? cap.template_id ?? t('packages.cap.templateNone');
    const hints = [];
    if (cap.template_id && !templateInstalled) hints.push(t('packages.cap.hintTemplateMissing'));
    if (cap.template_update_available === true) hints.push(t('packages.cap.hintTemplateNewer'));
    return {
      id: cap.id,
      title,
      initial: initialFor(title, cap.id),
      templateId: cap.template_id ?? null,
      templateTitle,
      enabled,
      statusText: enabled ? t('packages.cap.active') : t('packages.cap.disabled'),
      attention,
      attentionLabel: attention ? t('packages.cap.attention') : '',
      deviation: cap.template_update_available === true
        ? t('packages.cap.templateNewer')
        : cap.template_id && !templateInstalled ? t('packages.cap.templateMissing') : null,
      hints,
      rules: cap.rules ?? null,
      followUpLabel: cap.rules ? followUpLabel(cap.rules) : null,
      version: cap.version ?? '',
      installedAt: cap.installed_at ?? null,
      items: Array.isArray(cap.items) ? cap.items : [],
    };
  });
}

export function filterCapabilities(tiles, { query = '' } = {}) {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) return Array.isArray(tiles) ? tiles : [];
  return (Array.isArray(tiles) ? tiles : []).filter((tile) => [
    tile?.title,
    tile?.templateTitle,
    tile?.statusText,
    tile?.attentionLabel,
    tile?.deviation,
    ...(Array.isArray(tile?.hints) ? tile.hints : []),
  ].some((v) => String(v ?? '').toLowerCase().includes(needle)));
}

// Vorschau-Antwort (POST /capabilities/preview) als pruefbares Modell.
export function capabilityPreviewModel(preview) {
  const p = preview && typeof preview === 'object' ? preview : {};
  const errors = (Array.isArray(p.errors) ? p.errors : []).map(String);
  const actions = (Array.isArray(p.actions) ? p.actions : []).map((a) => ({
    name: a?.name ?? '',
    mode: a?.mode ?? '',
    modeLabel: MODE_LABELS[a?.mode] ?? a?.mode ?? '',
    triggers: Array.isArray(a?.trigger_phrases) ? a.trigger_phrases.map(String) : [],
    systemPrompt: typeof a?.system_prompt === 'string' ? a.system_prompt : '',
  }));
  const similar = similarHints(p.similar);
  return {
    ok: errors.length === 0 && p.ok !== false,
    errors,
    title: p.title ?? null,
    slug: p.slug ?? null,
    functions: (Array.isArray(p.functions) ? p.functions : []).map(String),
    actions,
    httpConnections: (Array.isArray(p.httpConnections) ? p.httpConnections : []).map(String),
    indexes: (Array.isArray(p.indexes) ? p.indexes : []).map(String),
    rules: p.rules ?? null,
    similar,
    needsConfirm: p.confirmRequired === true || similar.length > 0,
    dangerous: p.dangerous === true,
    dangerousItems: (Array.isArray(p.dangerousItems) ? p.dangerousItems : []).map(String),
    infoItems: (Array.isArray(p.infoItems) ? p.infoItems : []).map(String),
    commands: (Array.isArray(p.commands) ? p.commands : []).map((c) => ({
      name: String(c?.name ?? ''),
      command: String(c?.command ?? ''),
    })),
    connections: (Array.isArray(p.connections) ? p.connections : []).map((c) => ({
      name: String(c?.name ?? ''),
      baseUrl: String(c?.baseUrl ?? ''),
      allowPrivate: c?.allowPrivate === true,
    })),
    urlChanges: (Array.isArray(p.urlChanges) ? p.urlChanges : []).map((c) => ({
      name: String(c?.name ?? ''),
      from: String(c?.from ?? ''),
      to: String(c?.to ?? ''),
    })),
  };
}

const PREVIEW_MODE_LABELS = {
  get deterministic() { return t('packages.rules.modePreview.deterministic'); },
  get hybrid() { return t('packages.rules.modePreview.hybrid'); },
  get llm() { return t('packages.rules.modePreview.llm'); },
};

const PREVIEW_RULE_KEYS = new Set([
  ...RULE_DEFS.map((def) => def.key),
  'modes', 'followUp', 'followUpKeywords',
]);

function hasPreviewRuleKeys(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return false;
  return Object.keys(rules).some((key) => PREVIEW_RULE_KEYS.has(key));
}

// Klartext-Zeilen „Das entsteht“ aus dem Vorschau-Modell.
export function previewCreateLines(model) {
  const lines = [];
  const quote = (value) => t('packages.quote', { value });
  for (const name of model?.functions ?? []) lines.push(t('packages.preview.function', { name: quote(name) }));
  for (const a of model?.actions ?? []) {
    const mode = PREVIEW_MODE_LABELS[a.mode] ?? a.mode ?? a.modeLabel ?? '';
    const triggers = (a.triggers ?? []).length
      ? t('packages.preview.actionTriggers', { triggers: a.triggers.map(quote).join(', ') })
      : '';
    lines.push(`${t('packages.preview.action', { name: quote(a.name), mode })}${triggers}`);
  }
  const connections = Array.isArray(model?.connections) ? model.connections : [];
  if (connections.length) {
    for (const c of connections) {
      const lan = c.allowPrivate ? t('packages.preview.lan') : '';
      lines.push(t('packages.preview.connection', { name: quote(c.name), url: c.baseUrl, lan }).trim());
    }
  } else {
    for (const name of model?.httpConnections ?? []) {
      lines.push(t('packages.preview.connectionNoUrl', { name: quote(name) }));
    }
  }
  for (const key of model?.indexes ?? []) lines.push(t('packages.preview.index', { name: quote(key) }));
  if (hasPreviewRuleKeys(model?.rules)) {
    lines.push(t('packages.preview.rules', { rules: ruleSummary(model.rules).join(' · ') }));
  }
  return lines;
}

function isUrlParam(p) {
  return p?.type === 'url';
}

function isSecretParam(p) {
  return p?.type === 'password' || p?.secret === true;
}

function allFunctionNames(functions) {
  return (Array.isArray(functions) ? functions : [])
    .map((f) => String(typeof f === 'string' ? f : f?.name ?? '').trim())
    .filter(Boolean);
}

function selectedExampleFunctions(functions, example) {
  const all = allFunctionNames(functions);
  if (example && Array.isArray(example.functions) && example.functions.length) {
    const wanted = new Set(example.functions.map(String));
    const picked = all.filter((name) => wanted.has(name));
    if (picked.length) return picked;
  }
  return all;
}

// Ausgangszustand des Formulars: nur URL- und Secret-Felder uebernehmen
// vorhandene Werte (z. B. cfg.values), alle uebrigen Felder starten leer.
export function emptyFormState({
  params = [],
  functions = [],
  templateRules = undefined,
  ruleDefaults = undefined,
  values = undefined,
  cfgValues = undefined,
  allowPrivate = [],
} = {}) {
  const source = values && typeof values === 'object'
    ? values
    : cfgValues && typeof cfgValues === 'object'
      ? cfgValues
      : {};
  const lan = new Set((Array.isArray(allowPrivate) ? allowPrivate : []).map(String));
  const outParams = {};
  const keepLan = [];
  for (const p of Array.isArray(params) ? params : []) {
    const key = String(p?.key ?? '');
    if (!key) continue;
    const url = isUrlParam(p);
    const secret = isSecretParam(p);
    if (url || secret) {
      const raw = Object.hasOwn(source, key) ? source[key] : undefined;
      outParams[key] = raw !== undefined && raw !== null && String(raw) !== '' ? String(raw) : '';
    } else {
      outParams[key] = '';
    }
    if (url && lan.has(key)) keepLan.push(key);
  }
  return {
    title: '',
    params: outParams,
    rules: clampRulesToTemplate(templateRules, undefined, ruleDefaults),
    functions: allFunctionNames(functions),
    allowPrivate: keepLan,
  };
}

// Formularzustand beim Anwenden eines Beispiels: Secrets bleiben beim
// aktuellen Feldwert, URLs behalten ihren Wert und LAN-Haken ohne Beispielwert,
// uebrige Felder kommen aus dem Beispiel oder dem Manifest-Default.
export function exampleFormState({
  params = [],
  functions = [],
  templateRules = undefined,
  ruleDefaults = undefined,
  example = null,
  current = {},
  currentValues = undefined,
  allowPrivate = undefined,
} = {}) {
  const ex = example && typeof example === 'object' ? example : null;
  const cur = current && typeof current === 'object' ? current : {};
  const nestedParams = cur.params && typeof cur.params === 'object' ? cur.params : null;
  const directParams = currentValues && typeof currentValues === 'object' ? currentValues : null;
  const curParams = nestedParams ?? directParams ?? {};
  const lanRaw = Array.isArray(cur.allowPrivate)
    ? cur.allowPrivate
    : Array.isArray(allowPrivate)
      ? allowPrivate
      : [];
  const curLan = new Set(lanRaw.map(String));
  const exParams = ex?.params && typeof ex.params === 'object' ? ex.params : {};
  const values = {};
  const keepLan = [];
  for (const p of Array.isArray(params) ? params : []) {
    const key = String(p?.key ?? '');
    if (!key) continue;
    const url = isUrlParam(p);
    const secret = isSecretParam(p);
    if (secret) {
      values[key] = String(curParams[key] ?? '');
      continue;
    }
    if (url) {
      const provided = Boolean(ex) && Object.hasOwn(exParams, key);
      values[key] = provided ? String(exParams[key] ?? '') : String(curParams[key] ?? '');
      if (curLan.has(key)) keepLan.push(key);
      continue;
    }
    const provided = Boolean(ex) && Object.hasOwn(exParams, key);
    values[key] = provided ? String(exParams[key] ?? '') : String(p?.default ?? '');
  }
  const rules = clampRulesToTemplate(templateRules, ex?.rules, ruleDefaults);
  return {
    title: ex && typeof ex.title === 'string' ? ex.title : '',
    params: values,
    rules,
    functions: selectedExampleFunctions(functions, ex),
    allowPrivate: keepLan,
  };
}

function rulesEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Prueft, ob ein Modus-/Beispielwechsel verlierbare Werte oder Zustaende
// ersetzen wuerde. URL-, Secret-Felder und LAN-Haken allein zaehlen nicht.
export function hasLosableValues(opts = {}) {
  const params = Array.isArray(opts?.params) ? opts.params : [];
  const currentParams = opts?.currentParams && typeof opts.currentParams === 'object' ? opts.currentParams : {};
  if (String(opts?.title ?? '').trim() !== '') return true;
  for (const p of params) {
    const key = String(p?.key ?? '');
    if (!key || isUrlParam(p) || isSecretParam(p)) continue;
    if (String(currentParams[key] ?? '').trim() !== '') return true;
  }
  const functionNames = allFunctionNames(opts?.functions);
  if (functionNames.length) {
    const currentList = Array.isArray(opts?.currentFunctions) ? opts.currentFunctions : functionNames;
    const selected = new Set(currentList.map(String));
    if (!functionNames.every((name) => selected.has(name))) return true;
  }
  const defaultRules = clampRulesToTemplate(opts?.templateRules, undefined, opts?.ruleDefaults);
  if (opts?.currentRules && typeof opts.currentRules === 'object') {
    const currentRules = clampRulesToTemplate(opts.templateRules, opts.currentRules, opts.ruleDefaults);
    if (!rulesEqual(currentRules, defaultRules)) return true;
  }
  if (String(opts?.exampleId ?? '').trim() !== '') return true;
  if (opts?.assistSuggestion === true) return true;
  if (opts?.assistSuggestion && typeof opts.assistSuggestion === 'object') return true;
  if (opts?.previewVisible === true) return true;
  return false;
}

// Signatur fuer die Gefahren-Bestaetigung: Befehle, Aenderungen, Verbindungen
// und Gefahrenhinweise. Eine gesetzte Bestaetigung ueberlebt so keine
// URL- oder Zielaenderung.
export function capabilityAckSignature(source = {}) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const triples = (value) => list(value).map((c) => [
    String(c?.name ?? ''),
    String(c?.from ?? ''),
    String(c?.to ?? ''),
  ]);
  return JSON.stringify({
    commands: list(source?.commands).map((c) => [String(c?.name ?? ''), String(c?.command ?? '')]),
    changes: triples(source?.changes),
    urlChanges: triples(source?.urlChanges),
    connections: list(source?.connections).map((c) => [
      String(c?.name ?? ''),
      String(c?.baseUrl ?? ''),
      c?.allowPrivate === true,
    ]),
    dangerousItems: list(source?.dangerousItems).map(String),
  });
}

export function confirmSimilarSatisfied(required, checked) {
  return required !== true || checked === true;
}

function cleanParams(params) {
  const out = {};
  for (const [key, value] of Object.entries(rulesObject(params))) {
    if (value === undefined || value === null) continue;
    out[key] = String(value);
  }
  return out;
}

export function buildCapabilityCreateBody(opts = {}) {
  const body = {
    templateId: String(opts.templateId ?? ''),
    title: String(opts.title ?? '').trim(),
    params: cleanParams(opts.params),
  };
  if (opts.rules && typeof opts.rules === 'object') {
    body.rules = copyRules(opts.rules);
  }
  if (Array.isArray(opts.functions)) body.functions = opts.functions.map(String);
  if (Array.isArray(opts.allowPrivate)) body.allowPrivate = opts.allowPrivate.map(String);
  if (opts.confirmSimilar === true) body.confirmSimilar = true;
  if (opts.dangerousAck === true) body.dangerousAck = true;
  return body;
}

function copyRules(rules) {
  const copy = { ...rules };
  if (Array.isArray(rules.modes)) copy.modes = [...rules.modes];
  if (Array.isArray(rules.followUpKeywords)) copy.followUpKeywords = [...rules.followUpKeywords];
  return copy;
}

export function buildCapabilityPatchBody(opts = {}) {
  const body = {};
  if (opts.title !== undefined) body.title = String(opts.title ?? '').trim();
  if (opts.params !== undefined) body.params = cleanParams(opts.params);
  if (opts.rules && typeof opts.rules === 'object') body.rules = copyRules(opts.rules);
  if (Array.isArray(opts.functions)) body.functions = opts.functions.map(String);
  if (Array.isArray(opts.allowPrivate)) body.allowPrivate = opts.allowPrivate.map(String);
  if (opts.confirmSimilar === true) body.confirmSimilar = true;
  if (opts.expectedManifestHash) body.expectedManifestHash = String(opts.expectedManifestHash);
  if (opts.dangerousAck === true) body.dangerousAck = true;
  return body;
}

// ---- Auswirkungen auf Faehigkeiten (aus dependents/diff/install/uninstall) ----

// Liest die Faehigkeits-Liste aus { capabilities } oder { effects: { capabilities } }
// und gruppiert sie in warnen / bleibt nutzbar / Hinweis.
export function capabilityEffectLines(source) {
  const list = Array.isArray(source?.capabilities)
    ? source.capabilities
    : Array.isArray(source?.effects?.capabilities)
      ? source.effects.capabilities
      : [];
  const out = { warn: [], stays: [], hint: [] };
  for (const cap of list) {
    const title = cap?.title ?? cap?.id ?? '';
    const detail = [];
    for (const change of Array.isArray(cap?.changes) ? cap.changes : []) {
      const text = String(change ?? '').trim();
      if (text && !detail.includes(text)) detail.push(text);
    }
    const reason = typeof cap?.reason === 'string' ? cap.reason.trim() : '';
    if (reason && !detail.includes(reason)) detail.push(reason);
    const line = detail.length
      ? t('packages.effect.withDetail', { title, detail: detail.join(' · ') })
      : t('packages.effect.plain', { title });
    const bucket = cap?.category === 'stays_usable' ? 'stays' : cap?.category === 'hint' ? 'hint' : 'warn';
    out[bucket].push(line);
  }
  return out;
}

syncPackageTexts();
