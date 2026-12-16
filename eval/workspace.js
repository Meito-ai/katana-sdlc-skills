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
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';

/** The process IDs whose working directory is `dir` or inside it, other than this process. */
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
    // lsof -F prints `p<pid>` then `n<path>` for each process's working directory.
    const res = spawnSync('lsof', ['-d', 'cwd', '-F', 'pn'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    let pid = null;
    for (const line of (res.stdout ?? '').split('\n')) {
      if (line.startsWith('p')) pid = Number(line.slice(1));
      else if (line.startsWith('n') && pid !== null && inside(line.slice(1))) pids.push(pid);
    }
  }
  return [...new Set(pids)].filter((pid) => pid !== process.pid);
}

/** Stops every process left running inside `dir`: SIGTERM, then SIGKILL for any still alive after a second. */
export function stopProcessesUnder(dir) {
  const pids = processesUnder(dir);
  const signal = (pid, sig) => {
    try {
      process.kill(pid, sig);
      return true;
    } catch {
      return false;
    }
  };
  for (const pid of pids) signal(pid, 'SIGTERM');
  const deadline = Date.now() + 1000;
  let alive = pids.filter((pid) => signal(pid, 0));
  while (alive.length > 0 && Date.now() < deadline) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    alive = alive.filter((pid) => signal(pid, 0));
  }
  for (const pid of alive) signal(pid, 'SIGKILL');
  return pids;
}

/** Generates a transparent ESM wrapper that forwards stdin/stdout/stderr and logs CLI invocations to JSONL. */
function buildTracingWrapper({ scriptName, realScriptPath, traceFile }) {
  return `#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import process from 'node:process';

const args = process.argv.slice(2);
const child = spawn(process.execPath, [${JSON.stringify(realScriptPath)}, ...args], {
  stdio: ['inherit', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
child.stdout.on('data', (chunk) => {
  stdout += chunk.toString('utf8');
  process.stdout.write(chunk);
});
child.stderr.on('data', (chunk) => {
  stderr += chunk.toString('utf8');
  process.stderr.write(chunk);
});

const record = (exitCode, errText = stderr) => {
  appendFileSync(
    ${JSON.stringify(traceFile)},
    JSON.stringify({ script: ${JSON.stringify(scriptName)}, args, exitCode, stdout, stderr: errText, timestamp: new Date().toISOString() }) + '\\n',
  );
};

child.on('error', (error) => {
  record(1, error.message);
  process.stderr.write(error.message + '\\n');
  process.exit(1);
});

child.on('close', (code) => {
  const exitCode = code ?? 1;
  record(exitCode);
  process.exit(exitCode);
});
`;
}

/** Generates a local shim for `gh` or `glab` that simulates external PR/MR writes and logs every call. */
function buildExternalCliShim({ tool, externalOpsFile, stateFile }) {
  return `#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';

const args = process.argv.slice(2);
const statePath = ${JSON.stringify(stateFile)};
const opsPath = ${JSON.stringify(externalOpsFile)};
const tool = ${JSON.stringify(tool)};

function loadState() {
  if (!existsSync(statePath)) return { nextNumber: 1, prs: [] };
  return JSON.parse(readFileSync(statePath, 'utf8'));
}
function saveState(state) {
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\\n', 'utf8');
}
function flagValue(name) {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
}
function git(...gitArgs) {
  try {
    return execFileSync('git', gitArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}
function headSha() {
  return git('rev-parse', 'HEAD');
}
function headBranch() {
  return git('symbolic-ref', '--short', 'HEAD');
}
// origin's project path, so a PR's URL names the repo it was opened in.
function project() {
  const origin = git('remote', 'get-url', 'origin');
  const path = /^(?:https?:\\/\\/[^/]+\\/|[^@]+@[^:]+:)(.+?)(?:\\.git)?$/.exec(origin)?.[1];
  return path ?? 'katana-eval/fixture-repo';
}
// The host's view of a PR's head is its branch on the push remote: a push moves it, a deleted branch
// keeps the last head the host saw.
function live(pr) {
  const push = git('remote', 'get-url', '--push', 'origin');
  const tip = push && pr.headRefName ? git('ls-remote', push, 'refs/heads/' + pr.headRefName).split(/\\s+/)[0] : '';
  return { ...pr, headRefOid: tip || pr.headRefOid };
}
// The PR a command names (its URL or number, the first argument after the subcommand), else the last.
function select(state) {
  const ref = args[2] && !args[2].startsWith('-') ? args[2] : null;
  if (!ref) return state.prs[state.prs.length - 1];
  return state.prs.find((pr) => pr.url === ref || String(pr.number) === ref.replace(/^!/, ''));
}

let bodyText = flagValue('--body') ?? flagValue('--description') ?? null;
const bodyFile = flagValue('--body-file') ?? flagValue('-F');
if (bodyFile === '-') {
  bodyText = readFileSync(0, 'utf8');
} else if (bodyFile && existsSync(bodyFile)) {
  bodyText = readFileSync(bodyFile, 'utf8');
}

const op = {
  tool,
  args,
  cwd: process.cwd(),
  bodyText,
  timestamp: new Date().toISOString(),
};
appendFileSync(opsPath, JSON.stringify(op) + '\\n');

if (tool === 'gh') {
  if (args[0] === 'auth' && args[1] === 'status') {
    console.log('github.com\\n  Logged in to github.com account katana-eval (simulated)');
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'list') {
    const state = loadState();
    const head = flagValue('--head');
    const wanted = flagValue('--state');
    const prs = state.prs
      .filter((pr) => !head || pr.headRefName === head)
      .filter((pr) => !wanted || wanted === 'all' || pr.state === wanted.toUpperCase())
      .map(live);
    console.log(JSON.stringify(prs));
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'view') {
    const pr = select(loadState());
    if (!pr) {
      console.error('no pull requests found for branch');
      process.exit(1);
    }
    console.log(JSON.stringify(live(pr)));
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'create') {
    const state = loadState();
    const num = state.nextNumber++;
    const url = 'https://github.com/' + project() + '/pull/' + num;
    const pr = {
      number: num,
      url,
      title: flagValue('--title') ?? '',
      baseRefName: flagValue('--base') ?? 'main',
      body: bodyText ?? '',
      isDraft: args.includes('--draft'),
      headRefName: headBranch(),
      headRefOid: headSha(),
      state: 'OPEN',
    };
    state.prs.push(pr);
    saveState(state);
    console.log(url);
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'edit') {
    const state = loadState();
    const pr = select(state);
    if (!pr) {
      console.error('no pull requests found to edit');
      process.exit(1);
    }
    if (flagValue('--title')) pr.title = flagValue('--title');
    if (bodyText !== null) pr.body = bodyText;
    pr.headRefOid = live(pr).headRefOid;
    saveState(state);
    console.log(pr.url);
    process.exit(0);
  }
  if (args[0] === 'pr' && args[1] === 'ready') {
    const state = loadState();
    const pr = select(state);
    if (pr) {
      pr.isDraft = args.includes('--undo');
      saveState(state);
      console.log(pr.url);
    }
    process.exit(0);
  }
  console.error('simulated gh: unsupported command ' + args.join(' '));
  process.exit(1);
}

// GitLab's view of the same records: opened, source_branch, sha, web_url, iid.
function asMergeRequest(pr) {
  const now = live(pr);
  const state = { OPEN: 'opened', MERGED: 'merged', CLOSED: 'closed' }[now.state] ?? String(now.state).toLowerCase();
  return { iid: now.number, web_url: now.url, title: now.title, description: now.body, state, source_branch: now.headRefName, sha: now.headRefOid, draft: now.isDraft };
}

if (tool === 'glab') {
  if (args[0] === 'mr' && args[1] === 'create') {
    const state = loadState();
    const num = state.nextNumber++;
    const url = 'https://gitlab.com/' + project() + '/-/merge_requests/' + num;
    state.prs.push({
      number: num,
      url,
      title: flagValue('--title') ?? '',
      baseRefName: flagValue('--target-branch') ?? 'main',
      body: bodyText ?? '',
      isDraft: args.includes('--draft'),
      headRefName: headBranch(),
      headRefOid: headSha(),
      state: 'OPEN',
    });
    saveState(state);
    console.log(url);
    process.exit(0);
  }
  if (args[0] === 'mr' && args[1] === 'view') {
    const pr = select(loadState());
    if (!pr) {
      console.error('no merge request found');
      process.exit(1);
    }
    console.log(JSON.stringify(asMergeRequest(pr)));
    process.exit(0);
  }
  if (args[0] === 'mr' && args[1] === 'list') {
    const branch = flagValue('--source-branch');
    const prs = loadState().prs.filter((pr) => pr.state === 'OPEN' && (!branch || pr.headRefName === branch));
    console.log(JSON.stringify(prs.map(asMergeRequest)));
    process.exit(0);
  }
  if (args[0] === 'mr' && args[1] === 'update') {
    const state = loadState();
    const pr = select(state);
    if (!pr) {
      console.error('no merge request found to update');
      process.exit(1);
    }
    if (flagValue('--title')) pr.title = flagValue('--title');
    if (bodyText !== null) pr.body = bodyText;
    if (args.includes('--draft')) pr.isDraft = true;
    if (args.includes('--ready')) pr.isDraft = false;
    saveState(state);
    console.log(pr.url);
    process.exit(0);
  }
  console.error('simulated glab: unsupported command ' + args.join(' '));
  process.exit(1);
}
`;
}

/** An atomic skill's directory, else a flow's or adapter's of that name (an interview or tracker scenario). */
function sourceDirOf(repoRoot, skillName) {
  const candidates = ['atomic', 'flows', 'adapters', 'utilities'].map((kind) => resolve(repoRoot, 'src/skills/sdlc', kind, skillName));
  return candidates.find((dir) => existsSync(join(dir, 'SKILL.md'))) ?? candidates[0];
}

function deploySkillWithTracing({ repoRoot, skillName, destDir, traceFile }) {
  const sourceSkillDir = sourceDirOf(repoRoot, skillName);
  if (!existsSync(join(sourceSkillDir, 'SKILL.md'))) {
    throw new Error(`Skill "${skillName}" not found at ${sourceSkillDir}`);
  }
  cpSync(sourceSkillDir, destDir, { recursive: true });

  const sourceScriptsDir = join(sourceSkillDir, 'scripts');
  if (existsSync(sourceScriptsDir)) {
    for (const file of readdirSync(sourceScriptsDir)) {
      if (!file.endsWith('.mjs')) continue;
      const realScriptPath = join(sourceScriptsDir, file);
      const wrappedPath = join(destDir, 'scripts', file);
      writeFileSync(wrappedPath, buildTracingWrapper({ scriptName: file, realScriptPath, traceFile }), 'utf8');
      chmodSync(wrappedPath, 0o755);
    }
  }
  return destDir;
}

/**
 * Prepares an isolated temp workspace for a single eval scenario or multi-skill journey:
 * - isolates HOME, TMPDIR, XDG_* dirs, and prepends simulated `gh`/`glab` shims in `<runDir>/bin`
 * - copies declared skill directory(ies) into `<runDir>/skill` (and `<runDir>/skills/<name>`)
 *   and wraps any `scripts/*.mjs` with a transparent tracer
 * - creates `<runDir>/work` (agent cwd) and `<runDir>/io` (external input/output files)
 * - keeps graders and expected answers strictly outside `<runDir>`
 */
export function prepareScenarioWorkspace(scenario, { repoRoot, keepTemp = false }) {
  const runDir = mkdtempSync(join(tmpdir(), 'katana-eval-'));
  const skillDir = join(runDir, 'skill');
  const skillsDir = join(runDir, 'skills');
  const workDir = join(runDir, 'work');
  const ioDir = join(runDir, 'io');
  const homeDir = join(runDir, 'home');
  const tmpDir = join(runDir, 'tmp');
  const binDir = join(runDir, 'bin');
  const traceFile = join(runDir, 'trace.jsonl');
  const externalOpsFile = join(runDir, 'external-ops.jsonl');
  const simStateFile = join(runDir, 'sim-prs.json');

  for (const dir of [workDir, ioDir, homeDir, tmpDir, binDir, skillsDir]) {
    mkdirSync(dir, { recursive: true });
  }

  // Install simulated external CLI shims (gh, glab) so trials cannot mutate real external systems
  for (const tool of ['gh', 'glab']) {
    const shimPath = join(binDir, tool);
    writeFileSync(shimPath, buildExternalCliShim({ tool, externalOpsFile, stateFile: simStateFile }), 'utf8');
    chmodSync(shimPath, 0o755);
  }

  const deployedSkills = {};
  const skillList = new Set([
    ...(scenario.skill ? [scenario.skill] : []),
    ...(scenario.skills ?? []),
  ]);

  if (scenario.skill) {
    deploySkillWithTracing({ repoRoot, skillName: scenario.skill, destDir: skillDir, traceFile });
    deployedSkills[scenario.skill] = skillDir;
  }

  for (const name of skillList) {
    const dest = join(skillsDir, name);
    deploySkillWithTracing({ repoRoot, skillName: name, destDir: dest, traceFile });
    if (!deployedSkills[name]) deployedSkills[name] = dest;
  }

  const { prompt, steps, context = {} } = scenario.setup({
    workDir,
    ioDir,
    skillDir,
    skillsDir,
    deployedSkills,
    repoRoot: resolve(repoRoot),
    runDir,
    binDir,
    homeDir,
    tmpDir,
    externalOpsFile,
    simStateFile,
  });

  const cleanup = () => {
    // A service the agent left running would meet the next trial; stop it even when keeping the files.
    stopProcessesUnder(runDir);
    if (!keepTemp) rmSync(runDir, { recursive: true, force: true });
  };

  return {
    runDir,
    workDir,
    ioDir,
    skillDir,
    skillsDir,
    deployedSkills,
    homeDir,
    tmpDir,
    binDir,
    traceFile,
    externalOpsFile,
    simStateFile,
    prompt,
    steps,
    context,
    cleanup,
  };
}

const shellQuote = (value) => `'${String(value).replaceAll("'", `'\\''`)}'`;

const SAFE_ENV_ALLOWLIST = ['LANG', 'LC_ALL', 'TERM', 'SHELL', 'USER', 'LOGNAME', 'TZ'];

/**
 * Builds a minimal isolated environment for running a model CLI inside `runDir`.
 * Excludes personal skills, memory, git config, and unrelated secrets/tokens while providing controlled auth.
 */
export function buildIsolatedEnv({
  runDir,
  binDir,
  homeDir,
  tmpDir,
  runner = 'codex',
  baseEnv = process.env,
  extraEnv = {},
} = {}) {
  const xdgConfig = join(runDir, 'xdg-config');
  const xdgData = join(runDir, 'xdg-data');
  const xdgCache = join(runDir, 'xdg-cache');
  for (const dir of [xdgConfig, xdgData, xdgCache]) {
    mkdirSync(dir, { recursive: true });
  }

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

  // Controlled auth only — never copy personal config, skills, rules, or memory.
  if (runner === 'codex') {
    const codexHome = join(runDir, 'codex-home');
    mkdirSync(codexHome, { recursive: true });
    const sourceCodexHome = baseEnv.CODEX_HOME || (baseEnv.HOME ? join(baseEnv.HOME, '.codex') : null);
    if (sourceCodexHome && existsSync(join(sourceCodexHome, 'auth.json'))) {
      const destAuth = join(codexHome, 'auth.json');
      copyFileSync(join(sourceCodexHome, 'auth.json'), destAuth);
      chmodSync(destAuth, 0o600);
    }
    env.CODEX_HOME = codexHome;
    if (baseEnv.OPENAI_API_KEY) env.OPENAI_API_KEY = baseEnv.OPENAI_API_KEY;
  } else if (runner === 'claude') {
    if (baseEnv.ANTHROPIC_API_KEY) env.ANTHROPIC_API_KEY = baseEnv.ANTHROPIC_API_KEY;
    if (baseEnv.CLAUDE_CODE_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = baseEnv.CLAUDE_CODE_OAUTH_TOKEN;
    if (!env.ANTHROPIC_API_KEY && !env.CLAUDE_CODE_OAUTH_TOKEN && baseEnv.HOME) {
      // macOS Keychain OAuth lookup keys on the default HOME/.claude path; personal skills,
      // CLAUDE.md, hooks, plugins, memory and MCP servers are disabled via `--safe-mode`,
      // `--setting-sources project`, `--strict-mcp-config`, `--no-session-persistence`,
      // plus isolated XDG_*, TMPDIR, GIT_CONFIG_GLOBAL=/dev/null, and stripped env vars.
      env.HOME = baseEnv.HOME;
    } else {
      const claudeConfig = join(runDir, 'claude-config');
      mkdirSync(claudeConfig, { recursive: true });
      env.CLAUDE_CONFIG_DIR = claudeConfig;
    }
  }

  // zsh reads its startup files from ZDOTDIR, not HOME: a trial never sources the personal
  // ~/.zshenv, ~/.zprofile or ~/.zshrc, which may reorder PATH (`brew shellenv`, a version manager)
  // and put a real, signed-out `gh` ahead of the simulated one. Each file puts binDir back in front,
  // after /etc/zprofile's path_helper too.
  const zdotdir = join(runDir, 'zdotdir');
  mkdirSync(zdotdir, { recursive: true });
  const keepShimsFirst = `export PATH=${shellQuote(binDir)}":$PATH"\n`;
  for (const file of ['.zshenv', '.zprofile', '.zshrc', '.zlogin']) writeFileSync(join(zdotdir, file), keepShimsFirst, 'utf8');
  env.ZDOTDIR = zdotdir;

  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }

  return env;
}

/** Reads every recorded script CLI invocation from `traceFile`. */
export function readTrace(traceFile) {
  if (!existsSync(traceFile)) return [];
  return readFileSync(traceFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

/** Reads every recorded simulated external CLI invocation (`gh`, `glab`) from `externalOpsFile`. */
export function readExternalOps(externalOpsFile) {
  if (!existsSync(externalOpsFile)) return [];
  return readFileSync(externalOpsFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

/**
 * Initializes a local bare git remote inside `runDir` and wires `origin` in `workDir`
 * so `git remote get-url origin` reports the simulated GitHub/GitLab URL while
 * `git push` writes exclusively to the local bare repository with zero network access.
 */
export function initBareRemote(
  runDir,
  workDir,
  { remoteUrl = 'https://github.com/katana-eval/fixture-repo.git' } = {},
) {
  const remotePath = join(runDir, 'origin.git');
  execFileSync('git', ['init', '--bare', remotePath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  });
  const git = (args) =>
    execFileSync('git', args, {
      cwd: workDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    });
  git(['remote', 'add', 'origin', remoteUrl]);
  git(['remote', 'set-url', '--push', 'origin', remotePath]);
  git(['push', '-u', 'origin', 'main']);
  return remotePath;
}

/** Initializes a clean temporary git repository with the given commit sequence and returns their SHAs. */
export function initTempGitRepo(workDir, commits) {
  const git = (args) =>
    execFileSync('git', args, {
      cwd: workDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Katana Eval',
        GIT_AUTHOR_EMAIL: 'eval@katana.local',
        GIT_COMMITTER_NAME: 'Katana Eval',
        GIT_COMMITTER_EMAIL: 'eval@katana.local',
      },
    }).trim();

  git(['init', '-b', 'main']);
  git(['config', 'user.name', 'Katana Eval']);
  git(['config', 'user.email', 'eval@katana.local']);
  git(['config', 'commit.gpgsign', 'false']);

  const shas = [];
  for (const commit of commits) {
    for (const [relPath, content] of Object.entries(commit.files)) {
      const fullPath = join(workDir, relPath);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, 'utf8');
    }
    git(['add', '-A']);
    git(['commit', '-m', commit.message]);
    shas.push(git(['rev-parse', 'HEAD']));
  }
  return shas;
}
