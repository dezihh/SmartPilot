// Experten-Sicht (Dialog): Manifest-JSON read-only und die enthaltenen
// Bausteine als Text/Code. Bearbeiten laeuft ueber die bestehenden Editoren
// der Experten-Tabs (kein eigener Schreibweg).
import { $, api, esc } from './lib.js';
import { t } from './i18n.js';
import { closeDialog as closeNativeDialog, openDialog as openNativeDialog } from './dialog.js';
import { expertContextLines, expertSections } from './expert-view.js';

const EXPERT_DIALOG = { dialog: 'expert-dialog', title: 'expert-dialog-title', body: 'expert-dialog-body' };

let openTarget = async () => {};
export function setExpertContext(next = {}) {
  if (typeof next.openTarget === 'function') openTarget = next.openTarget;
}

function closeExpertDialog() {
  closeNativeDialog(EXPERT_DIALOG);
}

function targetButton(entry) {
  if (!entry.target) return '';
  return `<button type="button" class="btn small expert-edit-btn" data-expert-tab="${esc(entry.target.tab)}" data-expert-ref="${esc(entry.target.ref)}">${esc(t('expert.dialog.editInMenu'))}</button>`;
}

function entryHtml(entry) {
  const blocks = entry.blocks
    .map((block) => `<div class="expert-block"><h6>${esc(block.heading)}</h6><pre class="expert-code">${esc(block.text)}</pre></div>`)
    .join('');
  return `<div class="expert-entry">
    <div class="expert-entry-head"><h5>${esc(entry.name)}</h5>${targetButton(entry)}</div>
    ${blocks}
  </div>`;
}

function sectionHtml(section) {
  return `<section class="expert-section">
    <h4>${esc(section.title)}</h4>
    ${section.entries.map(entryHtml).join('')}
  </section>`;
}

function renderExpert(title, cfg, model, opts) {
  const body = $('expert-dialog-body');
  if (!body) return;
  const context = expertContextLines({
    kind: cfg?.kind,
    id: cfg?.id ?? opts.id,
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
  const sectionsHtml = model.sections.length
    ? model.sections.map(sectionHtml).join('')
    : `<p class="field-help">${esc(t('expert.dialog.noSections'))}</p>`;
  const html = `
    ${contextHtml}
    <section class="expert-section expert-manifest">
      <h4>${esc(t('expert.dialog.manifestHeading'))}</h4>
      <p class="field-help">${esc(t('expert.dialog.manifestHint'))}</p>
      <pre class="expert-code">${esc(model.manifestJson)}</pre>
    </section>
    ${itemsHtml}
    ${sectionsHtml}`;
  openNativeDialog(EXPERT_DIALOG, t('expert.dialog.titleWithName', { title }), html);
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
  const model = expertSections({
    kind: cfg?.kind,
    id: cfg?.id ?? pid,
    manifest: cfg?.manifest,
    live: {
      functions: boot?.functions,
      actions: boot?.actions,
      httpConnections: boot?.httpConnections,
      servers: boot?.servers,
      indexes: idx?.indexes,
    },
    items: opts.items,
  });
  const title = cfg?.title ?? pid;
  renderExpert(title, cfg, model, { id: pid });
}

const closeBtn = $('expert-dialog-close');
if (closeBtn) closeBtn.onclick = closeExpertDialog;
