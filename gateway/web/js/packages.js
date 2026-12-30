import { API, $, api, esc, cmpVersion } from './lib.js';
import { getUiLanguage, t, tp } from './i18n.js';
import {
  CONFIG_DANGER_ACK_LABEL,
  baseLanguageTag,
  buildInstallBody,
  capabilityEffectLines,
  configDangerHtml,
  configSaveControl,
  dangerAckRequired,
  dangerAckSatisfied,
  dependentLines,
  derivePackageTiles,
  emptyDiffMessage,
  filterPackageTiles,
  guideHtml,
  isDangerAckRejection,
  newDangerItems,
  packageGuideHtml,
  packageKindLabel,
  packageKindOf,
  paramForm,
  syncPackageTexts,
  TEMPLATE_DIALOG_HINT,
  TEMPLATE_SHELL_HINT,
  restartHint,
  ruleSummary,
  singleLineValue,
  templateParamList,
  tileStatusText,
  updateNotice,
  updatePreview,
} from './packages-view.js';
import { closeDialog as closeNativeDialog, openDialog as openNativeDialog } from './dialog.js';
import { openCapabilityCreate } from './capabilities.js';
import { openExpert } from './expert.js';
import { state } from './state.js';

export { cmpVersion, paramForm, guideHtml };

let testPackageHandler = () => {};
let bootstrapRefreshHandler = async () => {};
export function setTestPackageHandler(fn) { testPackageHandler = fn; }
export function setBootstrapRefreshHandler(fn) { bootstrapRefreshHandler = typeof fn === 'function' ? fn : async () => {}; }
export function getPackageForTest(id) { return (pkgState.installed ?? []).find((x) => x.id === id) ?? null; }

// ---- Paketmanagement ----

let pkgState = {
  installed: [],
  registry: [],
  registryError: null,
  language: 'de',
  query: '',
  onlyUpdates: false,
  kind: '',
  view: null,
  dialog: null,
  registryNotice: '',
};
let registryCheckInFlight = false;
let languageSwitchInFlight = false;

// Art-Chip: trennt Treiber und Vorlagen, unabhaengig von der Kategorie.
function kindChip(kind) {
  const k = packageKindOf(kind);
  return `<span class="chip kind-${esc(k)}">${esc(packageKindLabel(k))}</span>`;
}

const KIND_LABELS = {
  get server() { return t('packages.kind.server'); },
  get function() { return t('packages.kind.function'); },
  get action() { return t('packages.kind.action'); },
  get index() { return t('packages.kind.index'); },
  get httpConnection() { return t('packages.kind.httpConnection'); },
  get allowTools() { return t('packages.kind.allowTools'); },
};
const FIELD_LABELS = {
  get command() { return t('packages.field.command'); },
  get args() { return t('packages.field.args'); },
  get env() { return t('packages.field.env'); },
  get npm_spec() { return t('packages.field.npm_spec'); },
  get url() { return t('packages.field.url'); },
  get auth_token() { return t('packages.field.auth_token'); },
  get transport() { return t('packages.field.transport'); },
  get inventory_prompt() { return t('packages.field.inventory_prompt'); },
  get side_effect() { return t('packages.field.side_effect'); },
  get enabled() { return t('packages.field.enabled'); },
  get name() { return t('packages.field.name'); },
  get description() { return t('packages.field.description'); },
  get template() { return t('packages.field.template'); },
  get parameters() { return t('packages.field.parameters'); },
  get budget() { return t('packages.field.budget'); },
  get mode() { return t('packages.field.mode'); },
  get trigger_phrases() { return t('packages.field.trigger_phrases'); },
  get fuzzy_threshold() { return t('packages.field.fuzzy_threshold'); },
  get system_prompt() { return t('packages.field.system_prompt'); },
  get function_ref() { return t('packages.field.function_ref'); },
  get function_args() { return t('packages.field.function_args'); },
  get tools() { return t('packages.field.tools'); },
};
function labelField(f) { return FIELD_LABELS[f] ?? f; }
function fmtVal(v) {
  if (v === null || v === undefined || v === '') return t('packages.value.empty');
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}
// Kurze Werte inline "alt → neu"; lange Werte einklappbar (Template/Prompt).
export function diffValue(from, to) {
  const a = fmtVal(from);
  const b = fmtVal(to);
  const long = a.length > 80 || b.length > 80 || a.includes('\n') || b.includes('\n');
  if (!long) return `<code>${esc(a)}</code> → <code>${esc(b)}</code>`;
  const short = (s) => esc(s.length > 80 ? `${s.slice(0, 80)}…` : s);
  const chars = t('packages.diff.chars', { a: a.length, b: b.length });
  return `<details><summary>${short(a)} → ${short(b)} ${esc(chars)}</summary><pre class="pkg-docs">${esc(t('packages.diff.old'))}${esc(a)}\n\n${esc(t('packages.diff.new'))}${esc(b)}</pre></details>`;
}

// ---- Kachelansicht ----

function tileLogoHtml(tile) {
  if (tile.logo) {
    return `<span class="pkg-logo"><img src="${esc(tile.logo)}" alt="" loading="lazy"><span class="pkg-logo-fallback hidden" aria-hidden="true">${esc(tile.initial)}</span></span>`;
  }
  return `<span class="pkg-logo pkg-logo-fallback" aria-hidden="true">${esc(tile.initial)}</span>`;
}

export function tileHtml(tile) {
  const badge = tile.updateAvailable
    ? `<span class="chip update">${esc(t('packages.tile.updateBadge', { version: tile.updateTo }))}</span>`
    : '';
  const mismatchLabel = tile.languageMismatch
    && typeof tile.installedLanguage === 'string'
    && typeof tile.registryLanguage === 'string'
    ? t('packages.tile.languageMismatch', {
      installed: tile.installedLanguage.toUpperCase(),
      registry: tile.registryLanguage.toUpperCase(),
    })
    : '';
  const mismatch = mismatchLabel
    ? `<span class="chip language-mismatch">${esc(mismatchLabel)}</span>`
    : '';
  const disabled = tile.enabled === false;
  const stateClass = `${tile.state === 'blocked' ? ' pkg-state-blocked' : tile.state === 'unknown' ? ' pkg-state-unknown' : ''}${disabled ? ' pkg-state-disabled' : ''}`;
  const disabledClass = disabled ? ' pkg-tile-disabled' : '';
  const ariaSuffix = mismatchLabel ? ` — ${mismatchLabel}` : '';
  const tileAria = `${tile.name} (v${tile.version}) — ${tileStatusText(tile)}${ariaSuffix}`;
  const tileBtn = `<button type="button" class="pkg-tile${disabledClass}" data-pkg-open="${esc(tile.id)}" data-pkg-installed="${tile.installed ? '1' : '0'}" aria-label="${esc(tileAria)}">
    ${tileLogoHtml(tile)}
    <span class="pkg-tile-body">
      <span class="pkg-tile-head"><strong class="pkg-tile-name">${esc(tile.name)}</strong> <span class="pkg-version">v${esc(tile.version)}</span>${kindChip(tile.kind)}</span>
      <span class="pkg-tile-summary">${esc(tile.summary)}</span>
      <span class="pkg-tile-meta"><span class="pkg-state${stateClass}">${esc(tileStatusText(tile))}</span>${badge}${mismatch}</span>
    </span>
  </button>`;
  return `<div class="pkg-tile-cell">${tileBtn}</div>`;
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

async function switchRegistryLanguageToUi(btn) {
  if (languageSwitchInFlight) return;
  const target = getUiLanguage();
  languageSwitchInFlight = true;
  if (btn) btn.disabled = true;
  try {
    await api('/settings', { method: 'PUT', body: { settings: { registry_language: target } } });
    await refreshAfterChange();
    pkgState.registryNotice = t('packages.languageNotice.switched', { language: target.toUpperCase() });
  } catch (e) {
    pkgState.registryNotice = t('packages.languageNotice.switchFailed', { error: e.message });
  } finally {
    languageSwitchInFlight = false;
    if (btn) btn.disabled = false;
    renderPackages();
  }
}

function renderLanguageNotice(view) {
  const notice = $('pkg-language-notice');
  if (!notice) return;
  const uiBase = baseLanguageTag(getUiLanguage());
  const registryBase = baseLanguageTag(pkgState.language);
  const channelDiff = Boolean(uiBase && registryBase && uiBase !== registryBase);
  const mismatchCount = view.languageMismatchCount ?? 0;
  if (!channelDiff && !(mismatchCount > 0)) {
    notice.innerHTML = '';
    notice.className = 'field-help pkg-language-notice hidden';
    notice.classList?.add('hidden');
    return;
  }
  const lines = [];
  if (channelDiff) {
    lines.push(`<p>${esc(t('packages.languageNotice.channelDiff', {
      ui: uiBase.toUpperCase(),
      registry: registryBase.toUpperCase(),
    }))}</p>`);
  }
  if (mismatchCount > 0) {
    lines.push(`<p>${esc(tp('packages.languageNotice.installedMismatch', mismatchCount, {
      registry: typeof registryBase === 'string' ? registryBase.toUpperCase() : '',
    }))}</p>`);
  }
  const switchBtn = channelDiff
    ? `<button id="pkg-language-switch" class="btn small" type="button">${esc(t('packages.languageNotice.switchToUi', { ui: uiBase.toUpperCase() }))}</button>`
    : '';
  notice.innerHTML = `${lines.join('')}${switchBtn}`;
  notice.className = 'field-help pkg-language-notice';
  notice.classList?.remove('hidden');
  const btn = notice.querySelector?.('#pkg-language-switch');
  if (btn) btn.onclick = () => switchRegistryLanguageToUi(btn);
}

function renderPackages() {
  const view = derivePackageTiles({
    installed: pkgState.installed,
    registry: pkgState.registry,
    registryError: pkgState.registryError,
    gatewayVersion: state.bootstrap.version ?? '',
    language: pkgState.language,
  });
  pkgState.view = view;
  const filterBtn = $('pkg-only-updates');
  if (filterBtn) {
    filterBtn.textContent = t('packages.registry.updatesFilter', { count: view.updateCount });
    filterBtn.setAttribute('aria-pressed', String(pkgState.onlyUpdates));
  }
  for (const btn of document.querySelectorAll?.('[data-pkg-kind]') ?? []) {
    const kind = btn.dataset.pkgKind ?? '';
    btn.setAttribute('aria-pressed', String((pkgState.kind || '') === kind));
  }
  const status = $('pkg-registry-status');
  if (status) {
    status.textContent = pkgState.registryNotice || (view.registryError
      ? t('packages.registry.unreachableStatus', { error: view.registryError })
      : '');
  }
  renderLanguageNotice(view);
  const opts = { query: pkgState.query, onlyUpdates: pkgState.onlyUpdates, kind: pkgState.kind };
  const installed = filterPackageTiles(view.installed, opts);
  const available = filterPackageTiles(view.available, opts);
  renderGrid(
    $('pkg-installed'),
    installed,
    view.installed.length
      ? t('packages.list.emptyInstalledFiltered')
      : t('packages.list.emptyInstalled'),
  );
  renderGrid(
    $('pkg-available'),
    available,
    view.registryError
      ? t('packages.list.emptyAvailableRegistryError')
      : view.available.length
        ? t('packages.list.emptyAvailableFiltered')
        : t('packages.list.emptyAvailable'),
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
  pkgState.registryNotice = '';
  try {
    const data = await api(`/packages${force ? '?force=1' : ''}`);
    pkgState.installed = Array.isArray(data.installed) ? data.installed : [];
    pkgState.registry = Array.isArray(data.registry) ? data.registry : null;
    pkgState.registryError = data.registryError ?? (data.registry === null ? t('packages.reason.registryUnavailable') : null);
    pkgState.language = data.language ?? 'de';
  } catch (e) {
    pkgState.registry = null;
    pkgState.registryError = e.message;
  }
  renderPackages();
  if (pkgState.registryError) return { ok: false, error: pkgState.registryError, updateCount: 0 };
  return { ok: true, error: null, updateCount: pkgState.view?.updateCount ?? 0 };
}

// Toolbar-Button: Registry erzwungen neu abfragen, mit sichtbarem Lade- und
// Ergebniszustand; parallele Klicks loesen keinen zweiten Request aus.
async function checkRegistry() {
  if (registryCheckInFlight) return;
  registryCheckInFlight = true;
  const btn = $('pkg-refresh');
  const status = $('pkg-registry-status');
  const idleLabel = btn?.textContent || t('packages.registry.check');
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('packages.registry.checking');
  }
  pkgState.registryNotice = '';
  if (status) status.textContent = t('packages.registry.querying');
  try {
    const result = await loadMaintenance(true);
    if (result.ok) {
      const n = result.updateCount;
      pkgState.registryNotice = n > 0
        ? tp('packages.registry.checkedUpdates', n)
        : t('packages.registry.checkedCurrent');
    } else {
      pkgState.registryNotice = t('packages.registry.checkFailed', {
        error: result.error ?? t('packages.registry.unknownError'),
      });
    }
  } catch (e) {
    pkgState.registryNotice = t('packages.registry.checkFailed', { error: e.message });
  } finally {
    registryCheckInFlight = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = idleLabel;
    }
    renderPackages();
  }
}

// ---- Detail-Dialog ----

const PKG_DIALOG = { dialog: 'pkg-dialog', title: 'pkg-dialog-title', body: 'pkg-dialog-body' };

function showDialog(titleText, bodyHtml) {
  openNativeDialog(PKG_DIALOG, titleText, bodyHtml);
}

function closeDialog() {
  pkgState.dialog = null;
  closeNativeDialog(PKG_DIALOG);
}

function collectParams(root) {
  const params = {};
  for (const input of root.querySelectorAll('[data-param]')) {
    const value = String(input.value ?? '');
    params[input.dataset.param] = input.dataset?.singleLine !== undefined ? singleLineValue(value) : value;
  }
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
  if (!items?.length) return `<div class="field-help">${esc(t('packages.list.noElements'))}</div>`;
  return `<ul class="pkg-items-list">${items.map((i) => `<li><span class="kind">${esc(KIND_LABELS[i.kind] ?? i.kind)}</span> ${esc(i.name)}</li>`).join('')}</ul>`;
}

function metaHtml(m) {
  const parts = [
    m?.author ? esc(t('packages.meta.author', { value: m.author })) : '',
    m?.license ? esc(t('packages.meta.license', { value: m.license })) : '',
    m?.language ? esc(t('packages.meta.language', { value: m.language })) : '',
    m?.minGatewayVersion ? esc(t('packages.meta.minGateway', { value: m.minGatewayVersion })) : '',
  ].filter(Boolean);
  return parts.length ? `<p class="field-help">${parts.join(' · ')}</p>` : '';
}

function docsHtml(m) {
  const out = [];
  if (m?.changelog) out.push(`<details><summary>${esc(t('packages.docs.changelog'))}</summary><pre class="pkg-docs">${esc(m.changelog)}</pre></details>`);
  if (m?.setupDocs) out.push(`<details><summary>${esc(t('packages.docs.setup'))}</summary><pre class="pkg-docs">${esc(m.setupDocs)}</pre></details>`);
  return out.join('');
}

function effectListHtml(title, lines) {
  if (!lines?.length) return '';
  return `<h4>${esc(title)}</h4><ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

// Auswirkungen auf Faehigkeiten (warnen / bleibt nutzbar / Hinweis).
function capabilityEffectsHtml(source) {
  const groups = capabilityEffectLines(source);
  return [
    effectListHtml(t('packages.effects.warn'), groups.warn),
    effectListHtml(t('packages.effects.stays'), groups.stays),
    effectListHtml(t('packages.effects.hint'), groups.hint),
  ].join('');
}

function rulesLinesHtml(rules, heading) {
  if (!rules) return '';
  const lines = ruleSummary(rules);
  return `<h4>${esc(heading)}</h4><ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

// Regeln des gespeicherten Manifests (Vorlagen-Vorgabe / Faehigkeits-Rahmen).
function manifestRulesOf(source) {
  if (source?.manifestRules && typeof source.manifestRules === 'object') return source.manifestRules;
  if (source?.rules && typeof source.rules === 'object') return source.rules;
  if (typeof source?.rules === 'string' && source.rules.trim()) {
    try {
      const parsed = JSON.parse(source.rules);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function dependentsHtml(info) {
  const { stops, shared, dependents } = dependentLines(info);
  const list = (title, lines) => (lines.length
    ? `<h4>${esc(title)}</h4><ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
    : '');
  return [
    list(t('packages.dependents.stops'), stops),
    list(t('packages.dependents.shared'), shared),
    list(t('packages.dependents.list'), dependents),
  ].join('') || `<div class="field-help">${esc(t('packages.dependents.none'))}</div>`;
}

function readmeLinkHtml(id) {
  return `<p class="field-help"><a href="https://github.com/dezihh/SmartPilot/blob/main/packages/${esc(pkgState.language ?? 'de')}/${esc(id)}/README.md" target="_blank" rel="noopener">${esc(t('packages.link.readme'))}</a></p>`;
}

function diffFieldDetailsHtml(diff) {
  const withFields = (Array.isArray(diff?.diffs) ? diff.diffs : []).filter((d) => d.fields?.length);
  if (!withFields.length) return '';
  const rows = withFields.map((d) => `<li class="diff-item"><div class="diff-item-head"><span class="kind">${esc(KIND_LABELS[d.kind] ?? d.kind)}</span> <strong>${esc(d.name)}</strong></div><ul class="diff-fields">${d.fields.map((f) => `<li><span class="diff-field-name">${esc(labelField(f.field))}</span> ${diffValue(f.from, f.to)}</li>`).join('')}</ul></li>`).join('');
  const summary = t('packages.diff.showDeviations', { count: withFields.length });
  return `<details><summary>${esc(summary)}</summary><ul class="diff-list">${rows}</ul></details>`;
}

function renderAvailableDialog(id, preview, offlineManifest) {
  if (pkgState.dialog?.id !== id || pkgState.dialog?.installed) return;
  const body = $('pkg-dialog-body');
  if (!body) return;
  syncPackageTexts();
  const m = preview.manifest ?? {};
  const tile = (pkgState.view?.available ?? []).find((t) => t.id === id) ?? null;
  const blocked = tile?.state === 'blocked';
  const kindRaw = m.kind ?? tile?.kind;
  const isTemplate = packageKindOf(kindRaw) === 'template';
  const required = dangerAckRequired(preview, kindRaw);
  const dangerItems = Array.isArray(preview.dangerousItems) ? preview.dangerousItems : [];
  const securityText = preview.dangerous
    ? (isTemplate
      ? t('packages.dialog.securityShort.template')
      : t('packages.dialog.securityShort.driver'))
    : (preview.infoItems ?? []).length
      ? t('packages.dialog.securityShort.info')
      : t('packages.dialog.securityShort.readonly');
  const dangerHtml = preview.dangerous
    ? (isTemplate
      ? `<div class="field-help">${esc(t('packages.dialog.warnPrefix'))} ${esc(TEMPLATE_SHELL_HINT)}</div>`
      : `<div class="error-text pkg-danger">${esc(t('packages.dialog.dangerConfirm'))}<ul class="pkg-danger-list">${dangerItems.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`)
    : '';
  const infoHtml = (preview.infoItems ?? []).length
    ? `<p class="field-help">${preview.infoItems.map((i) => esc(i)).join(' · ')}</p>`
    : '';
  const collisions = Array.isArray(preview.collisions) ? preview.collisions : [];
  const collisionsHtml = collisions.length ? `
    <div class="diff-block pkg-conflicts">
      <h4>${esc(t('packages.dialog.collisionsHeading'))} <span class="chip update">${collisions.length}</span></h4>
      <p class="field-help">${esc(t('packages.dialog.collisionsHelp'))}</p>
      <ul class="diff-list">${collisions.map((key) => {
        const { kind, name } = splitKey(key);
        return `<li class="diff-item"><div class="diff-item-head"><span class="kind">${esc(KIND_LABELS[kind] ?? kind)}</span> <strong>${esc(name)}</strong></div>
          <select data-decision="${esc(key)}" aria-label="${esc(t('packages.dialog.decisionAria', { name }))}">
            <option value="keep" selected>${esc(t('packages.dialog.keepLocalVersion'))}</option>
            <option value="take">${esc(t('packages.dialog.takePackageVersion'))}</option>
          </select></li>`;
      }).join('')}</ul>
    </div>` : '';
  const params = isTemplate ? templateParamList(m.params ?? []) : (m.params ?? []);
  const templateHint = isTemplate
    ? `<p class="field-help">${TEMPLATE_DIALOG_HINT}</p>`
    : '';
  const html = `
    <div class="pkg-dialog-meta"><span class="pkg-version">v${esc(m.version ?? '')}</span>${kindChip(m.kind ?? tile?.kind)}<span class="pkg-state">${esc(blocked ? tileStatusText(tile) : t('packages.state.available'))}</span></div>
    <p>${esc(m.description ?? m.summary ?? '')}</p>
    ${templateHint}
    ${metaHtml(m)}
    ${m.requires ? `<p class="field-help"><strong>${esc(t('packages.dialog.requires'))}</strong> ${esc(m.requires)}</p>` : ''}
    <p class="field-help">${esc(t('packages.dialog.security', { text: securityText }))}</p>
    ${blocked ? `<div class="error-text pkg-danger">${esc(tileStatusText(tile))}</div>` : ''}
    ${dangerHtml}${infoHtml}
    ${collisionsHtml}
    ${readmeLinkHtml(id)}
    ${packageGuideHtml(m.kind ?? tile?.kind, m.guide)}
    ${isTemplate ? rulesLinesHtml(manifestRulesOf(m), t('packages.rules.templateHeading')) : ''}
    <h4>${esc(t('packages.dialog.contains'))}</h4>
    ${itemsListHtml(preview.items ?? [])}
    ${docsHtml(m)}
    <div class="pkg-dialog-section">
      <h4>${esc(t('packages.dialog.parameters'))}</h4>
      ${params.length ? `<div class="form-grid">${paramForm(m, {})}</div>` : `<p class="field-help">${esc(t('packages.dialog.noParams'))}</p>`}
    </div>
    ${required ? `<label class="pkg-check"><input id="pkg-install-ack" type="checkbox"> ${esc(t('packages.dialog.installAck'))}</label>` : ''}
    <div class="pkg-dialog-actions">
      <button id="pkg-install-go" class="btn primary" type="button" ${blocked ? 'disabled' : ''}>${esc(t('packages.dialog.install'))}</button>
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
  showDialog(offlineManifest?.name ?? tile?.name ?? id, `<div class="field-help">${esc(t('packages.dialog.loadingDetails'))}</div>`);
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
  syncPackageTexts();
  if (!manifestPreview) {
    container.innerHTML = `<h4>${esc(mode === 'update' ? t('packages.diff.updateHeading') : t('packages.diff.reinstall'))}</h4><div class="error-text">${esc(t('packages.diff.noDangerNotes'))}</div>`;
    return;
  }
  const m = manifestPreview.manifest ?? {};
  const target = m.version ?? tile.updateTo ?? tile.version;
  container.innerHTML = `<h4>${esc(mode === 'update' ? t('packages.diff.updateTo', { target }) : t('packages.diff.reinstall'))}</h4><div class="field-help">${esc(t('packages.diff.loadingPreview'))}</div>`;
  let diff;
  try {
    diff = await api(`/packages/${encodeURIComponent(id)}/diff`, { method: 'POST', body: {} });
  } catch (e) {
    container.innerHTML = `<h4>${esc(mode === 'update' ? t('packages.diff.updateHeading') : t('packages.diff.reinstall'))}</h4><div class="error-text">${esc(e.message)}</div>`;
    return;
  }
  if (pkgState.dialog?.id !== id || !pkgState.dialog?.installed) return;
  const preview = updatePreview(diff);
  const kindRaw = tile.kind ?? m.kind;
  const isTemplate = packageKindOf(kindRaw) === 'template';
  const currentDangers = Array.isArray(cfg?.dangerousItems) ? cfg.dangerousItems : [];
  const nextDangers = Array.isArray(manifestPreview.dangerousItems) ? manifestPreview.dangerousItems : [];
  const newDangers = newDangerItems(currentDangers, nextDangers);
  const required = dangerAckRequired(manifestPreview, kindRaw);
  const conflictHtml = preview.conflicts.length ? `
    <div class="diff-block pkg-conflicts">
      <h4>${esc(t('packages.dialog.localChangesHeading'))} <span class="chip update">${preview.conflicts.length}</span></h4>
      <p class="field-help">${esc(t('packages.dialog.localChangesHelp'))}</p>
      <ul class="diff-list">${preview.conflicts.map((c) => `<li class="diff-item"><div class="diff-item-head"><span class="kind">${esc(KIND_LABELS[c.kind] ?? c.kind)}</span> <strong>${esc(c.name)}</strong></div>
        <select data-decision="${esc(c.key)}" aria-label="${esc(t('packages.dialog.decisionAria', { name: c.name }))}">
          <option value="keep" selected>${esc(t('packages.dialog.keepLocalChange'))}</option>
          <option value="take">${esc(t('packages.dialog.takePackageVersion'))}</option>
        </select></li>`).join('')}</ul>
    </div>` : '';
  const dangerHtml = isTemplate
    ? (manifestPreview.dangerous ? `<p class="field-help">${esc(t('packages.dialog.warnPrefix'))} ${esc(TEMPLATE_SHELL_HINT)}</p>` : '')
    : (required || newDangers.length) ? `
    <div class="error-text pkg-danger">⚠️ ${newDangers.length
    ? tp('packages.diff.newDanger', newDangers.length)
    : esc(t('packages.diff.runsCommands'))}:
      <ul class="pkg-danger-list">${nextDangers.map((i) => `<li class="${newDangers.includes(String(i)) ? 'pkg-danger-new' : ''}">${esc(i)}</li>`).join('')}</ul>
    </div>` : '';
  const linesHtml = preview.lines.length
    ? `<ul class="pkg-preview-lines">${preview.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
    : `<div class="field-help">${esc(emptyDiffMessage({ mode, installedVersion: tile.version, targetVersion: target }))}</div>`;
  const templateHint = isTemplate && mode === 'update'
    ? `<p class="field-help">${esc(t('packages.diff.templateUpdateHint'))}</p>`
    : '';
  const capabilityEffects = capabilityEffectsHtml(diff);
  const previewHeading = mode === 'update'
    ? (isTemplate
      ? t('packages.diff.templateUpdateTo', { target })
      : t('packages.diff.updatePreviewHeading', { target }))
    : t('packages.diff.reinstallPreviewHeading');
  container.innerHTML = `
    <h4>${esc(previewHeading)}</h4>
    <div class="diff-block">
      <h4>${esc(t('packages.diff.changes'))}${mode === 'update' ? `: v${esc(tile.version)} → v${esc(target)}` : ''} <span class="chip update">${preview.lines.length}</span></h4>
      ${templateHint}
      ${linesHtml}
      ${preview.summary ? `<p class="field-help">${esc(preview.summary)}</p>` : ''}
      ${diffFieldDetailsHtml(diff)}
      ${preview.restartHint ? `<div class="error-text pkg-danger">⚠️ ${esc(preview.restartHint)}</div>` : ''}
    </div>
    ${capabilityEffects ? `<div class="diff-block">${capabilityEffects}</div>` : ''}
    ${conflictHtml}
    ${dangerHtml}
    ${required ? `<label class="pkg-check"><input id="pkg-diff-ack" type="checkbox"> ${esc(t(mode === 'update' ? 'packages.diff.ackUpdate' : 'packages.diff.ackReinstall'))}</label>` : ''}
    <div class="pkg-dialog-actions">
      <button id="pkg-diff-go" class="btn primary" type="button">${esc(mode === 'update'
        ? (isTemplate
          ? t('packages.diff.updateTemplateGo', { target })
          : t('packages.diff.updateGo', { target }))
        : t('packages.diff.reinstall'))}</button>
    </div>
    <div id="pkg-diff-status" class="field-help"></div>`;
  const ack = container.querySelector('#pkg-diff-ack');
  const go = container.querySelector('#pkg-diff-go');
  const sync = () => {
    if (go) go.disabled = !dangerAckSatisfied(required, ack ? ack.checked : false);
  };
  ack?.addEventListener('change', sync);
  sync();
  const goLabel = go ? go.textContent : '';
  if (go) go.onclick = async () => {
    if (go.disabled) return;
    if (!dangerAckSatisfied(required, ack ? ack.checked : false)) return;
    const status = container.querySelector('#pkg-diff-status');
    go.disabled = true;
    go.textContent = mode === 'update' ? t('packages.diff.busyUpdate') : t('packages.diff.busyReinstall');
    if (status) {
      status.textContent = mode === 'update' ? t('packages.diff.runningUpdate') : t('packages.diff.runningReinstall');
    }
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
      go.textContent = goLabel;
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
  syncPackageTexts();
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
  const isTemplate = packageKindOf(tile.kind ?? row?.kind) === 'template';
  const rawParams = cfg?.params ?? m.params ?? [];
  const params = isTemplate ? templateParamList(rawParams) : rawParams;
  const hasParams = params.length > 0;
  const configHeading = isTemplate ? t('packages.config.templateHeading') : t('packages.config.heading');
  const configHelp = isTemplate ? t('packages.config.templateHelp') : '';
  const manifestSuffix = cfg?.manifestSource === 'registry' ? t('packages.config.manifestFromRegistry') : '';
  const configHtml = cfg ? `
    <div class="pkg-dialog-section">
      <h4>${esc(configHeading)}</h4>
      ${configHelp ? `<p class="field-help">${esc(configHelp)}</p>` : ''}
      <p class="field-help">${esc(t('packages.config.sourceLine', { id, source: cfg.source ?? row?.source ?? tile.source ?? '' }))}${esc(manifestSuffix)}</p>
      ${hasParams ? `<div class="form-grid">${paramForm({ params }, cfg.values ?? {})}</div>` : `<p class="field-help">${esc(isTemplate ? t('packages.config.templateNoValues') : t('packages.dialog.noParams'))}</p>`}
      <div id="pkg-config-ack-box" class="hidden">
        ${configDangerHtml(cfg)}
        <div class="error-text pkg-danger">${esc(t('packages.config.dangerDetected'))}</div>
        <label class="pkg-check"><input id="pkg-config-ack" type="checkbox"> ${esc(CONFIG_DANGER_ACK_LABEL)}</label>
      </div>
      <div class="pkg-dialog-actions">${hasParams ? `<button id="pkg-config-save" class="btn primary" type="button">${esc(isTemplate ? t('packages.config.saveTemplate') : t('packages.config.save'))}</button>` : ''}</div>
      <div id="pkg-config-status" class="field-help"></div>
    </div>` : `
    <div class="pkg-dialog-section">
      <h4>${esc(t('packages.config.heading'))}</h4>
      <div class="error-text">${esc(cfgError ?? t('packages.config.loadError'))}</div>
    </div>`;
  const testHtml = hasServer
    ? `<button id="pkg-dialog-test" class="btn" type="button" title="${esc(t('packages.dialog.testTitle'))}">${esc(t('packages.dialog.test'))}</button>`
    : '';
  const testHintHtml = hasServer || isTemplate
    ? ''
    : `<p class="field-help">${esc(t('packages.dialog.noServerHint'))}</p>`;
  const canReinstall = !tile.updateAvailable && tile.state !== 'blocked';
  const reinstallLabel = tile.languageMismatch && typeof tile.registryLanguage === 'string'
    ? t('packages.dialog.reinstallLanguage', { language: tile.registryLanguage.toUpperCase() })
    : t('packages.diff.reinstall');
  const reinstallHtml = canReinstall
    ? `<button id="pkg-dialog-reinstall" class="btn" type="button">${esc(reinstallLabel)}</button>`
    : '';
  const languageMismatchHtml = tile.languageMismatch
    && typeof tile.installedLanguage === 'string'
    && typeof tile.registryLanguage === 'string'
    ? `<p class="field-help pkg-language-mismatch-line">${esc(t('packages.dialog.languageMismatchLine', {
      installed: tile.installedLanguage.toUpperCase(),
      registry: tile.registryLanguage.toUpperCase(),
    }))}</p>`
    : '';
  const createCapHtml = isTemplate
    ? `<button id="pkg-dialog-create-cap" class="btn primary" type="button">${esc(t('packages.dialog.createCapability'))}</button>`
    : '';
  const templateHint = isTemplate
    ? `<p class="field-help">${TEMPLATE_DIALOG_HINT}</p>`
    : '';
  const rulesHtml = isTemplate ? rulesLinesHtml(manifestRulesOf(cfg), t('packages.rules.templateHeading')) : '';
  const updateSection = tile.state === 'update'
    ? `<div id="pkg-update-section" class="pkg-dialog-section"><h4>${esc(isTemplate ? t('packages.dialog.updateTemplate') : t('packages.diff.updateHeading'))}</h4><div class="field-help">${esc(t('packages.dialog.loadingUpdatePreview'))}</div></div>`
    : '';
  const html = `
    <div class="pkg-dialog-meta"><span class="pkg-version">v${esc(tile.version)}</span>${kindChip(tile.kind)}<span class="pkg-state${stateClass}">${esc(tileStatusText(tile))}</span>${badge}</div>
    <p>${esc(description)}</p>
    ${templateHint}
    ${tile.summary && description !== tile.summary ? `<p class="field-help">${esc(tile.summary)}</p>` : ''}
    ${metaHtml(m)}
    ${languageMismatchHtml}
    ${m.requires ? `<p class="field-help"><strong>${esc(t('packages.dialog.requires'))}</strong> ${esc(m.requires)}</p>` : ''}
    <p class="field-help">${esc(t('packages.config.sourceLine', { id, source: row?.source ?? tile.source ?? '' }))}${row?.installed_at ? esc(t('packages.dialog.installedAt', { date: row.installed_at })) : ''}</p>
    ${tile.registryName && tile.registryName !== tile.name ? `<p class="field-help">${esc(t('packages.dialog.registry', { name: tile.registryName }))}</p>` : ''}
    ${blockedHtml}
    ${readmeLinkHtml(id)}
    ${packageGuideHtml(tile.kind ?? row?.kind, cfg?.guide ?? m.guide)}
    ${rulesHtml}
    <div class="pkg-dialog-actions">${createCapHtml}${testHtml}${reinstallHtml}<button id="pkg-dialog-expert" class="btn" type="button">${esc(t('packages.dialog.expert'))}</button><button id="pkg-dialog-toggle" class="btn" type="button">${esc(enabled ? t('packages.dialog.disable') : t('packages.dialog.enable'))}</button><button id="pkg-dialog-remove" class="btn danger" type="button">${esc(t('packages.dialog.remove'))}</button></div>
    ${testHintHtml}
    <div id="pkg-toggle-section" class="hidden"></div>
    <div id="pkg-remove-section" class="hidden"></div>
    <h4>${esc(t('packages.dialog.contains'))}</h4>
    ${itemsListHtml(items)}
    ${docsHtml(m)}
    ${configHtml}
    ${updateSection}
    ${canReinstall ? '<div id="pkg-reinstall-section" class="pkg-dialog-section hidden"></div>' : ''}`;
  showDialog(tile.name, html);

  const createCapBtn = body.querySelector('#pkg-dialog-create-cap');
  if (createCapBtn) createCapBtn.onclick = () => {
    closeDialog();
    openCapabilityCreate(id);
  };

  const testBtn = body.querySelector('#pkg-dialog-test');
  if (testBtn) testBtn.onclick = () => testPackageHandler(id);

  const expertBtn = body.querySelector('#pkg-dialog-expert');
  if (expertBtn) expertBtn.onclick = () => openExpert(id, { items });

  const toggleBtn = body.querySelector('#pkg-dialog-toggle');
  if (toggleBtn) toggleBtn.onclick = async () => {
    const section = body.querySelector('#pkg-toggle-section');
    if (!enabled) {
      if (!confirm(t('packages.toggle.reactivateConfirm', { id }))) return;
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
    section.innerHTML = `<div class="field-help">${esc(t('packages.toggle.loadingDeps'))}</div>`;
    let info;
    try {
      info = await api(`/packages/${encodeURIComponent(id)}/dependents`);
    } catch (e) {
      section.innerHTML = `<div class="error-text">${esc(t('packages.toggle.depsLoadError', { message: e.message }))}</div>`;
      return;
    }
    section.innerHTML = `
      <div class="pkg-dialog-section pkg-toggle-warning">
        <h4>${esc(isTemplate ? t('packages.toggle.disableTemplate') : t('packages.toggle.disablePackage'))}</h4>
        <p class="field-help">${esc(isTemplate
          ? t('packages.toggle.disableHelpTemplate')
          : t('packages.toggle.disableHelpPackage'))}</p>
        ${capabilityEffectsHtml(info)}
        ${dependentsHtml(info)}
        <label class="pkg-check"><input id="pkg-toggle-ack" type="checkbox"> ${esc(t('packages.toggle.ack'))}</label>
        <div class="pkg-dialog-actions"><button id="pkg-toggle-go" class="btn danger" type="button" disabled>${esc(t('packages.toggle.confirm'))}</button></div>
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
        alert(t('packages.toggle.disabledAlert', { id }));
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
    const section = body.querySelector('#pkg-remove-section');
    if (!section) return;
    section.classList.remove('hidden');
    section.innerHTML = `<div class="field-help">${esc(t('packages.remove.loadingEffects'))}</div>`;
    let info;
    try {
      info = await api(`/packages/${encodeURIComponent(id)}/dependents`);
    } catch (e) {
      info = null;
      section.innerHTML = `<div class="error-text">${esc(t('packages.remove.effectsLoadError', { message: e.message }))}</div>`;
      return;
    }
    section.innerHTML = `
      <div class="pkg-dialog-section pkg-toggle-warning">
        <h4>${esc(isTemplate ? t('packages.remove.templateHeading') : t('packages.remove.packageHeading'))}</h4>
        <p class="field-help">${esc(t('packages.remove.help') + (isTemplate ? t('packages.remove.helpTemplateSuffix') : ''))}</p>
        ${capabilityEffectsHtml(info)}
        ${dependentsHtml(info)}
        <label class="pkg-check"><input id="pkg-remove-ack" type="checkbox"> ${esc(t(isTemplate ? 'packages.remove.ackTemplate' : 'packages.remove.ackPackage'))}</label>
        <div class="pkg-dialog-actions"><button id="pkg-remove-go" class="btn danger" type="button" disabled>${esc(t('packages.remove.confirm'))}</button></div>
        <div id="pkg-remove-status" class="field-help"></div>
      </div>`;
    const ack = section.querySelector('#pkg-remove-ack');
    const go = section.querySelector('#pkg-remove-go');
    const sync = () => { if (go) go.disabled = !(ack && ack.checked === true); };
    ack?.addEventListener('change', sync);
    sync();
    if (go) go.onclick = async () => {
      if (!(ack && ack.checked === true)) return;
      const status = section.querySelector('#pkg-remove-status');
      go.disabled = true;
      try {
        const r = await api(`/packages/${encodeURIComponent(id)}/uninstall`, { method: 'POST' });
        const parts = [];
        if (r.report?.removed?.length) {
          parts.push(t('packages.remove.removed', { items: r.report.removed.join(', ') }));
        }
        if (r.report?.kept?.length) {
          parts.push(t('packages.remove.kept', { items: r.report.kept.join(', ') }));
        }
        alert(parts.join('\n') || t('packages.remove.done'));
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

  const cfgSave = body.querySelector('#pkg-config-save');
  if (cfgSave) {
    const ackBox = body.querySelector('#pkg-config-ack');
    const ackBoxWrap = body.querySelector('#pkg-config-ack-box');
    const status = body.querySelector('#pkg-config-status');
    let ackRequired = false;
    const applyAckState = () => {
      const state = configSaveControl(ackRequired, ackBox ? ackBox.checked === true : false);
      if (ackBoxWrap) ackBoxWrap.classList.toggle('hidden', !state.showAck);
      cfgSave.disabled = state.saveDisabled;
    };
    ackBox?.addEventListener('change', () => { if (ackRequired) applyAckState(); });
    cfgSave.onclick = async () => {
      const ack = ackBox ? ackBox.checked === true : false;
      cfgSave.disabled = true;
      try {
        const payload = { params: collectParams(body), ...(ack ? { dangerousAck: true } : {}) };
        const r = await api(`/packages/${encodeURIComponent(id)}/config`, { method: 'PATCH', body: payload });
        const rep = r.report ?? {};
        let msg = t('packages.config.saved');
        if (rep.restartRequired) msg += `\n\n⚠️ ${restartHint(rep.restartRequired, rep.npmServers)}`;
        alert(msg);
        closeDialog();
        await refreshAfterChange();
      } catch (e) {
        if (isDangerAckRejection(e)) {
          ackRequired = true;
          applyAckState();
          if (status) status.textContent = t('packages.config.dangerConfirm');
          return;
        }
        cfgSave.disabled = false;
        if (status) status.textContent = e.message;
        else alert(e.message);
      }
    };
  }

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
  showDialog(tile.name, `<div class="field-help">${esc(t('packages.dialog.loadingDetails'))}</div>`);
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
if (refreshBtn) refreshBtn.onclick = () => checkRegistry();
const searchInput = $('pkg-search');
if (searchInput) searchInput.oninput = () => { pkgState.query = searchInput.value ?? ''; renderPackages(); };
const updateFilter = $('pkg-only-updates');
if (updateFilter) updateFilter.onclick = () => { pkgState.onlyUpdates = !pkgState.onlyUpdates; renderPackages(); };
for (const btn of document.querySelectorAll?.('[data-pkg-kind]') ?? []) {
  btn.onclick = () => {
    pkgState.kind = btn.dataset.pkgKind ?? '';
    renderPackages();
  };
}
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
  if (!res.ok) { alert(t('packages.backup.failed', { status: res.status })); return; }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `smartpilot-config-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  URL.revokeObjectURL(url);
};
const backupRestore = $('backup-restore');
if (backupRestore) backupRestore.onclick = async () => {
  const file = $('backup-file').files?.[0];
  if (!file) { alert(t('packages.backup.chooseFile')); return; }
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { alert(t('packages.backup.invalidJson')); return; }
  if (!confirm(t('packages.backup.confirmReplace'))) return;
  try {
    await api('/backup/restore', { method: 'POST', body: { backup, confirm: true } });
    alert(t('packages.backup.restored'));
    loadMaintenance();
  } catch (e) { alert(e.message); }
};
