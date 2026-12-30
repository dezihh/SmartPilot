// Reine Helfer der KI-Akzeptanztest-Karte (Status-Text, Symbol/Farbe,
// Aufgaben-Abbildung, Meta) plus statische Verdrahtung der Karte in der
// Admin-UI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LLM_STATUS_ICONS,
  LLM_STATUS_LABELS,
  LLM_STATUS_TONES,
  formatLlmDate,
  llmCheckMeta,
  llmStatusHint,
  llmStatusLabel,
  llmStatusSymbol,
  llmStatusTone,
  llmTaskLabel,
  llmTaskRows,
  llmTaskSummary,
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
  assert.match(llmStatusHint('passed'), /Komfortfunktionen/);
  assert.match(llmStatusHint('failed'), /nicht freigegeben/);
  assert.match(llmStatusHint('stale'), /erneut starten/);
  assert.match(llmStatusHint('stale'), /geändert/);
  assert.match(llmStatusHint('unchecked'), /Noch nicht geprüft/);
  assert.match(llmStatusHint('unchecked'), /beim Start automatisch geprüft/);
  assert.match(llmStatusHint('unchecked'), /manuell jederzeit möglich/);
  assert.equal(llmStatusHint('x'), llmStatusHint('unchecked'));
});

test('Status-Symbole und Farb-Klassen unterscheiden alle Zustaende', () => {
  assert.deepEqual(Object.keys(LLM_STATUS_ICONS), ['missing', 'unchecked', 'passed', 'failed', 'stale']);
  assert.deepEqual(Object.keys(LLM_STATUS_TONES), ['missing', 'unchecked', 'passed', 'failed', 'stale']);
  assert.equal(llmStatusSymbol('passed'), '✓');
  assert.equal(llmStatusSymbol('failed'), '✗');
  assert.equal(llmStatusSymbol('missing'), '○');
  assert.equal(llmStatusSymbol('unchecked'), '○');
  assert.equal(llmStatusSymbol('stale'), '!');
  assert.equal(llmStatusSymbol('x'), '○');
  assert.equal(llmStatusTone('passed'), 'ok');
  assert.equal(llmStatusTone('failed'), 'error');
  assert.equal(llmStatusTone('stale'), 'warn');
  assert.equal(llmStatusTone('missing'), 'neutral');
  assert.equal(llmStatusTone('unchecked'), 'neutral');
  assert.equal(llmStatusTone('x'), 'neutral');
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

test('Aufgaben-Zusammenfassung zeigt die Anzahl nur bei Ergebnissen', () => {
  assert.equal(llmTaskSummary(5), 'Aufgaben anzeigen (5)');
  assert.equal(llmTaskSummary(1), 'Aufgaben anzeigen (1)');
  assert.equal(llmTaskSummary(0), '');
  assert.equal(llmTaskSummary(-1), '');
  assert.equal(llmTaskSummary(undefined), '');
  assert.equal(llmTaskSummary('5'), '');
});

test('Meta zeigt Modellname und geprueft am, nichts bei fehlendem Ergebnis', () => {
  assert.equal(formatLlmDate('2026-12-27T10:15:30.000Z'), '2026-12-27 10:15');
  assert.equal(formatLlmDate('2026-12-27'), '2026-12-27');
  assert.equal(formatLlmDate(''), '');
  assert.equal(formatLlmDate('frei'), 'frei');
  assert.equal(
    llmCheckMeta({ result: { model: 'test-model', testedAt: '2026-12-27T10:15:30.000Z' } }),
    'Modell: test-model · geprüft am 2026-12-27 10:15'
  );
  assert.equal(llmCheckMeta({ result: { model: 'test-model' } }), 'Modell: test-model');
  assert.equal(llmCheckMeta({ result: null }), '');
  assert.equal(llmCheckMeta(null), '');
});

test('Basiseinstellungen enthalten die Karte KI-Akzeptanztest statisch verdrahtet', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  const basicStart = html.indexOf('<section id="tab-settings"');
  const advancedStart = html.indexOf('<section id="tab-settings-advanced"');
  const monitorStart = html.indexOf('<section id="tab-monitor"');
  assert.ok(basicStart >= 0 && advancedStart > basicStart && monitorStart > advancedStart);
  const basicTab = html.slice(basicStart, advancedStart);
  const advancedTab = html.slice(advancedStart, monitorStart);

  assert.ok(
    basicTab.indexOf('id="settings-form-basic"') < basicTab.indexOf('id="llm-check-card"'),
    'Karte steht unterhalb der Einstellungsfelder'
  );
  const card = basicTab.slice(basicTab.indexOf('id="llm-check-card"'));
  assert.match(card, /<h2[^>]*>KI-Akzeptanztest<\/h2>/);
  assert.match(card, /class="help"[^>]*data-help="[^"]*Komfortfunktionen/);
  assert.match(card, /data-help="[^"]*Gilt für Komfortfunktionen/);
  assert.match(card, /data-help="[^"]*KI-gestütztes Einrichten/);
  assert.match(card, /data-help="[^"]*normale Funktionen bleiben ohne Test nutzbar/i);
  assert.match(card, /data-help="[^"]*beim Start automatisch geprüft/i);
  assert.match(card, /data-help="[^"]*manuell jederzeit möglich/i);
  assert.doesNotMatch(card, />[^<]*Gilt für Komfortfunktionen/, 'Hinweissatz nicht sichtbar auf der Karte');
  assert.doesNotMatch(card, /class="field-help">Wird beim Start/, 'Hinweis nicht mehr als sichtbare Zeile');
  assert.doesNotMatch(card, /90 Tage|gültig bis/);
  assert.match(card, /aria-label="Hilfe zu KI-Akzeptanztest"/);

  const headStart = card.indexOf('<div class="field-head"');
  const headEnd = card.indexOf('<div id="llm-check-hint"', headStart);
  assert.ok(headStart >= 0 && headEnd > headStart);
  const head = card.slice(headStart, headEnd);
  assert.match(head, /<h2[^>]*>KI-Akzeptanztest<\/h2>/);
  assert.match(head, /id="llm-check-label"/, 'Status steht in der Überschriftzeile');
  assert.ok(
    head.indexOf('id="llm-check-label"') > head.indexOf('KI-Akzeptanztest</h2>'),
    'Status folgt auf die Überschrift'
  );
  assert.doesNotMatch(card, /<div class="llm-check-status">/);

  assert.match(card, /id="llm-check-hint"/);
  assert.match(card, /id="llm-check-meta"/);
  const detailsStart = card.indexOf('<details id="llm-check-details"');
  assert.ok(detailsStart >= 0, 'Aufgaben stehen in einem einklappbaren Block');
  const detailsOpenTag = card.slice(detailsStart, card.indexOf('>', detailsStart) + 1);
  assert.doesNotMatch(detailsOpenTag, /\sopen(?:\s|=|>)/, 'standardmäßig zugeklappt');
  const detailsBody = card.slice(detailsStart);
  assert.match(detailsBody, /<summary id="llm-check-summary"[^>]*>Aufgaben anzeigen<\/summary>/);
  assert.match(detailsBody, /<ul id="llm-check-results"/);
  assert.match(card, /id="llm-check-run"[^>]*>KI-Akzeptanztest starten<\/button>/);
  assert.doesNotMatch(advancedTab, /llm-check-card|KI-Akzeptanztest|KI-Eignung/);
  assert.doesNotMatch(html, /KI-Eignung/);
  const app = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  assert.match(app, /key === 'llm_check_result'/);
  assert.match(app, /api\('\/llm\/check'/);
  assert.match(app, /llmStatusSymbol/);
  assert.match(app, /llmStatusTone/);
  assert.match(app, /KI-Akzeptanztest starten/);
  assert.match(app, /llmTaskSummary\(rows\.length\)/);
  assert.match(app, /details\.open = false/);
  assert.match(app, /details\.classList\.toggle\('hidden', !summaryText\)/);
});
