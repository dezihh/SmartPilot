// Experten-Sicht (Dialog): Manifest-JSON read-only, die enthaltenen
// Bausteine als Text/Code sowie Inline-Bearbeitung von HTTP-Verbindungen und
// der Funktionsauswahl einer Faehigkeit. Uebrige Bausteine bearbeiten ueber
// die bestehenden Editoren der Experten-Tabs.
import { $, api, esc } from './lib.js';
import { t } from './i18n.js';
import { closeDialog as closeNativeDialog, openDialog as openNativeDialog } from './dialog.js';
import { expertContextLines, expertSections } from './expert-view.js';
import { capabilityAckSignature, commandRiskHtml, isDangerAckRejection } from './packages-view.js';

const EXPERT_DIALOG = { dialog: 'expert-dialog', title: 'expert-dialog-title', body: 'expert-dialog-body' };

let openTarget = async () => {};
export function setExpertContext(next = {}) {
  if (typeof next.openTarget === 'function') openTarget = next.openTarget;
}

let current = null;

function closeExpertDialog() {
  current = null;
  closeNativeDialog(EXPERT_DIALOG);
}

function targetButton(entry) {
  if (!entry.target) return '';
  return `<button type="button" class="btn small expert-edit-btn" data-expert-tab="${esc(entry.target.tab)}" data-expert-ref="${esc(entry.target.ref)}">${esc(t('expert.dialog.editInMenu'))}</button>`;
}

function connectionHeadersText(connection) {
  const headers = connection?.headers;
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return '';
  if (!Object.keys(headers).length) return '';
  return JSON.stringify(headers, null, 2);
}

function httpEditHtml(entry) {
  const conn = entry.connection;
  if (!conn || conn.id === null || conn.id === undefined) return '';
  const editLabel = esc(t('expert.action.edit'));
  const baseUrlLabel = esc(t('expert.http.baseUrl'));
  const allowLabel = esc(t('expert.http.allowPrivate'));
  const timeoutLabel = esc(t('expert.http.timeoutMs'));
  const descriptionLabel = esc(t('expert.http.description'));
  const headersLabel = esc(t('expert.http.headers'));
  const headersHelp = esc(t('expert.http.headersHelp'));
  const help = esc(t('expert.http.help'));
  const saveLabel = esc(t('common.save'));
  const headersText = connectionHeadersText(conn);
  const timeoutValue = conn.timeout_ms === null || conn.timeout_ms === undefined ? '' : String(conn.timeout_ms);
  const checked = conn.allow_private ? ' checked' : '';
  return `<details class="expert-http-edit" data-http-conn="${esc(conn.id)}">
    <summary>${editLabel}</summary>
    <p class="field-help">${help}</p>
    <div class="field"><label>${baseUrlLabel}</label><input type="text" data-http-field="base_url" value="${esc(conn.base_url)}"></div>
    <div class="field"><label class="pkg-check"><input type="checkbox" data-http-field="allow_private"${checked}> ${allowLabel}</label></div>
    <div class="field"><label>${timeoutLabel}</label><input type="number" data-http-field="timeout_ms" value="${esc(timeoutValue)}"></div>
    <div class="field"><label>${descriptionLabel}</label><input type="text" data-http-field="description" value="${esc(conn.description)}"></div>
    <div class="field"><label>${headersLabel}</label><textarea data-http-field="headers" rows="3" class="mono">${esc(headersText)}</textarea><div class="field-help">${headersHelp}</div></div>
    <div class="pkg-dialog-actions"><button type="button" class="btn small" data-http-save="${esc(conn.id)}">${saveLabel}</button></div>
    <div class="field-help" data-http-status="${esc(conn.id)}"></div>
  </details>`;
}

function entryHtml(entry) {
  const blocks = entry.blocks
    .map((block) => `<div class="expert-block"><h6>${esc(block.heading)}</h6><pre class="expert-code">${esc(block.text)}</pre></div>`)
    .join('');
  return `<div class="expert-entry">
    <div class="expert-entry-head"><h5>${esc(entry.name)}</h5>${targetButton(entry)}</div>
    ${blocks}
    ${httpEditHtml(entry)}
  </div>`;
}

function sectionHtml(section) {
  return `<section class="expert-section">
    <h4>${esc(section.title)}</h4>
    ${section.entries.map(entryHtml).join('')}
  </section>`;
}

function functionSelectionHtml(cfg) {
  if (cfg?.kind !== 'capability') return '';
  const functions = Array.isArray(cfg.functions) ? cfg.functions : [];
  if (!functions.length) return '';
  const heading = esc(t('expert.functions.heading'));
  const help = esc(t('expert.functions.help'));
  const saveLabel = esc(t('common.save'));
  const rows = functions
    .map((fn) => {
      const name = String(fn?.name ?? '');
      if (!name) return '';
      return `<label class="pkg-check"><input type="checkbox" data-fn-choice="${esc(name)}" checked> ${esc(name)}</label>`;
    })
    .join('');
  return `<section class="expert-section expert-functions">
    <h4>${heading}</h4>
    <p class="field-help">${help}</p>
    <div class="cap-rules">${rows}</div>
    <div class="pkg-dialog-actions"><button type="button" class="btn small" id="expert-functions-save">${saveLabel}</button></div>
    <div id="expert-functions-danger"></div>
    <div class="field-help" id="expert-functions-status"></div>
  </section>`;
}

function buildModel(state) {
  return expertSections({
    kind: state.cfg?.kind,
    id: state.cfg?.id ?? state.id,
    manifest: state.cfg?.manifest,
    live: {
      functions: state.boot?.functions,
      actions: state.boot?.actions,
      httpConnections: state.boot?.httpConnections,
      servers: state.boot?.servers,
      indexes: state.idx?.indexes,
    },
    items: state.items,
  });
}

function bindTargetButtons(body) {
  for (const btn of body.querySelectorAll('button[data-expert-tab]')) {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-expert-tab') ?? '';
      const rawRef = btn.getAttribute('data-expert-ref') ?? '';
      const ref = tab === 'functions' || tab === 'actions' || tab === 'mcp' ? Number(rawRef) : rawRef;
      closeExpertDialog();
      Promise.resolve(openTarget({ tab, ref })).catch(() => {});
    });
  }
}

async function saveHttpConnection(wrapper, entry, initialHeaders, btn) {
  const statusEl = wrapper.querySelector('[data-http-status]');
  const baseUrlEl = wrapper.querySelector('[data-http-field="base_url"]');
  const allowEl = wrapper.querySelector('[data-http-field="allow_private"]');
  const timeoutEl = wrapper.querySelector('[data-http-field="timeout_ms"]');
  const descEl = wrapper.querySelector('[data-http-field="description"]');
  const headersEl = wrapper.querySelector('[data-http-field="headers"]');
  const rawHeaders = String(headersEl?.value ?? '').trim();
  let headersPayload = null;
  if (rawHeaders !== '' && rawHeaders !== initialHeaders.trim()) {
    let parsed;
    try {
      parsed = JSON.parse(rawHeaders);
    } catch {
      if (statusEl) statusEl.textContent = t('expert.http.error.invalidJson');
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (statusEl) statusEl.textContent = t('expert.http.error.invalidJson');
      return;
    }
    headersPayload = parsed;
  }
  const timeoutRaw = String(timeoutEl?.value ?? '').trim();
  const timeoutNum = Number(timeoutRaw);
  const payload = {
    name: entry.name,
    base_url: String(baseUrlEl?.value ?? '').trim(),
    allow_private: allowEl?.checked === true,
    timeout_ms: timeoutRaw === '' ? null : Number.isFinite(timeoutNum) ? timeoutNum : timeoutRaw,
    description: String(descEl?.value ?? '').trim(),
    headers: headersPayload,
    enabled: entry.connection.enabled !== false,
  };
  if (btn) btn.disabled = true;
  if (statusEl) statusEl.textContent = '';
  try {
    const res = await api(`/http-connections/${encodeURIComponent(String(entry.connection.id))}`, {
      method: 'PUT',
      body: payload,
    });
    const updated = res?.connection && typeof res.connection === 'object' ? res.connection : null;
    if (current && current.boot && updated) {
      const list = Array.isArray(current.boot.httpConnections) ? current.boot.httpConnections : [];
      const idx = list.findIndex((row) => String(row?.id) === String(entry.connection.id));
      if (idx >= 0) list[idx] = { ...list[idx], ...updated };
      else list.push(updated);
      current.boot.httpConnections = list;
    }
    if (current) {
      current.model = buildModel(current);
      renderExpert(current);
    }
    const newStatus = $('expert-dialog-body')?.querySelector(`[data-http-status="${entry.connection.id}"]`);
    if (newStatus) newStatus.textContent = t('expert.http.saved');
  } catch (e) {
    if (statusEl) statusEl.textContent = t('expert.http.saveFailed', { message: e.message });
  } finally {
    if (btn) btn.disabled = false;
  }
}

function bindHttpEdits(body, model) {
  const section = model.sections.find((s) => s.key === 'httpConnections');
  if (!section) return;
  for (const entry of section.entries) {
    const conn = entry.connection;
    if (!conn || conn.id === null || conn.id === undefined) continue;
    const wrapper = body.querySelector(`[data-http-conn="${conn.id}"]`);
    if (!wrapper) continue;
    const btn = wrapper.querySelector('[data-http-save]');
    if (!btn) continue;
    const initialHeaders = connectionHeadersText(conn);
    btn.addEventListener('click', () => saveHttpConnection(wrapper, entry, initialHeaders, btn));
  }
}

function renderFunctionDanger(body, data) {
  const dangerEl = body.querySelector('#expert-functions-danger');
  if (!dangerEl) return;
  const changes = Array.isArray(data?.changes) ? data.changes : [];
  const urlChanges = Array.isArray(data?.urlChanges) ? data.urlChanges : [];
  const commands = Array.isArray(data?.commands) ? data.commands : [];
  const reasons = Array.isArray(data?.dangerousItems) ? data.dangerousItems : [];
  const connections = Array.isArray(data?.connections) ? data.connections : [];
  const sig = capabilityAckSignature({ commands, changes, urlChanges, connections, dangerousItems: reasons });
  dangerEl.innerHTML = commandRiskHtml({
    commands,
    changes,
    urlChanges,
    reasons,
    ackId: 'cap-fn-danger-ack',
  });
  const cb = dangerEl.querySelector('#cap-fn-danger-ack');
  if (!cb) return;
  cb.checked = Boolean(current && current.fnDangerSig === sig && current.fnDangerAck === true);
  cb.addEventListener('change', () => {
    if (!current) return;
    current.fnDangerSig = sig;
    current.fnDangerAck = cb.checked === true;
  });
}

async function refreshExpertState(state) {
  const pid = String(state.id ?? '');
  const [cfg, boot, idx] = await Promise.all([
    api(`/packages/${encodeURIComponent(pid)}/config`),
    api('/bootstrap'),
    api('/indexes'),
  ]);
  state.cfg = cfg;
  state.boot = boot;
  state.idx = idx;
  state.title = cfg?.title ?? state.title;
  state.model = buildModel(state);
  renderExpert(state);
}

function bindFunctionSelection(body, state) {
  const saveBtn = body.querySelector('#expert-functions-save');
  if (!saveBtn) return;
  const statusEl = body.querySelector('#expert-functions-status');
  const boxes = Array.from(body.querySelectorAll('[data-fn-choice]'));
  saveBtn.addEventListener('click', async () => {
    const selected = boxes
      .filter((cb) => cb.checked === true)
      .map((cb) => String(cb.getAttribute('data-fn-choice') ?? ''));
    if (!selected.length) {
      if (statusEl) statusEl.textContent = t('expert.functions.error.minOne');
      return;
    }
    const ack = body.querySelector('#cap-fn-danger-ack');
    const dangerousAck = ack ? ack.checked === true : false;
    const payload = {
      functions: selected,
      title: String(state.cfg?.title ?? state.title ?? ''),
    };
    const hash = state.cfg?.manifestHash ?? state.cfg?.manifest_hash ?? null;
    if (hash) payload.expectedManifestHash = String(hash);
    if (dangerousAck) payload.dangerousAck = true;
    saveBtn.disabled = true;
    if (statusEl) statusEl.textContent = '';
    try {
      await api(`/capabilities/${encodeURIComponent(state.id)}`, { method: 'PATCH', body: payload });
      try {
        await refreshExpertState(state);
      } catch {
        // Ansicht bleibt auf dem letzten Stand; Erfolg wird trotzdem gemeldet.
      }
      const newStatus = $('expert-dialog-body')?.querySelector('#expert-functions-status');
      if (newStatus) newStatus.textContent = t('expert.functions.saved');
    } catch (e) {
      const data = e?.data;
      if (isDangerAckRejection(e)) {
        renderFunctionDanger(body, data);
        if (statusEl) statusEl.textContent = t('expert.functions.dangerConfirm');
        return;
      }
      if (statusEl) statusEl.textContent = t('expert.functions.saveFailed', { message: e.message });
    } finally {
      saveBtn.disabled = false;
    }
  });
}

function renderExpert(state) {
  const body = $('expert-dialog-body');
  if (!body) return;
  const { title, cfg, model, id } = state;
  const context = expertContextLines({
    kind: cfg?.kind,
    id: cfg?.id ?? id,
    title: cfg?.title ?? title,
    version: cfg?.version,
    templateId: cfg?.template_id,
    templateVersion: cfg?.templateVersion,
  });
  const contextHtml = `<div class="expert-context">${context
    .map(([label, value]) => `<span class="expert-context-item"><span class="expert-context-label">${esc(label)}</span> ${esc(value)}</span>`)
    .join('')}</div>`;
  const itemsHtml = model.items.length
    ? `<section class="expert-section"><h4>${esc(t('expert.dialog.includedItems'))}</h4><ul class="pkg-items-list">${model.items.map((line) => `<li>${esc(line)}</li>`).join('')}</ul></section>`
    : '';
  const functionsHtml = functionSelectionHtml(cfg);
  const sectionsHtml = model.sections.length
    ? model.sections.map(sectionHtml).join('')
    : `<p class="field-help">${esc(t('expert.dialog.noSections'))}</p>`;
  const html = `
    ${contextHtml}
    ${functionsHtml}
    <section class="expert-section expert-manifest">
      <h4>${esc(t('expert.dialog.manifestHeading'))}</h4>
      <p class="field-help">${esc(t('expert.dialog.manifestHint'))}</p>
      <pre class="expert-code">${esc(model.manifestJson)}</pre>
    </section>
    ${itemsHtml}
    ${sectionsHtml}`;
  openNativeDialog(EXPERT_DIALOG, t('expert.dialog.titleWithName', { title }), html);
  bindTargetButtons(body);
  bindHttpEdits(body, model);
  bindFunctionSelection(body, state);
}

let openSeq = 0;

export async function openExpert(id, opts = {}) {
  const pid = String(id ?? '');
  const seq = ++openSeq;
  openNativeDialog(EXPERT_DIALOG, t('expert.dialog.title'), `<div class="field-help">${esc(t('expert.dialog.loading'))}</div>`);
  let cfg;
  let boot;
  let idx;
  try {
    [cfg, boot, idx] = await Promise.all([
      api(`/packages/${encodeURIComponent(pid)}/config`),
      api('/bootstrap'),
      api('/indexes'),
    ]);
  } catch (e) {
    if (seq !== openSeq) return;
    const body = $('expert-dialog-body');
    const message = esc(t('expert.dialog.loadFailed', { message: e.message }));
    if (body) body.innerHTML = `<div class="error-text">${message}</div>`;
    return;
  }
  if (seq !== openSeq) return;
  const state = {
    id: cfg?.id ?? pid,
    title: cfg?.title ?? pid,
    cfg,
    boot,
    idx,
    items: opts.items,
    model: null,
    fnDangerSig: null,
    fnDangerAck: false,
  };
  state.model = buildModel(state);
  current = state;
  renderExpert(state);
}

const closeBtn = $('expert-dialog-close');
if (closeBtn) closeBtn.onclick = closeExpertDialog;
