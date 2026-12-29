#!/usr/bin/env node

// Claude Code PostToolUse hook for Bash and PowerShell. After a `gh pr create` or `git push`,
// it compares the visual-pr stamp in the branch's open PR with local HEAD and,
// when they differ, reminds the agent to refresh the description. Every other
// command, and every failure (no PR, no gh, no network), stays silent: a
// reminder is worth a lot less than a hook that gets in the agent's way.

import { spawn } from 'node:child_process';
import process from 'node:process';
import { readStamp, toShortSha } from './contract.mjs';
import { program } from './program.mjs';

const SHELL_TOOLS = ['Bash', 'PowerShell'];
// What can stand before a program: a keyword or a variable's value, and a program that runs another one.
const LEAD = /^(?:then|do|else|elif|if|while|until|!|time|return|\w+=.*)$/;
const WRAPPER = /^(?:env|command|exec|nohup|sudo|timeout)$/;
const OPTION_WITH_VALUE = /^(?:-C|-c|--git-dir|--work-tree|-R|--repo)$/;

/**
 * Whether a Bash or PowerShell command pushes or opens a PR. Text that only mentions it does not count: quoted
 * text, here-documents and comments are left out, then each command is read word by word.
 */
function pushesOrOpensPr(command, tool) {
  const nested = [];
  const withoutNested = (text) => text.replace(/\$\(([^()]*)\)?/g, (_, inner) => (nested.push(inner), 'text'));
  const escaped = tool === 'PowerShell' ? '`' : String.raw`\\`;
  const quoted = new RegExp(String.raw`${escaped}(?:\r\n|[\s\S])|"(?:${escaped}[\s\S]|[^"${escaped}])*"|'[^']*'|<#[\s\S]*?#>|(?<!\S)#.*`, 'g');
  const code = command
    .replace(/<<-?[ \t]*(['"]?)([\w-]{1,40})\1(.*)\n[\s\S]*?\n[ \t]*\2(?=\s|$)/g, '$3') // here-documents
    .replace(/@(['"])\r?\n[\s\S]*?\n\1@/g, 'text') // PowerShell here-strings
    .replace(quoted, (text) => {
      if (/^<?#/.test(text)) return ' ';
      if (!/^["']/.test(text)) return text.endsWith('\n') ? ' ' : 'x'; // a continued line, or an escaped character
      if (text[0] === '"') withoutNested(text);
      return programIn(text.slice(1, -1)) ?? 'text';
    })
    .replace(/\$\{[^{}]*\}/g, 'text');
  const commands = [withoutNested(code), ...nested].flatMap((text) => text.split(/[;&|<>`\n(){}]/));
  return commands.some((text) => {
    const words = text.replace(/^\s*\$[\w:]+\s*=/, '').split(/\s+/).filter(Boolean);
    let start = words.findIndex((word) => !LEAD.test(word));
    if (WRAPPER.test(words[start])) start = words.findIndex(programIn);
    const name = programIn(words[start] ?? '');
    const [first, second] = words
      .slice(start + 1)
      .filter((word, index, rest) => !word.startsWith('-') && !OPTION_WITH_VALUE.test(rest[index - 1]))
      .map((word) => word.toLowerCase());
    return (name === 'git' && first === 'push') || (name === 'gh' && first === 'pr' && second === 'create');
  });
}

/** `git` or `gh` when `path` names that program, in any folder and, as on Windows, in any case. */
function programIn(path) {
  return path.match(/(?:^|[\\/])(git|gh)(?:\.exe)?$/i)?.[1].toLowerCase();
}

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(program(command), args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(`${command} exit ${code}`))));
  });
}

async function readStdin() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    input += chunk;
  }
  return input;
}

// Compares against local HEAD, not the PR's headRefOid: right after a push,
// GitHub can still report the previous head for a moment.
async function reminderFor(cwd) {
  const localSha = (await run('git', ['rev-parse', 'HEAD'], cwd)).trim();
  const pullRequest = JSON.parse(await run('gh', ['pr', 'view', '--json', 'body,number,state'], cwd));
  if (pullRequest.state !== 'OPEN') {
    return null;
  }

  const stamp = readStamp(pullRequest.body);
  if (!stamp) {
    return `PR #${pullRequest.number} has no visual-pr block. Write its description with the visual-pr skill.`;
  }
  if (localSha.startsWith(stamp)) {
    return null;
  }
  return (
    `PR #${pullRequest.number}'s description is stamped \`${stamp}\` but HEAD is \`${toShortSha(localSha)}\`. ` +
    'Refresh it with the visual-pr skill.'
  );
}

async function main() {
  const payload = JSON.parse(await readStdin());
  const command = payload.tool_input?.command ?? '';
  if (!SHELL_TOOLS.includes(payload.tool_name) || !pushesOrOpensPr(command, payload.tool_name)) {
    return;
  }

  const reminder = await reminderFor(payload.cwd || process.cwd());
  if (reminder) {
    const output = { hookSpecificOutput: { additionalContext: reminder, hookEventName: 'PostToolUse' } };
    process.stdout.write(`${JSON.stringify(output)}\n`);
  }
}

main().catch(() => {});
