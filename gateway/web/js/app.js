import { $, api, esc, token, logout, brandTitle, readStoredUiLanguage, writeStoredUiLanguage, normalizeUiLanguage, uiLanguageChanged, resolveUiLanguageSave, createLatestLoader } from './lib.js';
import { t, setUiLanguage, applyI18n } from './i18n.js';
import { loadMaintenance, setTestPackageHandler, setBootstrapRefreshHandler, getPackageForTest } from './packages.js';
import { loadCapabilities } from './capabilities.js';
import { actionSaveErrorText } from './packages-view.js';
import { loadLogs } from './logs.js';
import { initMonitor, testInMonitor, testPackage, sendTest, refreshMonitorView } from './monitor.js';

import { state } from './state.js';
import { renderIndexes, openIndexEditor, saveIndexUi, deleteIndexUi, previewIndex } from './indexes.js';
import { renderServers, toggleMcpTransportFields, openServerEditor, saveServer, healthServer, deleteServer, setServerContext } from './servers.js';
import { setExpertContext } from './expert.js';
import { expertGroupOpenState, expertTargetExists, formatExpertHash, parseExpertHash } from './expert-view.js';
import { llmStatusLabel, llmStatusSymbol, llmStatusTone, llmStatusHint, llmTaskRows, llmTaskSummary, llmCheckMeta } from './llm-check-view.js';
import { prefillArgs, parseArgsJson, previewHtml } from './function-test.js';


function applyBrand() {
  const title = brandTitle(state.bootstrap.settings);
  const el = $('brand');
  if (el) el.textContent = title;
  document.title = t('app.documentTitle', { title });
}

function reloadPage() {
  if (typeof window !== 'undefined' && window.location && typeof window.location.reload === 'function') {
    window.location.reload();
  }
}

// Serverwert aus /bootstrap ist autoritativ; Fallback der i18n-Schicht ist de.
function applyUiLanguageFromSettings(settings) {
  const language = setUiLanguage(normalizeUiLanguage(settings?.ui_language));
  writeStoredUiLanguage(language);
  applyI18n(document);
}

function renderPromptHelp() {
  const help = $('prompt-help');
  if (help) help.textContent = t('prompt.help');
  const btn = $('prompt-help-btn');
  if (btn) {
    btn.setAttribute('data-help', t('prompt.help'));
    btn.setAttribute('aria-label', t('prompt.helpLabel'));
  }
}

const runBootstrapLoad = createLatestLoader({
  load: () => api('/bootstrap'),
  apply: (bootstrap) => {
    state.bootstrap = bootstrap;
    applyUiLanguageFromSettings(state.bootstrap.settings);
    applyBrand();
    renderPromptHelp();
    renderSettings();
    renderPromptKeys();
    renderActions();
    renderFunctions();
    renderIndexes();
    renderServers();
    void loadLlmCheck();
    const version = state.bootstrap.version;
    if (typeof version === 'string' && version) $('app-version').textContent = t('app.version', { version });
  },
  onError: (e) => {
    alert(t('app.bootstrapFailed', { message: e.message }));
  },
});

async function loadBootstrap() {
  await runBootstrapLoad();
}

function replaceHash(hash) {
  if (typeof window === 'undefined' || !window.history || typeof window.history.replaceState !== 'function') return;
  if (window.location.hash === hash) return;
  window.history.replaceState(null, '', hash || `${window.location.pathname}${window.location.search}`);
}

function showExpertTargetHint(message) {
  const el = $('expert-target-hint');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

function showTab(name, opts = {}) {
  const { reload = true, updateHash = true } = opts;
  const expertGroup = $('nav-expert-group');
  if (expertGroup && expertGroupOpenState(name, expertGroup.open)) expertGroup.open = true;
  document.querySelectorAll('.sidebar nav a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
  const titleKeys = { settings: 'app.tab.settings', 'settings-advanced': 'app.tab.settingsAdvanced', monitor: 'app.tab.monitor', actions: 'app.tab.actions', functions: 'app.tab.functions', indexes: 'app.tab.indexes', mcp: 'app.tab.mcp', maintenance: 'app.tab.maintenance', capabilities: 'app.tab.capabilities', logs: 'app.tab.logs' };
  const titleKey = titleKeys[name];
  $('tab-title').textContent = titleKey ? t(titleKey) : '';
  showExpertTargetHint('');
  // Manueller Tab-Wechsel setzt den Hash ohne alte Ref, damit sie nicht klebt.
  if (updateHash) replaceHash(`#tab=${name}`);
  if (!reload) return Promise.resolve();
  // Sicht beim Wechsel immer frisch aus dem Backend laden - sonst sind
  // Aenderungen (z. B. durch Pakete) erst nach manuellem Browser-Reload sichtbar.
  if (name === 'logs') return loadLogs();
  if (name === 'maintenance') return loadMaintenance();
  if (name === 'capabilities') return loadCapabilities();
  if (name !== 'monitor') return loadBootstrap();
  return Promise.resolve();
}

const SETTINGS_FIELDS = [
  {
    key: 'assistant_name',
    get label() { return t('settings.field.assistant_name.label'); },
    section: 'basic',
    type: 'text',
    get help() { return t('settings.field.assistant_name.help'); },
  },
  {
    key: 'assistant_language',
    get label() { return t('settings.field.assistant_language.label'); },
    section: 'basic',
    type: 'select',
    options: [['de', 'Deutsch'], ['en', 'English']],
    get help() { return t('settings.field.assistant_language.help'); },
  },
  {
    key: 'ui_language',
    get label() { return t('settings.field.ui_language.label'); },
    section: 'basic',
    type: 'select',
    options: [['de', 'Deutsch'], ['en', 'English']],
    get help() { return t('settings.field.ui_language.help'); },
  },
  {
    key: 'display_title',
    get label() { return t('settings.field.display_title.label'); },
    section: 'basic',
    type: 'text',
    get help() { return t('settings.field.display_title.help'); },
  },
  {
    key: 'fuzzy_global',
    get label() { return t('settings.field.fuzzy_global.label'); },
    section: 'basic',
    type: 'select',
    get options() {
      return [['1', t('settings.field.fuzzy_global.option.on')], ['0', t('settings.field.fuzzy_global.option.off')]];
    },
    get help() { return t('settings.field.fuzzy_global.help'); },
  },
  {
    key: 'session_followup',
    get label() { return t('settings.field.session_followup.label'); },
    section: 'basic',
    type: 'select',
    get options() {
      return [['yes', t('common.yes')], ['no', t('common.no')], ['llm', t('settings.field.session_followup.option.llm')]];
    },
    aliases: { '0': 'no', beides: 'llm', keyword: 'yes' },
    get help() { return t('settings.field.session_followup.help'); },
  },
  {
    key: 'memory_turns',
    get label() { return t('settings.field.memory_turns.label'); },
    section: 'basic',
    type: 'number',
    get help() { return t('settings.field.memory_turns.help'); },
  },
  {
    key: 'memory_minutes',
    get label() { return t('settings.field.memory_minutes.label'); },
    section: 'basic',
    type: 'number',
    get help() { return t('settings.field.memory_minutes.help'); },
  },
  {
    key: 'registry_language',
    get label() { return t('settings.field.registry_language.label'); },
    section: 'advanced',
    type: 'select',
    options: [['de', 'Deutsch'], ['en', 'English']],
    get help() { return t('settings.field.registry_language.help'); },
  },
  {
    key: 'llm_max_tokens',
    get label() { return t('settings.field.llm_max_tokens.label'); },
    section: 'advanced',
    type: 'number',
    get help() { return t('settings.field.llm_max_tokens.help'); },
  },
  {
    key: 'llm_reasoning_effort',
    get label() { return t('settings.field.llm_reasoning_effort.label'); },
    section: 'advanced',
    type: 'text',
    get help() { return t('settings.field.llm_reasoning_effort.help'); },
  },
  {
    key: 'max_tool_iterations',
    get label() { return t('settings.field.max_tool_iterations.label'); },
    section: 'advanced',
    type: 'number',
    get help() { return t('settings.field.max_tool_iterations.help'); },
  },
  {
    key: 'tool_deadline_ms',
    get label() { return t('settings.field.tool_deadline_ms.label'); },
    section: 'advanced',
    type: 'number',
    get help() { return t('settings.field.tool_deadline_ms.help'); },
  },
  {
    key: 'agent_tool_limit',
    get label() { return t('settings.field.agent_tool_limit.label'); },
    section: 'advanced',
    type: 'number',
    get help() { return t('settings.field.agent_tool_limit.help'); },
  },
  {
    key: 'agent_tools',
    get label() { return t('settings.field.agent_tools.label'); },
    section: 'advanced',
    type: 'tools',
    span: true,
    get help() { return t('settings.field.agent_tools.help'); },
  },
  {
    key: 'http_headers',
    get label() { return t('settings.field.http_headers.label'); },
    section: 'advanced',
    type: 'secret',
    span: true,
    rows: 3,
    get help() { return t('settings.field.http_headers.help'); },
  },
  {
    key: 'http_private_allow',
    get label() { return t('settings.field.http_private_allow.label'); },
    section: 'advanced',
    type: 'text',
    get help() { return t('settings.field.http_private_allow.help'); },
  },
  {
    key: 'http_timeout_ms',
    get label() { return t('settings.field.http_timeout_ms.label'); },
    section: 'advanced',
    type: 'number',
    get help() { return t('settings.field.http_timeout_ms.help'); },
  },
  {
    key: 'http_body_cap',
    get label() { return t('settings.field.http_body_cap.label'); },
    section: 'advanced',
    type: 'number',
    get help() { return t('settings.field.http_body_cap.help'); },
  },
  {
    key: 'debug_logging',
    get label() { return t('settings.field.debug_logging.label'); },
    section: 'advanced',
    type: 'select',
    get options() {
      return [['0', t('settings.field.debug_logging.option.off')], ['1', t('settings.field.debug_logging.option.on')]];
    },
    get help() { return t('settings.field.debug_logging.help'); },
  },
  {
    key: 'session_keywords',
    get label() { return t('settings.field.session_keywords.label'); },
    section: 'advanced',
    type: 'textarea',
    span: true,
    rows: 3,
    get help() { return t('settings.field.session_keywords.help'); },
  },
];

const SETTINGS_FORMS = {
  basic: 'settings-form-basic',
  advanced: 'settings-form-advanced',
};

function settingsFieldsFor(section) {
  return SETTINGS_FIELDS.filter((f) => f.section === section);
}

function renderSettings() {
  const known = new Set(SETTINGS_FIELDS.map((f) => f.key));
  for (const [section, formId] of Object.entries(SETTINGS_FORMS)) {
    const form = $(formId);
    if (!form) continue;
    form.innerHTML = '';
    // Bekannte Felder immer zeigen (auch ohne DB-Zeile): leer = Default.
    for (const field of settingsFieldsFor(section)) {
      form.append(buildSettingField(field));
    }
    if (section === 'advanced') {
      for (const key of Object.keys(state.bootstrap.settings)) {
        if (key === 'entity_index' || key.startsWith('entity_index_')) continue;
        if (key === 'llm_check_result') continue;
        if (!known.has(key)) form.append(buildSettingField({ key, label: key, type: 'text', help: '', section }));
      }
    }
  }
  void loadSettingToolPickers();
}

function updateSettingToolsSummary(key, pickedCount, totalCount) {
  const sum = $(`settings-tools-summary-${key}`);
  if (!sum) return;
  sum.textContent = pickedCount
    ? t('app.tools.selectedSummary', { picked: pickedCount, total: totalCount })
    : t('app.tools.noneSelectedSummary');
}

async function loadSettingToolPickers() {
  for (const f of SETTINGS_FIELDS.filter((x) => x.type === 'tools')) {
    const listId = `settings-tools-${f.key}`;
    const list = $(listId);
    if (!list) continue;
    const current = String(state.bootstrap.settings[f.key] ?? '').trim();
    const sync = () => {
      const ctrl = document.querySelector(`#${SETTINGS_FORMS[f.section] ?? SETTINGS_FORMS.advanced} [data-key="${f.key}"]`);
      const picked = toolsFromList(listId);
      if (ctrl) ctrl.value = picked.join(', ');
      updateSettingToolsSummary(f.key, picked.length, list.querySelectorAll('input[type=checkbox]').length);
    };
    if (current.toLowerCase() === 'alle') {
      await loadToolPicker([], listId, sync);
      list.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = true; });
    } else {
      await loadToolPicker(current.split(',').map((x) => x.trim()).filter(Boolean), listId, sync);
    }
    sync();
  }
}

// Globales Hilfe-Overlay: klick auf einen "?..."-Button zeigt den Hilfetext
// als schwebendes Popup am Button (statt Text unter der Zeile, der Layout
// verschiebt). Quelle: data-help am Button, sonst das .field-help-Element
// im selben Feld, sonst das title-Attribut.
const helpPop = document.createElement('div');
helpPop.className = 'help-pop hidden';
helpPop.setAttribute('role', 'tooltip');
document.body.append(helpPop);
let helpAnchor = null;

function hideHelpPop() {
  helpPop.classList.add('hidden');
  helpAnchor = null;
}

function showHelpPop(btn) {
  const scope = btn.closest('.field') || btn.parentElement;
  const text =
    btn.getAttribute('data-help') ||
    scope?.querySelector('.field-help')?.textContent ||
    btn.getAttribute('title') ||
    '';
  if (!text.trim()) return;
  // Native <dialog>-Elemente liegen im Top-Layer; ein Popup am Body bliebe
  // dahinter. Deshalb an den aufrufenden Dialog haengen, sonst an den Body.
  const dialog = btn.closest('dialog');
  (dialog ?? document.body).append(helpPop);
  helpPop.textContent = text.trim();
  helpPop.classList.remove('hidden');
  const r = btn.getBoundingClientRect();
  const pw = helpPop.offsetWidth;
  const ph = helpPop.offsetHeight;
  const left = Math.min(Math.max(4, r.left), window.innerWidth - pw - 8);
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 8) top = Math.max(4, r.top - ph - 6);
  helpPop.style.left = `${Math.round(left)}px`;
  helpPop.style.top = `${Math.round(top)}px`;
}

document.addEventListener('click', (e) => {
  const btn = e.target instanceof Element ? e.target.closest('button.help') : null;
  if (btn) {
    if (helpAnchor === btn && !helpPop.classList.contains('hidden')) {
      hideHelpPop();
    } else {
      helpAnchor = btn;
      showHelpPop(btn);
    }
    e.stopPropagation();
    return;
  }
  if (!helpPop.contains(e.target)) hideHelpPop();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideHelpPop();
});
// Dialog schliesst (auch programmatisch): Popup verstecken, damit es beim
// naechsten Oeffnen nicht sichtbar nachhaengt.
document.addEventListener('close', hideHelpPop, true);
window.addEventListener('scroll', hideHelpPop, true);
window.addEventListener('resize', hideHelpPop);

// Native Browser-Tooltips (title) an Hilfe-Buttons abschalten: Text wandert
// nach data-help, damit ausschliesslich das Overlay zeigt.
for (const btn of document.querySelectorAll('button.help[title]')) {
  btn.setAttribute('data-help', btn.getAttribute('title') ?? '');
  btn.removeAttribute('title');
}

function buildSettingField(field) {
  const labelText = field.label;
  const helpTextValue = field.help;
  const wrap = document.createElement('div');
  wrap.className = 'field';
  if (field.span) wrap.classList.add('span-full');
  const head = document.createElement('div');
  head.className = 'field-head';
  const label = document.createElement('label');
  label.textContent = labelText;
  head.append(label);
  const controlValue = state.bootstrap.settings[field.key] ?? '';
  if (helpTextValue) {
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'help';
    help.textContent = '?';
    help.setAttribute('aria-label', t('app.helpFor', { label: labelText }));
    help.dataset.help = helpTextValue;
    head.append(help);
  }
  let control;
  const placeholder = state.bootstrap.settingDefaults?.[field.key] ?? '';
  if (field.type === 'tools') {
    control = document.createElement('input');
    control.type = 'text';
    control.value = String(controlValue);
    control.style.display = 'none';
    const summary = document.createElement('div');
    summary.className = 'field-help';
    summary.id = `settings-tools-summary-${field.key}`;
    const picker = document.createElement('div');
    picker.id = `settings-tools-${field.key}`;
    picker.className = 'tool-group';
    picker.style.marginTop = '0.4rem';
    picker.dataset.sync = field.key;
    wrap.append(head, control, summary, picker);
    return wrap;
  }
  if (field.type === 'select') {
    control = document.createElement('select');
    const raw = String(controlValue);
    const current = field.aliases?.[raw] ?? raw;
    for (const [value, text] of field.options) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = text;
      if (value === current) opt.selected = true;
      control.append(opt);
    }
  } else if (field.type === 'secret') {
    control = document.createElement('textarea');
    control.rows = field.rows ?? 3;
    // Der Wert kommt maskiert aus der API und wird nie ins Formular geschrieben.
    control.value = '';
    control.placeholder = state.bootstrap.settingSet?.[field.key]
      ? t('app.secretSetPlaceholder')
      : t('app.secretEmptyPlaceholder');
  } else if (field.type === 'textarea') {
    control = document.createElement('textarea');
    control.rows = field.rows ?? 8;
    control.value = controlValue;
    control.placeholder = placeholder ? t('app.emptyDefault', { value: placeholder }) : '';
  } else if (field.type === 'number') {
    control = document.createElement('input');
    control.type = 'number';
    control.value = controlValue;
    control.placeholder = placeholder;
  } else {
    control = document.createElement('input');
    control.type = 'text';
    control.value = controlValue;
    control.placeholder = placeholder ? t('app.emptyDefault', { value: placeholder }) : '';
  }
  control.dataset.key = field.key;
  wrap.append(head, control);
  if (helpTextValue) {
    const helpText = document.createElement('div');
    helpText.className = 'field-help hidden';
    helpText.textContent = helpTextValue;
    wrap.append(helpText);
  }
  return wrap;
}

function growPromptTextarea() {
  const ta = $('prompt-content');
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight + 4, 480)}px`;
}

function renderPromptKeys() {
  const select = $('prompt-key');
  const ta = $('prompt-content');
  select.innerHTML = '';
  for (const p of state.bootstrap.prompts) {
    const opt = document.createElement('option');
    opt.value = p.key;
    opt.textContent = p.key;
    select.append(opt);
  }
  select.onchange = () => {
    const p = state.bootstrap.prompts.find((x) => x.key === select.value);
    ta.value = p ? p.content : '';
    growPromptTextarea();
  };
  select.onchange();
  ta.addEventListener('input', growPromptTextarea);
}

function renderActions() {
  const tbody = $('actions-table').querySelector('tbody');
  tbody.innerHTML = '';
  for (const a of state.bootstrap.actions) {
    const tr = document.createElement('tr');
    const nameCell = document.createElement('td');
    nameCell.textContent = a.name;
    const modeCell = document.createElement('td');
    const modeBadge = document.createElement('span');
    modeBadge.className = 'badge';
    modeBadge.textContent = a.mode;
    const sideBadge = document.createElement('span');
    sideBadge.className = 'badge';
    const sideLabel = a.side_effect === 'read' ? t('app.action.sideEffect.read') : t('app.action.sideEffect.write');
    sideBadge.textContent = `${sideLabel}${a.confirm ? ` · ${t('app.action.confirmed')}` : ''}`;
    modeCell.append(modeBadge, document.createTextNode(' '), sideBadge);
    const triggerCell = document.createElement('td');
    triggerCell.textContent = (a.triggers ?? []).join(', ');
    const enabledCell = document.createElement('td');
    enabledCell.textContent = a.enabled ? '✔' : '✖';
    const actionsCell = document.createElement('td');
    actionsCell.className = 'actions';
    const testBtn = document.createElement('button');
    testBtn.className = 'btn small';
    testBtn.dataset.test = '';
    testBtn.title = t('app.action.testFirstTrigger');
    testBtn.textContent = t('app.test');
    testBtn.onclick = () => testInMonitor((a.triggers ?? [])[0] || a.name);
    const editBtn = document.createElement('button');
    editBtn.className = 'btn small';
    editBtn.textContent = t('app.edit');
    editBtn.onclick = () => openActionEditor(a.id);
    actionsCell.append(testBtn, editBtn);
    tr.append(nameCell, modeCell, triggerCell, enabledCell, actionsCell);
    tbody.append(tr);
  }
}

function toolsFromList(listId) {
  const checks = document.querySelectorAll(`#${listId} input[type=checkbox]:checked`);
  return Array.from(checks).map((c) => c.value);
}

function syncActionToolsInput() {
  const picked = toolsFromList('action-tools-list');
  $('action-tools').value = picked.join('\n');
  const sum = $('action-tools-summary');
  if (sum) {
    sum.textContent = picked.length
      ? t('app.action.toolsSelected', { count: picked.length })
      : t('app.action.toolsNone');
  }
}

async function loadToolPicker(selected, listId = 'action-tools-list', syncFn = syncActionToolsInput) {
  const list = $(listId);
  list.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'toolbar';
  bar.style.gap = '0.4rem';
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = 'btn small';
  allBtn.textContent = t('app.toolPicker.all');
  allBtn.onclick = () => { list.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = true; }); syncFn(); };
  const noneBtn = document.createElement('button');
  noneBtn.type = 'button';
  noneBtn.className = 'btn small';
  noneBtn.textContent = t('app.toolPicker.none');
  noneBtn.onclick = () => { list.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = false; }); syncFn(); };
  bar.append(allBtn, noneBtn);
  list.append(bar);
  const sel = new Set(selected ?? []);
  function group(label, names) {
    if (!names.length) return;
    const det = document.createElement('details');
    det.className = 'tool-group';
    const sum = document.createElement('summary');
    sum.textContent = `${label} (${names.length})`;
    det.append(sum);
    for (const name of names) {
      const lab = document.createElement('label');
      lab.className = 'check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = name;
      cb.checked = sel.has(name);
      cb.addEventListener('change', syncFn);
      lab.append(cb, ' ', name);
      det.append(lab);
    }
    list.append(det);
  }
  try {
    const info = await api('/tools');
    group(t('app.toolPicker.functionsGroup'), info.functions ?? []);
    for (const srv of info.mcp ?? []) group(`${srv.server} (MCP)`, srv.tools ?? []);
  } catch {
    // Tools nicht ladbar: Editor trotzdem nutzbar (dann manuell)
  }
}

function renderFunctions() {
  const tbody = $('functions-table').querySelector('tbody');
  tbody.innerHTML = '';
  for (const f of state.bootstrap.functions ?? []) {
    const tr = document.createElement('tr');
    const nameCell = document.createElement('td');
    const code = document.createElement('code');
    code.title = t('app.function.embedTitle', { name: f.name });
    code.textContent = f.name;
    nameCell.append(code);
    const descriptionCell = document.createElement('td');
    descriptionCell.textContent = f.description ?? '';
    const enabledCell = document.createElement('td');
    enabledCell.textContent = f.enabled ? '✔' : '✖';
    const actionsCell = document.createElement('td');
    actionsCell.className = 'actions';
    const editBtn = document.createElement('button');
    editBtn.className = 'btn small';
    editBtn.textContent = t('app.edit');
    editBtn.onclick = () => openFunctionEditor(f.id);
    actionsCell.append(editBtn);
    tr.append(nameCell, descriptionCell, enabledCell, actionsCell);
    tbody.append(tr);
  }
}

let currentFunctionParameters = null;

function openFunctionEditor(id, opts = {}) {
  const f = id ? (state.bootstrap.functions ?? []).find((x) => x.id === id) : null;
  currentFunctionParameters = f?.parameters ?? null;
  $('fn-editor').classList.remove('hidden');
  $('fn-preview-out').classList.add('hidden');
  $('fn-editor-title').textContent = f ? t('app.function.editTitle', { name: f.name }) : t('app.function.newTitle');
  $('fn-id').value = f?.id ?? '';
  $('fn-name').value = f?.name ?? '';
  $('fn-description').value = f?.description ?? '';
  $('fn-inventory-prompt').value = f?.inventory_prompt ?? '';
  $('fn-side-effect').value = f?.side_effect ?? 'write';
  $('fn-template').value = f?.template ?? '';
  $('fn-test-args').value = prefillArgs(f);
  $('fn-enabled').checked = f ? !!f.enabled : true;
  // Experten-Sprung ruft den Helper nach dem Hash-Update selbst auf.
  if (opts.reveal !== false) revealExpertEditor('fn-editor');
}

function functionPayload() {
  return {
    name: $('fn-name').value.trim(),
    description: $('fn-description').value.trim() || null,
    template: $('fn-template').value.trim(),
    parameters: currentFunctionParameters,
    inventory_prompt: $('fn-inventory-prompt').value.trim() || null,
    side_effect: $('fn-side-effect').value === 'read' ? 'read' : 'write',
    enabled: $('fn-enabled').checked,
  };
}

async function saveFunction() {
  try {
    const payload = functionPayload();
    const id = $('fn-id').value;
    if (id) await api(`/functions/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    else await api('/functions', { method: 'POST', body: JSON.stringify(payload) });
    await loadBootstrap();
    $('fn-editor').classList.add('hidden');
  } catch (e) {
    alert(t('app.saveFailed', { message: e.message }));
  }
}

async function deleteFunctionUi() {
  const id = $('fn-id').value;
  if (!id || !confirm(t('app.function.confirmDelete'))) return;
  await api(`/functions/${id}`, { method: 'DELETE' });
  await loadBootstrap();
  $('fn-editor').classList.add('hidden');
}

async function previewFunction() {
  const out = $('fn-preview-out');
  out.classList.remove('hidden');
  const parsed = parseArgsJson($('fn-test-args').value);
  if (!parsed.ok) {
    out.innerHTML = `<div class="preview-warn" role="alert">${esc(parsed.error)}</div>`;
    return;
  }
  out.textContent = t('app.rendering');
  try {
    const d = await api('/functions/preview', {
      method: 'POST',
      body: JSON.stringify({ template: $('fn-template').value.trim(), args: parsed.args }),
    });
    out.innerHTML = previewHtml(d.rendered, d.trace);
  } catch (e) {
    out.textContent = t('app.errorWithMessage', { message: e.message });
  }
}

function fillFunctionSelect(selected) {
  const sel = $('action-function');
  sel.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = t('app.action.inlineTemplate');
  sel.append(none);
  for (const f of state.bootstrap.functions ?? []) {
    const opt = document.createElement('option');
    opt.value = f.name;
    opt.textContent = f.name;
    if (f.name === selected) opt.selected = true;
    sel.append(opt);
  }
}

let expertHighlightTimer = null;

// Editor-Container in den Blick ruecken, erstes Eingabefeld fokussieren
// (sonst Ueberschrift/Container) und kurz hervorheben.
function revealExpertEditor(containerId) {
  const container = $(containerId);
  if (!container) return;
  container.scrollIntoView({ block: 'start' });
  const field = container.querySelector('input:not([type="hidden"]), select, textarea');
  let focusTarget = field;
  if (!focusTarget) {
    focusTarget = container.querySelector('h2');
    if (focusTarget) focusTarget.setAttribute('tabindex', '-1');
  }
  if (!focusTarget) {
    container.setAttribute('tabindex', '-1');
    focusTarget = container;
  }
  focusTarget.focus({ preventScroll: true });
  container.classList.add('expert-target-highlight');
  if (expertHighlightTimer) clearTimeout(expertHighlightTimer);
  expertHighlightTimer = setTimeout(() => container.classList.remove('expert-target-highlight'), 1500);
}

// Sprung aus der Experten-Sicht in den passenden Experten-Tab und Editor.
async function openExpertTarget(target, opts = {}) {
  if (!target) return;
  const tab = String(target.tab ?? '');
  const ref = target.ref;
  // Offene Detail-Dialoge (Paket/Faehigkeit) schliessen, damit der Ziel-Tab
  // nach dem Sprung sichtbar und bedienbar ist.
  for (const dialogId of ['pkg-dialog', 'cap-dialog']) {
    const dlg = $(dialogId);
    if (dlg && dlg.open && typeof dlg.close === 'function') dlg.close();
  }
  await showTab(tab, { reload: opts.reload !== false });
  if (ref === undefined || ref === null) {
    replaceHash(formatExpertHash({ tab, ref: null }));
    return;
  }
  const editors = { functions: 'fn-editor', actions: 'action-editor', indexes: 'idx-editor', mcp: 'mcp-editor' };
  const editorId = editors[tab];
  if (!editorId) return;
  let exists = false;
  if (tab === 'indexes') {
    const indexes = await renderIndexes();
    exists = expertTargetExists({ tab, ref: String(ref) }, { indexes });
    if (exists) openIndexEditor(String(ref));
  } else {
    exists = expertTargetExists({ tab, ref: Number(ref) }, state.bootstrap);
    if (exists) {
      if (tab === 'functions') openFunctionEditor(Number(ref), { reveal: false });
      else if (tab === 'actions') openActionEditor(Number(ref));
      else openServerEditor(Number(ref));
    }
  }
  if (!exists) {
    // Kein leeres "Neu"-Formular: Uebersicht stehen lassen, Hinweis zeigen,
    // Ref aus der URL entfernen.
    $(editorId).classList.add('hidden');
    showExpertTargetHint(t('app.expertTargetMissing'));
    replaceHash(formatExpertHash({ tab, ref: null }));
    return;
  }
  replaceHash(formatExpertHash({ tab, ref: tab === 'indexes' ? String(ref) : Number(ref) }));
  revealExpertEditor(editorId);
}

async function applyInitialHash() {
  const target = parseExpertHash(window.location.hash);
  if (!target) return;
  await openExpertTarget(target, { reload: false });
}

function setActionStatus(text) {
  const el = $('action-status');
  if (el) el.textContent = text;
}

function openActionEditor(id) {
  const a = id ? state.bootstrap.actions.find((x) => x.id === id) : null;
  setActionStatus('');
  const rulesHelp = $('action-mode-rules-help');
  if (rulesHelp) rulesHelp.textContent = t('packages.action.rulesModeHelp');
  $('action-editor').classList.remove('hidden');
  $('action-editor-title').textContent = a ? t('app.action.editTitle', { name: a.name }) : t('app.action.newTitle');
  $('action-id').value = a?.id ?? '';
  $('action-name').value = a?.name ?? '';
  $('action-mode').value = a?.mode ?? 'llm';
  $('action-triggers').value = (a?.triggers ?? []).join('\n');
  $('action-threshold').value = a?.fuzzy_threshold ?? '';
  $('action-system').value = a?.system_prompt ?? '';
  fillFunctionSelect(a?.function_ref ?? '');
  $('action-tools-list').innerHTML = '';
  void loadToolPicker(a?.toolList ?? []).then(syncActionToolsInput);
  $('action-side-effect').value = a?.side_effect === 'read' ? 'read' : 'write';
  $('action-confirm').checked = !!a?.confirm;
  $('action-tool-params').value = a?.toolParams && Object.keys(a.toolParams).length
    ? JSON.stringify(a.toolParams, null, 2)
    : '';
  $('action-enabled').checked = a ? !!a.enabled : true;
  updateFunctionFieldVisibility();
}

function updateFunctionFieldVisibility() {
  $('action-function-field').classList.toggle('hidden', $('action-mode').value === 'llm');
}

function actionPayload() {
  const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
  const threshold = $('action-threshold').value.trim();
  const rawToolParams = $('action-tool-params').value.trim();
  let toolParams = null;
  if (rawToolParams) {
    try {
      toolParams = JSON.parse(rawToolParams);
    } catch {
      throw new Error(t('app.action.invalidToolParams'));
    }
  }
  return {
    name: $('action-name').value.trim(),
    mode: $('action-mode').value,
    trigger_phrases: lines($('action-triggers').value),
    fuzzy_threshold: threshold === '' ? null : Number(threshold),
    system_prompt: $('action-system').value.trim() || null,
    function_ref: $('action-function').value || null,
    template: null,
    tools: lines($('action-tools').value),
    side_effect: $('action-side-effect').value,
    confirm: $('action-confirm').checked,
    tool_params: toolParams,
    enabled: $('action-enabled').checked,
  };
}

async function saveAction() {
  setActionStatus('');
  const mode = $('action-mode').value;
  if (mode !== 'llm' && !$('action-function').value) {
    alert(t(mode === 'hybrid' ? 'app.action.modeNeedsFunction.hybrid' : 'app.action.modeNeedsFunction.deterministic'));
    return;
  }
  syncActionToolsInput();
  let payload;
  try {
    payload = actionPayload();
  } catch (e) {
    alert(e.message);
    return;
  }
  const id = $('action-id').value;
  try {
    const res = id
      ? await api(`/actions/${id}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await api('/actions', { method: 'POST', body: JSON.stringify(payload) });
    await loadBootstrap();
    if (res?.rulesSynced === true) setActionStatus(t('packages.action.rulesSynced'));
    $('action-editor').classList.add('hidden');
  } catch (e) {
    const specific = actionSaveErrorText(e);
    setActionStatus(specific || t('app.saveFailed', { message: e?.message ?? '' }));
  }
}

async function deleteActionUi() {
  const id = $('action-id').value;
  if (!id || !confirm(t('app.action.confirmDelete'))) return;
  await api(`/actions/${id}`, { method: 'DELETE' });
  await loadBootstrap();
  $('action-editor').classList.add('hidden');
}

async function saveSettingsSection(section) {
  const formId = SETTINGS_FORMS[section];
  const form = $(formId);
  if (!form) return;
  const settings = {};
  for (const f of settingsFieldsFor(section)) {
    const ctrl = form.querySelector(`[data-key="${f.key}"]`);
    if (!ctrl) continue;
    if (f.type === 'tools') {
      const picked = toolsFromList(`settings-tools-${f.key}`);
      settings[f.key] = picked.length ? picked.join(', ') : 'keine';
      continue;
    }
    // Geheim-Feld leer = bestehenden Wert behalten (nie versehentlich löschen).
    if (f.type === 'secret' && String(ctrl.value).trim() === '') continue;
    settings[f.key] = ctrl.value;
  }
  form.querySelectorAll('input[data-key], select[data-key]').forEach((i) => {
    if (settings[i.dataset.key] === undefined) settings[i.dataset.key] = i.value;
  });
  const previousUi = state.bootstrap.settings?.ui_language;
  const nextUi = Object.hasOwn(settings, 'ui_language') ? settings.ui_language : previousUi;
  const res = await api('/settings', { method: 'PUT', body: JSON.stringify({ settings }) });
  const savedUi = resolveUiLanguageSave(previousUi, nextUi, res);
  if (savedUi.changed) {
    writeStoredUiLanguage(savedUi.language);
    reloadPage();
    return;
  }
  await loadBootstrap();
}

function showLlmCheckError(message) {
  const el = $('llm-check-error');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('hidden', !message);
}

function renderLlmCheck(status) {
  const label = $('llm-check-label');
  if (!label) return;
  const statusValue = status?.status;
  label.textContent = `${llmStatusSymbol(statusValue)} ${llmStatusLabel(statusValue)}`;
  label.className = `llm-status llm-status-${llmStatusTone(statusValue)}`;
  label.dataset.status = String(statusValue ?? '');
  $('llm-check-hint').textContent = llmStatusHint(statusValue);
  $('llm-check-meta').textContent = llmCheckMeta(status);
  const rows = llmTaskRows(status?.result);
  const list = $('llm-check-results');
  list.innerHTML = '';
  for (const row of rows) {
    const li = document.createElement('li');
    li.textContent = `${row.passed ? '✓' : '✗'} ${row.label}${row.detail ? ` — ${row.detail}` : ''}`;
    list.append(li);
  }
  const details = $('llm-check-details');
  const summary = $('llm-check-summary');
  if (details) {
    const summaryText = llmTaskSummary(rows.length);
    details.open = false;
    details.classList.toggle('hidden', !summaryText);
    if (summary) summary.textContent = summaryText;
  }
  const run = $('llm-check-run');
  run.disabled = false;
  run.textContent = llmCheckStartLabel();
}

function llmCheckStartLabel() {
  const label = t('app.llmCheck.start');
  return label === 'app.llmCheck.start' ? 'KI-Akzeptanztest starten' : label;
}

async function loadLlmCheck() {
  if (!$('llm-check-label')) return;
  try {
    renderLlmCheck(await api('/llm/check'));
  } catch (e) {
    showLlmCheckError(t('app.llmCheck.loadFailed', { message: e.message }));
  }
}

async function runLlmCheckUi() {
  const run = $('llm-check-run');
  if (!run || run.disabled) return;
  showLlmCheckError('');
  run.disabled = true;
  run.textContent = t('app.llmCheck.running');
  try {
    renderLlmCheck(await api('/llm/check', { method: 'POST', body: JSON.stringify({}) }));
  } catch (e) {
    run.disabled = false;
    run.textContent = llmCheckStartLabel();
    showLlmCheckError(String(e?.data?.error ?? e?.message ?? t('app.llmCheck.failed')));
  }
}

async function init() {
  setUiLanguage(readStoredUiLanguage());
  applyI18n(document);
  renderPromptHelp();
  document.querySelectorAll('.sidebar nav a').forEach((a) => (a.onclick = () => showTab(a.dataset.tab)));
  $('llm-check-run').onclick = runLlmCheckUi;
  $('token').value = token();
  $('token-save').onclick = async () => {
    document.body.dataset.token = $('token').value;
    await loadBootstrap();
  };
  $('logout').onclick = () => logout();
  $('settings-save-basic').onclick = () => saveSettingsSection('basic');
  $('settings-save-advanced').onclick = () => saveSettingsSection('advanced');
  $('prompt-save').onclick = async () => {
    await api(`/prompts/${$('prompt-key').value}`, {
      method: 'PUT',
      body: JSON.stringify({ content: $('prompt-content').value }),
    });
    await loadBootstrap();
  };
  $('settings-restore').onclick = async () => {
    if (!confirm(t('settings.restore.confirm'))) return;
    const beforeUi = state.bootstrap.settings?.ui_language;
    const res = await api('/settings/restore-defaults', { method: 'POST' });
    state.bootstrap.settings = res.settings;
    state.bootstrap.settingSet = res.settingSet;
    const afterUi = res.settings?.ui_language;
    writeStoredUiLanguage(afterUi);
    if (uiLanguageChanged(beforeUi, afterUi)) {
      alert(t('settings.restore.done'));
      reloadPage();
      return;
    }
    applyBrand();
    renderSettings();
    alert(t('settings.restore.done'));
  };
  $('prompt-restore').onclick = () => {
    const seed = state.bootstrap.seedPrompts?.[$('prompt-key').value];
    if (!seed) return;
    $('prompt-content').value = seed;
    alert(t('prompt.restoreLoaded'));
  };
  $('test-send').onclick = sendTest;
  $('test-text').onkeydown = (e) => { if (e.key === 'Enter') sendTest(); };
  $('test-raw').addEventListener('change', refreshMonitorView);
  $('test-trace-toggle').addEventListener('change', refreshMonitorView);
$('action-new').onclick = () => openActionEditor(null);
$('action-save').onclick = saveAction;
$('action-delete').onclick = deleteActionUi;
$('fn-new').onclick = () => openFunctionEditor(null);
$('fn-save').onclick = saveFunction;
$('fn-delete').onclick = deleteFunctionUi;
$('fn-preview').onclick = previewFunction;
$('fn-editor').onclick = (e) => {
  if (!(e.target instanceof Element)) return;
  const btn = e.target.closest('button.help');
  if (!btn) return;
  const fieldEl = btn.closest('.field');
  const helpText = fieldEl?.querySelector('.field-help');
  if (helpText) helpText.classList.toggle('hidden');
};
$('idx-new').onclick = () => openIndexEditor(null);
$('idx-save').onclick = saveIndexUi;
$('idx-delete').onclick = deleteIndexUi;
$('idx-preview').onclick = previewIndex;
$('idx-editor').onclick = (e) => {
  if (!(e.target instanceof Element)) return;
  const btn = e.target.closest('button.help');
  if (!btn) return;
  const fieldEl = btn.closest('.field');
  const helpText = fieldEl?.querySelector('.field-help');
  if (helpText) helpText.classList.toggle('hidden');
};
$('action-editor').onclick = (e) => {
  if (!(e.target instanceof Element)) return;
  const btn = e.target.closest('button.help');
  if (!btn) return;
  const fieldEl = btn.closest('.field');
  const helpText = fieldEl?.querySelector('.field-help');
  if (helpText) helpText.classList.toggle('hidden');
};
$('action-mode').addEventListener('change', updateFunctionFieldVisibility);

$('mcp-new').onclick = () => openServerEditor(null);
$('mcp-save').onclick = saveServer;
$('mcp-health').onclick = healthServer;
$('mcp-delete').onclick = deleteServer;
$('mcp-transport').onchange = () => toggleMcpTransportFields($('mcp-transport').value);
  $('logs-refresh').onclick = loadLogs;
  await loadBootstrap();
  await applyInitialHash();
}

setServerContext({ reload: loadBootstrap });
setExpertContext({ openTarget: openExpertTarget });
void init();
initMonitor({ showTab, openFunctionEditor, previewFunction, getBootstrap: () => state.bootstrap, getPackageForTest });
setTestPackageHandler(testPackage);
setBootstrapRefreshHandler(loadBootstrap);
