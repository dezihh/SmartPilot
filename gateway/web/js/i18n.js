// UI-i18n-Fundament (bundlerlose ES-Module): Woerterbuch mit {de,en}-Paaren,
// Lookup nur ueber Own-Properties, Anwendung per data-i18n* nur auf
// textContent/placeholder/title/aria-label/data-help (nie innerHTML).
// Kein DOM-/localStorage-Zugriff beim Import: alles passiert zur Laufzeit.
import { COMMON_MESSAGES } from './i18n-dict-common.js';
import { MARKUP_MESSAGES } from './i18n-dict-markup.js';
import { SETTINGS_MESSAGES } from './i18n-dict-settings.js';
import { PACKAGES_MESSAGES } from './i18n-dict-packages.js';
import { CAPABILITIES_MESSAGES } from './i18n-dict-capabilities.js';
import { EXPERT_MESSAGES } from './i18n-dict-expert.js';
import { MONITOR_MESSAGES } from './i18n-dict-monitor.js';

// Null-Prototyp, damit Schluessel wie "__proto__"/"constructor" nicht in die
// Prototypenkette greifen; Lookups pruefen zusaetzlich Object.hasOwn.
const MESSAGES = Object.assign(
  Object.create(null),
  COMMON_MESSAGES,
  MARKUP_MESSAGES,
  SETTINGS_MESSAGES,
  PACKAGES_MESSAGES,
  CAPABILITIES_MESSAGES,
  EXPERT_MESSAGES,
  MONITOR_MESSAGES
);

let uiLanguage = 'de';

export function getUiLanguage() {
  return uiLanguage;
}

// Nur exakt "de"/"en"; alles andere faellt auf "de" zurueck.
export function setUiLanguage(lang) {
  uiLanguage = lang === 'en' ? 'en' : 'de';
  return uiLanguage;
}

// Platzhalter-Regel: {name} wird nur ersetzt, wenn params eine eigene
// Property mit einem Wert != null/undefined hat; sonst bleibt der Platzhalter
// unveraendert stehen (nie "undefined"/"null" im Text). Werte werden nicht
// HTML-escaped - Aufrufer nutzen textContent oder die Escapemaske aus lib.js.
function interpolate(template, params) {
  if (typeof template !== 'string' || template.indexOf('{') === -1) return template;
  if (!params || typeof params !== 'object') return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) => {
    if (!Object.hasOwn(params, name)) return match;
    const value = params[name];
    if (value === undefined || value === null) return match;
    return String(value);
  });
}

function renderKey(key, params) {
  let entry = null;
  if (typeof key === 'string' && Object.hasOwn(MESSAGES, key)) {
    const candidate = MESSAGES[key];
    if (candidate && typeof candidate === 'object') entry = candidate;
  }
  let text = key;
  if (entry) {
    const active = Object.hasOwn(entry, uiLanguage) ? entry[uiLanguage] : '';
    if (typeof active === 'string' && active !== '') {
      text = active;
    } else if (Object.hasOwn(entry, 'de') && typeof entry.de === 'string' && entry.de !== '') {
      text = entry.de;
    }
  }
  return interpolate(text, params);
}

export function t(key, params = {}) {
  if (typeof key !== 'string') return '';
  return renderKey(key, params);
}

// Plural: ".one" nur bei count === 1, sonst ".other"; fehlt die Form, gilt
// baseKey. count wird als {count} in params gesetzt (ueberschreibt params.count).
export function tp(baseKey, count, params = {}) {
  if (typeof baseKey !== 'string') return '';
  const candidate = `${baseKey}${count === 1 ? '.one' : '.other'}`;
  const key = hasKey(candidate) ? candidate : baseKey;
  const merged = Object.assign(Object.create(null), params && typeof params === 'object' ? params : null, { count });
  return renderKey(key, merged);
}

export function hasKey(key) {
  if (typeof key !== 'string' || !Object.hasOwn(MESSAGES, key)) return false;
  const entry = MESSAGES[key];
  if (!entry || typeof entry !== 'object') return false;
  const de = Object.hasOwn(entry, 'de') && typeof entry.de === 'string' && entry.de !== '';
  const en = Object.hasOwn(entry, 'en') && typeof entry.en === 'string' && entry.en !== '';
  return de || en;
}

export function uiLocaleTag() {
  return uiLanguage === 'en' ? 'en-GB' : 'de-DE';
}

function collect(root, selector) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const list = root.querySelectorAll(selector);
  return list ? Array.from(list) : [];
}

function applyAttr(root, selector, sourceAttr, apply) {
  for (const el of collect(root, selector)) {
    if (!el || typeof el.getAttribute !== 'function') continue;
    const key = el.getAttribute(sourceAttr);
    if (typeof key !== 'string' || !key) continue;
    apply(el, t(key));
  }
}

function setAttr(el, name, value) {
  if (typeof el.setAttribute === 'function') el.setAttribute(name, value);
}

// Uebersetzt alle erlaubten data-i18n*-Markierungen unter root und setzt
// <html lang>. Unbekannte Keys bleiben als Key-Text stehen (definiert ueber t).
export function applyI18n(root = typeof globalThis.document !== 'undefined' ? globalThis.document : null) {
  if (!root) return;
  const docEl = root.documentElement || (String(root.tagName ?? '').toUpperCase() === 'HTML' ? root : null);
  if (docEl) {
    if (typeof docEl.setAttribute === 'function') docEl.setAttribute('lang', uiLanguage);
    else docEl.lang = uiLanguage;
  }
  applyAttr(root, '[data-i18n]', 'data-i18n', (el, value) => {
    el.textContent = value;
  });
  applyAttr(root, '[data-i18n-placeholder]', 'data-i18n-placeholder', (el, value) => {
    el.placeholder = value;
  });
  applyAttr(root, '[data-i18n-title]', 'data-i18n-title', (el, value) => {
    el.title = value;
  });
  applyAttr(root, '[data-i18n-aria-label]', 'data-i18n-aria-label', (el, value) => {
    setAttr(el, 'aria-label', value);
  });
  applyAttr(root, '[data-i18n-help]', 'data-i18n-help', (el, value) => {
    setAttr(el, 'data-help', value);
  });
}
