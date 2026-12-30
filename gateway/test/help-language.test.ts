// Hilfe-Katalog/-Fallback, Hybrid-Prompt, nowContext und Entity-Index in
// DE/EN. DE bleibt bytegleich (Regression), EN nutzt eigene Texte/Aliase;
// Sprache wird explizit uebergeben und nie global gemerkt.
import { test, before, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { createFunction } = await import('../src/db/functions.js');
const { createMcpServer } = await import('../src/db/mcpServers.js');
const { setSetting } = await import('../src/db/settings.js');
const { capabilityCatalog, renderHelpCatalog, renderHelpFallback } = await import('../src/core/help.js');
const { hybridUserMessage, resolveHybridPrompt } = await import('../src/core/hybrid.js');
const { nowContext } = await import('../src/core/template.js');
const {
  withAssistantLanguageInstruction,
  LANGUAGE_INSTRUCTION_MARKER,
  runtimeMessages,
} = await import('../src/core/runtimeMessages.js');
const { scoreEntries } = await import('../src/core/entityIndex.js');

function cleanup(): void {
  getDb().exec('DELETE FROM tpl_functions; DELETE FROM mcp_servers; DELETE FROM settings;');
}

function fn(name: string, description: string | null, parameters: string | null = null): void {
  createFunction({ name, description, template: 'x', parameters, budget: null, inventory_prompt: null, enabled: 1 });
}

function server(name: string, note: string | null): void {
  createMcpServer({
    name,
    url: 'https://mcp.example.org/rpc',
    auth_token: null,
    transport: 'http',
    command: null,
    args: null,
    env: null,
    inventory_prompt: note,
    enabled: 1,
  });
}

before(() => {
  closeDb();
  initDb(tmpDb('help-language'));
  cleanup();
});

afterEach(() => {
  cleanup();
});

after(() => {
  closeDb();
});

test('DE-Regression: hybridUserMessage ohne Sprachparameter bytegleich', () => {
  const expected = 'Daten:\n21 Grad\n\nAnfrage: Wie warm?\nFormuliere daraus eine kurze, sprechbare Antwort.';
  assert.equal(hybridUserMessage('21 Grad', 'Wie warm?'), expected);
  assert.equal(hybridUserMessage('21 Grad', 'Wie warm?', 'de'), expected);
});

test('EN hybridUserMessage und resolveHybridPrompt mit Sprachinstruktion', () => {
  setSetting('assistant_name', 'Smartie');
  assert.equal(
    hybridUserMessage('21 C', 'How warm?', 'en'),
    'Data:\n21 C\n\nRequest: How warm?\nFormulate a short, speakable answer from this data only. Do not invent facts.'
  );
  // DE: nur Namensersetzung, keine Sprachinstruktion.
  assert.equal(resolveHybridPrompt('Du bist {assistant_name}.', 'de'), 'Du bist Smartie.');
  const en = resolveHybridPrompt('Du bist {assistant_name}.', 'en');
  assert.ok(en.startsWith('Du bist Smartie.'));
  assert.ok(en.includes(LANGUAGE_INSTRUCTION_MARKER));
  assert.equal(resolveHybridPrompt('Du bist {assistant_name}.', 'en'), en, 'idempotent');
  assert.equal(resolveHybridPrompt(en, 'en'), en, 'bereits markierter Prompt bleibt unveraendert');
});

test('withAssistantLanguageInstruction: DE unveraendert, EN statisch und idempotent', () => {
  const prompt = 'Regeln mit {assistant_name} und "Zitat"';
  assert.equal(withAssistantLanguageInstruction(prompt, 'de'), prompt);
  const en = withAssistantLanguageInstruction(prompt, 'en');
  assert.ok(en.startsWith(`${prompt}\n\n${LANGUAGE_INSTRUCTION_MARKER}`));
  assert.ok(en.includes('Respond exclusively in English'));
  assert.ok(en.includes('I am {assistant_name}'));
  assert.ok(en.includes('## Tools') && en.includes('## Systems'));
  assert.equal(withAssistantLanguageInstruction(en, 'en'), en, 'idempotent');
  // Kein dynamischer Prompt-/Request-Text im Sprachblock.
  const other = withAssistantLanguageInstruction('REQUEST_SECRET_123', 'en');
  const blockA = en.split(LANGUAGE_INSTRUCTION_MARKER)[1];
  const blockB = other.split(LANGUAGE_INSTRUCTION_MARKER)[1];
  assert.equal(blockA, blockB);
  assert.equal(blockB?.includes('REQUEST_SECRET_123'), false);
  // Leere Prompts bekommen keinen Block.
  assert.equal(withAssistantLanguageInstruction('   ', 'en'), '   ');
  assert.equal(withAssistantLanguageInstruction('', 'en'), '');
});

test('nowContext: DE de-DE bytegleich, EN en-GB', () => {
  const ts = new Date('2026-01-02T10:30:00Z');
  const de = nowContext('UTC', ts);
  assert.deepEqual(de, { hour: 10, weekday: 'Freitag', date: '2.1.2026', time: '10:30' });
  assert.deepEqual(nowContext('UTC', ts, 'de'), de);
  const en = nowContext('UTC', ts, 'en');
  assert.deepEqual(en, { hour: 10, weekday: 'Friday', date: '02/01/2026', time: '10:30' });
});

test('DE-Regression: Hilfe-Katalog und Fallback ohne Sprachparameter', () => {
  setSetting('assistant_name', 'Smartie');
  fn('wetter', 'Wetter und Vorhersage', JSON.stringify({ type: 'object', properties: { ort: { description: 'Ort' } } }));
  assert.equal(
    renderHelpCatalog(),
    '## Werkzeuge\n- wetter: Wetter und Vorhersage Optionale Angaben: ort (Ort)'
  );
  const speech = renderHelpFallback();
  assert.match(speech, /Das kann ich aktuell:/);
  assert.match(speech, /Werkzeuge:\n- wetter: Wetter und Vorhersage Optionale Angaben: ort \(Ort\)/);
  assert.ok(speech.includes('"frage Smartie warum ist der Himmel blau"'));
  assert.ok(speech.endsWith('Was interessiert dich?'));
  assert.equal(capabilityCatalog().tools[0]?.text, 'Wetter und Vorhersage Optionale Angaben: ort (Ort)');
});

test('EN Hilfe-Katalog: ## Tools/## Systems, (no description), Optional details', () => {
  setSetting('assistant_name', 'Smartie');
  fn('wetter', 'Wetter und Vorhersage', JSON.stringify({ type: 'object', properties: { ort: { description: 'Ort' } } }));
  fn('stumm', null);
  server('home', 'Smart-Home');
  const out = renderHelpCatalog({}, 'en');
  assert.match(out, /## Tools\n/);
  assert.match(out, /- wetter: Wetter und Vorhersage Optional details: ort \(Ort\)/);
  assert.match(out, /- stumm: \(no description\)/);
  assert.match(out, /## Systems\n- home: Smart-Home/);
  assert.doesNotMatch(out, /## Werkzeuge|## Systeme|Optionale Angaben/);
  assert.ok(capabilityCatalog({}, 'en').tools.some((t) => t.text === 'Wetter und Vorhersage Optional details: ort (Ort)'));
});

test('EN Hilfe-Fallback: nicht leer und leer', () => {
  setSetting('assistant_name', 'Smartie');
  fn('wetter', 'Wetter und Vorhersage');
  server('home', 'Smart-Home');
  const filled = renderHelpFallback({}, 'en');
  assert.match(filled, /Here is what I can do right now:/);
  assert.match(filled, /Tools:\n- wetter: Wetter und Vorhersage/);
  assert.match(filled, /Systems:\n- home: Smart-Home/);
  assert.ok(filled.includes('"ask Smartie why the sky is blue"'));
  assert.ok(filled.includes('"start chat mode"'));
  assert.ok(filled.endsWith('What are you interested in?'));
  assert.doesNotMatch(filled, /Das kann ich aktuell|Was interessiert dich/);

  cleanup();
  const empty = renderHelpFallback({}, 'en');
  assert.match(empty, /No capabilities are set up yet/);
  assert.match(empty, /"Packages"/);
  assert.ok(empty.endsWith('What are you interested in?'));
});

test('EN runtimeMessages: Bestaetigung, Version, Chat, Fehler', () => {
  const en = runtimeMessages('en');
  assert.equal(en.confirmQuestion('Licht'), 'Should I run “Licht”? Say yes or no.');
  assert.equal(en.confirmFollowup, 'Say yes or no.');
  assert.equal(en.helpFollowup, 'What are you interested in?');
  assert.equal(en.versionMcpUnknown('srv'), 'I do not track the version of the MCP server srv.');
  assert.equal(en.versionPackage('pkg', '1.2.3'), 'The SmartPilot package pkg is installed in version 1.2.3.');
  assert.equal(en.versionSelfNone('0.16.0'), 'I am SmartPilot, version 0.16.0. No packages are installed.');
  assert.equal(
    en.versionSelfList('0.16.0', 'a 1, b 2', ' and 3 more'),
    'I am SmartPilot, version 0.16.0. Installed: a 1, b 2 and 3 more.'
  );
  assert.equal(en.versionMore(3), ' and 3 more');
  assert.equal(en.chatOn, "Good, I'll stay in the conversation. What else would you like to know?");
  assert.equal(en.chatFollowup, 'What else would you like to know?');
  assert.equal(en.chatOff, "Okay, I'll answer the next questions one at a time again.");
  assert.equal(en.confirmCancelled, "Okay, I won't do anything.");
  assert.equal(en.confirmMissing, 'That action no longer exists.');
  assert.equal(en.actionNoFunction, 'This action is not set up correctly: no function is assigned.');
  assert.equal(en.fallbackError, 'Sorry, something went wrong.');
  assert.equal(en.noAnswerSpeech, "Sorry, I couldn't find anything on that right now.");
  // DE bleibt bytegleich.
  const de = runtimeMessages('de');
  assert.equal(de.confirmQuestion('Licht'), 'Soll ich „Licht“ ausführen? Sag ja oder nein.');
  assert.equal(de.versionSelfNone('0.16.0'), 'Ich bin SmartPilot, Version 0.16.0. Es sind keine Pakete installiert.');
  assert.equal(de.noAnswerSpeech, 'Entschuldigung, dazu habe ich gerade nichts gefunden.');
  assert.equal(de.chatOn, 'Gut, ich bleibe im Gespräch. Was möchtest du noch wissen?');
});

test('entityIndex: Default-Alias nur DE, Cache-Key enthaelt Sprache', () => {
  const aussen = { id: 'sensor.a', name: 'Aussen', state: '21', unit: '', area: '', attributes: {} };
  const draussen = { id: 'sensor.d', name: 'Draussen', state: '21', unit: '', area: '', attributes: {} };
  // Ohne Setting: DE-Alias draussen->aussen bevorzugt den Eintrag "Aussen";
  // EN hat keine Default-Aliase und trifft "Draussen" direkt.
  assert.equal(scoreEntries([aussen, draussen], 'draussen', 8, '', 'de')[0]?.name, 'Aussen');
  assert.equal(scoreEntries([aussen, draussen], 'draussen', 8)[0]?.name, 'Aussen');
  assert.equal(scoreEntries([aussen, draussen], 'draussen', 8, '', 'en')[0]?.name, 'Draussen');
  // Explizites Setting vorhanden (ohne Aliase): Defaults folgen der Sprache,
  // der Cache darf DE/EN nicht mischen.
  setSetting('entity_index', JSON.stringify({ tool: 'dummy' }));
  assert.equal(scoreEntries([aussen, draussen], 'draussen', 8, '', 'de')[0]?.name, 'Aussen');
  assert.equal(scoreEntries([aussen, draussen], 'draussen', 8, '', 'en')[0]?.name, 'Draussen');
  assert.equal(scoreEntries([aussen, draussen], 'draussen', 8, '', 'de')[0]?.name, 'Aussen');
});

test('entityIndex: explizites Setting behaelt Vorrang (Aliase/Stopwords)', () => {
  const garten = { id: 'sensor.g', name: 'Garten', state: '1', unit: '', area: '', attributes: {} };
  setSetting('entity_index', JSON.stringify({ tool: 'dummy', aliases: { draussen: 'garten' } }));
  // Expliziter Alias gilt auch im EN-Modus (ueberstimmt leere EN-Defaults).
  assert.equal(scoreEntries([garten], 'draussen', 8, '', 'en').length, 1);
  setSetting('entity_index', JSON.stringify({ tool: 'dummy', stopwords: ['garden'] }));
  const garden = { id: 'sensor.x', name: 'Garden', state: '1', unit: '', area: '', attributes: {} };
  // Explizite Stopwords ueberstimmen die EN-Defaults (dort steht garden nicht).
  assert.equal(scoreEntries([garden], 'garden', 8, '', 'en').length, 0);
});
