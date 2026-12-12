import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const limit = 3;
const fullSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const [action, run, roundArg, commit] = process.argv.slice(2);
const marker = (round, state) => join(run, `round-${round}.${state}`);

function readMarker(round, state) {
  let value;
  try {
    value = readFileSync(marker(round, state), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!fullSha.test(value)) throw new Error(`invalid ${state} commit for round ${round}`);
  return { round, commit: value };
}

function status() {
  let completed = null;
  let active = null;
  for (let round = 0; round <= limit; round++) {
    const begun = readMarker(round, 'start');
    const finished = readMarker(round, 'complete');
    if (!begun && !finished) continue;
    if (!begun || active || round !== (completed?.round ?? -1) + 1) {
      throw new Error(`inconsistent state for verification round ${round}`);
    }
    if (finished) completed = finished;
    else active = begun;
  }
  return { completed, active, remaining: limit - (active?.round ?? completed?.round ?? 0) };
}

try {
  if (!run || !['status', 'begin', 'complete'].includes(action)) {
    throw new Error('usage: rounds.mjs status <run> | begin|complete <run> <round> <commit>');
  }
  if (action !== 'status') {
    if (!/^\d$/.test(roundArg ?? '') || !fullSha.test(commit ?? '')) {
      throw new Error('expected round number and full commit SHA');
    }
    const round = Number(roundArg);
    if (round > limit) throw new Error('fix cycle limit reached');
    const { active, completed } = status();
    if (action === 'begin' && (active || round !== (completed?.round ?? -1) + 1)) {
      throw new Error('resume the active round or start the next round in order');
    }
    if (action === 'complete' && round !== active?.round) throw new Error('round is not active');
    writeFileSync(marker(round, action === 'begin' ? 'start' : 'complete'), commit + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify(status()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
