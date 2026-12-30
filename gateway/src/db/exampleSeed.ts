// Beispieldaten fuer den Erststart ("Soforterlebnis").
//
// Ablauf: Der Server ruft seedExample() direkt nach initDb(). Ist die
// Datenbank neu und SEED_PROFILE nicht abgeschaltet, wird die Beispiel-Vorlage
// aus dem Image installiert und ein Marker gesetzt. Ein zweiter Start findet
// den Marker und tut nichts.
//
// Bewusst NICHT geseedet: alles, was Zugangsdaten, Hosts oder Home Assistant
// braucht. Der Seed bestaetigt auch keine Gefahrenhinweise - waere ein Paket
// mit shell()/stdio dabei, wuerde die Installation hier scheitern und nur
// geloggt.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, DEFAULT_SEED_PROFILE } from '../config.js';
import { languageOrDefault } from '../language.js';
import { parseManifest } from '../core/packages.js';
import { log, logError } from '../core/logger.js';
import { installPackage } from './packages.js';
import { getSetting, setSetting } from './settings.js';

// Der Marker verhindert ein zweites Seeden (auch nach einem Absturz mitten
// im Vorgang bleibt nichts doppelt: die Paketinstallation ist ein Upsert).
const SEED_MARKER = 'seed_profile';
const WEATHER_MANIFEST_DE = 'open-meteo-wetter.manifest.json';
const WEATHER_MANIFEST_EN = 'open-meteo-weather.manifest.json';
const DISABLED = new Set(['none', 'off', '0', 'false']);

// Beispielstandort: Berlin. Aenderbar in den Grundeinstellungen des Pakets.
const EXAMPLE_VALUES = {
  latitude: '52.52',
  longitude: '13.405',
  timezone: 'auto',
};

/** Verzeichnis der mitgelieferten Beispielpakete (im Image /app/seed). */
export function seedDir(): string {
  return (process.env.SEED_DIR ?? '').trim() || '/app/seed';
}

/**
 * Legt die Beispieldaten an, sofern das Profil aktiv ist, die Datenbank noch
 * keinen Marker traegt und die Manifeste im Image liegen. Fehler werden
 * geloggt, nie geworfen: ein fehlgeschlagener Seed darf den Start nicht
 * verhindern.
 */
export function seedExample(): void {
  const profile = config.seedProfile.trim().toLowerCase();
  if (DISABLED.has(profile)) return;
  if (profile !== DEFAULT_SEED_PROFILE) {
    log.warn('seed: unbekanntes Profil, uebersprungen', { profile });
    return;
  }
  if (getSetting(SEED_MARKER)) return;

  // Startsprache (SEED_ASSISTANT_LANGUAGE, Default de; nur exakt en -> EN)
  // waehlt das passende Wetter-Manifest; der DE-Pfad bleibt unveraendert.
  const language = languageOrDefault(config.seedAssistantLanguage);
  const manifestName = language === 'en' ? WEATHER_MANIFEST_EN : WEATHER_MANIFEST_DE;
  const file = join(seedDir(), manifestName);
  if (!existsSync(file)) {
    log.info('seed: keine Beispieldaten im Image, uebersprungen', { file });
    return;
  }
  const parsed = parseManifest(readFileSync(file, 'utf8'));
  if (!parsed.ok) {
    logError('seed: Wetter-Manifest ungueltig', new Error(parsed.errors.join('; ')));
    return;
  }

  try {
    // open-meteo-wetter ist eine Vorlage: die Installation legt nur die
    // Vorlagen-Zeile an (keine Funktionen/Vorgaenge).
    installPackage(parsed.manifest, { source: 'seed', values: EXAMPLE_VALUES });
  } catch (e) {
    logError('seed: Beispieldaten nicht angelegt', e);
    return;
  }
  setSetting(SEED_MARKER, `${DEFAULT_SEED_PROFILE}@${parsed.manifest.version}`);
  log.info('seed: Beispieldaten angelegt', {
    profile: DEFAULT_SEED_PROFILE,
    package: parsed.manifest.id,
    version: parsed.manifest.version,
  });
}
