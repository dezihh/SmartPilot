// Basis-Werkzeuge (Variante A): fn_find_entities/fn_get_entity sind kein
// DB-Seed mehr, sondern feste Tools im Gateway-Code - unzerstoerbar, nicht
// konfigurierbar, immer angeboten (unabhaengig von agent_tools).
// Die Pure-Fassungen nimmt der Template-Renderer mit vorbereitetem Snapshot;
// die Async-Fassungen dienen der direkten Tool-Ausfuehrung.
import { getIndexSnapshot, scoreEntries, fmtEntry, type IndexEntry } from './entityIndex.js';
import type { Language } from '../language.js';
import { runtimeMessages } from './runtimeMessages.js';

export function findInSnapshot(
  snapshot: IndexEntry[],
  query: string,
  max = 8,
  key = '',
  language: Language = 'de'
): string {
  const msgs = runtimeMessages(language);
  if (snapshot.length === 0) return msgs.indexUnavailable;
  const hits = scoreEntries(snapshot, String(query ?? ''), max, key, language).map(fmtEntry);
  return hits.length > 0 ? hits.join('\n') : msgs.indexNoHits;
}

export function getFromSnapshot(snapshot: IndexEntry[], id: string, _key = '', language: Language = 'de'): string {
  const msgs = runtimeMessages(language);
  if (snapshot.length === 0) return msgs.indexUnavailable;
  const found = snapshot.find((e) => e.id === id);
  return found ? fmtEntry(found) : msgs.indexNotFound(id);
}

export async function findIndexEntries(query: string, key = '', language: Language = 'de'): Promise<string> {
  return findInSnapshot(await getIndexSnapshot(key), query, 8, key, language);
}

export async function getIndexEntry(id: string, key = '', language: Language = 'de'): Promise<string> {
  return getFromSnapshot(await getIndexSnapshot(key), id, key, language);
}
