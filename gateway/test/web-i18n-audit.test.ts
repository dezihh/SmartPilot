// AP11a: Statischer i18n-Vollstaendigkeits-Audit der Admin-UI.
//
// Prueft ohne Browser/DOM/Netz:
// 1. Key-Existenz: data-i18n*-Keys aus index.html/login.html, statische
//    t()/tp()-Keys und indirekte Key-Literale in web/js/*.js, dynamische
//    Key-Konstruktionen (assist.field.*, Tab-Titel) sowie die sieben
//    Dictionaries (vollstaendige de/en-Paare, keine Duplikate).
// 2. HTML-Rest-Audit: sichtbare Textknoten ohne data-i18n und
//    placeholder/title/aria-label/data-help ohne passendes data-i18n-*.
// 3. JS-Quell-Audit: keine hartkodierten deutschen UI-Literale (alerts,
//    Zuweisungen, Template-Literale, throw new Error), kein data-i18n-html
//    und kein ungeschuetztes t() in innerHTML/outerHTML/insertAdjacentHTML.
// 4. Modul-Konventionen: keine Default-Exports, keine Unterordner-Imports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { COMMON_MESSAGES } from '../web/js/i18n-dict-common.js';
import { MARKUP_MESSAGES } from '../web/js/i18n-dict-markup.js';
import { SETTINGS_MESSAGES } from '../web/js/i18n-dict-settings.js';
import { PACKAGES_MESSAGES } from '../web/js/i18n-dict-packages.js';
import { CAPABILITIES_MESSAGES } from '../web/js/i18n-dict-capabilities.js';
import { EXPERT_MESSAGES } from '../web/js/i18n-dict-expert.js';
import { MONITOR_MESSAGES } from '../web/js/i18n-dict-monitor.js';

type MessageEntry = { de: string; en: string };

const DICTS: Array<[string, Record<string, MessageEntry>]> = [
  ['i18n-dict-common.js', COMMON_MESSAGES],
  ['i18n-dict-markup.js', MARKUP_MESSAGES],
  ['i18n-dict-settings.js', SETTINGS_MESSAGES],
  ['i18n-dict-packages.js', PACKAGES_MESSAGES],
  ['i18n-dict-capabilities.js', CAPABILITIES_MESSAGES],
  ['i18n-dict-expert.js', EXPERT_MESSAGES],
  ['i18n-dict-monitor.js', MONITOR_MESSAGES],
];

const MESSAGES = new Map<string, MessageEntry>();
for (const [, dict] of DICTS) {
  for (const [key, entry] of Object.entries(dict)) MESSAGES.set(key, entry);
}

function isValidKey(key: string): boolean {
  const entry = MESSAGES.get(key);
  if (!entry || typeof entry !== 'object') return false;
  const { de, en } = entry as Partial<MessageEntry>;
  return typeof de === 'string' && de.trim() !== '' && typeof en === 'string' && en.trim() !== '';
}

function keyProblem(key: string): string | null {
  const entry = MESSAGES.get(key);
  if (!entry) return `Key '${key}' fehlt im Dictionary`;
  if (typeof entry.de !== 'string' || entry.de.trim() === '') return `Key '${key}' hat leeres de`;
  if (typeof entry.en !== 'string' || entry.en.trim() === '') return `Key '${key}' hat leeres en`;
  return null;
}

const WEB_DIR = join(process.cwd(), 'web');
const JS_DIR = join(WEB_DIR, 'js');
const INDEX_HTML = readFileSync(join(WEB_DIR, 'index.html'), 'utf8');
const LOGIN_HTML = readFileSync(join(WEB_DIR, 'login.html'), 'utf8');

// UI-Module fuer die Quell-/Key-Audits. Dictionaries, i18n.js und der
// Fehlerkatalog sind reine Daten bzw. Laufzeit-Helfer und werden separat
// behandelt.
const UI_JS_FILES = readdirSync(JS_DIR)
  .filter(
    (name) =>
      name.endsWith('.js') &&
      !name.startsWith('i18n-dict-') &&
      name !== 'i18n.js' &&
      name !== 'api-error-catalog.js'
  )
  .sort();

function readJs(name: string): string {
  return readFileSync(join(JS_DIR, name), 'utf8');
}

// --- HTML-Tokenizer (ohne <script>/<style>/Kommentare) ---------------------

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
const IGNORED_TEXT_TAGS = new Set(['script', 'style', 'code', 'pre']);
const I18N_ATTRS = [
  'data-i18n',
  'data-i18n-placeholder',
  'data-i18n-title',
  'data-i18n-aria-label',
  'data-i18n-help',
] as const;

type HtmlToken = { type: 'tag' | 'text'; value: string };

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function tokenizeHtml(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  let i = 0;
  let buf = '';
  const flush = () => {
    if (buf) {
      tokens.push({ type: 'text', value: buf });
      buf = '';
    }
  };
  while (i < html.length) {
    if (html[i] === '<') {
      if (html.startsWith('<!--', i)) {
        flush();
        const end = html.indexOf('-->', i + 4);
        i = end === -1 ? html.length : end + 3;
        continue;
      }
      const next = html[i + 1] ?? '';
      if (next === '/' || /[A-Za-z!?]/.test(next)) {
        flush();
        let j = i + 1;
        let quote: string | null = null;
        while (j < html.length) {
          const c = html[j]!;
          if (quote) {
            if (c === quote) quote = null;
          } else if (c === '"' || c === "'") {
            quote = c;
          } else if (c === '>') {
            j++;
            break;
          }
          j++;
        }
        tokens.push({ type: 'tag', value: html.slice(i, j) });
        i = j;
        continue;
      }
    }
    buf += html[i];
    i++;
  }
  flush();
  return tokens;
}

function parseAttrs(tagToken: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let body = tagToken.slice(1);
  body = body.replace(/\/?>$/, '');
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const m of body.matchAll(attrRe)) {
    const key = m[1]!.toLowerCase();
    if (key === '/' || key.startsWith('!')) continue;
    const raw = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.set(key, decodeEntities(raw));
  }
  return attrs;
}

interface HtmlAudit {
  i18nAttrs: Array<{ file: string; attr: string; value: string }>;
  unknownI18nAttrs: Array<{ file: string; attr: string; value: string }>;
  visibleTextViolations: string[];
  attributeViolations: string[];
}

function auditHtml(file: string, html: string): HtmlAudit {
  const i18nAttrs: HtmlAudit['i18nAttrs'] = [];
  const unknownI18nAttrs: HtmlAudit['unknownI18nAttrs'] = [];
  const visibleTextViolations: string[] = [];
  const attributeViolations: string[] = [];
  const stack: Array<{ tag: string; hasI18nText: boolean }> = [];
  // Kleine Allowlist: Markenname ist sprachneutral und wird von app.js aus
  // display_title gesetzt; technische Tokens koennen hier ergaenzt werden.
  const allowedVisibleTexts = new Set(['SmartPilot']);

  for (const token of tokenizeHtml(html)) {
    if (token.type === 'tag') {
      const closeMatch = /^<\s*\/\s*([A-Za-z0-9-]+)/.exec(token.value);
      if (closeMatch) {
        const name = closeMatch[1]!.toLowerCase();
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i]!.tag === name) {
            stack.splice(i);
            break;
          }
        }
        continue;
      }
      const openMatch = /^<\s*([A-Za-z0-9-]+)/.exec(token.value);
      if (!openMatch || token.value.startsWith('<!')) continue;
      const tag = openMatch[1]!.toLowerCase();
      const attrs = parseAttrs(token.value);

      for (const [attr, value] of attrs) {
        if (!attr.startsWith('data-i18n')) continue;
        if ((I18N_ATTRS as readonly string[]).includes(attr)) {
          i18nAttrs.push({ file, attr, value });
        } else {
          unknownI18nAttrs.push({ file, attr, value });
        }
      }

      // Attribute muessen ihr passendes data-i18n-*-Gegenstueck haben.
      const attrPairs: Array<[string, string]> = [
        ['placeholder', 'data-i18n-placeholder'],
        ['title', 'data-i18n-title'],
        ['aria-label', 'data-i18n-aria-label'],
        ['data-help', 'data-i18n-help'],
      ];
      for (const [sourceAttr, i18nAttr] of attrPairs) {
        const value = attrs.get(sourceAttr);
        if (!value || !/[\p{L}\p{N}]/u.test(value)) continue;
        if (!attrs.has(i18nAttr)) {
          attributeViolations.push(`${file}: ${sourceAttr}="${value}" ohne ${i18nAttr}`);
        }
      }

      if (!VOID_TAGS.has(tag) && !token.value.endsWith('/>')) {
        stack.push({ tag, hasI18nText: attrs.has('data-i18n') });
      }
      continue;
    }

    if (stack.some((entry) => IGNORED_TEXT_TAGS.has(entry.tag))) continue;
    if (stack.some((entry) => entry.hasI18nText)) continue;
    const text = normalizeText(decodeEntities(token.value));
    if (!text) continue;
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    if (allowedVisibleTexts.has(text)) continue;
    visibleTextViolations.push(`${file}: sichtbarer Text ohne data-i18n: '${text}'`);
  }

  return { i18nAttrs, unknownI18nAttrs, visibleTextViolations, attributeViolations };
}

// --- HTML-Audit ------------------------------------------------------------

test('HTML: data-i18n*-Keys aus index.html und login.html existieren mit de/en', () => {
  const problems: string[] = [];
  const unexpected: string[] = [];
  let total = 0;
  for (const [file, html] of [
    ['index.html', INDEX_HTML],
    ['login.html', LOGIN_HTML],
  ] as const) {
    const audit = auditHtml(file, html);
    total += audit.i18nAttrs.length;
    for (const { attr, value } of audit.i18nAttrs) {
      const problem = keyProblem(value);
      if (problem) problems.push(`${file}: ${attr}="${value}": ${problem}`);
    }
    unexpected.push(...audit.unknownI18nAttrs.map((e) => `${e.file}: ${e.attr}="${e.value}"`));
  }
  assert.deepEqual(unexpected, [], 'unerwartete data-i18n*-Attribute');
  assert.deepEqual(problems, []);
  assert.ok(total >= 150, `zu wenige data-i18n*-Attribute: ${total}`);
});

test('HTML: keine sichtbaren Texte ohne data-i18n und keine Attribute ohne Gegenstueck', () => {
  for (const [file, html] of [
    ['index.html', INDEX_HTML],
    ['login.html', LOGIN_HTML],
  ] as const) {
    const audit = auditHtml(file, html);
    assert.deepEqual(audit.visibleTextViolations, []);
    assert.deepEqual(audit.attributeViolations, []);
  }
});

// --- Dictionaries ----------------------------------------------------------

test('Dictionaries: nicht-leere de/en-Strings und keine doppelten Keys ueber Dateien', () => {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const [file, dict] of DICTS) {
    for (const [key, raw] of Object.entries(dict)) {
      if (seen.has(key)) {
        problems.push(`doppelter Key '${key}' in ${file} und ${seen.get(key)}`);
      } else {
        seen.set(key, file);
      }
      const entry = raw as Partial<MessageEntry> | null;
      if (!entry || typeof entry !== 'object') {
        problems.push(`${file}: '${key}' ist kein Objekt`);
        continue;
      }
      for (const lang of ['de', 'en'] as const) {
        const value = entry[lang];
        if (typeof value !== 'string') problems.push(`${file}: '${key}.${lang}' ist kein String`);
        else if (value.trim() === '') problems.push(`${file}: '${key}.${lang}' ist leer`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

// --- JS: Kommentare entfernen, Literale/Calls extrahieren -------------------

function stripComments(source: string): string {
  let out = '';
  let i = 0;
  let state: string | null = null;
  while (i < source.length) {
    const ch = source[i]!;
    if (state === null) {
      if (source.startsWith('//', i)) {
        i += 2;
        while (i < source.length && source[i] !== '\n') i++;
        continue;
      }
      if (source.startsWith('/*', i)) {
        i += 2;
        while (i < source.length && !source.startsWith('*/', i)) {
          if (source[i] === '\n') out += '\n';
          i++;
        }
        i = Math.min(source.length, i + 2);
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        state = ch;
        out += ch;
        i++;
        continue;
      }
      out += ch;
      i++;
      continue;
    }
    if (ch === '\\') {
      out += source.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === state) state = null;
    out += ch;
    i++;
  }
  return out;
}

function skipQuoted(source: string, start: number): number {
  const quote = source[start]!;
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === '\\') {
      i += 2;
      continue;
    }
    if (source[i] === quote) return i + 1;
    i++;
  }
  return source.length;
}

function skipTemplate(source: string, start: number): number {
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '`') return i + 1;
    if (ch === '$' && source[i + 1] === '{') {
      i += 2;
      let depth = 1;
      while (i < source.length && depth > 0) {
        const inner = source[i]!;
        if (inner === '\\') {
          i += 2;
          continue;
        }
        if (inner === "'" || inner === '"') {
          i = skipQuoted(source, i);
          continue;
        }
        if (inner === '`') {
          i = skipTemplate(source, i);
          continue;
        }
        if (inner === '{') depth++;
        else if (inner === '}') depth--;
        i++;
      }
      continue;
    }
    i++;
  }
  return source.length;
}

function lineOf(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i++) {
    if (source[i] === '\n') line++;
  }
  return line;
}

interface Literal {
  value: string;
  line: number;
}

// Liefert alle String-/Template-Literale (Template inkl. Interpolationstext).
function extractLiterals(source: string): Literal[] {
  const literals: Literal[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "'" || ch === '"') {
      const end = skipQuoted(source, i);
      if (end > i + 1 && source[end - 1] === ch) {
        literals.push({ value: source.slice(i + 1, end - 1), line: lineOf(source, i) });
      }
      i = end;
      continue;
    }
    if (ch === '`') {
      const end = skipTemplate(source, i);
      if (end > i + 1 && source[end - 1] === '`') {
        literals.push({ value: source.slice(i + 1, end - 1), line: lineOf(source, i) });
      }
      i = end;
      continue;
    }
    i++;
  }
  return literals;
}

interface CallArgs {
  line: number;
  args: string[];
}

function extractCallArguments(source: string, name: string): CallArgs[] {
  const calls: CallArgs[] = [];
  const re = new RegExp(`(?<![\\w$.])${name}\\s*\\(`, 'g');
  for (const match of source.matchAll(re)) {
    let i = (match.index ?? 0) + match[0].length;
    let depth = 1;
    let argStart = i;
    const args: string[] = [];
    while (i < source.length && depth > 0) {
      const ch = source[i]!;
      if (ch === "'" || ch === '"') {
        i = skipQuoted(source, i);
        continue;
      }
      if (ch === '`') {
        i = skipTemplate(source, i);
        continue;
      }
      if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
        if (depth === 0) {
          args.push(source.slice(argStart, i));
          break;
        }
      } else if (ch === ',' && depth === 1) {
        args.push(source.slice(argStart, i));
        argStart = i + 1;
      }
      i++;
    }
    if (depth === 0) calls.push({ line: lineOf(source, match.index ?? 0), args });
  }
  return calls;
}

// --- JS: statische t()/tp()-Keys -------------------------------------------

const KEY_LIKE = /^[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_]+)+$/;

test('JS: statische t()/tp()-Keys existieren im Dictionary', () => {
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    for (const callName of ['t', 'tp', 'hasKey']) {
      for (const call of extractCallArguments(source, callName)) {
        const first = call.args[0] ?? '';
        for (const lit of extractLiterals(first)) {
          const key = lit.value;
          if (!KEY_LIKE.test(key)) continue;
          if (callName === 'tp') {
            // Der Plural-Helfer akzeptiert Basisschluessel, deren .one/.other
            // beide existieren.
            if (!isValidKey(key) && !(isValidKey(`${key}.one`) && isValidKey(`${key}.other`))) {
              problems.push(`${file}:${call.line}: tp('${key}') hat weder Key noch .one/.other`);
            }
          } else {
            const problem = keyProblem(key);
            if (problem) problems.push(`${file}:${call.line}: ${callName}('${key}'): ${problem}`);
          }
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});

// Indirekte Keys (Maps, DIFF-/Title-Objekte, Funktionsargumente) als
// Key-aehnliche Literale im Quelltext pruefen.
const DICT_PREFIXES = new Set([...MESSAGES.keys()].map((key) => key.split('.')[0]));

test('JS: indirekte Key-Literale existieren im Dictionary (oder sind tp-Basis)', () => {
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    for (const lit of extractLiterals(source)) {
      const key = lit.value;
      if (!KEY_LIKE.test(key)) continue;
      if (!DICT_PREFIXES.has(key.split('.')[0]!)) continue;
      if (isValidKey(key)) continue;
      if (isValidKey(`${key}.one`) && isValidKey(`${key}.other`)) continue;
      problems.push(`${file}:${lit.line}: Key-Literal '${key}' fehlt im Dictionary`);
    }
  }
  assert.deepEqual(problems, []);
});

// Dynamische Key-Konstruktionen: nur bekannte, separat verifizierte Muster.
test('JS: dynamische t()/tp()-Aufrufe beschraenken sich auf bekannte Muster', () => {
  const dynamicExpressions = new Set([
    'titleKey',
    'field.labelKey',
    'i18nKey',
    'baseKey',
    'key',
    'lineKey',
  ]);
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    for (const callName of ['t', 'tp']) {
      for (const call of extractCallArguments(source, callName)) {
        const first = (call.args[0] ?? '').trim();
        if (!first) continue;
        // Template-Literal-Keys werden nicht statisch geprueft und hier
        // uebersprungen (dokumentiert).
        if (first.startsWith('`') || (first.includes('`') && !first.includes("'") && !first.includes('"'))) {
          continue;
        }
        const literals = extractLiterals(first).filter((lit) => KEY_LIKE.test(lit.value));
        if (literals.length > 0) continue;
        if (!dynamicExpressions.has(first)) {
          problems.push(`${file}:${call.line}: dynamischer ${callName}()-Key '${first}' nicht dokumentiert`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('JS: assist.field.*-Keys decken alle Server-Feldkeys ab', () => {
  const serverSrc = readFileSync(join(process.cwd(), 'src', 'core', 'capabilityAssist.ts'), 'utf8');
  const collectKeys = (startMarker: string, endMarker: string): string[] => {
    const start = serverSrc.indexOf(startMarker);
    const end = serverSrc.indexOf(endMarker, start + 1);
    assert.ok(start >= 0 && end > start, `Marker ${startMarker}/${endMarker} fehlt`);
    const block = serverSrc.slice(start, end);
    return [...block.matchAll(/\bkey:\s*'([^']+)'/g)].map((m) => m[1]!);
  };
  const fieldKeys = [
    ...collectKeys('function buildShellFields', 'function buildWeatherFields'),
    ...collectKeys('function buildWeatherFields', 'function buildShellSystemPrompt'),
  ];
  assert.ok(fieldKeys.length >= 8, `zu wenige Assist-Feldkeys: ${fieldKeys.length}`);
  const problems: string[] = [];
  for (const fieldKey of fieldKeys) {
    const dynamicKey = `assist.field.${fieldKey}`;
    const problem = keyProblem(dynamicKey);
    if (problem) problems.push(problem);
  }
  assert.deepEqual(problems, []);
  // Alle assist.field.*-Eintraege im Dictionary muessen gueltig sein.
  const assistKeys = [...MESSAGES.keys()].filter((key) => key.startsWith('assist.field.'));
  assert.ok(assistKeys.length >= 8, 'assist.field.*-Eintraege fehlen im Dictionary');
  for (const key of assistKeys) {
    const problem = keyProblem(key);
    assert.equal(problem, null, problem ?? '');
  }
});

test('JS: Tab-Titel-Map in app.js deckt alle data-tab-Werte aus index.html ab', () => {
  const appSource = stripComments(readJs('app.js'));
  const mapMatch = /const titleKeys = \{([^}]*)\}/.exec(appSource);
  assert.ok(mapMatch, 'titleKeys-Map in app.js fehlt');
  const map = new Map<string, string>();
  for (const m of (mapMatch[1] ?? '').matchAll(/(?:'([^']+)'|([A-Za-z0-9_-]+)):\s*'([^']+)'/g)) {
    map.set(m[1] ?? m[2]!, m[3]!);
  }
  const tabs = [...INDEX_HTML.matchAll(/data-tab="([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(tabs.length >= 10, `zu wenige Tabs: ${tabs.length}`);
  const problems: string[] = [];
  for (const tab of tabs) {
    const titleKey = map.get(tab);
    if (!titleKey) {
      problems.push(`Tab '${tab}' fehlt in titleKeys`);
      continue;
    }
    const problem = keyProblem(titleKey);
    if (problem) problems.push(problem);
  }
  assert.deepEqual(problems, []);
});

// --- JS: hartkodierte deutsche UI-Literale --------------------------------

// Begruendete Allowlist: rein technische Backend-Sonderwerte, keine UI-Texte.
// agent_tools nutzt 'alle'/'keine' (bzw. 'all'/'none') als gespeicherte
// Einstellungswerte; sie werden an die API gesendet und nie als Text gezeigt.
const ALLOWED_GERMAN_LITERALS: Record<string, Set<string>> = {
  'app.js': new Set(['alle', 'keine']),
};

const GERMAN_LITERAL =
  /[äöüÄÖÜß]|\b(?:Speichern|Abbrechen|Einstellungen|Fähigkeiten|Fähigkeit|Paket|Pakete|Hinweis|Fehler|keine|kein|nicht|Löschen|Zurück|Anmelden|Auslöser|Wirkung|Beschreibung|Schließen|Bitte|Antwort|Abfrage|Eingabe|Suchen|Auswahl|Vorlage|Treiber|Vorgang|Funktion|Konfiguration|Quelle|Regeln|Deaktivieren|Aktivieren|Installieren|Sicherung|Prüfen|Verbindung|Titel|Aktiv|Deaktiviert|verfügbar|unbekannt|gesperrt|Ja|Nein|Werkzeug|Anwenderbereich|Expertenmenü|Bearbeiten|gelöscht|gespeichert|erstellt|kopiert|ausgeführt|erforderlich|ungültig|fehlt|vorhanden|wird|werden|kann|kannst|muss|oder|und|für|über|mit|von|ein|eine|einen|einem|einer|der|die|das|dem|den|des|ist|sind|war|hat|haben|nur|alle|bereits|erneut|noch|beim|wie|was|wenn|dann|auch|aber|jede|jeder|jedes)\b/;

test('JS: keine hartkodierten deutschen UI-Literale (inkl. assign/HTML-Builder/throw)', () => {
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    const allowed = ALLOWED_GERMAN_LITERALS[file] ?? new Set<string>();
    for (const lit of extractLiterals(source)) {
      if (allowed.has(lit.value)) continue;
      if (!GERMAN_LITERAL.test(lit.value)) continue;
      problems.push(`${file}:${lit.line}: DE-Literal ${JSON.stringify(lit.value.slice(0, 140))}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('JS: alert/confirm/prompt enthalten keine deutschen String-Literale', () => {
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    for (const name of ['alert', 'confirm', 'prompt']) {
      for (const call of extractCallArguments(source, name)) {
        const arg = call.args.join(',');
        for (const lit of extractLiterals(arg)) {
          if (!GERMAN_LITERAL.test(lit.value)) continue;
          problems.push(`${file}:${call.line}: ${name}() enthaelt DE-Literal ${JSON.stringify(lit.value.slice(0, 140))}`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('JS: throw new Error enthaelt keine deutschen String-Literale', () => {
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    const re = /throw\s+new\s+Error\s*\(/g;
    for (const match of source.matchAll(re)) {
      const call = extractCallArguments(source.slice(match.index ?? 0), 'Error');
      const first = call[0];
      if (!first) continue;
      const arg = first.args.join(',');
      for (const lit of extractLiterals(arg)) {
        if (!GERMAN_LITERAL.test(lit.value)) continue;
        problems.push(`${file}:${match.index !== undefined ? lineOf(source, match.index) : 0}: throw new Error enthaelt DE-Literal ${JSON.stringify(lit.value.slice(0, 140))}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

// --- JS: kein data-i18n-html, kein t() ungeschuetzt in HTML-Sinks ----------

test('JS/HTML: kein data-i18n-html in web/index.html, login.html und web/js/*.js', () => {
  const problems: string[] = [];
  const files: Array<[string, string]> = [
    ['index.html', INDEX_HTML],
    ['login.html', LOGIN_HTML],
  ];
  for (const name of readdirSync(JS_DIR).filter((f) => f.endsWith('.js')).sort()) {
    files.push([`js/${name}`, readJs(name)]);
  }
  for (const [name, source] of files) {
    if (source.includes('data-i18n-html')) problems.push(`${name}: data-i18n-html ist verboten`);
  }
  assert.deepEqual(problems, []);
});

// Prueft, ob ein Ausdruck t()/tp()-Aufrufe enthaelt, die nicht in esc(...)
// stehen. Template-Literale werden rekursiv ueber ihre ${...}-Interpolationen
// mitgeprueft.
function unescapedTCalls(expr: string): string[] {
  const violations: string[] = [];
  const scan = (start: number, stopBrace: boolean, initialStack: string[]): number => {
    const stack = [...initialStack];
    let braceDepth = 0;
    let i = start;
    while (i < expr.length) {
      const ch = expr[i]!;
      if (stopBrace && ch === '{') {
        braceDepth++;
        i++;
        continue;
      }
      if (stopBrace && ch === '}') {
        if (braceDepth === 0) return i + 1;
        braceDepth--;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"') {
        i = skipQuoted(expr, i);
        continue;
      }
      if (ch === '`') {
        i++;
        while (i < expr.length) {
          if (expr[i] === '\\') {
            i += 2;
            continue;
          }
          if (expr[i] === '`') {
            i++;
            break;
          }
          if (expr[i] === '$' && expr[i + 1] === '{') {
            i = scan(i + 2, true, stack);
            continue;
          }
          i++;
        }
        continue;
      }
      if (ch === '(') {
        let j = i - 1;
        while (j >= 0 && /\s/.test(expr[j]!)) j--;
        const nameStart = j + 1;
        while (j >= 0 && /[A-Za-z0-9_$]/.test(expr[j]!)) j--;
        stack.push(expr.slice(j + 1, nameStart));
        i++;
        continue;
      }
      if (ch === ')') {
        stack.pop();
        i++;
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        let j = i;
        while (j < expr.length && /[A-Za-z0-9_$]/.test(expr[j]!)) j++;
        const word = expr.slice(i, j);
        let k = j;
        while (k < expr.length && /\s/.test(expr[k]!)) k++;
        if ((word === 't' || word === 'tp') && expr[k] === '(') {
          if (!stack.includes('esc')) {
            violations.push(
              `${word}( in ${JSON.stringify(expr.slice(Math.max(0, i - 20), Math.min(expr.length, j + 40)))}`
            );
          }
        }
        i = j;
        continue;
      }
      i++;
    }
    return i;
  };
  scan(0, false, []);
  return violations;
}

function findHtmlSinkExpressions(source: string): Array<{ line: number; expr: string }> {
  const results: Array<{ line: number; expr: string }> = [];
  const assignment = /\.(?:innerHTML|outerHTML)\s*(?:\+?=)\s*/g;
  for (const match of source.matchAll(assignment)) {
    let i = (match.index ?? 0) + match[0].length;
    const start = i;
    let depth = 0;
    while (i < source.length) {
      const ch = source[i]!;
      if (ch === "'" || ch === '"') {
        i = skipQuoted(source, i);
        continue;
      }
      if (ch === '`') {
        i = skipTemplate(source, i);
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
      else if (ch === ';' && depth <= 0) break;
      else if (ch === '\n' && depth <= 0) break;
      i++;
    }
    results.push({ line: lineOf(source, match.index ?? 0), expr: source.slice(start, i) });
  }
  const insert = /\.insertAdjacentHTML\s*\(/g;
  for (const match of source.matchAll(insert)) {
    const calls = extractCallArguments(source.slice(match.index ?? 0), 'insertAdjacentHTML');
    for (const call of calls) {
      results.push({ line: lineOf(source, match.index ?? 0), expr: call.args.join(',') });
    }
  }
  return results;
}

test('JS: kein t()/tp() ungeschuetzt in innerHTML/outerHTML/insertAdjacentHTML', () => {
  const problems: string[] = [];
  for (const file of UI_JS_FILES) {
    const source = stripComments(readJs(file));
    for (const { line, expr } of findHtmlSinkExpressions(source)) {
      for (const violation of unescapedTCalls(expr)) {
        problems.push(`${file}:${line}: ${violation}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('Login ohne Sprachumschalter: entfernte Switch-Keys fehlen in Dict, login.html und login.js', () => {
  const removed = ['markup.login.languageSwitchAria', 'markup.login.langDe', 'markup.login.langEn'];
  const loginJs = readJs('login.js');
  for (const key of removed) {
    assert.equal(Object.hasOwn(MARKUP_MESSAGES, key), false, `${key} noch im Dict`);
    assert.equal(MESSAGES.has(key), false, `${key} noch in den Dictionaries`);
    assert.equal(LOGIN_HTML.includes(key), false, `${key} noch in login.html`);
    assert.equal(loginJs.includes(key), false, `${key} noch in login.js`);
  }
  assert.equal(/data-lang|lang-switch|aria-pressed/.test(LOGIN_HTML), false, 'login.html: Switch-Markup uebrig');
  assert.equal(/data-lang|lang-switch/.test(loginJs), false, 'login.js: Switch-Logik uebrig');
});

// --- Modul-Konventionen ----------------------------------------------------

const ALL_WEB_JS = readdirSync(JS_DIR)
  .filter((name) => name.endsWith('.js'))
  .sort();

test('Module: keine Default-Exports und nur flache Importe im selben Ordner', () => {
  const problems: string[] = [];
  for (const file of ALL_WEB_JS) {
    const source = stripComments(readJs(file));
    if (/^\s*export\s+default\b/m.test(source)) {
      problems.push(`${file}: export default ist verboten (flache benannte ES-Module)`);
    }
    for (const match of source.matchAll(/from\s*['"]([^'"]+)['"]/g)) {
      const target = match[1]!;
      if (!/^\.\/[A-Za-z0-9._-]+\.js$/.test(target)) {
        problems.push(`${file}: Import '${target}' ist kein flaches Modul im selben Ordner`);
      }
    }
    for (const match of source.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const target = match[1]!;
      if (!/^\.\/[A-Za-z0-9._-]+\.js$/.test(target)) {
        problems.push(`${file}: dynamischer Import '${target}' ist kein flaches Modul im selben Ordner`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
