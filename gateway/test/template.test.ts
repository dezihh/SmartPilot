import { test, before, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { promises as dns } from 'node:dns';
import { nowContext, renderActionTemplate, renderFunction } from '../src/core/template.js';
import { setPinDispatcherFactoryForTests } from '../src/core/http.js';
import { isPrivateHost } from '../src/core/ssrf.js';
import { initDb, closeDb, getDb } from '../src/db/schema.js';
import { createFunction } from '../src/db/functions.js';
import { resetHttpCacheForTests } from '../src/core/httpCache.js';
import type { McpContext, McpServerContext } from '../src/mcp/registry.js';
import type { TraceEvent } from '../src/types.js';
import { tmpDb } from './_tmpdb.js';

const DB_PATH = tmpDb('template');

before(() => {
  closeDb(); // hermetisch: Container-DB durch Temp-DB ersetzen
  initDb(DB_PATH);
  resetHttpCacheForTests();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(() => {
  globalThis.fetch = originalFetch;
  const db = getDb();
  db.exec("DELETE FROM tpl_functions WHERE name LIKE 'test_fn%'");
  closeDb();
});

const originalFetch = globalThis.fetch;

interface FakeRes {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  headers: { get: (name: string) => string | null };
}

let fetchCalls: string[] = [];
let lastInit: RequestInit | undefined;
let fetchHandler: (url: string) => FakeRes = () => ({
  ok: true,
  status: 200,
  text: async () => '{"quelle":"test"}',
  headers: { get: () => null },
});

function defaultHandler(): FakeRes {
  return { ok: true, status: 200, text: async () => '{"quelle":"test"}', headers: { get: () => null } };
}

function stubFetch(handler?: (url: string) => FakeRes): void {
  fetchHandler = handler ?? defaultHandler;
  fetchCalls = [];
  lastInit = undefined;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    lastInit = init;
    fetchCalls.push(String(url));
    return fetchHandler(String(url));
  }) as typeof fetch;
}

function fakeMcp(): McpContext {
  const server: McpServerContext = {
    id: 1,
    name: 'test-mcp',
    sideEffect: 'write',
    tools: [{ name: 'tool_x' }, { name: 'empty_tool' }, { name: 'fb_tool' }],
    client: {
      init: async () => {},
      listTools: async () => [{ name: 'tool_x' }],
      callTool: async (name, args) => {
        if (name === 'empty_tool') return { content: [{ type: 'text', text: '   ' }] };
        return { content: [{ type: 'text', text: JSON.stringify({ tool: name, args }) }] };
      },
    },
  };
  return { servers: [server] };
}

const mcp = fakeMcp();

function findStep(trace: TraceEvent[], step: string): TraceEvent | undefined {
  return trace.find((t) => t.step === step);
}

test('render: Klartext-Template', async () => {
  const r = await renderActionTemplate('Hallo Welt', mcp, []);
  assert.equal(r.speech, 'Hallo Welt');
});

test('render: <speak>-Ausgabe bleibt SSML', async () => {
  const r = await renderActionTemplate('<speak>Hallo <break time="300ms"/></speak>', mcp, []);
  assert.equal(r.speech, '<speak>Hallo <break time="300ms"/></speak>');
  assert.equal(r.ssml, true);
});

test('render: JSON-Envelope mit speech + display', async () => {
  const tpl = '{"speech":"Kurzinfo","display":{"title":"Titel","body":"Inhalt"}}';
  const r = await renderActionTemplate(tpl, mcp, []);
  assert.equal(r.speech, 'Kurzinfo');
  assert.deepEqual(r.display, { title: 'Titel', body: 'Inhalt' });
});

test('mcp.call: Literal-Args werden aufgerufen', async () => {
  const r = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': 'abc'}) }}`, mcp, []);
  assert.match(r.speech, /tool_x/);
  assert.match(r.speech, /"q":"abc"/);
});

test('mcp.call: dynamische Args mit args.x evaluiert im Preheat', async () => {
  const r = await renderFunction('test_fn_dyn', mcp, [], { x: 'wetter' });
  assert.match(r.speech, /"q":"wetter"/);
});

test('mcp.call: unbekanntes Tool -> null + Fehler-Trace', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ mcp.call('gibtsnicht') }}`, mcp, trace);
  assert.equal(r.speech, '');
  assert.ok(findStep(trace, 'template.mcp.error'));
});

test('mcp.call: Fallback greift, wenn Primaer leer bleibt', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ mcp.call('empty_tool', {'q': 'a'}, {fallback: 'fb_tool'}) }}`, mcp, trace);
  assert.match(r.speech, /fb_tool/);
  assert.ok(findStep(trace, 'template.mcp.fallback'));
});

test('mcp.call: kein Fallback, wenn Primaer ein Ergebnis liefert', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': 'a'}, {fallback: 'fb_tool'}) }}`, mcp, trace);
  assert.match(r.speech, /tool_x/);
  assert.equal(findStep(trace, 'template.mcp.fallback'), undefined);
});

test('mcp.call: Fallback greift bei unbekanntem Primaer-Tool', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ mcp.call('gibtsnicht', {'q': 'a'}, {fallback: 'fb_tool'}) }}`, mcp, trace);
  assert.match(r.speech, /fb_tool/);
});

test('mcp.call: Fallback mit dynamischen Args (args.x)', async () => {
  const r = await renderFunction('test_fn_dyn_fb', mcp, [], { x: 'leer' });
  assert.match(r.speech, /fb_tool/);
});

test('mcp.call: when-Bedingung steuert den Aufruf (Literal + dynamisch)', async () => {
  const lit = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': 'a'}, {when: 'args.on'}) }}`, mcp, [], { on: false });
  assert.equal(lit.speech, '');
  const litOn = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': 'a'}, {when: 'args.on'}) }}`, mcp, [], { on: true });
  assert.match(litOn.speech, /tool_x/);
  const dyn = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': args.q}, {when: 'args.q | trim'}) }}`, mcp, [], { q: '   ' });
  assert.equal(dyn.speech, '');
  const dynOn = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': args.q}, {when: 'args.q | trim'}) }}`, mcp, [], { q: 'wetter' });
  assert.match(dynOn.speech, /"q":"wetter"/);
});

test('mcp.call: ungueltige when-Bedingung -> Aufruf ausgelassen + Trace', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ mcp.call('tool_x', {'q': 'a'}, {when: 'args.q | nosuchfilter'}) }}`, mcp, trace, { q: 'x' });
  assert.equal(r.speech, '');
  assert.ok(findStep(trace, 'template.mcp.when.error'));
});

test('http: Literal-URL wird gefetcht und JSON geparst', async () => {
  stubFetch();
  const r = await renderActionTemplate(`{{ http('https://api.example.org/v1/data') | dump }}`, mcp, []);
  assert.match(r.speech, /"quelle":"test"/);
  assert.equal(fetchCalls.length, 1);
});

test('http: TTL-Cache verhindert zweites Fetchen', async () => {
  stubFetch();
  const tpl = `{{ http('https://cache.example.org/v1/data', 60000) }}`;
  await renderActionTemplate(tpl, mcp, []);
  await renderActionTemplate(tpl, mcp, []);
  assert.equal(fetchCalls.length, 1);
});

test('http: dynamische URL aus args.x wird aufgeloest', async () => {
  stubFetch();
  const lk = mock.method(dns, 'lookup', async () => [{ address: '203.0.113.5', family: 4 }]);
  try {
    const r = await renderFunction('test_fn_http', mcp, [], { path: 'v1/x' });
    assert.match(r.speech, /"quelle":"test"/);
    assert.deepEqual(fetchCalls, ['https://api.example.org/v1/x']);
  } finally {
    lk.mock.restore();
  }
});

test('http: dynamische URL auf privaten Host -> blockiert (SSRF)', async () => {
  stubFetch();
  const trace: TraceEvent[] = [];
  const r = await renderFunction('test_fn_ssrf', mcp, trace, { host: 'localhost:8331' });
  assert.equal(r.speech, '');
  assert.equal(fetchCalls.length, 0, 'kein Fetch ins private Netz');
  assert.ok(findStep(trace, 'template.http.blocked'));
});

test('http: dynamische Redirect-Kette ins private Netz -> blockiert (SSRF)', async () => {
  stubFetch(() => ({
    ok: false,
    status: 302,
    text: async () => '',
    headers: { get: (n) => (n.toLowerCase() === 'location' ? 'http://169.254.169.254/latest/meta-data/' : null) },
  }));
  const trace: TraceEvent[] = [];
  const lk = mock.method(dns, 'lookup', async () => [{ address: '203.0.113.5', family: 4 }]);
  try {
    await renderFunction('test_fn_ssrf', mcp, trace, { host: 'redirect.example.org' });
  } finally {
    lk.mock.restore();
  }
  // 1. Hop extern ok, 2. Hop private -> blocked; kein zweiter Fetch auf die Privat-IP
  assert.ok(findStep(trace, 'template.http.blocked'));
  assert.ok(fetchCalls.length >= 1);
  assert.ok(fetchCalls.every((u) => !u.includes('169.254')), 'keine private IP gefetcht');
});

test('http: dynamischer Hostname mit privater DNS-Aufloesung -> blockiert (SSRF, F-07)', async () => {
  stubFetch();
  const lk = mock.method(dns, 'lookup', async () => [{ address: '10.0.0.5', family: 4 }]);
  try {
    const trace: TraceEvent[] = [];
    const r = await renderFunction('test_fn_ssrf', mcp, trace, { host: 'evil.example.org' });
    assert.equal(r.speech, '');
    assert.equal(fetchCalls.length, 0, 'kein Fetch ins private Netz');
    assert.ok(findStep(trace, 'template.http.blocked'));
  } finally {
    lk.mock.restore();
  }
});

test('http: gepruefte Ziel-IP wird an den Dispatcher uebergeben (F-07/N-01)', async () => {
  stubFetch();
  const pins: { address: string; family: number }[] = [];
  const sentinel = { close: async () => {} };
  setPinDispatcherFactoryForTests((pin) => {
    pins.push(pin);
    return sentinel;
  });
  const lk = mock.method(dns, 'lookup', async () => [{ address: '203.0.113.5', family: 4 }]);
  try {
    const r = await renderActionTemplate(`{{ http('http://' ~ args.host ~ '/x') | dump }}`, mcp, [], {
      host: 'public.example.org',
    });
    assert.match(r.speech, /"quelle":"test"/);
    // Nicht nur Praesenz: der Dispatcher bekommt genau die gepruefte IP.
    assert.deepEqual(pins, [{ address: '203.0.113.5', family: 4 }]);
    assert.equal((lastInit as { dispatcher?: unknown } | undefined)?.dispatcher, sentinel);
  } finally {
    lk.mock.restore();
    setPinDispatcherFactoryForTests();
  }
});

test('http: Literale private URL bleibt erlaubt (Admin-Templates sind vertrauenswuerdig)', async () => {
  stubFetch();
  const r = await renderActionTemplate(`{{ http('http://127.0.0.1:9/admin/api/bootstrap') | dump }}`, mcp, []);
  assert.match(r.speech, /"quelle":"test"/);
  assert.equal(fetchCalls.length, 1);
});

test('shell: Literal-Befehl laeuft', async () => {
  const r = await renderActionTemplate(`{{ shell('echo test-echo-hallo') }}`, mcp, []);
  assert.equal(r.speech, 'test-echo-hallo');
});

test('shell: dynamischer Befehl aus args ist NICHT ausfuehrbar (Security)', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ shell('echo ' ~ args.x) }}`, mcp, trace, { x: 'boese' });
  assert.equal(r.speech, '');
  assert.equal(findStep(trace, 'template.shell'), undefined, 'kein Shell-Aufruf ueber args');
});

test('shell: haengender Befehl wird vom Timeout abgeschnitten', { timeout: 15000 }, async () => {
  const trace: TraceEvent[] = [];
  const r = await renderActionTemplate(`{{ shell('sleep 8') }}`, mcp, trace);
  assert.equal(r.speech, '');
  assert.ok(findStep(trace, 'template.shell.error'));
});

test('fn: Zyklen werden erkannt und abgebrochen', async () => {
  const trace: TraceEvent[] = [];
  const r = await renderFunction('test_fn_a', mcp, trace);
  const errs = trace.filter((t) => t.step === 'fn.error');
  assert.ok(errs.some((t) => String((t.detail as { reason?: string }).reason) === 'zyklus'), `trace=${JSON.stringify(errs)}`);
  // Abbruch liefert Teil-Output, keine Endlosschleife
  assert.ok(r.speech.length > 0 && r.speech.length < 200, `speech='${r.speech}'`);
});

test('fn: unbekannte Funktion -> null', async () => {
  const r = await renderActionTemplate(`{{ fn('gibtsnicht') }}`, mcp, []);
  assert.equal(r.speech, '');
});

test('index.get ohne Vorwaermen -> Hinweistext statt Crash', async () => {
  const r = await renderActionTemplate(`{{ index.get('light.x') }}`, mcp, []);
  assert.match(r.speech, /Index nicht verfuegbar/);
});

before(async () => {
  createFunction({
    name: 'test_fn_dyn',
    description: null,
    template: `{{ mcp.call('tool_x', {'q': args.x}) }}`,
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_dyn_fb',
    description: null,
    template: `{{ mcp.call('empty_tool', {'q': args.x}, {fallback: 'fb_tool'}) }}`,
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_http',
    description: null,
    template: `{{ http('https://api.example.org/' ~ args.path, 0) | dump }}`,
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_ssrf',
    description: null,
    template: `{{ http('http://' ~ args.host ~ '/api', 0) }}`,
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_b',
    description: null,
    template: `{{ fn('test_fn_a') }} B`,
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
  createFunction({
    name: 'test_fn_a',
    description: null,
    template: `A {{ fn('test_fn_b') }}`,
    parameters: null,
    budget: null,
    inventory_prompt: null,
    enabled: 1,
  });
});

test('ssrf: Multicast, reserviert und Broadcast gelten als privat (F-11)', () => {
  assert.equal(isPrivateHost('224.0.0.1'), true);
  assert.equal(isPrivateHost('240.0.0.1'), true);
  assert.equal(isPrivateHost('255.255.255.255'), true);
});

test('http: nicht aufloesbarer dynamischer Host wird blockiert (fail-closed, F-11)', async () => {
  stubFetch();
  const lk = mock.method(dns, 'lookup', async () => {
    throw new Error('ENOTFOUND');
  });
  try {
    const trace: TraceEvent[] = [];
    const r = await renderFunction('test_fn_ssrf', mcp, trace, { host: 'nxdomain.example' });
    assert.equal(r.speech, '');
    assert.equal(fetchCalls.length, 0, 'kein Fetch ohne DNS-Aufloesung');
    assert.ok(findStep(trace, 'template.http.blocked'));
  } finally {
    lk.mock.restore();
  }
});

test('nowContext: nutzt die konfigurierte Zeitzone statt UTC', () => {
  const ts = new Date('2026-11-06T07:05:00Z');
  const utc = nowContext('UTC', ts);
  assert.equal(utc.hour, 7);
  assert.equal(utc.time, '07:05');
  assert.equal(utc.weekday, 'Freitag');
  const berlin = nowContext('Europe/Berlin', ts);
  assert.equal(berlin.hour, 8);
  assert.equal(berlin.time, '08:05');
});
