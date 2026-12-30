import type { Language } from './language.js';

export type ActionMode = 'deterministic' | 'llm' | 'hybrid';

// Ob ein Tool/Server/funktion den Aussenwelt-Zustand veraendern kann. 'write'
// (Default) verwirft den Entity-Index-Cache nach dem Aufruf, 'read' nicht.
export type SideEffect = 'read' | 'write';

// Woher die Frage kommt: Monitor der Admin-UI, Alexa oder ein anderer
// API-Client. Bestimmt nur die Formulierung von Hilfetexten.
export type QueryChannel = 'monitor' | 'alexa' | 'api';

export interface VoiceQuery {
  sessionId: string;
  userId?: string;
  text: string;
  channel?: QueryChannel;
  /** Gewuenschte Antwortsprache der Anfrage (de|en); fehlt = Standardverhalten. */
  language?: Language;
}

export interface DisplayPayload {
  title?: string;
  text?: string;
  images?: string[];
  video?: string;
}

export interface AssistantResponse {
  speech: string;
  ssml?: boolean;
  display?: DisplayPayload;
  followUp?: boolean;
  followupPrompt?: string;
  keepOpen?: boolean;
}

export interface ActionRow {
  id: number;
  name: string;
  mode: ActionMode;
  trigger_phrases: string | null;
  fuzzy_threshold: number | null;
  system_prompt: string | null;
  template: string | null;
  function_ref: string | null;
  function_args: string | null;
  tools: string | null;
  enabled: number;
  /** Issue #4: deklarierte Wirkung des Vorgangs (Default 'write'). */
  side_effect: SideEffect;
  /** Issue #4: vor dem Ausfuehren nachfragen (nur bei side_effect 'write'). */
  confirm: number;
  /** Issue #4 Stufe 3: JSON-Objekt Tool -> erlaubte Parameter-Keys. */
  tool_params: string | null;
}

export interface ParsedAction extends ActionRow {
  triggers: string[];
  toolList: string[];
  functionArgs: Record<string, unknown> | null;
  /** Issue #4 Stufe 3: Parameter-Allowlist je Tool (leer = keine). */
  toolParams: Record<string, string[]>;
}

export interface McpServerRow {
  id: number;
  name: string;
  url: string;
  auth_token: string | null;
  transport: 'http' | 'stdio';
  command: string | null;
  args: string | null;
  env: string | null;
  /** Zusaetzliche HTTP-Header als JSON-Objekt (nur Transport http). */
  headers: string | null;
  /** npm-Paket zum Provisionieren des stdio-Servers (z. B. "@scope/bin@1.2.3"). */
  npm_spec: string | null;
  inventory_prompt: string | null;
  side_effect: SideEffect;
  enabled: number;
}

/** Benannte HTTP-Verbindung fuer http()/http.request(). */
export interface HttpConnectionRow {
  id: number;
  name: string;
  base_url: string;
  /** Header als JSON-Objekt; kann Secrets tragen und wird in der API maskiert. */
  headers: string | null;
  /** 1 = private Ziele (LAN) sind fuer diese Verbindung ausdruecklich erlaubt. */
  allow_private: number;
  timeout_ms: number | null;
  description: string | null;
  enabled: number;
}

export interface ToolDef {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface TraceEvent {
  ts: number;
  step: string;
  detail?: unknown;
}

export interface EngineResult {
  response: AssistantResponse;
  route: string;
  actionId?: number;
  score?: number;
  durationMs: number;
  trace: TraceEvent[];
}
