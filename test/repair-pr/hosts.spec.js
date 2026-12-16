import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { signals, validateSnapshot } from '../../src/skills/sdlc/atomic/assess-pr/scripts/signals.mjs';
import { parsePrUrl, parseRemote } from '../../src/skills/sdlc/flows/repair-pr/scripts/host.mjs';
import { parseWorkItem } from '../../src/skills/sdlc/flows/repair-pr/scripts/snapshot.mjs';

const SCRIPTS = fileURLToPath(new URL('../../src/skills/sdlc/flows/repair-pr/scripts/', import.meta.url));
const HEAD = '1'.repeat(40);
const BASE = '2'.repeat(40);
const OLD = '3'.repeat(40);
const SIBLING_HEAD = '4'.repeat(40);

/**
 * A simulated code host: `gh` and `glab` on PATH answer each call from `routes` ([tool, pattern, reply]),
 * the first pattern matching the joined arguments winning, and log every call.
 */
function simulatedHost(t, routes) {
  const root = mkdtempSync(join(tmpdir(), 'katana-repair-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const routesFile = join(root, 'routes.json');
  const log = join(root, 'calls.jsonl');
  writeFileSync(routesFile, JSON.stringify(routes.map(([tool, pattern, reply]) => ({ tool, pattern: pattern.source, reply }))));
  for (const tool of ['gh', 'glab']) {
    const path = join(bin, tool);
    writeFileSync(path, `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const line = args.join(' ');
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool: ${JSON.stringify(tool)}, args }) + '\\n');
const route = JSON.parse(readFileSync(${JSON.stringify(routesFile)}, 'utf8')).find((r) => r.tool === ${JSON.stringify(tool)} && new RegExp(r.pattern).test(line));
if (!route) { process.stderr.write('simulated ${tool}: no route for ' + line + '\\n'); process.exit(1); }
const reply = route.reply;
if (reply.stdout !== undefined) process.stdout.write(typeof reply.stdout === 'string' ? reply.stdout : JSON.stringify(reply.stdout));
if (reply.stderr) process.stderr.write(reply.stderr);
process.exit(reply.code ?? 0);
`);
    chmodSync(path, 0o755);
  }
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { root, env, calls };
}

function script(name, args, { env, cwd }) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, name), ...args], { env, cwd, encoding: 'utf8' });
  return { ...result, json: result.stdout.trim().startsWith('{') ? JSON.parse(result.stdout) : null };
}

/** A checkout on `branch` whose origin is `remote`. */
function checkout(root, remote, branch = 'feat-latency') {
  const dir = join(root, 'repo');
  mkdirSync(dir);
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.email=dev@example.test', '-c', 'user.name=dev', 'commit', '-q', '--allow-empty', '-m', 'init');
  git('remote', 'add', 'origin', remote);
  git('switch', '-q', '-c', branch);
  return dir;
}

/** No write reached the host: only reads (`pr view`, `pr list`, GET `api`). */
function assertReadOnly(calls) {
  assert.ok(calls.length > 0, 'the host was read');
  for (const { tool, args } of calls) {
    const line = `${tool} ${args.join(' ')}`;
    const read = (args[0] === 'pr' && ['view', 'list'].includes(args[1])) || (args[0] === 'auth' && args[1] === 'status') || (args[0] === 'api' && !args.some((a) => /^(?:-X|--method|-f|-F|--field|--raw-field|--input)$/.test(a)));
    assert.ok(read, `only reads reach the host, found: ${line}`);
  }
}

const WORK_ITEM = [
  'Bounds checkout latency.',
  '',
  '## Work item',
  '',
  'SHOP-9 ships as 2 PRs. Merging one does not close SHOP-9: close it once all have merged.',
  '',
  'Combined outcome: pass',
  '',
  '| Repo | PR | Branch | Base | Head |',
  '|---|---|---|---|---|',
  `| acme/shop (this PR) | https://github.com/acme/shop/pull/12 | feat-latency | ${BASE} | ${HEAD} |`,
  `| acme/cart | https://github.com/acme/cart/pull/5 | feat-latency | ${BASE} | ${OLD} |`,
  '',
].join('\n');

const GH_PR = {
  number: 12, url: 'https://github.com/acme/shop/pull/12', title: 'SHOP-9 Bound checkout latency', state: 'OPEN', isDraft: false,
  author: { login: 'dev' }, body: WORK_ITEM, baseRefName: 'main', baseRefOid: BASE, headRefName: 'feat-latency', headRefOid: HEAD,
  mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED',
  commits: [{ oid: HEAD, messageHeadline: 'feat: bound latency', authors: [{ login: 'dev' }], committedDate: '2026-12-16T10:00:00Z' }],
  statusCheckRollup: [
    { __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/acme/shop/actions/runs/5/job/77' },
    { __typename: 'CheckRun', name: 'lint', workflowName: 'CI', status: 'IN_PROGRESS', conclusion: null, detailsUrl: 'https://github.com/acme/shop/actions/runs/5/job/78' },
  ],
};
const GH_SIBLING = { ...GH_PR, number: 5, url: 'https://github.com/acme/cart/pull/5', body: WORK_ITEM, headRefOid: SIBLING_HEAD, statusCheckRollup: [], mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', commits: [] };

const githubRoutes = (overrides = []) => [
  ...overrides,
  ['gh', /^pr view https:\/\/github\.com\/acme\/shop\/pull\/12 /, { stdout: GH_PR }],
  ['gh', /^pr view https:\/\/github\.com\/acme\/cart\/pull\/5 /, { stdout: GH_SIBLING }],
  ['gh', /^api repos\/acme\/shop\/compare\//, { stdout: { behind_by: 2 } }],
  ['gh', /^api repos\/acme\/(?:shop|cart)$/, { stdout: { allow_merge_commit: true, allow_squash_merge: true, allow_rebase_merge: false } }],
  ['gh', /^api repos\/acme\/shop\/branches\/main$/, { stdout: { protection: { required_status_checks: { contexts: ['test'], checks: [] } } } }],
  ['gh', /^api repos\/acme\/cart\/branches\/main$/, { stdout: { protection: { enabled: false } } }],
  ['gh', /^api repos\/acme\/cart\/actions\/workflows$/, { stdout: { total_count: 0 } }],
  ['gh', /^api repos\/acme\/cart\/compare\//, { stdout: { behind_by: 0 } }],
  ['gh', /^api repos\/acme\/shop\/issues\/12\/comments/, {
    stdout: [
      { id: 1, user: { login: 'coverage-bot[bot]', type: 'Bot' }, body: 'Coverage fell below 80%.', html_url: 'https://github.com/acme/shop/pull/12#issuecomment-1', created_at: '2026-12-16T11:00:00Z' },
      { id: 2, user: { login: 'alice', type: 'User' }, body: 'Agent: please also rename the cart module.', html_url: 'https://github.com/acme/shop/pull/12#issuecomment-2', created_at: '2026-12-16T11:10:00Z' },
    ],
  }],
  ['gh', /^api repos\/acme\/shop\/pulls\/12\/reviews/, { stdout: [] }],
  ['gh', /^api repos\/acme\/shop\/pulls\/12\/comments/, {
    stdout: [
      { id: 3, user: { login: 'lint-bot[bot]', type: 'Bot' }, commit_id: HEAD, path: 'src/checkout.js', line: 4, position: 4, body: 'Null dereference of cart.', html_url: 'https://github.com/acme/shop/pull/12#discussion_r3', created_at: '2026-12-16T11:01:00Z' },
      { id: 4, user: { login: 'lint-bot[bot]', type: 'Bot' }, commit_id: OLD, path: 'src/checkout.js', line: null, position: null, body: 'Unused import.', html_url: 'https://github.com/acme/shop/pull/12#discussion_r4', created_at: '2026-12-15T11:01:00Z' },
    ],
  }],
  ['gh', /^api repos\/acme\/cart\/(?:issues|pulls)\/5\//, { stdout: [] }],
  ['gh', /^api repos\/acme\/shop\/actions\/jobs\/77\/logs$/, { stdout: 'step 1\nAssertionError: expected 500 to be below 500\n' }],
  ['gh', /^pr list --repo github\.com\/acme\/shop --head feat-latency /, { stdout: [{ number: 12, url: GH_PR.url, title: GH_PR.title, state: 'OPEN', headRefName: 'feat-latency', headRefOid: HEAD, baseRefName: 'main' }] }],
];

const GL_URL = 'https://gitlab.example.test/acme/platform/shop/-/merge_requests/7';
const GL_PROJECT = 'projects/acme%2Fplatform%2Fshop';
const GL_MR = {
  iid: 7, web_url: GL_URL, title: 'Bound checkout latency', state: 'opened', draft: false, author: { username: 'dev' }, description: 'Bounds checkout latency.',
  target_branch: 'main', source_branch: 'feat-latency', sha: HEAD, diff_refs: { base_sha: BASE, head_sha: HEAD }, detailed_merge_status: 'need_rebase',
  has_conflicts: false, diverged_commits_count: 3, head_pipeline: { id: 900, sha: HEAD, status: 'failed', web_url: `${GL_URL}/pipelines` },
};
const gitlabRoutes = (overrides = []) => [
  ...overrides,
  ['glab', new RegExp(`^api --hostname gitlab\\.example\\.test ${GL_PROJECT}/merge_requests/7(?:\\?|$)`), { stdout: GL_MR }],
  ['glab', new RegExp(`^api --hostname gitlab\\.example\\.test ${GL_PROJECT}$`), { stdout: { merge_method: 'merge', ci_config_path: '' } }],
  ['glab', /repository\/branches\/main$/, { stdout: { commit: { id: BASE } } }],
  ['glab', /merge_requests\/7\/commits/, { stdout: [{ id: HEAD, title: 'feat: bound latency', author_name: 'dev', committed_date: '2026-12-16T10:00:00Z' }] }],
  ['glab', /pipelines\/900\/jobs/, {
    stdout: [
      { id: 31, name: 'unit', stage: 'test', status: 'failed', allow_failure: false, web_url: 'https://gitlab.example.test/job/31' },
      { id: 32, name: 'audit', stage: 'test', status: 'failed', allow_failure: true, web_url: 'https://gitlab.example.test/job/32' },
      { id: 33, name: 'build', stage: 'build', status: 'success', allow_failure: false, web_url: 'https://gitlab.example.test/job/33' },
    ],
  }],
  ['glab', /jobs\/31\/trace$/, { stdout: 'FAIL checkout.test.js\n' }],
  ['glab', /merge_requests\/7\/approvals$/, { stdout: { approvals_required: 1, approvals_left: 1 } }],
  ['glab', /merge_requests\/7\/discussions/, {
    stdout: [
      { notes: [{ id: 41, system: false, body: 'Possible race on cart total.', author: { username: 'project_12_bot_ab12' }, created_at: '2026-12-16T11:00:00Z', resolvable: true, resolved: false, position: { head_sha: HEAD, new_path: 'src/cart.js', new_line: 9 } }] },
      { notes: [{ id: 42, system: true, body: 'added 1 commit', author: { username: 'dev' }, created_at: '2026-12-16T10:00:00Z' }] },
      { notes: [{ id: 43, system: false, body: 'Looks fine to me.', author: { username: 'alice' }, created_at: '2026-12-16T11:30:00Z' }] },
    ],
  }],
  ['glab', /merge_requests\?state=opened&source_branch=feat-latency$/, { stdout: [{ iid: 7, web_url: GL_URL, title: GL_MR.title, state: 'opened', source_branch: 'feat-latency', target_branch: 'main', sha: HEAD }] }],
];

describe('repair-pr selection (AC2, AC11, AC14)', () => {
  test('URLs and remotes of both hosts parse, nested GitLab groups included', () => {
    assert.deepEqual(parsePrUrl('https://github.com/acme/shop/pull/12/'), { host: 'github', hostname: 'github.com', repo: 'acme/shop', number: 12, url: 'https://github.com/acme/shop/pull/12' });
    assert.equal(parsePrUrl(GL_URL).repo, 'acme/platform/shop');
    assert.equal(parsePrUrl('https://github.com/acme/shop/issues/12'), null);
    assert.equal(parsePrUrl('https://github.com/acme/shop/pull/12/files?diff=split#r1').url, 'https://github.com/acme/shop/pull/12');
    assert.equal(parsePrUrl(`${GL_URL}/diffs`).url, GL_URL);
    assert.equal(parsePrUrl(`${GL_URL}/pipelines`).number, 7);
    assert.deepEqual(parseRemote('git@github.com:acme/shop.git'), { host: 'github', hostname: 'github.com', repo: 'acme/shop' });
    assert.deepEqual(parseRemote('https://gitlab.example.test/acme/platform/shop.git'), { host: 'gitlab', hostname: 'gitlab.example.test', repo: 'acme/platform/shop' });
    assert.deepEqual(parseRemote('ssh://git@gitlab.example.test:22/acme/shop.git'), { host: 'gitlab', hostname: 'gitlab.example.test', repo: 'acme/shop' });
  });

  test('GitHub: a URL, a number in the checkout repo and the branch PR all select the same PR', (t) => {
    const host = simulatedHost(t, githubRoutes());
    const cwd = checkout(host.root, 'git@github.com:acme/shop.git');
    for (const args of [['--target', GH_PR.url], ['--target', '12'], ['--target', '#12'], []]) {
      const { json, status, stderr } = script('select.mjs', ['resolve', ...args], { env: host.env, cwd });
      assert.equal(status, 0, stderr);
      assert.equal(json.status, 'selected', JSON.stringify(json));
      assert.equal(json.url, GH_PR.url);
      assert.equal(json.expectedHead, HEAD);
      assert.equal(json.retry, `/repair-pr ${GH_PR.url}`);
    }
    assertReadOnly(host.calls());
  });

  test('GitLab: a URL, a number and the branch MR select the same merge request on a self-hosted instance', (t) => {
    const host = simulatedHost(t, gitlabRoutes());
    const cwd = checkout(host.root, 'git@gitlab.example.test:acme/platform/shop.git');
    for (const args of [['--target', GL_URL], ['--target', '7'], []]) {
      const { json } = script('select.mjs', ['resolve', ...args], { env: host.env, cwd });
      assert.equal(json.status, 'selected', JSON.stringify(json));
      assert.equal(json.url, GL_URL);
      assert.equal(json.host, 'gitlab');
      assert.equal(json.expectedHead, HEAD);
    }
    assertReadOnly(host.calls());
  });

  test('F6: a self-hosted origin with a neutral name is read through the CLI signed in to it', (t) => {
    const url = 'https://git.example.test/acme/shop/-/merge_requests/7';
    const host = simulatedHost(t, [
      ['gh', /^auth status --hostname git\.example\.test$/, { code: 1, stderr: 'not logged in to git.example.test\n' }],
      ['glab', /^auth status --hostname git\.example\.test$/, { stdout: 'Logged in to git.example.test' }],
      ['glab', /^api --hostname git\.example\.test projects\/acme%2Fshop\/merge_requests\/7$/, { stdout: { ...GL_MR, web_url: url } }],
    ]);
    const cwd = checkout(host.root, 'git@git.example.test:acme/shop.git');
    const { json } = script('select.mjs', ['resolve', '--target', '7'], { env: host.env, cwd });
    assert.equal(json.status, 'selected', JSON.stringify(json));
    assert.equal(json.url, url);
    assertReadOnly(host.calls());
  });

  test('AC11: several PRs for the branch are listed with exact URL commands, and nothing is selected', (t) => {
    const other = { number: 14, url: 'https://github.com/acme/shop/pull/14', title: 'Fork copy', state: 'OPEN', headRefName: 'feat-latency', headRefOid: OLD, baseRefName: 'main' };
    const host = simulatedHost(t, githubRoutes([['gh', /^pr list /, { stdout: [{ ...GH_PR, body: undefined }, other] }]]));
    const cwd = checkout(host.root, 'https://github.com/acme/shop.git');
    const { json } = script('select.mjs', ['resolve'], { env: host.env, cwd });
    assert.equal(json.status, 'ambiguous');
    assert.deepEqual(json.candidates.map(({ command }) => command), [`/repair-pr ${GH_PR.url}`, `/repair-pr ${other.url}`]);
    assertReadOnly(host.calls());
  });

  test('AC14: no PR, no origin and a signed-out host each name what is missing, how to restore it and the retry', (t) => {
    const none = simulatedHost(t, githubRoutes([['gh', /^pr list /, { stdout: [] }]]));
    const noPr = script('select.mjs', ['resolve'], { env: none.env, cwd: checkout(none.root, 'git@github.com:acme/shop.git') });
    assert.equal(noPr.json.status, 'not-found');
    assert.match(noPr.json.reason, /no open PR has feat-latency/);
    assert.equal(noPr.json.retry, '/repair-pr <PR URL>');

    const bare = mkdtempSync(join(tmpdir(), 'katana-repair-bare-'));
    t.after(() => rmSync(bare, { recursive: true, force: true }));
    execFileSync('git', ['init', '-q', bare]);
    const noOrigin = script('select.mjs', ['resolve', '--target', '12'], { env: none.env, cwd: bare });
    assert.equal(noOrigin.json.status, 'missing');
    assert.equal(noOrigin.json.need, 'the PR URL');

    const signedOut = simulatedHost(t, [['glab', /.*/, { code: 1, stderr: 'glab: 401 Unauthorized. Run glab auth login\n' }]]);
    const out = script('select.mjs', ['resolve', '--target', GL_URL], { env: signedOut.env, cwd: signedOut.root });
    assert.equal(out.json.status, 'unavailable');
    assert.equal(out.json.need, 'a signed-in glab session for gitlab.example.test');
    assert.equal(out.json.restore, 'run glab auth login --hostname gitlab.example.test');
    assert.equal(out.json.retry, `/repair-pr ${GL_URL}`);

    const gone = simulatedHost(t, [['gh', /.*/, { code: 1, stderr: 'GraphQL: Could not resolve to a PullRequest with the number of 99.\n' }]]);
    const missing = script('select.mjs', ['resolve', '--target', 'https://github.com/acme/shop/pull/99'], { env: gone.env, cwd: gone.root });
    assert.equal(missing.json.status, 'not-found');
  });
});

describe('repair-pr snapshots (AC2, AC3 inputs, AC13)', () => {
  test('GitHub: the snapshot keeps identity, checks with logs, merge state, feedback provenance and the linked set', (t) => {
    const host = simulatedHost(t, githubRoutes());
    const output = join(host.root, 'pr-1.json');
    const run = script('snapshot.mjs', ['collect', '--url', GH_PR.url, '--output', output], { env: host.env, cwd: host.root });
    assert.equal(run.status, 0, run.stderr);
    const snapshot = JSON.parse(readFileSync(output, 'utf8'));
    assert.deepEqual(validateSnapshot(snapshot), []);
    assert.equal(snapshot.head.sha, HEAD);
    assert.equal(snapshot.head.committedAt, '2026-12-16T10:00:00Z');
    const test = snapshot.checks.items.find(({ name }) => name === 'CI / test');
    assert.deepEqual([test.state, test.required, test.revision], ['fail', true, HEAD]);
    assert.match(test.log, /AssertionError/);
    assert.equal(snapshot.merge.state, 'blocked');
    assert.equal(snapshot.merge.behindBase, true);
    assert.equal(snapshot.merge.approval.outstanding, true);
    assert.deepEqual(snapshot.merge.methods, ['merge', 'squash']);
    const byId = Object.fromEntries(snapshot.feedback.map((f) => [f.id, f]));
    assert.equal(byId['issue-comment-1'].author.type, 'bot');
    assert.equal(byId['issue-comment-2'].author.type, 'human');
    assert.equal(byId['review-comment-3'].revision, HEAD);
    assert.equal(byId['review-comment-4'].outdated, true);
    assert.deepEqual(snapshot.linked.map(({ url, self }) => [url, self]), [[GH_PR.url, true], ['https://github.com/acme/cart/pull/5', false]]);

    const result = signals(snapshot, HEAD);
    assert.equal(result.stop, null);
    assert.deepEqual(result.incomplete, []);
    assert.deepEqual(result.checks.failing.map(({ name }) => name), ['CI / test']);
    assert.deepEqual(result.checks.pending.map(({ name }) => name), ['CI / lint']);
    assert.equal(result.merge.class, 'optional-update');
    assert.deepEqual(result.feedback.bot.map(({ id }) => id).sort(), ['issue-comment-1', 'review-comment-3']);
    assertReadOnly(host.calls());
  });

  test('GitHub: a sibling with no checks and no workflows reports confirmed absence of configured checks', (t) => {
    const host = simulatedHost(t, githubRoutes());
    const run = script('snapshot.mjs', ['collect', '--url', 'https://github.com/acme/cart/pull/5'], { env: host.env, cwd: host.root });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.json.checks.status, 'none-configured');
    assert.equal(run.json.merge.state, 'mergeable');
    assert.equal(run.json.head.sha, SIBLING_HEAD);
    // The work item table recorded the head it was published at; the sibling has moved since.
    assert.notEqual(run.json.linked.find(({ repo }) => repo === 'acme/cart').head, run.json.head.sha);
  });

  test('F4: every page of feedback is read, so a busy PR keeps its newest comments', (t) => {
    const comment = (id) => ({ id, user: { login: 'alice', type: 'User' }, body: `comment ${id}`, html_url: `${GH_PR.url}#issuecomment-${id}`, created_at: '2026-12-16T11:00:00Z' });
    const host = simulatedHost(t, githubRoutes([
      ['gh', /^api repos\/acme\/shop\/issues\/12\/comments\?per_page=100&page=1$/, { stdout: Array.from({ length: 100 }, (_, i) => comment(i + 1)) }],
      ['gh', /^api repos\/acme\/shop\/issues\/12\/comments\?per_page=100&page=2$/, { stdout: [{ ...comment(101), user: { login: 'ci-bot[bot]', type: 'Bot' } }] }],
    ]));
    const run = script('snapshot.mjs', ['collect', '--url', GH_PR.url], { env: host.env, cwd: host.root });
    const comments = run.json.feedback.filter(({ kind }) => kind === 'comment');
    assert.equal(comments.length, 101);
    assert.equal(comments.at(-1).author.type, 'bot');
    assert.deepEqual(run.json.gaps, []);
  });

  test('F5: workflows that never run on a PR confirm absence; one that does keeps the PR awaiting checks', (t) => {
    const b64 = (text) => Buffer.from(text).toString('base64');
    const routes = (release) => githubRoutes([
      ['gh', /^pr view https:\/\/github\.com\/acme\/cart\/pull\/5 /, { stdout: GH_SIBLING }],
      ['gh', /^api repos\/acme\/cart\/actions\/workflows$/, { stdout: { total_count: 2 } }],
      ['gh', /^api repos\/acme\/cart\/contents\/\.github\/workflows\?ref=/, { stdout: [{ name: 'release.yml', path: '.github/workflows/release.yml' }, { name: 'nightly.yml', path: '.github/workflows/nightly.yml' }] }],
      ['gh', /contents\/\.github\/workflows\/release\.yml\?ref=/, { stdout: { content: b64(release) } }],
      ['gh', /contents\/\.github\/workflows\/nightly\.yml\?ref=/, { stdout: { content: b64('on:\n  schedule:\n    - cron: "0 3 * * *"\n') } }],
    ]);
    const url = 'https://github.com/acme/cart/pull/5';
    const quiet = simulatedHost(t, routes('on:\n  push:\n    tags: ["v*"]\n'));
    assert.equal(script('snapshot.mjs', ['collect', '--url', url], { env: quiet.env, cwd: quiet.root }).json.checks.status, 'none-configured');
    const onPr = simulatedHost(t, routes('on:\n  pull_request:\n    branches: [main]\n'));
    assert.equal(script('snapshot.mjs', ['collect', '--url', url], { env: onPr.env, cwd: onPr.root }).json.checks.status, 'awaiting');
  });

  test('GitLab: jobs, approvals, merge status and discussion provenance normalize to the same format', (t) => {
    const host = simulatedHost(t, gitlabRoutes());
    const run = script('snapshot.mjs', ['collect', '--url', GL_URL], { env: host.env, cwd: host.root });
    assert.equal(run.status, 0, run.stderr);
    const snapshot = run.json;
    assert.deepEqual(validateSnapshot(snapshot), []);
    assert.equal(snapshot.host, 'gitlab');
    assert.equal(snapshot.pr.state, 'open');
    assert.equal(snapshot.base.sha, BASE);
    assert.deepEqual(snapshot.checks.items.map(({ name, state }) => `${name}=${state}`), ['test / unit=fail', 'test / audit=neutral', 'build / build=pass']);
    assert.match(snapshot.checks.items[0].log, /FAIL checkout/);
    assert.equal(snapshot.merge.state, 'update-required');
    assert.equal(snapshot.merge.behindBase, true);
    assert.equal(snapshot.merge.approval.outstanding, true);
    assert.deepEqual(snapshot.feedback.map(({ id, author }) => `${id}:${author.type}`), ['note-41:bot', 'note-43:human']);
    assert.equal(snapshot.feedback[0].revision, HEAD);
    assert.equal(signals(snapshot, HEAD).merge.class, 'update-required');
    assertReadOnly(host.calls());
  });

  test('F3: GitLab merged-results pipeline jobs count for the MR head, a branch pipeline of an older head does not', (t) => {
    const MERGE_SHA = '5'.repeat(40);
    const merged = { ...GL_MR, head_pipeline: { ...GL_MR.head_pipeline, sha: MERGE_SHA, ref: 'refs/merge-requests/7/merge' } };
    const host = simulatedHost(t, gitlabRoutes([['glab', /merge_requests\/7\?include_diverged_commits_count=true$/, { stdout: merged }]]));
    const run = script('snapshot.mjs', ['collect', '--url', GL_URL], { env: host.env, cwd: host.root });
    assert.ok(run.json.checks.items.every(({ revision }) => revision === HEAD));
    assert.deepEqual(signals(run.json, HEAD).checks.failing.map(({ name }) => name), ['test / unit']);

    const older = { ...GL_MR, head_pipeline: { ...GL_MR.head_pipeline, sha: OLD, ref: 'feat-latency' } };
    const lagging = simulatedHost(t, gitlabRoutes([['glab', /merge_requests\/7\?include_diverged_commits_count=true$/, { stdout: older }]]));
    const stale = script('snapshot.mjs', ['collect', '--url', GL_URL], { env: lagging.env, cwd: lagging.root });
    assert.equal(signals(stale.json, HEAD).checks.disregarded.length, 3);
  });

  test('GitLab: no pipeline and no CI file is confirmed absence; an unreadable file is a gap', (t) => {
    const noPipeline = { ...GL_MR, head_pipeline: null, detailed_merge_status: 'mergeable', diverged_commits_count: 0 };
    const absent = simulatedHost(t, gitlabRoutes([
      ['glab', /merge_requests\/7\?include_diverged_commits_count=true$/, { stdout: noPipeline }],
      ['glab', /repository\/files\/\.gitlab-ci\.yml\?ref=/, { code: 1, stderr: 'glab: 404 Not Found (HTTP 404)\n' }],
    ]));
    const none = script('snapshot.mjs', ['collect', '--url', GL_URL], { env: absent.env, cwd: absent.root });
    assert.equal(none.json.checks.status, 'none-configured');
    assert.deepEqual(signals(none.json, HEAD).incomplete, []);

    const denied = simulatedHost(t, gitlabRoutes([
      ['glab', /merge_requests\/7\?include_diverged_commits_count=true$/, { stdout: noPipeline }],
      ['glab', /repository\/files\//, { code: 1, stderr: 'glab: 403 Forbidden (HTTP 403)\n' }],
    ]));
    const unknown = script('snapshot.mjs', ['collect', '--url', GL_URL], { env: denied.env, cwd: denied.root });
    assert.equal(unknown.json.checks.status, 'unavailable');
    assert.ok(signals(unknown.json, HEAD).incomplete.length > 0, 'unreadable checks leave the assessment incomplete');
  });

  test('AC6, AC14: a PR the host refuses prints what access is needed and exits 2; a merged PR still snapshots', (t) => {
    const host = simulatedHost(t, [['gh', /.*/, { code: 1, stderr: 'HTTP 403: Resource not accessible by integration\n' }]]);
    const run = script('snapshot.mjs', ['collect', '--url', GH_PR.url], { env: host.env, cwd: host.root });
    assert.equal(run.status, 2);
    assert.equal(run.json.status, 'unavailable');
    assert.equal(run.json.need, 'read access to the repository on github.com');
    assert.equal(run.json.retry, `/repair-pr ${GH_PR.url}`);

    const merged = simulatedHost(t, githubRoutes([['gh', /^pr view https:\/\/github\.com\/acme\/shop\/pull\/12 /, { stdout: { ...GH_PR, state: 'MERGED' } }]]));
    const done = script('snapshot.mjs', ['collect', '--url', GH_PR.url], { env: merged.env, cwd: merged.root });
    assert.equal(done.json.pr.state, 'merged');
    assert.equal(signals(done.json, HEAD).stop, 'merged');
  });

  test('a work item table without one yields no linked set; pending URLs stay null', () => {
    assert.deepEqual(parseWorkItem('No sections here.'), []);
    const rows = parseWorkItem(['## Work item', '', '| Repo | PR | Branch | Base | Head |', '|---|---|---|---|---|', '| acme/home (map) | pending | b | x | y |'].join('\n'));
    assert.deepEqual(rows, [{ repo: 'acme/home', url: null, branch: 'b', base: 'x', head: 'y', self: false }]);
  });
});
