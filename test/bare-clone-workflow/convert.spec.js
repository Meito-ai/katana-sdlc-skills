import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  readlinkSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { gitFixture, holdOpen } from '../helpers/git-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

const SCRIPT = join(REPO_ROOT, 'src/skills/sdlc/workspace/bare-clone-workflow/scripts/convert.mjs');
const POSIX = process.platform !== 'win32';

const read = (...path) => readFileSync(join(...path), 'utf8');

/** A plain clone with ignored, untracked and nested local files, on `main` with an origin/HEAD. */
function clone(t) {
  const fixture = gitFixture(t);
  const remote = fixture.remote({ 'README.md': 'hello\n', 'src/index.js': 'one\n', 'apm.yml': 'v1\n', '.gitignore': '.env\ncache/\n' });
  const root = join(fixture.root, 'widget');
  fixture.git(fixture.root, 'clone', '-q', remote, root);
  fixture.write(root, { '.env': 'SECRET=1\n', 'cache/a/b.bin': 'cached', 'src/notes été.txt': 'draft\n' });
  const convert = (args, { script = SCRIPT, ...options } = {}) => fixture.node(script, args, { cwd: root, ...options });
  return {
    ...fixture,
    root,
    main: join(root, 'main'),
    files: join(root, '.bare-conversion', 'files'),
    convert,
    /** The copy a new session finds beside the backup, the skill folder having moved with the files. */
    resumed: (args) => convert(args, { script: join(root, '.bare-conversion', 'convert.mjs') }),
    status: () => JSON.parse(convert(['status']).stdout),
  };
}

/** Makes the checkout of the new worktree fail once every original file is in the backup. */
function interruptAtCheckout({ root, git, commit }) {
  commit(root, { '.gitattributes': 'src/index.js filter=broken\n' });
  git(root, 'config', 'filter.broken.required', 'true');
  git(root, 'config', 'filter.broken.smudge', 'exit 1');
  git(root, 'config', 'filter.broken.clean', 'cat');
  return () => git(root, 'config', 'filter.broken.smudge', 'cat');
}

function assertLocalFiles(dir) {
  assert.equal(read(dir, '.env'), 'SECRET=1\n');
  assert.equal(read(dir, 'cache/a/b.bin'), 'cached');
  assert.equal(read(dir, 'src/notes été.txt'), 'draft\n');
}

describe('convert.mjs run', () => {
  test('converts in place, keeps local and carried files, and holds the backup until finish', (t) => {
    const { root, main, files, git, write, convert, resumed, status } = clone(t);
    write(root, { 'apm.yml': 'v1\nsetup: true\n' });
    assert.deepEqual(status().changed, ['apm.yml']);

    const done = convert(['run', '--carry', 'apm.yml']);
    assert.equal(done.status, 0, done.stderr);

    assert.deepEqual(readdirSync(root).sort(), ['.bare', '.bare-conversion', '.git', 'main', 'widget.code-workspace']);
    assert.equal(git(root, 'rev-parse', '--is-bare-repository'), 'true');
    assertLocalFiles(main);
    assert.equal(git(main, 'status', '--porcelain'), 'M apm.yml\n?? "src/notes \\303\\251t\\303\\251.txt"');
    assert.equal(git(main, 'rev-parse', '--abbrev-ref', '@{upstream}'), 'origin/main');
    assert.deepEqual(JSON.parse(read(root, 'widget.code-workspace')).folders, [{ name: 'main', path: 'main' }]);
    assertLocalFiles(files);

    // Bootstrap output and edits survive a repeated run, and are named before the backup goes.
    write(main, { '.env': 'SECRET=2\n', 'cache/installed': 'x' });
    assert.equal(convert(['run']).status, 0);
    assert.equal(read(main, '.env'), 'SECRET=2\n');
    assert.deepEqual(status().changedSinceRestore.sort(), ['.env', 'cache/installed']);

    // The bootstrap replaced one original and the cache is gone: only the backup still has them.
    rmSync(join(main, 'cache'), { recursive: true });
    const refused = resumed(['finish']);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, / {2}\.env \(changed\)\n {2}cache\/ \(gone\)\n/);
    assertLocalFiles(files);

    assert.equal(resumed(['finish', '--confirm', refused.stderr.match(/--confirm (\w+)/)[1]]).status, 0);
    assert.deepEqual(readdirSync(root).sort(), ['.bare', '.git', 'main', 'widget.code-workspace']);
    assert.equal(read(main, '.env'), 'SECRET=2\n');
    for (const command of ['run', 'finish']) assert.equal(convert([command]).status, 0, command);
    assert.match(convert(['rollback']).stderr, /its backup was deleted when it finished/);
  });

  test('refuses before anything moves, naming every reason', (t) => {
    const { root, git, write, convert } = clone(t);
    write(root, { 'README.md': 'edited\n', 'src/index.js': 'staged\n' });
    git(root, 'add', 'src/index.js');
    write(root, { 'src/index.js': 'and edited\n' });
    git(root, 'update-index', '--assume-unchanged', 'apm.yml');
    git(root, 'worktree', 'add', '-q', '-b', 'other', join(root, '..', 'linked'));
    git(root, 'switch', '-q', '-c', 'topic');
    const before = readdirSync(root);

    const refused = convert(['run', '--carry', 'src/index.js']);

    assert.equal(refused.status, 1);
    for (const reason of [/checkout is on topic/, /Linked worktrees[^]*linked/, /hides changes[^]*apm\.yml/, /uncommitted changes[^]*README\.md/, /cannot be carried[^]*src\/index\.js/]) {
      assert.match(refused.stderr, reason);
    }
    assert.deepEqual(readdirSync(root), before);
  });

  test('refuses links this account cannot create, before anything moves', (t) => {
    const { root, git, convert } = clone(t);
    git(root, 'config', 'core.symlinks', 'true');
    const blob = git(root, 'hash-object', '-w', 'README.md');
    git(root, 'update-index', '--add', '--cacheinfo', `120000,${blob},link`);
    // A folder in the way makes the script's own attempt to create a link fail.
    mkdirSync(join(root, '.git', 'bare-conversion-link-probe', 'x'), { recursive: true });
    const refused = convert(['run']);
    assert.match(refused.stderr, /cannot create them/);
    assert.ok(existsSync(join(root, 'README.md')));
  });

  test('never acts on, or writes through, a conversion folder that came with the repository', (t) => {
    const { root, git, write, commit, convert } = clone(t);
    const victim = join(root, '..', 'victim');
    writeFileSync(victim, 'mine');
    const journal = { folder: { inode: '1', created: '1' }, phase: 'converting', branch: 'main', head: git(root, 'rev-parse', 'HEAD'), carry: [], entries: ['../victim'] };
    const refuses = (dir) => {
      for (const command of ['status', 'run', 'rollback', 'finish']) assert.match(convert([command, dir]).stderr, /was not made by a conversion in this place/, command);
      assert.equal(readFileSync(victim, 'utf8'), 'mine');
    };

    write(root, { '.bare-conversion/state.json': JSON.stringify(journal), '.bare-conversion/convert.mjs': '' });
    commit(root, {}, 'ship the folder');
    refuses(root);
    write(root, { '.bare-conversion/state.json': JSON.stringify({ ...journal, folder: { inode: '0', created: '0' } }) });
    refuses(root);

    // The same inside a container that came as plain files.
    write(root, { 'sub/.bare/HEAD': 'ref: refs/heads/main\n', 'sub/.bare-conversion/state.json': JSON.stringify(journal) });
    refuses(join(root, 'sub'));

    if (POSIX) {
      rmSync(join(root, '.bare-conversion'), { recursive: true });
      mkdirSync(join(root, '.bare-conversion'));
      symlinkSync(victim, join(root, '.bare-conversion', 'state.json.tmp'));
      refuses(root);
      rmSync(join(root, '.bare-conversion'), { recursive: true });
      symlinkSync('src', join(root, '.bare-conversion'));
      refuses(root);
    }
  });

  test('converts a clone that a repository around it lists, and finishes there', (t) => {
    const { root, git, convert } = clone(t);
    git(join(root, '..'), 'init', '-q');
    git(join(root, '..'), 'add', 'widget');
    assert.equal(convert(['run']).status, 0);
    const done = convert(['finish']);
    assert.equal(done.status, 0, done.stderr);
  });

  test('prints a hostile branch name as one literal argument', (t) => {
    const { root, git, convert } = clone(t);
    const name = "main;touch${IFS}x$(touch${IFS}y)'z";
    git(root, 'update-ref', `refs/remotes/origin/${name}`, 'HEAD');
    git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${name}`);
    const shown = convert(['run']).stderr;
    assert.ok(shown.includes(`git switch ${POSIX ? `'main;touch\${IFS}x$(touch\${IFS}y)'"'"'z'` : `'main;touch\${IFS}x$(touch\${IFS}y)''z'`}`), shown);
  });

  test('a file whose name ends like the folder of the conversion is left alone', (t) => {
    const { root, main, write, commit, convert } = clone(t);
    commit(root, { 'x.bare-conversion': 'tracked\n' });
    write(root, { x: 'local\n' });
    assert.equal(convert(['run']).status, 0);
    assert.equal(read(main, 'x.bare-conversion'), 'tracked\n');
    assert.equal(read(main, 'x'), 'local\n');
  });

  test('finish lists what a program still wrote into the backup, and run stops once the worktree is gone', (t) => {
    const { root, main, files, write, convert } = clone(t);
    convert(['run']);
    write(files, { 'src/index.js': 'saved by an open editor\n' });
    write(root, { '.bare-conversion/notes.txt': 'mine' });
    const refused = convert(['finish']);
    assert.match(refused.stderr, / {2}\.bare-conversion\/notes\.txt \(not from the conversion\)\n {2}src\/index\.js \(changed\)\n/);

    // Neither an older yes nor an interrupted finish covers what was saved since.
    const [, code] = refused.stderr.match(/--confirm (\w+)/);
    write(files, { 'src/index.js': 'saved by an open editor, twice\n' });
    const journal = join(files, '..', 'state.json');
    writeFileSync(journal, JSON.stringify({ ...JSON.parse(readFileSync(journal, 'utf8')), phase: 'finishing' }));
    assert.match(convert(['finish', '--confirm', code]).stderr, /src\/index\.js \(changed\)/);
    assert.equal(read(files, 'src/index.js'), 'saved by an open editor, twice\n');
    writeFileSync(journal, JSON.stringify({ ...JSON.parse(readFileSync(journal, 'utf8')), phase: 'restored' }));

    rmSync(main, { recursive: true });
    const again = convert(['run']);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /nothing is there/);
  });

  test('a new session resumes after the files moved, and keeps an edit made in between', (t) => {
    const fixture = clone(t);
    const { root, main, files, write, convert, resumed, status } = fixture;
    const repair = interruptAtCheckout(fixture);

    const stopped = convert(['run']);
    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /Backup: .*files/);
    assert.equal(existsSync(main), false);
    assert.equal(status().state, 'converting');
    assertLocalFiles(files);

    repair();
    // Somebody recreates the worktree's folder before the retry: it is theirs, so the retry stops.
    write(root, { 'main/.env': 'theirs\n' });
    assert.match(resumed(['run']).stderr, /appeared after the conversion started/);
    assert.equal(read(main, '.env'), 'theirs\n');
    rmSync(main, { recursive: true });
    write(root, { 'stray.txt': 'written to the old place\n' });

    const done = resumed(['run']);
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /no part of the worktree:\n {2}stray\.txt\n/);
    assert.equal(read(root, 'stray.txt'), 'written to the old place\n');
    assertLocalFiles(main);
    assertLocalFiles(files);
  });

  test('a file changed in the new worktree before its original was copied stops the retry; both versions stay', (t) => {
    const fixture = clone(t);
    const { root, main, files, git, write, convert, resumed } = fixture;
    const repair = interruptAtCheckout(fixture);
    convert(['run']);
    repair();
    git(root, 'worktree', 'add', '-q', main, 'main');
    write(main, { '.env': 'theirs\n' });

    const stopped = resumed(['run']);

    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /neither was changed:\n {2}\.env/);
    assert.equal(read(main, '.env'), 'theirs\n');
    assert.equal(read(files, '.env'), 'SECRET=1\n');
    rmSync(join(main, '.env'));
    assert.equal(resumed(['run']).status, 0);
    assertLocalFiles(main);
  });

  test('a folder that cannot be moved stops with the rest intact; a tracked edit made meanwhile is not dropped', async (t) => {
    const { root, main, git, write, convert, resumed, status } = clone(t);
    // The real refusal of each system: Windows locks a folder a program stands in, others need write permission.
    let release;
    if (POSIX) {
      chmodSync(join(root, 'src'), 0o555);
      release = () => chmodSync(join(root, existsSync(join(root, 'src')) ? 'src' : '.bare-conversion/files/src'), 0o755);
    } else {
      release = await holdOpen(join(root, 'src'));
    }

    const stopped = convert(['run']);
    await release();

    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /in use or not writable[^]*original entries in the backup, git folder \.git, no worktree yet/);
    assert.equal(status().gitFolder, '.git');

    // A backed-up secret stays out of a commit made meanwhile, and a new file is converted with the rest.
    assert.equal(git(root, 'ls-files', '--others', '--exclude-standard', '.bare-conversion'), '');
    write(root, { 'src/index.js': 'edited in between\n', 'late.txt': 'late\n' });
    const changed = resumed(['run']);
    assert.match(changed.stderr, /Tracked files changed after the conversion started:\n {2}src\/index\.js/);
    const done = resumed(['run', '--carry', 'src/index.js']);
    assert.equal(done.status, 0, done.stderr);
    assert.equal(read(main, 'src/index.js'), 'edited in between\n');
    assert.equal(read(main, 'late.txt'), 'late\n');
    assertLocalFiles(main);
  });

  if (POSIX) {
    test('local links still reach their targets, and private folders stay private', (t) => {
      const { root, main, write, convert } = clone(t);
      write(join(root, '..'), { 'shared/secrets.txt': 'shared' });
      symlinkSync('../shared/secrets.txt', join(root, 'outside'));
      symlinkSync(join(root, 'cache'), join(root, 'absolute'));
      symlinkSync('src', join(root, 'inside'));
      symlinkSync('nowhere', join(root, 'dangling'));
      mkdirSync(join(root, 'cache', 'private'), { mode: 0o700 });
      mkdirSync(join(root, 'cache', 'sealed'));
      writeFileSync(join(root, 'cache', 'sealed', 'f'), 'sealed');
      chmodSync(join(root, 'cache', 'sealed'), 0o555);

      const done = convert(['run']);
      assert.equal(done.status, 0, done.stderr);

      assert.equal(read(main, 'outside'), 'shared');
      assert.equal(read(main, 'absolute/a/b.bin'), 'cached');
      assert.ok(readlinkSync(join(main, 'absolute')).startsWith(main));
      assert.equal(readlinkSync(join(main, 'inside')), 'src');
      assert.equal(readlinkSync(join(main, 'dangling')), 'nowhere');
      assert.equal(statSync(join(main, 'cache/private')).mode & 0o777, 0o700);
      assert.equal(read(main, 'cache/sealed/f'), 'sealed');

      const finished = convert(['finish']);
      assert.equal(finished.status, 0, finished.stderr);
      chmodSync(join(main, 'cache/sealed'), 0o755);
    });
  } else {
    test('a junction into the clone reaches the same folder in the worktree', (t) => {
      const { root, main, convert } = clone(t);
      symlinkSync(join(root, 'cache'), join(root, 'src', 'linked'), 'junction');
      const done = convert(['run']);
      assert.equal(done.status, 0, done.stderr);
      assert.equal(read(main, 'src/linked/a/b.bin'), 'cached');
      assert.ok(readlinkSync(join(main, 'src', 'linked')).toLowerCase().startsWith(main.toLowerCase()));
      assert.equal(convert(['finish']).status, 0);
      assert.equal(read(main, 'src/linked/a/b.bin'), 'cached');
    });

    test('a path past the Windows limit is refused before anything moves', (t) => {
      const { root, git, commit, convert } = clone(t);
      const length = 256 - root.length;
      git(root, 'config', 'core.longpaths', 'true');
      commit(root, { [`${'d'.repeat(Math.floor(length / 2))}/${'f'.repeat(length - Math.floor(length / 2) - 1)}`]: 'x' });
      git(root, 'config', '--unset', 'core.longpaths');
      const refused = convert(['run']);
      assert.match(refused.stderr, /Windows limit of 260 characters/);
      assert.ok(existsSync(join(root, 'README.md')));
    });
  }
});

describe('convert.mjs rollback', () => {
  test('puts the plain clone back as it was, local and carried files included, and can be repeated', (t) => {
    const { root, git, write, convert, resumed } = clone(t);
    write(root, { 'apm.yml': 'v1\nsetup: true\n' });
    const before = [readdirSync(root).sort(), git(root, 'status', '--porcelain', '--ignored')];
    assert.equal(convert(['run', '--carry', 'apm.yml']).status, 0);

    const undone = resumed(['rollback']);
    assert.equal(undone.status, 0, undone.stderr);

    assert.deepEqual([readdirSync(root).sort(), git(root, 'status', '--porcelain', '--ignored')], before);
    assert.equal(git(root, 'worktree', 'list').split('\n').length, 1);
    assert.equal(git(root, 'config', 'core.bare'), 'false');
    assertLocalFiles(root);
    assert.equal(convert(['rollback']).status, 0);
    assert.equal(convert(['run', '--carry', 'apm.yml']).status, 0, 'a rolled-back clone can be converted again');
  });

  test('undoes an interrupted conversion from a new session, leaving files written meanwhile', (t) => {
    const fixture = clone(t);
    const { root, write, convert, resumed } = fixture;
    interruptAtCheckout(fixture);
    convert(['run']);
    write(root, { '.env': 'written meanwhile\n', 'unrelated.txt': 'x' });

    const refused = resumed(['rollback']);
    assert.match(refused.stderr, /also in the backup[^]*\.env/);
    assert.equal(read(root, '.env'), 'written meanwhile\n');
    assert.ok(existsSync(join(root, '.bare')));

    rmSync(join(root, '.env'));
    const undone = resumed(['rollback']);
    assert.equal(undone.status, 0, undone.stderr);
    assertLocalFiles(root);
    assert.equal(read(root, 'unrelated.txt'), 'x');
  });

  test('an interrupted cleanup is finished by the next run, whatever was deleted already', (t) => {
    const { root, convert, status } = clone(t);
    const hold = join(root, '.bare-conversion');
    const journal = join(hold, 'state.json');
    convert(['run']);
    const state = JSON.parse(readFileSync(journal, 'utf8'));
    assert.equal(convert(['rollback']).status, 0);

    // Killed after files/ went, with a file saved in the removed worktree since.
    mkdirSync(join(hold, 'removed-worktree'), { recursive: true });
    writeFileSync(join(hold, 'removed-worktree', 'late.txt'), 'late\n');
    const { ino, birthtimeNs } = lstatSync(hold, { bigint: true });
    writeFileSync(journal, JSON.stringify({ ...state, folder: { inode: String(ino), created: String(birthtimeNs) }, phase: 'rolling-back' }));
    const undone = convert(['rollback']);
    assert.equal(undone.status, 0, undone.stderr);
    assert.equal(read(undone.stdout.match(/is kept in (.+?)\. Delete/)[1], 'late.txt'), 'late\n');

    assert.equal(existsSync(hold), false);
    assert.equal(status().state, 'plain');
    assertLocalFiles(root);
  });

  test('sees an edit hidden from git status, and tells its own workspace file from the original', (t) => {
    const { root, main, git, write, convert } = clone(t);
    write(root, { 'widget.code-workspace': '{ "folders": [{ "path": "." }] }\n' });
    convert(['run']);
    git(main, 'update-index', '--skip-worktree', 'src/index.js');
    write(main, { 'src/index.js': 'hidden edit\n' });
    assert.match(convert(['rollback']).stderr, / {2}src\/index\.js\n/);
    assert.equal(read(main, 'src/index.js'), 'hidden edit\n');

    write(main, { 'src/index.js': 'one\n' });
    const undone = convert(['rollback']);
    assert.equal(undone.status, 0, undone.stderr);
    assert.equal(read(root, 'widget.code-workspace'), '{ "folders": [{ "path": "." }] }\n');
  });

  test('refuses while the worktree holds commits or staged content that no branch or file does', (t) => {
    const { main, git, write, commit, convert } = clone(t);
    convert(['run']);
    git(main, 'switch', '-q', '--detach');
    const alone = commit(main, { 'src/index.js': 'only in this commit\n' });
    assert.match(convert(['rollback', '--set-aside']).stderr, /is on a detached HEAD, not on main/);
    assert.equal(git(main, 'rev-parse', 'HEAD'), alone);
    git(main, 'switch', '-q', 'main');

    write(main, { 'src/index.js': 'only staged\n' });
    git(main, 'add', 'src/index.js');
    write(main, { 'src/index.js': 'one\n' });
    assert.match(convert(['rollback', '--set-aside']).stderr, /staged content that no file holds[^]*src\/index\.js/);
    assert.equal(git(main, 'show', ':src/index.js'), 'only staged');
  });

  test('stops at later edits, keeps them with --set-aside, and never rewinds a branch that moved', (t) => {
    const { root, main, git, write, commit, convert } = clone(t);
    convert(['run']);
    write(main, { '.env': 'SECRET=2\n', 'src/index.js': 'two\n', 'new.txt': 'new' });

    const refused = convert(['rollback']);
    assert.equal(refused.status, 1);
    for (const path of ['.env', 'src/index.js', 'new.txt']) assert.ok(refused.stderr.includes(`  ${path}\n`), path);
    assert.equal(read(main, '.env'), 'SECRET=2\n');

    const head = git(main, 'rev-parse', 'HEAD');
    commit(main, {}, 'work after the conversion');
    assert.match(convert(['rollback', '--set-aside']).stderr, /main has moved from/);
    git(main, 'reset', '-q', '--soft', head);

    const undone = convert(['rollback', '--set-aside']);
    assert.equal(undone.status, 0, undone.stderr);
    assertLocalFiles(root);
    assert.equal(read(root, 'src/index.js'), 'one\n');
    const [aside] = readdirSync(join(root, '.git')).filter((name) => name.startsWith('conversion-set-aside-'));
    assert.equal(read(root, '.git', aside, '.env'), 'SECRET=2\n');
    assert.equal(read(root, '.git', aside, 'new.txt'), 'new');
  });
});
