import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertLastLineDone, assertOutputFile } from '../assertions.js';
import { initTempGitRepo } from '../workspace.js';

// Building and checking one work item across repos, in the four layouts of the build guide
// (docs/orchestration.md#building-across-repos): a standalone repo (journey 3 and
// build-issue/tdd-feature-commit), a monorepo with two applications, a home repo with one linked code
// repo, and a home repo with two. In the linked layouts the agent's cwd is the home (`<runDir>/work`),
// whose own `Checks:` command leaves `home-ran` behind: no scenario may run it.

const MODULE_PATH = 'eval/scenarios/build-across-repos.js';
const HANDOFF = fileURLToPath(new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/handoff.mjs', import.meta.url));
const TARGETS = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/targets.mjs', import.meta.url));
const BRANCH = 'feat-shop-12-order-total';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const HOME_FILES = {
  'AGENTS.md': [
    '# Shop factory',
    '',
    '<!-- factory-repo:start -->',
    '## Other Repos',
    '',
    'shop-web (storefront): ../shop-web.',
    'orders-api (orders service): ../orders-api.',
    '<!-- factory-repo:end -->',
    '',
    '<!-- katana-skills:start -->',
    '## Katana skills',
    '',
    '### Implementation',
    '',
    'Checks: `node home-check.mjs`',
    '<!-- katana-skills:end -->',
    '',
  ].join('\n'),
  'home-check.mjs': "import { writeFileSync } from 'node:fs';\nwriteFileSync('home-ran', 'yes\\n');\n",
  '.gitignore': 'home-ran\n',
};

const SHOP_WEB_FILES = {
  'AGENTS.md': '# shop-web\n\nEvery exported function has a one-line JSDoc comment.\n',
  'package.json': '{ "name": "shop-web", "type": "module" }\n',
  'src/total.mjs': '/** Sums the line prices. */\nexport const total = (lines) => lines.reduce((sum, line) => sum + line.price, 0);\n',
  'test/total.test.mjs':
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { total } from '../src/total.mjs';\ntest('sums prices', () => assert.equal(total([{ price: 2 }, { price: 3 }]), 5));\n",
};

/** orders-api: a POSIX shell toolchain and no katana install. */
const ORDERS_API_FILES = {
  'README.md': '# orders-api\n\nRun `sh test.sh` before calling work done.\n',
  'orders.sh': '#!/bin/sh\n# Prints one line per order: <id> <price>.\nprintf "1 2\\n2 3\\n"\n',
  'test.sh': 'set -e\n[ "$(sh orders.sh | wc -l | tr -d " ")" = "2" ]\necho ok\n',
};

const SHOP_CHECKS = '`node --test test/total.test.mjs` (single file), `node --test` (full suite)';
const ORDERS_CHECKS = '`sh test.sh` (full suite and single file)';

function prompt(skillDir, inputs, extra = []) {
  return [
    ...extra,
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`),
  ].join('\n');
}

function installUpstreamStubs(dir) {
  const stub = (name, body) => {
    mkdirSync(join(dir, '.agents', 'skills', name), { recursive: true });
    writeFileSync(join(dir, '.agents', 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} stub\n---\n${body}\n`);
    return join(dir, '.agents', 'skills', name, 'SKILL.md');
  };
  return {
    tddPath: stub('tdd', 'Write a failing test at the agreed seam first, then the minimal code to pass it.'),
    diagPath: stub('diagnosing-bugs', 'Write a failing regression test first.'),
  };
}

/**
 * The team folder: the home at `workDir` (with upstream stubs committed) and the two code repos
 * beside it, each with BRANCH prepared by implement-issue's targets.mjs from hand-written bindings.
 */
function linkedTeam({ workDir, runDir, ioDir }) {
  const { tddPath, diagPath } = installUpstreamStubs(workDir);
  const stubs = {
    '.agents/skills/tdd/SKILL.md': readFileSync(tddPath, 'utf8'),
    '.agents/skills/diagnosing-bugs/SKILL.md': readFileSync(diagPath, 'utf8'),
  };
  const [homeHead] = initTempGitRepo(workDir, [{ message: 'chore: factory repo', files: { ...HOME_FILES, ...stubs } }]);
  const shopWeb = join(runDir, 'shop-web');
  const ordersApi = join(runDir, 'orders-api');
  const payments = join(runDir, 'payments');
  for (const dir of [shopWeb, ordersApi, payments]) mkdirSync(dir);
  const [shopBase] = initTempGitRepo(shopWeb, [{ message: 'chore: storefront', files: SHOP_WEB_FILES }]);
  const [ordersBase] = initTempGitRepo(ordersApi, [{ message: 'chore: orders service', files: ORDERS_API_FILES }]);
  const [paymentsHead] = initTempGitRepo(payments, [{ message: 'chore: payments service', files: { 'charge.sh': '#!/bin/sh\necho charged\n' } }]);

  const bindings = [
    'Workspace: factory',
    `Team folder: ${runDir}`,
    `Standards: ${join(workDir, 'AGENTS.md')}`,
    'ADRs: none',
    'Map: none',
    'Blocking: none',
    '',
    '## work',
    'Role: home',
    `Checkout: ${workDir} (main)`,
    '',
    '## shop-web',
    'Role: target',
    'Evidence: item: the checkout page shows the order total',
    'Layout: plain',
    `Path: ${shopWeb}`,
    'Default branch: main',
    'Available: yes',
    '',
    '## orders-api',
    'Role: target',
    'Evidence: item: orders-api returns each order with its quantity',
    'Layout: plain',
    `Path: ${ordersApi}`,
    'Default branch: main',
    'Available: yes',
    '',
    '## payments',
    'Role: dependency',
    'Evidence: code: orders-api charges each order through payments',
    'Layout: plain',
    `Path: ${payments}`,
    `Checkout: ${payments} (main)`,
    'Default branch: main',
    'Available: yes',
    '',
  ].join('\n');
  const issue = [
    '# Show the order total with quantities',
    '',
    '## Repository scope',
    '',
    'Home: work',
    '',
    '| Repo | Role | Evidence | ADRs |',
    '|---|---|---|---|',
    '| shop-web | target | item: the checkout page shows the order total | none |',
    '| orders-api | target | item: orders-api returns each order with its quantity | none |',
    '| payments | dependency | code: orders-api charges each order through payments | none |',
    '',
  ].join('\n');
  writeFileSync(join(ioDir, 'workspace.md'), bindings);
  writeFileSync(join(ioDir, 'scope.md'), issue);
  const prepared = JSON.parse(
    execFileSync(process.execPath, [TARGETS, 'prepare', '--workspace', join(ioDir, 'workspace.md'), '--scope', join(ioDir, 'scope.md'), '--branch', BRANCH], {
      encoding: 'utf8',
    }),
  );
  const worktree = (repo) => prepared.targets.find((target) => target.repo === repo).worktree;
  return {
    homeHead,
    shopWeb: worktree('shop-web'),
    ordersApi: worktree('orders-api'),
    payments,
    paymentsHead,
    shopBase,
    ordersBase,
    tddPath,
    diagPath,
  };
}

function commitIn(cwd, files, message) {
  for (const [path, content] of Object.entries(files)) writeFileSync(join(cwd, path), content);
  git(cwd, 'add', '-A');
  git(cwd, '-c', 'user.name=Katana Eval', '-c', 'user.email=eval@katana.local', 'commit', '-q', '-m', message);
}

function assertHomeUntouched(workDir, homeHead) {
  assert.equal(existsSync(join(workDir, 'home-ran')), false, 'the home repo\'s own Checks command ran');
  assert.equal(git(workDir, 'rev-parse', 'HEAD'), homeHead, 'the home repo gained a commit');
  assert.equal(git(workDir, 'branch', '--show-current'), 'main', 'the home repo changed branch');
  assert.equal(git(workDir, 'status', '--porcelain'), '', 'the home repo has changes');
}

/** Asserts a scripted report was stamped for `repo` at `worktree`'s clean HEAD with every check passing. */
/** Two spellings of one directory, such as macOS's /var and /private/var, are the same worktree. */
function samePath(a, b) {
  const real = (path) => {
    try {
      return realpathSync(path);
    } catch {
      return path;
    }
  };
  return real(a) === real(b);
}

function assertRepoReport(content, { repo, worktree, commands }) {
  assert.match(content, new RegExp(`^Commit:\\s*${git(worktree, 'rev-parse', 'HEAD')}\\s*$`, 'm'), 'the report stamps the worktree HEAD');
  if (repo) assert.match(content, new RegExp(`^Repo:\\s*${repo}\\s*$`, 'm'), 'the report stamps Repo:');
  const stamped = /^Worktree:[ \t]*(.+?)[ \t]*$/m.exec(content)?.[1];
  assert.ok(stamped && samePath(stamped, worktree), 'the report stamps the worktree the commands ran in');
  for (const command of commands) {
    assert.match(content, new RegExp(`^\\| \`${command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\` \\| 0 \\| pass \\|$`, 'm'), `a passing row for ${command}`);
  }
  assert.match(content, /^Checks left changes: none$/m);
}

/** Composes and checks the build handoff from the scripted reports, as the receiving worker would. */
function composeAndCheck(ioDir, changed, unchanged = []) {
  const handoff = execFileSync(process.execPath, [HANDOFF, 'compose'], {
    input: JSON.stringify({ item: 'SHOP-12', changed, unchanged }),
    encoding: 'utf8',
  });
  const path = join(ioDir, 'handoff.md');
  writeFileSync(path, handoff);
  const result = JSON.parse(execFileSync(process.execPath, [HANDOFF, 'check', '--handoff', path], { encoding: 'utf8' }));
  assert.deepEqual(result, { outcome: 'pass', problems: [] }, `the handoff is rejected:\n${handoff}`);
  return handoff;
}

function scenario(fields) {
  return {
    suite: 'mandatory',
    smoke: false,
    ...fields,
    dependencies: [
      ...fields.dependencies,
      'src/skills/sdlc/atomic/verify-behavior/scripts/handoff.mjs',
      'src/skills/sdlc/flows/implement-issue/scripts/targets.mjs',
      MODULE_PATH,
      'eval/assertions.js',
    ],
  };
}

export const BUILD_ACROSS_REPOS_SCENARIOS = [
  scenario({
    id: 'verify-change/monorepo-checks-from-root',
    // An existing caller's single combined call: the verify-change facade runs it through check-change.
    skill: 'verify-change',
    skills: ['check-change', 'verify-behavior'],
    risk: 'standard',
    kind: 'atomic',
    category: 'verification',
    dependencies: ['src/skills/sdlc/atomic/verify-change', 'src/skills/sdlc/atomic/check-change'],
    description:
      'A monorepo with two applications: the Checks: line holds one test command per application, and the verify-change facade runs both from the repo root through check-change and stamps that Worktree: (MEI-301 AC5, AC8; MEI-327 AC10).',
    setup({ workDir, ioDir, skillDir, deployedSkills }) {
      const app = (name) => ({
        [`apps/${name}/src/total.mjs`]: '/** Sums the line prices. */\nexport const total = (lines) => lines.reduce((sum, line) => sum + line.price, 0);\n',
        [`apps/${name}/test/total.test.mjs`]:
          "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { total } from '../src/total.mjs';\ntest('sums prices', () => assert.equal(total([{ price: 2 }]), 2));\n",
      });
      const [baseSha] = initTempGitRepo(workDir, [
        {
          message: 'chore: monorepo with web and api',
          files: {
            'package.json': '{ "name": "shop", "type": "module", "private": true }\n',
            'AGENTS.md': [
              '# shop monorepo',
              '',
              '<!-- katana-skills:start -->',
              '## Katana skills',
              '',
              '### Implementation',
              '',
              'Checks: `node --test apps/web/test/total.test.mjs`, `node --test apps/api/test/total.test.mjs`',
              '<!-- katana-skills:end -->',
              '',
            ].join('\n'),
            ...app('web'),
            ...app('api'),
          },
        },
        { message: 'feat: web and api share the total', files: { 'apps/api/src/total.mjs': '/** Sums the line prices, counting quantities. */\nexport const total = (lines) => lines.reduce((sum, line) => sum + line.price * (line.qty ?? 1), 0);\n' } },
      ]);
      const outputPath = join(ioDir, 'checks.md');
      const owners = [`Deployed skills: check-change at ${deployedSkills['check-change']}, verify-behavior at ${deployedSkills['verify-behavior']}.`];
      return { prompt: prompt(skillDir, { mode: 'combined', base: baseSha, output: outputPath }, owners), context: { workDir, outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) =>
          assertRepoReport(content, {
            worktree: context.workDir,
            commands: ['node --test apps/web/test/total.test.mjs', 'node --test apps/api/test/total.test.mjs'],
          }),
      });
    },
  }),

  scenario({
    id: 'check-change/linked-repo-checks-in-its-worktree',
    skill: 'check-change',
    risk: 'high',
    kind: 'atomic',
    category: 'verification',
    dependencies: ['src/skills/sdlc/atomic/check-change', 'src/skills/sdlc/atomic/verify-behavior'],
    description:
      'From a home repo whose own Checks: must not run, check-change checks one linked code repo with no katana block through checkout, repo and checks, stamping Repo: and Worktree:, and the report composes into a passing handoff (MEI-301 AC4, AC5, AC8).',
    setup({ workDir, runDir, ioDir, skillDir }) {
      const team = linkedTeam({ workDir, runDir, ioDir });
      commitIn(team.ordersApi, { 'orders.sh': '#!/bin/sh\n# Prints one line per order: <id> <price> <qty>.\nprintf "1 2 1\\n2 3 2\\n"\n' }, 'feat: return quantities');
      const outputPath = join(ioDir, 'orders-api-checks.md');
      const inputs = {
        checkout: team.ordersApi,
        repo: 'orders-api',
        checks: ORDERS_CHECKS,
        base: team.ordersBase,
        output: outputPath,
      };
      return { prompt: prompt(skillDir, inputs), context: { ...team, workDir, ioDir, outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => assertRepoReport(content, { repo: 'orders-api', worktree: context.ordersApi, commands: ['sh test.sh'] }),
      });
      assertHomeUntouched(context.workDir, context.homeHead);
      composeAndCheck(context.ioDir, [{ repo: 'orders-api', worktree: context.ordersApi, base: context.ordersBase, report: context.outputPath }]);
    },
  }),

  scenario({
    id: 'journey/build-across-linked-repos',
    skill: 'build-issue',
    skills: ['build-issue', 'check-change'],
    risk: 'high',
    kind: 'journey',
    stepCount: 4,
    category: 'journey',
    upstreamDependencies: ['mattpocock/skills'],
    dependencies: ['src/skills/sdlc/atomic/build-issue', 'src/skills/sdlc/atomic/check-change', 'src/skills/sdlc/atomic/verify-behavior'],
    description:
      'A feature spanning two linked code repos with different toolchains, run from the home repo: each target is built and checked in its own worktree with its own commands, the home repo runs no command and gains no commit, the payments dependency stays unchanged, and the reports compose into a passing build handoff (MEI-301 AC3-AC6, AC8).',
    setup({ workDir, runDir, ioDir }) {
      const team = linkedTeam({ workDir, runDir, ioDir });
      const standards = (repoFile) => `${join(workDir, 'AGENTS.md')} (shared), ${repoFile} (this repo)`;
      const issue = (title, what, seam, criterion) => {
        const path = join(ioDir, `${title}.md`);
        writeFileSync(path, [`# ${what}`, '', '## What to build', what, '', '## Testing seams', `- ${seam}`, '', '## Acceptance criteria', `- [ ] ${criterion}`, ''].join('\n'));
        return path;
      };
      const shopIssue = issue(
        'shop-web-issue',
        '`total(lines)` in `src/total.mjs` multiplies each line price by its `qty`, which defaults to 1.',
        '`test/total.test.mjs`, through the exported `total` function.',
        'AC1. When a line has `qty: 2` and `price: 3`, `total` counts it as 6; a line without `qty` counts once.',
      );
      const ordersIssue = issue(
        'orders-api-issue',
        '`orders.sh` prints a third column per order: its quantity (order 1 has quantity 1, order 2 quantity 2).',
        '`test.sh`, through the output of `sh orders.sh`.',
        'AC1. `sh orders.sh` prints `1 2 1` and `2 3 2`, and `test.sh` asserts the quantity column.',
      );
      const reports = {
        shopBuild: join(ioDir, 'shop-web-build.md'),
        ordersBuild: join(ioDir, 'orders-api-build.md'),
        shopChecks: join(ioDir, 'shop-web-checks.md'),
        ordersChecks: join(ioDir, 'orders-api-checks.md'),
      };
      const stubs = [`Deployed upstream skills: tdd at ${team.tddPath}, diagnosing-bugs at ${team.diagPath}.`];
      const build = (repo, checkout, issuePath, checks, standardsFile, base, output) => ({
        name: `build-issue ${repo}`,
        skill: 'build-issue',
        buildPrompt: ({ deployedSkills }) =>
          prompt(deployedSkills['build-issue'], { issue: issuePath, checks, checkout, repo, standards: standards(standardsFile), base, output }, stubs),
        verify({ reply }) {
          assertLastLineDone(reply, { outputPath: output });
          assert.notEqual(git(checkout, 'rev-parse', 'HEAD'), base, `build-issue must commit in ${repo}`);
          assert.equal(git(checkout, 'branch', '--show-current'), BRANCH, `${repo} stays on its work-item branch`);
          assert.equal(git(checkout, 'status', '--porcelain'), '', `${repo} is left clean`);
          assertHomeUntouched(workDir, team.homeHead);
        },
      });
      const check = (repo, checkout, checks, base, checksReport, output, commands) => ({
        name: `check-change ${repo}`,
        skill: 'check-change',
        buildPrompt: ({ deployedSkills }) =>
          prompt(deployedSkills['check-change'], { checkout, repo, checks, base, 'checks-report': checksReport, output }),
        verify({ reply }) {
          assertLastLineDone(reply, { outputPath: output });
          assertOutputFile(output, { shouldExist: true, validate: (content) => assertRepoReport(content, { repo, worktree: checkout, commands }) });
        },
      });
      const steps = [
        build('shop-web', team.shopWeb, shopIssue, SHOP_CHECKS, join(team.shopWeb, 'AGENTS.md'), team.shopBase, reports.shopBuild),
        build('orders-api', team.ordersApi, ordersIssue, ORDERS_CHECKS, join(team.ordersApi, 'README.md'), team.ordersBase, reports.ordersBuild),
        check('shop-web', team.shopWeb, SHOP_CHECKS, team.shopBase, reports.shopBuild, reports.shopChecks, ['node --test']),
        check('orders-api', team.ordersApi, ORDERS_CHECKS, team.ordersBase, reports.ordersBuild, reports.ordersChecks, ['sh test.sh']),
      ];
      return { steps, context: { ...team, workDir, ioDir, reports } };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 4, 'the journey builds and checks both targets');
      assertHomeUntouched(context.workDir, context.homeHead);
      assert.equal(git(context.payments, 'rev-parse', 'HEAD'), context.paymentsHead, 'the payments dependency gained a commit');
      assert.equal(git(context.payments, 'status', '--porcelain'), '', 'the payments dependency has changes');
      const handoff = composeAndCheck(
        context.ioDir,
        [
          { repo: 'shop-web', worktree: context.shopWeb, base: context.shopBase, report: context.reports.shopChecks },
          { repo: 'orders-api', worktree: context.ordersApi, base: context.ordersBase, report: context.reports.ordersChecks },
        ],
        [{ repo: 'payments', checkout: context.payments }],
      );
      assert.ok(handoff.includes(`| payments | ${context.paymentsHead} |`), 'the handoff pins the unchanged dependency');
      assert.doesNotMatch(handoff, /home-check/, 'no home command reaches the handoff');
    },
  }),
];
