// Beispiele der Vorlage shell-command („Shell-Aufrufe“): Uptime, CPU-Typ und
// Speicherplatz liefern die bisherigen deutschen Sätze (Dezimalkomma,
// Fehlersatz). Fixture-Dateien ersetzen /proc bzw. die df-Eingabe; zusätzlich
// laufen die Beispielbefehle einmal echt im Container.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import nunjucks from 'nunjucks';
import {
  paramValues,
  substituteManifest,
  substituteTemplateCap,
  validateManifest,
  type PackageManifest,
} from '../src/core/packages.js';
import { decodeShellCommand, runShell } from '../src/core/shell.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const MANIFEST_PATH = resolve(ROOT, 'de', 'shell-command', 'manifest.json');
const INDEX_PATH = resolve(ROOT, 'de', 'index.json');
const SKIP = existsSync(MANIFEST_PATH) ? false : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;

const env = new nunjucks.Environment(null, { autoescape: false });

function loadManifest(): PackageManifest {
  const parsed = validateManifest(JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')));
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.errors.join('; '));
  if (!parsed.ok) throw new Error('Manifest ungueltig');
  return parsed.manifest;
}

function example(id: string): { params: Record<string, string>; command: string } {
  const ex = loadManifest().examples?.find((e) => e.id === id);
  assert.ok(ex, `Beispiel ${id} fehlt`);
  const command = ex.params?.command;
  assert.ok(command, `Beispiel ${id} hat keinen Befehl`);
  return { params: ex.params ?? {}, command };
}

function withFixture(text: string): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'shell-example-'));
  const path = join(dir, 'fixture');
  writeFileSync(path, text);
  return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

async function run(cmd: string): Promise<string> {
  const out = await runShell(cmd, []);
  assert.notEqual(out, null, `Befehl schlug fehl: ${cmd}`);
  return out ?? '';
}

test('shell-command: Manifest „Shell-Aufrufe“ 1.1.3, Index und Beispiele', { skip: SKIP }, () => {
  const manifest = loadManifest();
  assert.equal(manifest.id, 'shell-command');
  assert.equal(manifest.version, '1.1.3');
  assert.equal(manifest.name, 'Shell-Aufrufe');
  assert.equal(manifest.minGatewayVersion, '0.11.0');
  assert.equal(manifest.functions?.length, 1);
  assert.equal(manifest.functions?.[0]?.name, '${cap}_run');
  assert.deepEqual(manifest.allowTools, ['fn_${cap}_run']);
  const examples = manifest.examples ?? [];
  assert.deepEqual(examples.map((e) => e.id), ['uptime', 'cpu-type', 'speicherplatz']);
  assert.deepEqual(examples.map((e) => e.label), ['Uptime', 'CPU-Typ', 'Speicherplatz']);
  for (const ex of examples) {
    assert.deepEqual(ex.functions, ['${cap}_run']);
    assert.deepEqual(ex.rules, { write: false });
    assert.ok(ex.params?.description, `${ex.id}: Beschreibung fehlt`);
    assert.ok(ex.params?.command, `${ex.id}: Befehl fehlt`);
    assert.equal(ex.params?.command.includes('${'), false, `${ex.id}: keine ${'$'}{...}-Shellvariablen`);
  }
  assert.ok(
    example('uptime').command.includes('Die System-Uptime konnte ich nicht ermitteln.'),
    'Uptime-Fehlersatz fehlt'
  );
  assert.ok(example('cpu-type').command.includes('Den CPU-Typ kann ich nicht ermitteln.'), 'CPU-Fehlersatz fehlt');
  assert.ok(
    example('speicherplatz').command.includes('Den Speicherplatz konnte ich nicht ermitteln.'),
    'Speicherplatz-Fehlersatz fehlt'
  );

  const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8')) as {
    packages?: { id: string; name: string; version: string }[];
  };
  const entry = index.packages?.find((p) => p.id === 'shell-command');
  assert.ok(entry, 'shell-command fehlt im Registry-Index');
  assert.equal(entry.name, 'Shell-Aufrufe');
  assert.equal(entry.version, '1.1.3');
  assert.equal(
    index.packages?.some((p) => p.id === 'system-info'),
    false,
    'system-info darf nicht mehr im Index stehen'
  );
});

test('shell-command: Beispiel füllt Funktion ${cap}_run mit kodiertem Befehl', { skip: SKIP }, () => {
  const manifest = loadManifest();
  for (const ex of manifest.examples ?? []) {
    const filtered = { ...substituteTemplateCap(manifest, 'demo') };
    const values = paramValues(manifest, ex.params ?? {});
    const applied = substituteManifest({ ...filtered, examples: undefined }, values);
    const fn = applied.functions?.[0];
    assert.ok(fn, `${ex.id}: Funktion fehlt`);
    assert.equal(fn.name, 'demo_run');
    const match = /^\{\{ shell\('(spcmd64:[A-Za-z0-9+/=]+)'\) \}\}$/.exec(fn.template);
    assert.ok(match, `${ex.id}: Template nutzt shell() mit kodiertem Befehl: ${fn.template}`);
    assert.equal(decodeShellCommand(match[1]!), ex.params?.command);
    assert.equal(
      env.renderString(fn.template, { shell: () => 'AUSGABE' }).trim(),
      'AUSGABE'
    );
  }
});

test('shell-command Uptime-Beispiel: Tag, Dezimalkomma, Null und Fehlersatz', { skip: SKIP }, async () => {
  const cmd = example('uptime').command;
  const cases: [string, string][] = [
    ['90061.0 0\n', 'Die System-Uptime beträgt 1 Tag.'],
    ['216000.0 0\n', 'Die System-Uptime beträgt 2,5 Tage.'],
    ['0.0 0\n', 'Die System-Uptime beträgt 0 Tage.'],
    ['kaputt\n', 'Die System-Uptime konnte ich nicht ermitteln.'],
    ['', 'Die System-Uptime konnte ich nicht ermitteln.'],
  ];
  for (const [content, expected] of cases) {
    const fixture = withFixture(content);
    try {
      assert.equal(await run(cmd.replaceAll('/proc/uptime', fixture.path)), expected, JSON.stringify(content));
    } finally {
      fixture.cleanup();
    }
  }
  assert.equal(
    await run(cmd.replaceAll('/proc/uptime', '/nonexistent/smartpilot-uptime')),
    'Die System-Uptime konnte ich nicht ermitteln.'
  );
});

test('shell-command CPU-Beispiel: Modell und Fehlersatz', { skip: SKIP }, async () => {
  const cmd = example('cpu-type').command;
  const cases: [string, string][] = [
    ['model name\t: AMD Ryzen 7 5800X\n', 'Die CPU ist AMD Ryzen 7 5800X.'],
    ['ohne Doppelpunkt\n', 'Den CPU-Typ kann ich nicht ermitteln.'],
    ['model name :   \n', 'Den CPU-Typ kann ich nicht ermitteln.'],
  ];
  for (const [content, expected] of cases) {
    const fixture = withFixture(content);
    try {
      assert.equal(await run(cmd.replaceAll('/proc/cpuinfo', fixture.path)), expected, JSON.stringify(content));
    } finally {
      fixture.cleanup();
    }
  }
  assert.equal(
    await run(cmd.replaceAll('/proc/cpuinfo', '/nonexistent/smartpilot-cpuinfo')),
    'Den CPU-Typ kann ich nicht ermitteln.'
  );
});

test('shell-command Speicherplatz-Beispiel: df-Ausgabe und Fehlersatz', { skip: SKIP }, async () => {
  const cmd = example('speicherplatz').command;
  const fixture = withFixture(
    'Filesystem Size Used Avail Use% Mounted on\n/dev/x 100G 40G 60G 40% /\n'
  );
  try {
    const fixtureCmd = cmd.replace('df -h / 2>/dev/null', `cat ${fixture.path}`);
    assert.equal(
      await run(fixtureCmd),
      'Der Speicherplatz auf /: 60G frei von 100G (40% belegt).'
    );
  } finally {
    fixture.cleanup();
  }
  const empty = withFixture('');
  try {
    assert.equal(
      await run(cmd.replace('df -h / 2>/dev/null', `cat ${empty.path}`)),
      'Den Speicherplatz konnte ich nicht ermitteln.'
    );
  } finally {
    empty.cleanup();
  }
  assert.equal(
    await run(cmd.replace('df -h / 2>/dev/null', 'df -h /nonexistent-smartpilot-path 2>/dev/null')),
    'Den Speicherplatz konnte ich nicht ermitteln.'
  );
});

test('shell-command: Beispielbefehle liefern im Container echte Ausgabe', { skip: SKIP }, async () => {
  assert.match(await run(example('uptime').command), /^Die System-Uptime beträgt \d+(,\d)? (Tag|Tage)\.$/);
  assert.match(await run(example('cpu-type').command), /^Die CPU ist .+\.$/);
  assert.match(
    await run(example('speicherplatz').command),
    /^Der Speicherplatz auf \/: .+ frei von .+ \(\d+% belegt\)\.$/
  );
});
