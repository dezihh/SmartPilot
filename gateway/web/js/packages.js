import { API, $, api, esc, cmpVersion } from './lib.js';
import {
  buildInstallBody,
  dangerAckRequired,
  dangerAckSatisfied,
  dependentLines,
  derivePackageTiles,
  filterPackageTiles,
  newDangerItems,
  restartHint,
  tileStatusText,
  updateNotice,
  updatePreview,
} from './packages-view.js';
import { state } from './state.js';

export { cmpVersion };

let testPackageHandler = () => {};
let bootstrapRefreshHandler = async () => {};
export function setTestPackageHandler(fn) { testPackageHandler = fn; }
export function setBootstrapRefreshHandler(fn) { bootstrapRefreshHandler = typeof fn === 'function' ? fn : async () => {}; }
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
  const disabled = tile.enabled === false;
  const stateClass = `${tile.state === 'blocked' ? ' pkg-state-blocked' : tile.state === 'unknown' ? ' pkg-state-unknown' : ''}${disabled ? ' pkg-state-disabled' : ''}`;
  const disabledClass = disabled ? ' pkg-tile-disabled' : '';
  return `<button type="button" class="pkg-tile${disabledClass}" data-pkg-open="${esc(tile.id)}" data-pkg-installed="${tile.installed ? '1' : '0'}" aria-label="${esc(`${tile.name} (v${tile.version}) — ${tileStatusText(tile)}`)}">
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

async function refreshAfterChange() {
  try {
    await bootstrapRefreshHandler();
  } catch {
    // Die Paketliste wird unten trotzdem neu geladen.
  }
  await loadMaintenance();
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
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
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

function collectParams(root) {
  const params = {};
  for (const input of root.querySelectorAll('[data-param]')) params[input.dataset.param] = input.value;
  return params;
}

function collectDecisions(root) {
  const decisions = {};
  for (const sel of root.querySelectorAll('[data-decision]')) {
    decisions[sel.dataset.decision] = sel.value === 'take' ? 'take' : 'keep';
  }
  return decisions;
}

function splitKey(key) {
  const s = String(key ?? '');
  const i = s.indexOf(':');
  if (i < 0) return { kind: 'element', name: s };
  return { kind: s.slice(0, i), name: s.slice(i + 1) };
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

// Leitlinien des Rezepts (nur UI-Anzeige, nie Agent-Prompt): einklappbar und
// HTML-maskiert, damit Manifest-Texte kein Markup ausfuehren koennen.
export function guideHtml(guide) {
  const text = typeof guide === 'string' ? guide.trim() : '';
  if (!text) return '';
  return `<details class="pkg-guide"><summary>Leitlinien / Hinweise</summary><pre class="pkg-docs">${esc(text)}</pre></details>`;
}

function dependentsHtml(info) {
  const { stops, shared, dependents } = dependentLines(info);
  const list = (title, lines) => (lines.length
    ? `<h4>${esc(title)}</h4><ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
    : '');
  return [
    list('Hört auf zu funktionieren', stops),
    list('Bleibt aktiv (geteilt)', shared),
    list('Abhängigkeiten im Paket', dependents),
  ].join('') || '<div class="field-help">Keine abhängigen Elemente gefunden.</div>';
}

function readmeLinkHtml(id) {
  return `<p class="field-help"><a href="https://github.com/dezihh/SmartPilot/blob/main/packages/${esc(pkgState.language ?? 'de')}/${esc(id)}/README.md" target="_blank" rel="noopener">Installations-Doku</a></p>`;
}

function diffFieldDetailsHtml(diff) {
  const withFields = (Array.isArray(diff?.diffs) ? diff.diffs : []).filter((d) => d.fields?.length);
  if (!withFields.length) return '';
  const rows = withFields.map((d) => `<li class="diff-item"><div class="diff-item-head"><span class="kind">${esc(KIND_LABELS[d.kind] ?? d.kind)}</span> <strong>${esc(d.name)}</strong></div><ul class="diff-fields">${d.fields.map((f) => `<li><span class="diff-field-name">${esc(labelField(f.field))}</span> ${diffValue(f.from, f.to)}</li>`).join('')}</ul></li>`).join('');
  return `<details><summary>Felddetails (${withFields.length})</summary><ul class="diff-list">${rows}</ul></details>`;
}

function renderAvailableDialog(id, preview, offlineManifest) {
  if (pkgState.dialog?.id !== id || pkgState.dialog?.installed) return;
  const body = $('pkg-dialog-body');
  if (!body) return;
  const m = preview.manifest ?? {};
  const tile = (pkgState.view?.available ?? []).find((t) => t.id === id) ?? null;
  const blocked = tile?.state === 'blocked';
  const required = dangerAckRequired(preview);
  const dangerItems = Array.isArray(preview.dangerousItems) ? preview.dangerousItems : [];
  const securityText = preview.dangerous
    ? '⚠️ führt Befehle im Container aus (Bestätigung nötig)'
    : (preview.infoItems ?? []).length ? 'ruft externe Dienste auf (Info)' : 'nur lesend / unkritisch';
  const dangerHtml = preview.dangerous
    ? `<div class="error-text pkg-danger">⚠️ Gefährliche Aktion — Bestätigung erforderlich:<ul class="pkg-danger-list">${dangerItems.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`
    : '';
  const infoHtml = (preview.infoItems ?? []).length
    ? `<p class="field-help">${preview.infoItems.map((i) => esc(i)).join(' · ')}</p>`
    : '';
  const collisions = Array.isArray(preview.collisions) ? preview.collisions : [];
  const collisionsHtml = collisions.length ? `
    <div class="diff-block pkg-conflicts">
      <h4>Lokal bereits vorhanden <span class="chip update">${collisions.length}</span></h4>
      <p class="field-help">Diese Namen existieren lokal und gehören nicht zu diesem Paket. Standard: die lokale Version behalten; „Paket-Version übernehmen“ überschreibt sie.</p>
      <ul class="diff-list">${collisions.map((key) => {
        const { kind, name } = splitKey(key);
        return `<li class="diff-item"><div class="diff-item-head"><span class="kind">${esc(KIND_LABELS[kind] ?? kind)}</span> <strong>${esc(name)}</strong></div>
          <select data-decision="${esc(key)}" aria-label="Entscheidung für ${esc(name)}">
            <option value="keep" selected>Lokale Version behalten</option>
            <option value="take">Paket-Version übernehmen</option>
          </select></li>`;
      }).join('')}</ul>
    </div>` : '';
  const params = m.params ?? [];
  const html = `
    <div class="pkg-dialog-meta"><span class="pkg-version">v${esc(m.version ?? '')}</span>${categoryChip(m.category)}<span class="pkg-state">${esc(blocked ? tileStatusText(tile) : 'verfügbar')}</span></div>
    <p>${esc(m.description ?? m.summary ?? '')}</p>
    ${metaHtml(m)}
    ${m.requires ? `<p class="field-help"><strong>Benötigt:</strong> ${esc(m.requires)}</p>` : ''}
    <p class="field-help">Sicherheit: ${esc(securityText)}</p>
    ${blocked ? `<div class="error-text pkg-danger">${esc(tileStatusText(tile))}</div>` : ''}
    ${dangerHtml}${infoHtml}
    ${collisionsHtml}
    ${readmeLinkHtml(id)}
    ${guideHtml(m.guide)}
    <h4>Enthält</h4>
    ${itemsListHtml(preview.items ?? [])}
    ${docsHtml(m)}
    <div class="pkg-dialog-section">
      <h4>Parameter</h4>
      ${params.length ? `<div class="form-grid">${paramForm(m, {})}</div>` : '<p class="field-help">Dieses Paket hat keine konfigurierbaren Parameter.</p>'}
    </div>
    ${required ? '<label class="pkg-check"><input id="pkg-install-ack" type="checkbox"> Ich habe die Gefahrenhinweise gelesen und bestätige die Installation ausdrücklich.</label>' : ''}
    <div class="pkg-dialog-actions">
      <button id="pkg-install-go" class="btn primary" type="button" ${blocked ? 'disabled' : ''}>Installieren</button>
    </div>
    <div id="pkg-install-status" class="field-help"></div>`;
  showDialog(m.name ?? tile?.name ?? id, html);
  const ack = body.querySelector('#pkg-install-ack');
  const go = body.querySelector('#pkg-install-go');
  const sync = () => {
    if (!go) return;
    go.disabled = blocked || !dangerAckSatisfied(required, ack ? ack.checked : false);
  };
  ack?.addEventListener('change', sync);
  sync();
  if (go) go.onclick = async () => {
    if (blocked || !dangerAckSatisfied(required, ack ? ack.checked : false)) return;
    const status = body.querySelector('#pkg-install-status');
    go.disabled = true;
    try {
      const r = await api(`/packages/${encodeURIComponent(id)}/install`, {
        method: 'POST',
        body: buildInstallBody({
          params: collectParams(body),
          decisions: collectDecisions(body),
          dangerousAck: ack ? ack.checked === true : false,
          manifest: offlineManifest,
        }),
      });
      const result = updatePreview(r);
      alert(`${m.name ?? id}: ${updateNotice(m.version, result)}${result.restartHint ? `\n\n⚠️ ${result.restartHint}` : ''}`);
      closeDialog();
      await refreshAfterChange();
    } catch (e) {
      go.disabled = false;
      sync();
      if (status) status.textContent = e.message;
      else alert(e.message);
    }
  };
}

function openAvailableDialog(id, offlinePreview = null) {
  const tile = (pkgState.view?.available ?? []).find((t) => t.id === id) ?? null;
  const offlineManifest = offlinePreview?.manifest ?? null;
  pkgState.dialog = { id, installed: false };
  showDialog(offlineManifest?.name ?? tile?.name ?? id, '<div class="field-help">Lade Paketdetails …</div>');
  if (offlinePreview) {
    renderAvailableDialog(id, offlinePreview, offlineManifest);
    return;
  }
  api(`/packages/manifest/${encodeURIComponent(id)}`)
    .then((preview) => renderAvailableDialog(id, preview, null))
    .catch((e) => {
      if (pkgState.dialog?.id !== id) return;
      showDialog(tile?.name ?? id, `<div class="error-text">${esc(e.message)}</div>`);
    });
}

async function loadDiffSection(container, ctx) {
  const { id, tile, cfg, manifestPreview, mode } = ctx;
  if (!container) return;
  if (!manifestPreview) {
    container.innerHTML = `<h4>${mode === 'update' ? 'Update' : 'Neu installieren'}</h4><div class="error-text">Gefahrenhinweise nicht ladbar (Registry nicht erreichbar) — Aktion derzeit nicht möglich.</div>`;
    return;
  }
  const m = manifestPreview.manifest ?? {};
  const target = m.version ?? tile.updateTo ?? tile.version;
  container.innerHTML = `<h4>${mode === 'update' ? `Update auf v${esc(target)}` : 'Neu installieren'}</h4><div class="field-help">Lade Vorschau …</div>`;
  let diff;
  try {
    diff = await api(`/packages/${encodeURIComponent(id)}/diff`, { method: 'POST', body: {} });
  } catch (e) {
    container.innerHTML = `<h4>${mode === 'update' ? 'Update' : 'Neu installieren'}</h4><div class="error-text">${esc(e.message)}</div>`;
    return;
  }
  if (pkgState.dialog?.id !== id || !pkgState.dialog?.installed) return;
  const preview = updatePreview(diff);
  const currentDangers = Array.isArray(cfg?.dangerousItems) ? cfg.dangerousItems : [];
  const nextDangers = Array.isArray(manifestPreview.dangerousItems) ? manifestPreview.dangerousItems : [];
  const newDangers = newDangerItems(currentDangers, nextDangers);
  const required = dangerAckRequired(manifestPreview);
  const conflictHtml = preview.conflicts.length ? `
    <div class="diff-block pkg-conflicts">
      <h4>Lokale Änderungen erkannt <span class="chip update">${preview.conflicts.length}</span></h4>
      <p class="field-help">Standard: deine lokale Version behalten. Wähle „Paket-Version übernehmen“, um sie durch das Paket zu ersetzen.</p>
      <ul class="diff-list">${preview.conflicts.map((c) => `<li class="diff-item"><div class="diff-item-head"><span class="kind">${esc(KIND_LABELS[c.kind] ?? c.kind)}</span> <strong>${esc(c.name)}</strong></div>
        <select data-decision="${esc(c.key)}" aria-label="Entscheidung für ${esc(c.name)}">
          <option value="keep" selected>Lokale Änderung behalten</option>
          <option value="take">Paket-Version übernehmen</option>
        </select></li>`).join('')}</ul>
    </div>` : '';
  const dangerHtml = (required || newDangers.length) ? `
    <div class="error-text pkg-danger">⚠️ ${newDangers.length
    ? `${newDangers.length} neue Gefahr${newDangers.length === 1 ? '' : 'en'} gegenüber der installierten Version`
    : 'Dieses Paket führt Befehle im Container aus'}:
      <ul class="pkg-danger-list">${nextDangers.map((i) => `<li class="${newDangers.includes(String(i)) ? 'pkg-danger-new' : ''}">${esc(i)}</li>`).join('')}</ul>
    </div>` : '';
  const linesHtml = preview.lines.length
    ? `<ul class="pkg-preview-lines">${preview.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
    : '<div class="field-help">Keine inhaltlichen Änderungen — bereits auf Registry-Stand.</div>';
  container.innerHTML = `
    <h4>${mode === 'update' ? `Update auf v${esc(target)} — Vorschau` : 'Neu installieren — Vorschau'}</h4>
    <div class="diff-block">
      <h4>Änderungen${mode === 'update' ? `: v${esc(tile.version)} → v${esc(target)}` : ''} <span class="chip update">${preview.lines.length}</span></h4>
      ${linesHtml}
      ${preview.summary ? `<p class="field-help">${esc(preview.summary)}</p>` : ''}
      ${diffFieldDetailsHtml(diff)}
      ${preview.restartHint ? `<div class="error-text pkg-danger">⚠️ ${esc(preview.restartHint)}</div>` : ''}
    </div>
    ${conflictHtml}
    ${dangerHtml}
    ${required ? `<label class="pkg-check"><input id="pkg-diff-ack" type="checkbox"> Ich habe die Gefahrenhinweise gelesen und bestätige die ${mode === 'update' ? 'Aktualisierung' : 'Neuinstallation'} ausdrücklich.</label>` : ''}
    <div class="pkg-dialog-actions">
      <button id="pkg-diff-go" class="btn primary" type="button">${mode === 'update' ? `Update auf v${esc(target)} ausführen` : 'Neu installieren'}</button>
    </div>
    <div id="pkg-diff-status" class="field-help"></div>`;
  const ack = container.querySelector('#pkg-diff-ack');
  const go = container.querySelector('#pkg-diff-go');
  const sync = () => {
    if (go) go.disabled = !dangerAckSatisfied(required, ack ? ack.checked : false);
  };
  ack?.addEventListener('change', sync);
  sync();
  if (go) go.onclick = async () => {
    if (!dangerAckSatisfied(required, ack ? ack.checked : false)) return;
    const status = container.querySelector('#pkg-diff-status');
    go.disabled = true;
    try {
      const r = await api(`/packages/${encodeURIComponent(id)}/install`, {
        method: 'POST',
        body: buildInstallBody({
          params: collectParams($('pkg-dialog-body')),
          decisions: collectDecisions(container),
          expectedVersion: tile.version,
          dangerousAck: ack ? ack.checked === true : false,
        }),
      });
      const result = updatePreview(r);
      alert(`${updateNotice(target, result)}${result.restartHint ? `\n\n⚠️ ${result.restartHint}` : ''}`);
      closeDialog();
      await refreshAfterChange();
    } catch (e) {
      go.disabled = false;
      sync();
      if (status) status.textContent = e.message;
      else alert(e.message);
    }
  };
}

function renderInstalledDialog(tile, row, cfg, cfgError, manifestPreview) {
  const id = tile.id;
  const body = $('pkg-dialog-body');
  if (!body) return;
  const m = manifestPreview?.manifest ?? {};
  const items = row?.items ?? tile.items ?? [];
  const hasServer = items.some((i) => i.kind === 'server');
  const enabled = tile.enabled !== false;
  const badge = tile.updateAvailable ? `<span class="chip update">${esc(tile.updateLabel)}</span>` : '';
  const stateClass = `${tile.state === 'blocked' ? ' pkg-state-blocked' : tile.state === 'unknown' ? ' pkg-state-unknown' : ''}${enabled ? '' : ' pkg-state-disabled'}`;
  const blockedHtml = tile.state === 'blocked'
    ? `<div class="error-text pkg-danger">${esc(tileStatusText(tile))}</div>`
    : tile.state === 'unknown'
      ? `<p class="field-help pkg-state-unknown">${esc(tileStatusText(tile))}</p>`
      : '';
  const description = m.description || tile.summary || '';
  const params = cfg?.params ?? m.params ?? [];
  const hasParams = params.length > 0;
  const configHtml = cfg ? `
    <div class="pkg-dialog-section">
      <h4>Konfiguration</h4>
      <p class="field-help">${esc(id)} · Quelle: ${esc(cfg.source ?? row?.source ?? tile.source ?? '')}${cfg.manifestSource === 'registry' ? ' · Manifest aus der Registry geladen (kein lokales)' : ''}</p>
      ${cfg.dangerous ? '<div class="error-text pkg-danger">⚠️ Dieses Paket führt Befehle im Container aus. Änderungen an sicherheitsrelevanten Feldern verlangen eine Bestätigung.</div>' : ''}
      ${hasParams ? `<div class="form-grid">${paramForm({ params }, cfg.values ?? {})}</div>` : '<p class="field-help">Dieses Paket hat keine konfigurierbaren Parameter.</p>'}
      ${cfg.dangerous ? '<label class="pkg-check"><input id="pkg-config-ack" type="checkbox"> Gefährliche Änderung ausdrücklich bestätigen</label>' : ''}
      <div class="pkg-dialog-actions">${hasParams ? '<button id="pkg-config-save" class="btn primary" type="button">Konfiguration speichern</button>' : ''}</div>
      <div id="pkg-config-status" class="field-help"></div>
    </div>` : `
    <div class="pkg-dialog-section">
      <h4>Konfiguration</h4>
      <div class="error-text">${esc(cfgError ?? 'Konfiguration nicht ladbar.')}</div>
    </div>`;
  const testHtml = hasServer
    ? '<button id="pkg-dialog-test" class="btn" type="button" title="MCP-Verbindung des Pakets prüfen">Testen</button>'
    : '';
  const testHintHtml = hasServer
    ? ''
    : '<p class="field-help">Kein MCP-Server im Paket — Funktionen im Tab „Funktionen“ (Vorschau), Vorgänge im „Monitor“ prüfen.</p>';
  const canReinstall = !tile.updateAvailable && tile.state !== 'blocked';
  const reinstallHtml = canReinstall ? '<button id="pkg-dialog-reinstall" class="btn" type="button">Neu installieren</button>' : '';
  const updateSection = tile.state === 'update'
    ? '<div id="pkg-update-section" class="pkg-dialog-section"><h4>Update</h4><div class="field-help">Lade Update-Vorschau …</div></div>'
    : '';
  const html = `
    <div class="pkg-dialog-meta"><span class="pkg-version">v${esc(tile.version)}</span>${categoryChip(tile.category)}<span class="pkg-state${stateClass}">${esc(tileStatusText(tile))}</span>${badge}</div>
    <p>${esc(description)}</p>
    ${tile.summary && description !== tile.summary ? `<p class="field-help">${esc(tile.summary)}</p>` : ''}
    ${metaHtml(m)}
    ${m.requires ? `<p class="field-help"><strong>Benötigt:</strong> ${esc(m.requires)}</p>` : ''}
    <p class="field-help">${esc(id)} · Quelle: ${esc(row?.source ?? tile.source ?? '')}${row?.installed_at ? ` · installiert ${esc(row.installed_at)}` : ''}</p>
    ${tile.registryName && tile.registryName !== tile.name ? `<p class="field-help">Registry: ${esc(tile.registryName)}</p>` : ''}
    ${blockedHtml}
    ${readmeLinkHtml(id)}
    ${guideHtml(cfg?.guide ?? m.guide)}
    <div class="pkg-dialog-actions">${testHtml}${reinstallHtml}<button id="pkg-dialog-toggle" class="btn" type="button">${enabled ? 'Deaktivieren' : 'Aktivieren'}</button><button id="pkg-dialog-remove" class="btn danger" type="button">Entfernen</button></div>
    ${testHintHtml}
    <div id="pkg-toggle-section" class="hidden"></div>
    <h4>Enthält</h4>
    ${itemsListHtml(items)}
    ${docsHtml(m)}
    ${configHtml}
    ${updateSection}
    ${canReinstall ? '<div id="pkg-reinstall-section" class="pkg-dialog-section hidden"></div>' : ''}`;
  showDialog(tile.name, html);

  const testBtn = body.querySelector('#pkg-dialog-test');
  if (testBtn) testBtn.onclick = () => testPackageHandler(id);

  const toggleBtn = body.querySelector('#pkg-dialog-toggle');
  if (toggleBtn) toggleBtn.onclick = async () => {
    const section = body.querySelector('#pkg-toggle-section');
    if (!enabled) {
      if (!confirm(`Paket "${id}" wieder aktivieren?`)) return;
      toggleBtn.disabled = true;
      try {
        await api(`/packages/${encodeURIComponent(id)}/enabled`, { method: 'PATCH', body: { enabled: true } });
        closeDialog();
        await refreshAfterChange();
      } catch (e) {
        toggleBtn.disabled = false;
        alert(e.message);
      }
      return;
    }
    if (!section) return;
    section.classList.remove('hidden');
    section.innerHTML = '<div class="field-help">Lade Abhängigkeiten …</div>';
    let info;
    try {
      info = await api(`/packages/${encodeURIComponent(id)}/dependents`);
    } catch (e) {
      section.innerHTML = `<div class="error-text">Abhängigkeiten nicht ladbar: ${esc(e.message)}</div>`;
      return;
    }
    section.innerHTML = `
      <div class="pkg-dialog-section pkg-toggle-warning">
        <h4>Paket deaktivieren</h4>
        <p class="field-help">Deaktivieren ist weich: Die Konfiguration bleibt erhalten und lässt sich mit einem Klick wieder aktivieren. Solange das Paket deaktiviert ist, stehen seine Tools, Funktionen, Vorgänge und Indizes dem Agenten nicht zur Verfügung; ein deaktivierter Trigger fällt gegebenenfalls an den Agenten durch. Entfernen löscht die Konfiguration dagegen endgültig (Backup-Rückweg).</p>
        ${dependentsHtml(info)}
        <label class="pkg-check"><input id="pkg-toggle-ack" type="checkbox"> Ich habe die Hinweise gelesen und will das Paket deaktivieren.</label>
        <div class="pkg-dialog-actions"><button id="pkg-toggle-go" class="btn danger" type="button" disabled>Deaktivieren bestätigen</button></div>
        <div id="pkg-toggle-status" class="field-help"></div>
      </div>`;
    const ack = section.querySelector('#pkg-toggle-ack');
    const go = section.querySelector('#pkg-toggle-go');
    const sync = () => { if (go) go.disabled = !(ack && ack.checked === true); };
    ack?.addEventListener('change', sync);
    sync();
    if (go) go.onclick = async () => {
      if (!(ack && ack.checked === true)) return;
      const status = section.querySelector('#pkg-toggle-status');
      go.disabled = true;
      try {
        await api(`/packages/${encodeURIComponent(id)}/enabled`, { method: 'PATCH', body: { enabled: false } });
        alert(`Paket "${id}" deaktiviert. Die Konfiguration bleibt erhalten; jederzeit wieder aktivierbar.`);
        closeDialog();
        await refreshAfterChange();
      } catch (e) {
        go.disabled = false;
        sync();
        if (status) status.textContent = e.message;
        else alert(e.message);
      }
    };
  };

  const removeBtn = body.querySelector('#pkg-dialog-remove');
  if (removeBtn) removeBtn.onclick = async () => {
    if (!confirm(`Paket "${id}" entfernen? Nur unveränderte Zeilen werden gelöscht.`)) return;
    try {
      const r = await api(`/packages/${encodeURIComponent(id)}/uninstall`, { method: 'POST' });
      const parts = [];
      if (r.report?.removed?.length) parts.push('Entfernt: ' + r.report.removed.join(', '));
      if (r.report?.kept?.length) parts.push('Behalten: ' + r.report.kept.join(', '));
      alert(parts.join('\n') || 'Entfernt.');
      closeDialog();
      await refreshAfterChange();
    } catch (e) { alert(e.message); }
  };

  const cfgSave = body.querySelector('#pkg-config-save');
  if (cfgSave) cfgSave.onclick = async () => {
    const ackBox = body.querySelector('#pkg-config-ack');
    const ack = ackBox ? ackBox.checked === true : false;
    const status = body.querySelector('#pkg-config-status');
    cfgSave.disabled = true;
    try {
      const payload = { params: collectParams(body), ...(ack ? { dangerousAck: true } : {}) };
      const r = await api(`/packages/${encodeURIComponent(id)}/config`, { method: 'PATCH', body: payload });
      const rep = r.report ?? {};
      let msg = 'Konfiguration gespeichert.';
      if (rep.restartRequired) msg += `\n\n⚠️ ${restartHint(rep.restartRequired, rep.npmServers)}`;
      alert(msg);
      closeDialog();
      await refreshAfterChange();
    } catch (e) {
      cfgSave.disabled = false;
      if (status) status.textContent = e.message;
      else alert(e.message);
    }
  };

  const reinstallBtn = body.querySelector('#pkg-dialog-reinstall');
  if (reinstallBtn) reinstallBtn.onclick = () => {
    const section = body.querySelector('#pkg-reinstall-section');
    if (!section) return;
    section.classList.remove('hidden');
    loadDiffSection(section, { id, tile, cfg, manifestPreview, mode: 'reinstall' });
  };

  const updateEl = body.querySelector('#pkg-update-section');
  if (updateEl) loadDiffSection(updateEl, { id, tile, cfg, manifestPreview, mode: 'update' });
}

async function openInstalledDialog(id) {
  const tile = (pkgState.view?.installed ?? []).find((t) => t.id === id);
  if (!tile) return;
  const row = pkgState.installed.find((p) => p.id === id) ?? null;
  pkgState.dialog = { id, installed: true };
  showDialog(tile.name, '<div class="field-help">Lade Paketdetails …</div>');
  let cfg = null;
  let cfgError = null;
  try { cfg = await api(`/packages/${encodeURIComponent(id)}/config`); }
  catch (e) { cfgError = e.message; }
  let manifestPreview = null;
  try { manifestPreview = await api(`/packages/manifest/${encodeURIComponent(id)}`); }
  catch { manifestPreview = null; }
  if (pkgState.dialog?.id !== id || !pkgState.dialog?.installed) return;
  const freshTile = (pkgState.view?.installed ?? []).find((t) => t.id === id) ?? tile;
  renderInstalledDialog(freshTile, row, cfg, cfgError, manifestPreview);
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
