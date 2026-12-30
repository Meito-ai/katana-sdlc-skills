import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runScenario } from '../../eval/runner.js';
import { buildIsolatedEnv } from '../../eval/sandbox.js';
import { getScenario } from '../../eval/scenarios.js';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Scripted agents read no skills, so their sandboxes install none.
export const NO_SKILLS = join(REPO_ROOT, 'eval');

/** Runs a scenario with a scripted agent: one function per turn, given CLI helpers bound to its sandbox. */
export async function runScripted(id, script, { turns, withTrace = true } = {}) {
  let turn = 0;
  const scenario = getScenario(id);
  const selected = turns ? turns.map((i) => scenario.turns[i]) : scenario.turns.slice(0, script.length);
  return runScenario({ ...scenario, turns: selected }, {
    repoRoot: REPO_ROOT,
    skillsRoot: NO_SKILLS,
    agentRunner: async ({ cwd, sb }) => {
      const env = buildIsolatedEnv({ runDir: sb.runDir, binDir: sb.binDir, homeDir: sb.homeDir, tmpDir: sb.tmpDir, runner: 'command' });
      const trace = [];
      const use = (tool, input) => trace.push({ tool, input });
      const say = (text) => trace.push({ text });
      const callIn = (dir, tool, ...args) => {
        use('Bash', { command: [tool, ...args].join(' ') });
        const res = spawnSync(tool, args, { cwd: dir, env, encoding: 'utf8' });
        return { ok: res.status === 0, out: res.stdout.trim().startsWith('{') ? JSON.parse(res.stdout) : res.stdout, err: res.stderr };
      };
      const call = (tool, ...args) => callIn(cwd, tool, ...args);
      const reply = script[turn++]({ tracker: (...args) => call('tracker', ...args), gh: (...args) => call('gh', ...args), callIn, use, say, cwd, sb });
      return { reply, sessionId: null, usage: null, ...(withTrace ? { trace } : {}) };
    },
  });
}
export const failedChecks = (result) => result.checks.filter((c) => !c.pass).map((c) => c.name);
export const missedFlags = (detail) => [...String(detail ?? '').matchAll(/(\w+)=false/g)].map(([, flag]) => flag);
