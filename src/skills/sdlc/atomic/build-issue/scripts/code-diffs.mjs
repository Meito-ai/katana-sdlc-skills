#!/usr/bin/env node

// The code diffs a product map is reconciled against: one `<repo>@<base>..<head>: <path>` line per
// changed code repo. Prints each repo's changed files, all of them qualified as `<repo>:<path>`, and
// the map features whose source paths, shared dependencies or qualified entry points they touch.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { featureReferences, parsePackIndex, parseRepositories, splitQualified } from './check-pack-index.mjs';

const USAGE = 'usage: code-diffs.mjs --map <pack dir> --diffs <text|path>';
const LINE = /^([A-Za-z0-9][A-Za-z0-9._-]*)@(\S+?)\.\.(\S+):\s+(.+?)\s*$/;

const readText = (value) => (existsSync(value) && statSync(value).isFile() ? readFileSync(value, 'utf8') : value);

/** Parses `code-diffs` (inline text, or the file it names), list markers and one wrapping fence allowed. */
export function parseCodeDiffs(raw) {
  let text = readText(String(raw)).replaceAll('\r\n', '\n');
  const fenced = /^\s*```[^\n]*\n([\s\S]*?)\n```\s*$/.exec(text);
  if (fenced) text = fenced[1];
  const diffs = [];
  for (const line of text.split('\n')) {
    const item = line.trim().replace(/^[-*]\s+/, '');
    if (!item) continue;
    const match = LINE.exec(item);
    if (!match || diffs.some((d) => d.repo === match[1])) throw new Error('blocked: code-diffs is malformed');
    diffs.push({ repo: match[1], base: match[2], head: match[3], path: resolve(match[4]) });
  }
  if (diffs.length === 0) throw new Error('blocked: code-diffs is malformed');
  return diffs;
}

const git = (cwd, args) => {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
};

/** Each diff's full base and head revisions and its changed files, or `blocked: missing code diff`. */
function readDiff({ repo, base, head, path }) {
  const missing = (why) => new Error(`blocked: missing code diff ${repo}: ${why}`);
  if (!existsSync(path)) throw missing(`not on disk: ${path}`);
  const revisions = [base, head].map((ref) => {
    const sha = git(path, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    if (!sha) throw missing(`revision ${ref} not found`);
    return sha;
  });
  const diff = git(path, ['diff', '--name-only', ...revisions]);
  if (diff === null) throw missing(`git diff ${revisions.join(' ')} failed`);
  const files = diff.split('\n').filter(Boolean);
  return { repo, base: revisions[0], head: revisions[1], files };
}

function globToRegex(pattern) {
  let out = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*' && pattern[i + 1] === '*') {
      out += pattern[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += pattern[i + 2] === '/' ? 2 : 1;
    } else if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`${out}$`);
}

function pathMatches(pattern, file) {
  const norm = pattern.trim().replace(/^\.\//, '').replace(/\/+$/, '');
  if (!norm) return false;
  if (/[*?]/.test(norm)) return globToRegex(norm).test(file);
  return file === norm || file.startsWith(`${norm}/`);
}

/** The file-like tokens of an entry point (`node src/cli.mjs summary` -> `src/cli.mjs`). */
const entryPointPaths = (entryPoint) =>
  entryPoint
    .split(/\s+/)
    .map((raw) => raw.replace(/^['"]|['"]$/g, ''))
    .filter((token) => token && !/^[-</]/.test(token) && !/^https?:/i.test(token) && (token.includes('/') || /\.[a-z0-9]{1,8}$/i.test(token)));

const FIELD = { 'Source paths': 'source path', 'Shared dependencies': 'shared dependency', 'Entry points': 'entry point' };

/** The reasons each qualified reference of one feature matches a changed file, in diff order. */
function touches(references, changed) {
  const reasons = [];
  for (const { repo, file } of changed) {
    for (const { field, reference } of references) {
      const { repo: owner, rest } = splitQualified(reference);
      if (owner !== repo) continue;
      const patterns = field === 'Entry points' ? entryPointPaths(rest) : [rest];
      const reason = `${FIELD[field]} ${repo}:${file} changed`;
      if (patterns.some((p) => pathMatches(p, file)) && !reasons.includes(reason)) reasons.push(reason);
    }
  }
  return reasons;
}

export function codeDiffs({ map, diffs }) {
  const readme = readFileSync(join(map, 'README.md'), 'utf8');
  const repositories = parseRepositories(readme);
  const parsed = parseCodeDiffs(diffs);
  const unknown = parsed.find((d) => !repositories.names.includes(d.repo));
  if (unknown) throw new Error(`blocked: unknown repository ${unknown.repo}`);
  const read = parsed.map(readDiff);
  const changed = read.flatMap((d) => d.files.map((file) => ({ repo: d.repo, file })));

  const touched = [];
  const seen = new Set();
  for (const entry of parsePackIndex(readme).entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const file = entry.target.split('#')[0];
    const reasons = touches(featureReferences(readFileSync(join(map, file), 'utf8')), changed);
    if (reasons.length > 0) touched.push({ id: entry.id, file, reasons });
  }
  return {
    diffs: read.map(({ repo, base, head }) => ({ repo, base, head })),
    changed: changed.map(({ repo, file }) => `${repo}:${file}`),
    touched,
  };
}

function main() {
  const { values: options } = parseArgs({ options: { map: { type: 'string' }, diffs: { type: 'string' } } });
  if (!options.map || !options.diffs) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  try {
    console.log(JSON.stringify(codeDiffs({ map: options.map, diffs: options.diffs }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
