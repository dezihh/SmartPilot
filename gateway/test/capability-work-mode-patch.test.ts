// PATCH /admin/api/capabilities/:id und Create/Preview mit Arbeitsweise-Regeln:
// Teil-Updates erben gespeicherte modes, Modi sind kanonisch Singleton,
// Snapshot-Allowlist bleibt verbindlich, Fehler schreiben nichts.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PackageManifest, PackageRuleMode } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'mode-patch-admin';
process.env.API_TOKEN = 'mode-patch-api';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'mode-patch-llm-key';
process.env.LLM_MODEL = 'mode-patch-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { installPackage, getInstalledPackage, listPackageItems } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const { resetRateLimitsForTests } = await import('../src/rateLimit.js');

closeDb();
initDb(tmpDb('capability-work-mode-patch'), true);
const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;

const originalFetch = globalThis.fetch;
// Keine echten Netzanfragen (auch nicht Registry-Abruf).
globalThis.fetch = (async () => {
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;

after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

interface Res {
  status: number;
  json: Record<string, unknown>;
  text: string;
}

function call(method: string, path: string, body?: unknown): Promise<Res> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${process.env.ADMIN_TOKEN}`,
          ...(payload !== null ? { 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
        },
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (text += c));
        res.on('end', () => {
          let json: Record<string, unknown> = {};
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            /* kein JSON */
          }
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      }
    );
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

const ALL_MODES: PackageRuleMode[] = ['deterministic', 'hybrid', 'llm'];
const TEMPLATE_ID = 'mode-patch-vorlage';

function modeTemplate(
  opts: { version?: string; modes?: PackageRuleMode[]; withLlm?: boolean } = {}
): PackageManifest {
  const withLlm = opts.withLlm !== false;
  const modes = opts.modes ?? (withLlm ? ALL_MODES : ['deterministic', 'hybrid']);
  const action: Record<string, unknown> = {
    name: '${cap}',
    mode: 'deterministic',
    mode_from_rules: true,
    function_ref: '${cap}_main',
    trigger_phrases: ['${triggers}'],
    system_prompt: 'Hybrid-Prompt',
    side_effect: 'read',
    enabled: true,
  };
  if (withLlm) {
    action.llm_system_prompt = 'LLM-Prompt {agent_inventory} Antworte JSON {"speech":"..."}.';
    action.llm_tools = ['fn_${cap}_main'];
  }
  return {
    id: TEMPLATE_ID,
    version: opts.version ?? '1.0.0',
    name: 'Mode Patch Vorlage',
    summary: 'S',
    description: 'D',
    params: [
      { key: 'triggers', label: 'Auslöser', scope: 'capability', required: true },
      { key: 'host', label: 'Host', scope: 'capability', required: true, default: 'api.example.org' },
    ],
    rules: {
      write: false,
      confirm: true,
      ssml: false,
      askWhenUnsure: true,
      index: false,
      internet: false,
      shell: false,
      modes,
    },
    ruleDefaults: { modes: ['deterministic'] },
    functions: [
      {
        name: '${cap}_main',
        description: 'Main',
        template: "{{ http('${cap}_api:/main') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
      {
        name: '${cap}_extra',
        description: 'Extra',
        template: "{{ http('${cap}_api:/extra') | dump }}",
        parameters: { type: 'object', properties: {} },
        sideEffect: 'read',
      },
    ],
    httpConnections: [{ name: '${cap}_api', baseUrl: 'https://${host}', allowPrivate: false }],
    actions: [action as never],
    allowTools: ['fn_${cap}_main', 'fn_${cap}_extra'],
  };
}

function installTemplate(manifest: PackageManifest = modeTemplate()): void {
  installPackage(structuredClone(manifest), {
    source: 'registry',
    registryUrl: 'https://registry.example/packages/de',
  });
}

function cleanup(): void {
  getDb().exec(`
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM http_connections;
    DELETE FROM actions;
    DELETE FROM tpl_functions;
    DELETE FROM mcp_servers;
    DELETE FROM logs;
    DELETE FROM settings;
  `);
}

beforeEach(() => {
  cleanup();
  resetRateLimitsForTests();
});

interface CapabilityState {
  pkg: ReturnType<typeof getInstalledPackage>;
  items: ReturnType<typeof listPackageItems>;
  actions: Record<string, unknown>[];
}

function capabilityState(id: string): CapabilityState {
  return {
    pkg: getInstalledPackage(id),
    items: listPackageItems(id),
    actions: getDb().prepare('SELECT * FROM actions ORDER BY id').all() as Record<string, unknown>[],
  };
}

function storedRules(id: string): Record<string, unknown> {
  return JSON.parse(getInstalledPackage(id)!.rules ?? '{}') as Record<string, unknown>;
}

function actionRow(name: string): Record<string, unknown> | undefined {
  return getDb()
    .prepare('SELECT mode, system_prompt, tools, confirm FROM actions WHERE name = ?')
    .get(name) as Record<string, unknown> | undefined;
}

function createBody(title: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const tag = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return {
    templateId: TEMPLATE_ID,
    title,
    params: { host: 'api.example.org', triggers: `mode ${tag}, zweiter ${tag}` },
    ...extra,
  };
}

async function createCapability(title: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await call('POST', '/admin/api/capabilities', createBody(title, extra));
  assert.equal(res.status, 200, res.text);
  return String(res.json.id);
}

test('PATCH nur confirm erhaelt den gespeicherten Modus exakt (kein Rueckfall auf Vorlagen-Default)', async () => {
  installTemplate();
  const id = await createCapability('Mode Test', { rules: { modes: ['hybrid'] } });
  assert.deepEqual(storedRules(id).modes, ['hybrid']);
  assert.equal(actionRow('mode_test')!.mode, 'hybrid');

  const snapshotBefore = getInstalledPackage(id)!.manifest;
  let res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { confirm: false } });
  assert.equal(res.status, 200, res.text);
  assert.equal((res.json.rules as Record<string, unknown>).confirm, false);
  assert.deepEqual((res.json.rules as Record<string, unknown>).modes, ['hybrid']);
  assert.deepEqual(storedRules(id).modes, ['hybrid']);
  assert.equal(storedRules(id).confirm, false);
  assert.equal(actionRow('mode_test')!.mode, 'hybrid', 'Hybrid bleibt erhalten');
  assert.deepEqual(JSON.parse(getInstalledPackage(id)!.manifest ?? 'null'), JSON.parse(snapshotBefore ?? 'null'));

  // LLM setzen, danach wieder nur confirm patchen: Modus + LLM-Felder bleiben.
  res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { modes: ['llm'] } });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(storedRules(id).modes, ['llm']);
  assert.equal(actionRow('mode_test')!.mode, 'llm');
  assert.match(String(actionRow('mode_test')!.system_prompt), /^LLM-Prompt/);
  assert.deepEqual(JSON.parse(String(actionRow('mode_test')!.tools)), ['fn_mode_test_main']);
  assert.deepEqual(JSON.parse(getInstalledPackage(id)!.manifest ?? 'null'), JSON.parse(snapshotBefore ?? 'null'));

  res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { confirm: true } });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(storedRules(id).modes, ['llm']);
  assert.equal(storedRules(id).confirm, true);
  assert.equal(actionRow('mode_test')!.mode, 'llm');
  assert.deepEqual(JSON.parse(String(actionRow('mode_test')!.tools)), ['fn_mode_test_main']);
  assert.deepEqual(JSON.parse(getInstalledPackage(id)!.manifest ?? 'null'), JSON.parse(snapshotBefore ?? 'null'));
});

test('PATCH det/hybrid/llm speichert kanonisch Singleton und aktualisiert die Aktion', async () => {
  installTemplate();
  const id = await createCapability('Mode Wechsel');
  assert.deepEqual(storedRules(id).modes, ['deterministic'], 'Default aus ruleDefaults');
  assert.equal(actionRow('mode_wechsel')!.mode, 'deterministic');

  for (const mode of ALL_MODES) {
    const res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { modes: [mode] } });
    assert.equal(res.status, 200, `${mode}: ${res.text}`);
    assert.deepEqual((res.json.rules as Record<string, unknown>).modes, [mode]);
    assert.deepEqual(storedRules(id).modes, [mode]);
    const row = actionRow('mode_wechsel')!;
    assert.equal(row.mode, mode);
    if (mode === 'llm') {
      assert.match(String(row.system_prompt), /^LLM-Prompt/);
      assert.deepEqual(JSON.parse(String(row.tools)), ['fn_mode_wechsel_main']);
    }
  }

  // Mehrfachangabe wird kanonisch auf ein Singleton reduziert (llm > hybrid > det).
  const multiLlm = await call('PATCH', `/admin/api/capabilities/${id}`, {
    rules: { modes: ['hybrid', 'llm'] },
  });
  assert.equal(multiLlm.status, 200, multiLlm.text);
  assert.deepEqual(storedRules(id).modes, ['llm']);
  assert.equal(actionRow('mode_wechsel')!.mode, 'llm');

  const multiHybrid = await call('PATCH', `/admin/api/capabilities/${id}`, {
    rules: { modes: ['deterministic', 'hybrid'] },
  });
  assert.equal(multiHybrid.status, 200, multiHybrid.text);
  assert.deepEqual(storedRules(id).modes, ['hybrid']);
  assert.equal(actionRow('mode_wechsel')!.mode, 'hybrid');
});

test('Alt-Snapshot ohne llm lehnt llm mit 400 ab; keine Teil-/Snapshot-Aenderung', async () => {
  installTemplate(modeTemplate({ version: '1.0.0', withLlm: false }));
  const id = await createCapability('Alt Snapshot');
  const snapshot = getInstalledPackage(id)!.manifest ?? '';
  assert.equal(snapshot.includes('"llm"'), false, 'Alt-Snapshot kennt llm nicht');

  // Vorlage wird aktualisiert; die Faehigkeit nutzt weiter ihren alten Snapshot.
  installTemplate(modeTemplate({ version: '2.0.0', withLlm: true }));
  const before = capabilityState(id);
  const res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { modes: ['llm'] } });
  assert.equal(res.status, 400, res.text);
  assert.match(String(res.json.error), /llm/);
  assert.match(String(res.json.error), /nicht erlaubt/);
  assert.deepEqual(capabilityState(id), before, 'nichts geschrieben (packages/actions/items)');
  assert.deepEqual(storedRules(id).modes, ['deterministic']);
  assert.equal(actionRow('alt_snapshot')!.mode, 'deterministic');
});

test('PATCH rules: ungueltige Typen/leer/unbekannt -> 400 ohne Aenderung', async () => {
  installTemplate();
  const id = await createCapability('Regel Fehler');
  const before = capabilityState(id);
  const badRules: unknown[] = [
    null,
    [],
    'llm',
    42,
    { modes: [] },
    { modes: 'llm' },
    { modes: ['frei'] },
    { modes: ['llm', 'x'] },
    { unbekannt: true },
    { write: 'ja' },
    { confirm: 'ja' },
  ];
  for (const rules of badRules) {
    const res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules });
    assert.equal(res.status, 400, `${JSON.stringify(rules)}: ${res.text}`);
    assert.deepEqual(capabilityState(id), before, `${JSON.stringify(rules)}: keine Aenderung`);
  }
  const missing = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: undefined });
  assert.equal(missing.status, 200, 'fehlendes rules ist kein Fehler');
  assert.deepEqual(storedRules(id).modes, ['deterministic']);
});

test('PATCH: expectedManifestHash/409, Kollision/409, params/title, Funktionsabwahl weiter funktional', async () => {
  installTemplate();
  const id = await createCapability('Patch Felder');
  const other = await createCapability('Andere Faehigkeit');
  assert.equal(other, 'cap_andere_faehigkeit');
  const pkg = getInstalledPackage(id)!;
  const before = capabilityState(id);

  const stale = await call('PATCH', `/admin/api/capabilities/${id}`, {
    expectedManifestHash: 'falscher-hash',
    title: 'Sollte Nicht Passieren',
  });
  assert.equal(stale.status, 409, stale.text);
  assert.match(String(stale.json.error), /Manifest-Hash/);
  assert.deepEqual(capabilityState(id), before);

  const collision = await call('PATCH', `/admin/api/capabilities/${id}`, { title: 'Andere Faehigkeit' });
  assert.equal(collision.status, 409, collision.text);
  assert.deepEqual(capabilityState(id), before);

  const updated = await call('PATCH', `/admin/api/capabilities/${id}`, {
    expectedManifestHash: pkg.manifest_hash,
    title: 'Patch Felder Neu',
    params: { host: 'neu.example.org' },
  });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.title, 'Patch Felder Neu');
  const afterUpdate = getInstalledPackage(id)!;
  assert.equal(afterUpdate.title, 'Patch Felder Neu');
  assert.match(String(afterUpdate.params), /neu\.example\.org/);

  const subset = await call('PATCH', `/admin/api/capabilities/${id}`, {
    functions: ['patch_felder_main'],
  });
  assert.equal(subset.status, 200, subset.text);
  const manifest = getInstalledPackage(id)!.manifest ?? '';
  assert.equal(manifest.includes('${cap}_extra'), false, 'Funktion aus Snapshot entfernt');
  assert.equal(
    getDb().prepare("SELECT 1 FROM tpl_functions WHERE name = 'patch_felder_extra'").get(),
    undefined,
    'abgewaehlte Funktion entfernt'
  );
  assert.deepEqual(storedRules(id).modes, ['deterministic'], 'Regeln bleiben unveraendert');
});

test('PATCH Legacy ohne lesbares Manifest: Regeln tolerant/kanonisch, keine actions geschrieben', async () => {
  installTemplate();
  const id = await createCapability('Legacy Regeln');
  getDb().prepare('UPDATE packages SET manifest = NULL WHERE id = ?').run(id);
  const actionsBefore = getDb().prepare('SELECT * FROM actions ORDER BY id').all() as Record<string, unknown>[];
  const itemsBefore = listPackageItems(id);

  let res = await call('PATCH', `/admin/api/capabilities/${id}`, {
    rules: { modes: ['deterministic', 'llm', 'hybrid'], confirm: false },
  });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual((res.json.rules as Record<string, unknown>).modes, ['llm']);
  const stored = storedRules(id);
  assert.deepEqual(stored.modes, ['llm']);
  assert.equal(stored.confirm, false);
  assert.deepEqual(getDb().prepare('SELECT * FROM actions ORDER BY id').all(), actionsBefore);
  assert.deepEqual(listPackageItems(id), itemsBefore);
  assert.equal(getInstalledPackage(id)!.manifest, null);

  res = await call('PATCH', `/admin/api/capabilities/${id}`, { rules: { modes: ['hybrid'] } });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(storedRules(id).modes, ['hybrid']);
  assert.deepEqual(getDb().prepare('SELECT * FROM actions ORDER BY id').all(), actionsBefore);
  assert.equal(getInstalledPackage(id)!.manifest, null);
});

test('Create/Preview: rules.modes kanonisch, Preview-actions zeigen den aufgeloesten Modus', async () => {
  installTemplate();
  for (const mode of ALL_MODES) {
    const preview = await call('POST', '/admin/api/capabilities/preview', {
      ...createBody(`Preview ${mode}`),
      rules: { modes: [mode] },
    });
    assert.equal(preview.status, 200, `${mode}: ${preview.text}`);
    assert.equal(preview.json.ok, true, `${mode}: ${preview.text}`);
    assert.deepEqual((preview.json.rules as Record<string, unknown>).modes, [mode]);
    const actions = preview.json.actions as { mode: string; system_prompt?: string }[];
    assert.equal(actions.length, 1);
    assert.equal(actions[0]!.mode, mode);
    if (mode === 'llm') assert.match(String(actions[0]!.system_prompt), /^LLM-Prompt/);
    if (mode === 'hybrid') assert.equal(actions[0]!.system_prompt, 'Hybrid-Prompt');

    const created = await call('POST', '/admin/api/capabilities', {
      ...createBody(`Create ${mode}`),
      rules: { modes: [mode] },
    });
    assert.equal(created.status, 200, `${mode}: ${created.text}`);
    const id = String(created.json.id);
    assert.deepEqual((created.json.rules as Record<string, unknown>).modes, [mode]);
    assert.deepEqual(storedRules(id).modes, [mode]);
    const slug = id.replace(/^cap_/, '');
    const row = actionRow(slug)!;
    assert.equal(row.mode, mode);
    if (mode === 'llm') {
      assert.match(String(row.system_prompt), /^LLM-Prompt/);
      assert.deepEqual(JSON.parse(String(row.tools)), [`fn_${slug}_main`]);
    }
  }

  const multi = await call('POST', '/admin/api/capabilities', {
    ...createBody('Create Multi'),
    rules: { modes: ['hybrid', 'llm'] },
  });
  assert.equal(multi.status, 200, multi.text);
  assert.deepEqual((multi.json.rules as Record<string, unknown>).modes, ['llm']);
  assert.deepEqual(storedRules(String(multi.json.id)).modes, ['llm']);
});
