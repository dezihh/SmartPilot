// Funktionsauswahl beim Anlegen einer Faehigkeit (E2) und Laufzeit-LAN-
// Freigabe fuer url-Parameter (E6). Reine Funktionen auf einem Manifest.
import type { PackageManifest } from './packages.js';
import { substituteTemplateCap } from './packages.js';
import { analyzeConnectionUsage, extractConnectionReferences } from './functionDependencies.js';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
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
  // Ist der Verbindungsname nicht statisch bestimmbar oder unbekannt, werden
  // konservativ alle Verbindungen behalten.
  const resolved = substituteTemplateCap(out, 'capdemo');
  const usage = analyzeConnectionUsage(resolved);
  if (out.httpConnections) {
    out.httpConnections = out.httpConnections.filter((c) => {
      const name = substituteTemplateCap(c.name, 'capdemo');
      return usage.all || usage.used.has(name);
    });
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
      if (Array.isArray(action.llm_tools)) {
        action.llm_tools = action.llm_tools.filter(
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

  // Referenzintegritaet: jede statisch erkannte Verbindungsreferenz einer
  // verbleibenden Funktion muss in out.httpConnections vorhanden sein.
  const finalResolved = substituteTemplateCap(out, 'capdemo');
  const finalNames = new Set((finalResolved.httpConnections ?? []).map((c) => c.name));
  const originalResolved = substituteTemplateCap(m, 'capdemo');
  for (const fn of finalResolved.functions ?? []) {
    if (typeof fn?.template !== 'string') continue;
    const refs = extractConnectionReferences(fn.template);
    for (const name of refs.names) {
      if (finalNames.has(name)) continue;
      const index = (originalResolved.httpConnections ?? []).findIndex((c) => c.name === name);
      const raw = index >= 0 ? (m.httpConnections ?? [])[index] : undefined;
      if (!raw) continue;
      out.httpConnections = out.httpConnections ?? [];
      out.httpConnections.push(clone(raw));
      finalNames.add(name);
    }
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