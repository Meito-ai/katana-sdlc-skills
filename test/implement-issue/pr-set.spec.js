import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The PR set of one work item across repos (MEI-303 AC5-AC9): one PR per changed repo, a home PR
// only when the map changed, each naming its siblings, the tested revisions and the combined outcome,
// with a non-closing reference when there are several and the tracker's closing one when there is one.
// One publication decision covers the whole set (MEI-313 AC1-AC3): ready for review with complete
// evidence, every member a draft on any gap, none on a failure.

const script = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/pr-set.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'katana-pr-set-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const sha = (c) => c.repeat(40);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** A repo whose HEAD is the handed-off head; its base is a fixed SHA the plan only reports. */
function repoAt(name) {
  const path = join(dir, name);
  mkdirSync(path);
  git(path, 'init', '-q', '-b', 'main');
  writeFileSync(join(path, 'a.txt'), `${name}\n`);
  git(path, 'add', '.');
  git(path, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', name);
  return { path, head: git(path, 'rev-parse', 'HEAD') };
}
const WEB = repoAt('shop-web');
const API = repoAt('orders-api');
const HOME_REPO = repoAt('home');

function handoff({ changed = ['shop-web', 'orders-api'], map = 'changed' } = {}) {
  const rows = { 'shop-web': ['1', WEB.head], 'orders-api': ['2', API.head] };
  const path = join(dir, `handoff-${changed.join('-')}-${map}.md`);
  writeFileSync(path, [
    '# Build handoff', '', 'Item: SHOP-12', 'Outcome: pass', '',
    '## Changed repos', '', '| Repo | Base | Head | Status | Mutation | Report |', '|---|---|---|---|---|---|',
    ...changed.map((repo) => `| ${repo} | ${sha(rows[repo][0])} | ${rows[repo][1]} | pass | not configured | \`/r/${repo}.md\` |`), '',
    '## Unchanged repos', '', '| Repo | Revision |', '|---|---|',
    `| payments | ${sha('c')} |`, '| ledger | unavailable: not on disk |', '',
    ...(map === 'none' ? [] : ['## Map', '', '| Repo | Path | Base | Candidate |', '|---|---|---|---|',
      `| home | docs/verification | ${sha('d')} | ${map === 'changed' ? HOME_REPO.head : sha('d')} |`, '']),
    '## Checks', '', '| Repo | Command | Exit | Result |', '|---|---|---|---|',
    ...changed.map((repo) => `| ${repo} | \`npm test\` | 0 | pass |`), '',
  ].join('\n'));
  return path;
}

const TARGETS = [
  { repo: 'shop-web', worktree: WEB.path, base: 'main', branch: 'feat-shop-12' },
  { repo: 'orders-api', worktree: API.path, base: 'develop', branch: 'feat-shop-12' },
];
const HOME = { repo: 'home', worktree: HOME_REPO.path, base: 'main', branch: 'feat-shop-12' };
const OPEN = { action: 'open-pr', draft: 'no', failures: [], gaps: [] };

function plan(input) {
  const res = spawnSync(process.execPath, [script, 'plan'], { encoding: 'utf8', input: JSON.stringify(input) });
  return { status: res.status, out: res.status === 0 ? JSON.parse(res.stdout) : null, err: res.stderr };
}

const base = (overrides = {}) => ({
  item: 'SHOP-12',
  title: 'SHOP-12: Paid total',
  route: OPEN,
  handoff: handoff(),
  references: { closing: 'Closes SHOP-12', related: 'Refs SHOP-12' },
  footer: 'Close SHOP-12 on merge',
  targets: TARGETS,
  home: HOME,
  ...overrides,
});

describe('a PR set across repos', () => {
  test('AC8: one PR per changed repo, in its own worktree and base, with a non-closing reference and no closing footer', () => {
    const { out } = plan(base({ handoff: handoff({ map: 'unchanged' }) }));
    assert.deepEqual(out.prs.map((pr) => [pr.repo, pr.checkout, pr.base, pr.reference, pr.footer]), [
      ['shop-web', WEB.path, 'main', 'Refs SHOP-12', ''],
      ['orders-api', API.path, 'develop', 'Refs SHOP-12', ''],
    ]);
  });

  test('MEI-313 AC1: complete evidence and an accepted review open every new member, the map PR included, ready for review', () => {
    const { out } = plan(base());
    assert.deepEqual(out.prs.map((pr) => [pr.repo, pr.draft]), [['shop-web', 'no'], ['orders-api', 'no'], ['home', 'no']]);
    for (const pr of out.prs) assert.equal(pr.pr, undefined, 'a new member is opened, not refreshed');
  });

  test('MEI-313 AC9: once the URLs are known, each member is refreshed as that PR at its verified head', () => {
    const urls = { 'shop-web': 'https://github.com/acme/shop-web/pull/3', 'orders-api': 'https://github.com/acme/orders-api/pull/7' };
    const { out } = plan(base({ urls }));
    assert.deepEqual(out.prs.map((pr) => [pr.repo, pr.pr, pr['expected-head']]), [
      ['shop-web', urls['shop-web'], WEB.head],
      ['orders-api', urls['orders-api'], API.head],
      ['home', undefined, undefined],
    ]);
  });

  test('AC8: each PR names its siblings, the tested revisions of every participant and the combined outcome', () => {
    const { out } = plan(base({ urls: { 'orders-api': 'https://git.example/orders-api/pull/7' } }));
    const [web] = out.prs;
    assert.match(web.related, /^## Work item$/m);
    assert.match(web.related, /SHOP-12 ships as 3 PRs\. Merging one does not close SHOP-12: close it once all have merged\./);
    assert.match(web.related, /^Combined outcome: pass$/m);
    assert.match(web.related, new RegExp(`^\\| shop-web \\(this PR\\) \\| pending \\| feat-shop-12 \\| ${sha('1')} \\| ${WEB.head} \\|$`, 'm'));
    assert.match(web.related, new RegExp(`^\\| orders-api \\| https://git\\.example/orders-api/pull/7 \\| feat-shop-12 \\| ${sha('2')} \\| ${API.head} \\|$`, 'm'));
    assert.match(web.related, new RegExp(`^\\| home \\(map\\) \\| pending \\| feat-shop-12 \\| ${sha('d')} \\| ${HOME_REPO.head} \\|$`, 'm'));
    assert.match(web.related, new RegExp(`^Tested with unchanged: payments@${sha('c')}; ledger unavailable \\(not on disk\\)$`, 'm'));
  });

  test('AC7: the home map PR joins the set only when the map changed', () => {
    assert.deepEqual(plan(base()).out.prs.map((pr) => pr.repo), ['shop-web', 'orders-api', 'home']);
    assert.deepEqual(plan(base({ handoff: handoff({ map: 'unchanged' }) })).out.prs.map((pr) => pr.repo), ['shop-web', 'orders-api']);
    assert.deepEqual(plan(base({ handoff: handoff({ map: 'none' }), home: undefined })).out.prs.map((pr) => pr.repo), ['shop-web', 'orders-api']);
    const home = plan(base()).out.prs[2];
    assert.deepEqual([home.checkout, home.base], [HOME_REPO.path, 'main']);
  });

  test('AC7: a changed map with no home branch to publish is refused', () => {
    const { status, err } = plan(base({ home: undefined }));
    assert.equal(status, 1);
    assert.match(err, /the map changed: pass the home branch to publish it/);
  });

  test('AC9: a work item with a single PR keeps the closing reference and footer', () => {
    const { out } = plan(base({ handoff: handoff({ changed: ['shop-web'], map: 'unchanged' }) }));
    assert.equal(out.prs.length, 1);
    assert.equal(out.prs[0].reference, 'Closes SHOP-12');
    assert.equal(out.prs[0].footer, 'Close SHOP-12 on merge');
    assert.doesNotMatch(out.prs[0].related, /does not close/);
  });

  test('AC6, MEI-313 AC2: evidence gaps alone keep every PR, the map PR included, a draft and name each gap in the combined outcome', () => {
    const { out } = plan(base({ route: { ...OPEN, draft: 'yes', gaps: ['Feature: checkout/charge: payments not on disk'] } }));
    assert.equal(out.prs.length, 3);
    for (const pr of out.prs) {
      assert.equal(pr.draft, 'yes');
      assert.match(pr.related, /^Combined outcome: pass with evidence gaps$/m);
      assert.match(pr.related, /^- Feature: checkout\/charge: payments not on disk$/m);
    }
  });

  test('MEI-313 AC2: a gap keeps the set in draft even when the route says otherwise', () => {
    const { out } = plan(base({ route: { ...OPEN, draft: 'no', gaps: ['AC2: no runner'] } }));
    assert.deepEqual(out.prs.map((pr) => pr.draft), ['yes', 'yes', 'yes']);
  });

  test('AC5, MEI-313 AC3: a route that is not open-pr withholds every PR of the item', () => {
    const { status, out, err } = plan(base({ route: { action: 'stop-before-publish', failures: ['check failed: sh test.sh (exit 1)'], gaps: [] } }));
    assert.equal(status, 1);
    assert.equal(out, null);
    assert.match(err, /publication withheld for SHOP-12: stop-before-publish: check failed: sh test\.sh \(exit 1\)/);
    const fix = plan(base({ route: { action: 'fix-cycle', failures: ['review ledger outcome: revision needed'], gaps: [] } }));
    assert.equal(fix.status, 1);
    assert.match(fix.err, /publication withheld for SHOP-12: fix-cycle: review ledger outcome: revision needed/);
  });

  test('a changed repo with no target binding is refused, naming it', () => {
    const { status, err } = plan(base({ targets: [TARGETS[0]] }));
    assert.equal(status, 1);
    assert.match(err, /orders-api: changed in the handoff but not among the targets/);
  });

  test('a worktree whose HEAD is not the head the round verified withholds the set, naming the repo', () => {
    const moved = mkdtempSync(join(dir, 'moved-'));
    git(moved, 'init', '-q', '-b', 'main');
    git(moved, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'other');
    const { status, err } = plan(base({ targets: [TARGETS[0], { ...TARGETS[1], worktree: moved }] }));
    assert.equal(status, 1);
    assert.match(err, /orders-api: .* is at [0-9a-f]{40}, not the verified head/);
  });

  test("a target on another code host takes that host's link text", () => {
    const { out } = plan(base({
      handoff: handoff({ map: 'unchanged' }),
      targets: [TARGETS[0], { ...TARGETS[1], references: { closing: 'Closes #4', related: 'Related to #4' } }],
    }));
    assert.deepEqual(out.prs.map((pr) => pr.reference), ['Refs SHOP-12', 'Related to #4']);
  });
});
