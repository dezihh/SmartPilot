// Funktionsauswahl beim Anlegen einer Faehigkeit (E2) und Laufzeit-LAN-
// Freigabe fuer url-Parameter (E6). Reine Funktionen auf einem Manifest.
import type { PackageManifest } from './packages.js';
import { substituteTemplateCap } from './packages.js';
import { extractLiterals } from './extract.js';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function unquoteSingleArg(expr: string): string | null {
  const first = expr.split(',').map((s) => s.trim())[0] ?? '';
  const m = /^(['"])([^'"]*)\1$/.exec(first);
  return m ? m[2]! : null;
}

// Verbindungsnamen, die eine Funktion ueber http('name:/pfad') oder
// http.request('name', ...) nutzt (aufgeloest gegen ${cap}).
function usedConnectionNames(functions: PackageManifest['functions']): Set<string> {
  const out = new Set<string>();
  for (const f of functions ?? []) {
    if (typeof f?.template !== 'string') continue;
    const lit = extractLiterals(f.template);
    for (const call of lit.httpCalls) {
      const prefix = /^([a-zA-Z0-9_]{2,40}):/.exec(call.url);
      if (prefix && prefix[1] !== 'http' && prefix[1] !== 'https') out.add(prefix[1]!);
    }
    for (const req of lit.httpRequests) {
      const name = unquoteSingleArg(req.expr);
      if (name) out.add(name);
    }
  }
  return out;
}

export type SelectFunctionsResult =
  | { ok: true; manifest: PackageManifest; realSubset: boolean }
  | { ok: false; errors: string[] };

/**
 * Filtert ein Vorlagen-Manifest auf die gewaehlten Funktionen. Fehlt `names`
 * (undefined), bleibt alles unveraendert. Unbekannte oder leere Listen sind
 * Fehler; eine Funktion mit command-Parameter ist nicht abwaehlbar.
 */
export function selectFunctions(m: PackageManifest, names: unknown): SelectFunctionsResult {
  if (names === undefined) return { ok: true, manifest: m, realSubset: false };
  if (!Array.isArray(names) || names.length === 0) {
    return { ok: false, errors: ['functions muss ein nicht-leeres String-Array sein'] };
  }
  const errors: string[] = [];
  const requested: string[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    if (typeof name !== 'string' || !name.trim()) {
      errors.push('functions muss ein nicht-leeres String-Array sein');
      continue;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    requested.push(name);
  }
  if (errors.length) return { ok: false, errors };
  const allFunctions = m.functions ?? [];
  const allNames = new Set(allFunctions.map((f) => f.name));
  for (const name of requested) {
    if (!allNames.has(name)) errors.push(`Funktion "${name}" unbekannt`);
  }
  if (errors.length) return { ok: false, errors };
  const allSelected = requested.length === allNames.size && [...allNames].every((name) => seen.has(name));
  if (allSelected) return { ok: true, manifest: m, realSubset: false };

  // Die Funktion mit dem command-Parameter darf nicht abgewaehlt werden.
  for (const p of m.params ?? []) {
    if (p.type !== 'command') continue;
    for (const f of allFunctions) {
      if (typeof f.template === 'string' && f.template.includes(`\${${p.key}}`) && !seen.has(f.name)) {
        errors.push(`Funktion "${f.name}" mit command-Parameter "${p.key}" kann nicht abgewaehlt werden`);
      }
    }
  }
  if (errors.length) return { ok: false, errors };

  const selected = new Set(requested);
  const deselected = new Set(allNames);
  for (const name of selected) deselected.delete(name);

  const out = clone(m);
  out.functions = (out.functions ?? []).filter((f) => selected.has(f.name));

  // Verbindungen bleiben nur, wenn eine verbleibende Funktion sie nutzt.
  const resolved = substituteTemplateCap(out, 'capdemo');
  const usedConnections = usedConnectionNames(resolved.functions);
  if (out.httpConnections) {
    out.httpConnections = out.httpConnections.filter((c) =>
      usedConnections.has(substituteTemplateCap(c.name, 'capdemo'))
    );
  }

  // Aktionen: function_ref abgewaehlt -> Vorgang entfaellt; fn_<abgewaehlt>
  // auch aus action.tools entfernen.
  if (out.actions) {
    const isDeselectedRef = (ref: string): boolean =>
      deselected.has(ref) || (ref.startsWith('fn_') && deselected.has(ref.slice(3)));
    out.actions = out.actions.flatMap((action) => {
      if (typeof action.function_ref === 'string' && isDeselectedRef(action.function_ref)) return [];
      if (Array.isArray(action.tools)) {
        action.tools = action.tools.filter(
          (tool) => !(typeof tool === 'string' && tool.startsWith('fn_') && deselected.has(tool.slice(3)))
        );
      }
      return [action];
    });
  }

  // allowTools: nur fn_<abgewaehlt> entfernen, nie etwas ergaenzen.
  if (out.allowTools) {
    out.allowTools = out.allowTools.filter(
      (tool) => !(typeof tool === 'string' && tool.startsWith('fn_') && deselected.has(tool.slice(3)))
    );
  }

  // Indexes entfallen nur, wenn config.tool eine abgewaehlte fn_ ist.
  if (out.indexes) {
    out.indexes = out.indexes.filter((ix) => {
      const tool = ix?.config?.tool;
      if (typeof tool === 'string' && tool.startsWith('fn_') && deselected.has(tool.slice(3))) return false;
      return true;
    });
  }

  // Params ohne verbleibenden ${key}-Platzhalter entfernen (nach dem Filtern).
  if (out.params) {
    const withoutParamsAndExamples = { ...out } as Record<string, unknown>;
    delete withoutParamsAndExamples.params;
    delete withoutParamsAndExamples.examples;
    const text = JSON.stringify(withoutParamsAndExamples);
    const usedKeys = new Set<string>();
    for (const hit of text.matchAll(/\$\{([a-z0-9_]+)\}/g)) usedKeys.add(hit[1]!);
    out.params = out.params.filter((p) => usedKeys.has(p.key));
  }

  return { ok: true, manifest: out, realSubset: true };
}

export type ApplyLanTargetsResult =
  | { ok: true; manifest: PackageManifest }
  | { ok: false; errors: string[] };

/**
 * Setzt die LAN-Freigabe an den url-gebundenen Verbindungen. `undefined` laesst
 * den Stand unveraendert; eine Liste ersetzt ihn (nur gelistete true, alle
 * anderen url-Verbindungen ohne allowPrivate). Unbekannte/nicht-url-Keys sind
 * ein Fehler.
 */
export function applyLanTargets(m: PackageManifest, allowPrivate: unknown): ApplyLanTargetsResult {
  if (allowPrivate === undefined) return { ok: true, manifest: m };
  if (!Array.isArray(allowPrivate)) {
    return { ok: false, errors: ['allowPrivate muss ein Array aus Parameter-Keys sein'] };
  }
  const urlKeys = new Set((m.params ?? []).filter((p) => p.type === 'url').map((p) => p.key));
  const errors: string[] = [];
  const keys: string[] = [];
  for (const entry of allowPrivate) {
    if (typeof entry !== 'string' || !entry) {
      errors.push('allowPrivate muss ein Array aus Parameter-Keys sein');
      continue;
    }
    if (!urlKeys.has(entry)) {
      errors.push(`allowPrivate: "${entry}" ist kein url-Parameter`);
      continue;
    }
    keys.push(entry);
  }
  if (errors.length) return { ok: false, errors };
  const wanted = new Set(keys);
  const out = clone(m);
  for (const c of out.httpConnections ?? []) {
    let boundKey: string | null = null;
    for (const key of urlKeys) {
      if (c.baseUrl === `\${${key}}`) {
        boundKey = key;
        break;
      }
    }
    if (!boundKey) continue;
    if (wanted.has(boundKey)) c.allowPrivate = true;
    else delete c.allowPrivate;
  }
  return { ok: true, manifest: out };
}