// Reine Helfer fuer die KI-Eignungs-Karte (web/js/app.js). Keine DOM-Zugriffe,
// damit Status-Texte und Aufgaben-Abbildung in Node testbar bleiben.

export const LLM_STATUS_LABELS = {
  missing: 'Kein Modell konfiguriert',
  unchecked: 'Nicht geprüft',
  passed: 'Bestanden',
  failed: 'Nicht bestanden',
  stale: 'Veraltet',
};

const LLM_STATUS_HINTS = {
  missing: 'Es ist kein KI-Modell eingerichtet. Normale Funktionen arbeiten ohne KI.',
  unchecked: 'Noch nicht geprüft. Der Test zeigt, ob das Modell einfache Aufgaben zuverlässig löst.',
  passed: 'Das Modell hat die Prüfung bestanden. KI-Funktionen können genutzt werden.',
  failed: 'Das Modell hat die Prüfung nicht bestanden. KI-Funktionen sind nicht freigegeben.',
  stale: 'Modell oder Prüfversion hat sich geändert. Bitte den Test erneut starten.',
};

const LLM_TASK_LABELS = {
  json_schema: 'JSON-Antwort',
  params_extract: 'Parameter aus Satz',
  template_choice: 'Vorlagenwahl',
  clarify: 'Nachfragen statt Erfinden',
  template_output: 'Vorlagenausgabe',
};

export function llmStatusLabel(status) {
  return LLM_STATUS_LABELS[String(status ?? '')] ?? LLM_STATUS_LABELS.unchecked;
}

export function llmStatusHint(status) {
  return LLM_STATUS_HINTS[String(status ?? '')] ?? LLM_STATUS_HINTS.unchecked;
}

export function llmTaskLabel(id) {
  return LLM_TASK_LABELS[String(id ?? '')] ?? String(id ?? '');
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

export function formatLlmDate(testedAt) {
  const raw = String(testedAt ?? '').trim();
  if (!raw) return '';
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(raw);
  if (!match) return raw;
  return match[2] ? `${match[1]} ${match[2]}` : match[1];
}

export function llmCheckMeta(status) {
  const result = status?.result;
  if (!result) return '';
  const parts = [];
  const model = String(result.model ?? '').trim();
  if (model) parts.push(`Modell: ${model}`);
  const date = formatLlmDate(result.testedAt);
  if (date) parts.push(`Datum: ${date}`);
  return parts.join(' · ');
}
