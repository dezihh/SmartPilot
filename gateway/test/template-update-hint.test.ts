// Update-Hinweis einer Faehigkeit: true nur bei lesbarem, zu row.version
// passendem Snapshot und gueltiger, echt hoeherer Vorlagenversion.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const { tmpDb } = await import('./_tmpdb.js');
const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { listCapabilities } = await import('../src/db/capabilities.js');

closeDb();
initDb(tmpDb('template-update-hint'));

after(() => {
  closeDb();
});

beforeEach(() => {
  const db = getDb();
  db.exec('DELETE FROM packages; DELETE FROM package_items;');
});

const TEMPLATE_ID = 'tpl-hint';

function manifest(version: string): string {
  return JSON.stringify({ id: 'cap_hint', version, name: 'Cap', summary: 'S' });
}

function insertPackage(row: {
  id: string;
  version: string;
  kind: string;
  source?: string;
  templateId?: string | null;
  manifestRaw?: string | null;
  title?: string | null;
}): void {
  getDb()
    .prepare(
      `INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, enabled, installed_at, kind, template_id, title, rules, attention)
       VALUES (?, ?, ?, NULL, NULL, ?, NULL, 1, '2026-01-01 00:00:00', ?, ?, ?, NULL, 0)`
    )
    .run(
      row.id,
      row.version,
      row.source ?? 'registry',
      row.manifestRaw === undefined ? manifest(row.version) : row.manifestRaw,
      row.kind,
      row.templateId === undefined ? null : row.templateId,
      row.title ?? null
    );
}

function installFixture(opts: { capVersion: string; capManifest?: string | null; templateVersion?: string; templateKind?: string; templateId?: string | null }): void {
  if (opts.templateVersion !== undefined) {
    insertPackage({
      id: TEMPLATE_ID,
      version: opts.templateVersion,
      kind: opts.templateKind ?? 'template',
      manifestRaw: JSON.stringify({ id: TEMPLATE_ID, version: opts.templateVersion, name: 'Vorlage', summary: 'S' }),
      title: 'Vorlage',
    });
  }
  insertPackage({
    id: 'cap_hint',
    version: opts.capVersion,
    kind: 'capability',
    source: 'capability',
    templateId: opts.templateId === undefined ? TEMPLATE_ID : opts.templateId,
    manifestRaw: opts.capManifest === undefined ? manifest(opts.capVersion) : opts.capManifest,
    title: 'Cap',
  });
}

function hint(): boolean {
  const caps = listCapabilities();
  assert.equal(caps.length, 1);
  return caps[0]!.template_update_available;
}

test('Update-Hinweis true: Vorlage neuer, Snapshot passt zu row.version', () => {
  installFixture({ capVersion: '1.0.0', templateVersion: '2.0.0' });
  assert.equal(hint(), true);
});

test('Update-Hinweis false bei abweichendem oder leerem row.version trotz hoeherer Vorlage', () => {
  installFixture({ capVersion: '1.0.0', capManifest: manifest('0.9.0'), templateVersion: '9.0.0' });
  assert.equal(hint(), false, 'Snapshot-Version passt nicht zu row.version');

  const db = getDb();
  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  installFixture({ capVersion: '', capManifest: manifest(''), templateVersion: '2.0.0' });
  assert.equal(hint(), false, 'leeres row.version');

  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  installFixture({ capVersion: 'abc', capManifest: manifest('abc'), templateVersion: '2.0.0' });
  assert.equal(hint(), false, 'nicht-SemVer row.version');
});

test('Update-Hinweis false bei unlesbarem Snapshot-Manifest', () => {
  installFixture({ capVersion: '1.0.0', capManifest: '{kaputt', templateVersion: '2.0.0' });
  assert.equal(hint(), false);
  const db = getDb();
  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  insertPackage({
    id: TEMPLATE_ID,
    version: '2.0.0',
    kind: 'template',
    manifestRaw: JSON.stringify({ id: TEMPLATE_ID, version: '2.0.0', name: 'Vorlage', summary: 'S' }),
  });
  insertPackage({
    id: 'cap_hint',
    version: '1.0.0',
    kind: 'capability',
    source: 'capability',
    templateId: TEMPLATE_ID,
    manifestRaw: null,
  });
  assert.equal(hint(), false, 'fehlendes Manifest');
});

test('Update-Hinweis false: Vorlage nicht neuer, ungueltige Vorlagenversion oder nicht Vorlage', () => {
  installFixture({ capVersion: '1.0.0', templateVersion: '1.0.0' });
  assert.equal(hint(), false, 'gleiche Version');

  const db = getDb();
  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  installFixture({ capVersion: '1.0.0', templateVersion: '0.9.0' });
  assert.equal(hint(), false, 'aeltere Vorlage');

  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  installFixture({ capVersion: '1.0.0', templateVersion: 'latest' });
  assert.equal(hint(), false, 'Vorlagenversion kein SemVer');

  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  installFixture({ capVersion: '1.0.0', templateVersion: '2.0.0', templateKind: 'driver' });
  assert.equal(hint(), false, 'template_id zeigt auf keine Vorlage');

  db.exec('DELETE FROM packages; DELETE FROM package_items;');
  installFixture({ capVersion: '1.0.0', templateVersion: '2.0.0', templateId: null });
  assert.equal(hint(), false, 'keine Vorlage verknuepft');
});
