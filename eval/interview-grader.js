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
const APPROVAL = 'Approve (?:design revision r\\d+|publication|the plan)\\?';
export const APPROVAL_TITLE = new RegExp(`^${APPROVAL}$`);
const APPROVED_YES = new RegExp(`\\b${APPROVAL} ?-> ?yes\\b`, 'i');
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
  const said = {};
  const custom = new Set();
  let yesToAll = false;
  let last = null;
  const record = (n, value) => {
    assert.ok(!(n in answers), `the reply answers Q${n} twice; ask back which answer holds`);
    const q = asked.get(n) ?? earlier.get(n);
    assert.ok(q, `Q${n} is not in this round or open from an earlier one`);
    said[n] = value;
    if (/^[A-Z]$/.test(value)) {
      assert.ok(q.options.some((o) => o.letter === value), `Q${n} offers no option ${value}`);
      answers[n] = value;
    } else if (/^yes$/i.test(value)) {
      answers[n] = q.approval || q.options.length === 0 ? 'Yes' : q.recommendation;
    } else if (/^no$/i.test(value)) {
      answers[n] = 'No';
    } else {
      answers[n] = value;
      custom.add(n);
    }
    last = n;
  };
  // Segments split at commas, semicolons and lines. A segment starting with Q<n> holds a chain of
  // short answers (`Q1 B Q3 No`) or one custom answer, which runs on through later segments that
  // name no question, so its own commas stay in it.
  for (const raw of String(reply).split(/[,;\n]/)) {
    let segment = raw.trim();
    if (!segment) continue;
    if (/^yes to all\.?$/i.test(segment)) {
      yesToAll = true;
      last = null;
      continue;
    }
    if (!/^Q\d+\b/i.test(segment)) {
      // An unnamed segment qualifies the answer before it: `Q3 B, but only on weekdays` is custom.
      // A bare letter or yes/no there is a second answer of its own (`Q3 B, Yes`): ask back.
      assert.ok(last !== null, `"${segment}" names no question; address it as Q<n> <answer>`);
      assert.ok(
        !/^([A-Z]|yes|no)\.?$/i.test(segment),
        `"${segment}" after Q${last} fits another question; ask back which question it answers`,
      );
      said[last] = `${said[last]}, ${segment}`;
      answers[last] = said[last];
      custom.add(last);
      continue;
    }
    while (segment) {
      const m = segment.match(/^Q(\d+)\s*[:.-]?\s+(.+)$/is);
      assert.ok(m, `"${segment}" names no answer; address it as Q<n> <answer>`);
      const n = Number(m[1]);
      // A short answer is one capital letter, or yes/no in any case; anything else is custom.
      const short = m[2].match(/^([A-Z])\.?(?:\s+(Q\d+\b.*))?$/s) ?? m[2].match(/^(yes|no)\.?(?:\s+(Q\d+\b.*))?$/is);
      if (short) {
        record(n, short[1]);
        segment = short[2] ?? '';
      } else {
        record(n, m[2].trim());
        segment = '';
      }
    }
  }
  // A custom answer that names another question fits two questions: ask back rather than guess.
  for (const n of custom) {
    const named = String(answers[n]).match(/\bQ\d+\b|\byes to all\b/i);
    assert.ok(!named, `the answer to Q${n} ("${answers[n]}") also names ${named?.[0]}; ask back which question it settles`);
  }
  if (yesToAll) {
    for (const q of asked.values()) if (!q.approval && !(q.n in answers)) answers[q.n] = q.recommendation;
  }
  const openNumbers = [...asked.keys()].filter((n) => !(n in answers));
  return { answers, open: openNumbers };
}

/** Decisions keyed by title as plain text, so a title shown with code or emphasis finds its record. */
class Decisions extends Map {
  get(title) {
    return super.get(titleKey(title));
  }
  has(title) {
    return super.has(titleKey(title));
  }
  set(title, value) {
    return super.set(titleKey(title), value);
  }
}

/**
 * A title as plain text: no code or emphasis marks, no `Q<n> —` label in front and no supersede
 * marker after, both of which belong to the rendered question rather than the decision.
 */
export function titleKey(title) {
  return decisionTitle(plainLine(title).replace(/^Q\d+\s*[—–:-]\s*/, ''));
}

/** Parses decisions lines; the last line for a question holds, keeping its position. */
export function lastAnswers(decisions) {
  const byQuestion = new Decisions();
  String(decisions)
    .split(/\r?\n/)
    .forEach((line, index) => {
      // A decision is `<question> -> <answer> (<who answered>)`: markup and spacing are forgiven,
      // a missing `(who)` is not, so a stray note with an arrow never counts as a decision.
      const m = plainLine(line).match(/^(.+?) ?-> ?(.+) \(([^()]+)\)$/);
      if (m) byQuestion.set(m[1].trim(), { answer: m[2].trim(), who: m[3].trim(), index });
    });
  return byQuestion;
}

/**
 * The title of every line written as an answer, `<question> -> <answer>`, attributed or not. A line
 * noting the question is still open answers nothing.
 */
export function answeredTitles(decisions) {
  return new Set(
    String(decisions)
      .split(/\r?\n/)
      .map((line) => plainLine(line).match(/^(.+?) ?-> ?(?!(?:still )?(?:open|pending|unanswered)\b)\S/i)?.[1])
      .filter(Boolean)
      .map(titleKey),
  );
}

/** One line without quote, list or checkbox markers, code or emphasis marks, its whitespace collapsed. */
export function plainLine(line) {
  return String(line)
    .replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+\.)\s+)?(?:\[[ xX]\]\s+)?/, '')
    .replace(/\*+|`|(?<!\w)_+|_+(?!\w)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every approval answered yes, attributed or not, however it is marked up or prefixed. */
export function approvalsAnsweredYes(decisions) {
  return String(decisions)
    .split(/\r?\n/)
    .map(plainLine)
    .filter((line) => APPROVED_YES.test(line));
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
