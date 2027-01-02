import { getDb } from './schema.js';
import { itemPackageActiveSql } from './packageFilter.js';
import { existingParams } from './packages.js';
import { hashContent, actionContentNew, type ActionHashRow } from './itemHash.js';
import {
  normalizeRules,
  resolveRuleActions,
  substituteManifest,
  substituteTemplateCap,
  validateStoredManifest,
  type PackageAction,
  type PackageManifest,
  type PackageRuleMode,
  type PackageRules,
} from '../core/packages.js';
import type { ActionMode, ActionRow, ParsedAction, SideEffect } from '../types.js';

export function parseAction(row: ActionRow): ParsedAction {
  let triggers: string[] = [];
  try {
    triggers = row.trigger_phrases ? (JSON.parse(row.trigger_phrases) as unknown[]).map(String) : [];
  } catch {
    triggers = [];
  }
  // Normierte Tool-Liste: fehlt die Spalte, gilt "keine" (leere Auswahl).
  // "Alle" gibt es als Spezialfall nicht mehr - eine Liste mit allen Tools
  // wird explizit geschrieben (Select-All in der UI).
  let toolList: string[] = [];
  try {
    toolList = row.tools ? (JSON.parse(row.tools) as unknown[]).map(String) : [];
  } catch {
    toolList = [];
  }
  let functionArgs: Record<string, unknown> | null = null;
  try {
    const parsed = row.function_args ? (JSON.parse(row.function_args) as unknown) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      functionArgs = parsed as Record<string, unknown>;
    }
  } catch {
    functionArgs = null;
  }
  // Issue #4: Bestandszeilen ohne Spalte (alte Sicherung) fallen auf die
  // verhaltensneutralen Defaults zurueck.
  const sideEffect: SideEffect = row.side_effect === 'read' ? 'read' : 'write';
  // Issue #4 Stufe 3: kaputtes JSON = keine Einschraenkung (Laufzeit prueft
  // zusaetzlich); die Allowlist gilt je Tool als Array von Keys.
  let toolParams: Record<string, string[]> = {};
  try {
    const parsed = row.tool_params ? (JSON.parse(row.tool_params) as unknown) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [tool, keys] of Object.entries(parsed as Record<string, unknown>)) {
        if (Array.isArray(keys)) toolParams[tool] = keys.map(String);
      }
    }
  } catch {
    toolParams = {};
  }
  return {
    ...row,
    triggers,
    toolList,
    functionArgs,
    side_effect: sideEffect,
    confirm: row.confirm ? 1 : 0,
    toolParams,
  };
}

export function listActions(enabledOnly: boolean): ParsedAction[] {
  const rows = enabledOnly
    ? (getDb().prepare(`SELECT * FROM actions WHERE enabled = 1 AND ${itemPackageActiveSql('action', 'actions.name')} ORDER BY id`).all() as ActionRow[])
    : (getDb().prepare('SELECT * FROM actions ORDER BY id').all() as ActionRow[]);
  return rows.map(parseAction);
}

export function getAction(id: number): ParsedAction | undefined {
  const row = getDb().prepare('SELECT * FROM actions WHERE id = ?').get(id) as ActionRow | undefined;
  return row ? parseAction(row) : undefined;
}

export function createAction(input: ActionInput): ParsedAction {
  const data = { side_effect: 'write', confirm: 0, tool_params: null, ...input };
  const info = getDb().prepare(
      `INSERT INTO actions (name, mode, trigger_phrases, fuzzy_threshold, system_prompt, template, function_ref, function_args, tools, enabled, side_effect, confirm, tool_params)
       VALUES (@name, @mode, @trigger_phrases, @fuzzy_threshold, @system_prompt, @template, @function_ref, @function_args, @tools, @enabled, @side_effect, @confirm, @tool_params)`
    )
    .run(data);
  const row = getAction(Number(info.lastInsertRowid));
  if (!row) throw new Error('Action konnte nicht gelesen werden');
  return row;
}

export function updateAction(id: number, input: ActionInput): ParsedAction | undefined {
  const data = { side_effect: 'write', confirm: 0, tool_params: null, ...input };
  getDb().prepare(
    `UPDATE actions SET name = @name, mode = @mode, trigger_phrases = @trigger_phrases,
     fuzzy_threshold = @fuzzy_threshold, system_prompt = @system_prompt, template = @template,
     function_ref = @function_ref, function_args = @function_args, tools = @tools, enabled = @enabled,
     side_effect = @side_effect, confirm = @confirm, tool_params = @tool_params, updated_at = datetime('now')
     WHERE id = @id`
  ).run({ ...data, id });
  return getAction(id);
}

export class ActionModeForRulesError extends Error {
  readonly code = 'invalid_action_mode_for_rules';
  constructor(message: string) {
    super(message);
    this.name = 'ActionModeForRulesError';
  }
}

interface RuleActionCandidate {
  action: PackageAction;
  manifest: PackageManifest;
}

// Gespeicherter Snapshot der Faehigkeit: genau eine Aktion mit diesem Namen
// (${cap} mit dem Faehigkeits-Slug aufgeloest). Fehlend/mehrdeutig -> null.
function findRuleActionCandidate(
  capabilityId: string,
  manifestRaw: string | null,
  actionName: string
): RuleActionCandidate | null {
  if (!manifestRaw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestRaw);
  } catch {
    return null;
  }
  const valid = validateStoredManifest(parsed);
  if (!valid.ok) return null;
  const manifest = valid.manifest;
  const slug = capabilityId.replace(/^cap_/, '');
  const matches = (manifest.actions ?? []).filter(
    (a) => substituteTemplateCap(a.name, slug) === actionName
  );
  if (matches.length !== 1) return null;
  return { action: matches[0]!, manifest };
}

type ModeOverride = { mode: ActionMode; system_prompt: string | null; tools: string | null };

type ModeSyncPlan =
  | { kind: 'none' }
  | { kind: 'reject'; message: string }
  | { kind: 'sync'; capabilityId: string; rules: string; override?: ModeOverride };

// Ziel-Aktion fuer einen echten Moduswechsel im Editor: substituierter
// Snapshot mit gespeicherten Parametern, dann resolveRuleActions.
function resolveTargetAction(capabilityId: string, manifest: PackageManifest, actionName: string, rules: PackageRules): PackageAction | null {
  const slug = capabilityId.replace(/^cap_/, '');
  const withCap = substituteTemplateCap(manifest, slug);
  try {
    const substituted = substituteManifest(withCap, existingParams(capabilityId, withCap));
    const resolved = resolveRuleActions(substituted, rules);
    const matches = (resolved.actions ?? []).filter((a) => a.name === actionName);
    return matches.length === 1 ? matches[0]! : null;
  } catch {
    return null;
  }
}

function planModeSync(existing: ParsedAction, input: ActionInput): ModeSyncPlan {
  // Umbenennen loest die Zuordnung zum Snapshot-Namen -> kein Sync.
  if (input.name !== existing.name) return { kind: 'none' };
  const db = getDb();
  const owners = db
    .prepare(
      `SELECT DISTINCT p.id AS id FROM package_items pi
       JOIN packages p ON p.id = pi.package_id
       WHERE p.kind = 'capability' AND pi.kind = 'action' AND pi.name = ?
       ORDER BY p.id`
    )
    .all(existing.name) as { id: string }[];
  if (owners.length !== 1) return { kind: 'none' };
  const capabilityId = owners[0]!.id;
  const pkg = db
    .prepare("SELECT manifest, rules FROM packages WHERE id = ? AND kind = 'capability'")
    .get(capabilityId) as { manifest: string | null; rules: string | null } | undefined;
  if (!pkg) return { kind: 'none' };
  const candidate = findRuleActionCandidate(capabilityId, pkg.manifest, existing.name);
  if (!candidate || candidate.action.mode_from_rules !== true) return { kind: 'none' };

  let rawRules: Record<string, unknown> = {};
  let current: PackageRules;
  if (pkg.rules !== null && pkg.rules.trim() !== '') {
    let parsedRules: unknown;
    try {
      parsedRules = JSON.parse(pkg.rules);
    } catch {
      return { kind: 'none' };
    }
    if (!parsedRules || typeof parsedRules !== 'object' || Array.isArray(parsedRules)) {
      return { kind: 'none' };
    }
    const normalized = normalizeRules(parsedRules);
    if (!normalized.ok) return { kind: 'none' };
    current = normalized.rules;
    rawRules = parsedRules as Record<string, unknown>;
  } else {
    const normalized = normalizeRules(undefined);
    if (!normalized.ok) return { kind: 'none' };
    current = normalized.rules;
  }

  const templateRules = normalizeRules(candidate.manifest.rules);
  if (!templateRules.ok) return { kind: 'none' };
  const allowedModes = templateRules.rules.modes;
  if (!allowedModes.includes(input.mode)) {
    return {
      kind: 'reject',
      message: `Modus ${input.mode} ist von den Regeln der Faehigkeit nicht erlaubt (${allowedModes.join(', ')}).`,
    };
  }
  // Modus immer als Singleton speichern; uebrige Regelfelder bleiben roh.
  const nextModes: PackageRuleMode[] = [input.mode];
  const updatedRules = normalizeRules({ ...rawRules, modes: nextModes });
  if (!updatedRules.ok) {
    return { kind: 'reject', message: updatedRules.errors.join('; ') };
  }
  let override: ModeOverride | undefined;
  if (input.mode !== existing.mode) {
    const target = resolveTargetAction(capabilityId, candidate.manifest, existing.name, {
      ...current,
      modes: nextModes,
    });
    if (!target) {
      return { kind: 'reject', message: `Zielaktion "${existing.name}" konnte nicht aufgeloest werden.` };
    }
    override = {
      mode: target.mode,
      system_prompt: target.system_prompt ?? null,
      tools: target.tools === undefined ? null : JSON.stringify(target.tools),
    };
  }
  return { kind: 'sync', capabilityId, rules: JSON.stringify({ ...rawRules, modes: nextModes }), override };
}

// Action-Update mit Modus-Sync fuer mode_from_rules-Aktionen einer Faehigkeit:
// Aktion, packages.rules.modes und der Item-Hash werden atomar in einer
// Transaktion geschrieben; unzuordenbare/ungueltige Faelle laufen wie
// updateAction.
export function updateActionWithModeSync(
  id: number,
  input: ActionInput
): { action: ParsedAction | undefined; rulesSynced: boolean } {
  const existing = getAction(id);
  if (!existing) return { action: undefined, rulesSynced: false };
  const plan = planModeSync(existing, input);
  if (plan.kind === 'reject') throw new ActionModeForRulesError(plan.message);
  if (plan.kind === 'none') return { action: updateAction(id, input), rulesSynced: false };
  const db = getDb();
  const effectiveInput: ActionInput = plan.override
    ? {
        ...input,
        mode: plan.override.mode,
        system_prompt: plan.override.system_prompt,
        tools: plan.override.tools,
      }
    : input;
  let updated: ParsedAction | undefined;
  db.transaction(() => {
    updated = updateAction(id, effectiveInput);
    const info = db
      .prepare("UPDATE packages SET rules = ? WHERE id = ? AND kind = 'capability'")
      .run(plan.rules, plan.capabilityId);
    if (info.changes !== 1) {
      throw new Error(`Faehigkeit "${plan.capabilityId}" konnte nicht aktualisiert werden`);
    }
    // Offizieller Sync schreibt exakt die effektive DB-Zeile: Hash nachziehen,
    // damit conflictItems leer ist (kein Schein-Konflikt).
    const row = db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as ActionHashRow | undefined;
    if (!row) throw new Error(`Aktion "${id}" konnte nicht gelesen werden`);
    const itemInfo = db
      .prepare(
        "UPDATE package_items SET content_hash = ?, row_id = ? WHERE package_id = ? AND kind = 'action' AND name = ?"
      )
      .run(hashContent('action', existing.name, actionContentNew(row)), id, plan.capabilityId, existing.name);
    if (itemInfo.changes !== 1) {
      throw new Error(`Item zur Aktion "${existing.name}" konnte nicht aktualisiert werden`);
    }
  })();
  return { action: updated, rulesSynced: true };
}

export function deleteAction(id: number): void {
  getDb().prepare('DELETE FROM actions WHERE id = ?').run(id);
}

export interface ActionInput {
  name: string;
  mode: ActionMode;
  trigger_phrases: string;
  fuzzy_threshold: number | null;
  system_prompt: string | null;
  template: string | null;
  function_ref: string | null;
  function_args: string | null;
  tools: string | null;
  enabled: number;
  /** Default 'write' (verhaltensneutral); 'read' = nur lesend. */
  side_effect?: SideEffect;
  /** 1 = vor dem Ausfuehren nachfragen. */
  confirm?: number;
  /** Issue #4 Stufe 3: JSON-Objekt Tool -> erlaubte Parameter-Keys. */
  tool_params?: string | null;
}
