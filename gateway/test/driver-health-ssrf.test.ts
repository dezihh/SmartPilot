// Ausgelieferte Pakete music-assistant, searxng und brave-search:
// - MA deckt den Health-Check ueber players_list_players ab.
// - SearXNG/Brave fuehren kein healthTool und dokumentieren das
//   SSRF-Restrisiko von web_url_read (Bruecke umgeht den Gateway-http()-Schutz).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateManifest, type PackageManifest } from '../src/core/packages.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const SKIP = ['de', 'en'].every((lang) => ['music-assistant', 'searxng', 'brave-search'].every((id) => existsSync(resolve(ROOT, lang, id, 'manifest.json'))))
  ? false
  : `Paketverzeichnis ${ROOT} unvollstaendig (PACKAGES_DIR setzen)`;

function load(lang: string, id: string): PackageManifest {
  const raw = JSON.parse(readFileSync(resolve(ROOT, lang, id, 'manifest.json'), 'utf8'));
  const parsed = validateManifest(raw);
  assert.equal(parsed.ok, true, `${lang}/${id}: ${parsed.ok ? '' : parsed.errors.join('; ')}`);
  if (!parsed.ok) throw new Error(`${lang}/${id}: Manifest ungueltig`);
  return parsed.manifest;
}

function readme(lang: string, id: string): string {
  return readFileSync(resolve(ROOT, lang, id, 'README.md'), 'utf8');
}

// Dokumenttexte, die den Hinweis tragen muessen: description, setupDocs,
// guide (falls vorhanden) und README.
function docTexts(lang: string, id: string, m: PackageManifest): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [
    { where: 'description', text: m.description ?? '' },
    { where: 'setupDocs', text: m.setupDocs ?? '' },
    { where: 'README', text: readme(lang, id) },
  ];
  if (m.guide !== undefined) out.push({ where: 'guide', text: m.guide });
  return out;
}

const FORBIDDEN_PROTECTION_CLAIMS: RegExp[] = [
  /gepr(?:ü|ue)fte\s+URL/i,
  /gepr(?:ü|ue)fter\s+URL-Abruf/i,
  /SSRF-gesch(?:ü|ue)tzt/i,
  /sichere\s+URL/i,
  /(?:checked|verified|safe|protected)\s+URL/i,
  /SSRF[- ]protected/i,
  /SSRF protection (?:applies|works|covers)/i,
];

test('Manifeste validieren und DE/EN-Paritaet bleibt erhalten', { skip: SKIP }, () => {
  for (const id of ['music-assistant', 'searxng', 'brave-search']) {
    const de = load('de', id);
    const en = load('en', id);
    assert.equal(en.minGatewayVersion, de.minGatewayVersion, `${id}: minGatewayVersion`);
    assert.equal(de.minGatewayVersion, '0.1.0', `${id}: minGatewayVersion unveraendert`);
    assert.deepEqual([...(en.allowTools ?? [])].sort(), [...(de.allowTools ?? [])].sort(), `${id}: allowTools`);
    assert.deepEqual(
      (en.servers ?? []).map((s) => ({
        name: s.name,
        transport: s.transport,
        command: s.command,
        url: s.url,
        npmSpec: s.npmSpec,
        envKeys: Object.keys(s.env ?? {}).sort(),
        healthTool: s.healthTool,
      })),
      (de.servers ?? []).map((s) => ({
        name: s.name,
        transport: s.transport,
        command: s.command,
        url: s.url,
        npmSpec: s.npmSpec,
        envKeys: Object.keys(s.env ?? {}).sort(),
        healthTool: s.healthTool,
      })),
      `${id}: Server-Paritaet inkl. healthTool`,
    );
    const paramMeta = (m: PackageManifest): unknown[] =>
      (m.params ?? [])
        .map((p) => ({
          key: p.key,
          type: p.type,
          scope: p.scope,
          required: p.required,
          multiline: p.multiline,
          showWhenMode: p.showWhenMode,
          secret: p.secret,
          default: p.default,
        }))
        .sort((a, b) => a.key.localeCompare(b.key));
    assert.deepEqual(paramMeta(en), paramMeta(de), `${id}: Param-Metadaten`);
    assert.deepEqual(
      (en.functions ?? []).map((f) => f.name).sort(),
      (de.functions ?? []).map((f) => f.name).sort(),
      `${id}: Funktionsnamen`,
    );
  }
});

test('music-assistant 1.1.10: healthTool players_list_players in DE/EN', { skip: SKIP }, () => {
  for (const lang of ['de', 'en']) {
    const m = load(lang, 'music-assistant');
    assert.equal(m.version, '1.1.10', `${lang}: version`);
    assert.match(m.changelog ?? '', /^1\.1\.10:\s/, `${lang}: changelog beginnt mit 1.1.10`);
    const server = m.servers?.[0];
    assert.ok(server, `${lang}: Server fehlt`);
    assert.equal(server!.healthTool, 'players_list_players', `${lang}: healthTool`);
    assert.match(server!.healthTool ?? '', /^[a-z0-9_]{1,60}$/, `${lang}: healthTool Format`);
    assert.ok((m.allowTools ?? []).includes(server!.healthTool ?? ''), `${lang}: healthTool in allowTools`);
    assert.deepEqual(
      [...(m.allowTools ?? [])].sort(),
      [
        'library_search_tracks',
        'library_search_albums',
        'library_search_artists',
        'library_get_artist_albums',
        'library_list_library_playlists',
        'library_list_library_radio',
        'queue_get_active_queue',
        'playback_play_media',
        'playback_pause',
        'playback_resume',
        'playback_play_pause',
        'playback_stop',
        'playback_next_track',
        'playback_previous_track',
        'players_list_players',
        'players_set_power',
        'volume_volume_set',
        'volume_volume_up',
        'volume_volume_down',
        'volume_volume_mute',
        'fn_ma_players',
      ].sort(),
      `${lang}: allowTools unveraendert`,
    );
    for (const { where, text } of docTexts(lang, 'music-assistant', m)) {
      assert.match(text, /players_list_players/, `${lang}/${where}: players_list_players fehlt`);
      assert.match(text, /MCP-Handshake|MCP handshake/i, `${lang}/${where}: Handshake-Hinweis fehlt`);
      assert.match(text, /(?:aeltere|ältere|older)/i, `${lang}/${where}: Hinweis auf aeltere Plugins fehlt`);
      assert.match(text, /Plugin/i, `${lang}/${where}: Plugin-Hinweis fehlt`);
    }
  }
});

test('searxng 1.0.5 und brave-search 1.1.5: kein healthTool, Version und Changelog', { skip: SKIP }, () => {
  const expected: Record<string, { version: string; allowTools: string[] }> = {
    searxng: { version: '1.0.5', allowTools: ['searxng_web_search', 'web_url_read'] },
    'brave-search': {
      version: '1.1.5',
      allowTools: ['brave_web_search', 'web_url_read', 'fn_recherche'],
    },
  };
  for (const [id, exp] of Object.entries(expected)) {
    for (const lang of ['de', 'en']) {
      const m = load(lang, id);
      assert.equal(m.version, exp.version, `${lang}/${id}: version`);
      assert.match(
        m.changelog ?? '',
        new RegExp(`^${exp.version.replace(/\./g, '\\.')}:\\s`),
        `${lang}/${id}: changelog beginnt mit Version`,
      );
      for (const server of m.servers ?? []) {
        assert.equal(server.healthTool, undefined, `${lang}/${id}: kein healthTool`);
        assert.equal(
          Object.hasOwn(server as object, 'healthArgs'),
          false,
          `${lang}/${id}: keine healthArgs`,
        );
      }
      assert.deepEqual(
        [...(m.allowTools ?? [])].sort(),
        [...exp.allowTools].sort(),
        `${lang}/${id}: allowTools unveraendert`,
      );
    }
  }
});

test('searxng: Health-Hinweis und web_url_read-SSRF-Hinweis in allen Doku-Texten', { skip: SKIP }, () => {
  for (const lang of ['de', 'en']) {
    const m = load(lang, 'searxng');
    for (const { where, text } of docTexts(lang, 'searxng', m)) {
      const prefix = `${lang}/searxng/${where}`;
      const flat = text.replace(/\s+/g, ' ');
      assert.match(flat, /MCP-Handshake|MCP handshake/i, `${prefix}: MCP-Handshake fehlt`);
      assert.match(
        flat,
        lang === 'de'
          ? /nicht die HTTP-Erreichbarkeit der SearXNG-Instanz/i
          : /not the HTTP reachability of the SearXNG instance/i,
        `${prefix}: Abgrenzung zur SearXNG-Erreichbarkeit fehlt`,
      );
      assert.match(flat, /web_url_read/, `${prefix}: web_url_read fehlt`);
      assert.match(
        flat,
        lang === 'de' ? /gilt nicht/ : /does not apply/,
        `${prefix}: "gilt nicht"/"does not apply" fehlt`,
      );
      assert.match(flat, /allowTools/, `${prefix}: Abhilfe allowTools fehlt`);
      assert.match(flat, /Egress/i, `${prefix}: Abhilfe Egress fehlt`);
      for (const pattern of FORBIDDEN_PROTECTION_CLAIMS) {
        assert.doesNotMatch(flat, pattern, `${prefix}: falsche Schutzbehauptung ${pattern}`);
      }
    }
  }
});

test('brave-search: web_url_read-SSRF-Hinweis in allen Doku-Texten', { skip: SKIP }, () => {
  for (const lang of ['de', 'en']) {
    const m = load(lang, 'brave-search');
    for (const { where, text } of docTexts(lang, 'brave-search', m)) {
      const prefix = `${lang}/brave-search/${where}`;
      const flat = text.replace(/\s+/g, ' ');
      assert.match(flat, /web_url_read/, `${prefix}: web_url_read fehlt`);
      assert.match(
        flat,
        lang === 'de' ? /gilt nicht/ : /does not apply/,
        `${prefix}: "gilt nicht"/"does not apply" fehlt`,
      );
      assert.match(flat, /allowTools/, `${prefix}: Abhilfe allowTools fehlt`);
      assert.match(flat, /Egress/i, `${prefix}: Abhilfe Egress fehlt`);
      assert.match(
        flat,
        lang === 'de' ? /Paket|Werkzeug nicht einsetzen/i : /package\/tool|do not use the package/i,
        `${prefix}: Abhilfe Paket weglassen fehlt`,
      );
      for (const pattern of FORBIDDEN_PROTECTION_CLAIMS) {
        assert.doesNotMatch(flat, pattern, `${prefix}: falsche Schutzbehauptung ${pattern}`);
      }
    }
  }
});
