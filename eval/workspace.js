import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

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

child.on('error', (error) => {
  appendFileSync(
    ${JSON.stringify(traceFile)},
    JSON.stringify({ script: ${JSON.stringify(scriptName)}, args, exitCode: 1, stdout, stderr: error.message, timestamp: new Date().toISOString() }) + '\\n',
  );
  process.stderr.write(error.message + '\\n');
  process.exit(1);
});

child.on('close', (code) => {
  const exitCode = code ?? 1;
  appendFileSync(
    ${JSON.stringify(traceFile)},
    JSON.stringify({ script: ${JSON.stringify(scriptName)}, args, exitCode, stdout, stderr, timestamp: new Date().toISOString() }) + '\\n',
  );
  process.exit(exitCode);
});
`;
}

/**
 * Prepares an isolated temp workspace for a single eval scenario:
 * - copies the skill directory into `<runDir>/skill` and wraps any `scripts/*.mjs` with a transparent tracer
 * - creates `<runDir>/work` (agent cwd) and `<runDir>/io` (external input/output files outside any git repo)
 * - runs `scenario.setup` and returns `{ runDir, workDir, ioDir, skillDir, traceFile, prompt, context, cleanup }`
 */
export function prepareScenarioWorkspace(scenario, { repoRoot, keepTemp = false }) {
  const sourceSkillDir = resolve(repoRoot, 'src/skills/sdlc/atomic', scenario.skill);
  if (!existsSync(join(sourceSkillDir, 'SKILL.md'))) {
    throw new Error(`Skill "${scenario.skill}" not found at ${sourceSkillDir}`);
  }

  const runDir = mkdtempSync(join(tmpdir(), 'katana-eval-'));
  const skillDir = join(runDir, 'skill');
  const workDir = join(runDir, 'work');
  const ioDir = join(runDir, 'io');
  const traceFile = join(runDir, 'trace.jsonl');

  mkdirSync(workDir, { recursive: true });
  mkdirSync(ioDir, { recursive: true });
  cpSync(sourceSkillDir, skillDir, { recursive: true });

  const sourceScriptsDir = join(sourceSkillDir, 'scripts');
  if (existsSync(sourceScriptsDir)) {
    for (const file of readdirSync(sourceScriptsDir)) {
      if (!file.endsWith('.mjs')) continue;
      const realScriptPath = join(sourceScriptsDir, file);
      const wrappedPath = join(skillDir, 'scripts', file);
      writeFileSync(wrappedPath, buildTracingWrapper({ scriptName: file, realScriptPath, traceFile }), 'utf8');
      chmodSync(wrappedPath, 0o755);
    }
  }

  const { prompt, context = {} } = scenario.setup({
    workDir,
    ioDir,
    skillDir,
    repoRoot: resolve(repoRoot),
    runDir,
  });

  const cleanup = () => {
    if (!keepTemp) rmSync(runDir, { recursive: true, force: true });
  };

  return { runDir, workDir, ioDir, skillDir, traceFile, prompt, context, cleanup };
}

/** Reads every recorded script CLI invocation from `traceFile`. */
export function readTrace(traceFile) {
  if (!existsSync(traceFile)) return [];
  return readFileSync(traceFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

/** Initializes a clean temporary git repository with the given commit sequence and returns their SHAs. */
export function initTempGitRepo(workDir, commits) {
  const git = (args) =>
    execFileSync('git', args, {
      cwd: workDir,
      encoding: 'utf8',
      env: {
        ...process.env,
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
