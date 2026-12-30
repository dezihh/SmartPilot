// EN-Beispielseed: Manifestauswahl nach SEED_ASSISTANT_LANGUAGE (Default DE,
// nur exakt en -> EN), fehlende EN-Datei blockiert nicht, Marker idempotent.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { tmpDb } from './_tmpdb.js';

process.env.ADMIN_TOKEN = 'test-secret';
process.env.API_TOKEN = 'test-query-secret';
process.env.LLM_BASE_URL = 'http://127.0.0.1:9/v1';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'test-model';

const DE_MANIFEST = join(process.cwd(), '..', 'packages', 'de', 'open-meteo-wetter', 'manifest.json');
const EN_MANIFEST = join(process.cwd(), '..', 'packages', 'en', 'open-meteo-wetter', 'manifest.json');

const SEED_DIR = mkdtempSync(join(tmpdir(), 'seed-lang-'));
cpSync(DE_MANIFEST, join(SEED_DIR, 'open-meteo-wetter.manifest.json'));
cpSync(EN_MANIFEST, join(SEED_DIR, 'open-meteo-weather.manifest.json'));
process.env.SEED_DIR = SEED_DIR;
process.env.SEED_PROFILE = 'example';
delete process.env.SEED_ASSISTANT_LANGUAGE;

const { initDb, closeDb, getDb } = await import('../src/db/schema.js');
const { config } = await import('../src/config.js');
const { seedExample } = await import('../src/db/exampleSeed.js');
const { getSetting } = await import('../src/db/settings.js');
const { setLogSink } = await import('../src/core/logger.js');

const DB = tmpDb('example-seed-language');
const originalLanguage = config.seedAssistantLanguage;

after(() => {
  config.seedAssistantLanguage = originalLanguage;
  process.env.SEED_DIR = SEED_DIR;
  closeDb();
  rmSync(SEED_DIR, { recursive: true, force: true });
});

function freshDb(): void {
  closeDb();
  for (const suffix of ['', '-wal', '-shm']) rmSync(DB + suffix, { force: true });
  initDb(DB, true);
}

interface PackageRow {
  id: string;
  source: string;
  params: string | null;
  manifest: string | null;
}

function installedPackages(): PackageRow[] {
  return getDb()
    .prepare('SELECT id, source, params, manifest FROM packages ORDER BY id')
    .all() as PackageRow[];
}

function storedManifest(row: PackageRow): Record<string, unknown> {
  return JSON.parse(row.manifest ?? '{}') as Record<string, unknown>;
}

test('Default ist das DE-Manifest', () => {
  freshDb();
  config.seedAssistantLanguage = 'de';
  seedExample();
  const rows = installedPackages();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.id, 'open-meteo-wetter');
  assert.equal(rows[0]!.source, 'seed');
  const manifest = storedManifest(rows[0]!);
  assert.equal(manifest.language, 'de');
  assert.equal(manifest.name, 'Wetter (Open-Meteo)');
  assert.equal(getSetting('seed_profile'), `example@${manifest.version}`);
  assert.deepEqual(JSON.parse(rows[0]!.params ?? '{}'), {
    latitude: '52.52',
    longitude: '13.405',
    timezone: 'auto',
  });
  closeDb();
});

test('SEED_ASSISTANT_LANGUAGE=en waehlt das EN-Manifest (gleiche Werte/Marker)', () => {
  freshDb();
  config.seedAssistantLanguage = 'en';
  seedExample();
  const rows = installedPackages();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.source, 'seed');
  const manifest = storedManifest(rows[0]!);
  const expected = JSON.parse(readFileSync(join(SEED_DIR, 'open-meteo-weather.manifest.json'), 'utf8')) as {
    version: string;
    name: string;
    language: string;
  };
  assert.equal(manifest.id, 'open-meteo-wetter');
  assert.equal(manifest.language, 'en');
  assert.equal(manifest.name, expected.name);
  assert.equal(manifest.name, 'Weather (Open-Meteo)');
  assert.equal(getSetting('seed_profile'), `example@${expected.version}`);
  assert.deepEqual(JSON.parse(rows[0]!.params ?? '{}'), {
    latitude: '52.52',
    longitude: '13.405',
    timezone: 'auto',
  });
  closeDb();
});

test('nur exakt en waehlt EN; andere Werte fallen auf DE zurueck', () => {
  for (const raw of ['EN', 'fr', '', ' en', 'de']) {
    freshDb();
    Object.assign(config, { seedAssistantLanguage: raw });
    seedExample();
    const rows = installedPackages();
    assert.equal(rows.length, 1, JSON.stringify(raw));
    const manifest = storedManifest(rows[0]!);
    assert.equal(manifest.language, 'de', `raw=${JSON.stringify(raw)}`);
    closeDb();
  }
  config.seedAssistantLanguage = originalLanguage;
});

test('fehlende EN-Datei wird geloggt und blockiert den Start nicht', () => {
  const onlyDe = mkdtempSync(join(tmpdir(), 'seed-lang-de-'));
  cpSync(DE_MANIFEST, join(onlyDe, 'open-meteo-wetter.manifest.json'));
  const lines: string[] = [];
  freshDb();
  config.seedAssistantLanguage = 'en';
  process.env.SEED_DIR = onlyDe;
  setLogSink((line) => lines.push(line));
  try {
    assert.doesNotThrow(() => seedExample());
  } finally {
    setLogSink(undefined);
  }
  const logText = lines.join('\n');
  assert.match(logText, /seed: keine Beispieldaten im Image, uebersprungen/);
  assert.match(logText, /open-meteo-weather\.manifest\.json/);
  assert.equal(installedPackages().length, 0, 'ohne EN-Manifest wird nichts installiert');
  assert.equal(getSetting('seed_profile'), undefined);
  process.env.SEED_DIR = SEED_DIR;
  rmSync(onlyDe, { recursive: true, force: true });
  closeDb();
});

test('Marker verhindert erneuten Seed auch nach Sprachwechsel', () => {
  freshDb();
  config.seedAssistantLanguage = 'en';
  seedExample();
  const marker = getSetting('seed_profile');
  assert.match(marker ?? '', /^example@/);
  const before = JSON.stringify(installedPackages());
  config.seedAssistantLanguage = 'de';
  seedExample();
  assert.equal(getSetting('seed_profile'), marker);
  assert.equal(JSON.stringify(installedPackages()), before, 'kein zweiter Seed nach Sprachwechsel');
  closeDb();
});
