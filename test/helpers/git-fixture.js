import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after } from 'node:test';

/** Keeps a program running in `dir`, which locks the folder on Windows; returns how to end it. */
export async function holdOpen(dir) {
  const holder = spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  await once(holder.stdout, 'data');
  return async () => {
    holder.kill();
    await once(holder, 'exit');
  };
}

/** A temporary folder with a space and a non-ASCII letter in its name, as a user directory may have; deleted after `scope`. */
export function tempRoot(scope = { after }) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'katana-git-')));
  scope.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const root = join(base, 'Sam Lée');
  mkdirSync(root);
  return root;
}

/** A `tempRoot` with an isolated git identity and config, and helpers that run git and a skill script there as a user's shell would. */
export function gitFixture(t) {
  const root = tempRoot(t);
  const gitconfig = join(root, '..', 'gitconfig');
  writeFileSync(gitconfig, '[user]\n\tname = Test\n\temail = test@example.com\n[core]\n\tautocrlf = false\n[protocol "file"]\n\tallow = always\n');
  const env = { ...process.env, GIT_CONFIG_GLOBAL: gitconfig, GIT_CONFIG_NOSYSTEM: '1' };

  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed (${result.status}): ${result.stderr}`);
    return result.stdout.trim();
  };
  const write = (dir, files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  const commit = (dir, files, message = 'update') => {
    write(dir, files);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', message);
    return git(dir, 'rev-parse', 'HEAD');
  };
  /** Creates `<root>/remote.git` holding `files` on `branch`, and returns its path. */
  const remote = (files = { 'README.md': 'hello\n' }, branch = 'main') => {
    const seed = join(root, 'seed');
    mkdirSync(seed);
    git(seed, 'init', '-q', '-b', branch);
    commit(seed, files, 'init');
    git(root, 'clone', '-q', '--bare', seed, join(root, 'remote.git'));
    return join(root, 'remote.git');
  };
  /** Runs a skill script in `cwd`; `path` is an extra folder put first on PATH. */
  const node = (script, args, { cwd = root, path } = {}) => {
    const pathName = Object.keys(env).find((name) => name.toUpperCase() === 'PATH');
    return spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: 'utf8',
      env: path ? { ...env, [pathName]: `${path}${delimiter}${env[pathName]}` } : env,
    });
  };
  return { root, env, git, write, commit, remote, node };
}
