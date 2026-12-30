// Verhaltenstests fuer die Client-Fehlergrenze (web/js/api-errors.js) und
// die Integration in api() aus web/js/lib.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatApiError, type ApiClientError } from '../web/js/api-errors.js';
import { API_ERROR_CODE_MESSAGES, API_ERROR_PATTERNS } from '../web/js/api-error-catalog.js';
import { setUiLanguage } from '../web/js/i18n.js';
import { api } from '../web/js/lib.js';
import { isDangerAckRejection } from '../web/js/packages-view.js';

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { body: { dataset: {} } },
});

test('DE: Meldung exakt <status>: <rawText.slice(0,200)> samt Properties', () => {
  setUiLanguage('de');
  const rawText = '{"error":"kaputt"}';
  const data = { error: 'kaputt' };
  const err = formatApiError({ status: 400, rawText, data, language: 'de' });
  assert.equal(err.message, '400: {"error":"kaputt"}');
  assert.equal(err.status, 400);
  assert.deepEqual(err.data, data);
  assert.equal(err.rawText, rawText);
});

test('DE: leerer Body bleibt "status: ", langer Body wird in message gekuerzt', () => {
  const empty = formatApiError({ status: 404, rawText: '', data: null, language: 'de' });
  assert.equal(empty.message, '404: ');
  assert.equal(empty.rawText, '');

  const raw = 'x'.repeat(250);
  const long = formatApiError({ status: 500, rawText: raw, data: null, language: 'de' });
  assert.equal(long.message, `500: ${raw.slice(0, 200)}`);
  assert.equal(long.rawText, raw);
});

test('Sprache ohne explizites language folgt getUiLanguage', () => {
  setUiLanguage('de');
  assert.equal(formatApiError({ status: 404, rawText: 'roh', data: null }).message, '404: roh');
  setUiLanguage('en');
  assert.equal(formatApiError({ status: 404, rawText: 'roh', data: null }).message, '404: Not found (HTTP 404).');
  setUiLanguage('de');
});

test('EN: bekannter Code gewinnt, kein deutscher Rohtext, rawText bleibt', () => {
  setUiLanguage('en');
  const rawText = '{"error":"language muss de oder en sein","code":"invalid_language"}';
  const data = { error: 'language muss de oder en sein', code: 'invalid_language' };
  const err = formatApiError({ status: 400, rawText, data, language: 'en' });
  assert.equal(err.message, `400: ${API_ERROR_CODE_MESSAGES.invalid_language}`);
  assert.equal(err.message, "400: Invalid language. Use 'de' or 'en'.");
  assert.equal(err.message.includes('language muss'), false);
  assert.equal(err.status, 400);
  assert.deepEqual(err.data, data);
  assert.equal(err.rawText, rawText);
  setUiLanguage('de');
});

test('EN: neue Katalog-Codes (Kollision/Modus/Param) gewinnen, DE bleibt Rohtext', () => {
  const cases: Array<[string, number]> = [
    ['invalid_param_value', 400],
    ['name_conflict_exact', 409],
    ['name_conflict_similar', 409],
    ['invalid_action_mode_for_rules', 400],
  ];
  for (const [code, status] of cases) {
    const rawText = `{"error":"deutscher Rohtext","code":"${code}"}`;
    const data = { error: 'deutscher Rohtext', code };
    const en = formatApiError({ status, rawText, data, language: 'en' });
    assert.equal(en.message, `${status}: ${API_ERROR_CODE_MESSAGES[code]}`, `code=${code}`);
    assert.equal(en.message.includes('deutscher Rohtext'), false, `code=${code}`);
    assert.equal(en.status, status);
    assert.deepEqual(en.data, data);
    assert.equal(en.rawText, rawText);

    const de = formatApiError({ status, rawText, data, language: 'de' });
    assert.equal(de.message, `${status}: ${rawText}`, `code=${code}`);
    assert.deepEqual(de.data, data);
  }
});

test('EN: unbekannter Code/unbekannter Text -> generische EN-Meldung ohne DE-Rohtext', () => {
  const rawText = '{"error":"Paket nicht gefunden"}';
  const data = { error: 'Paket nicht gefunden' };
  const err = formatApiError({ status: 404, rawText, data, language: 'en' });
  assert.equal(err.message, '404: Not found (HTTP 404).');
  assert.equal(err.message.includes('Paket'), false);
  assert.equal(err.message.includes('nicht'), false);
  assert.equal(err.status, 404);
  assert.deepEqual(err.data, data);
  assert.equal(err.rawText, rawText);

  const plain = formatApiError({ status: 500, rawText: 'kaputt', data: null, language: 'en' });
  assert.equal(plain.message, '500: Server error (HTTP 500).');
  assert.equal(plain.message.includes('kaputt'), false);
  assert.equal(plain.rawText, 'kaputt');
});

test('EN: Statusklassen sind generisch abgedeckt (Entscheidungstabelle)', () => {
  const cases: Array<[number, string]> = [
    [400, 'Bad request'],
    [401, 'Authentication required'],
    [403, 'Access denied'],
    [404, 'Not found'],
    [409, 'Conflict'],
    [413, 'Payload too large'],
    [429, 'Too many requests'],
    [500, 'Server error'],
    [503, 'Server error'],
    [418, 'Request failed'],
    [302, 'Request failed'],
  ];
  for (const [status, label] of cases) {
    const err = formatApiError({ status, rawText: 'deutscher rohtext', data: null, language: 'en' });
    assert.equal(err.message, `${status}: ${label} (HTTP ${status}).`, `status=${status}`);
    assert.equal(err.message.startsWith(`${status}: `), true);
    assert.equal(err.message.includes('deutscher'), false);
  }
});

test('EN: Code hat Vorrang vor Textmuster, Muster greifen nur verankert', () => {
  const saved = API_ERROR_PATTERNS.slice();
  API_ERROR_PATTERNS.push({ pattern: /^kaputt$/, message: 'Pattern matched.' });
  try {
    const byCode = formatApiError({
      status: 400,
      rawText: 'kaputt',
      data: { code: 'invalid_language' },
      language: 'en',
    });
    assert.equal(byCode.message, `400: ${API_ERROR_CODE_MESSAGES.invalid_language}`);

    const byPattern = formatApiError({ status: 400, rawText: 'kaputt', data: { error: 'kaputt' }, language: 'en' });
    assert.equal(byPattern.message, '400: Pattern matched.');

    const noMatch = formatApiError({ status: 400, rawText: 'nicht kaputt', data: null, language: 'en' });
    assert.equal(noMatch.message, '400: Bad request (HTTP 400).');
  } finally {
    API_ERROR_PATTERNS.length = 0;
    API_ERROR_PATTERNS.push(...saved);
  }
});

test('EN: Prototyp-Namen als Code sind sicher (kein Katalogtreffer)', () => {
  for (const code of ['__proto__', 'constructor', 'toString']) {
    const err = formatApiError({ status: 400, rawText: 'roh', data: { code }, language: 'en' });
    assert.equal(err.message, '400: Bad request (HTTP 400).', `code=${code}`);
    assert.equal(err.message.includes('[object Object]'), false);
  }
});

async function withFetch(response: { status: number; body: string }, fn: (calls: { url: string; init?: RequestInit }[]) => Promise<void>) {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return {
      ok: false,
      status: response.status,
      text: async () => response.body,
    };
  }) as unknown as typeof fetch;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function callApiError(path: string): Promise<ApiClientError | null> {
  try {
    await api(path);
    return null;
  } catch (e) {
    return e as ApiClientError;
  }
}

test('api(): DE-Fehler behaelt bisherige Meldung und Properties', async () => {
  setUiLanguage('de');
  const raw = '{"error":"kaputt","code":"some_code"}';
  await withFetch({ status: 400, body: raw }, async (calls) => {
    const err = await callApiError('/test');
    assert.ok(err);
    assert.equal(err.message, `400: ${raw}`);
    assert.equal(err.status, 400);
    assert.deepEqual(err.data, { error: 'kaputt', code: 'some_code' });
    assert.equal(err.rawText, raw);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.init?.cache, 'no-store', 'api() must bypass the browser cache');
    const headers = calls[0]!.init?.headers as Record<string, string>;
    assert.equal(Object.hasOwn(headers, 'Accept-Language'), false);
  });
});

test('api(): DE JSON-Parse-Fehler setzt data null und Meldung roh', async () => {
  setUiLanguage('de');
  await withFetch({ status: 502, body: '<html>kaputt</html>' }, async () => {
    const err = await callApiError('/test');
    assert.ok(err);
    assert.equal(err.message, '502: <html>kaputt</html>');
    assert.equal(err.status, 502);
    assert.equal(err.data, null);
    assert.equal(err.rawText, '<html>kaputt</html>');
  });
});

test('api(): EN uebersetzt bekannten Code und behaelt die Grenze stabil', async () => {
  setUiLanguage('en');
  const raw = '{"error":"language muss de oder en sein","code":"invalid_language"}';
  await withFetch({ status: 400, body: raw }, async () => {
    const err = await callApiError('/test');
    assert.ok(err);
    assert.equal(err.message, `400: ${API_ERROR_CODE_MESSAGES.invalid_language}`);
    assert.equal(err.message.includes('language muss'), false);
    assert.equal(err.status, 400);
    assert.deepEqual(err.data, { error: 'language muss de oder en sein', code: 'invalid_language' });
    assert.equal(err.rawText, raw);
  });
  setUiLanguage('de');
});

test('api(): EN unbekannter Fehler zeigt keine deutsche Rohmeldung', async () => {
  setUiLanguage('en');
  const raw = '{"error":"Paket nicht gefunden"}';
  await withFetch({ status: 404, body: raw }, async () => {
    const err = await callApiError('/test');
    assert.ok(err);
    assert.equal(err.message, '404: Not found (HTTP 404).');
    assert.equal(err.message.includes('Paket'), false);
    assert.equal(err.rawText, raw);
    assert.deepEqual(err.data, { error: 'Paket nicht gefunden' });
  });
  setUiLanguage('de');
});

test('Danger-Ack: Code/Properties bleiben fuer bestehenden Flow erhalten (DE/EN)', () => {
  const raw = '{"error":"Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)","code":"dangerous_ack"}';
  const data = { error: 'Gefaehrliche Aktion: Bestaetigung erforderlich (dangerous_ack)', code: 'dangerous_ack' };
  const de = formatApiError({ status: 400, rawText: raw, data, language: 'de' });
  assert.equal(de.message, `400: ${raw}`);
  assert.equal(isDangerAckRejection(de), true);

  const en = formatApiError({ status: 400, rawText: raw, data, language: 'en' });
  assert.equal(en.message, `400: ${API_ERROR_CODE_MESSAGES.dangerous_ack}`);
  assert.equal(en.message, '400: Dangerous action: confirmation required (dangerous_ack).');
  assert.deepEqual(en.data, data);
  assert.equal(isDangerAckRejection(en), true);
});
