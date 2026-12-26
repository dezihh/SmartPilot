import { API, $, api, esc, cmpVersion } from './lib.js';
import { derivePackageTiles, filterPackageTiles, tileStatusText } from './packages-view.js';
import { state } from './state.js';

export { cmpVersion };

let testPackageHandler = () => {};
export function setTestPackageHandler(fn) { testPackageHandler = fn; }
export function getPackageForTest(id) { return (pkgState.installed ?? []).find((x) => x.id === id) ?? null; }

// ---- Wartung und Pakete ----

let pkgState = {
  installed: [],
  registry: [],
  registryError: null,
  language: 'de',
  query: '',
  onlyUpdates: false,
  view: null,
  dialog: null,
};

const CATEGORY_LABELS = { driver: 'Treiber', function: 'Funktion', mixed: 'Gemischt' };
function categoryChip(category) {
  if (!category) return '';
  const label = CATEGORY_LABELS[category] ?? category;
  return `<span class="chip cat-${esc(category)}">${esc(label)}</span>`;
}

const KIND_LABELS = {
  server: 'Server',
  function: 'Funktion',
  action: 'Vorgang',
  index: 'Index',
  httpConnection: 'HTTP-Verbindung',
  allowTools: 'Allowlist',
};
const FIELD_LABELS = {
  command: 'Kommando', args: 'Argumente', env: 'Umgebungsvariablen', npm_spec: 'Paket (npm)', url: 'URL',
  auth_token: 'Token', transport: 'Transport', inventory_prompt: 'Inventory-Prompt', side_effect: 'Wirkung auf Index',
  enabled: 'Aktiv', name: 'Name', description: 'Beschreibung', template: 'Vorlage/Template', parameters: 'Parameter',
  budget: 'Budget', mode: 'Modus', trigger_phrases: 'Trigger-Phrasen', fuzzy_threshold: 'Fuzzy-Schwelle',
  system_prompt: 'System-Prompt', function_ref: 'Funktion', function_args: 'Funktions-Args', tools: 'Tools',
};
function labelField(f) { return FIELD_LABELS[f] ?? f; }
function fmtVal(v) {
  if (v === null || v === undefined || v === '') return '(leer)';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
// Kurze Werte inline "alt → neu"; lange Werte einklappbar (Template/Prompt).
export function diffValue(from, to) {
  const a = fmtVal(from);
  const b = fmtVal(to);
  const long = a.length > 80 || b.length > 80 || a.includes('\n') || b.includes('\n');
  if (!long) return `<code>${esc(a)}</code> → <code>${esc(b)}</code>`;
  const short = (s) => esc(s.length > 80 ? `${s.slice(0, 80)}…` : s);
  return `<details><summary>${short(a)} → ${short(b)} (${a.length}/${b.length} Zeichen)</summary><pre class="pkg-docs">alt:  ${esc(a)}\n\nneu:  ${esc(b)}</pre></details>`;
}

// Ein Parameter = eine Grid-Zelle. Label, Eingabe und Hilfe muessen zusammen
// bleiben, sonst legt das Formular-Grid sie als eigene Zellen nebeneinander
// und die Hilfe steht beim falschen Feld. Lange Hilfetexte liegen wie in den
// Einstellungen hinter einem "?"-Button (globaler Overlay-Handler in app.js).
export function paramForm(manifest, current = {}) {
  return (manifest.params ?? []).map((p) => {
    const isSet = current[p.key] != null && current[p.key] !== '';
    const type = p.type === 'password' || p.secret ? 'password' : p.type === 'number' ? 'number' : 'text';
    const placeholder = p.placeholder ?? p.default ?? '';
    const required = p.required && !(type === 'password' && isSet) ? ' *' : '';
    const help = p.help
      ? `<button type="button" class="help" data-help="${esc(p.help)}" aria-label="Hilfe zu ${esc(p.label)}">?</button>`
      : '';
    const head = `<div class="field-head"><label for="param-${esc(p.key)}">${esc(p.label)}${required}</label>${help}</div>`;
    if (type === 'password') {
      const ph = isSet ? '(gesetzt – leer lassen zum Behalten)' : placeholder;
      return `<div class="field">${head}<input id="param-${esc(p.key)}" data-param="${esc(p.key)}" type="password" placeholder="${esc(ph)}" value=""></div>`;
    }
    const val = isSet ? current[p.key] : (p.default ?? '');
    return `<div class="field">${head}<input id="param-${esc(p.key)}" data-param="${esc(p.key)}" type="${type}" placeholder="${esc(placeholder)}" value="${esc(val)}"></div>`;
  }).join('');
}

// ---- Kachelansicht ----

function tileLogoHtml(tile) {
  if (tile.logo) {
    return `<span class="pkg-logo"><img src="${esc(tile.logo)}" alt="" loading="lazy"><span class="pkg-logo-fallback hidden" aria-hidden="true">${esc(tile.initial)}</span></span>`;
  }
  return `<span class="pkg-logo pkg-logo-fallback" aria-hidden="true">${esc(tile.initial)}</span>`;
}

function tileHtml(tile) {
  const badge = tile.updateAvailable
    ? `<span class="chip update">${esc(`Update v${tile.updateTo} verfügbar`)}</span>`
    : '';
  const stateClass = tile.state === 'blocked' ? ' pkg-state-blocked' : tile.state === 'unknown' ? ' pkg-state-unknown' : '';
  return `<button type="button" class="pkg-tile" data-pkg-open="${esc(tile.id)}" data-pkg-installed="${tile.installed ? '1' : '0'}" aria-label="${esc(`${tile.name} (v${tile.version}) — ${tileStatusText(tile)}`)}">
    ${tileLogoHtml(tile)}
    <span class="pkg-tile-body">
      <span class="pkg-tile-head"><strong class="pkg-tile-name">${esc(tile.name)}</strong> <span class="pkg-version">v${esc(tile.version)}</span>${categoryChip(tile.category)}</span>
      <span class="pkg-tile-summary">${esc(tile.summary)}</span>
      <span class="pkg-tile-meta"><span class="pkg-state${stateClass}">${esc(tileStatusText(tile))}</span>${badge}</span>
    </span>
  </button>`;
}

function bindLogoFallbacks(root) {
  for (const img of root.querySelectorAll('.pkg-logo img')) {
    img.addEventListener('error', () => {
      img.classList.add('hidden');
      img.parentElement?.querySelector('.pkg-logo-fallback')?.classList.remove('hidden');
    });
  }
}

function renderGrid(el, tiles, emptyText) {
  if (!el) return;
  if (!tiles.length) {
    el.innerHTML = `<div class="pkg-empty">${esc(emptyText)}</div>`;
    return;
  }
  el.innerHTML = tiles.map(tileHtml).join('');
  bindLogoFallbacks(el);
  for (const btn of el.querySelectorAll('[data-pkg-open]')) {
    btn.addEventListener('click', () => openPackageDialog(btn.dataset.pkgOpen, btn.dataset.pkgInstalled === '1'));
  }
}

function renderPackages() {
  const view = derivePackageTiles({
    installed: pkgState.installed,
    registry: pkgState.registry,
    registryError: pkgState.registryError,
    gatewayVersion: state.bootstrap.version ?? '',
  });
  pkgState.view = view;
  const filterBtn = $('pkg-only-updates');
  if (filterBtn) {
    filterBtn.textContent = `Updates (${view.updateCount})`;
    filterBtn.setAttribute('aria-pressed', String(pkgState.onlyUpdates));
  }
  const status = $('pkg-registry-status');
  if (status) {
    status.textContent = view.registryError
      ? `Registry nicht erreichbar: ${view.registryError} — Update-Status unbekannt.`
      : '';
  }
  const opts = { query: pkgState.query, onlyUpdates: pkgState.onlyUpdates };
  const installed = filterPackageTiles(view.installed, opts);
  const available = filterPackageTiles(view.available, opts);
  renderGrid(
    $('pkg-installed'),
    installed,
    view.installed.length ? 'Keine installierten Pakete für Suche/Filter.' : 'Noch keine Pakete installiert.',
  );
  renderGrid(
    $('pkg-available'),
    available,
    view.registryError
      ? 'Registry nicht erreichbar — „Aktualisieren“ versucht es erneut.'
      : view.available.length
        ? 'Keine verfügbaren Pakete für Suche/Filter.'
        : 'Keine Pakete in der Registry.',
  );
}

export async function loadMaintenance(force = false) {
  try {
    const data = await api(`/packages${force ? '?force=1' : ''}`);
    pkgState.installed = Array.isArray(data.installed) ? data.installed : [];
    pkgState.registry = Array.isArray(data.registry) ? data.registry : null;
    pkgState.registryError = data.registryError ?? (data.registry === null ? 'Registry nicht erreichbar' : null);
    pkgState.language = data.language ?? 'de';
  } catch (e) {
    pkgState.registry = null;
    pkgState.registryError = e.message;
  }
  renderPackages();
}

// ---- Detail-Dialog ----

function showDialog(titleText, bodyHtml) {
  const dialog = $('pkg-dialog');
  const title = $('pkg-dialog-title');
  const body = $('pkg-dialog-body');
  if (!dialog || !title || !body) return;
  title.textContent = titleText;
  body.innerHTML = bodyHtml;
  if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
  else if (typeof dialog.showModal !== 'function') dialog.setAttribute('open', '');
}

function closeDialog() {
  const dialog = $('pkg-dialog');
  const body = $('pkg-dialog-body');
  pkgState.dialog = null;
  if (!dialog) return;
  if (typeof dialog.close === 'function' && dialog.open) dialog.close();
  else dialog.removeAttribute('open');
  if (body) body.innerHTML = '';
}

function itemsListHtml(items) {
  if (!items?.length) return '<div class="field-help">Keine Elemente.</div>';
  return `<ul class="pkg-items-list">${items.map((i) => `<li><span class="kind">${esc(KIND_LABELS[i.kind] ?? i.kind)}</span> ${esc(i.name)}</li>`).join('')}</ul>`;
}

function metaHtml(m) {
  const parts = [
    m?.author ? `Autor: ${esc(m.author)}` : '',
    m?.license ? `Lizenz: ${esc(m.license)}` : '',
    m?.language ? `Sprache: ${esc(m.language)}` : '',
    m?.minGatewayVersion ? `min. Gateway ${esc(m.minGatewayVersion)}` : '',
  ].filter(Boolean);
  return parts.length ? `<p class="field-help">${parts.join(' · ')}</p>` : '';
}

function docsHtml(m) {
  const out = [];
  if (m?.changelog) out.push(`<details><summary>Changelog</summary><pre class="pkg-docs">${esc(m.changelog)}</pre></details>`);
  if (m?.setupDocs) out.push(`<details><summary>Einrichtung Gegenseite</summary><pre class="pkg-docs">${esc(m.setupDocs)}</pre></details>`);
  return out.join('');
}

function openAvailableDialog(id, preset = null) {
  const tile = [...(pkgState.view?.available ?? []), ...(pkgState.view?.installed ?? [])].find((t) => t.id === id) ?? null;
  pkgState.dialog = { id, installed: false, preset };
  showDialog(tile?.name ?? preset?.manifest?.name ?? id, '<div class="field-help">Lade Paketdetails …</div>');
  const render = (preview) => {
    const m = preview.manifest ?? {};
    const when = [];
    const danger = preview.dangerous
      ? `<div class="error-text pkg-danger">⚠️ Gefährliche Aktion: ${(preview.dangerousItems ?? []).map(esc).join(' · ')}</div>`
      : '';
    const info = (preview.infoItems ?? []).length
      ? `<p class="field-help">${(preview.infoItems ?? []).map(esc).join(' · ')}</p>`
      : '';
    const security = preview.dangerous
      ? '⚠️ führt Befehle im Container aus (Bestätigung nötig)'
      : (preview.infoItems ?? []).length ? 'ruft externe Dienste auf (Info)' : 'nur lesend / unkritisch';
    when.push(`<p class="field-help">Sicherheit: ${esc(security)}</p>`);
    const html = `
      <div class="pkg-dialog-meta"><span class="pkg-version">v${esc(m.version ?? '')}</span>${categoryChip(m.category)}</div>
      <p>${esc(m.description ?? m.summary ?? '')}</p>
      ${metaHtml(m)}
      ${m.requires ? `<p class="field-help"><strong>Benötigt:</strong> ${esc(m.requires)}</p>` : ''}
      ${danger}${info}
      <h4>Enthält</h4>
      ${itemsListHtml(preview.items ?? [])}
      ${docsHtml(m)}`;
    if (pkgState.dialog?.id !== id) return;
    showDialog(m.name ?? tile?.name ?? id, html);
  };
  if (preset) {
    render(preset);
    return;
  }
  api(`/packages/manifest/${encodeURIComponent(id)}`)
    .then(render)
    .catch((e) => {
      if (pkgState.dialog?.id !== id) return;
      showDialog(tile?.name ?? id, `<div class="error-text">${esc(e.message)}</div>`);
    });
}

function openInstalledDialog(id) {
  const tile = (pkgState.view?.installed ?? []).find((t) => t.id === id)
    ?? derivePackageTiles({ installed: pkgState.installed, registry: pkgState.registry, registryError: pkgState.registryError, gatewayVersion: state.bootstrap.version ?? '' }).installed.find((t) => t.id === id);
  if (!tile) return;
  const row = pkgState.installed.find((p) => p.id === id) ?? null;
  pkgState.dialog = { id, installed: true };
  const badge = tile.updateAvailable ? ` <span class="chip update">${esc(tile.updateLabel)}</span>` : '';
  const html = `
    <div class="pkg-dialog-meta"><span class="pkg-version">v${esc(tile.version)}</span>${categoryChip(tile.category)}<span class="pkg-state">${esc(tileStatusText(tile))}</span>${badge}</div>
    <p>${esc(tile.summary)}</p>
    <p class="field-help">${esc(tile.id)} · Quelle: ${esc(row?.source ?? tile.source ?? '')}${row?.installed_at ? ` · installiert ${esc(row.installed_at)}` : ''}</p>
    ${tile.registryName && tile.registryName !== tile.name ? `<p class="field-help">Registry: ${esc(tile.registryName)}</p>` : ''}
    ${tile.blockedReason ? `<div class="error-text pkg-danger">${esc(tileStatusText(tile))}</div>` : ''}
    <h4>Enthält</h4>
    ${itemsListHtml(row?.items ?? tile.items ?? [])}`;
  showDialog(tile.name, html);
}

function openPackageDialog(id, installed) {
  if (installed) openInstalledDialog(id);
  else openAvailableDialog(id);
}

// ---- Verdrahtung ----

const refreshBtn = $('pkg-refresh');
if (refreshBtn) refreshBtn.onclick = () => loadMaintenance(true);
const searchInput = $('pkg-search');
if (searchInput) searchInput.oninput = () => { pkgState.query = searchInput.value ?? ''; renderPackages(); };
const updateFilter = $('pkg-only-updates');
if (updateFilter) updateFilter.onclick = () => { pkgState.onlyUpdates = !pkgState.onlyUpdates; renderPackages(); };
const dialogClose = $('pkg-dialog-close');
if (dialogClose) dialogClose.onclick = closeDialog;
const dialogEl = $('pkg-dialog');
if (dialogEl) dialogEl.addEventListener?.('close', () => { pkgState.dialog = null; });

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const tab = $('tab-maintenance');
    if (tab?.classList?.contains('active')) loadMaintenance();
  });
}

const importBtn = $('pkg-import-preview');
if (importBtn) importBtn.onclick = async () => {
  try {
    const manifest = JSON.parse($('pkg-import-manifest').value);
    const preview = await api('/packages/preview', { method: 'POST', body: { manifest } });
    openAvailableDialog(preview.manifest.id, preview);
  } catch (e) { alert(e.message); }
};
const backupDownload = $('backup-download');
if (backupDownload) backupDownload.onclick = async () => {
  const tokens = $('backup-with-tokens').checked ? '1' : '0';
  const res = await fetch(`${API}/backup?tokens=${tokens}`, { headers: { Authorization: `Bearer ${$('token').value.trim()}` } });
  if (!res.ok) { alert(`Sicherung fehlgeschlagen (HTTP ${res.status})`); return; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `smartpilot-config-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  URL.revokeObjectURL(url);
};
const backupRestore = $('backup-restore');
if (backupRestore) backupRestore.onclick = async () => {
  const file = $('backup-file').files?.[0];
  if (!file) { alert('Bitte Sicherungsdatei wählen.'); return; }
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { alert('Keine gültige JSON-Datei.'); return; }
  if (!confirm('Achtung: Die aktuelle Konfiguration (Settings, Prompts, Server, Funktionen, Vorgänge, Paket-Provenienz) wird KOMPLETT ersetzt. Fortfahren?')) return;
  try {
    await api('/backup/restore', { method: 'POST', body: { backup, confirm: true } });
    alert('Rücksicherung abgeschlossen.');
    loadMaintenance();
  } catch (e) { alert(e.message); }
};
