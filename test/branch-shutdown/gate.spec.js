import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { gitFixture } from '../helpers/git-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

const SCRIPT = join(REPO_ROOT, 'src/skills/sdlc/workspace/branch-shutdown/scripts/gate.mjs');

/** A plain clone on `main`, with `gh` answering from `prs`, or failing when `prs` is null. */
function clone(t) {
  const fixture = gitFixture(t);
  const { root, git, commit, node } = fixture;
  const remote = fixture.remote({ 'a.txt': 'a\n', 'b b.txt': 'b\n' });
  const home = join(root, 'widget');
  git(root, 'clone', '-q', remote, home);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const gh = (prs) => {
    writeFileSync(join(bin, 'gh'), prs ? `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify(prs)}\nJSON\n` : '#!/bin/sh\necho "not signed in" >&2\nexit 4\n');
    chmodSync(join(bin, 'gh'), 0o755);
  };
  gh(null);
  /** Commits `files` on a new branch off main, pushes it unless told not to, and returns to main. */
  const branch = (name, files, { push = true } = {}) => {
    git(home, 'switch', '-q', '-c', name, 'main');
    const tip = commit(home, files, `work on ${name}`);
    if (push) git(home, 'push', '-q', '-u', 'origin', name);
    git(home, 'switch', '-q', 'main');
    return tip;
  };
  const check = (...args) => {
    const result = node(SCRIPT, ['check', ...args], { cwd: home, path: bin });
    return { ...result, verdicts: result.stdout ? JSON.parse(result.stdout).verdicts : null };
  };
  const land = (files, message) => {
    const sha = commit(home, files, message);
    git(home, 'push', '-q', 'origin', 'main');
    return sha;
  };
  return { ...fixture, home, remote, gh, branch, check, land };
}

const names = (verdicts) => verdicts.map(({ branch, verdict }) => `${branch} ${verdict}`);

describe('gate.mjs check', () => {
  test('passes a merged and a squash-merged branch, and stops one whose files differ', (t) => {
    const { home, git, branch, check, land } = clone(t);
    branch('merged', { 'm.txt': 'm\n' });
    branch('squashed', { 'b b.txt': 'changed\n', 'été.txt': 'new\n' });
    branch('lost', { 'b b.txt': 'only here\n', 'lost.txt': 'x\n' });
    git(home, 'merge', '-q', '--no-ff', '--no-edit', 'merged');
    land({ 'b b.txt': 'changed\n', 'été.txt': 'new\n' }, 'squash');

    const passing = check('merged', 'squashed');
    assert.equal(passing.status, 0, passing.stderr);
    assert.deepEqual(names(passing.verdicts), ['merged MERGED', 'squashed SQUASHED']);
    assert.match(passing.verdicts[0].prState, /^unavailable/);

    const mixed = check('squashed', 'lost');
    assert.equal(mixed.status, 2);
    assert.deepEqual(names(mixed.verdicts), ['squashed SQUASHED', 'lost ORPHANS']);
    assert.deepEqual(mixed.verdicts[1].files, ['b b.txt', 'lost.txt']);
    assert.match(mixed.verdicts[1].commits[0], /work on lost/);
  });

  test('commits that change nothing overall are no evidence of a merge', (t) => {
    const { home, git, commit, branch, check } = clone(t);
    branch('undone', { 'tried.txt': 'x\n' });
    git(home, 'switch', '-q', 'undone');
    git(home, 'rm', '-q', 'tried.txt');
    commit(home, {}, 'undo');
    git(home, 'push', '-q');
    git(home, 'switch', '-q', 'main');

    assert.deepEqual(names(check('undone').verdicts), ['undone ORPHANS']);
  });

  test('a failed fetch, an unknown default branch or unrelated history gives no verdict', (t) => {
    const { home, git, remote, commit, branch, check } = clone(t);
    git(home, 'switch', '-q', '--orphan', 'unrelated');
    commit(home, { 'u.txt': 'u\n' });
    git(home, 'switch', '-q', 'main');
    branch('topic', { 't.txt': 't\n' });

    for (const [args, reason] of [[['unrelated'], /share no history/], [['topic', '--default', 'trunk'], /origin\/trunk was not fetched/], [['main'], /is the default branch/]]) {
      const refused = check(...args);
      assert.equal(refused.status, 1, args[0]);
      assert.equal(refused.stdout, '');
      assert.match(refused.stderr, reason);
    }
    renameSync(remote, `${remote}.away`);
    const offline = check('topic');
    assert.equal(offline.status, 1);
    assert.equal(offline.stdout, '');
  });

  test('judges the remote tip when it is ahead, stops at local-only commits, and names a deleted branch', (t) => {
    const { home, git, commit, branch, check, land } = clone(t);
    const old = branch('behind', { 'x.txt': '1\n' });
    git(home, 'switch', '-q', 'behind');
    const newer = commit(home, { 'x.txt': '2\n' });
    git(home, 'push', '-q');
    git(home, 'reset', '-q', '--hard', old);
    git(home, 'switch', '-q', 'main');
    land({ 'x.txt': '1\n' }, 'lands the older half only');
    branch('ahead', { 'y.txt': '1\n' });
    git(home, 'switch', '-q', 'ahead');
    commit(home, { 'y.txt': '2\n' }, 'never pushed');
    git(home, 'switch', '-q', 'main');

    const { verdicts } = check('behind', 'ahead', 'typo');
    assert.deepEqual(names(verdicts), ['behind ORPHANS', 'ahead DIVERGED', 'typo GONE']);
    assert.equal(verdicts[0].tip, newer);
    assert.match(verdicts[1].localOnly[0], /never pushed/);
  });

  test('a clone that fetches one branch gets no verdict on another it cannot see whole', (t) => {
    const { root, home, git, commit, branch, check } = clone(t);
    branch('topic', { 't.txt': 't\n' });
    git(home, 'config', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main');
    git(home, 'update-ref', '-d', 'refs/remotes/origin/topic');
    const other = join(root, 'other');
    git(root, 'clone', '-q', '-b', 'topic', join(root, 'remote.git'), other);
    commit(other, { 'more.txt': 'pushed by somebody else\n' });
    git(other, 'push', '-q');

    const refused = check('topic');
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /which the fetch did not bring/);

    // The same for a default branch that moved on without this clone.
    git(home, 'config', 'remote.origin.fetch', '+refs/heads/topic:refs/remotes/origin/topic');
    git(other, 'push', '-q', 'origin', 'topic:main');
    assert.match(check('topic').stderr, /origin\/main is at [0-9a-f]+ here and at [0-9a-f]+ on the remote/);

    // And for a remote whose default is another branch by now.
    git(join(root, 'remote.git'), 'symbolic-ref', 'HEAD', 'refs/heads/topic');
    assert.match(check('topic').stderr, /default branch is now topic, not main/);
  });

  test('a name in other letter case is no branch, even where the disk would find one', (t) => {
    const { home, git, branch, check } = clone(t);
    branch('fix', { 'f.txt': 'f\n' });
    git(home, 'merge', '-q', '--no-edit', 'fix');
    git(home, 'push', '-q');
    const result = check('FIX', 'MAIN');
    assert.equal(result.status, 2);
    assert.deepEqual(names(result.verdicts), ['FIX GONE', 'MAIN GONE']);
  });

  // The stand-in for gh is a shell script, which Windows cannot start in place of gh.exe.
  if (process.platform !== 'win32') {
    test('a merged PR counts only for exactly this tip, into the default branch, with its merge commit there', (t) => {
      const { home, git, gh, branch, check, land } = clone(t);
      const tip = branch('topic', { 'a.txt': 'topic\n' });
      const merge = land({ 'a.txt': 'topic\n' }, 'squash');
      land({ 'a.txt': 'moved on\n' }, 'later work on the same file');
      const pr = { number: 7, state: 'MERGED', url: 'https://example.com/7', baseRefName: 'main', headRefOid: tip, mergeCommit: { oid: merge } };

      gh([pr]);
      assert.deepEqual(names(check('topic').verdicts), ['topic MERGED']);

      for (const wrong of [{ headRefOid: merge }, { baseRefName: 'stack' }, { mergeCommit: { oid: tip } }, { mergeCommit: { oid: 'f'.repeat(40) } }, { mergeCommit: null }]) {
        gh([{ ...pr, ...wrong }]);
        assert.deepEqual(names(check('topic').verdicts), ['topic ORPHANS'], JSON.stringify(wrong));
      }
      gh([{ ...pr, state: 'OPEN', mergeCommit: null }]);
      assert.deepEqual(names(check('topic').verdicts), ['topic OPEN']);

      // Deleting the branch would close the PR, so an open one stops even a branch that is merged.
      git(home, 'merge', '-q', '--no-edit', '-X', 'ours', 'topic');
      git(home, 'push', '-q');
      assert.deepEqual(names(check('topic').verdicts), ['topic OPEN']);
      gh([]);
      assert.deepEqual(names(check('topic').verdicts), ['topic MERGED']);
      assert.equal(git(home, 'rev-parse', 'topic'), tip);
    });
  }
});

describe('gate.mjs clear-state', () => {
  test('clears the run state of a deleted branch only, and leaves other branches and git alone', (t) => {
    const { home, git, write, node } = clone(t);
    git(home, 'branch', 'feat/one');
    write(join(home, '.git', 'katana'), { 'feat/one/run.json': '{}', 'other/run.json': '{}' });
    const clear = (name) => node(SCRIPT, ['clear-state', name], { cwd: home });

    assert.match(clear('feat/one').stderr, /still exists/);
    assert.ok(existsSync(join(home, '.git/katana/feat/one/run.json')));
    assert.equal(clear('../../..').status, 1);

    assert.match(clear('feat').stderr, /Branches below feat\/ exist/);
    git(home, 'branch', '-D', 'feat/one');
    assert.equal(clear('feat/one').status, 0);
    assert.equal(existsSync(join(home, '.git/katana/feat')), false);
    assert.ok(existsSync(join(home, '.git/katana/other/run.json')));
    assert.equal(clear('feat/one').status, 0);
  });
});
