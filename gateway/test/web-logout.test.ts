// Verhaltenstests fuer den Abmelden-Button der Admin-UI: Markup, Dictionary,
// Handler-Verdrahtung und der Logout-Ablauf (POST relativ, Token leeren,
// Redirect zur Login-Seite, Fehlerfall).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMON_MESSAGES } from '../web/js/i18n-dict-common.js';
import { logout } from '../web/js/lib.js';

const WEB_DIR = join(process.cwd(), 'web');
const INDEX_HTML = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
const APP_JS = readFileSync(join(WEB_DIR, 'js', 'app.js'), 'utf8');
const LIB_JS = readFileSync(join(WEB_DIR, 'js', 'lib.js'), 'utf8');

test('Header: Abmelden-Button neben der Token-Box, data-i18n common.logout, DE-Fallback', () => {
  const header = /<header>([\s\S]*?)<\/header>/.exec(INDEX_HTML)?.[1] ?? '';
  assert.ok(header.includes('id="token-save"'), 'Token-Box im Header');
  assert.ok(header.indexOf('id="logout"') > header.indexOf('id="token-save"'), 'Logout-Button neben der Token-Box');
  assert.match(header, /<button id="logout" type="button" class="btn" data-i18n="common\.logout">Abmelden<\/button>/);
});

test('common.logout: DE/EN-Paar', () => {
  assert.deepEqual(COMMON_MESSAGES['common.logout'], { de: 'Abmelden', en: 'Sign out' });
});

test('app.js verdrahtet den Klick-Handler ohne Bestaetigungsdialog', () => {
  const line = APP_JS.split('\n').find((l) => l.includes("$('logout').onclick")) ?? '';
  assert.match(line, /\$\('logout'\)\.onclick\s*=\s*\(\)\s*=>\s*logout\(\)/);
  assert.equal(line.includes('confirm'), false, 'kein confirm im Logout-Handler');
  const libLogout = /export async function logout\([\s\S]*?\n\}/.exec(LIB_JS)?.[0] ?? '';
  assert.equal(libLogout.includes('confirm('), false, 'kein confirm im Logout-Ablauf');
  assert.equal(libLogout.includes('alert('), false, 'kein alert im Logout-Ablauf');
});

function makeDoc(initialToken = 'secret', initialInput = 'secret') {
  const tokenInput = { value: initialInput };
  const button = { disabled: false };
  const elements = new Map<string, unknown>([
    ['token', tokenInput],
    ['logout', button],
  ]);
  const doc = {
    body: { dataset: { token: initialToken } as Record<string, string> },
    getElementById(id: string): unknown {
      return elements.get(id) ?? null;
    },
  };
  return { doc, tokenInput, button };
}

test('logout: POST relativ unter Prefix, sperrt Button, leert UI-Token, leitet zum Login', async () => {
  const { doc, tokenInput, button } = makeDoc('secret', 'secret');
  const calls: Array<{ url: string; init: Record<string, unknown> }> = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchImpl = async (url: URL, init: Record<string, unknown>) => {
    calls.push({ url: String(url), init });
    await gate;
    return { ok: true, status: 200 };
  };
  const location = { href: 'http://x/smartpilot/admin/index.html#tab=settings' };
  const pending = logout({ doc, fetchImpl, location });
  assert.equal(button.disabled, true, 'Button waehrend der Anfrage gesperrt');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'http://x/smartpilot/admin/logout');
  assert.equal(calls[0]!.init.method, 'POST');
  assert.equal(calls[0]!.init.credentials, 'same-origin');
  release();
  await pending;
  assert.equal(button.disabled, false);
  assert.equal(doc.body.dataset.token, '');
  assert.equal(tokenInput.value, '');
  assert.equal(location.href, 'http://x/smartpilot/admin/login.html');
});

test('logout: HTTP-Fehler und Netzwerkfehler leeren Token und leiten trotzdem zum Login', async () => {
  const failures: Array<[string, (url: URL, init: Record<string, unknown>) => Promise<unknown>]> = [
    ['http 500', async () => ({ ok: false, status: 500 })],
    ['network', async () => {
      throw new Error('offline');
    }],
  ];
  for (const [name, fetchImpl] of failures) {
    const { doc, tokenInput, button } = makeDoc('secret', 'secret');
    const location = { href: 'http://x/admin/' };
    await logout({ doc, fetchImpl, location });
    assert.equal(button.disabled, false, name);
    assert.equal(doc.body.dataset.token, '', name);
    assert.equal(tokenInput.value, '', name);
    assert.equal(location.href, 'http://x/admin/login.html', name);
  }
});

test('logout: leeres Token-Input bleibt leer, Redirect auch mit Query/Hash korrekt', async () => {
  const { doc, tokenInput } = makeDoc('', '');
  const location = { href: 'http://x/admin/?x=1#tab=logs' };
  await logout({ doc, fetchImpl: async () => ({ ok: true, status: 200 }), location });
  assert.equal(doc.body.dataset.token, '');
  assert.equal(tokenInput.value, '');
  assert.equal(location.href, 'http://x/admin/login.html');
});