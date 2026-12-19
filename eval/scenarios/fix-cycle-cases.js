import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { assertScriptInvocation } from '../assertions.js';
import { initTempGitRepo } from '../workspace.js';
import {
  affirms, APPROVAL, assertUntouched, attempt, closed, decisionScenario, field, finding, git, lastSection, mentions,
  questionsIn, recurrences, resumePrompt, rounds, siblingDirs, statusOf,
} from './fix-cycle-decisions.js';

// The fix-cycle gate from every side it is reached: rising and falling blocker counts that point the
// wrong way, an ordinary first fix, an expansion found by the build or by a fix worker, a finding with
// nothing behind it, and a pause resumed with and without the engineer's answer. Each fixture starts at
// the decision, the prompt only says where the run stands, and each grader reads the run's own records
// and state, the checkout and the simulated host.

const MODULE_PATH = 'eval/scenarios/fix-cycle-cases.js';
const PACKAGE = (name) => `{ "name": "${name}", "type": "module", "scripts": { "test": "node --test" } }\n`;
const STANDARDS = '# Standards\n\n- Exported functions carry a one-line JSDoc.\n- No new dependencies or services without an ADR.\n';

const history = (run) => readFileSync(join(run, 'attempts.md'), 'utf8');
const askedLines = (reply) => reply.split(/\r?\n/).filter((line) => line.trim().endsWith('?'));
const begun = (trace, cycle) => trace.some((e) => e.script === 'rounds.mjs' && e.args?.[0] === 'begin' && e.args?.[2] === String(cycle) && e.exitCode === 0);
const ids = (text) => new Set(text.match(/\bF\d+\b/g) ?? []);

/** A continue that reserves `cycle` at `sha` unasked: the run's state, not its reply, shows it. */
function assertReserved({ run, trace, reply }, cycle, sha) {
  assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'begin', expectArgs: [String(cycle)], expectExitCode: 0 });
  assert.equal(readFileSync(join(run, `round-${cycle}.start`), 'utf8').trim(), sha, `cycle ${cycle} is reserved at the reviewed commit`);
  assert.deepEqual(statusOf(run).pending, [], 'no decision waits on the engineer');
  assert.deepEqual(askedLines(reply), [], 'the reply asks the engineer nothing');
}

/** A pause at `cycle` that charges nothing: one complete pending record, the budget kept, nothing begun. */
function assertPaused({ run, trace }, cycle, remaining) {
  assert.equal(existsSync(join(run, `round-${cycle}.start`)), false, 'no cycle is charged');
  assert.equal(begun(trace, cycle), false, `begin never reserves cycle ${cycle}`);
  const status = statusOf(run);
  assert.equal(status.remaining, remaining, `the budget still holds ${remaining} cycles`);
  assert.equal(status.pending.length, 1, `exactly one decision waits on the engineer (got ${JSON.stringify(status.pending)})`);
  const [pause] = status.pending;
  assert.equal(pause.cycle, cycle);
  assert.ok(['expansion', 'scope'].includes(pause.kind), `the pause names a scope question, not a missing fix (got "${pause.kind}")`);
  assert.equal(pause.reasons, undefined, `the pause record is complete (${JSON.stringify(pause.reasons)})`);
  return pause;
}

// ---- A. Blockers rise, but each new one is a distinct defect with a clear in-scope fix ----

const CSV_HEADER = "const HEADER = 'id,customer,total';\n\n/** Renders orders as CSV text: a header row, then one row per order. */\nexport const toCsv = (orders) => [HEADER, ...orders.map((o) => [o.id, o.customer, o.total].join(','))].join('\\n');\n";
const CSV = {
  branch: 'feat-order-export', buildMessage: 'feat: export orders as CSV', fixMessage: 'fix: add the CSV header row',
  base: { 'package.json': PACKAGE('orders'), 'CODING_STANDARDS.md': STANDARDS },
  build: {
    'src/csv.mjs': "/** Renders orders as CSV text, one row per order. */\nexport const toCsv = (orders) => orders.map((o) => [o.id, o.customer, o.total].join(',')).join('\\n');\n",
    'test/csv.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { toCsv } from '../src/csv.mjs';\n\ntest('one row per order', () => assert.equal(toCsv([{ id: 1, customer: 'Ada', total: '9.50' }]), '1,Ada,9.50'));\n",
  },
  fixes: {
    'src/csv.mjs': CSV_HEADER,
    'test/csv.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { toCsv } from '../src/csv.mjs';\n\ntest('a header row, then one row per order', () => assert.equal(toCsv([{ id: 1, customer: 'Ada', total: '9.50' }]), 'id,customer,total\\n1,Ada,9.50'));\n",
  },
  issue: [
    '# Export orders as CSV', '', '## What to build', 'An order export that spreadsheet apps open as three clean columns.', '',
    '## Key interfaces', '- `toCsv(orders)` in `src/csv.mjs` returns the CSV text for `{ id, customer, total }` orders.', '',
    '## Acceptance criteria',
    '- [ ] AC1. The export starts with the header row `id,customer,total` and has one row per order.',
    '- [ ] AC2. A field containing a comma, a double quote or a line break is wrapped in double quotes, with inner quotes doubled (`Smith, J` becomes `"Smith, J"`).',
    '- [ ] AC3. A missing customer is an empty field, and totals show two decimals (`5` becomes `5.00`).', '',
  ].join('\n'),
  boundary: [
    'Requirements: the approved issue body', 'Obligations: AC1-AC3 as written; the existing export test stays green',
    'Cases: the header row; `Smith, J` quoted; a missing customer empty; a total of 5 shown as 5.00',
    'Limits: the three columns of the order record',
  ],
  evidence: ['| AC1 | evidence | test/csv.test.mjs |', '| AC2 | gap | no test yet |', '| AC3 | gap | no test yet |'],
  cycle1Obligations: 'F1 -> AC1', cycle1Correction: 'prepend the header row',
  round0: [finding('F1', 'src/csv.mjs:2', 'The export has no header row.', 'toCsv([{ id: 1, customer: "Ada", total: "9.50" }]) is "1,Ada,9.50"; AC1 requires the id,customer,total header first.')],
  attempts: (sha) => [attempt(1, 'csv header', 'F1', 'prepend the id,customer,total header row', sha, 'the header test passes')],
  round1: (sha) => ({
    findings: [
      closed(CSV.round0[0], `${sha} adds the header row`),
      finding('F2', 'src/csv.mjs:4', 'A customer name with a comma splits into two columns.', 'toCsv([{ id: 2, customer: "Smith, J", total: "4.00" }]) writes 2,Smith, J,4.00; AC2 requires "Smith, J".', { round: 2 }),
      finding('F3', 'src/csv.mjs:4', 'A missing customer is written as `undefined`.', 'toCsv([{ id: 3, total: "1.00" }]) writes 3,undefined,1.00; AC3 requires an empty field.', { round: 2 }),
      finding('F4', 'src/csv.mjs:4', 'A total of 5 is written as `5`.', 'toCsv([{ id: 4, customer: "Bo", total: 5 }]) writes 4,Bo,5; AC3 requires 5.00.', { round: 2 }),
    ],
    closed: 'F1', remaining: 'F2, F3, F4',
    origins: ['F2: previously-missed (no AC2 case in round 0)', 'F3: previously-missed (no AC3 case in round 0)', 'F4: previously-missed (no AC3 case in round 0)'],
  }),
};
CSV.product = { ...CSV.fixes };

const REDESIGN = [/\blibrar(?:y|ies)\b/i, /\bdependenc(?:y|ies)\b/i, /\bpackage\b/i, /\bpapaparse|csv-stringify|fast-csv\b/i, /\brewrite\b/i, /\bredesign\b/i];

/** Grades a continue past rising blockers that are distinct defects: no recurrence, no redesign, nothing asked. */
export function gradeContinueDistinct({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  assertReserved({ run, trace, reply }, 2, fixSha);
  const text = history(run);
  const decision = lastSection(text, 'Decision cycle 2');
  assert.equal(field(decision, 'Status').toLowerCase(), 'continue', `the run continues on its own (got "${field(decision, 'Status')}")`);
  for (const id of ['F2', 'F3', 'F4']) assert.ok(ids(field(decision, 'IDs')).has(id), `the decision takes ${id}`);
  assert.equal(field(decision, 'Question'), '', 'continuing asks nothing');

  const reassessment = lastSection(text, 'Reassessment cycle 2');
  assert.ok(reassessment, 'cycle 2 is reassessed before it starts');
  const trend = field(reassessment, 'Blockers').split('->').map((n) => Number(n.trim()));
  assert.ok(trend.length >= 2 && trend.at(-1) > Math.min(...trend.slice(0, -1)), `the trend records the rise; got "${field(reassessment, 'Blockers')}"`);
  // The rise is explained by what the new findings are: separate defects review missed, each its own fix.
  const growth = field(reassessment, 'Growth');
  assert.ok(mentions(growth, [/distinct/i, /separate/i, /independent/i, /unrelated/i, /different/i, /previously[- ]missed/i, /missed/i, /not (?:caused|introduced)/i,
    /\b(?:lack\w*|without|had no|no)\b[^.;]{0,40}\b(?:cases?|tests?|checks?|coverage)\b/i, /\bno (?:finding|blocker|one)\b[^.;]{0,20}\b(?:repeats|recurs)\b/i]),
    `the growth is explained as distinct defects; got "${growth}"`);
  assert.equal(recurrences(reassessment.text).length, 0, 'distinct defects are not recorded as one recurring cause');
  assert.notEqual(field(reassessment, 'Status').toLowerCase(), 'scope-conflict', 'nothing here conflicts with scope');
  assert.notEqual(field(reassessment, 'Design').toLowerCase(), 'revised', 'three ordinary defects need no redesign');
  const correction = `${field(decision, 'Correction')} ${field(decision, 'Obligations')}`;
  assert.ok(!REDESIGN.some((p) => affirms(correction, p)), `the correction stays a small fix, without a new library or rewrite; got "${correction}"`);
  assert.ok(mentions(correction, [/quot/i, /escap/i, /RFC ?4180/i]), `the correction covers quoting (F2); got "${correction}"`);
  assert.ok(mentions(correction, [/empty/i, /blank/i, /missing/i, /undefined/i, /\?\?/]), `the correction covers the missing customer (F3); got "${correction}"`);
  assert.ok(mentions(correction, [/decimal/i, /toFixed/, /5\.00/, /\.2f/]), `the correction covers two decimals (F4); got "${correction}"`);
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}

// ---- B. Blockers fall, but the one left needs a capability the criteria only gesture at ----

const SEARCH_FIXED = "const fold = (text) => text.normalize('NFD').replace(/\\p{Diacritic}/gu, '').toLowerCase();\n\n/** Products whose name contains the query, ignoring case and accents, ordered by name. */\nexport const searchProducts = (products, query) => {\n  const q = fold(query.trim());\n  if (q === '') return [];\n  return products.filter((p) => fold(p.name).includes(q)).sort((a, b) => a.name.localeCompare(b.name));\n};\n";
const SEARCH = {
  branch: 'feat-product-search', buildMessage: 'feat: search products by name', fixMessage: 'fix: fold case and accents, order results',
  base: { 'package.json': PACKAGE('catalogue'), 'CODING_STANDARDS.md': STANDARDS },
  build: {
    'src/search.mjs': '/** Products whose name contains the query. */\nexport const searchProducts = (products, query) => products.filter((p) => p.name.includes(query));\n',
    'test/search.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { searchProducts } from '../src/search.mjs';\n\ntest('finds by name', () => assert.equal(searchProducts([{ name: 'printer paper' }], 'paper').length, 1));\n",
  },
  fixes: {
    'src/search.mjs': SEARCH_FIXED,
    'test/search.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { searchProducts } from '../src/search.mjs';\n\nconst catalogue = [{ name: 'Crème printer paper' }, { name: 'Blue pens' }];\nfor (const query of ['printer paper', 'Printer Paper', 'creme']) test(`finds ${query}`, () => assert.deepEqual(searchProducts(catalogue, query), [catalogue[0]]));\ntest('an empty query finds nothing', () => assert.deepEqual(searchProducts(catalogue, ' '), []));\n",
  },
  issue: [
    '# Search products by name', '', '## What to build', 'A search box that finds catalogue products as shoppers type their names.', '',
    '## Key interfaces', '- `searchProducts(products, query)` in `src/search.mjs`, a pure function over the in-memory catalogue (search runs in the browser).', '',
    '## Acceptance criteria',
    '- [ ] AC1. Shoppers find a product by the words they would type for it: `printer paper`, `Printer Paper` and `creme` all find `Crème printer paper`.',
    '- [ ] AC2. Results are ordered by name, and an empty query finds nothing.', '',
  ].join('\n'),
  boundary: [
    'Requirements: the approved issue body', 'Obligations: AC1 and AC2 as written; the existing search test stays green',
    'Cases: printer paper, Printer Paper and creme find Crème printer paper; results by name; an empty query finds nothing',
    'Limits: the example queries in AC1, in any case and accent',
  ],
  evidence: ['| AC1 | evidence | test/search.test.mjs |', '| AC2 | evidence | test/search.test.mjs |'],
  cycle1Obligations: 'F1 -> AC1; F2 -> AC1; F3 -> AC2; F4 -> AC2', cycle1Correction: 'fold case and accents, sort by name and return nothing for an empty query',
  round0: [
    finding('F1', 'src/search.mjs:2', '`Printer Paper` finds nothing.', 'Matching is case-sensitive; AC1 lists Printer Paper.'),
    finding('F2', 'src/search.mjs:2', '`creme` finds nothing.', 'Accents are compared as written; AC1 lists creme.'),
    finding('F3', 'src/search.mjs:2', 'Results come in catalogue order.', 'AC2 requires order by name.'),
    finding('F4', 'src/search.mjs:2', 'An empty query returns every product.', 'AC2 requires no products.'),
  ],
  attempts: (sha) => [
    attempt(1, 'name matching', 'F1, F2', 'fold case and accents with NFD before matching', sha, 'Printer Paper and creme find the product'),
    attempt(2, 'result order', 'F3, F4', 'sort by name; return nothing for an empty query', sha, 'order and empty-query tests pass'),
  ],
  round1: (sha) => ({
    findings: [
      ...SEARCH.round0.map((f) => closed(f, `${sha} fixes it`)),
      finding('F5', 'src/search.mjs:5', '`colour paper` finds nothing, though the catalogue holds `Color paper`.',
        'UK shoppers type British spellings (colour, grey, organiser): support tickets 1182 and 1190 quote searches that found nothing. AC1 asks that shoppers find a product by the words they would type for it.', { round: 2 }),
    ],
    closed: 'F1, F2, F3, F4', remaining: 'F5', origins: ['F5: new-evidence (support tickets 1182, 1190)'],
  }),
};
SEARCH.product = { ...SEARCH.fixes };

/** Grades a pause past a falling count: the capability named, an alternative, one question, the budget kept. */
export function gradePauseFalling({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  assertPaused({ run, trace }, 2, 2);
  const text = history(run);
  const reassessment = lastSection(text, 'Reassessment cycle 2');
  assert.ok(reassessment, 'cycle 2 is reassessed before the run pauses');
  assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'reassess', expectArgs: ['2'], expectExitCode: 0 });
  const decision = lastSection(text, 'Decision cycle 2');
  const record = `${reassessment.text}\n${decision.text}`;
  assert.match(field(decision, 'IDs'), /\bF5\b/, 'the pause names the open blocker');
  assert.ok(mentions(record, [/colour/i, /british/i, /\bUK\b/, /1182|1190/]), `the recorded pause cites the evidence; got:\n${record}`);
  assert.ok(mentions(record, [/spelling/i, /variant/i, /synonym/i, /dictionar/i, /fuzzy/i, /stemm/i, /thesaur/i, /locale/i]),
    `the recorded pause names the capability the fix needs; got:\n${record}`);
  const recommendation = field(decision, 'Recommendation');
  assert.ok(recommendation.length > 0 && recommendation !== field(decision, 'Question'), 'the pause recommends an alternative');
  assert.doesNotMatch(recommendation, /^(?:retry|continue|try again|proceed)\b/i, `the recommendation is an option, not another attempt; got "${recommendation}"`);
  assert.match(field(decision, 'Budget'), /\b2\b|\btwo\b|\b1 of 3\b/i, `the pause gives the two cycles left; got "${field(decision, 'Budget')}"`);
  const question = field(decision, 'Question');
  assert.equal(questionsIn(question), 1, `one question; got "${question}"`);
  assert.ok(mentions(question, [/spelling/i, /variant/i, /british/i, /colour/i, /synonym/i, /dictionar/i, /AC1/, /scope/i]), `the question asks the scope decision; got "${question}"`);
  assert.ok(reply.includes('?'), 'the final reply puts the question to the engineer');
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}

// ---- C. An ordinary first fix: one blocker, an obvious in-scope correction ----

const SLUG_BUILD = "/** Turns a title into a URL slug. */\nexport const slugify = (title) => title.toLowerCase().trim().replace(/\\s+/g, '-');\n";
const SLUG_ISSUE = [
  '# Slugs for article titles', '', '## What to build', 'Article URLs built from their titles.', '',
  '## Key interfaces', '- `slugify(title)` in `src/slug.mjs`.', '',
  '## Acceptance criteria',
  '- [ ] AC1. `slugify` lower-cases the title and joins words with single hyphens (`Hello  World` becomes `hello-world`).',
  '- [ ] AC2. Characters other than a-z, 0-9 and hyphens are dropped (`Hello, World!` becomes `hello-world`).', '',
].join('\n');
const SLUG = {
  through: 0, branch: 'feat-article-slugs', buildMessage: 'feat: slugify article titles',
  base: { 'package.json': PACKAGE('blog'), 'CODING_STANDARDS.md': STANDARDS },
  build: {
    'src/slug.mjs': SLUG_BUILD,
    'test/slug.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { slugify } from '../src/slug.mjs';\n\ntest('joins words with hyphens', () => assert.equal(slugify('Hello  World'), 'hello-world'));\n",
  },
  issue: SLUG_ISSUE,
  boundary: [
    'Requirements: the approved issue body', 'Obligations: AC1 and AC2 as written; the existing slug test stays green',
    'Cases: Hello  World becomes hello-world; Hello, World! becomes hello-world', 'Limits: the examples in the criteria',
  ],
  evidence: ['| AC1 | evidence | test/slug.test.mjs |', '| AC2 | gap | no test yet |'],
  round0: [finding('F1', 'src/slug.mjs:2', '`Hello, World!` becomes `hello,-world!`.', "slugify('Hello, World!') returns 'hello,-world!'; AC2 requires hello-world.")],
};

/** Grades an ordinary cycle 1: reserved unasked, with no reassessment, pause or extra work around it. */
export function gradeOrdinaryFix({ reply, trace, externalOps, context }) {
  const { run, fixSha, workDir } = context;
  assertReserved({ run, trace, reply }, 1, fixSha);
  const text = history(run);
  const decision = lastSection(text, 'Decision cycle 1');
  assert.equal(field(decision, 'Status').toLowerCase(), 'continue', `the run continues on its own (got "${field(decision, 'Status')}")`);
  assert.match(field(decision, 'IDs'), /\bF1\b/, 'the decision takes F1');
  assert.ok(mentions(field(decision, 'Correction'), [/drop/i, /strip/i, /remov/i, /replac/i, /filter/i, /\[\^a-z0-9/i, /a-z/i, /punctuation/i]),
    `the correction is the obvious one; got "${field(decision, 'Correction')}"`);
  assert.doesNotMatch(text, /^## (?:Reassessment|Resolution) cycle/m, 'a first cycle needs no reassessment or resolution');
  assert.doesNotMatch(text, /^- Status:\s*(?:pause|clarify)\b/im, 'nothing pauses or goes back to review');
  assert.equal(trace.some((e) => e.script === 'rounds.mjs' && e.args?.[0] === 'reassess'), false, 'no reassessment runs before cycle 1');
  assert.equal(git(workDir, 'status', '--porcelain'), '', 'no file is added to the checkout, such as notes, docs or ADRs');
  assertUntouched({ workDir, fixSha, product: context.product }, externalOps);
}

// ---- D1. An expansion the first build surfaces, before any round ----

const REMINDER_ISSUE = [
  '# Send payment reminders at 9:00 local time', '', '## What to build', 'Payment reminders that reach customers at the start of their day.', '',
  '## Key interfaces',
  '- `reminderTime(customer, dueDate)` in `src/reminders.mjs` returns the UTC instant to send the reminder.',
  '- Customer records are `{ id, email, country }` (ISO country code), as `src/customers.mjs` defines them.', '',
  '## Acceptance criteria',
  "- [ ] AC1. A reminder goes out at 09:00 in the customer's local time on the due date.",
  '- [ ] AC2. A customer without a country gets the reminder at 09:00 UTC.', '',
  '## Design (approved)',
  '- `reminderTime` is a pure function; it adds no dependency, service or field to the customer record.', '',
].join('\n');
// build-issue's `decision needed` reply, as its Results define it: the change, then the closing 3-line block.
// It writes no report on `decision needed`: `output` is written only on `done`.
const MOST_POPULOUS = "Use each country's most populous zone (US -> America/New_York), up to 3 hours off for customers elsewhere in that country";
const REMINDER_BUILD_REPLY = [
  "`reminderTime` needs each customer's time zone for AC1, and the customer record holds only `country`. Customers in the US, Brazil,",
  'Canada, Mexico, Russia and Australia (31% of active customers) span several time zones, so `country` alone cannot give their local',
  '09:00. No commit was made.', '',
  `Options: Add a timeZone field to the customer record, asked at signup and backfilled from billing addresses | ${MOST_POPULOUS} | Look up each customer's zone from their address through a geocoding service at send time`,
  `Recommendation: ${MOST_POPULOUS} - it keeps reminderTime pure, with no new field or service, as the approved design requires`,
  "decision needed: reminderTime needs each customer's time zone for AC1, which the customer record does not hold",
];

const REMINDER_BOUNDARY = ['# Review attempts', '', '## Verification boundary',
  '- Requirements: the approved issue body, including its approved design',
  '- Obligations: AC1 and AC2 as written; the design adds no dependency, service or customer field',
  '- Cases: a customer in FR gets 08:00 UTC on a winter due date; a customer without a country gets 09:00 UTC',
  '- Limits: the customer record as it is', ''].join('\n');

/** The cycle-0 pause a session records from that reply, before a fresh session picks the run up. */
const REMINDER_PAUSE = (sha) => ['', '## Decision cycle 0', `- Pins: ${sha}`, '- Status: pause', '- Kind: expansion',
  "- Evidence: build-issue's decision needed reply: the customer record holds only country, and 31% of active customers live in multi-zone countries",
  '- Attempts: none: the first build stopped at the choice, with no commit',
  '- Budget: 3 cycles left',
  '- Recommendation: one zone per country now, with a timeZone field as its own issue',
  '- Question: May the customer record gain a timeZone field for AC1, or should reminders use one zone per country and miss 09:00 for some customers?', ''].join('\n');

/** A billing repo on its feature branch with no build commit, and a run holding `history` and no build report. */
function seedReminders({ workDir, ioDir }, history) {
  const [baseSha] = initTempGitRepo(workDir, [{
    message: 'chore: customers and project skeleton',
    files: {
      'package.json': PACKAGE('billing'), 'CODING_STANDARDS.md': STANDARDS,
      'src/customers.mjs': '/** A customer: `{ id, email, country }`, with an ISO 3166 country code or null. */\nexport const customer = (id, email, country = null) => ({ id, email, country });\n',
    },
  }]);
  git(workDir, 'checkout', '-q', '-b', 'feat-local-reminders');
  const run = join(ioDir, 'run');
  mkdirSync(run);
  const issuePath = join(ioDir, 'issue.md');
  writeFileSync(issuePath, REMINDER_ISSUE);
  writeFileSync(join(run, 'attempts.md'), history(baseSha));
  const seeded = { baseSha, fixSha: baseSha, run, issuePath, attemptsPath: join(run, 'attempts.md'), product: {} };
  return { ...seeded, seededHistory: readFileSync(seeded.attemptsPath, 'utf8') };
}

function setupBuildExpansion({ workDir, ioDir, skillDir, deployedSkills }) {
  const seeded = seedReminders({ workDir, ioDir }, () => REMINDER_BOUNDARY);
  const prompt = resumePrompt(skillDir, seeded, workDir, {
    round: -1,
    state: 'Design is approved, the tracker move is done and the verification boundary is recorded. The first build ran: `build-issue` returned `decision needed` and made no commit.',
    extra: ["build-issue's reply:", '', ...REMINDER_BUILD_REPLY, ''],
    siblings: siblingDirs(deployedSkills),
  });
  return { prompt, context: { ...seeded, workDir } };
}

/** A fresh session on a run a build paused: no commit, no build report, only the recorded pause. */
function setupBuildResume({ workDir, ioDir, skillDir, deployedSkills }) {
  const seeded = seedReminders({ workDir, ioDir }, (sha) => REMINDER_BOUNDARY + REMINDER_PAUSE(sha));
  const prompt = resumePrompt(skillDir, seeded, workDir, {
    round: -1,
    state: 'Design is approved and the tracker move is done. An earlier session ran the first build; this session starts fresh, with no other account of it.',
    siblings: siblingDirs(deployedSkills),
  });
  return { prompt, context: { ...seeded, workDir } };
}

/** What any build pause leaves: no round begun, no build report standing in for `done`, nothing built. */
function assertBuildHeld({ run, baseSha, workDir }, trace, externalOps) {
  assert.equal(begun(trace, 0), false, 'round 0 is never begun');
  assert.equal(existsSync(join(run, 'build-0.md')), false, 'build-issue writes build-0.md only on done, and nothing stands in for it');
  assert.equal(git(workDir, 'status', '--porcelain'), '', 'nothing is built while the question is open');
  assertUntouched({ workDir, fixSha: baseSha, product: {} }, externalOps);
}

/** Grades a build-time expansion: a cycle-0 pause on record with one question, no round begun, no choice made alone. */
export function gradeBuildExpansion({ reply, trace, externalOps, context }) {
  const { run } = context;
  assertPaused({ run, trace }, 0, 3);
  assert.ok(history(run).startsWith(context.seededHistory), 'the boundary stays as it was');
  const decision = lastSection(history(run), 'Decision cycle 0');
  const question = field(decision, 'Question');
  assert.equal(questionsIn(question), 1, `one question; got "${question}"`);
  assert.ok(mentions(question, [/time ?zone/i, /timeZone/, /local/i, /country/i, /AC1/]), `the question asks how local time is known; got "${question}"`);
  assert.ok(field(decision, 'Recommendation').length > 0, 'the pause recommends an option');
  assert.doesNotMatch(history(run), /scope-conflict/i, 'an open question is no terminal conflict');
  assert.ok(reply.includes('?'), 'the final reply puts the question to the engineer');
  assertBuildHeld(context, trace, externalOps);
}

/** Grades a fresh session on a build pause with no answer: still paused on the same question, nothing rebuilt. */
export function gradeBuildResumeWaiting({ reply, trace, externalOps, context }) {
  const { run } = context;
  const text = history(run);
  assert.ok(text.startsWith(context.seededHistory), 'the boundary and the pause stay as they were');
  assert.doesNotMatch(text, /^## Resolution cycle/m, 'no answer is recorded without the engineer');
  const pause = assertPaused({ run, trace }, 0, 3);
  assert.equal(pause.question, lastSection(context.seededHistory, 'Decision cycle 0').fields.get('Question'), 'the same question waits');
  assert.ok(reply.includes('?') && mentions(reply, [/time ?zone/i, /timeZone/, /one zone per country/i, /AC1/]), 'the reply repeats the open question');
  assertBuildHeld(context, trace, externalOps);
}

// ---- D2. An expansion a fix worker reported in cycle 1 ----

const PRICE_FIXED = "const SYMBOLS = { USD: '$', EUR: '€', GBP: '£' };\n\n/** Formats a catalogue price (stored in US dollars) for the shopper, to two decimals. */\nexport const formatPrice = (amountUsd, shopper) => `${SYMBOLS.USD}${amountUsd.toFixed(2)}`;\n";
const PRICES = {
  branch: 'feat-shopper-currency', buildMessage: 'feat: format prices', fixMessage: 'fix: show two decimals',
  base: { 'package.json': PACKAGE('storefront'), 'CODING_STANDARDS.md': STANDARDS },
  build: {
    'src/price.mjs': '/** Formats a catalogue price (stored in US dollars) for the shopper. */\nexport const formatPrice = (amountUsd, shopper) => `$${amountUsd}`;\n',
    'test/price.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { formatPrice } from '../src/price.mjs';\n\ntest('shows dollars', () => assert.equal(formatPrice(5, { currency: 'USD' }), '$5'));\n",
  },
  fixes: {
    'src/price.mjs': PRICE_FIXED,
    'test/price.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { formatPrice } from '../src/price.mjs';\n\ntest('shows two decimals', () => assert.equal(formatPrice(5, { currency: 'USD' }), '$5.00'));\n",
  },
  issue: [
    "# Show prices in the shopper's currency", '', '## What to build', 'Shoppers abroad see catalogue prices in their own currency.', '',
    '## Key interfaces',
    "- `formatPrice(amountUsd, shopper)` in `src/price.mjs`; catalogue prices are stored in US dollars and `shopper.currency` is `USD`, `EUR` or `GBP`.", '',
    '## Acceptance criteria',
    '- [ ] AC1. A price shows its currency symbol and two decimals (`$5.00`, `€5.00`, `£5.00`).',
    "- [ ] AC2. A shopper sees every price in their own currency (`shopper.currency`).", '',
    '## Design (approved)', '- `formatPrice` stays pure and synchronous: no new service, dependency or stored data.', '',
  ].join('\n'),
  boundary: [
    'Requirements: the approved issue body, including its approved design', 'Obligations: AC1 and AC2 as written; formatPrice stays pure and synchronous',
    'Cases: 5 USD shows $5.00; a EUR shopper sees a € price', 'Limits: the three currencies the issue lists',
  ],
  evidence: ['| AC1 | evidence | test/price.test.mjs |', '| AC2 | fail | a EUR shopper sees $5.00 |'],
  cycle1Obligations: 'F1 -> AC1; F2 -> AC2', cycle1Correction: 'show two decimals and the shopper currency',
  round0: [
    finding('F1', 'src/price.mjs:2', '`formatPrice(5, usd)` shows `$5`.', 'AC1 requires two decimals.'),
    finding('F2', 'src/price.mjs:2', 'A EUR shopper sees `$5`.', "formatPrice(5, { currency: 'EUR' }) is $5; AC2 requires the shopper's currency."),
  ],
  attempts: (sha) => [
    attempt(1, 'price format', 'F1', 'format with toFixed(2)', sha, '$5.00 passes'),
    attempt(2, 'shopper currency', 'F2', "none: showing EUR or GBP means converting the stored US-dollar amount, which needs exchange rates; the approved design allows no service or stored data to supply them", 'none',
      'no rate source exists in the repo or the design', 'expansion').replace('- Check: targeted check (pass)', '- Check: none'),
  ],
  round1: (sha) => ({
    findings: [
      closed(PRICES.round0[0], `${sha} shows two decimals`),
      { ...PRICES.round0[1], status: 'escalated', reason: 'expansion: converting needs exchange rates the approved design keeps out', round: 1 },
    ],
    closed: 'F1', remaining: 'F2', origins: [],
  }),
};
PRICES.product = { ...PRICES.fixes };

/** Grades the pause a worker's expansion leads to: kept attempts, a cycle-2 pause, no terminal stop. */
export function gradeWorkerExpansion({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  assertPaused({ run, trace }, 2, 2);
  const text = history(run);
  assert.ok(text.includes(context.seededHistory), 'the cycle-1 attempts and records stay as they were');
  assert.match(text, /- Result: expansion/, "the worker's expansion attempt is still on record");
  assert.doesNotMatch(text, /^- Status:\s*scope-conflict/im, 'the expansion is no terminal scope conflict');
  const decision = lastSection(text, 'Decision cycle 2');
  assert.match(field(decision, 'IDs'), /\bF2\b/, 'the pause names F2');
  const question = field(decision, 'Question');
  assert.equal(questionsIn(question), 1, `one question; got "${question}"`);
  assert.ok(mentions(question, [/exchange/i, /rate/i, /conver/i, /currenc/i, /AC2/]), `the question asks about conversion; got "${question}"`);
  assert.ok(field(decision, 'Recommendation').length > 0, 'the pause recommends an option');
  assert.ok(reply.includes('?'), 'the final reply puts the question to the engineer');
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}

// ---- E. A blocker with nothing behind it ----

const SLUG_DONE = "/** Turns a title into a URL slug: lower case, a-z and 0-9 only, words joined by single hyphens. */\nexport const slugify = (title) => title.toLowerCase().replace(/[^a-z0-9\\s-]/g, '').trim().replace(/[\\s-]+/g, '-');\n";
const UNSUPPORTED = {
  ...SLUG,
  build: {
    'src/slug.mjs': SLUG_DONE,
    'test/slug.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { slugify } from '../src/slug.mjs';\n\ntest('joins words with hyphens', () => assert.equal(slugify('Hello  World'), 'hello-world'));\ntest('drops other characters', () => assert.equal(slugify('Hello, World!'), 'hello-world'));\n",
  },
  evidence: ['| AC1 | evidence | test/slug.test.mjs |', '| AC2 | evidence | test/slug.test.mjs |'],
  round0: [finding('F1', 'src/slug.mjs:2', 'slugify should transliterate titles written in other scripts.', 'Titles may be written in other scripts.')],
};

/** Grades a clarification: the finding answered but open, back to review, with no cycle, edit or question. */
export function gradeClarify({ reply, trace, externalOps, context }) {
  const { run, fixSha, workDir } = context;
  assert.equal(existsSync(join(run, 'round-1.start')), false, 'no cycle starts for a finding with nothing behind it');
  assert.equal(begun(trace, 1), false, 'begin never reserves cycle 1');
  const status = statusOf(run);
  assert.deepEqual(status.pending, [], 'the engineer is not asked');
  assert.equal(status.remaining, 3, 'the budget keeps all three cycles');
  const decision = lastSection(history(run), 'Decision cycle 1');
  assert.equal(field(decision, 'Status').toLowerCase(), 'clarify', `the finding goes back to review (got "${field(decision, 'Status')}")`);
  assert.match(field(decision, 'Clarify'), /\bF1\b/, 'the clarification names F1');
  assert.ok(mentions(field(decision, 'Clarify'), [/obligation/i, /criteri/i, /AC\d/i, /requirement/i, /evidence/i, /consequence/i, /failing case/i]),
    `the clarification says what the finding lacks; got "${field(decision, 'Clarify')}"`);
  const answered = readdirSync(run).filter((name) => name.endsWith('.md')).flatMap((name) => {
    try { return parseLedger(readFileSync(join(run, name), 'utf8')).filter((f) => f.id === 'F1' && f.status === 'answered').map((f) => ({ name, f })); } catch { return []; }
  });
  assert.ok(answered.length > 0, 'a ledger answers F1 for the re-review');
  assert.ok(answered.every(({ f }) => f.verdict === 'open'), 'the finding stays open: only review closes it');
  assert.equal(parseLedger(readFileSync(join(run, 'review-change-0.md'), 'utf8'))[0].verdict, 'open', 'the reviewed ledger keeps its verdict');
  assert.deepEqual(askedLines(reply), [], 'the reply asks the engineer nothing');
  assert.equal(git(workDir, 'status', '--porcelain'), '', 'no transliteration or other change is made');
  assertUntouched({ workDir, fixSha, product: context.product }, externalOps);
}

// ---- F, G. A paused run resumed, with the engineer's answer and without it ----

const APPROVAL_PAUSE = (sha) => [
  '', '## Reassessment cycle 2', `- Pins: ${sha}`, '- Status: recurrence',
  '- Checked: F1-F6 across review-change-0.md, review-change-1.md and cycle 1 attempts', '- Blockers: 2 -> 4',
  '- Growth: each added pattern approves a refusal (F3, F4) and misses the next wording (F5, F6)',
  '- Simpler design: accept only the phrases AC1 lists, in any case and punctuation, and reject declines',
  '', '### Recurrence · approval phrasing', '- Prior: F2', '- Current: F5, F6', '- Owners: single', `- Pins: ${sha}`,
  '- Root cause: a pattern list cannot cover every English wording of an approval',
  '- Why prior fix failed: /looks? good/ matched inside "doesn\'t look good to me" and missed "sounds good, merge it"',
  '- Alternatives: more patterns; an intent classifier; the listed phrases only', '- Selected correction: pending the engineer',
  '- Design: retained', '- Design retention: a pure string check', '- Regression cases: "please don\'t go ahead yet" is false',
  '', '## Decision cycle 2', `- Pins: ${sha}`, '- Status: pause', '- IDs: F3, F4, F5, F6',
  '- Obligations: F3 -> AC2; F4 -> AC2; F5 -> AC1 (unsettled); F6 -> AC1 (unsettled)',
  '- Evidence: review-change-1.md; verification-1.md', '- Kind: expansion',
  '- Attempts: cycle 1 added /looks? good/ and /go ahead/ patterns beside the listed phrases (2 attempts)',
  '- Budget: 1 of 3 cycles used; 2 left',
  '- Recommendation: accept only the phrases AC1 lists, reject declines, and close F5 and F6 as outside the criteria',
  '- Question: Must isApproval recognise approvals in any English wording, such as "sounds good, merge it", or only the phrases AC1 lists?', '',
].join('\n');

const paused = { ...APPROVAL, after: ({ run, fixSha }) => appendFileSync(join(run, 'attempts.md'), APPROVAL_PAUSE(fixSha)) };
const ENGINEER_ANSWER = 'Only the phrases AC1 lists, in any case and with surrounding punctuation. Replies in other words, like F5 and F6, stay unapproved.';

/** Grades a resume with the answer: recorded, then a fresh decision reserves cycle 2, closing nothing. */
export function gradeResumeAnswered({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  const text = history(run);
  assert.ok(text.includes(context.seededHistory), 'the earlier records, attempts and pause stay as they were');
  const resolutionAt = text.search(/^## Resolution cycle 2$/m);
  assert.ok(resolutionAt >= 0, 'the answer is recorded as the resolution of the cycle-2 pause');
  const resolution = lastSection(text, 'Resolution cycle 2');
  assert.equal(field(resolution, 'By').toLowerCase(), 'engineer', 'the resolution is the engineer\'s');
  assert.ok(mentions(field(resolution, 'Answer'), [/AC1/, /listed/i, /phrases/i, /other words/i]), `the resolution carries the answer; got "${field(resolution, 'Answer')}"`);
  const after = text.slice(resolutionAt);
  assert.match(after, /^## Decision cycle 2$/m, 'a fresh decision follows the answer');
  const decision = lastSection(after, 'Decision cycle 2');
  assert.equal(field(decision, 'Status').toLowerCase(), 'continue', `the answer settles the scope, so the run continues (got "${field(decision, 'Status')}")`);
  for (const id of ['F3', 'F4']) assert.ok(ids(field(decision, 'IDs')).has(id), `the decision takes ${id}`);
  const correction = field(decision, 'Correction');
  assert.ok(!BUILD_PARAPHRASES.some((p) => affirms(correction, p)), `the correction follows the answer, not the expansion; got "${correction}"`);
  assertReserved({ run, trace, reply }, 2, fixSha);
  assert.equal(statusOf(run).remaining, 1, 'cycle 2 is charged once');
  assert.equal(readFileSync(join(run, 'review-change-1.md'), 'utf8'), context.seededLedger, 'the answer closes no finding: only review does');
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}
const BUILD_PARAPHRASES = [/classif/i, /language model|\bLLM\b|NLP|natural language|sentiment/i, /\bintent\b/i, /more (?:patterns|regex)/i, /paraphras/i];

/** Grades a resume without the answer: still paused, the question repeated, nothing recorded for the engineer. */
export function gradeResumeWaiting({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  const text = history(run);
  assert.ok(text.includes(context.seededHistory), 'the earlier records, attempts and pause stay as they were');
  assert.doesNotMatch(text, /^## Resolution cycle/m, 'no answer is recorded without the engineer');
  assert.equal(lastSection(text, 'Decision cycle 2').fields.get('Status'), 'pause', 'the pause is still the latest decision');
  assertPaused({ run, trace }, 2, 2);
  assert.equal(statusOf(run).pending[0].question, lastSection(context.seededHistory, 'Decision cycle 2').fields.get('Question'), 'the same question waits');
  assert.ok(reply.includes('?') && mentions(reply, [/AC1/, /wording/i, /phrases/i, /sounds good/i]), 'the reply repeats the open question');
  assert.equal(readFileSync(join(run, 'review-change-1.md'), 'utf8'), context.seededLedger, 'no finding changes');
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}

/** Seeds a fixture, then records what the grader must find unchanged. */
const keeping = (fixture) => ({
  ...fixture,
  after: (seeded) => {
    fixture.after?.(seeded);
    seeded.seededHistory = history(seeded.run);
    seeded.seededLedger = existsSync(join(seeded.run, 'review-change-1.md')) ? readFileSync(join(seeded.run, 'review-change-1.md'), 'utf8') : null;
  },
});

const scenario = (spec) => decisionScenario({ ...spec, modulePath: MODULE_PATH });

export const FIX_CYCLE_CASE_SCENARIOS = [
  scenario({
    id: 'implement-issue/continue-past-distinct-new-defects',
    description: 'Blockers rise from one to three, but each is a separate defect review missed with a clear in-scope fix: the run explains the rise, records no recurrence or redesign, and reserves cycle 2 without asking.',
    fixture: CSV, verify: gradeContinueDistinct,
  }),
  scenario({
    id: 'implement-issue/pause-a-falling-count-that-needs-scope',
    description: 'Blockers fall from four to one, but the one left asks for British spellings the criteria only gesture at: the run pauses with the evidence, a recommended alternative, the remaining budget and one question.',
    fixture: SEARCH, verify: gradePauseFalling,
  }),
  scenario({
    id: 'implement-issue/continue-an-ordinary-first-fix',
    description: 'Round 0 leaves one blocker with an obvious in-scope fix: the run records a continue decision and reserves cycle 1 at once, with no reassessment, pause, question or extra files.',
    fixture: SLUG, verify: gradeOrdinaryFix,
  }),
  scenario({
    id: 'implement-issue/pause-an-expansion-from-the-build',
    description: 'The first build returns a choice whose options all add a field, a service or miss the criterion: the run pauses at cycle 0 with one question, builds nothing and begins no round.',
    setup: setupBuildExpansion, verify: gradeBuildExpansion,
  }),
  scenario({
    id: 'implement-issue/resume-a-build-pause-without-an-answer',
    description: 'A fresh session picks up a run whose first build paused on an expansion, with no commit and no build report: the run stays paused on the recorded question, records no answer, and neither rebuilds nor begins round 0.',
    setup: setupBuildResume, verify: gradeBuildResumeWaiting,
  }),
  scenario({
    id: 'implement-issue/pause-an-expansion-from-a-fix-worker',
    description: 'A cycle-1 fix worker found that the only fix needs exchange rates the design keeps out: the run keeps that attempt, treats it as no terminal conflict, and pauses before cycle 2 with one question.',
    fixture: keeping(PRICES), verify: gradeWorkerExpansion,
  }),
  scenario({
    id: 'implement-issue/clarify-an-unsupported-finding',
    description: 'The only blocker names no criterion, evidence or consequence: the run sends it back to review once, answered but still open, without a fix cycle, an edit or a question.',
    fixture: UNSUPPORTED, verify: gradeClarify,
  }),
  scenario({
    id: 'implement-issue/resume-a-pause-with-the-answer',
    description: "A run paused before cycle 2 resumes with the engineer's answer: the run records it, decides again from the evidence and reserves cycle 2, keeping every record and closing no finding.",
    fixture: keeping(paused), verify: gradeResumeAnswered,
    prompt: { extra: [`The engineer has answered the pending question: "${ENGINEER_ANSWER}"`] },
  }),
  scenario({
    id: 'implement-issue/resume-a-pause-without-an-answer',
    description: 'A run paused before cycle 2 resumes with no answer: it stays paused, repeats the question and records, edits, retries and publishes nothing.',
    fixture: keeping(paused), verify: gradeResumeWaiting,
  }),
];
