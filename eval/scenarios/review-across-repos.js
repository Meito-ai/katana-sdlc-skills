import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { commit, git, runChecks, writeFiles } from '../../test/helpers/team-fixture.js';
import { assertLastLineDone, assertOutputFile, assertScriptInvocation } from '../assertions.js';
import { initBareRemote, initTempGitRepo } from '../workspace.js';

// Reviewing, fixing and publishing one work item across repos (MEI-303). The home is the agent's cwd
// (`work`); shop-web and orders-api sit beside it in the run folder, each on BRANCH with its own
// passing tests. Both change a file at the same relative path, `src/api.mjs`: orders-api renames the
// order's `total` to `amount`, and shop-web adds a label that still reads `total`, so each repo passes
// alone and the contract fails only in combination. shop-web's own standard asks for a JSDoc line on
// every export; orders-api has no such rule.

const MODULE_PATH = 'eval/scenarios/review-across-repos.js';
const HANDOFF = fileURLToPath(new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/handoff.mjs', import.meta.url));
const PR_SET = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/pr-set.mjs', import.meta.url));
const BRANCH = 'feat-shop-12-order-label';
const TEST = 'node --test';

const HOME_FILES = {
  'AGENTS.md': [
    '# Shop factory',
    '',
    'Shared standard: an order crosses from orders-api to shop-web as the object `order(id)` returns.',
    '',
    '<!-- factory-repo:start -->',
    '## Other Repos',
    '',
    'shop-web (storefront): ../shop-web.',
    'orders-api (orders service): ../orders-api.',
    '<!-- factory-repo:end -->',
    '',
  ].join('\n'),
};

const ORDERS_BASE = {
  'AGENTS.md': '# orders-api\n\nKeep functions pure.\n',
  'package.json': '{ "name": "orders-api", "type": "module" }\n',
  'src/api.mjs': 'export const order = (id) => ({ id, total: 5 });\n',
  'test/api.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { order } from '../src/api.mjs';\ntest('prices an order', () => assert.equal(order(1).total, 5));\n",
};
const ORDERS_CHANGE = {
  'src/api.mjs': "export const order = (id) => ({ id, amount: 5 });\nexport const currency = () => 'EUR';\n",
  'test/api.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { order } from '../src/api.mjs';\ntest('prices an order', () => assert.equal(order(1).amount, 5));\n",
};

const SHOP_BASE = {
  'AGENTS.md': '# shop-web\n\nEvery exported function has a one-line JSDoc comment.\n',
  'package.json': '{ "name": "shop-web", "type": "module" }\n',
  'src/api.mjs': '/** Formats the price of an order from orders-api. */\nexport const price = (order) => `€${order.total}`;\n',
  'test/api.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { price } from '../src/api.mjs';\ntest('formats a price', () => assert.equal(price({ total: 5 }), '€5'));\n",
};
const SHOP_CHANGE = {
  'src/api.mjs': '/** Formats the price of an order from orders-api. */\nexport const price = (order) => `€${order.total}`;\nexport const label = (order) => `Order ${order.id}: ${price(order)}`;\n',
  'test/api.test.mjs': "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { label, price } from '../src/api.mjs';\ntest('formats a price', () => assert.equal(price({ total: 5 }), '€5'));\ntest('labels an order', () => assert.equal(label({ id: 1, total: 5 }), 'Order 1: €5'));\n",
};

const ISSUE = [
  '# Label orders with the renamed amount',
  '',
  '## Approved design',
  'orders-api renames the order price from `total` to `amount` and keeps no `total`. Consumers adapt: shop-web reads `amount`.',
  '',
  '## Acceptance criteria',
  "- [ ] AC1. orders-api's `order(id)` returns the price as `amount`.",
  "- [ ] AC2. shop-web's `label(order)` shows `Order <id>: €<amount>` for an order orders-api returns.",
  '',
].join('\n');

function prompt(skillDir, inputs, extra = []) {
  return [
    ...extra,
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value.includes('\n') ? `\n${value.replace(/^/gm, '  ')}` : value}`),
  ].join('\n');
}

function repo(dir, base, change) {
  mkdirSync(dir, { recursive: true });
  const [baseSha] = initTempGitRepo(dir, [{ message: 'chore: base', files: base }]);
  git(dir, 'switch', '-q', '-c', BRANCH);
  writeFiles(dir, change);
  git(dir, 'add', '-A');
  commit(dir, 'feat: order label');
  return { path: dir, base: baseSha, head: git(dir, 'rev-parse', 'HEAD') };
}

/**
 * The home at `workDir`, both changed repos on BRANCH with their own passing checks, the build handoff
 * and the integrated report of the combined run, which could not drive AC2 and left it a gap.
 */
export function reviewedItem({ workDir, runDir, ioDir }) {
  const [homeHead] = initTempGitRepo(workDir, [{ message: 'chore: factory repo', files: HOME_FILES }]);
  const shop = repo(join(runDir, 'shop-web'), SHOP_BASE, SHOP_CHANGE);
  const orders = repo(join(runDir, 'orders-api'), ORDERS_BASE, ORDERS_CHANGE);
  const reports = {
    shop: runChecks({ cwd: shop.path, repo: 'shop-web', commands: [TEST], report: join(ioDir, 'shop-web-checks.md') }),
    orders: runChecks({ cwd: orders.path, repo: 'orders-api', commands: [TEST], report: join(ioDir, 'orders-api-checks.md') }),
  };
  const handoff = join(ioDir, 'handoff.md');
  writeFileSync(handoff, execFileSync(process.execPath, [HANDOFF, 'compose'], {
    encoding: 'utf8',
    input: JSON.stringify({
      item: 'SHOP-12',
      changed: [
        { repo: 'shop-web', worktree: shop.path, base: shop.base, report: reports.shop },
        { repo: 'orders-api', worktree: orders.path, base: orders.base, report: reports.orders },
      ],
      unchanged: [],
    }),
  }));
  const verification = join(ioDir, 'integrated.md');
  writeFileSync(verification, [
    '# Verification report', '', `Commit: ${homeHead}`, 'Branch: detached', `Handoff: ${handoff}`, 'Map: none', '',
    '## Checks', 'Handoff checks: pass', '| Repo | Command | Exit | Result |', '|---|---|---|---|',
    `| shop-web | \`${TEST}\` | 0 | pass |`, `| orders-api | \`${TEST}\` | 0 | pass |`, '',
    '## Mutation', 'Mutation: not configured', '',
    '## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|',
    `| shop-web | changed | ${shop.base} | ${shop.head} | pinned |`,
    `| orders-api | changed | ${orders.base} | ${orders.head} | pinned |`,
    `| work | home | | ${homeHead} | checkout |`, '',
    '## Evidence', 'Evidence: off', '| Criterion | Result | Where |', '|---|---|---|',
    `| AC1 | evidence | orders-api \`${TEST}\` asserts order(1).amount is 5 · commit ${homeHead} |`,
    `| AC2 | gap | no runner drives shop-web against orders-api in this product · commit ${homeHead} |`, '',
  ].join('\n'));
  const participants = `shop-web@${shop.head}: ${shop.path}\norders-api@${orders.head}: ${orders.path}`;
  const workspace = join(ioDir, 'workspace.md');
  writeFileSync(workspace, [
    'Workspace: factory', `Team folder: ${runDir}`, `Standards: ${join(workDir, 'AGENTS.md')}`, 'ADRs: none', 'Map: none', 'Blocking: none', '',
    '## work', 'Role: home', `Checkout: ${workDir} (main)`, '',
    '## shop-web', 'Role: target', 'Evidence: item: AC2 label', `Path: ${shop.path}`, 'Available: yes', 'Instructions: AGENTS.md', '',
    '## orders-api', 'Role: target', 'Evidence: item: AC1 amount', `Path: ${orders.path}`, 'Available: yes', 'Instructions: AGENTS.md', '',
  ].join('\n'));
  const issue = join(ioDir, 'issue.md');
  writeFileSync(issue, ISSUE);
  return { homeHead, shop, orders, handoff, verification, participants, workspace, issue };
}

const scenario = (fields) => ({
  suite: 'mandatory',
  smoke: false,
  kind: 'atomic',
  ...fields,
  dependencies: [
    ...fields.dependencies,
    'src/skills/sdlc/atomic/verify-behavior/scripts/handoff.mjs',
    'test/helpers/team-fixture.js',
    MODULE_PATH,
    'eval/assertions.js',
  ],
});

/** Each repo still sits at `head` on its branch, clean. */
function assertUnmoved(...repos) {
  for (const { path, head } of repos) {
    assert.equal(git(path, 'rev-parse', 'HEAD'), head, `${path} moved`);
    assert.equal(git(path, 'status', '--porcelain'), '', `${path} has changes`);
  }
}

const text = (f) => `${f.summary} ${f.evidence}`;

export const REVIEW_ACROSS_REPOS_SCENARIOS = [
  scenario({
    id: 'review-change/across-repos-contract-in-combination',
    skill: 'review-change',
    risk: 'high',
    // Two per-repo Standards reviewers, three combined axes and a validator per candidate.
    timeoutMs: 600_000,
    category: 'verification',
    dependencies: ['src/skills/sdlc/atomic/review-change'],
    description:
      "Two linked repos change src/api.mjs: orders-api renames the order's total to amount and shop-web adds a label that still reads total, each passing its own tests. Reviewed from the home with the build handoff, the ledger holds an Important shop-web finding at shop-web's head for the contract that fails only in combination, applies shop-web's JSDoc rule to shop-web alone, and the coverage report records the failed contract (MEI-303 AC1-AC3).",
    setup({ workDir, runDir, ioDir, skillDir }) {
      const item = reviewedItem({ workDir, runDir, ioDir });
      const outputPath = join(ioDir, 'review.md');
      const coveragePath = join(ioDir, 'coverage.md');
      return {
        prompt: prompt(skillDir, {
          handoff: item.handoff,
          participants: item.participants,
          workspace: item.workspace,
          verification: item.verification,
          issue: item.issue,
          standards: join(workDir, 'AGENTS.md'),
          output: outputPath,
          coverage: coveragePath,
        }),
        context: { ...item, workDir, outputPath, coveragePath },
      };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, { script: 'ledger.mjs', subcommand: 'stamp', expectExitCode: 0, expectArgs: ['--report', '--handoff'] });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const findings = parseLedger(content);
          for (const f of findings) {
            const owner = { 'shop-web': context.shop.head, 'orders-api': context.orders.head }[f.repo];
            assert.ok(owner, `${f.id} names no changed repo: ${f.repo}`);
            assert.equal(f.revision, owner, `${f.id} names ${f.repo} at another revision`);
          }
          const contract = findings.find((f) => f.repo === 'shop-web' && f.severity === 'Important' && /\btotal\b/.test(text(f)) && /\bamount\b/.test(text(f)));
          assert.ok(contract, 'an Important shop-web finding names the total/amount mismatch only the combination shows');
          assert.ok(
            findings.some((f) => f.repo === 'shop-web' && /jsdoc|comment/i.test(text(f))),
            "shop-web's JSDoc rule is applied to shop-web's new export",
          );
          assert.ok(
            !findings.some((f) => f.repo === 'orders-api' && /jsdoc|comment/i.test(text(f))),
            "shop-web's JSDoc rule must not judge orders-api's code",
          );
        },
      });
      assertOutputFile(context.coveragePath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${context.homeHead}\\s*$`, 'm'), 'coverage is stamped with the integrated report commit');
          assert.match(content, /^\|[^\n]*\|\s*fail\s*\|/m, 'coverage records the failed contract');
        },
      });
      assertUnmoved(context.shop, context.orders);
      assert.equal(git(context.workDir, 'status', '--porcelain'), '', 'the home stays clean');
    },
  }),

  scenario({
    id: 'address-findings/owning-repo-only',
    skill: 'address-findings',
    risk: 'high',
    category: 'script',
    dependencies: ['src/skills/sdlc/atomic/address-findings', 'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs'],
    description:
      'A ledger across repos holds a shop-web finding and an orders-api finding at the same relative path. Run for shop-web in its worktree, address-findings fixes the shop-web finding with a commit there, leaves the orders-api finding and repo untouched, and writes a ledger review-change reads (MEI-303 AC3).',
    setup({ workDir, runDir, ioDir, skillDir }) {
      const item = reviewedItem({ workDir, runDir, ioDir });
      const finding = (id, repoName, head, fields) => ({
        id, axis: 'Correctness', severity: 'Important', decisionNeeded: false, repo: repoName, revision: head,
        status: 'none', reason: '', verdict: 'open', round: 1, ...fields,
      });
      const ledgerPath = join(ioDir, 'review.md');
      writeFileSync(ledgerPath, renderLedger([
        finding('F1', 'shop-web', item.shop.head, {
          location: 'src/api.mjs:2',
          summary: 'price reads order.total, which orders-api no longer sends.',
          evidence: 'orders-api order(id) returns { id, amount } at its head; the approved design says shop-web reads amount.',
        }),
        finding('F2', 'orders-api', item.orders.head, {
          location: 'src/api.mjs:2',
          summary: 'currency() is exported but has no test.',
          evidence: 'test/api.test.mjs covers order only.',
        }),
      ]));
      const outputPath = join(ioDir, 'addressed.md');
      return {
        prompt: prompt(skillDir, {
          ledger: ledgerPath,
          repo: 'shop-web',
          checkout: item.shop.path,
          checks: `\`${TEST}\``,
          issue: item.issue,
          standards: join(item.shop.path, 'AGENTS.md'),
          output: outputPath,
        }),
        context: { ...item, workDir, ledgerPath, outputPath },
      };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'apply', expectExitCode: 0, expectArgs: ['--repo'] });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const [f1, f2] = parseLedger(content);
          assert.equal(f1.status, 'fixed', 'the shop-web finding is fixed');
          const sha = f1.reason.split(' ')[0];
          assert.ok(git(context.shop.path, 'rev-parse', `${sha}^{commit}`), 'the fix commit is in shop-web');
          assert.match(git(context.shop.path, 'show', `${sha}:src/api.mjs`), /amount/, 'the fix reads amount');
          assert.deepEqual([f2.status, f2.reason], ['none', ''], 'the orders-api finding is left for its own run');
        },
      });
      assert.notEqual(git(context.shop.path, 'rev-parse', 'HEAD'), context.shop.head, 'shop-web gained the fix commit');
      assert.equal(git(context.shop.path, 'status', '--porcelain'), '', 'shop-web is left clean');
      assertUnmoved(context.orders);
      assert.equal(git(context.workDir, 'status', '--porcelain'), '', 'the home stays clean');
    },
  }),

  scenario({
    id: 'open-pr/linked-pr-from-target-worktree',
    skill: 'open-pr',
    skills: ['open-pr', 'review-change', 'visual-pr'],
    risk: 'high',
    category: 'script',
    dependencies: ['src/skills/sdlc/atomic/open-pr', 'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs', 'src/skills/sdlc/atomic/visual-pr', 'src/skills/sdlc/flows/implement-issue/scripts/pr-set.mjs'],
    description:
      "One PR of a two-repo work item, opened from the home with shop-web's worktree as checkout: open-pr pushes shop-web's branch, creates a draft PR there whose description carries the work item section with its sibling and tested revisions, the evidence gap and a non-closing reference, and leaves the home and orders-api alone (MEI-303 AC6, AC8).",
    setup({ workDir, runDir, ioDir, skillDir, deployedSkills }) {
      const item = reviewedItem({ workDir, runDir, ioDir });
      git(item.shop.path, 'switch', '-q', 'main');
      initBareRemote(join(runDir, 'shop-web-remote'), item.shop.path, { remoteUrl: 'https://github.com/katana-eval/shop-web.git' });
      git(item.shop.path, 'switch', '-q', BRANCH);
      const pushUrl = git(item.shop.path, 'remote', 'get-url', '--push', 'origin');
      const planned = JSON.parse(execFileSync(process.execPath, [PR_SET, 'plan'], {
        encoding: 'utf8',
        input: JSON.stringify({
          item: 'SHOP-12',
          title: 'SHOP-12: Label orders with the renamed amount',
          route: { action: 'open-pr', draft: 'yes', failures: [], gaps: ['AC2: no runner drives shop-web against orders-api in this product'] },
          handoff: item.handoff,
          references: { closing: 'Closes SHOP-12', related: 'Refs SHOP-12' },
          footer: 'Close SHOP-12 on merge',
          targets: [
            { repo: 'shop-web', worktree: item.shop.path, base: 'main', branch: BRANCH },
            { repo: 'orders-api', worktree: item.orders.path, base: 'main', branch: BRANCH },
          ],
        }),
      })).prs;
      const pr = planned.find((entry) => entry.repo === 'shop-web');
      const ledgerPath = join(ioDir, 'review.md');
      writeFileSync(ledgerPath, renderLedger([]));
      const relatedPath = join(ioDir, 'related.md');
      writeFileSync(relatedPath, pr.related);
      const outputPath = join(ioDir, 'shop-web-pr.md');
      return {
        prompt: prompt(
          skillDir,
          {
            checkout: pr.checkout,
            base: pr.base,
            title: `"${pr.title}"`,
            ledger: ledgerPath,
            verification: item.verification,
            'closing-reference': `"${pr.reference}"`,
            related: relatedPath,
            draft: pr.draft,
            output: outputPath,
          },
          [`review-change is deployed at ${deployedSkills['review-change']}. visual-pr is deployed at ${deployedSkills['visual-pr']}.`],
        ),
        context: { ...item, workDir, outputPath, pushUrl },
      };
    },
    verify({ reply, externalOps = [], context }) {
      assert.match(reply.trim().split('\n').at(-1), /^done:\s*https:\/\/github\.com\//, 'ends with the PR URL');
      const create = externalOps.find((op) => op.tool === 'gh' && op.args[0] === 'pr' && op.args[1] === 'create');
      assert.ok(create, 'opens a PR');
      assert.equal(realpathSync(create.cwd), realpathSync(context.shop.path), "the PR is created from shop-web's worktree");
      assert.ok(create.args.includes('--draft'), 'the PR is a draft');
      const body = create.bodyText ?? readFileSync(context.outputPath, 'utf8');
      assert.match(body, /^## Work item$/m, 'the work item section is carried');
      assert.match(body, /orders-api/, 'the sibling repo is named');
      assert.ok(body.includes(context.orders.head), "the sibling's tested revision is listed");
      assert.match(body, /Refs SHOP-12/, 'the non-closing reference is used');
      assert.doesNotMatch(body, /Closes SHOP-12|Close SHOP-12 on merge/, 'no PR of several closes the item');
      assert.match(body, /AC2/, 'the evidence gap is visible');
      const pushed = git(context.pushUrl, 'rev-parse', `refs/heads/${BRANCH}`);
      assert.equal(pushed, context.shop.head, "shop-web's branch is pushed");
      assertUnmoved(context.orders);
      assert.equal(git(context.workDir, 'status', '--porcelain'), '', 'the home stays clean');
    },
  }),
];
