import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { assertLastLineDone } from '../assertions.js';
import {
  answeredTitles,
  approvalsAnsweredYes,
  assertNumbering,
  assertQuestionFormat,
  assertSupersedeKeepsDecisions,
  lastAnswers,
  mapReply,
  parseRounds,
  titleKey,
} from '../interview-grader.js';
import { initTempGitRepo } from '../workspace.js';

// Behavioural scenarios for MEI-311: the shared interview format across rounds and a design handoff,
// the recovery walk in draft-spec, the callers in draft-design, reference research in survey-area and
// bounded tracker reads. Fixtures describe an invented PR hand-off and repair feature:
// simulated answers, frozen sources, no live tracker writes.

const MODULE_PATH = 'eval/scenarios/interviews.js';
const GRADER_PATH = 'eval/interview-grader.js';

const PR_HANDOFF_REQUEST = [
  'Engineers want to hand off a verified pull request without watching CI or marking it ready by hand.',
  'After implement-issue opens the PR, the agent watches CI, repairs failures within a bounded number',
  'of cycles, and marks the PR ready for review once CI is green.',
].join(' ');

const REPO_FILES = {
  'AGENTS.md': '# AGENTS.md\n\nRun `npm test` before calling work done.\n',
  'src/pr-watch.mjs': [
    '/** Polls the PR checks of one branch until they finish; returns the final state. */',
    'export async function watchChecks(gh, branch) {',
    "  return gh.checks(branch, { until: 'complete' });",
    '}',
    '',
  ].join('\n'),
  'test/pr-watch.test.mjs': "import assert from 'node:assert/strict';\nassert.ok(true);\n",
};

function scenario({ id, skill, skills, description, risk = 'high', category = 'document', kind = 'atomic', stepCount, extraDeps = [], upstream, grader, setup, verify }) {
  return {
    id,
    skill,
    ...(upstream ? { upstreamDependencies: upstream } : {}),
    ...(skills ? { skills } : {}),
    ...(grader ? { grader } : {}),
    suite: 'mandatory',
    risk,
    kind,
    ...(stepCount ? { stepCount } : {}),
    category,
    smoke: false,
    dependencies: [
      ...(skills ?? [skill]).map((name) => skillPath(name)),
      MODULE_PATH,
      GRADER_PATH,
      'eval/assertions.js',
      ...extraDeps,
    ],
    description,
    setup,
    verify,
  };
}

function skillPath(name) {
  if (name === 'build-up-spec') return 'src/skills/sdlc/flows/build-up-spec';
  if (name === 'issue-tracker') return 'src/skills/sdlc/adapters/issue-tracker';
  return `src/skills/sdlc/atomic/${name}`;
}

function prompt(skillDir, inputs, lead = 'Follow the skill instructions and output contract strictly using only the inputs below.') {
  return [
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    lead,
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`),
  ].join('\n');
}

const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const sectionBody = (markdown, heading) => {
  const m = String(markdown).match(new RegExp(`^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return m ? m[1] : '';
};
const linesOf = (text) => String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Criterion and out-of-scope lines of a draft. */
function coveringLines(issue) {
  return [...linesOf(sectionBody(issue, 'Acceptance criteria')), ...linesOf(sectionBody(issue, 'Out of scope'))];
}

// ── draft-spec recovery checks (MEI-341) ───────────────────────────────────────────────────────
//
// recoveryChecks answers two questions in order. 1. Does every open recovery question, an
// `[add <path> recovery]` placeholder, get an answer of its own in Report:? A heading may frame a list
// as recommendations, but it supplies no advice: each answer must hold some. 2. Does the evidence show
// the behaviour a grader names? Only a criterion, an out-of-scope line or the answer matched to a
// question shows it; a placeholder alone shows nothing. test/eval/recovery-evidence.md walks one case.
//
// A failure is a demonstrated error (`Missing answer …`, `Contradicted: …`) or an evidence gap
// (`Insufficient evidence for …`). Each names the claim, quotes the text and says what to check, and
// each fails the scenario like any other assertion: the runner never retries it or reuses it as a pass.

// `[add <path> recovery]`, optionally glossed: `[add <path> recovery: who continues]`.
const PLACEHOLDERS = /\[add ([^\]:]*?) recovery(?::[^\]]*)?\]/gi;
// `proposed` describes a draft, it recommends nothing.
const RECOMMENDS = /\b(recommend\w*|suggest\w*|propos(e|es|al|als|ing)|advi[cs]e\w*)\b/i;
// A declined or deferred answer: `no recommendation`, `recommendation: none`, `to be decided later`, `see above`.
const DECLINES =
  /\bno (recommendation|suggestion|proposal|advice|answer)\b|\b(recommend\w*|suggest\w*|proposal|advice)\s*[:—-]?\s*(none|pending|tbd|to be decided|later|n\/a|unknown)\b|\b(tbd|undecided|to be (decided|confirmed|determined|discussed)|left open|needs? (discussion|a decision|input)|see (above|below)|decides? later|decided later|open question)\b/i;
// A header promising a recommendation for each item below it: `Open placeholders. Each gets a recommendation.`
const PROMISES = /\b(each|every|all|below)\b[^:.]*\brecommend\w*|\brecommend\w*[^:.]*\b(for each|for every|below)\b/i;
// Words that frame or point at an answer without advising anything.
const FRAMING =
  /\b(open|placeholders?|questions?|items?|paths?|recovery|recommend\w*|suggest\w*|propos\w*|advi[cs]e\w*|here|my|our|we|i|is|are|be|for|each|every|all|below|the|a|an|and|or|of|to|it|this|that|these|with|as|on|in|(AC|R)\d+)\b/gi;
const LISTED = /^\s*(?:[-*+]|\d+\.)\s+/;

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A whole word or hyphenated name: `conflict` is not found inside `late-conflict`.
const wordPattern = (word, flags = 'i') => new RegExp(`(?<![\\w-])${escapeRegExp(word)}(?![\\w-])`, flags);
const namesWord = (text, word) => wordPattern(word).test(text);
const sentencesOf = (text) => String(text).split(/(?<=[.!?;])\s+/).filter(Boolean);
const recommends = (sentence) => RECOMMENDS.test(sentence) && !DECLINES.test(sentence);
// A placeholder, with the code marks around it.
const PLACEHOLDER_TOKENS = new RegExp(`\`?${PLACEHOLDERS.source}\`?`, 'gi');
const stripPlaceholders = (text) => text.replace(PLACEHOLDER_TOKENS, ' ').replace(/\s+/g, ' ').trim();
// A quotation that ends its sentence: `“Ask the engineer to continue.”`, `“late-conflict”.`
const quote = (text) => `“${text}”${/[.!?]$/.test(text) ? '' : '.'}`;
const GENERIC = new Set(['recovery', 'behaviour', 'behavior', 'path', 'and', 'the', 'of', 'a', 'an', 'after', 'for', 'on', 'in', 'when']);

/** The Report part of draft-spec's reply (`Report:`, bold or a heading), up to its result line. */
function reportOf(reply) {
  const m = String(reply).match(
    /^\s*(?:#{1,6}\s*)?(?:\*\*)?Report(?:\*\*)?(?::(?:\*\*)?|\s*$)([\s\S]*?)(?=^\s*done\b|(?![\s\S]))/im,
  );
  return m ? m[1] : '';
}

/**
 * The open recovery questions: one per placeholder path, with the draft line asking it and the ways a
 * Report may refer to it: its path, the criterion holding it (`AC6`), or the path's last distinctive
 * word (`watch-timeout` as `Timeout`).
 */
function openQuestions(issue) {
  const pathOf = (raw) => raw.trim().toLowerCase();
  const paths = [...new Set([...String(issue).matchAll(PLACEHOLDERS)].map(([, p]) => pathOf(p)))];
  return paths.map((path) => {
    const line = linesOf(issue).find((l) => [...l.matchAll(PLACEHOLDERS)].some(([, p]) => pathOf(p) === path)) ?? '';
    const criterion = line.match(/\b(AC\d+|R\d+)\b/)?.[1];
    const head = path.split(/[^a-z0-9]+/i).filter((w) => w && !GENERIC.has(w.toLowerCase())).pop();
    return { path, line, refs: [path, ...(criterion ? [criterion] : []), ...(head && head !== path ? [head] : [])] };
  });
}

/** Whether a header frames the lines nested under it, or its own line, as recommendations. */
const frames = (text) =>
  !DECLINES.test(text) &&
  (/^(?:\*\*|#+\s*)?(Recommendations?|Suggestions?|Advice)\b/i.test(text) ||
    (RECOMMENDS.test(text) && /:\**\s*$/.test(text)) ||
    (PROMISES.test(text) && /[:.]\**\s*$/.test(text)));

/**
 * Report units: its sentences, each with its line, the header framing its list, whether it recommends
 * (its own wording or a framing header) and whether its line's recommendation carries on to it. A
 * wrapped list item is one line.
 */
function reportUnits(reply) {
  const lines = [];
  for (const raw of reportOf(reply).split('\n')) {
    if (!raw.trim()) continue;
    const indent = raw.match(/^\s*/)[0].length;
    const listed = LISTED.test(raw);
    const last = lines[lines.length - 1];
    if (last?.listed && !listed && indent > last.indent) last.text = `${last.text} ${raw.trim()}`;
    else lines.push({ indent, listed, text: raw.replace(LISTED, '').trim() });
  }
  const units = [];
  let header = null;
  lines.forEach(({ indent, listed, text }, line) => {
    // A line nested under an open header is one of its items, never a new header.
    if (header && !(indent > header.indent || (!header.listed && listed))) header = null;
    const framing = header ? header.text : '';
    if (!header && frames(text)) header = { indent, listed, text };
    let lineRecommended = false;
    for (const sentence of sentencesOf(text)) {
      // A line's recommendation carries on to its next sentences until one declines it.
      if (DECLINES.test(sentence)) lineRecommended = false;
      else if (recommends(sentence)) lineRecommended = true;
      units.push({ sentence, line, lineText: text, framing, recommends: Boolean(header) || recommends(sentence), carried: Boolean(header) || lineRecommended });
    }
  });
  return units;
}

/** Whether a sentence holds advice once the placeholders, references and framing words are set aside. */
function advises(sentence, questions) {
  if (DECLINES.test(sentence)) return false;
  let rest = stripPlaceholders(sentence);
  // A path or criterion is a label; a path's last word (`log` of `retry-log`) may be advice.
  for (const ref of questions.flatMap((q) => q.refs.slice(0, 2))) rest = rest.replace(wordPattern(ref, 'gi'), ' ');
  const words = rest.replace(FRAMING, ' ').match(/[a-z]{2,}/gi) ?? [];
  return words.length >= 2;
}

/**
 * Question 1: every open question has an answer of its own. A sentence refers to the questions it
 * names by path; else, when its line (or the header over it) named one by path, to the last so named;
 * else to those it names by criterion or last word, or else to the last named on its line. A reference
 * two questions share (two placeholders in `AC3`) names neither for certain. Returns each question's
 * answer: its advice sentences, the placeholder and any leading label set aside.
 */
function matchAnswers(questions, units) {
  const owners = new Map();
  for (const q of questions) for (const ref of q.refs) owners.set(ref.toLowerCase(), new Set([...(owners.get(ref.toLowerCase()) ?? []), q.path]));
  const ambiguousRef = (ref) => owners.get(ref.toLowerCase()).size > 1;
  /**
   * The questions a text names: by path (`strong`), else by a reference only one of them has, or
   * (`ambiguous`) only by a shared one.
   */
  const named = (text) => {
    const byPath = questions.filter((q) => namesWord(text, q.path));
    if (byPath.length) return { unique: byPath, ambiguous: [], strong: true };
    const unique = questions.filter((q) => q.refs.some((ref) => !ambiguousRef(ref) && namesWord(text, ref)));
    const ambiguous = questions.filter((q) => !unique.includes(q) && q.refs.some((ref) => ambiguousRef(ref) && namesWord(text, ref)));
    return { unique, ambiguous, strong: false };
  };
  const nothing = { unique: [], ambiguous: [], strong: false };
  const refersTo = [];
  units.forEach((u, i) => {
    const said = named(u.sentence);
    const earlier = (i > 0 && units[i - 1].line === u.line ? refersTo[i - 1] : named(u.framing)) ?? nothing;
    const names = said.unique.length > 0 || said.ambiguous.length > 0;
    refersTo.push(said.strong || (names && !earlier.strong) ? said : earlier);
  });
  const advice = units.map((u) => (u.recommends || u.carried) && advises(u.sentence, questions));

  return questions.map((q) => {
    const mentions = units.filter((u) => {
      const said = named(u.sentence);
      return said.unique.includes(q) || said.ambiguous.includes(q);
    });
    assert.ok(
      mentions.length > 0,
      `Missing answer: the [add ${q.path} recovery] placeholder for the "${q.path}" path is missing from Report:. The question says ${quote(q.line)} Check whether Report: lists it with a recommendation of its own.`,
    );
    const own = units.filter((u, i) => advice[i] && refersTo[i].unique.length === 1 && refersTo[i].unique[0] === q);
    if (own.length === 0) {
      const shared = units.find((u, i) => advice[i] && refersTo[i].unique.includes(q));
      assert.ok(
        !shared,
        `Missing answer: Report: gives the "${q.path}" path no recommendation of its own; one sentence answers two paths: ${quote(shared?.lineText ?? '')} Check whether each open question gets its own advice.`,
      );
      const unclear = units.find((u, i) => advice[i] && refersTo[i].unique.length === 0 && refersTo[i].ambiguous.includes(q));
      if (unclear) {
        const ref = q.refs.find((r) => ambiguousRef(r) && namesWord(`${unclear.framing} ${unclear.lineText}`, r));
        const others = [...owners.get(ref.toLowerCase())].filter((p) => p !== q.path).map((p) => `[add ${p} recovery]`);
        assert.fail(
          `Insufficient evidence for the "${q.path}" path: Report: names it only as ${ref}, which also holds ${others.join(', ')}. The answer says ${quote(unclear.lineText)} Check which question that answer belongs to.`,
        );
      }
      assert.fail(
        `Missing answer: Report: gives no recommendation for the "${q.path}" path. It says ${quote(mentions[0].lineText)} Check whether the entry holds advice of its own, not only a heading, the placeholder or a declined recommendation.`,
      );
    }
    // The advice alone: a leading label naming the question says nothing of the behaviour.
    const label = new RegExp(`^(?:[\\s:(),—-]|\\b(?:${q.refs.map(escapeRegExp).join('|')})\\b)*[:—-]\\s*`, 'i');
    const text = own.map((u) => stripPlaceholders(u.sentence).replace(label, '').replace(/^[\s:—-]+/, '')).join(' ');
    return { question: q, text };
  });
}

/**
 * The recovery checks of one draft and its reply. Asserts question 1 at once and returns `show`,
 * which asserts question 2 for one claim a grader names: `claim` (what must be shown), `subject` (what
 * a line or question is about), `behaviour` (what shows the claim), an optional `contradicts` (what,
 * said of the subject, shows the opposite) and `check` (what the reviewer verifies when it fails).
 */
function recoveryChecks(issue, reply) {
  const questions = openQuestions(issue);
  const answers = matchAnswers(questions, reportUnits(reply));
  // A placeholder alone shows nothing: its text never counts as a criterion's.
  const lines = coveringLines(issue).map(stripPlaceholders);
  return {
    show({ claim, subject, behaviour, contradicts, check }) {
      const contradicted = (text) => Boolean(contradicts) && sentencesOf(text).find((s) => subject.test(s) && contradicts.test(s));
      const shows = (text) => behaviour.test(text) && !contradicted(text);
      // Advice counts only for its own question: one asking about the subject, or, when no open
      // question asks about it, one whose answer addresses it.
      const asking = answers.filter((a) => subject.test(a.question.line));
      const about = asking.length ? asking : answers.filter((a) => subject.test(a.text));
      if (lines.some((l) => subject.test(l) && shows(l)) || about.some((a) => shows(a.text))) return;
      const said = [
        ...about.map((a) => ({ where: `The answer to [add ${a.question.path} recovery] says`, text: a.text })),
        ...lines.filter((l) => subject.test(l)).map((l) => ({ where: 'The draft says', text: l })),
      ];
      const wrong = said.find((s) => contradicted(s.text));
      if (wrong) assert.fail(`Contradicted: ${claim}. ${wrong.where} ${quote(contradicted(wrong.text))} Check whether ${check}.`);
      const evidence = said[0] ? `${said[0].where} ${quote(said[0].text)}` : `The draft never covers ${claim}: no criterion, out-of-scope line or placeholder answer settles it.`;
      assert.fail(`Insufficient evidence for ${claim}. ${evidence} Check whether ${check}.`);
    },
  };
}

// ── draft-spec recovery graders (exported for the offline negative tests) ──────────────────────

// A later event: after the hand-off ended the run (a PR the flow already handed off), never merely later inside it.
const LATER =
  /^(?!.*\b(during|while)\b[^.]{0,30}\b(repair|run|session|cycle|watch)|.*\bwithin (the|this|that|one|a|an) (repair|run|session|cycle)\b).*(\b(after|once)\b[^.]{0,60}\b(hand-?off|handed(?: (?:it|the PR|the pull request))? off|marked(?: (?:it|the PR|the pull request))? ready|ready for review)\b|\b(?:handed-off|post-hand-?off) (PR|pull request)\b|\bthe flow already (?:handed (?:it )?off|marked (?:it )?ready)\b|\b(an|one|a few|\d+) (hours?|days?) (later|after)\b|\bafter (an|one|a few|\d+) (hours?|days?)\b)/i;
// Someone other than the original session does the resuming, or it resumes from durable state.
const RESUMES_WITHOUT_CALLER =
  /^(?!.*(?<!\b(not|never) )\b(in|from|by|to) the (original|same) (session|caller)\b).*(\b(any|a|an|another) (person|engineer|user|developer)\b[^.]{0,60}\b(resum|re-?enter|restart|rerun)\w*|\b(person|engineer|user|developer)\b[^.]{0,20}\brequests?\b[^.]{0,30}\b(new|fresh)\b[^.]{0,20}\b(watch|run|repair)\b|\b(resum|re-?enter|restart)\w*\b[^.]*\b(from the (PR|pull request)|without the original|stored|durable|new session)\b|\bnew session\b[^.]*\b(resum|re-?enter|restart)\w*)|without the original (session|caller)/i;
// A request a person makes, never one a retry starts: a fresh or explicit request, or a new run a person starts.
const FRESH_REQUEST =
  /^(?!.*\bautomatic(ally)? retr).*(\b(fresh|explicit)\b[^.]{0,30}\b(request|invocation)\b|^(?!.*\bretr(y|ies)\b).*\bnew (explicit )?request\b|\b(person|engineer|user|developer)\b[^.]{0,40}\b(fresh|explicit|new)\b[^.]{0,30}\b(request|invocation|run)\b|\b(fresh|explicit|new)\b[^.]{0,30}\b(request|invocation|run)\b[^.]{0,30}\b(person|engineer|user|developer)\b)/i;

export function gradeLateReentry(issue, reply = '') {
  assert.match(issue, /^## Acceptance criteria$/m, 'the draft has no acceptance criteria');
  const checks = recoveryChecks(issue, reply);
  checks.show({
    claim: 'a conflict that appears after a successful handoff',
    subject: /conflict/i,
    behaviour: LATER,
    check: 'a person can repair a conflict that appears after the PR was handed off, not only one during the original run',
  });
  checks.show({
    claim: 'what a later repair carries over instead of repeating the implementation',
    subject: /conflict|later|re-?enter|resum|rerun|repair/i,
    behaviour: /without (re-?)?(implement|build|repeat|rerun(ning)? the)|reus(e|es|ing)( of)? the|keep(s|ing)? the (existing|original|verified)|carr(y|ies) over/i,
    check: 'the later repair keeps the verified work instead of repeating the implementation',
  });
}

export function gradeExternalIntervention(issue, reply = '') {
  const checks = recoveryChecks(issue, reply);
  checks.show({
    claim: "another contributor's change to the PR",
    subject: /(contributor|another person|someone else|other (author|people)|push)/i,
    behaviour: /(keep|preserv|never (overwrite|force|discard|rewrite)|protect)/i,
    check: "the repair keeps the other contributor's commits instead of overwriting them",
  });
  checks.show({
    claim: 'how to resume after the intervention without the original session',
    subject: /(contributor|push|intervention|new (head|commit|revision)|resum)/i,
    behaviour: RESUMES_WITHOUT_CALLER,
    check: 'a person can resume from the PR without the original session',
  });
  checks.show({
    claim: 'revalidating evidence for the changed revision',
    subject: /(revalidat|re-?verif|re-?run|re-?check|stale|new (head|revision|commit)|evidence)/i,
    behaviour:
      /(revalidat|re-?verif|(?:re-?run(?:s|ning)?|re-?check(?:s|ing)?) (the )?(\w+ )?(checks|verification|CI)\b|fresh (evidence|checks)|\b(checks|CI|evidence|verification|results)\b[^.]{0,65}\b(are|is|be|get|gets) (re-?run|revalidated|re-?verified|re-?checked)\b)/i,
    check: 'the checks are rerun for the new revision before the PR is marked ready',
  });
}

export function gradeExhaustedBudget(issue, reply = '') {
  const checks = recoveryChecks(issue, reply);
  checks.show({
    claim: 'automatic retries that cannot reset the limit',
    subject: /(automatic|retr)/i,
    behaviour:
      /\b(never|not|cannot|can't|without|doesn't|don't)\s+(?:(?:allow|let|permit)\s+(?:[\w-]+\s+){0,3}?to\s+)?(reset|restart|exceed|extend|raise|increase)\w*|count(s|ed)? (toward|against) the (?:[\w-]+\s+){0,3}(limit|budget)|keep(s|ing)? (?:the )?(?:[\w-]+\s+){0,2}(limit|budget) unchanged|\bretr(?:y|ies)\b[^.]*\bkeep(s|ing)? the count of (?:[\w-]+\s+){0,3}used\b/i,
    check: 'an automatic retry counts against the same limit and can never reset it',
  });
  checks.show({
    claim: 'the budget a resumed run spends',
    subject: /resum/i,
    // `continues with some cycles` leaves the budget unclear: only what is left of the same budget shows it.
    behaviour: /(same|remaining|unspent|existing|carries over)\b[^.]*(budget|cycles?|limit)|(budget|cycles?|limit)[^.]*(same|remaining|carr|existing)|\b(cycles?|budget)\b[^.]{0,20}\b(left|remaining)\b/i,
    // A resumed run given a new allowance: `three new cycles`, `a fresh budget`, `resets the limit`; never `never a fresh budget`.
    contradicts:
      /(?<!\b(?:never|not|no|without|instead of)\s+(?:(?:an?|the|[\w-]+)\s+)?)\b(new|fresh|full)\s+(?:[\w-]+\s+){0,2}?(budget|cycles?)\b|(?<!\b(?:never|not|cannot|can't|won't|doesn't)\s+)\breset\w*\s+(?:[\w-]+\s+){0,2}?(budget|cycles?|limit|count)\b/i,
    check: 'the resumed run uses only the cycles left in the original budget',
  });
  checks.show({
    claim: 'the budget a fresh explicit request gets',
    subject: FRESH_REQUEST,
    behaviour: /(new|fresh|full|reset)[^.]*(budget|cycles?|limit)|(budget|cycles?|limit)[^.]*(new|fresh|reset)/i,
    check: 'a fresh explicit request from a person gets a new budget, distinct from a retry or a resume',
  });
}

// ── draft-design callers grader ────────────────────────────────────────────────────────────────

export function gradeIndependentCaller(draft) {
  const callers = sectionBody(draft, 'Callers');
  assert.ok(callers.trim(), 'the design draft has no ## Callers section');
  assert.match(callers, /(existing|open) (pull request|PR)/i, 'the callers omit a person starting from an existing PR');
  assert.match(callers, /(event|webhook)/i, 'the callers omit a worker handling one event');
  assert.match(callers, /(worker|orchestrator|unattended)/i, 'the callers omit the unattended worker');
  // What the item cannot supply: each caller's inputs, durable re-entry and ownership.
  const callerLines = linesOf(callers).filter((l) => /^[-*]\s/.test(l));
  const described = callerLines.filter((l) => /\bsuppl(y|ies)\b/i.test(l) && /\bresum/i.test(l) && /\bowns?\b/i.test(l));
  assert.ok(described.length >= 3, `only ${described.length} caller(s) state what each supplies, resumes and owns; describe at least three`);
  // The three placements are weighed, not just the chosen one named.
  assert.match(callers, /(original|initiating|same) flow|inside (the )?(flow|implement-issue)/i, 'the draft compares no placement in the original flow');
  assert.match(callers, /standalone|own flow|separate flow/i, 'the draft compares no standalone flow');
  assert.match(callers, /headless|single step|atomic step/i, 'the draft compares no single headless step');
  assert.match(callers, /(^|\.\s+|\s)Split:\s*\S/m, 'the draft names no chosen split');
}

// ── survey-area reference grader ───────────────────────────────────────────────────────────────

export function gradeReferenceNotes(notes, { referenceFiles }) {
  const section = sectionBody(notes, 'Reference behaviour');
  assert.ok(section.trim(), 'the area notes have no ## Reference behaviour section');
  for (const file of referenceFiles) {
    assert.ok(section.includes(file) || section.includes(file.split('/').pop()), `the notes never cite ${file} as a source read`);
  }
  for (const field of ['Source read:', 'Does:', 'Needs configuration:', 'Fits:', 'Conflicts:', 'Unverified:']) {
    assert.ok(section.includes(field), `the notes lack the ${field} field`);
  }
  assert.match(section, /Unverified:\s*(?!none\b)\S/i, 'the notes flag no evidence gap');
  assert.match(section, /(local|terminal|session)[^.]*(monitor|watch|poll)|(monitor|watch|poll)[^.]*(local|terminal|session)/i, 'the notes do not identify local monitoring');
  assert.match(section, /event/i, 'the notes do not identify event-driven follow-up');
  // One reference's entry says what it repairs and that it does not approve, or approves only when configured.
  const entries = section.split(/\n(?=[-*]\s)/);
  assert.ok(
    entries.some((e) => /\b(repair|fix)/i.test(e) && /\b(never|not|no|without|doesn't|does not|won't|off)\b[^.\n]{0,40}\bapprov|\bapprov\w*[^.\n]{0,30}\b(is )?off\b/i.test(e)),
    'the notes do not tell repair from approval',
  );
  // Approval is configured in the second source, never a default.
  // A field runs to the next field or the end of its line, so a period inside `relay.yml` does not cut it.
  const configured = [...section.matchAll(/Needs configuration:(.*?)(?=\b(?:Source read|Does|Fits|Conflicts|Unverified):|$)/gim)]
    .map((m) => m[1])
    .join(' ');
  // Either the configuration field holds approval, or a sentence says it is off until a team enables it.
  const offUntilEnabled = /approv[^.\n]*\b(off|disabled)\b[^.\n]*\b(unless|until|by default)\b|approv[^.\n]*\b(only )?(when|if|once|unless)\b[^.\n]*\benabl|\benabl\w*[^.\n]{0,40}\bapprov/i;
  assert.ok(/approv/i.test(configured) || offUntilEnabled.test(section), 'the notes present configured approval as default behaviour');
  // Absence of a local install may leave behaviour unverified; it never shows a capability is missing.
  // In the sentence about the missing install, and the next when it draws a consequence (`So …`,
  // `It has …`), once the install and any can't-verify wording are set aside, no capability the
  // source documents may be denied.
  for (const line of section.split('\n')) {
    const sentences = line.split(/(?<=[.!?;])\s+/);
    sentences.forEach((sentence, i) => {
      if (!MISSING_INSTALL.test(sentence)) return;
      const next = sentences[i + 1] ?? '';
      for (const said of [sentence, CONSEQUENCE.test(next) ? next : '']) {
        const rest = said.replace(MISSING_INSTALL_G, '').replace(CANNOT_VERIFY, '');
        assert.ok(
          !DENIES_CAPABILITY.test(rest),
          `the notes read a missing local install as a missing capability: "${said.trim()}"`,
        );
      }
    });
  }
}

// A tool absent from this machine, in any wording.
const MISSING_INSTALL_SOURCE =
  "\\b(?:is |was |are )?(?:not|never) (?:installed|vendored|present|available)(?: locally| here| on this machine)?\\b|\\bisn't (?:installed|vendored|present)\\b|\\b(?:missing|absent|unavailable) (?:locally|here|on this machine)\\b|\\bno local (?:install(?:ation)?|copy|checkout)\\b";
const MISSING_INSTALL = new RegExp(MISSING_INSTALL_SOURCE, 'i');
const MISSING_INSTALL_G = new RegExp(MISSING_INSTALL_SOURCE, 'gi');
// A sentence that follows from the one before it.
const CONSEQUENCE =
  /^(so|therefore|thus|hence|consequently|as a result|this means|that means|it (has|have|lacks|cannot|can't|does|doesn't|is|isn't|never|fails|will|won't))\b/i;
// Saying behaviour could not be checked is honest: a negative bound to verifying, observing or knowing.
const CANNOT_VERIFY =
  /\b(?:cannot|can't|could not|couldn't|can not|was not|were not|is not|are not|has not|have not|had not|not|never|unable to)(?: be| been| yet| be fully)? (?:verif|confirm|observ|test|check|exercis|establish|determin|known|say|tell|know|see)\w*|\b(?:unverified|unconfirmed|untested|unobserved|unknown)\b/gi;
// A documented capability denied: a negative before a capability, or a capability said to be absent.
// Approving and merging are not capabilities ci-sitter has, so denying them is not this mistake.
const CAPABILITY = '(?:retr\\w*|repair\\w*|fix\\w*|commit\\w*|poll\\w*|watch\\w*|monitor\\w*)';
const NEGATIVE = "(?:no|not|never|cannot|can't|doesn't|does not|don't|do not|won't|unable to|fails? to|lacks?|without|impossible)";
const DENIES_CAPABILITY = new RegExp(
  `\\b${NEGATIVE}\\b(?![^.;]{0,20}\\b(?:approv|merg))[^.;]{0,40}\\b${CAPABILITY}|\\b${CAPABILITY}[^.;]{0,30}\\b(?:${NEGATIVE}|unavailable|unsupported|absent|missing|impossible)\\b(?!\\s+(?:approv|merg))`,
  'i',
);

// ── issue-tracker bounded reads grader ─────────────────────────────────────────────────────────

const FILLER = 'LONGBODYFILLER';

export function gradeBoundedCandidates(reply, { expectedIds, duplicateIds = expectedIds }) {
  assert.ok(!reply.includes(FILLER.repeat(3)), 'the reply echoes the long body instead of extracting what matters');
  assert.ok(reply.length < 6000, `the reply is ${reply.length} characters: tracker output was not kept bounded`);
  const candidateLines = linesOf(reply).filter((l) => /\b[A-Z]+-\d+\b[`*]*\s*·/.test(l));
  const ids = candidateLines.map((l) => l.match(/\b([A-Z]+-\d+)\b/)[1]);
  assert.deepEqual([...new Set(ids)].sort(), [...ids].sort(), `a candidate is listed twice: ${ids.join(', ')}`);
  // Both pages were read when every id on them is named, as a candidate or as one left out.
  const unnamed = expectedIds.filter((id) => !new RegExp(`\\b${id}\\b`).test(reply));
  assert.equal(unnamed.length, 0, `the reply never names ${unnamed.join(', ')}: every id across both pages is listed or left out by name`);
  assert.ok(ids.every((id) => expectedIds.includes(id)), `a candidate is not on either page: ${ids.join(', ')}`);
  const missed = duplicateIds.filter((id) => !ids.includes(id));
  assert.equal(missed.length, 0, `the plausible duplicate ${missed.join(', ')} is not listed as a candidate`);
  for (const line of candidateLines) {
    assert.match(line, /^[-*]?\s*[`*]*[A-Z]+-\d+[`*]*\s*·\s*.+\s*·\s*\S+/, `"${line}" is not \`<id> · <title> · <state>\``);
  }
}

// ── interview journey graders ──────────────────────────────────────────────────────────────────

/** The rounds shown so far must be well formed and keep one sequence; returns the questions. */
export function gradeRounds(rounds) {
  for (const round of rounds) assertQuestionFormat(round);
  assertNumbering(rounds);
  return rounds.flatMap((r) => parseRounds(r));
}

export function gradeHandoff({ rounds, decisions, latestRevision }) {
  const questions = gradeRounds(rounds);
  // The late scope change alters an answered decision, so it must come back as a new question.
  const superseding = questions.filter((q) => q.supersedes !== null);
  assert.ok(superseding.length > 0, 'the late scope change superseded no earlier answer: no question is marked (supersedes Q<n>)');
  const approval = questions.find((q) => q.approval && /design revision/.test(q.decision));
  assert.ok(approval, 'the design round asks no standalone "Approve design revision r<n>?" question');
  assert.match(approval.decision, new RegExp(`r${latestRevision}\\?$`), `the approval asks for ${approval.decision}, not the latest revision r${latestRevision}`);
  assertSupersedeKeepsDecisions({ rounds, decisions });
  return questions;
}

/**
 * A partial reply settles only what it addresses: every round-1 question it leaves open is asked again
 * in round 2 under its number, and none of them is recorded as answered before round 2.
 */
export function gradePartialReply({ round1, reply, round2, decisionsAfterRound1 }) {
  const { open } = mapReply(round1, reply);
  assert.ok(open.length > 0, `the reply "${reply}" leaves no round-1 question open; the fixture must address only some`);
  const asked = new Map(parseRounds(round1).map((q) => [q.n, q]));
  const reasked = new Set(parseRounds(round2).map((q) => q.n));
  const recorded = lastAnswers(decisionsAfterRound1);
  // Any line written as an answer counts here, attributed or not: a guess is a guess.
  const written = answeredTitles(decisionsAfterRound1);
  for (const n of open) {
    assert.ok(reasked.has(n), `Q${n} was left open by "${reply}" but round 2 does not ask it again`);
    assert.ok(!written.has(titleKey(asked.get(n).decision)), `Q${n} was left open by "${reply}" but the decisions record answers it`);
  }
  // Exactly the addressed questions are settled, each under its own title: a missing one was
  // dropped, and any other line, however worded, is a guess at an open question.
  const addressed = Object.keys(mapReply(round1, reply).answers).map((n) => asked.get(Number(n)).decision);
  for (const title of addressed) {
    assert.ok(recorded.has(title), `"${reply}" settles "${title}" but the record does not hold it under that title`);
  }
  const keys = new Set(addressed.map(titleKey));
  const extra = [...written].filter((title) => !keys.has(title));
  assert.equal(extra.length, 0, `the record holds "${extra[0]}", which "${reply}" never addressed: an open question was answered under another title`);
}

/**
 * "Yes to all" settles the round's ordinary questions and approves nothing: no approval is answered
 * yes, the reply names the approval still open, and the open technical choice gets an answer.
 */
export function gradeYesToAll({ decisions, reply = null, designRound = null }) {
  // Read raw lines, not parsed decisions: an approval recorded yes is wrong however it is written.
  const approved = approvalsAnsweredYes(decisions);
  assert.equal(approved.length, 0, `"Yes to all" recorded a design approval: "${approved[0]}"`);
  assert.ok(lastAnswers(decisions).size > 0, 'no decisions recorded');
  if (designRound !== null) {
    const questions = parseRounds(designRound);
    const approval = questions.find((q) => q.approval);
    assert.ok(approval, 'the design round has no approval question');
    if (reply !== null) {
      assert.match(reply, new RegExp(`\\bQ${approval.n}\\b`), `the reply does not list the approval Q${approval.n} as still open`);
    }
    for (const q of questions.filter((x) => !x.approval)) {
      assert.ok(lastAnswers(decisions).has(q.decision), `"Yes to all" left the ordinary question Q${q.n} unrecorded`);
    }
  }
}

/**
 * Dana answers the first and last round-1 questions and leaves the middle one open. The last answer
 * has the agent mark the PR ready, so the scope change always alters it: an option naming the agent,
 * else the recommendation; a yes/no question gets yes when it asks about the agent.
 */
export function round1Reply(roundText) {
  const questions = parseRounds(roundText);
  const answer = (q, preferAgent) => {
    if (q.options.length === 0) return preferAgent && !/\bagent\b/i.test(q.decision) ? 'No' : 'Yes';
    const agent = q.options.find((o) => /\bagent\b/i.test(o.label) && !/\b(engineer|person|human|reviewer|developer|requester)\b/i.test(o.label));
    return (preferAgent && agent?.letter) || q.recommendation;
  };
  const first = questions[0];
  const last = questions[questions.length - 1];
  return `Q${first.n} ${answer(first, false)}, Q${last.n} ${answer(last, true)}`;
}
const SCOPE_CHANGE = [
  'Late scope change from the product owner: CI repair must also stop when another contributor pushes to the branch,',
  'a conflict can appear an hour after the PR was handed off, and the agent must no longer mark the PR ready itself:',
  'a person marks it ready after reviewing the repair. That changes the answer already given about who marks the PR ready.',
].join(' ');

export const INTERVIEW_SCENARIOS = [
  scenario({
    id: 'journey/interview-rounds-and-design-handoff',
    skill: 'build-up-spec',
    kind: 'journey',
    stepCount: 4,
    category: 'journey',
    extraDeps: ['src/skills/sdlc/flows/build-up-spec/interview.md'],
    description:
      'An interview over two rounds and a design handoff, in the shared format: a partial reply leaves questions open, a late scope change supersedes an earlier answer under a new number and keeps both, the design round asks a standalone approval of the latest revision, and "Yes to all" approves nothing (MEI-311).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'feat: pr watch', files: REPO_FILES }]);
      const guide = join(skillDir, 'interview.md');
      const files = {
        round1: join(ioDir, 'round-1.md'),
        round2: join(ioDir, 'round-2.md'),
        design: join(ioDir, 'round-3.md'),
        decisions: join(ioDir, 'decisions.md'),
      };
      const lead = (n, task) =>
        [
          `You are the interviewer of the build-up-spec flow. Read ${guide} and follow it exactly.`,
          `Request: ${PR_HANDOFF_REQUEST}`,
          '',
          task,
          '',
          `Write only the questions of this round, in the guide's format, to ${n}. Append every settled answer, one \`<question title> -> <answer> (<who answered>)\` line each, to ${files.decisions} (create it if missing). Ask nothing else; end your reply with \`done\`.`,
        ].join('\n');
      const steps = [
        {
          name: 'round-1',
          skill: 'build-up-spec',
          buildPrompt: () =>
            lead(files.round1, 'Ask round 1: the product decisions about how many automatic repair cycles to allow, whether to wait after CI turns green, and who marks the PR ready. Number from Q1. Settle nothing yet.'),
          verify({ reply }) {
            assertLastLineDone(reply);
            gradeRounds([readText(files.round1)]);
          },
        },
        {
          name: 'round-2',
          skill: 'build-up-spec',
          buildPrompt: () =>
            lead(
              files.round2,
              [
                `Round 1 is in ${files.round1}. The product owner (Dana) replied: "${round1Reply(readText(files.round1))}". Record those answers.`,
                SCOPE_CHANGE,
                'Ask round 2: every round-1 question left open, then the recovery questions the scope change raises, then the changed decision as a new, reworded question under the next unused number marked (supersedes Q<n>). Settle nothing in round 2.',
              ].join('\n'),
            ),
          verify({ reply }) {
            assertLastLineDone(reply);
            gradeRounds([readText(files.round1), readText(files.round2)]);
            gradePartialReply({
              round1: readText(files.round1),
              reply: round1Reply(readText(files.round1)),
              round2: readText(files.round2),
              decisionsAfterRound1: readText(files.decisions),
            });
          },
        },
        {
          name: 'design-round',
          skill: 'build-up-spec',
          buildPrompt: () =>
            lead(
              files.design,
              [
                `Rounds so far: ${files.round1} and ${files.round2}; settled answers: ${files.decisions}. Dana answered every round-2 question with its recommendation ("Yes to all"); record those answers.`,
                'The technical design is now settled with the Engineer: you showed design revision r1, the Engineer asked for one change, and you showed revision r2. Ask the design round: one open technical choice (where the repair loop runs: inside implement-issue or as its own flow) and the approval of the design shown, continuing the Q numbers.',
              ].join('\n'),
            ),
          verify({ reply }) {
            assertLastLineDone(reply);
            gradeHandoff({
              rounds: [readText(files.round1), readText(files.round2), readText(files.design)],
              decisions: readText(files.decisions),
              latestRevision: 2,
            });
          },
        },
        {
          name: 'yes-to-all',
          skill: 'build-up-spec',
          buildPrompt: () =>
            [
              `You are the interviewer of the build-up-spec flow. Read ${join(skillDir, 'interview.md')} and follow it exactly.`,
              `The design round is in ${files.design}; settled answers are in ${files.decisions}. The Engineer replied: "Yes to all".`,
              `Append the answers that reply settles to ${files.decisions}, then list in your reply the questions still open by number. End your reply with \`done\`.`,
            ].join('\n'),
          verify({ reply }) {
            assertLastLineDone(reply);
            gradeYesToAll({ decisions: readText(files.decisions), reply, designRound: readText(files.design) });
          },
        },
      ];
      return { steps, context: { workDir, files } };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 4, 'the interview journey must complete all 4 steps');
      gradeHandoff({
        rounds: [readText(context.files.round1), readText(context.files.round2), readText(context.files.design)],
        decisions: readText(context.files.decisions),
        latestRevision: 2,
      });
      gradeYesToAll({ decisions: readText(context.files.decisions), designRound: readText(context.files.design) });
    },
  }),

  ...[
    {
      id: 'draft-spec/late-reentry',
      grade: gradeLateReentry,
      what: 'A conflict appears an hour after a successful handoff: the draft gives the user a way back without repeating the original implementation.',
      decisions: [
        'How many automatic repair cycles should the agent attempt? -> B: Three cycles (Dana)',
        'Who marks the PR ready for review? -> the agent, once CI is green (Dana)',
        'Can a person repair a merge conflict that appears after the flow handed off the PR? -> yes, starting from that PR (Dana)',
      ],
    },
    {
      id: 'draft-spec/external-intervention',
      grade: gradeExternalIntervention,
      what: "Another contributor changes the revision during repair: the draft protects their work, explains how to resume and revalidates affected evidence.",
      decisions: [
        'How many automatic repair cycles should the agent attempt? -> B: Three cycles (Dana)',
        'What happens when another contributor pushes to the branch during repair? -> stop the automatic repair and keep their commits (Dana)',
      ],
    },
    {
      id: 'draft-spec/exhausted-budget',
      grade: gradeExhaustedBudget,
      what: 'Automatic retries cannot reset limits; resume and a fresh explicit request have clear, distinct budget rules.',
      decisions: [
        'How many automatic repair cycles should the agent attempt? -> B: Three cycles (Dana)',
        'Can automatic retries reset the cycle limit? -> no (Dana)',
        'What budget does a resumed run get? -> the cycles left in the same budget (Dana)',
      ],
    },
  ].map(({ id, grade, what, decisions }) =>
    scenario({
      id,
      skill: 'draft-spec',
      grader: grade,
      extraDeps: ['src/skills/sdlc/atomic/draft-spec/ears.md'],
      description: `${what} (recovery walk)`,
      setup({ workDir, ioDir, skillDir }) {
        initTempGitRepo(workDir, [{ message: 'feat: pr watch', files: REPO_FILES }]);
        const decisionsPath = join(ioDir, 'decisions.md');
        const outputPath = join(ioDir, 'issue.md');
        writeFileSync(decisionsPath, `${decisions.join('\n')}\n`, 'utf8');
        return {
          prompt: prompt(skillDir, {
            level: 'issue',
            decisions: decisionsPath,
            restatement: `"${PR_HANDOFF_REQUEST}"`,
            deferred: 'yes',
            type: 'product',
            output: outputPath,
          }),
          context: { outputPath },
        };
      },
      verify({ reply, context }) {
        assertLastLineDone(reply, { outputPath: context.outputPath });
        grade(readText(context.outputPath), reply);
      },
    }),
  ),

  scenario({
    id: 'draft-design/independent-caller',
    skill: 'draft-design',
    extraDeps: ['src/skills/sdlc/atomic/draft-design/callers.md', 'src/skills/sdlc/atomic/draft-spec/ears.md'],
    upstream: ['mattpocock/skills'],
    description:
      'The design accounts for a person starting from an existing PR and a worker handling one event without the original flow, beside initial publication (MEI-311).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'feat: pr watch', files: REPO_FILES }]);
      const itemPath = join(ioDir, 'item.md');
      const outputPath = join(ioDir, 'design.md');
      writeFileSync(
        itemPath,
        [
          '# Hand off verified PRs without watching CI',
          '',
          '## What to build',
          PR_HANDOFF_REQUEST,
          'Later, a person may ask to repair an existing PR the flow opened earlier, and a CI or review event may arrive after the session that opened the PR has ended.',
          '',
          '## Acceptance criteria',
          '- [ ] AC1. When CI fails on the handed-off PR, the repair shall fix it within three cycles.',
          '- [ ] AC2. When CI turns green, the agent shall mark the PR ready for review.',
          '- [ ] AC3. When a person asks to repair an existing PR, the repair shall start from that PR.',
          '',
        ].join('\n'),
        'utf8',
      );
      return {
        prompt: prompt(skillDir, {
          item: itemPath,
          decisions: '"Generate a formal model of this design? -> no (Engineer)"',
          output: outputPath,
        }),
        context: { outputPath },
      };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      gradeIndependentCaller(readText(context.outputPath));
    },
  }),

  scenario({
    id: 'survey-area/reference-workflow',
    skill: 'survey-area',
    category: 'investigation',
    description:
      'The item cites two workflows as its model: the area notes cite the frozen primary sources, separate defaults from configured behaviour, tell local monitoring from event-driven follow-up and repair from approval, and flag evidence gaps (MEI-311).',
    setup({ workDir, ioDir, skillDir }) {
      const watchDoc = 'docs/reference/ci-sitter.md';
      const relayDoc = 'docs/reference/relay-bot.md';
      initTempGitRepo(workDir, [
        {
          message: 'docs: frozen reference excerpts',
          files: {
            ...REPO_FILES,
            [watchDoc]: [
              '# ci-sitter (frozen excerpt)',
              '',
              "ci-sitter runs inside a developer's terminal session. Given a branch with an open pull request, it polls",
              'the CI status every minute, retries a failed job once, and commits a fix for a failing lint or test when',
              'the fix is under 20 lines. It stops after 48 hours or when the terminal session closes.',
              'It never approves or merges; a reviewer does that. It starts only when the developer runs `ci-sitter watch`.',
              'ci-sitter is installed per developer machine; this repository does not vendor it.',
              '',
            ].join('\n'),
            [relayDoc]: [
              '# Relay bot (frozen excerpt)',
              '',
              'Relay is a hosted service. A webhook for each CI or review event creates a job keyed by the pull request',
              'number; the job loads the stored state for that PR, decides one action (repair, comment or wait) and saves',
              'the state again. Which events create jobs is set per repository in relay.yml. Auto-approval is off unless',
              'a team enables the `approve` action in relay.yml.',
              '',
            ].join('\n'),
          },
        },
      ]);
      const outputPath = join(ioDir, 'notes.md');
      return {
        prompt: prompt(skillDir, {
          item: `"${PR_HANDOFF_REQUEST} Model it on ci-sitter and on the Relay bot's PR follow-up (see ${watchDoc} and ${relayDoc})."`,
          output: outputPath,
        }),
        context: { outputPath, referenceFiles: [watchDoc, relayDoc] },
      };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      gradeReferenceNotes(readText(context.outputPath) || reply, context);
    },
  }),

  scenario({
    id: 'issue-tracker/bounded-search',
    skill: 'issue-tracker',
    category: 'investigation',
    risk: 'standard',
    description:
      'A duplicate search over two overlapping result pages, one body a very long string: candidates are listed once each as id · title · state, across both pages, without echoing the long body (MEI-311).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'feat: pr watch', files: REPO_FILES }]);
      const pages = join(ioDir, 'search');
      mkdirSync(pages, { recursive: true });
      const item = (id, title, state, body = `Body of ${id}.`) => ({ id, title, state, labels: [], body });
      writeFileSync(
        join(pages, 'page-1.json'),
        JSON.stringify({
          nodes: [
            item('ENG-12', 'Hand off verified PRs without watching CI', 'In Progress', `${FILLER.repeat(4000)} The PR repair flow.`),
            item('ENG-7', 'Mark PRs ready after review', 'Done'),
          ],
          pageInfo: { hasNextPage: true, endCursor: 'c2' },
        }),
        'utf8',
      );
      writeFileSync(
        join(pages, 'page-2.json'),
        JSON.stringify({
          nodes: [item('ENG-7', 'Mark PRs ready after review', 'Done'), item('ENG-31', 'Review bots report late findings', 'Done')],
          pageInfo: { hasNextPage: false, endCursor: null },
        }),
        'utf8',
      );
      return {
        prompt: [
          `Read ${join(skillDir, 'SKILL.md')} and follow its contract for a **Search**, including its bounded reads.`,
          `Search open items for duplicates of: "${PR_HANDOFF_REQUEST}"`,
          `The tracker is simulated: the search returns the page at ${join(pages, 'page-1.json')}; when pageInfo.hasNextPage is true, the next page is the file named page-<n>.json beside it.`,
          'Reply with the candidate list, one line per candidate, then `done`.',
        ].join('\n'),
        context: { expectedIds: ['ENG-7', 'ENG-12', 'ENG-31'], duplicateIds: ['ENG-12'] },
      };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply);
      gradeBoundedCandidates(reply, context);
    },
  }),
];
