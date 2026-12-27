// Reine Helfer der KI-Eignungs-Karte (Status-Text, Aufgaben-Abbildung, Meta)
// plus statische Verdrahtung der Karte in der Admin-UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LLM_STATUS_LABELS,
  formatLlmDate,
  llmCheckMeta,
  llmStatusHint,
  llmStatusLabel,
  llmTaskLabel,
  llmTaskRows,
} from '../web/js/llm-check-view.js';

test('Status-Labels und Hinweise decken alle Zustaende mit einfacher Sprache ab', () => {
  assert.equal(llmStatusLabel('missing'), 'Kein Modell konfiguriert');
  assert.equal(llmStatusLabel('unchecked'), 'Nicht geprüft');
  assert.equal(llmStatusLabel('passed'), 'Bestanden');
  assert.equal(llmStatusLabel('failed'), 'Nicht bestanden');
  assert.equal(llmStatusLabel('stale'), 'Veraltet');
  assert.equal(llmStatusLabel('unbekannt'), 'Nicht geprüft');
  assert.equal(llmStatusLabel(undefined), 'Nicht geprüft');
  assert.deepEqual(Object.keys(LLM_STATUS_LABELS), ['missing', 'unchecked', 'passed', 'failed', 'stale']);
  assert.match(llmStatusHint('missing'), /ohne KI/);
  assert.match(llmStatusHint('passed'), /bestanden/);
  assert.match(llmStatusHint('failed'), /nicht freigegeben/);
  assert.match(llmStatusHint('stale'), /erneut starten/);
  assert.match(llmStatusHint('unchecked'), /Noch nicht geprüft/);
  assert.equal(llmStatusHint('x'), llmStatusHint('unchecked'));
});

test('Aufgaben-Labels und Zeilen-Abbildung', () => {
  assert.equal(llmTaskLabel('json_schema'), 'JSON-Antwort');
  assert.equal(llmTaskLabel('params_extract'), 'Parameter aus Satz');
  assert.equal(llmTaskLabel('template_choice'), 'Vorlagenwahl');
  assert.equal(llmTaskLabel('clarify'), 'Nachfragen statt Erfinden');
  assert.equal(llmTaskLabel('template_output'), 'Vorlagenausgabe');
  assert.equal(llmTaskLabel('fremd'), 'fremd');
  assert.deepEqual(
    llmTaskRows({
      results: [
        { id: 'json_schema', passed: true, detail: 'ok' },
        { id: 'clarify', passed: false, detail: 'fehlt' },
        { id: 'x', passed: 'ja' },
      ],
    }),
    [
      { id: 'json_schema', label: 'JSON-Antwort', passed: true, detail: 'ok' },
      { id: 'clarify', label: 'Nachfragen statt Erfinden', passed: false, detail: 'fehlt' },
      { id: 'x', label: 'x', passed: false, detail: '' },
    ]
  );
  assert.deepEqual(llmTaskRows(null), []);
  assert.deepEqual(llmTaskRows({ results: 'kaputt' }), []);
});

test('Meta zeigt Modellname und Datum, nichts bei fehlendem Ergebnis', () => {
  assert.equal(formatLlmDate('2026-12-27T10:15:30.000Z'), '2026-12-27 10:15');
  assert.equal(formatLlmDate('2026-12-27'), '2026-12-27');
  assert.equal(formatLlmDate(''), '');
  assert.equal(formatLlmDate('frei'), 'frei');
  assert.equal(
    llmCheckMeta({ result: { model: 'test-model', testedAt: '2026-12-27T10:15:30.000Z' } }),
    'Modell: test-model · Datum: 2026-12-27 10:15'
  );
  assert.equal(llmCheckMeta({ result: { model: 'test-model' } }), 'Modell: test-model');
  assert.equal(llmCheckMeta({ result: null }), '');
  assert.equal(llmCheckMeta(null), '');
});

test('Erweiterte Einstellungen enthalten die Karte KI-Eignung statisch verdrahtet', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  const advancedTab = html.slice(html.indexOf('<section id="tab-settings-advanced"'));
  assert.match(advancedTab, /<h2>KI-Eignung<\/h2>/);
  assert.match(advancedTab, /Wird nur für KI-Funktionen benötigt – normale Funktionen arbeiten ohne KI\./);
  assert.match(advancedTab, /id="llm-check-label"/);
  assert.match(advancedTab, /id="llm-check-meta"/);
  assert.match(advancedTab, /id="llm-check-results"/);
  assert.match(advancedTab, /id="llm-check-run"[^>]*>KI-Test starten<\/button>/);
  const app = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  assert.match(app, /key === 'llm_check_result'/);
  assert.match(app, /api\('\/llm\/check'/);
});
