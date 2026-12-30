// AP10: UI-i18n fuer Monitor, Logs, KI-Akzeptanztest und Funktionstest.
// Prueft DE/EN-Texte, Sprachwechsel nach Modulimport (keine eingefrorenen
// Maps), Locale-Formatierung, Escaping dynamischer Werte und die
// Vollstaendigkeit des eigenen Dictionaries.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MONITOR_MESSAGES } from '../web/js/i18n-dict-monitor.js';
import { hasKey, setUiLanguage } from '../web/js/i18n.js';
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
import {
  formatTraceTime,
  monitorAnswerHtml,
  monitorErrorHtml,
  monitorProcessingHtml,
  monitorTraceHtml,
} from '../web/js/monitor-view.js';
import { logRowHtml, usageSummaryHtml } from '../web/js/logs.js';
import { formatTrace, parseArgsJson, previewHtml, traceWarning } from '../web/js/function-test.js';

afterEach(() => setUiLanguage('de'));

const XSS = '<img src=x onerror="alert(1)">';
const FIXED_TS = '2026-12-27T10:15:30.000Z';

type DictEntry = { de: string; en: string };
const dict = MONITOR_MESSAGES as Record<string, DictEntry>;

test('MONITOR_MESSAGES: nur monitor.*-Keys mit vollstaendigen de/en-Paaren', () => {
  const keys = Object.keys(dict);
  assert.ok(keys.length > 20, 'eigenes Dictionary ist befuellt');
  for (const key of keys) {
    assert.ok(key.startsWith('monitor.'), `Key ausserhalb des Namensraums: ${key}`);
    const entry = dict[key];
    assert.ok(entry && typeof entry === 'object', `${key} ist ein Objekt`);
    assert.deepEqual(Object.keys(entry).sort(), ['de', 'en'], `${key} hat genau de/en`);
    assert.equal(typeof entry.de, 'string', `${key}.de ist String`);
    assert.equal(typeof entry.en, 'string', `${key}.en ist String`);
    assert.ok(entry.de.trim().length > 0, `${key}.de ist nicht leer`);
    assert.ok(entry.en.trim().length > 0, `${key}.en ist nicht leer`);
    assert.equal(hasKey(key), true, `${key} ist ueber i18n.js erreichbar`);
  }
});

test('LLM-Check: Status/Tasks/Hinweise DE und EN nach setUiLanguage (keine eingefrorene Map)', () => {
  setUiLanguage('de');
  assert.equal(llmStatusLabel('missing'), 'Kein Modell konfiguriert');
  assert.equal(llmStatusLabel('unchecked'), 'Nicht geprüft');
  assert.equal(llmStatusLabel('passed'), 'Bestanden');
  assert.equal(llmStatusLabel('failed'), 'Nicht bestanden');
  assert.equal(llmStatusLabel('stale'), 'Veraltet');
  assert.equal(llmStatusLabel('unbekannt'), 'Nicht geprüft');
  assert.equal(LLM_STATUS_LABELS.passed, 'Bestanden');
  assert.match(llmStatusHint('stale'), /aktive Sprache/);
  assert.equal(llmTaskLabel('json_schema'), 'JSON-Antwort');
  assert.equal(llmTaskSummary(2), 'Aufgaben anzeigen (2)');
  assert.equal(llmCheckMeta({ result: { model: 'm', testedAt: FIXED_TS } }), 'Modell: m · geprüft am 2026-12-27 10:15');

  setUiLanguage('en');
  assert.equal(llmStatusLabel('missing'), 'No model configured');
  assert.equal(llmStatusLabel('unchecked'), 'Not checked');
  assert.equal(llmStatusLabel('passed'), 'Passed');
  assert.equal(llmStatusLabel('failed'), 'Failed');
  assert.equal(llmStatusLabel('stale'), 'Stale');
  assert.equal(llmStatusLabel('unbekannt'), 'Not checked');
  assert.equal(LLM_STATUS_LABELS.passed, 'Passed', 'Getter liefert die aktive Sprache');
  assert.match(llmStatusHint('missing'), /No AI model/);
  assert.match(llmStatusHint('passed'), /passed the check/);
  assert.match(llmStatusHint('failed'), /did not pass/);
  assert.match(llmStatusHint('stale'), /active language/);
  assert.match(llmStatusHint('stale'), /run the test again/);
  assert.equal(llmTaskLabel('json_schema'), 'JSON answer');
  assert.equal(llmTaskLabel('clarify'), 'Ask instead of making things up');
  assert.equal(llmTaskLabel('fremd'), 'fremd');
  assert.equal(llmTaskSummary(1), 'Show tasks (1)');
  assert.equal(llmTaskSummary(0), '');
  const rows = llmTaskRows({ results: [{ id: 'json_schema', passed: true, detail: 'ok' }, { id: 'x', passed: true }] });
  assert.equal(rows[0]?.label, 'JSON answer');
  assert.equal(rows[1]?.label, 'x');
  assert.equal(llmCheckMeta({ result: { model: 'm', testedAt: FIXED_TS } }), 'Model: m · tested on 27/12/2026 10:15');

  // Symbole/Farben sind sprachunabhaengig und bleiben unveraendert.
  assert.deepEqual(Object.keys(LLM_STATUS_LABELS), ['missing', 'unchecked', 'passed', 'failed', 'stale']);
  assert.deepEqual(Object.keys(LLM_STATUS_ICONS), ['missing', 'unchecked', 'passed', 'failed', 'stale']);
  assert.deepEqual(Object.keys(LLM_STATUS_TONES), ['missing', 'unchecked', 'passed', 'failed', 'stale']);
  assert.equal(llmStatusSymbol('passed'), '✓');
  assert.equal(llmStatusTone('stale'), 'warn');
});

test('Formatierung DE vs EN: LLM-Datum ueber Intl, Log-Zahlen im Locale, Trace-Zeit', () => {
  setUiLanguage('de');
  assert.equal(formatLlmDate(FIXED_TS), '2026-12-27 10:15');
  assert.equal(formatLlmDate('2026-12-27'), '2026-12-27');
  assert.equal(formatLlmDate('frei'), 'frei');
  assert.equal(formatLlmDate(''), '');

  setUiLanguage('en');
  assert.equal(formatLlmDate(FIXED_TS), '27/12/2026 10:15');
  assert.equal(formatLlmDate('2026-12-27'), '27/12/2026');

  const usage = { llmRequests: 3, promptTokens: 1234, completionTokens: 5678, cachedRequests: 2 };
  setUiLanguage('de');
  const deUsage = usageSummaryHtml(usage);
  assert.match(deUsage, /LLM-Requests: <b>3<\/b>/);
  assert.match(deUsage, /Tokens gesamt: <b>6\.912<\/b>/);
  assert.match(deUsage, /Prompt 1\.234 \+ Completion 5\.678/);
  assert.match(deUsage, /davon Cache-Hits: 2/);
  assert.equal(usageSummaryHtml({}), 'Noch keine LLM-Tokens erfasst.');
  assert.match(logRowHtml({ ts: 't', route: 'action', query: 'q', response: 'r', duration_ms: 5, prompt_tokens: 1000, completion_tokens: 234, llm_model: 'm' }), /1\.234 \(m\)/);

  setUiLanguage('en');
  const enUsage = usageSummaryHtml(usage);
  assert.match(enUsage, /LLM requests: <b>3<\/b>/);
  assert.match(enUsage, /Total tokens: <b>6,912<\/b>/);
  assert.match(enUsage, /Prompt 1,234 \+ Completion 5,678/);
  assert.match(enUsage, /of which cache hits: 2/);
  assert.equal(usageSummaryHtml({}), 'No LLM tokens recorded yet.');
  assert.match(logRowHtml({ ts: 't', route: 'action', query: 'q', response: 'r', duration_ms: 5, prompt_tokens: 1000, completion_tokens: 234, llm_model: 'm' }), /1,234 \(m\)/);

  for (const lang of ['de', 'en'] as const) {
    setUiLanguage(lang);
    const locale = lang === 'de' ? 'de-DE' : 'en-GB';
    assert.equal(
      formatTraceTime(FIXED_TS),
      new Date(FIXED_TS).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
  }
});

test('Monitor: Antwort/Trace/Status DE und EN, dynamische Werte und t-Ausgabe escaped', () => {
  const result = {
    route: 'action',
    score: 0.8,
    durationMs: 42,
    response: { speech: '<speak>Hallo</speak>', display: { text: 'Hallo Welt' }, followUp: true },
    trace: [{ ts: FIXED_TS, step: 'template.x', detail: { a: 'b' } }],
  };

  setUiLanguage('de');
  const deHtml = monitorAnswerHtml(result, false);
  assert.match(deHtml, /Route: <span class="badge action">action<\/span>/);
  assert.match(deHtml, /Score: 0\.80/);
  assert.match(deHtml, /Dauer: 42 ms/);
  assert.match(deHtml, /· Rückfrage \(Session offen\)/);
  assert.match(deHtml, /Hallo Welt/);
  assert.match(monitorProcessingHtml(), /Verarbeite…/);

  setUiLanguage('en');
  const enHtml = monitorAnswerHtml(result, false);
  assert.match(enHtml, /Route: <span class="badge action">action<\/span>/);
  assert.match(enHtml, /Duration: 42 ms/);
  assert.match(enHtml, /· Follow-up \(session open\)/);
  assert.match(monitorProcessingHtml(), /Processing…/);

  for (const lang of ['de', 'en'] as const) {
    setUiLanguage(lang);
    const traceHtml = monitorTraceHtml([{ ts: FIXED_TS, step: 'template.x', detail: { a: 'b' } }]);
    assert.match(traceHtml, /<span class="ts">\d{2}:\d{2}:\d{2}<\/span>template\.x/);
    assert.match(traceHtml, /<pre>\{&quot;a&quot;:&quot;b&quot;\}<\/pre>/);
  }

  setUiLanguage('en');
  const xssResult = {
    route: '<svg onload="x">',
    durationMs: 1,
    response: { speech: XSS, display: { text: XSS }, followUp: true },
    trace: [{ ts: FIXED_TS, step: '<b>"x"</b>', detail: { note: XSS } }],
  };
  const xssAnswer = monitorAnswerHtml(xssResult, true);
  assert.equal(xssAnswer.includes('<img'), false);
  assert.equal(xssAnswer.includes('<svg'), false);
  assert.ok(xssAnswer.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'));
  const xssTrace = monitorTraceHtml(xssResult.trace);
  assert.equal(xssTrace.includes('<b>'), false);
  assert.ok(xssTrace.includes('&lt;b&gt;&quot;x&quot;&lt;/b&gt;'));
  assert.equal(monitorErrorHtml(XSS).includes('<img'), false);
  assert.match(monitorErrorHtml(XSS), /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);

  // Auch uebersetzte Labels werden vor der Ausgabe escaped.
  const entry = dict['monitor.result.route']!;
  const original = { ...entry };
  try {
    entry.de = XSS;
    entry.en = XSS;
    setUiLanguage('en');
    const html = monitorAnswerHtml(result, false);
    assert.equal(html.includes('<img'), false);
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'));
  } finally {
    entry.de = original.de;
    entry.en = original.en;
  }
});

test('Logs: dynamische Zellen und Labels escaped', () => {
  setUiLanguage('en');
  const html = logRowHtml({
    ts: XSS,
    route: '<script>"r"</script>',
    query: '<img src=x onerror="q">',
    response: '"<b>antwort</b>"',
    duration_ms: 7,
    prompt_tokens: 12,
    completion_tokens: 0,
    llm_model: '<i>"m"</i>',
  });
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('<b>'), false);
  assert.equal(html.includes('<i>'), false);
  assert.ok(html.includes('&lt;img src=x onerror=&quot;q&quot;&gt;'));
  assert.ok(html.includes('&quot;&lt;b&gt;antwort&lt;/b&gt;&quot;'));
  assert.ok(html.includes('12 (&lt;i&gt;&quot;m&quot;&lt;/i&gt;)'));
});

test('Funktionstest: Fehler/Trace/Vorschau DE und EN, Escaping mit < und "', () => {
  setUiLanguage('de');
  const deInvalid = parseArgsJson('{kaputt');
  assert.equal(deInvalid.ok, false);
  if (!deInvalid.ok) assert.match(deInvalid.error, /^Test-Argumente: ungültiges JSON/);
  const deObject = parseArgsJson('[]');
  assert.equal(deObject.ok, false);
  if (!deObject.ok) assert.match(deObject.error, /Test-Argumente: erwartet wird ein JSON-Objekt/);
  assert.equal(formatTrace(null).stepsText, '(keine Datenabrufe)');
  assert.match(traceWarning([{ step: 'template.mcp.error', detail: { error: 'x' } }]), /^Ein Werkzeug war nicht erreichbar\/fehlgeschlagen: Werkzeug \(x\)$/);

  setUiLanguage('en');
  const enInvalid = parseArgsJson('{kaputt');
  assert.equal(enInvalid.ok, false);
  if (!enInvalid.ok) assert.match(enInvalid.error, /^Test arguments: invalid JSON/);
  const enObject = parseArgsJson('[]');
  assert.equal(enObject.ok, false);
  if (!enObject.ok) assert.match(enObject.error, /Test arguments: a JSON object is expected/);
  assert.equal(formatTrace(null).stepsText, '(no data requests)');
  assert.match(traceWarning([{ step: 'template.mcp.error', detail: { error: 'x' } }]), /^A tool was unreachable\/failed: Tool \(x\)$/);

  const trace = [{ step: 'template.mcp.error', detail: { tool: '<tool "x">', error: 'x & y' } }];
  const html = previewHtml({ speech: '<b>"Ergebnis"</b>' }, trace);
  assert.match(html, /<strong>Trace:<\/strong>/);
  assert.ok(html.includes('&lt;tool &quot;x&quot;&gt; (x &amp; y)'));
  assert.ok(html.includes('&lt;b&gt;&quot;Ergebnis&quot;&lt;/b&gt;'));
  assert.equal(html.includes('<b>'), false);
  assert.equal(html.includes('<tool'), false);
  assert.match(previewHtml({ speech: 'ok' }, []), /\(no data requests\)/);
});

function stripComments(source: string): string {
  let out = '';
  let quote: string | null = null;
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    const next = source[i + 1] ?? '';
    if (quote) {
      out += c;
      if (c === '\\') {
        out += next;
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
      i++;
      continue;
    }
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

test('Statischer Check: keine hartkodierten DE-UI-Literale in den eigenen Helfern', () => {
  const dir = join(process.cwd(), 'web', 'js');
  const files = ['monitor.js', 'monitor-view.js', 'logs.js', 'llm-check-view.js', 'function-test.js'];
  // Allowlist: rein technische Tokens/IDs/Klassen/Regexe (z. B. CSS-Klassen,
  // i18n-Keys, 'ok'/'error'/'warn', Trennzeichen). Deutsche UI-Saetze sind
  // ausschliesslich im Dictionary und enthalten Umlaute/ss bzw. die unten
  // gelisteten Begriffe - beides darf im Code nicht mehr vorkommen.
  const forbidden = [
    'Kein Modell konfiguriert',
    'Nicht geprüft',
    'Bestanden',
    'Nicht bestanden',
    'Veraltet',
    'Komfortfunktionen',
    'Modell, Endpoint',
    'JSON-Antwort',
    'Parameter aus Satz',
    'Vorlagenwahl',
    'Nachfragen statt Erfinden',
    'Vorlagenausgabe',
    'Aufgaben anzeigen',
    'Modell:',
    'geprüft am',
    'Test-Argumente',
    'JSON-Objekt',
    'keine Datenabrufe',
    'Werkzeug',
    'nicht erreichbar/fehlgeschlagen',
    'Verarbeite',
    'Dauer:',
    'Rückfrage',
    'Route:',
    'Vorgang(e)',
    'nicht gefunden',
    'unbekannt',
    'MCP-Prüfung',
    'MCP-Server im Paket',
    'Nichts zu prüfen',
    'LLM-Requests',
    'Tokens gesamt',
    'Cache-Hits',
    'LLM-Tokens erfasst',
    'Logs fehlgeschlagen',
    'Trace:',
  ];
  for (const file of files) {
    const raw = readFileSync(join(dir, file), 'utf8');
    const code = stripComments(raw);
    assert.equal(/[äöüÄÖÜß]/.test(code), false, `${file}: Umlaut/ss ausserhalb des Dictionaries`);
    for (const needle of forbidden) {
      assert.equal(code.includes(needle), false, `${file}: hartkodiertes DE-Literal "${needle}"`);
    }
    assert.equal(code.includes('data-i18n-html'), false, `${file}: data-i18n-html ist verboten`);
    assert.equal(/innerHTML\s*=\s*[^;]*\bt\(/.test(code), false, `${file}: innerHTML mit t(`);
  }

  const monitorView = readFileSync(join(dir, 'monitor-view.js'), 'utf8');
  assert.match(monitorView, /toLocaleTimeString\(uiLocaleTag\(\)/);
  const logs = readFileSync(join(dir, 'logs.js'), 'utf8');
  assert.match(logs, /toLocaleString\(uiLocaleTag\(\)/);
  assert.equal(logs.includes("'de-DE'"), false, 'logs.js nutzt uiLocaleTag statt festem de-DE');
  const llmCheck = readFileSync(join(dir, 'llm-check-view.js'), 'utf8');
  assert.match(llmCheck, /new Intl\.DateTimeFormat\(locale,/);
  assert.match(llmCheck, /const locale = uiLocaleTag\(\)/);
  const monitor = readFileSync(join(dir, 'monitor.js'), 'utf8');
  assert.match(monitor, /monitorAnswerHtml\(/);
  assert.match(monitor, /monitorTraceHtml\(/);
});
