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
const SKIP_MANIFEST = (lang: string, pkg: string): string | false => {
  const file = resolve(ROOT, lang, pkg, 'manifest.json');
  return existsSync(file) ? false : `Paket ${lang}/${pkg} fehlt unter ${ROOT} (PACKAGES_DIR setzen)`;
};

const env = new nunjucks.Environment(null, { autoescape: false });

interface ManifestLike {
  params?: { key: string; default?: string }[];
  functions?: { name: string; template: string }[];
  servers?: { name?: string; transport?: string; command?: string; url?: string; env?: Record<string, string>; inventory_prompt?: string }[];
  allowTools?: string[];
}

function manifestOf(lang: string, pkg: string): ManifestLike {
  const file = resolve(ROOT, lang, pkg, 'manifest.json');
  return JSON.parse(readFileSync(file, 'utf8')) as ManifestLike;
}

function templateOf(lang: string, pkg: string, name: string): string {
  const raw = manifestOf(lang, pkg);
  const fn = raw.functions?.find((f) => f.name === name);
  assert.ok(fn, `${lang}/${pkg}: Funktion ${name} fehlt im Manifest`);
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

test('strompreis: Sommerdatum (CEST, UTC+2) rechnet Slot-Zeiten lokal', { skip: SKIP_MANIFEST('de', 'strompreis') }, () => {
  const tpl = templateOf('de', 'strompreis', '${cap}');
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

test('strompreis: Winterdatum (CET, UTC+1) rechnet Slot-Zeiten lokal', { skip: SKIP_MANIFEST('de', 'strompreis') }, () => {
  const tpl = templateOf('de', 'strompreis', '${cap}');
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

test('strompreis: leerer/fehlerhafter Abruf -> klare Meldung statt Exception', { skip: SKIP_MANIFEST('de', 'strompreis') }, () => {
  const tpl = templateOf('de', 'strompreis', '${cap}');
  const expected = 'Strompreis DE (aWATTar): der Preis ist gerade nicht abrufbar.';
  for (const payload of [null, {}, { data: [] }, { data: [{}] }]) {
    assert.equal(render(tpl, () => payload), expected, `payload=${JSON.stringify(payload)}`);
  }
});

// ---- victoriametrics-telegraf ----

function vmTemplate(): string {
  return templateOf('de', 'victoriametrics-telegraf', '${cap}')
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

test('victoriametrics: alle Metriken vorhanden', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const out = render(
    vmTemplate(),
    vmHandler({ cpu: '42.3', ram: '63.5', disk: '71.6', up: '216000' }),
  );
  assert.equal(out, '[VictoriaMetrics] hotel: CPU 42,3 %, RAM 63,5 %, Disk / 72 %, Uptime 2,5 Tage');
});

test('victoriametrics: leere/fehlerhafte Antworten -> keine Werte verfügbar', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
  const tpl = vmTemplate();
  const expected = '[VictoriaMetrics] hotel: keine Werte verfügbar.';
  for (const handler of [() => null, () => ({ status: 'error', data: { result: [] } }), vmHandler({ cpu: null, ram: null, disk: null, up: null })]) {
    assert.equal(render(tpl, handler), expected);
  }
});

test('victoriametrics: partielle Antwort nennt nur vorhandene Werte', { skip: SKIP_MANIFEST('de', 'victoriametrics-telegraf') }, () => {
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

test('autobahn: alle Abrufe ok mit Meldung', { skip: SKIP_MANIFEST('de', 'autobahn') }, () => {
  const tpl = templateOf('de', 'autobahn', '${cap}');
  const out = render(tpl, autobahnHandler({ 'A1:rw': A1_ROADWORKS }));
  assert.equal(out, 'A1: Baustelle Sperrung A1');
});

test('autobahn: alle Abrufe leer -> frei', { skip: SKIP_MANIFEST('de', 'autobahn') }, () => {
  const tpl = templateOf('de', 'autobahn', '${cap}');
  assert.equal(
    render(tpl, autobahnHandler()),
    'Im Umland ist aktuell nichts gemeldet - alle Heimautobahnen frei.',
  );
});

test('autobahn: fehlgeschlagene Abrufe (null) -> konnte nicht geprüft werden', { skip: SKIP_MANIFEST('de', 'autobahn') }, () => {
  const tpl = templateOf('de', 'autobahn', '${cap}');
  assert.equal(
    render(tpl, () => null),
    'Die Verkehrslage konnte für A1, A7, A20, A24, A25 nicht geprüft werden.',
  );
});

test('autobahn: Teilerfolg mit Fehler -> Meldung plus nicht geprüft', { skip: SKIP_MANIFEST('de', 'autobahn') }, () => {
  const tpl = templateOf('de', 'autobahn', '${cap}');
  const out = render(tpl, autobahnHandler({ 'A1:rw': A1_ROADWORKS, 'A7:rw': null }));
  assert.match(out, /A1: Baustelle Sperrung A1/);
  assert.match(out, /Für A7 konnte die Verkehrslage nicht geprüft werden\./);
  assert.equal(out.includes('frei'), false);
});

test('autobahn: args.road grenzt auch die Fehlermeldung ein', { skip: SKIP_MANIFEST('de', 'autobahn') }, () => {
  const tpl = templateOf('de', 'autobahn', '${cap}');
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

test('beispiel-http: meine_ip liest ip_addr über Verbindung ${cap}_ip', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_meine_ip');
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

test('beispiel-http: Luftqualitaet mit AQI und PM2,5', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_luftqualitaet');
  const calls: RequestCall[] = [];
  const out = render(tpl, () => null, {}, requestStub({ current: { european_aqi: 42, pm2_5: 12.3 } }, calls));
  assert.equal(out, 'Luftqualitaet (europaeischer AQI): 42; PM2,5: 12.3 µg/m³.');
  assert.equal(calls[0]?.name, '${cap}_luft');
  assert.equal(calls[0]?.path, '');
  assert.deepEqual(calls[0]?.opts, {
    query: { latitude: 53.5511, longitude: 9.9937, current: 'european_aqi,pm2_5' },
  });
});

test('beispiel-http: fehlendes pm2_5 erzeugt keine leere Einheit', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_luftqualitaet');
  for (const current of [{ european_aqi: 42 }, { european_aqi: 42, pm2_5: null }]) {
    const out = render(tpl, () => null, {}, () => ({ current }));
    assert.equal(out, 'Luftqualitaet (europaeischer AQI): 42.');
    assert.equal(out.includes('PM2,5'), false);
    assert.equal(out.includes('µg/m³'), false);
  }
});

test('beispiel-http: leerer/fehlerhafter Abruf -> Hinweis', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_luftqualitaet');
  for (const payload of [null, {}, { current: {} }]) {
    assert.equal(render(tpl, () => null, {}, () => payload), 'Die Luftqualitaet konnte ich gerade nicht ermitteln.');
  }
});

test('beispiel-http: posts liest GET /posts?_limit=3 über ${cap}_api', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_posts');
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

test('beispiel-http: neuer_post sendet POST /posts über dieselbe Verbindung', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_neuer_post');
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

test('beispiel-http: abruf gibt Antwort als Text zurück', { skip: SKIP_MANIFEST('de', 'beispiel-http') }, () => {
  const tpl = templateOf('de', 'beispiel-http', '${cap}_abruf');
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
  return renderMcp(templateOf('de', 'music-assistant', 'ma_players'), () => raw);
}

test('ma_players: normale Antwort mit zwei Spielern', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
  const raw = JSON.stringify([
    { player_id: 'Echo Wohnzimmer', name: 'Echo Wohnzimmer', state: 'playing', volume_level: 42, available: true },
    { player_id: '2050883107', name: 'Kueche', state: 'idle', volume_level: null, available: true },
  ]);
  assert.equal(
    renderMaPlayers(raw),
    'player_id=Echo Wohnzimmer | Echo Wohnzimmer | playing | vol=42\nplayer_id=2050883107 | Kueche | idle | vol=null',
  );
});

test('ma_players: leerer/fehlerhafter Abruf -> kein Player', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
  for (const raw of [null, '', '[]', '{"error":"boom"}', 'kein json']) {
    assert.equal(renderMaPlayers(raw), 'kein Player', `Antwort ${JSON.stringify(raw)}`);
  }
});

test('ma_players: inaktiver Spieler bleibt, HA-Kopie wird ausgeblendet', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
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

test('ma_players: abweichende Formatierung, Feldreihenfolge und fehlende Felder', { skip: SKIP_MANIFEST('de', 'music-assistant') }, () => {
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

// ---- open-meteo-wetter EN ----

const EN_WEATHER_SKIP = SKIP_MANIFEST('en', 'open-meteo-wetter');

function weatherTemplate(lang: string, overrides: Record<string, string> = {}): string {
  const raw = manifestOf(lang, 'open-meteo-wetter');
  const values: Record<string, string> = {};
  for (const p of raw.params ?? []) values[p.key] = p.default ?? '';
  Object.assign(values, overrides);
  let tpl = templateOf(lang, 'open-meteo-wetter', '${cap}_run');
  for (const [key, value] of Object.entries(values)) {
    tpl = tpl.split(`\${${key}}`).join(value);
  }
  assert.equal(/\$\{[a-z0-9_]+\}/i.test(tpl), false, 'unaufgeloester Platzhalter im Wetter-Template');
  return tpl;
}

const EN_WEATHER_FIXTURE = {
  current: {
    temperature_2m: 12.3,
    weather_code: 2,
    wind_speed_10m: 15,
    relative_humidity_2m: 65,
  },
  daily: {
    weather_code: [0, 77, 95],
    temperature_2m_max: [14.2, 10, 0],
    temperature_2m_min: [5.1, 3.5, -2.04],
    precipitation_probability_max: [20, 0, 80],
  },
};

const EN_WEATHER_OUTPUT = [
  'Current: 12.3 degrees, partly cloudy, wind 15 km/h, humidity 65 percent.',
  'Today: clear sky, 14.2 degrees during the day, 5.1 degrees at night, chance of rain 20 percent.',
  'Tomorrow: snow grains, 10 degrees during the day, 3.5 degrees at night, chance of rain 0 percent.',
  'Day after tomorrow: thunderstorm, 0 degrees during the day, -2 degrees at night, chance of rain 80 percent.',
  'Source: Open-Meteo.com (CC BY 4.0)',
].join('\n');

function enWeatherCurrent(code: number | null): unknown {
  return {
    current: {
      temperature_2m: 10,
      weather_code: code,
      wind_speed_10m: 1,
      relative_humidity_2m: 50,
    },
  };
}

test('open-meteo-wetter EN: 3 Tage englisch, Dezimalpunkt, Einheiten und Quelle am Ende', { skip: EN_WEATHER_SKIP }, () => {
  const out = render(weatherTemplate('en'), () => EN_WEATHER_FIXTURE);
  assert.equal(out, EN_WEATHER_OUTPUT);
  assert.doesNotMatch(out, /\d,\d/, 'kein Dezimalkomma');
  assert.match(out, /degrees/);
  assert.match(out, /percent/);
  assert.match(out, /km\/h/);
  assert.match(out, /^Today:/m);
  assert.match(out, /^Tomorrow:/m);
  assert.match(out, /^Day after tomorrow:/m);
  assert.equal(out.endsWith('Source: Open-Meteo.com (CC BY 4.0)'), true);
  assert.equal(out.split('\n').at(-1), 'Source: Open-Meteo.com (CC BY 4.0)');
});

test('open-meteo-wetter EN: forecast_days 1/2/3 und Klemmung 0/9/negativ/ungueltig', { skip: EN_WEATHER_SKIP }, () => {
  const cases: [string, string[]][] = [
    ['1', ['Today']],
    ['2', ['Today', 'Tomorrow']],
    ['3', ['Today', 'Tomorrow', 'Day after tomorrow']],
    ['0', ['Today']],
    ['9', ['Today', 'Tomorrow', 'Day after tomorrow']],
    ['-2', ['Today']],
    ['abc', ['Today']],
  ];
  for (const [days, expected] of cases) {
    const out = render(
      weatherTemplate('en', { forecast_days: days, attribution: '' }),
      () => EN_WEATHER_FIXTURE,
    );
    const labels = out.split('\n').map((line) => line.split(':')[0]);
    assert.deepEqual(labels, ['Current', ...expected], `forecast_days=${days}`);
  }
});

test('open-meteo-wetter EN: WMO-Codes englisch inkl. 77, Gewitter und unbekanntem Code', { skip: EN_WEATHER_SKIP }, () => {
  const samples: [number, string][] = [
    [0, 'clear sky'],
    [1, 'mainly clear'],
    [2, 'partly cloudy'],
    [3, 'overcast'],
    [45, 'fog'],
    [48, 'fog'],
    [51, 'drizzle'],
    [53, 'drizzle'],
    [55, 'drizzle'],
    [56, 'freezing drizzle'],
    [57, 'freezing drizzle'],
    [61, 'rain'],
    [63, 'rain'],
    [65, 'rain'],
    [66, 'freezing rain'],
    [67, 'freezing rain'],
    [71, 'snowfall'],
    [73, 'snowfall'],
    [75, 'snowfall'],
    [77, 'snow grains'],
    [80, 'rain showers'],
    [81, 'rain showers'],
    [82, 'rain showers'],
    [85, 'snow showers'],
    [86, 'snow showers'],
    [95, 'thunderstorm'],
    [96, 'thunderstorm with hail'],
    [97, 'thunderstorm with hail'],
    [99, 'thunderstorm with hail'],
    [42, 'changeable conditions'],
  ];
  for (const [code, label] of samples) {
    const out = render(
      weatherTemplate('en', { attribution: '', forecast_days: '1' }),
      () => enWeatherCurrent(code),
    );
    assert.equal(
      out,
      `Current: 10 degrees, ${label}, wind 1 km/h, humidity 50 percent.`,
      `WMO ${code}`,
    );
  }
});

test('open-meteo-wetter EN: 0 bleibt 0, null wird not available, fehlende Tagesdaten', { skip: EN_WEATHER_SKIP }, () => {
  const zero = render(
    weatherTemplate('en', { attribution: '', forecast_days: '1' }),
    () => ({
      current: { temperature_2m: 0, weather_code: 0, wind_speed_10m: 0, relative_humidity_2m: 0 },
      daily: {
        weather_code: [0],
        temperature_2m_max: [0],
        temperature_2m_min: [0],
        precipitation_probability_max: [0],
      },
    }),
  );
  assert.equal(
    zero,
    'Current: 0 degrees, clear sky, wind 0 km/h, humidity 0 percent.\n' +
      'Today: clear sky, 0 degrees during the day, 0 degrees at night, chance of rain 0 percent.',
  );

  const nulls = render(
    weatherTemplate('en', { attribution: '', forecast_days: '1' }),
    () => ({
      current: {
        temperature_2m: null,
        weather_code: null,
        wind_speed_10m: null,
        relative_humidity_2m: null,
      },
      daily: {
        weather_code: [null],
        temperature_2m_max: [null],
        temperature_2m_min: [null],
        precipitation_probability_max: [null],
      },
    }),
  );
  assert.equal(
    nulls,
    'Current: not available, not available, wind not available, humidity not available.\n' +
      'Today: not available, not available during the day, not available at night, chance of rain not available.',
  );

  const noDaily = render(
    weatherTemplate('en', { attribution: '', forecast_days: '3' }),
    () => ({
      current: { temperature_2m: 0, weather_code: 0, wind_speed_10m: 0, relative_humidity_2m: 0 },
    }),
  );
  assert.equal(noDaily, 'Current: 0 degrees, clear sky, wind 0 km/h, humidity 0 percent.');
});

test('open-meteo-wetter EN: fehlender current oder leerer Abruf -> englischer Fehlersatz ohne Attribution', { skip: EN_WEATHER_SKIP }, () => {
  const expected = "I couldn't retrieve the weather right now.";
  const payloads: unknown[] = [
    null,
    {},
    { daily: EN_WEATHER_FIXTURE.daily },
  ];
  for (const payload of payloads) {
    const out = render(weatherTemplate('en'), () => payload);
    assert.equal(out, expected, `payload=${JSON.stringify(payload)}`);
    assert.equal(out.includes('Source: Open-Meteo.com'), false, 'keine Attribution als Ersatz');
  }
});

test('open-meteo-wetter EN: leere Attribution erzeugt keine Quellenzeile oder Leerzeilen', { skip: EN_WEATHER_SKIP }, () => {
  const expected = EN_WEATHER_OUTPUT.split('\n').slice(0, -1).join('\n');
  for (const attribution of ['', '   ']) {
    const out = render(
      weatherTemplate('en', { attribution }),
      () => EN_WEATHER_FIXTURE,
    );
    assert.equal(out, expected, `attribution=${JSON.stringify(attribution)}`);
    assert.equal(out.includes('Source:'), false);
    assert.equal(out.includes('\n\n'), false);
    assert.equal(out.trim(), out);
  }
});

test('searxng EN: inventory_prompt englisch mit language "en", technische Namen unveraendert', {
  skip: SKIP_MANIFEST('en', 'searxng') || SKIP_MANIFEST('de', 'searxng'),
}, () => {
  const de = manifestOf('de', 'searxng');
  const en = manifestOf('en', 'searxng');
  assert.equal(en.servers?.length, de.servers?.length);
  const enServer = en.servers?.[0];
  const deServer = de.servers?.[0];
  assert.ok(enServer, 'EN-Server fehlt');
  assert.ok(deServer, 'DE-Server fehlt');
  assert.match(enServer?.inventory_prompt ?? '', /language "en"/);
  assert.equal((enServer?.inventory_prompt ?? '').includes('language "de"'), false);
  assert.equal(enServer?.name, deServer?.name);
  assert.equal(enServer?.transport, deServer?.transport);
  assert.equal(enServer?.command, deServer?.command);
  assert.equal(enServer?.url, deServer?.url);
  assert.deepEqual(Object.keys(enServer?.env ?? {}), Object.keys(deServer?.env ?? {}));
  assert.deepEqual(en.allowTools, de.allowTools);
});
