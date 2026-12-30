// Gemeinsame Hybrid-Formulierung fuer Engine und Admin-Testlauf: Prompts,
// Daten-Nachricht und E7-Fallback-Regel liegen an einer Stelle.
import { getSetting } from '../db.js';
import { looksLikeJsonData } from './response.js';
import type { Language } from '../language.js';
import {
  runtimeMessages,
  withAssistantLanguageInstruction,
  LANGUAGE_INSTRUCTION_MARKER,
} from './runtimeMessages.js';

export function assistantName(language: Language = 'de'): string {
  return getSetting('assistant_name') ?? runtimeMessages(language).defaultAssistantName;
}

// Ersetzt {assistant_name} und haengt im EN-Modus die Sprachinstruktion an
// (DE unveraendert, idempotent ueber den Marker). Ein bereits markierter
// EN-Prompt bleibt unangetastet (auch der Platzhalter in der Instruktion).
export function resolveHybridPrompt(prompt: string, language: Language = 'de'): string {
  if (language === 'en' && prompt.includes(LANGUAGE_INSTRUCTION_MARKER)) return prompt;
  const named = prompt.replaceAll('{assistant_name}', assistantName(language));
  return withAssistantLanguageInstruction(named, language);
}

export function hybridUserMessage(data: string, queryText: string, language: Language = 'de'): string {
  return runtimeMessages(language).hybridUserMessage(data, queryText);
}

// E7: Bei LLM-Fehler darf die rohe Funktions-/Befehlsausgabe nur dann als
// Antwort durchgehen, wenn sie nicht leer, hoechstens 500 Zeichen lang und
// kein JSON ist.
export function canFallbackToRawHybrid(speech: string): boolean {
  return speech.trim().length > 0 && speech.length <= 500 && !looksLikeJsonData(speech);
}
