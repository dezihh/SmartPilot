import { Router } from 'express';
import { errMsg } from './helpers.js';
import { requireAdminAuth } from '../auth.js';
import {
  installPackage,
  listInstalledPackages,
  listPackageItems,
  listAllPackageItems,
  uninstallPackage,
  DangerAckRequiredError,
  conflictItems,
  localCollisions,
  packageDiff,
  existingParams,
  maskInstalledPackageParams,
  getInstalledPackage,
  setPackageEnabled,
  setPackageAttention,
  packageDependents,
  parseStoredManifest,
  capabilityManifestNameView,
  deriveCategory,
  parseManifest,
  validateManifest,
  manifestDangerous,
  manifestItems,
  paramValues,
  requiredParams,
  getSetting,
  getSettings,
  stripSecretSettings,
  listActions,
  listFunctions,
  listMcpServers,
  listHttpConnections,
  listPrompts,
  getDb,
  type PackageManifest,
} from '../db.js';
import { invalidateMcpCache } from '../mcp/registry.js';
import { getUiLanguage } from '../db/settings.js';
import { isLanguage, LANGUAGE_SETTING_KEYS, LANGUAGE_SETTING_ERROR } from '../language.js';
import { invalidateIndex } from '../core/entityIndex.js';
import { llmCheckStatus } from '../core/llmCheck.js';
import {
  getCapabilityAssistSpec,
  isCapabilityAssistSupported,
} from '../core/capabilityAssist.js';
import { packageEffects } from '../db/packageEffects.js';
import { DEFAULT_PACKAGE_RULES, meetsMinVersion, verifyManifestIntegrity, isSecretParam, isValidLogo, derivePackageKind, normalizeRules, substituteTemplateCap, maskManifestSecrets, isCapabilityOnlyParam, manifestUsesShell, ParamValueError } from '../core/packages.js';
import { extractLiterals } from '../core/extract.js';
import { log } from '../core/logger.js';
import { GATEWAY_VERSION } from '../version.js';
import { config } from '../config.js';


// Gemeinsame Projektion fuer die Admin-API (Registry-Vorschau und Offline-Import).
function manifestView(m: PackageManifest) {
  return {
    id: m.id, version: m.version, name: m.name, title: m.name, kind: derivePackageKind(m),
    summary: m.summary,
    description: m.description, requires: m.requires, setupDocs: m.setupDocs,
    // Faehigkeitsbezogene Parameter werden erst beim Anlegen einer Faehigkeit
    // abgefragt, nicht beim Vorlagen-Install.
    params: derivePackageKind(m) === 'template' ? (m.params ?? []).filter((p) => !isCapabilityOnlyParam(p)) : (m.params ?? []),
    author: m.author, license: m.license, language: m.language ?? 'de', homepage: m.homepage,
    minGatewayVersion: m.minGatewayVersion, changelog: m.changelog, logo: m.logo, guide: m.guide,
    rules: m.rules, ruleDefaults: m.ruleDefaults, uses: m.uses,
  };
}

export const packagesRoutes = Router();

// Registry-URL: Default ist unser Repo (main); per PACKAGES_REGISTRY_URL z. B.
// auf einen Test-Branch umstellbar (dann kommen die Pakete von dort). Pakete
// liegen sprachspezifisch unter packages/<lang>/<id>/; die Sprache kommt aus dem
// Setting registry_language (Default "de").
const REGISTRY_URL = config.packagesRegistryUrl;
const REGISTRY_CACHE_MS = 60_000;

interface RegistryEntry {
  id: string;
  name: string;
  summary: string;
  version: string;
  /** Art aus dem Registry-Index: Treiber oder Vorlage. */
  kind?: 'driver' | 'template';
  category?: 'driver' | 'function' | 'mixed';
  /** Mindestversion des Gateways (fuer "gesperrt: Gateway zu alt"). */
  minGatewayVersion?: string;
  /** Paket-Logo als data:image/(svg+xml|png);base64-URI. */
  logo?: string;
  /** SHA-256 der Manifest-Datei (seit Index-Format mit Integritaetspruefung). */
  sha256?: string;
}
interface RegistryIndex {
  registryVersion: number;
  packages: RegistryEntry[];
}

let registryCache: { at: number; lang: string; data: RegistryIndex } | null = null;

function forceParam(v: unknown): boolean {
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true';
}

function registryLanguage(): string {
  const v = (getSetting('registry_language') ?? 'de').trim().toLowerCase();
  return /^[a-z]{2}(-[a-z]{2})?$/.test(v) ? v : 'de';
}

function registryUrl(): string {
  return `${REGISTRY_URL.replace(/\/$/, '')}/${registryLanguage()}`;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} bei ${url}`);
  return res.text();
}

async function fetchJson(url: string): Promise<unknown> {
  const text = await fetchText(url);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Ungueltiges JSON bei ${url}`);
  }
}

async function registryEntries(force: boolean): Promise<RegistryEntry[]> {
  const lang = registryLanguage();
  const base = registryUrl().replace(/\/$/, '');
  if (!force && registryCache && registryCache.lang === lang && Date.now() - registryCache.at < REGISTRY_CACHE_MS) {
    return registryCache.data.packages ?? [];
  }
  const idx = (await fetchJson(`${base}/index.json`)) as RegistryIndex;
  registryCache = { at: Date.now(), lang, data: idx };
  return idx.packages ?? [];
}

async function fetchManifest(id: string): Promise<PackageManifest> {
  const base = registryUrl().replace(/\/$/, '');
  const entry = (await registryEntries(false)).find((e) => e.id === id);
  // Rohtext laden (nicht JSON.parse): der Hash bezieht sich auf die Datei-Bytes.
  const text = await fetchText(`${base}/${id}/manifest.json`);
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Ungueltiges JSON bei ${base}/${id}/manifest.json`);
  }
  const parsed = validateManifest(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const manifestKind = derivePackageKind(parsed.manifest);
  if (entry?.kind && entry.kind !== manifestKind) {
    throw new Error(`Registry-Eintrag ${parsed.manifest.id} ist als ${entry.kind} markiert, das Manifest ist ${manifestKind}`);
  }
  if (entry && !entry.sha256) {
    // Alte Registry ohne Hashes: nicht blockieren, aber sichtbar machen.
    log.warn('Registry-Index ohne Manifest-Hash', { id });
  }
  const problem = verifyManifestIntegrity(entry, text, parsed.manifest.version);
  if (problem) throw new Error(problem);
  // Das Logo steht im Registry-Index (nicht im Manifest selbst); fuer
  // Vorschau und Install wird es hier an das Manifest gereicht.
  if (!parsed.manifest.logo && entry?.logo && isValidLogo(entry.logo)) {
    return { ...parsed.manifest, logo: entry.logo };
  }
  return parsed.manifest;
}

// Verfuegbare Pakete (Registry). ?force=1 umgeht den Cache.
packagesRoutes.get('/admin/api/packages/registry', requireAdminAuth, async (req, res) => {
  try {
    const packages = await registryEntries(forceParam(req.query.force));
    res.json({ packages, registryError: null });
  } catch (e) {
    const error = errMsg(e);
    res.status(400).json({ error, registryError: error });
  }
});

// Param-Schluessel, die eine Funktion (direkt oder ueber ihre HTTP-Verbindung)
// verwendet. Fuer die Funktionsauswahl in der Konfigurationsansicht.
function functionParamKeys(m: PackageManifest, fnIndex: number): string[] {
  const fn = (m.functions ?? [])[fnIndex];
  if (!fn) return [];
  const paramKeys = (m.params ?? []).map((p) => p.key);
  const keySet = new Set(paramKeys);
  const used = new Set<string>();
  const scan = (value: unknown): void => {
    if (typeof value === 'string') {
      for (const hit of value.matchAll(/\$\{([a-z0-9_]+)\}/g)) {
        if (keySet.has(hit[1]!)) used.add(hit[1]!);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) scan(item);
      return;
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value as Record<string, unknown>)) scan(item);
    }
  };
  // ${cap} durch einen Dummy ersetzen, damit Verbindungsnamen mit ${cap}
  // erkannt werden (runtime sind sie aufgeloest).
  const resolvedManifest = substituteTemplateCap(m, 'capdemo');
  const resolvedFn = (resolvedManifest.functions ?? [])[fnIndex];
  if (!resolvedFn) return [];
  scan(fn.template);
  scan(fn.description);
  scan(fn.inventory_prompt);
  scan(fn.parameters);
  const lit = extractLiterals(resolvedFn.template);
  const connectionNames = new Set<string>();
  for (const call of lit.httpCalls) {
    const prefix = /^([a-zA-Z0-9_]{2,40}):/.exec(call.url);
    if (prefix && prefix[1] !== 'http' && prefix[1] !== 'https') connectionNames.add(prefix[1]!);
  }
  for (const req of lit.httpRequests) {
    const first = (req.expr.split(',').map((s) => s.trim())[0] ?? '');
    const unquoted = /^(['"])([^'"]*)\1$/.exec(first);
    if (unquoted) connectionNames.add(unquoted[2]!);
  }
  for (const c of resolvedManifest.httpConnections ?? []) {
    if (!connectionNames.has(c.name)) continue;
    // Scan auf dem aufgeloesten Verbindungs-Objekt; ${cap} ist kein Param.
    scan(c.baseUrl);
    scan(c.headers);
    scan(c.description);
  }
  return paramKeys.filter((key) => used.has(key));
}

// Parameter-Keys, deren URL-Verbindung im Snapshot LAN-Freigabe hat.
function capabilityAllowPrivateKeys(m: PackageManifest): string[] {
  const keys: string[] = [];
  for (const p of m.params ?? []) {
    if (p.type !== 'url') continue;
    const connection = (m.httpConnections ?? []).find((c) => c.baseUrl === `\${${p.key}}`);
    if (connection?.allowPrivate === true) keys.push(p.key);
  }
  return keys;
}

function configFunctions(m: PackageManifest): { name: string; description: string; params: string[] }[] {
  return (m.functions ?? []).map((f, index) => ({
    name: f.name,
    description: f.description ?? '',
    params: functionParamKeys(m, index),
  }));
}

// Vorschau der Gefahrenlage: bei Vorlagen ist der Install-Ack nicht noetig
// (sie speichern nur das Manifest); Treiber und Faehigkeiten verlangen ihn.
function previewDanger(m: PackageManifest) {
  const danger = manifestDangerous(m);
  return {
    dangerous: danger.dangerous,
    dangerousItems: danger.items,
    infoItems: danger.info,
    usesShell: manifestUsesShell(m),
    installAckRequired: derivePackageKind(m) !== 'template' && danger.dangerous,
  };
}

// Manifest eines Registry-Pakets (fuer die Vorschau).
packagesRoutes.get('/admin/api/packages/manifest/:id', requireAdminAuth, async (req, res) => {
  try {
    const m = await fetchManifest(String(req.params.id ?? ''));
    res.json({
      manifest: manifestView(m),
      items: manifestItems(m),
      ...previewDanger(m),
      collisions: localCollisions(m),
    });
  } catch (e) {
    res.status(502).json({ error: `Manifest nicht ladbar (${errMsg(e)})` });
  }
});

// Vorschau fuer Offline-Manifest (im Body).
packagesRoutes.post('/admin/api/packages/preview', requireAdminAuth, (req, res) => {
  try {
    const body = req.body as { manifest?: unknown };
    const parsed = parseManifest(JSON.stringify(body.manifest ?? {}));
    if (!parsed.ok) return res.status(400).json({ error: parsed.errors.join('; ') });
    const m = parsed.manifest;
    res.json({
      manifest: manifestView(m),
      items: manifestItems(m),
      ...previewDanger(m),
      requiredParams: requiredParams(m),
      collisions: localCollisions(m),
    });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

// Install: Registry-Id ODER Offline-Manifest im Body; Parameter per Body.
packagesRoutes.post('/admin/api/packages/:id/install', requireAdminAuth, async (req, res) => {
  try {
    const body = req.body as {
      manifest?: unknown;
      params?: Record<string, string>;
      dangerousAck?: boolean;
      dryRun?: boolean;
      decisions?: Record<string, 'take' | 'keep'>;
      expectedVersion?: string;
    };
    let manifest: PackageManifest;
    if (body.manifest) {
      const parsed = parseManifest(JSON.stringify(body.manifest));
      if (!parsed.ok) return res.status(400).json({ error: parsed.errors.join('; ') });
      manifest = parsed.manifest;
    } else {
      manifest = await fetchManifest(String(req.params.id ?? ''));
    }
    if (!meetsMinVersion(GATEWAY_VERSION, manifest.minGatewayVersion)) {
      return res.status(400).json({ error: `Paket ${manifest.id} benoetigt Gateway >= ${manifest.minGatewayVersion} (installiert: ${GATEWAY_VERSION}). Bitte zuerst das Gateway aktualisieren.` });
    }
    const kind = derivePackageKind(manifest);
    const installedBefore = getInstalledPackage(manifest.id);
    if (installedBefore?.kind === 'capability') {
      return res.status(409).json({
        error: `"${manifest.id}" ist eine Faehigkeit und wird nicht ueber die Registry-Installation aktualisiert.`,
      });
    }
    if (installedBefore && installedBefore.kind !== kind) {
      return res.status(409).json({
        error: `"${manifest.id}" ist als ${installedBefore.kind} installiert, das Manifest ist ${kind}.`,
      });
    }
    // Optimistische Sperre: ein Update nur auf die bestaetigte Ausgangsversion.
    if (body.expectedVersion !== undefined && body.expectedVersion !== null) {
      const installed = getInstalledPackage(manifest.id);
      const expected = String(body.expectedVersion);
      if (!installed) {
        return res.status(409).json({
          error: `Paket "${manifest.id}" ist nicht installiert (erwartet war Version ${expected}). Bitte Vorschau neu laden.`,
        });
      }
      if (installed.version !== expected) {
        return res.status(409).json({
          error: `Paket "${manifest.id}" ist in Version ${installed.version} installiert, erwartet war Version ${expected}. Bitte Vorschau neu laden.`,
        });
      }
    }
    // Reinstall: leere Felder mit den bestehenden Werten (inkl. Secrets)
    // auffuellen -> keine erneute Eingabe noetig. Neuinstallation ohne Wert
    // wirft weiterhin "erforderlich".
    const provided = body.params ?? {};
    const current = existingParams(manifest.id, manifest);
    const activeParams = kind === 'template'
      ? (manifest.params ?? []).filter((p) => !isCapabilityOnlyParam(p))
      : (manifest.params ?? []);
    const merged: Record<string, string> = {};
    for (const p of activeParams) {
      const v = provided[p.key];
      const keep = current[p.key];
      if (v == null || String(v).trim() === '') {
        if (keep) merged[p.key] = keep;
      } else {
        merged[p.key] = String(v);
      }
    }
    // Grossvater: bei Update/Reinstall werden die neuen Zahlen-/Bereichs-
    // pruefungen nur fuer fehlende oder geaenderte Werte angewandt; eine
    // frische Installation prueft alle Werte/Defaults.
    const changedKeys = installedBefore
      ? new Set(
          activeParams
            .filter(
              (p) =>
                !Object.prototype.hasOwnProperty.call(current, p.key) || merged[p.key] !== current[p.key]
            )
            .map((p) => p.key)
        )
      : undefined;
    const values = paramValues(
      { ...manifest, params: activeParams },
      merged,
      changedKeys ? { changedKeys } : undefined
    );
    const effects = packageEffects(manifest.id, { mode: 'update', candidate: { manifest, values } });
    const report = installPackage(manifest, {
      source: body.manifest ? 'import' : 'registry',
      registryUrl: body.manifest ? null : registryUrl(),
      values,
      dangerousAck: body.dangerousAck,
      decisions: body.decisions,
      dryRun: body.dryRun,
    });
    if (!body.dryRun) {
      if (kind === 'driver') {
        for (const capId of effects.attentionCapabilityIds) setPackageAttention(capId, true);
      }
      invalidateMcpCache();
      invalidateIndex();
    }
    res.json({ report, effects });
  } catch (e) {
    if (e instanceof ParamValueError) {
      return res.status(400).json({ error: e.message, code: e.code, param: e.param });
    }
    res.status(400).json({ error: errMsg(e) });
  }
});

packagesRoutes.post('/admin/api/packages/:id/uninstall', requireAdminAuth, (req, res) => {
  try {
    const id = String(req.params.id ?? '');
    const effects = getInstalledPackage(id) ? packageEffects(id, { mode: 'remove' }) : null;
    res.json({ report: uninstallPackage(id), effects });
    invalidateMcpCache();
    invalidateIndex();
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

packagesRoutes.patch('/admin/api/packages/:id/enabled', requireAdminAuth, (req, res) => {
  const id = String(req.params.id ?? '');
  const enabled = ((req.body ?? {}) as { enabled?: unknown }).enabled;
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled muss boolean sein' });
  const effects = !enabled && getInstalledPackage(id) ? packageEffects(id, { mode: 'deactivate' }) : null;
  if (!setPackageEnabled(id, enabled)) return res.status(404).json({ error: `Paket "${id}" ist nicht installiert` });
  if (effects) {
    for (const capId of effects.attentionCapabilityIds) setPackageAttention(capId, true);
  }
  // Gesperrte Items sofort aus MCP-Cache und Index entfernen (stoppt auch
  // stdio-Clients deaktivierter Server).
  invalidateMcpCache();
  invalidateIndex();
  res.json({ id, enabled });
});

// Abhaengigkeiten vor dem Deaktivieren/Entfernen: was wird gesperrt, was bleibt
// geteilt aktiv, welche eigenen Vorgaenge referenzieren Funktionen/Tools des
// Pakets und welche Faehigkeiten sind betroffen (mit Kategorien + was sich
// aendert).
packagesRoutes.get('/admin/api/packages/:id/dependents', requireAdminAuth, (req, res) => {
  const id = String(req.params.id ?? '');
  if (!getInstalledPackage(id)) return res.status(404).json({ error: `Paket "${id}" ist nicht installiert` });
  const effects = packageEffects(id, { mode: 'deactivate' });
  res.json({
    id,
    ...packageDependents(id),
    capabilities: effects.capabilities,
    changes: effects.changes,
    other: effects.other,
  });
});

// Installierte Pakete inkl. Items. ?kind=driver|template|capability filtert
// nach Art (z. B. installierte Vorlagen fuer die Faehigkeiten-Auswahl).
packagesRoutes.get('/admin/api/packages', requireAdminAuth, async (req, res) => {
  const kindFilter = typeof req.query.kind === 'string' ? req.query.kind.trim() : '';
  if (kindFilter && kindFilter !== 'driver' && kindFilter !== 'template' && kindFilter !== 'capability') {
    return res.status(400).json({ error: 'kind muss driver, template oder capability sein' });
  }
  // Manifest nicht in die Liste aufnehmen (Groesse); Name/Kategorie daraus
  // ableiten, damit die UI Klartext statt technischer IDs zeigt.
  const installed = listInstalledPackages()
    .filter((row) => !kindFilter || (row.kind ?? 'driver') === kindFilter)
    .map((row) => {
    const { manifest, ...p } = row;
    const parsed = manifest ? parseStoredManifest(manifest) : null;
    return {
      ...p,
      kind: p.kind ?? 'driver',
      language: parsed?.language ?? null,
      title: p.title ?? parsed?.name ?? p.id,
      enabled: p.enabled !== 0,
      params: maskInstalledPackageParams(row),
      name: parsed?.name ?? p.id,
      category: parsed?.category ?? (parsed ? deriveCategory(parsed) : undefined),
      logo: parsed?.logo && isValidLogo(parsed.logo) ? parsed.logo : undefined,
      items: listPackageItems(p.id).map((i) => ({ kind: i.kind, name: i.name, hash: i.content_hash })),
    };
  });
  let registry: RegistryEntry[] | null = null;
  let registryError: string | null = null;
  try {
    registry = await registryEntries(forceParam(req.query.force));
  } catch (e) {
    registry = null;
    registryError = errMsg(e);
  }
  // Installierte Pakete ohne eigenes manifest.logo bekommen das Logo des
  // Registry-Index zur selben ID (Offline-Import/Seed bleibt ohne Feld).
  const withLogo = installed.map((p) => {
    if (p.logo) return p;
    const regLogo = registry?.find((r) => r.id === p.id)?.logo;
    return regLogo && isValidLogo(regLogo) ? { ...p, logo: regLogo } : p;
  });
  res.json({ installed: withLogo, registry, registryError, language: registryLanguage() });
});

// Lokale Abweichungen eines installierten Pakets (Diff vor dem Reinstall).
packagesRoutes.get('/admin/api/packages/:id/conflicts', requireAdminAuth, (req, res) => {
  try {
    res.json({ conflicts: conflictItems(String(req.params.id ?? '')) });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

// Vorschau-Diff: welche Items/Felder wuerde ein Install aendern (kein Schreiben).
packagesRoutes.post('/admin/api/packages/:id/diff', requireAdminAuth, async (req, res) => {
  try {
    const body = req.body as { manifest?: unknown; params?: Record<string, string> };
    let manifest: PackageManifest;
    if (body.manifest) {
      const parsed = parseManifest(JSON.stringify(body.manifest));
      if (!parsed.ok) throw new Error(parsed.errors.join('; '));
      manifest = parsed.manifest;
    } else {
      manifest = await fetchManifest(String(req.params.id ?? ''));
    }
    const npmServers = (manifest.servers ?? [])
      .filter((s) => s.transport === 'stdio' && s.npmSpec)
      .map((s) => s.name);
    const effects = packageEffects(manifest.id, {
      mode: 'update',
      candidate: { manifest, values: body.params ?? {} },
    });
    res.json({
      diffs: packageDiff(manifest, body.params ?? {}),
      restartRequired: npmServers.length > 0,
      npmServers,
      effects,
      ...previewDanger(manifest),
    });
  } catch (e) {
    res.status(502).json({ error: `Diff nicht moeglich (${errMsg(e)})` });
  }
});

// Konfigurationsansicht: Parameter + Manifest-Metadaten eines installierten
// Pakets. Faellt bei fehlendem lokalem Manifest auf die Registry zurueck.
packagesRoutes.get('/admin/api/packages/:id/config', requireAdminAuth, async (req, res) => {
  try {
    const id = String(req.params.id ?? '');
    const pkg = getInstalledPackage(id);
    if (!pkg) return res.status(404).json({ error: `Paket "${id}" ist nicht installiert` });
    let manifest = pkg.manifest ? parseStoredManifest(pkg.manifest) : null;
    // Alt-Faehigkeiten ohne lesbares Manifest: Legacy-Antwort ohne Registry-
    // oder Vorlagen-Fallback. Die Namens-Ansicht bleibt reine Antwortdaten.
    if (pkg.kind === 'capability' && !manifest) {
      const view = capabilityManifestNameView(pkg);
      const manifestRulesRes = normalizeRules(DEFAULT_PACKAGE_RULES);
      let templateVersion: string | null = null;
      if (pkg.template_id) templateVersion = getInstalledPackage(pkg.template_id)?.version ?? null;
      res.json({
        id,
        version: pkg.version,
        source: pkg.source,
        kind: pkg.kind,
        template_id: pkg.template_id,
        templateVersion,
        title: pkg.title ?? id,
        rules: pkg.rules,
        manifestRules: manifestRulesRes.ok ? manifestRulesRes.rules : null,
        ruleDefaults: null,
        attention: pkg.attention,
        enabled: pkg.enabled !== 0,
        legacy: true,
        manifestSource: 'none',
        manifest: view,
        params: [],
        values: {},
        examples: [],
        functions: view.functions.map((f) => ({ name: f.name, description: '', params: [] })),
        allowPrivate: [],
      });
      return;
    }
    let manifestSource: 'stored' | 'registry' = 'stored';
    if (!manifest) {
      manifest = await fetchManifest(id);
      manifestSource = 'registry';
    }
    // Faehigkeits-Snapshot traegt ${cap}; fuer die Parameter-Rueckgewinnung
    // gegen die aufgeloesten Artefaktnamen ersetzen.
    const valuesManifest =
      pkg.kind === 'capability' ? substituteTemplateCap(manifest, id.startsWith('cap_') ? id.slice(4) : id) : manifest;
    const values = existingParams(id, valuesManifest);
    // Secrets maskiert ausgeben; nicht-geheime Werte im Klartext.
    const safeValues: Record<string, string> = {};
    for (const p of manifest.params ?? []) {
      if (pkg.kind === 'template' && isCapabilityOnlyParam(p)) continue;
      const v = values[p.key];
      safeValues[p.key] = isSecretParam(p) ? (v ? '(gesetzt)' : '') : (v ?? '');
    }
    const danger = manifestDangerous(manifest);
    // Vorlagenversion fuer die Experten-Sicht: bei Faehigkeiten die installierte
    // Vorlage, bei Vorlagen die eigene Version.
    let templateVersion: string | null = null;
    if (pkg.kind === 'capability' && pkg.template_id) {
      templateVersion = getInstalledPackage(pkg.template_id)?.version ?? null;
    } else if (pkg.kind === 'template') {
      templateVersion = pkg.version;
    }
    // Regeln des gespeicherten Manifests (bei Vorlagen die erlaubten Vorgaben,
    // bei Faehigkeiten der Rahmen, in dem die Regeln geaendert werden duerfen).
    const manifestRulesRes = normalizeRules(manifest.rules);
    res.json({
      id,
      version: pkg.version,
      source: pkg.source,
      kind: pkg.kind,
      template_id: pkg.template_id,
      templateVersion,
      title: pkg.title ?? manifest.name ?? id,
      rules: pkg.rules,
      manifestRules: manifestRulesRes.ok ? manifestRulesRes.rules : null,
      ruleDefaults: manifest.ruleDefaults ?? null,
      attention: pkg.attention,
      enabled: pkg.enabled !== 0,
      manifestSource,
      // Manifest-JSON fuer die Experten-Sicht (read-only, Secrets maskiert).
      manifest: maskManifestSecrets(manifest),
      params: manifest.params ?? [],
      values: safeValues,
      examples: manifest.examples ?? [],
      functions: configFunctions(manifest),
      ...(pkg.kind === 'capability' ? { allowPrivate: capabilityAllowPrivateKeys(manifest) } : {}),
      ...(pkg.kind === 'template' && isCapabilityAssistSupported(id)
        ? {
            assist: {
              status: llmCheckStatus().status,
              fields: (getCapabilityAssistSpec(id, getUiLanguage())?.fields ?? []).map((field) => ({
                key: field.key,
                label: field.label,
              })),
            },
          }
        : {}),
      guide: manifest.guide,
      dangerous: danger.dangerous,
      dangerousItems: danger.items,
      usesShell: manifestUsesShell(manifest),
    });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});

// Konfiguration speichern: nur Parameter/Manifest, keine Versionsaenderung.
packagesRoutes.patch('/admin/api/packages/:id/config', requireAdminAuth, async (req, res) => {
  try {
    const id = String(req.params.id ?? '');
    const pkg = getInstalledPackage(id);
    if (!pkg) return res.status(404).json({ error: `Paket "${id}" ist nicht installiert` });
    if (pkg.kind === 'capability') {
      return res.status(409).json({ error: `"${id}" ist eine Faehigkeit und wird nicht ueber die Paket-Konfiguration bearbeitet.` });
    }
    let manifest = pkg.manifest ? parseStoredManifest(pkg.manifest) : null;
    if (!manifest) manifest = await fetchManifest(id);
    if (manifest.id !== id) throw new Error(`Manifest-id "${manifest.id}" passt nicht zu "${id}"`);
    if (derivePackageKind(manifest) !== pkg.kind) {
      throw new Error(`Art des Manifests passt nicht zur Installation (${pkg.kind})`);
    }
    const body = req.body as { params?: Record<string, string>; dangerousAck?: boolean };
    const provided = body.params ?? {};
    const current = existingParams(id, manifest);
    const activeParams = pkg.kind === 'template'
      ? (manifest.params ?? []).filter((p) => !isCapabilityOnlyParam(p))
      : (manifest.params ?? []);
    const merged: Record<string, string> = {};
    for (const p of activeParams) {
      const v = provided[p.key];
      const keep = current[p.key];
      if (v == null || String(v).trim() === '') {
        if (keep) merged[p.key] = keep;
      } else {
        merged[p.key] = String(v);
      }
    }
    const changedKeys = new Set(
      activeParams
        .filter(
          (p) => !Object.prototype.hasOwnProperty.call(current, p.key) || merged[p.key] !== current[p.key]
        )
        .map((p) => p.key)
    );
    const values = paramValues({ ...manifest, params: activeParams }, merged, { changedKeys });
    const report = installPackage(manifest, {
      source: pkg.source,
      registryUrl: pkg.registry_url,
      values,
      dangerousAck: body.dangerousAck,
      configOnly: true,
    });
    invalidateMcpCache();
    invalidateIndex();
    res.json({ report });
  } catch (e) {
    if (e instanceof ParamValueError) {
      return res.status(400).json({ error: e.message, code: e.code, param: e.param });
    }
    if (e instanceof DangerAckRequiredError) {
      return res.status(400).json({ error: errMsg(e), code: 'dangerous_ack' });
    }
    res.status(400).json({ error: errMsg(e) });
  }
});

// --- Sicherung / Rücksicherung (logischer JSON-Export, ohne Logs) ---

packagesRoutes.get('/admin/api/backup', requireAdminAuth, (req, res) => {
  const includeTokens = String(req.query.tokens ?? '0') === '1';
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="smartpilot-config-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({
    kind: 'smartpilot-config-backup',
    formatVersion: 1,
    created: new Date().toISOString(),
    includeTokens,
    // Header-/API-Keys in Settings folgen derselben Regel wie Server-Tokens:
    // nur mit tokens=1 im Klartext, sonst als null.
    settings: includeTokens ? getSettings() : stripSecretSettings(getSettings()),
    prompts: listPrompts(),
    servers: listMcpServers(false, true).map((s) => ({
      ...s,
      auth_token: includeTokens ? s.auth_token : null,
      env: includeTokens ? s.env : null,
      // Header koennen Secrets tragen (z. B. API-Key) und werden wie die
      // uebrigen Zugangsdaten nur mit tokens=1 exportiert.
      headers: includeTokens ? s.headers : null,
    })),
    functions: listFunctions(false).map((f) => ({ ...f, enabled: f.enabled ? 1 : 0, parameters: f.parameters ? JSON.stringify(f.parameters) : null })),
    actions: listActions(false),
    http_connections: listHttpConnections(false, includeTokens),
    packages: listInstalledPackages().map((p) =>
      includeTokens ? p : { ...p, params: maskInstalledPackageParams(p) }
    ),
    package_items: listAllPackageItems(),
  });
});

type BackupPackageKind = 'driver' | 'template' | 'capability';

function isBackupPackageKind(value: unknown): value is BackupPackageKind {
  return value === 'driver' || value === 'template' || value === 'capability';
}

// Altbackups kennen die Spalte kind nicht. Faehigkeits-Indizien (template_id
// bzw. source) gehen der Manifest-Ableitung vor; unlesbares Manifest faellt
// auf driver zurueck (wird gezaehlt). Ein explizites gueltiges kind bleibt
// unveraendert, ein Widerspruch zu den Faehigkeits-Indizien wird nur gezaehlt.
function inferBackupPackageKind(p: Record<string, unknown>): {
  kind: BackupPackageKind;
  conflict: boolean;
  fallback: boolean;
} {
  const hasTemplateId = typeof p.template_id === 'string' && p.template_id.trim() !== '';
  const hasCapabilitySource = p.source === 'capability';
  if (isBackupPackageKind(p.kind)) {
    return {
      kind: p.kind,
      conflict: p.kind !== 'capability' && (hasTemplateId || hasCapabilitySource),
      fallback: false,
    };
  }
  if (hasTemplateId || hasCapabilitySource) return { kind: 'capability', conflict: false, fallback: false };
  let manifest: unknown = p.manifest;
  if (typeof manifest === 'string') {
    try {
      manifest = JSON.parse(manifest) as unknown;
    } catch {
      manifest = null;
    }
  }
  if (manifest && typeof manifest === 'object' && !Array.isArray(manifest)) {
    return { kind: derivePackageKind(manifest as PackageManifest), conflict: false, fallback: false };
  }
  return { kind: 'driver', conflict: false, fallback: true };
}

// Manifest kann in Altbackups als JSON-Text oder bereits als Objekt vorliegen;
// die DB-Spalte erwartet Text (ein Objekt wuerde SQLite als Named-Parameter
// interpretieren).
function backupManifestText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

packagesRoutes.post('/admin/api/backup/restore', requireAdminAuth, (req, res) => {
  const body = req.body as { backup?: Record<string, unknown>; confirm?: boolean };
  if (!body.confirm) return res.status(400).json({ error: 'Bestaetigung erforderlich (confirm: true)' });
  const backup = body.backup;
  if (!backup || backup.kind !== 'smartpilot-config-backup') {
    return res.status(400).json({ error: 'Keine gueltige Sicherung (kind fehlt)' });
  }
  // Aeltere Sicherungen kennen formatVersion nicht; neue muessen zu dieser
  // Version passen, sonst ist die Bedeutung der Felder unklar.
  if (backup.formatVersion !== undefined && backup.formatVersion !== 1) {
    return res.status(400).json({ error: `Nicht unterstuetzte formatVersion: ${String(backup.formatVersion)}` });
  }
  const db = getDb();
  // Export liefert ein Objekt {key: value}; aeltere/externe Sicherungen ggf. ein Array.
  const settingsEntries: { key: string; value: unknown }[] | null =
    backup.settings && typeof backup.settings === 'object'
      ? Array.isArray(backup.settings)
        ? (backup.settings as { key: string; value: unknown }[])
        : Object.entries(backup.settings as Record<string, unknown>).map(([key, value]) => ({ key, value }))
      : null;
  let kindFallbackCount = 0;
  let kindConflictCount = 0;
  try {
  // Sprach-Settings vor jeglicher Aenderung pruefen (atomar): nur exakt
  // String "de"/"en"; fehlende Keys in alten Sicherungen bleiben erlaubt
  // (Defaults/Reader fallen auf de zurueck).
  if (settingsEntries) {
    for (const s of settingsEntries) {
      if (LANGUAGE_SETTING_KEYS.has(s.key) && !isLanguage(s.value)) {
        return res.status(400).json({ error: LANGUAGE_SETTING_ERROR, code: 'invalid_language' });
      }
    }
  }
  db.transaction(() => {
    if (settingsEntries) {
      db.prepare('DELETE FROM settings').run();
      for (const s of settingsEntries) {
        // tokens=0-Sicherungen enthalten Geheim-Settings als null: nicht als
        // Literal "null" speichern, sondern auslassen.
        if (s.value == null) continue;
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(s.key, String(s.value));
      }
    }
    if (Array.isArray(backup.prompts)) {
      db.prepare('DELETE FROM prompts').run();
      for (const p of backup.prompts as { key: string; content: string }[]) {
        db.prepare('INSERT INTO prompts (key, content) VALUES (?, ?)').run(p.key, p.content);
      }
    }
    if (Array.isArray(backup.servers)) {
      db.prepare('DELETE FROM mcp_servers').run();
      for (const s of backup.servers as Record<string, unknown>[]) {
        if (!s.name) continue;
        db.prepare(
          'INSERT INTO mcp_servers (name, url, auth_token, transport, command, args, env, headers, npm_spec, inventory_prompt, side_effect, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(s.name as string, (s.url as string) ?? '', (s.auth_token as string | null) ?? null, (s.transport as string) ?? 'http', (s.command as string | null) ?? null, (s.args as string | null) ?? null, (s.env as string | null) ?? null, (s.headers as string | null) ?? null, (s.npm_spec as string | null) ?? null, (s.inventory_prompt as string | null) ?? null, (s.side_effect as string) ?? 'write', (s.enabled as number) ?? 1);
      }
    }
    if (Array.isArray(backup.http_connections)) {
      db.prepare('DELETE FROM http_connections').run();
      for (const c of backup.http_connections as Record<string, unknown>[]) {
        if (!c.name) continue;
        db.prepare(
          'INSERT INTO http_connections (name, base_url, headers, allow_private, timeout_ms, description, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(
          c.name as string,
          (c.base_url as string | null) ?? '',
          (c.headers as string | null) ?? null,
          (c.allow_private as number) ?? 0,
          (c.timeout_ms as number | null) ?? null,
          (c.description as string | null) ?? null,
          (c.enabled as number) ?? 1
        );
      }
    }
    if (Array.isArray(backup.functions)) {
      db.prepare('DELETE FROM tpl_functions').run();
      for (const f of backup.functions as Record<string, unknown>[]) {
        if (!f.name || !f.template) continue;
        const params = f.parameters == null ? null : typeof f.parameters === 'object' ? JSON.stringify(f.parameters) : String(f.parameters);
        const fnEnabled = f.enabled === false || f.enabled === 0 ? 0 : 1;
        db.prepare(
          'INSERT INTO tpl_functions (name, description, template, parameters, budget, inventory_prompt, side_effect, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(f.name as string, (f.description as string | null) ?? null, f.template as string, params, (f.budget as number | null) ?? null, (f.inventory_prompt as string | null) ?? null, (f.side_effect as string) ?? 'write', fnEnabled);
      }
    }
    if (Array.isArray(backup.actions)) {
      db.prepare('DELETE FROM actions').run();
      for (const a of backup.actions as Record<string, unknown>[]) {
        if (!a.name) continue;
        const fnArgs =
          a.function_args == null
            ? null
            : typeof a.function_args === 'object'
              ? JSON.stringify(a.function_args)
              : String(a.function_args);
        db.prepare(
          'INSERT INTO actions (name, mode, trigger_phrases, fuzzy_threshold, system_prompt, template, function_ref, function_args, tools, enabled, side_effect, confirm, tool_params) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(a.name as string, (a.mode as string) ?? 'llm', (a.trigger_phrases as string | null) ?? null, (a.fuzzy_threshold as number | null) ?? null, (a.system_prompt as string | null) ?? null, (a.template as string | null) ?? null, (a.function_ref as string | null) ?? null, fnArgs, (a.tools as string | null) ?? null, (a.enabled as number) ?? 1, (a.side_effect as string) ?? 'write', (a.confirm as number) ?? 0, (a.tool_params as string | null) ?? null);
      }
    }
    // Paket-Provenienz: mit der Konfiguration ersetzen. Alte Sicherungen ohne
    // diese Felder: die Metadaten passen nicht mehr zur ersetzten Konfiguration
    // und werden bewusst verworfen. Fehlt das Feld komplett, bleibt die
    // bestehende Provenienz unangetastet (Teil-Restore).
    if (Array.isArray(backup.packages) || Array.isArray(backup.package_items)) {
      db.prepare('DELETE FROM packages').run();
      db.prepare('DELETE FROM package_items').run();
    }
    for (const p of (backup.packages as Record<string, unknown>[] | undefined) ?? []) {
      if (!p.id) continue;
      const pkgEnabled = p.enabled === false || p.enabled === 0 || p.enabled === '0' ? 0 : 1;
      const inferred = inferBackupPackageKind(p);
      if (inferred.fallback) kindFallbackCount += 1;
      if (inferred.conflict) kindConflictCount += 1;
      const pkgKind = inferred.kind;
      const pkgTemplateId = typeof p.template_id === 'string' ? p.template_id : null;
      const pkgTitle = typeof p.title === 'string' ? p.title : null;
      const pkgRules =
        typeof p.rules === 'string'
          ? p.rules
          : p.rules && typeof p.rules === 'object'
            ? JSON.stringify(p.rules)
            : null;
      const pkgAttention = p.attention === true || p.attention === 1 || p.attention === '1' ? 1 : 0;
      db.prepare(
        'INSERT INTO packages (id, version, source, registry_url, params, manifest, manifest_hash, enabled, installed_at, kind, template_id, title, rules, attention) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        p.id as string,
        (p.version as string) ?? '',
        (p.source as string) ?? 'registry',
        (p.registry_url as string | null) ?? null,
        (p.params as string | null) ?? null,
        backupManifestText(p.manifest),
        (p.manifest_hash as string | null) ?? null,
        pkgEnabled,
        (p.installed_at as string) ?? new Date().toISOString(),
        pkgKind,
        pkgTemplateId,
        pkgTitle,
        pkgRules,
        pkgAttention
      );
    }
    for (const i of (backup.package_items as Record<string, unknown>[] | undefined) ?? []) {
      if (!i.package_id || !i.kind || !i.name) continue;
      const kind = String(i.kind);
      const name = String(i.name);
      const table =
        kind === 'server'
          ? 'mcp_servers'
          : kind === 'function'
            ? 'tpl_functions'
            : kind === 'action'
              ? 'actions'
              : kind === 'httpConnection'
                ? 'http_connections'
                : null;
      // row_id zeigt nach dem Restore auf die neu vergebenen IDs; anhand des
      // Namens neu aufloesen statt die alte ID aus der Sicherung zu uebernehmen.
      const rowId = table
        ? ((db.prepare(`SELECT id FROM ${table} WHERE name = ?`).get(name) as { id?: number } | undefined)?.id ?? null)
        : null;
      db.prepare(
        'INSERT INTO package_items (package_id, kind, name, row_id, content_hash) VALUES (?, ?, ?, ?, ?)'
      ).run(i.package_id as string, kind, name, rowId, (i.content_hash as string) ?? '');
    }
  })();
  invalidateMcpCache();
  invalidateIndex();
  res.json({ ok: true, kindFallbackCount, kindConflictCount });
  } catch (e) {
    res.status(400).json({ error: errMsg(e) });
  }
});