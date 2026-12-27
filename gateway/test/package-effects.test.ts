// Treiber-Warnungen/Abhaengigkeiten fuer Faehigkeiten: Live-Scan ueber alle
// Referenzpfade, Kategorien warnen/bleibt nutzbar/Hinweis/nichts,
// attention-Kennzeichen, uses-Validierung und Admin-Routen.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'effects-admin-token';
process.env.API_TOKEN = 'effects-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'effects-llm-key';
process.env.LLM_MODEL = 'effects-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const {
  installPackage,
  getInstalledPackage,
  setPackageAttention,
  setPackageEnabled,
} = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { validateManifest } = await import('../src/core/packages.js');
const { packageEffects } = await import('../src/db/packageEffects.js');

const DB_PATH = tmpDb('package-effects');
closeDb();
initDb(DB_PATH);

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolveListen) => server.once('listening', () => resolveListen()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
let fetchCalls = 0;
globalThis.fetch = (async () => {
  fetchCalls++;
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

function call(
  method: string,
  path: string,
  body?: unknown,
  auth = true
): Promise<{ status: number; json: unknown; text: string }> {
  return new Promise((resolveCall, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          ...(auth ? AUTH : {}),
          'Content-Type': 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* kein JSON */
          }
          resolveCall({ status: res.statusCode ?? 0, json, text });
        });
      }
    );
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

const db = () => getDb();

function cleanup(): void {
  db().exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM mcp_servers;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM http_connections;
    DELETE FROM logs;
    DELETE FROM settings WHERE key LIKE 'entity_index%' OR key = 'agent_tools';
  `);
}

beforeEach(() => {
  cleanup();
  fetchCalls = 0;
});

// ---- Fixtures ----

function driverManifest(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'drv',
    version: '1.0.0',
    name: 'Treiber',
    summary: 'S',
    description: 'D',
    servers: [{ name: 'Srv', transport: 'http', url: 'https://mcp.example.org/rpc' }],
    functions: [{ name: 'drv_fn', template: "{{ mcp.call('t1') }}" }],
    httpConnections: [{ name: 'conn', baseUrl: 'https://api.example.org' }],
    indexes: [{ key: 'ma', config: { tool: 't2' } }],
    allowTools: ['t1', 't2'],
    ...extra,
  };
}

function installDriver(extra: Record<string, unknown> = {}): void {
  installPackage(driverManifest(extra) as never, { source: 'import', dangerousAck: true });
}

function addPackage(
  id: string,
  kind: 'driver' | 'template' | 'capability',
  opts: {
    enabled?: 0 | 1;
    attention?: number;
    templateId?: string | null;
    title?: string | null;
    manifest?: unknown;
  } = {}
): void {
  db()
    .prepare(
      `INSERT INTO packages (id, version, source, manifest, manifest_hash, enabled, kind, template_id, title, rules, attention)
       VALUES (?, '1.0.0', 'import', ?, 'h', ?, ?, ?, ?, '{}', ?)`
    )
    .run(
      id,
      opts.manifest === undefined ? null : JSON.stringify(opts.manifest),
      opts.enabled ?? 1,
      kind,
      opts.templateId ?? null,
      opts.title ?? id,
      opts.attention ?? 0
    );
}

function addItem(packageId: string, kind: string, name: string): void {
  db()
    .prepare(
      'INSERT OR REPLACE INTO package_items (package_id, kind, name, row_id, content_hash) VALUES (?, ?, ?, NULL, ?)'
    )
    .run(packageId, kind, name, `h-${kind}-${name}`);
}

function addFunction(name: string, template: string): void {
  db()
    .prepare(
      `INSERT INTO tpl_functions (name, description, template, parameters, budget, inventory_prompt, side_effect, enabled)
       VALUES (?, ?, ?, '{"type":"object","properties":{}}', 1, NULL, 'read', 1)`
    )
    .run(name, `B ${name}`, template);
}

function addAction(
  name: string,
  opts: {
    template?: string | null;
    functionRef?: string | null;
    tools?: string[];
    toolParams?: Record<string, string[]>;
    functionArgs?: Record<string, unknown>;
    triggers?: string[];
  } = {}
): void {
  db()
    .prepare(
      `INSERT INTO actions (name, mode, trigger_phrases, fuzzy_threshold, system_prompt, template, function_ref, function_args, tools, enabled, side_effect, confirm, tool_params)
       VALUES (?, 'llm', ?, NULL, NULL, ?, ?, ?, ?, 1, 'read', 0, ?)`
    )
    .run(
      name,
      JSON.stringify(opts.triggers ?? []),
      opts.template ?? null,
      opts.functionRef ?? null,
      opts.functionArgs === undefined ? null : JSON.stringify(opts.functionArgs),
      JSON.stringify(opts.tools ?? []),
      opts.toolParams === undefined ? null : JSON.stringify(opts.toolParams)
    );
}

function addCapability(
  id: string,
  opts: {
    enabled?: 0 | 1;
    attention?: number;
    uses?: unknown;
    templateId?: string | null;
  } = {}
): void {
  addPackage(id, 'capability', {
    enabled: opts.enabled ?? 1,
    attention: opts.attention ?? 0,
    templateId: opts.templateId ?? 'tpl',
    title: id,
    manifest: {
      id,
      version: '1.0.0',
      name: id,
      summary: 'S',
      description: 'D',
      ...(opts.uses !== undefined ? { uses: opts.uses } : {}),
    },
  });
}

function capWithAction(id: string, actionName: string, functionRef: string, opts: { enabled?: 0 | 1 } = {}): void {
  addCapability(id, opts);
  addAction(actionName, { functionRef });
  addItem(id, 'action', actionName);
}

function capWithFunction(id: string, fnName: string, template: string): void {
  addCapability(id);
  addFunction(fnName, template);
  addItem(id, 'function', fnName);
}

// ---- uses-Validierung ----

test('validateManifest: uses nur in Vorlagen, Struktur/Typen validiert', () => {
  const base = { id: 'tpl', version: '1.0.0', name: 'T', summary: 'S', description: 'D' };
  const ok = validateManifest({
    ...base,
    uses: [{ driver: 'home-assistant', tools: ['ha_get_todo'], indexes: ['', 'ma'] }],
  });
  assert.equal(ok.ok, true);
  assert.equal(validateManifest({ ...base, uses: [{ driver: 'drv' }] }).ok, true);
  assert.equal(validateManifest({ ...base, uses: [] }).ok, true);

  const cases: unknown[] = [
    'drv',
    [{ driver: '' }],
    [{ driver: 'BAD ID' }],
    [{ driver: 'drv', tools: 't1' }],
    [{ driver: 'drv', tools: ['bad tool'] }],
    [{ driver: 'drv', indexes: 'ma' }],
    [{ driver: 'drv', indexes: ['bad-key'] }],
    [{ driver: 'drv', extra: true }],
    [null],
    [{ driver: 'drv', tools: [5] }],
  ];
  for (const uses of cases) {
    assert.equal(validateManifest({ ...base, uses }).ok, false, JSON.stringify(uses));
  }
  // Treiber (mit servers) duerfen uses nicht fuehren.
  const driver = validateManifest({
    ...driverManifest(),
    uses: [{ driver: 'drv' }],
  });
  assert.equal(driver.ok, false);
  if (!driver.ok) assert.ok(driver.errors.some((e) => /uses ist nur fuer Vorlagen/.test(e)));
});

// ---- Entscheidungstabelle: Aenderung x Referenzpfad ----

test('Referenzpfade: geaendert/entfernt/deaktiviert warnen, unveraendert nichts', () => {
  interface Case {
    via: string;
    setup: () => void;
    candidate: (base: Record<string, unknown>) => Record<string, unknown>;
  }
  const cases: Case[] = [
    {
      via: 'uses',
      setup: () => {
        addCapability('cap_x', { uses: [{ driver: 'drv', tools: ['t1'] }] });
      },
      candidate: (base) => ({ ...base, allowTools: ['t2'] }),
    },
    {
      via: 'function_ref',
      setup: () => capWithAction('cap_x', 'act_x', 'drv_fn'),
      candidate: (base) => ({
        ...base,
        functions: [{ name: 'drv_fn', template: "{{ mcp.call('t1', { x: 1 }) }}" }],
      }),
    },
    {
      via: 'mcp.call',
      setup: () => capWithFunction('cap_x', 'fn_x', "{{ mcp.call('t1') }}"),
      candidate: (base) => ({ ...base, allowTools: ['t2'] }),
    },
    {
      via: 'tools',
      setup: () => {
        addCapability('cap_x');
        addAction('act_x', { tools: ['t1'] });
        addItem('cap_x', 'action', 'act_x');
      },
      candidate: (base) => ({ ...base, allowTools: ['t2'] }),
    },
    {
      via: 'allowTools',
      setup: () => {
        addCapability('cap_x');
        addItem('cap_x', 'allowTools', 't1');
      },
      candidate: (base) => ({ ...base, allowTools: ['t2'] }),
    },
    {
      via: 'httpConnection',
      setup: () => capWithFunction('cap_x', 'fn_x', "{{ http.request('conn', '/x') }}"),
      candidate: (base) => ({
        ...base,
        httpConnections: [{ name: 'conn', baseUrl: 'https://changed.example.org' }],
      }),
    },
    {
      via: 'httpConnection',
      setup: () => capWithFunction('cap_x', 'fn_x', "{{ http('conn:/x') }}"),
      candidate: (base) => ({
        ...base,
        httpConnections: [{ name: 'conn', baseUrl: 'https://changed.example.org' }],
      }),
    },
    {
      via: 'index',
      setup: () => capWithFunction('cap_x', 'fn_x', "{{ index.find('q', 'ma') }}"),
      candidate: (base) => ({
        ...base,
        indexes: [{ key: 'ma', config: { tool: 't9' } }],
      }),
    },
    {
      via: 'function_args',
      setup: () => {
        addCapability('cap_x');
        addAction('act_x', { functionArgs: { tool: 't1' } });
        addItem('cap_x', 'action', 'act_x');
      },
      candidate: (base) => ({ ...base, allowTools: ['t2'] }),
    },
    {
      via: 'tool_params',
      setup: () => {
        addCapability('cap_x');
        addAction('act_x', { toolParams: { t1: ['x'] } });
        addItem('cap_x', 'action', 'act_x');
      },
      candidate: (base) => ({ ...base, allowTools: ['t2'] }),
    },
  ];

  for (const c of cases) {
    cleanup();
    installDriver();
    c.setup();
    const base = driverManifest();

    // unveraendert -> nichts (Null-Assertion).
    const unchanged = packageEffects('drv', { mode: 'update', candidate: { manifest: base as never } });
    assert.deepEqual(unchanged.capabilities, [], `${c.via}: unveraendert keine Warnung`);
    assert.deepEqual(unchanged.attentionCapabilityIds, [], `${c.via}: unveraendert kein attention`);

    // geaendert/entfernt -> warnen.
    const changed = packageEffects('drv', {
      mode: 'update',
      candidate: { manifest: c.candidate(base) as never },
    });
    const cap = changed.capabilities.find((x) => x.id === 'cap_x');
    assert.ok(cap, `${c.via}: Faehigkeit muss gemeldet werden`);
    assert.equal(cap.category, 'warn', `${c.via}: Kategorie warnen`);
    assert.ok(cap.references.some((r) => r.via === c.via), `${c.via}: Referenzpfad erkannt`);
    assert.ok(cap.changes.length > 0, `${c.via}: was aendert sich`);
    assert.deepEqual(changed.attentionCapabilityIds, ['cap_x']);

    // deaktiviert -> warnen, Status deaktiviert.
    const deactivated = packageEffects('drv', { mode: 'deactivate' });
    const capOff = deactivated.capabilities.find((x) => x.id === 'cap_x');
    assert.ok(capOff, `${c.via}: Deaktivieren meldet Faehigkeit`);
    assert.equal(capOff.category, 'warn', `${c.via}: Deaktivieren warnen`);
    assert.ok(capOff.references.some((r) => r.status === 'deactivated'));
    assert.ok(deactivated.changes.some((ch) => ch.status === 'deactivated'));
  }
  assert.equal(fetchCalls, 0, 'keine Netz-/MCP-Aufrufe');
});

test('Besitzer: warnen / bleibt nutzbar / Hinweis / manuell / andere deaktiviert', () => {
  installDriver();
  // A: aktive Faehigkeit, allein -> warnen.
  capWithAction('cap_a', 'act_a', 'drv_fn');
  // B: geteilt mit anderer aktiver Faehigkeit -> bleibt nutzbar (HTTP-Verbindung).
  capWithFunction('cap_b', 'fn_b', "{{ http.request('conn', '/x') }}");
  addPackage('cap_share', 'capability');
  addItem('cap_share', 'httpConnection', 'conn');
  // C: deaktivierte Faehigkeit -> Hinweis.
  capWithAction('cap_c', 'act_c', 'drv_fn', { enabled: 0 });
  // D: andere Besitzer deaktiviert -> nicht geteilt -> warnen (Tool t2).
  capWithFunction('cap_d', 'fn_d', "{{ mcp.call('t2') }}");
  addPackage('drv_old', 'driver', { enabled: 0 });
  addItem('drv_old', 'allowTools', 't2');
  // E: manueller Vorgang ohne Paket-Herkunft -> other, keine Faehigkeit.
  addAction('manual_act', { functionRef: 'drv_fn' });
  // F: nur Trigger-Phrase -> keine Referenz, nichts.
  addAction('trigger_only', { triggers: ['drv_fn'], tools: [] });
  // G: geteiltes Tool mit anderem aktiven Treiber -> bleibt nutzbar (t1).
  installPackage(
    {
      id: 'drv2',
      version: '1.0.0',
      name: 'Treiber 2',
      summary: 'S',
      description: 'D',
      servers: [{ name: 'Srv2', transport: 'http', url: 'https://mcp2.example.org/rpc' }],
      allowTools: ['t1'],
    } as never,
    { source: 'import', dangerousAck: true }
  );
  capWithFunction('cap_g', 'fn_g', "{{ mcp.call('t1') }}");

  const effects = packageEffects('drv', { mode: 'deactivate' });
  const cat = (id: string) => effects.capabilities.find((c) => c.id === id)?.category;
  assert.equal(cat('cap_a'), 'warn');
  assert.equal(cat('cap_b'), 'stays_usable');
  assert.equal(cat('cap_c'), 'hint');
  assert.equal(cat('cap_d'), 'warn', 'deaktivierter anderer Besitzer zaehlt nicht als geteilt');
  assert.equal(cat('cap_g'), 'stays_usable', 'zweiter aktiver Treiber teilt Tool t1');
  assert.equal(fetchCalls, 0);

  // Manueller Vorgang steht unter other (warn), Trigger allein gar nicht.
  const manual = effects.other.find((o) => o.owner === null && o.source === 'manual_act');
  assert.ok(manual, 'manueller Vorgang gemeldet');
  assert.equal(manual.ownerKind, 'manual');
  assert.equal(manual.category, 'warn');
  assert.ok(manual.references.some((r) => r.via === 'function_ref' && r.target === 'drv_fn'));
  assert.equal(effects.other.some((o) => o.source === 'trigger_only'), false, 'Trigger allein ist keine Referenz');
  assert.equal(effects.capabilities.some((c) => c.id === 'manual_act'), false);

  // Null-Assertion: Faehigkeit ohne Referenz erscheint nicht.
  capWithFunction('cap_none', 'fn_none', 'ruhig');
  const again = packageEffects('drv', { mode: 'deactivate' });
  assert.equal(again.capabilities.some((c) => c.id === 'cap_none'), false);

  // Hinweis-Faehigkeit: attention nur fuer aktive betroffene Faehigkeiten.
  assert.equal(effects.attentionCapabilityIds.includes('cap_c'), false);
  assert.ok(effects.attentionCapabilityIds.includes('cap_a'));
});

test('Treiber-Update mit geaendertem MCP-Server meldet alle Nutzer mit Begruendung', () => {
  installDriver();
  capWithFunction('cap_tool', 'fn_tool', "{{ mcp.call('t1') }}");
  addCapability('cap_uses', { uses: [{ driver: 'drv' }] });
  capWithAction('cap_fn', 'act_fn', 'drv_fn');
  capWithFunction('cap_none', 'fn_none', 'ruhig');

  // Nur description/Version geaendert -> keine Element-Aenderung, kein Effekt.
  const cosmetic = packageEffects('drv', {
    mode: 'update',
    candidate: { manifest: driverManifest({ version: '2.0.0', description: 'neu' }) as never },
  });
  assert.equal(cosmetic.capabilities.length, 0, 'Version/Changelog allein warnt nicht');

  const changed = packageEffects('drv', {
    mode: 'update',
    candidate: {
      manifest: driverManifest({ servers: [{ name: 'Srv', transport: 'http', url: 'https://new.example.org/rpc' }] }) as never,
    },
  });
  const ids = changed.capabilities.map((c) => c.id);
  assert.deepEqual(ids, ['cap_fn', 'cap_tool', 'cap_uses']);
  for (const cap of changed.capabilities) {
    assert.equal(cap.category, 'warn');
    assert.match(cap.reason ?? '', /Server "Srv" geändert - Tool-Namen nach dem Update live prüfen/);
    assert.ok(cap.changes.some((t) => /Server "Srv" geändert/.test(t)));
  }
  assert.equal(changed.capabilities.some((c) => c.id === 'cap_none'), false);
  // Capability-Aufrufe in Tests: keine Netzanfragen.
  assert.equal(fetchCalls, 0);
});

test('Vorlage: bestehende Faehigkeiten bleiben nutzbar (Snapshot), kein attention', () => {
  const template = {
    id: 'tpl',
    version: '1.0.0',
    name: 'Vorlage',
    summary: 'S',
    description: 'D',
    rules: { write: false, modes: ['llm'] },
    functions: [{ name: 'f_${cap}', template: 'x' }],
  };
  installPackage(template as never, { source: 'import' });
  addCapability('cap_a', { templateId: 'tpl' });
  addCapability('cap_off', { templateId: 'tpl', enabled: 0 });
  // Vorlage unveraendert -> nichts.
  const same = packageEffects('tpl', { mode: 'update', candidate: { manifest: template as never } });
  assert.equal(same.capabilities.length, 0);
  const changed = packageEffects('tpl', {
    mode: 'update',
    candidate: {
      manifest: {
        ...template,
        version: '2.0.0',
        functions: [{ name: 'f_${cap}', template: 'y' }],
      } as never,
    },
  });
  assert.deepEqual(changed.capabilities.map((c) => [c.id, c.category]), [
    ['cap_a', 'stays_usable'],
    ['cap_off', 'hint'],
  ]);
  assert.deepEqual(changed.attentionCapabilityIds, [], 'Vorlagen-Update setzt kein attention');
  const deact = packageEffects('tpl', { mode: 'deactivate' });
  assert.equal(deact.capabilities.find((c) => c.id === 'cap_a')?.category, 'stays_usable');
  assert.equal(deact.capabilities.find((c) => c.id === 'cap_off')?.category, 'hint');
});

// ---- Routen / attention ----

test('Dependents-API: bestehende Felder + capabilities/changes/other', async () => {
  installDriver();
  capWithAction('cap_x', 'act_x', 'drv_fn');
  addAction('manual_act', { template: "{{ mcp.call('t1') }}" });

  const res = await call('GET', '/admin/api/packages/drv/dependents');
  assert.equal(res.status, 200, res.text);
  const body = res.json as {
    id: string;
    stops: { kind: string; name: string }[];
    shared: unknown[];
    dependents: unknown[];
    capabilities: { id: string; category: string; changes: string[] }[];
    changes: { key: string; status: string }[];
    other: { source: string; category: string; owner: string | null }[];
  };
  assert.equal(body.id, 'drv');
  assert.ok(Array.isArray(body.stops));
  assert.ok(Array.isArray(body.shared));
  assert.ok(Array.isArray(body.dependents));
  const cap = body.capabilities.find((c) => c.id === 'cap_x');
  assert.ok(cap);
  assert.equal(cap.category, 'warn');
  assert.ok(cap.changes.some((t) => /Funktion "drv_fn" deaktiviert/.test(t)));
  assert.ok(body.changes.some((c) => c.key === 'function:drv_fn' && c.status === 'deactivated'));
  const manual = body.other.find((o) => o.source === 'manual_act');
  assert.ok(manual);
  assert.equal(manual.owner, null);
  assert.equal(manual.category, 'warn');
  assert.equal(fetchCalls, 0);
});

test('Diff/Install Treiber: effects in Antwort, attention nur nach echtem Update fuer betroffene aktive', async () => {
  installDriver();
  capWithAction('cap_x', 'act_x', 'drv_fn');
  capWithFunction('cap_other', 'fn_other', "{{ mcp.call('t2') }}");
  capWithAction('cap_off', 'act_off', 'drv_fn', { enabled: 0 });

  const changed = driverManifest({
    version: '1.1.0',
    functions: [{ name: 'drv_fn', template: "{{ mcp.call('t1', { changed: true }) }}" }],
  });

  const diff = await call('POST', '/admin/api/packages/drv/diff', { manifest: changed });
  assert.equal(diff.status, 200, diff.text);
  const diffBody = diff.json as {
    diffs: unknown[];
    effects: { capabilities: { id: string; category: string }[]; changes: unknown[] };
  };
  assert.ok(diffBody.diffs.length > 0);
  assert.deepEqual(diffBody.effects.capabilities.map((c) => [c.id, c.category]), [
    ['cap_off', 'hint'],
    ['cap_x', 'warn'],
  ]);
  assert.ok(diffBody.effects.changes.length > 0);

  // dryRun schreibt nichts und setzt kein attention.
  const dry = await call('POST', '/admin/api/packages/drv/install', { manifest: changed, dryRun: true });
  assert.equal(dry.status, 200, dry.text);
  assert.equal(getInstalledPackage('cap_x')?.attention, 0, 'dryRun setzt kein attention');

  const install = await call('POST', '/admin/api/packages/drv/install', { manifest: changed });
  assert.equal(install.status, 200, install.text);
  const installBody = install.json as {
    report: { updated: string[] };
    effects: { capabilities: { id: string; category: string }[] };
  };
  assert.ok(installBody.report.updated.includes('function:drv_fn'));
  assert.deepEqual(installBody.effects.capabilities.map((c) => [c.id, c.category]), [
    ['cap_off', 'hint'],
    ['cap_x', 'warn'],
  ]);
  assert.equal(getInstalledPackage('cap_x')?.attention, 1, 'betroffene aktive Faehigkeit markiert');
  assert.equal(getInstalledPackage('cap_other')?.attention, 0, 'unveraenderte Faehigkeit bleibt 0');
  assert.equal(getInstalledPackage('cap_off')?.attention, 0, 'deaktivierte Faehigkeit bleibt 0');
  assert.equal(fetchCalls, 0);
});

test('Deaktivieren setzt attention nur bei betroffenen; Entfernen laesst attention unveraendert', async () => {
  installDriver();
  capWithAction('cap_x', 'act_x', 'drv_fn');
  capWithFunction('cap_other', 'fn_other', 'ruhig');

  const off = await call('PATCH', '/admin/api/packages/drv/enabled', { enabled: false });
  assert.equal(off.status, 200, off.text);
  assert.deepEqual(off.json, { id: 'drv', enabled: false }, 'Antwort kompatibel');
  assert.equal(getInstalledPackage('cap_x')?.attention, 1);
  assert.equal(getInstalledPackage('cap_other')?.attention, 0);

  // Entfernen: attention bleibt wie es ist (1 bleibt 1, 0 bleibt 0).
  setPackageEnabled('drv', true);
  const uninstall = await call('POST', '/admin/api/packages/drv/uninstall');
  assert.equal(uninstall.status, 200, uninstall.text);
  const body = uninstall.json as {
    report: { removed: string[] };
    effects: { capabilities: { id: string; category: string; references: { status: string }[] }[] };
  };
  assert.ok(body.report.removed.length > 0);
  const cap = body.effects.capabilities.find((c) => c.id === 'cap_x');
  assert.ok(cap);
  assert.equal(cap.category, 'warn');
  assert.ok(cap.references.some((r) => r.status === 'removed'));
  assert.equal(getInstalledPackage('cap_x')?.attention, 1, 'Entfernen laesst attention 1');
  assert.equal(getInstalledPackage('cap_other')?.attention, 0, 'Entfernen laesst attention 0');
});

test('attention: GET listet es, ack und PATCH setzen es auf 0', async () => {
  const template = {
    id: 'wetter-vorlage',
    version: '1.0.0',
    name: 'Wetter',
    summary: 'S',
    description: 'D',
    params: [{ key: 'host', label: 'Host', default: 'api.example.org' }],
    rules: { write: false, confirm: true, modes: ['llm'] },
    functions: [{ name: 'wetter_${cap}', template: 'Hallo ${host}' }],
  };
  installPackage(template as never, { source: 'import', values: { host: 'api.example.org' } });
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: 'wetter-vorlage',
    title: 'Wetter Berlin',
    params: { host: 'a.example.org' },
  });
  assert.equal(created.status, 200, created.text);
  const capId = (created.json as { id: string }).id;
  setPackageAttention(capId, true);

  const list = await call('GET', '/admin/api/capabilities');
  assert.equal(list.status, 200);
  const caps = (list.json as { capabilities: { id: string; attention: number }[] }).capabilities;
  assert.equal(caps.find((c) => c.id === capId)?.attention, 1);

  const unauth = await call('POST', `/admin/api/capabilities/${capId}/ack`, {}, false);
  assert.equal(unauth.status, 401);
  const missing = await call('POST', '/admin/api/capabilities/cap_fehl' + 't/ack');
  assert.equal(missing.status, 404);
  const notCap = await call('POST', '/admin/api/packages/wetter-vorlage/ack');
  assert.equal(notCap.status, 404);

  const ack = await call('POST', `/admin/api/capabilities/${capId}/ack`);
  assert.equal(ack.status, 200, ack.text);
  assert.deepEqual(ack.json, { id: capId, attention: 0 });
  assert.equal(getInstalledPackage(capId)?.attention, 0);

  // PATCH setzt attention ebenfalls zurueck.
  setPackageAttention(capId, true);
  const patched = await call('PATCH', `/admin/api/capabilities/${capId}`, { title: 'Wetter Hamburg' });
  assert.equal(patched.status, 200, patched.text);
  assert.equal((patched.json as { attention: number }).attention, 0);
  assert.equal(getInstalledPackage(capId)?.attention, 0);
  assert.equal(fetchCalls, 0);
});

// ---- Doku-Test ----

test('Doku: packages/README.md nennt uses und die Warnkategorien', () => {
  const root = resolve(process.env.PACKAGES_DIR ?? '../packages');
  const readme = fs.readFileSync(join(root, 'README.md'), 'utf8');
  for (const needle of ['uses', 'warnen', 'bleibt nutzbar', 'Hinweis', 'HTTP-Verbindungsnamen', 'Index-Keys', 'function_args']) {
    assert.ok(readme.includes(needle), `packages/README.md dokumentiert "${needle}"`);
  }
});
