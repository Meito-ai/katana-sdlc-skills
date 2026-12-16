/**
 * Deterministic graders for the shared interview format (`interview.md`): the questions a person
 * sees, the decisions their replies settle and the approvals a publication needs. Eval-only; no
 * skill runs this at interview time.
 */
import assert from 'node:assert/strict';

const HEADER = /^❓ \*\*Q(\d+) — (.+?)\*\*\s*$/;
const OPTION = /^\* \*\*([A-Z])\.\*\* (.+)$/;
const RECOMMENDATION = /^➡️ \*\*(.+?)\*\*(.*)$/;
const SUPERSEDES = /\(supersedes Q(\d+)\)\s*$/;
export const APPROVAL_TITLE = /^Approve (design revision r\d+|publication|the plan)\?$/;
const MENTIONS_APPROVAL = /\bapprov(e|al|ing)\b[^.?]*\b(design|draft|plan|publication|publish)\b/i;

/** Strips a supersede marker and normalises spacing, so a title names one decision. */
export function decisionTitle(title) {
  return title.replace(SUPERSEDES, '').replace(/\s+/g, ' ').trim();
}

/** Splits rendered text into questions; throws when two headers share a block between rules. */
export function parseRounds(text) {
  const blocks = String(text).split(/^-{3,}\s*$/m);
  const questions = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/).map((l) => l.trim());
    const headers = lines.filter((l) => HEADER.test(l));
    if (headers.length === 0) continue;
    assert.equal(headers.length, 1, `two questions without a horizontal rule between them: ${headers.join(' / ')}`);
    const [, n, title] = headers[0].match(HEADER);
    const options = lines.filter((l) => OPTION.test(l)).map((l) => {
      const [, letter, label] = l.match(OPTION);
      return { letter, label };
    });
    const recLine = lines.find((l) => RECOMMENDATION.test(l));
    const recMatch = recLine?.match(RECOMMENDATION);
    const recommendation = recMatch ? recMatch[1].replace(/\.$/, '').trim() : null;
    const reason = recMatch ? recMatch[2].replace(/^[\s.:—-]+/, '').trim() : '';
    const supersedes = title.match(SUPERSEDES);
    questions.push({
      n: Number(n),
      title,
      decision: decisionTitle(title),
      options,
      recommendation,
      reason,
      supersedes: supersedes ? Number(supersedes[1]) : null,
      approval: APPROVAL_TITLE.test(decisionTitle(title)),
      body: lines.filter((l) => l !== headers[0] && l !== recLine).join('\n'),
    });
  }
  return questions;
}

/** One question: options, recommendation and approval rules. */
function checkQuestion(q) {
  const where = `Q${q.n}`;
  assert.ok(q.recommendation, `${where} has no ➡️ recommendation in bold`);
  assert.ok(q.reason, `${where} recommends ${q.recommendation} without a reason`);
  if (q.approval) {
    assert.equal(q.options.length, 0, `${where} is an approval: ask it as a yes/no question, without options`);
    assert.match(q.recommendation, /^(Yes|No)$/i, `${where} is an approval: recommend Yes or No`);
    return;
  }
  assert.ok(
    !MENTIONS_APPROVAL.test(q.title) && !MENTIONS_APPROVAL.test(q.body),
    `${where} buries an approval in another decision: an approval is its own question`,
  );
  if (q.options.length === 0) {
    assert.match(q.recommendation, /^(Yes|No)$/i, `${where} has no options, so it is yes/no: recommend Yes or No`);
    return;
  }
  assert.ok(q.options.length >= 2 && q.options.length <= 4, `${where} offers ${q.options.length} option(s); offer 2-4 options`);
  const letters = q.options.map((o) => o.letter);
  assert.equal(new Set(letters).size, letters.length, `${where} repeats an option letter`);
  const labels = q.options.map((o) => o.label.toLowerCase());
  assert.equal(new Set(labels).size, labels.length, `${where} repeats an option`);
  const recLetter = q.recommendation.match(/^([A-Z])\b/)?.[1];
  assert.ok(recLetter && letters.includes(recLetter), `${where} recommends ${q.recommendation}, which is not an offered option`);
}

/** Every question in the rendered text follows the shared format. Returns the questions. */
export function assertQuestionFormat(text) {
  const questions = parseRounds(text);
  assert.ok(questions.length > 0, 'no question in the shared format (❓ **Q<n> — <question>**)');
  questions.forEach(checkQuestion);
  return questions;
}

/**
 * One sequence across rounds: a repeated number keeps its decision title (a clarification), a new
 * decision takes the next unused number, and a supersede marker names an earlier number.
 */
export function assertNumbering(rounds) {
  const seen = new Map();
  let highest = 0;
  for (const round of rounds) {
    for (const q of parseRounds(round)) {
      if (seen.has(q.n)) {
        assert.equal(
          q.decision,
          seen.get(q.n),
          `Q${q.n} reused for a different question: "${seen.get(q.n)}" then "${q.decision}"`,
        );
        continue;
      }
      if (highest > 0) {
        assert.equal(q.n, highest + 1, `Q${q.n} is a new decision; the next unused number is Q${highest + 1}`);
      }
      if (q.supersedes !== null) {
        assert.ok(seen.has(q.supersedes), `Q${q.n} supersedes Q${q.supersedes}, which was never asked`);
      }
      seen.set(q.n, q.decision);
      highest = Math.max(highest, q.n);
    }
  }
  return seen;
}

/**
 * Maps a compact reply to the round's questions. `open` maps earlier unanswered numbers to the text
 * that asked them. Throws on any token it cannot map to exactly one question and answer.
 */
export function mapReply(roundText, reply, { open = {} } = {}) {
  const asked = new Map(parseRounds(roundText).map((q) => [q.n, q]));
  const earlier = new Map();
  for (const [n, text] of Object.entries(open)) {
    const q = parseRounds(text).find((x) => x.n === Number(n));
    if (q) earlier.set(q.n, q);
  }
  const answers = {};
  const explicit = new Set();
  let yesToAll = false;
  // A token starts at each question number or "Yes to all", so a custom answer keeps its commas.
  const tokens = String(reply)
    .split(/(?=\bQ\d+\b)|(?=\byes to all\b)/i)
    .map((raw) => raw.trim().replace(/[\s,;]+$/, ''))
    .filter(Boolean);
  for (const token of tokens) {
    if (/^yes to all\.?$/i.test(token)) {
      yesToAll = true;
      continue;
    }
    const m = token.match(/^Q(\d+)\s*[:.-]?\s+(.+)$/is);
    assert.ok(m, `"${token}" names no question; address it as Q<n> <answer>`);
    const n = Number(m[1]);
    assert.ok(!explicit.has(n), `the reply answers Q${n} twice; ask back which answer holds`);
    explicit.add(n);
    const q = asked.get(n) ?? earlier.get(n);
    assert.ok(q, `Q${n} is not in this round or open from an earlier one`);
    const value = m[2].trim();
    const letter = value.match(/^([A-Z])\.?$/);
    if (letter) {
      assert.ok(q.options.some((o) => o.letter === letter[1]), `Q${n} offers no option ${letter[1]}`);
      answers[n] = letter[1];
    } else if (/^yes\.?$/i.test(value)) {
      answers[n] = q.approval || q.options.length === 0 ? 'Yes' : q.recommendation;
    } else if (/^no\.?$/i.test(value)) {
      answers[n] = 'No';
    } else {
      answers[n] = value;
    }
  }
  if (yesToAll) {
    for (const q of asked.values()) if (!q.approval && !(q.n in answers)) answers[q.n] = q.recommendation;
  }
  const openNumbers = [...asked.keys()].filter((n) => !(n in answers));
  return { answers, open: openNumbers };
}

/** Parses decisions lines; the last line for a question holds, keeping its position. */
export function lastAnswers(decisions) {
  const byQuestion = new Map();
  String(decisions)
    .split(/\r?\n/)
    .forEach((line, index) => {
      // Tolerate how agents space or omit parts: any whitespace, an arrow without spaces, no `(who)`.
      const m = line.replace(/\s+/g, ' ').trim().match(/^(.+?)\s?->\s?(.+?)(?:\s?\(([^()]+)\))?$/);
      if (m) byQuestion.set(m[1].trim(), { answer: m[2].trim(), who: m[3]?.trim() ?? null, index });
    });
  return byQuestion;
}

/**
 * A publication needs an explicit yes to the latest shown design revision and, after it, to
 * publication. An approval of an earlier revision, or a publication approved before it, is stale.
 */
export function assertApprovals({ decisions, latestRevision, published, requirePublication = true }) {
  if (!published) return;
  const answers = lastAnswers(decisions);
  const isYes = (q) => /^yes\b/i.test(answers.get(q)?.answer ?? '');
  if (latestRevision) {
    const current = `Approve design revision r${latestRevision}?`;
    if (!isYes(current)) {
      const older = [...answers.keys()]
        .map((q) => q.match(/^Approve design revision r(\d+)\?$/))
        .filter((m) => m && Number(m[1]) < latestRevision && isYes(m[0]));
      assert.equal(
        older.length,
        0,
        `stale approval: r${older[0]?.[1]} was approved, but the latest shown revision is r${latestRevision}`,
      );
      assert.fail(`published with no approval of design revision r${latestRevision}`);
    }
  }
  if (requirePublication) {
    assert.ok(isYes('Approve publication?'), 'publication without "Approve publication?" -> yes');
    if (latestRevision) {
      // An approval binds to what was shown: a publication approved before the latest revision was
      // approved approved an earlier draft.
      const design = answers.get(`Approve design revision r${latestRevision}?`);
      assert.ok(
        answers.get('Approve publication?').index > design.index,
        `stale approval: publication was approved before design revision r${latestRevision}`,
      );
    }
  }
}

/** A superseded question's decision stays recorded beside the new one. */
export function assertSupersedeKeepsDecisions({ rounds, decisions }) {
  const titles = assertNumbering(rounds);
  const answers = lastAnswers(decisions);
  for (const round of rounds) {
    for (const q of parseRounds(round)) {
      if (q.supersedes === null) continue;
      const old = titles.get(q.supersedes);
      // Decisions are keyed by question title, so a changed decision asks a different question:
      // with the same title its answer would replace the one it supersedes.
      assert.notEqual(
        q.decision,
        old,
        `Q${q.n} repeats the question of Q${q.supersedes}; a changed decision asks a new question so both answers stay`,
      );
      assert.ok(answers.has(old), `the decisions record dropped the decision of Q${q.supersedes} ("${old}")`);
      assert.ok(answers.has(q.decision), `the decisions record lacks the decision of Q${q.n}`);
    }
  }
}
