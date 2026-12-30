// Verhaltenstests fuer die Helfer des Funktionstests in der Admin-UI
// (Test-Argumente vorbelegen/parsen, Trace-Details und Warnung).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  formatTrace,
  formatTraceStep,
  parseArgsJson,
  prefillArgs,
  previewHtml,
  traceWarning,
} from '../web/js/function-test.js';

test('prefillArgs nimmt Pflichtfelder und Defaults aus dem Schema', () => {
  const text = prefillArgs({
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        url: { type: 'string' },
        count: { type: 'number', default: 5 },
        language: { type: 'string', default: 'de' },
      },
      required: ['query'],
    },
  });
  assert.deepEqual(JSON.parse(text), { query: '', count: 5, language: 'de' });
  assert.match(text, /\n/, 'mehrzeilig lesbar');
});

test('prefillArgs: leere/fehlende Schemata und Typen der Pflichtfelder', () => {
  assert.equal(prefillArgs(null), '{}');
  assert.equal(prefillArgs({}), '{}');
  assert.equal(prefillArgs({ parameters: null }), '{}');
  assert.equal(prefillArgs({ parameters: { type: 'object' } }), '{}');
  assert.equal(prefillArgs({ parameters: { properties: [] } }), '{}');
  const text = prefillArgs({
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer' },
        aktiv: { type: 'boolean' },
        modus: {},
      },
      required: ['limit', 'aktiv', 'modus'],
    },
  });
  assert.deepEqual(JSON.parse(text), { limit: 0, aktiv: false, modus: '' });
});

test('parseArgsJson akzeptiert leer und Objekte, lehnt ungueltiges ab', () => {
  assert.deepEqual(parseArgsJson(''), { ok: true, args: {} });
  assert.deepEqual(parseArgsJson('   '), { ok: true, args: {} });
  assert.deepEqual(parseArgsJson(undefined), { ok: true, args: {} });
  assert.deepEqual(parseArgsJson('{"query":"test"}'), { ok: true, args: { query: 'test' } });

  for (const bad of ['{kaputt', '[]', '"text"', '42', 'null']) {
    const res = parseArgsJson(bad);
    assert.equal(res.ok, false, bad);
    if (!res.ok) assert.match(res.error, /Test-Argumente/);
  }
  const broken = parseArgsJson('{kaputt');
  if (!broken.ok) assert.match(broken.error, /ungültiges JSON/);
  const array = parseArgsJson('[]');
  if (!array.ok) assert.match(array.error, /JSON-Objekt/);
});

test('formatTraceStep zeigt bei MCP-Schritten Werkzeug und Fehler', () => {
  assert.equal(formatTraceStep({ step: 'template.http', detail: { url: 'https://x' } }), 'template.http');
  assert.equal(formatTraceStep({ step: 'template.mcp', detail: { tool: 'tool_a', server: 'srv' } }), 'template.mcp: tool_a');
  assert.equal(
    formatTraceStep({ step: 'template.mcp.error', detail: { tool: 'tool_a', error: new Error('kaputt') } }),
    'template.mcp.error: tool_a — Error: kaputt'
  );
  assert.equal(formatTraceStep({ step: 'template.mcp.error' }), 'template.mcp.error');
  assert.equal(formatTraceStep(null), '');
});

test('formatTrace und traceWarning fassen Schritte und Fehler zusammen', () => {
  const trace = [
    { step: 'template.mcp', detail: { tool: 'tool_a' } },
    { step: 'template.mcp.error', detail: { tool: 'tool_b', error: 'nicht erreichbar' } },
    { step: 'template.mcp.error', detail: { tool: 'tool_c', error: 'timeout' } },
  ];
  const formatted = formatTrace(trace);
  assert.deepEqual(formatted.steps, [
    'template.mcp: tool_a',
    'template.mcp.error: tool_b — nicht erreichbar',
    'template.mcp.error: tool_c — timeout',
  ]);
  assert.match(formatted.stepsText, /tool_a → template\.mcp\.error: tool_b/);
  assert.match(formatted.warning, /^Ein Werkzeug war nicht erreichbar\/fehlgeschlagen: /);
  assert.match(formatted.warning, /tool_b \(nicht erreichbar\)/);
  assert.match(formatted.warning, /tool_c \(timeout\)/);

  const clean = formatTrace([{ step: 'template.http' }]);
  assert.equal(clean.warning, '');
  assert.equal(formatTrace(null).stepsText, '(keine Datenabrufe)');
  assert.equal(traceWarning([{ step: 'template.mcp', detail: { tool: 'x' } }]), '');
});

test('previewHtml escaped Ergebnis und Trace und zeigt den Warnbanner', () => {
  const html = previewHtml({ speech: '<b>Ergebnis</b>' }, [
    { step: 'template.mcp', detail: { tool: 'tool_a' } },
    { step: 'template.mcp.error', detail: { tool: '<tool>', error: 'x & y' } },
  ]);
  assert.match(html, /<div class="preview-warn" role="alert">Ein Werkzeug war nicht erreichbar\/fehlgeschlagen:/);
  assert.match(html, /&lt;tool&gt; \(x &amp; y\)/);
  assert.match(html, /<pre class="preview-result">&lt;b&gt;Ergebnis&lt;\/b&gt;<\/pre>/);
  assert.match(html, /<li>template\.mcp: tool_a<\/li>/);
  assert.equal(html.includes('<b>Ergebnis</b>'), false);
  assert.equal(html.includes('<tool>'), false);

  const noTrace = previewHtml({ speech: 'ok' }, []);
  assert.equal(noTrace.includes('preview-warn'), false);
  assert.match(noTrace, /\(keine Datenabrufe\)/);
});

test('Funktions-Editor traegt das Arg-Feld und nutzt die Helfer', () => {
  const html = readFileSync(join(process.cwd(), 'web', 'index.html'), 'utf8');
  assert.match(html, /<label[^>]*>Test-Argumente \(JSON\)<\/label>/);
  assert.match(html, /<textarea id="fn-test-args"/);
  assert.match(html, /data-help="[^"]*Testlauf/);
  const app = readFileSync(join(process.cwd(), 'web', 'js', 'app.js'), 'utf8');
  assert.match(app, /prefillArgs\(f\)/);
  assert.match(app, /parseArgsJson/);
  assert.match(app, /args: parsed\.args/);
  assert.match(app, /previewHtml\(d\.rendered, d\.trace\)/);
});
