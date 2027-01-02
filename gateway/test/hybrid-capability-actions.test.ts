// Hybrid-Arbeitsweise: mode_from_rules-Aktionen, Trigger-Trennung,
// multiline/showWhenMode-Parameter, API-Default und kept-Sonderfall (T1-T8, T10).
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PackageAction, PackageManifest } from '../src/core/packages.js';

process.env.ADMIN_TOKEN = 'hybrid-admin-token';
process.env.API_TOKEN = 'hybrid-api-token';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'hybrid-llm-key';
process.env.LLM_MODEL = 'hybrid-model';
process.env.PACKAGES_REGISTRY_URL = 'https://registry.example/packages';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { deleteSetting } = await import('../src/db/settings.js');
const { installPackage, getInstalledPackage, listPackageItems, conflictItems } = await import('../src/db/packages.js');
const { createApp } = await import('../src/app.js');
const {
  resolveRuleActions,
  validateManifest,
  paramValues,
  validateCapabilityRules,
  MULTILINE_PARAM_MAX_LENGTH,
} = await import('../src/core/packages.js');

const DB_PATH = tmpDb('hybrid-capability-actions');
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

const TEMPLATE = {
  id: 'hybrid-vorlage',
  version: '1.0.0',
  name: 'Hybrid-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'triggers', label: 'Auslöser', required: true, scope: 'capability' },
    {
      key: 'hybrid_prompt',
      label: 'Hybrid-Prompt',
      type: 'text',
      scope: 'capability',
      multiline: true,
      showWhenMode: 'hybrid',
      default: 'Du bist {assistant_name}. Antworte kurz.',
    },
  ],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic', 'hybrid'],
  },
  functions: [{ name: '${cap}_run', template: 'Ausgabe' }],
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      mode_from_rules: true,
      function_ref: '${cap}_run',
      system_prompt: '${hybrid_prompt}',
      trigger_phrases: ['${triggers}'],
      side_effect: 'write',
      enabled: true,
      tools: [],
    },
  ],
  allowTools: ['fn_${cap}_run'],
};

// Vorlage mit allen drei Arbeitsweisen und LLM-Hilfsfeldern.
const LLM_TEMPLATE = {
  id: 'llm-vorlage',
  version: '1.0.0',
  name: 'LLM-Vorlage',
  summary: 'S',
  description: 'D',
  params: [
    { key: 'triggers', label: 'Auslöser', required: true, scope: 'capability' },
    {
      key: 'hybrid_prompt',
      label: 'Prompt',
      type: 'text',
      scope: 'capability',
      multiline: true,
      showWhenMode: 'hybrid',
      default: 'Standardprompt',
    },
    {
      key: 'llm_prompt',
      label: 'LLM-Prompt',
      type: 'text',
      scope: 'capability',
      multiline: true,
      showWhenMode: 'llm',
      default: 'LLM-Prompt Standard',
    },
  ],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic', 'hybrid', 'llm'],
  },
  functions: [{ name: '${cap}_run', template: 'Ausgabe' }],
  actions: [
    {
      name: '${cap}',
      mode: 'deterministic',
      mode_from_rules: true,
      function_ref: '${cap}_run',
      system_prompt: '${hybrid_prompt}',
      llm_system_prompt: '${llm_prompt}',
      llm_tools: ['fn_${cap}_run'],
      trigger_phrases: ['${triggers}'],
      side_effect: 'write',
      enabled: true,
      tools: [],
    },
    {
      name: '${cap}_fixed',
      mode: 'deterministic',
      function_ref: '${cap}_run',
      system_prompt: 'FIX',
      trigger_phrases: ['fest ${cap}'],
      enabled: true,
      tools: ['x_tool'],
    },
  ],
  allowTools: ['fn_${cap}_run'],
};

// Bestands-Vorlage ohne Marker (T10).
const PLAIN_TEMPLATE = {
  id: 'plain-vorlage',
  version: '1.0.0',
  name: 'Plain-Vorlage',
  summary: 'S',
  description: 'D',
  params: [{ key: 'host', label: 'Host', default: 'api.example.org' }],
  rules: {
    write: false,
    confirm: true,
    ssml: false,
    askWhenUnsure: true,
    index: false,
    internet: false,
    shell: false,
    modes: ['deterministic', 'hybrid'],
  },
  functions: [{ name: '${cap}_f', template: 'Ausgabe ${host}' }],
  actions: [
    {
      name: '${cap}_a',
      mode: 'deterministic',
      function_ref: '${cap}_f',
      trigger_phrases: ['statisch ${cap}'],
      tools: [],
    },
  ],
  allowTools: ['fn_${cap}_f'],
};

function cleanup(): void {
  const db = getDb();
  db.exec(`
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

function installTemplate(template: Record<string, unknown> = TEMPLATE, values: Record<string, string> = {}): void {
  installPackage(template as never, { source: 'registry', registryUrl: 'https://registry.example/packages/de', values });
}

function actionRow(name: string): Record<string, unknown> | undefined {
  return getDb().prepare('SELECT * FROM actions WHERE name = ?').get(name) as Record<string, unknown> | undefined;
}

function actionCount(): number {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM actions').get() as { n: number }).n;
}

function packageActionItems(packageId: string): string[] {
  return listPackageItems(packageId)
    .filter((i) => i.kind === 'action')
    .map((i) => i.name);
}

beforeEach(() => {
  cleanup();
});

// ---- T1/T2: resolveRuleActions (rein) ----

const MARKED_ACTION: PackageAction = {
  name: 'marked',
  mode: 'deterministic',
  mode_from_rules: true,
  function_ref: 'f',
  trigger_phrases: ['a, b'],
  confirm: false,
  enabled: true,
};

const PLAIN_ACTION: PackageAction = {
  name: 'plain',
  mode: 'llm',
  trigger_phrases: ['x'],
  confirm: true,
  enabled: true,
};

const BASE_MANIFEST: PackageManifest = {
  id: 'm',
  version: '1.0.0',
  name: 'M',
  summary: 'S',
  description: 'D',
  actions: [MARKED_ACTION, PLAIN_ACTION],
};

test('T1 resolveRuleActions: modes-Tabelle x Marker an/aus, ohne Marker unveraendert', () => {
  const cases: { modes: ('deterministic' | 'hybrid' | 'llm')[]; confirm: boolean; expected: 'deterministic' | 'hybrid' | 'llm' }[] = [
    { modes: ['deterministic'], confirm: false, expected: 'deterministic' },
    { modes: ['deterministic', 'hybrid'], confirm: true, expected: 'hybrid' },
    { modes: ['hybrid'], confirm: false, expected: 'hybrid' },
    { modes: ['llm'], confirm: true, expected: 'llm' },
    { modes: ['hybrid', 'llm'], confirm: false, expected: 'llm' },
  ];
  for (const c of cases) {
    const resolved = resolveRuleActions(BASE_MANIFEST, { modes: c.modes, confirm: c.confirm });
    const marked = resolved.actions!.find((a) => a.name === 'marked')!;
    assert.equal(marked.mode, c.expected, JSON.stringify(c.modes));
    assert.equal(marked.confirm, c.confirm);
    assert.equal(marked.function_ref, 'f');
    assert.deepEqual(marked.trigger_phrases, ['a', 'b']);
    if (c.expected === 'llm') {
      assert.deepEqual(marked.tools, ['fn_f'], 'llm: Fallback-Tool nicht leer');
    } else {
      assert.equal(marked.tools, undefined, 'det/hybrid: tools unveraendert aus Aktion');
      assert.equal(marked.system_prompt, undefined, 'det/hybrid: Prompt unveraendert aus Aktion');
    }
    // Aktion ohne Marker bleibt unveraendert.
    assert.deepEqual(resolved.actions!.find((a) => a.name === 'plain'), PLAIN_ACTION);
    // Eingabe bleibt unveraendert (rein).
    assert.equal(MARKED_ACTION.mode, 'deterministic');
    assert.deepEqual(MARKED_ACTION.trigger_phrases, ['a, b']);
  }
  // Marker ausdruecklich aus: bleibt unveraendert, auch mit hybrid.
  const off: PackageManifest = {
    ...BASE_MANIFEST,
    actions: [{ ...MARKED_ACTION, mode_from_rules: false, mode: 'llm' }],
  };
  const resolvedOff = resolveRuleActions(off, { modes: ['hybrid'], confirm: true });
  assert.deepEqual(resolvedOff.actions, off.actions);
});

test('T2 resolveRuleActions: Trigger an Komma/Zeilenumbruch trennen, nur Leeres ergibt Fehler', () => {
  const manifest: PackageManifest = {
    ...BASE_MANIFEST,
    actions: [
      {
        ...MARKED_ACTION,
        trigger_phrases: ['uptime, laufzeit', 'wie lange\nlaeuft der server', ' , ,', ' cpu '],
      },
    ],
  };
  const resolved = resolveRuleActions(manifest, { modes: ['deterministic'], confirm: false });
  assert.deepEqual(resolved.actions![0]!.trigger_phrases, [
    'uptime',
    'laufzeit',
    'wie lange',
    'laeuft der server',
    'cpu',
  ]);
  for (const phrases of [[' , \n , '], [''], [' , '], []]) {
    const bad: PackageManifest = {
      ...BASE_MANIFEST,
      actions: [{ ...MARKED_ACTION, trigger_phrases: phrases }],
    };
    assert.throws(() => resolveRuleActions(bad, { modes: ['deterministic'], confirm: false }), /trigger_phrases/);
  }
});

// ---- T3: Validierung Marker und Param-Felder ----

function manifestWithAction(action: Record<string, unknown>) {
  return {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    actions: [action],
  };
}

function manifestWithParam(param: Record<string, unknown>) {
  return {
    id: 'm',
    version: '1.0.0',
    name: 'M',
    summary: 'S',
    description: 'D',
    params: [param],
  };
}

test('T3 Validierung: mode_from_rules ohne function_ref bzw. mit llm abgelehnt; Param-Felder', () => {
  // Marker gueltig mit function_ref und deterministic/hybrid.
  assert.equal(
    validateManifest(manifestWithAction({ name: 'a', mode: 'deterministic', mode_from_rules: true, function_ref: 'f' })).ok,
    true
  );
  assert.equal(
    validateManifest(manifestWithAction({ name: 'a', mode: 'hybrid', mode_from_rules: true, function_ref: 'f' })).ok,
    true
  );
  // Marker ohne function_ref -> Fehler.
  const noRef = validateManifest(manifestWithAction({ name: 'a', mode: 'deterministic', mode_from_rules: true }));
  assert.equal(noRef.ok, false);
  if (!noRef.ok) assert.ok(noRef.errors.some((e) => /mode_from_rules braucht function_ref/.test(e)));
  // Marker mit Startwert mode llm ist gueltig (Stored-Manifest-Validierung).
  const withLlm = validateManifest(
    manifestWithAction({ name: 'a', mode: 'llm', mode_from_rules: true, function_ref: 'f' })
  );
  assert.equal(withLlm.ok, true);
  // Marker kein Boolean -> Fehler.
  assert.equal(
    validateManifest(manifestWithAction({ name: 'a', mode: 'deterministic', mode_from_rules: 'ja', function_ref: 'f' })).ok,
    false
  );

  // multiline nur fuer type text, nicht secret, Default-Laenge begrenzt.
  assert.equal(
    validateManifest(
      manifestWithParam({ key: 'p', label: 'P', type: 'text', scope: 'capability', multiline: true, showWhenMode: 'hybrid' })
    ).ok,
    true
  );
  assert.equal(validateManifest(manifestWithParam({ key: 'p', label: 'P', multiline: true })).ok, true);
  assert.equal(validateManifest(manifestWithParam({ key: 'p', label: 'P', type: 'password', multiline: true })).ok, false);
  assert.equal(validateManifest(manifestWithParam({ key: 'p', label: 'P', type: 'command', multiline: true })).ok, false);
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', multiline: true, secret: true })).ok,
    false
  );
  assert.equal(validateManifest(manifestWithParam({ key: 'p', label: 'P', multiline: 'ja' })).ok, false);
  assert.equal(
    validateManifest(
      manifestWithParam({ key: 'p', label: 'P', multiline: true, default: 'x'.repeat(MULTILINE_PARAM_MAX_LENGTH + 1) })
    ).ok,
    false
  );
  // showWhenMode nur hybrid/llm und nur scope capability, nicht secret.
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', showWhenMode: 'hybrid' })).ok,
    true
  );
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', showWhenMode: 'llm' })).ok,
    true
  );
  assert.equal(validateManifest(manifestWithParam({ key: 'p', label: 'P', showWhenMode: 'llm' })).ok, false);
  assert.equal(validateManifest(manifestWithParam({ key: 'p', label: 'P', showWhenMode: 'hybrid' })).ok, false);
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', secret: true, showWhenMode: 'hybrid' })).ok,
    false
  );
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', type: 'password', showWhenMode: 'llm' })).ok,
    false
  );
  assert.equal(
    validateManifest(manifestWithParam({ key: 'p', label: 'P', scope: 'capability', showWhenMode: 'frei' })).ok,
    false
  );
});

// ---- T8: hybrid_prompt (paramValues rein) ----

const PROMPT_MANIFEST = {
  id: 'm',
  version: '1.0.0',
  name: 'M',
  summary: 'S',
  description: 'D',
  params: [
    {
      key: 'hybrid_prompt',
      label: 'Hybrid-Prompt',
      type: 'text' as const,
      scope: 'capability' as const,
      multiline: true,
      default: 'Standard\nZeile zwei',
    },
  ],
};

test('T8 paramValues: Default, eigener mehrzeiliger Text, leer -> Default, >2000 Fehler', () => {
  assert.equal(paramValues(PROMPT_MANIFEST).hybrid_prompt, 'Standard\nZeile zwei');
  const own = 'Eigener Text\nmit Umbruch\nund noch einer Zeile';
  assert.equal(paramValues(PROMPT_MANIFEST, { hybrid_prompt: own }).hybrid_prompt, own);
  assert.equal(paramValues(PROMPT_MANIFEST, { hybrid_prompt: '   ' }).hybrid_prompt, 'Standard\nZeile zwei');
  assert.equal(paramValues(PROMPT_MANIFEST, { hybrid_prompt: '' }).hybrid_prompt, 'Standard\nZeile zwei');
  const max = 'x'.repeat(MULTILINE_PARAM_MAX_LENGTH);
  assert.equal(paramValues(PROMPT_MANIFEST, { hybrid_prompt: max }).hybrid_prompt, max);
  assert.throws(() => paramValues(PROMPT_MANIFEST, { hybrid_prompt: 'x'.repeat(MULTILINE_PARAM_MAX_LENGTH + 1) }), /2000/);
});

// ---- API-Default (E1) ----

test('API-Default: fehlendes rules.modes ergibt deterministic, nur wenn Vorlage deterministic erlaubt', () => {
  const res = validateCapabilityRules({ modes: ['deterministic', 'hybrid'] }, undefined);
  assert.equal(res.ok, true);
  if (res.ok) assert.deepEqual(res.rules.modes, ['deterministic']);
  const req = validateCapabilityRules({ modes: ['deterministic', 'hybrid'] }, { confirm: false });
  assert.equal(req.ok, true);
  if (req.ok) assert.deepEqual(req.rules.modes, ['deterministic']);
  const noDet = validateCapabilityRules({ modes: ['hybrid', 'llm'] }, undefined);
  assert.equal(noDet.ok, true);
  if (noDet.ok) assert.deepEqual(noDet.rules.modes, ['hybrid'], 'Singleton: erster erlaubter Modus');
});

// ---- T4: Anlegen det/hybrid, API ohne rules -> det ----

test('T4 Anlegen det/hybrid: genau eine Aktion mit erwarteten Feldern; API ohne rules ergibt det', async () => {
  installTemplate();
  const det = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Uptime',
    params: { triggers: 'uptime, laufzeit' },
  });
  assert.equal(det.status, 200, det.text);
  const detRow = actionRow('uptime');
  assert.ok(detRow, 'Aktion uptime angelegt');
  assert.equal(detRow!.mode, 'deterministic');
  assert.equal(detRow!.confirm, 1);
  assert.deepEqual(JSON.parse(String(detRow!.trigger_phrases)), ['uptime', 'laufzeit']);
  assert.equal(detRow!.function_ref, 'uptime_run');
  assert.equal(detRow!.system_prompt, 'Du bist {assistant_name}. Antworte kurz.');
  assert.equal(detRow!.side_effect, 'write');
  assert.equal(detRow!.enabled, 1);
  assert.deepEqual(packageActionItems('cap_uptime'), ['uptime']);
  const detRules = JSON.parse(getInstalledPackage('cap_uptime')!.rules ?? '{}') as Record<string, unknown>;
  assert.deepEqual(detRules.modes, ['deterministic'], 'API ohne rules -> deterministic');

  const hyb = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Hybrid Test',
    params: { triggers: 'cpu\nprozessor' },
    rules: { modes: ['deterministic', 'hybrid'], confirm: false },
  });
  assert.equal(hyb.status, 200, hyb.text);
  const hybRow = actionRow('hybrid_test');
  assert.ok(hybRow);
  assert.equal(hybRow!.mode, 'hybrid');
  assert.equal(hybRow!.confirm, 0);
  assert.deepEqual(JSON.parse(String(hybRow!.trigger_phrases)), ['cpu', 'prozessor']);
  assert.deepEqual(packageActionItems('cap_hybrid_test'), ['hybrid_test']);
  assert.equal(actionCount(), 2, 'je Faehigkeit genau eine Aktion');
});

// ---- T5: PATCH det<->hybrid ----

test('T5 PATCH det<->hybrid: unveraenderte Zeile aktualisiert, Trigger vollstaendig', async () => {
  installTemplate();
  const triggers = 'uptime, laufzeit, wie lange laeuft der server';
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Patch Test',
    params: { triggers },
  });
  assert.equal(created.status, 200, created.text);
  assert.equal(actionRow('patch_test')!.mode, 'deterministic');

  const toHybrid = await call('PATCH', '/admin/api/capabilities/cap_patch_test', {
    rules: { modes: ['hybrid'], confirm: false },
  });
  assert.equal(toHybrid.status, 200, toHybrid.text);
  const report1 = (toHybrid.json as { report: { updated: string[] } }).report;
  assert.ok(report1.updated.includes('action:patch_test'));
  const row1 = actionRow('patch_test')!;
  assert.equal(row1.mode, 'hybrid');
  assert.equal(row1.confirm, 0);
  assert.deepEqual(JSON.parse(String(row1.trigger_phrases)), ['uptime', 'laufzeit', 'wie lange laeuft der server']);
  assert.equal(actionCount(), 1, 'keine zweite Aktion angelegt');
  assert.deepEqual(packageActionItems('cap_patch_test'), ['patch_test']);

  const toDet = await call('PATCH', '/admin/api/capabilities/cap_patch_test', {
    rules: { modes: ['deterministic'], confirm: true },
  });
  assert.equal(toDet.status, 200, toDet.text);
  const report2 = (toDet.json as { report: { updated: string[] } }).report;
  assert.ok(report2.updated.includes('action:patch_test'));
  const row2 = actionRow('patch_test')!;
  assert.equal(row2.mode, 'deterministic');
  assert.equal(row2.confirm, 1);
  assert.deepEqual(JSON.parse(String(row2.trigger_phrases)), ['uptime', 'laufzeit', 'wie lange laeuft der server']);
  assert.equal(actionCount(), 1);
});

// ---- T6: PATCH mit lokal geaenderten Triggern (kept-Sonderfall) ----

test('T6 PATCH lokal geaenderte Aktion: Moduswechsel zieht mode/prompt/tools nach, gleicher Modus laesst Zeile und Konflikt', async () => {
  installTemplate();
  // Faehigkeit A: lokal Trigger geaendert, Zeilenmodus hybrid != Ziel deterministic.
  const a = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Lokal A',
    params: { triggers: 'uptime, laufzeit' },
  });
  assert.equal(a.status, 200, a.text);
  const db = getDb();
  db.prepare(
    "UPDATE actions SET trigger_phrases = ?, mode = 'hybrid', confirm = 1, system_prompt = 'LOKAL', tools = '[\"lokal_tool\"]' WHERE name = 'lokal_a'"
  ).run(JSON.stringify(['mein trigger']));
  assert.deepEqual(conflictItems('cap_lokal_a'), ['action:lokal_a'], 'lokale Abweichung sichtbar');

  // Karten-PATCH (gleiche Regeln): Moduswechsel hybrid -> deterministic aktualisiert
  // mode/system_prompt/tools, Trigger bleibt lokal, kein Hash-Rebase.
  const same = await call('PATCH', '/admin/api/capabilities/cap_lokal_a', {
    rules: { modes: ['deterministic'], confirm: true },
  });
  assert.equal(same.status, 200, same.text);
  assert.ok((same.json as { report: { kept: string[] } }).report.kept.includes('action:lokal_a'));
  const keptRow = actionRow('lokal_a')!;
  assert.equal(keptRow.mode, 'deterministic', 'Zielmodus zieht nach');
  assert.equal(keptRow.confirm, 1, 'confirm unveraendert');
  assert.equal(keptRow.system_prompt, 'Du bist {assistant_name}. Antworte kurz.');
  assert.equal(keptRow.tools, '[]');
  assert.deepEqual(JSON.parse(String(keptRow.trigger_phrases)), ['mein trigger']);
  assert.deepEqual(conflictItems('cap_lokal_a'), ['action:lokal_a'], 'kein Hash-Rebase auf DB-Ist');

  // Faehigkeit B: Zeilenmodus == Zielmodus; nur confirm aendert sich.
  const b = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Lokal B',
    params: { triggers: 'cpu, prozessor' },
  });
  assert.equal(b.status, 200, b.text);
  db.prepare(
    "UPDATE actions SET trigger_phrases = ?, mode = 'deterministic', system_prompt = 'LOKAL B', tools = '[\"lokal_tool\"]' WHERE name = 'lokal_b'"
  ).run(JSON.stringify(['nur meiner']));
  const confirmOnly = await call('PATCH', '/admin/api/capabilities/cap_lokal_b', {
    rules: { modes: ['deterministic'], confirm: false },
  });
  assert.equal(confirmOnly.status, 200, confirmOnly.text);
  assert.ok((confirmOnly.json as { report: { kept: string[] } }).report.kept.includes('action:lokal_b'));
  const rowB = actionRow('lokal_b')!;
  assert.equal(rowB.mode, 'deterministic', 'kein Moduswechsel -> mode bleibt');
  assert.equal(rowB.system_prompt, 'LOKAL B', 'kein Moduswechsel -> lokaler Prompt bleibt');
  assert.equal(rowB.tools, '["lokal_tool"]', 'kein Moduswechsel -> lokale Tools bleiben');
  assert.equal(rowB.confirm, 0, 'confirm folgt den Regeln');
  assert.deepEqual(JSON.parse(String(rowB.trigger_phrases)), ['nur meiner'], 'lokale Trigger bleiben');
  assert.deepEqual(conflictItems('cap_lokal_b'), ['action:lokal_b'], 'kein Hash-Rebase auf DB-Ist');
});

test('kept: Moduswechsel det -> llm -> det aktualisiert mode/prompt/tools, Trigger bleibt lokal', async () => {
  installTemplate(LLM_TEMPLATE);
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: LLM_TEMPLATE.id,
    title: 'Llm Lokal',
    params: { triggers: 'wetter, regen', llm_prompt: 'Eigener LLM-Prompt' },
  });
  assert.equal(created.status, 200, created.text);
  const db = getDb();
  db.prepare(
    "UPDATE actions SET trigger_phrases = ?, system_prompt = 'LOKAL' WHERE name = 'llm_lokal'"
  ).run(JSON.stringify(['nur lokal']));
  assert.equal(actionRow('llm_lokal')!.mode, 'deterministic');

  const toLlm = await call('PATCH', '/admin/api/capabilities/cap_llm_lokal', {
    rules: { modes: ['llm'], confirm: true },
  });
  assert.equal(toLlm.status, 200, toLlm.text);
  assert.ok((toLlm.json as { report: { kept: string[] } }).report.kept.includes('action:llm_lokal'));
  const rowLlm = actionRow('llm_lokal')!;
  assert.equal(rowLlm.mode, 'llm');
  assert.equal(rowLlm.system_prompt, 'Eigener LLM-Prompt');
  assert.deepEqual(JSON.parse(String(rowLlm.tools)), ['fn_llm_lokal_run']);
  assert.deepEqual(JSON.parse(String(rowLlm.trigger_phrases)), ['nur lokal'], 'lokale Trigger bleiben');
  assert.deepEqual(conflictItems('cap_llm_lokal'), ['action:llm_lokal'], 'kein Hash-Rebase');

  const toDet = await call('PATCH', '/admin/api/capabilities/cap_llm_lokal', {
    rules: { modes: ['deterministic'], confirm: true },
  });
  assert.equal(toDet.status, 200, toDet.text);
  const rowDet = actionRow('llm_lokal')!;
  assert.equal(rowDet.mode, 'deterministic');
  assert.equal(rowDet.system_prompt, 'Standardprompt');
  assert.equal(rowDet.tools, '[]');
  assert.deepEqual(JSON.parse(String(rowDet.trigger_phrases)), ['nur lokal'], 'lokale Trigger bleiben');
});

// ---- T7: Vorschau ----

test('T7 Vorschau: Modus und Trigger korrekt, Trigger-Kollision gemeldet', async () => {
  installTemplate();
  const previewHybrid = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Speicher',
    params: { triggers: 'speicherplatz, festplatte' },
    rules: { modes: ['hybrid'], confirm: false },
  });
  assert.equal(previewHybrid.status, 200, previewHybrid.text);
  const pj = previewHybrid.json as {
    ok: boolean;
    actions: { name: string; mode: string; trigger_phrases: string[] }[];
  };
  assert.equal(pj.ok, true);
  assert.deepEqual(pj.actions, [
    {
      name: 'speicher',
      mode: 'hybrid',
      trigger_phrases: ['speicherplatz', 'festplatte'],
      system_prompt: 'Du bist {assistant_name}. Antworte kurz.',
    },
  ]);

  const previewDet = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Speicher',
    params: { triggers: 'speicherplatz, festplatte' },
  });
  assert.equal(previewDet.status, 200, previewDet.text);
  const pd = previewDet.json as { ok: boolean; actions: { name: string; mode: string; trigger_phrases: string[] }[] };
  assert.equal(pd.ok, true);
  assert.deepEqual(pd.actions, [
    {
      name: 'speicher',
      mode: 'deterministic',
      trigger_phrases: ['speicherplatz', 'festplatte'],
      system_prompt: 'Du bist {assistant_name}. Antworte kurz.',
    },
  ]);

  // Leere Trigger -> Vorschau meldet Fehler.
  const emptyTriggers = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Leer',
    params: { triggers: ' , \n ' },
  });
  assert.equal(emptyTriggers.status, 200, emptyTriggers.text);
  const pe = emptyTriggers.json as { ok: boolean; errors: string[] };
  assert.equal(pe.ok, false);
  assert.ok(pe.errors.some((e) => /erforderlich|trigger_phrases/.test(e)));

  // Trigger-Kollision gegen bestehende Aktion (getrennte Trigger muessen exakt matchen).
  getDb()
    .prepare("INSERT INTO actions (name, mode, trigger_phrases, enabled) VALUES ('fremd', 'llm', ?, 1)")
    .run(JSON.stringify(['festplatte']));
  const collision = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Speicher',
    params: { triggers: 'speicherplatz, festplatte' },
  });
  assert.equal(collision.status, 200, collision.text);
  const cj = collision.json as { ok: boolean; collisions: string[] };
  assert.equal(cj.ok, false);
  assert.ok(
    cj.collisions.some((c) => c.includes('Ausloeser "festplatte"') && c.includes('kollidiert')),
    JSON.stringify(cj.collisions)
  );
});

// ---- T8: hybrid_prompt ueber die API ----

test('T8 hybrid_prompt: Default, eigener mehrzeiliger Text bleibt erhalten', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Prompt Test',
    params: { triggers: 'uptime', hybrid_prompt: 'Zeile eins\nZeile zwei' },
  });
  assert.equal(created.status, 200, created.text);
  const params = JSON.parse(getInstalledPackage('cap_prompt_test')!.params) as Record<string, string>;
  assert.equal(params.hybrid_prompt, 'Zeile eins\nZeile zwei');
  assert.equal(actionRow('prompt_test')!.system_prompt, 'Zeile eins\nZeile zwei');

  const defaulted = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Prompt Default',
    params: { triggers: 'cpu', hybrid_prompt: '   ' },
  });
  assert.equal(defaulted.status, 200, defaulted.text);
  const defParams = JSON.parse(getInstalledPackage('cap_prompt_default')!.params) as Record<string, string>;
  assert.equal(defParams.hybrid_prompt, 'Du bist {assistant_name}. Antworte kurz.');
  assert.equal(actionRow('prompt_default')!.system_prompt, 'Du bist {assistant_name}. Antworte kurz.');

  const tooLong = await call('POST', '/admin/api/capabilities/preview', {
    templateId: TEMPLATE.id,
    title: 'Prompt Lang',
    params: { triggers: 'cpu', hybrid_prompt: 'x'.repeat(MULTILINE_PARAM_MAX_LENGTH + 1) },
  });
  assert.equal(tooLong.status, 200, tooLong.text);
  const tl = tooLong.json as { ok: boolean; errors: string[] };
  assert.equal(tl.ok, false);
  assert.ok(tl.errors.some((e) => /2000/.test(e)));
});

// ---- Neue Arbeitsweise: Create/PATCH det -> hybrid -> llm -> det ----

test('Create/PATCH det->hybrid->llm->det: Singleton-Regeln, Snapshot bytegleich, Nicht-Marker unveraendert', async () => {
  installTemplate(LLM_TEMPLATE);
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: LLM_TEMPLATE.id,
    title: 'Llm Zyklus',
    params: { triggers: 'zyklus, durchlauf', llm_prompt: 'LLM Zyklus Prompt' },
  });
  assert.equal(created.status, 200, created.text);
  const capId = 'cap_llm_zyklus';
  const manifestBefore = getInstalledPackage(capId)!.manifest;
  assert.deepEqual(storedModes(capId), ['deterministic']);
  assert.equal(actionRow('llm_zyklus')!.mode, 'deterministic');
  assert.equal(actionRow('llm_zyklus')!.system_prompt, 'Standardprompt');
  assert.equal(actionRow('llm_zyklus_fixed')!.mode, 'deterministic');
  assert.equal(actionRow('llm_zyklus_fixed')!.system_prompt, 'FIX');
  assert.equal(actionRow('llm_zyklus_fixed')!.tools, '["x_tool"]');

  const toHybrid = await call('PATCH', `/admin/api/capabilities/${capId}`, {
    rules: { modes: ['hybrid'], confirm: true },
  });
  assert.equal(toHybrid.status, 200, toHybrid.text);
  assert.deepEqual(storedModes(capId), ['hybrid'], 'hybrid ist Singleton');
  assert.equal(actionRow('llm_zyklus')!.mode, 'hybrid');
  assert.equal(actionRow('llm_zyklus')!.system_prompt, 'Standardprompt');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore, 'Snapshot bytegleich');

  const toLlm = await call('PATCH', `/admin/api/capabilities/${capId}`, {
    rules: { modes: ['llm'], confirm: true },
  });
  assert.equal(toLlm.status, 200, toLlm.text);
  assert.deepEqual(storedModes(capId), ['llm'], 'llm ist Singleton');
  const llmRow = actionRow('llm_zyklus')!;
  assert.equal(llmRow.mode, 'llm');
  assert.equal(llmRow.system_prompt, 'LLM Zyklus Prompt');
  assert.deepEqual(JSON.parse(String(llmRow.tools)), ['fn_llm_zyklus_run']);
  // Nicht-Marker-Aktion bleibt in allen Feldern unveraendert.
  assert.equal(actionRow('llm_zyklus_fixed')!.mode, 'deterministic');
  assert.equal(actionRow('llm_zyklus_fixed')!.system_prompt, 'FIX');
  assert.equal(actionRow('llm_zyklus_fixed')!.tools, '["x_tool"]');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore, 'Snapshot bytegleich');

  const toDet = await call('PATCH', `/admin/api/capabilities/${capId}`, {
    rules: { modes: ['deterministic'], confirm: true },
  });
  assert.equal(toDet.status, 200, toDet.text);
  assert.deepEqual(storedModes(capId), ['deterministic']);
  const detRow = actionRow('llm_zyklus')!;
  assert.equal(detRow.mode, 'deterministic');
  assert.equal(detRow.system_prompt, 'Standardprompt');
  assert.equal(detRow.tools, '[]');
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore, 'Snapshot bytegleich');
});

function storedModes(capId: string): string[] {
  const raw = getInstalledPackage(capId)!.rules;
  assert.ok(raw, `Regeln zu ${capId} fehlen`);
  return (JSON.parse(raw!) as { modes: string[] }).modes;
}

test('PATCH confirm-only (Persistenz): Regeln mit bestehendem LLM-Modus behalten Modus', async () => {
  installTemplate(LLM_TEMPLATE);
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: LLM_TEMPLATE.id,
    title: 'Llm Confirm',
    params: { triggers: 'bestaetigen' },
    rules: { modes: ['llm'], confirm: true },
  });
  assert.equal(created.status, 200, created.text);
  const capId = 'cap_llm_confirm';
  const pkg = getInstalledPackage(capId)!;
  const snapshot = JSON.parse(pkg.manifest!) as Record<string, unknown>;
  const stored = JSON.parse(pkg.rules!) as Record<string, unknown>;
  assert.deepEqual(stored.modes, ['llm']);
  const { substituteTemplateCap } = await import('../src/core/packages.js');
  const withCap = {
    ...(substituteTemplateCap(snapshot, 'llm_confirm') as Record<string, unknown>),
    id: capId,
    name: 'Llm Confirm',
  };
  installPackage(withCap as never, {
    source: 'capability',
    values: { triggers: 'bestaetigen', hybrid_prompt: 'Standardprompt', llm_prompt: 'LLM-Prompt Standard' },
    configOnly: true,
    capability: {
      templateId: LLM_TEMPLATE.id,
      title: 'Llm Confirm',
      rules: { ...stored, modes: ['llm'], confirm: false } as never,
      snapshot: snapshot as never,
    },
  });
  const row = actionRow('llm_confirm')!;
  assert.equal(row.mode, 'llm');
  assert.equal(row.confirm, 0);
  assert.equal(row.system_prompt, 'LLM-Prompt Standard');
  assert.deepEqual(JSON.parse(String(row.tools)), ['fn_llm_confirm_run']);
});

test('Create mit von der Vorlage nicht erlaubtem Modus: 400, keine Nebenwirkung', async () => {
  installTemplate();
  const res = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Verbotener Modus',
    params: { triggers: 'verboten' },
    rules: { modes: ['llm'] },
  });
  assert.equal(res.status, 400, res.text);
  assert.equal(actionCount(), 0, 'keine Aktion angelegt');
  assert.equal(getInstalledPackage('cap_verbotener_modus'), undefined, 'keine Faehigkeit angelegt');
});

test('Alt-Snapshot ohne llm: PATCH auf llm -> 400, keine Aenderung', async () => {
  installTemplate();
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: TEMPLATE.id,
    title: 'Alt Snapshot',
    params: { triggers: 'alt' },
  });
  assert.equal(created.status, 200, created.text);
  const capId = 'cap_alt_snapshot';
  const rowBefore = getDb().prepare("SELECT * FROM actions WHERE name = 'alt_snapshot'").get();
  const rulesBefore = getInstalledPackage(capId)!.rules;
  const manifestBefore = getInstalledPackage(capId)!.manifest;

  const res = await call('PATCH', `/admin/api/capabilities/${capId}`, {
    rules: { modes: ['llm'] },
  });
  assert.equal(res.status, 400, res.text);
  assert.deepEqual(getDb().prepare("SELECT * FROM actions WHERE name = 'alt_snapshot'").get(), rowBefore);
  assert.equal(getInstalledPackage(capId)!.rules, rulesBefore);
  assert.equal(getInstalledPackage(capId)!.manifest, manifestBefore);
});

// ---- T10: Bestands-Snapshot ohne Marker ----

test('T10 Bestands-Snapshot ohne Marker: PATCH erzeugt keine Aktion und laesst den Modus', async () => {
  installTemplate(PLAIN_TEMPLATE, { host: 'api.example.org' });
  const created = await call('POST', '/admin/api/capabilities', {
    templateId: PLAIN_TEMPLATE.id,
    title: 'Plain Test',
  });
  assert.equal(created.status, 200, created.text);
  assert.equal(actionRow('plain_test_a')!.mode, 'deterministic');
  const before = actionCount();

  const patch = await call('PATCH', '/admin/api/capabilities/cap_plain_test', {
    rules: { modes: ['hybrid'] },
  });
  assert.equal(patch.status, 200, patch.text);
  const stored = JSON.parse(getInstalledPackage('cap_plain_test')!.rules ?? '{}') as Record<string, unknown>;
  assert.deepEqual(stored.modes, ['hybrid']);
  assert.equal(actionRow('plain_test_a')!.mode, 'deterministic', 'ohne Marker kein Modus-Wechsel');
  assert.equal(actionCount(), before, 'keine neue Aktion');
  assert.deepEqual(packageActionItems('cap_plain_test'), ['plain_test_a']);
  assert.equal(actionRow('plain_test'), undefined);
});
