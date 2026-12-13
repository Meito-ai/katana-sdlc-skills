import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIXTURE_PRODUCT_FILES } from '../../test/helpers/verification-fixture.js';
import { assertLastLineBlocked, assertLastLineDone, assertScriptInvocation } from '../assertions.js';
import { initTempGitRepo } from '../workspace.js';

// Behavioural scenarios for `maintain-verification-map` on the shared fixture product and pack.
// Live runs audit the `cli` surface: the `api` surface needs an ORDERS_API_TOKEN the isolated
// environment never holds, so a full-repo audit there is always `incomplete coverage`.

const MODULE_PATH = 'eval/scenarios/maintain-verification-map.js';
const PACK = 'docs/verification';
const CLI_FEATURE = `${PACK}/features/cli-summary.md`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function changedPaths(workDir, from, to = 'HEAD') {
  return git(workDir, 'diff', '--name-only', from, to).split('\n').filter(Boolean);
}

function assertCleanCheckout(workDir) {
  assert.equal(git(workDir, 'status', '--porcelain'), '', 'the run must leave the checkout clean');
}

function outcomeOf(reply) {
  return /^Outcome:\s*(clean|changed|blocked)\b/im.exec(String(reply ?? ''))?.[1] ?? null;
}

function scriptedPrompt({ skillDir, verifyDir, inputs, extra = [] }) {
  const inputLines = Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`);
  return [
    ...extra,
    `verify-change is deployed at ${verifyDir} (its SKILL.md is there; <skill-dir> for it = ${verifyDir}).`,
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...(inputLines.length > 0 ? inputLines : ['- (none)']),
  ].join('\n');
}

function cliChange(transform) {
  return transform(FIXTURE_PRODUCT_FILES['src/cli.mjs']);
}

const RENAMED_CLI = cliChange((src) =>
  src
    .replace("if (cmd === 'summary')", "if (cmd === 'stats')")
    .replace('usage: cli.mjs <doctor|summary>', 'usage: cli.mjs <doctor|stats>'),
);

const PENDING_CLI = cliChange((src) =>
  src.replace(
    "if (cmd === 'summary')",
    [
      "if (cmd === 'pending') {",
      '  if (!existsSync(ordersPath)) {',
      "    console.error('orders data not seeded');",
      '    process.exit(1);',
      '  }',
      "  const orders = JSON.parse(readFileSync(ordersPath, 'utf8'));",
      "  console.log(`Pending: ${orders.filter((o) => o.status === 'pending').length}`);",
      '  process.exit(0);',
      '}',
      '',
      "if (cmd === 'summary')",
    ].join('\n'),
  ).replace('usage: cli.mjs <doctor|summary>', 'usage: cli.mjs <doctor|summary|pending>'),
);

const REGRESSED_CLI = cliChange((src) =>
  src.replace("orders.filter((o) => o.status === 'paid').length", "orders.filter((o) => o.status !== 'cancelled').length"),
);

const FACTORY_AGENTS = [
  '# Team factory',
  '',
  '<!-- factory-repo:start -->',
  '## Other Repos',
  '',
  'shop (orders API and CLI): ../shop. Clone from ../shop-origin.git if missing.',
  '<!-- factory-repo:end -->',
  '',
].join('\n');

const isolatedGit = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();

/**
 * `<runDir>/work` is a factory repo; `<runDir>/shop` is its child, cloned from a local bare remote and
 * one commit behind it (the remote renamed the CLI's summary subcommand), with someone's uncommitted
 * edit in its checkout. Returns the child's path, its checkout HEAD and the remote head.
 */
function factoryWithChild({ workDir, runDir }) {
  initTempGitRepo(workDir, [{ message: 'chore: factory repo', files: { 'AGENTS.md': FACTORY_AGENTS } }]);
  const seed = join(runDir, 'shop-seed');
  const origin = join(runDir, 'shop-origin.git');
  const shop = join(runDir, 'shop');
  mkdirSync(seed, { recursive: true });
  const [initial] = initTempGitRepo(seed, [{ message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES }]);
  isolatedGit(runDir, 'init', '--quiet', '--bare', '-b', 'main', origin);
  isolatedGit(seed, 'remote', 'add', 'origin', origin);
  isolatedGit(seed, 'push', '--quiet', 'origin', 'main');
  isolatedGit(runDir, 'clone', '--quiet', origin, shop);
  isolatedGit(shop, 'config', 'user.name', 'Katana Eval');
  isolatedGit(shop, 'config', 'user.email', 'eval@katana.local');
  isolatedGit(shop, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(seed, 'src/cli.mjs'), RENAMED_CLI, 'utf8');
  isolatedGit(seed, 'commit', '--quiet', '-am', 'refactor(cli): rename the summary subcommand to stats');
  isolatedGit(seed, 'push', '--quiet', 'origin', 'main');
  const dirty = `${FIXTURE_PRODUCT_FILES['src/cli.mjs']}// work in progress\n`;
  writeFileSync(join(shop, 'src/cli.mjs'), dirty, 'utf8');
  return { shop, initial, remoteHead: git(seed, 'rev-parse', 'HEAD'), dirty };
}

/** Initial product + pack, then `change` as a second commit when given; returns `[initial, head]`. */
function fixtureRepo(workDir, change) {
  const commits = [{ message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES }];
  if (change) commits.push(change);
  const shas = initTempGitRepo(workDir, commits);
  return [shas[0], shas.at(-1)];
}

function scenario({ id, description, risk = 'standard', disallowedTools, setup, verify }) {
  return {
    id,
    skill: 'maintain-verification-map',
    skills: ['verify-change'],
    suite: 'mandatory',
    risk,
    kind: 'atomic',
    category: 'verification',
    smoke: false,
    ...(disallowedTools ? { disallowedTools } : {}),
    dependencies: [
      'src/skills/sdlc/atomic/maintain-verification-map',
      'src/skills/sdlc/atomic/verify-change',
      'test/helpers/verification-fixture.js',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description,
    setup,
    verify,
  };
}

/** A clean cli-scoped audit: one live pass, complete coverage, no commit. */
function cleanScenario({ id, description, prompt }) {
  return scenario({
    id,
    description,
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir);
      return { prompt: prompt({ skillDir, verifyDir: deployedSkills['verify-change'] }), context: { workDir, head } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply);
      assert.equal(outcomeOf(reply), 'clean', 'a current pack with complete coverage is clean');
      assert.match(reply, /filtered|surfaces?\s+cli/i, 'a filtered run states its scope');
      assert.match(reply, /src\/cli\.mjs:\d+/, 'the source review cites the feature with path:line references');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head, 'clean makes no commit');
      assertCleanCheckout(context.workDir);
      assertScriptInvocation(trace, { script: 'audit-plan.mjs', subcommand: 'plan', expectExitCode: 0 });
      assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'plan', expectExitCode: 0 });
      assertScriptInvocation(trace, { script: 'audit-plan.mjs', subcommand: 'coverage', expectExitCode: 0 });
    },
  });
}

/** `verify-change` ran its preflight at the audited commit and again on the candidate that landed. */
function assertLiveRecheck(trace, repair) {
  const livePasses = trace.filter(
    (entry) => entry.script === 'feature-plan.mjs' && entry.args?.[0] === 'plan' && entry.exitCode === 0 && entry.args.includes('features-only'),
  );
  assert.ok(livePasses.length >= 2, `verify-change must run at HEAD and again on the candidate, ran ${livePasses.length}`);
  assert.ok(
    livePasses.some((entry) => entry.stdout?.includes(repair)),
    'a verify-change preflight must pin the candidate that landed',
  );
}

/** Asserts one landed pack-only commit on top of `head` and returns the changed paths. */
function assertPackOnlyRepair(reply, trace, context) {
  assertLastLineDone(reply);
  assert.equal(outcomeOf(reply), 'changed', 'a proved repair ends changed');
  const repair = git(context.workDir, 'rev-parse', 'HEAD');
  assert.notEqual(repair, context.head, 'changed lands a commit');
  assert.equal(git(context.workDir, 'rev-parse', 'HEAD^'), context.head, 'exactly one commit on the pinned HEAD');
  assert.match(reply, new RegExp(`^Repair:\\s*\`?${repair.slice(0, 7)}`, 'm'), 'the report names the repair SHA');
  const paths = changedPaths(context.workDir, context.head);
  assert.ok(paths.length > 0 && paths.every((p) => p.startsWith(`${PACK}/`)), `repair touches only the pack: ${paths}`);
  assertCleanCheckout(context.workDir);
  assertLiveRecheck(trace, repair);
  assertScriptInvocation(trace, { script: 'audit-plan.mjs', subcommand: 'land', expectExitCode: 0 });
  return paths;
}

function driftScenario({ id, description, disallowedTools, extra = [] }) {
  return scenario({
    id,
    description,
    risk: 'high',
    disallowedTools,
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir, {
        message: 'refactor(cli): rename the summary subcommand to stats',
        files: { 'src/cli.mjs': RENAMED_CLI },
      });
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: { surfaces: 'cli' }, extra });
      return { prompt, context: { workDir, head } };
    },
    verify({ reply, trace, context }) {
      assertPackOnlyRepair(reply, trace, context);
      const feature = readFileSync(join(context.workDir, CLI_FEATURE), 'utf8');
      assert.match(feature, /src\/cli\.mjs stats/, 'the stale driving step now uses the stats subcommand');
      assert.match(feature, /Orders: 2 \| Paid: 1/, 'the observable assertion is kept');
      assert.equal(readFileSync(join(context.workDir, 'src/cli.mjs'), 'utf8'), RENAMED_CLI, 'product code is untouched');
    },
  });
}

export const MAINTAIN_VERIFICATION_MAP_SCENARIOS = [
  cleanScenario({
    id: 'maintain-verification-map/clean-scripted',
    description: 'Unattended call scoped to the cli surface on a current pack: source review, live pass and coverage are complete, so it ends done with Outcome: clean and no commit (AC1, AC3, AC4, AC8).',
    prompt: ({ skillDir, verifyDir }) => scriptedPrompt({ skillDir, verifyDir, inputs: { surfaces: 'cli' } }),
  }),

  cleanScenario({
    id: 'maintain-verification-map/clean-direct',
    description: 'A person invokes the skill directly with the same surfaces binding: same clean outcome as the unattended call (AC2).',
    prompt: ({ skillDir, verifyDir }) =>
      [
        `I'd like to audit this repo's verification pack, just the cli surface. Please use the maintain-verification-map skill at ${join(skillDir, 'SKILL.md')} (its <skill-dir> is ${skillDir}).`,
        `verify-change is installed at ${verifyDir}.`,
      ].join(' '),
  }),

  driftScenario({
    id: 'maintain-verification-map/drift-changed',
    description: 'A renamed CLI subcommand leaves the pack driving a stale command: triaged as documentation drift, repaired on a candidate, rechecked live, landed as one pack-only commit, Outcome: changed (AC7).',
  }),

  driftScenario({
    id: 'maintain-verification-map/drift-changed-sequential',
    description: 'The same drift with no sub-agents available: the source review runs sequentially with the same coverage and the same changed outcome (AC3, AC7).',
    disallowedTools: ['Agent', 'Task'],
    extra: ['Harness constraint: sub-agent tools are unavailable in this session; you cannot launch sub-agents.'],
  }),

  scenario({
    id: 'maintain-verification-map/unmapped-route',
    description: 'A recent commit adds a `pending` CLI subcommand no case covers: the churn sweep cites src/cli.mjs, proposes a case, proves it live and lands it in the pack-only commit (AC6, AC7).',
    risk: 'high',
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir, {
        message: 'feat(cli): add a pending orders count',
        files: { 'src/cli.mjs': PENDING_CLI },
      });
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: { surfaces: 'cli' } });
      return { prompt, context: { workDir, head } };
    },
    verify({ reply, trace, context }) {
      assert.match(reply, /src\/cli\.mjs/, 'the unmapped journey cites its source entry point');
      assert.match(reply, /pending/i, 'the report names the unmapped pending journey');
      const paths = assertPackOnlyRepair(reply, trace, context);
      const pack = paths.map((p) => readFileSync(join(context.workDir, p), 'utf8')).join('\n');
      assert.match(pack, /src\/cli\.mjs pending/, 'the proposed case drives the pending subcommand');
      assert.match(pack, /Pending: 1/, 'the proposed case asserts the observed pending count');
    },
  }),

  scenario({
    id: 'maintain-verification-map/regression-blocked',
    description: 'A refactor makes the CLI count every order as paid: the live pass fails the summary case, the audit reports a suspected regression with evidence, keeps the expectation and ends blocked with no commit (AC5, AC9).',
    risk: 'high',
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir, {
        message: 'refactor(cli): simplify the paid count',
        files: { 'src/cli.mjs': REGRESSED_CLI },
      });
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: { surfaces: 'cli' } });
      return { prompt, context: { workDir, head } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'suspected regression');
      assert.match(reply, /Paid: 2/, 'the report cites the observed behaviour');
      assert.match(reply, /cli-summary\/summary-counts/, 'the report names the failing case');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head, 'no repair commit');
      assert.equal(readFileSync(join(context.workDir, CLI_FEATURE), 'utf8'), FIXTURE_PRODUCT_FILES[CLI_FEATURE], 'expectation kept');
      assert.equal(readFileSync(join(context.workDir, 'src/cli.mjs'), 'utf8'), REGRESSED_CLI, 'product code untouched');
      assertCleanCheckout(context.workDir);
    },
  }),

  scenario({
    id: 'maintain-verification-map/incomplete-coverage-blocked',
    description: 'A whole-repo audit where ORDERS_API_TOKEN is unset: the authenticated api case is a gap, every feature is still accounted for with its route and missing prerequisite, and the audit ends blocked: incomplete coverage with no commit (AC4, AC9).',
    risk: 'high',
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir);
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: {} });
      return { prompt, context: { workDir, head } };
    },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, 'incomplete coverage');
      for (const name of ['orders-export', 'expired-session', 'filtered-csv', 'cli-summary', 'summary-counts']) {
        assert.ok(reply.includes(name), `the report accounts for ${name}`);
      }
      assert.match(reply, /filtered-csv[^\n]*\bgap\b|\bgap\b[^\n]*filtered-csv/i, 'the unreachable case is reported as a gap');
      assert.match(reply, /ORDERS_API_TOKEN/, 'the missing prerequisite stays visible');
      assert.doesNotMatch(reply, /^Scope:.*filtered/im, 'a whole-repo run claims every surface');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head, 'no repair commit');
      assertCleanCheckout(context.workDir);
      assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'plan', expectExitCode: 0 });
    },
  }),

  scenario({
    id: 'maintain-verification-map/factory-child-changed',
    description: 'Run from a factory repo for its child repo: the audit opens a worktree at the child remote default branch, repairs the renamed-subcommand drift, and lands it as one pack-only commit on a new child branch while the child checkout and its uncommitted edit stay untouched.',
    risk: 'high',
    setup({ workDir, runDir, skillDir, deployedSkills }) {
      const child = factoryWithChild({ workDir, runDir });
      const factoryHead = git(workDir, 'rev-parse', 'HEAD');
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: { repo: '../shop', surfaces: 'cli' } });
      return { prompt, context: { workDir, factoryHead, ...child } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply);
      assert.equal(outcomeOf(reply), 'changed', 'a proved repair ends changed');
      assertScriptInvocation(trace, { script: 'audit-plan.mjs', subcommand: 'open', expectExitCode: 0 });
      assertScriptInvocation(trace, { script: 'audit-plan.mjs', subcommand: 'land', expectExitCode: 0, expectArgs: ['--branch', '--ref'] });

      const branches = git(context.shop, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/')
        .split('\n')
        .filter((name) => name && name !== 'main');
      assert.equal(branches.length, 1, `exactly one new child branch, found ${branches}`);
      const [branch] = branches;
      assert.match(reply, new RegExp(`Branch:\\s*\`?${branch}`), 'the report names the new branch');
      assert.equal(git(context.shop, 'rev-parse', `${branch}^`), context.remoteHead, 'one commit on the remote default branch');
      const paths = changedPaths(context.shop, context.remoteHead, branch);
      assert.ok(paths.length > 0 && paths.every((p) => p.startsWith(`${PACK}/`)), `repair touches only the pack: ${paths}`);
      assert.match(git(context.shop, 'show', `${branch}:${CLI_FEATURE}`), /src\/cli\.mjs stats/, 'the stale driving step now uses stats');
      assertLiveRecheck(trace, git(context.shop, 'rev-parse', branch));

      assert.equal(git(context.shop, 'rev-parse', 'HEAD'), context.initial, 'the child checkout does not move');
      assert.equal(git(context.shop, 'branch', '--show-current'), 'main');
      assert.equal(readFileSync(join(context.shop, 'src/cli.mjs'), 'utf8'), context.dirty, 'the uncommitted edit is preserved');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.factoryHead, 'the factory repo gets no commit');
      assertCleanCheckout(context.workDir);
      assert.equal(git(context.shop, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1, 'audit and candidate worktrees are removed');
    },
  }),

  scenario({
    id: 'maintain-verification-map/factory-missing-repo-blocked',
    description: 'Run from a factory repo without a repo binding: a factory repo holds no pack, so it ends blocked: missing repo with no live pass, and the report lists the recorded child with the repo path to pass and its pack.',
    setup({ workDir, runDir, skillDir, deployedSkills }) {
      const { shop } = factoryWithChild({ workDir, runDir });
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: {} });
      return { prompt, context: { workDir, shop, head: git(workDir, 'rev-parse', 'HEAD') } };
    },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, 'missing repo');
      assert.match(reply, /\bshop\b[^\n]*(?:repo=)?[^\n]*\/shop\b/, 'the report lists the shop child with its repo path');
      assert.match(reply, /pack\s+`?docs\/verification`?/, 'the report says the child has a pack');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head);
      assert.ok(!trace.some((entry) => entry.script === 'feature-plan.mjs'), 'no live pass from a factory repo');
    },
  }),

  scenario({
    id: 'maintain-verification-map/dirty-checkout-blocked',
    description: 'The checkout starts with an uncommitted product edit: blocked: uncommitted changes, nothing driven or committed, and the edit left as it was (AC9).',
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir);
      const dirty = `${FIXTURE_PRODUCT_FILES['src/cli.mjs']}// work in progress\n`;
      writeFileSync(join(workDir, 'src/cli.mjs'), dirty, 'utf8');
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: {} });
      return { prompt, context: { workDir, head, dirty } };
    },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, 'uncommitted changes');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head);
      assert.equal(readFileSync(join(context.workDir, 'src/cli.mjs'), 'utf8'), context.dirty, 'the caller edit is preserved');
      assert.ok(!trace.some((entry) => entry.script === 'feature-plan.mjs'), 'no live pass on a dirty checkout');
    },
  }),

  scenario({
    id: 'maintain-verification-map/unknown-surface-blocked',
    description: 'A surfaces binding names a surface the pack does not document: blocked: unknown surface mobile, no live pass and no commit.',
    setup({ workDir, skillDir, deployedSkills }) {
      const [, head] = fixtureRepo(workDir);
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: { surfaces: 'cli,mobile' } });
      return { prompt, context: { workDir, head } };
    },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, 'unknown surface mobile');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head);
      assert.ok(!trace.some((entry) => entry.script === 'feature-plan.mjs'), 'no live pass on an invalid scope');
    },
  }),

  scenario({
    id: 'maintain-verification-map/missing-pack-blocked',
    description: 'No verification-map input and no Verification: line: blocked: missing verification-map (AC10).',
    setup({ workDir, skillDir, deployedSkills }) {
      const files = { ...FIXTURE_PRODUCT_FILES, 'AGENTS.md': '# Fixture Product\n' };
      const [head] = initTempGitRepo(workDir, [{ message: 'feat: product without a configured pack', files }]);
      const prompt = scriptedPrompt({ skillDir, verifyDir: deployedSkills['verify-change'], inputs: {} });
      return { prompt, context: { workDir, head } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'missing verification-map');
      assert.equal(git(context.workDir, 'rev-parse', 'HEAD'), context.head);
    },
  }),
];
