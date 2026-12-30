import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import { buildIsolatedEnv, createSandbox, readJsonl } from './sandbox.js';

function spawnWithStdin(command, args, { cwd, env, stdin, timeoutMs }) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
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

    child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
    child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
    child.on('error', (err) => { if (timer) clearTimeout(timer); rejectPromise(err); });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        rejectPromise(new Error(`agent timed out after ${timeoutMs} ms`));
        return;
      }
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
    child.stdin.on('error', (err) => {
      // A fast-exiting child (e.g. a command that does not read stdin) may close its pipe before flush.
      if (err.code !== 'EPIPE') {
        if (timer) clearTimeout(timer);
        rejectPromise(err);
      }
    });
    child.stdin.end(stdin, 'utf8');
  });
}

function jsonLines(stdout) {
  return String(stdout ?? '').split(/\r?\n/).filter((line) => line.trim().startsWith('{')).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

function parseClaudeOutput(stdout) {
  const events = jsonLines(stdout);
  const parsed = events.findLast((evt) => evt.type === 'result');
  if (!parsed) throw new Error('claude produced no result');
  if (parsed.is_error) throw new Error(`claude error: ${parsed.result ?? JSON.stringify(parsed)}`);
  const u = parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : null;
  const usage = u
    ? {
        inputTokens: Number(u.input_tokens ?? 0),
        cachedInputTokens: Number(u.cache_read_input_tokens ?? 0),
        cacheCreationTokens: Number(u.cache_creation_input_tokens ?? 0),
        outputTokens: Number(u.output_tokens ?? 0),
      }
    : null;
  return {
    reply: String(parsed.result ?? ''),
    sessionId: parsed.session_id ?? null,
    usage,
    trace: events
      .filter((evt) => evt.type === 'assistant')
      .flatMap((evt) => evt.message.content)
      .flatMap(({ type, text, name, input }) => (type === 'tool_use' ? [{ tool: name, input }] : type === 'text' ? [{ text }] : [])),
  };
}

function parseCodexOutput(stdout, lastMsgFile) {
  let reply = existsSync(lastMsgFile) ? readFileSync(lastMsgFile, 'utf8').trim() : '';
  let usage = null;
  const trace = [];
  for (const evt of jsonLines(stdout)) {
    if (evt.type === 'error' || evt.type === 'turn.failed') {
      throw new Error(`codex error: ${evt.message || evt.error?.message || JSON.stringify(evt)}`);
    }
    if (evt.type === 'item.completed' && evt.item?.type === 'command_execution') {
      trace.push({ tool: 'Bash', input: { command: String(evt.item.command ?? '') } });
    }
    if (evt.type === 'item.completed' && evt.item?.type === 'agent_message') {
      trace.push({ text: String(evt.item.text ?? '') });
      reply ||= String(evt.item.text ?? '').trim();
    }
    if (evt.type === 'turn.completed' && evt.usage) {
      usage = {
        inputTokens: (usage?.inputTokens ?? 0) + Number(evt.usage.input_tokens ?? 0),
        cachedInputTokens: (usage?.cachedInputTokens ?? 0) + Number(evt.usage.cached_input_tokens ?? 0),
        outputTokens: (usage?.outputTokens ?? 0) + Number(evt.usage.output_tokens ?? 0),
      };
    }
  }
  if (!reply) throw new Error('codex produced empty output');
  return { reply, sessionId: null, usage, trace };
}

function addUsage(total, next) {
  if (!next) return total;
  const out = { ...(total ?? {}) };
  for (const [k, v] of Object.entries(next)) out[k] = (out[k] ?? 0) + Number(v || 0);
  return out;
}

export const DEFAULT_TIMEOUT_MS = 1_200_000;

export function createAgentRunner({ runner = 'claude', model, cmd, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (runner === 'command') {
    if (!cmd) throw new Error('--runner command requires --cmd <shell command>');
    return async ({ prompt, cwd, sb, priorTurns }) => {
      const env = buildIsolatedEnv({
        runDir: sb.runDir, binDir: sb.binDir, homeDir: sb.homeDir, tmpDir: sb.tmpDir, runner: 'command',
        extraEnv: {
          EVAL_PROMPT: prompt,
          KATANA_EVAL_RUN_DIR: sb.runDir,
          KATANA_EVAL_WORKDIR: cwd,
          KATANA_EVAL_TURN: String(priorTurns.length + 1),
        },
      });
      const res = await spawnWithStdin('/bin/sh', ['-c', cmd], { cwd, env, stdin: prompt, timeoutMs });
      if (res.code !== 0) throw new Error(`command exited ${res.code}: ${res.stderr.trim() || res.stdout.trim()}`);
      return { reply: res.stdout.trim(), sessionId: null, usage: null };
    };
  }

  if (runner === 'claude') {
    return async ({ prompt, cwd, sb, sessionId, multiTurn }) => {
      const args = [
        '-p',
        '--output-format', 'stream-json', '--verbose',
        '--strict-mcp-config',
        '--mcp-config', '{"mcpServers":{}}',
        '--setting-sources', 'project',
        '--no-chrome',
        '--permission-mode', 'bypassPermissions',
        '--add-dir', sb.runDir,
      ];
      if (!multiTurn) args.push('--no-session-persistence');
      if (sessionId) args.push('--resume', sessionId);
      if (model) args.push('--model', model);
      const env = buildIsolatedEnv({ runDir: sb.runDir, binDir: sb.binDir, homeDir: sb.homeDir, tmpDir: sb.tmpDir, runner: 'claude' });
      const res = await spawnWithStdin('claude', args, { cwd, env, stdin: prompt, timeoutMs });
      if (res.code !== 0) throw new Error(`claude exited ${res.code}: ${res.stderr.trim() || res.stdout.trim()}`);
      return parseClaudeOutput(res.stdout);
    };
  }

  if (runner === 'codex') {
    return async ({ prompt, cwd, sb, priorTurns }) => {
      const lastMsg = join(sb.runDir, `codex-last-${Date.now()}.txt`);
      const args = [
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--ignore-rules',
        '--skip-git-repo-check',
        '--dangerously-bypass-approvals-and-sandbox',
        '--cd', cwd,
        '--add-dir', sb.runDir,
        '--json',
        '--output-last-message', lastMsg,
      ];
      if (model) args.push('--model', model);
      args.push('-');
      const fullPrompt = priorTurns.length
        ? `${priorTurns.map((t, i) => `Turn ${i + 1} user: ${t.prompt}\nTurn ${i + 1} assistant: ${t.reply}`).join('\n\n')}\n\nNext user reply:\n${prompt}`
        : prompt;
      const env = buildIsolatedEnv({ runDir: sb.runDir, binDir: sb.binDir, homeDir: sb.homeDir, tmpDir: sb.tmpDir, runner: 'codex' });
      const res = await spawnWithStdin('codex', args, { cwd, env, stdin: fullPrompt, timeoutMs });
      if (res.code !== 0) throw new Error(`codex exited ${res.code}: ${res.stderr.trim() || res.stdout.trim()}`);
      return parseCodexOutput(res.stdout, lastMsg);
    };
  }

  throw new Error(`Unknown runner "${runner}". Expected claude, codex, or command.`);
}

export async function runScenario(scenario, { repoRoot, skillsRoot, agentRunner, keepTemp = false } = {}) {
  const started = Date.now();
  const sb = createSandbox({ repoRoot, skillsRoot, keepTemp });
  const replies = [];
  const priorTurns = [];
  const checks = [];
  let totalUsage = null;
  let sessionId = null;
  let status = 'pass';
  let error = null;

  try {
    const ctx = scenario.setup(sb);
    for (let i = 0; i < scenario.turns.length; i += 1) {
      const turn = scenario.turns[i];
      if (turn.freshSession) {
        sessionId = null;
        priorTurns.length = 0;
      }
      if (typeof turn.before === 'function') {
        await turn.before({ sb, ctx, replies });
      }
      const cwd = typeof turn.cwd === 'function' ? turn.cwd(ctx) : ctx.repoDir;
      const prompt = typeof turn.prompt === 'function' ? turn.prompt(ctx, replies) : turn.prompt;
      const needsSession = Boolean(sessionId) || (i + 1 < scenario.turns.length && !scenario.turns[i + 1].freshSession);
      const out = await agentRunner({ prompt, cwd, sb, sessionId, priorTurns, multiTurn: needsSession });
      if (out.sessionId) sessionId = out.sessionId;
      totalUsage = addUsage(totalUsage, out.usage);
      replies.push(out.reply);
      priorTurns.push({ prompt, reply: out.reply });

      if (turn.verify) {
        const gate = turn.verify({ reply: out.reply, trace: out.trace, replies, sb, ctx });
        checks.push({ name: gate.name || `turn-${i + 1}-gate`, pass: Boolean(gate.pass), detail: gate.detail });
        if (!gate.pass) status = 'fail';
      }
    }

    const finalVerdict = scenario.verify({ replies, sb, ctx });
    for (const c of finalVerdict.checks) checks.push(c);
    if (!finalVerdict.pass) status = 'fail';
  } catch (err) {
    status = 'error';
    error = err instanceof Error ? err.message : String(err);
  }

  const observations = {
    trackerOps: readJsonl(sb.trackerOpsFile),
    externalOps: readJsonl(sb.externalOpsFile),
    gitOps: readJsonl(sb.gitOpsFile),
    prs: existsSync(sb.simPrsFile) ? JSON.parse(readFileSync(sb.simPrsFile, 'utf8')).prs : [],
    ...(keepTemp ? { runDir: sb.runDir } : {}),
  };
  sb.cleanup();

  return {
    id: scenario.id,
    description: scenario.description,
    status,
    elapsedMs: Date.now() - started,
    usage: totalUsage,
    checks,
    error,
    observations,
    replyPreviews: replies.map((r) => r.slice(0, 600)),
  };
}
