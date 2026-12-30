import { $, api, esc } from './lib.js';
import { t } from './i18n.js';

let indexesCache = [];

function parseIndexConfig(raw) {
  try {
  return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function renderIndexes() {
  const tbody = $('indexes-table').querySelector('tbody');
  tbody.innerHTML = '';
  try {
    const d = await api('/indexes');
    indexesCache = d.indexes ?? [];
  } catch {
    indexesCache = [];
  }
  const editLabel = esc(t('expert.action.edit'));
  const standard = esc(t('expert.index.standard'));
  for (const ix of indexesCache) {
    const cfg = parseIndexConfig(ix.config) ?? {};
    const desc = typeof cfg.desc === 'string' ? cfg.desc : '';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><code>${ix.key ? esc(ix.key) : standard}</code></td>
      <td>${esc(String(cfg.tool ?? ''))}</td>
      <td>${esc(String(cfg.ttlMs ?? ''))}</td>
      <td>${esc(desc)}</td>
      <td class="actions"><button class="btn small">${editLabel}</button></td>`;
    tr.querySelector('button').onclick = () => openIndexEditor(ix.key);
    tbody.append(tr);
  }
  return indexesCache;
}

export function openIndexEditor(key) {
  const ix = indexesCache.find((x) => x.key === key) ?? null;
  const cfg = ix ? (parseIndexConfig(ix.config) ?? {}) : { tool: '', args: {}, ttlMs: 60000 };
  const { desc, ...rest } = cfg;
  $('idx-editor').classList.remove('hidden');
  $('idx-preview-out').classList.add('hidden');
  $('idx-editor-title').textContent = ix
    ? (ix.key ? t('expert.index.editTitle', { key: ix.key }) : t('expert.index.editStandardTitle'))
    : t('expert.index.newTitle');
  $('idx-key').value = ix?.key ?? '';
  $('idx-key').disabled = false;
  $('idx-desc').value = typeof desc === 'string' ? desc : '';
  $('idx-config').value = JSON.stringify(rest, null, 2);
  $('idx-probe').value = '';
}

function indexPayload() {
  let cfg = {};
  try {
    cfg = JSON.parse($('idx-config'.value));
  } catch {
    throw new Error(t('expert.index.error.invalidJson'));
  }
  if (!cfg.tool || !String(cfg.tool).trim()) throw new Error(t('expert.index.error.missingTool'));
  cfg.desc = $('idx-desc').value.trim();
  return cfg;
}

export async function saveIndexUi() {
  try {
    const cfg = indexPayload();
    const key = $('idx-key').value.trim().toLowerCase();
    if (key && !/^[a-z0-9_]{1,30}$/.test(key)) throw new Error(t('expert.index.error.invalidKey'));
    await api(`/indexes/${key}`, { method: 'PUT', body: JSON.stringify({ config: JSON.stringify(cfg) }) });
    $('idx-editor').classList.add('hidden');
    await renderIndexes();
  } catch (e) {
    alert(t('expert.index.saveFailed', { message: e.message }));
  }
}

export async function deleteIndexUi() {
  const key = $('idx-key').value.trim().toLowerCase();
  if (!key) {
    alert(t('expert.index.deleteDefault'));
    return;
  }
  if (!confirm(t('expert.index.deleteConfirm', { key }))) return;
  try {
    await api(`/indexes/${key}`, { method: 'DELETE' });
    $('idx-editor').classList.add('hidden');
    await renderIndexes();
  } catch (e) {
    alert(t('expert.index.deleteFailed', { message: e.message }));
  }
}

export async function previewIndex() {
  const out = $('idx-preview-out');
  out.classList.remove('hidden');
  out.textContent = t('expert.index.rendering');
  const probe = ($('idx-probe').value || '').replace(/['\\]/g, '').trim();
  const key = $('idx-key').value.trim().toLowerCase();
  const tpl = key
    ? `{{ index.find('${probe}', '${key}') }}`
    : `{{ index.find('${probe}') }}`;
  try {
    const d = await api('/functions/preview', {
      method: 'POST',
      body: JSON.stringify({ template: tpl }),
    });
    const steps = (d.trace ?? []).map((step) => `${step.step}${step.detail ? ' ' + JSON.stringify(step.detail).slice(0, 60) : ''}`).join(' → ');
    const traceText = steps || t('expert.index.noDataFetches');
    out.textContent = `${d.rendered?.speech ?? ''}\n\n[trace] ${traceText}`;
  } catch (e) {
    out.textContent = t('expert.index.previewFailed', { message: e.message });
  }
}
