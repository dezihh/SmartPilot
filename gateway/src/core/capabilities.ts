// Faehigkeits-Namen: Slug aus dem Titel und Namens-/Aehnlichkeitspruefung.
// Die Aehnlichkeit nutzt bewusst die bestehende Router-Logik (normalize +
// similarity), damit Anlage und Routing dieselbe Wahrnehmung von Namen haben.
import { normalize, similarity } from './router.js';
import type { PackageManifest } from './packages.js';

export const SIMILARITY_THRESHOLD = 0.85;
/** `cap_` + Slug muss die Manifest-id-Regel (max. 40 Zeichen) einhalten. */
export const MAX_CAPABILITY_SLUG_LENGTH = 36;

// Titel -> stabiler technischer Slug: Umlaute umschreiben, ASCII-Kleinbuchstaben,
// alles ausser [a-z0-9] wird zu "_" (mehrere Trennzeichen zusammengefasst,
// Rand-Trenner entfernt).
export function slugifyCapabilityTitle(title: string): { ok: true; slug: string } | { ok: false; errors: string[] } {
  const slug = title
    .trim()
    .replace(/ä|Ä/g, 'ae')
    .replace(/ö|Ö/g, 'oe')
    .replace(/ü|Ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug) return { ok: false, errors: ['Titel ergibt keinen gueltigen technischen Namen (Slug leer)'] };
  if (slug.length > MAX_CAPABILITY_SLUG_LENGTH) {
    return {
      ok: false,
      errors: [`Titel ist zu lang fuer einen technischen Namen (max. ${MAX_CAPABILITY_SLUG_LENGTH} Zeichen nach Umwandlung)`],
    };
  }
  return { ok: true, slug };
}

export type NameKind = 'capability' | 'action' | 'function' | 'trigger';

export interface NameCandidate {
  kind: NameKind;
  value: string;
  /** Gruppierung fuer Trigger (Action-Name); innerhalb derselben Gruppe sind
   *  aehnliche Saetze erlaubt. */
  owner?: string;
  /** Paket-ID (Faehigkeit) fuer Zuordnung/Anzeige. */
  id?: string;
}

export interface NameMatch {
  kind: NameKind;
  value: string;
  owner?: string;
  existingKind: NameKind;
  existingValue: string;
  existingOwner?: string;
  existingId?: string;
  score?: number;
}

export interface NameCheckResult {
  exact: NameMatch[];
  similar: NameMatch[];
}

// Verglichen werden nur fachlich gleiche bzw. gewollt kreuzende Gruppen:
// Titel gegen Faehigkeiten/Vorgaenge, technische Namen je Tabelle getrennt,
// Trigger gegen Trigger (verschiedener Vorgaenge).
function comparableKinds(a: NameKind, b: NameKind): boolean {
  if (a === 'capability') return b === 'capability' || b === 'action';
  if (a === 'action') return b === 'action' || b === 'capability';
  if (a === 'function') return b === 'function';
  return b === 'trigger';
}

export function checkCapabilityNames(
  candidates: NameCandidate[],
  existing: NameCandidate[],
  opts: { threshold?: number } = {}
): NameCheckResult {
  const threshold = opts.threshold ?? SIMILARITY_THRESHOLD;
  const exact: NameMatch[] = [];
  const similar: NameMatch[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const candNorm = normalize(candidate.value);
    if (!candNorm) continue;
    for (const other of existing) {
      if (!comparableKinds(candidate.kind, other.kind)) continue;
      if (candidate.kind === 'trigger' && other.kind === 'trigger' && candidate.owner && candidate.owner === other.owner) {
        continue;
      }
      const otherNorm = normalize(other.value);
      if (!otherNorm) continue;
      const key = `${candidate.kind}:${candNorm}|${other.kind}:${otherNorm}|${candidate.owner ?? ''}|${other.owner ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const match: NameMatch = {
        kind: candidate.kind,
        value: candidate.value,
        owner: candidate.owner,
        existingKind: other.kind,
        existingValue: other.value,
        existingOwner: other.owner,
        existingId: other.id,
      };
      if (candNorm === otherNorm) {
        exact.push(match);
        continue;
      }
      const score = similarity(candNorm, otherNorm);
      if (score >= threshold) similar.push({ ...match, score: Number(score.toFixed(3)) });
    }
  }
  return { exact, similar };
}

// Kandidaten einer anzulegenden/zu aendernden Faehigkeit aus Titel + Manifest.
export function capabilityNameCandidates(title: string, manifest: PackageManifest, id?: string): NameCandidate[] {
  const out: NameCandidate[] = [{ kind: 'capability', value: title, id }];
  for (const f of manifest.functions ?? []) out.push({ kind: 'function', value: f.name, id });
  for (const a of manifest.actions ?? []) {
    out.push({ kind: 'action', value: a.name, id });
    const owner = `action:${a.name}`;
    for (const phrase of a.trigger_phrases ?? []) {
      out.push({ kind: 'trigger', value: phrase, owner, id });
    }
  }
  return out;
}
