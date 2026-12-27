// Rendern der ausgelieferten Vorlagen system-info (Packages de/system-info):
// Die Templates rufen shell() auf; hier wird die Shell-Funktion durch eine
// Nunjucks-Funktion mit festem Rueckgabewert ersetzt (gleiche Umgebung wie
// src/core/template.ts). Keine echte Shell, determiniert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nunjucks from 'nunjucks';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const MANIFEST = resolve(ROOT, 'de', 'system-info', 'manifest.json');
const SKIP = existsSync(MANIFEST) ? false : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;

const INDEX = resolve(ROOT, 'de', 'index.json');

const env = new nunjucks.Environment(null, { autoescape: false });

function manifestTemplates(): { uptime: string; cpu: string } {
  const raw = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
    functions?: { name: string; template: string }[];
  };
  const find = (name: string): string => {
    const fn = raw.functions?.find((f) => f.name === name);
    assert.ok(fn, `Funktion ${name} fehlt im Manifest`);
    return fn.template;
  };
  return { uptime: find('${cap}_uptime'), cpu: find('${cap}_cpu_type') };
}

function render(template: string, shellOut: string | null): string {
  return env.renderString(template, { shell: () => shellOut }).trim();
}

test('system-info: Anzeigename „Shell-Aufrufe“ in Manifest und Index', { skip: SKIP }, () => {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { name?: string; id?: string };
  assert.equal(manifest.name, 'Shell-Aufrufe');
  assert.equal(manifest.id, 'system-info');
  const index = JSON.parse(readFileSync(INDEX, 'utf8')) as {
    packages?: { id: string; name: string }[];
  };
  const entry = index.packages?.find((p) => p.id === 'system-info');
  assert.ok(entry, 'system-info fehlt im Registry-Index');
  assert.equal(entry.name, 'Shell-Aufrufe');
});

test('system-info uptime: 90061 s -> 1 Tag', { skip: SKIP }, () => {
  const out = render(manifestTemplates().uptime, '90061');
  assert.equal(out, 'Die System-Uptime beträgt 1 Tag.');
});

test('system-info uptime: Kommastellen und Plural', { skip: SKIP }, () => {
  const out = render(manifestTemplates().uptime, '216000');
  assert.equal(out, 'Die System-Uptime beträgt 2,5 Tage.');
});

test('system-info uptime: 0 s und leere/unerwartete Ausgabe', { skip: SKIP }, () => {
  const { uptime } = manifestTemplates();
  assert.equal(render(uptime, '0'), 'Die System-Uptime beträgt 0 Tage.');
  for (const bad of [null, '', 'kaputt']) {
    assert.equal(
      render(uptime, bad),
      'Die System-Uptime konnte ich nicht ermitteln.',
      `unerwartete Shell-Ausgabe ${JSON.stringify(bad)}`
    );
  }
});

test('system-info cpu: Modell aus /proc/cpuinfo', { skip: SKIP }, () => {
  const out = render(manifestTemplates().cpu, 'model name\t: AMD Ryzen 7 5800X');
  assert.equal(out, 'Die CPU ist AMD Ryzen 7 5800X.');
});

test('system-info cpu: leere/unerwartete Ausgabe -> korrekte Fehlermeldung', { skip: SKIP }, () => {
  const { cpu } = manifestTemplates();
  for (const bad of [null, '', 'ohne Doppelpunkt', 'model name :   ']) {
    const out = render(cpu, bad);
    assert.equal(out, 'Den CPU-Typ kann ich nicht ermitteln.', `Ausgabe ${JSON.stringify(bad)}`);
    assert.equal(out.includes('Die CPU-Typ'), false);
  }
});
