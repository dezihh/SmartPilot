// AP0 Sprachfundament: zentrale Sprach-Typen/Helfer, Reader mit striktem
// Fallback, idempotente Default-Zeilen fuer frische und bestehende DBs,
// Admin-Validierung (atomar) und Query-Vertrag (400 vor Engine/LLM/Tool).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { request, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'lang-admin-token';
process.env.API_TOKEN = 'lang-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'lang-llm-key';
process.env.LLM_MODEL = 'lang-llm-model';
process.env.QUERY_RATE_MAX = '1000';
// Fuer den Config-Check (env=en vor dem Import); DB-Tests steuern die Env
// jeweils selbst und stellen sie danach wieder her.
process.env.SEED_ASSISTANT_LANGUAGE = 'en';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb, getSchemaVersion, LATEST_SCHEMA_VERSION } = await import(
  '../src/db/schema.js'
);
const {
  getSetting,
  getSettings,
  setSetting,
  deleteSetting,
  getAssistantLanguage,
  getUiLanguage,
  getLoginUiLanguage,
  restoreDefaultSettings,
} = await import('../src/db/settings.js');
const { config } = await import('../src/config.js');
const { isLanguage, languageOrDefault } = await import('../src/language.js');
const { createApp } = await import('../src/app.js');
const { resetRateLimitsForTests } = await import('../src/rateLimit.js');

test('language: strikte Pruefung und toleranter Default (Entscheidungstabelle)', () => {
  const cases: [unknown, boolean, 'de' | 'en'][] = [
    [undefined, false, 'de'],
    [null, false, 'de'],
    ['', false, 'de'],
    ['de', true, 'de'],
    ['en', true, 'en'],
    ['fr', false, 'de'],
    ['EN', false, 'de'],
    ['DE', false, 'de'],
    [' de', false, 'de'],
    ['de ', false, 'de'],
    [' en', false, 'de'],
    ['en ', false, 'de'],
    ['en-GB', false, 'de'],
    [1, false, 'de'],
  ];
  for (const [value, strict, expected] of cases) {
    assert.equal(isLanguage(value), strict, `isLanguage(${JSON.stringify(value)})`);
    assert.equal(languageOrDefault(value), expected, `languageOrDefault(${JSON.stringify(value)})`);
  }
});

test('config: SEED_ASSISTANT_LANGUAGE wird validiert uebernommen', () => {
  assert.equal(config.seedAssistantLanguage, 'en');
});

function freshDb(name: string, env?: string): string {
  closeDb();
  if (env === undefined) delete process.env.SEED_ASSISTANT_LANGUAGE;
  else process.env.SEED_ASSISTANT_LANGUAGE = env;
  const path = tmpDb(name);
  initDb(path);
  return path;
}

test('frische DB ohne Env: beide Sprach-Settings de, Schema bleibt 13', () => {
  freshDb('lang-fresh-default');
  assert.equal(LATEST_SCHEMA_VERSION, 13);
  assert.equal(getSchemaVersion(), 13);
  assert.equal(getSetting('assistant_language'), 'de');
  assert.equal(getSetting('ui_language'), 'de');
  assert.equal(getAssistantLanguage(), 'de');
  assert.equal(getUiLanguage(), 'de');
  closeDb();
});

test('frische DB mit SEED_ASSISTANT_LANGUAGE=en: assistant en, ui de', () => {
  freshDb('lang-fresh-en', 'en');
  assert.equal(getSchemaVersion(), 13);
  assert.equal(getSetting('assistant_language'), 'en');
  assert.equal(getSetting('ui_language'), 'de');
  assert.equal(getAssistantLanguage(), 'en');
  assert.equal(getUiLanguage(), 'de');
  closeDb();
});

test('frische DB mit ungueltigem SEED_ASSISTANT_LANGUAGE: beide de', () => {
  for (const raw of ['fr', 'EN', ' en', 'en ', '', 'de']) {
    freshDb(`lang-fresh-invalid-${raw.trim() || 'leer'}`.replace(/ /g, '_'), raw);
    assert.equal(getSetting('assistant_language'), 'de', `raw=${JSON.stringify(raw)}`);
    assert.equal(getSetting('ui_language'), 'de', `raw=${JSON.stringify(raw)}`);
    closeDb();
  }
});

test('Bestands-DB ohne Sprach-Keys erhaelt Defaults idempotent, User-Werte bleiben', () => {
  closeDb();
  delete process.env.SEED_ASSISTANT_LANGUAGE;
  const path = tmpDb('lang-existing');
  initDb(path);
  deleteSetting('assistant_language');
  deleteSetting('ui_language');
  setSetting('debug_logging', '1');
  closeDb();

  // Neustart mit Env=en: fehlende Keys werden angelegt, andere Settings bleiben.
  process.env.SEED_ASSISTANT_LANGUAGE = 'en';
  initDb(path);
  assert.equal(getSetting('assistant_language'), 'en');
  assert.equal(getSetting('ui_language'), 'de');
  assert.equal(getSetting('debug_logging'), '1');
  closeDb();

  // Gesetzter en-Wert bleibt beim Neustart mit Env=de erhalten.
  process.env.SEED_ASSISTANT_LANGUAGE = 'de';
  initDb(path);
  assert.equal(getSetting('assistant_language'), 'en');
  setSetting('ui_language', 'en');
  closeDb();
  process.env.SEED_ASSISTANT_LANGUAGE = 'en';
  initDb(path);
  assert.equal(getSetting('assistant_language'), 'en');
  assert.equal(getSetting('ui_language'), 'en');
  closeDb();

  // Explizit vom Nutzer auf de gesetzt: Neustart mit Env=en ueberschreibt nicht.
  process.env.SEED_ASSISTANT_LANGUAGE = 'en';
  initDb(path);
  setSetting('assistant_language', 'de');
  closeDb();
  initDb(path);
  assert.equal(getSetting('assistant_language'), 'de');
  closeDb();
});

test('getLoginUiLanguage: nur exakt de ergibt de, sonst en (Entscheidungstabelle)', () => {
  freshDb('lang-login-table');
  const cases: [string | null, 'de' | 'en'][] = [
    ['de', 'de'],
    ['en', 'en'],
    [null, 'en'],
    ['', 'en'],
    ['EN', 'en'],
    ['DE', 'en'],
    ['fr', 'en'],
    [' de', 'en'],
    ['de ', 'en'],
  ];
  for (const [value, expected] of cases) {
    if (value === null) deleteSetting('ui_language');
    else setSetting('ui_language', value);
    assert.equal(getLoginUiLanguage(), expected, `ui_language=${JSON.stringify(value)}`);
  }
  // Gegenprobe: globales getUiLanguage() bleibt beim Fallback de.
  deleteSetting('ui_language');
  assert.equal(getUiLanguage(), 'de');
  setSetting('ui_language', 'fr');
  assert.equal(getUiLanguage(), 'de');
  setSetting('ui_language', 'en');
  assert.equal(getUiLanguage(), 'en');
  assert.equal(getLoginUiLanguage(), 'en');
  // getAssistantLanguage() unveraendert: nur exakt en ist Englisch.
  setSetting('assistant_language', 'en');
  assert.equal(getAssistantLanguage(), 'en');
  setSetting('assistant_language', 'de');
  assert.equal(getAssistantLanguage(), 'de');
  closeDb();
});

test('getLoginUiLanguage: DB-Fehler faellt auf en zurueck', () => {
  freshDb('lang-login-dberror');
  setSetting('ui_language', 'de');
  assert.equal(getLoginUiLanguage(), 'de');
  closeDb();
  assert.equal(getLoginUiLanguage(), 'en');
  // DB sauber wieder initialisieren fuer die Folgetests.
  freshDb('lang-login-after-error');
  assert.equal(getLoginUiLanguage(), 'de');
  closeDb();
});

test('restoreDefaultSettings setzt beide Sprach-Settings de, entity_index und seed_profile bleiben', () => {
  freshDb('lang-restore', 'en');
  setSetting('assistant_language', 'en');
  setSetting('ui_language', 'en');
  setSetting('seed_profile', 'example@1.1.1');
  setSetting('entity_index', 'KEEP-INDEX');
  restoreDefaultSettings();
  assert.equal(getSetting('assistant_language'), 'de');
  assert.equal(getSetting('ui_language'), 'de');
  assert.equal(getAssistantLanguage(), 'de');
  assert.equal(getUiLanguage(), 'de');
  assert.equal(getSetting('entity_index'), 'KEEP-INDEX');
  assert.equal(getSetting('seed_profile'), 'example@1.1.1');
  closeDb();
});

// --- API-Tests: Admin-Settings und /api/query ---

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

let apiDbReady = false;
function ensureApiDb(): void {
  if (apiDbReady) return;
  closeDb();
  delete process.env.SEED_ASSISTANT_LANGUAGE;
  initDb(tmpDb('lang-api'), true);
  resetRateLimitsForTests();
  apiDbReady = true;
}

after(() => {
  server.close();
  closeDb();
});

interface ApiRes {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  json: unknown;
}

function call(method: string, path: string, body: unknown, token: string): Promise<ApiRes> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (data !== undefined) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(data));
    }
    const req = request({ host: '127.0.0.1', port: PORT, method, path, headers }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (raw += c));
      res.on('end', () => {
        let json: unknown = null;
        try {
          json = JSON.parse(raw) as unknown;
        } catch {
          /* kein JSON */
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text: raw, json });
      });
    });
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

const ADMIN = process.env.ADMIN_TOKEN!;
const API = process.env.API_TOKEN!;
const LANG_KEYS = ['assistant_language', 'ui_language'] as const;

test('Bootstrap liefert Sprach-Settings und Defaults de', async () => {
  ensureApiDb();
  const res = await call('GET', '/admin/api/bootstrap', undefined, ADMIN);
  assert.equal(res.status, 200);
  const j = res.json as {
    settings: Record<string, string>;
    settingDefaults: Record<string, string>;
  };
  assert.equal(j.settings.assistant_language, 'de');
  assert.equal(j.settings.ui_language, 'de');
  assert.equal(j.settingDefaults.assistant_language, 'de');
  assert.equal(j.settingDefaults.ui_language, 'de');
});

test('PUT /admin/api/settings ohne Sprach-Key speichert normal, Sprachen bleiben', async () => {
  const res = await call('PUT', '/admin/api/settings', { settings: { debug_logging: '1' } }, ADMIN);
  assert.equal(res.status, 200);
  const j = res.json as { settings: Record<string, string> };
  assert.equal(j.settings.debug_logging, '1');
  assert.equal(getSetting('assistant_language'), 'de');
  assert.equal(getSetting('ui_language'), 'de');
});

test('PUT /admin/api/settings speichert gueltige de/en-Werte', async () => {
  const en = await call(
    'PUT',
    '/admin/api/settings',
    { settings: { assistant_language: 'en', ui_language: 'en' } },
    ADMIN
  );
  assert.equal(en.status, 200);
  const enJson = en.json as { settings: Record<string, string> };
  assert.equal(enJson.settings.assistant_language, 'en');
  assert.equal(enJson.settings.ui_language, 'en');
  assert.equal(getAssistantLanguage(), 'en');
  assert.equal(getUiLanguage(), 'en');

  const de = await call(
    'PUT',
    '/admin/api/settings',
    { settings: { assistant_language: 'de', ui_language: 'de' } },
    ADMIN
  );
  assert.equal(de.status, 200);
  assert.equal(getAssistantLanguage(), 'de');
  assert.equal(getUiLanguage(), 'de');
});

test('PUT /admin/api/settings ui_language=en: Response und folgendes Bootstrap liefern en, beide no-store', async () => {
  ensureApiDb();
  const before = getSetting('ui_language');
  try {
    const put = await call('PUT', '/admin/api/settings', { settings: { ui_language: 'en' } }, ADMIN);
    assert.equal(put.status, 200);
    assert.equal(put.headers['cache-control'], 'no-store');
    const putJson = put.json as { settings: Record<string, string> };
    assert.equal(putJson.settings.ui_language, 'en');

    const boot = await call('GET', '/admin/api/bootstrap', undefined, ADMIN);
    assert.equal(boot.status, 200);
    assert.equal(boot.headers['cache-control'], 'no-store');
    const bootJson = boot.json as { settings: Record<string, string> };
    assert.equal(bootJson.settings.ui_language, 'en');
  } finally {
    if (before === undefined) deleteSetting('ui_language');
    else setSetting('ui_language', before);
  }
});

test('PUT /admin/api/settings lehnt ungueltige Sprach-Werte mit 400 invalid_language ab', async () => {
  const invalidValues: unknown[] = ['fr', 'EN', 'DE', ' de', 'de ', '', 1, null];
  for (const key of LANG_KEYS) {
    for (const value of invalidValues) {
      setSetting(key, 'de');
      const res = await call('PUT', '/admin/api/settings', { settings: { [key]: value } }, ADMIN);
      assert.equal(res.status, 400, `${key}=${JSON.stringify(value)}`);
      const j = res.json as { error?: unknown; code?: unknown };
      assert.equal(typeof j.error, 'string', 'deutsche Fehlermeldung');
      assert.equal(j.code, 'invalid_language');
      assert.equal(getSetting(key), 'de', `${key} darf nicht gespeichert werden`);
    }
  }
});

test('PUT /admin/api/settings ist atomar: ungueltige Sprache verhindert andere Writes', async () => {
  setSetting('debug_logging', '0');
  setSetting('ui_language', 'de');
  const res = await call(
    'PUT',
    '/admin/api/settings',
    { settings: { debug_logging: '1', ui_language: 'fr' } },
    ADMIN
  );
  assert.equal(res.status, 400);
  assert.equal((res.json as { code?: unknown }).code, 'invalid_language');
  assert.equal(getSetting('debug_logging'), '0', 'debug_logging darf nicht gespeichert sein');
  assert.equal(getSetting('ui_language'), 'de');
});

test('Restore-Defaults-API setzt beide Sprach-Settings de, seed_profile bleibt', async () => {
  ensureApiDb();
  setSetting('assistant_language', 'en');
  setSetting('ui_language', 'en');
  setSetting('seed_profile', 'example@1.1.1');
  const res = await call('POST', '/admin/api/settings/restore-defaults', {}, ADMIN);
  assert.equal(res.status, 200);
  const j = res.json as { settings: Record<string, string> };
  assert.equal(j.settings.assistant_language, 'de');
  assert.equal(j.settings.ui_language, 'de');
  assert.equal(getSetting('assistant_language'), 'de');
  assert.equal(getSetting('ui_language'), 'de');
  assert.equal(getSetting('seed_profile'), 'example@1.1.1');
});

test('Backup/Restore alt ohne Sprach-Keys bleibt erlaubt, Reader fallen auf de zurueck', async () => {
  ensureApiDb();
  setSetting('assistant_language', 'en');
  setSetting('ui_language', 'en');
  const old = await call(
    'POST',
    '/admin/api/backup/restore',
    { confirm: true, backup: { kind: 'smartpilot-config-backup', settings: { assistant_name: 'Alt' } } },
    ADMIN
  );
  assert.equal(old.status, 200);
  assert.equal(getSetting('assistant_language'), undefined, 'alte Sicherung hat den Key nicht');
  assert.equal(getSetting('ui_language'), undefined);
  assert.equal(getAssistantLanguage(), 'de');
  assert.equal(getUiLanguage(), 'de');
});

test('Backup/Restore setzt gueltige Sprachwerte de/en wiederhergestellt', async () => {
  ensureApiDb();
  for (const [backupLang, expected] of [
    ['en', 'en'],
    ['de', 'de'],
  ] as const) {
    const res = await call(
      'POST',
      '/admin/api/backup/restore',
      {
        confirm: true,
        backup: {
          kind: 'smartpilot-config-backup',
          formatVersion: 1,
          settings: { assistant_language: backupLang, ui_language: backupLang },
        },
      },
      ADMIN
    );
    assert.equal(res.status, 200, `language=${backupLang}`);
    assert.equal(getSetting('assistant_language'), expected);
    assert.equal(getSetting('ui_language'), expected);
    assert.equal(getAssistantLanguage(), expected);
    assert.equal(getUiLanguage(), expected);
  }
});

test('Backup/Restore lehnt ungueltige Sprachwerte atomar mit 400 invalid_language ab', async () => {
  ensureApiDb();
  const invalidValues: unknown[] = ['fr', 'EN', 'DE', ' de', 'de ', '', null, 1];
  for (const key of LANG_KEYS) {
    for (const value of invalidValues) {
      setSetting('assistant_name', 'Vorher');
      setSetting('debug_logging', '0');
      setSetting('assistant_language', 'de');
      setSetting('ui_language', 'de');
      const before = getSettings();
      const res = await call(
        'POST',
        '/admin/api/backup/restore',
        {
          confirm: true,
          backup: {
            kind: 'smartpilot-config-backup',
            formatVersion: 1,
            settings: { assistant_name: 'Neu', debug_logging: '1', [key]: value },
          },
        },
        ADMIN
      );
      assert.equal(res.status, 400, `${key}=${JSON.stringify(value)}`);
      const j = res.json as { error?: unknown; code?: unknown };
      assert.equal(typeof j.error, 'string', 'deutsche Fehlermeldung');
      assert.equal(j.code, 'invalid_language');
      assert.deepEqual(getSettings(), before, `${key}=${JSON.stringify(value)} darf nichts aendern`);
    }
  }
  // Array-Form aelterer Sicherungen wird genauso geprueft.
  const beforeArray = getSettings();
  const arr = await call(
    'POST',
    '/admin/api/backup/restore',
    {
      confirm: true,
      backup: {
        kind: 'smartpilot-config-backup',
        settings: [{ key: 'assistant_name', value: 'Teil' }, { key: 'ui_language', value: 'fr' }],
      },
    },
    ADMIN
  );
  assert.equal(arr.status, 400);
  assert.equal((arr.json as { code?: unknown }).code, 'invalid_language');
  assert.deepEqual(getSettings(), beforeArray, 'Teilanwendung ausgeschlossen');
});

test('/api/query lehnt ungueltige language mit 400 ab, ohne Engine/LLM/Tool-Aufruf', async () => {
  const countLogs = (): number =>
    (getDb().prepare('SELECT COUNT(*) AS n FROM logs').get() as { n: number }).n;
  const before = countLogs();
  let fetchCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((...args: Parameters<typeof fetch>): ReturnType<typeof fetch> => {
    fetchCalls++;
    return originalFetch(...args);
  }) as typeof fetch;
  try {
    for (const language of ['fr', 'EN', 'de ', '', null, 1]) {
      const res = await call(
        'POST',
        '/api/query',
        { sessionId: 'lang-invalid', text: 'warum ist der himmel blau', language },
        API
      );
      assert.equal(res.status, 400, `language=${JSON.stringify(language)}`);
      const j = res.json as { error?: unknown; code?: unknown };
      assert.equal(typeof j.error, 'string', 'deutsche Fehlermeldung');
      assert.equal(j.code, 'invalid_language');
    }
    assert.equal(fetchCalls, 0, 'kein LLM-/Tool-Netzaufruf');
    assert.equal(countLogs(), before, 'kein Engine-Lauf');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('/api/query akzeptiert gueltige de/en-Werte und laesst den Aufruf zur Engine zu', async () => {
  for (const [sessionId, language] of [
    ['lang-ok-en', 'en'],
    ['lang-ok-de', 'de'],
  ] as const) {
    const res = await call(
      'POST',
      '/api/query',
      { sessionId, text: 'starte chat modus', language },
      API
    );
    assert.equal(res.status, 200, `language=${language}`);
    assert.equal((res.json as { route: string }).route, 'chat');
  }
});
