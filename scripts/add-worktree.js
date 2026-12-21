import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

function addWorktree(branch, directory, start = 'origin/main', ...extra) {
  if (!branch || branch.startsWith('-') || branch.includes('/') || start.startsWith('-') || extra.length) {
    throw new Error('Usage: node scripts/add-worktree.js <branch> [directory] [start-point]');
  }
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    { encoding: 'utf8' }).trim();
  if (basename(common) !== '.bare') throw new Error('Run from a Katana bare-clone worktree.');
  const container = dirname(common);
  const target = directory ? resolve(directory) : join(container, branch);
  const files = readdirSync(container).filter(name => name.endsWith('.code-workspace'));
  if (files.length > 1) throw new Error('Multiple workspace files. Choose one and register manually.');
  execFileSync('git', ['worktree', 'add', '--no-track', '-b', branch, target, start], { stdio: 'inherit' });
  const file = files.length ? join(container, files[0]) : null;
  const workspace = file && JSON.parse(readFileSync(file, 'utf8'));
  const path = relative(container, target);
  const entry = workspace && workspace.folders.find(f => f.name === branch || f.path === path);
  if (entry && (entry.name !== branch || entry.path !== path)) {
    throw new Error('Conflicting workspace entry for ' + target);
  }

  if (!workspace) console.warn('No .code-workspace file found. Skipping registration.');
  else if (!entry) {
    workspace.folders.push({ name: branch, path });
    writeFileSync(file, JSON.stringify(workspace, null, 2) + '\n');
  }

  // An optional post-checkout hook may already have installed both targets.
  const installed = () => ['.agents', '.claude'].every(dir =>
    statSync(join(target, dir, 'skills/implement-issue/SKILL.md'), { throwIfNoEntry: false })?.isFile());
  if (!installed()) execFileSync('apm', ['install', '--frozen'], { cwd: target, stdio: 'inherit' });
  if (!installed()) throw new Error('Missing implement-issue in .agents or .claude under ' + target);
  console.log('Skills installed in ' + target);
}

try {
  addWorktree(...process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
