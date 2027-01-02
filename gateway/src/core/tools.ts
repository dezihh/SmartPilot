// Tool-Spec-Bau: MCP-Tools + Funktionen als LLM-Tool-Specs (Allowlist-Filter,
// Namens-Kollisionen, Budgets). Reine Bau-Funktion - kein LLM-Kontext.
import type { McpContext } from '../mcp/registry.js';
import type { ToolSpec } from '../llm/client.js';
import type { SideEffect } from '../types.js';
import type { Language } from '../language.js';
import { listFunctions, type ParsedFunction } from '../db/functions.js';
import { getSetting } from '../db/settings.js';
import { runtimeMessages, type RuntimeMessages } from './runtimeMessages.js';

export type ToolRoute =
  | { kind: 'mcp'; client: McpContext['servers'][number]['client']; toolName: string; sideEffect: SideEffect }
  | { kind: 'function'; name: string; sideEffect: SideEffect }
  | { kind: 'index_find' }
  | { kind: 'index_get' };

export type ToolRouteMap = { specs: ToolSpec[]; routes: Map<string, ToolRoute>; budgets: Map<string, number> };

// Leerer Code-Default: keine instanzspezifischen Tool-Namen im Kern .
export const LLM_BLOCKED_TOOLS = new Set<string>();

// Blockliste: per Setting 'llm_blocked_tools' (Komma-Liste) pflegbar.
// Nicht gesetzt = Code-Default (leer), leerer Wert = nichts blocken.
function blockedTools(): Set<string> {
  const raw = getSetting('llm_blocked_tools');
  if (raw === undefined) return LLM_BLOCKED_TOOLS;
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
}

export function sanitizeToolName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function buildMcpTools(
  mcp: McpContext,
  allowlist: string[] | null,
  routes: Map<string, ToolRoute>,
  specs: ToolSpec[]
): void {
  const used = new Set(routes.keys());
  const blocked = blockedTools();
  for (const server of mcp.servers) {
    for (const def of server.tools) {
      if (blocked.has(def.name)) continue;
      let name = sanitizeToolName(def.name);
      if (routes.has(def.name) || used.has(name)) {
        name = `${sanitizeToolName(server.name)}__${sanitizeToolName(def.name)}`;
      }
      if (used.has(name)) continue;
      if (allowlist && !allowlist.includes(def.name) && !allowlist.includes(name)) continue;
      used.add(name);
      routes.set(name, { kind: 'mcp', client: server.client, toolName: def.name, sideEffect: server.sideEffect });
      specs.push({
        type: 'function',
        function: {
          name,
          description: (def.description ?? '').slice(0, 160),
          parameters: def.inputSchema ?? { type: 'object' },
        },
      });
    }
  }
}

// Basis-Werkzeuge (Variante A): die 2 Lesetools leben fest im Gateway-Code
// (core/indexTools.ts), unabhaengig von Datenbank und agent_tools - die
// Grundausstattung jeder Installation. DB-Funktionen mit gleichem Namen
// werden ignoriert (Built-Ins gewinnen).
function basisTools(
  msgs: RuntimeMessages
): Array<{ route: ToolRoute; name: string; description: string; parameters: ToolSpec['function']['parameters']; budget: number }> {
  return [
    {
      route: { kind: 'index_find' },
      name: 'fn_find_entities',
      description: msgs.basisFindDescription,
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: msgs.basisFindQueryDescription },
          index: { type: 'string', description: msgs.basisIndexDescription },
        },
        required: ['query'],
      },
      budget: 2,
    },
    {
      route: { kind: 'index_get' },
      name: 'fn_get_entity',
      description: msgs.basisGetDescription,
      parameters: {
        type: 'object',
        properties: {
          key: { type: 'string', description: msgs.basisGetKeyDescription },
          index: { type: 'string', description: msgs.basisIndexDescription },
        },
        required: ['key'],
      },
      budget: 3,
    },
  ];
}

export function buildBasisTools(
  routes: Map<string, ToolRoute>,
  specs: ToolSpec[],
  budgets: Map<string, number>,
  language: Language = 'de'
): void {
  for (const basis of basisTools(runtimeMessages(language))) {
    routes.set(basis.name, basis.route);
    if (basis.budget > 0) budgets.set(basis.name, basis.budget);
    specs.push({
      type: 'function',
      function: { name: basis.name, description: basis.description, parameters: basis.parameters },
    });
  }
}

export function buildTools(
  mcp: McpContext,
  allowlist: string[] | null,
  opts: {
    applyAgentToolLimit?: boolean;
    toolParams?: Record<string, string[]>;
    language?: Language;
    /** Ephemere Funktionsliste (Vorschau-Ausfuehrung): exklusiv statt DB. */
    functions?: ParsedFunction[];
    /** Basis-Index-Werkzeuge (Standard true); Vorschau laesst sie aus. */
    includeBasisTools?: boolean;
  } = {}
): ToolRouteMap {
  const language = opts.language ?? 'de';
  const msgs = runtimeMessages(language);
  const routes = new Map<string, ToolRoute>();
  const specs: ToolSpec[] = [];
  const budgets = new Map<string, number>();
  // Basis-Werkzeuge nur, wenn ueberhaupt Tools angeboten werden: null = alle,
  // nicht-leere Liste = gefiltert. Explizit [] = bewusst KEINE Tools (z. B.
  // Hilfe-Action) - dann auch keine Basis-Werkzeuge.
  if (opts.includeBasisTools !== false && (allowlist === null || allowlist.length > 0)) {
    buildBasisTools(routes, specs, budgets, language);
  }
  buildMcpTools(mcp, allowlist, routes, specs);
  // Funktionen (Stufe 2.5): registrierte Funktionen als dynamische LLM-Tools,
  // optional mit Parameter-Schema; Argumente landen als args im Template.
  for (const fn of opts.functions !== undefined ? opts.functions : listFunctions(true)) {
    const toolName = `fn_${fn.name}`;
    if (routes.has(toolName)) continue; // Basis-Werkzeuge gewinnen
    if (allowlist && !allowlist.includes(fn.name) && !allowlist.includes(toolName)) continue;
    routes.set(toolName, { kind: 'function', name: fn.name, sideEffect: fn.side_effect });
    if (fn.budget && fn.budget > 0) budgets.set(toolName, fn.budget);
    specs.push({
      type: 'function',
      function: {
        name: toolName,
        description: (fn.description ?? msgs.functionFallbackDescription(fn.name)).slice(0, 300),
        parameters:
          fn.parameters && typeof fn.parameters === 'object'
            ? (fn.parameters as ToolSpec['function']['parameters'])
            : { type: 'object', properties: {} },
      },
    });
  }
  // Issue #9: MCP-Tools deterministisch begrenzen. Basis-Tools und
  // fn_*-Funktionen bleiben immer - dort haengen die Kernpfade dran.
  // F-013: Vorgangs-Tools (explizite tools-Liste) sind ausgenommen; der
  // Aufrufer setzt dafuer applyAgentToolLimit: false.
  const limit = opts.applyAgentToolLimit === false ? 0 : agentToolLimit();
  if (limit > 0) {
    const mcpNames = [...routes.entries()]
      .filter(([, r]) => r.kind === 'mcp')
      .map(([name]) => name)
      .sort();
    for (const name of mcpNames.slice(limit)) {
      routes.delete(name);
      const idx = specs.findIndex((s) => s.function.name === name);
      if (idx >= 0) specs.splice(idx, 1);
    }
  }
  // Issue #4 Stufe 3: Parameter-Allowlist je Tool. Das Modell sieht nur die
  // erlaubten Felder; die Engine weist zusaetzliche Argumente zusaetzlich zur
  // Laufzeit ab. Schemas werden kopiert, damit der MCP-Cache unberuehrt bleibt.
  if (opts.toolParams) {
    for (const spec of specs) {
      const allowed = opts.toolParams[spec.function.name];
      if (!allowed) continue;
      const params = spec.function.parameters;
      if (!params || typeof params !== 'object') continue;
      const schema = params as { properties?: Record<string, unknown>; required?: unknown };
      const next: Record<string, unknown> = { ...(params as Record<string, unknown>) };
      if (schema.properties) {
        next.properties = Object.fromEntries(
          Object.entries(schema.properties).filter(([key]) => allowed.includes(key))
        );
      }
      if (Array.isArray(schema.required)) {
        next.required = schema.required.filter((key) => typeof key === 'string' && allowed.includes(key));
      }
      spec.function.parameters = next;
    }
  }
  return { specs, routes, budgets };
}

// Issue #9: Groesse des Tool-Angebots messbar machen (Prompt-Budget).
// Die Naeherung chars/4 reicht fuer die Beobachtung im Debug-Log; die echte
// Zahl liefert die LLM-Antwort als `usage.prompt_tokens`.
export function toolSpecStats(specs: ToolSpec[]): { count: number; chars: number; approxTokens: number } {
  let chars = 0;
  for (const s of specs) {
    chars += s.function.name.length + (s.function.description?.length ?? 0);
    try {
      chars += JSON.stringify(s.function.parameters).length;
    } catch {
      /* nicht serialisierbare Parameter zaehlen nur mit Namen */
    }
  }
  return { count: specs.length, chars, approxTokens: Math.ceil(chars / 4) };
}

// Setting `agent_tool_limit`: Obergrenze fuer MCP-Tool-Specs pro Anfrage.
// 0 oder leer = unbegrenzt (bisheriges Verhalten).
function agentToolLimit(): number {
  const raw = (getSetting('agent_tool_limit') ?? '').trim();
  if (!raw) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
