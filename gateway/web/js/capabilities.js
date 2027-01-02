// Faehigkeiten-Seite (Anwender-Sicht): anlegen aus einer installierten Vorlage,
// bearbeiten, deaktivieren/aktivieren, "erledigt" bestaetigen und entfernen.
import { $, api, esc } from './lib.js';
import { hasKey, t } from './i18n.js';
import {
  ASSIST_WISH_MAX_LENGTH,
  DEFAULT_RULES,
  FOLLOWUP_HELP,
  FOLLOWUP_KEYWORDS_HELP,
  FOLLOWUP_OPTIONS,
  MODE_DESCRIPTIONS,
  MODES_HELP,
  assistApplyValues,
  assistBlocked,
  assistFields,
  assistManualParams,
  assistCardNotesHtml,
  assistOverwrittenFields,
  assistOverwrittenFunctions,
  assistSectionHtml,
  assistSuggestionHtml,
  assistSuggestedFunctions,
  assistSuggestFunctions,
  assistSupported,
  buildAssistRequest,
  capabilityTitlePlaceholder,
  buildCapabilityCreateBody,
  buildCapabilityPatchBody,
  capabilityAckSignature,
  capabilityPreviewModel,
  capabilityQuestionsHtml,
  clampRulesToTemplate,
  commandRiskHtml,
  configHasRuleActions,
  confirmSimilarSatisfied,
  deriveCapabilityTiles,
  emptyFormState,
  exampleFormState,
  filterCapabilities,
  guideHtml,
  hasLosableValues,
  isDangerAckRejection,
  paramForm,
  parseFollowUpKeywords,
  previewCreateLines,
  previewRunErrorText,
  previewRunResultHtml,
  ruleControls,
  ruleSummary,
  rulesSelectionError,
  similarHints,
  singleLineValue,
  templateHeadHtml,
  workModeState,
} from './packages-view.js';
import { closeDialog as closeNativeDialog, openDialog as openNativeDialog } from './dialog.js';
import { openExpert } from './expert.js';

const CAP_DIALOG = { dialog: 'cap-dialog', title: 'cap-dialog-title', body: 'cap-dialog-body' };

// Zentrale Assist-Feldbeschriftung: bekannte Schluessel kommen aus dem
// Woerterbuch, unbekannte fallen auf das Serverlabel (bzw. den Schluessel)
// zurueck. Wird auch von packages-view.js genutzt.
export function assistFieldLabel(key, serverLabel = '') {
  const rawKey = typeof key === 'string' ? key.trim() : '';
  const i18nKey = rawKey ? `assist.field.${rawKey}` : '';
  if (i18nKey && hasKey(i18nKey)) return t(i18nKey);
  const fallback = typeof serverLabel === 'string' ? serverLabel.trim() : '';
  return fallback || rawKey;
}

let capState = {
  capabilities: [],
  templates: [],
  error: null,
  query: '',
  dialog: null,
};

function showCapDialog(titleText, bodyHtml) {
  openNativeDialog(CAP_DIALOG, titleText, bodyHtml);
}

function closeCapDialog() {
  capState.dialog = null;
  closeNativeDialog(CAP_DIALOG);
}

// ---- Laden und Kacheln ----

export async function loadCapabilities(force = false) {
  try {
    const data = await api('/capabilities');
    capState.capabilities = Array.isArray(data.capabilities) ? data.capabilities : [];
    const pk = await api(`/packages?kind=template${force ? '&force=1' : ''}`);
    capState.templates = Array.isArray(pk.installed) ? pk.installed.filter((p) => p.kind === 'template') : [];
    capState.error = null;
  } catch (e) {
    capState.error = e.message;
  }
  renderCapabilities();
}

function capabilityTileHtml(tile) {
  const attention = tile.attention
    ? `<span class="chip attention">${esc(tile.attentionLabel)}</span>`
    : '';
  const deviation = tile.deviation
    ? `<span class="chip update">${esc(tile.deviation)}</span>`
    : '';
  const hintLines = tile.hints.length
    ? tile.hints.map((h) => `<span class="cap-tile-hint">${esc(h)}</span>`).join('')
    : '';
  const stateClass = tile.enabled ? '' : ' pkg-tile-disabled';
  const tileBtn = `<button type="button" class="pkg-tile${stateClass}" data-cap-open="${esc(tile.id)}" aria-label="${esc(`${tile.title} — ${tile.statusText}`)}">
    <span class="pkg-logo pkg-logo-fallback" aria-hidden="true">${esc(tile.initial)}</span>
    <span class="pkg-tile-body">
      <span class="pkg-tile-head"><strong class="pkg-tile-name">${esc(tile.title)}</strong>${attention}${deviation}</span>
      <span class="pkg-tile-summary">${esc(t('capabilities.tile.template', { title: tile.templateTitle }))}</span>
      <span class="pkg-tile-meta"><span class="pkg-state${tile.enabled ? '' : ' pkg-state-disabled'}">${esc(tile.statusText)}</span></span>
      ${tile.followUpLabel ? `<span class="cap-tile-hint">${esc(t('capabilities.tile.followUp', { label: tile.followUpLabel }))}</span>` : ''}
      ${hintLines}
    </span>
  </button>`;
  return `<div class="pkg-tile-cell">${tileBtn}</div>`;
}

function renderCapabilities() {
  const grid = $('cap-grid');
  const status = $('cap-status');
  if (!grid) return;
  if (status) status.textContent = capState.error ? t('capabilities.loadError', { message: capState.error }) : '';
  const tiles = deriveCapabilityTiles({ capabilities: capState.capabilities });
  const shown = filterCapabilities(tiles, { query: capState.query });
  if (!tiles.length) {
    const base = t('capabilities.empty');
    const extra = capState.templates.length === 0
      ? t('capabilities.emptyNoTemplate')
      : '';
    grid.innerHTML = `<div class="pkg-empty">${esc(base + extra)}</div>`;
    return;
  }
  if (!shown.length) {
    grid.innerHTML = `<div class="pkg-empty">${esc(t('capabilities.searchEmpty'))}</div>`;
    return;
  }
  grid.innerHTML = shown.map(capabilityTileHtml).join('');
  for (const btn of grid.querySelectorAll('[data-cap-open]')) {
    btn.addEventListener('click', () => openCapabilityDialog(btn.dataset.capOpen));
  }
}

function toPackagesTab() {
  closeCapDialog();
  const link = typeof document !== 'undefined' ? document.querySelector?.('.sidebar nav a[data-tab="maintenance"]') : null;
  if (link && typeof link.click === 'function') link.click();
}

// ---- Regeln-Formular ----

// Ausgeblendete Regeln bleiben als verstecktes input[data-rule] erhalten,
// damit gespeicherte/template-Werte nicht verloren gehen.
const HIDDEN_RULE_KEYS = new Set(['ssml', 'index', 'internet', 'shell']);

function switchControlHtml(control) {
  const checkedAttr = control.checked ? ' checked' : '';
  if (HIDDEN_RULE_KEYS.has(control.key)) {
    return `<input type="checkbox" data-rule="${esc(control.key)}" class="hidden"${checkedAttr}>`;
  }
  const lockedAttr = control.locked ? ' disabled' : '';
  const lock = control.lockReason ? t('capabilities.rules.locked', { reason: control.lockReason }) : '';
  return `<div class="cap-rule">
    <label class="pkg-check"><input type="checkbox" data-rule="${esc(control.key)}"${checkedAttr}${lockedAttr}> ${esc(control.label)}</label>
    <span class="field-help">${esc(`${control.help}${lock}`)}</span>
  </div>`;
}

function modeControlHtml(slot) {
  const lockedAttr = slot.locked ? ' disabled' : '';
  const checkedAttr = slot.checked ? ' checked' : '';
  const lock = slot.lockReason
    ? ` <span class="field-help cap-mode-lock">(${esc(slot.lockReason)})</span>`
    : '';
  return `<label class="cap-work-mode-option"><input type="radio" name="cap-work-mode" value="${esc(slot.mode)}" data-rule-mode-radio="${esc(slot.mode)}"${checkedAttr}${lockedAttr}> ${esc(slot.label)}${lock}</label>`;
}

function workModeInnerHtml(state) {
  const slots = state.slots.map(modeControlHtml).join('');
  const checkedSlot = state.slots.find((slot) => slot.checked) ?? null;
  const desc = checkedSlot ? checkedSlot.description : '';
  const fixed = state.statusLine
    ? `<p id="cap-work-mode-fixed" class="field-help cap-mode-fixed">${esc(state.statusLine)}</p>`
    : '';
  const hint = state.hint
    ? `<p id="cap-work-mode-legacy" class="field-help cap-mode-legacy">${esc(state.hint)}</p>`
    : '';
  const shellWarning = state.shellAllowed
    ? `<div id="cap-work-shell-llm-warning" class="error-text pkg-danger${state.shellWarning ? '' : ' hidden'}">${esc(t('capabilities.rules.shellLlmWarning'))}</div>`
    : '';
  return `
    <div class="field-head">
      <h4>${esc(t('capabilities.rules.modeHeading'))}</h4>
      <button type="button" class="help" data-help="${esc(MODES_HELP)}" aria-label="${esc(t('capabilities.rules.modeHelpAria'))}">?</button>
    </div>
    <fieldset class="cap-work-modes" role="radiogroup" aria-label="${esc(t('capabilities.rules.modeHeading'))}">${slots}</fieldset>
    <p id="cap-work-mode-desc" class="field-help cap-work-mode-desc">${esc(desc)}</p>
    ${fixed}
    ${hint}
    <p class="field-help cap-work-mode-scope">${esc(t('packages.rules.modeScopeNote'))}</p>
    ${shellWarning}`;
}

function modeStateFor(templateRules, currentRules, opts = {}) {
  return workModeState({
    templateRules,
    currentRules,
    ruleDefaults: opts.ruleDefaults,
    hasRuleActions: opts.hasRuleActions,
    templateId: opts.templateId,
    manifest: opts.manifest,
    legacy: opts.legacy === true,
    editing: opts.editing === true,
  });
}

function renderWorkMode(body, templateRules, currentRules, opts = {}) {
  const container = body.querySelector('#cap-work-mode');
  if (!container) return null;
  const state = modeStateFor(templateRules, currentRules, opts);
  container.dataset.effectiveMode = state.selectedMode ?? '';
  container.innerHTML = workModeInnerHtml(state);
  return state;
}

function workModeBlockHtml(templateRules, currentRules, opts = {}) {
  const state = modeStateFor(templateRules, currentRules, opts);
  return `<div id="cap-work-mode" class="cap-work-mode" data-effective-mode="${esc(state.selectedMode ?? '')}">${workModeInnerHtml(state)}</div>`;
}

function rulesFormHtml(templateRules, currentRules, opts = {}) {
  const controls = ruleControls(templateRules, currentRules, opts.ruleDefaults);
  const shellAllowed = controls.switches.some((s) => s.key === 'shell' && !s.locked);
  const shellOn = controls.switches.some((s) => s.key === 'shell' && s.checked);
  const shellWarn = shellAllowed
    ? `<div id="cap-shell-warning" class="error-text pkg-danger${shellOn ? '' : ' hidden'}">
        ${esc(t('capabilities.rules.shellWarning'))}
        <label class="pkg-check"><input id="cap-shell-ack" type="checkbox"> ${esc(t('capabilities.rules.shellAck'))}</label>
      </div>`
    : '';
  const followUpOptions = FOLLOWUP_OPTIONS.map(
    (opt) =>
      `<option value="${esc(opt.value)}"${controls.followUp.value === opt.value ? ' selected' : ''}>${esc(opt.label)}</option>`
  ).join('');
  return `
    <div class="cap-rules">
      ${controls.switches.map(switchControlHtml).join('')}
    </div>
    ${shellWarn}
    <h4>${esc(t('capabilities.rules.followUpHeading'))}</h4>
    <div class="field">
      <div class="field-head">
        <label for="cap-followup">${esc(t('capabilities.rules.followUpHeading'))}</label>
        <button type="button" class="help" data-help="${esc(FOLLOWUP_HELP)}" aria-label="${esc(t('capabilities.rules.followUpHelpAria'))}">?</button>
      </div>
      <select id="cap-followup" data-rule-followup>${followUpOptions}</select>
      <div class="field-help">${esc(t('capabilities.rules.followUpHelp'))}</div>
    </div>
    <div class="field">
      <div class="field-head">
        <label for="cap-followup-keywords">${esc(t('capabilities.rules.followUpKeywords'))}</label>
        <button type="button" class="help" data-help="${esc(FOLLOWUP_KEYWORDS_HELP)}" aria-label="${esc(t('capabilities.rules.followUpKeywordsAria'))}">?</button>
      </div>
      <input id="cap-followup-keywords" data-rule-followup-keywords type="text" value="${esc(controls.current.followUpKeywords.join(', '))}" placeholder="${esc(t('capabilities.rules.followUpKeywordsPlaceholder'))}">
      <div class="field-help">${esc(t('capabilities.rules.followUpKeywordsHelp'))}</div>
    </div>`;
}

function isSingleLineField(target) {
  return target?.dataset?.singleLine !== undefined;
}

function normalizeSingleLineField(target) {
  if (!isSingleLineField(target) || typeof target.value !== 'string') return;
  const next = singleLineValue(target.value);
  if (next !== target.value) target.value = next;
}

function bindSingleLineGuard(root) {
  root.addEventListener('keydown', (e) => {
    if (e?.key === 'Enter' && isSingleLineField(e.target)) e.preventDefault?.();
  });
}

function collectParams(root) {
  const params = {};
  for (const input of root.querySelectorAll('[data-param]')) {
    const value = String(input.value ?? '');
    params[input.dataset.param] = isSingleLineField(input) ? singleLineValue(value) : value;
  }
  return params;
}

function collectAllowPrivate(root) {
  const keys = [];
  for (const cb of root.querySelectorAll('[data-lan-param]')) {
    if (cb.checked !== true) continue;
    keys.push(cb.dataset.lanParam);
  }
  return keys;
}

function collectFunctions(root) {
  return [...root.querySelectorAll('[data-fn-check]')]
    .filter((cb) => cb.checked === true)
    .map((cb) => cb.dataset.fnCheck);
}

function modeRadioValue(radio) {
  return String(radio?.value || radio?.dataset?.ruleModeRadio || '').trim();
}

function checkedModeRadio(root) {
  return [...root.querySelectorAll('[data-rule-mode-radio]')].find((input) => input.checked === true) ?? null;
}

function selectedWorkMode(root) {
  const radio = checkedModeRadio(root);
  if (radio) return modeRadioValue(radio);
  const container = root.querySelector('#cap-work-mode');
  return String(container?.dataset?.effectiveMode ?? '').trim();
}

function setRadioSelection(root, mode) {
  for (const radio of root.querySelectorAll('[data-rule-mode-radio]')) {
    radio.checked = modeRadioValue(radio) === mode;
  }
}

function paramFieldHidden(input) {
  if (input.hidden === true) return true;
  const field = typeof input.closest === 'function' ? input.closest('.field') : null;
  return Boolean(field && (field.hidden === true || field.classList?.contains('hidden')));
}

function setParamFieldHidden(input, hidden) {
  const field = typeof input.closest === 'function' ? input.closest('.field') : null;
  if (field) {
    field.classList?.toggle('hidden', hidden);
    if ('hidden' in field) field.hidden = hidden;
  }
  input.hidden = hidden;
}

function revealModeField(input) {
  const field = typeof input.closest === 'function' ? input.closest('.field') : null;
  const target = field && field.hidden !== true ? field : input;
  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  if (typeof input.focus === 'function') input.focus({ preventScroll: true });
}

function visibleParamInput(root, key) {
  const input = root.querySelector(`[data-param="${key}"]`);
  if (!input || input.hidden === true || input.disabled === true) return null;
  const field = typeof input.closest === 'function' ? input.closest('.field') : null;
  if (field && (field.hidden === true || field.classList?.contains('hidden'))) return null;
  return input;
}

// Sprungziel: erstes sichtbares manuelles Pflichtfeld, sonst erstes sichtbares
// manuelles Feld.
function revealManualParam(root, manualParams = []) {
  const list = Array.isArray(manualParams) ? manualParams : [];
  const keysOf = (filter) => list
    .filter(filter)
    .map((p) => String(p?.key ?? '').trim())
    .filter(Boolean);
  const target = keysOf((p) => p?.required === true)
    .map((key) => visibleParamInput(root, key))
    .find(Boolean)
    ?? keysOf(() => true)
      .map((key) => visibleParamInput(root, key))
      .find(Boolean)
    ?? null;
  if (!target) return false;
  revealModeField(target);
  return true;
}

function errorMessagesFrom(error) {
  const data = error?.data && typeof error.data === 'object' ? error.data : null;
  const messages = [];
  const push = (value) => {
    if (typeof value === 'string' && value.trim()) messages.push(value.trim());
  };
  if (Array.isArray(data?.errors)) data.errors.forEach(push);
  if (Array.isArray(data?.validationErrors)) data.validationErrors.forEach(push);
  push(data?.error);
  push(error?.message);
  return messages;
}

function firstErrorTargetKey(data, messages, params) {
  const direct = typeof data?.param === 'string' ? data.param.trim() : '';
  if (direct) return direct;
  const list = Array.isArray(params) ? params : [];
  const titleError = t('capabilities.error.title');
  for (const message of Array.isArray(messages) ? messages : []) {
    const text = String(message ?? '');
    if (!text) continue;
    if (/\btitle\b/i.test(text) || text === titleError) return 'title';
    for (const p of list) {
      const key = String(p?.key ?? '').trim();
      if (!key) continue;
      const label = String(p?.label ?? '').trim();
      if (text.includes(`"${key}"`) || (label && text.includes(label))) return key;
    }
  }
  return '';
}

function focusErrorTarget(root, data, messages, params) {
  const key = firstErrorTargetKey(data, messages, params);
  if (!key) return false;
  if (key === 'title') {
    const title = root.querySelector('#cap-title');
    if (!title) return false;
    revealModeField(title);
    return true;
  }
  const input = root.querySelector(`[data-param="${key}"]`);
  if (!input) return false;
  revealModeField(input);
  return true;
}

function syncWorkModeUi(root) {
  const container = root.querySelector('#cap-work-mode');
  const mode = selectedWorkMode(root);
  if (container) container.dataset.effectiveMode = mode;
  const desc = root.querySelector('#cap-work-mode-desc');
  if (desc) {
    desc.textContent = mode && MODE_DESCRIPTIONS[mode] ? MODE_DESCRIPTIONS[mode] : '';
  }
  const warn = root.querySelector('#cap-work-shell-llm-warning');
  if (warn) {
    const shellOn = root.querySelector('[data-rule="shell"]')?.checked === true;
    const hidden = !(mode === 'llm' && shellOn);
    warn.hidden = hidden;
    if (typeof warn.classList?.toggle === 'function') warn.classList.toggle('hidden', hidden);
  }
}

function syncModeVisibility(root, opts = {}) {
  const revealMode = typeof opts?.revealMode === 'string' ? opts.revealMode : '';
  const mode = selectedWorkMode(root);
  const candidates = revealMode
    ? [...root.querySelectorAll('[data-param]')].filter(
        (input) => input.dataset?.showWhenMode === revealMode && paramFieldHidden(input)
      )
    : [];
  for (const input of root.querySelectorAll('[data-param]')) {
    const showWhen = input.dataset?.showWhenMode;
    if (!showWhen) continue;
    const hidden = showWhen !== mode;
    if (paramFieldHidden(input) !== hidden) setParamFieldHidden(input, hidden);
  }
  if (revealMode) {
    const visible = candidates.filter((input) => !paramFieldHidden(input));
    const required = visible.find((input) => input.dataset?.required === '1');
    const target = required ?? visible[0] ?? null;
    if (target) revealModeField(target);
  }
  syncWorkModeUi(root);
}

function formHasLosableValues(body, ctx = {}) {
  const previewEl = body.querySelector('#cap-preview');
  const dialog = capState.dialog;
  return hasLosableValues({
    params: ctx.params,
    currentParams: collectParams(body),
    title: String(body.querySelector('#cap-title')?.value ?? ''),
    functions: ctx.functions,
    currentFunctions: ctx.hasFunctionChoice ? collectFunctions(body) : [],
    templateRules: ctx.templateRules,
    ruleDefaults: ctx.ruleDefaults,
    currentRules: collectRulesSelection(body),
    exampleId: dialog?.exampleId ?? '',
    assistSuggestion: dialog?.assistSuggestion ?? null,
    previewVisible: Boolean(previewEl && previewEl.innerHTML !== ''),
  });
}

function collectRulesSelection(root, fallbackModes = []) {
  const raw = {};
  for (const input of root.querySelectorAll('[data-rule]')) raw[input.dataset.rule] = input.checked === true;
  const radio = checkedModeRadio(root);
  if (radio) {
    const mode = modeRadioValue(radio);
    raw.modes = mode ? [mode] : [];
  } else {
    raw.modes = (Array.isArray(fallbackModes) ? fallbackModes : []).filter(Boolean);
  }
  const followUp = root.querySelector('[data-rule-followup]');
  if (followUp) raw.followUp = followUp.value;
  const keywords = root.querySelector('[data-rule-followup-keywords]');
  if (keywords) raw.followUpKeywords = parseFollowUpKeywords(keywords.value);
  return raw;
}

function bindShellToggle(root) {
  const box = root.querySelector('[data-rule="shell"]');
  const warn = root.querySelector('#cap-shell-warning');
  if (!box || !warn) return;
  const sync = () => {
    warn.classList.toggle('hidden', !box.checked);
    syncWorkModeUi(root);
  };
  box.addEventListener('change', sync);
  sync();
}

function shellAckSatisfied(root, rules) {
  if (!rules.shell) return true;
  const ack = root.querySelector('#cap-shell-ack');
  if (!ack) return true;
  return ack.checked === true;
}

function parseRulesValue(raw, fallback) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

// Regeln des gespeicherten Manifests (Rahmen) aus der Konfigurationsansicht.
function manifestRulesOfConfig(cfg) {
  if (cfg?.manifestRules && typeof cfg.manifestRules === 'object') return cfg.manifestRules;
  if (cfg?.manifest && typeof cfg.manifest === 'object' && cfg.manifest.rules && typeof cfg.manifest.rules === 'object') {
    return cfg.manifest.rules;
  }
  return parseRulesValue(cfg?.rules, DEFAULT_RULES);
}

// ---- Neue Faehigkeit ----

export function openCapabilityCreate(templateId = null) {
  capState.dialog = { mode: 'create', templateId: templateId ?? null };
  if (templateId) {
    openCreateForTemplate(templateId);
    return;
  }
  renderTemplateChooser();
}

function renderTemplateChooser() {
  showCapDialog(
    t('capabilities.dialog.chooseTemplate'),
    `<div class="field-help">${esc(t('capabilities.loadingTemplates'))}</div>`,
  );
  const templates = capState.templates;
  if (!templates.length) {
    showCapDialog(
      t('capabilities.dialog.newCapability'),
      `<p class="field-help">${esc(t('capabilities.chooser.loadFirst'))}</p>
       <p class="field-help">${esc(t('capabilities.chooser.noneInstalled'))}</p>
       <div class="pkg-dialog-actions"><button id="cap-go-packages" class="btn primary" type="button">${esc(t('capabilities.chooser.toPackages'))}</button></div>`,
    );
    const go = $('cap-dialog-body')?.querySelector('#cap-go-packages');
    if (go) go.onclick = toPackagesTab;
    return;
  }
  const tiles = templates.map((tpl) => {
    const name = tpl.title ?? tpl.name ?? tpl.id;
    const initial = String(name).trim().charAt(0).toUpperCase() || '?';
    const summary = tpl.summary ?? '';
    return `<button type="button" class="pkg-tile" data-cap-template="${esc(tpl.id)}">
      <span class="pkg-logo pkg-logo-fallback" aria-hidden="true">${esc(initial)}</span>
      <span class="pkg-tile-body">
        <span class="pkg-tile-head"><strong class="pkg-tile-name">${esc(name)}</strong> <span class="pkg-version">v${esc(tpl.version ?? '')}</span><span class="chip kind-template">${esc(t('capabilities.kind.template'))}</span></span>
        ${summary ? `<span class="pkg-tile-summary">${esc(summary)}</span>` : ''}
      </span>
    </button>`;
  }).join('');
  showCapDialog(
    t('capabilities.dialog.chooseTemplate'),
    `<p class="field-help">${esc(t('capabilities.chooser.chooseHint'))}</p>
     <div class="pkg-grid">${tiles}</div>`,
  );
  const body = $('cap-dialog-body');
  if (!body) return;
  for (const btn of body.querySelectorAll('[data-cap-template]')) {
    btn.addEventListener('click', () => chooseCreateTemplate(btn.dataset.capTemplate));
  }
}

// Klick auf eine Vorlagenkachel: gewaehlte Vorlage im Dialogzustand merken,
// damit openCreateForTemplate die Antwort laden darf und der Guard spaetere,
// veraltete Antworten einer anderen Vorlage verwirft.
function chooseCreateTemplate(templateId) {
  if (capState.dialog?.mode !== 'create' || !templateId) return undefined;
  capState.dialog.templateId = templateId;
  return openCreateForTemplate(templateId);
}

async function openCreateForTemplate(templateId) {
  if (capState.dialog?.mode !== 'create' || capState.dialog?.templateId !== templateId) return;
  showCapDialog(
    t('capabilities.dialog.newCapability'),
    `<div class="field-help">${esc(t('capabilities.loadingTemplate'))}</div>`,
  );
  let cfg;
  try {
    cfg = await api(`/packages/${encodeURIComponent(templateId)}/config`);
  } catch (e) {
    showCapDialog(
      t('capabilities.dialog.newCapability'),
      `<div class="error-text">${esc(e.message)}</div>`,
    );
    return;
  }
  if (capState.dialog?.mode !== 'create' || capState.dialog?.templateId !== templateId) return;
  const body = $('cap-dialog-body');
  if (!body) return;
  const tpl = capState.templates.find((t) => t.id === templateId);
  const templateName = tpl?.title ?? tpl?.name ?? cfg.title ?? templateId;
  const params = cfg.params ?? [];
  const functions = Array.isArray(cfg.functions) ? cfg.functions : [];
  const examples = Array.isArray(cfg.examples) ? cfg.examples : [];
  const hasFunctionChoice = functions.length > 1;
  const templateRules = manifestRulesOfConfig(cfg);
  const ruleDefaults = cfg?.ruleDefaults && typeof cfg.ruleDefaults === 'object' ? cfg.ruleDefaults : undefined;
  const hasRuleActions = configHasRuleActions(cfg);
  const templateVersion = String(cfg.version ?? tpl?.version ?? '').trim();
  const hasExamples = examples.length > 0;
  const hasAssist = assistSupported(cfg);
  const fillModeDefault = hasExamples ? 'example' : hasAssist ? 'assist' : 'self';
  const panelHidden = (mode) => (fillModeDefault === mode ? '' : ' hidden');
  const radioOption = (mode, label, available) => available
    ? `<label class="cap-fill-option"><input type="radio" name="cap-fill-mode" value="${mode}" data-fill-mode="${mode}"${fillModeDefault === mode ? ' checked' : ''}> ${esc(label)}</label>`
    : '';
  const exampleBlock = hasExamples
    ? `<div class="cap-prefill-block" id="cap-example-block" data-fill-panel="example"${panelHidden('example')}>
        <div class="field">
          <div class="field-head"><label for="cap-example">${esc(t('capabilities.fill.chooseExample'))}</label></div>
          <select id="cap-example" data-example-select>
            <option value="">${esc(t('capabilities.fill.examplePlaceholder'))}</option>
            ${examples.map((ex) => `<option value="${esc(ex.id)}">${esc(ex.label ?? ex.id)}</option>`).join('')}
          </select>
          <div class="field-help" id="cap-example-desc"></div>
        </div>
      </div>`
    : '';
  const assistBlock = assistSectionHtml(cfg, { hidden: fillModeDefault !== 'assist', templateId });
  const selfBlock = `<div class="cap-prefill-block" id="cap-fill-self" data-fill-panel="self"${panelHidden('self')}>
      <p class="field-help">${esc(t('capabilities.fill.selfHint'))}</p>
    </div>`;
  const prefillSection = hasExamples || hasAssist
    ? `<div id="cap-prefill" class="pkg-dialog-section cap-prefill">
        <h4>${esc(t('capabilities.fill.heading'))}</h4>
        <p class="field-help">${esc(t('capabilities.fill.help'))}</p>
        <div class="cap-fill-modes" role="radiogroup" aria-label="${esc(t('capabilities.fill.heading'))}">
          ${radioOption('example', t('capabilities.fill.radioExample'), hasExamples)}
          ${radioOption('assist', t('capabilities.fill.radioAssist'), hasAssist)}
          ${radioOption('self', t('capabilities.fill.radioSelf'), true)}
        </div>
        ${exampleBlock}
        ${assistBlock}
        ${selfBlock}
      </div>`
    : '';
  const functionSection = hasFunctionChoice
    ? `<h4>${esc(t('capabilities.heading.functions'))}</h4>
      <div id="cap-functions" class="cap-rules">
        ${functions.map((fn) => `<div class="cap-rule">
          <label class="pkg-check"><input type="checkbox" data-fn-check="${esc(fn.name)}" checked> ${esc(fn.name)}</label>
          ${fn.description ? `<span class="field-help">${esc(fn.description)}</span>` : ''}
        </div>`).join('')}
      </div>`
    : '';
  const workModeOpts = { templateId, manifest: cfg.manifest, legacy: cfg.legacy === true, editing: false };
  const html = `
    ${templateHeadHtml(cfg, { name: templateName, version: templateVersion })}
    ${prefillSection}
    ${workModeBlockHtml(templateRules, undefined, { ...workModeOpts, ruleDefaults, hasRuleActions })}
    <div class="field">
      <div class="field-head"><label for="cap-title">${esc(t('capabilities.field.title'))}</label></div>
      <input id="cap-title" type="text" value="" placeholder="${esc(capabilityTitlePlaceholder(templateId))}">
      <div class="field-help">${esc(t('capabilities.title.help'))}</div>
    </div>
    ${functionSection}
    <h4>${esc(t('capabilities.heading.questions'))}</h4>
    ${params.length
      ? `<div class="form-grid">${paramForm({ params }, cfg.values ?? {}, { allowPrivate: [], assistCommandNote: assistSupported(cfg) })}</div>`
      : `<p class="field-help">${esc(t('capabilities.create.noQuestions'))}</p>`}
    ${guideHtml(cfg.guide)}
    <h4>${esc(t('capabilities.heading.rules'))}</h4>
    <p class="field-help">${esc(t('capabilities.rules.intro'))}</p>
    <div id="cap-rules-form">${rulesFormHtml(templateRules, undefined, { hasRuleActions, ruleDefaults })}</div>
    <div id="cap-preview" class="pkg-dialog-section"></div>
    <div class="pkg-dialog-actions">
      <button id="cap-preview-go" class="btn" type="button">${esc(t('capabilities.action.preview'))}</button>
      <button id="cap-create-go" class="btn primary" type="button">${esc(t('capabilities.action.create'))}</button>
    </div>
    <div id="cap-create-status" class="field-help"></div>`;
  showCapDialog(t('capabilities.dialog.createFrom', { name: templateName }), html);
  bindShellToggle(body);
  const assist = bindAssist(body, { templateId, cfg, params, functions, examples, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions });
  bindCreateForm(body, {
    params,
    functions,
    examples,
    templateRules,
    ruleDefaults,
    hasFunctionChoice,
    hasRuleActions,
    workModeOpts,
    assist,
    values: cfg.values ?? {},
  });
  const handle = (doCreate) => () => handleCreate(body, templateId, templateRules, doCreate, { functions, hasFunctionChoice, ruleDefaults, params });
  body.querySelector('#cap-preview-go')?.addEventListener('click', handle(false));
  body.querySelector('#cap-create-go')?.addEventListener('click', handle(true));
}

function applyCreateFormState(body, state, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions, workModeOpts = {} }) {
  const titleInput = body.querySelector('#cap-title');
  if (titleInput) titleInput.value = state.title ?? '';
  for (const input of body.querySelectorAll('[data-param]')) {
    const key = input.dataset.param;
    input.value = state.params?.[key] ?? '';
  }
  for (const cb of body.querySelectorAll('[data-lan-param]')) {
    cb.checked = (state.allowPrivate ?? []).includes(cb.dataset.lanParam);
  }
  for (const cb of body.querySelectorAll('[data-fn-check]')) {
    cb.checked = (state.functions ?? []).includes(cb.dataset.fnCheck);
  }
  renderWorkMode(body, templateRules, state.rules, { ...workModeOpts, ruleDefaults, hasRuleActions });
  const rulesForm = body.querySelector('#cap-rules-form');
  if (rulesForm) {
    rulesForm.innerHTML = rulesFormHtml(templateRules, state.rules, { hasRuleActions, ruleDefaults });
    bindShellToggle(body);
  }
  syncModeVisibility(body);
}

function clearCreatePreview(body) {
  const previewEl = body.querySelector('#cap-preview');
  if (previewEl) previewEl.innerHTML = '';
  const previewBtn = body.querySelector('#cap-preview-go');
  if (previewBtn) {
    previewBtn.disabled = false;
    previewBtn.textContent = t('capabilities.action.preview');
  }
  if (capState.dialog) {
    capState.dialog.dangerSig = null;
    capState.dialog.dangerAck = false;
    capState.dialog.similarSig = null;
    capState.dialog.similarAck = false;
    capState.dialog.previewModel = null;
    capState.dialog.previewEpoch = (capState.dialog.previewEpoch ?? 0) + 1;
    capState.dialog.previewBusy = false;
  }
}

function collectAssistFields(body, fieldKeys = ['title', 'description']) {
  const fields = {};
  for (const key of fieldKeys) {
    const selector = key === 'title' ? '#cap-title' : `[data-param="${key}"]`;
    fields[key] = String(body.querySelector(selector)?.value ?? '');
  }
  return fields;
}

function inAssistTarget(target) {
  if (target?.dataset?.capAssist !== undefined || target?.id === 'cap-assist-wish') return true;
  return typeof target?.closest === 'function' && Boolean(target.closest('#cap-assist'));
}

// KI-Ausfuellhilfe im Create-Dialog: erzeugt nur einen Vorschlag und fuellt
// nach „Uebernehmen“ die Felder laut Vorlagen-Spec. Kein Auto-Uebernehmen,
// kein Ack, kein POST /capabilities.
function bindAssist(body, ctx) {
  const { templateId, cfg, params, functions, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions } = ctx;
  const serverFields = Array.isArray(cfg?.assist?.fields) && cfg.assist.fields.length > 0;
  const fields = assistFields(cfg, templateId).map((field) => ({
    ...field,
    label: serverFields ? assistFieldLabel(field.key, field.label) : field.label,
  }));
  const fieldKeys = fields.map((field) => field.key);
  const manualParams = assistManualParams(cfg, { fields });
  const gotoManual = () => { revealManualParam(body, manualParams); };
  const collect = () => collectAssistFields(body, fieldKeys);
  const dialog = capState.dialog;
  const noop = {
    refreshNotes() {},
    onCommandChanged() {},
    onExampleChanged() {},
    discardSuggestion() {},
  };
  if (dialog) {
    dialog.assistSuggestion = null;
    dialog.assistCommandUnverified = false;
    dialog.assistBusy = false;
    dialog.assistUsed = false;
    dialog.assistModeEpoch = 0;
  }
  const section = body.querySelector('#cap-assist');
  if (!section || !dialog) return noop;
  const wishInput = body.querySelector('#cap-assist-wish');
  const goBtn = body.querySelector('#cap-assist-go');
  const statusEl = body.querySelector('#cap-assist-status');
  const resultEl = body.querySelector('#cap-assist-result');
  const dangerousAckBox = body.querySelector('#cap-assist-dangerous-ack');
  const blocked = assistBlocked(cfg);
  const suggestFunctions = assistSuggestFunctions(cfg, templateId);
  section.querySelector('#cap-assist-goto-manual')?.addEventListener('click', gotoManual);

  const setCommandNote = (visible) => {
    const note = body.querySelector('#cap-assist-command-note');
    if (note) note.hidden = !visible;
  };
  const setStatus = (text, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = text;
    if (typeof statusEl.classList?.toggle === 'function') statusEl.classList.toggle('error-text', isError);
  };
  const overwrittenFunctionsNow = (suggestion) => (suggestFunctions
    ? assistOverwrittenFunctions(collectFunctions(body), suggestion, { functions, suggestFunctions })
    : []);
  const refreshNotes = () => {
    const notesEl = resultEl?.querySelector('#cap-assist-notes');
    if (!notesEl) return;
    const suggestion = capState.dialog?.assistSuggestion ?? undefined;
    notesEl.innerHTML = assistCardNotesHtml({
      overwritten: assistOverwrittenFields(collect(), suggestion, { fields }),
      overwrittenFunctions: overwrittenFunctionsNow(suggestion),
      fields,
    });
  };
  const onCommandChanged = () => {
    if (capState.dialog) capState.dialog.assistCommandUnverified = false;
    setCommandNote(false);
  };
  const onExampleChanged = () => {
    onCommandChanged();
    refreshNotes();
  };

  const applySuggestion = (suggestion) => {
    const dialogNow = capState.dialog;
    if (!dialogNow || !suggestion || typeof suggestion !== 'object') return;
    const values = assistApplyValues(suggestion, { fields });
    const titleInput = body.querySelector('#cap-title');
    if (titleInput) titleInput.value = values.title;
    for (const { key } of fields) {
      if (key === 'title') continue;
      if (!Object.hasOwn(suggestion, key)) continue;
      const rawValue = suggestion[key];
      if (rawValue === undefined || rawValue === null) continue;
      const input = body.querySelector(`[data-param="${key}"]`);
      if (input) input.value = String(rawValue);
    }
    if (suggestFunctions) {
      const suggested = assistSuggestedFunctions(suggestion, { functions, suggestFunctions });
      if (suggested.length) {
        const wanted = new Set(suggested);
        for (const cb of body.querySelectorAll('[data-fn-check]')) {
          cb.checked = wanted.has(cb.dataset.fnCheck);
        }
      }
    }
    clearCreatePreview(body);
    dialogNow.dirty = true;
    dialogNow.assistSuggestion = null;
    const note = body.querySelector('#cap-assist-command-note');
    dialogNow.assistCommandUnverified = Boolean(note);
    setCommandNote(Boolean(note));
    if (resultEl) resultEl.innerHTML = '';
    setStatus(t('capabilities.assist.applied'));
    if (manualParams.length) revealManualParam(body, manualParams);
  };

  const discardSuggestion = () => {
    if (capState.dialog) {
      capState.dialog.assistSuggestion = null;
      capState.dialog.assistModeEpoch = (capState.dialog.assistModeEpoch ?? 0) + 1;
    }
    if (resultEl) resultEl.innerHTML = '';
    setStatus('');
  };

  const runAssist = async () => {
    if (blocked || !capState.dialog || capState.dialog !== dialog || dialog.assistBusy) return;
    const wish = String(wishInput?.value ?? '').trim();
    if (!wish) {
      setStatus(t('capabilities.assist.wishEmpty'), true);
      return;
    }
    if (wish.length > ASSIST_WISH_MAX_LENGTH) {
      setStatus(t('capabilities.assist.wishTooLong', { max: ASSIST_WISH_MAX_LENGTH }), true);
      return;
    }
    const current = dialog.assistSuggestion
      ? assistApplyValues(dialog.assistSuggestion, { fields })
      : collect();
    const selectedFunctions = collectFunctions(body);
    const requestBody = buildAssistRequest({
      templateId,
      cfg,
      wish,
      current,
      fields,
      params,
      functions: selectedFunctions,
      context: {
        params: collectParams(body),
        functions: selectedFunctions,
        allowPrivate: collectAllowPrivate(body),
        dangerousAck: dangerousAckBox ? dangerousAckBox.checked === true : false,
      },
    });
    const dialogRef = dialog;
    const epoch = dialogRef.assistModeEpoch ?? 0;
    dialogRef.assistBusy = true;
    if (goBtn) {
      goBtn.disabled = true;
      goBtn.textContent = t('capabilities.assist.generatingShort');
    }
    setStatus(t('capabilities.assist.generating'));
    try {
      const response = await api('/capabilities/assist', { method: 'POST', body: requestBody });
      if (capState.dialog !== dialogRef || dialogRef.templateId !== templateId) return;
      if ((dialogRef.assistModeEpoch ?? 0) !== epoch) return;
      dialogRef.assistUsed = true;
      dialogRef.assistSuggestion =
        response?.suggestion && typeof response.suggestion === 'object' ? response.suggestion : null;
      setStatus('');
      if (resultEl) {
        resultEl.innerHTML = assistSuggestionHtml(response, {
          fields,
          params,
          cfg,
          templateId,
          functions,
          suggestFunctions,
          overwritten: assistOverwrittenFields(collect(), dialogRef.assistSuggestion ?? undefined, { fields }),
          overwrittenFunctions: overwrittenFunctionsNow(dialogRef.assistSuggestion ?? undefined),
        });
        resultEl.querySelector('#cap-assist-apply')?.addEventListener('click', () => {
          applySuggestion(dialogRef.assistSuggestion);
        });
        resultEl.querySelector('#cap-assist-discard')?.addEventListener('click', discardSuggestion);
        resultEl.querySelector('#cap-assist-goto-manual-card')?.addEventListener('click', gotoManual);
      }
    } catch (e) {
      if (capState.dialog !== dialogRef || dialogRef.templateId !== templateId) return;
      if ((dialogRef.assistModeEpoch ?? 0) !== epoch) return;
      dialogRef.assistUsed = true;
      const message = String(e?.data?.error ?? e?.message ?? '').trim() || t('capabilities.assist.failed');
      setStatus(message, true);
    } finally {
      dialogRef.assistBusy = false;
      if (capState.dialog === dialogRef && dialogRef.templateId === templateId && goBtn) {
        goBtn.disabled = blocked;
        goBtn.textContent = dialogRef.assistUsed
          ? t('capabilities.assist.regenerate')
          : t('capabilities.assist.generate');
      }
    }
  };

  goBtn?.addEventListener('click', runAssist);
  return { refreshNotes, onCommandChanged, onExampleChanged, discardSuggestion };
}

// Radio-Gruppe im Abschnitt „Vorlage ausfüllen“: blendet die Panels ein/aus.
// Ein bestaetigter Wechsel leert alle verlierbaren Werte; URL, Secrets und
// LAN-Haken bleiben erhalten.
function bindFillModes(body, ctx = {}) {
  const { assist, params, functions, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions, workModeOpts } = ctx;
  const radios = Array.from(body.querySelectorAll('[data-fill-mode]'));
  const dialog = capState.dialog;
  if (!radios.length || !dialog) return;
  const initial = radios.find((r) => r.checked === true)?.dataset?.fillMode ?? null;
  dialog.fillMode = initial;
  const sync = (mode) => {
    for (const panel of body.querySelectorAll('[data-fill-panel]')) {
      panel.hidden = panel.dataset.fillPanel !== mode;
    }
  };
  sync(initial);
  const resetForSwitch = () => {
    const state = emptyFormState({
      params,
      functions,
      templateRules,
      ruleDefaults,
      values: collectParams(body),
      allowPrivate: collectAllowPrivate(body),
    });
    applyCreateFormState(body, state, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions, workModeOpts });
    clearCreatePreview(body);
    const select = body.querySelector('[data-example-select]');
    if (select) select.value = '';
    const desc = body.querySelector('#cap-example-desc');
    if (desc) desc.textContent = '';
    const wish = body.querySelector('#cap-assist-wish');
    if (wish) wish.value = '';
    const dangerAck = body.querySelector('#cap-assist-dangerous-ack');
    if (dangerAck) dangerAck.checked = false;
    assist?.onCommandChanged?.();
    assist?.discardSuggestion?.();
    if (capState.dialog) {
      capState.dialog.exampleId = '';
      capState.dialog.dirty = false;
      capState.dialog.assistModeEpoch = (capState.dialog.assistModeEpoch ?? 0) + 1;
    }
  };
  for (const radio of radios) {
    radio.addEventListener('change', () => {
      const mode = radio.dataset.fillMode ?? null;
      const dialogNow = capState.dialog;
      if (!dialogNow) return;
      const previous = dialogNow.fillMode ?? null;
      if (mode === previous) return;
      const losable = formHasLosableValues(body, { params, functions, templateRules, ruleDefaults, hasFunctionChoice });
      if (losable && !confirm(t('capabilities.confirm.switchFillMode'))) {
        for (const r of radios) r.checked = r.dataset.fillMode === previous;
        return;
      }
      dialogNow.fillMode = mode;
      sync(mode);
      resetForSwitch();
    });
  }
}

function inFillModeTarget(target) {
  if (target?.dataset?.fillMode !== undefined) return true;
  return typeof target?.closest === 'function' && Boolean(target.closest('.cap-fill-modes'));
}

function bindCreateForm(body, ctx) {
  const { params, functions, examples, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions, workModeOpts, assist, values = {} } = ctx;
  const dialog = capState.dialog;
  if (dialog) {
    dialog.dirty = false;
    dialog.exampleId = '';
    dialog.dangerSig = null;
    dialog.dangerAck = false;
    dialog.similarSig = null;
    dialog.similarAck = false;
    dialog.previewModel = null;
    dialog.previewEpoch = 0;
    dialog.previewBusy = false;
  }
  const initialState = emptyFormState({ params, functions, templateRules, ruleDefaults, values });
  applyCreateFormState(body, initialState, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions, workModeOpts });
  bindFillModes(body, {
    assist,
    params,
    functions,
    templateRules,
    ruleDefaults,
    hasFunctionChoice,
    hasRuleActions,
    workModeOpts,
  });
  const select = body.querySelector('[data-example-select]');
  if (select) {
    const describe = (id) => {
      const ex = examples.find((e) => e.id === id) ?? null;
      const desc = body.querySelector('#cap-example-desc');
      if (!desc) return;
      desc.textContent = ex
        ? [ex.description, t('capabilities.example.note')].filter(Boolean).join(' · ')
        : '';
    };
    select.addEventListener('change', () => {
      const dialogNow = capState.dialog;
      if (!dialogNow || capState.dialog !== dialog) return;
      const prev = dialogNow.exampleId ?? '';
      const nextId = select.value ?? '';
      if (nextId === prev) return;
      if (formHasLosableValues(body, { params, functions, templateRules, ruleDefaults, hasFunctionChoice })
        && !confirm(t('capabilities.confirm.applyExample'))) {
        select.value = prev;
        return;
      }
      const ex = examples.find((e) => e.id === nextId) ?? null;
      const current = { params: collectParams(body), allowPrivate: collectAllowPrivate(body) };
      const state = ex
        ? exampleFormState({
            params,
            functions,
            templateRules,
            ruleDefaults,
            example: ex,
            current,
          })
        : emptyFormState({
            params,
            functions,
            templateRules,
            ruleDefaults,
            values: current.params,
            allowPrivate: current.allowPrivate,
          });
      applyCreateFormState(body, state, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions, workModeOpts });
      clearCreatePreview(body);
      dialogNow.exampleId = ex ? nextId : '';
      dialogNow.dirty = false;
      describe(dialogNow.exampleId);
      assist?.discardSuggestion?.();
      assist?.onCommandChanged?.();
      assist?.onExampleChanged?.();
    });
    describe('');
  }
  const onFormChange = (e) => {
    if (!dialog || capState.dialog !== dialog) return;
    const target = e.target;
    if (inAssistTarget(target) || inFillModeTarget(target)) return;
    normalizeSingleLineField(target);
    if (target?.dataset?.ruleModeRadio !== undefined && e?.type !== 'input') {
      const container = body.querySelector('#cap-work-mode');
      const previous = String(container?.dataset?.effectiveMode ?? '');
      if (target.disabled === true || target.checked !== true) {
        setRadioSelection(body, previous);
        return;
      }
      const mode = modeRadioValue(target);
      if (!mode) return;
      setRadioSelection(body, mode);
      if (mode === previous) {
        syncWorkModeUi(body);
        return;
      }
      syncModeVisibility(body, { revealMode: mode });
    }
    if (typeof target?.closest === 'function' && target.closest('#cap-preview')) return;
    if (target?.matches?.('[data-example-select]') || target?.dataset?.exampleSelect !== undefined) return;
    clearCreatePreview(body);
    if (capState.dialog) {
      capState.dialog.dirty = true;
      capState.dialog.dangerSig = null;
      capState.dialog.dangerAck = false;
    }
    if (target?.dataset?.param === 'command') assist?.onCommandChanged?.();
    assist?.refreshNotes?.();
  };
  body.addEventListener('input', onFormChange);
  body.addEventListener('change', onFormChange);
  bindSingleLineGuard(body);
}

function renderPreviewPreview(el, model) {
  if (!el) return;
  const parts = [];
  const errors = [...(model.errors ?? [])];
  if (errors.length) {
    parts.push(`<h4>${esc(t('capabilities.preview.check'))}</h4><ul class="pkg-items-list">${errors.map((e) => `<li class="error-text">${esc(e)}</li>`).join('')}</ul>`);
  } else {
    const lines = previewCreateLines(model);
    parts.push(`<h4>${esc(t('capabilities.preview.result'))}</h4>${lines.length
      ? `<ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
      : `<p class="field-help">${esc(t('capabilities.preview.noOutput'))}</p>`}`);
  }
  if ((model.similar ?? []).length) {
    parts.push(`<h4 class="pkg-danger">${esc(t('capabilities.preview.similar'))}</h4><ul class="pkg-items-list">${model.similar.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`);
  }
  const commands = model.commands ?? [];
  if (model.dangerous || commands.length) {
    parts.push(commandRiskHtml({ commands, reasons: model.dangerousItems, ackId: 'cap-danger-ack' }));
  } else if ((model.dangerousItems ?? []).length) {
    parts.push(`<h4>${esc(t('capabilities.preview.note'))}</h4><ul class="pkg-items-list">${model.dangerousItems.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`);
  }
  if ((model.infoItems ?? []).length) {
    parts.push(`<p class="field-help">${model.infoItems.map((s) => esc(s)).join(' · ')}</p>`);
  }
  parts.push(`<label class="pkg-check${model.needsConfirm && model.ok ? '' : ' hidden'}"><input id="cap-similar-ack" type="checkbox"> ${esc(t('capabilities.preview.similarAck'))}</label>`);
  if (model.needsConfirm && !model.ok) {
    parts.push(`<p class="pkg-check field-help">${esc(t('capabilities.preview.similarAckNotNeeded'))}</p>`);
  }
  parts.push('<div id="cap-preview-run" class="cap-preview-run"></div>');
  el.innerHTML = parts.join('');
}

function collectCreateForm(body, templateId, templateRules, ctx = {}) {
  const raw = collectRulesSelection(body);
  const rulesError = rulesSelectionError(templateRules, raw);
  if (rulesError) return { error: rulesError };
  const rules = clampRulesToTemplate(templateRules, raw, ctx.ruleDefaults);
  if (!shellAckSatisfied(body, rules)) return { error: t('capabilities.error.shellAck') };
  const title = String(body.querySelector('#cap-title')?.value ?? '');
  if (!title.trim()) return { error: t('capabilities.error.title') };
  const ack = body.querySelector('#cap-similar-ack');
  const dangerAck = body.querySelector('#cap-danger-ack');
  const dangerousAck = Boolean(
    capState.dialog?.dangerAck === true && dangerAck && dangerAck.checked === true
  );
  const functions = ctx.hasFunctionChoice ? collectFunctions(body) : undefined;
  const payload = buildCapabilityCreateBody({
    templateId,
    title,
    params: collectParams(body),
    rules,
    functions,
    allowPrivate: collectAllowPrivate(body),
    confirmSimilar: ack ? ack.checked === true : false,
    dangerousAck,
  });
  return { payload, rules };
}

function commandSignature(model) {
  return capabilityAckSignature(model);
}

function bindCreateDangerAck(root, sig) {
  const cb = root?.querySelector('#cap-danger-ack');
  if (!cb) return;
  const dialog = capState.dialog;
  cb.checked = Boolean(dialog && dialog.dangerSig === sig && dialog.dangerAck === true);
  cb.addEventListener('change', () => {
    if (!capState.dialog) return;
    capState.dialog.dangerSig = sig;
    capState.dialog.dangerAck = cb.checked === true;
  });
}

function previewRunErrorFromException(e) {
  const data = e?.data && typeof e.data === 'object' ? e.data : null;
  const nested = data?.error && typeof data.error === 'object' ? data.error : null;
  const status = Number(e?.status);
  let code = String(data?.code ?? nested?.code ?? e?.code ?? '').trim();
  const candidates = [
    nested?.message,
    typeof data?.error === 'string' ? data.error : '',
    e?.message,
  ];
  const message = candidates.map((value) => (typeof value === 'string' ? value.trim() : '')).find(Boolean) ?? '';
  if (!code && /dangerous_ack/i.test(message)) code = 'dangerous_ack';
  if (!code && status === 429) code = 'rate_limited';
  if (!code && status === 408) code = 'timeout';
  if (!code && !Number.isFinite(status)) code = 'network_error';
  return { code, message, errors: Array.isArray(data?.errors) ? data.errors : [] };
}

function similarSignature(model) {
  return JSON.stringify(Array.isArray(model?.similar) ? model.similar.map(String) : []);
}

function bindCreateSimilarAck(root, sig) {
  const cb = root?.querySelector('#cap-similar-ack');
  if (!cb) return;
  const dialog = capState.dialog;
  cb.checked = Boolean(dialog && dialog.similarSig === sig && dialog.similarAck === true);
  cb.addEventListener('change', () => {
    if (!capState.dialog) return;
    capState.dialog.similarSig = sig;
    capState.dialog.similarAck = cb.checked === true;
  });
}

function renderCreatePreview(root, model) {
  renderPreviewPreview(root, model);
  bindCreateDangerAck(root, commandSignature(model));
  bindCreateSimilarAck(root, similarSignature(model));
}

async function runPreviewExecution(body, previewEl, status, payload, ctx, dialogRef, epoch, model) {
  const runEl = previewEl?.querySelector('#cap-preview-run');
  const ackBox = previewEl?.querySelector('#cap-danger-ack');
  const ackChecked = Boolean(ackBox && ackBox.checked === true);
  if ((model.dangerous || ackBox) && !ackChecked) {
    if (runEl) {
      runEl.innerHTML = previewRunResultHtml({ ok: false, error: { code: 'dangerous_ack' } });
    }
    return;
  }
  if (runEl) {
    runEl.innerHTML = `<p class="field-help">${esc(t('packages.previewRun.running'))}</p>`;
  }
  const stale = () => capState.dialog !== dialogRef
    || (dialogRef?.previewEpoch ?? 0) !== epoch
    || body.querySelector('#cap-preview') !== previewEl;
  try {
    const result = await api('/capabilities/preview/execute', { method: 'POST', body: payload });
    if (stale()) return;
    if (runEl) runEl.innerHTML = previewRunResultHtml(result);
  } catch (e) {
    if (stale()) return;
    const error = previewRunErrorFromException(e);
    if (runEl) {
      runEl.innerHTML = previewRunResultHtml({
        ok: false,
        error: { code: error.code, message: error.message },
        errors: error.errors,
      });
    }
    if (status) status.textContent = previewRunErrorText(error.code, error.message);
    focusErrorTarget(body, e?.data, errorMessagesFrom(e), ctx.params);
  }
}

async function handleCreate(body, templateId, templateRules, doCreate, ctx = {}) {
  const previewEl = body.querySelector('#cap-preview');
  const status = body.querySelector('#cap-create-status');
  const dialogRef = capState.dialog;
  if (!doCreate && dialogRef?.previewBusy) return;
  const collected = collectCreateForm(body, templateId, templateRules, ctx);
  if (collected.error) {
    if (status) status.textContent = collected.error;
    focusErrorTarget(body, null, [collected.error], ctx.params);
    return;
  }
  const payload = collected.payload;
  const btn = body.querySelector(doCreate ? '#cap-create-go' : '#cap-preview-go');
  const cachedModel = doCreate && dialogRef?.previewModel && previewEl?.innerHTML
    ? dialogRef.previewModel
    : null;
  if (doCreate) {
    if (btn) btn.disabled = true;
    if (status) status.textContent = '';
    try {
      let model = cachedModel;
      if (!model) {
        const preview = await api('/capabilities/preview', { method: 'POST', body: payload });
        model = capabilityPreviewModel(preview);
        renderCreatePreview(previewEl, model);
        if (capState.dialog) capState.dialog.previewModel = model;
      }
      if (!model.ok) {
        const messages = Array.isArray(model.errors) ? model.errors : [];
        focusErrorTarget(body, null, messages, ctx.params);
        if (status) status.textContent = messages.join('; ') || t('capabilities.create.noticeCheck');
        return;
      }
      const ack = previewEl?.querySelector('#cap-similar-ack');
      if (!confirmSimilarSatisfied(model.needsConfirm, ack ? ack.checked === true : false)) {
        if (status) status.textContent = t('capabilities.create.similarHint');
        return;
      }
      if (model.dangerous) {
        const dangerAck = previewEl?.querySelector('#cap-danger-ack');
        if (!(dangerAck && dangerAck.checked === true)) {
          const warn = (model.commands ?? []).length
            ? t('capabilities.create.shellWarning')
            : t('capabilities.create.warning');
          if (status) status.textContent = warn;
          return;
        }
      }
      const createBody = model.dangerous ? { ...payload, dangerousAck: true } : payload;
      const res = await api('/capabilities', { method: 'POST', body: createBody });
      alert(t('capabilities.create.alertCreated', { title: res?.title ?? payload.title }));
      closeCapDialog();
      await loadCapabilities();
      const createdId = typeof res?.id === 'string' ? res.id : '';
      if (createdId) await openCapabilityDialog(createdId);
    } catch (e) {
      const data = e?.data;
      if (capState.dialog) capState.dialog.previewModel = null;
      focusErrorTarget(body, data, errorMessagesFrom(e), ctx.params);
      if (isDangerAckRejection(e)) {
        const cmds = Array.isArray(data?.commands) ? data.commands : [];
        if (previewEl) {
          previewEl.innerHTML = commandRiskHtml({
            commands: cmds,
            reasons: data?.dangerousItems ?? [],
            changes: data?.changes ?? [],
            urlChanges: data?.urlChanges ?? [],
            ackId: 'cap-danger-ack',
          });
          bindCreateDangerAck(previewEl, commandSignature({
            commands: cmds,
            changes: data?.changes ?? [],
            urlChanges: data?.urlChanges ?? [],
            connections: data?.connections ?? [],
            dangerousItems: data?.dangerousItems ?? [],
          }));
        }
        if (status) status.textContent = data?.error ?? t('capabilities.create.dangerAckError');
        return;
      }
      if (data && (data.similar || data.exact)) {
        const model = capabilityPreviewModel({
          ok: false,
          errors: [data.error ?? e.message],
          similar: data.similar,
          confirmRequired: Boolean(data.similar?.length),
        });
        renderCreatePreview(previewEl, model);
      }
      if (status) {
        status.textContent = typeof data?.error === 'string' ? data.error : e.message;
      }
    } finally {
      if (btn) btn.disabled = false;
    }
    return;
  }

  const epoch = dialogRef?.previewEpoch ?? 0;
  if (dialogRef) dialogRef.previewBusy = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('capabilities.action.previewRunning');
  }
  if (status) status.textContent = '';
  try {
    const preview = await api('/capabilities/preview', { method: 'POST', body: payload });
    if (capState.dialog !== dialogRef || (dialogRef?.previewEpoch ?? 0) !== epoch) return;
    const model = capabilityPreviewModel(preview);
    renderCreatePreview(previewEl, model);
    if (capState.dialog) capState.dialog.previewModel = model;
    if (!model.ok) {
      const messages = Array.isArray(model.errors) ? model.errors : [];
      focusErrorTarget(body, null, messages, ctx.params);
      if (status) status.textContent = messages.join('; ') || t('capabilities.create.noticeCheck');
      return;
    }
    await runPreviewExecution(body, previewEl, status, payload, ctx, dialogRef, epoch, model);
  } catch (e) {
    if (capState.dialog !== dialogRef || (dialogRef?.previewEpoch ?? 0) !== epoch) return;
    const data = e?.data;
    if (capState.dialog) capState.dialog.previewModel = null;
    focusErrorTarget(body, data, errorMessagesFrom(e), ctx.params);
    if (data && (data.similar || data.exact)) {
      const model = capabilityPreviewModel({
        ok: false,
        errors: [data.error ?? e.message],
        similar: data.similar,
        confirmRequired: Boolean(data.similar?.length),
      });
      renderCreatePreview(previewEl, model);
    }
    if (status) {
      status.textContent = typeof data?.error === 'string' ? data.error : e.message;
    }
  } finally {
    if (capState.dialog === dialogRef && (dialogRef?.previewEpoch ?? 0) === epoch) {
      if (dialogRef) dialogRef.previewBusy = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = t('capabilities.action.preview');
      }
    }
  }
}

// ---- Faehigkeit bearbeiten ----

function rulesViewHtml(rules) {
  const lines = ruleSummary(rules);
  return `<ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

async function openCapabilityDialog(id) {
  const cap = capState.capabilities.find((c) => c.id === id);
  if (!cap) return;
  const editDialog = { mode: 'edit', id };
  capState.dialog = editDialog;
  showCapDialog(
    cap.title ?? id,
    `<div class="field-help">${esc(t('capabilities.edit.loading'))}</div>`,
  );
  let cfg;
  try {
    cfg = await api(`/packages/${encodeURIComponent(id)}/config`);
  } catch (e) {
    showCapDialog(cap.title ?? id, `<div class="error-text">${esc(e.message)}</div>`);
    return;
  }
  if (capState.dialog?.mode !== 'edit' || capState.dialog?.id !== id) return;
  const body = $('cap-dialog-body');
  if (!body) return;
  const enabled = cfg.enabled !== false;
  const attention = cap.attention === true || cap.attention === 1 || String(cap.attention) === '1';
  const params = cfg.params ?? [];
  const templateRules = manifestRulesOfConfig(cfg);
  const hasRuleActions = configHasRuleActions(cfg);
  const currentRules = parseRulesValue(cap.rules, parseRulesValue(cfg.rules, DEFAULT_RULES));
  const editWorkModeOpts = {
    templateId: cfg.template_id ?? cap.template_id ?? id,
    manifest: cfg.manifest,
    legacy: cfg.legacy === true,
    editing: true,
  };
  const templateTitle = cap.template_title ?? cfg.template_id ?? t('capabilities.edit.noTemplate');
  const attentionHtml = attention
    ? `<div class="error-text pkg-danger">${esc(t('capabilities.edit.attention'))}
        <div class="pkg-dialog-actions"><button id="cap-ack" class="btn small" type="button">${esc(t('capabilities.edit.done'))}</button></div>
      </div>`
    : '';
  const html = `
    <div class="pkg-dialog-meta">
      <span class="pkg-state">${esc(t(enabled ? 'capabilities.edit.active' : 'capabilities.edit.disabled'))}</span>
      <span class="chip kind-template">${esc(t('capabilities.tile.template', { title: templateTitle }))}</span>
    </div>
    ${templateHeadHtml(cfg)}
    ${attentionHtml}
    ${workModeBlockHtml(templateRules, currentRules, { ...editWorkModeOpts, hasRuleActions })}
    <div class="field">
      <div class="field-head"><label for="cap-edit-title">${esc(t('capabilities.field.title'))}</label></div>
      <input id="cap-edit-title" type="text" value="${esc(cap.title ?? cfg.title ?? id)}">
      <div class="field-help">${esc(t('capabilities.edit.renameHelp'))}</div>
    </div>
    ${capabilityQuestionsHtml(cfg)}
    <div id="cap-command-warning"></div>
    ${guideHtml(cfg.guide)}
    <h4>${esc(t('capabilities.heading.rules'))}</h4>
    <p class="field-help">${esc(t('capabilities.rules.intro'))}</p>
    <div class="cap-rules-now"><span class="field-help">${esc(t('capabilities.edit.current'))}</span>${rulesViewHtml(currentRules)}</div>
    <div id="cap-rules-form">${rulesFormHtml(templateRules, currentRules, { hasRuleActions })}</div>
    <div id="cap-edit-preview" class="pkg-dialog-section"></div>
    <div class="pkg-dialog-actions">
      <button id="cap-edit-save" class="btn primary" type="button">${esc(t('common.save'))}</button>
      <button id="cap-edit-expert" class="btn" type="button">${esc(t('capabilities.edit.expert'))}</button>
      <button id="cap-edit-toggle" class="btn" type="button">${esc(t(enabled ? 'capabilities.edit.disable' : 'capabilities.edit.enable'))}</button>
      <button id="cap-edit-remove" class="btn danger" type="button">${esc(t('capabilities.edit.remove'))}</button>
    </div>
    <div id="cap-edit-status" class="field-help"></div>`;
  showCapDialog(cap.title ?? id, html);
  renderWorkMode(body, templateRules, currentRules, { ...editWorkModeOpts, hasRuleActions });
  bindShellToggle(body);
  const syncModeFields = (opts) => syncModeVisibility(body, opts);
  syncModeFields();

  const commandParams = params.filter((p) => p?.type === 'command');
  const urlParams = params.filter((p) => p?.type === 'url');
  const initialCommands = {};
  for (const p of commandParams) initialCommands[p.key] = String(cfg.values?.[p.key] ?? '');
  const initialUrls = {};
  for (const p of urlParams) initialUrls[p.key] = String(cfg.values?.[p.key] ?? p.default ?? '');
  const commandWarningEl = body.querySelector('#cap-command-warning');
  const commandChangesNow = () => commandParams
    .map((p) => ({
      name: p.label ?? p.key,
      from: initialCommands[p.key],
      to: String(body.querySelector(`[data-param="${p.key}"]`)?.value ?? ''),
    }))
    .filter((c) => c.from !== c.to)
    .map(({ name, from, to }) => ({ name, from, to }));
  const urlChangesNow = () => urlParams
    .map((p) => ({
      name: p.label ?? p.key,
      from: initialUrls[p.key],
      to: String(body.querySelector(`[data-param="${p.key}"]`)?.value ?? ''),
    }))
    .filter((c) => c.from !== c.to)
    .map(({ name, from, to }) => ({ name, from, to }));
  const initialAllowPrivate = new Set(Array.isArray(cfg.allowPrivate) ? cfg.allowPrivate.map(String) : []);
  const lanCheckedNow = () => {
    const keys = [];
    for (const cb of body.querySelectorAll('[data-lan-param]')) {
      if (cb.checked === true) keys.push(String(cb.dataset.lanParam ?? ''));
    }
    return keys;
  };
  const liveDangerWarning = () => {
    const changes = commandChangesNow();
    const urlChanges = urlChangesNow();
    const lanNow = lanCheckedNow();
    const lanChanged = lanNow.length !== initialAllowPrivate.size
      || lanNow.some((k) => !initialAllowPrivate.has(k));
    const urlRelevant = urlChanges.length > 0 && lanNow.length > 0;
    const lanTurnedOn = lanChanged && lanNow.length > 0;
    if (!changes.length && !urlRelevant && !lanTurnedOn) {
      renderCommandWarning({});
      return;
    }
    renderCommandWarning({
      changes,
      urlChanges: urlRelevant ? urlChanges : [],
      reasons: [],
    });
  };
  const renderCommandWarning = (payload = {}) => {
    if (!commandWarningEl) return;
    const changes = Array.isArray(payload.changes) ? payload.changes : [];
    const urlChanges = Array.isArray(payload.urlChanges) ? payload.urlChanges : [];
    const commands = Array.isArray(payload.commands) ? payload.commands : [];
    const reasons = Array.isArray(payload.reasons) ? payload.reasons : [];
    const connections = Array.isArray(payload.connections) ? payload.connections : [];
    if (!changes.length && !urlChanges.length && !commands.length && !reasons.length) {
      commandWarningEl.innerHTML = '';
      if (capState.dialog) {
        capState.dialog.dangerSig = null;
        capState.dialog.dangerAck = false;
      }
      return;
    }
    const sig = commandSignature({ commands, changes, urlChanges, connections, dangerousItems: reasons });
    commandWarningEl.innerHTML = commandRiskHtml({
      commands,
      changes,
      urlChanges,
      reasons,
      ackId: 'cap-command-ack',
    });
    const cb = commandWarningEl.querySelector('#cap-command-ack');
    if (!cb) return;
    cb.checked = Boolean(capState.dialog && capState.dialog.dangerSig === sig && capState.dialog.dangerAck === true);
    cb.addEventListener('change', () => {
      if (!capState.dialog) return;
      capState.dialog.dangerSig = sig;
      capState.dialog.dangerAck = cb.checked === true;
    });
  };
  if (capState.dialog) {
    capState.dialog.dangerSig = null;
    capState.dialog.dangerAck = false;
  }
  const onEditChange = (e) => {
    if (capState.dialog !== editDialog) return;
    const target = e.target;
    normalizeSingleLineField(target);
    if (target?.dataset?.ruleModeRadio !== undefined && e?.type !== 'input') {
      const container = body.querySelector('#cap-work-mode');
      const previous = String(container?.dataset?.effectiveMode ?? '');
      if (target.disabled === true || target.checked !== true) {
        setRadioSelection(body, previous);
        return;
      }
      const mode = modeRadioValue(target);
      if (!mode) return;
      setRadioSelection(body, mode);
      if (mode === previous) {
        syncWorkModeUi(body);
        return;
      }
      syncModeFields({ revealMode: mode });
    }
    const inPreview = typeof target?.closest === 'function' && target.closest('#cap-edit-preview');
    const inWarning = typeof target?.closest === 'function' && target.closest('#cap-command-warning');
    if (inPreview || inWarning) return;
    if (capState.dialog) {
      capState.dialog.dangerSig = null;
      capState.dialog.dangerAck = false;
    }
    const previewEl = body.querySelector('#cap-edit-preview');
    if (previewEl) previewEl.innerHTML = '';
    if (commandWarningEl) commandWarningEl.innerHTML = '';
    const isCommandParam = target?.dataset?.param && commandParams.some((p) => p.key === target.dataset.param);
    const isUrlParam = target?.dataset?.param && urlParams.some((p) => p.key === target.dataset.param);
    const isLanBox = target?.dataset?.lanParam !== undefined;
    if (isCommandParam || isUrlParam || isLanBox) liveDangerWarning();
  };
  body.addEventListener('input', onEditChange);
  body.addEventListener('change', onEditChange);
  bindSingleLineGuard(body);

  body.querySelector('#cap-edit-expert')?.addEventListener('click', () => {
    openExpert(id, { items: cap.items ?? [] });
  });

  body.querySelector('#cap-ack')?.addEventListener('click', async () => {
    try {
      await api(`/capabilities/${encodeURIComponent(id)}/ack`, { method: 'POST', body: {} });
      closeCapDialog();
      await loadCapabilities();
    } catch (e) {
      const status = body.querySelector('#cap-edit-status');
      if (status) status.textContent = e.message;
    }
  });

  body.querySelector('#cap-edit-save')?.addEventListener('click', async () => {
    const status = body.querySelector('#cap-edit-status');
    const raw = collectRulesSelection(body, Array.isArray(currentRules.modes) ? currentRules.modes : []);
    const rulesError = rulesSelectionError(templateRules, raw);
    if (rulesError) { if (status) status.textContent = rulesError; return; }
    const rules = clampRulesToTemplate(templateRules, raw);
    if (!shellAckSatisfied(body, rules)) {
      if (status) status.textContent = t('capabilities.error.shellAck');
      return;
    }
    const title = String(body.querySelector('#cap-edit-title')?.value ?? '');
    if (!title.trim()) { if (status) status.textContent = t('capabilities.error.title'); return; }
    const ack = body.querySelector('#cap-similar-ack');
    const saveBtn = body.querySelector('#cap-edit-save');
    if (saveBtn) saveBtn.disabled = true;
    try {
      const commandAck = body.querySelector('#cap-command-ack');
      const dangerousAck = capState.dialog?.dangerAck === true && commandAck?.checked === true;
      const payload = buildCapabilityPatchBody({
        title,
        params: collectParams(body),
        rules,
        confirmSimilar: ack ? ack.checked === true : false,
        dangerousAck,
        allowPrivate: collectAllowPrivate(body),
      });
      await api(`/capabilities/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
      alert(t('capabilities.edit.saved'));
      closeCapDialog();
      await loadCapabilities();
    } catch (e) {
      const data = e?.data;
      if (isDangerAckRejection(e)) {
        const serverChanges = Array.isArray(data?.changes) ? data.changes : [];
        const serverUrlChanges = Array.isArray(data?.urlChanges) ? data.urlChanges : [];
        const serverCommands = Array.isArray(data?.commands) ? data.commands : [];
        const fallback = serverChanges.length
          ? serverChanges
          : serverUrlChanges.length
            ? []
            : serverCommands.length
              ? serverCommands.map((c) => ({ name: c?.name ?? '', from: '', to: c?.command ?? '' }))
              : commandChangesNow();
        renderCommandWarning({
          commands: serverCommands,
          changes: fallback,
          urlChanges: serverUrlChanges,
          reasons: Array.isArray(data?.dangerousItems) ? data.dangerousItems : [],
          connections: Array.isArray(data?.connections) ? data.connections : [],
        });
        if (status) status.textContent = t('capabilities.edit.dangerConfirm');
        return;
      }
      const previewEl = body.querySelector('#cap-edit-preview');
      if (previewEl && data && data.similar?.length) {
        previewEl.innerHTML = `<h4 class="pkg-danger">${esc(t('capabilities.preview.similar'))}</h4>
          <ul class="pkg-items-list">${similarHints(data.similar).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
          <label class="pkg-check"><input id="cap-similar-ack" type="checkbox"> ${esc(t('capabilities.edit.similarAck'))}</label>`;
      }
      if (status) status.textContent = data?.error ?? e.message;
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  body.querySelector('#cap-edit-toggle')?.addEventListener('click', async () => {
    const status = body.querySelector('#cap-edit-status');
    const next = !enabled;
    if (!next && !confirm(t('capabilities.edit.disableConfirm', { title: cap.title ?? id }))) return;
    try {
      await api(`/packages/${encodeURIComponent(id)}/enabled`, { method: 'PATCH', body: { enabled: next } });
      alert(t(next ? 'capabilities.edit.enabledAlert' : 'capabilities.edit.disabledAlert'));
      closeCapDialog();
      await loadCapabilities();
    } catch (e) {
      if (status) status.textContent = e.message;
    }
  });

  body.querySelector('#cap-edit-remove')?.addEventListener('click', async () => {
    const status = body.querySelector('#cap-edit-status');
    const message = t('capabilities.edit.removeConfirm', { title: cap.title ?? id });
    if (!confirm(message)) return;
    try {
      const r = await api(`/packages/${encodeURIComponent(id)}/uninstall`, { method: 'POST' });
      const parts = [];
      if (r.report?.removed?.length) {
        parts.push(t('capabilities.edit.removed', { items: r.report.removed.join(', ') }));
      }
      if (r.report?.kept?.length) {
        parts.push(t('capabilities.edit.kept', { items: r.report.kept.join(', ') }));
      }
      alert(parts.join('\n') || t('capabilities.edit.removedCapability'));
      closeCapDialog();
      await loadCapabilities();
    } catch (e) {
      if (status) status.textContent = e.message;
    }
  });
}

// ---- Verdrahtung ----

const newBtn = $('cap-new');
if (newBtn) newBtn.onclick = () => openCapabilityCreate();
const refreshBtn = $('cap-refresh');
if (refreshBtn) refreshBtn.onclick = () => loadCapabilities(true);
const searchInput = $('cap-search');
if (searchInput) searchInput.oninput = () => { capState.query = searchInput.value ?? ''; renderCapabilities(); };
const dialogClose = $('cap-dialog-close');
if (dialogClose) dialogClose.onclick = closeCapDialog;
const dialogEl = $('cap-dialog');
if (dialogEl) dialogEl.addEventListener?.('close', () => { capState.dialog = null; });
