#!/usr/bin/env node

// Reads and updates `### Implementation` repo facts inside the katana block of
// AGENTS.md (and an independent CLAUDE.md), preserving existing `Verification:`
// and `Formal model:` lines.

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const START_MARKER = '<!-- katana-skills:start -->';
const END_MARKER = '<!-- katana-skills:end -->';

const USAGE = `usage:
  repo-facts.mjs read [--repo <dir>]
  repo-facts.mjs record [--repo <dir>] [--checks <val>] [--e2e <val>] [--mutation <val>]`;

const OPTIONS = ['repo', 'checks', 'e2e', 'mutation'];

const stripTicks = (value) => value.trim().replace(/^`([^`]+)`$/, '$1').trim();

function readTextOrNull(filePath) {
  try {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) return null;
    return readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function locateImplementationSection(markdown) {
  const normalized = markdown.replaceAll('\r\n', '\n');
  const startIdx = normalized.indexOf(START_MARKER);
  const endIdx = normalized.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) return null;

  const lines = normalized.split('\n');
  let blockStartLine = -1;
  let blockEndLine = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (blockStartLine === -1 && lines[i].includes(START_MARKER)) blockStartLine = i;
    if (blockStartLine !== -1 && lines[i].includes(END_MARKER)) {
      blockEndLine = i;
      break;
    }
  }
  if (blockStartLine === -1 || blockEndLine === -1) return null;

  let implStart = -1;
  let implEnd = blockEndLine;
  for (let i = blockStartLine + 1; i < blockEndLine; i += 1) {
    if (implStart === -1) {
      if (/^###\s+Implementation[ \t]*$/.test(lines[i])) implStart = i;
    } else if (/^#{1,3}\s+/.test(lines[i])) {
      implEnd = i;
      break;
    }
  }
  return { lines, blockStartLine, blockEndLine, implStart, implEnd };
}

function parseField(sectionLines, label) {
  const re = new RegExp(`^${label}:[ \\t]*(.+)$`);
  for (const line of sectionLines) {
    const match = re.exec(line);
    if (match) return match[1].trim();
  }
  return null;
}

export function readRepoFacts(repoDir) {
  const root = resolve(repoDir);
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = readTextOrNull(join(root, file));
    if (text === null) continue;
    const loc = locateImplementationSection(text);
    if (!loc || loc.implStart === -1) continue;
    const section = loc.lines.slice(loc.implStart + 1, loc.implEnd);
    const verificationRaw = parseField(section, 'Verification');
    const cleanVerification = verificationRaw ? stripTicks(verificationRaw.replace(/\.$/, '').trim()) : null;
    const verificationMap =
      cleanVerification && !/^none$/i.test(cleanVerification) ? resolve(root, cleanVerification) : null;
    return {
      source: file,
      checks: parseField(section, 'Checks'),
      e2e: parseField(section, 'E2E'),
      mutation: parseField(section, 'Mutation'),
      formalModel: parseField(section, 'Formal model'),
      verification: cleanVerification,
      verificationMap,
    };
  }
  return {
    source: null,
    checks: null,
    e2e: null,
    mutation: null,
    formalModel: null,
    verification: null,
    verificationMap: null,
  };
}

function claudeReferencesAgents(text) {
  return /@?AGENTS\.md\b/.test(text);
}

function updateFileFacts(filePath, additions) {
  const text = readTextOrNull(filePath);
  if (text === null) return false;
  const loc = locateImplementationSection(text);
  if (!loc) return false;

  const lines = [...loc.lines];
  const entries = [
    ['Checks', additions.checks],
    ['E2E', additions.e2e],
    ['Mutation', additions.mutation],
  ].filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== '');

  if (entries.length === 0) return false;

  let changed = false;
  if (loc.implStart === -1) {
    const insert = ['', '### Implementation', '', ...entries.map(([k, v]) => `${k}: ${String(v).trim()}`)];
    lines.splice(loc.blockEndLine, 0, ...insert);
    changed = true;
  } else {
    const section = lines.slice(loc.implStart + 1, loc.implEnd);
    const toInsert = [];
    for (const [label, value] of entries) {
      if (parseField(section, label) !== null) continue;
      toInsert.push(`${label}: ${String(value).trim()}`);
    }
    if (toInsert.length > 0) {
      let insertAt = loc.implEnd;
      while (insertAt > loc.implStart + 1 && lines[insertAt - 1].trim() === '') insertAt -= 1;
      lines.splice(insertAt, 0, ...toInsert);
      changed = true;
    }
  }

  if (changed) {
    writeFileSync(filePath, lines.join('\n'), 'utf8');
  }
  return changed;
}

export function recordRepoFacts(repoDir, additions) {
  const root = resolve(repoDir);
  const updatedFiles = [];

  const agentsPath = join(root, 'AGENTS.md');
  if (updateFileFacts(agentsPath, additions)) {
    updatedFiles.push('AGENTS.md');
  }

  const claudePath = join(root, 'CLAUDE.md');
  const claudeText = readTextOrNull(claudePath);
  if (claudeText !== null && !claudeReferencesAgents(claudeText)) {
    if (updateFileFacts(claudePath, additions)) {
      updatedFiles.push('CLAUDE.md');
    }
  }

  return { updatedFiles, facts: readRepoFacts(root) };
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  const command = positionals[0];
  const repoDir = options.repo ? resolve(options.repo) : process.cwd();

  try {
    if (command === 'read') {
      console.log(JSON.stringify(readRepoFacts(repoDir), null, 2));
    } else if (command === 'record') {
      console.log(
        JSON.stringify(
          recordRepoFacts(repoDir, {
            checks: options.checks,
            e2e: options.e2e,
            mutation: options.mutation,
          }),
          null,
          2,
        ),
      );
    } else {
      console.error(USAGE);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
