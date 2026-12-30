// Router-Entscheidungstabelle DE/EN: Kombinationserkennung, Negations-Union
// (DE+EN, Fail-safe fuer Write-Schutz), Bestaetigungs-/Chat-/Versions-
// Klassifikatoren. DE-Verhalten bleibt bytegleich.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalize,
  routeAction,
  isConfirmYes,
  isConfirmNo,
  isChatOn,
  isChatOff,
  isSelfVersionQuery,
} from '../src/core/router.js';
import type { ParsedAction } from '../src/types.js';
import type { Language } from '../src/language.js';

function action(overrides: Partial<ParsedAction>): ParsedAction {
  return {
    id: 1,
    name: 'test',
    mode: 'deterministic',
    trigger_phrases: null,
    fuzzy_threshold: null,
    system_prompt: null,
    template: null,
    function_ref: null,
    function_args: null,
    tools: null,
    enabled: 1,
    triggers: [],
    toolList: [],
    functionArgs: null,
    side_effect: 'write',
    confirm: 0,
    tool_params: null,
    toolParams: {},
    ...overrides,
  };
}

test('DE-Regression: normalize unveraendert', () => {
  assert.equal(normalize('  Wie IST der Hausstatus?  '), 'wie ist der hausstatus');
  assert.equal(normalize("Don't turn on the light"), 'don t turn on the light');
});

test('DE-Regression: Kombinationen unveraendert, "Rock and Roll" bleibt Einzelmatch', () => {
  const det = action({ triggers: ['hausstatus'] });
  assert.equal(routeAction('hausstatus und wetter', [det], false), null);
  assert.equal(routeAction('wetter, nachrichten', [det], false), null);
  assert.equal(routeAction('wettern sowie nachrichten', [det], false), null);

  const rock = action({ triggers: ['rock and roll'] });
  const de = routeAction('Rock and Roll', [rock], false);
  assert.ok(de, 'DE-Modus kennt keine EN-Konjunktion');
  assert.equal(de.action.name, 'test');
  assert.equal(de.score, 1);
});

test('EN: "temperature and turn on the light" ist kombiniert (kein Einzel-Action-Match)', () => {
  const temp = action({ id: 1, name: 'temp', triggers: ['temperature'] });
  const light = action({ id: 2, name: 'light', triggers: ['turn on the light'] });
  assert.equal(routeAction('temperature and turn on the light', [temp, light], false, 'en'), null);
  // Einzelanfragen matchen weiter.
  assert.equal(routeAction('temperature', [temp], false, 'en')?.action.name, 'temp');
  assert.equal(routeAction('turn on the light', [light], false, 'en')?.action.name, 'light');
});

test('EN: alle Konjunktionen und Komma gelten als Kombination; EN "Rock and Roll" kombiniert', () => {
  const temp = action({ triggers: ['temperature'] });
  for (const query of [
    'temperature and light',
    'temperature as well as light',
    'temperature also light',
    'temperature plus light',
    'temperature & light',
    'temperature, light',
  ]) {
    assert.equal(routeAction(query, [temp], false, 'en'), null, `kombiniert: ${query}`);
  }
  assert.equal(routeAction('temperature, light', [temp], false, 'de'), null, 'Komma-Logik auch DE');
  const rock = action({ triggers: ['rock and roll'] });
  assert.equal(routeAction('Rock and Roll', [rock], false, 'en'), null, 'EN erkennt " and " als Kombination');
});

test('Negations-Union DE+EN: Write-Action nie deterministisch, Read-Action nicht gesperrt', () => {
  const write = action({ name: 'licht', triggers: ['licht', 'light'], side_effect: 'write' });
  const read = action({ name: 'status', triggers: ['licht', 'light'], side_effect: 'read' });
  const cases: Array<[string, Language]> = [
    ['schalte das licht nicht ein', 'de'],
    ['schalte das licht ohne dimmer', 'de'],
    ['turn on the light not', 'en'],
    ["don't turn on the light", 'en'],
    ["doesn't turn on the light", 'en'],
    ["isn't the light on", 'en'],
    ["won't turn on the light", 'en'],
    ['never turn on the light', 'en'],
    ['no turn on the light', 'en'],
    ['turn on the light without delay', 'en'],
    ['neither light nor off', 'en'],
    ['schalte licht never', 'de'],
    ['schalte licht no', 'de'],
    ['turn on the light nicht', 'en'],
    ['turn on the light kein', 'en'],
  ];
  for (const [query, language] of cases) {
    assert.equal(routeAction(query, [write], false, language), null, `Write gesperrt (${language}): ${query}`);
    const hit = routeAction(query, [read], false, language);
    assert.ok(hit, `Read nicht gesperrt (${language}): ${query}`);
    assert.equal(hit.action.name, 'status');
  }
  // Ohne Negation matcht die Write-Action weiterhin.
  assert.equal(routeAction('turn on the light', [write], false, 'en')?.action.name, 'licht');
  assert.equal(routeAction('schalte licht ein', [write], false, 'de')?.action.name, 'licht');
});

test('Negations-Union: normalisierte Apostrophformen mit falschen Teilwoertern sperren nicht', () => {
  const write = action({ name: 'licht', triggers: ['light'], side_effect: 'write' });
  // "donuts" ist keine Negation, auch wenn es mit "don" beginnt.
  assert.ok(routeAction('light donuts', [write], false, 'en'));
  assert.ok(routeAction('light notice', [write], false, 'en'));
});

test('Bestaetigung: EN yes/okay genau, keine Substring-Fehltreffer; DE unveraendert', () => {
  for (const yes of ['yes', 'YES', 'okay', 'ok', 'yes please', 'sure', 'confirm', 'go ahead', 'do it']) {
    assert.equal(isConfirmYes(yes, 'en'), true, `yes: ${yes}`);
    assert.equal(isConfirmNo(yes, 'en'), false, `kein no: ${yes}`);
  }
  for (const no of ['no', 'cancel', 'no thanks', 'no thank you', 'never mind', 'nope', 'stop', 'abort', "don't", 'do not']) {
    assert.equal(isConfirmNo(no, 'en'), true, `no: ${no}`);
    assert.equal(isConfirmYes(no, 'en'), false, `kein yes: ${no}`);
  }
  for (const unclear of ['yesterday', 'yes, but', 'okay then', 'nothing', 'cannot', 'no way maybe yes', 'not now', '']) {
    assert.equal(isConfirmYes(unclear, 'en'), false, `kein yes: ${unclear}`);
    assert.equal(isConfirmNo(unclear, 'en'), false, `kein no: ${unclear}`);
  }
  for (const yes of ['ja', 'jawohl', 'ja bitte', 'bestätigen', 'ausführen', 'mach das', 'okay', 'ok']) {
    assert.equal(isConfirmYes(yes, 'de'), true, `DE yes: ${yes}`);
  }
  for (const no of ['nein', 'nein danke', 'abbrechen', 'stop', 'lass es', 'nichts']) {
    assert.equal(isConfirmNo(no, 'de'), true, `DE no: ${no}`);
  }
  for (const unclear of ['jaja', 'ja, aber', 'nein aber', '']) {
    assert.equal(isConfirmYes(unclear, 'de'), false, `DE kein yes: ${unclear}`);
    assert.equal(isConfirmNo(unclear, 'de'), false, `DE kein no: ${unclear}`);
  }
});

test('Chat-Modus-Klassifikatoren: EN eigene Wortgrenzen, DE unveraendert', () => {
  for (const on of ['chat mode', 'start chat mode', 'conversation mode', 'stay in the conversation', 'keep chatting', 'start a chat']) {
    assert.equal(isChatOn(on, 'en'), true, `on: ${on}`);
  }
  for (const off of ['one-shot', 'one shot mode', 'end chat', 'end the chat', 'stop the chat', 'leave the chat', 'chat mode off', 'single question mode']) {
    assert.equal(isChatOff(off, 'en'), true, `off: ${off}`);
  }
  assert.equal(isChatOn('chat', 'en'), false);
  assert.equal(isChatOff('chatter', 'en'), false);
  assert.equal(isChatOn('chat-modus an', 'de'), true);
  assert.equal(isChatOff('beende chat', 'de'), true);
  assert.equal(isChatOff('one-shot', 'de'), true);
});

test('Versions-Klassifikator: EN Selbstfrage mit Wortgrenzen, fremde Subjekte offen', () => {
  for (const q of ['what is your version', 'version?', 'what version are you', 'which version do you have', 'version']) {
    assert.equal(isSelfVersionQuery(q, 'en'), true, `EN Selbstfrage: ${q}`);
  }
  for (const q of ['what version is python', 'version of home assistant', 'which version is the weather package']) {
    assert.equal(isSelfVersionQuery(q, 'en'), false, `EN fremd: ${q}`);
  }
  for (const q of ['deine version', 'welche version hast du', 'version', 'version?']) {
    assert.equal(isSelfVersionQuery(q, 'de'), true, `DE Selbstfrage: ${q}`);
  }
  for (const q of ['welche version hat python', 'version von home assistant']) {
    assert.equal(isSelfVersionQuery(q, 'de'), false, `DE fremd: ${q}`);
  }
});
