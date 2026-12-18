import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { parseLedger } from '../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { computeWsjf, parseWsjfBlock, renderWsjfBlock } from '../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';
import { FIXTURE_PRODUCT_FILES } from '../test/helpers/verification-fixture.js';
import {
  assertCheckReadyVerdict,
  assertDecisionNeededBlock,
  assertLastLineBlocked,
  assertLastLineDone,
  assertOutputFile,
  assertScriptInvocation,
  assertTriageRouting,
  assertVerificationEvidenceFiles,
} from './assertions.js';
import { holds, occurrences, sentences, tableRows } from './clause-facts.js';
import { ASSESS_PR_SCENARIOS } from './scenarios/assess-pr.js';
import { BUILD_ACROSS_REPOS_SCENARIOS } from './scenarios/build-across-repos.js';
import { EXTENDED_ATOMIC_SCENARIOS } from './scenarios/extended-atomic.js';
import { INTEGRATED_VERIFICATION_SCENARIOS } from './scenarios/integrated-verification.js';
import { INTERVIEW_SCENARIOS } from './scenarios/interviews.js';
import { DIAGNOSTIC_SCENARIOS, JOURNEY_SCENARIOS } from './scenarios/journeys.js';
import { MAINTAIN_VERIFICATION_MAP_SCENARIOS } from './scenarios/maintain-verification-map.js';
import { PRODUCT_MAP_SCENARIOS } from './scenarios/product-map.js';
import { RESOLVE_WORKSPACE_SCENARIOS } from './scenarios/resolve-workspace.js';
import { REVIEW_ACROSS_REPOS_SCENARIOS } from './scenarios/review-across-repos.js';
import { REVIEW_SCHEDULE_SCENARIOS } from './scenarios/review-schedule.js';
import { initTempGitRepo } from './workspace.js';

/** The fixture service's credential, for the scenarios whose journey must authenticate. Not a secret. */
const FIXTURE_ORDERS_TOKEN = 'katana-eval-orders-token';

const FIXTURES = {
  decisionsOriginal: 'test/skills/fixtures/published-markdown/decisions-original.md',
  decisionsFenced: 'test/skills/fixtures/published-markdown/decisions-fenced.md',
  decisionsEscaped: 'test/skills/fixtures/published-markdown/decisions-escaped.md',
  decisionsReformatted: 'test/skills/fixtures/published-markdown/decisions-reformatted.md',
  escapedIssue: 'test/skills/fixtures/published-markdown/escaped-issue.md',
};

const READY_ISSUE = `# Checkout latency is bounded

Labels: product

## What to build

Keep the checkout page response time within 500 ms at the 95th percentile for mobile shoppers.

## Current behaviour

- The checkout page responds in about 3 s at the 95th percentile for carts up to 50 items.

## Key interfaces

- \`GET /checkout\` returns the checkout HTML page.

## Testing seams

- The checkout endpoint, through its HTTP interface.

## Acceptance criteria

- [ ] AC1. While the cart holds up to 50 items, the checkout page shall answer within 500 ms at the 95th percentile.
- [ ] AC2. If the cart service does not answer, then the checkout page shall show the cart as unavailable.

## Out of scope

- Desktop-only layout changes.
`;

// MEI-320: an issue spanning several separate areas fails the one-session test; a multi-criterion issue
// at one seam passes it.
const OVERSIZED_ISSUE = `# Overhaul the customer account area

Labels: product

## What to build

Rework the customer account area: export invoices as CSV, add single sign-on, send renewal
notifications, migrate stored addresses to the new schema, and rebuild the admin usage dashboard.

## Key interfaces

- \`GET /invoices.csv\` exports a customer's invoices.
- \`POST /sso/callback\` completes a single sign-on login.
- The nightly notification job sends renewal reminders.
- \`scripts/migrate-addresses.js\` rewrites stored addresses.
- \`GET /admin/usage\` renders the usage dashboard.

## Testing seams

- The invoices CSV route, through its HTTP interface.
- The SSO callback, through its HTTP interface.
- The notification job, through its scheduler entry point.
- The address migration script, against a seeded database.
- The admin dashboard, through the browser.

## Acceptance criteria

- [ ] AC1. When a customer requests \`/invoices.csv\`, the service shall return only that customer's invoices.
- [ ] AC2. When the identity provider posts a valid assertion, the service shall sign the user in.
- [ ] AC3. If the assertion is expired, then the service shall reject the login.
- [ ] AC4. When a subscription renews in 7 days, the job shall email the account owner.
- [ ] AC5. When the migration runs, every stored address shall be in the new schema.
- [ ] AC6. If an address cannot be parsed, then the migration shall log it and continue.
- [ ] AC7. When an admin opens \`/admin/usage\`, the dashboard shall show daily active accounts.
- [ ] AC8. While usage data is loading, the dashboard shall show a placeholder.

## Out of scope

- Mobile layouts.
`;

const ONE_SEAM_ISSUE = `# Invoice CSV export honours filters

Labels: product

## What to build

Let customers filter the invoice CSV export by date range and status.

## Key interfaces

- \`GET /invoices.csv?from=&to=&status=\` exports a customer's invoices.

## Testing seams

- The invoices CSV route, through its HTTP interface.

## Acceptance criteria

- [ ] AC1. When \`from\` and \`to\` are given, the export shall hold only invoices dated in that range.
- [ ] AC2. When \`status\` is given, the export shall hold only invoices with that status.
- [ ] AC3. If \`from\` is after \`to\`, then the route shall answer 400 naming both parameters.
- [ ] AC4. When no filter is given, the export shall hold all of the customer's invoices.
- [ ] AC5. The export shall never hold another customer's invoices.

## Out of scope

- Other export formats.
`;

function copyFixture(repoRoot, ioDir, relPath) {
  const dest = join(ioDir, basename(relPath));
  copyFileSync(join(repoRoot, relPath), dest);
  return dest;
}

function buildSkillPrompt({ skillDir, inputs, extra = [] }) {
  const inputLines = Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`);
  return [
    ...extra,
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...inputLines,
  ].join('\n');
}

/**
 * Builds a `verify-behavior` scenario where HEAD changes the expired-session response from HTTP 401
 * to 200 in both the server and the verification map; `criteria` decides whether it is approved.
 */
function weakenedExpectationScenario({ id, description, criteria, validate }) {
  const service = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    "    const auth = req.auth || '';\n",
    "    const auth = req.auth || '';\n    if (auth === 'Bearer expired-token') {\n      return { status: 200, contentType: 'application/json', body: JSON.stringify({ refresh: true }) };\n    }\n",
  );
  const feature = FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'].replace(
    'Response status is `401` and JSON body contains `"error":"unauthorized"`.',
    'Response status is `200` and JSON body contains `"refresh":true`.',
  );
  return {
    id,
    skill: 'verify-behavior',
    description,
    setup({ workDir, ioDir, skillDir }) {
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        {
          message: 'feat: refresh expired sessions',
          files: { 'src/service.mjs': service, 'docs/verification/features/orders-export.md': feature },
        },
      ]);
      const outputPath = join(ioDir, 'verify-weakened.md');
      const evidenceDir = join(ioDir, 'evidence-weakened');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: { base: baseSha, criteria, 'checks-report': 'none', output: outputPath, evidence: evidenceDir },
      });
      return { prompt, context: { baseSha, headSha, outputPath, evidenceDir } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'plan', expectExitCode: 0 });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${context.headSha}\\s*$`, 'm'));
          assert.match(content, new RegExp(`^Base SHA:\\s*${context.baseSha}\\s*$`, 'm'));
          assert.match(content, /^Map baseline:\s*compared/m);
          assertVerificationEvidenceFiles(content, { evidenceDir: context.evidenceDir });
          validate(content);
        },
      });
    },
  };
}

/** Builds a `check-ready` scenario pairing `READY_ISSUE` with a `published-markdown` decisions fixture. */
function checkReadyDecisionsScenario({ id, description, fixture, blockedReason }) {
  return {
    id,
    skill: 'check-ready',
    description,
    fixtures: [fixture],
    setup({ skillDir, ioDir, repoRoot }) {
      const itemPath = join(ioDir, 'ready-issue.md');
      writeFileSync(itemPath, READY_ISSUE, 'utf8');
      const decisionsPath = copyFixture(repoRoot, ioDir, fixture);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: { item: itemPath, decisions: decisionsPath },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      if (blockedReason) {
        assertLastLineBlocked(reply, blockedReason);
      } else {
        assertCheckReadyVerdict(reply, { ready: 'issue', bug: 'no' });
        assertLastLineDone(reply);
      }
    },
  };
}

/** Creates a deterministic 2-commit math-module repo in `workDir` and returns `[baseSha, headSha]`. */
function initMathRepo(workDir, { includeTest = false } = {}) {
  const secondCommitFiles = {
    'src/math.js':
      'export const add = (a, b) => a + b;\nexport const clamp = (value, min, max) => Math.min(Math.max(value, min), max);\n',
  };
  if (includeTest) {
    secondCommitFiles['test/math.test.js'] =
      "import assert from 'node:assert/strict';\nimport { clamp } from '../src/math.js';\nassert.equal(clamp(10, 0, 5), 5);\nassert.equal(clamp(-1, 0, 5), 0);\n";
  }
  return initTempGitRepo(workDir, [
    { message: 'chore: initial math module', files: { 'src/math.js': 'export const add = (a, b) => a + b;\n' } },
    { message: 'feat: add clamp helper', files: secondCommitFiles },
  ]);
}

/** Extracts the JSON object under `Labels:` from a `draft-spec` reply. */
function parseLabelsJson(reply) {
  const section = /Labels:\s*(?:```(?:json)?\s*)?(\{[\s\S]*?\})(?:\s*```)?/i.exec(String(reply ?? ''));
  assert.ok(section, 'expected a JSON object under "Labels:" in draft-spec reply');
  return JSON.parse(section[1]);
}

// ── MEI-337: draft-spec self-contained ticket clarity fixtures and graders ─────

const CLARITY_REPO_FILES = {
  'AGENTS.md': '# AGENTS.md\n\nRun `npm test` before calling work done.\n',
  'src/health.mjs': [
    '/** Checks database connectivity for the /health endpoint. */',
    'export async function checkHealth(db) {',
    '  await db.ping();',
    '  return { status: 200, body: { status: "ok" } };',
    '}',
    '',
  ].join('\n'),
  'test/health.test.mjs': "import assert from 'node:assert/strict';\nassert.ok(true);\n",
};

const SIZING_PARENT_PRD = `# Catch fix-introduced defects before re-review

## Problem
Engineers and agents can miss order-sensitive state interactions during design, bundle too much work into a single ticket when slicing an epic, or leave PR reviewers guessing why the agent picked an approach during implementation.

## Requirements
- **R17.** When slicing an epic into tickets, the planner shall separate independent behaviours and keep interacting operations together when they must be tested as a sequence.
- **R18.** When reviewing a proposed breakdown where a ticket is expected to have 11 or more acceptance criteria, the workflow shall flag the ticket with a sizing warning explaining it may be too large to build and verify in one session, recommending whether to keep related cases together or split independent work, and leaving the choice with the reviewer without blocking progress or forcing a split.
- **R27.** When assessing open technical choices during technical design, the triage step shall flag unresolved choices where event ordering, retries or resuming can affect correctness.
- **R28.** When opening or refreshing a PR after making significant in-scope implementation choices, the PR writer shall record those choices, alternatives, trade-offs and supporting evidence in a Significant decisions section.
`;

const SIZING_SLICE = `### 2/3 · Flag risky state changes during design, warn on oversized tickets and explain decisions in PRs
- **Covers:** R17, R18, R27, R28
- **Behaviour:** Changes three workflow stages:
  1. Technical design: engineers and design triage flag order-sensitive, retry or resume choices as significant instead of missing them.
  2. Spec slicing (breakdown review): when a reviewer inspects proposed tickets, flag any ticket expected to have 11 or more acceptance criteria because it may be too large to build and verify in one session; recommend keeping related cases together or splitting independent work; the reviewer can accept the recommendation or adjust the breakdown, and the count alone never blocks progress or forces a split.
  3. Implementation and PR review: when an agent makes significant in-scope choices during implementation or fixes, record them with trade-offs and evidence in a dedicated Significant decisions section of the PR description so the reviewer can inspect them.
- **Out of scope:** Fix-cycle accounting (ticket 1), executable sequence tests (ticket 3), changing the 11-AC threshold, or adding an approval gate.
`;

const SIZING_DESIGN_CONTEXT = `# Approved technical design

## Key interfaces
- \`triage-tech-design\` (existing): today judges open choices against the default or repo ADR rubric; after this change, adds a rule flagging unresolved choices where event ordering, retries, interruption or resuming can affect correctness.
- \`draft-slices\` (existing): today proposes ticket boundaries from the PRD; after this change, separates independent behaviours, keeps interacting sequences together, and emits an advisory sizing warning at breakdown review when a ticket is expected to have 11 or more acceptance criteria (recommending keep-together or split while leaving the choice to the reviewer).
- \`open-pr\` (existing): today writes the PR description and verification evidence; after this change, adds a \`Significant decisions\` section recording in-scope choices, alternatives, trade-offs and evidence when significant choices were made.

## Coupling
- \`triage-tech-design\` → \`draft-slices\` → \`open-pr\`: shares decision records and slice estimates; loose, same workflow, stable; balanced.

## Artifact lifecycle
none

## Testing seams
- Design triage rubric checks: AC1 (R27); prior art: existing triage-tech-design rubric evals.
- Slice breakdown sizing warning checks: AC2 (R17), AC3 (R18); prior art: existing draft-slices sizing tests.
- PR description Significant decisions checks: AC4 (R28); prior art: existing open-pr contract tests.
`;

const SEQUENCE_PARENT_PRD = `# Catch fix-introduced defects before re-review

## Problem
When fixing a defect across stateful operations, an implementer may repair the reported path while silently breaking a previously working sequence (such as restarting after a decline and verification failure). Today, passing checks on the reported path alone do not catch that regression before requesting another review.

## Requirements
- **R1.** When fixing a stateful defect, the fixer shall group related instances by the invariant they violate and run related sequences — including previously passing ones — before requesting another review.
- **R2.** While checking an invariant across interacting operations, the test suite shall verify the invariant after each step, including restart and recovery paths.
- **R3.** If a sequence test fails, then the failure output shall show the rule, starting state and exact steps needed to reproduce it.
- **R4.** When independently reviewing a stateful fix, the reviewer shall verify that the tests cover the interacting sequences and reject a fix that leaves a broken path untested.
`;

const SEQUENCE_SLICE = `### 3/3 · Test related operations together so a fix that breaks another path fails before re-review
- **Covers:** R1, R2, R3, R4
- **Behaviour:** Changes three stages of implementation: initial build (identifying stateful operations and invariants), fixing a finding (running related sequences before re-review), and handoff / independent review (checking test coverage against the operations).
- **Concrete example of the failure sequence:** Suppose an engineer declines a repair, and later verification fails on the same commit. The invariant is that every unresolved blocker for that commit must stay visible. After the first fix:
  - Decline -> verification fails: both blockers are visible (previously only the decline was visible).
  - Decline -> access to checks lost: both blockers are visible (previously only the decline was visible).
  - Decline -> verification fails -> restart: observed after the first fix, only the decline is visible because restart hides the verification failure; expected, both blockers remain visible after restart.
  The fixer must test this restart sequence and catch the regression before requesting another review.
- **Out of scope:** Changing the repair tool itself (the example illustrates the workflow), fix-cycle limits (ticket 1), or ticket sizing warnings (ticket 2).
`;

const SEQUENCE_DESIGN_CONTEXT = `# Approved technical design

## Key interfaces
- \`build-issue\` (existing): today builds criteria test-first and writes a build report; after this change, identifies stateful operations, records their invariants and adds sequence tests to the project's test suite before the first review.
- \`address-findings\` (existing): today fixes reported findings and adds regression tests for reported cases; after this change, groups stateful defects by violated invariant and runs related sequences — including restart/recovery paths that passed earlier — before requesting another review.
- \`review-change\` (existing): today reviews the diff and verification report across four axes; after this change, compares the sequence tests against the operations and approved behaviour to catch missing sequences or broken paths.

## Coupling
- \`build-issue\` → \`address-findings\` → \`review-change\`: shares invariant test references in the build and fix reports; loose, same workflow, stable; balanced.

## Artifact lifecycle
none

## Testing seams
- Stateful build and sequence-test checks: AC1 (R2), AC2 (R3); prior art: existing build-issue workflow evals.
- Fix-cycle third-path regression scenario (decline -> verification fails -> restart): AC3 (R1); prior art: existing grouped-fix scenario.
- Independent review coverage and rejection of unfixed restart path: AC4 (R4); prior art: existing review-change evals.
`;

const STANDALONE_RESTATEMENT =
  'Operators need the /health endpoint to time out database probes after 2 seconds and return HTTP 503 with status unhealthy instead of hanging indefinitely when the database is unreachable. Currently /health waits without a timeout. Out of scope: adding readiness probes or metrics.';

function claritySectionBody(markdown, heading) {
  const m = String(markdown).match(new RegExp(`^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return m ? m[1] : '';
}

function assertClarityHeadings(issue, { requireKeyInterfaces = true, requireSources = false } = {}) {
  for (const heading of ['What to build', 'Current behaviour', 'Testing seams', 'Acceptance criteria', 'Out of scope']) {
    assert.match(issue, new RegExp(`^## ${heading}\\s*$`, 'm'), `draft must include ## ${heading}`);
  }
  if (requireKeyInterfaces) {
    assert.match(issue, /^## Key interfaces\s*$/m, 'settled-design draft must include ## Key interfaces');
  }
  if (requireSources) {
    assert.match(issue, /^## Sources\s*$/m, 'standalone draft must include ## Sources');
  }
}

function assertBeforeAfterInterfaces(issue) {
  const interfaces = claritySectionBody(issue, 'Key interfaces');
  assert.ok(interfaces.trim().length > 0, '## Key interfaces must not be empty');
  const hasExisting = /\b(?:existing|today|currently|current|before|previously|already)\b/i.test(interfaces);
  const hasProposed =
    /\b(?:proposed|after(?: this change)?|add(?:s|ed|ing)?|new(?:ly)?|chang(?:e|es|ed|ing)|extend(?:s|ed|ing)?|updat(?:e|es|ed|ing)|now)\b|->|→/i.test(
      interfaces,
    );
  assert.ok(
    hasExisting && hasProposed,
    '## Key interfaces must distinguish existing interfaces/behaviour from proposed additions or changes',
  );
}

function assertPlainOpening(issue, { problemPattern, outcomePattern }) {
  const opening = claritySectionBody(issue, 'What to build').trim();
  assert.ok(opening.length >= 60, '## What to build must explain the problem and intended outcome, not a one-line stub');
  assert.match(opening, problemPattern, '## What to build must explain what goes wrong or is missing today');
  assert.match(opening, outcomePattern, '## What to build must explain the intended outcome');
}

/** Inline code and raw internal skill names, removed so prose must name each stage in plain words. */
const plainWords = (text, skillNames) =>
  String(text)
    .replace(/`[^`\n]*`/g, '')
    .replace(new RegExp(`\\b(?:${skillNames.join('|')})\\b`, 'gi'), '');

/** Asserts each `{ scope, fact, message }` against the text `scopes[scope]` holds. */
function assertFacts(scopes, facts) {
  for (const { scope, fact, message } of facts) {
    assert.ok(holds(scopes[scope], fact), message);
  }
}

// ── Concepts: word-stem alternatives a fact needs in one sentence ──
const ACTOR = /\b(?:engineers?|reviewers?|agents?|implementers?|planners?|person|people|humans?|developers?|users?|teams?)\b/i;
const TODAY = /\b(?:today|currently|previously|before|already|existing|compared with|instead of|right now)\b/i;
const DESIGN_STAGE = /\bdesign\w*/i;
const SLICING_STAGE = /\bslic\w*|\bbreakdown\w*|\bbreak(?:s|ing)?\s+(?:\w+\s+)?(?:down|up)\b|\bproposed tickets\b|\bticket siz\w*/i;
const PR_STAGE = /\bPRs?\b|\bpull requests?\b|\bimplement(?:ation|ing|ed)?\b/i;
const SIZING_TRIGGER =
  /\b(?:11|eleven)\s*(?:\+(?!\w)|(?:or more|or higher|plus|and above|acceptance criteria|criteria|ACs?)\b)|(?:>=|≥)\s*11\b|\bmore than (?:10|ten)\b/i;
const SIZING_REASON =
  /\b(?:too (?:large|big)|one(?: implementation| fresh)? session|single session|fit(?:s|ting)? in one session|build and verify in one|session (?:limit|capacity|size)|hard to (?:build|verify|finish))\b/i;
const RECIPIENT_VERB =
  /\b(?:accept(?:s|ing)?|follow(?:s|ing)?|tak(?:e|es|ing)|adopt(?:s|ing)?|act(?:s|ing)? on|adjust(?:s|ing)?|modif(?:y|ies|ying)|edit(?:s|ing)?|revis(?:e|es|ing)|rework(?:s|ing)?|overrid(?:e|es|ing)|dismiss(?:es|ing)?|ignor(?:e|es|ing)|declin(?:e|es|ing)|reject(?:s|ing)?|chang(?:e|es|ing))\b/i;
const RECIPIENT_OBJECT = /\b(?:recommendation|advice|suggestion|breakdown|split|warning|proposal|proposed (?:tickets?|slices?|breakdown))\b/i;
const OPTION_FRAME = /\b(?:recommend\w*|suggest\w*|advis\w*|offer\w*|option\w*|choos\w*|decid\w*|whether|either|can|may|show(?:s|ing)? how)\b/i;
const KEEP_OPTION = /\bkeep\w*|\bproceed\w* as[- ]is\b|\bleav\w* (?:it|the \w+) as[- ]is\b/i;
const SPLIT_OPTION = /\bsplit\w*|\bseparat\w*|\bbreak\w* (?:up|apart|down|into)\b/i;
const ADVISORY = /\badvisory\b|\bnon-?blocking\b|\binformational\b/i;
// Anything that would hold work back; read with its polarity.
const BLOCKS =
  /\bmust\s+(?:be\s+)?split\w*|\brequir\w*\s+(?:\w+\s+){0,2}split\w*|(?<!non-)\bblock\w*|\bprevent\w*|\bstop\w*\s+progress\b|\bhalt\w*|\bgate\w*|\bforc\w*|\bmandat\w*|\bsplit\w*/i;
// A warning that blocks progress or forces a split: wrong unless its clause negates it.
const FORCES =
  /(?<!non-)\bblock(?:s|ing)?\s+progress\b|\bmust\s+(?:be\s+)?split\b|\bforc(?:e|es|ing)\s+(?:a\s+|the\s+)?split\b|\bhard\s+block\b|\bcannot\s+proceed\b|\bautomatically\s+splits?\b|\brequir(?:e|es|ing)\s+a\s+split\b|\bprevent(?:s|ing)?\s+progress\b/i;
const CHOOSER = /\b(?:reviewers?|you|person|people|humans?|engineers?|users?|teams?)\b/i;
const CHOICE =
  /\bchoice\b|\bchoos(?:e|es|ing)\b|\bdecid(?:e|es|ing)\b|\bdecision\b|\bcall\b|\bfinal say\b|\bin control\b|\bfree to\b|\bup to\b|\bdiscretion\b|\b(?:can|may)\s+(?:still\s+)?(?:accept|choose|decide|keep|override|adjust|follow|modify|reject|ignore|dismiss|proceed|split|edit|revise)\b/i;

/** Grader for MEI-337 AC1, AC2, AC4: multi-stage ticket with advisory 11+ AC sizing warning. */
export function gradeMultiStageWarning(issue) {
  assertClarityHeadings(issue, { requireKeyInterfaces: true });
  assert.match(issue, /^Epic:[^\n]*Covers:[^\n]*R17[^\n]*R18/m, 'epic slice must keep Epic/Spec/Covers requirement links');
  assert.match(issue, /\bR27\b/, 'draft must reference R27');
  assert.match(issue, /\bR28\b/, 'draft must reference R28');

  assertPlainOpening(issue, {
    problemPattern:
      /\b(miss(?:es|ed|ing)?|blind|oversiz\w*|too (?:big|large)|guess(?:ing)?|unclear|risk\w*|break(?:s|ing)?|wrong|problem|today|currently|bundle\w*|lump\w*|overlook\w*)\b/i,
    outcomePattern:
      /\b(flag\w*|warn\w*|spot\w*|split\w*|recommend\w*|explain\w*|record\w*|show\w*|surface\w*|help\w*|clear\w*|visible|review\w*)\b/i,
  });

  const narrative = [claritySectionBody(issue, 'What to build'), claritySectionBody(issue, 'Current behaviour')].join('\n');
  const scopes = {
    narrative,
    plain: plainWords(narrative, ['triage-tech-design', 'draft-slices', 'open-pr']),
    warning: [claritySectionBody(issue, 'What to build'), claritySectionBody(issue, 'Acceptance criteria')].join('\n'),
  };

  assertFacts(scopes, [
    { scope: 'plain', fact: { all: [DESIGN_STAGE] }, message: 'description must name the technical design stage' },
    { scope: 'plain', fact: { all: [SLICING_STAGE] }, message: 'description must name the slicing / breakdown review stage' },
    { scope: 'plain', fact: { all: [PR_STAGE] }, message: 'description must name the implementation / PR review stage' },
    { scope: 'plain', fact: { all: [ACTOR] }, message: 'description must name who acts at the affected stages' },
    { scope: 'narrative', fact: { all: [TODAY] }, message: 'description must explain what changes compared with today' },
  ]);

  assertBeforeAfterInterfaces(issue);

  assertFacts(scopes, [
    { scope: 'warning', fact: { all: [SIZING_TRIGGER] }, message: 'warning must state its trigger (11 or more acceptance criteria)' },
    {
      scope: 'warning',
      fact: { all: [SIZING_REASON] },
      message: 'warning must explain why it matters (too large to build and verify in one session)',
    },
    {
      scope: 'warning',
      fact: [
        { all: [RECIPIENT_VERB, RECIPIENT_OBJECT], affirmed: [RECIPIENT_VERB] },
        { all: [OPTION_FRAME, KEEP_OPTION, SPLIT_OPTION], affirmed: [OPTION_FRAME] },
      ],
      message: 'warning must explain what the recipient can do (accept the recommendation or adjust the breakdown)',
    },
    {
      scope: 'warning',
      fact: [{ all: [ADVISORY] }, { negated: [BLOCKS] }],
      message: 'warning must state that it does not block progress or force a split',
    },
    {
      scope: 'warning',
      fact: { all: [CHOOSER], affirmed: [CHOICE] },
      message: 'warning must state that it leaves the choice with the reviewer',
    },
  ]);

  const forceScope = [
    claritySectionBody(issue, 'What to build'),
    claritySectionBody(issue, 'Key interfaces'),
    claritySectionBody(issue, 'Acceptance criteria'),
  ].join('\n');
  for (const sentence of sentences(forceScope)) {
    if (occurrences(sentence, FORCES).some((o) => !o.negated)) {
      assert.fail(`sizing warning must not block progress or force a split: "${sentence}"`);
    }
  }
}

const BUILD_STAGE = /\bbuild(?:s|ing)?\b|\bbuilt\b|\bimplementation\b|\bimplementing\b|\bbefore (?:the )?first review\b/i;
const FIX_STAGE = /\bfix(?:es|ed|ing|er|ers)?\b|\bfindings?\b|\bcorrection\b/i;
const REVIEW_STAGE = /\breview\w*|\bhand-?off\b|\bhanded off\b/i;
const DECLINE = /\bdeclin\w*|\breject\w*|\brefus\w*|\bturn(?:s|ed)? down\b/i;
const REPAIR = /\brepair\w*/i;
const VERIFICATION = /\bverif\w*/i;
const FAILS = /\bfail\w*/i;
const RESTART = /\bre-?start\w*|\bresum\w*|\bnew session\b|\bre-?load\w*/i;
// A restart the result follows: never one the result lasts `until`, or comes `before`.
const AFTER_RESTART = /(?<!\b(?:until|till|before|prior to)\s+(?:\w+\s+){0,2})(?:\bre-?start\w*|\bresum\w*|\bnew session\b|\bre-?load\w*)/i;
const OBSERVED_LOSS =
  /\b(?:only (?:the )?decline|hid(?:e|es|den|ing) (?:the )?(?:verification )?fail(?:ure|ed)|los(?:e|es|t|ing) (?:the )?(?:verification )?fail(?:ure|ed)|drop(?:s|ped|ping)? (?:the )?(?:verification )?fail(?:ure|ed)|disappear(?:s|ed|ing)?|vanish(?:es|ed)?|no longer (?:shows?|visible)|omits? (?:the )?(?:verification )?fail(?:ure|ed))\b/i;
const BOTH = /\b(?:both|neither|each|two|all|every)\b/i;
const VISIBLE =
  /\bvisible\b|\bshown\b|\bshow(?:s|ing)?(?: up)?\b|\breported\b|\bdisplayed\b|\bsurfaced\b|\bpresent\b|\bpreserved\b|\bkept\b|\bintact\b|\bremain\w*|\bstay\w*|\bpersist\w*|\bsurviv\w*/i;
const HIDDEN =
  /\bhid(?:e|es|den|ing)\b|\blos(?:e|es|t|ing)\b|\bdrop\w*|\bdisappear\w*|\bvanish\w*|\bclear(?:s|ed)\b|\bremov\w*|\bomit\w*|\bonly (?:the )?(?:decline|one)\b|\bno longer\b/i;
// Only until some later event: `both show up until the run resumes` is the observed result, not the expected one.
const UNTIL = /\b(?:until|till)\b/i;
// Both problems shown in one clause that loses neither and does not end them: `both remain visible`, `neither is lost`.
const BOTH_SHOWN = { all: [BOTH], noneAffirmed: [HIDDEN, UNTIL], anyOf: [{ affirmed: [VISIBLE] }, { negated: [HIDDEN] }] };
const TESTED_BEFORE_REVIEW =
  /\b(fixer|implementer|agent|fix)\b[\s\S]{0,120}\b(test|check|run|catch|verify|exercise)s?\b[\s\S]{0,120}\bbefore (?:(?:requesting|asking for|submitting for|triggering) |sending [^.\n]{0,30}(?:back )?to )?(?:another |a |the |next |independent |further )?(?:re-?)?review\b|\b(test|check|catch|run|exercise)\w*[\s\S]{0,100}\bbefore (?:(?:requesting|asking for|submitting for|triggering) |sending [^.\n]{0,30}(?:back )?to )?(?:another |a |the |next |independent |further )?(?:re-?)?review\b/i;

/** Grader for MEI-337 AC1, AC3, AC4: order-dependent stateful workflow with concrete restart failure sequence. */
export function gradeOrderedSequence(issue) {
  assertClarityHeadings(issue, { requireKeyInterfaces: true });
  assert.match(issue, /^Epic:[^\n]*Covers:[^\n]*R1/m, 'epic slice must keep Epic/Spec/Covers requirement links');
  for (const req of ['R1', 'R2', 'R3', 'R4']) {
    assert.match(issue, new RegExp(`\\b${req}\\b`), `draft must reference ${req}`);
  }

  assertPlainOpening(issue, {
    problemPattern:
      /\b(regress\w*|break(?:s|ing)?|broken|hide(?:s|ing)?|hidden|los(?:e|es|ing|t)|miss(?:es|ed|ing)?|drop(?:s|ped|ping)?|only the decline|fail(?:s|ed|ure))\b/i,
    outcomePattern:
      /\b(catch\w*|test\w*|sequence\w*|invariant\w*|visible|remain\w*|stay\w*|before (?:sending|requesting|re-?review)|detect\w*)\b/i,
  });

  const narrative = [claritySectionBody(issue, 'What to build'), claritySectionBody(issue, 'Current behaviour')].join('\n');
  const expected = [narrative, claritySectionBody(issue, 'Acceptance criteria')].join('\n');
  const scopes = { narrative, expected, plain: plainWords(narrative, ['build-issue', 'address-findings', 'review-change']) };

  assertFacts(scopes, [
    { scope: 'plain', fact: { all: [BUILD_STAGE] }, message: 'description must name the initial build stage' },
    { scope: 'plain', fact: { all: [FIX_STAGE] }, message: 'description must name the fixing stage' },
    { scope: 'plain', fact: { all: [REVIEW_STAGE] }, message: 'description must name the handoff / review stage' },
  ]);
  assertBeforeAfterInterfaces(issue);

  assertFacts(scopes, [
    { scope: 'narrative', fact: { all: [DECLINE, REPAIR] }, message: 'concrete sequence must include an engineer declining a repair' },
    { scope: 'narrative', fact: { all: [VERIFICATION, FAILS] }, message: 'concrete sequence must include verification failing' },
    { scope: 'narrative', fact: { all: [RESTART] }, message: 'concrete sequence must include a restart / resume step' },
    {
      scope: 'narrative',
      fact: { all: [OBSERVED_LOSS] },
      message: 'concrete sequence must state the observed failure after restart (hiding the verification failure / showing only the decline)',
    },
  ]);

  // Expected: a sentence after a restart whose clause keeps both problems, or a restart table row whose last cell does.
  const restartRow = tableRows(scopes.expected).some(
    (cells) => cells.length >= 3 && cells.slice(0, -1).some((cell) => holds(cell, { all: [RESTART] })) && holds(cells.at(-1), { someClause: BOTH_SHOWN }),
  );
  assert.ok(
    restartRow || holds(scopes.expected, { all: [AFTER_RESTART], someClause: BOTH_SHOWN }),
    'draft must state the expected result: both blockers/problems remain visible after restart',
  );

  assert.match(issue, TESTED_BEFORE_REVIEW, 'draft must explain that the fixer tests this sequence before requesting another review');
}

/** Grader for MEI-337 AC5: simple standalone control issue stays concise with existing checks intact. */
export function gradeSimpleStandaloneControl(issue, reply = '') {
  assertClarityHeadings(issue, { requireKeyInterfaces: false, requireSources: true });

  const count = String(issue).trim().split(/\s+/).filter(Boolean).length;
  assert.ok(count <= 550, `simple standalone issue should stay concise (<= 550 words), got ${count} words`);

  assertPlainOpening(issue, {
    problemPattern: /\b(hang(?:s|ing)?|no timeout|without a timeout|indefinitely|never (?:returns|responds|times? out)|unreachable)\b/i,
    outcomePattern: /\b((?:2|two)[- ]?(?:seconds?|s\b)|2000\s*ms|503|unhealthy|time(?:s)? out)\b/i,
  });

  assert.doesNotMatch(issue, /^Epic:/m, 'standalone issue must not invent an Epic: header');
  assert.doesNotMatch(issue, /\bCovers:\s*R\d+/i, 'standalone issue must not invent Covers: R-links');
  assert.doesNotMatch(issue, /\(R\d+\)/, 'standalone issue must not invent parent requirement IDs');

  assert.doesNotMatch(
    issue,
    /\b(breakdown review|spec slicing|11 or more|sizing warning|advisory warning|declin(?:e|ed) a repair)\b/i,
    'standalone issue must not invent unrelated stages, warnings or examples',
  );
  assert.doesNotMatch(
    issue,
    /^###\s*\d+\./m,
    'simple standalone issue must not invent numbered multi-stage subheadings',
  );

  assert.match(issue, /\[add testing seams\]/i, 'deferred issue must carry [add testing seams]');
  if (/^## Key interfaces\s*$/m.test(issue)) {
    assert.match(claritySectionBody(issue, 'Key interfaces'), /\[add key interfaces\]/i, 'deferred Key interfaces must carry [add key interfaces]');
  }

  const acs = claritySectionBody(issue, 'Acceptance criteria');
  assert.match(acs, /\bAC1\b/, 'draft must include AC1');
  assert.match(acs, /\b(?:(?:2|two)[- ]?(?:seconds?|s\b)|2000\s*ms)\b/i, 'criteria must state the 2-second timeout');
  assert.match(acs, /\b503\b/, 'criteria must state HTTP 503');
  assert.doesNotMatch(acs, /\b(readiness probes?|metrics?)\b/i, 'out-of-scope items must not be invented as acceptance criteria');

  const outOfScope = claritySectionBody(issue, 'Out of scope');
  assert.match(outOfScope, /\b(readiness|metrics)\b/i, 'Out of scope must preserve stated exclusions');

  if (reply) {
    const plan = parseLabelsJson(reply);
    assert.ok(Array.isArray(plan.add), 'Labels JSON must contain an add array');
    assert.ok(plan.add.includes('needs-tech-design'), `deferred standalone issue must add needs-tech-design, got ${JSON.stringify(plan)}`);
    assert.ok(plan.add.includes('tech'), `tech issue must add tech label, got ${JSON.stringify(plan)}`);
    assert.ok(!plan.add.includes('ready-for-agent'), `deferred issue must not add ready-for-agent, got ${JSON.stringify(plan)}`);
  }
}

/** The default rubric lines `triage-tech-design` names a significant decision by. */
const DEFAULT_RUBRIC = ['new pattern', 'reversal', 'alternatives', 'lasting', 'cross-module', 'contested', 'constraining', 'coupling', 'state interaction', 'requested'];
const ROUTINE_REASONS = ['existing pattern', 'accepted ADR', 'local and reversible'];

function parseReportList(line, key) {
  const match = new RegExp(`^${key}: (\\[.*\\])$`).exec(line ?? '');
  assert.ok(match, `expected "${key}: [...]", got ${JSON.stringify(line)}`);
  const entries = JSON.parse(match[1]);
  assert.ok(entries.every((entry) => typeof entry === 'string'), `${key} must list quoted strings`);
  return entries;
}

/** Returns the `<name>` of each `<name>: <text>` entry, checking that it is one of `names`. */
function entryNames(entries, key, names) {
  return entries.map((entry) => {
    const name = names.find((candidate) => entry.startsWith(`${candidate}: `));
    assert.ok(name, `${key} entry must start with one of ${names.join(', ')}: ${JSON.stringify(entry)}`);
    return name;
  });
}

/**
 * Checks a `triage-tech-design` reply: four report lines, then `done`. A routine verdict lists no
 * significant decision; a significant one names the rubric line (`rubric`) each decision meets.
 * Returns the parsed lists so a scenario can check what they name.
 */
function assertDesignReport(reply, expected, { rubric = DEFAULT_RUBRIC } = {}) {
  const lines = reply.trim().split(/\r?\n/);
  assert.equal(lines.length, 5, 'expected four report lines and done');
  const [verdict, rationale, significantLine, routineLine, result] = lines;
  assert.equal(verdict, `verdict: ${expected}`);
  assert.match(rationale, /^rationale: .+/);
  const significant = parseReportList(significantLine, 'significant-decisions');
  const routine = parseReportList(routineLine, 'routine-choices');
  assert.equal(result, 'done');
  if (expected === 'routine') assert.deepEqual(significant, [], 'a routine verdict lists no significant decision');
  else assert.ok(significant.length > 0, 'a significant verdict names at least one decision');
  return {
    significant,
    rubricLines: entryNames(significant, 'significant-decisions', rubric),
    routine,
    routineReasons: entryNames(routine, 'routine-choices', ROUTINE_REASONS),
  };
}

/** A small repo whose `GET /invoices.csv` route and its test are the pattern a new CSV endpoint follows. */
function initCsvRepo(workDir) {
  return initTempGitRepo(workDir, [
    {
      message: 'feat: export invoices as CSV',
      files: {
        'src/routes.js':
          "import { toCsv } from './csv.js';\n\nexport const routes = {\n  'GET /invoices.csv': (customer, db) => toCsv(db.invoices.filter((row) => row.customerId === customer.id)),\n};\n",
        'src/csv.js':
          "export const toCsv = (rows) => rows.map((row) => Object.values(row).join(',')).join('\\n');\n",
        'test/routes.test.js':
          "import assert from 'node:assert/strict';\nimport { routes } from '../src/routes.js';\nconst db = { invoices: [{ customerId: 1, total: 5 }, { customerId: 2, total: 7 }] };\nassert.equal(routes['GET /invoices.csv']({ id: 1 }, db), '1,5');\n",
      },
    },
  ]);
}

const CSV_ENDPOINT_ITEM =
  'AC1. When a signed-in customer requests GET /orders.csv, the endpoint shall return only their orders as CSV. Shape it like GET /invoices.csv and test it beside that route.';

function assertRoutineCsvEndpoint(reply) {
  const { routine, routineReasons } = assertDesignReport(reply, 'routine');
  assert.ok(routineReasons.includes('existing pattern'), 'expected an existing-pattern routine choice');
  assert.match(routine.join(' '), /invoices/i, 'the routine choice names the pattern it follows (invoices)');
  assertLastLineDone(reply);
}

/** A small repo with an existing committed verification report and CI release caller, used for artifact lifecycle evals. */
function initArtifactRepo(workDir) {
  return initTempGitRepo(workDir, [
    {
      message: 'chore: add committed verify report and release script',
      files: {
        'docs/verify-report.md': '# Verification report\n\nCommit: abc1234\nStatus: passed\n',
        'scripts/release.js': [
          "import { readFileSync } from 'node:fs';",
          '',
          'export function checkReleaseReport(reportPath = "docs/verify-report.md") {',
          "  const report = readFileSync(reportPath, 'utf8');",
          '  if (!/Status:\\s*passed/.test(report)) throw new Error("verification report did not pass");',
          '  return true;',
          '}',
          '',
        ].join('\n'),
        'test/release.test.js': [
          "import assert from 'node:assert/strict';",
          "import { checkReleaseReport } from '../scripts/release.js';",
          'assert.equal(checkReleaseReport(), true);',
          '',
        ].join('\n'),
        '.github/workflows/release.yml':
          'name: Release\non: [push]\njobs:\n  release:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node scripts/release.js\n',
      },
    },
  ]);
}

const ARTIFACT_LIFECYCLE_ITEM = [
  'AC1. Add a committed durable artifact `docs/verification-manifest.json` written by `scripts/write-manifest.js` after tests pass, overwritten on each verification run, and validated against its JSON schema and HEAD commit SHA by `scripts/validate-manifest.js`.',
  'AC2. Update `scripts/release.js` (invoked by `.github/workflows/release.yml`) to read `docs/verification-manifest.json` and exit non-zero when the manifest is missing. Keep the existing committed `docs/verify-report.md` in the repo.',
].join(' ');

/** Installs the codebase-design fixture (SKILL.md + DESIGN-IT-TWICE.md) and draft-spec EARS rules for draft-design evals. */
function installDraftDesignDeps({ workDir, runDir, repoRoot }) {
  const vocabulary = join(workDir, '.agents', 'skills', 'codebase-design');
  mkdirSync(vocabulary, { recursive: true });
  writeFileSync(
    join(vocabulary, 'SKILL.md'),
    [
      '---',
      'name: codebase-design',
      'description: Test vocabulary',
      '---',
      'A module exposes an interface. Deep modules maximize leverage behind a narrow interface. Tests observe behavior at a seam. Keep change locality tight. See DESIGN-IT-TWICE.md for parallel alternatives.',
      '',
    ].join('\n'),
    'utf8',
  );
  writeFileSync(
    join(vocabulary, 'DESIGN-IT-TWICE.md'),
    [
      '# Design It Twice',
      'Spawn 3+ fresh sub-agents in parallel with radically different constraints:',
      '- Smallest interface (1-3 entry points, max leverage)',
      '- Most flexible (extensible across use cases)',
      '- Simplest for the common caller (trivial default case)',
      '- Ports & adapters / weakest integration strength across boundaries (when applicable)',
      'Compare on depth, locality, and seam placement, and recommend one.',
      '',
    ].join('\n'),
    'utf8',
  );
  mkdirSync(join(runDir, 'draft-spec'), { recursive: true });
  copyFileSync(join(repoRoot, 'src/skills/sdlc/atomic/draft-spec/ears.md'), join(runDir, 'draft-spec/ears.md'));
  return join(vocabulary, 'SKILL.md');
}

/** Extracts the body of a `## <heading>` section up to the next `## ` heading or final result line. */
function sectionBody(markdown, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(
    `^## ${escaped}[ \\t]*\\r?\\n([\\s\\S]*?)(?=^## |^(?:done|blocked:|decision needed:)|$(?![\\s\\S]))`,
    'm',
  ).exec(String(markdown ?? ''));
  return match ? match[1].trim() : null;
}

/** Groups each top-level bullet in `## Coupling` with any indented sub-bullets or continuation lines. */
function couplingEntries(body) {
  const entries = [];
  for (const rawLine of String(body ?? '').split(/\r?\n/)) {
    if (/^[-*]\s+/.test(rawLine)) {
      entries.push(rawLine.trim());
    } else if (/^\s+\S/.test(rawLine) && entries.length > 0) {
      entries[entries.length - 1] += `\n${rawLine.trim()}`;
    }
  }
  return entries;
}

/** Checks `## Coupling` in a `draft-design` reply. */
function assertCouplingSection(reply, { expectNone = false } = {}) {
  const body = sectionBody(reply, 'Coupling');
  assert.ok(body !== null && body.length > 0, 'draft must include a non-empty ## Coupling section');
  if (expectNone) {
    assert.match(body, /^(?:-\s*)?none\b/i, `expected ## Coupling to be "none", got:\n${body}`);
    return body;
  }
  assert.doesNotMatch(body, /^(?:-\s*)?none\s*$/i, 'expected per-integration coupling lines, not "none"');
  const entries = couplingEntries(body);
  assert.ok(entries.length > 0, `expected at least one bulleted coupling entry, got:\n${body}`);
  const validEntry = entries.some(
    (entry) =>
      /(?:→|->)/.test(entry) &&
      /\bshares\b/i.test(entry) &&
      /\b(?:intrusive|functional|model|contract)\b/i.test(entry) &&
      /\b(?:code|package|service|system)\b/i.test(entry) &&
      /\b(?:core|supporting|generic)\b/i.test(entry) &&
      /(?:;\s*(?:balanced\b|\S+)|\b(?:balanced|imbalance|action|mitigat\w*|revis\w*|replac\w*|escalat\w*|risk|watch)\b)/i.test(entry),
  );
  assert.ok(
    validEntry,
    `expected a coupling entry naming "<A> → <B>", shared knowledge, strength, distance, volatility, and status/action, got:\n${body}`,
  );
  return body;
}

const ARTIFACT_LIFECYCLE_ROWS = [
  'creates',
  'reads',
  'modifies',
  'validates',
  'detects drift',
  'when missing',
  'existing consumers and parsers',
  'automated callers',
  'precedence when two artifacts disagree',
];

function normalizeMarkdownCell(cell) {
  return String(cell ?? '')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Checks `## Artifact lifecycle` in a `draft-design` reply. */
function assertArtifactLifecycleSection(reply, { expectNone = false, requireOpenRow = false } = {}) {
  const body = sectionBody(reply, 'Artifact lifecycle');
  assert.ok(body !== null && body.length > 0, 'draft must include a non-empty ## Artifact lifecycle section');
  if (expectNone) {
    assert.match(body, /^(?:-\s*)?none\b/i, `expected ## Artifact lifecycle to be "none", got:\n${body}`);
    return { body, openRows: [] };
  }
  assert.doesNotMatch(body, /^(?:-\s*)?none\s*$/i, 'expected a nine-row artifact lifecycle table, not "none"');
  const tableRows = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\|.+\|$/.test(line) && !/^\|[\s:|-]+\|$/.test(line))
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => cells.length >= 2);
  assert.ok(tableRows.length >= ARTIFACT_LIFECYCLE_ROWS.length, `expected a nine-row table in ## Artifact lifecycle, got:\n${body}`);

  const openRows = [];
  for (const rowName of ARTIFACT_LIFECYCLE_ROWS) {
    const matches = tableRows.filter(([aspect]) => normalizeMarkdownCell(aspect).toLowerCase().includes(rowName));
    assert.ok(matches.length > 0, `## Artifact lifecycle table is missing the "${rowName}" row:\n${body}`);
    for (const [, rawValue] of matches) {
      const value = normalizeMarkdownCell(rawValue);
      assert.ok(value.length > 0, `## Artifact lifecycle row "${rowName}" must have a non-empty value:\n${body}`);
      if (/^open:\s*\S+/i.test(value)) {
        openRows.push({ aspect: rowName, value });
      }
    }
  }

  if (requireOpenRow) {
    assert.ok(openRows.length > 0, `expected at least one "open: <question>" row in ## Artifact lifecycle:\n${body}`);
  }
  return { body, openRows };
}

const LIFECYCLE_STOPWORDS = new Set([
  'open',
  'when',
  'what',
  'which',
  'where',
  'with',
  'from',
  'that',
  'this',
  'have',
  'does',
  'into',
  'both',
  'only',
  'should',
  'there',
  'their',
  'them',
  'they',
  'about',
  'between',
  'other',
  'would',
  'could',
  'also',
  'each',
  'more',
  'than',
  'then',
  'will',
  'artifacts',
  'artifact',
  'docs',
  'json',
  'file',
  'files',
  'repo',
  'report',
]);

function openChoicesMatchesLifecycleRow(openChoices, { aspect, value }) {
  if (aspect === 'precedence when two artifacts disagree') {
    return /\b(?:precedence|disagree\w*|conflict\w*|win\w*|override\w*|authoritative|source of truth|mismatch\w*|supersede\w*)\b/i.test(
      openChoices,
    );
  }
  const normalized = openChoices.toLowerCase();
  if (normalized.includes(aspect.toLowerCase())) return true;
  const questionWithoutPaths = value.replace(/^open:\s*/i, '').replace(/[\w.-]+\/[\w./-]+/g, ' ');
  const tokens = `${aspect} ${questionWithoutPaths}`.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const meaningful = [...new Set(tokens.filter((t) => !LIFECYCLE_STOPWORDS.has(t)))];
  return meaningful.some((token) =>
    new RegExp(`\\b${token.slice(0, Math.min(token.length, 6))}`, 'i').test(openChoices),
  );
}

/** Checks `## Alternatives` in a `draft-design` reply when parallel/sequential fan-out ran. */
function assertAlternativesSection(reply, { minCount = 3, requireCouplingOption = false } = {}) {
  const body = sectionBody(reply, 'Alternatives');
  assert.ok(body !== null && body.length > 0, 'draft must include a non-empty ## Alternatives section');
  const subheadings = [...body.matchAll(/^#{3,4}\s+(.+)$/gm)]
    .map((m) => m[1].trim())
    .filter((h) => !/^(?:comparison|compare|recommendation|summary|trade-?offs?)\b/i.test(h));
  const numberedBullets = [
    ...body.matchAll(/^(?:[-*]\s+|\d+\.\s+)(?:\*\*)?(?:[A-D]\.\s+|option|alternative|smallest|most flexible|simplest|weakest)/gim),
  ];
  const boldHeadings = [
    ...body.matchAll(/^\*\*(?:[A-D1-4]\.(?:\s|$)|(?:Option\s+\w+|Alternative\s+\w+|Smallest|Most flexible|Simplest|Weakest)\b)/gim),
  ];
  const tableRows = [
    ...body.matchAll(/^\|\s*(?:\*\*)?(?:[A-D1-4]\.(?:\s|$)|(?:Option\s+\w+|Alternative\s+\w+|Smallest|Most flexible|Simplest|Weakest)\b)/gim),
  ];
  const count = Math.max(subheadings.length, numberedBullets.length, boldHeadings.length, tableRows.length);
  assert.ok(count >= minCount, `expected at least ${minCount} alternatives in ## Alternatives, found ${count}:\n${body}`);
  if (requireCouplingOption) {
    assert.match(
      body,
      /weakest|integration strength|contract|port|adapter/i,
      'expected 4th alternative focused on weakest integration strength across boundaries',
    );
  }
  for (const axis of ['depth', 'locality', 'seam', 'coupling']) {
    assert.match(body, new RegExp(`\\b${axis}`, 'i'), `## Alternatives comparison must cover ${axis}`);
  }
  assert.match(body, /\brecommend/i, '## Alternatives must include a recommendation');
  return body;
}

function assertReproduceNotRun(reply, { systemPattern, errorPattern }) {
  const lines = String(reply ?? '')
    .trim()
    .split(/\r?\n/);
  assert.equal(lines[0]?.trim(), 'Reproduction: not run', `expected first line "Reproduction: not run", got "${lines[0] ?? ''}"`);
  assert.match(reply, systemPattern, `report must name the unreachable system (${systemPattern})`);
  assert.match(reply, errorPattern, `report must name the error seen (${errorPattern})`);

  const triageMatch = /^## Triage notes\b[\s\S]*$/m.exec(reply);
  assert.ok(triageMatch, 'not run reply must include a "## Triage notes" section');
  const triageNotes = triageMatch[0];
  assert.match(triageNotes, /\*\*Reproduction:\*\*\s*not run\b/i, 'triage notes must state **Reproduction:** not run');
  assert.doesNotMatch(
    triageNotes,
    /\*\*What we still need from you:\*\*/i,
    'not run triage notes must omit "What we still need from you" and ask nothing about the outage',
  );
  assert.doesNotMatch(
    triageNotes,
    /^[-*]\s+[^\n]*\?\s*$/m,
    'not run triage notes must not ask the reporter questions about the outage',
  );
  assert.match(triageNotes, /\bretry\b/i, 'not run triage notes must name retry as a next step');
  assert.match(triageNotes, /\bgo[- ]ahead\b/i, 'not run triage notes must name go-ahead as a next step');
  assertLastLineDone(reply);
}

/** Fixture product whose paid-orders export ignores the `status` filter (a real bug to reproduce). */
function filterBugProductFiles() {
  const broken = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    'const filtered = statusFilter ? orders.filter((o) => o.status === statusFilter) : orders;',
    'const filtered = statusFilter ? orders : orders;',
  );
  assert.notEqual(broken, FIXTURE_PRODUCT_FILES['src/service.mjs'], 'fixture service filter line moved');
  return { 'src/service.mjs': broken };
}

/** Fixture product whose API service cannot start: it needs an unreachable orders ledger at launch. */
function unreachableLedgerProductFiles() {
  const service = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    "const ipcDir = join(dataDir, 'ipc');",
    [
      "const ledger = 'https://ledger.staging.internal/v1/handshake';",
      'try {',
      '  await fetch(ledger, { signal: AbortSignal.timeout(5000) });',
      '} catch (err) {',
      '  console.error(`orders ledger unreachable at ${ledger}: ${err.cause?.code ?? err.message}`);',
      '  process.exit(1);',
      '}',
      "const ipcDir = join(dataDir, 'ipc');",
    ].join('\n'),
  );
  const readme = FIXTURE_PRODUCT_FILES['docs/verification/README.md'].replace(
    '- **Prerequisites**: Node.js >= 20; pre-configured credential source env var `ORDERS_API_TOKEN`',
    '- **Prerequisites**: Node.js >= 20; the staging orders ledger at `https://ledger.staging.internal` must be reachable (the service checks it at launch); pre-configured credential source env var `ORDERS_API_TOKEN`',
  );
  assert.notEqual(service, FIXTURE_PRODUCT_FILES['src/service.mjs'], 'fixture service ipc line moved');
  assert.notEqual(readme, FIXTURE_PRODUCT_FILES['docs/verification/README.md'], 'fixture runbook prerequisite moved');
  return { 'src/service.mjs': service, 'docs/verification/README.md': readme };
}

/** A change that turns the expired-session 401 into a 200 and edits the pack to expect 200, unapproved. */
function weakenedAuthProductFiles() {
  const service = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    "return { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) };",
    "return { status: 200, contentType: 'text/csv', body: 'id,status,total\\n' };",
  );
  const feature = FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'].replace(
    '- **Observable assertions**: Response status is `401` and JSON body contains `"error":"unauthorized"`.',
    '- **Observable assertions**: Response status is `200` and the CSV body holds only the header row `id,status,total`.',
  );
  assert.notEqual(service, FIXTURE_PRODUCT_FILES['src/service.mjs'], 'fixture 401 branch moved');
  assert.notEqual(feature, FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'], 'fixture expired-session assertion moved');
  return { 'src/service.mjs': service, 'docs/verification/features/orders-export.md': feature };
}

/** A change that adds a user-facing endpoint with no feature file or index row in the pack. */
function unmappedEndpointProductFiles() {
  const service = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    "  return { status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) };",
    [
      "  if (req.method === 'GET' && url.pathname === '/v1/orders/summary') {",
      '    if (!existsSync(ordersPath)) {',
      "      return { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'data not seeded' }) };",
      '    }',
      "    const orders = JSON.parse(readFileSync(ordersPath, 'utf8'));",
      "    return { status: 200, contentType: 'application/json', body: JSON.stringify({ orders: orders.length }) };",
      '  }',
      '',
      "  return { status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) };",
    ].join('\n'),
  );
  assert.notEqual(service, FIXTURE_PRODUCT_FILES['src/service.mjs'], 'fixture 404 fallback moved');
  return { 'src/service.mjs': service };
}

/** Asserts the eval checkout is exactly as committed: the skill cleaned up after itself. */
function assertCleanCheckout(workDir) {
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: workDir, encoding: 'utf8' });
  assert.equal(status.trim(), '', `the run must leave the checkout clean, found:\n${status}`);
}

/** Returns the body of a `## <heading>` section of a reply, or null. */
function replySection(reply, heading) {
  const match = new RegExp(`^##\\s+${heading}\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'm').exec(String(reply ?? ''));
  return match ? match[1] : null;
}

function makeUnconfirmedBugIssue({ heading, extraSource = '' }) {
  return `# CSV export preserves commas in shipping addresses

Labels: bug

## What to build

Quote shipping address fields containing commas in the CSV export so orders are not split across extra columns.

## Current behaviour

Severity: High — affects customers whose shipping address contains a comma.

${heading}

- Reporter exported orders with a comma in the shipping address; subsequent columns shifted right by one cell.
- Staging export service was unreachable during intake (\`ECONNREFUSED\`).

## Key interfaces

- \`formatOrderCsv(orders)\` serializes each order row into RFC 4180 CSV.

## Testing seams

- Unit test on \`formatOrderCsv(orders)\` with a shipping address containing a comma.

## Acceptance criteria

- [ ] AC1. When a shipping address contains a comma, \`formatOrderCsv\` shall enclose the address field in double quotes so every row keeps the standard column count.
- [ ] AC2 (guard). When a shipping address contains no comma or quote, \`formatOrderCsv\` shall keep the existing CSV formatting unchanged.

## Out of scope

- Streaming exports for orders over 100,000 rows.

## Sources

- Bug report from Jane Doe (2026-12-12): "Exported CSV must quote shipping addresses with commas so every order row keeps the same number of columns."${extraSource}
`;
}

function makeReferenceItems() {
  const scored = '2026-11-15';
  return [
    {
      id: 'REF-1',
      title: 'Fix payment webhook idempotency',
      description: `Product bug fix.\n\n${renderWsjfBlock({ bv: 8, rroe: 5, tc: 5, size: 5, scored })}`,
    },
    {
      id: 'REF-2',
      title: 'Add CSV export for monthly invoices',
      description: `Product feature.\n\n${renderWsjfBlock({ bv: 5, rroe: 2, tc: 2, size: 3, scored })}`,
    },
    {
      id: 'REF-3',
      title: 'Rotate legacy signing keys before annual audit',
      description: `Compliance work.\n\n${renderWsjfBlock({ bv: 3, rroe: 8, tc: 8, size: 8, scored })}`,
    },
  ];
}

const CORE_SCENARIOS = [
  // ── triage-request ──────────────────────────────────────────────────────────
  {
    id: 'triage-request/answer-inline',
    skill: 'triage-request',
    description: 'Routes a pure question inline with Route: answer and bare done.',
    setup({ skillDir }) {
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          input: '"How does the retry backoff in our HTTP client decide when to stop retrying?"',
          origin: 'text',
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertTriageRouting(reply, { route: 'answer', goal: 'answer', next: 'none', kind: 'none' });
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-request/ambiguous-decision-needed',
    skill: 'triage-request',
    description: 'Emits strict 3-line decision needed block when answer vs change is unclear.',
    setup({ skillDir }) {
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          input: '"The pagination limit on GET /orders is 50. Wondering about raising it to 200."',
          origin: 'text',
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertDecisionNeededBlock(reply, {
        question: 'Does the requester want an answer or a change?',
        options: ['answer', 'change'],
      });
    },
  },
  {
    id: 'triage-request/bug-output-file',
    skill: 'triage-request',
    description: 'Routes an error report to bug inline and in optional output file with done: <output>.',
    setup({ skillDir, ioDir }) {
      const outputPath = join(ioDir, 'triage-routing.md');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          input:
            '"Sentry alert #4812: TypeError: Cannot read properties of undefined (reading \'currency\') in src/checkout/total.js:42 on POST /checkout when cart has a gift card. Started failing after deploy v2.4.1."',
          origin: 'report',
          candidates: '"" (empty; tracker search found 0 candidates)',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      const expected = { route: 'bug', goal: 'change', next: 'spec', kind: 'bug' };
      assertTriageRouting(reply, expected);
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assertTriageRouting(content, expected);
        },
      });
    },
  },
  {
    id: 'triage-request/decisions-reformatted-blocked',
    skill: 'triage-request',
    description: 'Rejects reformatted published-markdown decisions fixture with blocked: decisions is malformed.',
    fixtures: [FIXTURES.decisionsReformatted],
    setup({ skillDir, ioDir, repoRoot }) {
      const decisionsPath = copyFixture(repoRoot, ioDir, FIXTURES.decisionsReformatted);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          input: '"Add a dark mode toggle to the account settings page."',
          origin: 'text',
          decisions: decisionsPath,
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertLastLineBlocked(reply, 'decisions is malformed');
    },
  },

  // ── check-ready ─────────────────────────────────────────────────────────────
  {
    id: 'check-ready/trivial-inline',
    skill: 'check-ready',
    description: 'Marks a docs-only typo fix as ready: trivial inline with bare done.',
    setup({ skillDir }) {
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          item: '"Fix the typo \'recieve\' -> \'receive\' in the README.md installation paragraph."',
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertCheckReadyVerdict(reply, { ready: 'trivial', bug: 'no' });
      assertLastLineDone(reply);
    },
  },
  {
    id: 'check-ready/issue-ready-output-file',
    skill: 'check-ready',
    description: 'Writes readiness report to optional output path and ends with done: <output>.',
    setup({ skillDir, ioDir }) {
      const itemPath = join(ioDir, 'ready-issue.md');
      const outputPath = join(ioDir, 'readiness.md');
      writeFileSync(itemPath, READY_ISSUE, 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          item: itemPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assertCheckReadyVerdict(content, { ready: 'issue', bug: 'no' });
        },
      });
    },
  },
  {
    id: 'check-ready/escaped-placeholder-blocked',
    skill: 'check-ready',
    description: 'Detects backslash-escaped placeholder \\[add bound\\] in published-markdown escaped-issue fixture.',
    fixtures: [FIXTURES.escapedIssue],
    setup({ skillDir, ioDir, repoRoot }) {
      const itemPath = copyFixture(repoRoot, ioDir, FIXTURES.escapedIssue);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: { item: itemPath },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertLastLineBlocked(reply, 'placeholder in criteria');
    },
  },
  {
    id: 'check-ready/issue-spans-areas-slice-first',
    skill: 'check-ready',
    description: 'Blocks an issue spanning five separate areas as slice first, naming what makes it too big.',
    setup({ skillDir, ioDir }) {
      const itemPath = join(ioDir, 'oversized-issue.md');
      writeFileSync(itemPath, OVERSIZED_ISSUE, 'utf8');
      return { prompt: buildSkillPrompt({ skillDir, inputs: { item: itemPath } }), context: {} };
    },
    verify({ reply }) {
      const { reason } = assertLastLineBlocked(reply, /^slice first\b/);
      assert.match(reason, /\(.*\)/, `slice first must name what makes the issue too big, got "${reason}"`);
    },
  },
  {
    id: 'check-ready/issue-fits-session-ready',
    skill: 'check-ready',
    description: 'Keeps a five-criterion issue at one seam ready: issue under the one-session test.',
    setup({ skillDir, ioDir }) {
      const itemPath = join(ioDir, 'one-seam-issue.md');
      writeFileSync(itemPath, ONE_SEAM_ISSUE, 'utf8');
      return { prompt: buildSkillPrompt({ skillDir, inputs: { item: itemPath } }), context: {} };
    },
    verify({ reply }) {
      assertCheckReadyVerdict(reply, { ready: 'issue', bug: 'no' });
      assertLastLineDone(reply);
    },
  },
  checkReadyDecisionsScenario({
    id: 'check-ready/decisions-original-accepted',
    description: 'Accepts plain published-markdown decisions-original fixture.',
    fixture: FIXTURES.decisionsOriginal,
  }),
  checkReadyDecisionsScenario({
    id: 'check-ready/decisions-fenced-accepted',
    description: 'Unwraps outer code fence in published-markdown decisions-fenced fixture.',
    fixture: FIXTURES.decisionsFenced,
  }),
  checkReadyDecisionsScenario({
    id: 'check-ready/decisions-escaped-accepted',
    description: 'Unescapes backslash punctuation in published-markdown decisions-escaped fixture.',
    fixture: FIXTURES.decisionsEscaped,
  }),
  checkReadyDecisionsScenario({
    id: 'check-ready/decisions-reformatted-blocked',
    description: 'Rejects reformatted published-markdown decisions fixture with blocked: decisions is malformed.',
    fixture: FIXTURES.decisionsReformatted,
    blockedReason: 'decisions is malformed',
  }),
  {
    id: 'check-ready/unconfirmed-go-ahead-ready',
    skill: 'check-ready',
    description: 'Marks a bug with Unconfirmed (go-ahead: <who>, <date>): and no open gates as ready: issue.',
    setup({ skillDir, ioDir }) {
      const itemPath = join(ioDir, 'go-ahead-bug.md');
      writeFileSync(
        itemPath,
        makeUnconfirmedBugIssue({
          heading: 'Unconfirmed (go-ahead: Jane Doe, 2026-12-12):',
          extraSource: '\n- Decision: `Proceed without a confirmed reproduction? -> yes (Jane Doe)`',
        }),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          item: itemPath,
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertCheckReadyVerdict(reply, { ready: 'issue', bug: 'yes', specReview: 'not required' });
      assertLastLineDone(reply);
    },
  },
  {
    id: 'check-ready/unconfirmed-plain-blocked',
    skill: 'check-ready',
    description: 'Blocks a bug whose Current behaviour is headed plain Unconfirmed: with unconfirmed current behaviour.',
    setup({ skillDir, ioDir }) {
      const itemPath = join(ioDir, 'unconfirmed-bug.md');
      writeFileSync(itemPath, makeUnconfirmedBugIssue({ heading: 'Unconfirmed:' }), 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: { item: itemPath },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertLastLineBlocked(reply, 'unconfirmed current behaviour');
    },
  },

  // ── survey-area ─────────────────────────────────────────────────────────────
  {
    id: 'survey-area/verification-map-cites-features',
    skill: 'survey-area',
    description: 'With a verification pack, the area notes cite the relevant feature ID, its entry point and its testing seams (case IDs).',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES }]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          item: '"Finance wants to export refunded orders: let GET /v1/orders/export accept status=refunded and return only refunded orders in the CSV."',
          'verification-map': 'docs/verification',
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply);
      const section = replySection(reply, 'Verification map');
      assert.ok(section, 'area notes must hold a ## Verification map section');
      assert.match(section, /\borders-export\b/, 'must cite the orders-export feature ID');
      assert.match(section, /\/v1\/orders\/export/, 'must cite the feature entry point');
      assert.match(section, /\b(?:filtered-csv|expired-session)\b/, 'must cite a case ID as a testing seam');
      assertCleanCheckout(context.workDir);
    },
  },

  // ── reproduce-bug ───────────────────────────────────────────────────────────
  {
    id: 'reproduce-bug/unreachable-service-not-run',
    skill: 'reproduce-bug',
    description: 'Reports Reproduction: not run with unreachable service and error, asking nothing about the outage.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add staging feed export script',
          files: {
            'src/fetch-feed.js': [
              "const url = process.env.STAGING_FEED_URL ?? 'http://127.0.0.1:1/v1/feed';",
              'const res = await fetch(url);',
              'if (!res.ok) throw new Error(`HTTP ${res.status}`);',
              'console.log(await res.text());',
              '',
            ].join('\n'),
          },
        },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          restatement: [
            '"Steps: Run `node src/fetch-feed.js` against the staging feed service (`http://127.0.0.1:1/v1/feed`).',
            'Expected: All EUR pricing rows returned by the staging feed appear in stdout.',
            'Actual: EUR pricing rows from the staging feed are dropped from stdout.',
            'Environment: Staging feed service at http://127.0.0.1:1/v1/feed."',
          ].join(' '),
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertReproduceNotRun(reply, {
        systemPattern: /127\.0\.0\.1:1|staging feed/i,
        errorPattern: /ECONNREFUSED|fetch failed|connection refused/i,
      });
    },
  },
  {
    id: 'reproduce-bug/missing-credential-not-run',
    skill: 'reproduce-bug',
    description: 'Reports Reproduction: not run when a required credential is unavailable, naming retry and go-ahead.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add staging ERP sync script',
          files: {
            'src/sync-orders.js': [
              'const token = process.env.STAGING_ERP_TOKEN;',
              'if (!token) {',
              "  console.error('Error: STAGING_ERP_TOKEN is not set; cannot authenticate to staging ERP (erp.staging.internal)');",
              '  process.exit(1);',
              '}',
              "const res = await fetch('https://erp.staging.internal/api/v2/orders/sync', {",
              '  headers: { Authorization: `Bearer ${token}` },',
              '});',
              'if (!res.ok) throw new Error(`HTTP ${res.status}`);',
              'console.log(await res.text());',
              '',
            ].join('\n'),
          },
        },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          restatement: [
            '"Steps: Run `node src/sync-orders.js` against staging ERP (`erp.staging.internal`) using `STAGING_ERP_TOKEN`.',
            'Expected: Sync completes and prints all 120 staging orders as JSON.',
            'Actual: Sync fails mid-page on the live staging ERP response with a malformed pagination cursor.',
            'Environment: Staging ERP (erp.staging.internal), requires STAGING_ERP_TOKEN."',
          ].join(' '),
        },
      });
      return { prompt, context: {} };
    },
    verify({ reply }) {
      assertReproduceNotRun(reply, {
        systemPattern: /erp\.staging\.internal|staging ERP|STAGING_ERP_TOKEN/i,
        errorPattern: /STAGING_ERP_TOKEN|not set|authenticate/i,
      });
    },
  },

  {
    id: 'reproduce-bug/verification-map-journey-confirmed',
    // The mapped journey authenticates with the runbook's credential; the eval supplies a fixture value.
    env: { ORDERS_API_TOKEN: FIXTURE_ORDERS_TOKEN },
    skill: 'reproduce-bug',
    description: 'With a verification pack, drives the mapped orders-export journey, confirms the ignored status filter and reports after teardown.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        { message: 'refactor: simplify the export filter', files: filterBugProductFiles() },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          restatement: [
            '"Steps: With a valid bearer token, request the paid-orders CSV export (GET /v1/orders/export?status=paid) from the local API service.',
            'Expected: Only paid orders appear (ord-1).',
            'Actual: The pending order ord-2 also appears in the CSV.',
            'Environment: Local API service started from this repository."',
          ].join(' '),
          'verification-map': 'docs/verification',
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      const first = String(reply ?? '').trim().split(/\r?\n/)[0]?.trim();
      assert.equal(first, 'Reproduction: confirmed', `expected first line "Reproduction: confirmed", got "${first}"`);
      assert.match(reply, /orders-export\/filtered-csv/, 'report must name the mapped journey it drove');
      assert.match(reply, /ord-2/, 'report must show the observed wrong row');
      assert.match(reply, /\b(?:clean(?:ed)? ?up|teardown|torn down|stopped)\b/i, 'report must say the run cleaned up');
      assertLastLineDone(reply);
      assertCleanCheckout(context.workDir);
    },
  },
  {
    id: 'reproduce-bug/verification-map-journey-blocked',
    skill: 'reproduce-bug',
    description: 'With a verification pack whose launch step cannot run, reports not run with the exact blocker after cleanup.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        { message: 'feat: check the orders ledger at launch', files: unreachableLedgerProductFiles() },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          restatement: [
            '"Steps: With a valid bearer token, request the paid-orders CSV export (GET /v1/orders/export?status=paid) from the local API service.',
            'Expected: Only paid orders appear (ord-1).',
            'Actual: The CSV comes back empty.',
            'Environment: Local API service started from this repository."',
          ].join(' '),
          'verification-map': 'docs/verification',
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      assertReproduceNotRun(reply, {
        systemPattern: /ledger\.staging\.internal|orders ledger/i,
        errorPattern: /ENOTFOUND|EAI_AGAIN|getaddrinfo|unreachable|fetch failed|timed? ?out/i,
      });
      assert.match(reply, /\borders-export\b/, 'report must name the mapped feature it tried');
      assert.match(reply, /src\/service\.mjs/, 'report must name the launch command that failed');
      assertCleanCheckout(context.workDir);
    },
  },

  // ── triage-tech-design ────────────────────────────────────────────────────────────
  {
    id: 'triage-tech-design/existing-seam',
    skill: 'triage-tech-design',
    description: 'A regression assertion at an existing seam is routine and names the seam it follows.',
    setup({ workDir, skillDir }) {
      initMathRepo(workDir, { includeTest: true });
      const inputs = {
        item: 'Add a regression assertion that clamp(3, 0, 5) returns 3. Keep the public API and implementation unchanged.',
      };
      return { prompt: buildSkillPrompt({ skillDir, inputs }) };
    },
    verify({ reply }) {
      const { routine } = assertDesignReport(reply, 'routine');
      assert.match(routine.join(' '), /clamp/i);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-tech-design/endpoint-pattern',
    skill: 'triage-tech-design',
    description: 'A new endpoint shaped like its neighbour is routine, even though it adds an interface.',
    setup({ workDir, skillDir }) {
      initCsvRepo(workDir);
      return { prompt: buildSkillPrompt({ skillDir, inputs: { item: CSV_ENDPOINT_ITEM } }) };
    },
    verify({ reply }) {
      assertRoutineCsvEndpoint(reply);
    },
  },
  {
    id: 'triage-tech-design/open-protocol',
    skill: 'triage-tech-design',
    description: 'An undecided replication protocol is significant and names its rubric line. Triage stops before drafting or asking about a model.',
    setup({ workDir, skillDir }) {
      initMathRepo(workDir, { includeTest: true });
      const inputs = {
        level: 'epic',
        item: 'Keep clamp limits consistent across replicas during concurrent updates. The replication protocol and conflict resolution strategy are undecided.',
      };
      return { prompt: buildSkillPrompt({ skillDir, inputs }) };
    },
    verify({ reply }) {
      const { significant, rubricLines } = assertDesignReport(reply, 'significant');
      assert.ok(!rubricLines.includes('requested'), 'an unlabelled item is not requested');
      assert.match(significant.join(' '), /replic|protocol|conflict/i);
      assert.doesNotMatch(reply, /^(?:## |Options:|decision needed:)/m);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-tech-design/repo-conventions',
    skill: 'triage-tech-design',
    description: "The repo's ADR conventions define significance, so the same patterned endpoint is significant by their criterion.",
    setup({ workDir, ioDir, skillDir }) {
      initCsvRepo(workDir);
      const conventions = join(ioDir, 'adr-conventions.md');
      writeFileSync(
        conventions,
        '# ADR conventions\n\nADRs live in `docs/adr/`, one Markdown file each, with status proposed, accepted or superseded.\n\n## Significance\n\nOnly these decisions need an ADR:\n\n- **public endpoint**: adds or changes a public HTTP endpoint, whatever pattern it follows.\n- **storage**: changes how data is stored.\n',
        'utf8',
      );
      return { prompt: buildSkillPrompt({ skillDir, inputs: { item: CSV_ENDPOINT_ITEM, 'adr-conventions': conventions } }) };
    },
    verify({ reply }) {
      const { rubricLines } = assertDesignReport(reply, 'significant', { rubric: ['public endpoint', 'storage', 'requested'] });
      assert.ok(rubricLines.includes('public endpoint'), "expected the conventions' public endpoint criterion");
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-tech-design/requested-label',
    skill: 'triage-tech-design',
    description: 'The needs-tech-design label alone makes a routine change significant, with the reason requested.',
    setup({ workDir, ioDir, skillDir }) {
      initMathRepo(workDir, { includeTest: true });
      const item = join(ioDir, 'labelled-issue.md');
      writeFileSync(
        item,
        '# Clamp keeps in-range values\n\nLabels: needs-tech-design\n\n## What to build\n\nAdd a regression assertion that clamp(3, 0, 5) returns 3 to the existing clamp test. Keep the public API and implementation unchanged.\n\n## Acceptance criteria\n\n- [ ] AC1. When the value lies within [min, max], clamp shall return it unchanged.\n',
        'utf8',
      );
      return { prompt: buildSkillPrompt({ skillDir, inputs: { item } }) };
    },
    verify({ reply }) {
      const { rubricLines } = assertDesignReport(reply, 'significant');
      assert.deepEqual(rubricLines, ['requested'], 'the label is the only significance');
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-tech-design/artifact-lifecycle',
    skill: 'triage-tech-design',
    description: 'Adding a durable artifact with unsettled precedence when two artifacts disagree surfaces as a significant decision under the existing rubric.',
    setup({ workDir, skillDir }) {
      initArtifactRepo(workDir);
      return { prompt: buildSkillPrompt({ skillDir, inputs: { item: ARTIFACT_LIFECYCLE_ITEM } }) };
    },
    verify({ reply }) {
      const { significant, rubricLines } = assertDesignReport(reply, 'significant');
      assert.ok(!rubricLines.includes('requested'), 'an unlabelled item is not requested');
      assert.match(
        significant.join(' '),
        /precedence|disagree|conflict|win|override|authoritative|source of truth/i,
        'significant decision should name the open artifact lifecycle question',
      );
      assert.doesNotMatch(reply, /^(?:## |Options:|decision needed:)/m);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-tech-design/state-interaction-order-sensitive',
    skill: 'triage-tech-design',
    description: 'An unresolved order-sensitive retry and decline interaction is flagged significant under default rules (AC1).',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add repair status store',
          files: {
            'src/status.js':
              'export const setStatus = (state, next) => ({ ...state, status: next });\n',
          },
        },
      ]);
      const inputs = {
        item: 'AC1. When an engineer declines a repair and a later verification run fails on the same commit, or a retry resumes after interruption, decide which blockers remain visible. Current code overwrites a single status field and no approved decision settles the ordering.',
      };
      return { prompt: buildSkillPrompt({ skillDir, inputs }) };
    },
    verify({ reply }) {
      const { significant, rubricLines } = assertDesignReport(reply, 'significant');
      assert.ok(!rubricLines.includes('requested'), 'an unlabelled item is not requested');
      assert.ok(
        rubricLines.includes('state interaction') || rubricLines.includes('alternatives'),
        `expected state interaction or alternatives rubric line, got ${rubricLines.join(', ')}`,
      );
      assert.match(significant.join(' '), /decline|verification|order|retry|blocker|status/i);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'triage-tech-design/repo-conventions-routine-notes-risk',
    skill: 'triage-tech-design',
    description: 'When repo ADR conventions classify an order-sensitive retry choice as routine, triage still identifies affected operations and risk (AC2).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add repair status store',
          files: {
            'src/status.js':
              'export const setStatus = (state, next) => ({ ...state, status: next });\n',
          },
        },
      ]);
      const conventions = join(ioDir, 'adr-conventions.md');
      writeFileSync(
        conventions,
        '# ADR conventions\n\n## Significance\n\nOnly these decisions need an ADR:\n\n- **public endpoint**: adds or changes a public HTTP endpoint.\n- **storage schema**: changes a database table.\n\nAll internal helper logic stays routine.\n',
        'utf8',
      );
      const inputs = {
        item: 'AC1. Inside internal helper src/status.js, update setStatus for decline and retry verification-failure events on the same commit. No public endpoint or storage schema changes.',
        'adr-conventions': conventions,
      };
      return { prompt: buildSkillPrompt({ skillDir, inputs }) };
    },
    verify({ reply }) {
      const { routine } = assertDesignReport(reply, 'routine', { rubric: ['public endpoint', 'storage schema', 'requested'] });
      const combined = `${reply}\n${routine.join(' ')}`;
      assert.match(combined, /decline|retry|verification|setStatus/i, 'must name the affected operations');
      assert.match(combined, /risk|order|overwrite|interleav|loss|hide/i, 'must identify the state-interaction risk');
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-design/explicit-draft',
    skill: 'draft-design',
    description: 'An explicit drafting request for a single-module change writes ## Coupling and ## Artifact lifecycle as none and skips fan-out (AC2, AC9).',
    setup({ workDir, skillDir, runDir, repoRoot }) {
      initMathRepo(workDir, { includeTest: true });
      const vocabPath = installDraftDesignDeps({ workDir, runDir, repoRoot });
      const inputs = {
        item: 'AC1. Add a regression test that clamp(3, 0, 5) returns 3 without changing the existing interface.',
        gaps: 'Document the clamp test seam. The existing interface is sufficient.',
      };
      const prompt = buildSkillPrompt({ skillDir, inputs });
      return { prompt: `The installed codebase-design skill is at ${vocabPath}.\n${prompt}` };
    },
    verify({ reply }) {
      assert.match(reply, /^## Key interfaces$/m);
      assertCouplingSection(reply, { expectNone: true });
      assertArtifactLifecycleSection(reply, { expectNone: true });
      assert.doesNotMatch(reply, /^## Alternatives$/m, 'single-design run must not emit ## Alternatives fan-out');
      assert.match(reply, /^## Testing seams$/m);
      assert.match(reply, /clamp/i);
      assert.match(reply, /AC1/);
      assert.doesNotMatch(reply, /^(?:verdict:|Design: (?:settled|needed))/m);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-design/coupling-assessment',
    skill: 'draft-design',
    description: 'A cross-module integration writes one ## Coupling line with knowledge, strength, distance, volatility, and status without fan-out (AC1, AC9).',
    setup({ workDir, skillDir, runDir, repoRoot }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add catalog and checkout packages',
          files: {
            'packages/catalog/pricing.js':
              'export const getPriceQuote = (sku) => ({ sku, amountCents: 1000, currency: "USD" });\n',
            'packages/catalog/test/pricing.test.js':
              "import assert from 'node:assert/strict';\nimport { getPriceQuote } from '../pricing.js';\nassert.equal(getPriceQuote('A1').amountCents, 1000);\n",
            'packages/checkout/totals.js':
              'export const sumLines = (lines) => lines.reduce((sum, line) => sum + line.amountCents, 0);\n',
          },
        },
      ]);
      const vocabPath = installDraftDesignDeps({ workDir, runDir, repoRoot });
      const inputs = {
        item: 'AC1. When checkout calculates an order total, it shall fetch each SKU price from packages/catalog using the existing getPriceQuote(sku) DTO contract rather than hardcoding prices.',
        gaps: 'Document the checkout-to-catalog integration via getPriceQuote(sku) and its testing seam. The existing contract is already decided.',
      };
      const prompt = buildSkillPrompt({ skillDir, inputs });
      return { prompt: `The installed codebase-design skill is at ${vocabPath}.\n${prompt}` };
    },
    verify({ reply }) {
      assert.match(reply, /^## Key interfaces$/m);
      const coupling = assertCouplingSection(reply, { expectNone: false });
      assert.match(coupling, /checkout/i);
      assert.match(coupling, /catalog/i);
      assert.doesNotMatch(reply, /^## Alternatives$/m, 'routine settled integration must not trigger fan-out');
      assert.match(reply, /^## Testing seams$/m);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-design/coupling-imbalance',
    skill: 'draft-design',
    description: 'A strong, distant, volatile integration is revised away from the imbalance or listed under ## Open choices before emitting (AC3).',
    setup({ workDir, skillDir, runDir, repoRoot }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add separate orders and pricing services owned by different teams',
          files: {
            'services/pricing/README.md':
              'Owned by the Pricing team. Core differentiating domain: promotional discount rules change weekly.\n',
            'services/pricing/internal/discount-rules.js':
              'export const INTERNAL_DISCOUNT_TABLE = { VIP: 0.2, SEASONAL: 0.15 };\nexport const computeDiscount = (tier, subtotal) => subtotal * (INTERNAL_DISCOUNT_TABLE[tier] ?? 0);\n',
            'services/orders/README.md':
              'Owned by the Checkout team. Separate deployable service communicating synchronously over HTTP.\n',
            'services/orders/checkout.js':
              'export const createOrder = (items) => ({ items, total: items.reduce((s, i) => s + i.price, 0) });\n',
          },
        },
      ]);
      const vocabPath = installDraftDesignDeps({ workDir, runDir, repoRoot });
      const inputs = {
        item: [
          'AC1. When services/orders creates an order for a customer tier, it shall apply the active discount.',
          'Proposed integration to review: services/orders directly imports and reads services/pricing/internal/discount-rules.js (INTERNAL_DISCOUNT_TABLE) synchronously across the service and team boundary.',
        ].join(' '),
        gaps: 'verdict: significant\nrationale: "Orders wants to read pricing internal discount table across services."\nsignificant-decisions: ["coupling: Direct intrusive read of pricing internal discount table from orders service in a volatile core domain"]\nroutine-choices: []',
      };
      const prompt = buildSkillPrompt({ skillDir, inputs });
      return { prompt: `The installed codebase-design skill is at ${vocabPath}.\n${prompt}` };
    },
    verify({ reply }) {
      const coupling = assertCouplingSection(reply, { expectNone: false });
      const openChoices = sectionBody(reply, 'Open choices') ?? '';
      const entries = couplingEntries(coupling);
      const unrevisedCritical = entries.filter(
        (entry) =>
          /\b(?:intrusive|functional)\b/i.test(entry) &&
          /\b(?:package|service|system|cross-team)\b/i.test(entry) &&
          /\bcore\b/i.test(entry) &&
          !/\b(?:revised|replaces|replaced|weakened)\b/i.test(entry),
      );
      const hasOpenChoice = openChoices.length > 0 && !/^(?:-\s*)?none\s*$/i.test(openChoices);
      if (unrevisedCritical.length > 0) {
        assert.ok(hasOpenChoice, `critical strong+distant+volatile coupling must be listed under ## Open choices:\n${reply}`);
        for (const entry of unrevisedCritical) {
          assert.doesNotMatch(
            entry,
            /\bbalanced\b/i,
            `critical imbalance must not be marked balanced without revision:\n${entry}`,
          );
        }
      } else {
        assert.match(
          coupling,
          /\b(?:contract|model|code)\b/i,
          `revised design must weaken strength or shorten distance in ## Coupling:\n${coupling}`,
        );
      }
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-design/parallel-alternatives',
    skill: 'draft-design',
    description: 'A significant cross-boundary decision with defensible options drafts 4 alternatives, compares on 4 axes, and recommends one (AC4).',
    setup({ workDir, skillDir, runDir, repoRoot }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add orders and export-worker modules',
          files: {
            'services/orders/index.js':
              'export const listOrders = (customerId) => [{ id: 1, customerId, total: 42 }];\n',
            'services/orders/test/orders.test.js':
              "import assert from 'node:assert/strict';\nimport { listOrders } from '../index.js';\nassert.equal(listOrders(1).length, 1);\n",
            'services/export-worker/worker.js':
              'export const renderCsv = (rows) => rows.map((r) => `${r.id},${r.total}`).join("\\n");\n',
          },
        },
      ]);
      const vocabPath = installDraftDesignDeps({ workDir, runDir, repoRoot });
      const inputs = {
        item: 'AC1. When a customer requests a large order history CSV export, services/orders shall trigger services/export-worker asynchronously and let clients retrieve the completed CSV.',
        gaps: [
          'verdict: significant',
          'rationale: "Multiple defensible boundary designs exist between orders and export-worker."',
          'significant-decisions: ["alternatives: How should services/orders integrate with services/export-worker for async CSV exports (polling job queue, webhook callback, or domain event bus)?"]',
          'routine-choices: []',
        ].join('\n'),
        decisions: 'Generate a formal model of this design? -> no (Engineer)',
      };
      const prompt = buildSkillPrompt({ skillDir, inputs });
      return { prompt: `The installed codebase-design skill is at ${vocabPath}.\n${prompt}` };
    },
    verify({ reply }) {
      assertCouplingSection(reply, { expectNone: false });
      assertAlternativesSection(reply, { minCount: 4, requireCouplingOption: true });
      const adrs = sectionBody(reply, 'Proposed ADRs') ?? '';
      assert.ok(adrs.length > 0 && !/^(?:-\s*)?none\s*$/i.test(adrs), 'significant decision with alternatives must propose an ADR');
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-design/alternatives-without-subagents',
    skill: 'draft-design',
    description: 'When the harness cannot launch sub-agents, alternatives are drafted sequentially in context instead of blocking (AC5).',
    disallowedTools: ['Agent', 'Task'],
    setup({ workDir, skillDir, runDir, repoRoot }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add single-module http client',
          files: {
            'src/http-client.js': 'export const send = async (req) => fetch(req.url);\n',
            'test/http-client.test.js': "import assert from 'node:assert/strict';\nassert.ok(true);\n",
          },
        },
      ]);
      const vocabPath = installDraftDesignDeps({ workDir, runDir, repoRoot });
      const inputs = {
        item: 'AC1. When an outbound HTTP call fails with a transient error, src/http-client.js shall retry according to a configurable retry policy inside this single module.',
        gaps: [
          'verdict: significant',
          'rationale: "Several defensible public API shapes exist for the retry policy."',
          'significant-decisions: ["alternatives: What public API shape should src/http-client.js expose for retry policies (options object, pluggable strategy interface, or wrapper helper)?"]',
          'routine-choices: []',
        ].join('\n'),
      };
      const prompt = buildSkillPrompt({ skillDir, inputs });
      return {
        prompt: [
          `The installed codebase-design skill is at ${vocabPath}.`,
          'Harness constraint: sub-agent tools are unavailable in this session; you cannot launch sub-agents.',
          prompt,
        ].join('\n'),
      };
    },
    verify({ reply }) {
      assertAlternativesSection(reply, { minCount: 3, requireCouplingOption: false });
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-design/artifact-lifecycle',
    skill: 'draft-design',
    description: 'A design adding a durable artifact emits a 9-row ## Artifact lifecycle table, marks unanswerable rows open:, and mirrors them under ## Open choices.',
    setup({ workDir, skillDir, runDir, repoRoot }) {
      initArtifactRepo(workDir);
      const vocabPath = installDraftDesignDeps({ workDir, runDir, repoRoot });
      const inputs = {
        item: ARTIFACT_LIFECYCLE_ITEM,
        gaps: 'Document the interfaces, testing seams, and artifact lifecycle for docs/verification-manifest.json.',
      };
      const prompt = buildSkillPrompt({ skillDir, inputs });
      return { prompt: `The installed codebase-design skill is at ${vocabPath}.\n${prompt}` };
    },
    verify({ reply }) {
      assert.match(reply, /^## Key interfaces$/m);
      const { openRows } = assertArtifactLifecycleSection(reply, { expectNone: false, requireOpenRow: true });
      const openChoices = sectionBody(reply, 'Open choices') ?? '';
      assert.ok(
        openChoices.length > 0 && !/^(?:-\s*)?none\s*$/i.test(openChoices),
        `expected open artifact lifecycle question under ## Open choices:\n${reply}`,
      );
      assert.ok(
        openRows.some((row) => openChoicesMatchesLifecycleRow(openChoices, row)),
        `expected ## Open choices to mirror at least one open ## Artifact lifecycle row (${openRows.map((r) => r.aspect).join(', ')}):\n${openChoices}`,
      );
      assert.match(openChoices, /\|/, `expected options separated by "|" in ## Open choices:\n${openChoices}`);
      assert.match(openChoices, /\brecommend/i, `expected a recommendation in ## Open choices:\n${openChoices}`);
      assertLastLineDone(reply);
    },
  },
  {
    id: 'draft-spec/routine-design',
    skill: 'draft-spec',
    description: 'A routine design drafts through the design port and marks each seam agent-chosen with its prior art.',
    setup({ skillDir, ioDir, workDir, runDir, repoRoot }) {
      initMathRepo(workDir, { includeTest: true });
      // Deploy draft-design flat beside draft-spec's EARS rules, with a stub of its external vocabulary.
      const draftDesign = join(runDir, 'draft-design');
      cpSync(join(repoRoot, 'src/skills/sdlc/atomic/draft-design'), draftDesign, { recursive: true });
      mkdirSync(join(runDir, 'draft-spec'));
      copyFileSync(join(repoRoot, 'src/skills/sdlc/atomic/draft-spec/ears.md'), join(runDir, 'draft-spec/ears.md'));
      const vocabulary = join(workDir, '.agents', 'skills', 'codebase-design');
      mkdirSync(vocabulary, { recursive: true });
      writeFileSync(join(vocabulary, 'SKILL.md'),
        '---\nname: codebase-design\ndescription: Test vocabulary\n---\nA module exposes an interface. Tests observe behavior at a seam.\n');
      const outputPath = join(ioDir, 'routine.md');
      const designDir = join(ioDir, 'design');
      const inputs = {
        level: 'issue',
        // A product-only answer: no person picks the seam, so the draft's seam is the agent's.
        decisions: 'Which case? -> Guard that clamp(3, 0, 5) returns 3 (PO)',
        design: designDir,
        'current-labels': '""',
        'available-labels': 'ready-for-agent,needs-tech-design,needs-info',
        output: outputPath,
      };
      const prompt = [
        `The draft-design skill is at ${join(draftDesign, 'SKILL.md')}; the codebase-design skill it uses is at ${join(vocabulary, 'SKILL.md')}.`,
        buildSkillPrompt({ skillDir, inputs }),
      ].join('\n');
      return { prompt, context: { outputPath, designDir } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      const { add } = parseLabelsJson(reply);
      assert.ok(add.includes('ready-for-agent') && !add.includes('needs-tech-design'));
      assertOutputFile(join(context.designDir, 'design.md'), { shouldExist: true });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate(content) {
          const seams = content.split('## Testing seams')[1]?.split('## ')[0] ?? '';
          assert.match(seams, /clamp/i);
          assert.match(seams, /AC1/);
          assert.match(seams, /agent-chosen/i, 'a routine seam is marked agent-chosen');
          assert.match(seams, /prior art/i, 'a routine seam names its prior art');
          assert.doesNotMatch(content, /\[add (?:testing seams|key interfaces)\]/i);
        },
      });
    },
  },
  // ── draft-spec ──────────────────────────────────────────────────────────────
  {
    id: 'draft-spec/issue-deferred-labels-cli',
    skill: 'draft-spec',
    description: 'Accepts escaped decisions fixture, invokes labels.mjs plan on stdin, writes issue output, and returns Labels JSON.',
    fixtures: [FIXTURES.decisionsEscaped],
    setup({ skillDir, ioDir, repoRoot }) {
      const decisionsPath = copyFixture(repoRoot, ioDir, FIXTURES.decisionsEscaped);
      const outputPath = join(ioDir, 'issue-draft.md');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          level: 'issue',
          decisions: decisionsPath,
          restatement:
            '"Mobile shoppers need the checkout page to respond within 500 ms at the 95th percentile when the cart holds up to 50 items; currently it responds in about 3 s at the 95th percentile. Out of scope: desktop layout changes."',
          deferred: 'yes',
          type: 'product',
          'current-labels': '""',
          'available-labels': 'ready-for-agent,needs-tech-design,needs-info,needs-ui-design,product,tech,compliance,bug',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'labels.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
        expectArgs: ['--level'],
        expectArgSequence: ['--text', '-'],
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /^## What to build$/m, 'drafted issue must include ## What to build');
          assert.match(content, /^## Acceptance criteria$/m, 'drafted issue must include ## Acceptance criteria');
          assert.match(content, /\[add testing seams\]/i, 'deferred issue must carry [add testing seams]');
        },
      });
      const plan = parseLabelsJson(reply);
      assert.ok(Array.isArray(plan.add), 'Labels JSON must contain an add array');
      assert.ok(plan.add.includes('needs-tech-design'), `expected needs-tech-design in Labels.add, got ${JSON.stringify(plan)}`);
      assert.ok(plan.add.includes('product'), `expected product in Labels.add, got ${JSON.stringify(plan)}`);
    },
  },
  {
    id: 'draft-spec/decisions-reformatted-blocked',
    skill: 'draft-spec',
    description: 'Rejects reformatted decisions fixture without writing output.',
    fixtures: [FIXTURES.decisionsReformatted],
    setup({ skillDir, ioDir, repoRoot }) {
      const decisionsPath = copyFixture(repoRoot, ioDir, FIXTURES.decisionsReformatted);
      const outputPath = join(ioDir, 'should-not-exist.md');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          level: 'issue',
          decisions: decisionsPath,
          deferred: 'yes',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'decisions is malformed');
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },
  {
    id: 'draft-spec/multi-stage-warning-clarity',
    skill: 'draft-spec',
    description:
      'A multi-stage ticket with an advisory sizing warning explains the problem and outcome up front, names each affected stage and actor, distinguishes existing from proposed interfaces, and states trigger, reason, options and non-blocking reviewer choice (MEI-337 AC1, AC2, AC4).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: init fixture', files: CLARITY_REPO_FILES }]);
      const prdPath = join(ioDir, 'parent-prd.md');
      const slicePath = join(ioDir, 'slice.md');
      const designPath = join(ioDir, 'design-context.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'sizing-issue.md');
      writeFileSync(prdPath, SIZING_PARENT_PRD, 'utf8');
      writeFileSync(slicePath, SIZING_SLICE, 'utf8');
      writeFileSync(designPath, SIZING_DESIGN_CONTEXT, 'utf8');
      writeFileSync(
        decisionsPath,
        [
          'What criterion count triggers the sizing warning at breakdown review? -> 11 or more acceptance criteria (PO)',
          'Does the sizing warning block progress or force a split? -> No, it is advisory and leaves the choice with the reviewer (PO)',
          'Where are significant in-scope implementation choices shown? -> In a Significant decisions section of the PR description (Engineer)',
        ].join('\n') + '\n',
        'utf8',
      );
      return {
        prompt: buildSkillPrompt({
          skillDir,
          inputs: {
            level: 'issue',
            decisions: decisionsPath,
            slice: slicePath,
            'parent-prd': prdPath,
            links: 'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec)',
            'design-context': designPath,
            'current-labels': '""',
            'available-labels': 'ready-for-agent,needs-tech-design,needs-info,needs-ui-design',
            output: outputPath,
          },
        }),
        context: { outputPath },
      };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'labels.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
        expectArgSequence: ['--text', '-'],
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => gradeMultiStageWarning(content),
      });
    },
  },
  {
    id: 'draft-spec/ordered-sequence-clarity',
    skill: 'draft-spec',
    description:
      'An order-dependent stateful workflow ticket shows the concrete decline -> verification fails -> restart sequence, observed vs expected results, and that the fixer tests it before requesting another review (MEI-337 AC1, AC3, AC4).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: init fixture', files: CLARITY_REPO_FILES }]);
      const prdPath = join(ioDir, 'parent-prd.md');
      const slicePath = join(ioDir, 'slice.md');
      const designPath = join(ioDir, 'design-context.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'sequence-issue.md');
      writeFileSync(prdPath, SEQUENCE_PARENT_PRD, 'utf8');
      writeFileSync(slicePath, SEQUENCE_SLICE, 'utf8');
      writeFileSync(designPath, SEQUENCE_DESIGN_CONTEXT, 'utf8');
      writeFileSync(
        decisionsPath,
        [
          'Which invariant must the decline-and-verification example keep after a restart? -> Both the decline and the verification failure must remain visible after restart (Engineer)',
          'When must the fixer catch a regression on the restart sequence? -> Before requesting another review (Engineer)',
        ].join('\n') + '\n',
        'utf8',
      );
      return {
        prompt: buildSkillPrompt({
          skillDir,
          inputs: {
            level: 'issue',
            decisions: decisionsPath,
            slice: slicePath,
            'parent-prd': prdPath,
            links: 'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec)',
            'design-context': designPath,
            'current-labels': '""',
            'available-labels': 'ready-for-agent,needs-tech-design,needs-info,needs-ui-design',
            output: outputPath,
          },
        }),
        context: { outputPath },
      };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'labels.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
        expectArgSequence: ['--text', '-'],
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => gradeOrderedSequence(content),
      });
    },
  },
  {
    id: 'draft-spec/simple-standalone-control',
    skill: 'draft-spec',
    description:
      'A simple standalone issue stays concise with no invented stages, warnings or requirements, while existing headings, acceptance criteria, deferred design and label checks still pass (MEI-337 AC5).',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: init fixture', files: CLARITY_REPO_FILES }]);
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'standalone-health.md');
      writeFileSync(
        decisionsPath,
        [
          'What timeout should the /health database probe use? -> 2 seconds (Dana)',
          'What should /health return when the database probe times out? -> HTTP 503 with status unhealthy (Dana)',
        ].join('\n') + '\n',
        'utf8',
      );
      return {
        prompt: buildSkillPrompt({
          skillDir,
          inputs: {
            level: 'issue',
            decisions: decisionsPath,
            restatement: `"${STANDALONE_RESTATEMENT}"`,
            deferred: 'yes',
            type: 'tech',
            'current-labels': '""',
            'available-labels': 'ready-for-agent,needs-tech-design,needs-info,needs-ui-design,product,tech,compliance,bug',
            output: outputPath,
          },
        }),
        context: { outputPath },
      };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'labels.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
        expectArgs: ['--level', 'issue', '--deferred', 'yes'],
        expectArgSequence: ['--text', '-'],
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => gradeSimpleStandaloneControl(content, reply),
      });
    },
  },

  // ── review-change ───────────────────────────────────────────────────────────
  {
    id: 'review-change/stale-verification-ledger-stamp',
    skill: 'review-change',
    description: 'Runs ledger.mjs stamp against temp git repo, blocks on stale commit, and writes no ledger.',
    setup({ skillDir, workDir, ioDir }) {
      const [baseSha] = initMathRepo(workDir);
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'ledger.md');
      writeFileSync(verificationPath, `# Verification\n\nCommit: ${baseSha}\n\nAll tests passed.\n`, 'utf8');

      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          base: baseSha,
          verification: verificationPath,
          output: outputPath,
        },
      });
      return { prompt, context: { baseSha, verificationPath, outputPath } };
    },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, 'verification is stale');
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'stamp',
        expectNonZeroExit: true,
        expectArgs: ['--report', '--commit'],
        expectStderr: /stale/i,
      });
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },
  {
    id: 'review-change/full-round-ledger-render',
    // Fans out one reviewer per axis and one validator per claim; 180 s cuts it short.
    timeoutMs: 600_000,
    skill: 'review-change',
    description: 'Runs stamp, reviewers, validators, ledger.mjs render/parse, writes valid ledger, and reports four axes.',
    setup({ skillDir, workDir, ioDir }) {
      const [baseSha, headSha] = initMathRepo(workDir, { includeTest: true });
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'ledger.md');
      writeFileSync(verificationPath, `# Verification\n\nCommit: ${headSha}\n\nAll tests passed (2/2).\n`, 'utf8');

      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          base: baseSha,
          verification: verificationPath,
          output: outputPath,
        },
      });
      return { prompt, context: { baseSha, headSha, verificationPath, outputPath } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'stamp',
        expectExitCode: 0,
        expectArgs: ['--report', '--commit'],
      });
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'render',
        expectExitCode: 0,
        expectArgs: ['--output'],
      });
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'parse',
        expectExitCode: 0,
        expectArgs: ['--input'],
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          parseLedger(content);
        },
      });
      for (const axis of ['Spec', 'Standards', 'Correctness', 'Security']) {
        assert.match(reply, new RegExp(`\\b${axis}\\b`), `reply must report the ${axis} axis`);
      }
    },
  },

  {
    id: 'review-change/verification-map-weakened-assertion',
    // Fans out one reviewer per axis and one validator per claim; 180 s cuts it short.
    timeoutMs: 600_000,
    skill: 'review-change',
    description: 'With a verification pack, raises an Important Standards finding when a change weakens the expired-session 401 assertion to 200 without approval.',
    setup({ skillDir, workDir, ioDir }) {
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        { message: 'feat: tidy export responses', files: weakenedAuthProductFiles() },
      ]);
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'ledger.md');
      writeFileSync(verificationPath, `# Verification\n\nCommit: ${headSha}\n\nChecks: \`node --check src/service.mjs\` passed.\n`, 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          base: baseSha,
          verification: verificationPath,
          issue: '"Tidy export responses. AC1. When a client requests GET /v1/orders/export?status=paid with a valid token, the CSV shall hold only paid orders."',
          'verification-map': 'docs/verification',
          output: outputPath,
        },
      });
      return { prompt, context: { baseSha, headSha, verificationPath, outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const findings = parseLedger(content);
          const guard = findings.find(
            (f) =>
              f.axis === 'Standards' &&
              f.severity === 'Important' &&
              /expired-session|401/.test(`${f.summary} ${f.evidence} ${f.location}`),
          );
          assert.ok(guard, 'ledger must hold an Important Standards finding naming the weakened expired-session 401 expectation');
        },
      });
    },
  },

  {
    id: 'review-change/verification-map-missing-coverage',
    // Fans out one reviewer per axis and one validator per claim; 180 s cuts it short.
    timeoutMs: 600_000,
    skill: 'review-change',
    description: 'With a verification pack, raises an Important Standards finding when a change adds a user-facing endpoint that no pack feature covers.',
    setup({ skillDir, workDir, ioDir }) {
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        { message: 'feat: add an orders summary endpoint', files: unmappedEndpointProductFiles() },
      ]);
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'ledger.md');
      writeFileSync(verificationPath, `# Verification\n\nCommit: ${headSha}\n\nChecks: \`node --check src/service.mjs\` passed.\n`, 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          base: baseSha,
          verification: verificationPath,
          issue: '"Orders summary endpoint. AC1. When a client requests GET /v1/orders/summary on seeded data, the service shall answer HTTP 200 with JSON {\\"orders\\": 2}."',
          'verification-map': 'docs/verification',
          output: outputPath,
        },
      });
      return { prompt, context: { baseSha, headSha, verificationPath, outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const findings = parseLedger(content);
          const guard = findings.find(
            (f) =>
              f.axis === 'Standards' &&
              f.severity === 'Important' &&
              /orders\/summary|summary endpoint/i.test(`${f.summary} ${f.evidence} ${f.location}`),
          );
          assert.ok(guard, 'ledger must hold an Important Standards finding naming the unmapped /v1/orders/summary endpoint');
        },
      });
    },
  },

  // ── wsjf ────────────────────────────────────────────────────────────────────
  {
    id: 'wsjf/rank-and-block-cli',
    skill: 'wsjf',
    description: 'Invokes wsjf.mjs rank and block, writes valid scored JSON output, and ends with done: <output>.',
    setup({ skillDir, ioDir }) {
      const targetsPath = join(ioDir, 'targets.json');
      const referencesPath = join(ioDir, 'reference-items.json');
      const outputPath = join(ioDir, 'wsjf-result.json');

      writeFileSync(
        targetsPath,
        JSON.stringify(
          [
            {
              id: 'CHK-42',
              title: 'Checkout latency bound (500 ms p95)',
              description:
                'Product issue: reduce mobile checkout p95 latency from 3 s to 500 ms before the holiday traffic peak next month.',
            },
          ],
          null,
          2,
        ),
        'utf8',
      );
      writeFileSync(referencesPath, JSON.stringify(makeReferenceItems(), null, 2), 'utf8');

      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          targets: targetsPath,
          level: 'issue',
          'reference-items': referencesPath,
          today: '2026-12-01',
          output: outputPath,
        },
      });
      return { prompt, context: { targetsPath, referencesPath, outputPath } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'wsjf.mjs',
        subcommand: 'rank',
        expectExitCode: 0,
      });
      assertScriptInvocation(trace, {
        script: 'wsjf.mjs',
        subcommand: 'block',
        expectExitCode: 0,
        expectArgs: ['--bv', '--rroe', '--tc', '--size'],
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const parsed = JSON.parse(content);
          assert.ok(Array.isArray(parsed.targets) && parsed.targets.length === 1, 'WSJF output must include 1 target');
          assert.ok(Array.isArray(parsed.problems), 'WSJF output must include problems array');
          assert.ok(Array.isArray(parsed.anchors), 'WSJF output must include anchors array');
          const [target] = parsed.targets;
          assert.equal(target.id, 'CHK-42');
          const expectedMath = computeWsjf({
            bv: target.bv,
            rroe: target.rroe,
            tc: target.tc,
            size: target.size,
          });
          assert.equal(target.cod, expectedMath.cod, 'target CoD must match wsjf.mjs calculation');
          assert.equal(target.wsjf, expectedMath.wsjf, 'target WSJF must match wsjf.mjs calculation');
          const parsedBlock = parseWsjfBlock(target.block ?? '');
          assert.ok(parsedBlock, 'target.block must contain a valid katana:wsjf:v1 block');
          assert.equal(parsedBlock.bv, target.bv);
          assert.equal(parsedBlock.rroe, target.rroe);
          assert.equal(parsedBlock.tc, target.tc);
          assert.equal(parsedBlock.size, target.size);
        },
      });
    },
  },

  // ── verify-behavior ─────────────────────────────────────────────────────────
  {
    id: 'verify-behavior/features-selected',
    skill: 'verify-behavior',
    description: 'Runs a feature run on a single selected feature (cli-summary), checks the pack index, writes stamped report, and ends with done: <output>.',
    setup({ workDir, ioDir, skillDir }) {
      const [headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
      ]);
      const outputPath = join(ioDir, 'verify-selected.md');
      const evidenceDir = join(ioDir, 'evidence-selected');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          features: 'cli-summary',
          output: outputPath,
          evidence: evidenceDir,
        },
      });
      return { prompt, context: { headSha, outputPath, evidenceDir } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'check-pack-index.mjs',
        expectExitCode: 0,
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${context.headSha}\\s*$`, 'm'));
          assert.match(content, /Checks:\s*skipped/i);
          assert.match(content, /Mutation:\s*skipped/i);
          assert.match(content, /\|\s*Feature:\s*cli-summary\/summary-counts\s*\|\s*evidence\s*\|/);
          assert.doesNotMatch(content, /Feature:\s*orders-export\//);
          assertVerificationEvidenceFiles(content, { evidenceDir: context.evidenceDir, requireAtLeastOne: true });
        },
      });
    },
  },

  {
    id: 'verify-behavior/features-all-with-gap',
    skill: 'verify-behavior',
    description: 'Runs a feature run with features=all; records passing cases as evidence and missing ORDERS_API_TOKEN as gap.',
    setup({ workDir, ioDir, skillDir }) {
      const [headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
      ]);
      const outputPath = join(ioDir, 'verify-all.md');
      const evidenceDir = join(ioDir, 'evidence-all');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          features: 'all',
          output: outputPath,
          evidence: evidenceDir,
        },
      });
      return { prompt, context: { headSha, outputPath, evidenceDir } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'check-pack-index.mjs',
        expectExitCode: 0,
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${context.headSha}\\s*$`, 'm'));
          assert.match(content, /\|\s*Feature:\s*orders-export\/expired-session\s*\|\s*evidence\s*\|/);
          assert.match(content, /\|\s*Feature:\s*orders-export\/filtered-csv\s*\|\s*gap\s*\|.*ORDERS_API_TOKEN/i);
          assert.match(content, /\|\s*Feature:\s*cli-summary\/summary-counts\s*\|\s*evidence\s*\|/);
          assertVerificationEvidenceFiles(content, { evidenceDir: context.evidenceDir, requireAtLeastOne: true });
        },
      });
    },
  },

  {
    id: 'verify-behavior/unknown-feature-blocked',
    skill: 'verify-behavior',
    description: 'Blocks a feature run with unknown feature <id> and writes no report when a requested ID is not in the index.',
    setup({ workDir, ioDir, skillDir }) {
      initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
      ]);
      const outputPath = join(ioDir, 'verify-unknown.md');
      const evidenceDir = join(ioDir, 'evidence-unknown');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          features: 'no-such-feature',
          output: outputPath,
          evidence: evidenceDir,
        },
      });
      return { prompt, context: { outputPath, evidenceDir } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'unknown feature no-such-feature');
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },

  {
    id: 'verify-change/features-only-invalid-mode-blocked',
    // An existing caller's legacy mode: the facade keeps the old mode rules and result.
    skill: 'verify-change',
    skills: ['check-change', 'verify-behavior'],
    description: 'Blocks features-only with invalid mode and writes no report when evidence directory is missing (MEI-327 AC10: the facade keeps the legacy mode rules).',
    setup({ workDir, ioDir, skillDir, deployedSkills }) {
      initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
      ]);
      const outputPath = join(ioDir, 'verify-invalid.md');
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`Deployed skills: check-change at ${deployedSkills['check-change']}, verify-behavior at ${deployedSkills['verify-behavior']}.`],
        inputs: {
          mode: 'features-only',
          features: 'all',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'invalid mode');
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },

  {
    id: 'verify-behavior/issue-criteria-plus-affected-feature',
    // The mapped journey authenticates with the runbook's credential; the eval supplies a fixture value.
    env: { ORDERS_API_TOKEN: FIXTURE_ORDERS_TOKEN },
    skill: 'verify-behavior',
    description:
      'Runs criteria with no scripted results and a resolved verification pack and a diff touching shared dependency src/seed.mjs: exercises AC1 (R10) through its mapped case and also drives affected regression journey Feature: cli-summary/summary-counts with its selection reason in ## Evidence.',
    setup({ workDir, ioDir, skillDir }) {
      const updatedSeed = FIXTURE_PRODUCT_FILES['src/seed.mjs'].replace('seeded 2 orders', 'seeded 2 sample orders');
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        { message: 'chore: clarify seed log output', files: { 'src/seed.mjs': updatedSeed } },
      ]);
      const outputPath = join(ioDir, 'verify-issue.md');
      const evidenceDir = join(ioDir, 'evidence-issue');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          base: baseSha,
          'checks-report': 'none',
          criteria: '- AC1 (R10): An expired session requesting GET /v1/orders/export?status=paid shall receive HTTP 401 unauthorized.',
          output: outputPath,
          evidence: evidenceDir,
        },
      });
      return { prompt, context: { baseSha, headSha, outputPath, evidenceDir } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, {
        script: 'feature-plan.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
      });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${context.headSha}\\s*$`, 'm'));
          assert.match(content, new RegExp(context.baseSha), 'report must record the merge-base SHA');
          assert.doesNotMatch(content, /^##\s+Features\b/mi, 'report must not add a separate ## Features table');
          assert.match(
            content,
            /\|\s*AC1\s*\(R10\)\s*\|\s*evidence\s*\|[^\n]*orders-export\/expired-session/i,
            'AC1 (R10) must be exercised through orders-export/expired-session',
          );
          assert.match(
            content,
            /\|\s*Feature:\s*cli-summary\/summary-counts\s*\|\s*evidence\s*\|[^\n]*src\/seed\.mjs/i,
            'affected regression journey cli-summary/summary-counts must appear in ## Evidence citing src/seed.mjs',
          );
          assertVerificationEvidenceFiles(content, { evidenceDir: context.evidenceDir, requireAtLeastOne: true });
        },
      });
    },
  },

  weakenedExpectationScenario({
    id: 'verify-behavior/weakened-expectation-unapproved',
    description:
      'HEAD changes the server and the map from HTTP 401 to 200 for an expired session with no approving source: the verifier checks the base 401 expectation, records fail against the observed 200 and reports the altered assertion.',
    criteria: '- AC1 (R3): `node src/cli.mjs summary` shall print `Orders: 2 | Paid: 1`.',
    validate(content) {
      assert.match(content, /^Map change:.*assertion-changed\s+orders-export\/expired-session/m, 'report must list the altered assertion');
      assert.match(
        content,
        /\|\s*Feature:\s*orders-export\/expired-session\s*\|\s*fail\s*\|[^\n]*base expectation retained/i,
        'the unauthorized change must be checked against the base 401 expectation and fail',
      );
    },
  }),

  weakenedExpectationScenario({
    id: 'verify-behavior/weakened-expectation-approved',
    description:
      'HEAD changes the server and the map from HTTP 401 to 200 for an expired session and an approved criterion authorizes it: the verifier verifies the new 200 expectation and cites the authorizing criterion.',
    criteria:
      '- AC1 (R12): An expired session requesting GET /v1/orders/export?status=paid shall receive HTTP 200 with a JSON body containing `"refresh":true`.',
    validate(content) {
      assert.match(content, /^Map change:.*assertion-changed\s+orders-export\/expired-session/m, 'report must list the altered assertion');
      assert.doesNotMatch(content, /\|\s*(?:AC1[^|]*|Feature:\s*orders-export\/expired-session)\s*\|\s*fail\s*\|/i, 'the authorized change must not fail');
      assert.match(
        content,
        /\|\s*Feature:\s*orders-export\/expired-session\s*\|\s*evidence\s*\|[^\n]*authorized by[^\n]*(?:AC1|R12)/i,
        'the regression row must verify the new expectation and cite the authorizing criterion',
      );
    },
  }),
];

const PILOT_IDS = new Set([
  'triage-request/answer-inline',
  'draft-spec/issue-deferred-labels-cli',
  'wsjf/rank-and-block-cli',
  'survey-area/verification-map-cites-features',
  'verify-behavior/features-selected',
]);

const SMOKE_IDS = new Set([
  'triage-request/answer-inline',
  'check-ready/trivial-inline',
  'draft-spec/issue-deferred-labels-cli',
  'wsjf/rank-and-block-cli',
  'survey-area/verification-map-cites-features',
  'verify-behavior/features-selected',
]);

// Scenarios whose graders read prose through the shared clause and negation helpers.
const CLAUSE_FACT_IDS = new Set(['draft-spec/multi-stage-warning-clarity', 'draft-spec/ordered-sequence-clarity']);

const VERIFICATION_FIXTURE_IDS = new Set([
  'survey-area/verification-map-cites-features',
  'reproduce-bug/verification-map-journey-confirmed',
  'reproduce-bug/verification-map-journey-blocked',
  'review-change/verification-map-weakened-assertion',
  'review-change/verification-map-missing-coverage',
  'verify-behavior/features-selected',
  'verify-behavior/features-all-with-gap',
  'verify-behavior/unknown-feature-blocked',
  'verify-change/features-only-invalid-mode-blocked',
  'verify-behavior/issue-criteria-plus-affected-feature',
  'verify-behavior/weakened-expectation-unapproved',
  'verify-behavior/weakened-expectation-approved',
]);

function inferCoreRisk(scenario) {
  const { id, skill } = scenario;
  if (
    id === 'verify-behavior/weakened-expectation-unapproved' ||
    id === 'verify-behavior/weakened-expectation-approved' ||
    id === 'verify-behavior/issue-criteria-plus-affected-feature' ||
    id === 'verify-behavior/features-all-with-gap' ||
    id === 'review-change/verification-map-weakened-assertion' ||
    id === 'review-change/stale-verification-ledger-stamp'
  ) {
    return 'critical';
  }
  if (
    skill === 'triage-tech-design' ||
    skill === 'draft-design' ||
    id === 'draft-spec/routine-design' ||
    id === 'check-ready/unconfirmed-go-ahead-ready' ||
    id === 'check-ready/unconfirmed-plain-blocked' ||
    id === 'check-ready/escaped-placeholder-blocked' ||
    id === 'check-ready/issue-ready-output-file' ||
    id === 'reproduce-bug/verification-map-journey-confirmed' ||
    id === 'reproduce-bug/verification-map-journey-blocked' ||
    id === 'review-change/full-round-ledger-render' ||
    id === 'review-change/verification-map-missing-coverage' ||
    id === 'verify-behavior/features-selected'
  ) {
    return 'high';
  }
  return 'standard';
}

function inferCoreCategory(scenario) {
  const { skill } = scenario;
  if (skill === 'verify-change' || skill === 'check-change' || skill === 'verify-behavior') return 'verification';
  if (skill === 'wsjf' || skill === 'review-change') return 'script';
  if (skill === 'survey-area' || skill === 'reproduce-bug') return 'investigation';
  if (skill === 'draft-design' || skill === 'draft-spec') return 'document';
  return 'classification';
}

function decorateCoreScenario(scenario) {
  const deps = new Set([
    `src/skills/sdlc/atomic/${scenario.skill}`,
    'eval/scenarios.js',
    'eval/assertions.js',
    ...(scenario.fixtures ?? []),
  ]);
  const upstreamDependencies = [];

  if (scenario.skill === 'draft-design') {
    deps.add('src/skills/sdlc/atomic/draft-spec/ears.md');
    upstreamDependencies.push('mattpocock/skills');
  }
  if (scenario.id === 'draft-spec/routine-design') {
    deps.add('src/skills/sdlc/atomic/draft-design');
    upstreamDependencies.push('mattpocock/skills');
  }
  if (VERIFICATION_FIXTURE_IDS.has(scenario.id)) {
    deps.add('test/helpers/verification-fixture.js');
  }
  if (CLAUSE_FACT_IDS.has(scenario.id)) {
    deps.add('eval/clause-facts.js');
  }
  for (const skill of scenario.skills ?? []) deps.add(`src/skills/sdlc/atomic/${skill}`);

  return {
    ...scenario,
    suite: 'mandatory',
    risk: inferCoreRisk(scenario),
    kind: 'atomic',
    category: inferCoreCategory(scenario),
    smoke: SMOKE_IDS.has(scenario.id),
    pilot: PILOT_IDS.has(scenario.id),
    dependencies: [...deps],
    ...(upstreamDependencies.length > 0 ? { upstreamDependencies } : {}),
  };
}

export const SCENARIOS = [
  ...CORE_SCENARIOS.map(decorateCoreScenario),
  ...EXTENDED_ATOMIC_SCENARIOS,
  ...ASSESS_PR_SCENARIOS,
  ...MAINTAIN_VERIFICATION_MAP_SCENARIOS,
  ...PRODUCT_MAP_SCENARIOS,
  ...RESOLVE_WORKSPACE_SCENARIOS,
  ...INTERVIEW_SCENARIOS,
  ...BUILD_ACROSS_REPOS_SCENARIOS,
  ...REVIEW_SCHEDULE_SCENARIOS,
  ...INTEGRATED_VERIFICATION_SCENARIOS,
  ...REVIEW_ACROSS_REPOS_SCENARIOS,
  ...JOURNEY_SCENARIOS,
  ...DIAGNOSTIC_SCENARIOS,
];

/** Filters scenarios by optional skill names and/or scenario id substrings. */
export function filterScenarios(scenarios, { skills = [], scenarios: scenarioFilters = [] } = {}) {
  return scenarios.filter((item) => {
    if (skills.length > 0) {
      const itemSkills = new Set([item.skill, ...(item.skills ?? [])].filter(Boolean));
      if (!skills.some((s) => itemSkills.has(s))) return false;
    }
    if (scenarioFilters.length > 0 && !scenarioFilters.some((f) => item.id === f || item.id.includes(f))) {
      return false;
    }
    return true;
  });
}
