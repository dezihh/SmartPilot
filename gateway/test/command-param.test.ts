import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMAND_PARAM_MAX_LENGTH,
  paramValues,
  substituteManifest,
  validateCommandValue,
  validateManifest,
  type PackageManifest,
} from '../src/core/packages.js';
import { extractLiterals } from '../src/core/extract.js';
import { decodeShellCommand, encodeShellCommand } from '../src/core/shell.js';
import { renderFunction } from '../src/core/template.js';
import { initDb, closeDb, getDb } from '../src/db/schema.js';
import { createFunction } from '../src/db/functions.js';
import type { McpContext } from '../src/mcp/registry.js';
import { tmpDb } from './_tmpdb.js';

const DB_PATH = tmpDb('command-param');
const mcp: McpContext = { servers: [] };

before(() => {
  closeDb();
  initDb(DB_PATH);
});

after(() => {
  getDb().exec("DELETE FROM tpl_functions WHERE name LIKE 'cmd_test%'");
  closeDb();
});

const BASE: PackageManifest = {
  id: 'cmd-pkg',
  version: '1.0.0',
  name: 'Cmd',
  summary: 's',
  description: 'd',
};

function manifestWith(overrides: Partial<PackageManifest> = {}): PackageManifest {
  return {
    ...BASE,
    params: [{ key: 'cmd', label: 'Befehl', type: 'command' }],
    functions: [{ name: 'run_cmd', template: "{{ shell('${cmd}') }}" }],
    ...overrides,
  };
}

test('command-Parameter: gueltige Verwendung als einziges shell-Argument', () => {
  assert.equal(validateManifest(manifestWith()).ok, true);
  const quoted = manifestWith({
    functions: [{ name: 'run_cmd', template: '{{ shell("${cmd}") }}' }],
  });
  assert.equal(validateManifest(quoted).ok, true);
});

test('command-Parameter: default und secret werden abgelehnt', () => {
  const withDefault = manifestWith({
    params: [{ key: 'cmd', label: 'Befehl', type: 'command', default: 'echo x' }],
  });
  const r1 = validateManifest(withDefault);
  assert.equal(r1.ok, false);
  assert.match(r1.ok ? '' : r1.errors.join('; '), /kein default/);

  const withSecret = manifestWith({
    params: [{ key: 'cmd', label: 'Befehl', type: 'command', secret: true }],
  });
  const r2 = validateManifest(withSecret);
  assert.equal(r2.ok, false);
  assert.match(r2.ok ? '' : r2.errors.join('; '), /nicht secret/);
});

test('command-Parameter: andere Verwendung im Manifest wird abgelehnt', () => {
  const cases: { name: string; m: PackageManifest }[] = [
    {
      name: 'URL',
      m: manifestWith({ servers: [{ name: 'S', transport: 'http', url: 'http://${cmd}/mcp' }] }),
    },
    {
      name: 'Header',
      m: manifestWith({ servers: [{ name: 'S', transport: 'http', url: 'http://x/mcp', headers: { 'X-C': '${cmd}' } }] }),
    },
    {
      name: 'inventory_prompt',
      m: manifestWith({
        functions: [{ name: 'run_cmd', template: "{{ shell('${cmd}') }}", inventory_prompt: 'Befehl ${cmd}' }],
      }),
    },
    {
      name: 'MCP-Args',
      m: manifestWith({
        functions: [{ name: 'run_cmd', template: "{{ shell('${cmd}') }}{{ mcp.call('x', {'q': '${cmd}'}) }}" }],
      }),
    },
    {
      name: 'Aktion statt Funktion',
      m: manifestWith({
        functions: [],
        actions: [{ name: 'a', mode: 'deterministic', template: "{{ shell('${cmd}') }}" }],
      }),
    },
    {
      name: 'nicht einziges Argument',
      m: manifestWith({
        functions: [{ name: 'run_cmd', template: "{{ shell('echo ${cmd}') }}" }],
      }),
    },
    {
      name: 'Konkatenation',
      m: manifestWith({
        functions: [{ name: 'run_cmd', template: "{{ shell('${cmd}' ~ args.x) }}" }],
      }),
    },
    {
      name: 'mehrfach',
      m: manifestWith({
        functions: [{ name: 'run_cmd', template: "{{ shell('${cmd}') }}{{ shell('${cmd}') }}" }],
      }),
    },
    {
      name: 'unbenutzt',
      m: manifestWith({ functions: [{ name: 'run_cmd', template: 'text' }] }),
    },
  ];
  for (const c of cases) {
    assert.equal(validateManifest(c.m).ok, false, `${c.name}: muss abgelehnt werden`);
  }
});

test('command-Wert: leer, mehrzeilig und zu lang werden abgelehnt', () => {
  assert.match(validateCommandValue('') ?? '', /leer/);
  assert.match(validateCommandValue('   ') ?? '', /leer/);
  assert.match(validateCommandValue('echo a\nrm -rf /') ?? '', /Zeilenumbr/);
  assert.match(validateCommandValue('echo a\rrm') ?? '', /Zeilenumbr/);
  assert.equal(validateCommandValue('a'.repeat(COMMAND_PARAM_MAX_LENGTH)), null);
  assert.match(validateCommandValue('a'.repeat(COMMAND_PARAM_MAX_LENGTH + 1)) ?? '', /hoechstens/);
  const m = manifestWith();
  assert.throws(() => paramValues(m, { cmd: '' }), /leer/);
  assert.throws(() => paramValues(m, { cmd: 'a\nb' }), /Zeilenumbr/);
  assert.throws(() => paramValues(m, { cmd: 'a'.repeat(COMMAND_PARAM_MAX_LENGTH + 1) }), /hoechstens/);
  assert.throws(() => substituteManifest(m, { cmd: 'a\nb' }), /Zeilenumbr/);
});

test('command-Wert: kodiertes String-Literal statt Template-Injektion', () => {
  const value = `echo "a'b\\c"`;
  const resolved = substituteManifest(manifestWith(), { cmd: value });
  const tpl = resolved.functions![0]!.template;
  const encoded = encodeShellCommand(value);
  assert.equal(tpl, `{{ shell('${encoded}') }}`);
  // Nur kodierte Zeichen im Template-Quelltext, kein Rohbefehl.
  assert.equal(tpl.includes(value), false);
  assert.match(encoded, /^spcmd64:[A-Za-z0-9+/]*={0,2}$/);
  assert.deepEqual(extractLiterals(tpl).shells, [encoded]);
  assert.equal(decodeShellCommand(encoded), value);
});

test('command-Wert: Quote, Backslash und Jinja-Ausbruch bleiben Daten', async () => {
  const cases: { cmd: string; expected: string; fnName: string }[] = [
    { cmd: `printf '%s' "a'b\\\\c"`, expected: "a'b\\c", fnName: 'cmd_test_quote' },
    {
      cmd: `echo '{{7*7}} {% if 1 %}x{% endif %} {# c #}'`,
      expected: '{{7*7}} {% if 1 %}x{% endif %} {# c #}',
      fnName: 'cmd_test_jinja',
    },
    {
      cmd: `echo "mcp.call('evil', {}) {{7*7}}"`,
      expected: "mcp.call('evil', {}) {{7*7}}",
      fnName: 'cmd_test_mcp_like',
    },
  ];
  for (const c of cases) {
    const resolved = substituteManifest(manifestWith(), { cmd: c.cmd });
    const tpl = resolved.functions![0]!.template;
    const extracted = extractLiterals(tpl);
    assert.deepEqual(extracted.calls, [], 'keine Calls aus dem Befehl ableiten');
    assert.deepEqual(extracted.shells, [encodeShellCommand(c.cmd)]);
    createFunction({
      name: c.fnName,
      description: null,
      template: tpl,
      parameters: null,
      budget: null,
      inventory_prompt: null,
      enabled: 1,
    });
    const r = await renderFunction(c.fnName, mcp, []);
    assert.equal(r.speech, c.expected);
  }
});
