#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { createClaudeRunner, createCommandRunner, runEvalSuite } from './runner.js';
import { filterScenarios, SCENARIOS } from './scenarios.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const ATOMIC_SKILL_PATH = /^src\/skills\/sdlc\/atomic\/([^/]+)\//;

const USAGE = `Usage: npm run eval -- [options]

Opt-in behavioral eval harness for katana headless SDLC skills.
Runs real models against fixture inputs and asserts external behavioral contracts.

Options:
  --skill <name[,name]>      Filter scenarios by skill (repeatable)
  --scenario <id[,id]>       Filter scenarios by id or substring (repeatable)
  --changed-since <ref>      Run only scenarios for skills/fixtures changed since git <ref> (skips with exit 0 if none)
  --model <model>            Model name/alias for runner (default: $EVAL_MODEL)
  --runner <claude|command>  Runner backend (default: $EVAL_RUNNER or "claude")
  --cmd <shell command>      Shell command when --runner command (default: $EVAL_CMD)
  --timeout <ms>             Per-scenario timeout in ms (default: $EVAL_TIMEOUT_MS or 180000)
  --max-budget-usd <amount>  Per-scenario budget cap for claude (default: $EVAL_MAX_BUDGET_USD)
  --list                     List matching scenarios without invoking any LLM
  --json                     Print machine-readable JSON report to stdout
  --report <path>            Write full JSON report to <path>
  --keep-temp                Keep temporary scenario workspaces for inspection
  -h, --help                 Show this help
`;

function splitList(value) {
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Parses CLI flags with environment-variable defaults. */
export function parseCliArgs(argv, env = process.env) {
  const options = {
    skills: [],
    scenarios: [],
    changedSince: undefined,
    model: env.EVAL_MODEL || undefined,
    runner: env.EVAL_RUNNER || 'claude',
    cmd: env.EVAL_CMD || undefined,
    timeoutMs: env.EVAL_TIMEOUT_MS ? Number(env.EVAL_TIMEOUT_MS) : 180_000,
    maxBudgetUsd: env.EVAL_MAX_BUDGET_USD || undefined,
    list: false,
    json: false,
    reportPath: undefined,
    keepTemp: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--list') {
      options.list = true;
      continue;
    }
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--keep-temp') {
      options.keepTemp = true;
      continue;
    }

    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Option ${arg} requires a value`);
    }

    if (arg === '--skill') {
      options.skills.push(...splitList(next));
      i += 1;
    } else if (arg === '--scenario') {
      options.scenarios.push(...splitList(next));
      i += 1;
    } else if (arg === '--changed-since') {
      options.changedSince = next;
      i += 1;
    } else if (arg === '--model') {
      options.model = next;
      i += 1;
    } else if (arg === '--runner') {
      options.runner = next;
      i += 1;
    } else if (arg === '--cmd') {
      options.cmd = next;
      i += 1;
    } else if (arg === '--timeout') {
      options.timeoutMs = Number(next);
      if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
        throw new Error(`--timeout must be a positive number of milliseconds, got "${next}"`);
      }
      i += 1;
    } else if (arg === '--max-budget-usd') {
      options.maxBudgetUsd = next;
      i += 1;
    } else if (arg === '--report') {
      options.reportPath = next;
      i += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

/** Collects repo-relative posix paths changed since `ref` (committed, staged, unstaged, or untracked). */
export function getChangedFilesSince(repoRoot, ref) {
  const git = (args) =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git(['rev-parse', '--verify', `${ref}^{commit}`]);
  } catch {
    throw new Error(`Failed to resolve git ref "${ref}"`);
  }

  const lines = [
    ...git(['diff', '--name-only', `${ref}...HEAD`]).split('\n'),
    ...git(['diff', '--name-only', 'HEAD']).split('\n'),
    ...git(['ls-files', '--others', '--exclude-standard']).split('\n'),
  ];
  return [...new Set(lines.map((line) => line.trim().replaceAll('\\', '/')).filter(Boolean))];
}

/** Selects scenarios whose owning atomic skill or wired fixture files appear in `changedFiles`. */
export function selectScenariosForChangedFiles(scenarios, changedFiles) {
  const changedSkills = new Set();
  const changedPaths = new Set();

  for (const raw of changedFiles) {
    const file = String(raw).trim().replaceAll('\\', '/');
    if (!file) continue;
    changedPaths.add(file);
    const skillMatch = ATOMIC_SKILL_PATH.exec(file);
    if (skillMatch) changedSkills.add(skillMatch[1]);
  }

  return scenarios.filter(
    (scenario) =>
      changedSkills.has(scenario.skill) ||
      (scenario.fixtures ?? []).some((fixture) => changedPaths.has(fixture)),
  );
}

function defaultRunnerFactory(options) {
  if (options.runner === 'claude') {
    return createClaudeRunner({
      model: options.model,
      maxBudgetUsd: options.maxBudgetUsd,
      timeoutMs: options.timeoutMs,
    });
  }
  if (options.runner === 'command') {
    return createCommandRunner({
      command: options.cmd,
      timeoutMs: options.timeoutMs,
    });
  }
  throw new Error(`Unknown runner "${options.runner}". Expected "claude" or "command".`);
}

function formatLine(entry) {
  const tag = entry.status === 'pass' ? 'PASS' : 'FAIL';
  const secs = (entry.durationMs / 1000).toFixed(1);
  const cost = entry.costUsd !== null ? ` $${entry.costUsd.toFixed(4)}` : '';
  const base = `[${tag}] ${entry.id} (${secs}s${cost})`;
  return entry.error ? `${base}\n       ${entry.error}` : base;
}

function writeReportFile(reportPath, payload) {
  const absReport = resolve(reportPath);
  mkdirSync(dirname(absReport), { recursive: true });
  writeFileSync(absReport, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

export async function main(
  argv,
  {
    env = process.env,
    stdout = (chunk) => process.stdout.write(chunk),
    stderr = (chunk) => process.stderr.write(chunk),
    runnerFactory = defaultRunnerFactory,
    repoRoot = REPO_ROOT,
  } = {},
) {
  let options;
  try {
    options = parseCliArgs(argv, env);
  } catch (error) {
    stderr(`${error.message}\n\n${USAGE}`);
    return 1;
  }

  if (options.help) {
    stdout(USAGE);
    return 0;
  }

  let pool = SCENARIOS;
  if (options.changedSince) {
    let changedFiles;
    try {
      changedFiles = getChangedFilesSince(repoRoot, options.changedSince);
    } catch (error) {
      stderr(`${error.message}\n`);
      return 1;
    }
    pool = selectScenariosForChangedFiles(pool, changedFiles);
  }

  const selected = filterScenarios(pool, {
    skills: options.skills,
    scenarios: options.scenarios,
  });

  if (selected.length === 0) {
    if (options.changedSince) {
      const reason = `No evaluated skills changed since ${options.changedSince}; skipping behavioral evals.`;
      const skippedReport = {
        skipped: true,
        changedSince: options.changedSince,
        reason,
        total: 0,
        passed: 0,
        failed: 0,
        durationMs: 0,
        totalCostUsd: 0,
        results: [],
      };
      if (options.reportPath) writeReportFile(options.reportPath, skippedReport);
      if (options.json) stdout(`${JSON.stringify(skippedReport, null, 2)}\n`);
      else stdout(`${reason}\n`);
      return 0;
    }
    stderr('No eval scenarios matched the given filters.\n');
    return 1;
  }

  if (options.list) {
    for (const scenario of selected) {
      stdout(`${scenario.id} — ${scenario.description}\n`);
    }
    return 0;
  }

  let runner;
  try {
    runner = runnerFactory(options);
  } catch (error) {
    stderr(`${error.message}\n`);
    return 1;
  }

  if (!options.json) {
    stdout(`Running ${selected.length} behavioral eval scenario(s) via ${options.runner}${options.model ? ` (${options.model})` : ''}...\n`);
  }

  const report = await runEvalSuite({
    scenarios: selected,
    runner,
    repoRoot,
    keepTemp: options.keepTemp,
    onResult: options.json
      ? undefined
      : (entry) => {
          stdout(`${formatLine(entry)}\n`);
        },
  });

  if (options.reportPath) writeReportFile(options.reportPath, report);

  if (options.json) {
    stdout(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const secs = (report.durationMs / 1000).toFixed(1);
    const cost = report.totalCostUsd > 0 ? `, $${report.totalCostUsd.toFixed(4)}` : '';
    stdout(`\nSummary: ${report.passed}/${report.total} passed, ${report.failed} failed (${secs}s${cost})\n`);
  }

  return report.failed === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
