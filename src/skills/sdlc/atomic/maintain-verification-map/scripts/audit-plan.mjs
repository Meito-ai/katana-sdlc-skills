#!/usr/bin/env node

// Deterministic gates for `maintain-verification-map`: opening a child repo's audit worktree, the
// preflight plan (pack, scope, churn), live coverage at a pinned commit, the pack-only scope of a
// repair candidate, and landing it on the current branch or, for a child repo, on a new branch.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, relative, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { checkPackIndex, linesOutsideFences, parsePackIndex, stripTicks, toPosix } from './check-pack-index.mjs';

const USAGE = `usage:
  audit-plan.mjs open --repo <dir> [--ref <ref>] [--branch <new branch>]
  audit-plan.mjs plan [--verification-map <dir>] [--surfaces <list|all>] [--base <ref>] [--output <path>]
  audit-plan.mjs coverage --report <path> --commit <sha> --pack <dir> [--surfaces <list|all>]
  audit-plan.mjs scope --head <sha> --candidate <sha> --pack <dir>
  audit-plan.mjs land --head <sha> --candidate <sha> --pack <dir> --proof <path> [--surfaces <list|all>] [--output <path>] [--ref <ref> --branch <new branch>]`;

const OPTIONS = ['verification-map', 'surfaces', 'base', 'output', 'report', 'commit', 'pack', 'head', 'candidate', 'proof', 'repo', 'ref', 'branch'];

class Blocked extends Error {
  constructor(reason, details = []) {
    super([`blocked: ${reason}`, ...details].join('\n'));
  }
}

// ── git ─────────────────────────────────────────────────────────────────────

const gitText = (repo, args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

function gitOk(repo, args) {
  const res = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
}

const repoRootOf = (cwd) => realpathSync(gitText(cwd, ['rev-parse', '--show-toplevel']));
const lines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

/** Resolves symlinks even when the leaf does not exist yet. */
function canonical(path) {
  const abs = resolve(path);
  let probe = abs;
  while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe);
  return join(realpathSync(probe), relative(probe, abs));
}

const isInside = (parent, child) => {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !posix.isAbsolute(toPosix(rel)));
};

function dirtyFiles(repo, allowed = []) {
  const ports = allowed.filter(Boolean).map(canonical);
  return gitText(repo, ['status', '--porcelain', '-uall'])
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => line.slice(3).split(' -> ').at(-1).replace(/^"|"$/g, ''))
    .filter((file) => !ports.some((port) => isInside(port, canonical(join(repo, file)))));
}

// ── pack ────────────────────────────────────────────────────────────────────

function katanaImplementation(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const start = text.indexOf('<!-- katana-skills:start -->');
  const end = text.indexOf('<!-- katana-skills:end -->');
  if (start === -1 || end < start) return null;
  const section = [];
  let inside = false;
  for (const line of text.slice(start, end).split('\n')) {
    if (/^###\s+Implementation[ \t]*$/.test(line)) inside = true;
    else if (inside && /^#{1,3}\s+/.test(line)) break;
    else if (inside) section.push(line);
  }
  return inside ? section.join('\n') : null;
}

/** The `Verification:` value in the katana block of AGENTS.md, then CLAUDE.md, read through `read(file)`. */
function verificationLine(read) {
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = read(file);
    const impl = text === null ? null : katanaImplementation(text);
    const match = impl && /^Verification:[ \t]*(.+)$/m.exec(impl);
    if (match) return stripTicks(match[1].trim().replace(/\.$/, ''));
  }
  return null;
}

/** Explicit `verification-map` first, then `Verification:` in the katana block of AGENTS.md, then CLAUDE.md. */
function configuredPack(repo, explicit) {
  const onDisk = (file) => (existsSync(join(repo, file)) ? readFileSync(join(repo, file), 'utf8') : null);
  const value = String((explicit === undefined ? verificationLine(onDisk) : explicit) ?? '').trim();
  if (!value || /^none$/i.test(value)) return null;
  const dir = resolve(repo, value);
  if (!existsSync(join(dir, 'README.md')) || !statSync(join(dir, 'README.md')).isFile()) return null;
  return canonical(dir);
}

const CASE_HEADING = /^###\s+([a-z0-9][a-z0-9-]*)\s*$/;

function caseIds(featureMarkdown) {
  const ids = [];
  let inCases = false;
  for (const { line } of linesOutsideFences(featureMarkdown)) {
    if (/^##\s+/.test(line)) inCases = /^##\s+Cases\s*$/i.test(line);
    else if (inCases && CASE_HEADING.test(line)) ids.push(CASE_HEADING.exec(line)[1]);
  }
  return ids;
}

function metadataItems(raw) {
  const ticks = [...raw.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
  if (ticks.length > 0) return ticks;
  return raw
    .split(',')
    .map((part) => part.replace(/\([^)]*\)/g, '').trim())
    .filter((part) => part && !/^none$/i.test(part));
}

const NO_METADATA = () => ({ entryPoints: [], sourcePaths: [], sharedDependencies: [] });

const METADATA = { 'entry points': 'entryPoints', 'source paths': 'sourcePaths', 'shared dependencies': 'sharedDependencies' };

function featureMetadata(featureMarkdown) {
  const fields = NO_METADATA();
  let active = null;
  for (const { line } of linesOutsideFences(featureMarkdown)) {
    if (/^##\s+/.test(line)) break;
    const bullet = /^[-*]\s+(?:\*\*)?(Entry points|Source paths|Shared dependencies)(?:\*\*)?:\s*(.*)$/i.exec(line);
    if (bullet) {
      active = METADATA[bullet[1].toLowerCase()];
      fields[active].push(...metadataItems(bullet[2]));
    } else if (/^[-*]\s+/.test(line)) {
      active = null;
    } else if (active && /^\s+[-*]\s+/.test(line)) {
      fields[active].push(...metadataItems(line.replace(/^\s+[-*]\s+/, '')));
    }
  }
  return Object.fromEntries(Object.entries(fields).map(([key, items]) => [key, [...new Set(items)]]));
}

function documentedSurfaces(readmeText) {
  return linesOutsideFences(readmeText)
    .map(({ line }) => /^###\s+Surface:\s*(.+?)\s*$/i.exec(line)?.[1])
    .filter(Boolean)
    .map(stripTicks);
}

/**
 * Reads the pack through `read(relPathInsidePack)` (returns text or null): the index entries,
 * documented surfaces and, for each indexed feature, its file, cases and metadata.
 */
function loadPack(read) {
  const readme = read('README.md');
  if (readme === null) return null;
  const index = parsePackIndex(readme);
  const seen = new Set();
  const features = [];
  for (const entry of index.entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const file = posix.normalize(entry.target.split('#')[0]);
    const text = file.startsWith('..') ? null : read(file);
    features.push({
      id: entry.id,
      surface: entry.surface,
      summary: entry.summary,
      file,
      cases: text === null ? [] : caseIds(text),
      ...(text === null ? NO_METADATA() : featureMetadata(text)),
    });
  }
  const documented = [...new Set([...documentedSurfaces(readme), ...features.map((f) => f.surface)])];
  return { features, documented };
}

const packOnDisk = (dir) => loadPack((rel) => {
  const path = join(dir, rel);
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path, 'utf8') : null;
});

const packAtCommit = (repo, sha, packRel) => loadPack((rel) => gitOk(repo, ['show', `${sha}:${posix.join(packRel, rel)}`]));

/** The surfaces in scope: all documented ones, or a validated comma-separated subset. */
function selectScope(pack, surfaces) {
  const raw = String(surfaces ?? '').trim();
  if (!raw || raw === 'all') return { surfaces: pack.documented, filtered: false, documented: pack.documented };
  const picked = [...new Set(raw.split(',').map((s) => stripTicks(s)).filter(Boolean))];
  const unknown = picked.find((s) => !pack.documented.includes(s));
  if (unknown) throw new Blocked(`unknown surface ${unknown}`);
  const filtered = pack.documented.some((s) => !picked.includes(s));
  return { surfaces: filtered ? picked : pack.documented, filtered, documented: pack.documented };
}

const inScope = (pack, scope) => pack.features.filter((f) => scope.surfaces.includes(f.surface));
/** The `Feature: <id>/<case>` evidence rows a report must hold for the pack's in-scope cases. */
const expectedRows = (pack, surfaces) =>
  inScope(pack, selectScope(pack, surfaces)).flatMap((f) => f.cases.map((c) => `Feature: ${f.id}/${c}`));

// ── churn ───────────────────────────────────────────────────────────────────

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

/** Repo-path tokens inside an entry point such as `node src/cli.mjs summary`; routes like `/v1/x` are not paths. */
function entryPointPaths(entryPoint) {
  return entryPoint
    .split(/\s+/)
    .map((raw) => raw.replace(/^['"]|['"]$/g, '').trim())
    .filter((t) => t && !/^[-</]/.test(t) && !/^https?:\/\//i.test(t))
    .filter((t) => t.includes('/') || /\.[a-z0-9]{1,8}$/i.test(t));
}

function featurePatterns(feature) {
  return [...feature.sourcePaths, ...feature.sharedDependencies, ...feature.entryPoints.flatMap(entryPointPaths)];
}

function churn(repo, baseSha, head, packRel, features) {
  const changed = baseSha === head
    ? []
    : lines(gitText(repo, ['diff', '--name-only', '--no-renames', baseSha, head]))
        .map(toPosix)
        .filter((file) => !pathMatches(packRel, file))
        .sort();
  const mapped = [];
  const unmapped = [];
  for (const file of changed) {
    const owners = features.filter((f) => featurePatterns(f).some((p) => pathMatches(p, file))).map((f) => f.id);
    if (owners.length > 0) mapped.push({ file, features: owners });
    else unmapped.push(file);
  }
  return { changed, mapped, unmapped };
}

function resolveBase(repo, explicit, packRel, head) {
  if (explicit !== undefined && explicit.trim()) {
    const ref = explicit.trim();
    const sha = gitOk(repo, ['merge-base', ref, head]);
    if (!sha) throw new Blocked(`invalid base ${ref}`);
    return { ref, sha, source: 'input' };
  }
  const sha = gitOk(repo, ['log', '-1', '--format=%H', head, '--', packRel]) || head;
  return { ref: sha, sha, source: 'pack-last-change' };
}

// ── evidence ────────────────────────────────────────────────────────────────

function readReport(path) {
  if (!path || !existsSync(path) || !statSync(path).isFile()) throw new Error(`unreadable report ${path}`);
  const text = readFileSync(path, 'utf8');
  const commit = /^Commit:\s*([0-9a-f]{40,64})\s*$/im.exec(text)?.[1] ?? null;
  const results = new Map();
  for (const line of text.split('\n')) {
    const cells = line.trim().startsWith('|') ? line.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim()) : null;
    if (!cells || cells.length < 2 || !/^Feature:/i.test(cells[0])) continue;
    results.set(cells[0].replace(/^Feature:\s*/i, 'Feature: '), cells[1].toLowerCase());
  }
  return { commit, results };
}

/** Every expected row is `evidence` in a report stamped with `commit`; throws on an unreadable or stale report. */
function coverage(reportPath, commit, expected) {
  const report = readReport(reportPath);
  if (report.commit !== commit) throw new Error(`report stamps ${report.commit ?? 'no commit'}, not ${commit}`);
  const missing = expected.filter((row) => !report.results.has(row));
  const failed = expected.filter((row) => report.results.get(row) === 'fail');
  const gaps = expected.filter((row) => report.results.has(row) && !['evidence', 'fail'].includes(report.results.get(row)));
  return { complete: expected.length > 0 && missing.length + failed.length + gaps.length === 0, commit, missing, failed, gaps };
}

// ── subcommands ─────────────────────────────────────────────────────────────

const isFactoryRepo = (repo) => {
  const path = join(repo, 'AGENTS.md');
  return existsSync(path) && readFileSync(path, 'utf8').includes('<!-- factory-repo:start -->');
};

const POINTER = /^\s*(?:[-*]\s+)?`?([^\s(`]+)`?\s*\(([^)]*)\):\s*`?\.\.\/([^\s`]+?)`?\.(?:\s+Clone from\s+(\S+?)\s+if missing\.)?/;

/** Pointer lines under `## Other Repos`, in the factory AGENTS.md and in the area files its block links. */
function recordedChildren(factory) {
  const sectionLines = (text) => {
    const out = [];
    let inside = false;
    for (const { line } of linesOutsideFences(text)) {
      if (/^##\s+/.test(line)) inside = /^##\s+Other Repos\s*$/i.test(line);
      else if (inside) out.push(line);
    }
    return out;
  };
  const agents = readFileSync(join(factory, 'AGENTS.md'), 'utf8');
  const start = agents.indexOf('<!-- factory-repo:start -->');
  const end = agents.indexOf('<!-- factory-repo:end -->', start);
  const block = agents.slice(start, end === -1 ? undefined : end);
  const lines = sectionLines(block);
  for (const line of lines.slice()) {
    for (const [, target] of line.matchAll(/\[[^\]]*\]\(([^)\s#]+\.md)\)/g)) {
      const area = join(factory, target);
      if (existsSync(area)) lines.push(...sectionLines(readFileSync(area, 'utf8')));
    }
  }
  return lines
    .map((line) => POINTER.exec(line))
    .filter(Boolean)
    .map(([, name, what, dir, remote]) => ({ name, what, dir, remote: remote ?? null }));
}

/** One `- <name> (<what>): repo=<path> · <pack state>` line per recorded child, for the blocked report. */
function childLines(repo) {
  const team = dirname(dirname(canonical(gitText(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']))));
  return recordedChildren(repo).map(({ name, what, dir, remote }) => {
    const path = join(team, dir);
    const head = `- ${name} (${what}): repo=${path} · `;
    if (!existsSync(path) || gitOk(path, ['rev-parse', '--git-common-dir']) === null) {
      return `${head}not on disk${remote ? `, clone from ${remote}` : ''}`;
    }
    const ref = gitOk(path, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']) ?? 'HEAD';
    const pack = verificationLine((file) => gitOk(path, ['show', `${ref}:${file}`]));
    return pack && !/^none$/i.test(pack) ? `${head}pack ${pack} at ${ref}` : `${head}no pack at ${ref}`;
  });
}

const branchExists = (repo, name) => gitOk(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]) !== null;

/**
 * Opens a detached worktree under $TMPDIR at `ref` of a child repo (default: its remote default
 * branch, after a fetch), and settles the new branch a repair lands on. No checkout of it is touched.
 */
function runOpen(options, cwd) {
  requireOptions(options, ['repo']);
  const repo = resolve(cwd, options.repo);
  if (!existsSync(repo) || gitOk(repo, ['rev-parse', '--git-common-dir']) === null) throw new Blocked('missing repo');

  let ref = options.ref?.trim();
  let fetched = false;
  if (!ref) {
    if (gitOk(repo, ['remote', 'get-url', 'origin']) !== null) {
      fetched = spawnSync('git', ['fetch', '--quiet', 'origin'], { cwd: repo }).status === 0;
    }
    ref = gitOk(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
    if (!ref) throw new Blocked('missing ref');
  }
  const head = gitOk(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!head) throw new Blocked(`invalid ref ${ref}`);

  const branch = options.branch?.trim() || `verification-map-audit-${head.slice(0, 7)}`;
  if (gitOk(repo, ['check-ref-format', '--branch', branch]) === null) throw new Blocked(`invalid branch name ${branch}`);
  if (branchExists(repo, branch)) throw new Blocked(`branch ${branch} already exists`);

  const worktree = realpathSync(mkdtempSync(join(tmpdir(), 'maintain-verification-map-')));
  gitText(repo, ['worktree', 'add', '--quiet', '--detach', worktree, head]);
  return { repo: canonical(repo), ref, head, branch, worktree, fetched };
}

function runPlan(options, cwd) {
  const repo = repoRootOf(cwd);
  if (isFactoryRepo(repo)) {
    throw new Blocked('missing repo', ['a factory repo holds no pack: pass one child repo below as repo', ...childLines(repo)]);
  }
  const dirty = dirtyFiles(repo, [options.output]);
  if (dirty.length > 0) throw new Blocked('uncommitted changes', dirty);
  const packDir = configuredPack(repo, options['verification-map']);
  if (!packDir) throw new Blocked('missing verification-map');
  if (options.output && isInside(packDir, canonical(options.output))) throw new Blocked('output overwrites verification-map');

  const head = gitText(repo, ['rev-parse', 'HEAD']);
  const packRel = toPosix(relative(repo, packDir)) || '.';
  const pack = packOnDisk(packDir);
  const scope = selectScope(pack, options.surfaces);
  const features = inScope(pack, scope);
  if (features.length === 0) throw new Blocked('no features in scope');
  const base = resolveBase(repo, options.base, packRel, head);

  return {
    head,
    pack: { dir: packDir, rel: packRel },
    scope,
    index: { findings: checkPackIndex(packDir).findings },
    features,
    base,
    churn: churn(repo, base.sha, head, packRel, pack.features),
  };
}

function requireOptions(options, names) {
  const missing = names.find((name) => !options[name] || !options[name].trim());
  if (missing) throw new Error(`missing --${missing}\n${USAGE}`);
}

function runCoverage(options, cwd) {
  requireOptions(options, ['report', 'commit', 'pack']);
  const repo = repoRootOf(cwd);
  const pack = packAtCommit(repo, options.commit, toPosix(options.pack));
  if (!pack) throw new Blocked('missing verification-map');
  return coverage(options.report, options.commit, expectedRows(pack, options.surfaces));
}

function checkScope(repo, { head, candidate, pack }) {
  const parent = gitOk(repo, ['rev-parse', '--verify', '--quiet', `${candidate}^`]);
  const fullHead = gitOk(repo, ['rev-parse', '--verify', '--quiet', `${head}^{commit}`]);
  if (!parent || !fullHead || parent !== fullHead) {
    throw new Blocked('repair not proved', [`candidate ${candidate} is not one commit on ${head}`]);
  }
  const files = lines(gitText(repo, ['diff', '--name-only', '--no-renames', head, candidate])).map(toPosix);
  if (files.length === 0) throw new Blocked('repair not proved', [`candidate ${candidate} changes nothing`]);
  const outside = files.filter((file) => !pathMatches(toPosix(pack), file));
  if (outside.length > 0) throw new Blocked('repair escapes verification-map', outside);
  return files;
}

function runScope(options, cwd) {
  requireOptions(options, ['head', 'candidate', 'pack']);
  const files = checkScope(repoRootOf(cwd), options);
  return `ok: ${files.length} file${files.length === 1 ? '' : 's'} inside ${toPosix(options.pack)}`;
}

function runLand(options, cwd) {
  requireOptions(options, ['head', 'candidate', 'pack', 'proof']);
  if (Boolean(options.ref) !== Boolean(options.branch)) throw new Error(`--ref and --branch go together\n${USAGE}`);
  const repo = repoRootOf(cwd);
  checkScope(repo, options);
  const candidate = gitText(repo, ['rev-parse', `${options.candidate}^{commit}`]);

  const pack = packAtCommit(repo, candidate, toPosix(options.pack));
  if (!pack) throw new Blocked('repair not proved', ['candidate has no readable pack']);
  let proof;
  try {
    proof = coverage(options.proof, candidate, expectedRows(pack, options.surfaces));
  } catch (error) {
    if (error instanceof Blocked) throw error;
    throw new Blocked('repair not proved', [error.message]);
  }
  if (!proof.complete) throw new Blocked('repair not proved', [...proof.missing, ...proof.failed, ...proof.gaps]);

  if (options.branch) return landOnBranch(repo, options, candidate);
  if (gitText(repo, ['rev-parse', 'HEAD']) !== gitText(repo, ['rev-parse', `${options.head}^{commit}`])) {
    throw new Blocked('checkout changed', ['HEAD moved since the audit pinned it']);
  }
  const dirty = dirtyFiles(repo, [options.output]);
  if (dirty.length > 0) throw new Blocked('checkout changed', dirty);

  const merged = spawnSync('git', ['merge', '--ff-only', '--quiet', candidate], { cwd: repo, encoding: 'utf8' });
  if (merged.status !== 0 || gitText(repo, ['rev-parse', 'HEAD']) !== candidate) {
    throw new Blocked('checkout changed', [merged.stderr.trim()]);
  }
  return `landed: ${candidate}`;
}

/** Creates the new child branch at the candidate once `ref` still points at the audited commit. */
function landOnBranch(repo, { head, ref, branch }, candidate) {
  const pinned = gitText(repo, ['rev-parse', `${head}^{commit}`]);
  const now = gitOk(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (now !== pinned) throw new Blocked('checkout changed', [`ref ${ref} moved from ${pinned} to ${now ?? 'nothing'}`]);
  if (branchExists(repo, branch)) throw new Blocked(`branch ${branch} already exists`);
  gitText(repo, ['branch', branch, candidate]);
  return `landed: ${candidate} on ${branch}`;
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  try {
    switch (positionals[0]) {
      case 'open':
        console.log(JSON.stringify(runOpen(options, process.cwd()), null, 2));
        break;
      case 'plan':
        console.log(JSON.stringify(runPlan(options, process.cwd()), null, 2));
        break;
      case 'coverage': {
        const result = runCoverage(options, process.cwd());
        console.log(JSON.stringify(result));
        if (!result.complete) process.exitCode = 1;
        break;
      }
      case 'scope':
        console.log(runScope(options, process.cwd()));
        break;
      case 'land':
        console.log(runLand(options, process.cwd()));
        break;
      default:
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
