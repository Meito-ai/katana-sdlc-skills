#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { createAgentRunner, DEFAULT_TIMEOUT_MS, runScenario } from './runner.js';
import { getScenario, SCENARIOS } from './scenarios.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));

const USAGE = `Usage: npm run eval -- [scenario-name ...] [options]

Runs all optional Katana eval scenarios on demand, or specific scenarios by name,
against fresh isolated fixtures with installed skills and simulated external services.

Options:
  --list                     List the scenarios without invoking any model
  --scenario <name[,name]>   Run specific scenario(s) by name (same as positional names)
  --runner <claude|codex|command>
                             Agent CLI backend (default: $EVAL_RUNNER or "claude")
  --model <model>            Optional model ID passed to the agent CLI (default: $EVAL_MODEL)
  --cmd <shell command>      Shell command when --runner command (default: $EVAL_CMD)
  --timeout <ms>             Per-turn timeout in ms (default: $EVAL_TIMEOUT_MS or ${DEFAULT_TIMEOUT_MS})
  --keep-temp                Keep isolated temporary workspace directories for inspection
  --json                     Emit machine-readable JSON output
  --report <path>            Write full JSON report to <path>
  -h, --help                 Show this help
`;

export function parseArgs(argv, env = process.env) {
  const opts = {
    names: [],
    list: false,
    runner: env.EVAL_RUNNER || 'claude',
    model: env.EVAL_MODEL || undefined,
    cmd: env.EVAL_CMD || undefined,
    timeoutMs: env.EVAL_TIMEOUT_MS ? Number(env.EVAL_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS,
    keepTemp: false,
    json: false,
    report: undefined,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') { opts.help = true; continue; }
    if (arg === '--list') { opts.list = true; continue; }
    if (arg === '--keep-temp') { opts.keepTemp = true; continue; }
    if (arg === '--json') { opts.json = true; continue; }
    if (!arg.startsWith('-')) {
      opts.names.push(...arg.split(',').map((s) => s.trim()).filter(Boolean));
      continue;
    }
    if (!['--scenario', '--runner', '--model', '--cmd', '--timeout', '--report'].includes(arg)) {
      throw new Error(`Unknown option: ${arg}`);
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('-')) throw new Error(`Option ${arg} requires a value`);
    if (arg === '--scenario') {
      opts.names.push(...next.split(',').map((s) => s.trim()).filter(Boolean));
      i += 1;
    } else if (arg === '--runner') { opts.runner = next; i += 1; }
    else if (arg === '--model') { opts.model = next; i += 1; }
    else if (arg === '--cmd') { opts.cmd = next; i += 1; }
    else if (arg === '--timeout') {
      opts.timeoutMs = Number(next);
      if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) throw new Error(`Invalid --timeout: ${next}`);
      i += 1;
    } else if (arg === '--report') { opts.report = next; i += 1; }
  }
  return opts;
}

export async function main(
  argv,
  {
    env = process.env,
    stdout = (s) => process.stdout.write(s),
    stderr = (s) => process.stderr.write(s),
    repoRoot = REPO_ROOT,
  } = {},
) {
  let opts;
  try {
    opts = parseArgs(argv, env);
  } catch (err) {
    stderr(`${err.message}\n\n${USAGE}`);
    return 1;
  }

  if (opts.help) {
    stdout(USAGE);
    return 0;
  }

  if (opts.list) {
    for (const s of SCENARIOS) stdout(`${s.id} — ${s.description}\n`);
    return 0;
  }

  const selected = [];
  if (opts.names.length === 0) {
    selected.push(...SCENARIOS);
  } else {
    for (const name of opts.names) {
      const s = getScenario(name);
      if (!s) {
        stderr(`Unknown scenario "${name}". Available: ${SCENARIOS.map((x) => x.id).join(', ')}\n`);
        return 1;
      }
      if (!selected.includes(s)) selected.push(s);
    }
  }

  let agentRunner;
  try {
    agentRunner = createAgentRunner({
      runner: opts.runner,
      model: opts.model,
      cmd: opts.cmd,
      timeoutMs: opts.timeoutMs,
    });
  } catch (err) {
    stderr(`${err.message}\n`);
    return 1;
  }

  const results = [];
  for (const scenario of selected) {
    const res = await runScenario(scenario, { repoRoot, agentRunner, keepTemp: opts.keepTemp });
    results.push(res);
    if (!opts.json) {
      const secs = (res.elapsedMs / 1000).toFixed(1);
      const tok = res.usage ? ` tokens(in:${res.usage.inputTokens},out:${res.usage.outputTokens})` : '';
      stdout(`[${res.status.toUpperCase()}] ${res.id} (${secs}s${tok})\n`);
      if (res.error) stdout(`  error: ${res.error}\n`);
      for (const c of res.checks) {
        stdout(`  ${c.pass ? '✓' : '✗'} ${c.name}: ${c.detail}\n`);
      }
    }
  }

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.length - passed;
  const report = {
    status: failed === 0 ? 'pass' : 'fail',
    runner: opts.runner,
    model: opts.model ?? null,
    total: results.length,
    passed,
    failed,
    results,
  };

  if (opts.report) {
    const abs = resolve(opts.report);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  if (opts.json) {
    stdout(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    stdout(`\nSummary: ${passed}/${results.length} passed, ${failed} failed.\n`);
  }

  return failed === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err instanceof Error ? err.message : String(err)); process.exit(1); },
  );
}
