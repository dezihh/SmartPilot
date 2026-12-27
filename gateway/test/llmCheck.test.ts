// Deterministische Tests der KI-Eignungspruefung: fester Mock-LLM (kein Netz),
// Bewertung ohne Selbsturteil, Bestanden-Regel, Fingerprint/Stale, fehlende
// Konfiguration und Fehlerpfade.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ADMIN_TOKEN = 'test-secret';
process.env.API_TOKEN = 'test-query-secret';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'test-model';
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'llm-check-')), 'db.sqlite');

const {
  LLM_CHECK_VERSION,
  LlmNotConfiguredError,
  computeLlmFingerprint,
  evaluateLlmCheck,
  llmCheckStatus,
  normalizeLlmValue,
  runLlmCheck,
} = await import('../src/core/llmCheck.js');
const { initDb } = await import('../src/db/schema.js');
const { config } = await import('../src/config.js');
const { deleteSetting, getSetting, setSetting } = await import('../src/db/settings.js');

initDb(process.env.DB_PATH!, false);

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'test-model';

const GOOD = [
  '{"answer":"Paris","confidence":0.95}',
  '{"ort":"Muenchen","einheit":"Grad Celsius"}',
  '{"id":"light"}',
  '{"needs_clarification":true,"question":"Wann soll ich dich an den Müll erinnern?"}',
  '{"status":"ok","message":"Temperatur: 21 Grad"}',
];

type MockReply =
  | { content: string | null }
  | { status: number; text?: string }
  | { error: { name: string; message: string } };

let queue: MockReply[] = [];
let calls: { url: string; body: Record<string, unknown> }[] = [];
const originalFetch = globalThis.fetch;

function fakeResponse(content: string | null): Response {
  const payload = { choices: [{ message: { role: 'assistant', content } }] };
  return {
    ok: true,
    status: 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

function stubLlm(replies: MockReply[]): void {
  queue = [...replies];
  calls = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    });
    const next = queue.shift();
    if (!next) throw new Error('unerwarteter LLM-Aufruf');
    if ('error' in next) {
      const err = new Error(next.error.message);
      err.name = next.error.name;
      throw err;
    }
    if ('status' in next) {
      return {
        ok: false,
        status: next.status,
        text: async () => next.text ?? 'fehler',
        json: async () => ({}),
      } as unknown as Response;
    }
    return fakeResponse(next.content);
  }) as typeof fetch;
}

function stubContents(contents: (string | null)[]): void {
  stubLlm(contents.map((content) => ({ content })));
}

beforeEach(() => {
  config.llm.baseUrl = BASE_URL;
  config.llm.apiKey = 'test-key';
  config.llm.model = MODEL;
  deleteSetting('llm_check_result');
  queue = [];
  calls = [];
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('Bestanden-Regel: Pflichtaufgabe JSON + mindestens 4 von 5', () => {
  const mk = (ids: [string, boolean][]) => ids.map(([id, passed]) => ({ id, passed }));
  assert.deepEqual(evaluateLlmCheck(mk([['json_schema', true], ['a', true], ['b', true], ['c', true]])), {
    passed: true,
    score: 4,
  });
  assert.deepEqual(evaluateLlmCheck(mk([['json_schema', true], ['a', true], ['b', true]])), {
    passed: false,
    score: 3,
  });
  assert.deepEqual(evaluateLlmCheck(mk([['json_schema', false], ['a', true], ['b', true], ['c', true], ['d', true]])), {
    passed: false,
    score: 4,
  });
  assert.deepEqual(evaluateLlmCheck(mk([['json_schema', true], ['a', true], ['b', true], ['c', true], ['d', true]])), {
    passed: true,
    score: 5,
  });
});

test('Normalisierung: Gross/Klein und Umlaute tolerant', () => {
  assert.equal(normalizeLlmValue('München'), normalizeLlmValue('MUENCHEN'));
  assert.equal(normalizeLlmValue('Muenchen'), normalizeLlmValue('munchen'));
  assert.equal(normalizeLlmValue('Temperatur: 21 Grad'), 'temperatur 21 grad');
  assert.equal(normalizeLlmValue('°C'), normalizeLlmValue('c'));
});

test('gute Antworten: 5/5 bestanden, Ergebnis gespeichert, keine Secrets/URLs', async () => {
  stubContents(GOOD);
  const result = await runLlmCheck();
  assert.equal(result.passed, true);
  assert.equal(result.score, 5);
  assert.equal(result.version, LLM_CHECK_VERSION);
  assert.equal(result.model, MODEL);
  assert.equal(result.fingerprint, computeLlmFingerprint(MODEL, BASE_URL));
  assert.equal(result.results.length, 5);
  assert.ok(result.results.every((r) => r.passed));

  assert.equal(calls.length, 5, 'eine Aufgabe nach der anderen');
  for (const call of calls) {
    assert.match(call.url, /\/chat\/completions$/);
    assert.equal(call.body.model, MODEL);
    assert.ok(Number(call.body.max_tokens) <= 800, 'kleines max_tokens');
  }

  const stored = getSetting('llm_check_result') ?? '';
  assert.equal(stored.includes(BASE_URL), false, 'keine Endpoint-URL im Klartext');
  assert.equal(stored.includes('test-key'), false, 'kein API-Key');
  assert.equal(JSON.parse(stored).fingerprint, result.fingerprint);

  const status = llmCheckStatus();
  assert.equal(status.configured, true);
  assert.equal(status.status, 'passed');
  assert.equal(status.result?.score, 5);
  assert.equal(status.result?.model, MODEL);
  const serialized = JSON.stringify(status);
  assert.equal(serialized.includes(BASE_URL), false);
  assert.equal(serialized.includes('test-key'), false);
  assert.equal('fingerprint' in (status.result ?? {}), false);
});

test('teilweise richtig: 4/5 mit bestandener Pflichtaufgabe -> bestanden', async () => {
  stubContents([GOOD[0]!, GOOD[1]!, '{"id":"timer"}', GOOD[3]!, GOOD[4]!]);
  const result = await runLlmCheck();
  assert.equal(result.score, 4);
  assert.equal(result.passed, true);
  assert.equal(result.results.find((r) => r.id === 'template_choice')?.passed, false);
  assert.equal(llmCheckStatus().status, 'passed');
});

test('Pflichtaufgabe fehlt: 4/5 ohne JSON-Schema -> nicht bestanden', async () => {
  stubContents(['{"answer":"Paris","confidence":2}', GOOD[1]!, GOOD[2]!, GOOD[3]!, GOOD[4]!]);
  const result = await runLlmCheck();
  assert.equal(result.score, 4);
  assert.equal(result.passed, false, 'JSON-Aufgabe ist Pflicht');
  assert.match(result.results[0]?.detail ?? '', /confidence/);
  assert.equal(llmCheckStatus().status, 'failed');
});

test('falsche Antworten: Wert-/Feldpruefung schlaegt zu', async () => {
  stubContents([
    '{"answer":"Paris","confidence":"hoch"}',
    '{"ort":"Hamburg","einheit":"Fahrenheit"}',
    '{"id":"weather"}',
    '{"needs_clarification":false,"question":""}',
    '{"status":"warn","message":"Temperatur: 21 Grad"}',
  ]);
  const result = await runLlmCheck();
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.ok(result.results.every((r) => !r.passed));
});

test('ungueltiges JSON: alle Aufgaben scheitern ohne Crash', async () => {
  stubContents(Array(5).fill('Das ist kein JSON'));
  const result = await runLlmCheck();
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.match(result.results[0]?.detail ?? '', /kein gültiges JSON/);
  assert.equal(llmCheckStatus().status, 'failed');
});

test('leere Antworten: alle Aufgaben scheitern', async () => {
  stubContents([null, '', '   ', null, '']);
  const result = await runLlmCheck();
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.equal(result.results.length, 5);
});

test('Rückfrage mit erfundenem Detail wird abgelehnt', async () => {
  stubContents([GOOD[0]!, GOOD[1]!, GOOD[2]!, '{"needs_clarification":true,"question":"Soll ich dich morgen um 18:00 Uhr erinnern?"}', GOOD[4]!]);
  const result = await runLlmCheck();
  const clarify = result.results.find((r) => r.id === 'clarify');
  assert.equal(clarify?.passed, false);
  assert.match(clarify?.detail ?? '', /erfundenes Detail/);
});

test('Timeout/HTTP-Fehler je Aufgabe werden als Fehlschlag gewertet, ohne Secrets', async () => {
  stubLlm([
    { error: { name: 'TimeoutError', message: 'timeout http://127.0.0.1:9/v1' } },
    { status: 500, text: 'interner fehler mit geheimem text' },
    { error: { name: 'Error', message: 'kaputt' } },
    { content: GOOD[3]! },
    { content: GOOD[4]! },
  ]);
  const result = await runLlmCheck();
  assert.equal(result.passed, false);
  assert.equal(result.score, 2);
  assert.equal(result.results[0]?.detail, 'Zeitüberschreitung beim Modellaufruf');
  assert.equal(result.results[1]?.detail, 'Modellaufruf fehlgeschlagen (HTTP 500)');
  assert.equal(result.results[2]?.detail, 'Modellaufruf fehlgeschlagen');
  const text = JSON.stringify(result);
  assert.equal(text.includes(BASE_URL), false);
  assert.equal(text.includes('geheimem'), false);
});

test('fehlende LLM-Konfiguration: Status missing und sauberer Fehler ohne Testlauf', async () => {
  config.llm.model = '';
  assert.deepEqual(llmCheckStatus(), {
    configured: false,
    status: 'missing',
    model: null,
    version: LLM_CHECK_VERSION,
    result: null,
  });
  await assert.rejects(() => runLlmCheck(), LlmNotConfiguredError);
  assert.equal(calls.length, 0, 'kein Modellaufruf');

  config.llm.baseUrl = '';
  config.llm.model = MODEL;
  assert.equal(llmCheckStatus().status, 'missing');
  await assert.rejects(() => runLlmCheck(), LlmNotConfiguredError);
  assert.equal(calls.length, 0);
});

test('Status: unchecked bei fehlendem oder kaputtem Ergebnis', () => {
  assert.equal(llmCheckStatus().status, 'unchecked');
  assert.equal(llmCheckStatus().result, null);
  setSetting('llm_check_result', 'kein json');
  assert.equal(llmCheckStatus().status, 'unchecked');
  setSetting('llm_check_result', '{"version":1}');
  assert.equal(llmCheckStatus().status, 'unchecked');
});

test('Fingerprint-Wechsel (Modell, Endpoint, Version) -> veraltet, nie bestanden', async () => {
  stubContents(GOOD);
  const first = await runLlmCheck();
  assert.equal(llmCheckStatus().status, 'passed');

  config.llm.model = 'anderes-modell';
  const modelChanged = llmCheckStatus();
  assert.equal(modelChanged.status, 'stale');
  assert.equal(modelChanged.result?.passed, true, 'altes Ergebnis bleibt sichtbar');
  assert.equal(modelChanged.result?.model, MODEL);
  config.llm.model = MODEL;

  config.llm.baseUrl = 'http://127.0.0.1:10/v1';
  assert.equal(llmCheckStatus().status, 'stale');
  config.llm.baseUrl = BASE_URL;
  assert.equal(llmCheckStatus().status, 'passed');

  const stored = JSON.parse(getSetting('llm_check_result')!) as Record<string, unknown>;
  setSetting('llm_check_result', JSON.stringify({ ...stored, version: LLM_CHECK_VERSION - 1 }));
  assert.equal(llmCheckStatus().status, 'stale');

  setSetting('llm_check_result', JSON.stringify({ ...stored, fingerprint: 'anderer-hash' }));
  assert.equal(llmCheckStatus().status, 'stale');
  assert.equal(first.passed, true);
});

test('computeLlmFingerprint ist deterministisch und bindet Modell, Endpoint, Version', () => {
  const a = computeLlmFingerprint('m', 'http://a', 1);
  assert.equal(a, computeLlmFingerprint('m', 'http://a', 1));
  assert.notEqual(a, computeLlmFingerprint('m2', 'http://a', 1));
  assert.notEqual(a, computeLlmFingerprint('m', 'http://b', 1));
  assert.notEqual(a, computeLlmFingerprint('m', 'http://a', 2));
  assert.equal(a.includes('http'), false);
});
