#!/usr/bin/env node

// Deterministic index checker for a verification pack.
// Reports malformed index rows, duplicate feature IDs, dead links, missing feature files,
// and unindexed feature files, one finding per line, exiting nonzero on any finding.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const FEATURE_ID = /^[a-z0-9][a-z0-9-]*$/;
const MARKDOWN_LINK = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/;
const INLINE_LINK = /(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export const stripTicks = (value) => value.trim().replace(/^`([^`]+)`$/, '$1').trim();
export const toPosix = (p) => p.split(sep).join('/');

/** Iterates `{ line, index }` for every line outside fenced code blocks. */
export function linesOutsideFences(markdown) {
  const raw = markdown.replaceAll('\r\n', '\n').split('\n');
  const out = [];
  let inFence = false;
  for (let index = 0; index < raw.length; index += 1) {
    const line = raw[index];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) out.push({ line, index });
  }
  return out;
}

function splitTableRow(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  const inner = trimmed.slice(1, -1);
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));
}

function isSeparatorRow(cells) {
  return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell));
}

function headingSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}

function headingSlugs(markdown) {
  const slugs = new Set();
  for (const { line } of linesOutsideFences(markdown)) {
    const match = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (match) slugs.add(headingSlug(match[1]));
  }
  return slugs;
}

function hasAnchor(filePath, anchor) {
  if (!anchor) return true;
  if (!statSync(filePath).isFile()) return false;
  return headingSlugs(readFileSync(filePath, 'utf8')).has(anchor.toLowerCase());
}

/**
 * Parses the `## Feature Index` section of a pack README.
 * Returns `{ found, entries, findings, indexLineStart, indexLineEnd }`.
 */
export function parsePackIndex(readmeText) {
  const outside = linesOutsideFences(readmeText);
  let sectionStart = -1;
  let sectionEnd = Infinity;

  for (const { line, index } of outside) {
    if (sectionStart === -1) {
      if (/^##\s+Feature Index[ \t]*$/i.test(line)) sectionStart = index + 1;
    } else if (/^#{1,2}\s+/.test(line)) {
      sectionEnd = index;
      break;
    }
  }

  if (sectionStart === -1) {
    return {
      found: false,
      entries: [],
      findings: ['malformed index: missing "## Feature Index" section in README.md'],
      indexLineStart: -1,
      indexLineEnd: -1,
    };
  }

  const findings = [];
  const entries = [];
  let headerSeen = false;
  let separatorSeen = false;
  let inTable = false;

  for (const { line, index } of outside) {
    if (index < sectionStart || index >= sectionEnd) continue;
    const lineNo = index + 1;
    const trimmed = line.trim();
    if (!trimmed) {
      if (inTable) inTable = false;
      continue;
    }

    if (!headerSeen) {
      if (!trimmed.includes('|')) continue;
      const cells = splitTableRow(trimmed);
      if (!cells) {
        findings.push(`malformed row (line ${lineNo}): table header must start and end with "|"`);
        headerSeen = true;
        inTable = true;
        continue;
      }
      const lower = cells.map((c) => c.toLowerCase());
      if (lower.length !== 4 || lower[0] !== 'feature id' || lower[1] !== 'surface' || lower[2] !== 'summary' || lower[3] !== 'file') {
        findings.push(`malformed row (line ${lineNo}): expected header "| Feature ID | Surface | Summary | File |"`);
      }
      headerSeen = true;
      inTable = true;
      continue;
    }

    if (!separatorSeen) {
      const cells = splitTableRow(trimmed);
      separatorSeen = true;
      if (cells && isSeparatorRow(cells)) continue;
    }

    if (!inTable && !trimmed.includes('|')) continue;
    inTable = true;

    const cells = splitTableRow(trimmed);
    if (!cells || cells.length !== 4) {
      findings.push(`malformed row (line ${lineNo}): expected 4 columns "| Feature ID | Surface | Summary | File |"`);
      continue;
    }
    const id = stripTicks(cells[0]);
    const surface = stripTicks(cells[1]);
    const summary = cells[2].trim();
    const fileCell = cells[3].trim();

    if (!id || !FEATURE_ID.test(id)) {
      findings.push(`malformed row (line ${lineNo}): invalid feature ID "${cells[0]}"`);
      continue;
    }
    if (!surface) {
      findings.push(`malformed row (line ${lineNo}): missing surface for feature "${id}"`);
      continue;
    }
    if (!summary) {
      findings.push(`malformed row (line ${lineNo}): missing summary for feature "${id}"`);
      continue;
    }
    const linkMatch = MARKDOWN_LINK.exec(fileCell);
    if (!linkMatch) {
      findings.push(`malformed row (line ${lineNo}): File cell must be a Markdown link for feature "${id}"`);
      continue;
    }
    const target = linkMatch[2];
    if (/^(?:https?:|mailto:|tel:)/i.test(target) || target.startsWith('#')) {
      findings.push(`malformed row (line ${lineNo}): File link must be a relative path for feature "${id}"`);
      continue;
    }
    entries.push({ id, surface, summary, target, line: lineNo });
  }

  if (!headerSeen) {
    findings.push('malformed index: missing feature index table under "## Feature Index"');
  }

  return { found: true, entries, findings, indexLineStart: sectionStart, indexLineEnd: sectionEnd };
}

const REPOSITORY_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const QUALIFIED = /^([A-Za-z0-9][A-Za-z0-9._-]*):(?!\/\/)(?!\d)(\S.*)$/;

/** Splits a repository-qualified reference `<repo>:<rest>`; `repo` is null for an unqualified one. */
export function splitQualified(reference) {
  const match = QUALIFIED.exec(reference.trim());
  return match ? { repo: match[1], rest: match[2] } : { repo: null, rest: reference.trim() };
}

/**
 * Parses the optional `## Repositories` table of a product map, which spans several code repos.
 * Returns `{ found, names, findings }`; a pack without the section is a single-repo pack.
 */
export function parseRepositories(readmeText) {
  const names = [];
  const findings = [];
  let inside = false;
  let found = false;
  for (const { line, index } of linesOutsideFences(readmeText)) {
    if (/^#{1,2}\s+/.test(line)) {
      inside = /^##\s+Repositories[ \t]*$/i.test(line);
      found ||= inside;
      continue;
    }
    if (!inside) continue;
    const cells = splitTableRow(line);
    if (!cells || isSeparatorRow(cells) || cells[0].toLowerCase() === 'repository') continue;
    const name = stripTicks(cells[0]);
    if (cells.length !== 2 || !REPOSITORY_NAME.test(name)) {
      findings.push(`malformed repository row (line ${index + 1}): invalid repository name "${cells[0]}"`);
    } else if (names.includes(name)) {
      findings.push(`duplicate repository: "${name}" (line ${index + 1})`);
    } else {
      names.push(name);
    }
  }
  return { found, names, findings };
}

const PARTICIPANT = /^([A-Za-z0-9][A-Za-z0-9._-]*)@(\S+):\s+(.+?)\s*$/;

/**
 * Parses `participants` (inline text, or the file it names): one `<name>@<revision>: <path>` line per
 * code repo a product map spans, list markers and one wrapping code fence allowed. Throws
 * `blocked: participants is malformed`.
 */
export function parseParticipants(raw) {
  const value = String(raw);
  let text = existsSync(value) && statSync(value).isFile() ? readFileSync(value, 'utf8') : value;
  text = text.replaceAll('\r\n', '\n');
  const fenced = /^\s*```[^\n]*\n([\s\S]*?)\n```\s*$/.exec(text);
  if (fenced) text = fenced[1];
  const lines = [];
  for (const line of text.split('\n')) {
    const item = line.trim().replace(/^[-*]\s+/, '');
    if (!item) continue;
    const match = PARTICIPANT.exec(item);
    if (!match || lines.some((p) => p.name === match[1])) throw new Error('blocked: participants is malformed');
    lines.push({ name: match[1], ref: match[2], path: match[3] });
  }
  if (lines.length === 0) throw new Error('blocked: participants is malformed');
  return lines;
}

const gitOut = (cwd, args) => {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
};

/**
 * Resolves one participant to its repository and full revision: `{ name, ref, revision, repo }`, or
 * `{ name, reason }` when it is not on disk, is no git repository or its revision does not resolve.
 */
export function resolveParticipant({ name, ref, path }) {
  const repo = resolve(path);
  if (!existsSync(repo)) return { name, reason: `not on disk: ${repo}` };
  if (gitOut(repo, ['rev-parse', '--git-common-dir']) === null) return { name, reason: `not a git repository: ${repo}` };
  const revision = gitOut(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!revision) return { name, reason: `revision ${ref} not found` };
  return { name, ref, revision, repo: realpathSync(repo) };
}

const REFERENCE_FIELDS = /^[-*]\s+(?:\*\*)?(Entry points|Source paths|Shared dependencies)(?:\*\*)?:\s*(.*)$/i;

/** The `Entry points`, `Source paths` and `Shared dependencies` items of a feature file, with their field. */
export function featureReferences(featureMarkdown) {
  const items = [];
  const split = (raw) => {
    const ticks = [...raw.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
    if (ticks.length > 0) return ticks;
    return raw.split(',').map((part) => part.replace(/\([^)]*\)/g, '').trim()).filter((part) => part && !/^none$/i.test(part));
  };
  let field = null;
  for (const { line } of linesOutsideFences(featureMarkdown)) {
    if (/^##\s+/.test(line)) break;
    const bullet = REFERENCE_FIELDS.exec(line);
    if (bullet) {
      field = `${bullet[1][0].toUpperCase()}${bullet[1].slice(1).toLowerCase()}`;
      items.push(...split(bullet[2]).map((reference) => ({ field, reference })));
    } else if (/^[-*]\s+/.test(line)) {
      field = null;
    } else if (field && /^\s+[-*]\s+/.test(line)) {
      items.push(...split(line.replace(/^\s+[-*]\s+/, '')).map((reference) => ({ field, reference })));
    }
  }
  return items;
}

/** In a product map, every qualifier names a listed repository and every path names one. */
function checkQualifiedReferences(feature, repositories) {
  const findings = [];
  const relSource = feature.file;
  for (const { field, reference } of featureReferences(readFileSync(feature.absFile, 'utf8'))) {
    const { repo } = splitQualified(reference);
    if (repo && !repositories.includes(repo)) {
      findings.push(`unknown repository (${relSource}): "${repo}" in ${field} "${reference}"`);
    } else if (!repo && field !== 'Entry points') {
      findings.push(`unqualified reference (${relSource}): ${field} "${reference}" names no repository`);
    }
  }
  return findings;
}

function collectMarkdownFiles(dir, baseDir) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir).sort()) {
    if (entry.startsWith('.')) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectMarkdownFiles(full, baseDir));
    } else if (entry.endsWith('.md')) {
      results.push(toPosix(relative(baseDir, full)));
    }
  }
  return results;
}

function checkRelativeLinks(filePath, packRoot, skipRange) {
  const findings = [];
  const relSource = toPosix(relative(packRoot, filePath));
  let rawText;
  try {
    rawText = readFileSync(filePath, 'utf8');
  } catch (err) {
    return [`unreadable file (${relSource}): ${err.code ?? err.message}`];
  }
  const selfSlugs = headingSlugs(rawText);
  const sourceDir = dirname(filePath);

  for (const { line, index } of linesOutsideFences(rawText)) {
    if (skipRange && index >= skipRange.start && index < skipRange.end) continue;

    // Strip inline code spans so example links in backticks are not checked.
    const clean = line.replace(/`[^`]*`/g, '');
    for (const match of clean.matchAll(INLINE_LINK)) {
      const rawTarget = match[1];
      if (!rawTarget || /^(?:https?:|mailto:|tel:)/i.test(rawTarget)) continue;
      if (/^<.*>$/.test(rawTarget)) continue;

      if (rawTarget.startsWith('#')) {
        const anchor = rawTarget.slice(1);
        if (anchor && !selfSlugs.has(anchor.toLowerCase())) {
          findings.push(`dead link (${relSource}:${index + 1}): anchor "#${anchor}" not found in "${relSource}"`);
        }
        continue;
      }

      const [pathPart, anchor] = rawTarget.split('#');
      if (!pathPart) continue;
      const resolved = resolve(sourceDir, pathPart);
      if (!existsSync(resolved)) {
        findings.push(`dead link (${relSource}:${index + 1}): "${rawTarget}" does not exist`);
        continue;
      }
      if (anchor && !hasAnchor(resolved, anchor)) {
        findings.push(`dead link (${relSource}:${index + 1}): anchor "#${anchor}" not found in "${pathPart}"`);
      }
    }
  }
  return findings;
}

/**
 * Validates a verification pack directory.
 * Returns `{ findings: string[], features: Array<{ id, surface, summary, file, absFile }> }`.
 */
export function checkPackIndex(packDir) {
  const packRoot = resolve(packDir);
  if (!existsSync(packRoot) || !statSync(packRoot).isDirectory()) {
    return { findings: [`missing pack directory: ${packDir}`], features: [] };
  }
  const readmePath = join(packRoot, 'README.md');
  if (!existsSync(readmePath) || !statSync(readmePath).isFile()) {
    return { findings: [`missing pack README: ${readmePath}`], features: [] };
  }

  let readmeText;
  try {
    readmeText = readFileSync(readmePath, 'utf8');
  } catch (err) {
    return { findings: [`unreadable pack README: ${readmePath} (${err.code ?? err.message})`], features: [] };
  }

  const parsed = parsePackIndex(readmeText);
  const repositories = parseRepositories(readmeText);
  const findings = [...parsed.findings, ...repositories.findings];
  const seenIds = new Set();
  const indexedRelPaths = new Set();
  const features = [];

  for (const entry of parsed.entries) {
    if (seenIds.has(entry.id)) {
      findings.push(`duplicate feature ID: "${entry.id}" (line ${entry.line})`);
    } else {
      seenIds.add(entry.id);
    }

    const [pathPart, anchor] = entry.target.split('#');
    const resolved = resolve(packRoot, pathPart);
    const relFromPack = toPosix(relative(packRoot, resolved));

    if (relFromPack.startsWith('..') || posix.isAbsolute(relFromPack)) {
      findings.push(`dead link (README.md:${entry.line}): "${entry.target}" escapes pack directory`);
      continue;
    }

    if (!existsSync(resolved)) {
      findings.push(`missing feature file (README.md:${entry.line}): "${pathPart}" for feature "${entry.id}"`);
      continue;
    }

    if (!statSync(resolved).isFile()) {
      findings.push(`dead link (README.md:${entry.line}): "${pathPart}" is not a file`);
      continue;
    }

    indexedRelPaths.add(relFromPack);

    if (anchor && !hasAnchor(resolved, anchor)) {
      findings.push(`dead link (README.md:${entry.line}): anchor "#${anchor}" not found in "${pathPart}"`);
    }

    features.push({
      id: entry.id,
      surface: entry.surface,
      summary: entry.summary,
      file: relFromPack,
      absFile: resolved,
    });
  }

  const skipRange = parsed.found ? { start: parsed.indexLineStart, end: parsed.indexLineEnd } : null;
  findings.push(...checkRelativeLinks(readmePath, packRoot, skipRange));

  const checkedFeatureFiles = new Set();
  for (const feature of features) {
    if (checkedFeatureFiles.has(feature.absFile)) continue;
    checkedFeatureFiles.add(feature.absFile);
    findings.push(...checkRelativeLinks(feature.absFile, packRoot, null));
    if (repositories.found) findings.push(...checkQualifiedReferences(feature, repositories.names));
  }

  const featuresDir = join(packRoot, 'features');
  for (const relPath of collectMarkdownFiles(featuresDir, packRoot)) {
    if (!indexedRelPaths.has(relPath)) {
      findings.push(`unindexed feature file: ${relPath}`);
    }
  }

  return { findings, features };
}

function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0] || args[0].startsWith('-')) {
    console.error('usage: check-pack-index.mjs <pack-dir>');
    process.exitCode = 1;
    return;
  }
  const { findings } = checkPackIndex(args[0]);
  if (findings.length > 0) {
    console.log(findings.join('\n'));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
