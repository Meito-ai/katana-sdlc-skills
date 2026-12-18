/**
 * Deterministic fact matching for prose graders. Text is split into sentences (lines, list items, table
 * cells and `.`/`!`/`?`/`;` boundaries) and each sentence into clauses (commas, colons, semicolons, dashes
 * and parentheses). A concept is a RegExp of word-stem alternatives; a fact names the concepts that must
 * co-occur in one sentence and the polarity each needs. Polarity is read by one rule, `negatedAt`, inside
 * the clause holding the match. Eval-only; no skill runs this.
 */

// Words that negate what follows them in their clause.
const NEGATOR = /\b(?:not|never|cannot|without|neither|nor|no longer)\b|\b\w+n['’]t\b/gi;
// `No ticket is split`, `None of them ...`: a clause opening on a negative determiner negates the clause.
const CLAUSE_INITIAL_NO = /^\s*(?:(?:and|or|but|so|then)\s+)?(?:no|none|nothing|nobody|neither)\b/i;
// `no` inside a clause negates only the phrase right after it: `no hard block`, `with no proposal to ...`.
const NO_WORD = /\bno\b/gi;
const NO_REACH_WORDS = 2;
// A negation stops at a new predicate: a modal, a subordinate or contrasting conjunction, or `and` before a
// finite verb (`does not block progress and forces a split`), that verb possibly being the match itself.
// A negative determiner opening the clause negates its subject, so a modal after it does not stop it.
const MODAL = /\b(?:shall|must|will|should|would|can|could|may|might)\b/i;
const CONNECTIVE = /\b(?:but|yet|although|though|however|unless|until|because|so|then|if|when|whenever|while|once|whereas)\b/i;
const AND_VERB = /\band\s+(?:then\s+)?(?!(?:its|this|thus|is|was|has|always|perhaps|as|us|his|hers|ours|yours|theirs)\b)[a-z]*[a-rt-z]s\b/i;
// A clause ending on a bare negator continues past a parenthetical: `does not, on its own, block`.
const DANGLING_NEGATOR = /\b(?:not|never|cannot|no longer)\s*$|\b\w+n['’]t\s*$/i;
const PARENTHETICAL_WORDS = 4;

const words = (text) => String(text).trim().split(/\s+/).filter(Boolean);
const globalRe = (re) => (re.flags.includes('g') ? re : new RegExp(re.source, `${re.flags}g`));

/** Whether a match starting at `index` of `clause` is negated by a negator earlier in that clause. */
export function negatedAt(clause, index) {
  const before = String(clause).slice(0, index);
  const target = String(clause).slice(index).match(/^\S*/)[0];
  const reaches = (gap, { modals = true } = {}) =>
    !CONNECTIVE.test(gap) && !(modals && MODAL.test(gap)) && !AND_VERB.test(`${gap}${target}`);
  const opening = before.match(CLAUSE_INITIAL_NO);
  if (opening && reaches(before.slice(opening[0].length), { modals: false })) return true;
  for (const m of before.matchAll(NEGATOR)) {
    if (reaches(before.slice(m.index + m[0].length))) return true;
  }
  for (const m of before.matchAll(NO_WORD)) {
    if (words(before.slice(m.index + m[0].length)).length <= NO_REACH_WORDS) return true;
  }
  return false;
}

/** Table rows of `text` as arrays of trimmed cells, separator rows dropped. */
export function tableRows(text) {
  return String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\|.*\|$/.test(line) && !/^\|[\s:|-]+\|$/.test(line))
    .map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim()));
}

/** Sentences of `text`: each line, list item or table cell split at `.`, `!`, `?` and `;`. */
export function sentences(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^\|[\s:|-]+\|$/.test(line)) continue;
    const pieces = /^\|.*\|$/.test(line) ? line.slice(1, -1).split('|') : [line.replace(/^(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, '')];
    for (const piece of pieces) {
      for (const sentence of piece.split(/(?<=[.!?;])\s+/)) {
        if (sentence.trim()) out.push(sentence.trim());
      }
    }
  }
  return out;
}

/**
 * Clauses of one sentence as `{ text, sep }`, `sep` being the delimiter after it (`''` at the end). A
 * clause ending on a bare negator is joined with the next one and a short parenthetical after it.
 */
export function clauses(sentence) {
  const parts = [];
  const re = /\s*([,;:()—–]|\s-\s)\s*/g;
  let last = 0;
  for (const m of String(sentence).matchAll(re)) {
    parts.push({ text: sentence.slice(last, m.index), sep: m[1].trim() });
    last = m.index + m[0].length;
  }
  parts.push({ text: String(sentence).slice(last), sep: '' });
  const merged = [];
  for (let i = 0; i < parts.length; i += 1) {
    let { text, sep } = parts[i];
    while (DANGLING_NEGATOR.test(text) && i + 1 < parts.length) {
      i += 1;
      text = `${text} ${parts[i].text}`;
      sep = parts[i].sep;
      if (words(parts[i].text).length <= PARENTHETICAL_WORDS && i + 1 < parts.length && !DANGLING_NEGATOR.test(text)) {
        i += 1;
        text = `${text} ${parts[i].text}`;
        sep = parts[i].sep;
      }
    }
    if (text.trim()) merged.push({ text, sep });
  }
  return merged;
}

/** Every match of `concept` in `unit` with the clause it sits in and whether that clause negates it. */
export function occurrences(unit, concept) {
  const found = [];
  for (const clause of clauses(unit)) {
    for (const m of clause.text.matchAll(globalRe(concept))) {
      found.push({ match: m[0], index: m.index, clause: clause.text, negated: negatedAt(clause.text, m.index) });
    }
  }
  return found;
}

/**
 * Whether one unit (a sentence, or a clause for `someClause`) holds `fact`:
 * - `all`: concepts that each occur, in any polarity;
 * - `affirmed`: concepts with at least one occurrence that is not negated;
 * - `negated`: concepts with at least one negated occurrence;
 * - `noneAffirmed`: concepts with no occurrence that is not negated;
 * - `anyOf`: facts at least one of which holds in the unit;
 * - `someClause`: a fact that holds in at least one clause of the unit.
 */
export function unitHolds(unit, fact) {
  const occ = (concept) => occurrences(unit, concept);
  if ((fact.all ?? []).some((concept) => occ(concept).length === 0)) return false;
  if ((fact.affirmed ?? []).some((concept) => !occ(concept).some((o) => !o.negated))) return false;
  if ((fact.negated ?? []).some((concept) => !occ(concept).some((o) => o.negated))) return false;
  if ((fact.noneAffirmed ?? []).some((concept) => occ(concept).some((o) => !o.negated))) return false;
  if (fact.anyOf && !fact.anyOf.some((alternative) => unitHolds(unit, alternative))) return false;
  if (fact.someClause && !clauses(unit).some((clause) => unitHolds(clause.text, fact.someClause))) return false;
  return true;
}

/** Whether some sentence of `text` holds `fact`, or one of `fact` when given a list of alternatives. */
export function holds(text, fact) {
  const alternatives = Array.isArray(fact) ? fact : [fact];
  return sentences(text).some((sentence) => alternatives.some((alternative) => unitHolds(sentence, alternative)));
}

/** A `{ test }` matcher holding `fact`, for callers that take a RegExp-like behaviour. */
export const factMatcher = (fact) => ({ test: (text) => holds(text, fact) });
