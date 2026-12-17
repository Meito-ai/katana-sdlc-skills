import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../../src/skills/sdlc/flows/repair-pr/scripts/', import.meta.url));
const SHOP = 'https://github.com/acme/shop/pull/12';
const HOME = 'https://github.com/acme/home/pull/4';
const SHOP_HEAD = 'a'.repeat(40);
const HOME_HEAD = 'b'.repeat(40);
const T0 = '2026-12-17T10:00:00.000Z';
const at = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-exec-scen-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runScript(name, args, { input } = {}) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, name), ...args], {
    input: input === undefined ? '' : JSON.stringify(input),
    encoding: 'utf8',
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // caller inspects stderr
  }
  return { code: result.status, json, stderr: result.stderr };
}

const monitor = (cmd, run, { now, session = 's1', args = [], input } = {}) =>
  runScript('monitor.mjs', [cmd, run, ...(now ? ['--now', now] : []), ...(session ? ['--session', session] : []), ...args], { input });

const execution = (cmd, run, { now, args = [], input } = {}) =>
  runScript('execution.mjs', [cmd, run, ...(now ? ['--now', now] : []), ...args], { input });

describe('linked PR + repair-pr execution scenarios (AC5, AC6, AC9, AC10, AC12, AC13)', () => {
  test('AC5, AC6, AC13: monitor exposes draft/observedState; draft home map PR withholds review until promoted, and tracker retries consume no repair cycles', (t) => {
    const run = tempDir(t);
    const states = 'ready=Todo, in-progress=In Progress, in-review=In Review';

    // Pickup and build-start confirmed in-progress.
    assert.equal(execution('capture', run, { now: at(0), args: ['--item', 'MEI-331', '--state', 'Todo'] }).code, 0);
    assert.equal(execution('begin', run, { now: at(1), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', 'Todo', '--to', 'In Progress'] }).code, 0);
    assert.equal(execution('confirm', run, { now: at(1), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--outcome', 'confirmed', '--state', 'In Progress'] }).code, 0);

    // Handoff starts with 1 published target PR + 1 unpublished home map PR (partial publication).
    const partial = monitor('start', run, {
      now: at(2),
      args: ['--origin', 'handoff'],
      input: {
        item: 'MEI-331',
        input: 'MEI-331',
        publishedAt: at(2),
        unfinished: { step: 'open-pr', reason: 'network timeout on home map PR' },
        members: [
          { repo: 'acme/shop', url: SHOP, checkout: '/w/shop', base: 'main', branch: 'feat-mei-331', verified: SHOP_HEAD },
          { repo: 'acme/home', checkout: '/w/home', base: 'main', branch: 'feat-mei-331' },
        ],
      },
    });
    assert.equal(partial.code, 0, partial.stderr);

    const obs1 = monitor('observe', run, {
      now: at(3),
      input: [{ url: SHOP, verdict: 'pending', head: SHOP_HEAD, state: 'open', draft: false }],
    });
    assert.equal(obs1.code, 0, obs1.stderr);
    assert.equal(obs1.json.members[0].observedState, 'open');
    assert.equal(obs1.json.members[0].draft, false);

    // Unpublished home map PR withholds review.
    const dec1 = execution('decide', run, {
      now: at(3),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Progress', '--from-monitor'],
    });
    assert.equal(dec1.code, 0, dec1.stderr);
    assert.equal(dec1.json.action, 'skip');
    assert.equal(dec1.json.withheld, true);

    // Resumed implementation publishes the home map PR as draft and hands off again (joins same run!).
    const joined = monitor('start', run, {
      now: at(4),
      args: ['--origin', 'handoff'],
      input: {
        item: 'MEI-331',
        input: 'MEI-331',
        publishedAt: at(2),
        members: [
          { repo: 'acme/shop', url: SHOP, checkout: '/w/shop', base: 'main', branch: 'feat-mei-331', verified: SHOP_HEAD },
          { repo: 'acme/home', url: HOME, checkout: '/w/home', base: 'main', branch: 'feat-mei-331', verified: HOME_HEAD },
        ],
      },
    });
    assert.equal(joined.code, 0, joined.stderr);
    assert.equal(joined.json.entry, 'joined');
    assert.equal(joined.json.deadline, at(32), 'original 30-minute deadline is preserved');

    // Observe shop ready and home map still draft -> still withheld.
    const obs2 = monitor('observe', run, {
      now: at(5),
      input: [
        { url: SHOP, verdict: 'pending', head: SHOP_HEAD, state: 'open', draft: false },
        { url: HOME, verdict: 'pending', head: HOME_HEAD, state: 'open', draft: true },
      ],
    });
    assert.equal(obs2.code, 0, obs2.stderr);
    assert.equal(obs2.json.members[1].draft, true);
    const dec2 = execution('decide', run, {
      now: at(5),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Progress', '--from-monitor'],
    });
    assert.equal(dec2.json.action, 'skip');
    assert.equal(dec2.json.withheld, true);

    // Later observation: human marks home map PR ready-for-review (CI still pending/repair) -> move to In Review!
    const obs3 = monitor('observe', run, {
      now: at(6),
      input: [
        { url: SHOP, verdict: 'repair', head: SHOP_HEAD, state: 'open', draft: false, findings: [{ id: 'F1', correction: 'fix lint' }] },
        { url: HOME, verdict: 'pending', head: HOME_HEAD, state: 'open', draft: false },
      ],
    });
    assert.equal(obs3.code, 0, obs3.stderr);
    const dec3 = execution('decide', run, {
      now: at(6),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Progress', '--from-monitor'],
    });
    assert.equal(dec3.json.action, 'move');
    assert.equal(dec3.json.target, 'In Review');

    // Simulate failed tracker write and retry on next observation: AC13 repair cycle budget remains 0/3!
    assert.equal(execution('begin', run, { now: at(6), args: ['--item', 'MEI-331', '--milestone', 'in-review', '--from', 'In Progress', '--to', 'In Review'] }).code, 0);
    assert.equal(execution('confirm', run, { now: at(6), args: ['--item', 'MEI-331', '--milestone', 'in-review', '--outcome', 'failed', '--reason', '503'] }).code, 0);
    const decRetry = execution('decide', run, {
      now: at(7),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Progress', '--from-monitor'],
    });
    assert.equal(decRetry.json.reconciled.outcome, 'not-landed');
    assert.equal(decRetry.json.action, 'move');

    const monStatus = monitor('status', run, { now: at(7) });
    assert.deepEqual(monStatus.json.cycles, { used: 0, limit: 3 }, 'tracker retries consume zero repair cycles');
    assert.equal(monStatus.json.deadline, at(32), 'deadline unchanged');
  });

  test('AC9, AC10, AC13: explicit fresh repair run without pickup record skips when PR set incomplete, and allows explicitly mapped Ready or In Progress when complete', (t) => {
    const run = tempDir(t);
    const states = 'ready=Todo, in-progress=In Progress, in-review=In Review';

    const started = monitor('start', run, {
      now: at(50),
      args: ['--origin', 'explicit'],
      input: {
        item: 'MEI-331',
        members: [{ repo: 'acme/shop', url: SHOP, checkout: '/w/shop', base: 'main', branch: 'feat-mei-331', verified: SHOP_HEAD }],
      },
    });
    assert.equal(started.code, 0, started.stderr);
    assert.equal(started.json.entry, 'fresh');
    assert.equal(started.json.deadline, at(80), 'fresh explicit run retains 30-minute deadline from invocation');

    assert.equal(monitor('observe', run, {
      now: at(51),
      input: [{ url: SHOP, verdict: 'clean', head: SHOP_HEAD, state: 'open', draft: false }],
    }).code, 0);

    // Without --complete on an explicit run (uncertain PR set), AC9 skips and reports uncertainty.
    const uncertain = execution('decide', run, {
      now: at(51),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Progress', '--from-monitor'],
    });
    assert.equal(uncertain.json.action, 'skip');
    assert.equal(uncertain.json.report, true);

    // With --complete and no execution.json (AC10): mapped Ready or In Progress moves; unmapped column skips.
    const fromReady = execution('decide', run, {
      now: at(51),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'Todo', '--from-monitor', '--complete'],
    });
    assert.equal(fromReady.json.action, 'move');
    assert.equal(fromReady.json.target, 'In Review');

    const fromUnmapped = execution('decide', run, {
      now: at(51),
      args: ['--milestone', 'in-review', '--states', 'in-review=In Review', '--live-state', 'Backlog', '--from-monitor', '--complete'],
    });
    assert.equal(fromUnmapped.json.action, 'skip');
    assert.equal(fromUnmapped.json.report, true);

    // Even with a corrupt execution.json, AC10 still permits move from explicitly mapped In Progress without overwriting corrupt file.
    writeFileSync(join(run, 'execution.json'), '{broken');
    const stillMoves = execution('decide', run, {
      now: at(52),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Progress', '--from-monitor', '--complete'],
    });
    assert.equal(stillMoves.json.action, 'move');
    const beginUntrusted = execution('begin', run, {
      now: at(52),
      args: ['--item', 'MEI-331', '--milestone', 'in-review', '--from', 'In Progress', '--to', 'In Review'],
    });
    assert.equal(beginUntrusted.code, 0);
    assert.equal(beginUntrusted.json.status, 'untrusted');
  });
});

describe('end-to-end implementation, design-gate, linked-repo and reconfiguration scenarios (AC2-AC4, AC8, AC12)', () => {
  test('AC3, AC4, AC5, AC8: design gate moves Needs Tech Design -> Ready, build starts In Progress across repos, and all 3 non-draft PRs move to In Review', (t) => {
    const run = tempDir(t);
    const states = 'needs-tech-design=Needs Design, ready=Todo, in-progress=In Progress, in-review=In Review';
    const API = 'https://github.com/acme/api/pull/7';

    // Pickup while in Needs Design.
    assert.equal(execution('capture', run, { now: at(0), args: ['--item', 'MEI-331', '--state', 'Needs Design'] }).code, 0);

    // Step 5 design gate moves item to mapped Ready ("Todo").
    // Immediately before first target build across repos: live state is "Todo" -> move to In Progress.
    const buildDec = execution('decide', run, {
      now: at(2),
      args: ['--milestone', 'in-progress', '--item', 'MEI-331', '--states', states, '--live-state', 'Todo'],
    });
    assert.equal(buildDec.json.action, 'move');
    assert.equal(buildDec.json.target, 'In Progress');
    assert.equal(execution('begin', run, { now: at(2), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', 'Todo', '--to', 'In Progress'] }).code, 0);
    assert.equal(execution('confirm', run, { now: at(2), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--outcome', 'confirmed', '--state', 'In Progress'] }).code, 0);

    // All 3 expected PRs (2 target repos + home map PR) open and non-draft -> move to In Review.
    const pubDec = execution('decide', run, {
      now: at(10),
      args: ['--milestone', 'in-review', '--item', 'MEI-331', '--states', states, '--live-state', 'In Progress'],
      input: {
        prSetComplete: true,
        prs: [
          { repo: 'acme/shop', url: SHOP, state: 'open', draft: false },
          { repo: 'acme/api', url: API, state: 'open', draft: false },
          { repo: 'acme/home', url: HOME, state: 'open', draft: false },
        ],
      },
    });
    assert.equal(pubDec.json.action, 'move');
    assert.equal(pubDec.json.target, 'In Review');
  });

  test('AC2: removing in-review mapping mid-run wins over prior state and skips silently', (t) => {
    const run = tempDir(t);
    assert.equal(execution('capture', run, { now: at(0), args: ['--item', 'MEI-331', '--state', 'Todo'] }).code, 0);
    assert.equal(execution('begin', run, { now: at(1), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', 'Todo', '--to', 'In Progress'] }).code, 0);
    assert.equal(execution('confirm', run, { now: at(1), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--outcome', 'confirmed', '--state', 'In Progress'] }).code, 0);

    // User reconfigures States: removing in-review (leaving it to native automation).
    const afterReconfig = execution('decide', run, {
      now: at(5),
      args: ['--milestone', 'in-review', '--item', 'MEI-331', '--states', 'ready=Todo, in-progress=In Progress', '--live-state', 'In Progress'],
      input: { prSetComplete: true, prs: [{ url: SHOP, state: 'open', draft: false }] },
    });
    assert.equal(afterReconfig.json.action, 'skip');
    assert.equal(afterReconfig.json.silent, true);
    assert.equal(afterReconfig.json.report, false);
  });

  test('AC12, AC13: second session joining an active repair-pr run stays observer while writer reconciles interrupted pending write', (t) => {
    const run = tempDir(t);
    const states = 'ready=Todo, in-progress=In Progress, in-review=In Review';
    assert.equal(execution('capture', run, { now: at(0), args: ['--item', 'MEI-331', '--state', 'Todo'] }).code, 0);
    assert.equal(execution('begin', run, { now: at(1), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', 'Todo', '--to', 'In Progress'] }).code, 0);
    assert.equal(execution('confirm', run, { now: at(1), args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--outcome', 'confirmed', '--state', 'In Progress'] }).code, 0);

    // Writer s1 starts handoff; session s2 joins and receives role=observer.
    assert.equal(monitor('start', run, {
      now: at(2),
      session: 's1',
      args: ['--origin', 'handoff'],
      input: { item: 'MEI-331', input: 'MEI-331', publishedAt: at(2), members: [{ repo: 'acme/shop', url: SHOP, verified: SHOP_HEAD }] },
    }).json.role, 'writer');
    const joined = monitor('start', run, {
      now: at(3),
      session: 's2',
      args: ['--origin', 'explicit'],
      input: { item: 'MEI-331', members: [{ repo: 'acme/shop', url: SHOP, verified: SHOP_HEAD }] },
    });
    assert.equal(joined.json.role, 'observer');
    assert.equal(joined.json.entry, 'joined');

    // Writer s1 observes open non-draft PR, begins in-review write, crashes mid-write (write landed on board).
    assert.equal(monitor('observe', run, {
      now: at(3),
      session: 's1',
      input: [{ url: SHOP, verdict: 'pending', head: SHOP_HEAD, state: 'open', draft: false }],
    }).code, 0);
    assert.equal(execution('begin', run, { now: at(3), args: ['--item', 'MEI-331', '--milestone', 'in-review', '--from', 'In Progress', '--to', 'In Review'] }).code, 0);

    // Next observation by writer reconciles pending write against live state "In Review" -> confirmed & unchanged!
    const reconciled = execution('decide', run, {
      now: at(4),
      args: ['--milestone', 'in-review', '--states', states, '--live-state', 'In Review', '--from-monitor'],
    });
    assert.equal(reconciled.json.reconciled.outcome, 'confirmed');
    assert.equal(reconciled.json.action, 'unchanged');
    assert.equal(reconciled.json.nextRecord.pending, null);
    assert.equal(reconciled.json.nextRecord.lastConfirmed.katanaState, 'in-review');
  });
});
