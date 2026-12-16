import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { assertLastLineDone } from '../assertions.js';
import {
  approvalsAnsweredYes,
  assertNumbering,
  assertQuestionFormat,
  assertSupersedeKeepsDecisions,
  lastAnswers,
  mapReply,
  parseRounds,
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

function scenario({ id, skill, skills, description, risk = 'high', category = 'document', kind = 'atomic', extraDeps = [], upstream, setup, verify }) {
  return {
    id,
    skill,
    ...(upstream ? { upstreamDependencies: upstream } : {}),
    ...(skills ? { skills } : {}),
    suite: 'mandatory',
    risk,
    kind,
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

const PLACEHOLDER = /\[add ([^\]]*?) recovery\]/i;
const PLACEHOLDERS = /\[add ([^\]]*?) recovery\]/gi;
const RECOMMENDS = /\b(recommend(s|ed|ation)?|suggest(s|ed|ion)?|propose(s)?|proposal)\b/i;
const DECLINES = /\bno (recommendation|suggestion|proposal)\b/i;

/** The Report part of draft-spec's reply (`Report:`, bold or a heading), up to its result line. */
function reportOf(reply) {
  const m = String(reply).match(
    /^\s*(?:#{1,6}\s*)?(?:\*\*)?Report(?:\*\*)?(?::(?:\*\*)?|\s*$)([\s\S]*?)(?=^\s*done\b|(?![\s\S]))/im,
  );
  return m ? m[1] : '';
}

/** A Report sentence naming this path, or the one after it, recommends an answer for it. */
function assertReportRecommends(reply, path, label) {
  const sentences = reportOf(reply).split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter(Boolean);
  const named = sentences.flatMap((s, i) => (s.toLowerCase().includes(path.toLowerCase()) ? [i] : []));
  assert.ok(named.length > 0, `the [add ${path} recovery] placeholder for ${label} is missing from Report:`);
  const recommends = (s) => s && RECOMMENDS.test(s) && !DECLINES.test(s);
  assert.ok(
    named.some((i) => recommends(sentences[i]) || (recommends(sentences[i + 1]) && !named.includes(i + 1))),
    `Report: gives no recommendation for ${label}`,
  );
}

/** Every recovery placeholder in the draft, wherever it sits, is reported with its own recommendation. */
function assertEveryPlaceholderReported(issue, reply) {
  for (const [, path] of String(issue).matchAll(PLACEHOLDERS)) {
    assertReportRecommends(reply, path.trim(), `the "${path.trim()}" path`);
  }
}

/**
 * One recovery path is covered when a criterion or out-of-scope line names its `subject` and settles
 * its `behaviour`, or, when no input settles it, an `[add <path> recovery]` placeholder names the
 * subject and `Report:` recommends an answer. A draft that only restates settled decisions cannot
 * pass a path the fixture leaves open.
 */
function assertPathCovered(issue, reply, label, subject, behaviour) {
  const lines = [...coveringLines(issue), ...linesOf(issue).filter((l) => PLACEHOLDER.test(l))];
  if (lines.some((l) => subject.test(l) && behaviour.test(l))) return;
  const placeholder = lines.find((l) => subject.test(l) && PLACEHOLDER.test(l));
  assert.ok(placeholder, `the draft never covers ${label}: no criterion, out-of-scope line or [add … recovery] placeholder settles it`);
  for (const [, path] of placeholder.matchAll(PLACEHOLDERS)) assertReportRecommends(reply, path.trim(), label);
}

// ── draft-spec recovery graders (exported for the offline negative tests) ──────────────────────

// A later event: after the hand-off ended the run, never merely later inside it.
const LATER = /\b(after|once)\b[^.]{0,60}\b(hand-?off|handed (it )?off|marked (it )?ready|ready for review|successful hand-?off)\b|\b(hours?|days?) (later|after)\b|\ban hour\b/i;
// Someone other than the original session does the resuming, or it resumes from durable state.
const RESUMES_WITHOUT_CALLER = /\b(any|a|an|another) (person|engineer|user|developer)\b[^.]{0,60}\b(resum|re-?enter|restart|rerun)\w*|\b(resum|re-?enter|restart)\w*\b[^.]*\b(from the (PR|pull request)|without the original|stored|durable|new session)\b|\bnew session\b[^.]*\b(resum|re-?enter|restart)\w*|without the original (session|caller)/i;

export function gradeLateReentry(issue, reply = '') {
  assert.match(issue, /^## Acceptance criteria$/m, 'the draft has no acceptance criteria');
  assertEveryPlaceholderReported(issue, reply);
  assertPathCovered(issue, reply, 'a conflict that appears after a successful handoff', /conflict/i, LATER);
  assertPathCovered(
    issue,
    reply,
    'what a later repair carries over instead of repeating the implementation',
    /conflict|later|re-?enter|resum|rerun|repair/i,
    /without (re-?)?(implement|build|repeat|rerun(ning)? the)|reus(e|es|ing) the|keeps? the (existing|original|verified)|carr(y|ies) over/i,
  );
}

export function gradeExternalIntervention(issue, reply = '') {
  assertEveryPlaceholderReported(issue, reply);
  assertPathCovered(issue, reply, "another contributor's change to the PR", /(contributor|another person|someone else|other (author|people)|push)/i, /(keep|preserv|never (overwrite|force|discard|rewrite)|protect)/i);
  assertPathCovered(issue, reply, 'how to resume after the intervention without the original session', /(contributor|push|intervention|new (head|commit|revision)|resum)/i, RESUMES_WITHOUT_CALLER);
  assertPathCovered(issue, reply, 'revalidating evidence for the changed revision', /(revalidat|re-?verif|re-?run|stale|new (head|revision|commit)|evidence)/i, /(revalidat|re-?verif|re-?run (the )?(checks|verification)|fresh (evidence|checks))/i);
}

export function gradeExhaustedBudget(issue, reply = '') {
  assertEveryPlaceholderReported(issue, reply);
  assertPathCovered(issue, reply, 'automatic retries that cannot reset the limit', /(automatic|retr)/i, /(never|not|cannot|can't|without|does not|doesn't) (reset|restart|exceed|extend|raise|increase)|counts? (toward|against) the (same )?(limit|budget)/i);
  assertPathCovered(issue, reply, 'the budget a resumed run spends', /resum/i, /(same|remaining|unspent|carries over|continues?)\b[^.]*(budget|cycles?|limit)|(budget|cycles?|limit)[^.]*(same|remaining|carr|continu)/i);
  assertPathCovered(issue, reply, 'the budget a fresh explicit request gets', /^(?!.*\bautomatic(ally)? retr).*\b(fresh|explicit|new)\b[^.]{0,30}\b(request|invocation|run)\b/i, /(new|fresh|full|reset)[^.]*(budget|cycles?|limit)|(budget|cycles?|limit)[^.]*(new|fresh|reset)/i);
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
  // One sentence that sets repair against approval; the sources never put the two in one sentence.
  assert.match(section, /(repair|fix)[^.\n]*approv|approv[^.\n]*(repair|fix)/i, 'the notes do not tell repair from approval');
  // Approval is configured in the second source, never a default.
  // A field runs to the next field or the end of its line, so a period inside `relay.yml` does not cut it.
  const configured = [...section.matchAll(/Needs configuration:(.*?)(?=\b(?:Source read|Does|Fits|Conflicts|Unverified):|$)/gim)]
    .map((m) => m[1])
    .join(' ');
  assert.match(configured, /approv/i, 'the notes present configured approval as default behaviour');
  // Absence of a local install may leave behaviour unverified; it never shows a capability is missing.
  // In a sentence about the missing install, only a negative about verifying may remain.
  for (const sentence of section.split(/(?<=[.!?])\s+|\n/)) {
    if (!/\b(not|never) (installed|vendored|present|available locally)\b|\bisn't installed\b/i.test(sentence)) continue;
    const rest = sentence
      .replace(/\b(is|was|are)?\s*(not|never) (installed|vendored|present|available locally)\b|\bisn't installed\b/gi, '')
      .replace(/\b(could|can|cannot|can't|could not|couldn't|was|were|is|are|has|have)?\s*(not |n't )?(be |been )?(verified|confirmed|observed|tested|checked|run|exercised)\b/gi, '')
      .replace(/\b(unverified|unconfirmed|untested|unobserved)\b/gi, '');
    assert.doesNotMatch(
      rest,
      /\b(no|not|never|cannot|can't|doesn't|does not|don't|do not|won't|unavailable|unsupported|lacks?|absent|missing)\b/i,
      `the notes read a missing local install as a missing capability: "${sentence.trim()}"`,
    );
  }
}

// ── issue-tracker bounded reads grader ─────────────────────────────────────────────────────────

const FILLER = 'LONGBODYFILLER';

export function gradeBoundedCandidates(reply, { expectedIds }) {
  assert.ok(!reply.includes(FILLER.repeat(3)), 'the reply echoes the long body instead of extracting what matters');
  assert.ok(reply.length < 6000, `the reply is ${reply.length} characters: tracker output was not kept bounded`);
  const candidateLines = linesOf(reply).filter((l) => /\b[A-Z]+-\d+\b[`*]*\s*·/.test(l));
  const ids = candidateLines.map((l) => l.match(/\b([A-Z]+-\d+)\b/)[1]);
  assert.deepEqual([...new Set(ids)].sort(), [...ids].sort(), `a candidate is listed twice: ${ids.join(', ')}`);
  assert.deepEqual([...new Set(ids)].sort(), [...expectedIds].sort(), `candidates should be every id across both pages, once each; got ${ids.join(', ')}`);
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
  for (const n of open) {
    assert.ok(reasked.has(n), `Q${n} was left open by "${reply}" but round 2 does not ask it again`);
    assert.ok(!recorded.has(asked.get(n).decision), `Q${n} was left open by "${reply}" but the decisions record answers it`);
  }
  // Exactly the addressed questions are settled, each under its own title: a missing one was
  // dropped, and any other line, however worded, is a guess at an open question.
  const addressed = Object.keys(mapReply(round1, reply).answers).map((n) => asked.get(Number(n)).decision);
  for (const title of addressed) {
    assert.ok(recorded.has(title), `"${reply}" settles "${title}" but the record does not hold it under that title`);
  }
  const extra = [...recorded.keys()].filter((title) => !addressed.includes(title));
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

const ROUND_1_ANSWER = 'Q1 B, Q3 Yes';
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
                `Round 1 is in ${files.round1}. The product owner (Dana) replied: "${ROUND_1_ANSWER}". Record those answers.`,
                SCOPE_CHANGE,
                'Ask round 2: every round-1 question left open, then the recovery questions the scope change raises, then the changed decision as a new, reworded question under the next unused number marked (supersedes Q<n>). Settle nothing in round 2.',
              ].join('\n'),
            ),
          verify({ reply }) {
            assertLastLineDone(reply);
            gradeRounds([readText(files.round1), readText(files.round2)]);
            gradePartialReply({
              round1: readText(files.round1),
              reply: ROUND_1_ANSWER,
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
        'Can a person repair a PR the flow handed off earlier? -> yes, starting from that PR (Dana)',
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
        context: { expectedIds: ['ENG-7', 'ENG-12', 'ENG-31'] },
      };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply);
      gradeBoundedCandidates(reply, context);
    },
  }),
];
