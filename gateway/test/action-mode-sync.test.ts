// AP5 Modus-Sync beim Action-Edit: mode_from_rules-Aktionen einer Faehigkeit
// synchronisieren packages.rules.modes atomar mit; llm wird abgelehnt.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.ADMIN_TOKEN = 'mode-sync-admin-token';
process.env.API_TOKEN = 'mode-sync-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'mode-sync-llm-key';
process.env.LLM_MODEL = 'mode-sync-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage, parseStoredManifest, conflictItems } = await import('../src/db/packages.js');
const { getAction } = await import('../src/db/actions.js');
const { listCapabilities, parseCapabilityRules } = await import('../src/db/capabilities.js');
const { createApp } = await import('../src/app.js');
const { resolveRuleActions } = await import('../src/core/packages.js');

const DB_PATH = tmpDb('action-mode-sync');
closeDb();
initDb(DB_PATH, true);

const app = createApp();
const server = app.listen(0);
await new Promise<void>((resolve) => server.once('listening', () => resolve()));
const PORT = (server.address() as AddressInfo).port;
const AUTH = { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` };

const originalFetch = globalThis.fetch;
// Keine echten Netzanfragen im Test.
globalThis.fetch = (async () => {
  throw new Error('Netz im Test gesperrt');
}) as typeof fetch;
after(() => {
  globalThis.fetch = originalFetch;
  server.close();
  closeDb();
});

function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port: PORT,
        path,
        method,
        headers: {
          ...AUTH,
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
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      }
    );
    req.on('error', reject);
    req.end(payload ?? undefined);
  });
}

const BASE_RULES = {
  write: false,
  confirm: true,
  ssml: true,
  askWhenUnsure: true,
  index: false,
  internet: false,
  shell: false,
  modes: ['deterministic', 'hybrid'],
};

function capabilityTemplate(id: string, name: string, rules: Record<string, unknown>, marked: boolean) {
  return {
    id,
    version: '1.0.0',
    name,
    summary: 'S',
    description: 'D',
    params: [{ key: 'triggers', label: 'Auslöser', required: true, scope: 'capability' }],
    rules,
    functions: [{ name: '${cap}_run', template: 'Ausgabe' }],
    actions: [
      marked
        ? {
            name: '${cap}',
            mode: 'deterministic',
            mode_from_rules: true,
            function_ref: '${cap}_run',
            trigger_phrases: ['${triggers}'],
            tools: [],
          }
        : {
            name: '${cap}_a',
            mode: 'deterministic',
            function_ref: '${cap}_run',
            trigger_phrases: ['${triggers}'],
            tools: [],
          },
    ],
    allowTools: ['fn_${cap}_run'],
  };
}

const SYNC_TEMPLATE = capabilityTemplate('sync-vorlage', 'Sync-Vorlage', BASE_RULES, true);
const PLAIN_TEMPLATE = capabilityTemplate('plain-sync-vorlage', 'Plain Sync', BASE_RULES, false);
const DET_ONLY_TEMPLATE = capabilityTemplate(
  'det-only-vorlage',
  'Det Only',
  { ...BASE_RULES, modes: ['deterministic'] },
  true
);

function installTemplate(template: Record<string, unknown>): void {
  installPackage(template as never, { source: 'registry', registryUrl: 'https://registry.example/packages/de' });
}

function cleanup(): void {
  const db = getDb();
  db.exec(`
    DROP TRIGGER IF EXISTS block_rules_update;
    DELETE FROM packages;
    DELETE FROM package_items;
    DELETE FROM mcp_servers;
    DELETE FROM tpl_functions;
    DELETE FROM actions;
    DELETE FROM http_connections;
    DELETE FROM settings WHERE key LIKE 'entity_index%';
  `);
  deleteSetting('agent_tools');
}

beforeEach(() => {
  cleanup();
});

function actionId(name: string): number {
  const row = getDb().prepare('SELECT id FROM actions WHERE name = ?').get(name) as { id: number } | undefined;
  assert.ok(row, `Aktion ${name} fehlt`);
  return row!.id;
}

function capabilityActionName(capId: string): string {
  const row = getDb()
    .prepare("SELECT name FROM package_items WHERE package_id = ? AND kind = 'action'")
    .get(capId) as { name: string } | undefined;
  assert.ok(row, `Aktion zu ${capId} fehlt`);
  return row!.name;
}

function actionBody(name: string, mode: string): Record<string, unknown> {
  const parsed = getAction(actionId(name));
  assert.ok(parsed, `Aktion ${name} nicht lesbar`);
  return {
    name: parsed.name,
    mode,
    trigger_phrases: parsed.triggers,
    fuzzy_threshold: parsed.fuzzy_threshold,
    system_prompt: parsed.system_prompt,
    template: parsed.template,
    function_ref: parsed.function_ref,
    function_args: parsed.functionArgs,
    tools: parsed.toolList,
    enabled: parsed.enabled,
    side_effect: parsed.side_effect,
    confirm: parsed.confirm === 1,
    tool_params: parsed.toolParams,
  };
}

function storedRules(capId: string): Record<string, unknown> {
  const raw = getInstalledPackage(capId)!.rules;
  assert.ok(raw, `Regeln zu ${capId} fehlen`);
  return JSON.parse(raw!) as Record<string, unknown>;
}

async function createCapability(
  templateId: string,
  title: string,
  rules?: Record<string, unknown>
): Promise<string> {
  const res = await call('POST', '/admin/api/capabilities', {
    templateId,
    title,
    params: { triggers: 'eins, zwei' },
    ...(rules ? { rules } : {}),
  });
  assert.equal(res.status, 200, res.text);
  return (res.json as { id: string }).id;
}

test('deterministic -> hybrid: Aktion und rules.modes atomar synchronisiert', async () => {
  installTemplate(SYNC_TEMPLATE);
  const capId = await createCapability('sync-vorlage', 'Sync Hybrid', {
    ...BASE_RULES,
    confirm: false,
    askWhenUnsure: false,
    modes: ['deterministic'],
    followUp: 'yes',
    followUpKeywords: ['weiter', 'nochmal'],
  });
  const actionName = capabilityActionName(capId);
  assert.equal(getAction(actionId(actionName))!.mode, 'deterministic');
  const manifestBefore = getInstalledPackage(capId)!.manifest;
  const rulesBefore = storedRules(capId);

  const res = await call('PUT', `/admin/api/actions/${actionId(actionName)}`, actionBody(actionName, 'hybrid'));
  assert.equal(res.status, 200, res.text);
  const body = res.json as { action: { mode: string; name: string }; rulesSynced: boolean };
  assert.equal(body.rulesSynced, true);
  assert.equal(body.action.mode, 'hybrid');
  assert.equal(body.action.name, actionName);
  assert.equal(getAction(actionId(actionName))!.mode, 'hybrid');

  const rulesAfter = storedRules(capId);
  const { modes: beforeModes, ...beforeRest } = rulesBefore;
  const { modes: afterModes, ...afterRest } = rulesAfter;
  assert.deepEqual(beforeModes, ['deterministic']);
  assert.deepEqual(afterModes, ['hybrid'], 'Modus als Singleton gespeichert');
  assert.deepEqual(afterRest, beforeRest, 'andere Rules bleiben 1:1 erhalten');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore, 'Snapshot-Manifest bleibt unveraendert');

  const cap = listCapabilities().find((c) => c.id === capId);
  assert.ok(cap && cap.rules);
  assert.deepEqual(cap.rules!.modes, ['hybrid']);
  const parsed = parseCapabilityRules(getInstalledPackage(capId)!.rules);
  assert.deepEqual(parsed?.modes, afterModes);

  const snapshot = parseStoredManifest(manifestBefore ?? '{}');
  assert.ok(snapshot);
  const resolved = resolveRuleActions(snapshot!, cap.rules!);
  const marked = resolved.actions!.find((a) => a.mode_from_rules === true);
  assert.equal(marked?.mode, 'hybrid');
});

test('hybrid -> deterministic: hybrid entfernt, deterministic bleibt; Capability-Speichern setzt nicht zurueck', async () => {
  installTemplate(SYNC_TEMPLATE);
  const capId = await createCapability('sync-vorlage', 'Sync Back', {
    ...BASE_RULES,
    confirm: false,
    modes: ['deterministic', 'hybrid'],
  });
  const actionName = capabilityActionName(capId);
  assert.equal(getAction(actionId(actionName))!.mode, 'hybrid');
  const manifestBefore = getInstalledPackage(capId)!.manifest;
  const rulesBefore = storedRules(capId);

  const res = await call('PUT', `/admin/api/actions/${actionId(actionName)}`, actionBody(actionName, 'deterministic'));
  assert.equal(res.status, 200, res.text);
  const body = res.json as { action: { mode: string }; rulesSynced: boolean };
  assert.equal(body.rulesSynced, true);
  assert.equal(body.action.mode, 'deterministic');
  assert.equal(getAction(actionId(actionName))!.mode, 'deterministic');

  const rulesAfter = storedRules(capId);
  const { modes: afterModes, ...afterRest } = rulesAfter;
  const { modes: _beforeModes, ...beforeRest } = rulesBefore;
  assert.ok((afterModes as string[]).includes('deterministic'));
  assert.equal((afterModes as string[]).includes('hybrid'), false);
  assert.deepEqual(afterRest, beforeRest, 'andere Rules bleiben 1:1 erhalten');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore);

  // Capability-Speichern (PATCH/installPackage/resolveRuleActions) mit den
  // gespeicherten Regeln darf den Modus nicht auf hybrid zuruecksetzen.
  const caps = listCapabilities();
  const cap = caps.find((c) => c.id === capId);
  assert.ok(cap && cap.rules);
  const patch = await call('PATCH', `/admin/api/capabilities/${capId}`, { rules: cap.rules });
  assert.equal(patch.status, 200, patch.text);
  const patched = patch.json as { rules: { modes: string[] } };
  assert.ok(patched.rules.modes.includes('deterministic'));
  assert.equal(patched.rules.modes.includes('hybrid'), false);
  assert.equal(getAction(actionId(actionName))!.mode, 'deterministic', 'Modus nicht zurueckgesetzt');
  const afterPatchRules = storedRules(capId);
  assert.equal((afterPatchRules.modes as string[]).includes('hybrid'), false);
});

test('ohne mode_from_rules (mit/ohne Faehigkeits-Zuordnung): rules unveraendert, rulesSynced false', async () => {
  installTemplate(PLAIN_TEMPLATE);
  const capId = await createCapability('plain-sync-vorlage', 'Ohne Marker', {
    ...BASE_RULES,
    modes: ['deterministic', 'hybrid'],
  });
  const actionName = capabilityActionName(capId);
  const rulesBefore = getInstalledPackage(capId)!.rules;

  const toHybrid = await call('PUT', `/admin/api/actions/${actionId(actionName)}`, actionBody(actionName, 'hybrid'));
  assert.equal(toHybrid.status, 200, toHybrid.text);
  const hybridBody = toHybrid.json as { action: { mode: string }; rulesSynced: boolean };
  assert.equal(hybridBody.rulesSynced, false);
  assert.equal(hybridBody.action.mode, 'hybrid');
  assert.equal(getAction(actionId(actionName))!.mode, 'hybrid');
  assert.equal(getInstalledPackage(capId)!.rules, rulesBefore, 'rules.modes unveraendert');

  const toLlm = await call('PUT', `/admin/api/actions/${actionId(actionName)}`, actionBody(actionName, 'llm'));
  assert.equal(toLlm.status, 200, toLlm.text);
  const llmBody = toLlm.json as { action: { mode: string }; rulesSynced: boolean };
  assert.equal(llmBody.rulesSynced, false);
  assert.equal(llmBody.action.mode, 'llm');
  assert.equal(getInstalledPackage(capId)!.rules, rulesBefore, 'rules.modes unveraendert');

  // Aktion ohne Faehigkeits-Zuordnung.
  const created = await call('POST', '/admin/api/actions', {
    name: 'frei',
    mode: 'deterministic',
    trigger_phrases: ['frei'],
  });
  assert.equal(created.status, 200, created.text);
  const freeId = (created.json as { action: { id: number } }).action.id;
  const free = await call('PUT', `/admin/api/actions/${freeId}`, {
    name: 'frei',
    mode: 'hybrid',
    trigger_phrases: ['frei'],
  });
  assert.equal(free.status, 200, free.text);
  const freeBody = free.json as { action: { mode: string }; rulesSynced: boolean };
  assert.equal(freeBody.rulesSynced, false);
  assert.equal(freeBody.action.mode, 'hybrid');
  assert.equal(getAction(freeId)!.mode, 'hybrid');
});

test('llm auf mode_from_rules-Aktion: 400 invalid_action_mode_for_rules, keine Aenderung', async () => {
  installTemplate(SYNC_TEMPLATE);
  const capId = await createCapability('sync-vorlage', 'Sync Llm', {
    ...BASE_RULES,
    modes: ['deterministic'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const rowBefore = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  const rulesBefore = getInstalledPackage(capId)!.rules;
  const manifestBefore = getInstalledPackage(capId)!.manifest;
  const countBefore = (getDb().prepare('SELECT COUNT(*) AS n FROM actions').get() as { n: number }).n;

  const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'llm'));
  assert.equal(res.status, 400, res.text);
  const body = res.json as { error: string; code?: string; rulesSynced?: boolean };
  assert.equal(body.code, 'invalid_action_mode_for_rules');
  assert.equal(typeof body.error, 'string');
  assert.ok(body.error.length > 0);
  assert.equal('rulesSynced' in body, false);

  const rowAfter = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  assert.deepEqual(rowAfter, rowBefore, 'actions.mode und alle Felder unveraendert');
  assert.equal(getInstalledPackage(capId)!.rules, rulesBefore, 'packages.rules unveraendert');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore);
  assert.equal((getDb().prepare('SELECT COUNT(*) AS n FROM actions').get() as { n: number }).n, countBefore);
});

test('Rollback: Fehler beim rules-Update rollt das Action-Update vollstaendig zurueck', async () => {
  installTemplate(SYNC_TEMPLATE);
  const capId = await createCapability('sync-vorlage', 'Sync Rollback', {
    ...BASE_RULES,
    modes: ['deterministic'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const rowBefore = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  const rulesBefore = getInstalledPackage(capId)!.rules;
  const db = getDb();
  db.exec(
    "CREATE TRIGGER block_rules_update BEFORE UPDATE OF rules ON packages BEGIN SELECT RAISE(ABORT, 'rules update blocked'); END"
  );
  try {
    const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'hybrid'));
    assert.equal(res.status, 400, res.text);
    assert.match((res.json as { error: string }).error, /rules update blocked/);
    const rowAfter = db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
    assert.deepEqual(rowAfter, rowBefore, 'Action-Update wurde zurueckgerollt');
    assert.equal(getInstalledPackage(capId)!.rules, rulesBefore, 'rules unveraendert');
  } finally {
    db.exec('DROP TRIGGER IF EXISTS block_rules_update');
  }
});

test('ungueltiges oder nicht zuordenbares Snapshot-Manifest: kein Sync, Aktion wird gespeichert', async () => {
  for (const variant of ['schema', 'json', 'null', 'no-actions', 'missing-action']) {
    cleanup();
    installTemplate(SYNC_TEMPLATE);
    const capId = await createCapability('sync-vorlage', `Sync Kaputt ${variant}`, {
      ...BASE_RULES,
      modes: ['deterministic'],
    });
    const actionName = capabilityActionName(capId);
    const id = actionId(actionName);
    const original = getInstalledPackage(capId)!.manifest!;
    let manifest: string | null = '{"id":"broken"}';
    if (variant === 'json') manifest = '{';
    if (variant === 'null') manifest = null;
    if (variant === 'no-actions') {
      const parsed = JSON.parse(original) as { actions?: Array<{ name: string }> };
      delete parsed.actions;
      manifest = JSON.stringify(parsed);
    }
    if (variant === 'missing-action') {
      const parsed = JSON.parse(original) as { actions: Array<{ name: string }> };
      parsed.actions[0]!.name = '${cap}_andere';
      manifest = JSON.stringify(parsed);
    }
    getDb().prepare('UPDATE packages SET manifest = ? WHERE id = ?').run(manifest, capId);
    const rulesBefore = getInstalledPackage(capId)!.rules;

    const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'hybrid'));
    assert.equal(res.status, 200, res.text);
    const body = res.json as { action: { mode: string }; rulesSynced: boolean };
    assert.equal(body.rulesSynced, false, variant);
    assert.equal(body.action.mode, 'hybrid', variant);
    assert.equal(getInstalledPackage(capId)!.rules, rulesBefore, `${variant}: rules unveraendert`);
  }
});

test('Umbenennen einer mode_from_rules-Aktion: kein Sync, rules unveraendert', async () => {
  installTemplate(SYNC_TEMPLATE);
  const capId = await createCapability('sync-vorlage', 'Sync Rename', { ...BASE_RULES, modes: ['deterministic'] });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const rulesBefore = getInstalledPackage(capId)!.rules;

  const body = actionBody(actionName, 'hybrid');
  body.name = 'sync_umbenannt';
  const res = await call('PUT', `/admin/api/actions/${id}`, body);
  assert.equal(res.status, 200, res.text);
  const result = res.json as { action: { name: string; mode: string }; rulesSynced: boolean };
  assert.equal(result.rulesSynced, false);
  assert.equal(result.action.name, 'sync_umbenannt');
  assert.equal(getInstalledPackage(capId)!.rules, rulesBefore, 'rules unveraendert');
});

test('gespeicherte Regeln unlesbar/ungueltig oder leer: kein Sync bzw. Default-Sync', async () => {
  const cases: Array<{ variant: string; rules: string | null; expect: 'none' | 'sync' }> = [
    { variant: 'json', rules: '{', expect: 'none' },
    { variant: 'array', rules: '[]', expect: 'none' },
    { variant: 'invalid-modes', rules: '{"modes":"x"}', expect: 'none' },
    { variant: 'null', rules: null, expect: 'sync' },
  ];
  for (const { variant, rules, expect } of cases) {
    cleanup();
    installTemplate(SYNC_TEMPLATE);
    const capId = await createCapability('sync-vorlage', `Sync Regeln ${variant}`, {
      ...BASE_RULES,
      modes: ['deterministic'],
    });
    const actionName = capabilityActionName(capId);
    const id = actionId(actionName);
    const actionBefore = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id);
    getDb().prepare('UPDATE packages SET rules = ? WHERE id = ?').run(rules, capId);

    const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'hybrid'));
    if (expect === 'sync') {
      assert.equal(res.status, 200, `${variant}: ${res.text}`);
      const body = res.json as { action: { mode: string }; rulesSynced: boolean };
      assert.equal(body.rulesSynced, true, variant);
      assert.equal(body.action.mode, 'hybrid', variant);
      assert.equal(getInstalledPackage(capId)!.rules, '{"modes":["hybrid"]}', variant);
      continue;
    }
    assert.equal(getInstalledPackage(capId)!.rules, rules, `${variant}: rules unveraendert`);
    assert.equal(res.status, 200, `${variant}: ${res.text}`);
    const body = res.json as { action: { mode: string }; rulesSynced: boolean };
    assert.equal(body.rulesSynced, false, variant);
    assert.equal(body.action.mode, 'hybrid', variant);
    assert.notDeepEqual(getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id), actionBefore, variant);
  }
});

test('Modus-Wechsel: hybrid bleibt, hybrid-only zu deterministic, nicht erlaubter Modus 400', async () => {
  installTemplate(SYNC_TEMPLATE);
  const hybridCap = await createCapability('sync-vorlage', 'Sync Hybrid Bleibt', {
    ...BASE_RULES,
    modes: ['deterministic', 'hybrid'],
  });
  const hybridAction = capabilityActionName(hybridCap);
  const hybridRes = await call(
    'PUT',
    `/admin/api/actions/${actionId(hybridAction)}`,
    actionBody(hybridAction, 'hybrid')
  );
  assert.equal(hybridRes.status, 200, hybridRes.text);
  const hybridBody = hybridRes.json as { rulesSynced: boolean };
  assert.equal(hybridBody.rulesSynced, true);
  assert.deepEqual(storedRules(hybridCap).modes, ['hybrid'], 'Singleton hybrid');

  cleanup();
  installTemplate(SYNC_TEMPLATE);
  const onlyHybridCap = await createCapability('sync-vorlage', 'Sync Nur Hybrid', {
    ...BASE_RULES,
    modes: ['hybrid'],
  });
  const onlyHybridAction = capabilityActionName(onlyHybridCap);
  const detRes = await call(
    'PUT',
    `/admin/api/actions/${actionId(onlyHybridAction)}`,
    actionBody(onlyHybridAction, 'deterministic')
  );
  assert.equal(detRes.status, 200, detRes.text);
  assert.equal((detRes.json as { rulesSynced: boolean }).rulesSynced, true);
  assert.deepEqual(storedRules(onlyHybridCap).modes, ['deterministic']);

  cleanup();
  installTemplate(SYNC_TEMPLATE);
  const rejectedCap = await createCapability('sync-vorlage', 'Sync Deterministisch Verboten', {
    ...BASE_RULES,
    modes: ['hybrid'],
  });
  const rejectedAction = capabilityActionName(rejectedCap);
  const manifest = JSON.parse(getInstalledPackage(rejectedCap)!.manifest!) as { rules: Record<string, unknown> };
  manifest.rules = { ...manifest.rules, modes: ['hybrid'] };
  getDb()
    .prepare('UPDATE packages SET manifest = ? WHERE id = ?')
    .run(JSON.stringify(manifest), rejectedCap);
  const rulesBefore = getInstalledPackage(rejectedCap)!.rules;

  const rejectRes = await call(
    'PUT',
    `/admin/api/actions/${actionId(rejectedAction)}`,
    actionBody(rejectedAction, 'deterministic')
  );
  assert.equal(rejectRes.status, 400, rejectRes.text);
  const rejectBody = rejectRes.json as { code?: string; error: string };
  assert.equal(rejectBody.code, 'invalid_action_mode_for_rules');
  assert.ok(rejectBody.error.length > 0);
  assert.equal(getInstalledPackage(rejectedCap)!.rules, rulesBefore);
});

test('hybrid nicht von der Vorlage erlaubt: 400, keine Aenderung', async () => {
  installTemplate(DET_ONLY_TEMPLATE);
  const capId = await createCapability('det-only-vorlage', 'Nur Det');
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const rowBefore = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  const rulesBefore = getInstalledPackage(capId)!.rules;

  const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'hybrid'));
  assert.equal(res.status, 400, res.text);
  const body = res.json as { error: string; code?: string };
  assert.equal(body.code, 'invalid_action_mode_for_rules');
  assert.ok(body.error.length > 0);
  const rowAfter = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  assert.deepEqual(rowAfter, rowBefore);
  assert.equal(getInstalledPackage(capId)!.rules, rulesBefore);
});

const LLM_SYNC_TEMPLATE = {
  id: 'llm-sync-vorlage',
  version: '1.0.0',
  name: 'LLM Sync',
  summary: 'S',
  description: 'D',
  params: [{ key: 'triggers', label: 'Auslöser', required: true, scope: 'capability' }],
  rules: { ...BASE_RULES, modes: ['deterministic', 'hybrid', 'llm'] },
  functions: [{ name: '${cap}_run', template: 'Ausgabe' }],
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      mode_from_rules: true,
      function_ref: '${cap}_run',
      trigger_phrases: ['${triggers}'],
      system_prompt: 'Hybrid Prompt',
      llm_system_prompt: 'LLM Prompt',
      llm_tools: ['fn_${cap}_run'],
      tools: ['old_tool'],
      side_effect: 'write',
      enabled: true,
    },
  ],
  allowTools: ['fn_${cap}_run'],
};

test('Action-PUT det <-> hybrid <-> llm: Ziel-Felder auf Moduswechsel, Trigger/Input-Felder bleiben, Konflikt leer', async () => {
  installTemplate(LLM_SYNC_TEMPLATE);
  const capId = await createCapability('llm-sync-vorlage', 'LLM Sync Cap', {
    ...BASE_RULES,
    modes: ['deterministic'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const manifestBefore = getInstalledPackage(capId)!.manifest;
  const rulesBefore = storedRules(capId);
  assert.equal(getAction(id)!.mode, 'deterministic');

  // Lokale Abweichung erzeugt Konflikt; offizieller Sync muss ihn aufloesen.
  getDb().prepare("UPDATE actions SET system_prompt = 'LOKAL-KONFLIKT' WHERE id = ?").run(id);
  assert.deepEqual(conflictItems(capId), [`action:${actionName}`]);

  const toHybridBody = {
    ...actionBody(actionName, 'hybrid'),
    trigger_phrases: ['eigen eins', 'eigen zwei'],
    fuzzy_threshold: 0.5,
    system_prompt: 'EXPERT IGNORIERT',
    tools: ['fn_ignoriert'],
    confirm: true,
  };
  const toHybrid = await call('PUT', `/admin/api/actions/${id}`, toHybridBody);
  assert.equal(toHybrid.status, 200, toHybrid.text);
  assert.equal((toHybrid.json as { rulesSynced: boolean }).rulesSynced, true);
  const hyb = getAction(id)!;
  assert.equal(hyb.mode, 'hybrid');
  assert.equal(hyb.system_prompt, 'Hybrid Prompt', 'Prompt aus Zielaktion');
  assert.deepEqual(hyb.toolList, ['old_tool'], 'Tools aus Zielaktion');
  assert.deepEqual(hyb.triggers, ['eigen eins', 'eigen zwei'], 'Trigger aus input');
  assert.equal(hyb.fuzzy_threshold, 0.5, 'fuzzy aus input');
  assert.equal(hyb.confirm, 1, 'confirm aus input');
  assert.deepEqual(storedRules(capId).modes, ['hybrid']);
  const { modes: _bm, ...hybridRest } = storedRules(capId);
  const { modes: _bbm, ...beforeRest } = rulesBefore;
  assert.deepEqual(hybridRest, beforeRest, 'uebrige Regelfelder erhalten');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore, 'Snapshot bytegleich');
  assert.deepEqual(conflictItems(capId), [], 'conflictItems nach Sync leer');

  const toLlmBody = {
    ...actionBody(actionName, 'llm'),
    system_prompt: 'INPUT IGNORIERT',
    tools: ['fn_ignoriert'],
    trigger_phrases: ['llm eins'],
  };
  const toLlm = await call('PUT', `/admin/api/actions/${id}`, toLlmBody);
  assert.equal(toLlm.status, 200, toLlm.text);
  const llm = getAction(id)!;
  assert.equal(llm.mode, 'llm');
  assert.equal(llm.system_prompt, 'LLM Prompt', 'llm_system_prompt substituiert');
  assert.deepEqual(llm.toolList, [`fn_${actionName}_run`], 'llm_tools substituiert');
  assert.deepEqual(llm.triggers, ['llm eins']);
  assert.deepEqual(storedRules(capId).modes, ['llm']);
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore);
  assert.deepEqual(conflictItems(capId), []);

  const toDet = await call('PUT', `/admin/api/actions/${id}`, {
    ...actionBody(actionName, 'deterministic'),
    system_prompt: 'INPUT IGNORIERT',
    tools: ['fn_ignoriert'],
    trigger_phrases: ['det eins'],
  });
  assert.equal(toDet.status, 200, toDet.text);
  const det = getAction(id)!;
  assert.equal(det.mode, 'deterministic');
  assert.equal(det.system_prompt, 'Hybrid Prompt');
  assert.deepEqual(det.toolList, ['old_tool']);
  assert.deepEqual(det.triggers, ['det eins']);
  assert.deepEqual(storedRules(capId).modes, ['deterministic']);
  assert.deepEqual(conflictItems(capId), []);
});

test('Action-PUT gleicher Modus: Experten-Prompt/Tool-Edits bleiben lokal, Hash wird nachgezogen', async () => {
  installTemplate(LLM_SYNC_TEMPLATE);
  const capId = await createCapability('llm-sync-vorlage', 'LLM Same Mode', {
    ...BASE_RULES,
    modes: ['llm'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  assert.equal(getAction(id)!.mode, 'llm');

  const res = await call('PUT', `/admin/api/actions/${id}`, {
    ...actionBody(actionName, 'llm'),
    system_prompt: 'EXPERTEN-PROMPT',
    tools: ['fn_expert'],
  });
  assert.equal(res.status, 200, res.text);
  const row = getAction(id)!;
  assert.equal(row.mode, 'llm');
  assert.equal(row.system_prompt, 'EXPERTEN-PROMPT', 'Experten-Prompt bleibt');
  assert.deepEqual(row.toolList, ['fn_expert'], 'Experten-Tools bleiben');
  assert.deepEqual(storedRules(capId).modes, ['llm']);
  assert.deepEqual(conflictItems(capId), [], 'Hash folgt der effektiven Zeile');
});

test('Action-PUT Rollback bei package_items-Fehler: Action, rules und content_hash unveraendert', async () => {
  installTemplate(LLM_SYNC_TEMPLATE);
  const capId = await createCapability('llm-sync-vorlage', 'LLM Rollback Item', {
    ...BASE_RULES,
    modes: ['deterministic'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const rowBefore = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  const rulesBefore = storedRules(capId);
  const itemBefore = getDb()
    .prepare("SELECT * FROM package_items WHERE package_id = ? AND kind = 'action' AND name = ?")
    .get(capId, actionName) as Record<string, unknown>;
  const db = getDb();
  db.exec(
    "CREATE TRIGGER block_item_hash_update BEFORE UPDATE ON package_items BEGIN SELECT RAISE(ABORT, 'item hash blocked'); END"
  );
  try {
    const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'hybrid'));
    assert.equal(res.status, 400, res.text);
    assert.match((res.json as { error: string }).error, /item hash blocked/);
    assert.deepEqual(getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id), rowBefore);
    assert.deepEqual(storedRules(capId), rulesBefore);
    assert.deepEqual(
      getDb().prepare("SELECT * FROM package_items WHERE package_id = ? AND kind = 'action' AND name = ?").get(capId, actionName),
      itemBefore
    );
  } finally {
    db.exec('DROP TRIGGER IF EXISTS block_item_hash_update');
  }
});

test('Action-PUT llm gegen Alt-Snapshot ohne llm: 400, keine Aenderung', async () => {
  installTemplate(LLM_SYNC_TEMPLATE);
  const capId = await createCapability('llm-sync-vorlage', 'LLM Alt Snapshot', {
    ...BASE_RULES,
    modes: ['deterministic'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const manifest = JSON.parse(getInstalledPackage(capId)!.manifest!) as { rules: Record<string, unknown> };
  manifest.rules = { ...manifest.rules, modes: ['deterministic', 'hybrid'] };
  getDb().prepare('UPDATE packages SET manifest = ? WHERE id = ?').run(JSON.stringify(manifest), capId);
  const rowBefore = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
  const rulesBefore = storedRules(capId);

  const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'llm'));
  assert.equal(res.status, 400, res.text);
  const body = res.json as { code?: string; error: string };
  assert.equal(body.code, 'invalid_action_mode_for_rules');
  assert.ok(body.error.length > 0);
  assert.deepEqual(getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id), rowBefore);
  assert.deepEqual(storedRules(capId), rulesBefore);
});

test('Action-PUT Multi-Owner: kein Sync, rules unveraendert', async () => {
  installTemplate(SYNC_TEMPLATE);
  const capId = await createCapability('sync-vorlage', 'Sync Multi Owner', {
    ...BASE_RULES,
    modes: ['deterministic'],
  });
  const actionName = capabilityActionName(capId);
  const id = actionId(actionName);
  const item = getDb()
    .prepare("SELECT row_id, content_hash FROM package_items WHERE package_id = ? AND kind = 'action' AND name = ?")
    .get(capId, actionName) as { row_id: number | null; content_hash: string };
  getDb()
    .prepare("INSERT INTO packages (id, version, source, manifest_hash, kind) VALUES ('cap_multi_owner','1.0.0','capability','x','capability')")
    .run();
  getDb()
    .prepare(
      "INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES ('cap_multi_owner','action',?,?,?)"
    )
    .run(actionName, item.row_id, item.content_hash);
  const rulesBeforeRaw = getInstalledPackage(capId)!.rules;

  const res = await call('PUT', `/admin/api/actions/${id}`, actionBody(actionName, 'hybrid'));
  assert.equal(res.status, 200, res.text);
  const body = res.json as { action: { mode: string }; rulesSynced: boolean };
  assert.equal(body.rulesSynced, false);
  assert.equal(body.action.mode, 'hybrid');
  assert.equal(getInstalledPackage(capId)!.rules, rulesBeforeRaw);
});
