// Rendern der Fehler-/Grenzfaelle ausgelieferter Paket-Templates:
// strompreis (CET/CEST + leerer Abruf), victoriametrics-telegraf (normal,
// leer, partiell), autobahn (ok, null, leer, gemischt), beispiel-http
// (alle Funktionen über http.request, fehlendes pm2_5) und
// music-assistant/ma_players (Spielerliste aus JSON).
// Kein Netz: http()/http.request()/mcp sind als Nunjucks-Funktionen gestubbt
// (gleiche Umgebung wie src/core/template.ts), Zeitstempel sind feste Fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nunjucks from 'nunjucks';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
const SKIP_MANIFEST = (pkg: string): string | false => {
  const file = resolve(ROOT, 'de', pkg, 'manifest.json');
  return existsSync(file) ? false : `Paket ${pkg} fehlt unter ${ROOT} (PACKAGES_DIR setzen)`;
};

const env = new nunjucks.Environment(null, { autoescape: false });

interface ManifestLike {
  functions?: { name: string; template: string }[];
}

function templateOf(pkg: string, name: string): string {
  const file = resolve(ROOT, 'de', pkg, 'manifest.json');
  const raw = JSON.parse(readFileSync(file, 'utf8')) as ManifestLike;
  const fn = raw.functions?.find((f) => f.name === name);
  assert.ok(fn, `${pkg}: Funktion ${name} fehlt im Manifest`);
  return fn.template;
}

function render(
  template: string,
  onHttp: (url: string) => unknown,
  args: Record<string, unknown> = {},
  onRequest: (name: string, path: string, opts?: Record<string, unknown>) => unknown = () => null
): string {
  const http = Object.assign((url: string): unknown => onHttp(url), {
    request: (name: string, path: string, opts?: Record<string, unknown>): unknown =>
      onRequest(name, path, opts),
  });
  return env
    .renderString(template, {
      http,
      args,
      now: { hour: 12, weekday: 'Mittwoch', date: '1.1.2026', time: '12:00' },
    })
    .trim();
}

function renderMcp(template: string, onCall: (tool: string) => unknown): string {
  const mcp = {
    call: (tool: string): unknown => {
      assert.equal(tool, 'players_list_players');
      return onCall(tool);
    },
  };
  return env
    .renderString(template, {
      mcp,
      args: {},
      now: { hour: 12, weekday: 'Mittwoch', date: '1.1.2026', time: '12:00' },
    })
    .trim();
}

// ---- strompreis ----

function marketSlot(isoSeconds: number, marketprice: number): { start_timestamp: number; marketprice: number } {
  return { start_timestamp: isoSeconds * 1000, marketprice };
}

test('strompreis: Sommerdatum (CEST, UTC+2) rechnet Slot-Zeiten lokal', { skip: SKIP_MANIFEST('strompreis') }, () => {
  const tpl = templateOf('strompreis', '${cap}');
  const fixture = {
    data: [
      marketSlot(1782900000, 105), // 10:00Z -> 12:00 CEST
      marketSlot(1782903600, 55), // 11:00Z -> 13:00 CEST (min)
      marketSlot(1782907200, 205), // 12:00Z -> 14:00 CEST (max)
    ],
  };
  assert.equal(
    render(tpl, () => fixture),
    'Strompreis DE (aWATTar): aktuell 10,5 ct/kWh; günstigster Slot 13:00 Uhr mit 5,5 ct/kWh, teuerster Slot 14:00 Uhr mit 20,5 ct/kWh.',
  );
});

test('strompreis: Winterdatum (CET, UTC+1) rechnet Slot-Zeiten lokal', { skip: SKIP_MANIFEST('strompreis') }, () => {
  const tpl = templateOf('strompreis', '${cap}');
  const fixture = {
    data: [
      marketSlot(1768471200, 85), // 10:00Z -> 11:00 CET
      marketSlot(1768474800, 35), // 11:00Z -> 12:00 CET (min)
      marketSlot(1768478400, 155), // 12:00Z -> 13:00 CET (max)
    ],
  };
  assert.equal(
    render(tpl, () => fixture),
    'Strompreis DE (aWATTar): aktuell 8,5 ct/kWh; günstigster Slot 12:00 Uhr mit 3,5 ct/kWh, teuerster Slot 13:00 Uhr mit 15,5 ct/kWh.',
  );
});

test('strompreis: leerer/fehlerhafter Abruf -> klare Meldung statt Exception', { skip: SKIP_MANIFEST('strompreis') }, () => {
  const tpl = templateOf('strompreis', '${cap}');
  const expected = 'Strompreis DE (aWATTar): der Preis ist gerade nicht abrufbar.';
  for (const payload of [null, {}, { data: [] }, { data: [{}] }]) {
    assert.equal(render(tpl, () => payload), expected, `payload=${JSON.stringify(payload)}`);
  }
});

// ---- victoriametrics-telegraf ----

function vmTemplate(): string {
  return templateOf('victoriametrics-telegraf', '${cap}')
    .replaceAll('${metrics_url}', 'http://vm:8428')
    .replaceAll('${host}', 'hotel');
}

function vmMetric(value: string | null): unknown {
  if (value === null) return { status: 'success', data: { result: [] } };
  return { status: 'success', data: { result: [{ metric: {}, value: [0, value] }] } };
}

function vmHandler(values: { cpu?: string | null; ram?: string | null; disk?: string | null; up?: string | null }): (url: string) => unknown {
  return (url) => {
    if (url.includes('cpu_usage_user')) return values.cpu === undefined ? null : vmMetric(values.cpu);
    if (url.includes('mem_used_percent')) return values.ram === undefined ? null : vmMetric(values.ram);
    if (url.includes('disk_used_percent')) return values.disk === undefined ? null : vmMetric(values.disk);
    if (url.includes('system_uptime')) return values.up === undefined ? null : vmMetric(values.up);
    return null;
  };
}

test('victoriametrics: alle Metriken vorhanden', { skip: SKIP_MANIFEST('victoriametrics-telegraf') }, () => {
  const out = render(
    vmTemplate(),
    vmHandler({ cpu: '42.3', ram: '63.5', disk: '71.6', up: '216000' }),
  );
  assert.equal(out, '[VictoriaMetrics] hotel: CPU 42,3 %, RAM 63,5 %, Disk / 72 %, Uptime 2,5 Tage');
});

test('victoriametrics: leere/fehlerhafte Antworten -> keine Werte verfügbar', { skip: SKIP_MANIFEST('victoriametrics-telegraf') }, () => {
  const tpl = vmTemplate();
  const expected = '[VictoriaMetrics] hotel: keine Werte verfügbar.';
  for (const handler of [() => null, () => ({ status: 'error', data: { result: [] } }), vmHandler({ cpu: null, ram: null, disk: null, up: null })]) {
    assert.equal(render(tpl, handler), expected);
  }
});

test('victoriametrics: partielle Antwort nennt nur vorhandene Werte', { skip: SKIP_MANIFEST('victoriametrics-telegraf') }, () => {
  const out = render(vmTemplate(), vmHandler({ cpu: '42.3', ram: null, disk: null, up: '216000' }));
  assert.equal(
    out,
    '[VictoriaMetrics] hotel: CPU 42,3 %, RAM nicht verfügbar, Disk / nicht verfügbar, Uptime 2,5 Tage',
  );
});

// ---- autobahn ----

const EMPTY_RW = { roadworks: [] };
const EMPTY_W = { warning: [] };

function autobahnHandler(overrides: Record<string, unknown> = {}): (url: string) => unknown {
  return (url) => {
    const road = /\/autobahn\/(A\d+)\//.exec(url)?.[1] ?? '';
    const kind = url.endsWith('/roadworks') ? 'rw' : 'w';
    const key = `${road}:${kind}`;
    if (key in overrides) return overrides[key];
    return kind === 'rw' ? EMPTY_RW : EMPTY_W;
  };
}

const A1_ROADWORKS = {
  roadworks: [
    {
      title: 'Sperrung A1',
      subtitle: '',
      future: false,
      isBlocked: false,
      coordinate: { lat: 53.5, long: 10.0 },
    },
  ],
};

test('autobahn: alle Abrufe ok mit Meldung', { skip: SKIP_MANIFEST('autobahn') }, () => {
  const tpl = templateOf('autobahn', '${cap}');
  const out = render(tpl, autobahnHandler({ 'A1:rw': A1_ROADWORKS }));
  assert.equal(out, 'A1: Baustelle Sperrung A1');
});

test('autobahn: alle Abrufe leer -> frei', { skip: SKIP_MANIFEST('autobahn') }, () => {
  const tpl = templateOf('autobahn', '${cap}');
  assert.equal(
    render(tpl, autobahnHandler()),
    'Im Umland ist aktuell nichts gemeldet - alle Heimautobahnen frei.',
  );
});

test('autobahn: fehlgeschlagene Abrufe (null) -> konnte nicht geprüft werden', { skip: SKIP_MANIFEST('autobahn') }, () => {
  const tpl = templateOf('autobahn', '${cap}');
  assert.equal(
    render(tpl, () => null),
    'Die Verkehrslage konnte für A1, A7, A20, A24, A25 nicht geprüft werden.',
  );
});

test('autobahn: Teilerfolg mit Fehler -> Meldung plus nicht geprüft', { skip: SKIP_MANIFEST('autobahn') }, () => {
  const tpl = templateOf('autobahn', '${cap}');
  const out = render(tpl, autobahnHandler({ 'A1:rw': A1_ROADWORKS, 'A7:rw': null }));
  assert.match(out, /A1: Baustelle Sperrung A1/);
  assert.match(out, /Für A7 konnte die Verkehrslage nicht geprüft werden\./);
  assert.equal(out.includes('frei'), false);
});

test('autobahn: args.road grenzt auch die Fehlermeldung ein', { skip: SKIP_MANIFEST('autobahn') }, () => {
  const tpl = templateOf('autobahn', '${cap}');
  const out = render(tpl, autobahnHandler({ 'A1:rw': A1_ROADWORKS, 'A7:rw': null }), { road: 'A7' });
  assert.equal(out, 'Die Verkehrslage konnte für A7 nicht geprüft werden.');
});

// ---- beispiel-http ----

interface RequestCall {
  name?: string;
  path?: string;
  opts?: Record<string, unknown>;
}

function requestStub(payload: unknown, calls: RequestCall[] = []): (name: string, path: string, opts?: Record<string, unknown>) => unknown {
  return (name, path, opts) => {
    calls.push({ name, path, opts });
    return payload;
  };
}

test('beispiel-http: meine_ip liest ip_addr über Verbindung ${cap}_ip', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_meine_ip');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ ip_addr: '203.0.113.5' }, calls));
  assert.equal(out, 'Deine öffentliche IP-Adresse ist 203.0.113.5.');
  assert.deepEqual(calls, [{ name: '${cap}_ip', path: '', opts: undefined }]);
  for (const payload of [null, {}, { ip_addr: '' }]) {
    assert.equal(
      render(tpl, () => null, {}, () => payload),
      'Die öffentliche IP-Adresse konnte ich gerade nicht ermitteln.'
    );
  }
});

test('beispiel-http: Luftqualitaet mit AQI und PM2,5', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_luftqualitaet');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ current: { european_aqi: 42, pm2_5: 12.3 } }, calls));
  assert.equal(out, 'Luftqualitaet (europaeischer AQI): 42; PM2,5: 12.3 µg/m³.');
  assert.equal(calls[0]?.name, '${cap}_luft');
  assert.equal(calls[0]?.path, '');
  assert.deepEqual(calls[0]?.opts, {
    query: { latitude: 53.5511, longitude: 9.9937, current: 'european_aqi,pm2_5' },
  });
});

test('beispiel-http: fehlendes pm2_5 erzeugt keine leere Einheit', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_luftqualitaet');
  for (const current of [{ european_aqi: 42 }, { european_aqi: 42, pm2_5: null }]) {
    const out = render(tpl, () => null, {}, () => ({ current }));
    assert.equal(out, 'Luftqualitaet (europaeischer AQI): 42.');
    assert.equal(out.includes('PM2,5'), false);
    assert.equal(out.includes('µg/m³'), false);
  }
});

test('beispiel-http: leerer/fehlerhafter Abruf -> Hinweis', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_luftqualitaet');
  for (const payload of [null, {}, { current: {} }]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Die Luftqualitaet konnte ich gerade nicht ermitteln.');
  }
});

test('beispiel-http: posts liest GET /posts?_limit=3 über ${cap}_api', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_posts');
  const calls: RequestCall[] = [];
  const posts = [
    { id: 1, title: 'Eins' },
    { id: 2, title: 'Zwei' },
    { id: 3, title: 'Drei' },
  ];
  const out = render(tpl, () => null, {}, requestStub(posts, calls));
  assert.equal(out, '1: Eins; 2: Zwei; 3: Drei');
  assert.deepEqual(calls, [{ name: '${cap}_api', path: '/posts', opts: { query: { _limit: 3 } } }]);
  for (const payload of [null, [], {}]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Keine Beitraege gefunden.');
  }
});

test('beispiel-http: neuer_post sendet POST /posts über dieselbe Verbindung', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_neuer_post');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, { title: 'Titel', body: 'Text' }, requestStub({ id: 101 }, calls));
  assert.equal(out, 'Demo-API hat Beitrag 101 angenommen (wird nicht gespeichert).');
  assert.deepEqual(calls, [
    {
      name: '${cap}_api',
      path: '/posts',
      opts: { method: 'POST', body: { title: 'Titel', body: 'Text', userId: 1 } },
    },
  ]);
  assert.equal(render(tpl, () => null, {}, () => null), 'Der Demo-Beitrag konnte nicht gesendet werden.');
});

test('beispiel-http: abruf gibt Antwort als Text zurück', { skip: SKIP_MANIFEST('beispiel-http') }, () => {
  const tpl = templateOf('beispiel-http', '${cap}_abruf');
  const calls: RequestCall[] = [];
  assert.equal(render(tpl, () => null, {}, requestStub('Hallo Welt', calls)), 'Hallo Welt');
  assert.deepEqual(calls, [{ name: '${cap}_url', path: '', opts: undefined }]);
  assert.equal(render(tpl, () => null, {}, () => ({ ok: true, n: 1 })), '{"ok":true,"n":1}');
  for (const payload of [null, '', undefined]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Der Abruf konnte gerade nicht ermittelt werden.');
  }
});

// ---- music-assistant/ma_players ----

function renderMaPlayers(raw: string | null): string {
  return renderMcp(templateOf('music-assistant', 'ma_players'), () => raw);
}

test('ma_players: normale Antwort mit zwei Spielern', { skip: SKIP_MANIFEST('music-assistant') }, () => {
  const raw = JSON.stringify([
    { player_id: 'Echo Wohnzimmer', name: 'Echo Wohnzimmer', state: 'playing', volume_level: 42, available: true },
    { player_id: '2050883107', name: 'Kueche', state: 'idle', volume_level: null, available: true },
  ]);
  assert.equal(
    renderMaPlayers(raw),
    'player_id=Echo Wohnzimmer | Echo Wohnzimmer | playing | vol=42\nplayer_id=2050883107 | Kueche | idle | vol=null',
  );
});

test('ma_players: leerer/fehlerhafter Abruf -> kein Player', { skip: SKIP_MANIFEST('music-assistant') }, () => {
  for (const raw of [null, '', '[]', '{"error":"boom"}', 'kein json']) {
    assert.equal(renderMaPlayers(raw), 'kein Player', `Antwort ${JSON.stringify(raw)}`);
  }
});

test('ma_players: inaktiver Spieler bleibt, HA-Kopie wird ausgeblendet', { skip: SKIP_MANIFEST('music-assistant') }, () => {
  const raw = JSON.stringify([
    { player_id: 'Echo Bad', name: 'Echo Bad', state: 'idle', volume_level: 0, available: false },
    { player_id: 'media_player.echo_bad', name: 'Echo Bad HA', state: 'idle', volume_level: 1, available: true },
  ]);
  assert.equal(renderMaPlayers(raw), 'player_id=Echo Bad | Echo Bad | idle | vol=0');
  assert.equal(
    renderMaPlayers(JSON.stringify([{ player_id: 'media_player.nur_ha', name: 'HA', state: 'idle' }])),
    'kein Player',
  );
});

test('ma_players: abweichende Formatierung, Feldreihenfolge und fehlende Felder', { skip: SKIP_MANIFEST('music-assistant') }, () => {
  const raw = `[
    {
      "name": "Wohnzimmer \\"Ost\\"",
      "state": "paused",
      "volume_level": 12.5,
      "available": false,
      "player_id": "abc-1"
    },
    {
      "player_id": "p2"
    }
  ]`;
  assert.equal(
    renderMaPlayers(raw),
    'player_id=abc-1 | Wohnzimmer "Ost" | paused | vol=12.5\nplayer_id=p2 | p2 | unbekannt | vol=null',
  );
});
