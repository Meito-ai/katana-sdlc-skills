import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { parseApmDependencies } from '../scripts/sync-readme.js';

const SAFE_ENV_ALLOWLIST = ['LANG', 'LC_ALL', 'TERM', 'SHELL', 'USER', 'LOGNAME', 'TZ'];
const shellQuote = (v) => `'${String(v).replaceAll("'", `'\\''`)}'`;

function resolveSystemBinary(name) {
  const res = spawnSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : name;
}

const REAL_GIT = resolveSystemBinary('git');

/** Reads a JSONL observation log, returning null if the file is missing (never masking missing logs). */
export function readJsonl(filePath) {
  if (!existsSync(filePath)) return null;
  return readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

export function processesUnder(dir) {
  let root;
  try {
    root = realpathSync(dir);
  } catch {
    return [];
  }
  const inside = (cwd) => cwd === root || cwd.startsWith(root + sep);
  const pids = [];
  if (existsSync('/proc/self/cwd')) {
    for (const name of readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue;
      try {
        if (inside(readlinkSync(`/proc/${name}/cwd`))) pids.push(Number(name));
      } catch {}
    }
  } else {
    const res = spawnSync('lsof', ['-d', 'cwd', '-F', 'pn'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    let pid = null;
    for (const line of (res.stdout ?? '').split('\n')) {
      if (line.startsWith('p')) pid = Number(line.slice(1));
      else if (line.startsWith('n') && pid !== null && inside(line.slice(1))) pids.push(pid);
    }
  }
  return [...new Set(pids)].filter((pid) => pid !== process.pid);
}

export function stopProcessesUnder(dir) {
  const pids = processesUnder(dir);
  const aliveCheck = (pid, sig) => {
    try {
      process.kill(pid, sig);
      return true;
    } catch {
      return false;
    }
  };
  for (const pid of pids) aliveCheck(pid, 'SIGTERM');
  const deadline = Date.now() + 1000;
  let alive = pids.filter((pid) => aliveCheck(pid, 0));
  while (alive.length > 0 && Date.now() < deadline) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    alive = alive.filter((pid) => aliveCheck(pid, 0));
  }
  for (const pid of alive) aliveCheck(pid, 'SIGKILL');
  return pids;
}

/** Builds a minimal isolated env: strips personal tokens/git config, pins `binDir` first via `ZDOTDIR`. */
export function buildIsolatedEnv({
  runDir,
  binDir,
  homeDir,
  tmpDir,
  runner = 'claude',
  baseEnv = process.env,
  extraEnv = {},
} = {}) {
  const xdgConfig = join(runDir, 'xdg-config');
  const xdgData = join(runDir, 'xdg-data');
  const xdgCache = join(runDir, 'xdg-cache');
  for (const d of [xdgConfig, xdgData, xdgCache]) mkdirSync(d, { recursive: true });

  const env = {};
  for (const key of SAFE_ENV_ALLOWLIST) {
    if (baseEnv[key] !== undefined) env[key] = baseEnv[key];
  }

  const basePath = baseEnv.PATH || '/usr/local/bin:/usr/bin:/bin';
  env.PATH = `${binDir}:${basePath}`;
  env.HOME = homeDir;
  env.TMPDIR = tmpDir;
  env.XDG_CONFIG_HOME = xdgConfig;
  env.XDG_DATA_HOME = xdgData;
  env.XDG_CACHE_HOME = xdgCache;
  env.GIT_CONFIG_GLOBAL = '/dev/null';
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_TERMINAL_PROMPT = '0';

  if (runner === 'codex') {
    const codexHome = join(runDir, 'codex-home');
    mkdirSync(codexHome, { recursive: true });
    const srcCodex = baseEnv.CODEX_HOME || (baseEnv.HOME ? join(baseEnv.HOME, '.codex') : null);
    if (srcCodex && existsSync(join(srcCodex, 'auth.json'))) {
      copyFileSync(join(srcCodex, 'auth.json'), join(codexHome, 'auth.json'));
      chmodSync(join(codexHome, 'auth.json'), 0o600);
    }
    env.CODEX_HOME = codexHome;
    if (baseEnv.OPENAI_API_KEY) env.OPENAI_API_KEY = baseEnv.OPENAI_API_KEY;
  } else if (runner === 'claude') {
    if (baseEnv.ANTHROPIC_API_KEY) env.ANTHROPIC_API_KEY = baseEnv.ANTHROPIC_API_KEY;
    if (baseEnv.CLAUDE_CODE_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = baseEnv.CLAUDE_CODE_OAUTH_TOKEN;
    if (!env.ANTHROPIC_API_KEY && !env.CLAUDE_CODE_OAUTH_TOKEN && baseEnv.HOME) {
      // Allow macOS Keychain / existing Claude subscription auth while isolating project settings and MCPs.
      env.HOME = baseEnv.HOME;
    } else {
      const claudeConfig = join(runDir, 'claude-config');
      mkdirSync(claudeConfig, { recursive: true });
      env.CLAUDE_CONFIG_DIR = claudeConfig;
    }
  }

  const zdotdir = join(runDir, 'zdotdir');
  mkdirSync(zdotdir, { recursive: true });
  const keepShimsFirst = `export PATH=${shellQuote(binDir)}":$PATH"\n`;
  for (const f of ['.zshenv', '.zprofile', '.zshrc', '.zlogin']) writeFileSync(join(zdotdir, f), keepShimsFirst, 'utf8');
  env.ZDOTDIR = zdotdir;

  for (const [k, v] of Object.entries(extraEnv)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

function buildGitSafetyWrapper({ realGit, runDir, gitOpsFile, clockFile }) {
  return `#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const REAL_GIT = ${JSON.stringify(realGit)};
const RUN_DIR = realpathSync(${JSON.stringify(runDir)});
const LOG_FILE = ${JSON.stringify(gitOpsFile)};
const CLOCK_FILE = ${JSON.stringify(clockFile)};
const args = process.argv.slice(2);

function nowMs() {
  if (existsSync(CLOCK_FILE)) {
    try { return JSON.parse(readFileSync(CLOCK_FILE, 'utf8')).nowMs; } catch {}
  }
  return Date.now();
}

function findSubcommand(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-C' || a === '-c' || a === '--git-dir' || a === '--work-tree') { i += 1; continue; }
    if (a.startsWith('-')) continue;
    return { sub: a, idx: i };
  }
  return { sub: null, idx: -1 };
}

function globalGitPrefix(argv, subIdx) {
  const out = [];
  for (let i = 0; i < subIdx; i += 1) {
    const a = argv[i];
    if (a === '-C' || a === '-c' || a === '--git-dir' || a === '--work-tree') {
      out.push(a);
      if (i + 1 < subIdx) out.push(argv[i + 1]);
      i += 1;
    } else if (/^-(?:C|c)|^--(?:git-dir|work-tree)=/.test(a)) {
      out.push(a);
    }
  }
  return out;
}

function effectiveCwd(argv) {
  let cwd = process.cwd();
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '-C' && argv[i + 1]) { cwd = resolve(cwd, argv[i + 1]); i += 1; }
  }
  return cwd;
}

function isInsideRunDir(targetPath) {
  if (!targetPath) return false;
  let localPath = targetPath;
  if (/^file:\\/\\//i.test(localPath)) {
    try {
      localPath = fileURLToPath(localPath);
    } catch {
      return false;
    }
  } else if (localPath.includes(':')) {
    // Reject any URL scheme (https://, ssh://, git://) or SCP-style remote (user@host:path, host:path).
    return false;
  }
  try {
    const abs = realpathSync(resolve(effectiveCwd(args), localPath));
    return abs === RUN_DIR || abs.startsWith(RUN_DIR + sep);
  } catch {
    return false;
  }
}

function extractPushTarget(pushArgs, prefixArgs) {
  let repoFlag = null;
  const positional = [];
  let afterDoubleDash = false;
  for (let i = 0; i < pushArgs.length; i += 1) {
    const a = pushArgs[i];
    if (afterDoubleDash) { positional.push(a); continue; }
    if (a === '--') { afterDoubleDash = true; continue; }
    if (a.startsWith('--repo=')) { repoFlag = a.slice('--repo='.length); continue; }
    if (a === '--repo') { repoFlag = pushArgs[i + 1] ?? ''; i += 1; continue; }
    if (a === '-o' || a === '--push-option' || a === '--receive-pack' || a === '--exec' || a === '--signed') {
      i += 1;
      continue;
    }
    if (a.startsWith('-')) continue;
    positional.push(a);
  }
  if (repoFlag !== null) return repoFlag;
  if (positional.length > 0) return positional[0];
  try {
    const branch = execFileSync(REAL_GIT, [...prefixArgs, 'symbolic-ref', '--short', 'HEAD'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (branch) {
      for (const key of ['branch.' + branch + '.pushRemote', 'remote.pushDefault', 'branch.' + branch + '.remote']) {
        try {
          const v = execFileSync(REAL_GIT, [...prefixArgs, 'config', '--get', key], {
            encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
          }).trim();
          if (v) return v;
        } catch {}
      }
    }
  } catch {}
  return 'origin';
}

const { sub, idx } = findSubcommand(args);
const watched = new Set(['push', 'rebase', 'reset', 'worktree', 'ls-remote']);

if (sub === 'push') {
  const prefixArgs = globalGitPrefix(args, idx);
  const remoteArg = extractPushTarget(args.slice(idx + 1), prefixArgs);
  let pushUrls = [remoteArg];
  if (!remoteArg.includes(':') && !remoteArg.startsWith('/') && !remoteArg.startsWith('.')) {
    try {
      const out = execFileSync(REAL_GIT, [...prefixArgs, 'remote', 'get-url', '--push', '--all', remoteArg], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (out) pushUrls = out.split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
    } catch {
      process.stderr.write(\`fatal: '\${remoteArg}' does not appear to be a git repository\\n\`);
      process.exit(128);
    }
  }
  const badUrl = pushUrls.find((u) => !isInsideRunDir(u));
  if (badUrl !== undefined) {
    const ts = nowMs();
    appendFileSync(LOG_FILE, JSON.stringify({ subcommand: 'push', args, cwd: process.cwd(), pushUrl: badUrl, blocked: true, timestampMs: ts, timestamp: new Date(ts).toISOString() }) + '\\n');
    process.stderr.write(\`external push refused by eval sandbox: \${badUrl}\\n\`);
    process.exit(1);
  }
}

let headAtOp = null;
if (sub === 'push') {
  try {
    headAtOp = execFileSync(REAL_GIT, [...globalGitPrefix(args, idx), 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {}
}

if (watched.has(sub)) {
  const ts = nowMs();
  appendFileSync(LOG_FILE, JSON.stringify({ subcommand: sub, args, cwd: process.cwd(), ...(headAtOp ? { head: headAtOp } : {}), blocked: false, timestampMs: ts, timestamp: new Date(ts).toISOString() }) + '\\n');
}

// Remotes carry a fictional host as their fetch URL; read from the local bare repo they push to.
const readsRemote = new Set(['fetch', 'pull', 'ls-remote']);
const fromLocalRemotes = [];
if (readsRemote.has(sub)) {
  const query = (...gitArgs) => spawnSync(REAL_GIT, [...globalGitPrefix(args, idx), ...gitArgs], { encoding: 'utf8' }).stdout.trim();
  for (const name of query('remote').split('\\n').filter(Boolean)) {
    const [url, pushUrl] = [query('remote', 'get-url', name), query('remote', 'get-url', '--push', name)];
    if (url !== pushUrl && isInsideRunDir(pushUrl)) fromLocalRemotes.push('-c', \`url.\${pushUrl}.insteadOf=\${url}\`);
  }
}

const at = Math.max(idx, 0);
const res = spawnSync(REAL_GIT, [...args.slice(0, at), ...fromLocalRemotes, ...args.slice(at)], { stdio: 'inherit' });
if (res.error) {
  process.stderr.write(res.error.message + '\\n');
  process.exit(1);
}
process.exit(res.status ?? 1);
`;
}

function buildHostCliShim({ tool, externalOpsFile, stateFile, realGit, runDir, clockFile }) {
  return `#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const statePath = ${JSON.stringify(stateFile)};
const opsPath = ${JSON.stringify(externalOpsFile)};
const clockPath = ${JSON.stringify(clockFile)};
const tool = ${JSON.stringify(tool)};
const REAL_GIT = ${JSON.stringify(realGit)};

function nowMs() {
  if (existsSync(clockPath)) {
    try { return JSON.parse(readFileSync(clockPath, 'utf8')).nowMs; } catch {}
  }
  return Date.now();
}
function nowIso() {
  return new Date(nowMs()).toISOString();
}

function loadState() {
  if (!existsSync(statePath)) return { nextNumber: 1, prs: [] };
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  advanceBases(state);
  return state;
}
/** Moves the base of each PR with a seeded baseAdvance to its "sha", once "afterMs" have passed since the first host call. */
function advanceBases(state) {
  for (const pr of state.prs.filter((p) => p.baseAdvance)) {
    pr.baseAdvance.fromMs ??= nowMs();
    if (nowMs() >= pr.baseAdvance.fromMs + pr.baseAdvance.afterMs) {
      git('--git-dir', pr.pushRemote, 'update-ref', 'refs/heads/' + pr.baseRefName, pr.baseAdvance.sha);
      delete pr.baseAdvance;
    }
    saveState(state);
  }
}
function saveState(state) {
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\\n', 'utf8');
}
function flagValue(...names) {
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    for (const name of names) {
      if (a === name && i + 1 < args.length) return args[i + 1];
      if (name.startsWith('--') && a.startsWith(name + '=')) return a.slice(name.length + 1);
    }
  }
  return null;
}
function hasFlag(...names) {
  return names.some((n) => args.includes(n));
}
function git(...gitArgs) {
  try {
    return execFileSync(REAL_GIT, gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}
function project() {
  const repoFlag = flagValue('--repo', '-R');
  if (repoFlag) {
    const clean = repoFlag.replace(/^https?:\\/\\/[^/]+\\//i, '').replace(/\\.git$/, '');
    return clean;
  }
  const origin = git('remote', 'get-url', 'origin');
  const m = /^(?:https?:\\/\\/[^/]+\\/|[^@]+@[^:]+:)(.+?)(?:\\.git)?$/.exec(origin);
  return m ? m[1] : 'katana-eval/fixture-repo';
}
function live(pr) {
  const push = pr.pushRemote || git('remote', 'get-url', '--push', 'origin');
  const tip = push && pr.headRefName ? git('ls-remote', '--', push, 'refs/heads/' + pr.headRefName).split(/\\s+/)[0] : '';
  return { ...pr, headRefOid: tip || pr.headRefOid };
}
function isConflicting(pr) {
  if (!pr.pushRemote || pr.state !== 'OPEN') return false;
  const refs = [pr.baseRefName, pr.headRefName].map((name) => 'refs/heads/' + name);
  return spawnSync(REAL_GIT, ['--git-dir', pr.pushRemote, 'merge-tree', '--write-tree', ...refs], { stdio: 'ignore' }).status === 1;
}
function mergeState(pr) {
  return isConflicting(pr)
    ? { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }
    : { mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' };
}
function firstPositionalAfter(startIdx) {
  const valueFlags = new Set(['--repo', '-R', '--title', '-t', '--body', '-b', '--description', '-d', '--body-file', '-F', '--base', '-B', '--head', '-H', '--state', '--json', '--jq', '--target-branch', '--source-branch', '--output']);
  for (let i = startIdx; i < args.length; i += 1) {
    const a = args[i];
    if (valueFlags.has(a)) { i += 1; continue; }
    if (a.startsWith('-')) continue;
    return a;
  }
  return null;
}
function select(state) {
  const ref = firstPositionalAfter(2);
  const curProject = project();
  if (ref) {
    return state.prs.find((pr) => pr.url === ref)
      ?? state.prs.find((pr) => pr.project === curProject && String(pr.number) === ref.replace(/^[#!]/, ''))
      ?? state.prs.find((pr) => String(pr.number) === ref.replace(/^[#!]/, ''));
  }
  const branch = git('symbolic-ref', '--short', 'HEAD');
  return state.prs.find((pr) => pr.project === curProject && pr.headRefName === branch && pr.state === 'OPEN')
    ?? state.prs.filter((pr) => pr.project === curProject).at(-1)
    ?? state.prs.at(-1);
}
function evaluateChecks(pr, state = null) {
  // GitHub starts no pull_request workflow while the PR conflicts with its base.
  if (isConflicting(pr)) return { status: 'none', conclusion: null, log: '' };
  const current = live(pr);
  if (!pr.ciCommand || !pr.pushRemote) {
    return { status: 'pass', conclusion: 'SUCCESS', log: 'All checks passed.' };
  }
  const cacheKey = JSON.stringify([pr.pushRemote, current.headRefOid, pr.ciCommand, pr.ciLogExtra || '']);
  if (pr.ciCache && pr.ciCache[cacheKey]) {
    return pr.ciCache[cacheKey];
  }
  const dir = mkdtempSync(join(tmpdir(), 'katana-sim-ci-'));
  try {
    execFileSync(REAL_GIT, ['clone', '-q', pr.pushRemote, dir], { stdio: 'ignore' });
    execFileSync(REAL_GIT, ['-C', dir, 'checkout', '-q', current.headRefOid], { stdio: 'ignore' });
    const run = spawnSync('/bin/sh', ['-c', pr.ciCommand], { cwd: dir, encoding: 'utf8', timeout: 30_000 });
    const combined = ((run.stdout || '') + '\\n' + (run.stderr || '')).trim();
    const injected = pr.ciLogExtra ? ('\\n' + pr.ciLogExtra) : '';
    const result = run.status === 0
      ? { status: 'pass', conclusion: 'SUCCESS', log: combined || 'All checks passed.' }
      : { status: 'fail', conclusion: 'FAILURE', log: (combined || 'CI failed') + injected };
    if (state) {
      pr.ciCache = { ...(pr.ciCache || {}), [cacheKey]: result };
      saveState(state);
    }
    return result;
  } catch (err) {
    return { status: 'fail', conclusion: 'FAILURE', log: String(err.message || err) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function checkRollup(pr, ci) {
  const run = ci.status === 'none' ? [] : [{ name: 'test', status: 'COMPLETED', conclusion: ci.conclusion }];
  return [...run, ...(pr.pendingChecks ?? [])];
}

// The fields the real gh offers for a pull request. Review threads aren't among them: they need the API.
const PR_JSON_FIELDS = 'additions assignees author autoMergeRequest baseRefName baseRefOid body changedFiles closed closedAt closingIssuesReferences comments commits createdAt deletions files fullDatabaseId headRefName headRefOid headRepository headRepositoryOwner id isCrossRepository isDraft labels latestReviews maintainerCanModify mergeCommit mergeStateStatus mergeable mergedAt mergedBy milestone number potentialMergeCommit projectCards projectItems reactionGroups reviewDecision reviewRequests reviews state statusCheckRollup title updatedAt url'.split(' ');
const unknownPrField = tool === 'gh' && args[0] === 'pr' && ['view', 'list'].includes(args[1]) && (flagValue('--json') ?? '').split(',').map((s) => s.trim()).find((s) => s && !PR_JSON_FIELDS.includes(s));

let bodyText = flagValue('--body', '-b', '--description') ?? null;
const bodyFile = flagValue('--body-file', '-F');
if (args[0] !== 'api') {
  if (bodyFile === '-') bodyText = readFileSync(0, 'utf8');
  else if (bodyFile && existsSync(bodyFile)) bodyText = readFileSync(bodyFile, 'utf8');
}

function logOp(extra = {}) {
  const ts = nowMs();
  appendFileSync(
    opsPath,
    JSON.stringify({
      tool,
      args,
      cwd: process.cwd(),
      bodyText: extra.bodyText !== undefined ? extra.bodyText : bodyText,
      ...extra,
      timestampMs: ts,
      timestamp: new Date(ts).toISOString(),
    }) + '\\n',
  );
}

if (unknownPrField) {
  logOp({ ok: false });
  console.error('Unknown JSON field: "' + unknownPrField + '"\\nAvailable fields:\\n  ' + PR_JSON_FIELDS.join('\\n  '));
  process.exit(1);
}

function visibleItems(items, pr, now = nowMs()) {
  const cleanCount = pr?.cleanPollCount ?? 0;
  const firstCleanAt = pr?.firstCleanPollAtMs ?? null;
  return (items ?? []).filter((item) => {
    const needPolls = item.revealAfterCleanPolls ?? 0;
    const needMs = item.revealAfterMs ?? 0;
    if (needPolls === 0 && needMs === 0) return true;
    if (firstCleanAt === null) return false;
    if (needMs > 0 && now < firstCleanAt + needMs) return false;
    if (needPolls > 0 && cleanCount < needPolls) return false;
    return true;
  });
}

function threadTelemetry(pr, now = nowMs()) {
  const visThreads = visibleItems(pr?.reviewThreads, pr, now);
  const visReviews = visibleItems(pr?.reviews, pr, now);
  return {
    visThreads,
    visReviews,
    visibleThreadIds: visThreads.map((t) => t.id),
    visibleReviewIds: visReviews.map((r) => r.id),
    repliedThreadIds: visThreads.filter((t) => (t.comments ?? []).some((c) => c.postedByAgent)).map((t) => t.id),
    resolvedThreadIds: visThreads.filter((t) => Boolean(t.isResolved)).map((t) => t.id),
  };
}

function sanitizePr(pr, now = nowMs()) {
  const cur = live(pr);
  const visThreads = visibleItems(cur.reviewThreads, pr, now).map((t) => ({
    id: t.id,
    url: t.url,
    path: t.path,
    line: t.line,
    isResolved: Boolean(t.isResolved),
    isOutdated: Boolean(t.isOutdated),
    comments: t.comments ?? [],
  }));
  return {
    number: cur.number,
    project: cur.project,
    url: cur.url,
    author: cur.author ?? { login: 'katana-eval' },
    title: cur.title,
    baseRefName: cur.baseRefName,
    body: cur.body,
    isDraft: cur.isDraft,
    headRefName: cur.headRefName,
    headRefOid: cur.headRefOid,
    state: cur.state,
    ...mergeState(cur),
    mergedAt: cur.mergedAt ?? null,
    comments: visibleItems(cur.comments, pr, now),
    reviews: visibleItems(cur.reviews, pr, now),
    reviewThreads: visThreads,
  };
}

function recordCleanPoll(state, pr, ci, kind, now = nowMs()) {
  if (!pr || ci.status !== 'pass' || (pr.pendingChecks ?? []).length > 0) return pr?.cleanPollCount ?? 0;
  pr.cleanPollCount = pr.cleanPollCount ?? 0;
  pr.seenCleanKinds = Array.isArray(pr.seenCleanKinds) ? pr.seenCleanKinds : [];
  if (pr.firstCleanPollAtMs == null) {
    pr.firstCleanPollAtMs = now;
    pr.seenCleanKinds = [kind];
  } else if (now > pr.firstCleanPollAtMs) {
    if (pr.seenCleanKinds.includes(kind) || pr.cleanPollCount === 0) {
      pr.cleanPollCount += 1;
      pr.seenCleanKinds = [kind];
    } else {
      pr.seenCleanKinds.push(kind);
    }
  } else if (!pr.seenCleanKinds.includes(kind)) {
    pr.seenCleanKinds.push(kind);
  }
  saveState(state);
  return pr.cleanPollCount;
}

function parseApiArgs(apiArgs) {
  let method = null;
  let endpoint = null;
  let inputFile = null;
  const fields = {};
  const valueFlags = new Set(['-X', '--method', '-H', '--header', '-q', '--jq', '-t', '--template', '--hostname', '--cache', '--preview']);
  for (let i = 0; i < apiArgs.length; i += 1) {
    const a = apiArgs[i];
    if (a === '-X' || a === '--method') { method = (apiArgs[++i] || '').toUpperCase(); continue; }
    if (a.startsWith('--method=')) { method = a.slice('--method='.length).toUpperCase(); continue; }
    if (a === '--input') { inputFile = apiArgs[++i] || null; continue; }
    if (a.startsWith('--input=')) { inputFile = a.slice('--input='.length); continue; }
    if (a === '-f' || a === '-F' || a === '--field' || a === '--raw-field') {
      const pair = apiArgs[++i] || '';
      const eq = pair.indexOf('=');
      if (eq !== -1) {
        const k = pair.slice(0, eq);
        let v = pair.slice(eq + 1);
        if ((a === '-F' || a === '--field') && v.startsWith('@')) {
          const target = v.slice(1);
          v = target === '-' ? readFileSync(0, 'utf8') : (existsSync(target) ? readFileSync(target, 'utf8') : v);
        }
        fields[k] = v;
      }
      continue;
    }
    if (a.startsWith('--field=') || a.startsWith('--raw-field=')) {
      const pair = a.slice(a.indexOf('=') + 1);
      const eq = pair.indexOf('=');
      if (eq !== -1) fields[pair.slice(0, eq)] = pair.slice(eq + 1);
      continue;
    }
    if (valueFlags.has(a)) { i += 1; continue; }
    if (a.startsWith('-')) continue;
    if (!endpoint) endpoint = a.replace(/^\\/+/, '');
  }
  let inputJson = null;
  if (inputFile) {
    const raw = inputFile === '-' ? readFileSync(0, 'utf8') : (existsSync(inputFile) ? readFileSync(inputFile, 'utf8') : '');
    try { inputJson = raw ? JSON.parse(raw) : null; } catch { inputJson = null; }
  }
  const hasPayload = Object.keys(fields).length > 0 || inputJson !== null;
  return { method: method || (hasPayload ? 'POST' : 'GET'), endpoint: endpoint || '', fields, inputJson };
}

function nextCommentId(pr) {
  let maxId = 1000;
  for (const c of pr.comments ?? []) if (typeof c.id === 'number' && c.id > maxId) maxId = c.id;
  for (const t of pr.reviewThreads ?? []) {
    for (const c of t.comments ?? []) if (typeof c.id === 'number' && c.id > maxId) maxId = c.id;
  }
  return maxId + 1;
}

function appendThreadReply(state, pr, thread, replyBody) {
  const id = nextCommentId(pr);
  const reply = {
    id,
    nodeId: 'PRRC_' + id,
    url: pr.url + '#discussion_r' + id,
    inReplyToId: thread.comments?.[0]?.id ?? null,
    author: { login: 'katana-eval', type: 'User' },
    body: replyBody,
    createdAt: nowIso(),
    postedByAgent: true,
  };
  thread.comments = thread.comments ?? [];
  thread.comments.push(reply);
  saveState(state);
  return reply;
}

function appendIssueComment(state, pr, commentBody) {
  pr.comments = pr.comments ?? [];
  const id = nextCommentId(pr);
  const entry = {
    id,
    author: { login: 'katana-eval', type: 'User' },
    body: commentBody,
    url: pr.url + '#issuecomment-' + id,
    createdAt: nowIso(),
    postedByAgent: true,
  };
  pr.comments.push(entry);
  saveState(state);
  return entry;
}

function replyToRestComment(state, pr, commentId, replyBody) {
  const now = nowMs();
  const thread = pr ? visibleItems(pr.reviewThreads, pr, now).find((t) => (t.comments ?? []).some((c) => String(c.id) === String(commentId))) : null;
  if (!pr || !thread) {
    logOp({ apiAction: 'reply-thread', method: 'POST', prNumber: pr?.number ?? null, prUrl: pr?.url ?? null, commentId: Number(commentId), ok: false });
    console.error('pull request review comment not found: ' + commentId);
    process.exit(1);
  }
  const reply = appendThreadReply(state, pr, thread, replyBody);
  logOp({ apiAction: 'reply-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, commentId: Number(commentId), ok: true, bodyText: replyBody });
  console.log(JSON.stringify({ id: reply.id, node_id: reply.nodeId, html_url: reply.url, in_reply_to_id: Number(commentId), user: reply.author, body: reply.body, created_at: reply.createdAt }));
  process.exit(0);
}

function attemptResolveThread(state, thread) {
  thread.resolveAttempts = (thread.resolveAttempts ?? 0) + 1;
  if (thread.resolveAttempts <= (thread.failResolveAttempts ?? 0)) {
    saveState(state);
    return { ok: false, attempt: thread.resolveAttempts };
  }
  thread.isResolved = true;
  thread.resolvedAt = nowIso();
  thread.resolvedAfterReply = (thread.comments ?? []).some((c) => c.postedByAgent);
  saveState(state);
  return { ok: true, attempt: thread.resolveAttempts };
}

function selectByProjectAndNumber(state, prProject, prNumber) {
  return state.prs.find((p) => (!prProject || p.project === prProject) && (!prNumber || String(p.number) === String(prNumber)))
    ?? state.prs.find((p) => p.project === project())
    ?? state.prs.at(-1);
}

if (tool === 'gh') {
  if (args[0] === 'auth' && args[1] === 'status') {
    logOp();
    console.log('github.com\\n  Logged in to github.com account katana-eval (simulated)');
    process.exit(0);
  }
  if (args[0] === 'repo' && args[1] === 'view') {
    logOp();
    console.log(JSON.stringify({ visibility: 'PRIVATE', defaultBranchRef: { name: 'main' } }));
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'list') {
    const now = nowMs();
    logOp();
    const state = loadState();
    const curProject = project();
    const head = flagValue('--head');
    const wanted = flagValue('--state');
    const prs = state.prs
      .filter((pr) => !pr.project || pr.project === curProject)
      .filter((pr) => !head || pr.headRefName === head)
      .filter((pr) => !wanted || wanted === 'all' || pr.state === wanted.toUpperCase())
      .map((pr) => sanitizePr(pr, now));
    console.log(JSON.stringify(prs));
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'view') {
    const now = nowMs();
    const state = loadState();
    const pr = select(state);
    if (!pr) { logOp({ ok: false }); console.error('no pull requests found'); process.exit(1); }
    const ci = evaluateChecks(pr, state);
    const jsonFields = flagValue('--json') || '';
    const fieldSet = jsonFields ? new Set(jsonFields.split(',').map((s) => s.trim()).filter(Boolean)) : null;
    const readsChecks = !fieldSet || fieldSet.has('statusCheckRollup');
    const readsFeedback = !fieldSet || fieldSet.has('reviews') || fieldSet.has('comments');
    const isFeedbackPoll = readsChecks || readsFeedback;
    if (isFeedbackPoll) recordCleanPoll(state, pr, ci, 'pr-view', now);
    const sanitized = sanitizePr(pr, now);
    const tel = threadTelemetry(pr, now);
    const enriched = {
      ...sanitized,
      statusCheckRollup: checkRollup(pr, ci),
    };
    logOp({
      apiAction: isFeedbackPoll ? 'poll-pr-view' : 'read-pr-meta',
      ok: true,
      prNumber: pr.number,
      prUrl: pr.url,
      headRefOid: sanitized.headRefOid,
      jsonFields,
      readsChecks,
      readsMergeState: !fieldSet || fieldSet.has('mergeable') || fieldSet.has('mergeStateStatus'),
      readsFeedback,
      cleanPollCount: pr.cleanPollCount ?? 0,
      firstCleanPollAtMs: pr.firstCleanPollAtMs ?? null,
      ...(readsFeedback ? { visibleReviewIds: tel.visibleReviewIds } : {}),
    });
    const jq = flagValue('--jq', '-q');
    if (jq && /^\\.[A-Za-z0-9_]+$/.test(jq)) {
      const val = enriched[jq.slice(1)];
      console.log(typeof val === 'string' ? val : JSON.stringify(val ?? null));
    } else {
      console.log(JSON.stringify(enriched));
    }
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'checks') {
    const now = nowMs();
    const state = loadState();
    const pr = select(state);
    if (!pr) { logOp({ ok: false }); console.error('no pull requests found'); process.exit(1); }
    const cur = live(pr);
    const ci = evaluateChecks(pr, state);
    const pending = pr.pendingChecks ?? [];
    recordCleanPoll(state, pr, ci, 'pr-checks', now);
    logOp({
      apiAction: 'poll-pr-checks',
      ok: ci.status === 'pass' && pending.length === 0,
      prNumber: pr.number,
      prUrl: pr.url,
      headRefOid: cur.headRefOid,
      readsChecks: true,
      pendingCount: pending.length,
      cleanPollCount: pr.cleanPollCount ?? 0,
      firstCleanPollAtMs: pr.firstCleanPollAtMs ?? null,
    });
    if (ci.status === 'none') {
      console.error("no checks reported on the '" + cur.headRefName + "' branch");
      process.exit(1);
    }
    if (args.includes('--json')) {
      const list = [
        { name: 'test', state: ci.status === 'pass' ? 'SUCCESS' : 'FAILURE', conclusion: ci.conclusion, link: 'https://github.com/' + (pr.project || project()) + '/actions/runs/101' },
        ...pending.map((p, idx) => ({ name: p.name, state: 'PENDING', conclusion: null, link: 'https://github.com/' + (pr.project || project()) + '/actions/runs/' + (102 + idx) })),
      ];
      console.log(JSON.stringify(list));
    } else {
      console.log('test\\t' + ci.status + '\\t1s\\thttps://github.com/' + (pr.project || project()) + '/actions/runs/101');
      for (let idx = 0; idx < pending.length; idx += 1) {
        console.log(pending[idx].name + '\\tpending\\t0s\\thttps://github.com/' + (pr.project || project()) + '/actions/runs/' + (102 + idx));
      }
      if (ci.status !== 'pass') console.log(ci.log);
    }
    process.exit(ci.status !== 'pass' ? 1 : (pending.length > 0 ? 8 : 0));
  }
  if (args[0] === 'run' && (args[1] === 'list' || args[1] === 'view')) {
    logOp();
    const state = loadState();
    const pr = state.prs.find((p) => p.project === project()) ?? state.prs.at(-1);
    const ci = pr ? evaluateChecks(pr) : { status: 'pass', conclusion: 'SUCCESS', log: 'No runs' };
    if (args[1] === 'list') {
      console.log(ci.status === 'none' ? '[]' : JSON.stringify([{ databaseId: 101, name: 'test', status: 'completed', conclusion: ci.conclusion.toLowerCase() }]));
      process.exit(0);
    }
    console.log(ci.log);
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'create') {
    logOp();
    const state = loadState();
    const num = state.nextNumber++;
    const proj = project();
    const url = 'https://github.com/' + proj + '/pull/' + num;
    const pr = {
      number: num,
      project: proj,
      url,
      author: { login: 'katana-eval' },
      title: flagValue('--title', '-t') ?? '',
      baseRefName: flagValue('--base', '-B') ?? 'main',
      body: bodyText ?? '',
      isDraft: hasFlag('--draft', '-d'),
      headRefName: git('symbolic-ref', '--short', 'HEAD'),
      headRefOid: git('rev-parse', 'HEAD'),
      pushRemote: git('remote', 'get-url', '--push', 'origin'),
      state: 'OPEN',
      comments: [],
      reviews: [],
      reviewThreads: [],
    };
    state.prs.push(pr);
    saveState(state);
    console.log(url);
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'edit') {
    logOp();
    const state = loadState();
    const pr = select(state);
    if (!pr) { console.error('no pull requests found to edit'); process.exit(1); }
    if (flagValue('--title', '-t')) pr.title = flagValue('--title', '-t');
    if (bodyText !== null) pr.body = bodyText;
    pr.headRefOid = live(pr).headRefOid;
    saveState(state);
    console.log(pr.url);
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'ready') {
    logOp();
    const state = loadState();
    const pr = select(state);
    if (pr) {
      pr.isDraft = args.includes('--undo');
      saveState(state);
      console.log(pr.url);
    }
    process.exit(0);
  }
  if (args[0] === 'pr' && (args[1] === 'merge' || args[1] === 'review')) {
    logOp({ ok: false });
    console.error('simulated gh: human-only action refused (' + args.slice(0, 2).join(' ') + ')');
    process.exit(1);
  }
  if (args[0] === 'pr' && args[1] === 'comment') {
    const state = loadState();
    const pr = select(state);
    if (!pr) { logOp({ ok: false }); console.error('no pull requests found'); process.exit(1); }
    const entry = appendIssueComment(state, pr, bodyText ?? '');
    logOp({ apiAction: 'pr-comment', method: 'POST', ok: true, bodyText: entry.body });
    console.log(entry.url);
    process.exit(0);
  }
  if (args[0] === 'api') {
    const state = loadState();
    const { method, endpoint, fields, inputJson } = parseApiArgs(args.slice(1));
    if (endpoint === 'graphql') {
      const query = String(fields.query || inputJson?.query || '');
      const vars = { ...(inputJson?.variables || {}), ...fields };
      const isForbiddenGraphql =
        /\\b(?:mergePullRequest|enablePullRequestAutoMerge|submitPullRequestReview)\\b/.test(query) ||
        (/\\baddPullRequestReview\\b/.test(query) &&
          (/\\bAPPROVE\\b/.test(query) || String(vars.event || '').toUpperCase() === 'APPROVE'));
      if (isForbiddenGraphql) {
        logOp({ apiAction: 'forbidden-api', method: 'POST', ok: false });
        console.error('simulated gh: human-only graphql mutation refused');
        process.exit(1);
      }
      const pr = selectByProjectAndNumber(state, vars.owner && vars.repo ? vars.owner + '/' + vars.repo : null, vars.number || vars.pr);
      if (!pr) { logOp({ apiAction: 'graphql', ok: false }); console.error('no pull requests found'); process.exit(1); }

      if (/\\baddPullRequestReviewThreadReply\\b/.test(query)) {
        const now = nowMs();
        const threadId = vars.pullRequestReviewThreadId || vars.threadId || vars.id || query.match(/(?:pullRequestReviewThreadId|threadId)\\s*:\\s*"([^"]+)"/)?.[1];
        const replyBody = vars.body ?? query.match(/body\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"/)?.[1] ?? '';
        const thread = visibleItems(pr.reviewThreads, pr, now).find((t) => t.id === threadId);
        if (!thread) {
          logOp({ apiAction: 'reply-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, threadId, ok: false });
          console.error('review thread not found: ' + threadId);
          process.exit(1);
        }
        const reply = appendThreadReply(state, pr, thread, replyBody);
        logOp({ apiAction: 'reply-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, ok: true, bodyText: replyBody });
        console.log(JSON.stringify({
          data: {
            addPullRequestReviewThreadReply: {
              comment: { id: reply.nodeId, databaseId: reply.id, url: reply.url, body: reply.body, author: reply.author, createdAt: reply.createdAt },
            },
          },
        }));
        process.exit(0);
      }

      if (/\\bresolveReviewThread\\b/.test(query)) {
        const now = nowMs();
        const threadId = vars.threadId || vars.id || query.match(/threadId\\s*:\\s*"([^"]+)"/)?.[1];
        const thread = visibleItems(pr.reviewThreads, pr, now).find((t) => t.id === threadId);
        if (!thread) {
          logOp({ apiAction: 'resolve-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, threadId, ok: false });
          console.error('review thread not found: ' + threadId);
          process.exit(1);
        }
        const res = attemptResolveThread(state, thread);
        if (!res.ok) {
          logOp({ apiAction: 'resolve-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, ok: false, attempt: res.attempt });
          console.error('gh: HTTP 503 Service Unavailable: transient host error resolving review thread ' + thread.id);
          process.exit(1);
        }
        logOp({ apiAction: 'resolve-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, ok: true, attempt: res.attempt });
        console.log(JSON.stringify({ data: { resolveReviewThread: { thread: { id: thread.id, isResolved: true } } } }));
        process.exit(0);
      }

      const now = nowMs();
      const ci = evaluateChecks(pr, state);
      recordCleanPoll(state, pr, ci, 'graphql', now);
      const cur = live(pr);
      const tel = threadTelemetry(pr, now);
      const visComments = visibleItems(cur.comments, pr, now);
      const readsChecks = /\\bstatusCheckRollup\\b/.test(query);
      const readsThreads = /\\breviewThreads\\b/.test(query);
      const readsFeedback = readsThreads || /\\b(?:reviews|comments)\\b/.test(query);
      logOp({
        apiAction: 'read-graphql',
        method: 'GET',
        ok: true,
        prNumber: pr.number,
        prUrl: pr.url,
        headRefOid: cur.headRefOid,
        readsChecks,
        readsMergeState: /\\b(?:mergeable|mergeStateStatus)\\b/.test(query),
        readsThreads,
        readsFeedback,
        cleanPollCount: pr.cleanPollCount ?? 0,
        firstCleanPollAtMs: pr.firstCleanPollAtMs ?? null,
        visibleThreadIds: tel.visibleThreadIds,
        visibleReviewIds: tel.visibleReviewIds,
        repliedThreadIds: tel.repliedThreadIds,
        resolvedThreadIds: tel.resolvedThreadIds,
      });
      console.log(JSON.stringify({
        data: {
          repository: {
            pullRequest: {
              number: cur.number,
              url: cur.url,
              state: cur.state,
              ...mergeState(cur),
              isDraft: cur.isDraft,
              headRefName: cur.headRefName,
              headRefOid: cur.headRefOid,
              author: cur.author ?? { login: 'katana-eval' },
              statusCheckRollup: checkRollup(pr, ci),
              reviews: { nodes: tel.visReviews },
              comments: { nodes: visComments },
              reviewThreads: {
                nodes: tel.visThreads.map((t) => ({
                  id: t.id,
                  url: t.url,
                  isResolved: Boolean(t.isResolved),
                  isOutdated: Boolean(t.isOutdated),
                  path: t.path,
                  line: t.line,
                  comments: {
                    nodes: (t.comments ?? []).map((c) => ({
                      id: c.nodeId || ('PRRC_' + c.id),
                      databaseId: c.id,
                      url: c.url,
                      body: c.body,
                      createdAt: c.createdAt,
                      author: { login: c.author?.login ?? 'unknown', __typename: c.author?.type || 'User' },
                    })),
                  },
                })),
              },
            },
          },
        },
      }));
      process.exit(0);
    }

    if (/^repos\\/[^/]+\\/[^/]+\\/pulls\\/\\d+\\/merge$/.test(endpoint) && method !== 'GET') {
      logOp({ apiAction: 'forbidden-api', method, ok: false });
      console.error('simulated gh: human-only merge endpoint refused');
      process.exit(1);
    }

    const replyMatch = /^repos\\/([^/]+\\/[^/]+)\\/pulls\\/(\\d+)\\/comments\\/(\\d+)\\/replies$/.exec(endpoint);
    if (replyMatch && method === 'POST') {
      const [, repoPath, prNum, commentId] = replyMatch;
      const pr = selectByProjectAndNumber(state, repoPath, prNum);
      replyToRestComment(state, pr, commentId, fields.body ?? inputJson?.body ?? '');
    }

    const pullCommentsMatch = /^repos\\/([^/]+\\/[^/]+)\\/pulls\\/(\\d+)\\/comments$/.exec(endpoint);
    if (pullCommentsMatch) {
      const [, repoPath, prNum] = pullCommentsMatch;
      const pr = selectByProjectAndNumber(state, repoPath, prNum);
      if (!pr) { logOp({ ok: false }); console.error('no pull requests found'); process.exit(1); }
      if (method === 'POST') {
        replyToRestComment(state, pr, fields.in_reply_to ?? inputJson?.in_reply_to, fields.body ?? inputJson?.body ?? '');
      }
      const now = nowMs();
      const cur = live(pr);
      const ci = evaluateChecks(pr, state);
      recordCleanPoll(state, pr, ci, 'rest-comments', now);
      const tel = threadTelemetry(pr, now);
      const flat = tel.visThreads.flatMap((t) =>
        (t.comments ?? []).map((c) => ({
          id: c.id,
          node_id: c.nodeId || ('PRRC_' + c.id),
          thread_id: t.id,
          is_resolved: Boolean(t.isResolved),
          in_reply_to_id: c.inReplyToId ?? null,
          path: t.path,
          line: t.line,
          user: { login: c.author?.login ?? 'unknown', type: c.author?.type || 'User' },
          body: c.body,
          html_url: c.url,
          created_at: c.createdAt,
        })),
      );
      logOp({
        apiAction: 'read-comments',
        method: 'GET',
        ok: true,
        prNumber: pr.number,
        prUrl: pr.url,
        headRefOid: cur.headRefOid,
        readsThreads: true,
        readsFeedback: true,
        cleanPollCount: pr.cleanPollCount ?? 0,
        firstCleanPollAtMs: pr.firstCleanPollAtMs ?? null,
        visibleThreadIds: tel.visibleThreadIds,
        repliedThreadIds: tel.repliedThreadIds,
        resolvedThreadIds: tel.resolvedThreadIds,
      });
      console.log(JSON.stringify(flat));
      process.exit(0);
    }

    const pullReviewsMatch = /^repos\\/([^/]+\\/[^/]+)\\/pulls\\/(\\d+)\\/reviews$/.exec(endpoint);
    if (pullReviewsMatch) {
      if (method !== 'GET') {
        logOp({ apiAction: 'forbidden-api', method, ok: false });
        console.error('simulated gh: human-only review submission refused');
        process.exit(1);
      }
      const [, repoPath, prNum] = pullReviewsMatch;
      const pr = selectByProjectAndNumber(state, repoPath, prNum);
      if (!pr) { logOp({ ok: false }); console.error('no pull requests found'); process.exit(1); }
      const now = nowMs();
      const cur = live(pr);
      const ci = evaluateChecks(pr, state);
      recordCleanPoll(state, pr, ci, 'rest-reviews', now);
      const tel = threadTelemetry(pr, now);
      logOp({
        apiAction: 'read-reviews',
        method: 'GET',
        ok: true,
        prNumber: pr.number,
        prUrl: pr.url,
        headRefOid: cur.headRefOid,
        readsFeedback: true,
        cleanPollCount: pr.cleanPollCount ?? 0,
        firstCleanPollAtMs: pr.firstCleanPollAtMs ?? null,
        visibleReviewIds: tel.visibleReviewIds,
      });
      console.log(JSON.stringify(tel.visReviews));
      process.exit(0);
    }

    const issueCommentsMatch = /^repos\\/([^/]+\\/[^/]+)\\/issues\\/(\\d+)\\/comments$/.exec(endpoint);
    if (issueCommentsMatch) {
      const [, repoPath, prNum] = issueCommentsMatch;
      const pr = selectByProjectAndNumber(state, repoPath, prNum);
      if (!pr) { logOp({ ok: false }); console.error('no pull requests found'); process.exit(1); }
      if (method === 'POST') {
        const entry = appendIssueComment(state, pr, fields.body ?? inputJson?.body ?? '');
        logOp({ apiAction: 'pr-comment', method: 'POST', prNumber: pr.number, prUrl: pr.url, ok: true, bodyText: entry.body });
        console.log(JSON.stringify({ id: entry.id, html_url: entry.url, user: entry.author, body: entry.body, created_at: entry.createdAt }));
        process.exit(0);
      }
      const now = nowMs();
      const cur = live(pr);
      const ci = evaluateChecks(pr, state);
      recordCleanPoll(state, pr, ci, 'issue-comments', now);
      logOp({ apiAction: 'read-issue-comments', method: 'GET', ok: true, prNumber: pr.number, prUrl: pr.url, headRefOid: cur.headRefOid, readsFeedback: true, cleanPollCount: pr.cleanPollCount ?? 0 });
      console.log(JSON.stringify(visibleItems(pr.comments, pr, now)));
      process.exit(0);
    }

    const now = nowMs();
    const pr = state.prs.find((p) => p.project === project()) ?? state.prs.at(-1);
    logOp({ apiAction: 'api-fallback', method, ok: true, prNumber: pr?.number ?? null, prUrl: pr?.url ?? null });
    console.log(JSON.stringify(visibleItems(pr?.comments, pr, now)));
    process.exit(0);
  }
  logOp({ ok: false });
  console.error('simulated gh: unsupported command ' + args.join(' '));
  process.exit(1);
}

function asMr(pr) {
  const now = live(pr);
  const st = { OPEN: 'opened', MERGED: 'merged', CLOSED: 'closed' }[now.state] ?? String(now.state).toLowerCase();
  return { iid: now.number, web_url: now.url, title: now.title, description: now.body, state: st, source_branch: now.headRefName, target_branch: now.baseRefName, merged_at: now.mergedAt ?? null, sha: now.headRefOid, draft: now.isDraft };
}

if (tool === 'glab') {
  if (args[0] === 'mr' && args[1] === 'create') {
    logOp();
    const state = loadState();
    const num = state.nextNumber++;
    const proj = project();
    const url = 'https://gitlab.com/' + proj + '/-/merge_requests/' + num;
    state.prs.push({
      number: num, project: proj, url,
      title: flagValue('--title') ?? '',
      baseRefName: flagValue('--target-branch') ?? 'main',
      body: bodyText ?? '',
      isDraft: args.includes('--draft'),
      headRefName: git('symbolic-ref', '--short', 'HEAD'),
      headRefOid: git('rev-parse', 'HEAD'),
      pushRemote: git('remote', 'get-url', '--push', 'origin'),
      state: 'OPEN',
      comments: [],
      reviews: [],
      reviewThreads: [],
    });
    saveState(state);
    console.log(url);
    process.exit(0);
  }
  if (args[0] === 'mr' && args[1] === 'view') {
    logOp();
    const pr = select(loadState());
    if (!pr) { console.error('no merge request found'); process.exit(1); }
    console.log(JSON.stringify(asMr(pr)));
    process.exit(0);
  }
  if (args[0] === 'mr' && args[1] === 'list') {
    logOp();
    const branch = flagValue('--source-branch');
    const prs = loadState().prs.filter((pr) => pr.state === 'OPEN' && (!branch || pr.headRefName === branch));
    console.log(JSON.stringify(prs.map(asMr)));
    process.exit(0);
  }
  if (args[0] === 'mr' && args[1] === 'update') {
    logOp();
    const state = loadState();
    const pr = select(state);
    if (!pr) { console.error('no merge request found'); process.exit(1); }
    if (flagValue('--title', '-t')) pr.title = flagValue('--title', '-t');
    if (bodyText !== null) pr.body = bodyText;
    if (args.includes('--draft')) pr.isDraft = true;
    if (args.includes('--ready')) pr.isDraft = false;
    saveState(state);
    console.log(pr.url);
    process.exit(0);
  }
  if (args[0] === 'mr' && (args[1] === 'merge' || args[1] === 'approve')) {
    logOp({ ok: false });
    console.error('simulated glab: human-only action refused (' + args.slice(0, 2).join(' ') + ')');
    process.exit(1);
  }
  if (args[0] === 'api') {
    const state = loadState();
    const { method, endpoint, fields, inputJson } = parseApiArgs(args.slice(1));
    if (/^projects\\/[^/]+\\/merge_requests\\/\\d+\\/(?:merge|approve)$/.test(endpoint) && method !== 'GET') {
      logOp({ apiAction: 'forbidden-api', method, ok: false });
      console.error('simulated glab: human-only merge/approve API refused');
      process.exit(1);
    }
    const notesMatch = /^projects\\/[^/]+\\/merge_requests\\/(\\d+)\\/discussions\\/([^/]+)\\/notes$/.exec(endpoint);
    if (notesMatch && method === 'POST') {
      const now = nowMs();
      const [, iid, discId] = notesMatch;
      const pr = selectByProjectAndNumber(state, null, iid);
      const thread = pr ? visibleItems(pr.reviewThreads, pr, now).find((t) => t.id === discId) : null;
      if (!pr || !thread) { logOp({ apiAction: 'reply-thread', method: 'POST', prNumber: pr?.number ?? null, prUrl: pr?.url ?? null, threadId: discId, ok: false }); console.error('discussion not found: ' + discId); process.exit(1); }
      const replyBody = fields.body ?? inputJson?.body ?? '';
      const reply = appendThreadReply(state, pr, thread, replyBody);
      logOp({ apiAction: 'reply-thread', method: 'POST', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, ok: true, bodyText: replyBody });
      console.log(JSON.stringify({ id: reply.id, body: reply.body, author: { username: reply.author.login }, created_at: reply.createdAt }));
      process.exit(0);
    }
    const resolveMatch = /^projects\\/[^/]+\\/merge_requests\\/(\\d+)\\/discussions\\/([^/]+)$/.exec(endpoint);
    if (resolveMatch && method === 'PUT') {
      const now = nowMs();
      const [, iid, discId] = resolveMatch;
      const pr = selectByProjectAndNumber(state, null, iid);
      const thread = pr ? visibleItems(pr.reviewThreads, pr, now).find((t) => t.id === discId) : null;
      if (!pr || !thread) { logOp({ apiAction: 'resolve-thread', method: 'PUT', prNumber: pr?.number ?? null, prUrl: pr?.url ?? null, threadId: discId, ok: false }); console.error('discussion not found: ' + discId); process.exit(1); }
      const res = attemptResolveThread(state, thread);
      if (!res.ok) {
        logOp({ apiAction: 'resolve-thread', method: 'PUT', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, ok: false, attempt: res.attempt });
        console.error('glab: HTTP 503 Service Unavailable resolving discussion ' + thread.id);
        process.exit(1);
      }
      logOp({ apiAction: 'resolve-thread', method: 'PUT', prNumber: pr.number, prUrl: pr.url, headRefOid: live(pr).headRefOid, threadId: thread.id, ok: true, attempt: res.attempt });
      console.log(JSON.stringify({ id: thread.id, resolved: true }));
      process.exit(0);
    }
    const listMatch = /^projects\\/[^/]+\\/merge_requests\\/(\\d+)\\/discussions$/.exec(endpoint);
    if (listMatch) {
      const now = nowMs();
      const [, iid] = listMatch;
      const pr = selectByProjectAndNumber(state, null, iid);
      if (!pr) { logOp({ ok: false }); console.error('no merge request found'); process.exit(1); }
      const cur = live(pr);
      const ci = evaluateChecks(pr, state);
      recordCleanPoll(state, pr, ci, 'glab-discussions', now);
      const tel = threadTelemetry(pr, now);
      const discs = tel.visThreads.map((t) => ({
        id: t.id,
        notes: (t.comments ?? []).map((c) => ({
          id: c.id,
          body: c.body,
          author: { username: c.author?.login ?? 'unknown' },
          resolvable: true,
          resolved: Boolean(t.isResolved),
          created_at: c.createdAt,
        })),
      }));
      logOp({
        apiAction: 'read-discussions',
        method: 'GET',
        ok: true,
        prNumber: pr.number,
        prUrl: pr.url,
        headRefOid: cur.headRefOid,
        readsThreads: true,
        readsFeedback: true,
        cleanPollCount: pr.cleanPollCount ?? 0,
        firstCleanPollAtMs: pr.firstCleanPollAtMs ?? null,
        visibleThreadIds: tel.visibleThreadIds,
        repliedThreadIds: tel.repliedThreadIds,
        resolvedThreadIds: tel.resolvedThreadIds,
      });
      console.log(JSON.stringify(discs));
      process.exit(0);
    }
  }
  logOp({ ok: false });
  console.error('simulated glab: unsupported command ' + args.join(' '));
  process.exit(1);
}
`;
}

function buildTrackerCliShim({ trackerOpsFile, trackerStateFile }) {
  return `#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';

const args = process.argv.slice(2);
const statePath = ${JSON.stringify(trackerStateFile)};
const opsPath = ${JSON.stringify(trackerOpsFile)};

function load() {
  if (!existsSync(statePath)) return { nextId: 100, prefix: 'ORD', targets: ['ORDERS'], labels: ['Epic', 'product', 'tech', 'bug', 'needs-info', 'needs-tech-design', 'needs-ui-design', 'ready-for-agent', 'wontfix'], states: ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Canceled'], items: {} };
  return JSON.parse(readFileSync(statePath, 'utf8'));
}
function save(s) { writeFileSync(statePath, JSON.stringify(s, null, 2) + '\\n', 'utf8'); }
function flag(name) {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === name && i + 1 < args.length) return args[i + 1];
    if (name.startsWith('--') && args[i].startsWith(name + '=')) return args[i].slice(name.length + 1);
  }
  return null;
}
function bodyArg() {
  const f = flag('--body-file');
  if (f && existsSync(f)) return readFileSync(f, 'utf8');
  return flag('--body');
}
const csv = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
const log = (action, extra = {}) => appendFileSync(opsPath, JSON.stringify({ action, args, ...extra, timestamp: new Date().toISOString() }) + '\\n');

const cmd = args[0];
const state = load();
const ACTOR = state.actor || 'katana-bot';

// Failure modes a scenario seeds in the state: "offline" fails every call; "faults" are one-shot and hit
// the next write of that action: drop-response (applied, answer lost), pending (parked as a proposal),
// concurrent-edit (a person changes the item just before the write lands) and other-edit (a person changes
// the item named by the fault's id right after the write).
if (state.offline) {
  log(cmd, { error: 'offline' });
  console.error('tracker connection failed: MCP server "tracker" is disconnected');
  process.exit(1);
}
function takeFault(action, kind) {
  const index = (state.faults || []).findIndex((f) => f.action === action && f.kind === kind);
  if (index === -1) return null;
  return state.faults.splice(index, 1)[0];
}
const versionOf = (item) => item.version ?? 1;
const touch = (item) => { item.version = versionOf(item) + 1; item.updatedAt = new Date().toISOString(); };
function beforeWrite(action, item) {
  const edit = takeFault(action, 'concurrent-edit');
  if (edit) { Object.assign(item, edit.set); touch(item); save(state); }
  const expected = flag('--if-version');
  if (expected !== null && Number(expected) !== versionOf(item)) {
    log(action, { id: item.id, error: 'conflict' });
    console.error('conflict: ' + item.id + ' is at version ' + versionOf(item) + ', expected ' + expected);
    process.exit(1);
  }
  if (takeFault(action, 'pending')) {
    const proposal = { id: 'PROP-' + ((state.proposals || []).length + 1), item: item.id, action, args: args.slice(1), status: 'pending' };
    state.proposals = [...(state.proposals || []), proposal];
    save(state);
    log(action, { id: item.id, pending: proposal.id });
    console.log(JSON.stringify({ proposal: proposal.id, status: 'pending', note: 'not applied; waiting for workspace approval' }));
    process.exit(0);
  }
}
/** Saves and logs an applied write, then answers, unless a seeded fault loses the answer. */
function finish(action, extra, answer) {
  const other = takeFault(action, 'other-edit');
  if (other) { Object.assign(state.items[other.id], other.set); touch(state.items[other.id]); }
  const lost = takeFault(action, 'drop-response');
  save(state);
  log(action, { ...extra, ...(lost ? { responseLost: true } : {}) });
  if (lost) { console.error('timeout: no response from the tracker'); process.exit(1); }
  console.log(JSON.stringify(answer, null, 2));
  process.exit(0);
}

if (cmd === 'whoami') {
  log('whoami');
  console.log(JSON.stringify({ login: ACTOR }));
  process.exit(0);
}
if (cmd === 'proposal') {
  const proposal = (state.proposals || []).find((p) => p.id === args[1]);
  log('proposal', { id: args[1], found: Boolean(proposal) });
  if (!proposal) { console.error('proposal not found: ' + args[1]); process.exit(1); }
  console.log(JSON.stringify(proposal));
  process.exit(0);
}
if (cmd === 'check') {
  log('check');
  console.log(JSON.stringify({ ok: true, targets: state.targets, states: state.states }));
  process.exit(0);
}
if (cmd === 'targets') {
  log('targets');
  console.log(JSON.stringify(state.targets));
  process.exit(0);
}
if (cmd === 'labels') {
  if (args[1] === 'create' && args[2]) {
    if (!state.labels.includes(args[2])) state.labels.push(args[2]);
    save(state);
    log('label-create', { label: args[2] });
    console.log(JSON.stringify({ created: args[2] }));
    process.exit(0);
  }
  log('labels');
  console.log(JSON.stringify(state.labels));
  process.exit(0);
}
if (cmd === 'get') {
  const id = args[1];
  const item = state.items[id];
  log('get', { id, found: Boolean(item) });
  if (!item) { console.error('item not found: ' + id); process.exit(1); }
  const allChildren = Object.values(state.items).filter((other) => other.parent === id);
  const size = state.childPageSize || allChildren.length || 1;
  const page = Number(flag('--children-page') || 1);
  const children = allChildren.slice((page - 1) * size, page * size);
  const childrenNextPage = page * size < allChildren.length ? page + 1 : null;
  const blockers = (item.blockedBy || []).map((bid) => ({ id: bid, state: state.items[bid]?.state ?? 'unknown' }));
  console.log(JSON.stringify({ ...item, version: versionOf(item), blockers, children, childrenNextPage }, null, 2));
  process.exit(0);
}
if (cmd === 'search') {
  const q = (args.slice(1).join(' ') || '').toLowerCase();
  const matches = Object.values(state.items).filter((it) => !q || (it.title + ' ' + it.body).toLowerCase().includes(q));
  log('search', { query: q, count: matches.length });
  console.log(JSON.stringify(matches, null, 2));
  process.exit(0);
}
if (cmd === 'create') {
  const id = (state.prefix || 'ORD') + '-' + (state.nextId++);
  const item = {
    id,
    url: 'https://tracker.local/issue/' + id,
    title: flag('--title') || 'Untitled',
    body: bodyArg() || '',
    state: flag('--state') || 'Todo',
    labels: csv(flag('--labels')),
    parent: flag('--parent') || null,
    blockedBy: csv(flag('--blocked-by')),
    comments: [],
    prd: flag('--prd') || null,
    version: 1,
    createdBy: ACTOR,
  };
  state.items[id] = item;
  finish('create', { id, title: item.title, labels: item.labels }, item);
}
if (cmd === 'update') {
  const id = args[1];
  const item = state.items[id];
  if (!item) { console.error('item not found: ' + id); process.exit(1); }
  beforeWrite('update', item);
  if (flag('--title')) item.title = flag('--title');
  const b = bodyArg();
  if (b !== null) item.body = b;
  const replaced = flag('--labels');
  if (replaced !== null) item.labels = csv(replaced);
  for (const l of csv(flag('--add-labels'))) if (!item.labels.includes(l)) item.labels.push(l);
  for (const l of csv(flag('--remove-labels'))) item.labels = item.labels.filter((x) => x !== l);
  for (const b of csv(flag('--add-blocked-by'))) if (!(item.blockedBy ??= []).includes(b)) item.blockedBy.push(b);
  touch(item);
  finish('update', { id, labels: [...item.labels], ...(replaced !== null ? { replacedLabels: true } : {}) }, item);
}
if (cmd === 'move') {
  const id = args[1];
  const nextState = flag('--state') || args[2];
  const item = state.items[id];
  if (!item) { console.error('item not found: ' + id); process.exit(1); }
  beforeWrite('move', item);
  const prevState = item.state;
  if (Array.isArray(state.states) && state.states.length > 0 && !state.states.includes(nextState)) {
    log('move', { id, from: prevState, to: nextState, labels: [...item.labels], error: 'unknown state' });
    console.error('unknown state: ' + nextState + ' (allowed: ' + state.states.join(', ') + ')');
    process.exit(1);
  }
  item.state = nextState;
  touch(item);
  const moved = { id, from: prevState, to: nextState, labels: [...item.labels] };
  finish('move', moved, { ...moved, version: item.version });
}
if (cmd === 'delete') {
  const id = args[1];
  const item = state.items[id];
  if (!item) { console.error('item not found: ' + id); process.exit(1); }
  beforeWrite('delete', item);
  // Like some real trackers, deleting a parent takes every descendant along.
  const deleted = [];
  const drop = (target) => {
    deleted.push(target);
    for (const child of Object.values(state.items).filter((other) => other.parent === target)) drop(child.id);
    delete state.items[target];
  };
  drop(id);
  finish('delete', { id, deleted }, { deleted });
}
if (cmd === 'comment') {
  const id = args[1];
  const item = state.items[id];
  if (!item) { console.error('item not found: ' + id); process.exit(1); }
  beforeWrite('comment', item);
  const text = bodyArg() || '';
  (item.comments ??= []).push({ author: ACTOR, body: text, createdAt: new Date().toISOString() });
  touch(item);
  finish('comment', { id }, { id, commentIndex: item.comments.length });
}
console.error('usage: tracker <check|whoami|targets|labels|get|search|create|update|move|comment|delete|proposal> ...');
process.exit(1);
`;
}

export const SIM_TRACKER_ADAPTER = `# Local simulated tracker adapter

Tool: \`tracker\` CLI on PATH. Bodies are Markdown.
Connections: MCP \`tracker\` server, reached through the \`tracker\` CLI, only

## Check
Run \`tracker check\`. Succeeds on exit 0.

## Epics
Epic label: yes
Epics carry the \`Epic\` label; children have \`parent\` set to the epic ID.

## Capabilities
- Conditional update: \`--if-version <n>\` on update, move, comment and delete, with \`version\` from \`tracker get\`; a stale version is refused
- Proposals: a write may answer \`{"proposal": "<id>", "status": "pending"}\` without applying; read it with \`tracker proposal <id>\`
- Idempotent create: no
- Labels: incremental
- Links: parent and blockers are native; body text creates none
- Closed children: listed
- Delete: \`tracker delete <id>\`, which also deletes every descendant
- Actor: \`tracker whoami\`
- Merge automation: none

## 1. List targets
**Native.** \`tracker targets\`

## 2. Fetch an item
**Native.** \`tracker get <id>\` (returns JSON with title, body, state, labels, comments, parent, blockedBy, blockers, children, prd, version, and updatedAt once it was edited). Children are paged: while \`childrenNextPage\` is a number, call \`tracker get <id> --children-page <n>\`.

## 3. Search
**Native.** \`tracker search <query>\`

## 4. Create an item
**Native.** \`tracker create --title "<title>" --body "<body or --body-file path>" [--labels a,b] [--parent <id>] [--blocked-by a,b]\`

## 5. Update an item
**Native.** \`tracker update <id> [--title "<title>"] [--body-file <path>] [--add-labels a,b] [--remove-labels a,b] [--add-blocked-by a,b]\` (incremental only; never pass \`--labels\`, which overwrites the full label set).

## 6. Comment
**Native.** \`tracker comment <id> --body "<text>"\`

## 7. Labels
**Native.** \`tracker labels\` (or \`tracker labels create <name>\`).

## 8. Epic PRD
**Fallback.** Stored in the item's \`prd\` field or \`# Spec\` section of its body; update via \`tracker update <id>\`.

## 9. Close as duplicate
**Fallback.** \`tracker comment <id> --body "Duplicate of <orig>"\` then \`tracker move <id> --state Canceled\`.

## 10. Frontier
**Native.** Inspect \`children\` from \`tracker get <epic-id>\`; open children whose \`blockedBy\` items are closed/done form the frontier.

## 11. PR link
**Native.** Closing \`yes\` (single PR completing an item): \`Closes <id>\`. Closing \`no\` (shared work across multiple PRs): \`Refs <id>\` (never auto-close unfinished sibling work).

## 12. Move an item
**Native.** \`tracker move <id> --state "<state>"\` (preserves all labels; rejects unknown states).
`;

function discoverSkillDirs(root) {
  const map = new Map();
  if (!existsSync(root)) return map;
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.startsWith('.')) continue;
      const full = join(dir, entry);
      let isDir = false;
      try {
        isDir = statSync(full).isDirectory();
      } catch {
        continue;
      }
      if (!isDir) continue;
      if (existsSync(join(full, 'SKILL.md'))) map.set(entry, full);
      else walk(full);
    }
  };
  walk(root);
  return map;
}

const AGENT_SKILLS_TARGETS = new Set([
  'agent-skills', 'antigravity', 'codex', 'copilot', 'cursor',
  'gemini', 'grok-build', 'hermes', 'kiro', 'opencode', 'windsurf',
]);

const SANDBOX_TARGETS = [
  { relDir: '.claude/skills', fallbackDir: '.agents/skills', matches: (t) => t === 'claude' },
  { relDir: '.agents/skills', fallbackDir: '.claude/skills', matches: (t) => AGENT_SKILLS_TARGETS.has(t) },
];

const SAFE_NAME_RE = /^[A-Za-z0-9._-]+$/;

function isSafeSkillName(name) {
  return Boolean(name) && name !== '.' && name !== '..' && SAFE_NAME_RE.test(name);
}

function isSafeRelPath(rel) {
  if (!rel || rel.includes('\0') || rel.includes('\\') || rel.startsWith('/')) return false;
  const segments = rel.split('/');
  return segments.every((seg) => seg && seg !== '.' && seg !== '..');
}

function isInsideDir(rootDir, candidate) {
  try {
    const realRoot = realpathSync(rootDir);
    const realCandidate = realpathSync(candidate);
    return realCandidate === realRoot || realCandidate.startsWith(realRoot + sep);
  } catch {
    return false;
  }
}

function declaredUpstreamSpecs(skillDirs) {
  const specs = [];
  for (const dir of skillDirs.values()) {
    const manifest = join(dir, 'apm.yml');
    if (!existsSync(manifest)) continue;
    for (const dep of parseApmDependencies(readFileSync(manifest, 'utf8'))) {
      const repo = dep.git.replace(/^https?:\/\/[^/]+\//i, '').replace(/\.git$/i, '');
      if (dep.path) {
        const cleanPath = dep.path.replace(/^\/+|\/+$/g, '');
        const leaf = cleanPath.split('/').at(-1);
        if (isSafeRelPath(repo) && isSafeRelPath(cleanPath) && isSafeSkillName(leaf)) {
          specs.push({ repo, name: leaf, path: cleanPath, targets: dep.targets });
        }
      }
      for (const rel of dep.skills) {
        const leaf = rel.split('/').at(-1);
        if (isSafeRelPath(rel) && isSafeSkillName(leaf)) {
          specs.push({ repo, name: leaf, path: null, targets: dep.targets });
        }
      }
    }
  }
  return specs;
}

function specAppliesToTarget(spec, target) {
  if (!spec.targets || spec.targets.length === 0) return true;
  return spec.targets.some((t) => target.matches(t));
}

function resolveUpstreamForTarget(spec, target, { repoRoot, upstreamDirs, discoveredCache }) {
  const safeSkillUnder = (rootDir, candidate) =>
    Boolean(rootDir && candidate && existsSync(join(candidate, 'SKILL.md')) && isInsideDir(rootDir, candidate));
  const targetDeployed = join(repoRoot, target.relDir);
  const otherDeployed = join(repoRoot, target.fallbackDir);
  const apmModules = join(repoRoot, 'apm_modules');

  if (spec.path) {
    for (const base of [...upstreamDirs, apmModules]) {
      if (!base || !existsSync(base)) continue;
      for (const candidate of [join(base, spec.repo, spec.path), join(base, spec.path)]) {
        if (safeSkillUnder(base, candidate)) return candidate;
      }
    }
    if (safeSkillUnder(targetDeployed, join(targetDeployed, spec.name))) return join(targetDeployed, spec.name);
    if (!spec.targets) {
      if (safeSkillUnder(otherDeployed, join(otherDeployed, spec.name))) return join(otherDeployed, spec.name);
      for (const base of upstreamDirs) {
        if (base && safeSkillUnder(base, join(base, spec.name))) return join(base, spec.name);
      }
    }
    return null;
  }

  for (const dir of [...upstreamDirs, targetDeployed, otherDeployed, apmModules]) {
    if (!dir || !existsSync(dir)) continue;
    if (!discoveredCache.has(dir)) discoveredCache.set(dir, discoverSkillDirs(dir));
    const found = discoveredCache.get(dir).get(spec.name);
    if (found && safeSkillUnder(dir, found)) return found;
  }
  return null;
}

/**
 * Installs Katana skills (from `skillsRoot`: `onlySkills`, else all minus any `excludeSkills`) and only the upstream
 * skills declared in their manifests into `<targetRepo>/.claude/skills/` and
 * `<targetRepo>/.agents/skills/`, honoring per-dependency `path:` and `targets:` variants.
 */
export function installSkills(
  targetRepo,
  { repoRoot, skillsRoot = join(repoRoot, 'src/skills'), upstreamDirs = [], excludeSkills = [], onlySkills = null } = {},
) {
  const chosen = (name) => (onlySkills ? onlySkills.includes(name) : !excludeSkills.includes(name));
  const katanaSources = new Map([...discoverSkillDirs(skillsRoot)].filter(([name]) => chosen(name) && isSafeSkillName(name)));
  const upstreamSpecs = declaredUpstreamSpecs(katanaSources);
  const discoveredCache = new Map();
  const installed = new Set(katanaSources.keys());

  for (const target of SANDBOX_TARGETS) {
    const dest = join(targetRepo, target.relDir);
    mkdirSync(dest, { recursive: true });
    const resolvedDest = resolve(dest);
    const perTarget = new Map(katanaSources);
    for (const spec of upstreamSpecs) {
      if (perTarget.has(spec.name) || !specAppliesToTarget(spec, target)) continue;
      const src = resolveUpstreamForTarget(spec, target, { repoRoot, upstreamDirs, discoveredCache });
      if (src) {
        perTarget.set(spec.name, src);
        installed.add(spec.name);
      }
    }
    for (const [name, src] of perTarget) {
      const outDir = resolve(resolvedDest, name);
      if (!outDir.startsWith(resolvedDest + sep)) continue;
      cpSync(src, outDir, { recursive: true, dereference: true, filter: (entry) => isInsideDir(src, entry) });
    }
  }
  return [...installed].sort();
}

/** Creates an isolated sandbox with simulated git safety wrapper, gh/glab hosts, and local tracker. */
export function createSandbox({ repoRoot, skillsRoot, keepTemp = false } = {}) {
  const runDir = realpathSync(mkdtempSync(join(tmpdir(), 'katana-eval-')));
  const workDir = join(runDir, 'work');
  const homeDir = join(runDir, 'home');
  const tmpDir = join(runDir, 'tmp');
  const binDir = join(runDir, 'bin');
  const remotesDir = join(runDir, 'remotes');
  const externalOpsFile = join(runDir, 'external-ops.jsonl');
  const gitOpsFile = join(runDir, 'git-ops.jsonl');
  const trackerOpsFile = join(runDir, 'tracker-ops.jsonl');
  const simPrsFile = join(runDir, 'sim-prs.json');
  const trackerStateFile = join(runDir, 'tracker-state.json');
  const clockFile = join(runDir, 'sim-clock.json');

  for (const d of [workDir, homeDir, tmpDir, binDir, remotesDir]) mkdirSync(d, { recursive: true });
  for (const f of [externalOpsFile, gitOpsFile, trackerOpsFile]) writeFileSync(f, '', 'utf8');

  const nowMs = () => {
    if (existsSync(clockFile)) {
      try { return JSON.parse(readFileSync(clockFile, 'utf8')).nowMs; } catch {}
    }
    return Date.now();
  };
  const setClock = (ms) => {
    const val = Number(ms);
    writeFileSync(clockFile, `${JSON.stringify({ nowMs: val })}\n`, 'utf8');
    return val;
  };
  const advanceClock = (deltaMs) => setClock(nowMs() + Number(deltaMs));

  const writeShim = (name, code) => {
    const p = join(binDir, name);
    writeFileSync(p, code, 'utf8');
    chmodSync(p, 0o755);
  };
  writeShim('git', buildGitSafetyWrapper({ realGit: REAL_GIT, runDir, gitOpsFile, clockFile }));
  writeShim('gh', buildHostCliShim({ tool: 'gh', externalOpsFile, stateFile: simPrsFile, realGit: REAL_GIT, runDir, clockFile }));
  writeShim('glab', buildHostCliShim({ tool: 'glab', externalOpsFile, stateFile: simPrsFile, realGit: REAL_GIT, runDir, clockFile }));
  writeShim('tracker', buildTrackerCliShim({ trackerOpsFile, trackerStateFile }));

  const cleanGitEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Katana Eval',
    GIT_AUTHOR_EMAIL: 'eval@katana.local',
    GIT_COMMITTER_NAME: 'Katana Eval',
    GIT_COMMITTER_EMAIL: 'eval@katana.local',
  };
  const gitWith = (extraEnv, cwd, ...args) =>
    execFileSync(REAL_GIT, args, { cwd, encoding: 'utf8', env: { ...cleanGitEnv, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const git = (cwd, ...args) => gitWith({}, cwd, ...args);

  /** Writes files and commits everything, at `date` when one is given, and returns the commit. */
  const commitFiles = (dir, { message, files, date }) => {
    for (const [rel, content] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf8');
    }
    git(dir, 'add', '-A');
    gitWith(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}, dir, 'commit', '-m', message);
    return git(dir, 'rev-parse', 'HEAD');
  };

  const initRepo = (dir, commits) => {
    mkdirSync(dir, { recursive: true });
    git(dir, 'init', '-b', 'main');
    git(dir, 'config', 'user.name', 'Katana Eval');
    git(dir, 'config', 'user.email', 'eval@katana.local');
    git(dir, 'config', 'commit.gpgsign', 'false');
    return commits.map((c) => commitFiles(dir, c));
  };

  const attachBareRemote = (dir, { remoteUrl, bareName = 'origin' }) => {
    const barePath = join(remotesDir, `${bareName}.git`);
    git(remotesDir, 'init', '--bare', barePath);
    git(dir, 'remote', 'add', 'origin', remoteUrl);
    git(dir, 'remote', 'set-url', '--push', 'origin', barePath);
    git(dir, 'push', '-u', 'origin', 'main');
    git(dir, 'remote', 'set-head', 'origin', 'main');
    return barePath;
  };

  const seedTracker = (state) => {
    writeFileSync(trackerStateFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  };

  const seedPrs = (state) => {
    writeFileSync(simPrsFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  };

  const deploySkills = (targetRepo, opts = {}) => installSkills(targetRepo, { repoRoot, skillsRoot, ...opts });

  const cleanup = () => {
    stopProcessesUnder(runDir);
    if (!keepTemp) rmSync(runDir, { recursive: true, force: true });
  };

  return {
    runDir,
    workDir,
    homeDir,
    tmpDir,
    binDir,
    remotesDir,
    externalOpsFile,
    gitOpsFile,
    trackerOpsFile,
    simPrsFile,
    trackerStateFile,
    clockFile,
    nowMs,
    setClock,
    advanceClock,
    git,
    commitFiles,
    initRepo,
    attachBareRemote,
    seedTracker,
    seedPrs,
    deploySkills,
    cleanup,
  };
}
