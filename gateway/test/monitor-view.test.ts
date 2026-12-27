// Verhaltenstests fuer die reinen Monitor-View-Helfer (web/js/monitor-view.js):
// Anzeige-Bereinigung, Rohdaten-Schalter und Trace-Sichtbarkeit (ohne DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { answerDisplayText, sanitizeDisplayText, traceVisible } from '../web/js/monitor-view.js';

test('sanitizeDisplayText entfernt SSML-Tags und loest Breaks in Leerraum auf', () => {
  assert.equal(sanitizeDisplayText('<speak>Hallo<break time="300ms"/>Welt</speak>'), 'Hallo Welt');
  assert.equal(sanitizeDisplayText('<speak>Eins</speak><break/> <speak>Zwei</speak>'), 'Eins Zwei');
});

test('sanitizeDisplayText laesst Klartext unveraendert und normalisiert Leerraum', () => {
  assert.equal(sanitizeDisplayText('Hallo Welt'), 'Hallo Welt');
  assert.equal(sanitizeDisplayText('  Hallo   Welt \n '), 'Hallo Welt');
  assert.equal(sanitizeDisplayText('A &amp; B &lt; C'), 'A & B < C');
});

test('sanitizeDisplayText entfernt Steuerzeichen, behaelt aber Zeilenumbruch/Tab als Leerraum', () => {
  assert.equal(sanitizeDisplayText('Hal\u0000lo\u0007 Welt\u001F'), 'Hallo Welt');
  assert.equal(sanitizeDisplayText('A\tB\nC'), 'A B C');
  assert.equal(sanitizeDisplayText('A\rB'), 'AB');
});

test('sanitizeDisplayText behandelt leere und fehlende Antworten', () => {
  assert.equal(sanitizeDisplayText(''), '');
  assert.equal(sanitizeDisplayText(null), '');
  assert.equal(sanitizeDisplayText(undefined), '');
  assert.equal(sanitizeDisplayText('<speak></speak>'), '');
});

test('answerDisplayText bevorzugt display.text gegenueber speech', () => {
  const res = { speech: '<speak>Roh<break time="1s"/>Text</speak>', display: { text: 'Bereinigter Text' } };
  assert.equal(answerDisplayText(res, false), 'Bereinigter Text');
});

test('answerDisplayText faellt ohne display.text auf bereinigtes speech zurueck', () => {
  const speech = '<speak>Hallo<break time="300ms"/>Welt</speak>';
  assert.equal(answerDisplayText({ speech }, false), 'Hallo Welt');
  assert.equal(answerDisplayText({ speech, display: {} }, false), 'Hallo Welt');
  assert.equal(answerDisplayText({ speech, display: { text: '   ' } }, false), 'Hallo Welt');
});

test('Rohdaten-Schalter an/aus: raw liefert Originaltext, sonst bereinigt', () => {
  const speech = '<speak>Hallo<break time="300ms"/>Welt</speak>';
  const res = { speech, display: { text: 'Hallo Welt' } };
  assert.equal(answerDisplayText(res, true), speech, 'raw zeigt Tags unveraendert');
  assert.equal(answerDisplayText(res, false), 'Hallo Welt');
  assert.equal(answerDisplayText(res), 'Hallo Welt', 'Standard ist bereinigt');
  assert.equal(answerDisplayText({ speech: '' }, true), '');
  assert.equal(answerDisplayText(null, false), '');
});

test('Trace-Sichtbarkeit ist standardmaessig aus und folgt der Checkbox', () => {
  assert.equal(traceVisible(undefined), false);
  assert.equal(traceVisible(false), false);
  assert.equal(traceVisible('true'), false);
  assert.equal(traceVisible(true), true);
});

test('Monitor-Markup: Checkboxen standardmaessig aus, Trace-Container initial versteckt', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  assert.match(html, /<input id="test-raw" type="checkbox">/);
  assert.match(html, /<input id="test-trace-toggle" type="checkbox">/);
  assert.match(html, /<div class="card hidden" id="test-trace-card">/);
  assert.match(html, /Rohdaten \(raw\)/);
  assert.match(html, /Trace anzeigen/);
});
