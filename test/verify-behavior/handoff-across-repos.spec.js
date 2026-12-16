import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { commit, git, runChecks, teamFolder, writeFiles } from '../helpers/team-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

const SCRIPTS = new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/', import.meta.url);
const HANDOFF = fileURLToPath(new URL('handoff.mjs', SCRIPTS));
const CHECK_PLAN = fileURLToPath(new URL('../../src/skills/sdlc/atomic/check-change/scripts/check-plan.mjs', import.meta.url));
const BRANCH = 'feat-mei-1-order-total';

const SHOP_CHECKS = ['node --test'];
const ORDERS_CHECKS = ['make test'];

/**
 * A team folder with both targets built on BRANCH: shop-web in a new bare-clone worktree, orders-api
 * on its plain clone. `io` sits outside every repo and holds the reports and handoffs.
 */
function builtTeam() {
  const t = teamFolder();
  t.io = realpathSync(mkdtempSync(join(tmpdir(), 'katana-handoff-io-')));
  t.shopTree = join(t.shopWeb, BRANCH);
  git(t.shopWeb, 'worktree', 'add', '-q', '-b', BRANCH, t.shopTree, 'main');
  writeFiles(t.shopTree, { 'src/total.mjs': 'export const total = (lines) => lines.reduce((sum, l) => sum + l.price * (l.qty ?? 1), 0);\n' });
  git(t.shopTree, 'add', '.');
  commit(t.shopTree, 'feat: total counts quantities');
  git(t.ordersApi, 'switch', '-q', '-c', BRANCH);
  writeFiles(t.ordersApi, { 'orders.txt': 'order 1 total 2\norder 2 total 4\n' });
  git(t.ordersApi, 'add', '.');
  commit(t.ordersApi, 'feat: return totals');
  const cleanup = t.cleanup;
  t.cleanup = () => {
    rmSync(t.io, { recursive: true, force: true });
    cleanup();
  };
  return t;
}

function withBuilt(fn) {
  const t = builtTeam();
  try {
    fn(t);
  } finally {
    t.cleanup();
  }
}

function checkBoth(t) {
  return {
    shop: runChecks({ cwd: t.shopTree, repo: 'shop-web', commands: SHOP_CHECKS, report: join(t.io, 'shop-web-checks.md') }),
    orders: runChecks({ cwd: t.ordersApi, repo: 'orders-api', commands: ORDERS_CHECKS, report: join(t.io, 'orders-api-checks.md') }),
  };
}

function compose(t, reports, { unchanged, shopMutation } = {}) {
  const input = {
    item: 'MEI-1',
    changed: [
      { repo: 'shop-web', worktree: t.shopTree, base: 'main', report: reports.shop, ...(shopMutation ? { mutation: shopMutation } : {}) },
      { repo: 'orders-api', worktree: t.ordersApi, base: 'main', report: reports.orders },
    ],
    unchanged: unchanged ?? [
      { repo: 'payments', checkout: t.payments },
      { repo: 'ledger', unavailable: 'not on disk' },
    ],
  };
  const run = spawnSync(process.execPath, [HANDOFF, 'compose'], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const path = join(t.io, 'handoff.md');
  writeFileSync(path, run.stdout);
  return { path, text: run.stdout };
}

function check(handoff, checkouts = {}) {
  const args = Object.entries(checkouts).flatMap(([repo, path]) => ['--checkout', `${repo}=${path}`]);
  const run = spawnSync(process.execPath, [HANDOFF, 'check', '--handoff', handoff, ...args], { encoding: 'utf8' });
  return { status: run.status, stderr: run.stderr, json: run.stdout.trim() ? JSON.parse(run.stdout) : null };
}

const sha = (cwd, ref = 'HEAD') => git(cwd, 'rev-parse', ref);

describe('handoff.mjs compose: changed bases and heads, unchanged revisions and outcomes by repo (AC5, AC6)', () => {
  test('two targets with different toolchains run their own checks in their own worktree; the home runs none', () => {
    withBuilt((t) => {
      const handoff = compose(t, checkBoth(t));
      assert.equal(handoff.text, [
        '# Build handoff',
        '',
        'Item: MEI-1',
        'Outcome: pass',
        '',
        '## Changed repos',
        '',
        '| Repo | Base | Head | Status | Mutation | Report |',
        '|---|---|---|---|---|---|',
        `| shop-web | ${sha(t.shopTree, 'main')} | ${sha(t.shopTree)} | pass | not configured | \`${join(t.io, 'shop-web-checks.md')}\` |`,
        `| orders-api | ${sha(t.ordersApi, 'main')} | ${sha(t.ordersApi)} | pass | not configured | \`${join(t.io, 'orders-api-checks.md')}\` |`,
        '',
        '## Unchanged repos',
        '',
        '| Repo | Revision |',
        '|---|---|',
        `| payments | ${sha(t.payments)} |`,
        '| ledger | unavailable: not on disk |',
        '',
        '## Checks',
        '',
        '| Repo | Command | Exit | Result |',
        '|---|---|---|---|',
        '| shop-web | `node --test` | 0 | pass |',
        '| orders-api | `make test` | 0 | pass |',
        '',
      ].join('\n'));
      assert.equal(existsSync(join(t.home, 'home-ran')), false, 'the home\'s own Checks command never ran');
      assert.deepEqual(check(handoff.path), { status: 0, stderr: '', json: { outcome: 'pass', problems: [] } });
    });
  });

  test('a report whose commands ran in the home checkout is not proof for the target (wrong checkout)', () => {
    withBuilt((t) => {
      const reports = checkBoth(t);
      reports.orders = runChecks({ cwd: t.home, repo: 'orders-api', commands: ['node home-check.mjs'], report: join(t.io, 'orders-in-home.md') });
      const handoff = compose(t, reports);
      assert.match(handoff.text, /^Outcome: fail$/m);
      assert.match(handoff.text, new RegExp(`^\\| orders-api \\| \\w+ \\| \\w+ \\| wrong checkout: ran in ${t.home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\|`, 'm'));
      const result = check(handoff.path);
      assert.equal(result.status, 1);
      assert.deepEqual(result.json.problems, [{ repo: 'orders-api', reason: `wrong checkout: ran in ${t.home}` }]);
    });
  });
});

describe('handoff.mjs check: the receiving worker rejects a handoff that proves no clean passing build (AC7)', () => {
  test('a failed command rejects the handoff, naming the repo and the command', () => {
    withBuilt((t) => {
      writeFiles(t.ordersApi, { 'orders.txt': 'order 1 sum 2\n' });
      git(t.ordersApi, 'add', '.');
      commit(t.ordersApi, 'fix: rename total');
      const handoff = compose(t, checkBoth(t));
      assert.match(handoff.text, /^Outcome: fail$/m);
      assert.match(handoff.text, /^\| orders-api \| `make test` \| 2 \| fail \|$/m);
      const result = check(handoff.path);
      assert.equal(result.status, 1);
      assert.deepEqual(result.json.problems, [{ repo: 'orders-api', reason: 'fail: make test' }]);
    });
  });

  test('a check that leaves changes in its worktree rejects the handoff, naming the files', () => {
    withBuilt((t) => {
      const reports = checkBoth(t);
      reports.shop = runChecks({ cwd: t.shopTree, repo: 'shop-web', commands: ['node --test', 'echo cache > build.log'], report: reports.shop });
      const result = check(compose(t, reports).path);
      assert.equal(result.status, 1);
      assert.deepEqual(result.json.problems, [{ repo: 'shop-web', reason: 'dirty: build.log' }]);
    });
  });

  test('a commit after the checks ran makes the report stale', () => {
    withBuilt((t) => {
      const reports = checkBoth(t);
      const checked = sha(t.shopTree);
      writeFiles(t.shopTree, { 'README.md': 'late edit\n' });
      git(t.shopTree, 'add', '.');
      commit(t.shopTree, 'docs: late edit');
      const result = check(compose(t, reports).path);
      assert.equal(result.status, 1);
      assert.deepEqual(result.json.problems, [{ repo: 'shop-web', reason: `stale: report at ${checked}` }]);
    });
  });

  test('a configured mutation command the report never ran, or ran another way, rejects the handoff', () => {
    withBuilt((t) => {
      const reports = checkBoth(t);
      const mutation = 'npx stryker run --mutate {files}';
      const missing = check(compose(t, reports, { shopMutation: mutation }).path);
      assert.equal(missing.status, 1);
      assert.deepEqual(missing.json.problems, [{ repo: 'shop-web', reason: 'fail: mutation not run' }]);

      const ran = (command) =>
        writeFileSync(reports.shop, readFileSync(reports.shop, 'utf8').replace('## Mutation\n', `## Mutation\nMutation command: ${command}\nMutation run: completed\n`));
      ran('npx stryker run');
      assert.deepEqual(check(compose(t, reports, { shopMutation: mutation }).path).json.problems, [{ repo: 'shop-web', reason: 'fail: mutation not run' }]);

      writeFileSync(reports.shop, readFileSync(reports.shop, 'utf8').replace(/Mutation command: .*\nMutation run: completed\n/, ''));
      ran(mutation);
      const handoff = compose(t, reports, { shopMutation: mutation });
      assert.match(handoff.text, /^\| shop-web \| \w+ \| \w+ \| pass \| completed \|/m);
      assert.deepEqual(check(handoff.path).json, { outcome: 'pass', problems: [] });
    });
  });

  test('a hand-edited Outcome: pass over a failing row is still rejected', () => {
    withBuilt((t) => {
      const handoff = compose(t, checkBoth(t));
      writeFileSync(handoff.path, handoff.text.replace('| orders-api | `make test` | 0 | pass |', '| orders-api | `make test` | 1 | fail |'));
      const result = check(handoff.path);
      assert.equal(result.status, 1);
      assert.deepEqual(result.json.problems, [{ repo: 'orders-api', reason: '`make test` exit 1' }]);
    });
  });

  test('a fresh worker at other paths accepts matching checkouts and rejects one at another revision (R14)', () => {
    withBuilt((t) => {
      const handoff = compose(t, checkBoth(t));
      const worker = realpathSync(mkdtempSync(join(tmpdir(), 'katana-worker-')));
      try {
        const clone = (from, name, ref) => {
          const path = join(worker, 'checkouts', name);
          git(worker, 'clone', '-q', from, path);
          git(path, 'checkout', '-q', '--detach', ref);
          return path;
        };
        const checkouts = {
          'shop-web': clone(join(t.shopWeb, '.bare'), 'shop-web', sha(t.shopTree)),
          'orders-api': clone(t.ordersApi, 'orders-api', sha(t.ordersApi)),
          payments: clone(t.payments, 'payments', sha(t.payments)),
        };
        assert.deepEqual(check(handoff.path, checkouts).json, { outcome: 'pass', problems: [] });

        git(checkouts['orders-api'], 'checkout', '-q', '--detach', sha(t.ordersApi, 'main'));
        const result = check(handoff.path, checkouts);
        assert.equal(result.status, 1);
        assert.deepEqual(result.json.problems, [{
          repo: 'orders-api',
          reason: `checkout ${checkouts['orders-api']} at ${sha(t.ordersApi, 'main')}, handoff head ${sha(t.ordersApi)}`,
        }]);
      } finally {
        rmSync(worker, { recursive: true, force: true });
      }
    });
  });
});

describe('check-plan.mjs --repo: a report from another repo is never reused', () => {
  test('rows carry over only when the report\'s Repo: line names the repo being checked', () => {
    withBuilt((t) => {
      const { shop } = checkBoth(t);
      const plan = (repo) => {
        const run = spawnSync(process.execPath, [CHECK_PLAN, '--previous', shop, '--repo', repo], {
          cwd: t.shopTree,
          input: JSON.stringify(SHOP_CHECKS),
          encoding: 'utf8',
        });
        assert.equal(run.status, 0, run.stderr);
        return JSON.parse(run.stdout);
      };
      assert.deepEqual(plan('shop-web'), [{ command: 'node --test', exit: 0, result: 'pass' }]);
      assert.deepEqual(plan('orders-api'), [{ command: 'node --test' }]);
    });
  });
});

describe('the runner guide documents the format handoff.mjs writes and reads', () => {
  test('the documented example parses, with the same tables compose writes', async () => {
    const { parseHandoff } = await import(new URL('handoff.mjs', SCRIPTS).href);
    const doc = readFileSync(join(REPO_ROOT, 'docs/orchestration.md'), 'utf8');
    const section = doc.split('#### Build handoff format\n')[1];
    const example = /```markdown\n([\s\S]*?)\n```/.exec(section)[1];
    const parsed = parseHandoff(example);
    assert.equal(parsed.outcome, 'pass');
    assert.deepEqual(parsed.changed.map((row) => [row.repo, row.status, row.mutation]), [['shop-web', 'pass', 'not configured']]);
    assert.deepEqual(parsed.unchanged.map((row) => row.repo), ['payments', 'ledger']);
    assert.deepEqual(parsed.checks, [{ repo: 'shop-web', command: 'npm test', exit: 0, result: 'pass' }]);
    assert.deepEqual(parsed.map, { repo: 'factory', path: 'docs/verification', base: '<base sha>', candidate: '<candidate sha>' });
    withBuilt((t) => {
      // compose writes ## Map only when given the home's map; handoff-worker.spec.js covers that table.
      const headers = (markdown) => markdown.split('\n').filter((line) => /^\| Repo \|/.test(line) && line !== '| Repo | Path | Base | Candidate |');
      assert.deepEqual(headers(example), headers(compose(t, checkBoth(t)).text));
    });
  });
});

describe('build and check reports carry the stamps the handoff reads (AC5)', () => {
  const skill = (name) => readFileSync(new URL(`../../${name}/SKILL.md`, SCRIPTS), 'utf8');

  test('the shared report template stamps Repo: and Worktree:, and every skill writing a report takes checkout and repo', () => {
    const report = readFileSync(new URL('../../check-change/verification-report.md', SCRIPTS), 'utf8');
    const template = /```\n(# Verification report[\s\S]*?)```/.exec(report)[1];
    assert.match(template, /^Repo: /m);
    assert.match(template, /^Worktree: /m);
    for (const name of ['check-change', 'verify-behavior', 'verify-change', 'build-issue']) {
      const inputs = skill(name).split(/^## /m).find((section) => section.startsWith('Inputs\n'));
      for (const input of ['checkout', 'repo']) assert.match(inputs, new RegExp(`^- (\\*\\*\`\\w+\`\\*\\*, )*\\*\\*\`${input}\`\\*\\*(, \\*\\*\`\\w+\`\\*\\*)* \\(optional\\)`, 'm'), `${name}: ${input}`);
    }
    assert.match(skill('build-issue'), /`Worktree: <checkout path>`/);
  });
});
