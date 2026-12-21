import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

function addWorktree(branch, directory, start = 'origin/main', ...extra) {
  if (!branch || branch.startsWith('-') || branch.includes('/') || start.startsWith('-') || extra.length) {
    throw new Error('Usage: node scripts/add-worktree.js <branch> [directory] [start-point]');
  }
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    { encoding: 'utf8' }).trim();
  const bare = basename(common) === '.bare';
  if (!bare && basename(common) !== '.git') throw new Error('Unrecognized Git layout: ' + common);
  // In a plain clone the parent of the repository may contain unrelated workspaces.
  const parent = bare ? dirname(common) : dirname(dirname(common));
  const target = directory ? resolve(directory) : join(parent, branch);
  const files = bare ? readdirSync(parent).filter(name => name.endsWith('.code-workspace')) : [];
  if (files.length > 1) throw new Error('Multiple workspace files. Choose one and register manually.');
  execFileSync('git', ['worktree', 'add', '--no-track', '-b', branch, target, start], { stdio: 'inherit' });
  if (files.length) register(parent, files[0], target, branch);
  else if (bare) console.warn('No .code-workspace file found. Skipping registration.');

  // An optional post-checkout hook may already have installed both targets.
  const installed = () => ['.agents', '.claude'].every(dir =>
    statSync(join(target, dir, 'skills/implement-issue/SKILL.md'), { throwIfNoEntry: false })?.isFile());
  if (!installed()) execFileSync('apm', ['install', '--frozen'], { cwd: target, stdio: 'inherit' });
  if (!installed()) throw new Error('Missing implement-issue in .agents or .claude under ' + target);
  console.log('Skills installed in ' + target);
}

function register(container, name, target, branch) {
  const file = join(container, name);
  const workspace = JSON.parse(readFileSync(file, 'utf8'));
  const path = relative(container, target);
  const entry = workspace.folders.find(f => f.name === branch || f.path === path);
  if (entry) {
    if (entry.name === branch && entry.path === path) return;
    throw new Error('Conflicting workspace entry for ' + target);
  }
  workspace.folders.push({ name: branch, path });
  writeFileSync(file, JSON.stringify(workspace, null, 2) + '\n');
}

try {
  addWorktree(...process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
