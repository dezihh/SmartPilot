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
const STYLE_CSS = readFileSync(join(WEB_DIR, 'css', 'style.css'), 'utf8');

test('Header: Abmelden links und Token-Box rechts in zwei getrennten Containern, data-i18n common.logout, DE-Fallback', () => {
  const header = /<header>([\s\S]*?)<\/header>/.exec(INDEX_HTML)?.[1] ?? '';
  const actions = /<div class="header-actions">([\s\S]*?)<\/header>/.exec(INDEX_HTML)?.[1] ?? '';
  assert.ok(actions, 'header-actions im Header');
  assert.ok(actions.indexOf('class="header-group header-logout"') < actions.indexOf('class="header-group token-box"'),
    'Abmelden-Container steht vor dem Token-Container');
  assert.match(actions, /<div class="header-group header-logout">\s*<button id="logout" type="button" class="btn" data-i18n="common\.logout">Abmelden<\/button>\s*<\/div>/);
  assert.match(actions, /<div class="header-group token-box">\s*<input id="token" type="password" placeholder="Admin-Token" data-i18n-placeholder="markup\.header\.tokenPlaceholder">\s*<button id="token-save" class="btn" data-i18n="common\.save">Speichern<\/button>\s*<\/div>/);
  assert.ok(header.indexOf('id="logout"') < header.indexOf('id="token-save"'), 'Logout-Button links der Token-Box');
});

test('Header-CSS: Flex-Reihe mit Gap, Buttons ohne Versatz, mobiler Umbruch', () => {
  const headerRule = /header \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(headerRule, /display:\s*flex/);
  assert.match(headerRule, /flex-wrap:\s*wrap/);
  assert.match(headerRule, /gap:/);
  const actionsRule = /\.header-actions \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(actionsRule, /display:\s*flex/);
  assert.match(actionsRule, /justify-content:\s*flex-end/);
  assert.match(actionsRule, /flex-wrap:\s*wrap/);
  assert.match(actionsRule, /gap:/);
  const groupRule = /\.header-group \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(groupRule, /display:\s*flex/);
  assert.match(groupRule, /gap:/);
  const groupBtnRule = /\.header-group \.btn \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(groupBtnRule, /margin-top:\s*0/);
  const tokenRule = /\.token-box \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(tokenRule, /display:\s*flex/);
  const mobile = /@media \(max-width: 760px\) \{([\s\S]*?)\n\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(mobile, /\.header-actions \{[^}]*width:\s*100%/);
  assert.match(mobile, /\.token-box \{[^}]*flex-wrap:\s*wrap/);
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