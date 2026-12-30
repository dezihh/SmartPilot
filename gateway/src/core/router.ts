import type { ParsedAction } from '../types.js';
import type { Language } from '../language.js';

export interface RouteMatch {
  action: ParsedAction;
  score: number;
  phrase: string;
}

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"'´`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Erkennt Anfragen mit mehreren Themen/Verknuepfungen, die deterministische
// Einzel-Actions nicht bedienen koennen (z.B. "Temperatur und Licht").
function isCombinedQuery(text: string, language: Language = 'de'): boolean {
  const q = normalize(text);
  if (language === 'de') {
    if (q.includes(' und ') || q.includes(' sowie ') || q.includes(' ausserdem ') || q.includes(' außerdem ')) {
      return true;
    }
    const fragments = q.split(' ').filter((w) => w === 'und' || w === 'sowie' || w === '&').length;
    if (fragments > 1) return true;
  } else {
    if (
      q.includes(' and ') ||
      q.includes(' as well as ') ||
      q.includes(' also ') ||
      q.includes(' plus ') ||
      q.includes(' & ')
    ) {
      return true;
    }
  }
  // Kommas im ROHTEXT zaehlen: normalize() entfernt Kommas bereits, bevor
  // dieser Check laeuft (z.B. "wetter, temperatur").
  const commaParts = text.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  return commaParts.length >= 2;
}

function bigrams(text: string): Set<string> {
  const padded = ` ${text} `;
  const out = new Set<string>();
  for (let i = 0; i < padded.length - 1; i++) out.add(padded.slice(i, i + 2));
  return out;
}

export function similarity(a: string, b: string): number {
  const ga = bigrams(a);
  const gb = bigrams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let hit = 0;
  for (const g of ga) if (gb.has(g)) hit++;
  return (2 * hit) / (ga.size + gb.size);
}

// Ganz-Wort-/Ganz-Phrasen-Treffer: verhindert, dass ein kurzer Trigger
// ("haus") mitten in einem laengeren Wort ("hausstatus") matcht.
function containsPhrase(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

// Verneinungen: eine negierte Anfrage darf keinen Vorgang mit Seiteneffekt
// ausloesen (z. B. "schalte das Licht nicht ein"). Union aus DE und EN in
// beiden Modi (Fail-safe), inklusive normalisierter Apostrophformen
// ("don't" -> "don t" nach normalize()).
const NEGATIONS = [
  'nicht', 'kein', 'keine', 'keinen', 'keiner', 'keinem', 'ohne',
  'not', 'no', 'never', 'without', 'neither', 'nor',
  'don t', 'doesn t', 'didn t', 'isn t', 'aren t', 'wasn t', 'weren t',
  'won t', 'can t', 'couldn t', 'shouldn t', 'wouldn t', 'haven t', 'hasn t',
  'mustn t', 'needn t', 'ain t',
  'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'werent',
  'wont', 'cant', 'couldnt', 'shouldnt', 'wouldnt', 'havent', 'hasnt',
  'mustnt', 'neednt', 'aint',
];

function hasNegation(query: string): boolean {
  const padded = ` ${query} `;
  return NEGATIONS.some((n) => padded.includes(` ${n} `));
}

// Wirkung kommt aus der deklarierten Spalte (Issue #4): eine Wahrheitsquelle
// statt Ableitung aus Template/Tools (F-014).
function actionHasSideEffect(action: ParsedAction): boolean {
  return action.side_effect !== 'read';
}

export function routeAction(
  text: string,
  actions: ParsedAction[],
  fuzzyGlobal: boolean,
  language: Language = 'de'
): RouteMatch | null {
  const query = normalize(text);
  // Kombinierte Anfrage (mehrere Themen)? Keine Action kann die Kombination
  // zuverlaessig bedienen (auch nicht hybrid/llm) -> komplett an den Agent,
  // der das Tool-Inventory nutzt.
  if (isCombinedQuery(text, language)) return null;
  const negated = hasNegation(query);
  let best: RouteMatch | null = null;
  let bestLen = 0;
  for (const action of actions) {
    // Schwellwert haerten: negative/ungueltige Werte wuerden sonst jede Anfrage
    // treffen (score 0 >= threshold). Nur (0,1] zulassen, sonst Default.
    const rawThreshold = action.fuzzy_threshold ?? 0.85;
    const threshold = Number.isFinite(rawThreshold) && rawThreshold > 0 ? Math.min(1, rawThreshold) : 0.85;
    if (negated && actionHasSideEffect(action)) continue;
    for (const phrase of action.triggers) {
      const target = normalize(phrase);
      if (!target) continue;
      let score = 0;
      if (query === target) score = 1;
      else if (containsPhrase(query, target)) score = Math.max(0.95, threshold);
      else if (fuzzyGlobal) score = similarity(query, target);
      // Bei Gleichstand gewinnt die laengere (spezifischere) Phrase.
      const better = !best || score > best.score || (score === best.score && target.length > bestLen);
      if (score >= threshold && better) {
        best = { action, score, phrase };
        bestLen = target.length;
      }
    }
  }
  return best;
}

// Bestaetigungs-Antworten auf "Sag ja oder nein." - bewusst eng gefasst,
// damit "ja, aber ..." nicht versehentlich einen schreibenden Vorgang startet.
const CONFIRM_YES_RE = /^(ja|jawohl|ja bitte|ja gerne|bestätigen|bestaetigen|ausführen|ausfuehren|mach das|mach es|okay|ok)$/i;
const CONFIRM_YES_EN_RE = /^(?:yes|yes please|yeah|yep|yup|okay|ok|sure|confirm|proceed|go ahead|do it)$/i;
const CONFIRM_NO_RE = /^(nein|nein danke|abbrechen|stop|stopp|lass es|nichts)$/i;
const CONFIRM_NO_EN_RE = /^(?:no|no thanks|no thank you|cancel|stop|stopp|abort|never mind|nevermind|nope|don't|do not|dont)$/i;

// Absichtserkennung bleibt mehrsprachig: die Sprachwahl bestimmt die Antwort,
// nicht die Kommandosprache. Die Reihenfolge der Muster folgt der Sprache.
function matchesPatterns(answer: string, language: Language, de: RegExp, en: RegExp): boolean {
  return (language === 'en' ? [en, de] : [de, en]).some((re) => re.test(answer));
}

export function isConfirmYes(answer: string, language: Language = 'de'): boolean {
  return matchesPatterns(answer, language, CONFIRM_YES_RE, CONFIRM_YES_EN_RE);
}

export function isConfirmNo(answer: string, language: Language = 'de'): boolean {
  return matchesPatterns(answer, language, CONFIRM_NO_RE, CONFIRM_NO_EN_RE);
}

const CHAT_ON_RE = /(chat[-\s]?modus|chatmodus|unterhaltung[-\s]?modus|gespraechs?[-\s]?modus|im gespraech bleiben)/i;
const CHAT_ON_EN_RE = /\b(?:chat[-\s]?mode|chatmode|conversation[-\s]?mode|stay in (?:the )?conversation|keep chatting|start (?:a )?chat)\b/i;
const CHAT_OFF_RE = /(one[-\s]?shot|einzelmodus|alltag[-\s]?modus|beende.*chat|chat[-\s]?beenden|wechsle.*one[-\s]?shot)/i;
const CHAT_OFF_EN_RE = /\b(?:one[-\s]?shot(?:\s+mode)?|chat[-\s]?mode\s+off|end (?:the )?chat|stop (?:the )?chat|leave (?:the )?chat|exit (?:the )?chat|single[-\s]?question mode)\b/i;

export function isChatOn(text: string, language: Language = 'de'): boolean {
  return matchesPatterns(text, language, CHAT_ON_RE, CHAT_ON_EN_RE);
}

export function isChatOff(text: string, language: Language = 'de'): boolean {
  return matchesPatterns(text, language, CHAT_OFF_RE, CHAT_OFF_EN_RE);
}

// Issue #34: Versionsfrage deterministisch beantworten (ohne LLM). Der
// Kurzschluss greift nur bei einer echten Selbstfrage oder bei einem eindeutig
// benannten Subjekt (Paket, MCP-Server); "Welche Version hat Python" bleibt
// beim Agenten. Reine Praeposition-Formen ("version von X") sind bewusst nicht
// dabei - sonst faengt die Regel fremde Subjekte ab.
const VERSION_RE =
  /\b(?:deine|eure)\s+version\b|\bversion\s+(?:hast du|habt ihr|läuft|laeuft|ist das)\b|^\s*version\s*\??\s*$/i;
const VERSION_EN_RE =
  /\byour\s+version\b|\bversion\s+(?:do you have|are you|is this)\b|^\s*(?:what\s+)?version\s*\??\s*$/i;

export function isSelfVersionQuery(qLower: string, language: Language = 'de'): boolean {
  return matchesPatterns(qLower, language, VERSION_RE, VERSION_EN_RE);
}
