import { $, api, esc, token, brandTitle } from './lib.js';
import { loadMaintenance, setTestPackageHandler, setBootstrapRefreshHandler, getPackageForTest } from './packages.js';
import { loadCapabilities } from './capabilities.js';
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
  document.title = `${title} Admin`;
}

async function loadBootstrap() {
  try {
    state.bootstrap = await api('/bootstrap');
    applyBrand();
    renderSettings();
    renderPromptKeys();
    renderActions();
    renderFunctions();
    renderIndexes();
    renderServers();
    void loadLlmCheck();
    const version = state.bootstrap.version;
    if (typeof version === 'string' && version) $('app-version').textContent = `Version ${version}`;
  } catch (e) {
    alert(`Bootstrap fehlgeschlagen: ${e.message}`);
  }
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
  const titles = { settings: 'Basiseinstellungen', 'settings-advanced': 'Erweiterte Einstellungen', monitor: 'Monitor / Test', actions: 'Vorgänge', functions: 'Funktionen', indexes: 'Index-Quellen', mcp: 'Tool-Registry', maintenance: 'Paketmanagement', capabilities: 'Fähigkeiten', logs: 'Logs' };
  $('tab-title').textContent = titles[name] ?? '';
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
    label: 'Assistenten-Name',
    section: 'basic',
    type: 'text',
    help: 'So stellt sich der Agent im Gespräch vor (Standard: Dein SmartPilot). Gilt für Sprache und Text; der Anzeigename in der Admin-Oberfläche und auf dem Echo-Display wird separat unter „Anzeigename" gesetzt.',
  },
  {
    key: 'display_title',
    label: 'Anzeigename',
    section: 'basic',
    type: 'text',
    help: 'Anzeigename in der Admin-Oberfläche und Überschrift des APL-Displays auf Echo-Show-Geräten. Wirkt ab der nächsten Anfrage, kein Neustart nötig.',
  },
  {
    key: 'fuzzy_global',
    label: 'Ähnlichkeitserkennung',
    section: 'basic',
    type: 'select',
    options: [['1', 'An'], ['0', 'Aus']],
    help: 'Ungefähre Formulierungen werden erkannt statt nur exakter Sätze (z. B. „wie ist der Hausstatus" statt „hausstatus abfragen"). „Aus" = Trigger-Phrasen müssen exakt passen. Feiner steuerbar über den Schwellwert im jeweiligen Vorgang.',
  },
  {
    key: 'session_followup',
    label: 'Nachfrage offen halten',
    section: 'basic',
    type: 'select',
    options: [['yes', 'Ja'], ['no', 'Nein'], ['llm', 'LLM entscheidet']],
    aliases: { '0': 'no', beides: 'llm', keyword: 'yes' },
    help: 'Standard für Fähigkeiten, die nichts Eigenes setzen. „Ja": Nach der Antwort bleibt das Mikro offen und es folgt „Was kann ich noch für Sie tun?". „Nein": keine automatische Nachfrage. „LLM entscheidet": das Modell meldet eine Rückfrage als sinnvoll (z. B. nach Berichten) oder ein Weiter-Wort trifft (Fähigkeit oder Fallback in „Erweiterte Einstellungen"). Jede Fähigkeit kann unter „Fähigkeiten" eine eigene Nachfrage-Einstellung wählen. In einer laufenden Chat-Session bleibt das Mikro ohnehin offen.',
  },
  {
    key: 'memory_turns',
    label: 'Kontext für Folgefragen (Turns)',
    section: 'basic',
    type: 'number',
    help: 'Wie viele vorangegangene Frage-Antwort-Paare das LLM pro Frage zusätzlich sieht — im laufenden Gespräch und beim Wiedereinstieg über alte Log-Einträge (gleiche Zahl). Hoher Wert = bessere Anknüpfung, aber größerer Prompt (Rundenzeit). Leer = Default 4.',
  },
  {
    key: 'memory_minutes',
    label: 'Kontext-Rückblick (Minuten)',
    section: 'basic',
    type: 'number',
    help: 'Wie weit beim Wiedereinstieg (neue Session, z. B. nach Pause oder Gateway-Neustart) aus dem Log zurückgelesen wird. Innerhalb der Zeit gilt die Frage-Antwort-Historie als „frühere Unterhaltung", danach nicht mehr. Leer = Default 30.',
  },
  {
    key: 'registry_language',
    label: 'Paket-Registry-Sprache',
    section: 'advanced',
    type: 'text',
    help: 'Sprachordner in der Paket-Registry (Standard: de). Die Installation sucht Pakete unter packages/<Sprache>/ im SmartPilot-Repo.',
  },
  {
    key: 'llm_max_tokens',
    label: 'LLM max. Tokens',
    section: 'advanced',
    type: 'number',
    help: 'Deckel für die Antwortlänge des LLM in Tokens. Leer = 2000. Reasoner-Modelle brauchen >= 800, sonst leere Antworten. Zu klein schneidet lange Berichte ab.',
  },
  {
    key: 'llm_reasoning_effort',
    label: 'LLM Reasoning-Stufe',
    section: 'advanced',
    type: 'text',
    help: 'Nur für Reasoner-Modelle: low/medium/high. Leer = nicht gesetzt. Bei Normalmodellen ohne Wirkung.',
  },
  {
    key: 'max_tool_iterations',
    label: 'Agent max. Tool-Runden',
    section: 'advanced',
    type: 'number',
    help: 'Wie viele Tool-Runden der Agent pro Frage maximal laufen lässt. Leer = Default (6). Jede Runde kostet LLM-Zeit; die letzte Runde formuliert ohne Tools (kein Budget-Tod).',
  },
  {
    key: 'tool_deadline_ms',
    label: 'Agent-Tool-Deadline (ms)',
    section: 'advanced',
    type: 'number',
    help: 'Deadline pro Tool-Runde des Agenten; das Gesamtbudget ist etwa das Doppelte. Leer = Default (12000). Muss in Amazons Antwortfenster (~8 s, HTTPS-Pfad) passen – der Warteton überbrückt die Wartezeit.',
  },
  {
    key: 'agent_tool_limit',
    label: 'Agent max. MCP-Tool-Specs',
    section: 'advanced',
    type: 'number',
    help: 'Obergrenze für MCP-Tool-Specs pro Anfrage; die Tools werden alphabetisch sortiert und auf die ersten N gekürzt. Basis-Tools, fn_* und die Tools eines Vorgangs (explizite Tool-Liste) bleiben immer. Leer oder 0 = unbegrenzt. Ein kleiner Deckel spart Prompt-Tokens, kann aber benötigte Tools abschneiden.',
  },
  {
    key: 'agent_tools',
    label: 'Agent-Tool-Allowlist',
    section: 'advanced',
    type: 'tools',
    span: true,
    help: 'Angehakt = das Tool kommt als Spec in den Agenten-Prompt. Keins angehakt = der Agent läuft ohne Tool-Specs. Die Buttons „Alle anhaken/abwählen" setzen die Auswahl auf einmal; gespeichert wird immer die explizite Liste („keine" bei leerer Auswahl).',
  },
  {
    key: 'http_headers',
    label: 'http()-Header pro Host',
    section: 'advanced',
    type: 'secret',
    span: true,
    rows: 3,
    help: 'JSON-Objekt: Ziel (host oder host:port) → Header. Beispiel: {"192.0.2.10:9000":{"X-API-Key":"ptr_…"}} und {"api.example.org":{"Authorization":"Bearer …"}}. Der Header wird nur an exakt passende Ziele gesendet, nie an ein Redirect-Ziel. Ausnahmeweg für rohe oder dynamische http()-URLs; für feste Systeme bitte eine HTTP-Verbindung anlegen — der Header gilt für alle Templates, die diesen Host aufrufen. Leer lassen = bestehenden Wert behalten; {} = alle Einträge entfernen.',
  },
  {
    key: 'http_private_allow',
    label: 'http()-LAN-Allowlist',
    section: 'advanced',
    type: 'text',
    help: 'Komma-getrennte exakte Hosts, die dynamische http()-URLs (z. B. mit Container-ID) ins private Netz lassen dürfen. Literale URLs ins LAN sind ohnehin erlaubt. Leer = keine Ausnahme.',
  },
  {
    key: 'http_timeout_ms',
    label: 'http()-Timeout (ms)',
    section: 'advanced',
    type: 'number',
    help: 'Timeout für http()-Abrufe in Funktions-Templates. Leer = Default (5000). Kurz halten, damit Vorgänge rechtzeitig antworten; wirkt sofort.',
  },
  {
    key: 'http_body_cap',
    label: 'http()-Antwortgrenze (Zeichen)',
    section: 'advanced',
    type: 'number',
    help: 'Maximale Länge einer http()-Antwort, die ins Template/Trace geht. Leer = Default (100000). Schutz gegen riesige Antworten.',
  },
  {
    key: 'debug_logging',
    label: 'Debug-Logging',
    section: 'advanced',
    type: 'select',
    options: [['0', 'Aus (Betrieb)'], ['1', 'An (Fehlersuche)']],
    help: 'Schreibt ausführliche Schritte (Tool-Aufrufe, Router-Entscheidungen) ins Gateway-Log (docker logs). Für den Alltag aus lassen – spart Lautstärke und macht Logs lesbar.',
  },
  {
    key: 'session_keywords',
    label: 'Session-Keywords',
    section: 'advanced',
    type: 'textarea',
    span: true,
    rows: 3,
    help: 'Komma-getrennte Liste (z. B. zusammenfassung, bericht, news). Fallback für Fähigkeiten, die keine eigenen Weiter-Wörter setzen: Enthält die gerade gestellte Frage eines dieser Wörter, bekommt DIESE Antwort ein Follow-up und das Mikro bleibt danach offen; die nächste Frage entscheidet erneut. Greift im Modus „LLM entscheidet" (global oder Fähigkeit) — der Schalter dafür steht in den Basiseinstellungen im Feld „Nachfrage offen halten".',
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
    ? `Ausgewählt (${pickedCount} von ${totalCount}) — nur diese Tools bekommt der Agent als Spec.`
    : 'Keins angehakt = KEINE Tools — der Agent läuft ohne Tool-Specs.';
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
  const wrap = document.createElement('div');
  wrap.className = 'field';
  if (field.span) wrap.classList.add('span-full');
  const head = document.createElement('div');
  head.className = 'field-head';
  const label = document.createElement('label');
  label.textContent = field.label;
  head.append(label);
  const controlValue = state.bootstrap.settings[field.key] ?? '';
  if (field.help) {
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'help';
    help.textContent = '?';
    help.setAttribute('aria-label', `Hilfe zu ${field.label}`);
    help.dataset.help = field.help;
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
      ? '(gesetzt — leer lassen = unverändert; {} = entfernen)'
      : '(JSON, z. B. {"192.0.2.10:9000":{"X-API-Key":"ptr_…"},\n "api.example.org":{"Authorization":"Bearer …"}})';
  } else if (field.type === 'textarea') {
    control = document.createElement('textarea');
    control.rows = field.rows ?? 8;
    control.value = controlValue;
    control.placeholder = placeholder ? `(leer = Default: ${placeholder})` : '';
  } else if (field.type === 'number') {
    control = document.createElement('input');
    control.type = 'number';
    control.value = controlValue;
    control.placeholder = placeholder;
  } else {
    control = document.createElement('input');
    control.type = 'text';
    control.value = controlValue;
    control.placeholder = placeholder ? `(leer = Default: ${placeholder})` : '';
  }
  control.dataset.key = field.key;
  wrap.append(head, control);
  if (field.help) {
    const helpText = document.createElement('div');
    helpText.className = 'field-help hidden';
    helpText.textContent = field.help;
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
    tr.innerHTML = `
      <td>${esc(a.name)}</td>
      <td><span class="badge">${esc(a.mode)}</span> <span class="badge">${a.side_effect === 'read' ? 'lesend' : 'schreibend'}${a.confirm ? ' · bestätigt' : ''}</span></td>
      <td>${esc((a.triggers ?? []).join(', '))}</td>
      <td>${a.enabled ? '✔' : '✖'}</td>
      <td class="actions"><button class="btn small" data-test title="Ersten Trigger im Monitor ausführen">Testen</button><button class="btn small">Bearbeiten</button></td>`;
    const buttons = tr.querySelectorAll('button');
    buttons[0].onclick = () => testInMonitor((a.triggers ?? [])[0] || a.name);
    buttons[1].onclick = () => openActionEditor(a.id);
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
      ? `Ausgewählt (${picked.length}) — diese Tools dürfen die LLM-Modi des Vorgangs nutzen.`
      : 'Nichts angehakt = KEINE Tool-Specs (Vorgang läuft ohne Tools, z. B. reine Formulierung).';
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
  allBtn.textContent = 'Alle anhaken';
  allBtn.onclick = () => { list.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = true; }); syncFn(); };
  const noneBtn = document.createElement('button');
  noneBtn.type = 'button';
  noneBtn.className = 'btn small';
  noneBtn.textContent = 'Alle abwählen';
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
    group('Funktionen (als LLM-Tools)', info.functions ?? []);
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
    tr.innerHTML = `
      <td><code title="Einbettung in Templates: {{ fn('${esc(f.name)}') }}">${esc(f.name)}</code></td>
      <td>${esc(f.description)}</td>
      <td>${f.enabled ? '✔' : '✖'}</td>
      <td class="actions"><button class="btn small">Bearbeiten</button></td>`;
    tr.querySelector('button').onclick = () => openFunctionEditor(f.id);
    tbody.append(tr);
  }
}

let currentFunctionParameters = null;

function openFunctionEditor(id) {
  const f = id ? (state.bootstrap.functions ?? []).find((x) => x.id === id) : null;
  currentFunctionParameters = f?.parameters ?? null;
  $('fn-editor').classList.remove('hidden');
  $('fn-preview-out').classList.add('hidden');
  $('fn-editor-title').textContent = f ? `Funktion: ${f.name}` : 'Neue Funktion';
  $('fn-id').value = f?.id ?? '';
  $('fn-name').value = f?.name ?? '';
  $('fn-description').value = f?.description ?? '';
  $('fn-inventory-prompt').value = f?.inventory_prompt ?? '';
  $('fn-side-effect').value = f?.side_effect ?? 'write';
  $('fn-template').value = f?.template ?? '';
  $('fn-test-args').value = prefillArgs(f);
  $('fn-enabled').checked = f ? !!f.enabled : true;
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
    alert(`Speichern fehlgeschlagen: ${e.message}`);
  }
}

async function deleteFunctionUi() {
  const id = $('fn-id').value;
  if (!id || !confirm('Funktion löschen?')) return;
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
  out.textContent = 'Rendere …';
  try {
    const d = await api('/functions/preview', {
      method: 'POST',
      body: JSON.stringify({ template: $('fn-template').value.trim(), args: parsed.args }),
    });
    out.innerHTML = previewHtml(d.rendered, d.trace);
  } catch (e) {
    out.textContent = `Fehler: ${e.message}`;
  }
}

function fillFunctionSelect(selected) {
  const sel = $('action-function');
  sel.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = '— Inline-Template verwenden —';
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
      if (tab === 'functions') openFunctionEditor(Number(ref));
      else if (tab === 'actions') openActionEditor(Number(ref));
      else openServerEditor(Number(ref));
    }
  }
  if (!exists) {
    // Kein leeres "Neu"-Formular: Uebersicht stehen lassen, Hinweis zeigen,
    // Ref aus der URL entfernen.
    $(editorId).classList.add('hidden');
    showExpertTargetHint('Der gewählte Eintrag ist nicht mehr vorhanden. Die Übersicht bleibt geöffnet.');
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

function openActionEditor(id) {
  const a = id ? state.bootstrap.actions.find((x) => x.id === id) : null;
  $('action-editor').classList.remove('hidden');
  $('action-editor-title').textContent = a ? `Vorgang: ${a.name}` : 'Neuer Vorgang';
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
      throw new Error('Tool-Parameter: ungültiges JSON');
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
  const mode = $('action-mode').value;
  if (mode !== 'llm' && !$('action-function').value) {
    alert(`Im ${mode === 'hybrid' ? 'hybriden' : 'deterministischen'} Modus muss eine Funktion gewählt sein (Funktionen-Tab zum Anlegen).`);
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
  if (id) await api(`/actions/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  else await api('/actions', { method: 'POST', body: JSON.stringify(payload) });
  await loadBootstrap();
  $('action-editor').classList.add('hidden');
}

async function deleteActionUi() {
  const id = $('action-id').value;
  if (!id || !confirm('Vorgang wirklich löschen?')) return;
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
  await api('/settings', { method: 'PUT', body: JSON.stringify({ settings }) });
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
  run.textContent = 'KI-Akzeptanztest starten';
}

async function loadLlmCheck() {
  if (!$('llm-check-label')) return;
  try {
    renderLlmCheck(await api('/llm/check'));
  } catch (e) {
    showLlmCheckError(`KI-Akzeptanztest-Status konnte nicht geladen werden: ${e.message}`);
  }
}

async function runLlmCheckUi() {
  const run = $('llm-check-run');
  if (!run || run.disabled) return;
  showLlmCheckError('');
  run.disabled = true;
  run.textContent = 'Test läuft …';
  try {
    renderLlmCheck(await api('/llm/check', { method: 'POST', body: JSON.stringify({}) }));
  } catch (e) {
    run.disabled = false;
    run.textContent = 'KI-Akzeptanztest starten';
    showLlmCheckError(String(e?.data?.error ?? e?.message ?? 'KI-Akzeptanztest fehlgeschlagen'));
  }
}

async function init() {
  document.querySelectorAll('.sidebar nav a').forEach((a) => (a.onclick = () => showTab(a.dataset.tab)));
  $('llm-check-run').onclick = runLlmCheckUi;
  $('token').value = token();
  $('token-save').onclick = () => {
    document.body.dataset.token = $('token').value;
    loadBootstrap();
  };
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
    if (!confirm('Alle Einstellungen auf die Defaults der Installation zuruecksetzen? (Index-Konfiguration bleibt unangetastet)')) return;
    const res = await api('/settings/restore-defaults', { method: 'POST' });
    state.bootstrap.settings = res.settings;
    state.bootstrap.settingSet = res.settingSet;
    applyBrand();
    renderSettings();
    alert('Einstellungen auf Defaults zurueckgesetzt.');
  };
  $('prompt-restore').onclick = () => {
    const seed = state.bootstrap.seedPrompts?.[$('prompt-key').value];
    if (!seed) return;
    $('prompt-content').value = seed;
    alert('Original-Text geladen - noch nicht gespeichert.');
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
