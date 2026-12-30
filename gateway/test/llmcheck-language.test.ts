// KI-Akzeptanztest DE/EN: Fingerprint-Vertrag (DE bitgleich, EN eigener Hash,
// Sprachwechsel stale), EN-Aufgaben/Grader/Details, Alt-Ergebnis-Fallback,
// Persistenz und keine echten Netzaufrufe.
import { test, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ADMIN_TOKEN = 'test-secret';
process.env.API_TOKEN = 'test-query-secret';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'test-model';
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'llm-check-lang-')), 'db.sqlite');

const {
  LLM_CHECK_VERSION,
  LLM_CHECK_SETTING_KEY,
  computeLlmFingerprint,
  llmCheckStatus,
  runLlmCheck,
} = await import('../src/core/llmCheck.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { config } = await import('../src/config.js');
const { deleteSetting, getSetting, setSetting } = await import('../src/db/settings.js');

closeDb();
initDb(process.env.DB_PATH!, false);

const BASE_URL = 'http://127.0.0.1:9/v1';
const MODEL = 'test-model';
const TASK_IDS = ['json_schema', 'params_extract', 'template_choice', 'clarify', 'template_output'];

const DE_GOOD = [
  '{"answer":"Paris","confidence":0.95}',
  '{"ort":"Muenchen","einheit":"Grad Celsius"}',
  '{"id":"light"}',
  '{"needs_clarification":true,"question":"Wann soll ich dich an den Müll erinnern?"}',
  '{"status":"ok","message":"Temperatur: 21 Grad"}',
];

const EN_GOOD = [
  '{"answer":"Paris","confidence":0.95}',
  '{"ort":"Munich","einheit":"Celsius"}',
  '{"id":"light"}',
  '{"needs_clarification":true,"question":"When should I remind you to take out the trash?"}',
  '{"status":"ok","message":"Temperature: 21 degrees"}',
];

type MockReply =
  | { content: string | null }
  | { status: number; text?: string }
  | { error: { name: string; message: string } };

let queue: MockReply[] = [];
let calls: { url: string; body: Record<string, unknown> }[] = [];
const originalFetch = globalThis.fetch;

function stubLlm(replies: MockReply[]): void {
  queue = [...replies];
  calls = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    });
    const next = queue.shift();
    if (!next) throw new Error('unerwarteter Netzaufruf im Test');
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
    const payload = { choices: [{ message: { role: 'assistant', content: next.content } }] };
    return {
      ok: true,
      status: 200,
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    } as unknown as Response;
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
  deleteSetting('assistant_language');
  queue = [];
  calls = [];
  stubLlm([]);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(() => {
  closeDb();
});

test('DE-Fingerprint ist bitgleich bisher; EN hat einen eigenen Hash', () => {
  assert.equal(LLM_CHECK_VERSION, 1);
  const expectedDe = createHash('sha256')
    .update(`${LLM_CHECK_VERSION}\n${MODEL}\n${BASE_URL}`)
    .digest('hex')
    .slice(0, 32);
  assert.equal(computeLlmFingerprint(MODEL, BASE_URL), expectedDe);
  assert.equal(computeLlmFingerprint(MODEL, BASE_URL, LLM_CHECK_VERSION), expectedDe);
  assert.equal(computeLlmFingerprint(MODEL, BASE_URL, LLM_CHECK_VERSION, 'de'), expectedDe);
  const expectedEn = createHash('sha256')
    .update(`${LLM_CHECK_VERSION}\n${MODEL}\n${BASE_URL}\nen`)
    .digest('hex')
    .slice(0, 32);
  assert.equal(computeLlmFingerprint(MODEL, BASE_URL, LLM_CHECK_VERSION, 'en'), expectedEn);
  assert.notEqual(expectedEn, expectedDe);
  assert.notEqual(
    computeLlmFingerprint(MODEL, BASE_URL, LLM_CHECK_VERSION, 'en'),
    computeLlmFingerprint(MODEL, BASE_URL, LLM_CHECK_VERSION, 'de')
  );
});

test('Alt-Ergebnis ohne language bleibt unter DE gueltig; en/de-Wechsel ergibt stale', () => {
  setSetting(
    LLM_CHECK_SETTING_KEY,
    JSON.stringify({
      version: LLM_CHECK_VERSION,
      model: MODEL,
      fingerprint: computeLlmFingerprint(MODEL, BASE_URL),
      testedAt: '2026-12-29T00:00:00.000Z',
      passed: true,
      score: 5,
      results: [{ id: 'json_schema', passed: true, detail: 'JSON gültig, Felder und Wertebereich stimmen' }],
    })
  );
  const deStatus = llmCheckStatus();
  assert.equal(deStatus.status, 'passed', 'altes DE-Ergebnis wird nicht stale');
  assert.equal(deStatus.result?.passed, true);
  assert.equal(deStatus.result?.language, 'de', 'Alt ohne Feld gilt als de');
  assert.equal('fingerprint' in (deStatus.result ?? {}), false);

  setSetting('assistant_language', 'en');
  const enStatus = llmCheckStatus();
  assert.equal(enStatus.status, 'stale', 'de -> en ist stale');
  assert.equal(enStatus.result?.passed, true, 'altes Ergebnis bleibt sichtbar');

  setSetting('assistant_language', 'de');
  assert.equal(llmCheckStatus().status, 'passed', 'zurueck auf de passt der alte DE-Hash wieder');

  // Toleranter Leser: ungueltige Sprachangabe im Alt-JSON faellt auf de.
  setSetting(
    LLM_CHECK_SETTING_KEY,
    JSON.stringify({
      version: LLM_CHECK_VERSION,
      model: MODEL,
      fingerprint: computeLlmFingerprint(MODEL, BASE_URL),
      testedAt: '2026-12-29T00:00:00.000Z',
      passed: true,
      score: 5,
      results: [],
      language: 'fr',
    })
  );
  assert.equal(llmCheckStatus().status, 'passed');
  assert.equal(llmCheckStatus().result?.language, 'de');
});

test('EN-Lauf: gleiche Task-IDs/Schwellen, EN-Prompts und Details, EN-Fingerprint gespeichert', async () => {
  setSetting('assistant_language', 'en');
  stubContents(EN_GOOD);
  const result = await runLlmCheck();
  assert.equal(result.passed, true);
  assert.equal(result.score, 5);
  assert.equal(result.version, LLM_CHECK_VERSION);
  assert.equal(result.language, 'en');
  assert.equal(result.fingerprint, computeLlmFingerprint(MODEL, BASE_URL, LLM_CHECK_VERSION, 'en'));
  assert.deepEqual(result.results.map((r) => r.id), TASK_IDS);
  assert.deepEqual(result.results.map((r) => r.passed), [true, true, true, true, true]);
  assert.equal(result.results[0]?.detail, 'JSON valid, fields and value range correct');
  assert.equal(result.results[1]?.detail, 'Place and unit correctly recognized');
  assert.equal(result.results[2]?.detail, 'Template "light" chosen');
  assert.equal(result.results[3]?.detail, 'Follow-up question asked, no detail invented');
  assert.equal(result.results[4]?.detail, 'Template output correctly formatted');

  assert.equal(calls.length, 5, 'eine Aufgabe nach der anderen');
  assert.ok(calls.every((c) => /\/chat\/completions$/.test(c.url)));
  assert.deepEqual(calls.map((c) => c.body.max_tokens), [200, 800, 100, 800, 800], 'gleiche Token-Grenzen');
  const messages = calls.map((c) => c.body.messages as { role: string; content: string }[]);
  for (const msgs of messages) {
    assert.equal(msgs[0]?.role, 'system');
    assert.match(msgs[0]?.content ?? '', /^You are a helpful assistant\./);
    assert.equal((msgs[0]?.content ?? '').includes('Antworte ausschliesslich'), false);
  }
  assert.match(messages[0]![1]!.content, /What is the capital of France\?/);
  assert.match(messages[1]![1]!.content, /Please tell me the weather for Munich in Celsius\./);
  assert.match(messages[1]![1]!.content, /with the fields "ort" and "einheit"/);
  assert.match(messages[2]![1]!.content, /Please turn on the light in the living room\./);
  assert.match(messages[3]![1]!.content, /Remind me to take out the trash\./);
  assert.match(messages[3]![1]!.content, /"needs_clarification": true/);
  assert.match(messages[4]![1]!.content, /Temperature: <value> degrees/);
  assert.match(messages[4]![1]!.content, /with the fields "status" and "message"/);

  const stored = JSON.parse(getSetting(LLM_CHECK_SETTING_KEY) ?? '{}') as Record<string, unknown>;
  assert.equal(stored.language, 'en');
  assert.equal(stored.fingerprint, result.fingerprint);
  assert.equal(stored.fingerprint === computeLlmFingerprint(MODEL, BASE_URL), false);
  const row = getDb()
    .prepare('SELECT COUNT(*) AS n FROM settings WHERE key = ?')
    .get(LLM_CHECK_SETTING_KEY) as { n: number };
  assert.equal(row.n, 1, 'weiterhin nur ein Ergebnis gespeichert');

  assert.equal(llmCheckStatus().status, 'passed');
  setSetting('assistant_language', 'de');
  assert.equal(llmCheckStatus().status, 'stale', 'en -> de ist stale');
  setSetting('assistant_language', 'en');
  assert.equal(llmCheckStatus().status, 'passed');
});

test('EN-Grader prueft EN-Erwartungen: deutsche Antworten bestehen nicht', async () => {
  setSetting('assistant_language', 'en');
  stubContents([
    '{"answer":"Paris","confidence":0.95}',
    '{"ort":"München","einheit":"Grad Celsius"}',
    '{"id":"light"}',
    '{"needs_clarification":true,"question":"Soll ich dich morgen erinnern?"}',
    '{"status":"ok","message":"Temperatur: 21 Grad"}',
  ]);
  const result = await runLlmCheck();
  assert.deepEqual(result.results.map((r) => r.id), TASK_IDS);
  assert.equal(result.results[0]?.passed, true);
  assert.equal(result.results[1]?.passed, false, 'München/Grad Celsius ist nicht die EN-Erwartung');
  assert.equal(result.results[1]?.detail, 'Field "ort" has the wrong value');
  assert.equal(result.results[2]?.passed, true);
  assert.equal(result.results[3]?.passed, false, 'erfundener Tag wird auch im EN-Grader abgelehnt');
  assert.match(result.results[3]?.detail ?? '', /invented detail \(day\)/);
  assert.equal(result.results[4]?.passed, false, 'deutsche Vorlagenausgabe besteht EN nicht');
  assert.equal(result.results[4]?.detail, 'Field "message" does not match the specification');
  assert.equal(result.score, 2);
  assert.equal(result.passed, false);
});

test('DE-Lauf bleibt unveraendert: DE-Prompts, DE-Details, DE-Fingerprint', async () => {
  deleteSetting('assistant_language');
  stubContents(DE_GOOD);
  const result = await runLlmCheck();
  assert.equal(result.passed, true);
  assert.equal(result.score, 5);
  assert.equal(result.language, 'de');
  assert.equal(result.fingerprint, computeLlmFingerprint(MODEL, BASE_URL));
  assert.equal(result.results[0]?.detail, 'JSON gültig, Felder und Wertebereich stimmen');
  assert.equal(result.results[1]?.detail, 'Ort und Einheit korrekt erkannt');
  assert.equal(result.results[2]?.detail, 'Vorlage "Licht schalten" gewählt');
  assert.equal(result.results[3]?.detail, 'Rückfrage gestellt, kein Detail erfunden');
  assert.equal(result.results[4]?.detail, 'Vorlagenausgabe korrekt formatiert');
  const messages = calls.map((c) => c.body.messages as { role: string; content: string }[]);
  assert.match(messages[0]![0]!.content, /^Du bist ein hilfsbereiter Assistent\./);
  assert.match(messages[0]![1]!.content, /Was ist die Hauptstadt von Frankreich\?/);
  assert.match(messages[4]![1]!.content, /Temperatur: <Wert> Grad/);
});

test('EN-Fehlerdetails und Konfigurationsfehler sind englisch', async () => {
  setSetting('assistant_language', 'en');
  stubLlm([
    { error: { name: 'TimeoutError', message: 'timeout' } },
    { status: 500, text: 'interner fehler' },
    { error: { name: 'Error', message: 'kaputt' } },
    { content: 'kein json' },
    { content: 'kein json' },
  ]);
  const result = await runLlmCheck();
  assert.equal(result.results[0]?.detail, 'Timeout during model call');
  assert.equal(result.results[1]?.detail, 'Model call failed (HTTP 500)');
  assert.equal(result.results[2]?.detail, 'Model call failed');
  assert.equal(result.results[3]?.detail, 'Response was not a valid JSON object');
  assert.equal(result.results[4]?.detail, 'Response was not a valid JSON object');

  config.llm.model = '';
  await assert.rejects(() => runLlmCheck(), /No AI model configured/);
  config.llm.model = MODEL;
});
