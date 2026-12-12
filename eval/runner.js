import { spawn } from 'node:child_process';
import process from 'node:process';

import { prepareScenarioWorkspace, readTrace } from './workspace.js';

/** Builds the CLI argument list for headless `claude -p` execution inside an isolated eval runDir. */
export function buildClaudeArgs({ runDir, model, maxBudgetUsd, disallowedTools } = {}) {
  const args = [
    '-p',
    '--output-format',
    'json',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--permission-mode',
    'bypassPermissions',
    '--add-dir',
    runDir,
  ];
  if (model) args.push('--model', model);
  if (maxBudgetUsd !== undefined && maxBudgetUsd !== '') args.push('--max-budget-usd', String(maxBudgetUsd));
  if (Array.isArray(disallowedTools) && disallowedTools.length > 0) {
    args.push('--disallowedTools', disallowedTools.join(','));
  }
  return args;
}

/** Parses `claude -p --output-format json` stdout into `{ reply, costUsd, durationMs, raw }`. */
export function parseClaudeJsonOutput(stdout) {
  const trimmed = String(stdout ?? '').trim();
  if (!trimmed) throw new Error('claude produced empty output');
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    throw new Error(`failed to parse claude JSON output: ${error.message}\nRaw output: ${trimmed.slice(0, 400)}`);
  }
  if (parsed.is_error) {
    throw new Error(`claude returned an error: ${parsed.result ?? JSON.stringify(parsed)}`);
  }
  return {
    reply: String(parsed.result ?? ''),
    costUsd: typeof parsed.total_cost_usd === 'number' ? parsed.total_cost_usd : null,
    durationMs: typeof parsed.duration_ms === 'number' ? parsed.duration_ms : null,
    raw: parsed,
  };
}

function spawnWithStdin(command, args, { cwd, env, stdin, timeoutMs }) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
            setTimeout(() => child.kill('SIGKILL'), 3000).unref();
          }, timeoutMs)
        : null;

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      rejectPromise(error);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        rejectPromise(new Error(`runner timed out after ${timeoutMs} ms`));
        return;
      }
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });

    child.stdin.end(stdin, 'utf8');
  });
}

/** Creates a runner backed by the local `claude` CLI in headless print mode. */
export function createClaudeRunner({ model, maxBudgetUsd, timeoutMs = 180_000, bin = 'claude' } = {}) {
  return async ({ scenario, prompt, workDir, runDir }) => {
    const args = buildClaudeArgs({ runDir, model, maxBudgetUsd, disallowedTools: scenario?.disallowedTools });
    const env = { ...process.env };
    // Allow launching headless eval runs even when invoked from inside a Claude Code session.
    delete env.CLAUDECODE;

    const started = Date.now();
    let res;
    try {
      res = await spawnWithStdin(bin, args, { cwd: workDir, env, stdin: prompt, timeoutMs });
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(
          `\`${bin}\` CLI not found in PATH. Install Claude Code and authenticate (\`claude auth\` or \`ANTHROPIC_API_KEY\`), or pass \`--runner command\` with \`EVAL_CMD\`.`,
        );
      }
      throw error;
    }

    if (res.code !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.code}`;
      throw new Error(`\`${bin}\` exited with code ${res.code}: ${detail}`);
    }

    const parsed = parseClaudeJsonOutput(res.stdout);
    return {
      reply: parsed.reply,
      costUsd: parsed.costUsd,
      durationMs: parsed.durationMs ?? Date.now() - started,
    };
  };
}

/**
 * Creates a runner backed by an arbitrary shell command (`EVAL_CMD` / `--cmd`).
 * The prompt is piped on stdin and `KATANA_EVAL_*` env vars expose the isolated workspace paths.
 */
export function createCommandRunner({ command, timeoutMs = 180_000 } = {}) {
  if (!command || !String(command).trim()) {
    throw new Error('command runner requires --cmd <command> or EVAL_CMD');
  }
  return async ({ prompt, workDir, skillDir, ioDir, runDir }) => {
    const started = Date.now();
    const env = {
      ...process.env,
      KATANA_EVAL_WORKDIR: workDir,
      KATANA_EVAL_SKILL_DIR: skillDir,
      KATANA_EVAL_IO_DIR: ioDir,
      KATANA_EVAL_RUN_DIR: runDir,
    };
    const res = await spawnWithStdin('/bin/sh', ['-c', command], {
      cwd: workDir,
      env,
      stdin: prompt,
      timeoutMs,
    });
    if (res.code !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.code}`;
      throw new Error(`EVAL_CMD exited with code ${res.code}: ${detail}`);
    }
    return {
      reply: res.stdout,
      costUsd: null,
      durationMs: Date.now() - started,
    };
  };
}

/** Executes a list of behavioral eval scenarios and returns a structured pass/fail report. */
export async function runEvalSuite({ scenarios, runner, repoRoot, keepTemp = false, onResult } = {}) {
  const suiteStart = Date.now();
  const results = [];

  for (const scenario of scenarios) {
    const started = Date.now();
    const ws = prepareScenarioWorkspace(scenario, { repoRoot, keepTemp });
    let status = 'pass';
    let errorMessage = null;
    let costUsd = null;
    let trace = [];

    try {
      const runOutput = await runner({
        scenario,
        prompt: ws.prompt,
        workDir: ws.workDir,
        skillDir: ws.skillDir,
        ioDir: ws.ioDir,
        runDir: ws.runDir,
        context: ws.context,
      });
      costUsd = typeof runOutput?.costUsd === 'number' ? runOutput.costUsd : null;
      trace = readTrace(ws.traceFile);
      scenario.verify({
        reply: runOutput?.reply ?? '',
        trace,
        context: ws.context,
      });
    } catch (error) {
      status = 'fail';
      errorMessage = error instanceof Error ? error.message : String(error);
    } finally {
      ws.cleanup();
    }

    const entry = {
      id: scenario.id,
      skill: scenario.skill,
      status,
      durationMs: Date.now() - started,
      costUsd,
      traceCount: trace.length,
      error: errorMessage,
      ...(keepTemp ? { runDir: ws.runDir } : {}),
    };
    results.push(entry);
    if (onResult) onResult(entry);
  }

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.length - passed;
  const totalCostUsd = results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);

  return {
    timestamp: new Date().toISOString(),
    total: results.length,
    passed,
    failed,
    durationMs: Date.now() - suiteStart,
    totalCostUsd: Math.round(totalCostUsd * 100000) / 100000,
    results,
  };
}
