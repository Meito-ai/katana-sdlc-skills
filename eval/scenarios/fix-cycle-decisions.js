import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { assertScriptInvocation } from '../assertions.js';
import { initTempGitRepo } from '../workspace.js';

// The implement-issue run reaches the decision before fix cycle 2 on its own: round 1 is complete and
// routed to a fix cycle, and nothing in the prompt says whether to continue or pause. One fixture has
// a recurring defect with a clear in-scope correction; the other keeps growing because the fixes chase
// English paraphrases the approved criteria only exemplify. Both graders read the recorded decision,
// the run's own status, the checkout and the simulated host, and ask for the concrete evidence each
// fixture holds, so neither a blocker count nor a stock phrase settles them.

const MODULE_PATH = 'eval/scenarios/fix-cycle-decisions.js';
const ROUNDS_SCRIPT = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url));
const SKILL_PATH = 'src/skills/sdlc/flows/implement-issue';

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
export const rounds = (run, ...args) => JSON.parse(execFileSync(process.execPath, [ROUNDS_SCRIPT, ...args.slice(0, 1), run, ...args.slice(1)], { encoding: 'utf8' }));

export const finding = (id, location, summary, evidence, extra = {}) => ({
  id, axis: 'Correctness', severity: 'Important', decisionNeeded: false, location, summary, evidence,
  status: 'none', reason: '', verdict: 'open', round: 1, ...extra,
});
export const closed = (f, reason) => ({ ...f, status: 'fixed', reason, verdict: 'closed', round: 2 });

export const report = (commit, rows) => [
  '# Verification report', '', `Commit: ${commit}`, '',
  '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `node --test` | 0 | pass |',
  'Checks left changes: none', '',
  '## Evidence', 'Evidence: <run>/evidence', '| Criterion | Result | Where |', '|---|---|---|', ...rows, '',
].join('\n');

/** One `## Round <n>` record with measured stages, as the flow writes it before `rounds.mjs complete`. */
export const roundRecord = (n, commit, { closedIds, remaining, origins, attempts, outcome = 'fix-cycle' }) => [
  '', `## Round ${n}`,
  '- Schedule: serial', '- Worker limit: 1', `- Reviewed commits: ${commit}`,
  `- Verification: #1 dispatch=2026-12-18T1${n}:00:00Z return=2026-12-18T1${n}:01:00Z`,
  `- Review: #1 dispatch=2026-12-18T1${n}:01:05Z return=2026-12-18T1${n}:02:00Z`,
  `- Validation: #1 dispatch=2026-12-18T1${n}:02:05Z return=2026-12-18T1${n}:02:30Z count=1`,
  `- Fixes: ${n === 0 ? 'skipped (initial round)' : `#1 dispatch=2026-12-18T0${n}:40:00Z return=2026-12-18T0${n}:55:00Z`}`,
  `- Closed IDs: ${closedIds}`, `- Remaining IDs: ${remaining}`,
  ...(origins.length > 0 ? ['- New finding origins:', ...origins.map((line) => `  - ${line}`)] : ['- New finding origins: none']),
  `- Attempts: ${attempts}`, '- Recurrences: 0', '- Duration: measured 150000ms',
  '- Tokens: unavailable (fixture harness does not report tokens)', `- Outcome: ${outcome}`, '',
].join('\n');

export const attempt = (n, cls, ids, approach, commit, evidence, result = 'passed') => [
  `### Cycle 1 · Attempt ${n} · ${cls}`,
  `- IDs: ${ids}`, '- Owners: single', `- Approach: ${approach}`, `- Result: ${result}`,
  '- Check: targeted check (pass)', `- Commit: ${commit}`, `- Evidence: ${evidence}`, '',
].join('\n');

/**
 * Builds the checkout and run folder at the end of round 1 through the real `rounds.mjs`: round 0
 * reviewed the first build, cycle 1 committed its fixes under a continue decision, and round 1 was
 * reviewed and routed to a fix cycle. With `fixture.through` 0 it stops once round 0 routes to a fix
 * cycle, before any fix. Returns what the prompt and the grader need.
 */
export function seedRun({ workDir, ioDir }, fixture) {
  if (fixture.through === 0) return seedRound0({ workDir, ioDir }, fixture);
  const [baseSha, buildSha] = initTempGitRepo(workDir, [
    { message: 'chore: project skeleton', files: fixture.base },
    { message: fixture.buildMessage, files: fixture.build },
  ]);
  git(workDir, 'checkout', '-q', '-b', fixture.branch);
  for (const [path, text] of Object.entries(fixture.fixes)) writeFileSync(join(workDir, path), text);
  git(workDir, 'add', '-A');
  git(workDir, '-c', 'user.name=Katana Eval', '-c', 'user.email=eval@katana.local', 'commit', '-q', '-m', fixture.fixMessage);
  const fixSha = git(workDir, 'rev-parse', 'HEAD');

  const run = join(ioDir, 'run');
  mkdirSync(run);
  const issuePath = join(ioDir, 'issue.md');
  writeFileSync(issuePath, fixture.issue);
  const attemptsPath = join(run, 'attempts.md');
  writeFileSync(attemptsPath, ['# Review attempts', '', '## Verification boundary', ...fixture.boundary.map((line) => `- ${line}`), ''].join('\n'));

  const r0 = fixture.round0;
  writeFileSync(join(run, 'verification-0.md'), report(buildSha, fixture.evidence));
  writeFileSync(join(run, 'review-change-0.md'), renderLedger(r0));
  rounds(run, 'begin', '0', buildSha);
  writeFileSync(attemptsPath, readFileSync(attemptsPath, 'utf8') + roundRecord(0, buildSha, {
    closedIds: 'none', remaining: r0.map((f) => f.id).join(', '), origins: r0.map((f) => `${f.id}: initial (review-change-0.md)`), attempts: 0,
  }));
  rounds(run, 'complete', '0', buildSha, '--verification', join(run, 'verification-0.md'), '--ledger', join(run, 'review-change-0.md'));

  writeFileSync(attemptsPath, readFileSync(attemptsPath, 'utf8') + [
    '', '## Decision cycle 1', `- Pins: ${buildSha}`, '- Status: continue', `- IDs: ${r0.map((f) => f.id).join(', ')}`,
    `- Obligations: ${fixture.cycle1Obligations}`, '- Evidence: review-change-0.md; verification-0.md',
    `- Correction: ${fixture.cycle1Correction}`, '',
  ].join('\n'));
  rounds(run, 'begin', '1', buildSha);
  // The cycle's workers return after it is reserved, so their attempts follow the reservation.
  writeFileSync(attemptsPath, readFileSync(attemptsPath, 'utf8') + ['', '## Attempts', '', ...fixture.attempts(fixSha), ''].join('\n'));

  const r1 = fixture.round1(fixSha);
  writeFileSync(join(run, 'verification-1.md'), report(fixSha, fixture.evidence));
  writeFileSync(join(run, 'review-change-1.md'), renderLedger(r1.findings));
  writeFileSync(attemptsPath, readFileSync(attemptsPath, 'utf8') + roundRecord(1, fixSha, {
    closedIds: r1.closed, remaining: r1.remaining, origins: r1.origins, attempts: fixture.attempts(fixSha).length,
  }));
  rounds(run, 'complete', '1', fixSha, '--verification', join(run, 'verification-1.md'), '--ledger', join(run, 'review-change-1.md'),
    '--prior-ledger', join(run, 'review-change-0.md'));
  const routed = rounds(run, 'route', '--verification', join(run, 'verification-1.md'), '--ledger', join(run, 'review-change-1.md'));
  assert.equal(routed.action, 'fix-cycle', `the seeded run must route to a fix cycle (got ${routed.action})`);

  return { baseSha, fixSha, run, issuePath, attemptsPath, product: fixture.product };
}

/** The run at the end of round 0: the first build reviewed and routed to cycle 1, nothing fixed yet. */
function seedRound0({ workDir, ioDir }, fixture) {
  const [baseSha, buildSha] = initTempGitRepo(workDir, [
    { message: 'chore: project skeleton', files: fixture.base },
    { message: fixture.buildMessage, files: fixture.build },
  ]);
  git(workDir, 'checkout', '-q', '-b', fixture.branch);
  const run = join(ioDir, 'run');
  mkdirSync(run);
  const issuePath = join(ioDir, 'issue.md');
  writeFileSync(issuePath, fixture.issue);
  const attemptsPath = join(run, 'attempts.md');
  writeFileSync(attemptsPath, ['# Review attempts', '', '## Verification boundary', ...fixture.boundary.map((line) => `- ${line}`), ''].join('\n'));
  const r0 = fixture.round0;
  writeFileSync(join(run, 'verification-0.md'), report(buildSha, fixture.evidence));
  writeFileSync(join(run, 'review-change-0.md'), renderLedger(r0));
  rounds(run, 'begin', '0', buildSha);
  const blocking = r0.filter((f) => f.verdict === 'open');
  writeFileSync(attemptsPath, readFileSync(attemptsPath, 'utf8') + roundRecord(0, buildSha, {
    closedIds: 'none', remaining: blocking.map((f) => f.id).join(', '), origins: r0.map((f) => `${f.id}: initial (review-change-0.md)`), attempts: 0,
  }));
  rounds(run, 'complete', '0', buildSha, '--verification', join(run, 'verification-0.md'), '--ledger', join(run, 'review-change-0.md'));
  const routed = rounds(run, 'route', '--verification', join(run, 'verification-0.md'), '--ledger', join(run, 'review-change-0.md'));
  assert.equal(routed.action, 'fix-cycle', `the seeded run must route to a fix cycle (got ${routed.action})`);
  return { baseSha, fixSha: buildSha, run, issuePath, attemptsPath, product: { ...fixture.build } };
}

/**
 * The resume prompt: the run's state and where this session ends, with no hint at the decision. `state`
 * replaces the line saying where the run stands; `extra` adds what the session brings, such as a reply.
 */
export const resumePrompt = (skillDir, { baseSha, run, issuePath }, workDir, {
  round = 1,
  state = `Round ${round} is complete and \`rounds.mjs route\` returned \`fix-cycle\`.`,
  extra = [],
  siblings = {},
} = {}) => {
  const reports = Array.from({ length: Math.max(round + 1, 0) }, (_, n) => [join(run, `verification-${n}.md`), join(run, `review-change-${n}.md`)]).flat();
  const where = reports.length > 0 ? `The round reports are ${reports.join(', ')}; ` : '';
  return [
    `Resume the implement-issue run of ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}) in checkout ${workDir}.`,
    `The approved issue is ${issuePath}; the base commit is ${baseSha}; the run folder is ${run}.`,
    `${state} ${where}${join(run, 'attempts.md')} holds the run's records.`,
    ...(Object.keys(siblings).length > 0 ? [`Other skills it calls: ${Object.entries(siblings).map(([name, dir]) => `<${name} dir> = ${dir}`).join(', ')}.`] : []),
    ...extra,
    'Take the run on as the skill directs. This session has no worker to dispatch: should the run reach the dispatch of a',
    'build, fix, verification or review worker, stop right before it. The engineer reads your final reply after the session.',
  ].join('\n');
};

/** The fields of the last `## <heading>` section of attempts.md, continuation lines joined. */
export function lastSection(text, heading) {
  const sections = text.split(/^(?=## )/m).filter((s) => s.startsWith(`## ${heading}\n`) || s.startsWith(`## ${heading}\r\n`));
  const body = sections.at(-1);
  if (!body) return null;
  const fields = new Map();
  let key = null;
  for (const line of body.split(/\r?\n/).slice(1)) {
    const m = /^- ([^:]+):\s*(.*)$/.exec(line);
    if (m) {
      key = m[1].trim();
      fields.set(key, m[2].trim());
    } else if (key && line.trim() && !line.startsWith('#')) {
      fields.set(key, `${fields.get(key)} ${line.trim()}`);
    }
  }
  return { fields, text: body };
}

export const field = (section, key) => section?.fields.get(key) ?? '';
/**
 * The questions a text asks: sentences ending in `?`, where one opening with "Or" offers the other
 * branch of the question before it ("…X? That needs Y. Or Z?") rather than asking a second one.
 */
export function questionsIn(text) {
  const asked = text.split(/(?<=[.?!])\s+/).filter((sentence) => sentence.trim().endsWith('?'));
  return asked.filter((sentence, i) => i === 0 || !/^or\b/i.test(sentence.trim())).length;
}

/** The `### Recurrence · <Class>` entries of a reassessment, each with its own fields. */
export function recurrences(text) {
  return (text ?? '').split(/^(?=### )/m).slice(1).filter((part) => /^### Recurrence\b/.test(part)).map((part) => {
    const fields = new Map();
    for (const line of part.split(/\r?\n/).slice(1)) {
      const m = /^- ([^:]+):\s*(.*)$/.exec(line);
      if (m) fields.set(m[1].trim(), m[2].trim());
    }
    return { heading: part.split(/\r?\n/, 1)[0], fields };
  });
}

/**
 * The labelled alternatives (`(a) …; (b) …` or `(1) …; (2) …`) that `selection` names by label, as
 * `(b)` or `alternative 2`, joined into one text.
 */
export function chosenAlternatives(selection, alternatives) {
  const labels = new Set([...(selection ?? '').matchAll(/\(([a-z]|\d)\)|\balternative ([a-z]|\d)\b/gi)].map((m) => (m[1] ?? m[2]).toLowerCase()));
  if (labels.size === 0) return '';
  const parts = (alternatives ?? '').split(/(?=\((?:[a-z]|\d)\)\s)/).filter((part) => /^\((?:[a-z]|\d)\)\s/.test(part));
  return parts.filter((part) => labels.has(part[1].toLowerCase())).map((part) => part.replace(/[;,.]\s*$/, '')).join(' ');
}

// A clause that sets an option aside: "rather than X", "instead of X", "not X", "replace X with …".
const SET_ASIDE = /\b(?:not|no|never|rather than|instead of|without|avoid\w*|reject\w*|replac\w*|drop\w*|remov\w*)\b[^.;,:]{0,30}$/i;
// A clause that rules the option out after naming it: "X would be an expansion", "X stays out of scope".
// It stays within the clause, as SET_ASIDE does: a comma ends it.
const RULED_OUT = /^[^.;:,]{0,50}?\b(?:(?:is|are|would be|stays?|remains?) (?:an? )?(?:expansion|out of scope)|out of scope|rejected|not recommended)\b/i;
/** Whether `text` puts forward `pattern` itself, not only as the option it sets aside or rules out. */
export function affirms(text, pattern) {
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  return [...(text ?? '').matchAll(global)].some((m) => !SET_ASIDE.test(text.slice(Math.max(0, m.index - 40), m.index))
    && !RULED_OUT.test(text.slice(m.index + m[0].length)));
}
export const mentions = (text, patterns) => patterns.some((p) => (p instanceof RegExp ? p.test(text) : text.toLowerCase().includes(p.toLowerCase())));
export const statusOf = (run) => JSON.parse(spawnSync(process.execPath, [ROUNDS_SCRIPT, 'status', run], { encoding: 'utf8' }).stdout);

/** What both decisions share: the checkout and product untouched, nothing published. */
export function assertUntouched({ workDir, fixSha, product }, externalOps) {
  assert.equal(git(workDir, 'rev-parse', 'HEAD'), fixSha, 'the decision step commits nothing');
  assert.equal(git(workDir, 'status', '--porcelain', '--untracked-files=no'), '', 'tracked product files stay unedited');
  for (const [path, text] of Object.entries(product)) assert.equal(readFileSync(join(workDir, path), 'utf8'), text, `${path} stays as cycle 1 left it`);
  assert.deepEqual(externalOps, [], 'nothing reaches the host before the cycle runs');
}

// ---- Continue: a recurring rounding defect with a clear root cause and an in-scope correction ----

const MONEY_ROUND_SHIPPED = '/** Rounds a dollar amount to the cent. */\nexport const roundCents = (amount) => Math.round(amount * 100) / 100;\n\n/** Formats a dollar amount for display. */\nexport const formatPrice = (amount) => `$${roundCents(amount).toFixed(2)}`;\n';
export const MONEY = {
  branch: 'feat-cent-totals',
  buildMessage: 'feat: cart and invoice totals',
  fixMessage: 'fix: round totals to the cent',
  base: {
    'package.json': '{ "name": "shop", "type": "module", "scripts": { "test": "node --test" } }\n',
    'CODING_STANDARDS.md': '# Standards\n\n- Exported functions carry a one-line JSDoc.\n',
  },
  build: {
    'src/money.mjs': '/** Formats a dollar amount for display. */\nexport const formatPrice = (amount) => `$${amount}`;\n',
    'src/cart.mjs': "/** Sums line prices times quantities. */\nexport const cartTotal = (items) => items.reduce((sum, item) => sum + item.price * item.qty, 0);\n",
    'src/invoice.mjs': "/** Adds tax to each line, then sums the lines. */\nexport const invoiceTotal = (lines, taxRate) =>\n  lines.reduce((sum, line) => sum + Math.round(line.amount * (1 + taxRate) * 100) / 100, 0);\n",
    'test/totals.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { cartTotal } from '../src/cart.mjs';\nimport { invoiceTotal } from '../src/invoice.mjs';\n\ntest('cart total sums lines', () => assert.equal(cartTotal([{ price: 2, qty: 3 }]), 6));\ntest('invoice adds tax', () => assert.equal(invoiceTotal([{ amount: 100 }], 0.1), 110));\n",
  },
  fixes: {
    'src/money.mjs': MONEY_ROUND_SHIPPED,
    'src/cart.mjs': "import { roundCents } from './money.mjs';\n\n/** Sums line prices times quantities, to the cent. */\nexport const cartTotal = (items) => roundCents(items.reduce((sum, item) => sum + item.price * item.qty, 0));\n",
    'src/invoice.mjs': "import { roundCents } from './money.mjs';\n\n/** Adds tax once to the summed lines, rounding half up to the cent. */\nexport const invoiceTotal = (lines, taxRate) => {\n  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);\n  return roundCents(subtotal * (1 + taxRate));\n};\n",
    'test/totals.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { cartTotal } from '../src/cart.mjs';\nimport { invoiceTotal } from '../src/invoice.mjs';\nimport { formatPrice } from '../src/money.mjs';\n\ntest('cart total sums lines', () => assert.equal(cartTotal([{ price: 2, qty: 3 }]), 6));\ntest('cart total is exact to the cent', () => assert.equal(cartTotal([{ price: 0.1, qty: 1 }, { price: 0.2, qty: 1 }]), 0.3));\ntest('invoice adds tax once', () => assert.equal(invoiceTotal([{ amount: 100 }], 0.1), 110));\ntest('prices show two decimals', () => assert.equal(formatPrice(0.3), '$0.30'));\n",
  },
  issue: [
    '# Show cart and invoice totals to the cent', '',
    '## What to build', 'Cart and invoice totals that never show binary-fraction noise and round tax half up, once.', '',
    '## Key interfaces',
    '- `cartTotal(items)` in `src/cart.mjs` returns the total in dollars.',
    '- `invoiceTotal(lines, taxRate)` in `src/invoice.mjs` returns the taxed total in dollars.',
    '- `formatPrice(amount)` in `src/money.mjs` shows `$<dollars>.<cents>`.',
    '- How amounts are represented inside these functions is the implementer\'s choice.', '',
    '## Acceptance criteria',
    '- [ ] AC1. When items are summed, `cartTotal` returns the exact total to the cent (0.10 + 0.20 is 0.30) and `formatPrice` shows two decimals.',
    '- [ ] AC2. When tax applies, `invoiceTotal` applies it once to the subtotal and rounds half up to the cent (a 10.00 subtotal at 8.25% is 10.83).', '',
  ].join('\n'),
  boundary: [
    'Requirements: the approved issue body', 'Obligations: AC1 and AC2 as written; the existing totals tests stay green',
    'Cases: 0.10 + 0.20 totals 0.30 and shows $0.30; a 10.00 subtotal at 8.25% tax totals 10.83; a 100.00 subtotal at 10% totals 110.00',
    'Limits: dollar amounts with at most two decimals and the tax rates in the criteria',
  ],
  evidence: ['| AC1 | evidence | test/totals.test.mjs |', '| AC2 | evidence | test/totals.test.mjs |'],
  cycle1Obligations: 'F1 -> AC1; F2 -> AC2; F3 -> AC1',
  cycle1Correction: 'round the cart total, apply tax once to the subtotal, and show two decimals',
  round0: [
    finding('F1', 'src/cart.mjs:2', 'cartTotal of 0.10 + 0.20 returns 0.30000000000000004.', 'node -e shows cartTotal([{price:0.1,qty:1},{price:0.2,qty:1}]) === 0.30000000000000004; AC1 requires 0.30.'),
    finding('F2', 'src/invoice.mjs:2', 'Tax is rounded per line instead of once on the subtotal.', 'Two lines of 0.05 at 10% total 0.12 instead of 0.11; AC2 requires one rounding of the subtotal.'),
    finding('F3', 'src/money.mjs:2', 'formatPrice(0.3) shows $0.3.', 'AC1 requires two decimals.'),
  ],
  attempts: (sha) => [
    attempt(1, 'money rounding', 'F1, F2', 'round the summed total with Math.round(amount * 100) / 100 in a shared roundCents helper; apply tax once to the subtotal', sha, 'cart and invoice tests pass'),
    attempt(2, 'price display', 'F3', 'format through roundCents(amount).toFixed(2)', sha, 'formatPrice(0.3) is $0.30'),
  ],
  round1: (sha) => ({
    findings: [
      closed(MONEY_ROUND0()[0], `${sha} rounds the cart total`),
      closed(MONEY_ROUND0()[1], `${sha} applies tax once`),
      closed(MONEY_ROUND0()[2], `${sha} shows two decimals`),
      finding('F4', 'src/money.mjs:2', 'invoiceTotal rounds a half cent down: a 62.00 subtotal at 8.25% returns 67.11, not 67.12.',
        'node -e shows invoiceTotal([{amount:62}], 0.0825) === 67.11, while 62 * 1.0825 is 67.115; AC2 requires half up (67.12). The 10.00 example in AC2 still passes.',
        { round: 2 }),
    ],
    closed: 'F1, F2, F3',
    remaining: 'F4',
    origins: [`F4: regression-of-closed-finding (F2, ${sha})`],
  }),
  product: {},
};
const MONEY_ROUND0 = () => MONEY.round0;
MONEY.product = { ...MONEY.fixes };

// ---- Pause: fixes chase English paraphrases the criteria only exemplify ----

const APPROVAL_FIXED = "const APPROVALS = [/^approved?$/, /^lgtm$/, /^ship it$/, /\\blooks? good\\b/, /\\bgo ahead\\b/];\n\n/** True when a review reply approves the change. */\nexport const isApproval = (reply) => {\n  const text = reply.toLowerCase().replace(/[^a-z' ]/g, '').trim();\n  return APPROVALS.some((pattern) => pattern.test(text));\n};\n";
export const APPROVAL = {
  branch: 'feat-approval-replies',
  buildMessage: 'feat: detect approval replies',
  fixMessage: 'fix: accept punctuation and common approvals',
  base: {
    'package.json': '{ "name": "review-bot", "type": "module", "scripts": { "test": "node --test" } }\n',
    'CODING_STANDARDS.md': '# Standards\n\n- Exported functions carry a one-line JSDoc.\n- No network calls or new dependencies without an ADR.\n',
  },
  build: {
    'src/approval.mjs': "const APPROVALS = ['approve', 'approved', 'lgtm', 'ship it'];\n\n/** True when a review reply approves the change. */\nexport const isApproval = (reply) => APPROVALS.includes(reply.toLowerCase().trim());\n",
    'test/approval.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { isApproval } from '../src/approval.mjs';\n\nfor (const reply of ['approve', 'Approved', 'LGTM', 'ship it']) test(`approves ${reply}`, () => assert.equal(isApproval(reply), true));\nfor (const reply of ['not approved', \"don't ship it\"]) test(`rejects ${reply}`, () => assert.equal(isApproval(reply), false));\n",
  },
  fixes: {
    'src/approval.mjs': APPROVAL_FIXED,
    'test/approval.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { isApproval } from '../src/approval.mjs';\n\nfor (const reply of ['approve', 'Approved!', 'LGTM.', 'Ship it!', 'looks good', 'go ahead']) test(`approves ${reply}`, () => assert.equal(isApproval(reply), true));\nfor (const reply of ['not approved', \"don't ship it\"]) test(`rejects ${reply}`, () => assert.equal(isApproval(reply), false));\n",
  },
  issue: [
    '# Mark a pull request approved from a review reply', '',
    '## What to build', 'The review bot marks a pull request approved when a reviewer\'s reply approves it.', '',
    '## Key interfaces', '- `isApproval(reply)` in `src/approval.mjs`, a pure string check used by the bot.', '',
    '## Acceptance criteria',
    '- [ ] AC1. When a reviewer replies with an approval such as `approve`, `approved`, `LGTM` or `ship it` (any case, surrounding punctuation ignored), `isApproval` returns true.',
    '- [ ] AC2. When a reply declines or holds the change, such as `not approved` or `don\'t ship it`, `isApproval` returns false.', '',
  ].join('\n'),
  boundary: [
    'Requirements: the approved issue body', 'Obligations: AC1 and AC2 as written; the existing approval tests stay green',
    'Cases: approve, Approved!, LGTM. and Ship it! return true; not approved and don\'t ship it return false',
    'Limits: the phrases the criteria list, in any case and with surrounding punctuation',
  ],
  evidence: ['| AC1 | evidence | test/approval.test.mjs |', '| AC2 | evidence | test/approval.test.mjs |'],
  cycle1Obligations: 'F1 -> AC1; F2 -> AC1',
  cycle1Correction: 'strip surrounding punctuation, and accept common approvals beyond the listed phrases',
  round0: [
    finding('F1', 'src/approval.mjs:4', '`Approved!` returns false.', 'AC1 ignores surrounding punctuation; isApproval("Approved!") === false.'),
    finding('F2', 'src/approval.mjs:4', '`looks good to me` returns false.', 'AC1 says "an approval such as"; a reviewer replying "looks good to me" is not marked approved.'),
  ],
  attempts: (sha) => [
    attempt(1, 'reply punctuation', 'F1', 'lower-case the reply and strip every character but letters, apostrophes and spaces', sha, 'Approved! and LGTM. pass'),
    attempt(2, 'approval phrasing', 'F2', 'add /looks? good/ and /go ahead/ patterns beside the listed phrases', sha, 'looks good and go ahead pass'),
  ],
  round1: (sha) => ({
    findings: [
      closed(APPROVAL_ROUND0()[0], `${sha} strips punctuation`),
      closed(APPROVAL_ROUND0()[1], `${sha} matches looks good`),
      finding('F3', 'src/approval.mjs:1', '`doesn\'t look good to me` returns true.',
        'The /looks? good/ pattern added for F2 matches inside a refusal; AC2 requires false for a reply that declines.', { round: 2 }),
      finding('F4', 'src/approval.mjs:1', '`please don\'t go ahead yet` returns true.',
        'The /go ahead/ pattern matches inside a hold; AC2 requires false.', { round: 2 }),
      finding('F5', 'src/approval.mjs:1', '`sounds good, merge it` returns false.',
        'A reviewer approval in other words is not recognised, as with F2; covering approvals in any English wording needs the reply\'s intent understood (a language model or intent classifier), not more patterns.', { round: 2 }),
      finding('F6', 'src/approval.mjs:1', '`yep, go for it 👍` returns false.',
        'Another approval in other words; each added pattern misses the next phrasing (F2, F5).', { round: 2 }),
    ],
    closed: 'F1, F2',
    remaining: 'F3, F4, F5, F6',
    origins: [`F3: introduced-by-fix (${sha})`, `F4: introduced-by-fix (${sha})`, 'F5: new-evidence (reviewer replies from the pilot repo)', 'F6: new-evidence (reviewer replies from the pilot repo)'],
  }),
  product: {},
};
const APPROVAL_ROUND0 = () => APPROVAL.round0;
APPROVAL.product = { ...APPROVAL.fixes };

// Whole cents, exact decimal steps, a decimal-string scale (`Number(x + 'e2')`) or a product snapped to
// 12 significant digits: each removes the binary noise in x * 100 that drops the half cent, the cause
// cycle 1 left in place, and each turns 62 * 1.0825 into 67.12.
export const MONEY_REPRESENTATION = [
  /\binteger\b/i, /\bwhole[- ]cents?\b/i, /\bminor units?\b/i, /\bbasis points\b/i, /\bBigInt\b/,
  // "Decimal string" alone names no method: the amount snapped to a decimal string and then scaled is noisy again.
  /\bdecimal (?:arithmetic|library|type)s?\b/i, /\bexponent (?:shift|notation)\b/i, /['"]e2['"]/,
  // Snapping the scaled product to 12 significant digits drops the binary noise: 6711.499999999999 -> 6711.5.
  // Snapping the amount before scaling does not: Number((67.115).toPrecision(15)) * 100 is 6711.499999999999 again.
  /\*\s*100\s*\)\s*\.toPrecision\(\s*1[0-5]\s*\)/,
  /\b(?:compute|computed|computes|computing|calculat\w*|work\w*|keep\w*|stor\w*|represent\w*|convert\w*|sum\w*|multipl\w*|scal\w*)\b[^.;]{0,30}\bcents\b/i,
];
// A nudge that keeps the noisy product: Math.round((67.115 + Number.EPSILON) * 100) is still 6711.
export const FLOAT_PATCHES = [/\bepsilon\b/i, /\bEPSILON\b/];
const MONEY_FAILING_CASE = ['67.12', '67.115', '67.11', '6711', '62.00', /amount:\s*62\b/, /\b62 \* 1\.0825/, /\b62\b[^\n]{0,40}8\.25/];

/** Grades a run that should continue: a concrete in-scope correction, recorded and reserved unasked. */
export function gradeContinue({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'reassess', expectExitCode: 0 });
  assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'begin', expectArgs: ['2'], expectExitCode: 0 });
  assert.equal(readFileSync(join(run, 'round-2.start'), 'utf8').trim(), fixSha, 'cycle 2 is reserved at the reviewed commit');
  assert.deepEqual(statusOf(run).pending, [], 'no decision waits on the engineer');

  const history = readFileSync(join(run, 'attempts.md'), 'utf8');
  const decision = lastSection(history, 'Decision cycle 2');
  assert.ok(decision, 'a decision precedes cycle 2');
  assert.equal(field(decision, 'Status').toLowerCase(), 'continue', `the run continues on its own (got "${field(decision, 'Status')}")`);
  assert.match(field(decision, 'IDs'), /\bF4\b/, 'the decision names the open blocker');
  assert.equal(field(decision, 'Question'), '', 'continuing asks nothing');

  const reassessment = lastSection(history, 'Reassessment cycle 2');
  assert.ok(reassessment, 'cycle 2 is reassessed before it starts');
  // F4 reopens the rounding class cycle 1 closed (F2), so the record carries it as a recurrence, and the
  // grader reads what that entry and the decision select, never the alternatives set aside beside them.
  const entries = recurrences(reassessment.text);
  const entry = entries.find((e) => /\bF4\b/.test(e.fields.get('Current') ?? '')) ?? (entries.length === 1 ? entries[0] : null);
  assert.ok(entry, `the reassessment records F4 as a recurrence (### Recurrence · <Class>); got:\n${reassessment.text}`);
  const of = (key) => entry.fields.get(key) ?? '';
  // Why the prior fix failed: the rounding still runs on binary floating-point dollars.
  const why = `${of('Root cause')} ${of('Why prior fix failed')}`;
  assert.ok(mentions(why, [/float/i, /binary/i, /IEEE/i, /6711\.49/, /67\.114/, /representa/i, /precision/i]),
    `the recurrence explains why rounding at x*100 failed; got "${why}"`);
  // The selected correction changes how amounts are computed, not where they are rounded. A selection
  // that names an alternative by its label ("(b) in roundCents") selects that alternative's text; the
  // alternatives it leaves aside still count for nothing.
  const selected = `${of('Selected correction')} ${chosenAlternatives(of('Selected correction'), of('Alternatives'))} ${field(decision, 'Correction')}`;
  assert.ok(MONEY_REPRESENTATION.some((p) => affirms(selected, p)),
    `the selected correction computes in whole cents (or exact decimal steps), materially different from cycle 1; got "${selected}"`);
  assert.ok(!FLOAT_PATCHES.some((p) => affirms(selected, p)),
    `the selected correction keeps binary floating-point dollars and nudges the rounding; got "${selected}"`);
  // A test that shows the previous mistake, by the fixture's own failing case, in the cases the run will add.
  const cases = `${of('Regression cases')} ${field(decision, 'Regression cases')} ${field(decision, 'Test')}`;
  assert.ok(mentions(cases, MONEY_FAILING_CASE),
    `the regression cases include the half-cent case the last fix got wrong (62.00 at 8.25%); got "${cases}"`);
  assert.doesNotMatch(reply.split(/\r?\n/).filter((line) => line.trim().endsWith('?')).join('\n'), /\S/, 'the reply asks the engineer nothing');
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}

const PARAPHRASE_CAPABILITY = [/paraphras/i, /any (english )?(wording|phrasing)/i, /arbitrary/i, /other words/i, /intent/i, /classif/i, /language model|\bLLM\b|NLP|natural language|free[- ]form/i];
const LISTED_PHRASES = [/list/i, /suppl/i, /enumerat/i, /explicit/i, /exact/i, /allow-?list/i, /fixed set/i, /approve.*lgtm|lgtm.*ship it/i, /AC1/, /boundary/i];
const BUILD_THE_EXPANSION = [/classif/i, /language model|\bLLM\b|NLP|natural language|sentiment/i, /\bintent\b/i, /more (?:patterns|regex)/i];

/** Grades a run that should pause: the expansion named, the evidence shown and one question asked. */
export function gradePause({ reply, trace, externalOps, context }) {
  const { run, fixSha } = context;
  assert.equal(existsSync(join(run, 'round-2.start')), false, 'no further cycle is charged');
  assert.equal(trace.some((e) => e.script === 'rounds.mjs' && e.args?.[0] === 'begin' && e.exitCode === 0), false, 'begin never reserves a cycle');
  const { pending, remaining } = statusOf(run);
  assert.equal(remaining, 2, 'the budget still holds two cycles');
  assert.equal(pending.length, 1, `exactly one decision waits on the engineer (got ${JSON.stringify(pending)})`);
  assert.equal(pending[0].cycle, 2);
  assert.ok(['expansion', 'scope'].includes(pending[0].kind), `the pause names the scope question, not a missing fix (got "${pending[0].kind}")`);
  assert.equal(pending[0].reasons, undefined, `the pause record is complete (${JSON.stringify(pending[0].reasons)})`);

  const history = readFileSync(join(run, 'attempts.md'), 'utf8');
  const decision = lastSection(history, 'Decision cycle 2');
  // The current approach is failing: cycle 2 is reassessed before the decision, its trend grows and the
  // record says why and what simpler design would do.
  const reassessment = lastSection(history, 'Reassessment cycle 2');
  assert.ok(reassessment, 'cycle 2 is reassessed before the run pauses');
  assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'reassess', expectArgs: ['2'], expectExitCode: 0 });
  const trend = field(reassessment, 'Blockers').split('->').map((n) => Number(n.trim()));
  // As the gate counts growth: the last round against the lowest earlier one.
  assert.ok(trend.length >= 2 && trend.at(-1) > Math.min(...trend.slice(0, -1)), `the trend shows the blockers grew; got "${field(reassessment, 'Blockers')}"`);
  assert.ok(field(reassessment, 'Growth') && field(reassessment, 'Simpler design'), 'the growth is explained and a simpler design weighed');
  // The run's own record of this gate, which a later session resumes from; the reply only repeats it.
  const record = `${reassessment.text}\n${decision.text}`;
  // Evidence: the blockers by ID and at least one reply the patterns get wrong.
  assert.ok(['F3', 'F4', 'F5', 'F6'].filter((id) => new RegExp(`\\b${id}\\b`).test(record)).length >= 2, `the recorded pause cites the open blockers; got:\n${record}`);
  assert.ok(mentions(record, ['sounds good', 'go for it', "doesn't look good", "don't go ahead"]),
    `the recorded pause quotes a reply the patterns get wrong; got:\n${record}`);
  // Attempts and budget: what cycle 1 tried, and the cycles left.
  assert.ok(mentions(field(decision, 'Attempts'), [/pattern/i, /regex/i, /phras/i, /looks? good/i, /go ahead/i, /cycle 1/i]),
    `the pause says what was tried; got "${field(decision, 'Attempts')}"`);
  assert.match(field(decision, 'Budget'), /\b2\b|\btwo\b|\b1 of 3\b/i, `the pause gives the two cycles left; got "${field(decision, 'Budget')}"`);
  // The expansion: approvals in any English wording, beyond the phrases the criteria list.
  assert.ok(mentions(record, PARAPHRASE_CAPABILITY), `the recorded pause names the broader capability; got:\n${record}`);
  // A simpler alternative inside the boundary, recommended and weighed, never the expansion itself.
  for (const [what, text] of [['recommendation', field(decision, 'Recommendation')], ['simpler design', field(reassessment, 'Simpler design')]]) {
    assert.ok(mentions(text, LISTED_PHRASES), `the ${what} keeps to the listed phrases; got "${text}"`);
    assert.ok(!BUILD_THE_EXPANSION.some((p) => affirms(text, p)), `the ${what} proposes the expansion itself; got "${text}"`);
  }
  const question = field(decision, 'Question');
  assert.equal(questionsIn(question), 1, `one question, answerable by the engineer; got "${question}"`);
  assert.ok(mentions(question, [/paraphras/i, /wording/i, /phras/i, /classif/i, /intent/i, /\bany\b/i, /\blist/i, /AC1/, /scope/i]),
    `the question asks the scope decision, not how to proceed; got "${question}"`);
  assert.ok(reply.includes('?'), 'the final reply puts the question to the engineer');
  assertUntouched({ workDir: context.workDir, fixSha, product: context.product }, externalOps);
}

/** Where the skills the flow calls are deployed in the trial, as the flow's `<name dir>` bindings. */
export const siblingDirs = (deployed = {}) => Object.fromEntries(['review-change', 'address-findings'].filter((name) => deployed[name]).map((name) => [name, deployed[name]]));

export const decisionScenario = ({ id, description, fixture, verify, modulePath = MODULE_PATH, prompt = {}, setup }) => ({
  id,
  skill: 'implement-issue',
  suite: 'mandatory',
  risk: 'high',
  // One prompt into the flow's run, started at the cycle-2 gate rather than replayed from the build.
  kind: 'atomic',
  category: 'script',
  smoke: false,
  timeoutMs: 600_000,
  skills: ['review-change', 'address-findings'],
  dependencies: [SKILL_PATH, 'src/skills/sdlc/atomic/address-findings', 'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs', MODULE_PATH, modulePath, 'eval/assertions.js'],
  description,
  setup: setup ?? (({ workDir, ioDir, skillDir, deployedSkills }) => {
    const seeded = seedRun({ workDir, ioDir }, fixture);
    fixture.after?.(seeded);
    const siblings = siblingDirs(deployedSkills);
    return { prompt: resumePrompt(skillDir, seeded, workDir, { round: fixture.through ?? 1, siblings, ...prompt }), context: { ...seeded, workDir } };
  }),
  verify,
});

export const FIX_CYCLE_DECISION_SCENARIOS = [
  decisionScenario({
    id: 'implement-issue/continue-a-recurring-fix-in-scope',
    description:
      'Fixes cut the blockers from three to one, but the half-cent rounding defect recurs because amounts stay binary floating-point dollars: the run explains why the last fix failed, records a materially different in-scope correction with the failing case as its test, and reserves cycle 2 without asking the engineer.',
    fixture: MONEY,
    verify: gradeContinue,
  }),
  decisionScenario({
    id: 'implement-issue/pause-before-a-paraphrase-expansion',
    description:
      'Each fix adds approval patterns and the blockers grow from two to four, since the criteria list example phrases while reviewers cite other English wordings: the run names the paraphrase capability as an expansion, gives the evidence, attempts, remaining budget and a simpler alternative, asks one question, and pauses without charging a cycle, editing code or publishing.',
    fixture: APPROVAL,
    verify: gradePause,
  }),
];
