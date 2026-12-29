#!/usr/bin/env node

// Writes (or refreshes) the visual-pr block in a PR description. Runs locally,
// once the PR exists and HEAD is pushed. The content is composed by the
// visual-pr skill; this only guards the contract and owns the block mechanics.
//
// Reads the content from `--input <file>`, or on stdin. `write` edits the PR description and nothing else; `write --output <path>`
// puts the block into that file instead, stamped with local HEAD, and touches no PR (no `gh` runs).
// Ends with one result: `done: <PR url>` (or `done: <path>`) on stdout, or `blocked: <reason>` on stderr
// when a precondition the caller owns does not hold. Any other error is a defect in
// the content (fix it and rerun) or in the environment, and carries no prefix.

import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { buildBlock } from './contract.mjs';
import { assertHeadMatchesPullRequest, eolOf, upsertBlock } from './description.mjs';
import { program } from './program.mjs';

// A stop the caller can resolve: a missing input, an unpushed head, a broken marker.
class Blocked extends Error {}

// The checkout git and gh run in: `--checkout <path>` for a PR in another repo's worktree, else here.
let checkout;

// Only commands given `input` get a stdin pipe: writing to the pipe of a child
// that already exited raises EPIPE, which crashes the process when unhandled.
function run(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(program(command), args, { cwd: checkout, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(`${command} ${args[0]} failed (exit ${code}): ${stderr.trim() || 'no stderr'}`));
    });

    if (input !== undefined) {
      // A child that exits without draining stdin reports through its exit
      // code and stderr; the EPIPE on our side adds nothing.
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
  });
}

const USAGE = 'Usage: cli.mjs write [--input <file>] [--pr <number> | --output <path>] [--checkout <path>]';
const OPTIONS = ['input', 'pr', 'output', 'checkout'];

function parseArguments(values) {
  const [command, ...rest] = values;
  const optionValues = rest[0] === '--' ? rest.slice(1) : rest;
  const options = {};

  for (let index = 0; index < optionValues.length; index += 2) {
    const name = optionValues[index];
    const value = optionValues[index + 1];
    if (!name?.startsWith('--') || value === undefined) {
      throw new Error(`Invalid argument near ${name ?? 'end of command'}`);
    }
    if (!OPTIONS.includes(name.slice(2))) throw new Error(USAGE);
    options[name.slice(2)] = value;
  }

  return { command, options };
}

async function readLocalHeadSha() {
  const stdout = await run('git', ['rev-parse', 'HEAD']);
  return stdout.trim();
}

async function readPullRequest(prNumber) {
  const selector = prNumber ? [prNumber] : [];
  try {
    const stdout = await run('gh', ['pr', 'view', ...selector, '--json', 'body,headRefOid,number,url']);
    return JSON.parse(stdout);
  } catch (error) {
    if (/no pull requests? found/i.test(error.message)) {
      throw new Blocked('missing pull request (none for the current branch; pass --pr <number>)');
    }
    throw error;
  }
}

// A terminal on stdin means nothing was piped in: reading it would wait for typing.
async function readContent(input) {
  let content = '';
  if (input !== undefined) {
    content = await readFile(input, 'utf8').catch((error) => {
      throw new Blocked(`cannot read ${input}: ${error.message}`);
    });
  } else if (!process.stdin.isTTY) {
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) content += chunk;
  }
  if (content.trim() === '') {
    throw new Blocked('missing content (pass --input <file> or pipe it on stdin)');
  }
  return content.replace(/^\uFEFF/, ''); // some Windows editors start a file with a byte order mark
}

function guarded(check) {
  try {
    return check();
  } catch (error) {
    throw new Blocked(error.message);
  }
}

// A file that does not exist yet holds an empty description; any other read error stops the run.
async function readDescription(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

async function runWriteFile(options, content) {
  const description = await readDescription(options.output).catch((error) => {
    throw new Blocked(`cannot read ${options.output}: ${error.message}`);
  });
  const block = buildBlock({ content, sha: await readLocalHeadSha() });
  const { action, body } = guarded(() => upsertBlock(description, block));
  await writeFile(options.output, `${body.trimEnd()}${eolOf(body)}`).catch((error) => {
    throw new Blocked(`cannot write ${options.output}: ${error.message}`);
  });

  process.stdout.write(`done: ${options.output} (${action} the visual-pr block)\n`);
}

async function runWrite(options) {
  if (options.output !== undefined && options.pr !== undefined) {
    throw new Error(`--output and --pr cannot be combined. ${USAGE}`);
  }
  const content = await readContent(options.input);
  if (options.output !== undefined) return runWriteFile(options, content);

  const pullRequest = await readPullRequest(options.pr);
  const localSha = await readLocalHeadSha();
  guarded(() => assertHeadMatchesPullRequest({ localSha, pullRequestHeadSha: pullRequest.headRefOid }));

  const block = buildBlock({ content, sha: pullRequest.headRefOid });
  const { action, body } = guarded(() => upsertBlock(pullRequest.body, block));
  await run('gh', ['pr', 'edit', String(pullRequest.number), '--body-file', '-'], body);

  process.stdout.write(`done: ${pullRequest.url} (${action} the visual-pr block)\n`);
}

async function main() {
  const { command, options } = parseArguments(process.argv.slice(2));
  if (options.checkout !== undefined) {
    let isDirectory = false;
    try {
      isDirectory = statSync(options.checkout).isDirectory();
    } catch {}
    if (!isDirectory) throw new Blocked(`checkout ${options.checkout} is not a directory`);
    checkout = options.checkout;
  }
  if (command === 'write') {
    return runWrite(options);
  }
  throw new Error(USAGE);
}

main().catch((error) => {
  const prefix = error instanceof Blocked ? 'blocked: ' : '';
  process.stderr.write(`visual-pr: ${prefix}${error.message}\n`);
  process.exitCode = 1;
});
