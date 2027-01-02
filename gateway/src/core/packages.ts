// Installationspakete: Manifest-Typen, Validierung, Platzhalter-Substitution
// und "gefaehrliche Aktion"-Erkennung. Pakete leben im Repo (packages/<id>/)
// bzw. kommen per Offline-Import; installiert werden sie nur mit Vorschau +
// Bestaetigung. Konvention: nur generische Inhalte (keine Infra-Spezifika).
import { createHash } from 'node:crypto';
import type { SideEffect } from '../types.js';
import { isPrivateHost, isSensitiveHost } from './ssrf.js';
import { encodeShellCommand, decodeShellCommand } from './shell.js';
import { extractLiterals } from './extract.js';
import { normalizeBaseUrl } from './baseUrl.js';

// Registry-Integritaet: index.json fuehrt je Paket Version und SHA-256 der
// Manifest-Datei. Das Gateway laedt Manifeste vom selben Branch - ein
// nachtraeglich getauschtes Manifest (oder eine halb aktualisierte Registry)
// faellt damit auf. Reine Funktion fuer Tests.
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function verifyManifestIntegrity(
  entry: { id: string; version?: string; sha256?: string } | undefined,
  rawText: string,
  manifestVersion: string
): string | null {
  if (!entry) return 'Paket fehlt im Registry-Index (index.json)';
  if (entry.sha256 && sha256Hex(rawText) !== entry.sha256) {
    return `Manifest von ${entry.id} passt nicht zum Hash in index.json`;
  }
  if (entry.version && entry.version !== manifestVersion) {
    return `Index nennt Version ${entry.version}, Manifest ${manifestVersion}`;
  }
  return null;
}

export interface PackageParam {
  key: string;
  label: string;
  placeholder?: string;
  default?: string;
  /** Token/Key - landet nur in der Zielzeile (auth_token/env), nie geloggt */
  secret?: boolean;
  required?: boolean;
  /** Kurzer Hilfetext fuer die Konfigurationsansicht. */
  help?: string;
  /**
   * Eingabetyp der Konfigurationsansicht (Default: text).
   * "command" ist ein Nutzer-Shell-Befehl: nur als einziges Argument von
   * shell('${key}') in einem Funktions-Template erlaubt, kein default/secret,
   * einzeilig und hoechstens COMMAND_PARAM_MAX_LENGTH Zeichen.
   * "url" ist eine freie http(s)-Basis-URL: nur als vollstaendige
   * httpConnections[].baseUrl, scope capability, kein secret.
   */
  type?: 'text' | 'password' | 'number' | 'command' | 'url';
  /**
   * "capability": nur Parameter einer Faehigkeit. Wird beim Vorlagen-Install
   * nicht abgefragt/gespeichert und nicht an Faehigkeiten vererbt.
   */
  scope?: 'capability';
  /**
   * Mehrzeiliges Textfeld (nur fuer type text, kein Secret): Werte behalten
   * Zeilenumbrueche, maximal MULTILINE_PARAM_MAX_LENGTH Zeichen, leerer Wert
   * faellt in paramValues auf den Default zurueck.
   */
  multiline?: boolean;
  /** Feld nur in der Hybrid-/LLM-Arbeitsweise zeigen (nur scope capability). */
  showWhenMode?: 'hybrid' | 'llm';
  /**
   * Zahlenbereich fuer type "number" (inklusiv, endliche Zahl). Server und
   * Formular pruefen den Wert; ungueltige Eingaben werden nie still begrenzt.
   */
  minimum?: number;
  maximum?: number;
  /** Nur ganze Zahlen erlauben (nur mit type "number"). */
  integer?: boolean;
}

// Fehler bei ungueltigem Parameterwert mit stabilem Code fuer die API.
export class ParamValueError extends Error {
  readonly code = 'invalid_param_value' as const;
  readonly param: string;

  constructor(param: string, message: string) {
    super(message);
    this.name = 'ParamValueError';
    this.param = param;
  }
}

// Dezimalformat mit Punkt: klares Vorzeichen, Ziffern, optional ein Punkt
// mit Ziffern. Kein Komma, kein Exponent, kein Hex, kein NaN/Infinity.
const NUMERIC_PARAM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;

// Prueft einen Wert fuer type:"number" (inkl. minimum/maximum/integer) und
// liefert null oder die deutsche Fehlerursache. Kein stilles Clampen.
export function validateNumberValue(
  p: Pick<PackageParam, 'minimum' | 'maximum' | 'integer'>,
  value: unknown
): string | null {
  if (typeof value !== 'string') return 'muss ein String sein';
  const text = value.trim();
  if (!text) return 'darf nicht leer sein';
  if (!NUMERIC_PARAM_RE.test(text)) return 'gueltige Dezimalzahl mit Punkt erwartet';
  const n = Number(text);
  if (!Number.isFinite(n)) return 'muss eine endliche Zahl sein';
  if (p.integer === true && !Number.isInteger(n)) return 'muss eine Ganzzahl sein';
  if (typeof p.minimum === 'number' && Number.isFinite(p.minimum) && n < p.minimum) {
    return `muss mindestens ${p.minimum} sein`;
  }
  if (typeof p.maximum === 'number' && Number.isFinite(p.maximum) && n > p.maximum) {
    return `darf hoechstens ${p.maximum} sein`;
  }
  return null;
}

// Laengengrenze fuer type:"command"-Parameter (einzeiliger Shell-Befehl).
export const COMMAND_PARAM_MAX_LENGTH = 2000;
// Laengengrenze fuer type:"url"-Parameter.
export const URL_PARAM_MAX_LENGTH = 2000;
// Laengengrenze fuer mehrzeilige Text-Parameter (multiline: true).
export const MULTILINE_PARAM_MAX_LENGTH = 2000;

// Prueft einen command-Parameterwert; liefert null oder die Fehlerursache.
export function validateCommandValue(value: unknown): string | null {
  if (typeof value !== 'string') return 'muss ein String sein';
  if (!value.trim()) return 'darf nicht leer sein';
  if (/[\r\n]/.test(value)) return 'darf keine Zeilenumbrueche enthalten (einzeilig)';
  if (value.length > COMMAND_PARAM_MAX_LENGTH) {
    return `darf hoechstens ${COMMAND_PARAM_MAX_LENGTH} Zeichen lang sein`;
  }
  return null;
}

// Prueft einen url-Parameterwert und liefert die normalisierte Base-URL.
// Sensible Ziele (Loopback/Metadaten/Broadcast) werden immer abgelehnt, auch
// mit LAN-Freigabe; private LAN-Ziele prueft die Verbindung/der Haken.
export function validateUrlValue(
  value: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: 'muss ein String sein' };
  if (!value.trim()) return { ok: false, error: 'darf nicht leer sein' };
  if (value.length > URL_PARAM_MAX_LENGTH) {
    return { ok: false, error: `darf hoechstens ${URL_PARAM_MAX_LENGTH} Zeichen lang sein` };
  }
  if (/[\u0000-\u001f\u007f\s]/.test(value)) {
    return { ok: false, error: 'darf keine Steuer-/Leerzeichen enthalten' };
  }
  if (value.includes('${')) return { ok: false, error: 'darf kein ${...} enthalten' };
  if (/['"`\\]/.test(value)) return { ok: false, error: 'darf keine Anfuehrungszeichen enthalten' };
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, error: 'gueltige http(s)-URL erwartet' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'nur http/https erlaubt' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'keine Zugangsdaten in der URL' };
  }
  if (parsed.search || parsed.hash || value.includes('?') || value.includes('#')) {
    return { ok: false, error: 'ohne Query/Fragment' };
  }
  if (isSensitiveHost(parsed.hostname)) {
    return { ok: false, error: 'Loopback-/Metadaten-Adressen sind nicht erlaubt' };
  }
  try {
    return { ok: true, value: normalizeBaseUrl(value) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// Parameter mit type "password" gelten immer als Secret - auch ohne
// explizites secret:true. So bleiben Werte in allen API-Antworten maskiert
// und landen ohne Token-Freigabe nicht im Klartext-Backup.
export function isSecretParam(p: Pick<PackageParam, 'secret' | 'type'>): boolean {
  return p.secret === true || p.type === 'password';
}

// Parameter, die zur Faehigkeit gehoeren und nicht an der Vorlage haengen
// (z. B. freie Shell-Befehle). `type: "command"` ist immer faehigkeitsbezogen.
export function isCapabilityOnlyParam(p: Pick<PackageParam, 'scope' | 'type'>): boolean {
  return p.scope === 'capability' || p.type === 'command' || p.type === 'url';
}

// Beim Vorlagen-Install bleiben Platzhalter faehigkeitsbezogener Parameter
// unersetzt im gespeicherten Manifest stehen (wie ${cap}).
export function templateKeepKeys(m: PackageManifest): string[] {
  return ['cap', ...(m.params ?? []).filter((p) => isCapabilityOnlyParam(p)).map((p) => p.key)];
}

export interface PackageServer {
  name: string;
  transport: 'http' | 'stdio';
  url?: string;
  auth_token?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** npm-Paket, das der Provisioner fuer den stdio-Server bereitstellt. */
  npmSpec?: string;
  /** Zusaetzliche HTTP-Header (nur transport http), Werte per ${key} ersetzbar. */
  headers?: Record<string, string>;
  inventory_prompt?: string;
  sideEffect?: SideEffect;
  enabled?: boolean;
  /**
   * Optionales MCP-Tool, das die Paket-Pruefung als Funktionsprobe aufruft
   * (z. B. mqtt_snapshot). Ohne Angabe prueft der Health-Check nur Prozess
   * und Werkzeugliste.
   */
  healthTool?: string;
}

export interface PackageFunction {
  name: string;
  description?: string;
  template: string;
  parameters?: string | Record<string, unknown>;
  budget?: number;
  inventory_prompt?: string;
  sideEffect?: SideEffect;
}

export interface PackageIndex {
  key: string; // '' = Standard-Index (entity_index)
  config: Record<string, unknown>;
}

export interface PackageAction {
  name: string;
  mode: 'deterministic' | 'llm' | 'hybrid';
  trigger_phrases?: string[];
  fuzzy_threshold?: number;
  system_prompt?: string;
  template?: string;
  function_ref?: string;
  function_args?: string | Record<string, unknown>;
  tools?: string[];
  enabled?: boolean;
  /** Issue #4: deklarierte Wirkung; fehlt = 'write'. */
  side_effect?: 'read' | 'write';
  /** Issue #4: Bestaetigung vor dem Ausfuehren verlangen. */
  confirm?: boolean;
  /** Issue #4 Stufe 3: Parameter-Allowlist je Tool (Tool -> erlaubte Keys). */
  tool_params?: Record<string, string[]>;
  /**
   * Arbeitsweise folgt den Regeln der Faehigkeit (deterministic/hybrid/llm),
   * Trigger werden aus dem Param ${triggers} getrennt. Nur mit function_ref
   * und mode deterministic|hybrid|llm erlaubt. Die Trigger-Trennung aus
   * ${triggers} gilt unabhaengig davon fuer jede Aktion mit
   * trigger_phrases: ["${triggers}"].
   */
  mode_from_rules?: boolean;
  /** Eigener System-Prompt fuer den LLM-Modus (nur mit mode_from_rules). */
  llm_system_prompt?: string;
  /** Tool-Liste fuer den LLM-Modus (nur mit mode_from_rules, nicht leer). */
  llm_tools?: string[];
}

export interface PackageHttpConnection {
  name: string;
  baseUrl: string;
  headers?: Record<string, string>;
  allowPrivate?: boolean;
  timeoutMs?: number;
  description?: string;
  enabled?: boolean;
}

/**
 * Vorgabe-Beispiel einer Vorlage: waehlt der Admin im Formular "Neue
 * Faehigkeit", werden diese Werte vorbefuellt. Wirksam wird nur, was im
 * Formular steht; der Server liest `examples` weder beim Anlegen noch beim
 * Bearbeiten.
 */
export interface PackageExample {
  id: string;
  label: string;
  description?: string;
  title: string;
  params?: Record<string, string>;
  rules?: Partial<PackageRules>;
  functions?: string[];
}

/**
 * Optionale Deklaration einer Vorlage, welche Bausteine eines Treibers sie
 * erwartet (z. B. MCP-Tools, Index-Keys). Der Live-Scan bleibt massgeblich;
 * `uses` ergaenzt die Warnung bei Treiber-Updates/Deaktivierung.
 */
export interface PackageUse {
  /** Treiber-ID. */
  driver: string;
  /** MCP-Tool-Namen des Treibers. */
  tools?: string[];
  /** Index-Keys ('' = Standard-Index). */
  indexes?: string[];
}

export type PackageKind = 'driver' | 'template' | 'capability';

export type PackageRuleMode = 'deterministic' | 'llm' | 'hybrid';
export type PackageFollowUp = 'inherit' | 'yes' | 'no' | 'llm';

export const FOLLOWUP_CHOICES: readonly PackageFollowUp[] = ['inherit', 'yes', 'no', 'llm'];
export const MAX_FOLLOWUP_KEYWORDS = 50;
export const MAX_FOLLOWUP_KEYWORD_LENGTH = 60;

/**
 * Regeln einer Vorlage/Faehigkeit: Vorlage liefert Vorgaben, Faehigkeit
 * speichert die Auswahl. Fehlende Felder fallen auf sichere Defaults zurueck.
 */
export interface PackageRules {
  /** Darf schalten/veraendern (false = nur lesen). */
  write: boolean;
  /** Vor dem Schalten/Aendern nachfragen. */
  confirm: boolean;
  /** Sprachausgabe mit Betonung (SSML). */
  ssml: boolean;
  /** Bei Unsicherheit nachfragen. */
  askWhenUnsure: boolean;
  /** Geraete-/Entity-Index benutzen. */
  index: boolean;
  /** Internet/HTTP benutzen. */
  internet: boolean;
  /** Kommando/Shell erlauben. */
  shell: boolean;
  /** Erlaubte Arbeitsweisen der Faehigkeit. */
  modes: PackageRuleMode[];
  /** Nachfrage offen halten: inherit = globaler Schalter, sonst Vorrang. */
  followUp: PackageFollowUp;
  /** Weiter-Woerter fuer den Modus llm (leer = globale Keywords). */
  followUpKeywords: string[];
}

export const DEFAULT_PACKAGE_RULES: PackageRules = {
  write: false,
  confirm: true,
  ssml: false,
  askWhenUnsure: true,
  index: false,
  internet: false,
  shell: false,
  modes: ['deterministic', 'llm', 'hybrid'],
  followUp: 'inherit',
  followUpKeywords: [],
};

const RULE_BOOLEAN_KEYS = ['write', 'confirm', 'ssml', 'askWhenUnsure', 'index', 'internet', 'shell'] as const;
const RULE_MODES: readonly PackageRuleMode[] = ['deterministic', 'llm', 'hybrid'];

// Gewaehlter Modus aus einer Modus-Liste: Prioritaet llm > hybrid >
// deterministic; Unbekanntes/Leer/kein Array faellt auf deterministic zurueck.
export function selectedRuleMode(modes: unknown): PackageRuleMode {
  if (Array.isArray(modes)) {
    if (modes.includes('llm')) return 'llm';
    if (modes.includes('hybrid')) return 'hybrid';
  }
  return 'deterministic';
}

function normalizeFollowUpKeywords(
  raw: unknown
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'rules.followUpKeywords muss ein Array aus Strings sein' };
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') return { ok: false, error: 'rules.followUpKeywords muss ein Array aus Strings sein' };
    const word = entry.trim().toLowerCase();
    if (!word) continue;
    if (word.length > MAX_FOLLOWUP_KEYWORD_LENGTH) {
      return {
        ok: false,
        error: `rules.followUpKeywords: Eintrag laenger als ${MAX_FOLLOWUP_KEYWORD_LENGTH} Zeichen`,
      };
    }
    if (seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length > MAX_FOLLOWUP_KEYWORDS) {
      return { ok: false, error: `rules.followUpKeywords: hoechstens ${MAX_FOLLOWUP_KEYWORDS} Eintraege` };
    }
  }
  return { ok: true, value: out };
}

function defaultRules(): PackageRules {
  return { ...DEFAULT_PACKAGE_RULES, modes: [...DEFAULT_PACKAGE_RULES.modes], followUpKeywords: [] };
}

function isRuleKey(key: string): boolean {
  return (
    key === 'modes' ||
    key === 'followUp' ||
    key === 'followUpKeywords' ||
    RULE_BOOLEAN_KEYS.includes(key as (typeof RULE_BOOLEAN_KEYS)[number])
  );
}

/** Prueft Regeln und fuellt fehlende Felder mit sicheren Defaults auf. */
export function normalizeRules(
  raw: unknown
): { ok: true; rules: PackageRules } | { ok: false; errors: string[] } {
  if (raw === undefined) return { ok: true, rules: defaultRules() };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['rules muss ein Objekt sein'] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(obj)) {
    if (!isRuleKey(key)) errors.push(`rules: unbekanntes Feld "${key}"`);
  }
  const out = defaultRules();
  for (const key of RULE_BOOLEAN_KEYS) {
    if (obj[key] === undefined) continue;
    if (typeof obj[key] !== 'boolean') errors.push(`rules.${key} muss boolean sein`);
    else out[key] = obj[key] as boolean;
  }
  if (obj.modes !== undefined) {
    const modes = obj.modes;
    if (
      !Array.isArray(modes) ||
      modes.length === 0 ||
      modes.some((mode) => typeof mode !== 'string' || !RULE_MODES.includes(mode as PackageRuleMode))
    ) {
      errors.push('rules.modes muss ein nicht-leeres Array aus deterministic, llm oder hybrid sein');
    } else {
      out.modes = modes as PackageRuleMode[];
    }
  }
  if (obj.followUp !== undefined) {
    if (typeof obj.followUp !== 'string' || !FOLLOWUP_CHOICES.includes(obj.followUp as PackageFollowUp)) {
      errors.push('rules.followUp muss inherit, yes, no oder llm sein');
    } else {
      out.followUp = obj.followUp as PackageFollowUp;
    }
  }
  if (obj.followUpKeywords !== undefined) {
    const kw = normalizeFollowUpKeywords(obj.followUpKeywords);
    if (!kw.ok) errors.push(kw.error);
    else out.followUpKeywords = kw.value;
  }
  return errors.length === 0 ? { ok: true, rules: out } : { ok: false, errors };
}

// Regeln einer Faehigkeit: Die Vorlage liefert Vorgaben/Erlaubtes, der Nutzer
// darf innerhalb dieses Rahmens nur einschraenken. `confirm`, `followUp` und
// `followUpKeywords` sind frei waehlbar (Vorlage = Voreinstellung). Fehlende
// Angaben erben den Vorlagen-Default. Unbekannte Felder und falsche Typen sind
// Fehler.
const CAPABILITY_RESTRICTABLE_RULES = ['write', 'ssml', 'askWhenUnsure', 'index', 'internet', 'shell'] as const;

function cloneRules(rules: PackageRules): PackageRules {
  return { ...rules, modes: [...rules.modes], followUpKeywords: [...rules.followUpKeywords] };
}

// API-Default fuer rules.modes: Fehlt modes in Anfrage/Install und erlaubt die
// Vorlage deterministic, gilt nur ['deterministic'] (Opt-in fuer hybrid/llm,
// wie in der UI). Erlaubt die Vorlage deterministic nicht, gilt ihr erster
// erlaubter Modus - immer ein Singleton.
function defaultCapabilityModes(template: PackageRules): PackageRuleMode[] {
  return template.modes.includes('deterministic') ? ['deterministic'] : [template.modes[0]!];
}

export function validateCapabilityRules(
  templateRaw: unknown,
  requestedRaw: unknown,
  defaultsRaw?: unknown
): { ok: true; rules: PackageRules } | { ok: false; errors: string[] } {
  const tplRes = normalizeRules(templateRaw);
  if (!tplRes.ok) return { ok: false, errors: tplRes.errors.map((e) => `Vorlage: ${e}`) };
  const template = tplRes.rules;
  let base = cloneRules(template);
  base.modes = defaultCapabilityModes(template);
  if (defaultsRaw !== undefined) {
    const defaultsRes = validateCapabilityRules(templateRaw, defaultsRaw);
    if (!defaultsRes.ok) return defaultsRes;
    base = defaultsRes.rules;
  }
  if (requestedRaw === undefined) {
    return { ok: true, rules: cloneRules(base) };
  }
  if (requestedRaw === null || typeof requestedRaw !== 'object' || Array.isArray(requestedRaw)) {
    return { ok: false, errors: ['rules muss ein Objekt sein'] };
  }
  const requested = requestedRaw as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(requested)) {
    if (!isRuleKey(key)) {
      errors.push(`rules: unbekanntes Feld "${key}"`);
    }
  }
  const out = cloneRules(base);
  for (const key of RULE_BOOLEAN_KEYS) {
    const value = requested[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      errors.push(`rules.${key} muss boolean sein`);
      continue;
    }
    if (key === 'confirm') {
      // Nachfragen ist frei waehlbar (keine Sicherheitsgrenze): die Vorlage
      // liefert nur die Voreinstellung, ein/aus sind beide erlaubt.
      out.confirm = value;
      continue;
    }
    if ((CAPABILITY_RESTRICTABLE_RULES as readonly string[]).includes(key)) {
      if (!template[key] && value) {
        errors.push(`rules.${key} darf nicht aktiviert werden (Vorlage erlaubt es nicht)`);
      } else {
        out[key] = value;
      }
    }
  }
  // Nachfrage offen halten und die Weiter-Woerter sind frei waehlbar (keine
  // Sicherheitsgrenze): die Vorlage liefert nur die Voreinstellung.
  if (requested.followUp !== undefined) {
    if (
      typeof requested.followUp !== 'string' ||
      !FOLLOWUP_CHOICES.includes(requested.followUp as PackageFollowUp)
    ) {
      errors.push('rules.followUp muss inherit, yes, no oder llm sein');
    } else {
      out.followUp = requested.followUp as PackageFollowUp;
    }
  }
  if (requested.followUpKeywords !== undefined) {
    const kw = normalizeFollowUpKeywords(requested.followUpKeywords);
    if (!kw.ok) errors.push(kw.error);
    else out.followUpKeywords = kw.value;
  }
  if (requested.modes !== undefined) {
    const modes = requested.modes;
    if (
      !Array.isArray(modes) ||
      modes.length === 0 ||
      modes.some((mode) => typeof mode !== 'string' || !RULE_MODES.includes(mode as PackageRuleMode))
    ) {
      errors.push('rules.modes muss ein nicht-leeres Array aus deterministic, llm oder hybrid sein');
    } else {
      const unique = [...new Set(modes as PackageRuleMode[])];
      const notAllowed = unique.filter((mode) => !template.modes.includes(mode));
      if (notAllowed.length) {
        errors.push(`rules.modes enthaelt von der Vorlage nicht erlaubte Modi: ${notAllowed.join(', ')}`);
      } else {
        out.modes = [selectedRuleMode(unique)];
      }
    }
  }
  return errors.length === 0 ? { ok: true, rules: out } : { ok: false, errors };
}

export const MAX_TRIGGER_PHRASES = 50;
const TRIGGERS_PLACEHOLDER = '${triggers}';

// True nur, wenn der rohe Vorgang trigger_phrases exakt ["${triggers}"] traegt
// (keine gemischten oder festen Arrays).
export function usesTriggersPlaceholder(
  action: Pick<PackageAction, 'trigger_phrases'> | undefined | null
): boolean {
  const phrases = action?.trigger_phrases;
  return Array.isArray(phrases) && phrases.length === 1 && phrases[0] === TRIGGERS_PLACEHOLDER;
}

// Zerlegt Trigger-Listen an Komma/CRLF/LF, trimmt, verwirft Leeres und
// entfernt Duplikate case-insensitiv (erste Schreibweise bleibt). Nach dem
// Split muss mindestens eine und hoechstens MAX_TRIGGER_PHRASES Phrase uebrig
// bleiben.
export function splitTriggerPhrases(raw: string[]): string[] {
  if (!Array.isArray(raw) || raw.some((t) => typeof t !== 'string')) {
    throw new Error('trigger_phrases muss ein String-Array sein');
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.flatMap((t) => t.split(/[,\r\n]+/))) {
    const phrase = part.trim();
    if (!phrase) continue;
    const key = phrase.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
  }
  if (out.length === 0) {
    throw new Error('trigger_phrases darf nach dem Trennen nicht leer sein');
  }
  if (out.length > MAX_TRIGGER_PHRASES) {
    throw new Error(`trigger_phrases darf hoechstens ${MAX_TRIGGER_PHRASES} Eintraege enthalten`);
  }
  return out;
}

function actionTriggerError(name: string, error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`action "${name}": ${message}`);
}

// Zielmodus fuer mode_from_rules: gewaehlt aus rules.modes (Prioritaet
// llm > hybrid > deterministic). Fehlt modes im Aufruf, gilt deterministic,
// wenn die Manifest-Regeln es erlauben, sonst deren gewaehlter Modus.
function resolveRuleMode(
  m: PackageManifest,
  rules: Pick<PackageRules, 'modes' | 'confirm'> | undefined
): PackageRuleMode {
  const ruleModes = rules?.modes;
  if (Array.isArray(ruleModes) && ruleModes.length > 0) return selectedRuleMode(ruleModes);
  const manifestModes = m.rules?.modes;
  if (!Array.isArray(manifestModes) || manifestModes.includes('deterministic')) return 'deterministic';
  return selectedRuleMode(manifestModes);
}

// Loest Aktionen mit mode_from_rules anhand der Faehigkeits-Regeln auf:
// mode = gewaehlter Modus (deterministic/hybrid/llm), confirm aus den Regeln;
// trigger_phrases an Komma/Zeilenumbruch trennen, trimmen, Leeres entfernen.
// Im LLM-Modus kommen system_prompt/tools aus llm_system_prompt/llm_tools
// bzw. dem Funktions-Fallback. Aktionen ohne Marker bleiben unveraendert.
// Reine Funktion (Manifest bleibt unveraendert, Kopie mit neuen Aktionen).
export function resolveRuleActions(
  m: PackageManifest,
  rules: Pick<PackageRules, 'modes' | 'confirm'> | undefined
): PackageManifest {
  if (!m.actions?.length) return m;
  const mode = resolveRuleMode(m, rules);
  const confirm = rules?.confirm === true;
  const actions = m.actions.map((a) => {
    if (a.mode_from_rules !== true) return a;
    let triggerPhrases = a.trigger_phrases;
    if (triggerPhrases !== undefined) {
      try {
        triggerPhrases = splitTriggerPhrases(triggerPhrases);
      } catch (e) {
        throw actionTriggerError(a.name, e);
      }
    }
    const resolved: PackageAction = {
      ...a,
      mode,
      confirm,
      ...(triggerPhrases !== undefined ? { trigger_phrases: triggerPhrases } : {}),
    };
    if (mode === 'llm') {
      resolved.system_prompt = a.llm_system_prompt ?? a.system_prompt;
      resolved.tools =
        Array.isArray(a.llm_tools) && a.llm_tools.length > 0 ? [...a.llm_tools] : [`fn_${a.function_ref}`];
    }
    return resolved;
  });
  return { ...m, actions };
}

const CAP_PLACEHOLDER_RE = /\$\{cap\}/g;
const HAS_CAP_PLACEHOLDER = /\$\{cap\}/;

/** Ersetzt ${cap} rekursiv in allen Strings (fuer Validierung/Substitution). */
export function substituteTemplateCap<T>(value: T, cap: string): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.replace(CAP_PLACEHOLDER_RE, cap);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, val]) => [String(walk(k)), walk(val)])
      );
    }
    return v;
  };
  return walk(value) as T;
}

export interface PackageManifest {
  id: string;
  version: string;
  name: string;
  summary: string;
  description: string;
  /** Herkunft/Autor des Pakets (Community-Vertrauensmodell). */
  author?: string;
  /** Lizenz-Kennung, z. B. "MIT". */
  license?: string;
  /** Sprache des Pakets (BCP-47-Kuerzel, z. B. "de"). Default: de. */
  language?: string;
  /** Projekt-/Doku-Link. */
  homepage?: string;
  /** Darstellungs-Kategorie: Treiber, Funktion oder Kombination. */
  category?: 'driver' | 'function' | 'mixed';
  requires?: string;
  /** Getestete Gateway-Mindestversion (semver); Installation wird sonst abgelehnt. */
  minGatewayVersion?: string;
  params?: PackageParam[];
  servers?: PackageServer[];
  functions?: PackageFunction[];
  indexes?: PackageIndex[];
  actions?: PackageAction[];
  /** Benannte HTTP-Verbindungen (Base-URL + Header + LAN-Freigabe). */
  httpConnections?: PackageHttpConnection[];
  allowTools?: string[];
  setupDocs?: string;
  changelog?: string;
  /**
   * Rezept-Leitlinien fuer die spaetere KI (Entscheidungen, Fragen, Annahmen,
   * Sicherheits-/Nutzungshinweise). Nur UI-Anzeige, max. 4000 Zeichen; fliesst
   * nicht in Agent-Prompt oder Inventory ein.
   */
  guide?: string;
  /** Regel-Vorgaben der Vorlage (fehlende Felder -> sichere Defaults). */
  rules?: Partial<PackageRules>;
  /**
   * Optionale Voreinstellungen fuer neue Faehigkeiten innerhalb von `rules`
   * (Teilmenge der Erlaubnisse, z. B. `write: false` bei erlaubtem `write`).
   * Fehlende Felder erben `rules`; die UI startet damit, die API nutzt sie
   * beim Anlegen ohne `rules`-Angabe. Bestehende Faehigkeiten bleiben gleich.
   */
  ruleDefaults?: Partial<PackageRules>;
  /** Optionale Treiber-Abhaengigkeiten einer Vorlage (Live-Scan bleibt massgeblich). */
  uses?: PackageUse[];
  /** Vorgabe-Beispiele einer Vorlage (nur UI-Vorbefuellung, nie serverseitig angewandt). */
  examples?: PackageExample[];
  /**
   * Explizite Gefahrenhinweise (z. B. destruktive MCP-Tools ohne shell()).
   * Sie erzwingen wie shell()/stdio eine Bestaetigung bei der Installation.
   */
  dangerousItems?: string[];
  /** Paket-Logo als data:image/(svg+xml|png);base64-URI (max. 16.384 Zeichen). */
  logo?: string;
}

export const LOGO_MAX_LENGTH = 16384;
const LOGO_DATA_URI = /^data:image\/(?:svg\+xml|png);base64,[A-Za-z0-9+/]+={0,2}$/;

// Nur eingebettete SVG/PNG-Grafiken sind erlaubt (CSP img-src 'self' data:).
// Alles andere (externe URLs, relative Pfade, fremde MIME-Typen, zu lang,
// kein String) wird abgelehnt.
export function isValidLogo(value: unknown): value is string {
  return typeof value === 'string' && value.length <= LOGO_MAX_LENGTH && LOGO_DATA_URI.test(value);
}

// Zahl-fuer-Zahl-Vergleich zweier "x.y.z"-Versionen: <0, 0, >0.
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function meetsMinVersion(current: string, min: string | undefined): boolean {
  if (!min) return true;
  return compareSemver(current, min) >= 0;
}

// "gefaehrliche Aktion": Templates, die shell() mitbringen (Befehle im
// Gateway-Container). http() gilt als Info (externe Aufrufe), ohne
// Bestaetigungspflicht.
// Host einer literalen http()-URL. Bewusst ohne `new URL`: vor der
// Substitution steht dort oft ein Platzhalter (`http://${host}/x`), den
// `new URL` verwirft - dann fehlte die Gefahrenwarnung (F-001).
function httpUrlHost(raw: string): string | null {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(raw.trim());
  if (!m) return null;
  let host = m[1]!;
  const at = host.lastIndexOf('@');
  if (at >= 0) host = host.slice(at + 1);
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    return end > 1 ? host.slice(1, end) : null;
  }
  host = host.replace(/:\d+$/, '');
  return host || null;
}

// Alle Hosts literaler http()-Aufrufe (Funktionen + Vorgaenge), sortiert.
// Geht in die Gefahrensignatur: aendert ein Parameter den Host, muss neu
// bestaetigt werden (F-001).
function httpHostsOf(m: PackageManifest): string[] {
  const hosts = new Set<string>();
  const templates = [...(m.functions ?? []).map((f) => f.template), ...(m.actions ?? []).map((a) => a.template ?? '')];
  for (const tpl of templates) {
    for (const hit of tpl.matchAll(/\bhttp\(\s*['"]([^'"]+)['"]/g)) {
      const h = httpUrlHost(hit[1]!);
      if (h) hosts.add(h);
    }
  }
  return [...hosts].sort();
}

// Gemeinsame Shell-Erkennung fuer manifestUsesShell und manifestDangerous
// (gleiche Regex, damit Anzeige und Gefahrenliste nicht auseinanderlaufen).
const SHELL_CALL_PATTERN = /\bshell\s*\(/;

// Fuehrt die Vorlage tatsaechlich shell()-Befehle aus? Massgeblich sind die
// Funktions- und Vorgangs-Templates; rules.shell ist nur die Obergrenze und
// dangerousItems sind Freitext-Hinweise (z. B. destruktive MCP-Tools).
export function manifestUsesShell(m: PackageManifest): boolean {
  for (const f of m.functions ?? []) {
    if (SHELL_CALL_PATTERN.test(f.template)) return true;
  }
  for (const a of m.actions ?? []) {
    if (a.template && SHELL_CALL_PATTERN.test(a.template)) return true;
  }
  return false;
}

export function manifestDangerous(m: PackageManifest): { dangerous: boolean; items: string[]; info: string[] } {
  const items: string[] = [];
  const info: string[] = [];
  // Literale http()-URLs werden nicht SSRF-geprueft (dynamische schon).
  // Loopback/Metadaten sind ack-pflichtig, reine LAN-Ziele bleiben Hinweis.
  // Ein Host aus einem Platzhalter ist ack-pflichtig: das Ziel steht erst
  // nach der Substitution fest (F-001).
  const literalHosts = (template: string): { sensitive: string[]; internal: string[]; placeholder: string[] } => {
    const sensitive = new Set<string>();
    const internal = new Set<string>();
    const placeholder = new Set<string>();
    for (const hit of template.matchAll(/\bhttp\(\s*['"]([^'"]+)['"]/g)) {
      const h = httpUrlHost(hit[1]!);
      if (!h) continue;
      if (h.includes('${')) placeholder.add(h);
      else if (isSensitiveHost(h)) sensitive.add(h);
      else if (isPrivateHost(h)) internal.add(h);
    }
    return { sensitive: [...sensitive], internal: [...internal], placeholder: [...placeholder] };
  };
  // stdio-Server starten einen beliebigen Prozess im Gateway-Container
  // (command/args) - immer als gefaehrlich einstufen, unabhaengig vom command.
  for (const s of m.servers ?? []) {
    if (s.transport === 'stdio') {
      items.push(`Server "${s.name}" laeuft als stdio-Prozess (command "${s.command ?? ''}") - fuehrt Programme im Gateway-Container aus`);
    }
  }
  for (const c of m.httpConnections ?? []) {
    if (c.allowPrivate) {
      items.push(`HTTP-Verbindung "${c.name}" (${c.baseUrl}) darf ins private Netz - Bestaetigung erforderlich`);
    }
  }
  for (const f of m.functions ?? []) {
    if (SHELL_CALL_PATTERN.test(f.template)) items.push(`Funktion "${f.name}" nutzt shell() - fuehrt Befehle im Gateway-Container aus`);
    if (/\bhttp\s*\(/.test(f.template)) {
      info.push(`Funktion "${f.name}" nutzt http() - ruft externe URLs auf`);
      const hosts = literalHosts(f.template);
      if (hosts.sensitive.length) {
        items.push(`Funktion "${f.name}" ruft sensible Adresse ${hosts.sensitive.join(', ')} auf (Loopback/Metadaten) - Bestaetigung erforderlich`);
      }
      if (hosts.internal.length) info.push(`Funktion "${f.name}" ruft interne Adresse ${hosts.internal.join(', ')} auf (literale http()-URL)`);
      if (hosts.placeholder.length) {
        items.push(`Funktion "${f.name}" bezieht den http()-Host aus Parametern (${hosts.placeholder.join(', ')}) - Ziel erst nach Substitution bekannt, Bestaetigung erforderlich`);
      }
    }
  }
  for (const a of m.actions ?? []) {
    if (a.template && SHELL_CALL_PATTERN.test(a.template)) items.push(`Vorgang "${a.name}" nutzt shell() - fuehrt Befehle im Gateway-Container aus`);
    if (a.template && /\bhttp\s*\(/.test(a.template)) {
      info.push(`Vorgang "${a.name}" nutzt http() - ruft externe URLs auf`);
      const hosts = literalHosts(a.template);
      if (hosts.sensitive.length) {
        items.push(`Vorgang "${a.name}" ruft sensible Adresse ${hosts.sensitive.join(', ')} auf (Loopback/Metadaten) - Bestaetigung erforderlich`);
      }
      if (hosts.internal.length) info.push(`Vorgang "${a.name}" ruft interne Adresse ${hosts.internal.join(', ')} auf (literale http()-URL)`);
      if (hosts.placeholder.length) {
        items.push(`Vorgang "${a.name}" bezieht den http()-Host aus Parametern (${hosts.placeholder.join(', ')}) - Ziel erst nach Substitution bekannt, Bestaetigung erforderlich`);
      }
    }
  }
  // Vom Paketautor erklaerte Gefahren (z. B. destruktive MCP-Tools), die
  // nicht aus shell()/stdio ableitbar sind.
  for (const item of m.dangerousItems ?? []) items.push(item);
  return { dangerous: items.length > 0, items, info };
}

export interface ShellCommandInfo {
  name: string;
  command: string;
}

// Vollstaendige Shell-Befehle eines aufgeloesten Manifests (fuer die
// Gefahren-Bestaetigung in der UI). Kodiert gespeicherte command-Parameter
// werden vor der Anzeige wieder dekodiert.
export function shellCommandsOf(m: PackageManifest): ShellCommandInfo[] {
  const out: ShellCommandInfo[] = [];
  for (const f of m.functions ?? []) {
    for (const cmd of extractLiterals(f.template).shells) {
      out.push({ name: f.name, command: decodeShellCommand(cmd) });
    }
  }
  for (const a of m.actions ?? []) {
    if (!a.template) continue;
    for (const cmd of extractLiterals(a.template).shells) {
      out.push({ name: a.name, command: decodeShellCommand(cmd) });
    }
  }
  return out;
}

export interface ShellCommandChange {
  name: string;
  from: string;
  to: string;
}

// Aenderungen an Shell-Befehlen zwischen zwei aufgeloesten Manifesten
// (alt -> neu), fuer die Anzeige im Bestaetigungsdialog.
export function shellCommandChanges(oldM: PackageManifest, newM: PackageManifest): ShellCommandChange[] {
  const toMap = (m: PackageManifest): Map<string, string> => {
    const map = new Map<string, string>();
    for (const item of shellCommandsOf(m)) {
      const prev = map.get(item.name);
      map.set(item.name, prev ? `${prev}; ${item.command}` : item.command);
    }
    return map;
  };
  const oldMap = toMap(oldM);
  const newMap = toMap(newM);
  const names = [...new Set([...newMap.keys(), ...oldMap.keys()])];
  const out: ShellCommandChange[] = [];
  for (const name of names) {
    const from = oldMap.get(name) ?? '';
    const to = newMap.get(name) ?? '';
    if (from !== to) out.push({ name, from, to });
  }
  return out;
}

export interface ConnectionUrlChange {
  name: string;
  from: string;
  to: string;
}

// Aenderungen an Verbindungs-Base-URLs zwischen zwei aufgeloesten Manifesten
// (alt -> neu), fuer die Anzeige im PATCH-Bestaetigungsdialog.
export function connectionUrlChanges(oldM: PackageManifest, newM: PackageManifest): ConnectionUrlChange[] {
  const toMap = (m: PackageManifest): Map<string, string> => {
    const map = new Map<string, string>();
    for (const c of m.httpConnections ?? []) map.set(c.name, c.baseUrl);
    return map;
  };
  const oldMap = toMap(oldM);
  const newMap = toMap(newM);
  const names = [...new Set([...newMap.keys(), ...oldMap.keys()])];
  const out: ConnectionUrlChange[] = [];
  for (const name of names) {
    const from = oldMap.get(name) ?? '';
    const to = newMap.get(name) ?? '';
    if (from !== to) out.push({ name, from, to });
  }
  return out;
}

const EXACT_PARAM_PLACEHOLDER_RE = /^\$\{([a-z0-9_]+)\}$/;
const ENV_SECRET_NAME_RE = /(?:KEY|TOKEN|PASSWORD|SECRET)$/i;

// env-Wert fuer die Gefahrensignatur: Bei einem Secret-Parameter, der exakt
// als ${param} in einer passend benannten env-Variable steht, zaehlt der
// Platzhalter statt des aufgeloesten Werts. So loest ein reiner Key-Wechsel
// kein neues Ack aus; alles andere (Nicht-Secret, Praefix/Suffix, andere
// env-Namen wie NODE_OPTIONS) bleibt mit dem aufgeloesten Wert in der Signatur.
function envSignatureValue(
  envName: string,
  resolved: string | undefined,
  rawValue: string | undefined,
  rawParams: PackageParam[] | undefined
): string | undefined {
  const match = typeof rawValue === 'string' ? EXACT_PARAM_PLACEHOLDER_RE.exec(rawValue) : null;
  if (!match || !ENV_SECRET_NAME_RE.test(envName)) return resolved;
  const param = (rawParams ?? []).find((p) => p.key === match[1]);
  if (!param || !isSecretParam(param)) return resolved;
  return rawValue;
}

// Signatur der aufgeloesten, gefaehrlichen Bestandteile. Aendert sich der
// Inhalt (z. B. ein Parameter fliesst in ein shell()-Kommando), muss der
// Nutzer die Konfiguration neu bestaetigen - die blosse Anzahl der
// Gefahrenpunkte reicht als Vergleich nicht aus. `raw` ist das unsubstituierte
// Manifest (fuer die env-Secret-Ausnahme).
export function dangerSignature(m: PackageManifest, raw?: PackageManifest): string {
  return JSON.stringify({
    servers: (m.servers ?? [])
      .filter((s) => s.transport === 'stdio')
      .map((s) => {
        const rawServer = raw?.servers?.find((rs) => rs.transport === 'stdio' && rs.name === s.name);
        const env = s.env
          ? Object.fromEntries(
              Object.entries(s.env).map(([name, value]) => [
                name,
                envSignatureValue(name, value, rawServer?.env?.[name], raw?.params),
              ])
            )
          : null;
        return [s.name, s.command ?? null, s.args ?? null, env, s.npmSpec ?? null];
      }),
    functions: (m.functions ?? [])
      .filter((f) => /\bshell\s*\(/.test(f.template))
      .map((f) => [f.name, f.template]),
    actions: (m.actions ?? [])
      .filter((a) => a.template && /\bshell\s*\(/.test(a.template))
      .map((a) => [a.name, a.template]),
    // Aendert ein Parameter den Host einer literalen http()-URL, muss neu
    // bestaetigt werden (F-001).
    httpHosts: httpHostsOf(m),
    // allow_private einer benannten Verbindung ist sicherheitsrelevant (F-002).
    httpConnections: (m.httpConnections ?? []).map((c) => [c.name, c.baseUrl, c.allowPrivate ? 1 : 0]),
    dangerousItems: m.dangerousItems ?? [],
  });
}

export const MAX_EXAMPLES = 10;
const EXAMPLE_KEYS = ['id', 'label', 'description', 'title', 'params', 'rules', 'functions'] as const;
const EXAMPLE_ID_RE = /^[a-z0-9_-]{1,40}$/;

function exampleStringContainsPlaceholder(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('${');
  if (Array.isArray(value)) return value.some(exampleStringContainsPlaceholder);
  if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).some(exampleStringContainsPlaceholder);
  return false;
}

function validateExamples(
  rawExamples: unknown,
  m: PackageManifest,
  rawManifest: PackageManifest,
  hasCap: boolean,
  errors: string[]
): void {
  if (rawExamples === undefined) return;
  if (!Array.isArray(rawExamples)) {
    errors.push('examples muss ein Array sein');
    return;
  }
  if ((m.servers?.length ?? 0) > 0) {
    errors.push('examples ist nur fuer Vorlagen erlaubt (Treiber duerfen es nicht fuehren)');
  }
  if (rawExamples.length > MAX_EXAMPLES) {
    errors.push(`examples: hoechstens ${MAX_EXAMPLES} Eintraege`);
  }
  const rawParams = new Map((m.params ?? []).map((p) => [p.key, p]));
  const rawFunctionNames = new Set((rawManifest.functions ?? []).map((f) => f.name));
  const subFunctionNames = new Set((m.functions ?? []).map((f) => f.name));
  const seenIds = new Set<string>();
  rawExamples.forEach((rawEntry, index) => {
    const prefix = `examples[${index}]`;
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      errors.push(`${prefix}: muss ein Objekt sein`);
      return;
    }
    const entry = rawEntry as Record<string, unknown>;
    for (const key of Object.keys(entry)) {
      if (!(EXAMPLE_KEYS as readonly string[]).includes(key)) {
        errors.push(`${prefix}: unbekanntes Feld "${key}"`);
      }
    }
    const id = entry.id;
    if (typeof id !== 'string' || !EXAMPLE_ID_RE.test(id)) {
      errors.push(`${prefix}: id fehlt oder ungueltig`);
    } else if (seenIds.has(id)) {
      errors.push(`${prefix}: id "${id}" ist doppelt`);
    } else {
      seenIds.add(id);
    }
    const labelPrefix = typeof id === 'string' && id ? `Beispiel "${id}"` : prefix;
    if (typeof entry.label !== 'string' || !entry.label.trim() || entry.label.length > 60) {
      errors.push(`${labelPrefix}: label fehlt oder laenger als 60 Zeichen`);
    }
    if (entry.description !== undefined && (typeof entry.description !== 'string' || entry.description.length > 200)) {
      errors.push(`${labelPrefix}: description muss ein String mit max. 200 Zeichen sein`);
    }
    if (typeof entry.title !== 'string' || !entry.title.trim() || entry.title.length > 60) {
      errors.push(`${labelPrefix}: title fehlt oder laenger als 60 Zeichen`);
    }
    // ${...} ist in Beispiel-Strings verboten, ausser in `functions`.
    const withoutFunctions: Record<string, unknown> = { ...entry };
    delete withoutFunctions.functions;
    if (exampleStringContainsPlaceholder(withoutFunctions)) {
      errors.push(`${labelPrefix}: ${'$'}{...} ist in Beispielwerten nicht erlaubt`);
    }
    if (entry.params !== undefined) {
      if (!entry.params || typeof entry.params !== 'object' || Array.isArray(entry.params)) {
        errors.push(`${labelPrefix}: params muss ein Objekt Key -> String sein`);
      } else {
        for (const [key, value] of Object.entries(entry.params as Record<string, unknown>)) {
          const param = rawParams.get(key);
          if (!param) {
            errors.push(`${labelPrefix}: Parameter "${key}" ist nicht im Manifest definiert`);
            continue;
          }
          if (isSecretParam(param)) {
            errors.push(`${labelPrefix}: Parameter "${key}" ist geheim und darf nicht im Beispiel stehen`);
            continue;
          }
          if (typeof value !== 'string') {
            errors.push(`${labelPrefix}: Parameter "${key}" muss ein String sein`);
            continue;
          }
          if (param.type === 'command') {
            const err = validateCommandValue(value);
            if (err) errors.push(`${labelPrefix}: Parameter "${key}": ${err}`);
          }
          if (param.type === 'url') {
            const urlRes = validateUrlValue(value);
            if (!urlRes.ok) errors.push(`${labelPrefix}: Parameter "${key}": ${urlRes.error}`);
          }
          if (
            param.type === 'number' ||
            param.minimum !== undefined ||
            param.maximum !== undefined ||
            param.integer !== undefined
          ) {
            const numErr = validateNumberValue(param, value);
            if (numErr) errors.push(`${labelPrefix}: Parameter "${key}": ${numErr}`);
          }
        }
      }
    }
    if (entry.rules !== undefined) {
      const rulesRes = validateCapabilityRules(m.rules, entry.rules);
      if (!rulesRes.ok) errors.push(...rulesRes.errors.map((e) => `${labelPrefix}: ${e}`));
    }
    if (entry.functions !== undefined) {
      if (!Array.isArray(entry.functions) || entry.functions.length === 0) {
        errors.push(`${labelPrefix}: functions muss ein nicht-leeres String-Array sein`);
      } else {
        const seen = new Set<string>();
        for (const fn of entry.functions) {
          if (typeof fn !== 'string') {
            errors.push(`${labelPrefix}: functions muss ein String-Array sein`);
            continue;
          }
          if (seen.has(fn)) {
            errors.push(`${labelPrefix}: Funktion "${fn}" ist doppelt`);
            continue;
          }
          seen.add(fn);
          const resolved = hasCap ? substituteTemplateCap(fn, 'demo') : fn;
          if (!rawFunctionNames.has(fn) && !subFunctionNames.has(fn) && !subFunctionNames.has(resolved)) {
            errors.push(`${labelPrefix}: Funktion "${fn}" unbekannt`);
          }
        }
      }
    }
  });
}

export function validateManifest(
  raw: unknown,
  opts: { trustUrlPrivate?: boolean } = {}
): { ok: true; manifest: PackageManifest } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const original = raw as PackageManifest | null;
  if (!original || typeof original !== 'object') return { ok: false, errors: ['Manifest ist kein Objekt'] };
  // Vorlagen benutzen ${cap} als technischen Capability-Platzhalter. Fuer die
  // Namensregeln wird mit einem Dummy-Slug geprueft; zurueckgegeben wird das
  // unveraenderte Manifest.
  const hasCap = HAS_CAP_PLACEHOLDER.test(JSON.stringify(original));
  const m = hasCap ? substituteTemplateCap(original, 'demo') : original;
  if (!m.id || !/^[a-z0-9_-]{1,40}$/.test(m.id)) errors.push('id fehlt oder ungueltig');
  if (!m.version || !/^\d+\.\d+\.\d+$/.test(m.version)) errors.push('version fehlt oder kein semver');
  if (!m.name || typeof m.name !== 'string') errors.push('name fehlt');
  if (!m.summary || typeof m.summary !== 'string') errors.push('summary fehlt');
  if (m.language !== undefined && (typeof m.language !== 'string' || !/^[a-z]{2}(-[A-Za-z]{2})?$/.test(m.language))) errors.push('language muss ein Sprachkuerzel wie "de" sein');
  if (m.author !== undefined && typeof m.author !== 'string') errors.push('author muss ein String sein');
  if (m.license !== undefined && typeof m.license !== 'string') errors.push('license muss ein String sein');
  if (m.minGatewayVersion !== undefined && (typeof m.minGatewayVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.minGatewayVersion))) errors.push('minGatewayVersion muss semver (x.y.z) sein');
  if (m.category !== undefined && m.category !== 'driver' && m.category !== 'function' && m.category !== 'mixed') errors.push('category muss driver, function oder mixed sein');
  if (m.logo !== undefined && !isValidLogo(m.logo)) errors.push('logo muss eine data:image/(svg+xml|png);base64-URI mit max. 16384 Zeichen sein');
  if (m.guide !== undefined && (typeof m.guide !== 'string' || m.guide.length > 4000)) errors.push('guide muss ein String mit max. 4000 Zeichen sein');
  if (m.servers !== undefined) {
    if (!Array.isArray(m.servers)) errors.push('servers muss ein Array sein');
    else {
      for (const s of m.servers) {
        if (!s?.name) errors.push('server ohne name');
        if (s?.transport !== 'http' && s?.transport !== 'stdio') errors.push(`server "${s?.name}": transport muss http oder stdio sein`);
        if (s?.transport === 'http' && !s.url) errors.push(`server "${s.name}": url erforderlich`);
        if (s?.transport === 'stdio' && !s.command) errors.push(`server "${s.name}": command erforderlich`);
        if (s?.npmSpec !== undefined && (typeof s.npmSpec !== 'string' || !s.npmSpec.trim())) errors.push(`server "${s.name}": npmSpec muss ein nicht-leerer String sein`);
        if (s?.headers !== undefined) {
          if (s.transport !== 'http') errors.push(`server "${s.name}": headers nur bei transport http`);
          else if (typeof s.headers !== 'object' || s.headers === null || Array.isArray(s.headers)) errors.push(`server "${s.name}": headers muss ein Objekt sein`);
          else if (Object.entries(s.headers).some(([k, v]) => !/^[A-Za-z0-9-]+$/.test(k) || typeof v !== 'string')) errors.push(`server "${s.name}": headers braucht gueltige Namen und String-Werte`);
        }
        if (s?.sideEffect !== undefined && s.sideEffect !== 'read' && s.sideEffect !== 'write') errors.push(`server "${s.name}": sideEffect muss read oder write sein`);
        if (s?.healthTool !== undefined && (typeof s.healthTool !== 'string' || !/^[a-z0-9_]{1,60}$/.test(s.healthTool))) {
          errors.push(`server "${s.name}": healthTool muss ein Tool-Name sein`);
        }
      }
    }
  }
  if (m.httpConnections !== undefined) {
    if (!Array.isArray(m.httpConnections)) errors.push('httpConnections muss ein Array sein');
    else {
      for (const c of m.httpConnections) {
        if (!c?.name || !/^[a-z0-9_]{2,40}$/.test(c.name)) errors.push(`httpConnection-Name ungueltig: ${c?.name ?? '(leer)'}`);
        if (!c || typeof c.baseUrl !== 'string') errors.push(`httpConnection "${c?.name}": baseUrl fehlt`);
        else if (!c.baseUrl.includes('${')) {
          try {
            const u = new URL(c.baseUrl);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error();
            if (u.username || u.password || u.search || u.hash) throw new Error();
            if (isPrivateHost(u.hostname) && c.allowPrivate !== true) {
              errors.push(`httpConnection "${c.name}": privates Ziel braucht allowPrivate (LAN-Freigabe/Haken setzen)`);
            }
          } catch {
            errors.push(`httpConnection "${c.name}": baseUrl muss eine http(s)-URL ohne Zugangsdaten/Query sein`);
          }
        }
        if (c?.headers !== undefined) {
          if (!c.headers || typeof c.headers !== 'object' || Array.isArray(c.headers)) {
            errors.push(`httpConnection "${c?.name}": headers muss ein Objekt sein`);
          } else if (
            Object.entries(c.headers).some(
              ([k, v]) => !/^[A-Za-z0-9-]{1,64}$/.test(k) || typeof v !== 'string' || /[\r\n]/.test(v)
            )
          ) {
            errors.push(`httpConnection "${c?.name}": headers braucht gueltige Namen und String-Werte`);
          }
        }
        if (c?.allowPrivate !== undefined && typeof c.allowPrivate !== 'boolean') errors.push(`httpConnection "${c?.name}": allowPrivate muss boolean sein`);
        if (c?.timeoutMs !== undefined && (!Number.isInteger(c.timeoutMs) || c.timeoutMs < 100 || c.timeoutMs > 60000)) errors.push(`httpConnection "${c?.name}": timeoutMs muss 100-60000 sein`);
      }
    }
  }
  if (m.functions !== undefined) {
    if (!Array.isArray(m.functions)) errors.push('functions muss ein Array sein');
    else {
      for (const f of m.functions) {
        if (!f?.name || !/^[a-z0-9_]{1,60}$/.test(f.name)) errors.push(`function-Name ungueltig: ${f?.name ?? '(leer)'}`);
        if (f && typeof f.template !== 'string') errors.push(`function "${f.name}": template fehlt`);
        if (f?.sideEffect !== undefined && f.sideEffect !== 'read' && f.sideEffect !== 'write') errors.push(`function "${f.name}": sideEffect muss read oder write sein`);
      }
    }
  }
  if (m.indexes !== undefined) {
    if (!Array.isArray(m.indexes)) errors.push('indexes muss ein Array sein');
    else {
      for (const ix of m.indexes) {
        if (!ix || typeof ix.key !== 'string' || !/^[a-z0-9_]{0,30}$/.test(ix.key)) errors.push('index-key ungueltig');
        if (!ix?.config || typeof ix.config !== 'object' || typeof ix.config.tool !== 'string') errors.push('index-config braucht ein "tool"');
      }
    }
  }
  if (m.actions !== undefined) {
    if (!Array.isArray(m.actions)) errors.push('actions muss ein Array sein');
    else {
      for (const a of m.actions) {
        if (!a?.name || !/^[a-z0-9_-]{1,60}$/.test(a.name)) errors.push(`action-Name ungueltig: ${a?.name ?? '(leer)'}`);
        if (a && a.mode !== 'deterministic' && a.mode !== 'llm' && a.mode !== 'hybrid') errors.push(`action "${a.name}": mode muss deterministic, llm oder hybrid sein`);
        // ${triggers} ist als String-Array-Eintrag gueltig; getrennt wird erst
        // bei der Substitution (substituteManifest).
        if (a?.trigger_phrases !== undefined && (!Array.isArray(a.trigger_phrases) || a.trigger_phrases.some((t) => typeof t !== 'string'))) errors.push(`action "${a?.name}": trigger_phrases muss ein String-Array sein`);
        if (a?.fuzzy_threshold !== undefined && (typeof a.fuzzy_threshold !== 'number' || a.fuzzy_threshold < 0 || a.fuzzy_threshold > 1)) errors.push(`action "${a?.name}": fuzzy_threshold muss zwischen 0 und 1 liegen`);
        if (a?.function_ref !== undefined && (typeof a.function_ref !== 'string' || !/^[a-z0-9_]{1,60}$/.test(a.function_ref))) errors.push(`action "${a?.name}": function_ref ungueltig`);
        if (a?.side_effect !== undefined && a.side_effect !== 'read' && a.side_effect !== 'write') errors.push(`action "${a?.name}": side_effect muss read oder write sein`);
        if (a?.confirm !== undefined && typeof a.confirm !== 'boolean') errors.push(`action "${a?.name}": confirm muss boolean sein`);
        if (a?.mode_from_rules !== undefined && typeof a.mode_from_rules !== 'boolean') {
          errors.push(`action "${a?.name}": mode_from_rules muss boolean sein`);
        }
        if (a?.mode_from_rules === true) {
          if (!a.function_ref) errors.push(`action "${a?.name}": mode_from_rules braucht function_ref`);
        }
        if (a?.llm_system_prompt !== undefined) {
          if (typeof a.llm_system_prompt !== 'string') {
            errors.push(`action "${a?.name}": llm_system_prompt muss ein String sein`);
          }
          if (a.mode_from_rules !== true) {
            errors.push(`action "${a?.name}": llm_system_prompt nur mit mode_from_rules erlaubt`);
          }
        }
        if (a?.llm_tools !== undefined) {
          if (
            !Array.isArray(a.llm_tools) ||
            a.llm_tools.length === 0 ||
            a.llm_tools.some((t) => typeof t !== 'string' || !/^[a-z0-9_-]{1,60}$/.test(t))
          ) {
            errors.push(`action "${a?.name}": llm_tools muss ein nicht-leeres Array aus Tool-Namen sein`);
          }
          if (a.mode_from_rules !== true) {
            errors.push(`action "${a?.name}": llm_tools nur mit mode_from_rules erlaubt`);
          }
        }
        if (a?.tool_params !== undefined) {
          const tp = a.tool_params as unknown;
          const bad =
            !tp ||
            typeof tp !== 'object' ||
            Array.isArray(tp) ||
            Object.entries(tp as Record<string, unknown>).some(
              ([tool, keys]) =>
                !/^[a-z0-9_-]{1,60}$/.test(tool) ||
                !Array.isArray(keys) ||
                keys.length === 0 ||
                (keys as unknown[]).some((k) => typeof k !== 'string' || !k.trim())
            );
          if (bad) errors.push(`action "${a?.name}": tool_params muss ein Objekt Tool->nicht-leeres String-Array sein`);
        }
      }
    }
  }
  if (m.allowTools !== undefined) {
    if (!Array.isArray(m.allowTools) || m.allowTools.some((t) => !/^[a-z0-9_*]{1,60}$/.test(t))) {
      errors.push('allowTools muss ein Array aus Tool-Namen sein');
    }
  }
  if (m.dangerousItems !== undefined) {
    if (
      !Array.isArray(m.dangerousItems) ||
      m.dangerousItems.some((t) => typeof t !== 'string' || !t.trim() || t.length > 300)
    ) {
      errors.push('dangerousItems muss ein Array aus nicht-leeren Hinweistexten (max. 300 Zeichen) sein');
    }
  }
  if (m.params !== undefined) {
    if (!Array.isArray(m.params)) errors.push('params muss ein Array sein');
    else {
      for (const p of m.params) {
        if (!p || !/^[a-z0-9_]{1,40}$/.test(p.key ?? '')) errors.push('param-key ungueltig');
        if (!p?.label) errors.push(`param "${p?.key}": label fehlt`);
        if (p?.type !== undefined && p.type !== 'text' && p.type !== 'password' && p.type !== 'number' && p.type !== 'command' && p.type !== 'url') {
          errors.push(`param "${p.key}": type muss text, password, number, command oder url sein`);
        }
        if (p?.type === 'command') {
          if (p.default !== undefined) errors.push(`param "${p.key}": command-Parameter darf kein default haben`);
          if (p.secret === true) errors.push(`param "${p.key}": command-Parameter darf nicht secret sein`);
        }
        if (p?.type === 'url') {
          if (p.scope !== 'capability') errors.push(`param "${p.key}": url-Parameter braucht scope capability`);
          if (p.secret === true) errors.push(`param "${p.key}": url-Parameter darf nicht secret sein`);
          if (p.default !== undefined) {
            const urlRes = validateUrlValue(p.default);
            if (!urlRes.ok) errors.push(`param "${p.key}": default ${urlRes.error}`);
          }
        }
        if (p?.scope !== undefined && p.scope !== 'capability') {
          errors.push(`param "${p.key}": scope muss capability sein`);
        }
        if (p?.help !== undefined && typeof p.help !== 'string') errors.push(`param "${p.key}": help muss ein String sein`);
        if (Object.prototype.hasOwnProperty.call(p ?? {}, 'pattern')) {
          errors.push(`param "${p.key}": pattern wird nicht unterstuetzt`);
        }
        const hasNumericConstraint =
          p?.minimum !== undefined || p?.maximum !== undefined || p?.integer !== undefined;
        if (hasNumericConstraint && p?.type !== 'number') {
          errors.push(`param "${p.key}": minimum/maximum/integer sind nur fuer type number erlaubt`);
        }
        if (p?.minimum !== undefined && (typeof p.minimum !== 'number' || !Number.isFinite(p.minimum))) {
          errors.push(`param "${p.key}": minimum muss eine endliche Zahl sein`);
        }
        if (p?.maximum !== undefined && (typeof p.maximum !== 'number' || !Number.isFinite(p.maximum))) {
          errors.push(`param "${p.key}": maximum muss eine endliche Zahl sein`);
        }
        if (
          typeof p?.minimum === 'number' &&
          Number.isFinite(p.minimum) &&
          typeof p?.maximum === 'number' &&
          Number.isFinite(p.maximum) &&
          p.minimum > p.maximum
        ) {
          errors.push(`param "${p.key}": minimum darf nicht groesser als maximum sein`);
        }
        if (p?.integer !== undefined && typeof p.integer !== 'boolean') {
          errors.push(`param "${p.key}": integer muss boolean sein`);
        }
        if (p?.type === 'number' && p.default !== undefined) {
          const numErr = validateNumberValue(p, p.default);
          if (numErr) errors.push(`param "${p.key}": default ${numErr}`);
        }
        if (p?.multiline !== undefined && typeof p.multiline !== 'boolean') {
          errors.push(`param "${p.key}": multiline muss boolean sein`);
        }
        if (p?.multiline === true) {
          if (p.type !== undefined && p.type !== 'text') {
            errors.push(`param "${p.key}": multiline ist nur fuer type text erlaubt`);
          }
          if (isSecretParam(p)) errors.push(`param "${p.key}": multiline darf nicht secret sein`);
          if (typeof p.default === 'string' && p.default.length > MULTILINE_PARAM_MAX_LENGTH) {
            errors.push(`param "${p.key}": default darf hoechstens ${MULTILINE_PARAM_MAX_LENGTH} Zeichen lang sein`);
          }
        }
        if (p?.showWhenMode !== undefined) {
          if (p.showWhenMode !== 'hybrid' && p.showWhenMode !== 'llm') {
            errors.push(`param "${p.key}": showWhenMode muss hybrid oder llm sein`);
          }
          if (p.scope !== 'capability') errors.push(`param "${p.key}": showWhenMode braucht scope capability`);
          if (isSecretParam(p)) errors.push(`param "${p.key}": showWhenMode darf nicht secret sein`);
        }
      }
    }
  }
  validateCommandParamUsage(m, errors);
  validateUrlParamUsage(m, errors, opts.trustUrlPrivate === true);
  validateExamples(original.examples, m, original, hasCap, errors);
  if (m.rules !== undefined) {
    const rules = normalizeRules(m.rules);
    if (!rules.ok) errors.push(...rules.errors);
    // LLM-Modus braucht je mode_from_rules-Aktion eine nicht-leere Tool-Liste
    // (llm_tools oder Fallback fn_<function_ref>).
    if (Array.isArray(m.rules.modes) && m.rules.modes.includes('llm')) {
      for (const a of m.actions ?? []) {
        if (a?.mode_from_rules !== true) continue;
        const declared = Array.isArray(a.llm_tools) ? a.llm_tools : [];
        const tools = declared.length > 0 ? declared : a.function_ref ? [`fn_${a.function_ref}`] : [];
        if (tools.length === 0 || tools.some((t) => typeof t !== 'string' || !t)) {
          errors.push(`action "${a.name}": LLM-Modus braucht llm_tools oder function_ref`);
        }
      }
    }
  }
  if (m.ruleDefaults !== undefined) {
    if (m.rules === undefined) {
      errors.push('ruleDefaults braucht rules');
    } else {
      const defaults = validateCapabilityRules(m.rules, m.ruleDefaults);
      if (!defaults.ok) errors.push(...defaults.errors.map((e) => `ruleDefaults: ${e}`));
    }
  }
  if (m.uses !== undefined) {
    if ((m.servers?.length ?? 0) > 0) {
      errors.push('uses ist nur fuer Vorlagen erlaubt (Treiber duerfen es nicht fuehren)');
    }
    if (!Array.isArray(m.uses)) {
      errors.push('uses muss ein Array sein');
    } else {
      for (const entry of m.uses) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          errors.push('uses-Eintrag muss ein Objekt sein');
          continue;
        }
        const e = entry as unknown as Record<string, unknown>;
        for (const key of Object.keys(e)) {
          if (key !== 'driver' && key !== 'tools' && key !== 'indexes') {
            errors.push(`uses: unbekanntes Feld "${key}"`);
          }
        }
        if (typeof e.driver !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(e.driver)) {
          errors.push('uses.driver fehlt oder ungueltig');
        }
        if (
          e.tools !== undefined &&
          (!Array.isArray(e.tools) ||
            e.tools.some((t) => typeof t !== 'string' || !/^[a-z0-9_*]{1,60}$/.test(t)))
        ) {
          errors.push('uses.tools muss ein Array aus Tool-Namen sein');
        }
        if (
          e.indexes !== undefined &&
          (!Array.isArray(e.indexes) ||
            e.indexes.some((k) => typeof k !== 'string' || !/^[a-z0-9_]{0,30}$/.test(k)))
        ) {
          errors.push('uses.indexes muss ein Array aus Index-Keys sein');
        }
      }
    }
  }
  if (hasCap && (m.params ?? []).some((p) => p.key === 'cap')) {
    errors.push('param-key "cap" ist fuer den Platzhalter ${cap} reserviert');
  }
  return errors.length === 0 ? { ok: true, manifest: original } : { ok: false, errors };
}

// Gespeicherte Manifeste (DB) sind bereits beim Install validiert; nur der
// Faehigkeits-Snapshot traegt die vom Server gesetzte Laufzeit-Freigabe
// (allowPrivate an der url-Verbindung). Externe Manifeste bleiben streng.
export function validateStoredManifest(
  raw: unknown
): { ok: true; manifest: PackageManifest } | { ok: false; errors: string[] } {
  return validateManifest(raw, { trustUrlPrivate: true });
}

// type:"command"-Parameter duerfen genau einmal im Manifest vorkommen, und
// zwar als einziges Argument von shell('${key}') in einem Funktions-Template.
// Alles andere (Name, URL, Header, MCP-Args, inventory_prompt, Aktionen,
// mehrfach oder mit Praefix/Suffix) wird abgelehnt.
function validateCommandParamUsage(m: PackageManifest, errors: string[]): void {
  const keys = (m.params ?? []).filter((p) => p?.type === 'command').map((p) => p.key);
  if (keys.length === 0) return;
  const keySet = new Set(keys);
  const counts = new Map<string, number>();
  const valid = new Map<string, number>();
  const shellRes = new Map<string, RegExp>(
    keys.map((key) => [key, new RegExp(`\\bshell\\(\\s*(['"])\\$\\{${key}\\}\\1\\s*\\)`, 'g')])
  );
  const scan = (value: unknown, isFunctionTemplate: boolean): void => {
    if (typeof value === 'string') {
      for (const hit of value.matchAll(/\$\{([a-z0-9_]+)\}/g)) {
        const key = hit[1]!;
        if (!keySet.has(key)) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      if (isFunctionTemplate) {
        for (const key of keys) {
          const n = (value.match(shellRes.get(key)!) ?? []).length;
          if (n) valid.set(key, (valid.get(key) ?? 0) + n);
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) scan(item, false);
      return;
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value as Record<string, unknown>)) scan(item, false);
    }
  };
  const rest: Record<string, unknown> = { ...m };
  delete rest.params;
  delete rest.functions;
  scan(rest, false);
  for (const f of m.functions ?? []) {
    if (!f || typeof f !== 'object') continue;
    const other: Record<string, unknown> = { ...f };
    delete other.template;
    scan(other, false);
    scan(f.template, true);
  }
  for (const key of keys) {
    if ((counts.get(key) ?? 0) !== 1 || (valid.get(key) ?? 0) !== 1) {
      errors.push(
        `param "${key}": command-Parameter darf nur einmal als shell('${key}') in einem Funktions-Template verwendet werden`
      );
    }
  }
}

// type:"url"-Parameter: Wert nur in einer Verbindung, und zwar als
// vollstaendiger baseUrl ('${key}'). Alles andere (Template, Header, weitere
// Verbindung, Praefix/Suffix) wird abgelehnt; die Verbindung darf selbst kein
// allowPrivate setzen (das kommt nur aus der Laufzeit-Freigabe des Formulars,
// vertrauenswuerdig nur im gespeicherten Faehigkeits-Snapshot).
function validateUrlParamUsage(m: PackageManifest, errors: string[], trustUrlPrivate: boolean): void {
  const keys = (m.params ?? []).filter((p) => p?.type === 'url').map((p) => p.key);
  if (keys.length === 0) return;
  const keySet = new Set(keys);
  const counts = new Map<string, number>();
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      for (const hit of value.matchAll(/\$\{([a-z0-9_]+)\}/g)) {
        if (keySet.has(hit[1]!)) counts.set(hit[1]!, (counts.get(hit[1]!) ?? 0) + 1);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value as Record<string, unknown>)) walk(item);
    }
  };
  walk(m);
  for (const key of keys) {
    const bound = (m.httpConnections ?? []).filter((c) => c?.baseUrl === `\${${key}}`);
    if (bound.length !== 1 || (counts.get(key) ?? 0) !== 1) {
      errors.push(
        `param "${key}": url-Parameter darf nur einmal als vollstaendige httpConnections[].baseUrl verwendet werden`
      );
      continue;
    }
    const connection = bound[0]!;
    if (!trustUrlPrivate && connection.allowPrivate !== undefined) {
      errors.push(`httpConnection "${connection.name}": Verbindung eines url-Parameters darf kein allowPrivate setzen`);
    }
  }
}

export function parseManifest(text: string): { ok: true; manifest: PackageManifest } | { ok: false; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Manifest ist kein gueltiges JSON'] };
  }
  return validateManifest(raw);
}

// ${param} in String-Feldern ersetzen; unbekannte Platzhalter schlagen fehl.
// Hinweis: command-Parameter duerfen NICHT roh in Template-Quelltext landen -
// substituteManifest schleust sie ueber substituteTemplateParams als
// escaped String-Literal, nie ueber diese Funktion.
export function substituteParams(text: string, params: Record<string, string>, keep: string[] = []): string {
  const kept = new Set(keep);
  return text.replace(/\$\{([a-z0-9_]+)\}/g, (full, key: string) => {
    if (kept.has(key)) return full;
    const v = params[key];
    if (v == null) throw new Error(`Platzhalter ${key} hat keinen Wert`);
    return v;
  });
}

// Platzhalter in Template-Strings (und allen anderen Manifest-Strings)
// ersetzen. command-Parameter werden nur in der Form shell('${key}') bzw.
// shell("${key}") akzeptiert und als kodiertes String-Literal eingesetzt; eine
// Verwendung ausserhalb dieser Form ist ein Fehler. Alles in einem Durchgang,
// damit Werte nicht erneut als Platzhalter interpretiert werden.
function substituteTemplateParams(
  text: string,
  values: Record<string, string>,
  keep: string[],
  commandKeys: Set<string>
): string {
  if (![...commandKeys].some((key) => text.includes(`\${${key}}`))) {
    return substituteParams(text, values, keep);
  }
  const kept = new Set(keep);
  const keyAlt = [...commandKeys].join('|');
  const re = new RegExp(`\\bshell\\(\\s*(['"])\\$\\{(${keyAlt})\\}\\1\\s*\\)|\\$\\{([a-z0-9_]+)\\}`, 'g');
  return text.replace(re, (full, quote: string | undefined, cmdKey: string | undefined, key: string | undefined) => {
    if (cmdKey) {
      if (kept.has(cmdKey)) return full;
      const v = values[cmdKey];
      if (v == null) throw new Error(`Platzhalter ${cmdKey} hat keinen Wert`);
      return `shell(${quote}${encodeShellCommand(v)}${quote})`;
    }
    const k = key!;
    if (kept.has(k)) return full;
    if (commandKeys.has(k)) {
      throw new Error(`command-Parameter "${k}" darf nur als shell('${k}') verwendet werden`);
    }
    const v = values[k];
    if (v == null) throw new Error(`Platzhalter ${k} hat keinen Wert`);
    return v;
  });
}

export function requiredParams(m: PackageManifest): string[] {
  const keys = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      for (const match of v.matchAll(/\$\{([a-z0-9_]+)\}/g)) {
        // ${cap} ist der Vorlagen-Platzhalter fuer den Faehigkeits-Slug.
        if (match[1] !== 'cap') keys.add(String(match[1]));
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk({ servers: m.servers, functions: m.functions, indexes: m.indexes, actions: m.actions, httpConnections: m.httpConnections });
  return [...keys];
}

/**
 * Loest Parameterwerte auf (provided -> default -> leer) und prueft Pflicht,
 * command, url und multiline fuer alle Keys. Zahlenfelder (type "number" oder
 * mit minimum/maximum/integer) werden dezimal mit Punkt, endlich, optional
 * ganzzahlig und innerhalb der inklusiven Grenzen verlangt (ParamValueError).
 * Mit `opts.changedKeys` laufen diese neuen Zahlen-/Bereichspruefungen nur
 * fuer die genannten Keys (Grossvater fuer unveraenderte Altwerte); ohne
 * `opts` werden alle Keys geprueft.
 */
export function paramValues(
  m: PackageManifest,
  provided: Record<string, string> = {},
  opts: { changedKeys?: ReadonlySet<string> } = {}
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of m.params ?? []) {
    let v = provided[p.key] ?? p.default ?? '';
    // Mehrzeilige Textfelder: leerer Wert faellt auf den Default zurueck,
    // Werte behalten Zeilenumbrueche (keine Einzeilen-Normalisierung).
    if (p.multiline === true && String(v).trim() === '' && p.default !== undefined) v = p.default;
    if (p.required && !String(v).trim()) throw new Error(`Parameter "${p.label}" ist erforderlich`);
    if (p.type === 'command') {
      const err = validateCommandValue(String(v));
      if (err) throw new Error(`Parameter "${p.label}": ${err}`);
    }
    if (p.type === 'url') {
      const urlRes = validateUrlValue(String(v));
      if (!urlRes.ok) throw new Error(`Parameter "${p.label}": ${urlRes.error}`);
      out[p.key] = urlRes.value;
      continue;
    }
    if (p.multiline === true && String(v).length > MULTILINE_PARAM_MAX_LENGTH) {
      throw new Error(`Parameter "${p.label}": darf hoechstens ${MULTILINE_PARAM_MAX_LENGTH} Zeichen lang sein`);
    }
    const isNumeric =
      p.type === 'number' || p.minimum !== undefined || p.maximum !== undefined || p.integer !== undefined;
    if (isNumeric && (opts.changedKeys === undefined || opts.changedKeys.has(p.key))) {
      const text = String(v);
      const err = validateNumberValue(p, text);
      if (err) throw new ParamValueError(p.key, `Parameter "${p.label}": ${err}`);
      out[p.key] = text.trim();
      continue;
    }
    out[p.key] = String(v);
  }
  return out;
}

const PLACEHOLDER_VALUE_RE = /^\$\{[A-Za-z0-9_]+\}$/;

// Kopie fuer die Experten-Sicht (read-only Manifest-JSON): Secret-Werte werden
// maskiert wie in den uebrigen Admin-Antworten; ${param}-Platzhalter bleiben
// sichtbar, weil sie die Verdrahtung zeigen und kein Geheimnis sind.
export function maskManifestSecrets(m: PackageManifest): PackageManifest {
  const clone = JSON.parse(JSON.stringify(m)) as PackageManifest;
  const maskValue = (value: unknown): unknown => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    if (!trimmed || PLACEHOLDER_VALUE_RE.test(trimmed)) return value;
    return '(gesetzt)';
  };
  const maskMap = (map: Record<string, string> | undefined): Record<string, string> | undefined => {
    if (!map || typeof map !== 'object') return map;
    return Object.fromEntries(
      Object.entries(map).map(([key, value]) => [key, String(maskValue(value) ?? '')])
    );
  };
  for (const p of clone.params ?? []) {
    if (isSecretParam(p) && typeof p.default === 'string' && p.default) p.default = '(gesetzt)';
  }
  for (const s of clone.servers ?? []) {
    if (s.auth_token) s.auth_token = String(maskValue(s.auth_token) ?? '');
    if (s.env) s.env = maskMap(s.env);
    if (s.headers) s.headers = maskMap(s.headers);
  }
  for (const c of clone.httpConnections ?? []) {
    if (c.headers) c.headers = maskMap(c.headers);
  }
  return clone;
}

export function substituteManifest(
  m: PackageManifest,
  values: Record<string, string>,
  opts: { keep?: string[] } = {}
): PackageManifest {
  const commandKeys = new Set((m.params ?? []).filter((p) => p?.type === 'command').map((p) => p.key));
  for (const key of commandKeys) {
    const v = values[key];
    if (v == null) continue;
    const err = validateCommandValue(v);
    if (err) throw new Error(`Parameter "${key}": ${err}`);
  }
  const sub = (v: unknown): unknown => {
    if (typeof v === 'string') return substituteTemplateParams(v, values, opts.keep ?? [], commandKeys);
    if (Array.isArray(v)) return v.map(sub);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, val]) => [k, sub(val)]));
    return v;
  };
  const rawActions = m.actions ?? [];
  const copy = JSON.parse(JSON.stringify(m)) as PackageManifest;
  const replaced = sub({
    servers: copy.servers,
    functions: copy.functions,
    indexes: copy.indexes,
    actions: copy.actions,
    httpConnections: copy.httpConnections,
  }) as {
    servers?: PackageManifest['servers'];
    functions?: PackageManifest['functions'];
    indexes?: PackageManifest['indexes'];
    actions?: PackageAction[];
    httpConnections?: PackageManifest['httpConnections'];
  };
  // ${triggers}-Platzhalter generisch fuer alle Aktionen aufloesen (auch
  // mode "llm" ohne mode_from_rules): nach der Substitution an
  // Komma/Zeilenumbruch trennen. Bleibt der Platzhalter roh stehen
  // (Template-Speichern mit keep), nicht splitten. Feste oder gemischte
  // Arrays bleiben unangetastet.
  if (Array.isArray(replaced.actions)) {
    replaced.actions = replaced.actions.map((action, index) => {
      const rawAction = rawActions[index];
      if (!rawAction || !usesTriggersPlaceholder(rawAction)) return action;
      const phrases = action.trigger_phrases;
      if (phrases === undefined) return action;
      if (Array.isArray(phrases) && phrases.length === 1 && phrases[0] === TRIGGERS_PLACEHOLDER) {
        return action;
      }
      // Bestandsverhalten fuer mode_from_rules bei leerem Parameterwert:
      // Pflicht/Leere pruefen paramValues und resolveRuleActions; direkte
      // Aufrufe (z. B. Funktions-Template-Render) bleiben kompatibel.
      if (
        rawAction.mode_from_rules === true &&
        Array.isArray(phrases) &&
        phrases.length === 1 &&
        phrases[0] === ''
      ) {
        return action;
      }
      try {
        return { ...action, trigger_phrases: splitTriggerPhrases(phrases) };
      } catch (e) {
        throw actionTriggerError(rawAction.name ?? action.name, e);
      }
    });
  }
  return { ...m, ...replaced, params: undefined } as PackageManifest;
}

export function manifestHash(m: PackageManifest): string {
  return createHash('sha256').update(JSON.stringify(m)).digest('hex').slice(0, 16);
}

// Alle Artefakte mit Kennzeichnung (fuer Vorschau + Provenienz).
export function manifestItems(m: PackageManifest): { kind: string; name: string }[] {
  const items: { kind: string; name: string }[] = [];
  for (const s of m.servers ?? []) items.push({ kind: 'server', name: s.name });
  for (const c of m.httpConnections ?? []) items.push({ kind: 'httpConnection', name: c.name });
  for (const f of m.functions ?? []) items.push({ kind: 'function', name: f.name });
  for (const a of m.actions ?? []) items.push({ kind: 'action', name: a.name });
  for (const ix of m.indexes ?? []) items.push({ kind: 'index', name: ix.key || '(Standard)' });
  if (m.allowTools?.length) items.push({ kind: 'allowTools', name: m.allowTools.join(',') });
  return items;
}

// Paket-Art aus dem Manifest: Treiber haben MCP-Server, alles ohne Server
// ist eine Vorlage (legt allein nichts Funktionierendes an).
export function derivePackageKind(m: PackageManifest): 'driver' | 'template' {
  return (m.servers?.length ?? 0) > 0 ? 'driver' : 'template';
}

// Kategorie ableiten, falls im Manifest nicht gesetzt: reine Treiber
// (nur Server), reine Funktionen (nur Funktionen/Vorgaenge) oder gemischt.
export function deriveCategory(m: PackageManifest): 'driver' | 'function' | 'mixed' {
  const hasServers = (m.servers?.length ?? 0) > 0;
  const hasFunctions = (m.functions?.length ?? 0) > 0 || (m.actions?.length ?? 0) > 0;
  if (hasServers && hasFunctions) return 'mixed';
  if (hasServers) return 'driver';
  return 'function';
}