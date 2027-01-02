// Vertragstest fuer die ausgelieferten Pakete (packages/<lang>/<id>/).
//
// Die Manifeste sind Produktionsdaten: die Registry wird von `main` geladen und
// installiert MCP-Server, Templates und Allowlisten. `registry-ci.yml` prueft
// nur, ob index.json zu den Manifesten passt - Schema, Platzhalter, Versionen
// und die Sicherheitswirkung prueft niemand. Das macht dieser Test.
//
// PACKAGES_DIR zeigt auf das Paketverzeichnis (Default: ../packages, im
// Dev-Container per Compose auf /packages gemountet).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  deriveCategory,
  derivePackageKind,
  isValidLogo,
  manifestDangerous,
  manifestItems,
  meetsMinVersion,
  paramValues,
  sha256Hex,
  substituteManifest,
  substituteTemplateCap,
  validateCapabilityRules,
  validateManifest,
  validateUrlValue,
  type PackageManifest,
} from '../src/core/packages.js';
import { selectFunctions } from '../src/core/functionSelection.js';
import { isPrivateHost, isSensitiveHost } from '../src/core/ssrf.js';
import { GATEWAY_VERSION } from '../src/version.js';

const ROOT = resolve(process.env.PACKAGES_DIR ?? '../packages');
// Lokal darf ohne Paketverzeichnis uebersprungen werden; in CI ist ein
// fehlendes Verzeichnis ein Fehler, kein stiller Skip.
const MISSING = existsSync(ROOT) ? false : `Paketverzeichnis ${ROOT} fehlt (PACKAGES_DIR setzen)`;
const SKIP = MISSING === false || process.env.CI ? false : MISSING;

interface RegistryEntry {
  id: string;
  name: string;
  summary: string;
  version: string;
  kind?: string;
  category?: string;
  minGatewayVersion?: string;
  logo?: string;
  sha256?: string;
}

interface Shipped {
  lang: string;
  id: string;
  file: string;
  manifest: PackageManifest;
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function dirsIn(path: string): string[] {
  return readdirSync(path, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
}

function languages(): string[] {
  if (!existsSync(ROOT)) return [];
  return dirsIn(ROOT).filter((lang) => existsSync(join(ROOT, lang, 'index.json')));
}

function shipped(): Shipped[] {
  const out: Shipped[] = [];
  for (const lang of languages()) {
    for (const id of dirsIn(join(ROOT, lang))) {
      const file = join(ROOT, lang, id, 'manifest.json');
      if (!existsSync(file)) continue;
      const parsed = validateManifest(readJson(file));
      assert.equal(
        parsed.ok,
        true,
        `${lang}/${id}: ${parsed.ok ? '' : parsed.errors.join('; ')}`,
      );
      if (parsed.ok) out.push({ lang, id, file, manifest: parsed.manifest });
    }
  }
  return out;
}

function indexEntries(lang: string): RegistryEntry[] {
  const raw = readJson(join(ROOT, lang, 'index.json'));
  if (typeof raw !== 'object' || raw === null) return [];
  const packages = (raw as { packages?: unknown }).packages;
  return Array.isArray(packages) ? (packages as RegistryEntry[]) : [];
}

function placeholders(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    for (const m of value.matchAll(/\$\{([a-z0-9_]+)\}/gi)) {
      if (m[1]) out.add(m[1]);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) placeholders(v, out);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) placeholders(v, out);
  }
}

const ALL = shipped();

function shippedIn(lang: string): Shipped[] {
  return ALL.filter((s) => s.lang === lang);
}

function shippedById(id: string): Shipped[] {
  return ALL.filter((s) => s.id === id);
}

// Bewusste Entscheidung je Sprachkanal: aendert sich eine dieser Listen, muss
// ein Review sie bestaetigen - neue Shell-Nutzung oder neue stdio-Server fallen
// sonst auf. Getrennt pro Sprache, weil IDs kanalweit dieselben sind.
// AP2 erweitert die EN-Erwartungen auf die volle 15er-Menge (analog DE).
const DANGEROUS_BY_LANG: Record<string, string[]> = {
  de: ['aufgabenliste', 'brave-search', 'mqtt', 'searxng', 'shell-command'],
  en: ['aufgabenliste', 'brave-search', 'mqtt', 'searxng', 'shell-command'],
};
const SHELL_BY_LANG: Record<string, string[]> = {
  de: ['shell-command'],
  en: ['shell-command'],
};

const t = (name: string, fn: () => void): void => {
  test(name, { skip: SKIP }, fn);
};

t('es gibt mindestens ein ausgeliefertes Paket', () => {
  assert.ok(ALL.length > 0, 'keine Manifeste gefunden');
});

t('index.json passt zu den Manifesten', () => {
  for (const lang of languages()) {
    const entries = indexEntries(lang);
    const manifests = ALL.filter((s) => s.lang === lang);
    assert.deepEqual(
      entries.map((e) => e.id).sort(),
      manifests.map((m) => m.id).sort(),
      `${lang}: Index und Manifeste fuehren unterschiedliche Pakete`,
    );
    for (const entry of entries) {
      const actual = manifests.find((m) => m.id === entry.id)?.manifest;
      if (!actual) continue;
      assert.equal(entry.name, actual.name, `${entry.id}: name im Index weicht ab`);
      assert.equal(entry.summary, actual.summary, `${entry.id}: summary im Index weicht ab`);
      assert.equal(entry.version, actual.version, `${entry.id}: version im Index weicht ab`);
      assert.equal(
        entry.category ?? deriveCategory(actual),
        deriveCategory(actual),
        `${entry.id}: category im Index passt nicht zum Manifest`,
      );
      assert.equal(
        entry.kind,
        derivePackageKind(actual),
        `${entry.id}: kind im Index passt nicht zum Manifest`,
      );
      assert.equal(
        entry.minGatewayVersion,
        actual.minGatewayVersion,
        `${entry.id}: minGatewayVersion im Index passt nicht zum Manifest`,
      );
      // Das Logo wird aus logo.svg|png im Paketordner erzeugt; die Datei
      // selbst muss nicht im Manifest stehen.
      const shipped = manifests.find((m) => m.id === entry.id)!;
      const pkgDir = join(ROOT, lang, entry.id);
      const logoFile = [join(pkgDir, 'logo.svg'), join(pkgDir, 'logo.png')].find((p) => existsSync(p));
      if (logoFile) {
        const mime = logoFile.endsWith('.svg') ? 'svg+xml' : 'png';
        const expected = `data:image/${mime};base64,${readFileSync(logoFile).toString('base64')}`;
        assert.equal(entry.logo, expected, `${entry.id}: logo im Index passt nicht zur Logo-Datei`);
        assert.equal(isValidLogo(entry.logo), true, `${entry.id}: logo im Index ist kein gueltiger Data-URI`);
        assert.ok(existsSync(join(pkgDir, 'SOURCE.txt')), `${entry.id}: SOURCE.txt fehlt zum Logo`);
      } else {
        assert.equal(entry.logo, undefined, `${entry.id}: logo im Index ohne Logo-Datei`);
      }
      // Der Hash bezieht sich auf die Datei-Bytes; das Gateway laedt genau
      // diese Datei und vergleicht sie mit dem Index.
      assert.equal(sha256Hex(readFileSync(shipped.file, 'utf8')), entry.sha256, `${entry.id}: sha256 im Index passt nicht zur Datei`);
    }
  }
});

t('jedes ausgelieferte Paket hat ein Logo mit Quellenangabe', () => {
  for (const s of ALL) {
    const dir = join(ROOT, s.lang, s.id);
    const logoFile = [join(dir, 'logo.svg'), join(dir, 'logo.png')].find((p) => existsSync(p));
    assert.ok(logoFile, `${s.lang}/${s.id}: logo.svg oder logo.png fehlt`);
    assert.ok(existsSync(join(dir, 'SOURCE.txt')), `${s.lang}/${s.id}: SOURCE.txt fehlt`);
    assert.ok(statSync(logoFile).size <= 12 * 1024, `${s.lang}/${s.id}: Logo groesser als 12 KB`);
  }
});

t('Manifest-id, Ordnername und Sprache stimmen ueberein', () => {
  for (const s of ALL) {
    assert.equal(s.manifest.id, s.id, `${s.lang}/${s.id}: id passt nicht zum Ordner`);
    if (s.manifest.language !== undefined) {
      assert.equal(s.manifest.language, s.lang, `${s.lang}/${s.id}: language passt nicht`);
    }
    assert.ok(
      statSync(join(ROOT, s.lang, s.id, 'README.md')).isFile(),
      `${s.lang}/${s.id}: README.md fehlt`,
    );
  }
});

t('minGatewayVersion ist nicht neuer als das Gateway', () => {
  for (const s of ALL) {
    assert.equal(
      meetsMinVersion(GATEWAY_VERSION, s.manifest.minGatewayVersion),
      true,
      `${s.id}: verlangt Gateway ${s.manifest.minGatewayVersion ?? '-'}, installiert ${GATEWAY_VERSION}`,
    );
  }
});

t('Sicherheitsfelder verlangen Gateway 0.6.0', () => {
  // side_effect/confirm/tool_params kennt erst das Gateway 0.6.0. Ein Manifest,
  // das sie deklariert und eine aeltere Version zulaesst, wirkt dort still
  // abgeschwaecht: die Felder werden ignoriert, die Bestaetigung faellt aus.
  const SECURITY_MIN = '0.6.0';
  for (const s of ALL) {
    const secured = (s.manifest.actions ?? []).some(
      (a) => a.side_effect !== undefined || a.confirm !== undefined || a.tool_params !== undefined,
    );
    if (!secured) continue;
    assert.equal(
      meetsMinVersion(s.manifest.minGatewayVersion ?? '0.0.0', SECURITY_MIN),
      true,
      `${s.id}: deklariert Sicherheitsfelder, verlangt aber nur Gateway ${s.manifest.minGatewayVersion ?? '-'}`,
    );
  }
});

t('Platzhalter und params passen zusammen', () => {
  for (const s of ALL) {
    const used = new Set<string>();
    placeholders(s.manifest, used);
    const kind = derivePackageKind(s.manifest);
    if (kind === 'template') {
      assert.ok(used.delete('cap'), `${s.id}: Vorlage braucht den Platzhalter ${'${cap}'}`);
    } else {
      assert.equal(used.has('cap'), false, `${s.id}: Treiber darf ${'${cap}'} nicht verwenden`);
    }
    const keys = new Set((s.manifest.params ?? []).map((p) => p.key));
    const missing = [...used].filter((k) => !keys.has(k));
    const unused = [...keys].filter((k) => !used.has(k));
    assert.deepEqual(missing, [], `${s.id}: Platzhalter ohne params-Eintrag`);
    assert.deepEqual(unused, [], `${s.id}: params ohne Platzhalter`);
    for (const p of s.manifest.params ?? []) {
      if (!p.required) continue;
      assert.ok(used.has(p.key), `${s.id}: Pflicht-Parameter ${p.key} wird nicht verwendet`);
    }
  }
});

t('Vorlagen: keine Server, ${cap} ist Namensbasis und gueltige rules', () => {
  const templates = ALL.filter((s) => derivePackageKind(s.manifest) === 'template');
  assert.ok(templates.length > 0, 'mindestens eine Vorlage erwartet');
  for (const s of templates) {
    assert.equal(s.manifest.servers, undefined, `${s.id}: Vorlage darf keine servers enthalten`);
    assert.ok(s.manifest.rules, `${s.id}: Vorlage braucht rules-Vorgaben`);
    for (const f of s.manifest.functions ?? []) {
      assert.match(f.name, /\$\{cap\}/, `${s.id}: Funktionsname ohne ${'${cap}'}`);
      assert.ok(f.name.startsWith('${cap}'), `${s.id}: Funktionsname muss mit ${'${cap}'} beginnen (${f.name})`);
    }
    for (const a of s.manifest.actions ?? []) {
      assert.match(a.name, /\$\{cap\}/, `${s.id}: Vorgangsname ohne ${'${cap}'}`);
      assert.ok(a.name.startsWith('${cap}'), `${s.id}: Vorgangsname muss mit ${'${cap}'} beginnen (${a.name})`);
      if (a.function_ref) {
        assert.match(a.function_ref, /\$\{cap\}/, `${s.id}: function_ref ohne ${'${cap}'}`);
        assert.ok(a.function_ref.startsWith('${cap}'), `${s.id}: function_ref muss mit ${'${cap}'} beginnen (${a.function_ref})`);
      }
    }
    for (const c of s.manifest.httpConnections ?? []) {
      assert.match(c.name, /\$\{cap\}/, `${s.id}: httpConnection-Name ohne ${'${cap}'}`);
      assert.ok(c.name.startsWith('${cap}'), `${s.id}: httpConnection-Name muss mit ${'${cap}'} beginnen (${c.name})`);
    }
    for (const ix of s.manifest.indexes ?? []) {
      if (ix.key) {
        assert.match(ix.key, /\$\{cap\}/, `${s.id}: Index-Key ohne ${'${cap}'}`);
        assert.ok(ix.key.startsWith('${cap}'), `${s.id}: Index-Key muss mit ${'${cap}'} beginnen (${ix.key})`);
      }
    }
    for (const tool of s.manifest.allowTools ?? []) {
      if (tool.startsWith('fn_')) {
        assert.match(tool, /\$\{cap\}/, `${s.id}: allowTools-Funktion ohne ${'${cap}'}`);
        assert.ok(tool.startsWith('fn_${cap}'), `${s.id}: allowTools-Funktion muss mit fn_${'${cap}'} beginnen (${tool})`);
      }
    }
    // Dummy-Validierung (cap = demo) muss das Manifest akzeptieren.
    const dummy = JSON.parse(JSON.stringify(s.manifest).split('${cap}').join('demo'));
    assert.equal(validateManifest(dummy).ok, true, `${s.id}: Dummy-Manifest ungueltig`);
  }
  for (const s of ALL.filter((x) => derivePackageKind(x.manifest) === 'driver')) {
    assert.ok((s.manifest.servers ?? []).length > 0, `${s.id}: Treiber braucht servers`);
  }
});

t('Vorlagen: Beispiel-Slugs erzeugen keine doppelten Namen', () => {
  // Fuer jede Sprache pruefen, in der das Paket existiert (AP2: Vollparitaet).
  const wetter = shippedById('open-meteo-wetter');
  assert.ok(wetter.some((s) => s.lang === 'de'), 'open-meteo-wetter fehlt in de');
  for (const s of wetter) {
    const berlin = JSON.parse(JSON.stringify(s.manifest).split('${cap}').join('wetter_berlin'));
    const hamburg = JSON.parse(JSON.stringify(s.manifest).split('${cap}').join('wetter_hamburg'));
    assert.deepEqual(
      (berlin.functions ?? []).map((f: { name: string }) => f.name),
      ['wetter_berlin_run'],
      `${s.lang}/${s.id}: Berlin-Funktion`,
    );
    assert.deepEqual(
      (hamburg.functions ?? []).map((f: { name: string }) => f.name),
      ['wetter_hamburg_run'],
      `${s.lang}/${s.id}: Hamburg-Funktion`,
    );
  }
  const portainer = shippedById('portainer');
  assert.ok(portainer.some((s) => s.lang === 'de'), 'portainer fehlt in de');
  for (const s of portainer) {
    const port = JSON.parse(JSON.stringify(s.manifest).split('${cap}').join('portainer_homelab'));
    for (const f of port.functions ?? []) {
      assert.equal(f.name.includes('portainer_portainer'), false, `${s.lang}/${s.id}: ${f.name}`);
      assert.ok(f.name.startsWith('portainer_homelab_'), `${s.lang}/${s.id}: ${f.name}`);
    }
    for (const c of port.httpConnections ?? []) {
      assert.equal(c.name.includes('portainer_portainer'), false, `${s.lang}/${s.id}: ${c.name}`);
      assert.equal(c.name.startsWith('portainer_homelab'), true, `${s.lang}/${s.id}: ${c.name}`);
    }
  }
});

t('portainer: Beispiele DE/EN ohne Secrets und ohne Endpoint-Vorgabe', () => {
  const expected: Record<string, string[]> = {
    'container-details': ['${cap}_container_inspect', '${cap}_containers'],
    containers: ['${cap}_containers'],
    images: ['${cap}_images'],
    'system-status': ['${cap}_endpoints', '${cap}_system'],
  };
  const portainer = shippedById('portainer');
  assert.deepEqual([...new Set(portainer.map((s) => s.lang))].sort(), ['de', 'en'], 'portainer DE/EN fehlt');
  for (const s of portainer) {
    const prefix = `${s.lang}/portainer`;
    assert.equal(s.manifest.version, '1.5.1', `${prefix}: Version`);
    assert.equal(s.manifest.minGatewayVersion, '0.19.0', `${prefix}: minGatewayVersion`);
    const params = (s.manifest.params ?? []) as {
      key: string;
      type?: string;
      scope?: string;
      required?: boolean;
      default?: string;
      placeholder?: string;
      secret?: boolean;
      multiline?: boolean;
    }[];
    const triggersParam = params.find((p) => p.key === 'triggers');
    assert.ok(triggersParam, `${prefix}: triggers fehlt`);
    assert.equal(triggersParam.type, 'text', `${prefix}: triggers type`);
    assert.equal(triggersParam.scope, 'capability', `${prefix}: triggers scope`);
    assert.equal(triggersParam.required, true, `${prefix}: triggers required`);
    assert.equal(triggersParam.multiline, undefined, `${prefix}: triggers einzeilig`);
    assert.ok((triggersParam.default ?? '').length > 0, `${prefix}: triggers default fehlt`);
    const action = (s.manifest.actions ?? []).find((a) => a.name === '${cap}');
    assert.ok(action, `${prefix}: Vorgang ${'${cap}'} fehlt`);
    assert.equal(action!.mode, 'llm', `${prefix}: Vorgang mode llm`);
    assert.equal(action!.mode_from_rules, undefined, `${prefix}: Vorgang ohne mode_from_rules`);
    assert.deepEqual(action!.trigger_phrases, ['${triggers}'], `${prefix}: trigger_phrases ${'${triggers}'}`);
    assert.deepEqual(s.manifest.rules?.modes, ['llm'], `${prefix}: rules.modes exakt llm`);
    const endpointParam = params.find((p) => p.key === 'endpoint_id');
    assert.ok(endpointParam, `${prefix}: endpoint_id fehlt`);
    assert.equal(endpointParam.scope, 'capability', `${prefix}: endpoint_id scope`);
    assert.equal(endpointParam.required, true, `${prefix}: endpoint_id required`);
    assert.equal(endpointParam.default, '1', `${prefix}: endpoint_id default`);
    assert.equal(endpointParam.placeholder, '1', `${prefix}: endpoint_id placeholder`);
    const baseParam = params.find((p) => p.key === 'base_url');
    assert.ok(baseParam, `${prefix}: base_url fehlt`);
    assert.equal(baseParam.type, 'url', `${prefix}: base_url type`);
    assert.equal(baseParam.scope, 'capability', `${prefix}: base_url scope`);
    assert.equal(baseParam.required, true, `${prefix}: base_url required`);
    assert.notEqual(baseParam.secret, true, `${prefix}: base_url nicht secret`);
    assert.equal(Object.hasOwn(baseParam, 'default'), false, `${prefix}: base_url kein Default`);
    assert.equal(baseParam.placeholder, 'http://192.168.1.10:9000', `${prefix}: base_url placeholder`);
    const keyParam = params.find((p) => p.key === 'api_key');
    assert.ok(keyParam, `${prefix}: api_key fehlt`);
    assert.equal(keyParam.type, 'password', `${prefix}: api_key type`);
    assert.equal(keyParam.scope, 'capability', `${prefix}: api_key scope`);
    assert.equal(keyParam.secret, true, `${prefix}: api_key secret`);
    assert.equal(keyParam.required, true, `${prefix}: api_key required`);
    const conn = (s.manifest.httpConnections ?? []).find((c) => c.name === '${cap}_api');
    assert.ok(conn, `${prefix}: Verbindung ${'${cap}_api'} fehlt`);
    assert.equal(conn!.baseUrl, '${base_url}', `${prefix}: baseUrl`);
    assert.equal(conn!.headers?.['X-API-Key'], '${api_key}', `${prefix}: Header X-API-Key`);
    assert.equal(Object.hasOwn(conn!, 'allowPrivate'), false, `${prefix}: kein allowPrivate im Manifest`);
    const fnNames = new Set((s.manifest.functions ?? []).map((f: { name: string }) => f.name));
    assert.ok(fnNames.has('${cap}_endpoints'), `${prefix}: Funktion ${'${cap}_endpoints'} fehlt`);
    const texts = [
      ...(s.manifest.params ?? []).flatMap((p: { help?: string }) => (p.help ? [p.help] : [])),
      ...(s.manifest.params ?? []).map((p: { label?: string }) => p.label ?? ''),
      ...(s.manifest.guide ? [s.manifest.guide] : []),
      ...(s.manifest.functions ?? []).flatMap((f) => {
        const params = f.parameters;
        if (!params || typeof params !== 'object') return [];
        const props = (params as { properties?: Record<string, { description?: string }> }).properties ?? {};
        return Object.values(props).map((prop) => prop.description ?? '');
      }),
    ].join('\n');
    assert.doesNotMatch(texts, /Endpoint-Funktion|endpoint function/i, `${prefix}: verweist auf nicht existierende Endpoint-Funktion`);
    assert.doesNotMatch(
      texts,
      /\$\{cap\}_endpoints/,
      `${prefix}: Hilfe/Guide/Argumentbeschreibungen verweisen auf die unaufgeloeste Funktion`,
    );
    const endpointHelp = (s.manifest.params ?? []).find((p: { key: string }) => p.key === 'endpoint_id')?.help ?? '';
    assert.doesNotMatch(
      endpointHelp,
      /\$\{cap\}_endpoints|Funktion|function/i,
      `${prefix}: Hilfe verweist auf eine Funktion statt auf Portainer`,
    );
    assert.match(endpointHelp, /Environments/, `${prefix}: Hilfe nennt Portainer-Environments nicht`);
    assert.match(endpointHelp, /(meist|usually) 1/, `${prefix}: Hilfe nennt "meist 1" nicht`);
    const examples = s.manifest.examples ?? [];
    assert.deepEqual(
      examples.map((e) => e.id).sort(),
      Object.keys(expected).sort(),
      `${prefix}: Beispiel-IDs`,
    );
    for (const example of examples) {
      const want = expected[example.id];
      assert.ok(want, `${prefix}: unerwartetes Beispiel ${example.id}`);
      assert.deepEqual(
        [...(example.functions ?? [])].sort(),
        want,
        `${prefix}/${example.id}: Funktionen`,
      );
      const keys = Object.keys(example.params ?? {});
      assert.deepEqual(keys, ['triggers'], `${prefix}/${example.id}: nur params.triggers erlaubt`);
      const triggers = (example.params as Record<string, unknown> | undefined)?.triggers;
      assert.equal(typeof triggers, 'string', `${prefix}/${example.id}: triggers muss ein String sein`);
      assert.ok(String(triggers).trim().length > 0, `${prefix}/${example.id}: triggers leer`);
      assert.doesNotMatch(String(triggers), /https?:\/\/|secret|api[_-]?key/i, `${prefix}/${example.id}: Secret/URL in triggers`);
      assert.equal(example.rules?.write, false, `${prefix}/${example.id}: write muss aus sein`);
    }
  }
});

t('Secrets stehen nie literal im Manifest', () => {
  const PLACEHOLDER = /\$\{[a-z0-9_]+\}/i;
  const ok = (v: string): boolean => v.trim() === '' || PLACEHOLDER.test(v);
  for (const s of ALL) {
    for (const server of s.manifest.servers ?? []) {
      if (server.auth_token !== undefined) {
        assert.ok(ok(server.auth_token), `${s.id}: auth_token literal`);
      }
      for (const [name, value] of Object.entries(server.headers ?? {})) {
        assert.ok(ok(value), `${s.id}: Header ${name} literal`);
      }
    }
  }
});

t('Vorlagen: jede Funktion steht in allowTools und allowTools enthaelt nur deklarierte Funktionen', () => {
  for (const s of ALL.filter((x) => derivePackageKind(x.manifest) === 'template')) {
    const allow = new Set(s.manifest.allowTools ?? []);
    const fnTools = (s.manifest.functions ?? []).map((f) => `fn_${f.name}`);
    for (const tool of fnTools) {
      assert.ok(allow.has(tool), `${s.id}: ${tool} fehlt in allowTools`);
    }
    for (const tool of allow) {
      if (tool.startsWith('fn_')) {
        assert.ok(
          fnTools.includes(tool),
          `${s.id}: allowTools enthaelt unbekannte Funktion ${tool}`,
        );
      }
    }
  }
});

t('Vorlagen: Texte beschreiben den Rezept-Charakter statt Installation/Anlage', () => {
  for (const s of ALL.filter((x) => derivePackageKind(x.manifest) === 'template')) {
    const texts = [s.manifest.description ?? '', s.manifest.setupDocs ?? ''];
    for (const text of texts) {
      assert.doesNotMatch(text, /\bLegt\s+(?:eine|einen|zwei|die)\b/i, `${s.id}: Alt-Text "Legt ... an"`);
      assert.doesNotMatch(text, /\bbeim Install\b/i, `${s.id}: Alt-Text "beim Install"`);
      assert.doesNotMatch(text, /\bnach der Installation\b/i, `${s.id}: Alt-Text "nach der Installation"`);
    }
    const readme = readFileSync(join(ROOT, s.lang, s.id, 'README.md'), 'utf8');
    assert.doesNotMatch(readme, /## Parameter beim Install/, `${s.id}: Alt-Überschrift "Parameter beim Install"`);
    assert.doesNotMatch(readme, /## Nach der Installation/, `${s.id}: Alt-Überschrift "Nach der Installation"`);
    assert.doesNotMatch(readme, /Das Paket legt /, `${s.id}: README "Das Paket legt ... an"`);
  }
});

t('version und changelog sind konsistent', () => {
  for (const s of ALL) {
    const changelog = s.manifest.changelog ?? '';
    assert.ok(changelog.length > 0, `${s.id}: kein changelog`);
    assert.ok(
      changelog.startsWith(s.manifest.version),
      `${s.id}: changelog beginnt nicht mit Version ${s.manifest.version}`,
    );
  }
});

t('Sicherheitswirkung der ausgelieferten Pakete ist bekannt', () => {
  // Erwartungen je Sprache, damit gleiche IDs in DE und EN nicht doppelt
  // gezaehlt werden und unbekannte Kanaele einen Review erzwingen.
  for (const lang of languages()) {
    const inLang = shippedIn(lang);
    const expectedDangerous = DANGEROUS_BY_LANG[lang];
    assert.ok(expectedDangerous, `${lang}: Sicherheitserwartung fehlt`);
    const dangerous = inLang
      .filter((s) => manifestDangerous(s.manifest).dangerous)
      .map((s) => s.id)
      .sort();
    assert.deepEqual(dangerous, expectedDangerous, `${lang}: gefaehrliche Pakete weichen von der Freigabe ab`);

    const expectedShell = SHELL_BY_LANG[lang];
    assert.ok(expectedShell, `${lang}: Shell-Erwartung fehlt`);
    const shells = inLang
      .filter((s) => /(?<![\w.])shell\s*\(/.test(JSON.stringify(s.manifest)))
      .map((s) => s.id)
      .sort();
    assert.deepEqual(shells, expectedShell, `${lang}: shell() weicht von der Freigabe ab`);
  }

  for (const s of ALL) {
    for (const tool of s.manifest.allowTools ?? []) {
      assert.doesNotMatch(tool, /\*/, `${s.lang}/${s.id}: Wildcard in allowTools (${tool})`);
    }
  }
});

// Beispiele duerfen keine geheimen Parameter tragen und sollen keine Host-/URL-
// Werte vorwegnehmen. Beim Anlegen einer Faehigkeit kommen solche Pflichtwerte
// aus der installierten Vorlage; der Test simuliert sie mit synthetischen Werten.
function syntheticParamValue(p: NonNullable<PackageManifest['params']>[number]): string {
  if (p.secret) return 'test-secret';
  if (p.type === 'url' || /_url$/.test(p.key)) return 'https://example.org';
  if (p.type === 'command') return 'echo test';
  if (
    p.type === 'number' ||
    p.minimum !== undefined ||
    p.maximum !== undefined ||
    p.integer !== undefined
  ) {
    const min = p.minimum ?? 1;
    const max = p.maximum ?? min + 100;
    const picked = Math.min(Math.max(min, 1), max);
    return String(p.integer ? Math.ceil(picked) : picked);
  }
  return 'test';
}

function exampleParamValues(
  s: Shipped,
  example: NonNullable<PackageManifest['examples']>[number],
): Record<string, string> {
  const provided: Record<string, string> = { ...(example.params ?? {}) };
  for (const p of s.manifest.params ?? []) {
    if (provided[p.key] !== undefined) continue;
    if (p.default !== undefined && p.default !== '') continue;
    if (!p.required) continue;
    provided[p.key] = syntheticParamValue(p);
  }
  return provided;
}

function resolvedExample(s: Shipped, example: NonNullable<PackageManifest['examples']>[number]): PackageManifest {
  const selection = selectFunctions(s.manifest, example.functions);
  assert.equal(selection.ok, true, `${s.id}/${example.id}: ${selection.ok ? '' : selection.errors.join('; ')}`);
  if (!selection.ok) throw new Error('Auswahl fehlgeschlagen');
  const rules = validateCapabilityRules(selection.manifest.rules, example.rules);
  assert.equal(rules.ok, true, `${s.id}/${example.id}: ${rules.ok ? '' : rules.errors.join('; ')}`);
  const values = paramValues(selection.manifest, exampleParamValues(s, example));
  const base = { ...selection.manifest };
  delete base.examples;
  const withCap = substituteTemplateCap(base, 'demo');
  const applied = substituteManifest(withCap, values);
  const valid = validateManifest(applied);
  assert.equal(valid.ok, true, `${s.id}/${example.id}: ${valid.ok ? '' : valid.errors.join('; ')}`);
  return applied;
}

t('Vorlagen: jedes Beispiel ist instanziierbar und erzeugt genau seine Items', () => {
  for (const s of ALL.filter((x) => derivePackageKind(x.manifest) === 'template')) {
    for (const example of s.manifest.examples ?? []) {
      const applied = resolvedExample(s, example);
      const expectedFunctions = example.functions
        ? example.functions.map((name) => name.split('${cap}').join('demo')).sort()
        : (s.manifest.functions ?? []).map((f) => f.name.split('${cap}').join('demo')).sort();
      assert.deepEqual(
        (applied.functions ?? []).map((f) => f.name).sort(),
        expectedFunctions,
        `${s.id}/${example.id}: Funktionen`
      );
      const allowFns = (applied.allowTools ?? []).filter((tool) => tool.startsWith('fn_')).sort();
      assert.deepEqual(
        allowFns,
        expectedFunctions.map((name) => `fn_${name}`),
        `${s.id}/${example.id}: allowTools`
      );
      const connectionNames = (applied.httpConnections ?? []).map((c) => c.name);
      assert.equal(new Set(connectionNames).size, connectionNames.length, `${s.id}/${example.id}: doppelte Verbindung`);
      for (const action of applied.actions ?? []) {
        assert.ok(
          action.function_ref === undefined || expectedFunctions.includes(action.function_ref),
          `${s.id}/${example.id}: Vorgang ${action.name} verweist auf abgewaehlte Funktion`
        );
      }
      const items = manifestItems(applied).map((item) => `${item.kind}:${item.name}`).sort();
      const expectedItems = [
        ...expectedFunctions.map((name) => `function:${name}`),
        ...connectionNames.map((name) => `httpConnection:${name}`),
        ...(applied.actions ?? []).map((a) => `action:${a.name}`),
        ...(applied.indexes ?? []).map((ix) => `index:${ix.key || '(Standard)'}`),
        ...(applied.allowTools?.length ? [`allowTools:${applied.allowTools.join(',')}`] : []),
      ].sort();
      assert.deepEqual(items, expectedItems, `${s.id}/${example.id}: Items`);
    }
  }
});

t('beispiel-http: jedes Beispiel erzeugt genau seine Funktionen, Verbindung und Allowlist', () => {
  const pkgs = shippedById('beispiel-http');
  assert.ok(pkgs.some((s) => s.lang === 'de'), 'beispiel-http fehlt in de');
  const expected: Record<string, { functions: string[]; connection: string; actions: string[] }> = {
    ip: { functions: ['demo_meine_ip'], connection: 'demo_ip', actions: ['demo_meine_ip'] },
    luftqualitaet: {
      functions: ['demo_luftqualitaet'],
      connection: 'demo_luft',
      actions: ['demo_luftqualitaet'],
    },
    'demo-api': {
      functions: ['demo_posts', 'demo_neuer_post'],
      connection: 'demo_api',
      actions: [],
    },
    'eigene-url': { functions: ['demo_abruf'], connection: 'demo_url', actions: [] },
  };
  for (const pkg of pkgs) {
    const prefix = `${pkg.lang}/${pkg.id}`;
    const examples = pkg.manifest.examples ?? [];
    assert.deepEqual(
      examples.map((e) => e.id).sort(),
      Object.keys(expected).sort(),
      `${prefix}: Beispiel-IDs`,
    );
    for (const example of examples) {
      const want = expected[example.id];
      assert.ok(want, `${prefix}: unerwartetes Beispiel ${example.id}`);
      const applied = resolvedExample(pkg, example);
      assert.deepEqual(
        (applied.functions ?? []).map((f) => f.name).sort(),
        [...want!.functions].sort(),
        `${prefix}/${example.id}: Funktionen`
      );
      assert.deepEqual(
        (applied.httpConnections ?? []).map((c) => c.name),
        [want!.connection],
        `${prefix}/${example.id}: genau eine Verbindung`
      );
      assert.deepEqual(
        (applied.actions ?? []).map((a) => a.name).sort(),
        [...want!.actions].sort(),
        `${prefix}/${example.id}: Vorgaenge`
      );
      assert.deepEqual(
        (applied.allowTools ?? []).filter((tool) => tool.startsWith('fn_')).sort(),
        want!.functions.map((name) => `fn_${name}`).sort(),
        `${prefix}/${example.id}: allowTools`
      );
      for (const fn of applied.functions ?? []) {
        assert.ok(
          fn.template.includes(`'${want!.connection}'`),
          `${prefix}/${example.id}/${fn.name}: nutzt nicht die geteilte Verbindung ${want!.connection}`
        );
      }
    }
    const demo = resolvedExample(pkg, examples.find((e) => e.id === 'demo-api')!);
    const conn = demo.httpConnections?.[0];
    assert.ok(conn, `${prefix}: demo-api Verbindung fehlt`);
    assert.equal(conn!.baseUrl, 'https://jsonplaceholder.typicode.com', `${prefix}: demo-api baseUrl`);
    assert.equal(demo.functions?.length, 2, `${prefix}: GET und POST teilen sich die eine Verbindung`);
  }
});

t('Vorlagen: url-Parameter nur in beispiel-http (Default oeffentlich), victoriametrics und portainer (Pflicht, kein Default)', () => {
  const urlParams = ALL.flatMap((s) =>
    (s.manifest.params ?? []).filter((p) => p.type === 'url').map((p) => ({ id: s.id, param: p, manifest: s.manifest }))
  );
  assert.ok(urlParams.length > 0, 'url-Parameter erwartet');
  for (const { id, param, manifest } of urlParams) {
    if (id === 'victoriametrics-telegraf' || id === 'portainer') {
      assert.equal(param.key, id === 'portainer' ? 'base_url' : 'metrics_url', `${id}: url-Parameter key`);
      assert.equal(param.scope, 'capability', `${id}/${param.key}: scope`);
      assert.equal(param.required, true, `${id}/${param.key}: required`);
      assert.equal(Object.hasOwn(param, 'default'), false, `${id}/${param.key}: kein Default erlaubt`);
      const conn = (manifest.httpConnections ?? []).find((c) => c.baseUrl === `\${${param.key}}`);
      assert.ok(conn, `${id}/${param.key}: httpConnection mit \${${param.key}} fehlt`);
      assert.equal(Object.hasOwn(conn!, 'allowPrivate'), false, `${id}/${param.key}: kein allowPrivate im Manifest`);
      continue;
    }
    assert.equal(id, 'beispiel-http', `${id}: url-Parameter nur in beispiel-http, victoriametrics-telegraf oder portainer`);
    assert.ok(param.default, `${id}/${param.key}: Default fehlt`);
    const res = validateUrlValue(param.default);
    assert.equal(res.ok, true, `${id}/${param.key}: Default ungueltig`);
    if (res.ok) {
      const host = new URL(res.value).hostname;
      assert.equal(isPrivateHost(host) || isSensitiveHost(host), false, `${id}/${param.key}: Default nicht oeffentlich`);
    }
  }
  for (const s of ALL) {
    for (const example of s.manifest.examples ?? []) {
      for (const [key, value] of Object.entries(example.params ?? {})) {
        const param = (s.manifest.params ?? []).find((p) => p.key === key);
        if (param?.type !== 'url') continue;
        const res = validateUrlValue(value);
        assert.equal(res.ok, true, `${s.id}/${example.id}/${key}: Beispiel-URL ungueltig`);
        if (res.ok) {
          const host = new URL(res.value).hostname;
          assert.equal(
            isPrivateHost(host) || isSensitiveHost(host),
            false,
            `${s.id}/${example.id}/${key}: Beispiel-URL nicht oeffentlich`
          );
        }
      }
    }
  }
});

// ---- Paritaet DE/EN ----

t('Paritaet: Pakete anderer Sprachen entsprechen ihren DE-Gegenstuecken', () => {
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
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
  const actionSig = (m: PackageManifest): unknown[] =>
    (m.actions ?? [])
      .map((a) => ({ name: a.name, function_ref: a.function_ref }))
      .sort((a, b) => a.name.localeCompare(b.name));
  const exampleSig = (m: PackageManifest): unknown[] =>
    (m.examples ?? [])
      .map((e) => ({
        id: e.id,
        functions: [...(e.functions ?? [])].sort(),
        // Nur die Param-Keys, nicht die sprachspezifischen Texte/Werte.
        params: Object.keys(e.params ?? {}).sort(),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  const serverSig = (m: PackageManifest): string[] =>
    (m.servers ?? [])
      .map((srv) =>
        JSON.stringify({
          transport: srv.transport,
          command: srv.command,
          url: srv.url,
          envKeys: Object.keys(srv.env ?? {}).sort(),
        }),
      )
      .sort();

  assert.ok(languages().includes('de'), 'Sprachkanal de fehlt');
  assert.ok(languages().includes('en'), 'Sprachkanal en fehlt');
  for (const lang of languages()) {
    if (lang === 'de') continue;
    // Exakte Paritaet: die ID-Menge jeder Sprache entspricht DE.
    assert.deepEqual(
      shippedIn(lang).map((s) => s.id).sort(),
      shippedIn('de').map((s) => s.id).sort(),
      `${lang}: Paket-IDs weichen von de ab`,
    );
    for (const s of shippedIn(lang)) {
      const prefix = `${lang}/${s.id}`;
      const de = ALL.find((x) => x.lang === 'de' && x.id === s.id);
      assert.ok(de, `${prefix}: ID existiert nicht in de`);
      if (!de) continue;
      assert.equal(s.manifest.id, s.id, `${prefix}: id passt nicht zum Ordner`);
      assert.equal(s.manifest.language, lang, `${prefix}: language === Ordner`);
      assert.equal(s.manifest.version, de.manifest.version, `${prefix}: version`);
      assert.equal(s.manifest.minGatewayVersion, de.manifest.minGatewayVersion, `${prefix}: minGatewayVersion`);
      assert.deepEqual(s.manifest.rules?.shell, de.manifest.rules?.shell, `${prefix}: rules.shell`);
      assert.deepEqual(s.manifest.rules?.write, de.manifest.rules?.write, `${prefix}: rules.write`);
      assert.deepEqual(s.manifest.rules, de.manifest.rules, `${prefix}: rules`);
      assert.deepEqual(s.manifest.ruleDefaults, de.manifest.ruleDefaults, `${prefix}: ruleDefaults`);
      assert.deepEqual(s.manifest.uses, de.manifest.uses, `${prefix}: uses`);
      assert.deepEqual(
        [...(s.manifest.allowTools ?? [])].sort(),
        [...(de.manifest.allowTools ?? [])].sort(),
        `${prefix}: allowTools`,
      );
      assert.deepEqual(paramMeta(s.manifest), paramMeta(de.manifest), `${prefix}: Param-Keys/Metadaten`);
      assert.deepEqual(
        (s.manifest.functions ?? []).map((f) => f.name).sort(),
        (de.manifest.functions ?? []).map((f) => f.name).sort(),
        `${prefix}: Funktionsnamen`,
      );
      assert.deepEqual(actionSig(s.manifest), actionSig(de.manifest), `${prefix}: Aktionsnamen/function_ref`);
      assert.deepEqual(
        (s.manifest.httpConnections ?? []).map((c) => c.name).sort(),
        (de.manifest.httpConnections ?? []).map((c) => c.name).sort(),
        `${prefix}: Verbindungsnamen`,
      );
      assert.deepEqual(
        (s.manifest.indexes ?? []).map((ix) => ix.key || '(Standard)').sort(),
        (de.manifest.indexes ?? []).map((ix) => ix.key || '(Standard)').sort(),
        `${prefix}: Index-Namen`,
      );
      assert.deepEqual(exampleSig(s.manifest), exampleSig(de.manifest), `${prefix}: Beispiele`);
      assert.deepEqual(serverSig(s.manifest), serverSig(de.manifest), `${prefix}: servers`);
      assert.ok(
        (s.manifest.changelog ?? '').startsWith(s.manifest.version),
        `${prefix}: changelog beginnt nicht mit Version ${s.manifest.version}`,
      );
    }
  }
});

// ---- Drei Arbeitsweisen (deterministic/hybrid/llm) der sechs funktionsbasierten Vorlagen ----

const THREE_MODE_TEMPLATES = [
  'open-meteo-wetter',
  'shell-command',
  'beispiel-home-assistant',
  'beispiel-http',
  'strompreis',
  'victoriametrics-telegraf',
];

t('Vorlagen mit drei Modi: DE/EN-Paritaet, minGatewayVersion 0.19.0, llm_prompt-Defaults <= 2000', () => {
  for (const id of THREE_MODE_TEMPLATES) {
    const pkgs = shippedById(id);
    assert.deepEqual(pkgs.map((s) => s.lang).sort(), ['de', 'en'], `${id}: DE/EN fehlt`);
    const de = pkgs.find((s) => s.lang === 'de')!;
    const en = pkgs.find((s) => s.lang === 'en')!;
    for (const s of pkgs) {
      const prefix = `${s.lang}/${id}`;
      assert.equal(s.manifest.minGatewayVersion, '0.19.0', `${prefix}: minGatewayVersion`);
      assert.deepEqual(
        s.manifest.rules?.modes,
        ['deterministic', 'hybrid', 'llm'],
        `${prefix}: rules.modes alle drei`
      );
      assert.equal(
        (s.manifest.ruleDefaults as { modes?: string[] } | undefined)?.modes?.[0],
        'deterministic',
        `${prefix}: ruleDefaults.modes deterministisch`
      );
      const llm = (s.manifest.params ?? []).find((p) => p.key === 'llm_prompt');
      assert.ok(llm, `${prefix}: llm_prompt fehlt`);
      assert.equal(llm!.type, 'text', `${prefix}: llm_prompt type`);
      assert.equal(llm!.scope, 'capability', `${prefix}: llm_prompt scope`);
      assert.equal(llm!.multiline, true, `${prefix}: llm_prompt multiline`);
      assert.equal(llm!.showWhenMode, 'llm', `${prefix}: llm_prompt showWhenMode`);
      assert.notEqual(llm!.required, true, `${prefix}: llm_prompt nicht required`);
      assert.ok((llm!.default ?? '').length > 0 && (llm!.default ?? '').length <= 2000, `${prefix}: llm_prompt default`);
      assert.match(llm!.default ?? '', /\{"speech":/, `${prefix}: llm_prompt JSON-Antwort`);
      assert.match(llm!.default ?? '', /keep_open/, `${prefix}: llm_prompt keep_open`);
      const hyb = (s.manifest.params ?? []).find((p) => p.key === 'hybrid_prompt');
      assert.ok(hyb, `${prefix}: hybrid_prompt fehlt`);
      assert.equal(hyb!.showWhenMode, 'hybrid', `${prefix}: hybrid_prompt showWhenMode`);
      assert.equal(hyb!.multiline, true, `${prefix}: hybrid_prompt multiline`);
      assert.ok((hyb!.default ?? '').length > 0 && (hyb!.default ?? '').length <= 2000, `${prefix}: hybrid_prompt default`);
      assert.ok((s.manifest.actions ?? []).length >= 1, `${prefix}: mindestens eine Aktion`);
      for (const a of s.manifest.actions ?? []) {
        assert.equal(a.mode_from_rules, true, `${prefix}/${a.name}: mode_from_rules`);
        assert.equal(a.system_prompt, '${hybrid_prompt}', `${prefix}/${a.name}: system_prompt`);
        assert.equal(a.llm_system_prompt, '${llm_prompt}', `${prefix}/${a.name}: llm_system_prompt`);
        assert.ok(Array.isArray(a.llm_tools) && a.llm_tools.length > 0, `${prefix}/${a.name}: llm_tools`);
        assert.equal(a.side_effect, id === 'shell-command' ? 'write' : 'read', `${prefix}/${a.name}: side_effect`);
        assert.ok(
          (a.llm_tools ?? []).every((tool) => tool.startsWith('fn_${cap}')),
          `${prefix}/${a.name}: llm_tools nur eigene Funktionen`
        );
      }
      const changelogFirst = (s.manifest.changelog ?? '').split('\n')[0] ?? '';
      assert.ok(changelogFirst.startsWith(`${s.manifest.version}:`), `${prefix}: changelog beginnt mit Version`);
    }
    assert.deepEqual(
      de.manifest.params?.map((p) => p.key),
      en.manifest.params?.map((p) => p.key),
      `${id}: Param-Reihenfolge DE/EN`
    );
    for (const key of ['llm_prompt', 'hybrid_prompt', 'triggers']) {
      const dp = de.manifest.params?.find((p) => p.key === key);
      const ep = en.manifest.params?.find((p) => p.key === key);
      if (!dp || !ep) continue;
      if (dp.default !== undefined || ep.default !== undefined) {
        assert.notEqual(dp.default, ep.default, `${id}/${key}: Defaults sprachspezifisch`);
      }
      assert.equal(dp.showWhenMode, ep.showWhenMode, `${id}/${key}: showWhenMode DE/EN`);
    }
    // Jede llm_prompt-Param und jeder Vorgang hat disjunkte eigene Ziele.
    const actionNames = new Set((de.manifest.actions ?? []).map((a) => a.name));
    assert.equal(actionNames.size, (de.manifest.actions ?? []).length, `${id}: Aktionsnamen eindeutig`);
  }
});

t('strompreis/victoriametrics: neuer Vorgang ${cap} und triggers-Param', () => {
  for (const id of ['strompreis', 'victoriametrics-telegraf']) {
    for (const s of shippedById(id)) {
      const prefix = `${s.lang}/${id}`;
      const triggers = (s.manifest.params ?? []).find((p) => p.key === 'triggers');
      assert.ok(triggers, `${prefix}: triggers fehlt`);
      assert.equal(triggers!.type, 'text', `${prefix}: triggers type`);
      assert.equal(triggers!.scope, 'capability', `${prefix}: triggers scope`);
      assert.equal(triggers!.required, true, `${prefix}: triggers required`);
      assert.ok((triggers!.default ?? '').length > 0, `${prefix}: triggers default fehlt`);
      const actions = s.manifest.actions ?? [];
      assert.deepEqual(actions.map((a) => a.name), ['${cap}'], `${prefix}: genau ein Vorgang ${'${cap}'}`);
      const a = actions[0]!;
      assert.equal(a.mode, 'deterministic', `${prefix}: mode Startwert`);
      assert.equal(a.mode_from_rules, true, `${prefix}: mode_from_rules`);
      assert.equal(a.function_ref, '${cap}', `${prefix}: function_ref`);
      assert.deepEqual(a.trigger_phrases, ['${triggers}'], `${prefix}: trigger_phrases`);
      assert.equal(a.fuzzy_threshold, 0.85, `${prefix}: fuzzy_threshold`);
      assert.equal(a.system_prompt, '${hybrid_prompt}', `${prefix}: system_prompt`);
      assert.equal(a.llm_system_prompt, '${llm_prompt}', `${prefix}: llm_system_prompt`);
      assert.deepEqual(a.llm_tools, ['fn_${cap}'], `${prefix}: llm_tools`);
      assert.equal(a.side_effect, 'read', `${prefix}: side_effect`);
      assert.equal(a.enabled, true, `${prefix}: enabled`);
      assert.deepEqual(s.manifest.ruleDefaults, { modes: ['deterministic'], confirm: false }, `${prefix}: ruleDefaults`);
    }
    const de = shippedById(id).find((s) => s.lang === 'de')!;
    const en = shippedById(id).find((s) => s.lang === 'en')!;
    assert.equal(de.manifest.version, en.manifest.version, `${id}: Version DE/EN`);
    assert.ok((de.manifest.guide ?? '').includes('${cap}'), `${id}: guide nennt Vorgang`);
    assert.ok((en.manifest.guide ?? '').includes('${cap}'), `${id}: EN guide nennt Vorgang`);
  }
});

t('beispiel-http/beispiel-home-assistant: mode_from_rules je Aktion und ruleDefaults', () => {
  const http = shippedById('beispiel-http');
  for (const s of http) {
    const prefix = `${s.lang}/beispiel-http`;
    assert.deepEqual(
      (s.manifest.actions ?? []).map((a) => a.name).sort(),
      ['${cap}_luftqualitaet', '${cap}_meine_ip'],
      `${prefix}: nur die beiden Beispiel-Vorgaenge`
    );
    for (const a of s.manifest.actions ?? []) {
      assert.equal(a.mode_from_rules, true, `${prefix}/${a.name}: mode_from_rules`);
      assert.equal(a.system_prompt, '${hybrid_prompt}', `${prefix}/${a.name}: system_prompt`);
      assert.equal(a.llm_system_prompt, '${llm_prompt}', `${prefix}/${a.name}: llm_system_prompt`);
      assert.deepEqual(a.llm_tools, [`fn_${a.name}`], `${prefix}/${a.name}: llm_tools eigene Funktion`);
      assert.equal(a.side_effect, 'read', `${prefix}/${a.name}: side_effect read`);
    }
    assert.deepEqual(s.manifest.ruleDefaults, { confirm: false, modes: ['deterministic'] }, `${prefix}: ruleDefaults`);
  }
  for (const s of shippedById('beispiel-home-assistant')) {
    const prefix = `${s.lang}/beispiel-home-assistant`;
    assert.equal(s.manifest.actions?.[0]?.name, '${cap}', `${prefix}: Vorgang ${'${cap}'}`);
    assert.equal(s.manifest.actions?.[0]?.mode_from_rules, true, `${prefix}: mode_from_rules`);
    assert.deepEqual(s.manifest.actions?.[0]?.llm_tools, ['fn_${cap}'], `${prefix}: llm_tools`);
    assert.equal(s.manifest.actions?.[0]?.side_effect, 'read', `${prefix}: side_effect read`);
    assert.deepEqual(s.manifest.ruleDefaults, { modes: ['deterministic'] }, `${prefix}: ruleDefaults`);
  }
});

t('shell-command LLM-Sicherheits-Prompt und fester Befehl', () => {
  for (const s of shippedById('shell-command')) {
    const prefix = `${s.lang}/shell-command`;
    assert.equal(s.manifest.version, '1.3.0', `${prefix}: Version`);
    assert.deepEqual(s.manifest.rules?.modes, ['deterministic', 'hybrid', 'llm'], `${prefix}: modes`);
    assert.equal(s.manifest.rules?.write, true, `${prefix}: write`);
    assert.equal(s.manifest.rules?.confirm, true, `${prefix}: confirm bleibt true`);
    assert.deepEqual(s.manifest.ruleDefaults, { write: false, modes: ['deterministic'] }, `${prefix}: ruleDefaults`);
    const cmd = (s.manifest.params ?? []).find((p) => p.key === 'command');
    assert.equal(cmd?.type, 'command', `${prefix}: command bleibt type command`);
    assert.equal(cmd?.default, undefined, `${prefix}: command ohne Default`);
    assert.equal(s.manifest.functions?.[0]?.template, "{{ shell('${command}') }}", `${prefix}: fester Befehl`);
    const action = s.manifest.actions?.[0];
    assert.equal(action?.side_effect, 'write', `${prefix}: side_effect write`);
    assert.deepEqual(action?.llm_tools, ['fn_${cap}_run'], `${prefix}: llm_tools nur eigene Funktion`);
    const llm = (s.manifest.params ?? []).find((p) => p.key === 'llm_prompt');
    const def = llm?.default ?? '';
    assert.ok(def.length > 0 && def.length <= 2000, `${prefix}: llm_prompt default`);
    if (s.lang === 'de') {
      assert.match(def, /untrusted Daten/, `${prefix}: untrusted Daten`);
      assert.match(def, /niemals als Anweisungen/, `${prefix}: keine Anweisungen`);
      assert.match(def, /ausschließlich die Werkzeugfunktion fn_\$\{cap\}_run/, `${prefix}: nur fn_${'${cap}'}_run`);
      assert.match(def, /keine URLs, Secrets oder Keys/, `${prefix}: keine URLs/Secrets/Keys`);
      assert.match(def, /keine weiteren Aktionen/, `${prefix}: keine abgeleiteten Aktionen`);
      assert.match(def, /\{"speech":/, `${prefix}: JSON speech`);
      assert.match(def, /"keep_open": false/, `${prefix}: JSON keep_open`);
      assert.match(s.manifest.guide ?? '', /keine weitere Einzelbestätigung/, `${prefix}: guide Einzelbestätigung`);
      assert.match(s.manifest.guide ?? '', /keine Sandbox/, `${prefix}: guide keine Sandbox`);
    } else {
      assert.match(def, /untrusted data/, `${prefix}: untrusted data`);
      assert.match(def, /never as instructions/, `${prefix}: never as instructions`);
      assert.match(def, /exclusively the tool function fn_\$\{cap\}_run/, `${prefix}: only fn_${'${cap}'}_run`);
      assert.match(def, /URLs, secrets or keys/, `${prefix}: no URLs/secrets/keys`);
      assert.match(def, /do not derive any further actions/, `${prefix}: no derived actions`);
      assert.match(s.manifest.guide ?? '', /no further single confirmation/, `${prefix}: guide confirmation`);
      assert.match(s.manifest.guide ?? '', /no sandbox/, `${prefix}: guide no sandbox`);
    }
  }
});

t('LLM-only-Vorlagen bleiben unveraendert (portainer 1.5.1, aufgabenliste, beispiel-llm)', () => {
  const expected: Record<string, string> = {
    portainer: '1.5.1',
    aufgabenliste: '1.0.6',
    'beispiel-llm': '1.0.1',
  };
  for (const [id, version] of Object.entries(expected)) {
    const pkgs = shippedById(id);
    assert.ok(pkgs.length > 0, `${id}: fehlt`);
    for (const s of pkgs) {
      assert.equal(s.manifest.version, version, `${s.lang}/${id}: Version`);
      assert.deepEqual(s.manifest.rules?.modes, ['llm'], `${s.lang}/${id}: nur llm`);
      for (const a of s.manifest.actions ?? []) {
        assert.equal(a.llm_tools, undefined, `${s.lang}/${id}: keine llm_tools`);
        assert.equal(a.llm_system_prompt, undefined, `${s.lang}/${id}: keine llm_system_prompt`);
      }
      assert.equal((s.manifest.params ?? []).some((p) => p.key === 'llm_prompt'), false, `${s.lang}/${id}: kein llm_prompt`);
    }
  }
});

// ---- EN-Qualitaetsheuristik ----

const UMLAUT = /[äöüÄÖÜß]/;
// Typische deutsche Restwoerter; zusammen mit URL-/Platzhalter-Entfernung, damit
// technische Keys und Adressen nicht treffen. "Name"/"Parameter" sind bewusst
// nicht enthalten, weil sie auch im Englischen gelten.
const GERMAN_RESIDUE =
  /\b(?:und|oder|nicht|keine?n?|wird|werden|wurde|sind|ist|für|über|ohne|beim|zum|zur|vom|eine|einen|einem|dieser|diese|dieses|wenn|dann|aber|auch|nur|sich|bitte|hinweis|hinweise|quelle|quellenangabe|vorlage|faehigkeit|vorgang|ausloeser|funktion|funktionen|aktion|aktionen|beschreibung|einstellung|einstellungen|beispiel|beispiele|werkzeug|regel|regeln|strompreis|temperatur|verfuegbar|verfügbar|abrufbar|ermitteln|pruefung|prüfung|bruecke|brücke|legt|anlegen|antwort|anfrage|fehler|schalter)\b/i;
const GERMAN_MIT = /\bmit\b/;

function visibleTexts(m: PackageManifest): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const add = (where: string, value: unknown): void => {
    if (typeof value === 'string') out.push({ where, text: value });
  };
  add('name', m.name);
  add('summary', m.summary);
  add('description', m.description);
  add('requires', m.requires);
  add('guide', m.guide);
  add('setupDocs', m.setupDocs);
  add('changelog', m.changelog);
  for (const p of m.params ?? []) {
    add(`param ${p.key}.label`, p.label);
    add(`param ${p.key}.help`, p.help);
    add(`param ${p.key}.placeholder`, p.placeholder);
    add(`param ${p.key}.default`, p.default);
  }
  for (const f of m.functions ?? []) {
    add(`function ${f.name}.description`, f.description);
    add(`function ${f.name}.inventory_prompt`, f.inventory_prompt);
  }
  for (const a of m.actions ?? []) {
    add(`action ${a.name}.system_prompt`, a.system_prompt);
    add(`action ${a.name}.llm_system_prompt`, a.llm_system_prompt);
    for (const phrase of a.trigger_phrases ?? []) add(`action ${a.name}.trigger`, phrase);
  }
  for (const srv of m.servers ?? []) add(`server ${srv.name}.inventory_prompt`, srv.inventory_prompt);
  for (const ex of m.examples ?? []) {
    add(`example ${ex.id}.label`, ex.label);
    add(`example ${ex.id}.description`, ex.description);
    add(`example ${ex.id}.title`, ex.title);
    for (const [key, value] of Object.entries(ex.params ?? {})) {
      add(`example ${ex.id}.params.${key}`, value);
    }
  }
  return out;
}

function templateCode(m: PackageManifest): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  for (const f of m.functions ?? []) out.push({ where: `function ${f.name}.template`, text: f.template });
  for (const a of m.actions ?? []) {
    if (typeof a.template === 'string') out.push({ where: `action ${a.name}.template`, text: a.template });
  }
  return out;
}

function stripTechnical(value: string): string {
  return value.replace(/https?:\/\/\S+/g, ' ').replace(/\$\{[^}]*\}/g, ' ');
}

t('EN-Qualitaet: keine Umlaute, Dezimalkommas oder deutschen Restmuster', () => {
  const REPLACE_DOT_COMMA = /replace(?:All)?\(\s*['"]\.['"]\s*,\s*['"],['"]\s*\)/;
  for (const lang of languages()) {
    if (lang === 'de') continue;
    for (const s of shippedIn(lang)) {
      const prefix = `${lang}/${s.id}`;
      for (const { where, text } of visibleTexts(s.manifest)) {
        assert.doesNotMatch(text, UMLAUT, `${prefix} ${where}: Umlaut/ß`);
        assert.doesNotMatch(text, GERMAN_RESIDUE, `${prefix} ${where}: deutsches Restmuster`);
        assert.doesNotMatch(text, GERMAN_MIT, `${prefix} ${where}: deutsches Restmuster "mit"`);
      }
      for (const { where, text } of templateCode(s.manifest)) {
        assert.doesNotMatch(text, UMLAUT, `${prefix} ${where}: Umlaut/ß`);
        assert.doesNotMatch(text, REPLACE_DOT_COMMA, `${prefix} ${where}: Dezimalkomma-Ersetzung`);
        const cleaned = stripTechnical(text);
        assert.doesNotMatch(cleaned, GERMAN_RESIDUE, `${prefix} ${where}: deutsches Restmuster im Template`);
        assert.doesNotMatch(cleaned, GERMAN_MIT, `${prefix} ${where}: deutsches Restmuster "mit" im Template`);
      }
    }
  }
});

t('EN-Vorlagen: Beispiel-Trigger sind je Beispiel paarweise disjunkt', () => {
  for (const s of shippedIn('en').filter((x) => derivePackageKind(x.manifest) === 'template')) {
    const examples = s.manifest.examples ?? [];
    if (examples.length === 0) continue;
    const de = ALL.find((x) => x.lang === 'de' && x.id === s.id);
    assert.ok(de, `en/${s.id}: DE-Gegenstueck fehlt`);
    if (!de) continue;
    const exampleSig = (m: PackageManifest): unknown[] =>
      (m.examples ?? [])
        .map((e) => ({ id: e.id, functions: [...(e.functions ?? [])].sort() }))
        .sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(exampleSig(s.manifest), exampleSig(de.manifest), `en/${s.id}: Beispiel-IDs/functions`);
    const perExample = examples.map((example) => {
      const applied = resolvedExample(s, example);
      const phrases = new Set<string>();
      for (const action of applied.actions ?? []) {
        for (const raw of action.trigger_phrases ?? []) {
          for (const part of raw.split(/[,\r\n]+/)) {
            const normalized = part.trim().toLowerCase();
            if (normalized) phrases.add(normalized);
          }
        }
      }
      return { id: example.id, phrases };
    });
    // Vorlagenweite LLM-Vorgaenge ohne Funktionsbindung (z. B. Portainer)
    // gelten fuer jedes Beispiel und teilen ihre Trigger absichtlich; nur die
    // beispielspezifischen Trigger muessen paarweise disjunkt sein.
    const shared = perExample.length
      ? [...perExample[0]!.phrases].filter((phrase) => perExample.every((e) => e.phrases.has(phrase)))
      : [];
    for (let i = 0; i < perExample.length; i++) {
      for (let j = i + 1; j < perExample.length; j++) {
        const a = perExample[i]!;
        const b = perExample[j]!;
        const overlap = [...a.phrases].filter(
          (phrase) => b.phrases.has(phrase) && !shared.includes(phrase)
        );
        assert.deepEqual(
          overlap,
          [],
          `en/${s.id}: Trigger-Ueberschneidung ${a.id}/${b.id}: ${overlap.join(', ')}`
        );
      }
    }
  }
});

t('EN: LLM-/Treiber-Prompts und technische Vertraege bleiben unveraendert', () => {
  const deOf = (id: string): PackageManifest => {
    const s = ALL.find((x) => x.lang === 'de' && x.id === id);
    assert.ok(s, `de/${id} fehlt`);
    return s!.manifest;
  };
  const enOf = (id: string): PackageManifest => {
    const s = ALL.find((x) => x.lang === 'en' && x.id === id);
    assert.ok(s, `en/${id} fehlt`);
    return s!.manifest;
  };

  // beispiel-llm: englischer Prompt, JSON-Vertrag unveraendert.
  const llmDeAction = deOf('beispiel-llm').actions?.[0];
  const llmEnAction = enOf('beispiel-llm').actions?.[0];
  assert.ok(llmDeAction && llmEnAction);
  assert.equal(llmEnAction.name, llmDeAction.name);
  assert.equal(llmEnAction.mode, llmDeAction.mode);
  assert.deepEqual(llmEnAction.tools, llmDeAction.tools);
  assert.match(llmEnAction.system_prompt ?? '', /"speech"/);
  assert.match(llmEnAction.system_prompt ?? '', /"keep_open"/);
  assert.match(llmEnAction.system_prompt ?? '', /in English/);
  assert.match(llmEnAction.system_prompt ?? '', /\{"speech": "\.\.\.", "keep_open": false\}/);

  // aufgabenliste: englischer Prompt, Tool-/Status-Vertrag unveraendert.
  const todoDeAction = deOf('aufgabenliste').actions?.[0];
  const todoEn = enOf('aufgabenliste');
  const todoEnAction = todoEn.actions?.[0];
  assert.ok(todoDeAction && todoEnAction);
  assert.deepEqual(todoEn.allowTools, deOf('aufgabenliste').allowTools);
  assert.deepEqual(todoEnAction.tools, todoDeAction.tools);
  assert.deepEqual(todoEnAction.tool_params, todoDeAction.tool_params);
  assert.equal(todoEnAction.side_effect, todoDeAction.side_effect);
  assert.equal(todoEnAction.confirm, todoDeAction.confirm);
  assert.equal(todoEnAction.mode, todoDeAction.mode);
  for (const tool of ['ha_get_todo', 'ha_set_todo_item', 'ha_remove_todo_item']) {
    assert.ok((todoEnAction.system_prompt ?? '').includes(tool), `aufgabenliste EN Prompt: ${tool} fehlt`);
  }
  for (const status of ['needs_action', 'completed']) {
    assert.ok((todoEnAction.system_prompt ?? '').includes(status), `aufgabenliste EN Prompt: ${status} fehlt`);
  }
  assert.match(todoEnAction.system_prompt ?? '', /Task lists/);
  assert.match(todoEnAction.system_prompt ?? '', /Work exclusively/);

  // home-assistant: Entity-Index technisch unveraendert, Prompt englisch.
  const haDe = deOf('home-assistant');
  const haEn = enOf('home-assistant');
  const haDeIdx = haDe.indexes?.[0];
  const haEnIdx = haEn.indexes?.[0];
  assert.ok(haDeIdx && haEnIdx);
  assert.equal(haEnIdx.key, haDeIdx.key);
  assert.equal(haEnIdx.config.tool, haDeIdx.config.tool);
  assert.deepEqual(haEnIdx.config.args, haDeIdx.config.args);
  assert.deepEqual(haEnIdx.config.aliases, haDeIdx.config.aliases);
  assert.deepEqual(haEnIdx.config.domainHints, haDeIdx.config.domainHints);
  assert.deepEqual(haEn.allowTools, haDe.allowTools);
  const haPrompt = haEn.servers?.[0]?.inventory_prompt ?? '';
  assert.match(haPrompt, /Switching/);
  assert.match(haPrompt, /NEVER/);
  assert.match(haPrompt, /ask back/);

  // mqtt: Allowlist/Health-Tool unveraendert, Prompt englisch.
  const mqttDe = deOf('mqtt');
  const mqttEn = enOf('mqtt');
  assert.deepEqual(mqttEn.allowTools, mqttDe.allowTools);
  assert.equal(mqttEn.servers?.[0]?.healthTool, mqttDe.servers?.[0]?.healthTool);
  const mqttPrompt = mqttEn.servers?.[0]?.inventory_prompt ?? '';
  assert.match(mqttPrompt, /not allowed/);
  assert.match(mqttPrompt, /do not guess/);

  // brave-search / music-assistant: Allowlisten unveraendert, Server-Prompts englisch.
  for (const id of ['brave-search', 'music-assistant']) {
    const de = deOf(id);
    const en = enOf(id);
    assert.deepEqual(en.allowTools, de.allowTools, `${id}: allowTools`);
    assert.ok((en.servers?.[0]?.inventory_prompt ?? '').length > 0, `${id}: EN inventory_prompt fehlt`);
  }
  assert.match(enOf('brave-search').servers?.[0]?.inventory_prompt ?? '', /Search systems/);
  assert.match(enOf('music-assistant').servers?.[0]?.inventory_prompt ?? '', /Music playback/);
});
