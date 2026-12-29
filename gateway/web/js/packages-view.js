// Reine Zustands- und View-Helfer fuer die Paket-Kachelansicht.
// Keine DOM-Zugriffe: alle Funktionen leiten aus den API-Antworten einen
// testbaren Zustand ab. Die UI setzt spaeter nur noch Markup darauf auf.
import { cmpVersion, esc } from './lib.js';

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

export const PACKAGE_KIND_LABELS = { driver: 'Treiber', template: 'Vorlage' };

// Art eines Pakets: Treiber oder Vorlage (Faehigkeiten sind keine Paket-Kacheln).
export function packageKindOf(raw) {
  return raw === 'template' ? 'template' : 'driver';
}

export function packageKindLabel(kind) {
  return PACKAGE_KIND_LABELS[packageKindOf(kind)];
}

function installedTile(pkg, entry, decision) {
  const name = pkg.name ?? entry?.name ?? pkg.id;
  const updateAvailable = decision.state === 'update';
  const version = pkg.version ?? entry?.version ?? '';
  const registryVersion = entry?.version ?? null;
  const kind = packageKindOf(pkg.kind ?? entry?.kind);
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
  };
}

// Leitet aus GET /admin/api/packages + Gateway-Version die beiden Kachel-
// bereiche ab: installierte Pakete (mit Update-Badge) und verfuegbare
// Registry-Pakete ohne Installation.
export function derivePackageTiles({ installed = [], registry = [], registryError = null, gatewayVersion = '' } = {}) {
  const registryList = Array.isArray(registry) ? registry : [];
  const registryAvailable = Array.isArray(registry) && !registryError;
  const entryById = new Map(registryList.map((e) => [e.id, e]));
  // Faehigkeiten sind keine Pakete und erscheinen nie als installierbare Kachel.
  const installedList = (Array.isArray(installed) ? installed : []).filter((p) => p?.kind !== 'capability');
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

// Textsuche ueber Name, Kurzbeschreibung, Id, Version, Kategorie und Art;
// optional nur Kacheln mit verfuegbarem Update und/oder Art (driver|template).
export function filterPackageTiles(tiles, { query = '', onlyUpdates = false, kind = '' } = {}) {
  const needle = String(query ?? '').trim().toLowerCase();
  const kindFilter = kind === 'driver' || kind === 'template' ? kind : '';
  return (Array.isArray(tiles) ? tiles : []).filter((tile) => {
    if (onlyUpdates && !tile?.updateAvailable) return false;
    if (kindFilter && packageKindOf(tile?.kind) !== kindFilter) return false;
    if (!needle) return true;
    return [tile?.name, tile?.summary, tile?.id, tile?.version, tile?.category, tile?.kindLabel, tile?.enabled === false ? 'deaktiviert' : '']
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

export const HYBRID_SENDER_HINT =
  'Befehlsausgabe und Anfrage gehen an den LLM-Anbieter. Keine Secrets in Befehl, Ausgabe oder Prompt.';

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
      ? `<button type="button" class="help" data-help="${esc(p.help)}" aria-label="Hilfe zu ${esc(p.label)}">?</button>`
      : '';
    const head = `<div class="field-head"><label for="param-${esc(p.key)}">${esc(p.label)}${required}</label>${help}</div>`;
    const modeAttrs = p.showWhenMode === 'hybrid'
      ? ` data-show-when-mode="hybrid"${p.required ? ' data-required="1"' : ''}`
      : '';
    const fieldAttrs = p.showWhenMode === 'hybrid' ? ' data-show-when-mode-field="hybrid"' : '';
    const modeHint = p.showWhenMode === 'hybrid'
      ? `<div class="field-help cap-hybrid-hint">${esc(HYBRID_SENDER_HINT)}</div>`
      : '';
    if (type === 'password') {
      const ph = isSet ? '(gesetzt – leer lassen zum Behalten)' : placeholder;
      return `<div class="field"${fieldAttrs}>${head}<input id="param-${esc(p.key)}" data-param="${esc(p.key)}" type="password" placeholder="${esc(ph)}" value=""></div>`;
    }
    const val = isSet ? current[p.key] : (p.default ?? '');
    if (isCommand) {
      const note = assistCommandNote
        ? `<div id="cap-assist-command-note" class="field-help cap-assist-command-note" hidden>${esc(ASSIST_UNVERIFIED_LABEL)}</div>`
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
      ? `<label class="pkg-check"><input type="checkbox" data-lan-param="${esc(p.key)}"${allowPrivate.has(String(p.key)) ? ' checked' : ''}> Ziel liegt im lokalen Netz</label>`
      : '';
    return `<div class="field"${fieldAttrs}>${head}<input id="param-${esc(p.key)}" data-param="${esc(p.key)}" type="${type}" placeholder="${esc(placeholder)}" value="${esc(val)}" title="${esc(val)}"${modeAttrs}>${lan}${modeHint}</div>`;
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
    ? `<p class="field-help cap-template-meta">Vorlage: <strong>${esc(name)}</strong>${version ? ` · v${esc(version)}` : ''}</p>`
    : '';
  const desc = templateDescriptionHtml(cfg);
  if (!meta && !desc) return '';
  return `<div class="cap-template-head">${meta}${desc}</div>`;
}

// ---- KI-Ausfuellhilfe (nur Vorschlag, nichts wird gespeichert) ----

export const ASSIST_WISH_MAX_LENGTH = 500;
export const ASSIST_PRIVACY_HINT =
  'Wunsch und aktuelle Formularwerte der unten genannten Felder gehen an das Sprachmodell. Keine Passwörter oder Tokens eingeben.';
export const ASSIST_DISABLED_HINT =
  'KI-Ausfüllhilfe nicht verfügbar: Der KI-Akzeptanztest ist nicht bestanden. Bitte zuerst in den Einstellungen den KI-Akzeptanztest ausführen.';
export const ASSIST_UNVERIFIED_LABEL = 'KI-Vorschlag, ungeprüft – bitte lesen';
export const ASSIST_WISH_EMPTY_ERROR = 'Bitte einen Wunsch eingeben.';
export const ASSIST_WISH_TOO_LONG_ERROR = `Der Wunsch darf höchstens ${ASSIST_WISH_MAX_LENGTH} Zeichen lang sein.`;
const ASSIST_DEFAULT_FIELDS = [
  { key: 'title', label: 'Titel' },
  { key: 'description', label: 'Beschreibung' },
  { key: 'command', label: 'Befehl' },
  { key: 'triggers', label: 'Auslöser' },
];
const ASSIST_FIELD_IDS = {
  title: 'cap-assist-title',
  description: 'cap-assist-desc',
  command: 'cap-assist-cmd',
  triggers: 'cap-assist-triggers',
};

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

function defaultAssistFields() {
  return ASSIST_DEFAULT_FIELDS.map((field) => ({ ...field }));
}

function resolveAssistFields(source) {
  const raw = Array.isArray(source)
    ? source
    : source && typeof source === 'object'
      ? source.fields ?? source.fieldKeys ?? source.assistFields ?? (source.cfg ? assistFields(source.cfg) : undefined)
      : undefined;
  const normalized = normalizeAssistFields(raw);
  return normalized.length ? normalized : defaultAssistFields();
}

// Feldliste der KI-Ausfuellhilfe aus der Server-Config; alte Mocks/Configs
// ohne fields fallen auf die bisherigen Shell-Felder zurueck.
export function assistFields(cfg) {
  const fromCfg = assistSupported(cfg) ? normalizeAssistFields(cfg.assist.fields) : [];
  return fromCfg.length ? fromCfg : defaultAssistFields();
}

// Abschnitt nur bei unterstuetzter Vorlage (cfg.assist vom Server).
export function assistSupported(cfg) {
  return Boolean(cfg && typeof cfg === 'object' && cfg.assist && typeof cfg.assist === 'object');
}

// Sperre, solange der KI-Akzeptanztest nicht bestanden ist.
export function assistBlocked(cfg) {
  return assistSupported(cfg) && cfg.assist.status !== 'passed';
}

// Markup des Panels „Mit KI vorschlagen“ im Create-Dialog (Teil von
// #cap-prefill; die Radio-Auswahl in capabilities.js blendet es ein/aus).
export function assistSectionHtml(cfg, opts = {}) {
  if (!assistSupported(cfg)) return '';
  const blocked = assistBlocked(cfg);
  const hidden = opts?.hidden === true ? ' hidden' : '';
  return `<div id="cap-assist" class="cap-prefill-block cap-assist" data-fill-panel="assist"${hidden}>
    <div class="field">
      <div class="field-head"><label for="cap-assist-wish">Was soll die Fähigkeit tun?</label></div>
      <textarea id="cap-assist-wish" data-cap-assist="1" rows="2" maxlength="${ASSIST_WISH_MAX_LENGTH}" placeholder="z. B. Zeige den freien Speicherplatz auf /"></textarea>
      <div class="field-help">${esc(ASSIST_PRIVACY_HINT)}</div>
    </div>
    ${blocked ? `<p id="cap-assist-blocked" class="field-help">${esc(ASSIST_DISABLED_HINT)}</p>` : ''}
    <div class="pkg-dialog-actions">
      <button id="cap-assist-go" class="btn" type="button"${blocked ? ' disabled' : ''}>Vorschlag erzeugen</button>
    </div>
    <div id="cap-assist-status" class="field-help"></div>
    <div id="cap-assist-result"></div>
  </div>`;
}

// Request-Body fuer POST /admin/api/capabilities/assist. `current` nur
// mitschicken, wenn mindestens ein Feld gefuellt ist.
export function buildAssistRequest(opts = {}) {
  const body = {
    templateId: String(opts?.templateId ?? ''),
    wish: String(opts?.wish ?? '').trim(),
  };
  const current = opts?.current && typeof opts.current === 'object' ? opts.current : null;
  if (current) {
    const picked = {};
    for (const { key } of resolveAssistFields(opts)) {
      const value = current[key];
      if (typeof value === 'string' && value.trim()) picked[key] = value;
    }
    if (Object.keys(picked).length) body.current = picked;
  }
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

// Hinweise in der Vorschlagskarte: ueberschriebene Felder und Beispiel-Reset.
export function assistCardNotesHtml(opts = {}) {
  const labelsByKey = new Map(resolveAssistFields(opts).map(({ key, label }) => [key, label]));
  const labels = (Array.isArray(opts?.overwritten) ? opts.overwritten : [])
    .map((key) => labelsByKey.get(key))
    .filter(Boolean);
  const parts = [];
  if (labels.length) {
    parts.push(`<p class="field-help cap-assist-replace">Beim Übernehmen werden ersetzt: ${esc(labels.join(', '))}.</p>`);
  }
  if (opts?.resetExample === true) {
    parts.push('<p class="field-help cap-assist-example-reset">Beim Übernehmen wird das Beispiel auf „leer“ gesetzt und die Regeln werden auf den Vorlagen-Standard zurückgesetzt.</p>');
  }
  return parts.join('');
}

// Karte „KI-Vorschlag“ bzw. Ablehnungsmeldung. Alle LLM-Felder werden maskiert.
export function assistSuggestionHtml(response, opts = {}) {
  if (!response || typeof response !== 'object') return '';
  const suggestion = response.suggestion;
  if (suggestion === null || suggestion === undefined) {
    const message = String(response.message ?? '').trim() || 'Die KI hat keinen Vorschlag geliefert.';
    return `<div class="cap-assist-message" id="cap-assist-message"><p class="field-help">${esc(message)}</p></div>`;
  }
  if (typeof suggestion !== 'object') return '';
  const specs = resolveAssistFields(opts);
  const explanation = String(response.explanation ?? '');
  const warnings = (Array.isArray(response.warnings) ? response.warnings : [])
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  const notes = assistCardNotesHtml({
    overwritten: opts?.overwritten,
    resetExample: opts?.exampleSelected === true,
    fields: specs,
  });
  const warningHtml = warnings.length
    ? `<div class="cap-assist-warnings" id="cap-assist-warnings"><strong>Warnungen:</strong><ul class="pkg-danger-list">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>`
    : '';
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
    const shown = key === 'attribution' && value === '' ? '(leer – wird ausgeblendet)' : value;
    return `<p class="cap-assist-field"><strong>${esc(label)}:</strong> <span id="${esc(id)}">${esc(shown)}</span></p>`;
  }).join('\n    ');
  return `<div class="cap-assist-card" id="cap-assist-card">
    <h4>KI-Vorschlag</h4>
    <p class="field-help cap-assist-pending" id="cap-assist-pending">Noch nicht übernommen – mit „In Felder übernehmen“ in das Formular schreiben.</p>
    ${fieldHtml}
    <p class="cap-assist-field" id="cap-assist-explanation"><strong>Erklärung:</strong> <span>${esc(explanation)}</span></p>
    ${warningHtml}
    <div id="cap-assist-notes">${notes}</div>
    <div class="pkg-dialog-actions">
      <button id="cap-assist-apply" class="btn primary" type="button">In Felder übernehmen</button>
      <button id="cap-assist-discard" class="btn" type="button">Verwerfen</button>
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
      ? 'Dieser Shell-Befehl wird im Gateway-Container ausgeführt.'
      : 'Diese Aktion erfordert eine Bestätigung.'}</p>`;
  if (hasCommand) {
    return `<div class="error-text pkg-danger">⚠️ Shell-Befehl im Gateway-Container (keine Sandbox):
    ${body}
    <label class="pkg-check"><input id="${esc(ackId)}" type="checkbox"> Ich habe den Befehl vollständig gelesen und verstehe, dass er im Gateway-Container ausgeführt wird.</label>
  </div>`;
  }
  return `<div class="error-text pkg-danger">⚠️ Bestätigung erforderlich:
    ${body}
    <label class="pkg-check"><input id="${esc(ackId)}" type="checkbox"> Ich habe die Hinweise gelesen und bestätige die Aktion.</label>
  </div>`;
}

// Beschriftung eines Testlauf-Knopfs; bei mehreren Befehlen mit Funktionsname.
export function testRunButtonLabel(count, name, hybrid = false) {
  const n = Number(count);
  const base = hybrid ? 'Befehl testweise ausführen + Hybrid-Antwort' : 'Befehl testweise ausführen';
  return n > 1 ? `${base} (${String(name ?? '')})` : base;
}

// Abschnitt „Testlauf“ im Vorschau-Bereich: nur bei gueltiger Vorschau mit
// Shell-Befehlen. Knoepfe starten deaktiviert, bis die Gefahren-Bestaetigung
// gesetzt ist; alles HTML-maskiert. Bei Hybrid zusaetzlich Testfrage-Feld
// (leer = erster Ausloeser) und Hinweis auf den LLM-Anbieter.
export function testRunSectionHtml(model, opts = {}) {
  if (!model?.ok) return '';
  const commands = Array.isArray(model.commands) ? model.commands : [];
  if (!commands.length) return '';
  const enabled = opts?.ackChecked === true;
  const isHybrid = Boolean(model?.hybrid);
  const trigger = isHybrid && typeof model.hybrid === 'object'
    ? String(model.hybrid.trigger ?? model.hybrid.triggers?.[0] ?? '')
    : '';
  const buttons = commands
    .map((c, index) => {
      const label = testRunButtonLabel(commands.length, c?.name, isHybrid);
      return `<button type="button" class="btn small" data-test-run="${index}"${enabled ? '' : ' disabled'}>${esc(label)}</button>`;
    })
    .join(' ');
  const hybridNote = isHybrid
    ? '<p class="field-help" id="cap-testrun-hybrid-hint">Hybrid: Der Testlauf führt den Befehl einmal aus und lässt die Ausgabe vom LLM als Antwort formulieren.</p>'
    : '';
  const questionBox = isHybrid
    ? `<div class="cap-testrun-question-box">
      <label for="cap-testrun-question">Testfrage für die Hybrid-Formulierung</label>
      <input type="text" id="cap-testrun-question" data-testrun-question="1" maxlength="500" value="" placeholder="${esc(trigger)}">
      <p class="field-help">Leer = erster Auslöser. Befehlsausgabe und Testfrage gehen an den LLM-Anbieter – keine Secrets in Ausgabe oder Testfrage.</p>
    </div>`
    : '';
  const hint = enabled
    ? '<p id="cap-testrun-hint" class="field-help" hidden>Erst die Bestätigung oben setzen.</p>'
    : '<p id="cap-testrun-hint" class="field-help">Erst die Bestätigung oben setzen.</p>';
  return `<h4>Testlauf</h4>
    <p class="field-help">Führt den Befehl jetzt wirklich im Gateway-Container aus. Änderungen, die er vornimmt, bleiben bestehen. Angelegt wird nichts.</p>
    ${hybridNote}
    ${questionBox}
    <div class="pkg-dialog-actions">${buttons}</div>
    ${hint}
    <div id="cap-testrun-result"></div>`;
}

// Anzeige des Testlauf-Ergebnisses bzw. einer HTTP-Fehlermeldung (alles
// maskiert; Ausgabe in <pre> mit pre-wrap aus dem vorhandenen CSS). Bei
// Hybrid zusaetzlich die formulierte Antwort (mit Fallback-/Fehlerhinweis).
export function testRunResultHtml(result) {
  if (!result || typeof result !== 'object') return '';
  const error = String(result.error ?? '');
  if (result.httpError === true) {
    return `<pre class="preview-result error-text">${esc(error || 'Testlauf fehlgeschlagen.')}</pre>`;
  }
  const command = String(result.command ?? '');
  const parts = [`<p>Das hier wurde ausgeführt:</p><pre class="preview-result">${esc(command)}</pre>`];
  if (result.ok === true) {
    const output = String(result.output ?? '');
    parts.push(`<p>Ergebnis:</p><pre class="preview-result">${esc(output || '(keine Ausgabe)')}</pre>`);
  } else {
    parts.push(`<pre class="preview-result error-text">Fehlgeschlagen: ${esc(error || 'Befehl fehlgeschlagen')}</pre>`);
  }
  const hybrid = result.hybrid && typeof result.hybrid === 'object' ? result.hybrid : null;
  if (hybrid && (hybrid.attempted === true || hybrid.ok === true)) {
    const hparts = ['<h4>So antwortet der Assistent (Hybrid):</h4>'];
    const testQuestion = String(hybrid.testQuestion ?? '').trim();
    if (testQuestion) hparts.push(`<p class="field-help">Testfrage: ${esc(testQuestion)}</p>`);
    if (hybrid.ok === true) {
      if (hybrid.fallback === true) {
        hparts.push('<p class="field-help cap-hybrid-fallback">LLM nicht erreichbar – unveränderte Ausgabe</p>');
      }
      const answer = String(hybrid.answer ?? '');
      hparts.push(`<pre class="preview-result">${esc(answer || '(keine Antwort)')}</pre>`);
    } else {
      hparts.push('<pre class="preview-result error-text">Hybrid-Formulierung fehlgeschlagen.</pre>');
    }
    parts.push(hparts.join(''));
  }
  return parts.join('');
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
  return `<details class="pkg-guide"${open}><summary>Leitlinien / Hinweise</summary><div class="pkg-guide-body">${blocks.join('')}</div></details>`;
}

// Hinweis fuer Vorlagen in den Paketdialogen (verfuegbar und installiert).
export const TEMPLATE_DIALOG_HINT = 'Eine Vorlage ist nur das Rezept und legt noch keine Funktion an. Nach dem Installieren erstellst du auf der Seite „Fähigkeiten“ eine Fähigkeit daraus. Die Leitlinien der Vorlage gelten für diese Fähigkeit.';

// Unverbindlicher Hinweis bei gefaehrlichen Vorlagen: kein Install-Ack.
export const TEMPLATE_SHELL_HINT = 'Sicherheitshinweis: Shell-Befehle laufen im Gateway-Container und sind grundsätzlich sicherheitskritisch.';

// Leitlinien in den Paketdialogen: nur fuer Treiber-Pakete. Bei Vorlagen
// gehoeren sie zur daraus angelegten Faehigkeit und werden im
// Faehigkeiten-Dialog gezeigt.
export function packageGuideHtml(kind, guide) {
  if (packageKindOf(kind) === 'template') return '';
  return guideHtml(guide);
}

// Hinweis im Faehigkeiten-Dialog fuer Alt-Faehigkeiten ohne lesbares Manifest:
// Parameter sind dort nicht aenderbar, weil die gespeicherte Vorlage fehlt.
export const LEGACY_CAPABILITY_HINT = 'Alt-Fähigkeit ohne gespeicherte Konfiguration. Parameter sind hier nicht änderbar; Inhalte kannst du in der Experten-Sicht bearbeiten. Beim Entfernen ist eine Neuanlage nur möglich, wenn eine passende Vorlage existiert.';

// Abschnitt „Fragen der Vorlage“ im Faehigkeiten-Dialog: bei Legacy nur der
// Hinweis, sonst die Parameterfelder der Vorlage (oder der Leer-Hinweis).
export function capabilityQuestionsHtml(cfg) {
  const heading = '<h4>Fragen der Vorlage</h4>';
  if (cfg?.legacy) {
    return `${heading}\n    <p class="field-help">${esc(LEGACY_CAPABILITY_HINT)}</p>`;
  }
  const params = cfg?.params ?? [];
  return `${heading}\n    ${params.length
    ? `<div class="form-grid">${paramForm({ params }, cfg?.values ?? {}, { allowPrivate: cfg?.allowPrivate ?? [] })}</div>`
    : '<p class="field-help">Diese Vorlage stellt keine Fragen.</p>'}`;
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

// Gefahrenhinweis im Konfigurationsdialog: konkrete Manifest-Hinweise als
// Liste; ohne Einzelpunkte bleibt der allgemeine Satz. Die Texte stammen aus
// dem Manifest und werden maskiert; Parameterwerte tauchen hier nie auf.
export function configDangerHtml(cfg) {
  if (cfg?.dangerous !== true) return '';
  const items = (Array.isArray(cfg.dangerousItems) ? cfg.dangerousItems : [])
    .map((item) => String(item).trim())
    .filter(Boolean);
  if (!items.length) {
    return '<div class="error-text pkg-danger">⚠️ Dieses Paket führt Befehle im Container aus. Änderungen an sicherheitsrelevanten Feldern verlangen eine Bestätigung.</div>';
  }
  return `<div class="error-text pkg-danger">⚠️ Sicherheitsrelevante Einstellungen:<ul class="pkg-danger-list">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></div>`
    + '<p class="field-help">Beim Ändern dieser Felder (z. B. Befehl oder Umgebung) kann eine Bestätigung erforderlich sein.</p>';
}

export const CONFIG_DANGER_ACK_LABEL = 'Ich bestätige diese Änderung ausdrücklich';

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

// Leermeldung der Diff-Vorschau: ein Versionssprung ohne inhaltliche
// Diff-Eintraege ist kein "bereits auf Registry-Stand".
export function emptyDiffMessage({ mode, installedVersion, targetVersion } = {}) {
  const from = String(installedVersion ?? '');
  const to = String(targetVersion ?? '');
  if (mode === 'update' && from && to && from !== to) {
    return `Keine inhaltlichen Änderungen zwischen v${from} und v${to} – nur Version/Metadaten.`;
  }
  return 'Keine inhaltlichen Änderungen — bereits auf Registry-Stand.';
}

// ---- Regeln (Anwender-Sicht: Schalter innerhalb des Vorlagen-Rahmens) ----

export const RULE_MODES = ['deterministic', 'llm', 'hybrid'];
export const MODE_LABELS = { deterministic: 'Deterministisch', llm: 'KI', hybrid: 'Hybrid-LLM-Unterstützung' };
export const FOLLOWUP_MODES = ['inherit', 'yes', 'no', 'llm'];
export const FOLLOWUP_LABELS = {
  inherit: 'Standard (global)',
  yes: 'Ja',
  no: 'Nein',
  llm: 'Modell entscheidet',
};
export const FOLLOWUP_OPTIONS = FOLLOWUP_MODES.map((value) => ({ value, label: FOLLOWUP_LABELS[value] ?? value }));
export const FOLLOWUP_HELP =
  'Ob SmartPilot nach dieser Antwort nachfragt. „Standard (global)“ nutzt die Einstellung in den Basiseinstellungen; „Ja“ hält immer offen, „Nein“ nie, „Modell entscheidet“ öffnet bei der Rückfrage des Modells oder bei einem Weiter-Wort.';
export const FOLLOWUP_KEYWORDS_HELP =
  'Komma-getrennte Weiter-Wörter (z. B. liste, noch mehr, weitere). Enthält die gestellte Frage eines davon, bleibt die Session im Modus „Modell entscheidet“ offen. Leer = die globalen Session-Keywords aus den Erweiterten Einstellungen gelten als Fallback.';
export const MODES_HELP =
  'Deterministisch: Antwort ist die Ausgabe der Funktion bzw. des Befehls, schnell, ohne LLM (bei erkanntem Auslöser). Hybrid (hybrid): LLM formuliert aus der Ausgabe – mit dem Hybrid-Prompt (bei erkanntem Auslöser). Freie Fragen beantwortet der Assistent. Die Funktion bleibt für den Assistenten als Werkzeug verfügbar. KI (LLM): Die KI entscheidet selbst über Vorgehen und Werkzeuge; nur bei Vorlagen, die es erlauben. Bei Vorlagen mit mode_from_rules-Aktion steuert die Arbeitsweise den erzeugten Vorgang und die Antwortart (deterministisch oder hybrid). Bei Vorlagen ohne mode_from_rules-Aktion bleibt die Auswahl ein zulässiger Rahmen; die Vorlage legt den Modus je Vorgang fest.';
export const MODE_FIXED_HINT = 'Die Arbeitsweise legt die Vorlage je Vorgang fest.';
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

export const RULE_DEFS = [
  { key: 'write', label: 'Darf auch schalten', help: 'Aus = nur lesen. Ein = darf Geräte schalten und etwas ändern.' },
  { key: 'confirm', label: 'Vorher nachfragen', help: 'Bei Vorlagen mit mode_from_rules-Aktion steuert diese Einstellung, ob der erzeugte Vorgang vor der Ausführung nachfragt (bei erkanntem Auslöser). Freie Fragen des Assistenten fragen nicht nach. Vorlagen-Beispiele setzen die Rückfrage aus (confirm:false), eigene Befehle erben die Vorgabe der Vorlage (standardmäßig an).' },
  { key: 'ssml', label: 'Sprachausgabe mit Betonung', help: 'Antworten dürfen mit Sprechpausen und Betonung gestaltet werden.' },
  { key: 'askWhenUnsure', label: 'Bei Unsicherheit nachfragen', help: 'Wenn etwas unklar ist, fragt SmartPilot lieber nach, statt zu raten.' },
  { key: 'index', label: 'Geräteliste benutzen', help: 'Darf die lokale Geräteliste zum Suchen von Geräten nutzen.' },
  { key: 'internet', label: 'Internet benutzen', help: 'Darf Daten aus dem Internet abrufen.' },
  { key: 'shell', label: 'Kommando/Shell erlauben', help: 'Nur die von der Vorlage erlaubten Befehle; Einschalten nur mit Bestätigung.', risky: true },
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
    const picked = RULE_MODES.filter((m) => base.modes.includes(m));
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
    const picked = RULE_MODES.filter((m) => source.modes.includes(m) && fallback.modes.includes(m));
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

// Schalter und Arbeitsweisen, die der Nutzer innerhalb des Vorlagen-Rahmens
// waehlen darf. Was die Vorlage nicht erlaubt, ist gesperrt und nennt den
// Grund. Nachfragen (`confirm`) ist frei waehlbar: die Vorlage liefert nur die
// Voreinstellung.
export function ruleControls(templateRaw, currentRaw, defaultsRaw) {
  const template = normalizeRuleInput(templateRaw);
  const defaults = normalizeRuleInput(defaultsRaw, template);
  const current = normalizeRuleInput(currentRaw, defaults);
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
      lockReason: allowed ? null : 'Die Vorlage erlaubt das nicht.',
    };
  });
  const deterministicLed = template.modes.includes('deterministic');
  const rawCurrent = rulesObject(currentRaw);
  const currentModes = Array.isArray(rawCurrent.modes)
    ? RULE_MODES.filter((m) => rawCurrent.modes.includes(m) && template.modes.includes(m))
    : null;
  const modes = RULE_MODES.map((mode) => {
    const allowed = template.modes.includes(mode);
    if (deterministicLed && mode === 'deterministic') {
      return {
        mode,
        label: MODE_LABELS[mode] ?? mode,
        checked: true,
        locked: true,
        lockReason: 'Standard, immer aktiv',
      };
    }
    const onlyMode = allowed && template.modes.length === 1;
    const locked = !allowed || onlyMode;
    const checked = deterministicLed
      ? allowed && currentModes !== null && currentModes.includes(mode)
      : allowed && (locked ? true : current.modes.includes(mode));
    return {
      mode,
      label: MODE_LABELS[mode] ?? mode,
      checked,
      locked,
      lockReason: !allowed
        ? 'Die Vorlage erlaubt diese Arbeitsweise nicht.'
        : onlyMode ? 'Die Vorlage erlaubt nur diese Arbeitsweise.' : null,
    };
  });
  const followUp = {
    value: current.followUp,
    templateValue: template.followUp,
    options: FOLLOWUP_OPTIONS.map((o) => ({ ...o })),
  };
  return { template, current, switches, modes, followUp };
}

// Auswahl auf den Vorlagen-Rahmen begrenzen: Was die Vorlage nicht erlaubt,
// bleibt aus; Arbeitsweisen nur aus der erlaubten Menge. Nachfragen,
// Nachfrage-Modus und Weiter-Woerter sind frei waehlbar (Vorgabe aus der
// Vorlage, sofern nichts gewaehlt wurde).
export function clampRulesToTemplate(templateRaw, selectionRaw, defaultsRaw) {
  const template = normalizeRuleInput(templateRaw);
  const defaults = normalizeRuleInput(defaultsRaw, template);
  const sel = rulesObject(selectionRaw);
  const out = { ...defaults, modes: [...defaults.modes], followUpKeywords: [...defaults.followUpKeywords] };
  for (const def of RULE_DEFS) {
    if (def.key === 'confirm') {
      out.confirm = typeof sel.confirm === 'boolean' ? sel.confirm : defaults.confirm;
      continue;
    }
    const chosen = sel[def.key] === undefined ? defaults[def.key] === true : sel[def.key] === true;
    out[def.key] = template[def.key] === true && chosen;
  }
  const detAllowed = template.modes.includes('deterministic');
  if (Array.isArray(sel.modes)) {
    const picked = RULE_MODES.filter((m) => sel.modes.includes(m) && template.modes.includes(m));
    if (detAllowed) {
      out.modes = RULE_MODES.filter((m) => m === 'deterministic' || picked.includes(m));
    } else if (picked.length) {
      out.modes = picked;
    }
  } else if (detAllowed) {
    out.modes = ['deterministic'];
  }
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
  if (Array.isArray(sel.modes) && sel.modes.length === 0) return 'Bitte mindestens eine Arbeitsweise wählen.';
  const picked = (Array.isArray(sel.modes) ? sel.modes : template.modes).filter((m) => template.modes.includes(m));
  if (!picked.length) return 'Bitte eine von der Vorlage erlaubte Arbeitsweise wählen.';
  return null;
}

// Regeln einer Faehigkeit als Klartext-Zeilen (nie nur Schalter-Zustand).
export function ruleSummary(rulesRaw) {
  const r = normalizeRuleInput(rulesRaw);
  const out = [r.write ? 'Darf auch schalten' : 'Nur lesen'];
  if (r.askWhenUnsure) out.push('Bei Unsicherheit nachfragen');
  if (r.index) out.push('Nutzt Geräteliste (Angabe der Vorlage)');
  if (r.internet) out.push('Nutzt Internet (Angabe der Vorlage)');
  if (r.shell) out.push('Kommando/Shell erlauben');
  out.push(`Arbeitsweise: ${r.modes.map((m) => MODE_LABELS[m] ?? m).join(' / ')}`);
  out.push(`Nachfrage offen halten: ${FOLLOWUP_LABELS[r.followUp] ?? r.followUp}`);
  if (r.followUpKeywords.length) out.push(`Weiter-Wörter: ${r.followUpKeywords.join(', ')}`);
  return out;
}

// ---- Faehigkeiten (Ansicht, Namenspruefung, Vorschau) ----

const NAME_KIND_LABELS = { capability: 'Fähigkeit', action: 'Vorgang', function: 'Funktion', trigger: 'Auslöser' };

export function describeNameMatch(match) {
  const kind = NAME_KIND_LABELS[match?.kind] ?? 'Eintrag';
  const existing = NAME_KIND_LABELS[match?.existingKind] ?? 'Eintrag';
  const value = `„${match?.value ?? ''}“`;
  const other = `„${match?.existingValue ?? ''}“`;
  const score = match?.score;
  if (score !== undefined && score !== null && Number.isFinite(Number(score))) {
    const text = Number(score).toFixed(2).replace('.', ',');
    return `${kind} ${value} ist sehr ähnlich wie ${existing} ${other} (Ähnlichkeit ${text})`;
  }
  return `${kind} ${value} ist schon vergeben (${existing} ${other})`;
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
    const templateTitle = cap.template_title ?? cap.template_id ?? 'ohne Vorlage';
    const hints = [];
    if (cap.template_id && !templateInstalled) hints.push('Vorlage ist nicht mehr installiert — die Fähigkeit bleibt nutzbar.');
    if (cap.template_update_available === true) hints.push('Die Vorlage ist neuer als diese Fähigkeit — die Fähigkeit bleibt unverändert.');
    return {
      id: cap.id,
      title,
      initial: initialFor(title, cap.id),
      templateId: cap.template_id ?? null,
      templateTitle,
      enabled,
      statusText: enabled ? 'Aktiv' : 'Deaktiviert',
      attention,
      attentionLabel: attention ? 'bitte prüfen' : '',
      deviation: cap.template_update_available === true
        ? 'Vorlage ist neuer'
        : cap.template_id && !templateInstalled ? 'Vorlage fehlt' : null,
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
  const hybridAction = actions.find((a) => a.mode === 'hybrid') ?? null;
  const similar = similarHints(p.similar);
  return {
    ok: errors.length === 0 && p.ok !== false,
    errors,
    title: p.title ?? null,
    slug: p.slug ?? null,
    functions: (Array.isArray(p.functions) ? p.functions : []).map(String),
    actions,
    hybrid: hybridAction
      ? {
          name: hybridAction.name,
          triggers: hybridAction.triggers,
          trigger: hybridAction.triggers[0] ?? '',
          systemPrompt: hybridAction.systemPrompt,
        }
      : null,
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

const PREVIEW_MODE_LABELS = { deterministic: 'deterministisch', hybrid: 'hybrid', llm: 'KI' };

// Klartext-Zeilen „Das entsteht“ aus dem Vorschau-Modell.
export function previewCreateLines(model) {
  const lines = [];
  for (const name of model?.functions ?? []) lines.push(`Funktion „${name}“`);
  for (const a of model?.actions ?? []) {
    const mode = PREVIEW_MODE_LABELS[a.mode] ?? a.mode ?? a.modeLabel ?? '';
    const triggers = (a.triggers ?? []).length
      ? ` — Auslöser: ${a.triggers.map((t) => `„${t}“`).join(', ')}`
      : '';
    lines.push(`Vorgang „${a.name}“ (Modus: ${mode})${triggers}`);
  }
  const connections = Array.isArray(model?.connections) ? model.connections : [];
  if (connections.length) {
    for (const c of connections) {
      const lan = c.allowPrivate ? ' · LAN' : '';
      lines.push(`Verbindung „${c.name}“: ${c.baseUrl}${lan}`.trim());
    }
  } else {
    for (const name of model?.httpConnections ?? []) lines.push(`Verbindung „${name}“`);
  }
  for (const key of model?.indexes ?? []) lines.push(`Nachschlageliste „${key}“`);
  return lines;
}

// Parameter-Keys, die zu mindestens einer angewaehlten Funktion gehoeren.
// Parameter, die keine Funktion nennt, bleiben immer sichtbar; ohne
// Funktionsauswahl bleibt alles sichtbar.
export function visibleParamKeys(params, functions, selectedNames) {
  const allKeys = (Array.isArray(params) ? params : []).map((p) => String(p?.key ?? '')).filter(Boolean);
  const fnList = Array.isArray(functions) ? functions : [];
  if (!fnList.length) return allKeys;
  const listed = new Set();
  for (const fn of fnList) {
    for (const key of Array.isArray(fn?.params) ? fn.params : []) listed.add(String(key));
  }
  const selected = new Set((Array.isArray(selectedNames) ? selectedNames : []).map(String));
  const allowed = new Set();
  for (const fn of fnList) {
    if (!selected.has(String(fn?.name ?? ''))) continue;
    for (const key of Array.isArray(fn?.params) ? fn.params : []) allowed.add(String(key));
  }
  return allKeys.filter((key) => allowed.has(key) || !listed.has(key));
}

// Formularzustand fuer „Beispiel“ (Anwenden) bzw. Ausgangszustand (Reset).
// Geheimnis-Parameter werden nie aus dem Beispiel uebernommen, die
// LAN-Freigabe bleibt aus. Nicht im Beispiel enthaltene Parameter nutzen
// den Paketwert (fallbackValues) vor dem Manifest-Default; mit
// preserveEmptyFallback gilt auch ein explizit leerer Fallbackwert (z. B.
// geleerte attribution) als gesetzt.
export function exampleFormState({ params = [], functions = [], templateRules = undefined, ruleDefaults = undefined, example = null, fallbackValues = {}, preserveEmptyFallback = false } = {}) {
  const ex = example && typeof example === 'object' ? example : null;
  const fallback = fallbackValues && typeof fallbackValues === 'object' ? fallbackValues : {};
  const values = {};
  for (const p of Array.isArray(params) ? params : []) {
    const key = String(p?.key ?? '');
    if (!key) continue;
    const secret = p?.type === 'password' || p?.secret === true;
    const provided = ex?.params && typeof ex.params === 'object' && Object.hasOwn(ex.params, key);
    const fbRaw = Object.hasOwn(fallback, key) ? fallback[key] : undefined;
    const hasFallback = preserveEmptyFallback
      ? typeof fbRaw === 'string' || (fbRaw !== undefined && fbRaw !== null)
      : typeof fbRaw === 'string'
        ? fbRaw !== ''
        : fbRaw !== undefined && fbRaw !== null;
    values[key] = secret ? '' : provided ? String(ex.params[key] ?? '') : hasFallback ? String(fbRaw) : String(p?.default ?? '');
  }
  const allFunctions = (Array.isArray(functions) ? functions : [])
    .map((f) => String(typeof f === 'string' ? f : f?.name ?? ''))
    .filter(Boolean);
  let selectedFunctions = allFunctions;
  if (ex && Array.isArray(ex.functions) && ex.functions.length) {
    const wanted = new Set(ex.functions.map(String));
    const picked = allFunctions.filter((name) => wanted.has(name));
    if (picked.length) selectedFunctions = picked;
  }
  const rules = clampRulesToTemplate(templateRules, ex?.rules, ruleDefaults);
  return {
    title: ex && typeof ex.title === 'string' ? ex.title : '',
    params: values,
    rules,
    functions: selectedFunctions,
    allowPrivate: [],
  };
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
    const line = detail.length ? `„${title}“: ${detail.join(' · ')}` : `„${title}“`;
    const bucket = cap?.category === 'stays_usable' ? 'stays' : cap?.category === 'hint' ? 'hint' : 'warn';
    out[bucket].push(line);
  }
  return out;
}
