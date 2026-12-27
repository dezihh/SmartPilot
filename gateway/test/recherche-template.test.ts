// Verhalten der ausgelieferten Funktion recherche (Paket brave-search):
// die Auswertungs-Regel erscheint nur bei Treffern/Feed-Inhalt, sonst ein
// kurzer Hinweis. Kein Netz: MCP-Tools sind gestubbt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.ADMIN_TOKEN = 'recherche-admin-token';
process.env.API_TOKEN = 'recherche-api-token';

const { renderActionTemplate } = await import('../src/core/template.js');
type McpContext = import('../src/mcp/registry.js').McpContext;
type TraceEvent = import('../src/types.js').TraceEvent;

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const MANIFEST = resolve(ROOT, 'de', 'brave-search', 'manifest.json');
const SKIP = existsSync(MANIFEST) ? false : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;

function manifestTemplate(): string {
  const raw = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
    functions?: { name: string; template: string }[];
  };
  const fn = raw.functions?.find((f) => f.name === 'recherche');
  assert.ok(fn, 'recherche-Funktion fehlt im Manifest');
  return fn.template;
}

function mcpWith(handlers: Record<string, (args: Record<string, unknown>) => unknown>): {
  mcp: McpContext;
  calls: { name: string; args: Record<string, unknown> }[];
} {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const tools = Object.keys(handlers).map((name) => ({ name }));
  const mcp: McpContext = {
    servers: [
      {
        id: 1,
        name: 'test',
        sideEffect: 'read',
        tools,
        client: {
          init: async () => {},
          listTools: async () => tools,
          callTool: async (name, args) => {
            calls.push({ name, args });
            const fn = handlers[name];
            if (!fn) throw new Error(`unbekannt: ${name}`);
            const text = fn(args);
            if (text instanceof Error) throw text;
            return { content: [{ type: 'text', text: String(text) }] };
          },
        },
      },
    ],
  };
  return { mcp, calls };
}

test('recherche: leere Suche/fehlende Werkzeuge -> Hinweis statt Auswertung', { skip: SKIP }, async () => {
  const { mcp, calls } = mcpWith({});
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(manifestTemplate(), mcp, trace, { query: 'test' });
  assert.match(r.speech, /recherche: keine Treffer oder Suchwerkzeuge nicht verfügbar\./);
  assert.equal(r.speech.includes('[Auswertung:'), false);
  assert.equal(calls.length, 0, 'keine unbekannten Werkzeuge aufgerufen');
  assert.ok(trace.some((t) => t.step === 'template.mcp.error'), 'Fehler landet im Trace');
  assert.ok(
    trace.filter((t) => t.step === 'template.mcp.error').every((t) => (t.detail as { tool?: string }).tool),
    'jeder Fehler nennt das Werkzeug'
  );
});

test('recherche: leere Tool-Ausgabe -> Hinweis statt Auswertung', { skip: SKIP }, async () => {
  const { mcp } = mcpWith({
    searxng_web_search: () => '   ',
    brave_web_search: () => '',
  });
  const r = await renderActionTemplate(manifestTemplate(), mcp, [], { query: 'test' });
  assert.match(r.speech, /keine Treffer oder Suchwerkzeuge nicht verfügbar/);
  assert.equal(r.speech.includes('[Auswertung:'), false);
});

test('recherche: Treffer -> Treffer und Auswertungs-Regel', { skip: SKIP }, async () => {
  const { mcp, calls } = mcpWith({
    searxng_web_search: (args) => `Treffer zu ${String(args.query)}`,
  });
  const r = await renderActionTemplate(manifestTemplate(), mcp, [], { query: 'wetter heute' });
  assert.match(r.speech, /Treffer zu wetter heute/);
  assert.match(r.speech, /\[Auswertung: /);
  assert.equal(r.speech.includes('keine Treffer oder Suchwerkzeuge'), false);
  assert.deepEqual(calls[0]?.args, { query: 'wetter heute' });
});

test('recherche: Primaer leer -> Fallback-Treffer zaehlt als Ergebnis', { skip: SKIP }, async () => {
  const { mcp, calls } = mcpWith({
    searxng_web_search: () => '',
    brave_web_search: (args) => `Brave Treffer zu ${String(args.query)}`,
  });
  const r = await renderActionTemplate(manifestTemplate(), mcp, [], { query: 'nachrichten' });
  assert.match(r.speech, /Brave Treffer zu nachrichten/);
  assert.match(r.speech, /\[Auswertung: /);
  assert.deepEqual(calls.map((c) => c.name), ['searxng_web_search', 'brave_web_search']);
});
