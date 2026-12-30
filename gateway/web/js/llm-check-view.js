// Reine Helfer fuer die KI-Akzeptanztest-Karte (web/js/app.js). Keine
// DOM-Zugriffe, damit Status-Texte und Aufgaben-Abbildung in Node testbar
// bleiben. Texte werden erst zur Laufzeit ueber t() aufgeloest (Getter bzw.
// Funktionen), damit ein Sprachwechsel ohne Modul-Neuladen wirkt.
import { t, uiLocaleTag } from './i18n.js';

export const LLM_STATUS_LABELS = {
  get missing() {
    return t('monitor.llmCheck.status.missing');
  },
  get unchecked() {
    return t('monitor.llmCheck.status.unchecked');
  },
  get passed() {
    return t('monitor.llmCheck.status.passed');
  },
  get failed() {
    return t('monitor.llmCheck.status.failed');
  },
  get stale() {
    return t('monitor.llmCheck.status.stale');
  },
};

export const LLM_STATUS_ICONS = {
  missing: '○',
  unchecked: '○',
  passed: '✓',
  failed: '✗',
  stale: '!',
};

export const LLM_STATUS_TONES = {
  missing: 'neutral',
  unchecked: 'neutral',
  passed: 'ok',
  failed: 'error',
  stale: 'warn',
};

const LLM_STATUS_HINTS = {
  get missing() {
    return t('monitor.llmCheck.hint.missing');
  },
  get unchecked() {
    return t('monitor.llmCheck.hint.unchecked');
  },
  get passed() {
    return t('monitor.llmCheck.hint.passed');
  },
  get failed() {
    return t('monitor.llmCheck.hint.failed');
  },
  get stale() {
    return t('monitor.llmCheck.hint.stale');
  },
};

const LLM_TASK_LABELS = {
  get json_schema() {
    return t('monitor.llmCheck.task.json_schema');
  },
  get params_extract() {
    return t('monitor.llmCheck.task.params_extract');
  },
  get template_choice() {
    return t('monitor.llmCheck.task.template_choice');
  },
  get clarify() {
    return t('monitor.llmCheck.task.clarify');
  },
  get template_output() {
    return t('monitor.llmCheck.task.template_output');
  },
};

function ownEntry(map, key) {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

export function llmStatusLabel(status) {
  const key = String(status ?? '');
  return ownEntry(LLM_STATUS_LABELS, key) ?? LLM_STATUS_LABELS.unchecked;
}

export function llmStatusSymbol(status) {
  return ownEntry(LLM_STATUS_ICONS, String(status ?? '')) ?? LLM_STATUS_ICONS.unchecked;
}

export function llmStatusTone(status) {
  return ownEntry(LLM_STATUS_TONES, String(status ?? '')) ?? LLM_STATUS_TONES.unchecked;
}

export function llmStatusHint(status) {
  const key = String(status ?? '');
  return ownEntry(LLM_STATUS_HINTS, key) ?? LLM_STATUS_HINTS.unchecked;
}

export function llmTaskLabel(id) {
  const key = String(id ?? '');
  return ownEntry(LLM_TASK_LABELS, key) ?? key;
}

export function llmTaskRows(result) {
  const results = Array.isArray(result?.results) ? result.results : [];
  return results.map((row) => ({
    id: String(row?.id ?? ''),
    label: llmTaskLabel(row?.id),
    passed: row?.passed === true,
    detail: typeof row?.detail === 'string' ? row.detail : '',
  }));
}

export function llmTaskSummary(count) {
  return Number.isInteger(count) && count > 0 ? t('monitor.llmCheck.showTasks', { count }) : '';
}

// Zeitstempel aus dem gespeicherten Ergebnis (ISO-artig). DE behaelt die
// bisherige Anzeige YYYY-MM-DD HH:MM; EN nutzt die Locale-Reihenfolge von
// Intl. Die Teile werden als UTC-Datum gebaut, damit die Anzeige unabhaengig
// von der Zeitzone des Browsers/Testlaufers ist.
export function formatLlmDate(testedAt) {
  const raw = String(testedAt ?? '').trim();
  if (!raw) return '';
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/.exec(raw);
  if (!match) return raw;
  const [year, month, day] = match[1].split('-').map(Number);
  const hasTime = match[2] !== undefined;
  const hour = hasTime ? Number(match[2]) : 0;
  const minute = hasTime ? Number(match[3]) : 0;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const locale = uiLocaleTag();
  const dateFmt = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
  });
  let dateText;
  if (locale === 'de-DE') {
    // Bestandsgleich: DE zeigt das Datum wie bisher als YYYY-MM-DD.
    const parts = Object.fromEntries(dateFmt.formatToParts(date).map((part) => [part.type, part.value]));
    dateText = `${parts.year}-${parts.month}-${parts.day}`;
  } else {
    dateText = dateFmt.format(date);
  }
  if (!hasTime) return dateText;
  const timeFmt = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  });
  return `${dateText} ${timeFmt.format(date)}`;
}

export function llmCheckMeta(status) {
  const result = status?.result;
  if (!result) return '';
  const parts = [];
  const model = String(result.model ?? '').trim();
  if (model) parts.push(t('monitor.llmCheck.meta.model', { model }));
  const date = formatLlmDate(result.testedAt);
  if (date) parts.push(t('monitor.llmCheck.meta.testedAt', { date }));
  return parts.join(' · ');
}
