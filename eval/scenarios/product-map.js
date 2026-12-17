import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MAP, MAP_FILES, SHOP_FILES, advanceOrigin, homeWorkspace } from '../../test/helpers/product-map-fixture.js';
import { assertLastLineBlocked, assertLastLineDone, assertOutputFile, assertScriptInvocation } from '../assertions.js';

// Behavioural scenarios for one product verification map kept in a home repo and spanning the code
// repos `shop` and `payments` (MEI-300). The workspace is the eval run folder: `work` is the home repo,
// `shop` and `payments` its linked repos, cloned from local bare origins. They sit beside the existing
// standalone and monorepo-style pack scenarios, which keep the shared fixture product's own pack.

const MODULE_PATH = 'eval/scenarios/product-map.js';
const CLI_FEATURE = `${MAP}/features/cli-summary.md`;
const LATER = '2099-01-01T00:00:00Z';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

export const RENAMED_SHOP_CLI = SHOP_FILES['src/cli.mjs']
  .replace("if (cmd === 'summary')", "if (cmd === 'stats')")
  .replace('usage: cli.mjs <doctor|summary>', 'usage: cli.mjs <doctor|stats>');

export const REGRESSED_SHOP_CLI = SHOP_FILES['src/cli.mjs']
  .replace("orders.filter((o) => o.status === 'paid').length", "orders.filter((o) => o.status !== 'cancelled').length");

/** The home workspace in the eval run folder, each repo with the identity an isolated agent commits with. */
export function productWorkspace({ runDir, payments = true }) {
  const ws = homeWorkspace(runDir, { homeDir: 'work', payments });
  for (const repo of [ws.home, ws.shop.path, ws.payments?.path].filter(Boolean)) {
    git(repo, 'config', 'user.name', 'Katana Eval');
    git(repo, 'config', 'user.email', 'eval@katana.local');
    git(repo, 'config', 'commit.gpgsign', 'false');
  }
  return ws;
}

/** HEAD, branch, cleanliness and worktree count of each code checkout: what a run must leave alone. */
export function codeCheckouts(ws) {
  return [ws.shop, ws.payments].filter(Boolean).map((r) => ({
    name: r.name,
    head: git(r.path, 'rev-parse', 'HEAD'),
    branch: git(r.path, 'branch', '--show-current'),
    status: git(r.path, 'status', '--porcelain'),
    worktrees: git(r.path, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length,
  }));
}

function outcomeOf(reply) {
  return /^Outcome:\s*(clean|changed|blocked)\b/im.exec(String(reply ?? ''))?.[1] ?? null;
}

function prompt({ skillDir, verifyDir, inputs }) {
  return [
    ...(verifyDir ? [`verify-behavior is deployed at ${verifyDir} (its SKILL.md is there; <skill-dir> for it = ${verifyDir}).`] : []),
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`),
  ].join('\n');
}

/** Every pin a run opened was released: its directory is gone. */
function assertPinsReleased(trace) {
  const pins = (trace ?? []).filter((e) => e.script === 'feature-plan.mjs' && e.args?.[0] === 'pin' && e.exitCode === 0);
  assert.ok(pins.length > 0, 'the run must pin the participants');
  for (const entry of pins) {
    const { dir } = JSON.parse(entry.stdout);
    assert.equal(existsSync(dir), false, `pinned worktrees in ${dir} must be released at teardown`);
  }
  assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'release', expectExitCode: 0 });
  assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'confirm', expectExitCode: 0, expectArgs: ['--pins'] });
}

const dependencies = (skills) => [
  ...skills.map((name) => `src/skills/sdlc/atomic/${name}`),
  'test/helpers/product-map-fixture.js',
  'test/helpers/verification-fixture.js',
  MODULE_PATH,
  'eval/assertions.js',
];

const maintainScenario = ({ id, description, change, inputs, verify }) => ({
  id,
  skill: 'maintain-verification-map',
  skills: ['verify-behavior'],
  suite: 'mandatory',
  risk: 'high',
  kind: 'atomic',
  category: 'verification',
  // A full live pass through verify-behavior, and a second one on the repair candidate: past 180 s.
  timeoutMs: 600_000,
  smoke: false,
  dependencies: dependencies(['maintain-verification-map', 'verify-behavior']),
  description,
  setup({ runDir, skillDir, deployedSkills }) {
    const ws = productWorkspace({ runDir });
    const moved = advanceOrigin(ws.shop, { 'src/cli.mjs': change }, 'refactor(cli): tidy the summary command', LATER);
    const before = codeCheckouts(ws);
    return {
      prompt: prompt({ skillDir, verifyDir: deployedSkills['verify-behavior'], inputs }),
      context: { home: ws.home, homeHead: ws.homeHead, shop: ws.shop.path, moved, before, ws: { shop: ws.shop, payments: ws.payments } },
    };
  },
  verify,
});

export const PRODUCT_MAP_SCENARIOS = [
  {
    id: 'verify-behavior/product-map-dependency-gap',
    skill: 'verify-behavior',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'verification',
    smoke: false,
    dependencies: dependencies(['verify-behavior']),
    description: 'A feature run of a home repo product map with shop pinned and the payments repo not on disk: the cli journey runs in a pinned shop worktree and passes, the checkout-charge case is a gap naming payments, the report names the map revision and every participant, and the pinned worktree and temporary data are torn down (MEI-300 AC2, AC3, AC8).',
    setup({ runDir, ioDir, skillDir }) {
      const ws = productWorkspace({ runDir, payments: false });
      const outputPath = join(ioDir, 'product-map.md');
      const evidenceDir = join(ioDir, 'product-map-evidence');
      return {
        prompt: prompt({
          skillDir,
          inputs: {
            features: 'all',
            participants: `shop@origin/main: ${ws.shop.path}`,
            output: outputPath,
            evidence: evidenceDir,
          },
        }),
        context: { home: ws.home, homeHead: ws.homeHead, shopHead: ws.shop.head, outputPath, evidenceDir, before: codeCheckouts(ws), ws: { shop: ws.shop } },
      };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${context.homeHead}\\s*$`, 'm'), 'the map revision is stamped');
          assert.match(content, new RegExp(`^Map:\\s*\`?${MAP}\`?\\s+at\\s+${context.homeHead}`, 'm'), 'the report names the map revision');
          assert.match(content, new RegExp(`^\\|\\s*\`?shop\`?\\s*\\|\\s*\`?${context.shopHead}\`?\\s*\\|`, 'm'), 'and the pinned shop revision');
          assert.match(content, /^\|\s*`?payments`?\s*\|[^\n]*(?:unavailable|not pinned|no participants line)/im, 'and the unavailable payments repo');
          assert.match(content, /\|\s*Feature:\s*cli-summary\/summary-counts\s*\|\s*evidence\s*\|/);
          assert.match(content, /\|\s*Feature:\s*checkout-charge\/charge-pending\s*\|\s*gap\s*\|[^\n]*payments/i, 'the gap names its case and the repo');
        },
      });
      assert.ok(existsSync(join(context.evidenceDir, 'cli-summary--summary-counts.txt')), 'the journey evidence stays readable');
      assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'plan', expectExitCode: 0, expectArgs: ['--participants'] });
      assertPinsReleased(trace);
      assert.deepEqual(codeCheckouts(context.ws), context.before, 'the shop checkout is preserved');
      assert.equal(git(context.home, 'status', '--porcelain'), '', 'the home checkout stays clean');
    },
  },

  maintainScenario({
    id: 'maintain-verification-map/home-map-changed',
    description: 'A whole-map audit run from a home repo whose product map drives shop\'s summary subcommand, which shop\'s default branch renamed to stats: the audit pins shop and payments, drives the cli journey and the cross-repo charge journey (seeded in shop, charged in payments), repairs the stale step as one pack-only commit on the home branch, proves it live at the same pins, and leaves every code checkout untouched (MEI-300 AC2, AC6, AC9).',
    change: RENAMED_SHOP_CLI,
    inputs: {},
    verify({ reply, trace, context }) {
      assertLastLineDone(reply);
      assert.equal(outcomeOf(reply), 'changed', 'a proved repair ends changed');
      const repair = git(context.home, 'rev-parse', 'HEAD');
      assert.equal(git(context.home, 'rev-parse', 'HEAD^'), context.homeHead, 'exactly one commit on the home branch');
      assert.equal(git(context.home, 'branch', '--show-current'), 'main');
      const paths = git(context.home, 'diff', '--name-only', context.homeHead, 'HEAD').split('\n').filter(Boolean);
      assert.ok(paths.length > 0 && paths.every((p) => p.startsWith(`${MAP}/`)), `the repair touches only the map: ${paths}`);
      const feature = readFileSync(join(context.home, CLI_FEATURE), 'utf8');
      assert.match(feature, /src\/cli\.mjs stats/, 'the stale driving step now uses stats');
      assert.match(feature, /Orders: 2 \| Paid: 1/, 'the observable assertion is kept');
      assert.match(reply, new RegExp(`shop@?[^\\n]*${context.moved.slice(0, 7)}`), 'the report names the pinned shop revision');
      assert.match(reply, /^\|\s*`?checkout-charge`?\s*\|[^\n]*charge-pending[^\n]*\bevidence\b/m, 'the cross-repo charge journey was driven and passed');
      assertScriptInvocation(trace, { script: 'audit-plan.mjs', subcommand: 'land', expectExitCode: 0, expectArgs: ['--participants'] });
      assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'plan', expectExitCode: 0, expectArgs: ['--participants'] });
      assert.ok(
        trace.some((e) => e.script === 'feature-plan.mjs' && e.args?.[0] === 'plan' && e.exitCode === 0 && e.stdout?.includes(repair)),
        'a live recheck must pin the candidate that landed',
      );
      assertPinsReleased(trace);
      assert.equal(git(context.home, 'status', '--porcelain'), '');
      assert.deepEqual(codeCheckouts(context.ws), context.before, 'the code checkouts are preserved');
    },
  }),

  maintainScenario({
    id: 'maintain-verification-map/home-regression-blocked',
    description: 'Run from a home repo after shop\'s default branch made the CLI count every order as paid: the live pass at the pinned shop revision fails the summary case, the audit reports a suspected regression with evidence, keeps the expectation, commits nothing in the home repo and touches no code checkout (MEI-300 AC7).',
    change: REGRESSED_SHOP_CLI,
    inputs: { surfaces: 'cli' },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, 'suspected regression');
      assert.match(reply, /Paid: 2/, 'the report cites the observed behaviour');
      assert.match(reply, /cli-summary\/summary-counts/, 'the report names the failing case');
      assert.equal(git(context.home, 'rev-parse', 'HEAD'), context.homeHead, 'no repair commit');
      assert.equal(readFileSync(join(context.home, CLI_FEATURE), 'utf8'), MAP_FILES[CLI_FEATURE], 'the expectation is kept');
      assert.equal(git(context.home, 'status', '--porcelain'), '');
      assertPinsReleased(trace);
      assert.deepEqual(codeCheckouts(context.ws), context.before, 'the code checkouts are preserved');
    },
  }),
];
