// Verhaltenstests fuer den Abmelden-Button der Admin-UI: Markup, Dictionary,
// Handler-Verdrahtung und der Logout-Ablauf (POST relativ, Token leeren,
// Redirect zur Login-Seite, Fehlerfall).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMON_MESSAGES } from '../web/js/i18n-dict-common.js';
import { MARKUP_MESSAGES } from '../web/js/i18n-dict-markup.js';
import { logout } from '../web/js/lib.js';

const WEB_DIR = join(process.cwd(), 'web');
const INDEX_HTML = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
const APP_JS = readFileSync(join(WEB_DIR, 'js', 'app.js'), 'utf8');
const LIB_JS = readFileSync(join(WEB_DIR, 'js', 'lib.js'), 'utf8');
const STYLE_CSS = readFileSync(join(WEB_DIR, 'css', 'style.css'), 'utf8');

test('Header: nur Titel und Abmelden-Button, data-i18n common.logout, DE-Fallback', () => {
  const header = /<header>([\s\S]*?)<\/header>/.exec(INDEX_HTML)?.[1] ?? '';
  const actions = /<div class="header-actions">([\s\S]*?)<\/header>/.exec(INDEX_HTML)?.[1] ?? '';
  assert.ok(actions, 'header-actions im Header');
  assert.match(actions, /<div class="header-group header-logout">\s*<button id="logout" type="button" class="btn" data-i18n="common\.logout">Abmelden<\/button>\s*<\/div>/);
  assert.equal(header.includes('id="token"'), false, 'kein Token-Feld im Header');
  assert.equal(header.includes('id="token-save"'), false, 'kein Token-Speichern-Button im Header');
  assert.equal(header.includes('token-box'), false, 'keine Token-Box im Header');
});

test('Basiseinstellungen: Admin-Token-Feld und Token-speichern-Button in eigenem Block', () => {
  const basic = /<section id="tab-settings" class="tab">([\s\S]*?)<\/section>/.exec(INDEX_HTML)?.[1] ?? '';
  assert.ok(basic, 'Basiseinstellungen-Sektion');
  assert.match(
    basic,
    /<div class="card" id="settings-token-card">\s*<h2 data-i18n="markup\.settings\.tokenTitle">Admin-Token<\/h2>\s*<div class="settings-token-box">\s*<input id="token" type="password" placeholder="Admin-Token" data-i18n-placeholder="markup\.settings\.tokenPlaceholder">\s*<button id="token-save" type="button" class="btn" data-i18n="markup\.settings\.tokenSave">Token speichern<\/button>\s*<\/div>\s*<\/div>/
  );
  assert.ok(basic.indexOf('id="settings-save-basic"') < basic.indexOf('id="settings-token-card"'),
    'Token-Block steht unter den Einstellungsfeldern');
  assert.ok(basic.indexOf('id="settings-token-card"') < basic.indexOf('id="llm-check-card"'),
    'Token-Block steht vor der KI-Akzeptanztest-Karte');
});

test('Admin-Token: DE/EN-Dict-Paare', () => {
  assert.deepEqual(MARKUP_MESSAGES['markup.settings.tokenTitle'], { de: 'Admin-Token', en: 'Admin token' });
  assert.deepEqual(MARKUP_MESSAGES['markup.settings.tokenPlaceholder'], { de: 'Admin-Token', en: 'Admin token' });
  assert.deepEqual(MARKUP_MESSAGES['markup.settings.tokenSave'], { de: 'Token speichern', en: 'Save token' });
  assert.equal(Object.hasOwn(MARKUP_MESSAGES, 'markup.header.tokenPlaceholder'), false, 'alter Header-Key entfernt');
});

test('Header- und Token-Block-CSS: Flex-Reihe mit Gap, Buttons ohne Versatz, mobiler Umbruch', () => {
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
  assert.equal(/\.token-box\b/.test(STYLE_CSS), false, 'keine alte Header-Token-Box-Regel');
  const tokenBoxRule = /\.settings-token-box \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(tokenBoxRule, /display:\s*flex/);
  assert.match(tokenBoxRule, /gap:/);
  assert.match(tokenBoxRule, /flex-wrap:\s*wrap/);
  const tokenInputRule = /\.settings-token-box input \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(tokenInputRule, /flex:/);
  assert.match(tokenInputRule, /min-width:\s*0/);
  const tokenBtnRule = /\.settings-token-box \.btn \{([^}]*)\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(tokenBtnRule, /margin-top:\s*0/);
  assert.match(tokenBtnRule, /white-space:\s*nowrap/);
  const mobile = /@media \(max-width: 760px\) \{([\s\S]*?)\n\}/.exec(STYLE_CSS)?.[1] ?? '';
  assert.match(mobile, /\.header-actions \{[^}]*width:\s*100%/);
  assert.match(mobile, /\.settings-token-box \{[^}]*flex-wrap:\s*wrap/);
  assert.match(mobile, /\.settings-token-box input \{[^}]*flex:/);
});

test('common.logout: DE/EN-Paar', () => {
  assert.deepEqual(COMMON_MESSAGES['common.logout'], { de: 'Abmelden', en: 'Sign out' });
});

test('app.js verdrahtet den Klick-Handler ohne Bestaetigungsdialog', () => {
  const line = APP_JS.split('\n').find((l) => l.includes("$('logout').onclick")) ?? '';
  assert.match(line, /\$\('logout'\)\.onclick\s*=\s*\(\)\s*=>\s*logout\(\)/);
  assert.equal(line.includes('confirm'), false, 'kein confirm im Logout-Handler');
  assert.match(
    APP_JS,
    /\$\('token'\)\.value\s*=\s*token\(\);\s*\$\('token-save'\)\.onclick\s*=\s*async\s*\(\)\s*=>\s*\{\s*document\.body\.dataset\.token\s*=\s*\$\('token'\)\.value;\s*await\s+loadBootstrap\(\);\s*\}/
  );
  assert.match(APP_JS, /\$\('settings-save-basic'\)\.onclick\s*=\s*\(\)\s*=>\s*saveSettingsSection\('basic'\)/);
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