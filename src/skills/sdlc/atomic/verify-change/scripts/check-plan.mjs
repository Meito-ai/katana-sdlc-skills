import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';

function reusableChecks(report, head, repo) {
  const [header, ...sections] = report.split(/^## /m);
  const stamps = [...header.matchAll(/^Commit:[ \t]*(\S+)[ \t]*$/gm)];
  const named = header.match(/^Repo:[ \t]*(\S+)[ \t]*$/m)?.[1];
  if (repo && named && named !== repo) return new Map();
  const checks = sections.find((section) => section.startsWith('Checks\n'))?.split(/^### /m, 1)[0] ?? '';
  const clean = [...checks.matchAll(/^Checks left changes: (.+)$/gm)];
  if (stamps.length !== 1 || stamps[0][1] !== head || clean.length !== 1 || clean[0][1] !== 'none') {
    return new Map();
  }
  const results = new Map();
  const duplicates = new Set();
  for (const row of checks.matchAll(/^\| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)) {
    const [, commandCell, code, result] = row;
    const command = commandCell.replaceAll('\\|', '|');
    const exit = Number(code);
    if (results.has(command)) duplicates.add(command);
    if ((exit === 0) !== (result === 'pass')) duplicates.add(command);
    results.set(command, { command, exit, result });
  }
  for (const command of duplicates) results.delete(command);
  return results;
}

try {
  const { values: options } = parseArgs({ options: { previous: { type: 'string' }, repo: { type: 'string' } } });
  if (!options.previous) throw new Error('usage: check-plan.mjs --previous <report> [--repo <name>]');
  const commands = JSON.parse(await text(process.stdin));
  if (!Array.isArray(commands) || commands.some((command) => typeof command !== 'string' || !command.trim())) {
    throw new Error('stdin must be a JSON array of required command strings');
  }
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const report = readFileSync(options.previous, 'utf8').replaceAll('\r\n', '\n');
  const reusable = reusableChecks(report, head, options.repo);
  console.log(JSON.stringify(commands.map((command) => reusable.get(command) ?? { command })));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
