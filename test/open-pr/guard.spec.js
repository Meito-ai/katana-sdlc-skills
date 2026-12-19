import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Before each refresh write, open-pr confirms the PR it was given (same repo as origin,
// still open, still the PR of this branch), the expected remote head (on the PR and on origin's branch)
// and the remaining time. Any of them unconfirmed withholds the write, so a refresh never replaces the
// PR or recreates a deleted branch. The code hosts are simulated; origin's branch is a local bare repo.

const script = fileURLToPath(new URL('../../src/skills/sdlc/atomic/open-pr/scripts/guard.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'katana-open-pr-guard-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: ENV }).trim();
const which = (tool) => execFileSync('/bin/sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).trim();

// The simulated code hosts log every call and answer `gh pr view <url>` or `glab mr view <number>`
// from a JSON state file keyed by that URL or number. A list of answers plays one per call, the last
// repeating, as a host that is still catching up with a push.
const host = (tool) => `#!${which('node')}
const { appendFileSync, readFileSync } = require('node:fs');
const tool = ${JSON.stringify(tool)};
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_HOST_LOG, JSON.stringify({ tool, args }) + '\\n');
const prs = JSON.parse(readFileSync(process.env.FAKE_HOST_STATE, 'utf8'));
const key = args[2];
if (process.env.FAKE_HOST_FAIL) { console.error(process.env.FAKE_HOST_FAIL); process.exit(1); }
const calls = readFileSync(process.env.FAKE_HOST_LOG, 'utf8').trim().split('\\n').filter((line) => JSON.parse(line).args[2] === key).length;
const pr = Array.isArray(prs[key]) ? prs[key][Math.min(calls, prs[key].length) - 1] : prs[key];
if (!pr) { console.error('no pull requests found'); process.exit(1); }
console.log(JSON.stringify(pr));
`;

function bin(name, tools) {
  const path = join(dir, name);
  mkdirSync(path);
  for (const tool of ['git', 'node']) symlinkSync(which(tool), join(path, tool));
  for (const tool of tools) {
    writeFileSync(join(path, tool), host(tool));
    chmodSync(join(path, tool), 0o755);
  }
  return path;
}
const HOSTS = bin('bin', ['gh', 'glab']);
const NO_GH = bin('bin-no-gh', ['glab']);

const TEMPLATE_ORIGIN = 'https://github.com/acme/template-origin.git';
const TEMPLATE_ROOT = join(dir, 'template');
const TEMPLATE_REMOTE = join(TEMPLATE_ROOT, 'remote.git');
const TEMPLATE_WORK = join(TEMPLATE_ROOT, 'work');
mkdirSync(TEMPLATE_WORK, { recursive: true });
git(TEMPLATE_ROOT, 'init', '-q', '--bare', TEMPLATE_REMOTE);
git(TEMPLATE_WORK, 'init', '-q', '-b', 'main');
git(TEMPLATE_WORK, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'base');
git(TEMPLATE_WORK, 'switch', '-q', '-c', 'feat-x');
git(TEMPLATE_WORK, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'change');
git(TEMPLATE_WORK, 'remote', 'add', 'origin', TEMPLATE_ORIGIN);
git(TEMPLATE_WORK, 'remote', 'set-url', '--push', 'origin', TEMPLATE_REMOTE);
git(TEMPLATE_WORK, 'push', '-q', 'origin', 'feat-x');
const TEMPLATE_HEAD = git(TEMPLATE_WORK, 'rev-parse', 'HEAD');

let count = 0;
/** A checkout on `feat-x` whose origin is the given host URL, pushing to an isolated local bare repo. */
function checkout(originUrl = 'https://github.com/acme/shop.git') {
  const root = join(dir, `case-${count++}`);
  const remote = join(root, 'remote.git');
  const work = join(root, 'work');
  mkdirSync(root, { recursive: true });
  cpSync(TEMPLATE_REMOTE, remote, { recursive: true });
  cpSync(TEMPLATE_WORK, work, { recursive: true });
  const cfgPath = join(work, '.git', 'config');
  const cfg = readFileSync(cfgPath, 'utf8')
    .replaceAll(TEMPLATE_ORIGIN, originUrl)
    .replaceAll(TEMPLATE_REMOTE, remote);
  writeFileSync(cfgPath, cfg);
  return { root, remote, work, head: TEMPLATE_HEAD };
}

const GH_URL = 'https://github.com/acme/shop/pull/3';
const GL_URL = 'https://gitlab.com/acme/platform/shop/-/merge_requests/5';
const ghPr = (head, over = {}) => ({ url: GH_URL, state: 'OPEN', headRefName: 'feat-x', headRefOid: head, isDraft: false, ...over });
const glMr = (head, over = {}) => ({ web_url: GL_URL, state: 'opened', source_branch: 'feat-x', sha: head, draft: true, ...over });

function guard(c, { prs, args = [], path = HOSTS, fail } = {}) {
  const state = join(c.root, 'host.json');
  const log = join(c.root, 'host.log');
  writeFileSync(state, JSON.stringify(prs ?? { [GH_URL]: ghPr(c.head) }));
  const res = spawnSync(process.execPath, [script, '--checkout', c.work, ...args], {
    encoding: 'utf8',
    env: { ...ENV, PATH: path, FAKE_HOST_STATE: state, FAKE_HOST_LOG: log, ...(fail ? { FAKE_HOST_FAIL: fail } : {}) },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  return { status: res.status, out: res.status === 0 ? JSON.parse(res.stdout) : null, err: res.stderr.trim(), calls };
}

const FUTURE = '2999-01-01T00:00:00Z';

describe('the refresh guard', () => {
  test('confirms an open GitHub PR of this branch at the expected head within the time left', () => {
    const c = checkout();
    const { status, out, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head, '--deadline', FUTURE] });
    assert.equal(status, 0, err);
    assert.deepEqual(out, { host: 'github', url: GH_URL, branch: 'feat-x', head: c.head, draft: false });
  });

  test('confirms an open GitLab merge request in a nested group and reports its review status', () => {
    const c = checkout('git@gitlab.com:acme/platform/shop.git');
    const { status, out, err, calls } = guard(c, { prs: { 5: glMr(c.head) }, args: ['--pr', GL_URL, '--expected-head', c.head] });
    assert.equal(status, 0, err);
    assert.deepEqual(out, { host: 'gitlab', url: GL_URL, branch: 'feat-x', head: c.head, draft: true });
    assert.deepEqual(calls.map((call) => call.tool), ['glab']);
  });

  test('confirms a self-hosted merge request on a non-standard port, over https or ssh', () => {
    const url = 'https://gitlab.example.com:8443/group/proj/-/merge_requests/3';
    for (const origin of ['https://gitlab.example.com:8443/group/proj.git', 'ssh://git@gitlab.example.com:2222/group/proj.git']) {
      const c = checkout(origin);
      const { status, err } = guard(c, { prs: { 3: glMr(c.head, { web_url: url }) }, args: ['--pr', url, '--expected-head', c.head] });
      assert.equal(status, 0, `${origin}: ${err}`);
    }
  });

  test('withholds a PR on another port of the same https host', () => {
    const c = checkout('https://gitlab.example.com:8443/group/proj.git');
    const url = 'https://gitlab.example.com/group/proj/-/merge_requests/3';
    const { status, err } = guard(c, { prs: { 3: glMr(c.head, { web_url: url }) }, args: ['--pr', url, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: ${url} is not a PR of origin https://gitlab.example.com:8443/group/proj.git`);
  });

  test('allows local repair commits on top of the expected head, before they are pushed', () => {
    const c = checkout();
    git(c.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'repair');
    const { status, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 0, err);
  });

  test('withholds once the deadline has passed, before reading the host', () => {
    const c = checkout();
    const { status, err, calls } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head, '--deadline', '2000-01-01T00:00:00Z'] });
    assert.equal(status, 1);
    assert.equal(err, 'refresh withheld: deadline 2000-01-01T00:00:00Z has passed');
    assert.deepEqual(calls, []);
  });

  test('withholds when the remaining time cannot be confirmed', () => {
    const c = checkout();
    const { status, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head, '--deadline', 'soon'] });
    assert.equal(status, 1);
    assert.equal(err, 'refresh withheld: deadline soon is not a time');
  });

  test("withholds a PR of another repository than origin's", () => {
    const c = checkout('https://github.com/acme/other.git');
    const { status, err, calls } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.match(err, /^refresh withheld: https:\/\/github\.com\/acme\/shop\/pull\/3 is not a PR of origin https:\/\/github\.com\/acme\/other\.git$/);
    assert.deepEqual(calls, []);
  });

  for (const state of ['MERGED', 'CLOSED']) {
    test(`withholds a ${state.toLowerCase()} PR rather than replacing it`, () => {
      const c = checkout();
      const { status, err } = guard(c, { prs: { [GH_URL]: ghPr(c.head, { state }) }, args: ['--pr', GH_URL, '--expected-head', c.head] });
      assert.equal(status, 1);
      assert.equal(err, `refresh withheld: ${GH_URL} is ${state.toLowerCase()}`);
    });
  }

  test('withholds a merged GitLab merge request', () => {
    const c = checkout('https://gitlab.com/acme/platform/shop.git');
    const { status, err } = guard(c, { prs: { 5: glMr(c.head, { state: 'merged' }) }, args: ['--pr', GL_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: ${GL_URL} is merged`);
  });

  test('withholds when the PR stays at an unexpected head while origin is at the expected one', () => {
    const c = checkout();
    const other = 'f'.repeat(40);
    const { status, err, calls } = guard(c, { prs: { [GH_URL]: ghPr(other) }, args: ['--pr', GH_URL, '--expected-head', c.head, '--settle', '1'] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: ${GH_URL} is at ${other}, expected ${c.head}`);
    assert.ok(calls.length > 1, 'the PR is read again before withholding');
  });

  test("waits for a host still reporting the previous head right after this run's own push", () => {
    const c = checkout();
    const old = 'e'.repeat(40);
    const { status, out, err, calls } = guard(c, { prs: { [GH_URL]: [ghPr(old), ghPr(old), ghPr(c.head)] }, args: ['--pr', GH_URL, '--expected-head', c.head, '--settle', '5'] });
    assert.equal(status, 0, err);
    assert.equal(out.head, c.head);
    assert.equal(calls.length, 3);
  });

  test('withholds when the deadline passes while waiting for the host, even if it then catches up', () => {
    const c = checkout();
    const old = 'e'.repeat(40);
    const deadline = new Date(Date.now() + 2000).toISOString();
    const { status, err } = guard(c, { prs: { [GH_URL]: [ghPr(old), ghPr(old), ghPr(c.head)] }, args: ['--pr', GH_URL, '--expected-head', c.head, '--deadline', deadline, '--settle', '10'] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: deadline ${deadline} has passed`);
  });

  test('withholds at once, without waiting, when the PR is closed while catching up', () => {
    const c = checkout();
    const old = 'e'.repeat(40);
    const { status, err } = guard(c, { prs: { [GH_URL]: [ghPr(old), ghPr(old, { state: 'CLOSED' })] }, args: ['--pr', GH_URL, '--expected-head', c.head, '--settle', '5'] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: ${GH_URL} is closed`);
  });

  test('withholds a PR of another branch', () => {
    const c = checkout();
    const { status, err } = guard(c, { prs: { [GH_URL]: ghPr(c.head, { headRefName: 'feat-y' }) }, args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: ${GH_URL} is the PR of feat-y, not of feat-x`);
  });

  test("withholds a deleted branch rather than recreating it", () => {
    const c = checkout();
    git(c.root, '--git-dir', c.remote, 'update-ref', '-d', 'refs/heads/feat-x');
    const { status, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.equal(err, 'refresh withheld: branch feat-x is gone from origin');
  });

  test("withholds when origin's branch has moved", () => {
    const c = checkout();
    git(c.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'someone else');
    git(c.work, 'push', '-q', 'origin', 'feat-x');
    const moved = git(c.work, 'rev-parse', 'HEAD');
    git(c.work, 'reset', '-q', '--hard', c.head);
    const { status, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.equal(err, `refresh withheld: origin feat-x is at ${moved}, expected ${c.head}`);
  });

  test('withholds when local HEAD does not build on the expected head', () => {
    const c = checkout();
    git(c.work, 'reset', '-q', '--hard', 'main');
    git(c.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'rewritten');
    const { status, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.match(err, new RegExp(`^refresh withheld: HEAD [0-9a-f]{40} does not build on ${c.head}$`));
  });

  test('withholds when the host cannot be read', () => {
    const c = checkout();
    const failed = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head], fail: 'HTTP 401: Bad credentials' });
    assert.equal(failed.status, 1);
    assert.equal(failed.err, `refresh withheld: cannot read ${GH_URL}: HTTP 401: Bad credentials`);
    const missing = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head], path: NO_GH });
    assert.equal(missing.status, 1);
    assert.equal(missing.err, `refresh withheld: cannot read ${GH_URL}: gh is not installed`);
  });

  test('withholds when the checkout is not a directory, saying so', () => {
    const c = checkout();
    const res = spawnSync(process.execPath, [script, '--checkout', join(c.root, 'missing'), '--pr', GH_URL, '--expected-head', c.head], { encoding: 'utf8', env: { ...ENV, PATH: HOSTS } });
    assert.equal(res.status, 1);
    assert.equal(res.stderr.trim(), `refresh withheld: checkout ${join(c.root, 'missing')} is not a directory`);
  });

  test('refuses a call without the PR or a full expected head', () => {
    const c = checkout();
    assert.equal(guard(c, { args: ['--expected-head', c.head] }).status, 2);
    assert.equal(guard(c, { args: ['--pr', GH_URL, '--expected-head', 'abc123'] }).status, 2);
  });
});
