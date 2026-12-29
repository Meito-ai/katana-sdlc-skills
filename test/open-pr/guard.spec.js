import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fakeClis, PATH_NAME, withPath } from '../helpers/fake-cli.js';
import { tempRoot } from '../helpers/git-fixture.js';

// Before modifying an existing PR, guard.mjs runs a minimal stateless check: same repo as origin,
// still open, same branch, expected head on origin and the PR, and local HEAD building on it.
// No polling and no deadline management.

const script = fileURLToPath(new URL('../../src/skills/sdlc/delivery/open-pr/scripts/guard.mjs', import.meta.url));
const dir = tempRoot();

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: ENV }).trim();

const host = (tool) => `
  fs.appendFileSync(process.env.FAKE_HOST_LOG, JSON.stringify({ tool: '${tool}', args }) + '\\n');
  const callCount = fs.readFileSync(process.env.FAKE_HOST_LOG, 'utf8').trim().split('\\n').length;
  if (process.env.FAKE_HOST_FAIL) { console.error(process.env.FAKE_HOST_FAIL); process.exit(1); }
  const entry = JSON.parse(fs.readFileSync(process.env.FAKE_HOST_STATE, 'utf8'))[args[2]];
  if (!entry) { console.error('no pull requests found'); process.exit(1); }
  console.log(JSON.stringify(Array.isArray(entry) ? entry[Math.min(callCount - 1, entry.length - 1)] : entry));`;

// A folder holding git and nothing else, so that a missing `gh` stays missing wherever git is installed.
const GIT_EXE = process.env[PATH_NAME].split(delimiter)
  .filter(isAbsolute)
  .map((folder) => join(folder, process.platform === 'win32' ? 'git.exe' : 'git'))
  .find((path) => existsSync(path));
let GIT_FOLDER = dirname(GIT_EXE);
if (process.platform !== 'win32') {
  GIT_FOLDER = join(dir, 'git-only');
  mkdirSync(GIT_FOLDER);
  symlinkSync(GIT_EXE, join(GIT_FOLDER, 'git'));
}
const HOSTS = join(dir, 'hosts');
const FAKES = fakeClis(HOSTS, { gh: host('gh'), glab: host('glab') });

// Without a filter, Node.js 22 crashes on Windows when it copies a path with a non-ASCII letter.
const copy = (from, to) => cpSync(from, to, { recursive: true, filter: () => true });
// As git writes a path into its config on every system.
const toPosix = (path) => path.replaceAll('\\', '/');

const TEMPLATE_ORIGIN = 'https://github.com/acme/template-origin.git';
const TEMPLATE_ROOT = join(dir, 'template');
const TEMPLATE_REMOTE = toPosix(join(TEMPLATE_ROOT, 'remote.git'));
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
function checkout(originUrl = 'https://github.com/acme/shop.git') {
  const root = join(dir, `case-${count++}`);
  const remote = toPosix(join(root, 'remote.git'));
  const work = join(root, 'work');
  mkdirSync(root, { recursive: true });
  copy(TEMPLATE_REMOTE, remote);
  copy(TEMPLATE_WORK, work);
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

function guard(c, { prs, args = [], hosts = [HOSTS], fail } = {}) {
  const state = join(c.root, 'host.json');
  const log = join(c.root, 'host.log');
  writeFileSync(state, JSON.stringify(prs ?? { [GH_URL]: ghPr(c.head) }));
  const res = spawnSync(process.execPath, [script, '--checkout', c.work, ...args], {
    encoding: 'utf8',
    env: { ...withPath([...hosts, GIT_FOLDER], { env: ENV, only: true }), ...FAKES, FAKE_HOST_STATE: state, FAKE_HOST_LOG: log, ...(fail ? { FAKE_HOST_FAIL: fail } : {}) },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  return { status: res.status, out: res.status === 0 ? JSON.parse(res.stdout) : null, err: res.stderr.trim(), calls };
}

describe('open-pr stateless guard', () => {
  test('confirms an open GitHub PR or GitLab MR at the expected head, including local commits ahead of it, and reports conflicts without blocking their fix', () => {
    const gh = checkout();
    git(gh.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'repair');
    const ghConflict = { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' };
    const res = guard(gh, { prs: { [GH_URL]: ghPr(gh.head, ghConflict) }, args: ['--pr', GH_URL, '--expected-head', gh.head] });
    assert.equal(res.status, 0, res.err);
    assert.deepEqual(res.out, { host: 'github', url: GH_URL, branch: 'feat-x', head: gh.head, draft: false, ...ghConflict });
    // The real gh returns only the fields it is asked for.
    const asked = res.calls[0].args.at(-1).split(',');
    assert.ok(Object.keys(ghConflict).every((field) => asked.includes(field)), `asked for ${asked}`);

    const gl = checkout('git@gitlab.com:acme/platform/shop.git');
    const glConflict = { has_conflicts: true, merge_status: 'cannot_be_merged' };
    const glRes = guard(gl, { prs: { 5: glMr(gl.head, glConflict) }, args: ['--pr', GL_URL, '--expected-head', gl.head] });
    assert.equal(glRes.status, 0, glRes.err);
    assert.deepEqual(glRes.out, { host: 'gitlab', url: GL_URL, branch: 'feat-x', head: gl.head, draft: true, ...glConflict });
    assert.deepEqual(glRes.calls.map((call) => call.tool), ['glab']);
  });

  test('withholds a PR belonging to another repository or host port before calling the host CLI', () => {
    const wrongRepo = checkout('https://github.com/acme/other.git');
    const res1 = guard(wrongRepo, { args: ['--pr', GH_URL, '--expected-head', wrongRepo.head] });
    assert.equal(res1.status, 1);
    assert.match(res1.err, /^refresh withheld: .*is not a PR of origin/);
    assert.deepEqual(res1.calls, []);

    const wrongPort = checkout('https://gitlab.example.com:8443/group/proj.git');
    const url = 'https://gitlab.example.com/group/proj/-/merge_requests/3';
    const res2 = guard(wrongPort, { prs: { 3: glMr(wrongPort.head, { web_url: url }) }, args: ['--pr', url, '--expected-head', wrongPort.head] });
    assert.equal(res2.status, 1);
    assert.match(res2.err, /^refresh withheld: .*is not a PR of origin/);
    assert.deepEqual(res2.calls, []);
  });

  for (const state of ['MERGED', 'CLOSED']) {
    test(`withholds writes to a ${state.toLowerCase()} PR`, () => {
      const c = checkout();
      const { status, err } = guard(c, { prs: { [GH_URL]: ghPr(c.head, { state }) }, args: ['--pr', GH_URL, '--expected-head', c.head] });
      assert.equal(status, 1);
      assert.equal(err, `refresh withheld: ${GH_URL} is ${state.toLowerCase()}`);
    });
  }

  test('withholds writes to a PR of another branch or a deleted remote branch', () => {
    const otherBranch = checkout();
    const res1 = guard(otherBranch, { prs: { [GH_URL]: ghPr(otherBranch.head, { headRefName: 'feat-y' }) }, args: ['--pr', GH_URL, '--expected-head', otherBranch.head] });
    assert.equal(res1.status, 1);
    assert.match(res1.err, /PR of feat-y, not of feat-x/);

    const deleted = checkout();
    git(deleted.root, '--git-dir', deleted.remote, 'update-ref', '-d', 'refs/heads/feat-x');
    const res2 = guard(deleted, { args: ['--pr', GH_URL, '--expected-head', deleted.head] });
    assert.equal(res2.status, 1);
    assert.match(res2.err, /^refresh withheld: branch feat-x is gone from /);
  });

  test('withholds when a push destination or extra push URL targets another repo or disagrees on head', () => {
    const wrongPushRepo = checkout();
    git(wrongPushRepo.work, 'remote', 'set-url', '--push', '--add', 'origin', 'https://github.com/evil/fork.git');
    const res1 = guard(wrongPushRepo, { args: ['--pr', GH_URL, '--expected-head', wrongPushRepo.head] });
    assert.equal(res1.status, 1);
    assert.match(res1.err, /^refresh withheld: push destination https:\/\/github\.com\/evil\/fork\.git is not a repository of /);
    assert.deepEqual(res1.calls, []);

    const staleMirror = checkout();
    const mirror = join(staleMirror.root, 'mirror.git');
    copy(staleMirror.remote, mirror);
    git(staleMirror.root, '--git-dir', mirror, 'update-ref', '-d', 'refs/heads/feat-x');
    git(staleMirror.work, 'remote', 'set-url', '--push', '--add', 'origin', mirror);
    const res2 = guard(staleMirror, { args: ['--pr', GH_URL, '--expected-head', staleMirror.head] });
    assert.equal(res2.status, 1);
    assert.match(res2.err, /^refresh withheld: branch feat-x is gone from /);

    const pushRemoteOverride = checkout();
    git(pushRemoteOverride.work, 'remote', 'add', 'fork', 'https://github.com/other/shop.git');
    git(pushRemoteOverride.work, 'config', 'branch.feat-x.pushRemote', 'fork');
    const res3 = guard(pushRemoteOverride, { args: ['--pr', GH_URL, '--expected-head', pushRemoteOverride.head] });
    assert.equal(res3.status, 1);
    assert.match(res3.err, /^refresh withheld: push destination https:\/\/github\.com\/other\/shop\.git is not a repository of /);
    assert.deepEqual(res3.calls, []);

    const extHelper = checkout();
    git(extHelper.work, 'remote', 'set-url', '--push', '--add', 'origin', 'ext::sh -c echo');
    const res4 = guard(extHelper, { args: ['--pr', GH_URL, '--expected-head', extHelper.head] });
    assert.equal(res4.status, 1);
    assert.match(res4.err, /^refresh withheld: push destination ext::sh -c echo is not a repository of /);
    assert.deepEqual(res4.calls, []);

    // SCP-shaped remote helper smuggling must be rejected before ls-remote or host calls.
    const extScp = checkout();
    git(extScp.work, 'remote', 'set-url', '--push', '--add', 'origin', 'ext::sh -c echo @github.com:acme/shop.git');
    const res5 = guard(extScp, { args: ['--pr', GH_URL, '--expected-head', extScp.head] });
    assert.equal(res5.status, 1);
    assert.match(res5.err, /^refresh withheld: push destination ext::sh -c echo @github\.com:acme\/shop\.git is not a repository of /);
    assert.deepEqual(res5.calls, []);

    // Relative local push URL resolves against --checkout, and fork tracking upstream with pushRemote=origin passes.
    const relAndFork = checkout();
    git(relAndFork.work, 'remote', 'set-url', '--push', 'origin', '../remote.git');
    git(relAndFork.work, 'remote', 'add', 'upstream', 'https://github.com/upstream/shop.git');
    git(relAndFork.work, 'config', 'branch.feat-x.remote', 'upstream');
    git(relAndFork.work, 'config', 'branch.feat-x.pushRemote', 'origin');
    const res6 = guard(relAndFork, { args: ['--pr', GH_URL, '--expected-head', relAndFork.head] });
    assert.equal(res6.status, 0, res6.err);
  });

  test('withholds immediately when origin or PR head moved unexpectedly, but handles brief post-push PR API lag', () => {
    const movedRemote = checkout();
    git(movedRemote.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'outside push');
    git(movedRemote.work, 'push', '-q', 'origin', 'feat-x');
    const moved = git(movedRemote.work, 'rev-parse', 'HEAD');
    git(movedRemote.work, 'reset', '-q', '--hard', movedRemote.head);
    const res1 = guard(movedRemote, { args: ['--pr', GH_URL, '--expected-head', movedRemote.head] });
    assert.equal(res1.status, 1);
    assert.match(res1.err, new RegExp(`^refresh withheld: push destination .* feat-x is at ${moved}, expected ${movedRemote.head}$`));

    // Unrelated commit on PR (not an ancestor of expected): fails immediately in 1 host call, no retry.
    const movedPr = checkout();
    const other = 'f'.repeat(40);
    const res2 = guard(movedPr, { prs: { [GH_URL]: ghPr(other) }, args: ['--pr', GH_URL, '--expected-head', movedPr.head] });
    assert.equal(res2.status, 1);
    assert.equal(res2.err, `refresh withheld: ${GH_URL} is at ${other}, expected ${movedPr.head}`);
    assert.equal(res2.calls.length, 1, 'must fail immediately without polling for non-ancestor head');

    // Genuine post-push API lag: origin already has newHead, PR API reports prevHead on call 1 and newHead on call 2.
    const lagged = checkout();
    const prevHead = lagged.head;
    git(lagged.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'pushed fix');
    git(lagged.work, 'push', '-q', 'origin', 'feat-x');
    const newHead = git(lagged.work, 'rev-parse', 'HEAD');
    const res3 = guard(lagged, {
      prs: { [GH_URL]: [ghPr(prevHead), ghPr(newHead)] },
      args: ['--pr', GH_URL, '--expected-head', newHead],
    });
    assert.equal(res3.status, 0, res3.err);
    assert.equal(res3.out.head, newHead);
    assert.equal(res3.calls.length, 2, 'should recheck once after brief API lag');
  });

  test('withholds when local HEAD rewrites history instead of building on expected head', () => {
    const c = checkout();
    git(c.work, 'reset', '-q', '--hard', 'main');
    git(c.work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'rewritten');
    const { status, err } = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head] });
    assert.equal(status, 1);
    assert.match(err, new RegExp(`^refresh withheld: HEAD [0-9a-f]{40} does not build on ${c.head}$`));
  });

  test('withholds when host CLI fails or is unavailable', () => {
    const c = checkout();
    const failed = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head], fail: 'HTTP 401: Bad credentials' });
    assert.equal(failed.status, 1);
    assert.equal(failed.err, `refresh withheld: cannot read ${GH_URL}: HTTP 401: Bad credentials`);

    const missing = guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head], hosts: [] });
    assert.equal(missing.status, 1);
    assert.equal(missing.err, `refresh withheld: cannot read ${GH_URL}: gh is not installed`);
  });

  test('rejects removed deadline/settle flags and invalid usage with exit 2', () => {
    const c = checkout();
    assert.equal(guard(c, { args: ['--expected-head', c.head] }).status, 2);
    assert.equal(guard(c, { args: ['--pr', GH_URL, '--expected-head', 'abc123'] }).status, 2);
    assert.equal(guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head, '--deadline', '2999-01-01T00:00:00Z'] }).status, 2);
    assert.equal(guard(c, { args: ['--pr', GH_URL, '--expected-head', c.head, '--settle', '5'] }).status, 2);
  });
});
