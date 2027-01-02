// Gemeinsame Abhaengigkeitsanalyse fuer Funktionsauswahl und Konfigurations-
// ansicht: welche HTTP-Verbindungen und Parameter eine Funktion braucht.
import type { PackageManifest } from './packages.js';
import { substituteTemplateCap } from './packages.js';
import { extractLiterals, splitTopLevelArgs } from './extract.js';

function readLeadingStringLiteral(expr: string): { value: string; rest: string } | null {
  const s = expr.trimStart();
  const quote = s[0];
  if (quote !== '"' && quote !== "'") return null;
  const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', "'": "'", '\\': '\\' };
  let out = '';
  for (let i = 1; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '\\') {
      const next = s[i + 1];
      if (next === undefined) return null;
      out += escapes[next] ?? next;
      i++;
      continue;
    }
    if (ch === quote) return { value: out, rest: s.slice(i + 1) };
    out += ch;
  }
  return null;
}

function unquoteWhole(expr: string): string | null {
  const lit = readLeadingStringLiteral(expr);
  if (!lit) return null;
  return lit.rest.trim() === '' ? lit.value : null;
}

function connectionNameFromUrl(url: string): { name?: string; dynamic: boolean } {
  const prefix = /^([a-zA-Z0-9_]{2,40}):/.exec(url);
  if (prefix) {
    const name = prefix[1]!;
    if (name === 'http' || name === 'https') return { dynamic: false };
    return { name, dynamic: false };
  }
  if (url.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return { dynamic: false };
  // Literal ohne erkennbares Schema/Verbindungsnamen (z. B. enthaelt noch
  // einen Platzhalter) ist nicht sicher zuordenbar.
  return { dynamic: true };
}

export interface ConnectionReferences {
  names: Set<string>;
  dynamic: boolean;
}

export function extractConnectionReferences(template: string): ConnectionReferences {
  const names = new Set<string>();
  let dynamic = false;
  const lit = extractLiterals(template);
  for (const call of lit.httpCalls) {
    const ref = connectionNameFromUrl(call.url);
    if (ref.dynamic) dynamic = true;
    else if (ref.name) names.add(ref.name);
  }
  for (const req of lit.httpRequests) {
    const first = splitTopLevelArgs(req.expr)[0] ?? '';
    const name = unquoteWhole(first);
    if (name === null) dynamic = true;
    else if (name) names.add(name);
  }
  for (const dyn of lit.httpDyn) {
    const lead = readLeadingStringLiteral(dyn.expr);
    if (!lead) {
      dynamic = true;
      continue;
    }
    const value = lead.value;
    const prefix = /^([a-zA-Z0-9_]{2,40}):/.exec(value);
    if (prefix) {
      const name = prefix[1]!;
      if (name === 'http' || name === 'https') continue;
      names.add(name);
    } else if (value.startsWith('/')) {
      continue;
    } else {
      // Konkatenation ohne erkennbaren Verbindungsnamen.
      dynamic = true;
    }
  }
  return { names, dynamic };
}

export interface ConnectionUsage {
  used: Set<string>;
  unknown: Set<string>;
  all: boolean;
}

/** Verbindungsnutzung der Funktionen eines bereits ${cap}-aufgeloesten Manifests. */
export function analyzeConnectionUsage(resolved: PackageManifest): ConnectionUsage {
  const known = new Set((resolved.httpConnections ?? []).map((c) => c.name));
  const used = new Set<string>();
  const unknown = new Set<string>();
  let dynamic = false;
  for (const fn of resolved.functions ?? []) {
    if (typeof fn?.template !== 'string') continue;
    const refs = extractConnectionReferences(fn.template);
    if (refs.dynamic) dynamic = true;
    for (const name of refs.names) {
      if (known.has(name)) used.add(name);
      else unknown.add(name);
    }
  }
  return { used, unknown, all: dynamic || unknown.size > 0 };
}

function scanPlaceholders(value: unknown, keySet: Set<string>, used: Set<string>): void {
  if (typeof value === 'string') {
    for (const hit of value.matchAll(/\$\{([a-z0-9_]+)\}/g)) {
      if (keySet.has(hit[1]!)) used.add(hit[1]!);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) scanPlaceholders(item, keySet, used);
    return;
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) scanPlaceholders(item, keySet, used);
  }
}

/** Parameter-Keys, die eine Funktion direkt oder ueber ihre Verbindungen nutzt. */
export function functionParamKeys(m: PackageManifest, fnIndex: number): string[] {
  const fn = (m.functions ?? [])[fnIndex];
  if (!fn) return [];
  const resolved = substituteTemplateCap(m, 'capdemo');
  const resolvedFn = (resolved.functions ?? [])[fnIndex];
  if (!resolvedFn) return [];
  const keys = (m.params ?? []).map((p) => p.key);
  const keySet = new Set(keys);
  const used = new Set<string>();
  scanPlaceholders(resolvedFn.template, keySet, used);
  scanPlaceholders(resolvedFn.description, keySet, used);
  scanPlaceholders(resolvedFn.inventory_prompt, keySet, used);
  scanPlaceholders(resolvedFn.parameters, keySet, used);
  const refs = typeof resolvedFn.template === 'string'
    ? extractConnectionReferences(resolvedFn.template)
    : { names: new Set<string>(), dynamic: false };
  const known = new Set((resolved.httpConnections ?? []).map((c) => c.name));
  const allConnections = refs.dynamic || [...refs.names].some((name) => !known.has(name));
  for (const c of resolved.httpConnections ?? []) {
    if (!allConnections && !refs.names.has(c.name)) continue;
    scanPlaceholders(c.baseUrl, keySet, used);
    scanPlaceholders(c.headers, keySet, used);
    scanPlaceholders(c.description, keySet, used);
  }
  return keys.filter((key) => used.has(key));
}
