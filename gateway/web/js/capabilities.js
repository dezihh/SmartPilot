// Faehigkeiten-Seite (Anwender-Sicht): anlegen aus einer installierten Vorlage,
// bearbeiten, deaktivieren/aktivieren, "erledigt" bestaetigen und entfernen.
import { $, api, esc } from './lib.js';
import {
  ASSIST_WISH_EMPTY_ERROR,
  ASSIST_WISH_MAX_LENGTH,
  ASSIST_WISH_TOO_LONG_ERROR,
  DEFAULT_RULES,
  FOLLOWUP_HELP,
  FOLLOWUP_KEYWORDS_HELP,
  FOLLOWUP_OPTIONS,
  MODES_HELP,
  MODE_FIXED_HINT,
  assistApplyValues,
  assistBlocked,
  assistFields,
  assistCardNotesHtml,
  assistOverwrittenFields,
  assistSectionHtml,
  assistSuggestionHtml,
  assistSupported,
  buildAssistRequest,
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
  exampleFormState,
  filterCapabilities,
  guideHtml,
  isDangerAckRejection,
  paramForm,
  parseFollowUpKeywords,
  previewCreateLines,
  ruleControls,
  ruleSummary,
  rulesSelectionError,
  similarHints,
  singleLineValue,
  templateHeadHtml,
  testRunButtonLabel,
  testRunResultHtml,
  testRunSectionHtml,
  visibleParamKeys,
} from './packages-view.js';
import { closeDialog as closeNativeDialog, openDialog as openNativeDialog } from './dialog.js';
import { openExpert } from './expert.js';

const CAP_DIALOG = { dialog: 'cap-dialog', title: 'cap-dialog-title', body: 'cap-dialog-body' };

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
      <span class="pkg-tile-summary">Vorlage: ${esc(tile.templateTitle)}</span>
      <span class="pkg-tile-meta"><span class="pkg-state${tile.enabled ? '' : ' pkg-state-disabled'}">${esc(tile.statusText)}</span></span>
      ${tile.followUpLabel ? `<span class="cap-tile-hint">Nachfrage: ${esc(tile.followUpLabel)}</span>` : ''}
      ${hintLines}
    </span>
  </button>`;
  return `<div class="pkg-tile-cell">${tileBtn}</div>`;
}

function renderCapabilities() {
  const grid = $('cap-grid');
  const status = $('cap-status');
  if (!grid) return;
  if (status) status.textContent = capState.error ? `Fähigkeiten nicht ladbar: ${capState.error}` : '';
  const tiles = deriveCapabilityTiles({ capabilities: capState.capabilities });
  const shown = filterCapabilities(tiles, { query: capState.query });
  if (!tiles.length) {
    const base = 'Noch keine Fähigkeiten angelegt. Eine Fähigkeit entsteht aus einer Vorlage — lade eine Vorlage auf der Seite „Paketmanagement“ und erstelle hier daraus eine Fähigkeit.';
    const extra = capState.templates.length === 0
      ? ' Es ist noch keine Vorlage installiert.'
      : '';
    grid.innerHTML = `<div class="pkg-empty">${esc(base + extra)}</div>`;
    return;
  }
  if (!shown.length) {
    grid.innerHTML = '<div class="pkg-empty">Keine Fähigkeiten für die Suche gefunden.</div>';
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

const RULES_INTRO =
  'Die Vorlage legt fest, was erlaubt ist und welche Einstellung voreingestellt ist. Schutzregeln kannst du nur enger einschränken; wo die Vorlage Arbeitsweisen zur Auswahl stellt, ist „Deterministisch“ immer aktiv und weitere von der Vorlage erlaubte Arbeitsweisen kannst du zusätzlich anhaken; „Vorher nachfragen“ und die Nachfrage-Einstellung sind frei wählbar. Bei Vorlagen mit mode_from_rules-Aktion steuert die Arbeitsweise den erzeugten Vorgang (deterministisch oder hybrid) und „Vorher nachfragen“ die Rückfrage bei erkanntem Auslöser; freie Fragen des Assistenten fragen nicht nach. Bei Vorlagen ohne mode_from_rules-Aktion bleibt die Arbeitsweise ein zulässiger Rahmen und die Vorlage legt den Modus je Vorgang fest; die übrigen Regelschalter (z. B. „Darf auch schalten“, Betonung) bleiben Metadaten. Kommando/Shell ist kein Schalter in dieser Liste; erlaubt die Vorlage Shell, bestätigst du das Risiko unten mit dem Haken.';

function switchControlHtml(control) {
  const checkedAttr = control.checked ? ' checked' : '';
  if (HIDDEN_RULE_KEYS.has(control.key)) {
    return `<input type="checkbox" data-rule="${esc(control.key)}" class="hidden"${checkedAttr}>`;
  }
  const lockedAttr = control.locked ? ' disabled' : '';
  const lock = control.lockReason ? ` (gesperrt: ${control.lockReason})` : '';
  return `<div class="cap-rule">
    <label class="pkg-check"><input type="checkbox" data-rule="${esc(control.key)}"${checkedAttr}${lockedAttr}> ${esc(control.label)}</label>
    <span class="field-help">${esc(`${control.help}${lock}`)}</span>
  </div>`;
}

function modeControlHtml(control) {
  const lockedAttr = control.locked ? ' disabled' : '';
  const checkedAttr = control.checked ? ' checked' : '';
  const lock = control.lockReason ? ` (${control.lockReason})` : '';
  return `<label class="pkg-check"><input type="checkbox" data-rule-mode="${esc(control.mode)}"${checkedAttr}${lockedAttr}> ${esc(control.label)}${esc(lock)}</label>`;
}

function rulesFormHtml(templateRules, currentRules, opts = {}) {
  const controls = ruleControls(templateRules, currentRules, opts.ruleDefaults);
  const hasRuleActions = opts.hasRuleActions !== false;
  const shellAllowed = controls.switches.some((s) => s.key === 'shell' && !s.locked);
  const shellOn = controls.switches.some((s) => s.key === 'shell' && s.checked);
  const shellWarn = shellAllowed
    ? `<div id="cap-shell-warning" class="error-text pkg-danger${shellOn ? '' : ' hidden'}">
        ⚠️ Kommando/Shell ist eingeschaltet: SmartPilot darf die von der Vorlage erlaubten Befehle im Container ausführen — das kann Daten verändern. Einschalten nur mit Bestätigung.
        <label class="pkg-check"><input id="cap-shell-ack" type="checkbox"> Ich habe das Risiko verstanden und erlaube Kommando/Shell.</label>
      </div>`
    : '';
  const allowedModes = new Set(controls.template.modes);
  const modeControls = controls.modes.filter((m) => allowedModes.has(m.mode));
  const checkedModes = modeControls.filter((m) => m.checked).map((m) => m.mode);
  const modeFields = hasRuleActions
    ? `<div class="cap-rules">${modeControls.map(modeControlHtml).join('')}</div>`
    : `<p class="field-help cap-mode-fixed">${esc(MODE_FIXED_HINT)}</p>
       <input type="hidden" data-rule-modes-fixed="${esc(checkedModes.join(','))}">`;
  const followUpOptions = FOLLOWUP_OPTIONS.map(
    (opt) =>
      `<option value="${esc(opt.value)}"${controls.followUp.value === opt.value ? ' selected' : ''}>${esc(opt.label)}</option>`
  ).join('');
  return `
    <div class="cap-rules">
      ${controls.switches.map(switchControlHtml).join('')}
    </div>
    ${shellWarn}
    <div class="field-head">
      <h4>Arbeitsweise</h4>
      <button type="button" class="help" data-help="${esc(MODES_HELP)}" aria-label="Hilfe zu Arbeitsweise">?</button>
    </div>
    ${modeFields}
    <h4>Nachfrage offen halten</h4>
    <div class="field">
      <div class="field-head">
        <label for="cap-followup">Nachfrage offen halten</label>
        <button type="button" class="help" data-help="${esc(FOLLOWUP_HELP)}" aria-label="Hilfe zu Nachfrage offen halten">?</button>
      </div>
      <select id="cap-followup" data-rule-followup>${followUpOptions}</select>
      <div class="field-help">Standard = globaler Schalter aus den Basiseinstellungen; jede Option ist frei wählbar, die Vorlage liefert nur die Voreinstellung.</div>
    </div>
    <div class="field">
      <div class="field-head">
        <label for="cap-followup-keywords">Weiter-Wörter</label>
        <button type="button" class="help" data-help="${esc(FOLLOWUP_KEYWORDS_HELP)}" aria-label="Hilfe zu Weiter-Wörter">?</button>
      </div>
      <input id="cap-followup-keywords" data-rule-followup-keywords type="text" value="${esc(controls.current.followUpKeywords.join(', '))}" placeholder="z. B. liste, noch mehr, weitere">
      <div class="field-help">Komma-getrennt; leere Liste = globale Session-Keywords als Fallback.</div>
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
    const field = typeof input.closest === 'function' ? input.closest('.field') : null;
    if (input.hidden === true || field?.classList?.contains('hidden')) continue;
    const value = String(input.value ?? '');
    params[input.dataset.param] = isSingleLineField(input) ? singleLineValue(value) : value;
  }
  return params;
}

function collectAllowPrivate(root) {
  const keys = [];
  for (const cb of root.querySelectorAll('[data-lan-param]')) {
    if (cb.checked !== true) continue;
    const field = typeof cb.closest === 'function' ? cb.closest('.field') : null;
    if (field?.classList?.contains('hidden')) continue;
    keys.push(cb.dataset.lanParam);
  }
  return keys;
}

function collectFunctions(root) {
  return [...root.querySelectorAll('[data-fn-check]')]
    .filter((cb) => cb.checked === true)
    .map((cb) => cb.dataset.fnCheck);
}

function hybridModeOn(root) {
  const box = root.querySelector('[data-rule-mode="hybrid"]');
  if (box) return box.checked === true;
  const fixed = root.querySelector('[data-rule-modes-fixed]');
  const modes = String(fixed?.dataset?.ruleModesFixed ?? '').split(',').map((m) => m.trim());
  return modes.includes('hybrid');
}

function setParamFieldHidden(input, hidden) {
  const field = typeof input.closest === 'function' ? input.closest('.field') : null;
  if (field) {
    field.classList?.toggle('hidden', hidden);
    if ('hidden' in field) field.hidden = hidden;
  }
  input.hidden = hidden;
  if (input.dataset?.required === '1') {
    if (hidden) input.removeAttribute?.('required');
    else input.setAttribute?.('required', '');
  }
}

function revealModeField(input) {
  const field = typeof input.closest === 'function' ? input.closest('.field') : null;
  const target = field && field.hidden !== true ? field : input;
  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  if (typeof input.focus === 'function') input.focus({ preventScroll: true });
}

function syncParamVisibility(root, params, functions, hasFunctionChoice, opts = {}) {
  const hybridOn = hybridModeOn(root);
  const revealHybrid = opts?.revealModeHybrid === true;
  const hiddenModeInputs = revealHybrid
    ? [...root.querySelectorAll('[data-param]')].filter(
        (input) => input.dataset?.showWhenMode === 'hybrid' && input.hidden === true
      )
    : [];
  const visible = hasFunctionChoice
    ? new Set(visibleParamKeys(params, functions, collectFunctions(root)))
    : null;
  for (const input of root.querySelectorAll('[data-param]')) {
    let hidden = visible ? !visible.has(input.dataset.param) : false;
    if (!hybridOn && input.dataset?.showWhenMode === 'hybrid') hidden = true;
    setParamFieldHidden(input, hidden);
  }
  if (revealHybrid) {
    const input = hiddenModeInputs.find((candidate) => candidate.hidden !== true);
    if (input) revealModeField(input);
  }
}

function collectRulesSelection(root) {
  const raw = {};
  for (const input of root.querySelectorAll('[data-rule]')) raw[input.dataset.rule] = input.checked === true;
  const modeInputs = [...root.querySelectorAll('[data-rule-mode]')];
  if (modeInputs.length) {
    raw.modes = modeInputs.filter((i) => i.checked === true).map((i) => i.dataset.ruleMode);
  } else {
    const fixed = root.querySelector('[data-rule-modes-fixed]');
    raw.modes = fixed
      ? String(fixed.dataset?.ruleModesFixed ?? '').split(',').map((m) => m.trim()).filter(Boolean)
      : [];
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
  const sync = () => warn.classList.toggle('hidden', !box.checked);
  box.addEventListener('change', sync);
  sync();
}

function shellAckSatisfied(root, rules) {
  if (!rules.shell) return true;
  const ack = root.querySelector('#cap-shell-ack');
  if (!ack) return true;
  return ack.checked === true;
}

// Regeln des gespeicherten Manifests (Rahmen) aus der Konfigurationsansicht.
function manifestRulesOfConfig(cfg) {
  if (cfg?.manifestRules && typeof cfg.manifestRules === 'object') return cfg.manifestRules;
  if (typeof cfg?.rules === 'string' && cfg.rules.trim()) {
    try {
      const parsed = JSON.parse(cfg.rules);
      return parsed && typeof parsed === 'object' ? parsed : DEFAULT_RULES;
    } catch {
      return DEFAULT_RULES;
    }
  }
  return cfg?.rules && typeof cfg.rules === 'object' ? cfg.rules : DEFAULT_RULES;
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
  showCapDialog('Neue Fähigkeit — Vorlage wählen', '<div class="field-help">Lade Vorlagen …</div>');
  const templates = capState.templates;
  if (!templates.length) {
    showCapDialog(
      'Neue Fähigkeit',
      `<p class="field-help">Vorlage zuerst auf der Pakete-Seite laden.</p>
       <p class="field-help">Es ist noch keine Vorlage installiert. Lade eine Vorlage auf der Seite „Paketmanagement“ und komm danach hierher zurück.</p>
       <div class="pkg-dialog-actions"><button id="cap-go-packages" class="btn primary" type="button">Zu den Paketen</button></div>`,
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
        <span class="pkg-tile-head"><strong class="pkg-tile-name">${esc(name)}</strong> <span class="pkg-version">v${esc(tpl.version ?? '')}</span><span class="chip kind-template">Vorlage</span></span>
        ${summary ? `<span class="pkg-tile-summary">${esc(summary)}</span>` : ''}
      </span>
    </button>`;
  }).join('');
  showCapDialog(
    'Neue Fähigkeit — Vorlage wählen',
    `<p class="field-help">Wähle eine installierte Vorlage. Fehlt eine Vorlage: zuerst auf der Seite „Paketmanagement“ laden.</p>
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
  showCapDialog('Neue Fähigkeit', '<div class="field-help">Lade Vorlage …</div>');
  let cfg;
  try {
    cfg = await api(`/packages/${encodeURIComponent(templateId)}/config`);
  } catch (e) {
    showCapDialog('Neue Fähigkeit', `<div class="error-text">${esc(e.message)}</div>`);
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
          <div class="field-head"><label for="cap-example">Beispiel wählen</label></div>
          <select id="cap-example" data-example-select>
            <option value="">— leer —</option>
            ${examples.map((ex) => `<option value="${esc(ex.id)}">${esc(ex.label ?? ex.id)}</option>`).join('')}
          </select>
          <div class="field-help" id="cap-example-desc"></div>
        </div>
      </div>`
    : '';
  const assistBlock = assistSectionHtml(cfg, { hidden: fillModeDefault !== 'assist' });
  const selfBlock = `<div class="cap-prefill-block" id="cap-fill-self" data-fill-panel="self"${panelHidden('self')}>
      <p class="field-help">Fülle Titel, Beschreibung und Befehl unten selbst aus.</p>
    </div>`;
  const prefillSection = hasExamples || hasAssist
    ? `<div id="cap-prefill" class="pkg-dialog-section cap-prefill">
        <h4>Vorlage ausfüllen</h4>
        <p class="field-help">Wähle, wie du das Formular vorbefüllen möchtest – alles bleibt danach änderbar.</p>
        <div class="cap-fill-modes" role="radiogroup" aria-label="Vorlage ausfüllen">
          ${radioOption('example', 'Beispiel der Vorlage', hasExamples)}
          ${radioOption('assist', 'Mit der KI vorschlagen', hasAssist)}
          ${radioOption('self', 'Selbst entwerfen', true)}
        </div>
        ${exampleBlock}
        ${assistBlock}
        ${selfBlock}
      </div>`
    : '';
  const functionSection = hasFunctionChoice
    ? `<h4>Funktionen</h4>
      <div id="cap-functions" class="cap-rules">
        ${functions.map((fn) => `<div class="cap-rule">
          <label class="pkg-check"><input type="checkbox" data-fn-check="${esc(fn.name)}" checked> ${esc(fn.name)}</label>
          ${fn.description ? `<span class="field-help">${esc(fn.description)}</span>` : ''}
        </div>`).join('')}
      </div>`
    : '';
  const html = `
    ${templateHeadHtml(cfg, { name: templateName, version: templateVersion })}
    ${prefillSection}
    <div class="field">
      <div class="field-head"><label for="cap-title">Titel</label></div>
      <input id="cap-title" type="text" value="" placeholder="z. B. Wetter Berlin">
      <div class="field-help">So heißt die Fähigkeit in der Übersicht. Der Titel wird einmal in einen festen Namen umgewandelt, der beim späteren Umbenennen bleibt.</div>
    </div>
    ${functionSection}
    <h4>Fragen der Vorlage</h4>
    ${params.length
      ? `<div class="form-grid">${paramForm({ params }, cfg.values ?? {}, { allowPrivate: [], assistCommandNote: assistSupported(cfg) })}</div>`
      : '<p class="field-help">Diese Vorlage stellt keine Fragen.</p>'}
    ${guideHtml(cfg.guide)}
    <h4>Regeln</h4>
    <p class="field-help">${esc(RULES_INTRO)}</p>
    <div id="cap-rules-form">${rulesFormHtml(templateRules, undefined, { hasRuleActions, ruleDefaults })}</div>
    <div id="cap-preview" class="pkg-dialog-section"></div>
    <div class="pkg-dialog-actions">
      <button id="cap-preview-go" class="btn" type="button">Vorschau</button>
      <button id="cap-create-go" class="btn primary" type="button">Fähigkeit anlegen</button>
    </div>
    <div id="cap-create-status" class="field-help"></div>`;
  showCapDialog(`Neue Fähigkeit aus „${templateName}“`, html);
  bindShellToggle(body);
  const assist = bindAssist(body, { templateId, cfg, params, functions, examples, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions });
  bindCreateForm(body, { params, functions, examples, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions, assist, fallbackValues: cfg.values ?? {} });
  const handle = (doCreate) => () => handleCreate(body, templateId, templateRules, doCreate, { functions, hasFunctionChoice, ruleDefaults });
  body.querySelector('#cap-preview-go')?.addEventListener('click', handle(false));
  body.querySelector('#cap-create-go')?.addEventListener('click', handle(true));
}

function applyCreateFormState(body, state, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions }) {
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
  const rulesForm = body.querySelector('#cap-rules-form');
  if (rulesForm) {
    rulesForm.innerHTML = rulesFormHtml(templateRules, state.rules, { hasRuleActions, ruleDefaults });
    bindShellToggle(body);
  }
  syncParamVisibility(body, params ?? [], functions ?? [], hasFunctionChoice === true);
}

function clearCreatePreview(body) {
  const previewEl = body.querySelector('#cap-preview');
  if (previewEl) previewEl.innerHTML = '';
  if (capState.dialog) {
    capState.dialog.dangerSig = null;
    capState.dialog.dangerAck = false;
    capState.dialog.similarSig = null;
    capState.dialog.similarAck = false;
    capState.dialog.previewModel = null;
  }
}

function collectAssistFields(body, fieldKeys = ['title', 'description', 'command', 'triggers']) {
  const fields = {};
  for (const key of fieldKeys) {
    const selector = key === 'title' ? '#cap-title' : `[data-param="${key}"]`;
    fields[key] = String(body.querySelector(selector)?.value ?? '');
  }
  return fields;
}

// Aktuelle Formularwerte (ohne Secrets) als Fallback fuer die
// Beispielauswahl; fehlende Felder fallen auf die Paketwerte zurueck,
// explizit leere einzeilige Felder bleiben erhalten.
function collectFormFallbackValues(body, params, baseValues = {}) {
  const merged = {};
  for (const [key, value] of Object.entries(baseValues ?? {})) {
    if (typeof value === 'string' ? value !== '' : value !== undefined && value !== null) merged[key] = value;
  }
  const form = {};
  for (const input of body.querySelectorAll('[data-param]')) {
    const key = input.dataset?.param;
    if (!key) continue;
    const value = String(input.value ?? '');
    if (String(input.tagName ?? '').toLowerCase() === 'textarea' && value === '') continue;
    form[key] = value;
  }
  for (const p of params ?? []) {
    const key = String(p?.key ?? '');
    if (!key) continue;
    if (p?.type === 'password' || p?.secret === true) {
      delete merged[key];
      continue;
    }
    if (Object.hasOwn(form, key)) merged[key] = form[key];
  }
  return merged;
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
  const fields = assistFields(cfg);
  const fieldKeys = fields.map((field) => field.key);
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
  const blocked = assistBlocked(cfg);

  const setCommandNote = (visible) => {
    const note = body.querySelector('#cap-assist-command-note');
    if (note) note.hidden = !visible;
  };
  const setStatus = (text, isError = false) => {
    if (!statusEl) return;
    statusEl.textContent = text;
    if (typeof statusEl.classList?.toggle === 'function') statusEl.classList.toggle('error-text', isError);
  };
  const refreshNotes = () => {
    const notesEl = resultEl?.querySelector('#cap-assist-notes');
    if (!notesEl) return;
    notesEl.innerHTML = assistCardNotesHtml({
      overwritten: assistOverwrittenFields(collect(), capState.dialog?.assistSuggestion ?? undefined, { fields }),
      resetExample: Boolean(capState.dialog?.exampleId),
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
    if (dialogNow.exampleId) {
      const fallbackValues = collectFormFallbackValues(body, params, {});
      const state = exampleFormState({ params, functions, templateRules, ruleDefaults, example: null, fallbackValues, preserveEmptyFallback: true });
      applyCreateFormState(body, state, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions });
      const select = body.querySelector('[data-example-select]');
      if (select) select.value = '';
      const desc = body.querySelector('#cap-example-desc');
      if (desc) desc.textContent = '';
      dialogNow.exampleId = '';
    }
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
    clearCreatePreview(body);
    dialogNow.dirty = true;
    dialogNow.assistSuggestion = null;
    const note = body.querySelector('#cap-assist-command-note');
    dialogNow.assistCommandUnverified = Boolean(note);
    setCommandNote(Boolean(note));
    if (resultEl) resultEl.innerHTML = '';
    setStatus('Vorschlag übernommen.');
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
      setStatus(ASSIST_WISH_EMPTY_ERROR, true);
      return;
    }
    if (wish.length > ASSIST_WISH_MAX_LENGTH) {
      setStatus(ASSIST_WISH_TOO_LONG_ERROR, true);
      return;
    }
    const current = dialog.assistSuggestion
      ? assistApplyValues(dialog.assistSuggestion, { fields })
      : collect();
    const requestBody = buildAssistRequest({ templateId, wish, current, fields });
    const dialogRef = dialog;
    const epoch = dialogRef.assistModeEpoch ?? 0;
    dialogRef.assistBusy = true;
    if (goBtn) {
      goBtn.disabled = true;
      goBtn.textContent = 'Wird erzeugt …';
    }
    setStatus('Wird erzeugt … (bis zu 60 s)');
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
          overwritten: assistOverwrittenFields(collect(), dialogRef.assistSuggestion ?? undefined, { fields }),
          exampleSelected: Boolean(dialogRef.exampleId),
        });
        resultEl.querySelector('#cap-assist-apply')?.addEventListener('click', () => {
          applySuggestion(dialogRef.assistSuggestion);
        });
        resultEl.querySelector('#cap-assist-discard')?.addEventListener('click', discardSuggestion);
      }
    } catch (e) {
      if (capState.dialog !== dialogRef || dialogRef.templateId !== templateId) return;
      if ((dialogRef.assistModeEpoch ?? 0) !== epoch) return;
      dialogRef.assistUsed = true;
      const message = String(e?.data?.error ?? e?.message ?? '').trim() || 'Vorschlag konnte nicht erzeugt werden.';
      setStatus(message, true);
    } finally {
      dialogRef.assistBusy = false;
      if (capState.dialog === dialogRef && dialogRef.templateId === templateId && goBtn) {
        goBtn.disabled = blocked;
        goBtn.textContent = dialogRef.assistUsed ? 'Neu vorschlagen' : 'Vorschlag erzeugen';
      }
    }
  };

  goBtn?.addEventListener('click', runAssist);
  return { refreshNotes, onCommandChanged, onExampleChanged, discardSuggestion };
}

// Radio-Gruppe im Abschnitt „Vorlage ausfüllen“: blendet nur die Panels ein/aus
// und leert keine Felder, Vorschau oder Bestätigungen.
function bindFillModes(body, ctx = {}) {
  const { assist } = ctx;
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
  for (const radio of radios) {
    radio.addEventListener('change', () => {
      const mode = radio.dataset.fillMode ?? null;
      if (capState.dialog) capState.dialog.fillMode = mode;
      sync(mode);
      if (mode !== 'assist') assist?.discardSuggestion?.();
    });
  }
}

function inFillModeTarget(target) {
  if (target?.dataset?.fillMode !== undefined) return true;
  return typeof target?.closest === 'function' && Boolean(target.closest('.cap-fill-modes'));
}

function bindCreateForm(body, ctx) {
  const { params, functions, examples, templateRules, ruleDefaults, hasFunctionChoice, hasRuleActions, assist, fallbackValues = {} } = ctx;
  const dialog = capState.dialog;
  if (dialog) {
    dialog.dirty = false;
    dialog.exampleId = '';
    dialog.dangerSig = null;
    dialog.dangerAck = false;
    dialog.similarSig = null;
    dialog.similarAck = false;
    dialog.previewModel = null;
  }
  const syncParams = (opts) => syncParamVisibility(body, params, functions, hasFunctionChoice, opts);
  syncParams();
  bindFillModes(body, { assist });
  for (const cb of body.querySelectorAll('[data-fn-check]')) {
    cb.addEventListener('change', syncParams);
  }
  const select = body.querySelector('[data-example-select]');
  if (select) {
    const describe = (id) => {
      const ex = examples.find((e) => e.id === id) ?? null;
      const desc = body.querySelector('#cap-example-desc');
      if (!desc) return;
      desc.textContent = ex
        ? [ex.description, 'Beispiel – vor dem Anlegen prüfen'].filter(Boolean).join(' · ')
        : '';
    };
    select.addEventListener('change', () => {
      const prev = capState.dialog?.exampleId ?? '';
      const nextId = select.value ?? '';
      if (nextId === prev) return;
      if (capState.dialog?.dirty && !confirm('Eigene Änderungen verwerfen und das Beispiel wechseln?')) {
        select.value = prev;
        return;
      }
      const ex = examples.find((e) => e.id === nextId) ?? null;
      const exampleFallback = ex ? collectFormFallbackValues(body, params, fallbackValues) : fallbackValues;
      const state = exampleFormState({
        params,
        functions,
        templateRules,
        ruleDefaults,
        example: ex,
        fallbackValues: exampleFallback,
        preserveEmptyFallback: Boolean(ex),
      });
      applyCreateFormState(body, state, { templateRules, ruleDefaults, params, functions, hasFunctionChoice, hasRuleActions });
      syncParams();
      clearCreatePreview(body);
      if (capState.dialog) {
        capState.dialog.exampleId = nextId;
        capState.dialog.dirty = false;
        capState.dialog.dangerSig = null;
        capState.dialog.dangerAck = false;
      }
      describe(nextId);
      assist?.discardSuggestion?.();
      assist?.onExampleChanged?.();
    });
    describe('');
  }
  const onFormChange = (e) => {
    if (!dialog || capState.dialog !== dialog) return;
    const target = e.target;
    if (inAssistTarget(target) || inFillModeTarget(target)) return;
    if (target?.dataset?.testrunQuestion !== undefined) return;
    normalizeSingleLineField(target);
    if (target?.dataset?.ruleMode !== undefined && e?.type !== 'input') {
      const revealHybrid = target.dataset.ruleMode === 'hybrid' && target.checked === true;
      syncParams({ revealModeHybrid: revealHybrid });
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
    parts.push(`<h4>Bitte prüfen</h4><ul class="pkg-items-list">${errors.map((e) => `<li class="error-text">${esc(e)}</li>`).join('')}</ul>`);
  } else {
    const lines = previewCreateLines(model);
    parts.push(`<h4>Das entsteht</h4>${lines.length
      ? `<ul class="pkg-items-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
      : '<p class="field-help">Es entstehen keine Funktionen oder Vorgänge.</p>'}`);
  }
  if ((model.similar ?? []).length) {
    parts.push(`<h4 class="pkg-danger">Ähnliche Einträge</h4><ul class="pkg-items-list">${model.similar.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`);
  }
  const commands = model.commands ?? [];
  if (model.dangerous || commands.length) {
    parts.push(commandRiskHtml({ commands, reasons: model.dangerousItems, ackId: 'cap-danger-ack' }));
  } else if ((model.dangerousItems ?? []).length) {
    parts.push(`<h4>Hinweis</h4><ul class="pkg-items-list">${model.dangerousItems.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`);
  }
  parts.push(testRunSectionHtml(model));
  if ((model.infoItems ?? []).length) {
    parts.push(`<p class="field-help">${model.infoItems.map((s) => esc(s)).join(' · ')}</p>`);
  }
  parts.push(`<label class="pkg-check${model.needsConfirm && model.ok ? '' : ' hidden'}"><input id="cap-similar-ack" type="checkbox"> Namen sind sich ähnlich — ich möchte trotzdem anlegen.</label>`);
  if (model.needsConfirm && !model.ok) {
    parts.push('<p class="pkg-check field-help">Bestätigungshaken nicht nötig: Die Anlage ist so nicht möglich.</p>');
  }
  el.innerHTML = parts.join('');
}

function collectCreateForm(body, templateId, templateRules, ctx = {}) {
  const raw = collectRulesSelection(body);
  const rulesError = rulesSelectionError(templateRules, raw);
  if (rulesError) return { error: rulesError };
  const rules = clampRulesToTemplate(templateRules, raw, ctx.ruleDefaults);
  if (!shellAckSatisfied(body, rules)) return { error: 'Bitte das Risiko für Kommando/Shell bestätigen.' };
  const title = String(body.querySelector('#cap-title')?.value ?? '');
  if (!title.trim()) return { error: 'Bitte einen Titel angeben.' };
  const ack = body.querySelector('#cap-similar-ack');
  const functions = ctx.hasFunctionChoice ? collectFunctions(body) : undefined;
  const payload = buildCapabilityCreateBody({
    templateId,
    title,
    params: collectParams(body),
    rules,
    functions,
    allowPrivate: collectAllowPrivate(body),
    confirmSimilar: ack ? ack.checked === true : false,
  });
  return { payload, rules };
}

function commandSignature(model) {
  return capabilityAckSignature(model);
}

function syncTestRunState(root) {
  if (!root) return;
  const ack = root.querySelector('#cap-danger-ack');
  const enabled = ack ? ack.checked === true : false;
  for (const btn of root.querySelectorAll('[data-test-run]')) {
    if (btn.dataset?.running === '1') continue;
    btn.disabled = !enabled;
  }
  const hint = root.querySelector('#cap-testrun-hint');
  if (hint) hint.hidden = enabled;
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
    syncTestRunState(root);
  });
  syncTestRunState(root);
}

// Bindet die Testlauf-Knoepfe im Vorschau-Abschnitt: sendet den
// Vorschau-Payload plus dangerousAck und dem gewaehlten Server-Eintrag.
function bindTestRun(root, model, payload) {
  if (!root) return;
  const commands = model.commands ?? [];
  const isHybrid = Boolean(model?.hybrid);
  for (const btn of root.querySelectorAll('[data-test-run]')) {
    const index = Number(btn.dataset.testRun);
    const entry = commands[index];
    if (!entry) continue;
    const label = testRunButtonLabel(commands.length, entry.name, isHybrid);
    btn.addEventListener('click', async () => {
      const ack = root.querySelector('#cap-danger-ack');
      if (!(ack && ack.checked === true)) return;
      const resultEl = root.querySelector('#cap-testrun-result');
      btn.disabled = true;
      btn.dataset.running = '1';
      btn.textContent = 'Wird ausgeführt …';
      try {
        const questionInput = root.querySelector('#cap-testrun-question');
        const testQuestion = questionInput ? String(questionInput.value ?? '').trim() : '';
        const runBody = { ...payload, dangerousAck: true, run: { name: entry.name, command: entry.command } };
        if (isHybrid) {
          runBody.formulateHybrid = true;
          if (testQuestion) runBody.testQuestion = testQuestion;
        }
        const result = await api('/capabilities/preview/run', { method: 'POST', body: runBody });
        if (resultEl) resultEl.innerHTML = testRunResultHtml(result);
      } catch (e) {
        const status = e?.status;
        const detail = String(e?.data?.error ?? e?.message ?? '').trim();
        const message = status === 409 ? 'Bitte Vorschau erneut ausführen.' : detail || 'Testlauf fehlgeschlagen.';
        if (resultEl) {
          resultEl.innerHTML = testRunResultHtml({ httpError: true, command: entry.command, error: message });
        }
      } finally {
        delete btn.dataset.running;
        btn.textContent = label;
        btn.disabled = true;
        syncTestRunState(root);
      }
    });
  }
  syncTestRunState(root);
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

async function handleCreate(body, templateId, templateRules, doCreate, ctx = {}) {
  const previewEl = body.querySelector('#cap-preview');
  const status = body.querySelector('#cap-create-status');
  const collected = collectCreateForm(body, templateId, templateRules, ctx);
  if (collected.error) {
    if (status) status.textContent = collected.error;
    return;
  }
  const payload = collected.payload;
  const btn = body.querySelector(doCreate ? '#cap-create-go' : '#cap-preview-go');
  const cachedModel = doCreate && capState.dialog?.previewModel && previewEl?.innerHTML
    ? capState.dialog.previewModel
    : null;
  if (btn) btn.disabled = true;
  if (status) status.textContent = '';
  try {
    let model = cachedModel;
    if (!model) {
      const preview = await api('/capabilities/preview', { method: 'POST', body: payload });
      model = capabilityPreviewModel(preview);
      renderPreviewPreview(previewEl, model);
      bindCreateDangerAck(previewEl, commandSignature(model));
      bindCreateSimilarAck(previewEl, similarSignature(model));
      bindTestRun(previewEl, model, payload);
      if (capState.dialog) capState.dialog.previewModel = model;
    }
    if (!model.ok) {
      if (status) status.textContent = 'Bitte die Hinweise unter „Bitte prüfen“ beachten.';
      return;
    }
    if (!doCreate) return;
    const ack = previewEl?.querySelector('#cap-similar-ack');
    if (!confirmSimilarSatisfied(model.needsConfirm, ack ? ack.checked === true : false)) {
      if (status) status.textContent = 'Es gibt ähnliche Einträge — bitte den Bestätigungshaken setzen und erneut anlegen.';
      return;
    }
    if (model.dangerous) {
      const dangerAck = previewEl?.querySelector('#cap-danger-ack');
      if (!(dangerAck && dangerAck.checked === true)) {
        const warn = (model.commands ?? []).length
          ? 'Bitte die Warnung zum Shell-Befehl lesen und bestätigen.'
          : 'Bitte die Warnung lesen und bestätigen.';
        if (status) status.textContent = warn;
        return;
      }
    }
    const createBody = model.dangerous ? { ...payload, dangerousAck: true } : payload;
    const res = await api('/capabilities', { method: 'POST', body: createBody });
    alert(`Fähigkeit „${res?.title ?? payload.title}“ angelegt.`);
    closeCapDialog();
    await loadCapabilities();
  } catch (e) {
    const data = e?.data;
    if (capState.dialog) capState.dialog.previewModel = null;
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
      if (status) status.textContent = data?.error ?? 'Bestätigung erforderlich (dangerous_ack).';
      return;
    }
    if (data && (data.similar || data.exact)) {
      const model = capabilityPreviewModel({
        ok: false,
        errors: [data.error ?? e.message],
        similar: data.similar,
        confirmRequired: Boolean(data.similar?.length),
      });
      renderPreviewPreview(previewEl, model);
    }
    if (status) status.textContent = data?.error ?? e.message;
  } finally {
    if (btn) btn.disabled = false;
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
  showCapDialog(cap.title ?? id, '<div class="field-help">Lade Fähigkeit …</div>');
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
  const currentRules = cap.rules ?? DEFAULT_RULES;
  const templateTitle = cap.template_title ?? cfg.template_id ?? 'ohne Vorlage';
  const attentionHtml = attention
    ? `<div class="error-text pkg-danger">Diese Fähigkeit bitte prüfen: Ein verwendeter Treiber wurde geändert oder deaktiviert.
        <div class="pkg-dialog-actions"><button id="cap-ack" class="btn small" type="button">Erledigt</button></div>
      </div>`
    : '';
  const html = `
    <div class="pkg-dialog-meta">
      <span class="pkg-state">${enabled ? 'Aktiv' : 'Deaktiviert'}</span>
      <span class="chip kind-template">Vorlage: ${esc(templateTitle)}</span>
    </div>
    ${templateHeadHtml(cfg)}
    ${attentionHtml}
    <div class="field">
      <div class="field-head"><label for="cap-edit-title">Titel</label></div>
      <input id="cap-edit-title" type="text" value="${esc(cap.title ?? cfg.title ?? id)}">
      <div class="field-help">Umbenennen ändert nur den sichtbaren Titel; der feste Name bleibt unverändert.</div>
    </div>
    ${capabilityQuestionsHtml(cfg)}
    <div id="cap-command-warning"></div>
    ${guideHtml(cfg.guide)}
    <h4>Regeln</h4>
    <p class="field-help">${esc(RULES_INTRO)}</p>
    <div class="cap-rules-now"><span class="field-help">Aktuell:</span>${rulesViewHtml(currentRules)}</div>
    <div id="cap-rules-form">${rulesFormHtml(templateRules, currentRules, { hasRuleActions })}</div>
    <div id="cap-edit-preview" class="pkg-dialog-section"></div>
    <div class="pkg-dialog-actions">
      <button id="cap-edit-save" class="btn primary" type="button">Speichern</button>
      <button id="cap-edit-expert" class="btn" type="button">Experten-Sicht</button>
      <button id="cap-edit-toggle" class="btn" type="button">${enabled ? 'Deaktivieren' : 'Aktivieren'}</button>
      <button id="cap-edit-remove" class="btn danger" type="button">Entfernen</button>
    </div>
    <div id="cap-edit-status" class="field-help"></div>`;
  showCapDialog(cap.title ?? id, html);
  bindShellToggle(body);
  const syncModeFields = (opts) => syncParamVisibility(body, params, [], false, opts);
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
    if (target?.dataset?.ruleMode !== undefined && e?.type !== 'input') {
      const revealHybrid = target.dataset.ruleMode === 'hybrid' && target.checked === true;
      syncModeFields({ revealModeHybrid: revealHybrid });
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
    const raw = collectRulesSelection(body);
    const rulesError = rulesSelectionError(templateRules, raw);
    if (rulesError) { if (status) status.textContent = rulesError; return; }
    const rules = clampRulesToTemplate(templateRules, raw);
    if (!shellAckSatisfied(body, rules)) {
      if (status) status.textContent = 'Bitte das Risiko für Kommando/Shell bestätigen.';
      return;
    }
    const title = String(body.querySelector('#cap-edit-title')?.value ?? '');
    if (!title.trim()) { if (status) status.textContent = 'Bitte einen Titel angeben.'; return; }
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
      alert('Fähigkeit gespeichert.');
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
        if (status) status.textContent = 'Die Änderung muss bestätigt werden — bitte die Warnung alt → neu bestätigen und erneut speichern.';
        return;
      }
      const previewEl = body.querySelector('#cap-edit-preview');
      if (previewEl && data && data.similar?.length) {
        previewEl.innerHTML = `<h4 class="pkg-danger">Ähnliche Einträge</h4>
          <ul class="pkg-items-list">${similarHints(data.similar).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
          <label class="pkg-check"><input id="cap-similar-ack" type="checkbox"> Namen sind sich ähnlich — ich möchte trotzdem so nennen.</label>`;
      }
      if (status) status.textContent = data?.error ?? e.message;
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  body.querySelector('#cap-edit-toggle')?.addEventListener('click', async () => {
    const status = body.querySelector('#cap-edit-status');
    const next = !enabled;
    if (!next && !confirm(`Fähigkeit „${cap.title ?? id}“ deaktivieren? Sie bleibt gespeichert und wird vom Assistenten nicht mehr benutzt; Aktivieren ist ein Klick.`)) return;
    try {
      await api(`/packages/${encodeURIComponent(id)}/enabled`, { method: 'PATCH', body: { enabled: next } });
      alert(next ? 'Fähigkeit wieder aktiviert.' : 'Fähigkeit deaktiviert. Sie bleibt gespeichert.');
      closeCapDialog();
      await loadCapabilities();
    } catch (e) {
      if (status) status.textContent = e.message;
    }
  });

  body.querySelector('#cap-edit-remove')?.addEventListener('click', async () => {
    const status = body.querySelector('#cap-edit-status');
    const message = `Fähigkeit „${cap.title ?? id}“ endgültig entfernen?\n\nDie Vorlage bleibt installiert. Die Fähigkeit wird samt ihren Elementen gelöscht; der Rückweg ist die Sicherung. Lokal geänderte Elemente bleiben erhalten und werden danach gemeldet.`;
    if (!confirm(message)) return;
    try {
      const r = await api(`/packages/${encodeURIComponent(id)}/uninstall`, { method: 'POST' });
      const parts = [];
      if (r.report?.removed?.length) parts.push('Entfernt: ' + r.report.removed.join(', '));
      if (r.report?.kept?.length) parts.push('Lokal geändert, deshalb behalten: ' + r.report.kept.join(', '));
      alert(parts.join('\n') || 'Fähigkeit entfernt.');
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
