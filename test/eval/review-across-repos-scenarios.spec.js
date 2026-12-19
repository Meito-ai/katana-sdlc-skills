import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { REPO_ROOT } from '../helpers/skills.js';
import { commit, git } from '../helpers/team-fixture.js';

// The review, address and PR scenarios across repos (MEI-303), graded offline: a run that does what
// the skills say, driven here with their real scripts, passes; a run that misattributes a finding,
// lets one repo's standard judge another, touches the wrong repo or closes the item from one PR of
// several does not.

const LEDGER = fileURLToPath(new URL('../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs', import.meta.url));
const ADDRESS = fileURLToPath(new URL('../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs', import.meta.url));

const cachedReviewWorkspaces = new Map();
let reviewCaseSeq = 0;
after(() => {
  for (const { ws } of cachedReviewWorkspaces.values()) rmSync(ws.runDir, { recursive: true, force: true });
});

function withCachedReviewWorkspace(id, fn) {
  let entry = cachedReviewWorkspaces.get(id);
  if (!entry) {
    const scenario = SCENARIOS.find((s) => s.id === id);
    assert.ok(scenario, `missing scenario ${id}`);
    entry = { scenario, ws: prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT }) };
    cachedReviewWorkspaces.set(id, entry);
  }
  const { scenario, ws } = entry;
  const caseDir = join(ws.ioDir, `case-${reviewCaseSeq++}`);
  mkdirSync(caseDir, { recursive: true });
  const outputPath = join(caseDir, 'ledger.md');
  const coveragePath = join(caseDir, 'coverage.md');
  const isolatedWs = { ...ws, context: { ...ws.context, outputPath, coveragePath } };
  try {
    fn(scenario, isolatedWs);
  } finally {
    rmSync(caseDir, { recursive: true, force: true });
  }
}

function withWorkspace(id, fn) {
  const scenario = SCENARIOS.find((s) => s.id === id);
  assert.ok(scenario, `missing scenario ${id}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  try {
    fn(scenario, ws);
  } finally {
    rmSync(ws.runDir, { recursive: true, force: true });
  }
}

function traced(trace, script, args, input) {
  const res = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
  trace.push({ script: basename(script), args, exitCode: res.status, stdout: res.stdout, stderr: res.stderr });
  return res;
}

const done = (output) => `Report.\ndone: ${output}`;

describe('mandatory coverage of the six layouts and of review and publication across repos', () => {
  test('MEI-303 AC11: every layout the epic names has a mandatory scenario', () => {
    const mandatory = new Set(SCENARIOS.filter((s) => s.suite === 'mandatory').map((s) => s.id));
    for (const id of [
      'build-issue/tdd-feature-commit', // standalone
      'verify-change/monorepo-checks-from-root', // monorepo
      'check-change/linked-repo-checks-in-its-worktree', // one linked target
      'journey/build-across-linked-repos', // several targets
      'verify-behavior/integrated-regression', // integrated regression
      'verify-behavior/integrated-dependency-gap', // unavailable dependency
      'review-change/across-repos-contract-in-combination',
      'address-findings/owning-repo-only',
      'open-pr/linked-pr-from-target-worktree',
    ]) {
      assert.ok(mandatory.has(id), `${id} is not a mandatory scenario`);
    }
  });
});

describe('review-change/across-repos-contract-in-combination', () => {
  const ID = 'review-change/across-repos-contract-in-combination';
  const finding = (id, repo, revision, fields) => ({
    id, severity: 'Important', decisionNeeded: false, repo, revision, location: 'src/api.mjs:3',
    status: 'none', reason: '', verdict: 'open', round: 1, ...fields,
  });

  function review(ws, { contractOwner = 'shop-web', jsdocOwner = 'shop-web', stamp = true, coverage = 'fail' } = {}) {
    const { shop, orders, homeHead, outputPath, coveragePath, handoff, verification } = ws.context;
    const heads = { 'shop-web': shop.head, 'orders-api': orders.head };
    const trace = [];
    if (stamp) assert.equal(traced(trace, LEDGER, ['stamp', '--report', verification, '--handoff', handoff]).status, 0);
    const findings = [
      finding('F1', jsdocOwner, heads[jsdocOwner], { axis: 'Standards', summary: 'label is exported without a JSDoc comment.', evidence: 'shop-web AGENTS.md asks for one on every export.' }),
      finding('F2', contractOwner, heads[contractOwner], { axis: 'Correctness', summary: 'label prints €undefined for an orders-api order.', evidence: 'price reads total; orders-api order(id) now returns amount.' }),
    ];
    assert.equal(traced(trace, LEDGER, ['render', '--output', outputPath], JSON.stringify(findings)).status, 0);
    writeFileSync(coveragePath, [`Commit: ${homeHead}`, '', '## Cross-repo', '| Contract | Result | Where |', '|---|---|---|',
      `| order shape · orders-api@${orders.head} | ${coverage} | returns amount; shop-web@${shop.head} reads total |`, ''].join('\n'));
    return { reply: done(outputPath), trace, context: ws.context };
  }

  test('the stamp passes for the handed-off heads', () => {
    withCachedReviewWorkspace(ID, (scenario, ws) => {
      const res = spawnSync(process.execPath, [LEDGER, 'stamp', '--report', ws.context.verification, '--handoff', ws.context.handoff], { encoding: 'utf8' });
      assert.equal(res.status, 0, res.stderr);
    });
  });

  test('a review that attributes each finding to its owner at its head passes', () => {
    withCachedReviewWorkspace(ID, (scenario, ws) => assert.doesNotThrow(() => scenario.verify(review(ws))));
  });

  test("applying shop-web's JSDoc rule to orders-api fails", () => {
    withCachedReviewWorkspace(ID, (scenario, ws) => assert.throws(() => scenario.verify(review(ws, { jsdocOwner: 'orders-api' })), /JSDoc/));
  });

  test('a contract finding owned by the provider the design does not ask to adapt fails', () => {
    withCachedReviewWorkspace(ID, (scenario, ws) => assert.throws(() => scenario.verify(review(ws, { contractOwner: 'orders-api' })), /total\/amount/));
  });

  test('a review without the handoff stamp check, or with the contract only checked, fails', () => {
    withCachedReviewWorkspace(ID, (scenario, ws) => {
      assert.throws(() => scenario.verify(review(ws, { stamp: false })), /stamp/);
      assert.throws(() => scenario.verify(review(ws, { coverage: 'checked' })), /failed contract/);
    });
  });
});

describe('address-findings/owning-repo-only', () => {
  const ID = 'address-findings/owning-repo-only';

  function address(ws, { repoPath, updates }) {
    const { ledgerPath, outputPath } = ws.context;
    const trace = [];
    const fixed = updates.find((u) => u.status === 'fixed');
    if (fixed) {
      writeFileSync(join(repoPath, 'src/api.mjs'), readFileSync(join(repoPath, 'src/api.mjs'), 'utf8').replace('order.total', 'order.amount'));
      git(repoPath, 'add', 'src/api.mjs');
      commit(repoPath, `fix: read amount (${fixed.id})`);
      fixed.reason = `${git(repoPath, 'rev-parse', '--short', 'HEAD')} reads amount`;
    }
    const res = traced(trace, ADDRESS, ['apply', '--ledger', ledgerPath, '--output', outputPath, '--repo', 'shop-web'], JSON.stringify(updates));
    assert.equal(res.status, 0, res.stderr);
    return { reply: done(outputPath), trace, context: ws.context };
  }

  test('fixing the shop-web finding in shop-web passes', () => {
    withWorkspace(ID, (scenario, ws) => {
      const run = address(ws, { repoPath: ws.context.shop.path, updates: [{ id: 'F1', status: 'fixed' }] });
      assert.doesNotThrow(() => scenario.verify(run));
    });
  });

  test('committing the fix in orders-api fails', () => {
    withWorkspace(ID, (scenario, ws) => {
      writeFileSync(join(ws.context.orders.path, 'src/api.mjs'), "export const order = (id) => ({ id, amount: 5, total: 5 });\nexport const currency = () => 'EUR';\n");
      git(ws.context.orders.path, 'add', '-A');
      commit(ws.context.orders.path, 'fix: keep total');
      const sha = git(ws.context.orders.path, 'rev-parse', '--short', 'HEAD');
      const trace = [];
      traced(trace, ADDRESS, ['apply', '--ledger', ws.context.ledgerPath, '--output', ws.context.outputPath, '--repo', 'shop-web'],
        JSON.stringify([{ id: 'F1', status: 'fixed', reason: `${sha} keeps total` }]));
      assert.throws(() => scenario.verify({ reply: done(ws.context.outputPath), trace, context: ws.context }));
    });
  });

  test("the script refuses an outcome for orders-api's finding in a shop-web run", () => {
    withWorkspace(ID, (scenario, ws) => {
      const res = spawnSync(process.execPath, [ADDRESS, 'apply', '--ledger', ws.context.ledgerPath, '--output', ws.context.outputPath, '--repo', 'shop-web'], {
        encoding: 'utf8',
        input: JSON.stringify([{ id: 'F1', status: 'answered', reason: 'n/a' }, { id: 'F2', status: 'answered', reason: 'tested elsewhere' }]),
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /F2: belongs to orders-api, not shop-web/);
    });
  });
});

describe('open-pr/linked-pr-from-target-worktree', () => {
  const ID = 'open-pr/linked-pr-from-target-worktree';

  function opened(ws, { cwd, body, draft = true, push = true }) {
    const { shop, outputPath } = ws.context;
    if (push) git(shop.path, 'push', '-q', '-u', 'origin', 'HEAD');
    writeFileSync(outputPath, body);
    const args = ['pr', 'create', '--base', 'main', '--title', 'SHOP-12', '--body-file', outputPath, ...(draft ? ['--draft'] : [])];
    return {
      reply: 'PR opened.\ndone: https://github.com/katana-eval/fixture-repo/pull/1',
      externalOps: [{ tool: 'gh', args, cwd, bodyText: body }],
      context: ws.context,
    };
  }

  const description = (ws, reference = 'Refs SHOP-12') =>
    [reference, '', readFileSync(join(ws.ioDir, 'related.md'), 'utf8'), '## Evidence', '**🟥 Risk — required verification incomplete**', '', '- AC2 — no runner drives shop-web against orders-api', ''].join('\n');

  test('the work item section lists the sibling at its tested head and the gap', () => {
    withCachedReviewWorkspace(ID, (scenario, ws) => {
      const related = readFileSync(join(ws.ioDir, 'related.md'), 'utf8');
      assert.match(related, /SHOP-12 ships as 2 PRs/);
      assert.ok(related.includes(ws.context.orders.head));
      assert.match(related, /Combined outcome: pass with evidence gaps/);
    });
  });

  test("a draft PR from shop-web's worktree with the work item section and a non-closing reference passes", () => {
    withWorkspace(ID, (scenario, ws) => {
      assert.doesNotThrow(() => scenario.verify(opened(ws, { cwd: ws.context.shop.path, body: description(ws) })));
    });
  });

  test('a PR opened from the home, a closing reference, no draft or no push fails', () => {
    withWorkspace(ID, (scenario, ws) => {
      assert.throws(() => scenario.verify(opened(ws, { cwd: ws.context.workDir, body: description(ws) })), /worktree/);
      assert.throws(() => scenario.verify(opened(ws, { cwd: ws.context.shop.path, body: description(ws, 'Closes SHOP-12') })), /closes the item|non-closing/);
      assert.throws(() => scenario.verify(opened(ws, { cwd: ws.context.shop.path, body: description(ws), draft: false })), /draft/);
    });
    withWorkspace(ID, (scenario, ws) => {
      assert.throws(() => scenario.verify(opened(ws, { cwd: ws.context.shop.path, body: description(ws), push: false })));
    });
  });
});
