// Gemeinsame Hybrid-Formulierung fuer Engine und Admin-Testlauf: Prompts,
// Daten-Nachricht und E7-Fallback-Regel liegen an einer Stelle.
import { getSetting } from '../db.js';
import { looksLikeJsonData } from './response.js';

export function assistantName(): string {
  return getSetting('assistant_name') ?? 'Dein SmartPilot';
}

export function resolveHybridPrompt(prompt: string): string {
  return prompt.replaceAll('{assistant_name}', assistantName());
}

export function hybridUserMessage(data: string, queryText: string): string {
  return `Daten:\n${data}\n\nAnfrage: ${queryText}\nFormuliere daraus eine kurze, sprechbare Antwort.`;
}

// E7: Bei LLM-Fehler darf die rohe Funktions-/Befehlsausgabe nur dann als
// Antwort durchgehen, wenn sie nicht leer, hoechstens 500 Zeichen lang und
// kein JSON ist.
export function canFallbackToRawHybrid(speech: string): boolean {
  return speech.trim().length > 0 && speech.length <= 500 && !looksLikeJsonData(speech);
}
