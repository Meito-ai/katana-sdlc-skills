import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { gitFixture } from '../helpers/git-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

const SCRIPTS = join(REPO_ROOT, 'src/skills/sdlc/workspace/bare-clone-workflow/scripts');

/** A bare-clone container with a `main` worktree, a workspace file and one more worktree on `topic`. */
function container(t, { dir = 'topic' } = {}) {
  const fixture = gitFixture(t);
  const remote = fixture.remote({ 'README.md': 'hello\n', '.gitignore': '.env\nbuild/\n' });
  const home = join(fixture.root, 'widget');
  const init = fixture.node(join(SCRIPTS, 'bare-clone-init.mjs'), [remote, home]);
  assert.equal(init.status, 0, init.stderr);
  fixture.git(home, 'worktree', 'add', '-q', '-b', 'topic', join(home, dir), 'main');
  const workspaceFile = join(home, 'widget.code-workspace');
  return {
    ...fixture,
    home,
    topic: join(home, dir),
    workspaceFile,
    folders: () => JSON.parse(readFileSync(workspaceFile, 'utf8')).folders,
    worktree: (args, options) => fixture.node(join(SCRIPTS, 'worktree.mjs'), args, { cwd: home, ...options }),
  };
}

describe('worktree.mjs register', () => {
  test('adds one portable entry, keeps the other settings and indentation, and repeating it adds nothing', (t) => {
    const { worktree, workspaceFile, folders } = container(t, { dir: 'nested/tópic one' });
    writeFileSync(workspaceFile, '{\r\n\t"folders": [\r\n\t\t{ "path": "main" }\r\n\t],\r\n\t"settings": { "a": 1 }\r\n}\r\n');

    assert.equal(worktree(['register', 'nested/tópic one']).status, 0);
    const text = readFileSync(workspaceFile, 'utf8');
    assert.deepEqual(folders(), [{ path: 'main' }, { name: 'nested/tópic one', path: 'nested/tópic one' }]);
    assert.match(text, /\r\n\t"settings": \{\r\n\t\t"a": 1/);

    assert.equal(worktree(['register', 'nested/tópic one']).status, 0);
    assert.equal(readFileSync(workspaceFile, 'utf8'), text);
  });

  test('refuses a folder that is no worktree, an ambiguous workspace file and one it cannot rewrite whole', (t) => {
    const { worktree, home, workspaceFile } = container(t);
    mkdirSync(join(home, 'plain'));
    const before = readFileSync(workspaceFile, 'utf8');
    assert.match(worktree(['register', 'plain']).stderr, /is not a worktree/);

    const commented = `// ours\n${before}`;
    writeFileSync(workspaceFile, commented);
    assert.match(worktree(['register', 'topic']).stderr, /By hand, add \{"name":"topic","path":"topic"\}/);
    assert.equal(readFileSync(workspaceFile, 'utf8'), commented);

    writeFileSync(workspaceFile, before);
    writeFileSync(join(home, 'other.code-workspace'), before);
    assert.match(worktree(['register', 'topic']).stderr, /Several workspace files/);
    assert.equal(worktree(['register', 'topic', '--workspace', 'other.code-workspace']).status, 0);
    assert.equal(readFileSync(workspaceFile, 'utf8'), before);
  });
});

describe('worktree.mjs remove', () => {
  test('removes a clean worktree and its entry, keeps the branch, and repeating it changes nothing', (t) => {
    const { worktree, home, topic, folders, git } = container(t);
    worktree(['register', 'topic']);

    const removed = worktree(['remove', 'topic']);
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(existsSync(topic), false);
    assert.deepEqual(folders(), [{ name: 'main', path: 'main' }]);
    assert.ok(git(home, 'rev-parse', 'refs/heads/topic'));

    assert.equal(worktree(['remove', 'topic']).status, 0);
    assert.deepEqual(folders(), [{ name: 'main', path: 'main' }]);
  });

  test('lists every file that would be lost and needs the code for exactly that list', (t) => {
    const { worktree, topic, write, git } = container(t);
    write(topic, { '.env': 'SECRET=1\n', 'build/out.bin': 'x', 'notes été.txt': 'n', 'README.md': 'hidden edit\n' });
    git(topic, 'update-index', '--assume-unchanged', 'README.md');

    const refused = worktree(['remove', 'topic']);
    assert.equal(refused.status, 1);
    for (const lost of ['ignored: .env', 'ignored: build/', 'notes été.txt', 'hidden from git status: README.md']) {
      assert.ok(refused.stderr.includes(lost), `${lost} is missing from:\n${refused.stderr}`);
    }
    const code = refused.stderr.match(/--confirm (\w+)/)[1];

    write(topic, { 'later.txt': 'written after the user agreed\n' });
    const changed = worktree(['remove', 'topic', '--confirm', code]);
    assert.match(changed.stderr, /The list changed since it was confirmed/);
    assert.equal(readFileSync(join(topic, '.env'), 'utf8'), 'SECRET=1\n');

    const confirmed = worktree(['remove', 'topic', '--confirm', changed.stderr.match(/--confirm (\w+)/)[1]]);
    assert.equal(confirmed.status, 0, confirmed.stderr);
    assert.equal(existsSync(topic), false);
  });

  test('refuses commits only a detached HEAD holds, a folder git does not know, and the one it runs in', (t) => {
    const { worktree, home, topic, commit, git, write } = container(t);
    assert.match(worktree(['remove', topic], { cwd: topic }).stderr, /This session stands in/);

    git(topic, 'checkout', '-q', '--detach');
    commit(topic, { 'only-here.txt': 'x' });
    assert.match(worktree(['remove', 'topic']).stderr, /detached HEAD/);
    assert.ok(existsSync(join(topic, 'only-here.txt')));

    write(home, { 'leftover/file.txt': 'x' });
    assert.match(worktree(['remove', 'leftover']).stderr, /is not a worktree/);
    assert.ok(existsSync(join(home, 'leftover', 'file.txt')));
  });

  // Only Windows locks an open folder. The suite accepts no skipped test, so elsewhere it is not defined.
  if (process.platform === 'win32') test('a worktree another program is using stays whole', async (t) => {
    const { worktree, topic, write } = container(t);
    write(topic, { 'src/index.js': 'x' });
    const holder = spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], { cwd: join(topic, 'src'), stdio: ['ignore', 'pipe', 'ignore'] });
    await once(holder.stdout, 'data');
    const code = worktree(['remove', 'topic']).stderr.match(/--confirm (\w+)/)[1];

    const refused = worktree(['remove', 'topic', '--confirm', code]);
    holder.kill();
    await once(holder, 'exit');

    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /in use or not writable/);
    assert.ok(existsSync(join(topic, 'README.md')) && existsSync(join(topic, 'src', 'index.js')));
    assert.equal(worktree(['remove', 'topic', '--confirm', code]).status, 0);
  });
});
