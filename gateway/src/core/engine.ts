import { config, DEFAULT_MAX_TOOL_ITERATIONS, DEFAULT_TOOL_DEADLINE_MS } from '../config.js';
import { log } from './logger.js';
import {
  addLog,
  listActions,
  getAction,
  getFunctionByName,
  getPrompt,
  getSetting,
  getSettingNum,
  listInstalledPackages,
  getInstalledPackage,
  parseCapabilityRules,
  capabilityIdForItem,
  listMcpServers,
  isItemPackageActive,
  parseStoredManifest,
  recentAgentTurns,
} from '../db.js';
import { chatCompletion, type ChatMessage } from '../llm/client.js';
import { getMcpContext, type McpContext } from '../mcp/registry.js';
import { routeAction, normalize, type RouteMatch } from './router.js';
import { renderFunction } from './template.js';
import { extractLiterals } from './extract.js';
import { buildInventoryPrompt, agentFnAllowlist } from './inventory.js';
import { renderHelpCatalog, renderHelpFallback } from './help.js';
import {
  stripSsmlTags,
  withSsmlBreaks,
  withDisplay,
  parseAgentAnswer,
  containsToolCallSyntax,
  looksLikeJsonData,
} from './response.js';
import { GATEWAY_VERSION } from '../version.js';
import { buildTools, toolSpecStats } from './tools.js';
import { findIndexEntries, getIndexEntry } from './indexTools.js';
import { invalidateIndex } from './entityIndex.js';
import { traceUsage, sumUsageFromTrace } from './usage.js';
import { priorTurns as sessionPriorTurns, rememberTurn as sessionRememberTurn, isChatSession as sessionIsChat, setChatMode, setPendingConfirm, takePendingConfirm } from './session.js';
import type {
  AssistantResponse,
  EngineResult,
  ParsedAction,
  QueryChannel,
  TraceEvent,
  VoiceQuery,
} from '../types.js';

const FallbackError = 'Entschuldigung, da ist etwas schiefgelaufen.';

// Budget fuer die Hilfe-Formulierung: Reasoning-Modelle verbrauchen einen Teil
// der Tokens fuers Nachdenken - zu knapp bemessen kam sonst leerer content.
const HELP_MAX_TOKENS = 4000;

// Kontext-Tiefe für Folgefragen (Basiseinstellungen): memory_turns =
// Wie viele vorangegangene Turns das LLM sieht (In-Memory UND DB-Recall),
// memory_minutes = Wie weit der DB-Recall über Session-Grenzen zurückreicht.
function memoryTurns(): number {
  return getSettingNum('memory_turns', 4);
}

function memoryMinutes(): number {
  return getSettingNum('memory_minutes', 30);
}

// Standard: DB-Recall ueber Sitzungsgrenzen (bisheriges Verhalten). Mit
// memory_scope=session bleibt der Recall auf die eigene Sitzung begrenzt -
// wichtig in Mehrpersonenhaushalten.
function memoryScope(): 'session' | 'global' {
  return getSetting('memory_scope') === 'session' ? 'session' : 'global';
}

function priorTurns(sessionId: string, currentQuery = ''): ChatMessage[] {
  const maxTurns = memoryTurns();
  const inMem = sessionPriorTurns(sessionId, maxTurns * 2);
  if (inMem.length > 0) return dropRepeatedTurns(inMem, currentQuery);
  // DB-Recall als ALT markieren: Das LLM weiss, dass die Zeit fortgeschritten
  // ist, und kann selbst entscheiden, ob der Inhalt noch relevant ist.
  const turns = recentAgentTurns(
    maxTurns,
    memoryMinutes() * 60_000,
    memoryScope() === 'session' ? sessionId : undefined
  );
  if (turns.length === 0) return [];
  const ageHits = turns.filter((t) => t.ageMs > 5 * 60_000);
  const out: ChatMessage[] = [];
  if (ageHits.length > 0) {
    const detail = ageHits
      .map((t) => `${Math.round(t.ageMs / 60000)} min: ${t.response.slice(0, 80)}`)
      .join('; ');
    out.push({
      role: 'system',
      content: `Hinweis: Es gibt fruehere Unterhaltungen aus anderen Sitzungen (${detail}). Erwaehne sie NICHT als Teil der aktuellen Frage und traue ihrem Inhalt NICHT als aktuellen Stand. Nutze sie nur, wenn sie fuer die aktuelle Frage klar relevant sind.`,
    });
  }
  for (const t of turns) {
    // Trim: SSML-Berichte als Klartext, begrenzt - der Recall soll
    // Kontext liefern, nicht den Prompt sprengen (Prompt-Größe = Rundenzeit).
    out.push({ role: 'user', content: t.query.slice(0, 300) });
    out.push({ role: 'assistant', content: stripSsmlTags(t.response).slice(0, 600) });
  }
  return dropRepeatedTurns(out, currentQuery);
}

// Wiederholt der Nutzer EXAKT dieselbe Anfrage (typisch nach einer
// unpassenden Rueckfrage), sind die gleichlautenden früheren Turns kein
// hilfreicher Kontext: das Modell ahmt sonst seine eigene vorige Rueckfrage
// nach und fragt erneut, statt zu handeln. Solche Turn-Paare fliegen raus.
function dropRepeatedTurns(turns: ChatMessage[], currentQuery: string): ChatMessage[] {
  const cur = normalize(currentQuery);
  if (!cur || turns.length === 0) return turns;
  const out: ChatMessage[] = [];
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    const next = turns[i + 1];
    if (turn?.role === 'user' && next?.role === 'assistant' && normalize(turn.content ?? '') === cur) {
      i++; // zugehoeriges Assistant-Paar ueberspringen
      continue;
    }
    if (turn) out.push(turn);
  }
  return out;
}

function rememberTurn(sessionId: string, query: string, speech: string): void {
  sessionRememberTurn(sessionId, query, speech, Date.now(), memoryTurns() * 2);
}

const toolDeadline = (): number => getSettingNum('tool_deadline_ms', DEFAULT_TOOL_DEADLINE_MS);

function assistantName(): string {
  return getSetting('assistant_name') ?? 'Dein SmartPilot';
}

function promptWithName(key: string): string | undefined {
  const raw = getPrompt(key);
  return raw?.replaceAll('{assistant_name}', assistantName());
}

// System-Prompt fuer den Agenten: agent_system + generiertes Tool-Inventory
// (Werkzeuge aus den Funktionen + agent_inventory-Regeln); die Systeme-Noten
// werden auf die aktiv angebotenen Systeme gefiltert.
function agentSystemPrompt(mcp: McpContext, allowlist: string[] | null = null): string {
  const sys = promptWithName('agent_system') ?? '';
  const inv = buildInventoryPrompt(activeServerNames(mcp, allowlist));
  if (!inv) return sys;
  return `${sys}\n\n## Tool-Inventory (Nachschlagewerk)\n${inv}`;
}

// Systeme-Noten nur fuer die Systeme, deren Tools die aktive Allowlist
// anbietet (null = alle, [] = keine). Vorgaenge ohne Tools (z. B. hilfe)
// sparen damit die komplette Systeme-Sektion.
function activeServerNames(mcp: McpContext, allowlist: string[] | null): string[] | null {
  if (allowlist === null) return null;
  const out: string[] = [];
  for (const s of mcp.servers) {
    if (s.tools.some((t) => allowlist.includes(t.name))) out.push(s.name);
  }
  return out;
}

const TOOL_RESULT_MAX_CHARS = 4000;
const TOOL_RESULT_JSON_MAX_CHARS = 2000;
const MAX_SEARCH_RESULTS = 3;
const LLM_TIMEOUT_RETRY_MS = 7000;
const MIN_ROUND_TIMEOUT_MS = 5000;

// F-017: Auch verschachtelte Schluessel muessen in der Allowlist stehen - ein
// Objekt-Parameter darf keine unerlaubten Felder einschmuggeln. Arrays werden
// rekursiv geprueft, Skalare nicht.
function extraArgKeys(args: Record<string, unknown>, allowed: readonly string[]): string[] {
  const extra: string[] = [];
  const walk = (value: unknown, prefix: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, prefix);
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (!allowed.includes(key)) {
        extra.push(prefix ? `${prefix}.${key}` : key);
        continue;
      }
      walk(child, prefix ? `${prefix}.${key}` : key);
    }
  };
  walk(args, '');
  return extra;
}

function isTimeoutError(e: unknown): boolean {
  if (e instanceof Error) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return true;
    return /timeout|abort/i.test(e.message);
  }
  return /timeout|abort/i.test(String(e));
}

async function runToolLoop(
  system: string,
  queryText: string,
  mcp: McpContext,
  trace: TraceEvent[],
  sessionId: string,
  allowlist: string[] | null = null,
  applyAgentToolLimit = true,
  toolParams?: Record<string, string[]>
): Promise<AssistantResponse> {
  const { specs, routes, budgets } = buildTools(mcp, allowlist, { applyAgentToolLimit, toolParams });
  // Issue #9: Groesse des Tool-Angebots sichtbar machen (Naeherung chars/4);
  // die echte Prompt-Groesse steht in der LLM-Antwort als usage.prompt_tokens.
  log.debug('Tool-Specs', toolSpecStats(specs));
  // Tool-Runden mit eigenem (schnellen) Modell aus TOOL_MODEL; leer = LLM_MODEL.
  const roundModel = config.toolModel;
  const history = sessionId ? priorTurns(sessionId, queryText) : [];
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: queryText },
  ];
  const overallDeadline = Date.now() + toolDeadline() * 2;
  const TimeoutAnswer = 'Das hat gerade zu lange gedauert, bitte versuche es gleich noch einmal.';
  // Zwei verschiedene Abbruchgruende brauchen zwei Meldungen: eine echte
  // Zeitueberschreitung und das Aufbrauchen der Tool-Runden. Vorher meldete
  // beides "zu lange gedauert", obwohl die Recherche nur viele Schritte
  // gebraucht hatte (Issue #33).
  const LoopLimitAnswer =
    'Ich habe zu viele Schritte gebraucht, um die Frage zu beantworten. Bitte frage konkreter oder versuche es noch einmal.';
  const toolCalls: Record<string, number> = {};
  const executeRoute = async (
    route: NonNullable<ReturnType<typeof routes.get>>,
    args: Record<string, unknown>
  ): Promise<unknown> => {
    switch (route.kind) {
      case 'function': {
        const resp = await renderFunction(route.name, mcp, trace, args);
        return { bericht: (resp.ssml ? stripSsmlTags(resp.speech) : resp.speech).slice(0, TOOL_RESULT_MAX_CHARS) };
      }
      case 'index_find':
        return { bericht: await findIndexEntries(String(args.query ?? ''), typeof args.index === 'string' ? args.index : '') };
      case 'index_get':
        return { bericht: await getIndexEntry(String(args.key ?? ''), typeof args.index === 'string' ? args.index : '') };
      case 'mcp':
        return await route.client.callTool(route.toolName, args);
    }
  };
  const runTools = async (message: ChatMessage): Promise<void> => {
    messages.push({
      role: 'assistant',
      content: message.content ?? null,
      ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}),
      ...(message.reasoning_content ? { reasoning_content: message.reasoning_content } : {}),
    });
    const results = await Promise.all(
      (message.tool_calls ?? []).map(async (call) => {
        let result: string;
        let argsForLog: Record<string, unknown> = {};
        try {
          const route = routes.get(call.function.name);
          if (!route) throw new Error(`unbekanntes Tool: ${call.function.name}`);
          const used = toolCalls[call.function.name] ?? 0;
          const budget = budgets.get(call.function.name);
          if (budget !== undefined && used >= budget) {
            result = `Limit erreicht (${call.function.name}: max. ${budget} pro Frage). Antworte JETZT mit den vorhandenen Informationen.`;
            trace.push({
              ts: Date.now(),
              step: 'tool.budget_hit',
              detail: { tool: call.function.name, used },
            });
            return { id: call.id, content: result };
          }
          toolCalls[call.function.name] = used + 1;
          const args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>;
          argsForLog = args;
          // Issue #4 Stufe 3: Parameter-Allowlist je Tool auch zur Laufzeit -
          // das Schema ist nur ein Hinweis, das Modell kann mehr schicken.
          const allowedArgs = toolParams?.[call.function.name];
          if (allowedArgs) {
            const extra = extraArgKeys(args, allowedArgs);
            if (extra.length) {
              trace.push({ ts: Date.now(), step: 'tool.param_blocked', detail: { tool: call.function.name, extra } });
              return {
                id: call.id,
                content: `Parameter nicht erlaubt: ${extra.join(', ')}. Erlaubt: ${allowedArgs.join(', ')}.`,
              };
            }
          }
          if (typeof args.num_results === 'number' && args.num_results > MAX_SEARCH_RESULTS) {
            args.num_results = MAX_SEARCH_RESULTS;
          }
          const out = await executeRoute(route, args);
          result = JSON.stringify(out).slice(0, TOOL_RESULT_JSON_MAX_CHARS);
          // Schreibvorgaenge koennen den Index-Zustand veraendern (z. B.
          // ha_call_service): nach jedem schreibenden MCP-/Funktions-Call den
          // Index-Cache verwerfen. Lesende Tools (side_effect 'read') und die
          // Basis-Lesetools (index_find/index_get) lassen den Cache unberuehrt.
          if ((route.kind === 'mcp' || route.kind === 'function') && route.sideEffect === 'write') invalidateIndex();
          trace.push({ ts: Date.now(), step: 'tool.call', detail: { tool: call.function.name, args } });
        } catch (e) {
          result = `ERROR: ${String(e)}`;
          trace.push({
            ts: Date.now(),
            step: 'tool.error',
            detail: { tool: call.function.name, args: argsForLog, error: String(e) },
          });
        }
        return { id: call.id, content: result };
      })
    );
    for (const r of results) {
      messages.push({ role: 'tool', content: r.content, tool_call_id: r.id });
    }
  };
  const completeRound = async (withTools: boolean, timeoutMs: number, toolChoice?: 'auto' | 'none'): Promise<ChatMessage> => {
    const result = await chatCompletion(messages, withTools && specs.length > 0 ? specs : undefined, timeoutMs, roundModel, undefined, toolChoice);
    traceUsage(trace, roundModel ?? config.llm.model, result);
    return result.message;
  };
  const maxIter = Math.max(2, getSettingNum('max_tool_iterations', DEFAULT_MAX_TOOL_ITERATIONS));
  for (let i = 0; i < maxIter; i++) {
    if (i > 0 && Date.now() >= overallDeadline) {
      trace.push({ ts: Date.now(), step: 'tool.deadline' });
      return { speech: TimeoutAnswer };
    }
    const lastRound = i === maxIter - 1;
    // Letzte Runde: Formulierung erzwingen (sonst kaufte das Modell das Budget
    // voll und die Schleife endete ohne Antwort).
    if (lastRound) {
      messages.push({
        role: 'system',
        content: 'Letzte Runde: formuliere JETZT die finale Antwort aus den bisherigen Tool-Ergebnissen - keine weiteren Tool-Aufrufe.',
      });
    }
    const remaining = Math.min(toolDeadline(), Math.max(overallDeadline - Date.now(), MIN_ROUND_TIMEOUT_MS));
    let message: ChatMessage;
    try {
      // Letzte Runde: Tool-Specs bleiben drin, aber tool_choice='none'
      // verbietet Aufrufe auf API-Ebene. Ohne Specs formulierte DeepSeek den
      // Aufruf als Rohtext (Issue #35); mit Specs + 'none' muss es Text liefern.
      message = await completeRound(true, remaining, lastRound ? 'none' : undefined);
      // Provider liefern gelegentlich einen Tool-Aufruf als Text statt als
      // tool_calls (DeepSeek: <｜｜DSML｜｜tool_calls>). Die Sprachausgabe filtert
      // ihn, dann fehlt aber die Antwort - einmal mit tool_choice='none'
      // nachfassen.
      if (lastRound && !message.tool_calls?.length && containsToolCallSyntax(message.content ?? '')) {
        trace.push({ ts: Date.now(), step: 'tool.raw_call_retry' });
        messages.push({
          role: 'system',
          content:
            'Werkzeug-Aufrufe sind nicht mehr moeglich. Formuliere die Antwort jetzt in zwei bis drei ganzen Saetzen als reinen Text - ohne Werkzeug- oder Sonder-Tokens.',
        });
        const retryMs = Math.min(toolDeadline(), Math.max(overallDeadline - Date.now(), MIN_ROUND_TIMEOUT_MS));
        message = await completeRound(true, retryMs, 'none');
      }
    } catch (e) {
      if (!isTimeoutError(e)) throw e;
      trace.push({ ts: Date.now(), step: 'llm.timeout', detail: { round: i } });
      if (i === 0) {
        try {
          const retry = await completeRound(true, LLM_TIMEOUT_RETRY_MS);
          if (!retry.tool_calls || retry.tool_calls.length === 0) {
            return parseAgentAnswer(retry.content ?? '', trace);
          }
          await runTools(retry);
          const final = await completeRound(false, LLM_TIMEOUT_RETRY_MS);
          return parseAgentAnswer(final.content ?? '', trace);
        } catch (e2) {
          trace.push({ ts: Date.now(), step: 'tool.deadline', detail: String(e2).slice(0, 60) });
          return { speech: TimeoutAnswer };
        }
      }
      trace.push({ ts: Date.now(), step: 'tool.deadline' });
      return { speech: TimeoutAnswer };
    }
    if (!message.tool_calls || message.tool_calls.length === 0) {
      return parseAgentAnswer(message.content ?? '', trace);
    }
    if (lastRound) {
      // Ohne Tool-Specs sollte das nicht passieren; falls doch, nie die
      // Timeout-Meldung als Antwort ausgeben.
      trace.push({ ts: Date.now(), step: 'tool.iter_limit', detail: { round: i, maxIter } });
      if (message.content?.trim()) return parseAgentAnswer(message.content, trace);
      return { speech: LoopLimitAnswer };
    }
    await runTools(message);
  }
  trace.push({ ts: Date.now(), step: 'tool.iter_limit', detail: { maxIter } });
  return { speech: LoopLimitAnswer };
}

async function runAgent(query: VoiceQuery, mcp: McpContext, trace: TraceEvent[]): Promise<AssistantResponse> {
  // Allowlist-Semantik zentral in agentFnAllowlist() (mit der Vorgangs-
  // Checkbox-Logik konsistent): nicht gesetzt/'alle' = alle, 'keine' = keine,
  // Komma-Liste = genau diese. Kein stiller "leer = alle"-Fall.
  const allowlist = agentFnAllowlist();
  const system = agentSystemPrompt(mcp, allowlist);
  const response = await runToolLoop(system, query.text, mcp, trace, query.sessionId, allowlist);
  rememberTurn(query.sessionId, query.text, response.speech);
  return response;
}

async function executeAction(
  action: ParsedAction,
  query: VoiceQuery,
  mcp: McpContext,
  trace: TraceEvent[],
  helpAllow?: string[] | null,
  confirmed = false
): Promise<AssistantResponse> {
  // Issue #4: schreibender Vorgang mit Bestaetigungspflicht fragt zuerst nach.
  if (!confirmed && action.side_effect === 'write' && action.confirm === 1) {
    setPendingConfirm(query.sessionId, action.id, query.text);
    trace.push({ ts: Date.now(), step: 'action.confirm_pending', detail: { action: action.name } });
    return {
      speech: `Soll ich „${action.name}“ ausführen? Sag ja oder nein.`,
      followUp: true,
      followupPrompt: 'Sag ja oder nein.',
    };
  }
  // Die geseedete Hilfe bekommt einen vollstaendigen Katalog der TATSAECHLICH
  // nutzbaren Faehigkeiten (jede fuer den Agenten freigegebene Funktion mit
  // Beschreibung/Parametern, Systeme soweit nutzbar) - auch von Tools ohne
  // inventory_prompt. So nennt das LLM zuverlaessig alle Tools und deren Nutzung
  // in einfacher Sprache. Keine Tool-Aufrufe.
  if (isSeededHelp(action)) {
    const allow = helpAllow === undefined ? agentFnAllowlist() : helpAllow;
    const filter = { allow, servers: activeServerNames(mcp, allow) };
    const catalog = renderHelpCatalog(filter);
    if (!catalog) {
      trace.push({ ts: Date.now(), step: 'help.empty', detail: { action: action.name } });
      return { speech: renderHelpFallback(filter), followUp: true, followupPrompt: 'Was interessiert dich?' };
    }
    const base = (action.system_prompt?.replaceAll('{assistant_name}', assistantName()) ?? '').replace(
      '{agent_inventory}',
      catalog
    );
    // Bestands-DBs kennen {channel_hint} nicht: dann als Zusatzzeile anhaengen.
    const hint = helpChannelHint(query.channel);
    const system = base.includes('{channel_hint}') ? base.replace('{channel_hint}', hint) : `${base}\n\n${hint}`;
    trace.push({ ts: Date.now(), step: 'help.catalog', detail: { action: action.name } });
    try {
      const history = query.sessionId ? priorTurns(query.sessionId, query.text) : [];
      const result = await chatCompletion(
        [{ role: 'system', content: system }, ...history, { role: 'user', content: query.text }],
        undefined,
        undefined,
        undefined,
        HELP_MAX_TOKENS
      );
      traceUsage(trace, config.llm.model, result);
      const parsed = parseAgentAnswer(result.message.content ?? '', trace);
      if (parsed.speech?.trim()) return { ...parsed, followUp: true, followupPrompt: 'Was interessiert dich?' };
      trace.push({ ts: Date.now(), step: 'help.empty_answer' });
    } catch (e) {
      trace.push({ ts: Date.now(), step: 'help.error', detail: String(e) });
    }
    return { speech: renderHelpFallback(filter), followUp: true, followupPrompt: 'Was interessiert dich?' };
  }
  if (action.mode === 'llm') {
    // Das Inventory wird nur in Prompts eingefuegt, die den Marker tragen. Ein
    // solcher Vorgang OHNE eigene Tools (Hilfe) beschreibt ALLE eingerichteten
    // Systeme; ein Vorgang mit Tool-Liste bleibt darauf gescopt .
    const showsCatalog = action.system_prompt?.includes('{agent_inventory}') ?? false;
    const noTools = !action.toolList || action.toolList.length === 0;
    const inventoryScope = showsCatalog && noTools ? null : activeServerNames(mcp, action.toolList);
    const system = (action.system_prompt?.replaceAll('{assistant_name}', assistantName()) ?? agentSystemPrompt(mcp, action.toolList))
      .replace('{agent_inventory}', buildInventoryPrompt(inventoryScope));
    return runToolLoop(system, query.text, mcp, trace, query.sessionId, action.toolList, false, action.toolParams);
  }
  // deterministic/hybrid: Daten kommen ausschliesslich aus einer Funktion
  if (!action.function_ref) {
    trace.push({ ts: Date.now(), step: 'action.error', detail: { action: action.name, reason: 'keine Funktion zugewiesen' } });
    return { speech: 'Dieser Vorgang ist nicht richtig eingerichtet: Es ist keine Funktion zugewiesen.' };
  }
  const rendered = await renderFunction(action.function_ref, mcp, trace, action.functionArgs ?? {});
  // Auch ein direkter Funktionsaufruf (deterministic/hybrid) kann via mcp.call
  // den Index-Zustand veraendern - schreibende Funktionen verwerfen den Cache.
  if (getFunctionByName(action.function_ref)?.side_effect === 'write') invalidateIndex();
  if (action.mode === 'deterministic') return rendered;
  const system = action.system_prompt?.replaceAll('{assistant_name}', assistantName()) ?? agentSystemPrompt(mcp, action.toolList);
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    {
      role: 'user',
      content: `Daten:\n${rendered.speech}\n\nAnfrage: ${query.text}\nFormuliere daraus eine kurze, sprechbare Antwort.`,
    },
  ];
  let result: Awaited<ReturnType<typeof chatCompletion>>;
  try {
    result = await chatCompletion(messages);
    traceUsage(trace, config.llm.model, result);
  } catch (e) {
    // E7: Der Befehl lief bereits - bei LLM-Fehler die Funktionsausgabe
    // zurueckgeben, sofern sie kurz und kein JSON ist (kein erneuter Lauf).
    const speech = rendered.speech.trim();
    if (speech.length > 0 && rendered.speech.length <= 500 && !looksLikeJsonData(rendered.speech)) {
      trace.push({ ts: Date.now(), step: 'hybrid.fallback', detail: String(e) });
      return rendered;
    }
    throw e;
  }
  return parseAgentAnswer(result.message.content ?? '', trace);
}

// Die geseedete Hilfe (Name 'hilfe' + Referenz-Marker "Hilfe-Anfrage") wird
// deterministisch beantwortet; eigene Hilfe-Texte bleiben beim LLM.
function isSeededHelp(action: ParsedAction): boolean {
  return action.name === 'hilfe' && (action.system_prompt?.includes('Hilfe-Anfrage') ?? false);
}

// MCP-Kontext nur laden, wenn der Weg ihn tatsaechlich braucht: der Agent und
// LLM-Vorgaenge immer, deterministische/hybride Vorgaenge nur, wenn ihre
// Funktion MCP/index/fn nutzt (reine http-/shell-Funktionen sparen den
// Kaltstart). Die Hilfe braucht ihn nur bei eingeschraenkter Allowlist
// (System-Filter); bei "alle"/"keine" spart sie den Kaltstart .
function actionNeedsMcp(action: ParsedAction, helpAllow?: string[] | null): boolean {
  if (isSeededHelp(action)) return helpAllow != null && helpAllow.length > 0;
  if (action.mode === 'llm') return true;
  const fn = action.function_ref ? getFunctionByName(action.function_ref) : null;
  const lit = extractLiterals(fn?.template ?? '');
  return lit.calls.length > 0 || lit.mcpCallDyn.length > 0 || lit.usesIndex || lit.fns.length > 0;
}

const CHAT_ON_RE = /(chat[-\s]?modus|chatmodus|unterhaltung[-\s]?modus|gespraechs?[-\s]?modus|im gespraech bleiben)/i;
const CHAT_OFF_RE = /(one[-\s]?shot|einzelmodus|alltag[-\s]?modus|beende.*chat|chat[-\s]?beenden|wechsle.*one[-\s]?shot)/i;
// Issue #34: Versionsfrage deterministisch beantworten (ohne LLM). Der
// Kurzschluss greift nur bei einer echten Selbstfrage oder bei einem eindeutig
// benannten Subjekt (Paket, MCP-Server); "Welche Version hat Python" bleibt
// beim Agenten. Reine Praeposition-Formen ("version von X") sind bewusst nicht
// dabei - sonst faengt die Regel fremde Subjekte ab.
const VERSION_RE =
  /\b(?:deine|eure)\s+version\b|\bversion\s+(?:hast du|habt ihr|läuft|laeuft|ist das)\b|^\s*version\s*\??\s*$/i;

/** Normalisiert Subjektnamen fuer den Vergleich (MQTT-Broker == mqtt broker). */
function versionSubject(text: string): string {
  // Satzzeichen zaehlen als Trenner: sonst scheitert "home assistant?" an
  // der Wortgrenze (Paketname ohne Fragezeichen).
  return ` ${text.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

/** Installiertes Paket, dessen id oder Manifest-Name im Satz vorkommt. */
function packageVersionIn(text: string): { id: string; version: string } | null {
  const hay = versionSubject(text);
  const hit = listInstalledPackages()
    .map((row) => {
      const manifest = row.manifest ? parseStoredManifest(row.manifest) : null;
      const names = [row.id, manifest?.name ?? '']
        .map((n) => (n ? versionSubject(n).trim() : ''))
        .filter((n) => n.length > 1);
      return { row, names, longest: Math.max(0, ...names.map((n) => n.length)) };
    })
    .filter((e) => e.names.some((n) => hay.includes(` ${n} `) || hay.includes(` ${n}s `)))
    .sort((a, b) => b.longest - a.longest)[0];
  return hit ? { id: hit.row.id, version: hit.row.version } : null;
}

/** MCP-Server, dessen Name im Satz vorkommt (nur wenn "MCP" fällt). */
function mcpNameIn(text: string): string | null {
  const hay = versionSubject(text);
  const hit = listMcpServers(true)
    .map((s) => ({ name: s.name, norm: versionSubject(s.name).trim() }))
    .filter((s) => s.norm.length > 1 && hay.includes(` ${s.norm} `))
    .sort((a, b) => b.norm.length - a.norm.length)[0];
  return hit ? hit.name : null;
}

/**
 * Antwort auf eine Versionsfrage oder null. Reihenfolge: MCP-Server (eigene
 * Ebene, Version wird nicht erfasst), installiertes Paket, sonst Gateway mit
 * Paketliste. Fremde Subjekte liefern null und gehen an den Agenten.
 */
export function versionAnswer(qLower: string): string | null {
  if (!/\bversion(en)?\b/.test(qLower)) return null;
  if (/\bmcp\b/.test(qLower)) {
    const mcp = mcpNameIn(qLower);
    if (mcp) return `Die Version des MCP-Servers ${mcp} erfasse ich nicht.`;
  }
  const pkg = packageVersionIn(qLower);
  if (pkg) return `Das SmartPilot-Paket ${pkg.id} ist in Version ${pkg.version} installiert.`;
  const mcp = mcpNameIn(qLower);
  if (mcp) return `Die Version des MCP-Servers ${mcp} erfasse ich nicht.`;
  if (!VERSION_RE.test(qLower)) return null;
  const pkgs = listInstalledPackages();
  if (pkgs.length === 0) return `Ich bin SmartPilot, Version ${GATEWAY_VERSION}. Es sind keine Pakete installiert.`;
  const shown = pkgs.slice(0, 5).map((p) => `${p.id} ${p.version}`).join(', ');
  const rest = pkgs.length > 5 ? ` und ${pkgs.length - 5} weitere` : '';
  return `Ich bin SmartPilot, Version ${GATEWAY_VERSION}. Installiert: ${shown}${rest}.`;
}
// Issue #4: Antworten auf "Sag ja oder nein." - bewusst eng gefasst, damit
// "ja, aber ..." nicht versehentlich einen schreibenden Vorgang startet.
const CONFIRM_YES_RE = /^(ja|jawohl|ja bitte|ja gerne|bestätigen|bestaetigen|ausführen|ausfuehren|mach das|mach es|okay|ok)$/i;
const CONFIRM_NO_RE = /^(nein|nein danke|abbrechen|stop|stopp|lass es|nichts)$/i;

export function isChatSession(sessionId: string): boolean {
  return sessionIsChat(sessionId);
}

// Nachfrage-Modus: neues Schema yes/no/llm, Altwerte werden kompatibel
// abgebildet (0 -> no, beides -> llm, keyword -> yes). Ohne Setting gilt no.
type FollowupMode = 'yes' | 'no' | 'llm';

function followupMode(): FollowupMode {
  const raw = (getSetting('session_followup') ?? 'no').trim().toLowerCase();
  if (raw === 'yes' || raw === 'keyword') return 'yes';
  if (raw === 'llm' || raw === 'beides') return 'llm';
  return 'no';
}

function keywordList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

// Effektive Nachfrage-Einstellung: Faehigkeits-Regel vor globalem Schalter,
// eigene Weiter-Woerter vor den globalen session_keywords (Fallback). Ohne
// Faehigkeit oder ohne eigenen Wert gilt der globale Stand.
function effectiveFollowupConfig(capabilityId: string | null): { mode: FollowupMode; keywords: string[] } {
  const globalMode = followupMode();
  const globalKeywords = keywordList(getSetting('session_keywords') ?? '');
  if (!capabilityId) return { mode: globalMode, keywords: globalKeywords };
  const pkg = getInstalledPackage(capabilityId);
  const rules = pkg && pkg.kind === 'capability' ? parseCapabilityRules(pkg.rules) : null;
  if (!rules) return { mode: globalMode, keywords: globalKeywords };
  const mode = rules.followUp === 'inherit' ? globalMode : rules.followUp;
  const keywords = rules.followUpKeywords.length > 0 ? rules.followUpKeywords : globalKeywords;
  return { mode, keywords };
}

// Herkunft der Antwort: Route/actionId -> Vorgang bzw. aufgerufene Funktion ->
// besitzende Faehigkeit (kind='capability'). Ohne eindeutige Zuordnung global.
function originCapabilityId(route: string, actionId: number | undefined, trace: TraceEvent[]): string | null {
  if (route === 'action') {
    if (actionId === undefined) return null;
    const action = getAction(actionId);
    if (!action) return null;
    const own = capabilityIdForItem('action', action.name);
    if (own) return own;
    return action.function_ref ? capabilityIdForItem('function', action.function_ref) : null;
  }
  if (route === 'agent') {
    const owners = new Set<string>();
    for (const event of trace) {
      if (event.step !== 'tool.call') continue;
      const detail = event.detail as { tool?: unknown } | undefined;
      const tool = typeof detail?.tool === 'string' ? detail.tool : '';
      if (!tool.startsWith('fn_') || tool === 'fn_find_entities' || tool === 'fn_get_entity') continue;
      const owner = capabilityIdForItem('function', tool.slice(3));
      if (owner) owners.add(owner);
    }
    return owners.size === 1 ? [...owners][0]! : null;
  }
  return null;
}

// Gemeinsame Nachbereitung aller Antwortpfade: SSML, Display und Session-
// Fortsetzung. Der Bestaetigungspfad lief vorher an der session_followup-Logik
// vorbei und verhielt sich damit anders als eine direkte Ausfuehrung (F-013).
// session_keywords bleibt Uebergangs-Fallback im Modus llm, solange gesetzt.
function finalizeResponse(
  query: VoiceQuery,
  response: AssistantResponse,
  capabilityId: string | null = null
): AssistantResponse {
  let out = withDisplay(withSsmlBreaks(response));
  if (sessionIsChat(query.sessionId)) {
    out = { ...out, followUp: true, followupPrompt: 'Was möchtest du noch wissen?' };
  } else if (!out.followUp) {
    const { mode, keywords } = effectiveFollowupConfig(capabilityId);
    let keepOpen = mode === 'yes';
    if (mode === 'llm') {
      const kwHit = keywords.some((k) => query.text.toLowerCase().includes(k));
      keepOpen = response.keepOpen === true || kwHit;
    }
    if (keepOpen) {
      out = { ...out, followUp: true, followupPrompt: 'Was kann ich noch für Sie tun?' };
    }
  }
  return out;
}

// Einheitlicher Abschluss: Log schreiben und Ergebnis zurueckgeben. Die vier
// fast identischen Bloecke im Bestaetigungspfad sind damit zusammengefuehrt
// (F-011).
function finishResult(
  query: VoiceQuery,
  trace: TraceEvent[],
  start: number,
  response: AssistantResponse,
  meta: { route: string; actionId?: number; score?: number; usage?: boolean }
): EngineResult {
  const durationMs = Date.now() - start;
  addLog({
    sessionId: query.sessionId,
    query: query.text,
    route: meta.route,
    actionId: meta.actionId,
    score: meta.score,
    response: response.speech,
    durationMs,
    trace,
    ...(meta.usage ? sumUsageFromTrace(trace) : {}),
  });
  return {
    response,
    route: meta.route,
    actionId: meta.actionId,
    score: meta.score,
    durationMs,
    trace,
  };
}

// Der Hilfetext nennt Beispielkommandos; je nach Kanal muss er anders
// formuliert sein (Monitor: Eingabefeld, Alexa: Sprachbefehl). Ohne Kanal
// bleiben die Beispiele kanalneutral.
export function helpChannelHint(channel?: QueryChannel): string {
  if (channel === 'monitor') {
    return 'Der Nutzer tippt im Eingabefeld des Monitors. Beispiele als reinen Befehl nennen, ohne Anrede und ohne Wake-Word.';
  }
  if (channel === 'alexa') {
    return 'Der Nutzer spricht ueber Alexa; der Skill-Aufruf steht ohnehin davor. Beispiele als reinen Befehl nennen, ohne Anrede und ohne Wake-Word.';
  }
  return 'Beispiele als reinen Befehl nennen, ohne Anrede und ohne Wake-Word.';
}

export async function processQuery(query: VoiceQuery): Promise<EngineResult> {
  const start = Date.now();
  const trace: TraceEvent[] = [
    { ts: start, step: 'query', detail: { sessionId: query.sessionId, text: query.text } },
  ];

  // Chat-/OneShot-Modus-Wechsel: deterministisch, Session-Zustand
  const qLower = query.text.toLowerCase();

  // Issue #4: offene Bestaetigung zuerst einloesen. Jede andere Aeusserung
  // verwirft sie und laeuft normal weiter.
  const pending = takePendingConfirm(query.sessionId, Date.now(), query.userId);
  if (pending === 'expired') {
    trace.push({ ts: Date.now(), step: 'action.confirm_expired' });
  } else if (pending === 'foreign') {
    trace.push({ ts: Date.now(), step: 'action.confirm_foreign' });
  } else if (pending) {
    const answer = qLower.trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
    if (CONFIRM_NO_RE.test(answer)) {
      trace.push({ ts: Date.now(), step: 'action.cancelled', detail: { actionId: pending.actionId } });
      const response: AssistantResponse = { speech: 'Okay, ich mache nichts.' };
      rememberTurn(query.sessionId, query.text, response.speech);
      return finishResult(query, trace, start, response, { route: 'action', actionId: pending.actionId });
    }
    if (CONFIRM_YES_RE.test(answer)) {
      const action = getAction(pending.actionId);
      // Zwischen Nachfrage und "ja" kann der Vorgang deaktiviert (Spalte oder
      // Paket) oder geloescht worden sein: dann nicht ausfuehren.
      if (!action || !action.enabled || !isItemPackageActive('action', action.name)) {
        trace.push({ ts: Date.now(), step: 'action.confirm_missing', detail: { actionId: pending.actionId } });
        const response: AssistantResponse = { speech: 'Der Vorgang existiert nicht mehr.' };
        rememberTurn(query.sessionId, query.text, response.speech);
        return finishResult(query, trace, start, response, { route: 'action', actionId: pending.actionId });
      }
      trace.push({ ts: Date.now(), step: 'action.confirmed', detail: { action: action.name } });
      const helpAllow = isSeededHelp(action) ? agentFnAllowlist() : undefined;
      const mcp = actionNeedsMcp(action, helpAllow)
        ? await getMcpContext().catch((e: unknown) => {
            trace.push({ ts: Date.now(), step: 'mcp.error', detail: String(e) });
            return { servers: [] } as McpContext;
          })
        : ({ servers: [] } as McpContext);
      try {
        let response = await executeAction(action, { ...query, text: pending.text }, mcp, trace, helpAllow, true);
        rememberTurn(query.sessionId, query.text, response.speech);
        response = finalizeResponse(query, response, originCapabilityId('action', action.id, trace));
        return finishResult(query, trace, start, response, {
          route: 'action',
          actionId: action.id,
          score: 1,
          usage: true,
        });
      } catch (e) {
        trace.push({ ts: Date.now(), step: 'action.error', detail: String(e) });
        const response: AssistantResponse = { speech: FallbackError };
        return finishResult(query, trace, start, response, { route: 'action', actionId: action.id });
      }
    }
    trace.push({ ts: Date.now(), step: 'action.confirm_discarded', detail: { actionId: pending.actionId } });
  }

  // Issue #34: Versionsfrage ohne LLM beantworten. Nach der Bestaetigungs-
  // Behandlung, damit eine offene Rueckfrage wie jede andere Aeusserung endet.
  const versionSpeech = versionAnswer(qLower);
  if (versionSpeech) {
    trace.push({ ts: Date.now(), step: 'version.shortcut' });
    const response: AssistantResponse = { speech: versionSpeech };
    rememberTurn(query.sessionId, query.text, response.speech);
    return finishResult(query, trace, start, response, { route: 'chat' });
  }

  if (CHAT_OFF_RE.test(qLower)) {
    setChatMode(query.sessionId, false);
    trace.push({ ts: Date.now(), step: 'chat.off', detail: { sessionId: query.sessionId } });
    return {
      response: { speech: 'Okay, ich beantworte die nächsten Fragen wieder einzeln.', followUp: false },
      route: 'chat',
      durationMs: Date.now() - start,
      trace,
    };
  }
  if (CHAT_ON_RE.test(qLower)) {
    setChatMode(query.sessionId, true);
    trace.push({ ts: Date.now(), step: 'chat.on', detail: { sessionId: query.sessionId } });
    return {
      response: {
        speech: 'Gut, ich bleibe im Gespräch. Was möchtest du noch wissen?',
        followUp: true,
        followupPrompt: 'Was möchtest du noch wissen?',
      },
      route: 'chat',
      durationMs: Date.now() - start,
      trace,
    };
  }
  const actions = listActions(true);
  const fuzzyGlobal = getSetting('fuzzy_global') !== '0';
  const match: RouteMatch | null = routeAction(query.text, actions, fuzzyGlobal);
  // Hilfe: Allowlist einmal auswerten - sie entscheidet auch ueber den MCP-Bedarf
  // (nur bei eingeschraenkter Liste; sonst MCP-Kaltstart sparen).
  const helpAllow = match && isSeededHelp(match.action) ? agentFnAllowlist() : undefined;
  const needsMcp = !match || actionNeedsMcp(match.action, helpAllow);
  const mcp = needsMcp
    ? await getMcpContext().catch((e: unknown) => {
        trace.push({ ts: Date.now(), step: 'mcp.error', detail: String(e) });
        return { servers: [] } as McpContext;
      })
    : ({ servers: [] } as McpContext);

  let response: AssistantResponse;
  let route: string;
  if (match) {
    route = 'action';
    trace.push({
      ts: Date.now(),
      step: 'route.action',
      detail: { action: match.action.name, score: match.score, phrase: match.phrase },
    });
    try {
      response = await executeAction(match.action, query, mcp, trace, helpAllow);
      rememberTurn(query.sessionId, query.text, response.speech);
    } catch (e) {
      trace.push({ ts: Date.now(), step: 'action.error', detail: String(e) });
      response = { speech: FallbackError };
    }
  } else {
    route = 'agent';
    trace.push({ ts: Date.now(), step: 'route.agent' });
    try {
      response = await runAgent(query, mcp, trace);
    } catch (e) {
      trace.push({ ts: Date.now(), step: 'agent.error', detail: String(e) });
      response = { speech: FallbackError };
    }
  }

  response = finalizeResponse(query, response, originCapabilityId(route, match?.action.id, trace));
  return finishResult(query, trace, start, response, {
    route,
    actionId: match?.action.id,
    score: match?.score,
    usage: true,
  });
}
