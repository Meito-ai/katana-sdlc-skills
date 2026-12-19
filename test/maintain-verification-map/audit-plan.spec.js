import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

import { MAP, MAP_FILES, SHOP_FILES, advanceOrigin, homeWorkspace, renderProductReport } from '../helpers/product-map-fixture.js';
import { FIXTURE_PRODUCT_FILES } from '../helpers/verification-fixture.js';

const script = fileURLToPath(
  new URL('../../src/skills/sdlc/atomic/maintain-verification-map/scripts/audit-plan.mjs', import.meta.url),
);

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, 'utf8');
  }
}

function commitAll(repo, message) {
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-q', '-m', message);
  return git(repo, 'rev-parse', 'HEAD');
}

let defaultFixtureTemplate = null;
after(() => {
  if (defaultFixtureTemplate) rmSync(defaultFixtureTemplate.root, { recursive: true, force: true });
});

/** A temp repo holding the fixture product and pack; returns `{ root, repo, initial }`. */
function fixtureRepo(t, files = FIXTURE_PRODUCT_FILES) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-maintain-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  if (files === FIXTURE_PRODUCT_FILES) {
    if (!defaultFixtureTemplate) {
      const tRoot = realpathSync(mkdtempSync(join(tmpdir(), 'katana-maintain-tpl-')));
      const tRepo = join(tRoot, 'repo');
      git(tRoot, 'init', '-q', '-b', 'main', tRepo);
      writeFiles(tRepo, FIXTURE_PRODUCT_FILES);
      const initial = commitAll(tRepo, 'feat: fixture product and verification pack');
      defaultFixtureTemplate = { root: tRoot, repo: tRepo, initial };
    }
    cpSync(defaultFixtureTemplate.repo, repo, { recursive: true });
    return { root, repo, initial: defaultFixtureTemplate.initial };
  }
  git(root, 'init', '-q', '-b', 'main', repo);
  writeFiles(repo, files);
  const initial = commitAll(repo, 'feat: fixture product and verification pack');
  return { root, repo, initial };
}

function run(cwd, args, input) {
  const res = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', input });
  return { code: res.status, stdout: res.stdout.trim(), stderr: res.stderr.trim() };
}

function plan(cwd, args = []) {
  const res = run(cwd, ['plan', ...args]);
  assert.equal(res.code, 0, `plan failed: ${res.stderr}`);
  return JSON.parse(res.stdout);
}

/** A detached candidate worktree at `head` outside the checkout, with `files` committed; returns its SHA. */
function candidate(t, root, repo, head, files, message = 'docs(verification): repair pack drift') {
  const dir = join(root, `candidate-${Math.random().toString(16).slice(2)}`);
  git(repo, 'worktree', 'add', '-q', '--detach', dir, head);
  t.after(() => spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: repo }));
  writeFiles(dir, files);
  return commitAll(dir, message);
}

function proofReport(path, sha, rows) {
  writeFileSync(
    path,
    [
      '# Verification report',
      '',
      `Commit: ${sha}`,
      '',
      'Checks: skipped',
      'Mutation: skipped',
      '',
      '## Evidence',
      'Evidence: /tmp/evidence',
      '| Criterion | Result | Where |',
      '|---|---|---|',
      ...rows.map(([row, result, where = '`/tmp/evidence/x.txt`']) => `| ${row} | ${result} | ${where} |`),
      '',
    ].join('\n'),
    'utf8',
  );
  return path;
}

const ALL_CASES = [
  ['Feature: orders-export/expired-session', 'evidence'],
  ['Feature: orders-export/filtered-csv', 'evidence'],
  ['Feature: cli-summary/summary-counts', 'evidence'],
];

describe('plan: preflight, scope and churn', () => {
  test('resolves the pack from AGENTS.md, pins HEAD and lists every in-scope feature with its cases', (t) => {
    const { repo, initial } = fixtureRepo(t);
    const result = plan(repo);
    assert.equal(result.head, initial);
    assert.equal(result.pack.rel, 'docs/verification');
    assert.deepEqual(result.scope, { surfaces: ['api', 'cli'], filtered: false, documented: ['api', 'cli'] });
    assert.deepEqual(result.index.findings, []);
    assert.deepEqual(
      result.features.map((f) => [f.id, f.surface, f.file, f.cases]),
      [
        ['orders-export', 'api', 'features/orders-export.md', ['expired-session', 'filtered-csv']],
        ['cli-summary', 'cli', 'features/cli-summary.md', ['summary-counts']],
      ],
    );
    assert.deepEqual(result.features[1].sourcePaths, ['src/cli.mjs', 'src/seed.mjs']);
  });

  test('a surfaces filter narrows the features and marks the run filtered', (t) => {
    const { repo } = fixtureRepo(t);
    const result = plan(repo, ['--surfaces', 'cli']);
    assert.deepEqual(result.scope, { surfaces: ['cli'], filtered: true, documented: ['api', 'cli'] });
    assert.deepEqual(result.features.map((f) => f.id), ['cli-summary']);
    assert.deepEqual(plan(repo, ['--surfaces', 'all']).scope.filtered, false);
  });

  test('defaults the churn base to the last commit that touched the pack and lists unmapped changes', (t) => {
    const { repo, initial } = fixtureRepo(t);
    writeFiles(repo, {
      'src/cli.mjs': FIXTURE_PRODUCT_FILES['src/cli.mjs'].replace("if (cmd === 'summary')", "if (cmd === 'pending') {\n  console.log('Pending: 1');\n  process.exit(0);\n}\n\nif (cmd === 'summary')"),
      'src/refunds.mjs': 'export const refund = (id) => ({ id, refunded: true });\n',
      'README.md': '# Fixture\n',
    });
    const head = commitAll(repo, 'feat: pending subcommand and refunds module');

    const result = plan(repo);
    assert.equal(result.head, head);
    assert.deepEqual(result.base, { ref: initial, sha: initial, source: 'pack-last-change' });
    assert.deepEqual(result.churn.changed, ['README.md', 'src/cli.mjs', 'src/refunds.mjs']);
    assert.deepEqual(result.churn.mapped, [{ file: 'src/cli.mjs', features: ['cli-summary'] }]);
    assert.deepEqual(result.churn.unmapped, ['README.md', 'src/refunds.mjs']);
  });

  test('an explicit base is the merge base with HEAD, and pack files never count as churn', (t) => {
    const { repo, initial } = fixtureRepo(t);
    writeFiles(repo, { 'src/refunds.mjs': 'export const refund = 1;\n' });
    commitAll(repo, 'feat: refunds');
    writeFiles(repo, { 'docs/verification/features/cli-summary.md': `${FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md']}\n` });
    commitAll(repo, 'docs: touch pack');

    assert.deepEqual(plan(repo).churn.changed, [], 'default base is the commit that last touched the pack');
    const explicit = plan(repo, ['--base', initial]);
    assert.deepEqual(explicit.base, { ref: initial, sha: initial, source: 'input' });
    assert.deepEqual(explicit.churn.changed, ['src/refunds.mjs']);
  });

  test('reports index findings without blocking, so the audit can repair them', (t) => {
    const { repo } = fixtureRepo(t);
    writeFiles(repo, { 'docs/verification/features/stray.md': '# Feature: stray\n' });
    commitAll(repo, 'docs: stray feature file');
    assert.deepEqual(plan(repo).index.findings, ['unindexed feature file: features/stray.md']);
  });

  test('an explicit verification-map wins over the AGENTS.md pointer', (t) => {
    const files = { ...FIXTURE_PRODUCT_FILES, 'AGENTS.md': '# Fixture\n' };
    for (const [rel, content] of Object.entries(FIXTURE_PRODUCT_FILES)) {
      if (rel.startsWith('docs/verification/')) {
        delete files[rel];
        files[rel.replace('docs/verification/', 'qa/pack/')] = content;
      }
    }
    const { repo } = fixtureRepo(t, files);
    assert.equal(plan(repo, ['--verification-map', 'qa/pack']).pack.rel, 'qa/pack');
  });
});

describe('plan: blocked preflight', () => {
  const blocked = (res, reason) => {
    assert.equal(res.code, 1, res.stdout);
    assert.equal(res.stderr.split('\n')[0], `blocked: ${reason}`);
  };

  test('no pack resolves: missing verification-map', (t) => {
    const { repo } = fixtureRepo(t, { ...FIXTURE_PRODUCT_FILES, 'AGENTS.md': '# Fixture\n' });
    blocked(run(repo, ['plan']), 'missing verification-map');
    blocked(run(repo, ['plan', '--verification-map', 'none']), 'missing verification-map');
    blocked(run(repo, ['plan', '--verification-map', 'docs/nowhere']), 'missing verification-map');
  });

  test('a dirty checkout blocks and names the dirty files', (t) => {
    const { repo } = fixtureRepo(t);
    writeFiles(repo, { 'src/scratch.mjs': 'x\n' });
    const res = run(repo, ['plan']);
    blocked(res, 'uncommitted changes');
    assert.match(res.stderr, /src\/scratch\.mjs/);
  });

  test('the clean-checkout check runs before the pack resolves', (t) => {
    const { repo } = fixtureRepo(t, { ...FIXTURE_PRODUCT_FILES, 'AGENTS.md': '# Fixture\n' });
    writeFiles(repo, { 'src/scratch.mjs': 'x\n' });
    blocked(run(repo, ['plan']), 'uncommitted changes');
  });

  test('coverage reports an unreadable live report as an error, not a blocked repair', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const res = run(repo, ['coverage', '--report', join(root, 'nowhere.md'), '--commit', initial, '--pack', 'docs/verification']);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /^unreadable report /);
  });

  test('the optional output port may sit in the checkout but never inside the pack', (t) => {
    const { root, repo } = fixtureRepo(t);
    const output = join(root, 'audit.md');
    writeFileSync(output, 'old\n');
    assert.equal(run(repo, ['plan', '--output', output]).code, 0);
    blocked(run(repo, ['plan', '--output', join(repo, 'docs/verification/audit.md')]), 'output overwrites verification-map');
  });

  test('an unknown surface, an empty scope and an unresolvable base each block', (t) => {
    const { repo } = fixtureRepo(t);
    blocked(run(repo, ['plan', '--surfaces', 'cli,mobile']), 'unknown surface mobile');
    blocked(run(repo, ['plan', '--base', 'no-such-ref']), 'invalid base no-such-ref');

    const readme = FIXTURE_PRODUCT_FILES['docs/verification/README.md'].replace('## Feature Index', '### Surface: web\n\n- **Prerequisites**: none.\n\n## Feature Index');
    writeFiles(repo, { 'docs/verification/README.md': readme });
    commitAll(repo, 'docs: document web surface');
    blocked(run(repo, ['plan', '--surfaces', 'web']), 'no features in scope');
  });
});

describe('coverage: every in-scope case proved at the pinned commit', () => {
  test('complete when every case has an evidence row stamped with the commit', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const report = proofReport(join(root, 'live.md'), initial, ALL_CASES);
    const res = run(repo, ['coverage', '--report', report, '--commit', initial, '--pack', 'docs/verification']);
    assert.equal(res.code, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout), { complete: true, commit: initial, missing: [], failed: [], gaps: [] });
  });

  test('incomplete on a gap, a fail, a missing case or a stale stamp', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const report = proofReport(join(root, 'live.md'), initial, [
      ['Feature: orders-export/expired-session', 'fail', 'HTTP 200'],
      ['Feature: orders-export/filtered-csv', 'gap', 'ORDERS_API_TOKEN unset'],
    ]);
    const res = run(repo, ['coverage', '--report', report, '--commit', initial, '--pack', 'docs/verification']);
    assert.equal(res.code, 1);
    assert.deepEqual(JSON.parse(res.stdout), {
      complete: false,
      commit: initial,
      missing: ['Feature: cli-summary/summary-counts'],
      failed: ['Feature: orders-export/expired-session'],
      gaps: ['Feature: orders-export/filtered-csv'],
    });

    const stale = proofReport(join(root, 'stale.md'), '0'.repeat(40), ALL_CASES);
    const staleRes = run(repo, ['coverage', '--report', stale, '--commit', initial, '--pack', 'docs/verification']);
    assert.equal(staleRes.code, 1);
    assert.match(staleRes.stderr, /report stamps 0{40}, not /);
  });

  test('a surfaces filter only expects the in-scope cases', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const report = proofReport(join(root, 'live.md'), initial, [['Feature: cli-summary/summary-counts', 'evidence']]);
    const res = run(repo, ['coverage', '--report', report, '--commit', initial, '--pack', 'docs/verification', '--surfaces', 'cli']);
    assert.equal(res.code, 0, res.stdout);
  });
});

describe('scope and land: one proved pack-only commit', () => {
  const repairedFeature = FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'].replace(
    '- **Sub-features**: aggregate order and paid counts',
    '- **Sub-features**: aggregate order and paid counts (both printed on one line)',
  );

  test('scope accepts a single candidate commit on HEAD that touches only the pack', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const sha = candidate(t, root, repo, initial, { 'docs/verification/features/cli-summary.md': repairedFeature });
    const res = run(repo, ['scope', '--head', initial, '--candidate', sha, '--pack', 'docs/verification']);
    assert.equal(res.code, 0, res.stderr);
    assert.equal(res.stdout, 'ok: 1 file inside docs/verification');
  });

  test('scope blocks a repair that escapes the pack, naming each outside path', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const sha = candidate(t, root, repo, initial, {
      'docs/verification/features/cli-summary.md': repairedFeature,
      'src/cli.mjs': `${FIXTURE_PRODUCT_FILES['src/cli.mjs']}// tweak\n`,
      'test/cli.test.mjs': 'import "../src/cli.mjs";\n',
    });
    const res = run(repo, ['scope', '--head', initial, '--candidate', sha, '--pack', 'docs/verification']);
    assert.equal(res.code, 1);
    assert.equal(res.stderr, 'blocked: repair escapes verification-map\nsrc/cli.mjs\ntest/cli.test.mjs');
  });

  test('scope blocks a candidate that is not exactly one commit on HEAD', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const first = candidate(t, root, repo, initial, { 'docs/verification/features/cli-summary.md': repairedFeature });
    const second = candidate(t, root, repo, first, { 'docs/verification/README.md': `${FIXTURE_PRODUCT_FILES['docs/verification/README.md']}\n` });
    const res = run(repo, ['scope', '--head', initial, '--candidate', second, '--pack', 'docs/verification']);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /^blocked: repair not proved\ncandidate .* is not one commit on /);
  });

  test('land fast-forwards the current branch to the proved candidate', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const sha = candidate(t, root, repo, initial, { 'docs/verification/features/cli-summary.md': repairedFeature });
    const proof = proofReport(join(root, 'proof.md'), sha, ALL_CASES);
    const res = run(repo, ['land', '--head', initial, '--candidate', sha, '--pack', 'docs/verification', '--proof', proof]);
    assert.equal(res.code, 0, res.stderr);
    assert.equal(res.stdout, `landed: ${sha}`);
    assert.equal(git(repo, 'rev-parse', 'HEAD'), sha);
    assert.equal(git(repo, 'branch', '--show-current'), 'main');
    assert.equal(git(repo, 'status', '--porcelain'), '');
    assert.equal(readFileSync(join(repo, 'docs/verification/features/cli-summary.md'), 'utf8'), repairedFeature);
  });

  test('land refuses an unproved candidate: stale stamp, a gap or a missing case', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const sha = candidate(t, root, repo, initial, { 'docs/verification/features/cli-summary.md': repairedFeature });
    const cases = [
      proofReport(join(root, 'stale.md'), initial, ALL_CASES),
      proofReport(join(root, 'gap.md'), sha, [...ALL_CASES.slice(0, 2), ['Feature: cli-summary/summary-counts', 'gap', 'doctor failed']]),
      proofReport(join(root, 'missing.md'), sha, ALL_CASES.slice(0, 2)),
    ];
    for (const proof of cases) {
      const res = run(repo, ['land', '--head', initial, '--candidate', sha, '--pack', 'docs/verification', '--proof', proof]);
      assert.equal(res.code, 1, proof);
      assert.equal(res.stderr.split('\n')[0], 'blocked: repair not proved');
      assert.equal(git(repo, 'rev-parse', 'HEAD'), initial);
    }
  });

  test('land expects the cases of the candidate pack, so a proposed new case must be proved too', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const withPending = FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'].replace(
      '## Known obstacles',
      '### pending-count\n\n- **Driving steps**: Run `node src/cli.mjs pending --data-dir "$DATA_DIR"`.\n- **Observable assertions**: stdout equals `Pending: 1`.\n- **Evidence**: `<evidence>/cli-summary--pending-count.txt`.\n- **Cleanup**: None.\n\n## Known obstacles',
    );
    const sha = candidate(t, root, repo, initial, { 'docs/verification/features/cli-summary.md': withPending });
    const without = proofReport(join(root, 'without.md'), sha, ALL_CASES);
    const res = run(repo, ['land', '--head', initial, '--candidate', sha, '--pack', 'docs/verification', '--proof', without]);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /Feature: cli-summary\/pending-count/);

    const withProof = proofReport(join(root, 'with.md'), sha, [...ALL_CASES, ['Feature: cli-summary/pending-count', 'evidence']]);
    assert.equal(run(repo, ['land', '--head', initial, '--candidate', sha, '--pack', 'docs/verification', '--proof', withProof]).code, 0);
  });

  test('land refuses when HEAD moved or the checkout is dirty, leaving the branch alone', (t) => {
    const { root, repo, initial } = fixtureRepo(t);
    const sha = candidate(t, root, repo, initial, { 'docs/verification/features/cli-summary.md': repairedFeature });
    const proof = proofReport(join(root, 'proof.md'), sha, ALL_CASES);

    writeFiles(repo, { 'src/scratch.mjs': 'x\n' });
    let res = run(repo, ['land', '--head', initial, '--candidate', sha, '--pack', 'docs/verification', '--proof', proof]);
    assert.equal(res.stderr.split('\n')[0], 'blocked: checkout changed');
    rmSync(join(repo, 'src/scratch.mjs'));

    writeFiles(repo, { 'src/other.mjs': 'y\n' });
    const moved = commitAll(repo, 'feat: concurrent change');
    res = run(repo, ['land', '--head', initial, '--candidate', sha, '--pack', 'docs/verification', '--proof', proof]);
    assert.equal(res.stderr.split('\n')[0], 'blocked: checkout changed');
    assert.equal(git(repo, 'rev-parse', 'HEAD'), moved);
  });
});

describe('home repo (MEI-300): one product map audited at pinned code revisions, repairs landed in the home repo', () => {
  const LATER = '2099-01-01T00:00:00Z';

  function home(t, options) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-maintain-home-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    return { ...homeWorkspace(join(root, 'team'), options), root };
  }

  const codeCheckouts = (ws) => [ws.shop, ws.payments].filter(Boolean).map((r) => [
    git(r.path, 'rev-parse', 'HEAD'),
    git(r.path, 'branch', '--show-current'),
    git(r.path, 'status', '--porcelain'),
    git(r.path, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length,
  ]);

  const repaired = MAP_FILES[`${MAP}/features/cli-summary.md`].replace(
    '- **Sub-features**: aggregate order and paid counts',
    '- **Sub-features**: aggregate order and paid counts (both printed on one line)',
  );

  const ROWS = [
    '| Feature: cli-summary/summary-counts | evidence | `/tmp/e/a.txt` |',
    '| Feature: checkout-charge/charge-pending | evidence | `/tmp/e/b.txt` |',
  ];

  test('a home repo with no product map blocks: missing verification-map', (t) => {
    const ws = home(t, { withMap: false });
    const res = run(ws.home, ['plan']);
    assert.equal(res.code, 1);
    assert.equal(res.stderr.split('\n')[0], 'blocked: missing verification-map');
  });

  test('AC6: plan pins each map repository at its fetched remote default branch from Other Repos, and leaves one not on disk unpinned', (t) => {
    const ws = home(t, { payments: false });
    const before = codeCheckouts(ws);
    const moved = advanceOrigin(ws.shop, { 'src/refund.mjs': 'export {};\n' }, 'feat: refunds', LATER);

    const p = plan(ws.home);

    assert.equal(p.head, ws.homeHead);
    assert.equal(p.pack.rel, MAP);
    assert.deepEqual(p.participants.pinned, [{ name: 'shop', ref: 'origin/main', revision: moved, repo: ws.shop.path }]);
    assert.deepEqual(p.participants.unpinned, [{ name: 'payments', reason: `not on disk: ${join(ws.team, 'payments')}` }]);
    assert.equal(p.participants.lines, `shop@${moved}: ${ws.shop.path}`);
    assert.equal(p.participants.fetched, true);
    assert.deepEqual(codeCheckouts(ws), before, 'fetching moves no checkout');
  });

  test('AC6: the churn sweep covers each code repo since the map last changed, repository-qualified', (t) => {
    const ws = home(t);
    advanceOrigin(ws.shop, {
      'src/cli.mjs': `${SHOP_FILES['src/cli.mjs']}// tidy\n`,
      'src/refund.mjs': 'export {};\n',
    }, 'feat: refunds', LATER);

    const { churn } = plan(ws.home);

    assert.equal(churn.bases.shop, ws.shop.head);
    assert.equal(churn.bases.payments, ws.payments.head);
    assert.deepEqual(churn.changed, ['shop:src/cli.mjs', 'shop:src/refund.mjs']);
    assert.deepEqual(churn.mapped, [{ file: 'shop:src/cli.mjs', features: ['cli-summary'] }]);
    assert.deepEqual(churn.unmapped, ['shop:src/refund.mjs']);
  });

  test('explicit participants win; a malformed line or one naming no map repository blocks', (t) => {
    const ws = home(t);
    const pinned = plan(ws.home, ['--participants', `shop@${ws.shop.head}: ${ws.shop.path}`]).participants;
    assert.deepEqual(pinned.pinned.map((p) => p.name), ['shop']);
    assert.deepEqual(pinned.unpinned, [{ name: 'payments', reason: 'no participants line' }]);
    assert.equal(run(ws.home, ['plan', '--participants', 'shop main']).stderr.split('\n')[0], 'blocked: participants is malformed');
    assert.equal(run(ws.home, ['plan', '--participants', `billing@main: ${ws.shop.path}`]).stderr.split('\n')[0], 'blocked: unknown participant billing');
  });

  test('AC6: coverage requires the live report to pin every participant at its planned revision', (t) => {
    const ws = home(t);
    const { participants } = plan(ws.home);
    const report = (name, pins) => {
      const path = join(ws.root, name);
      writeFileSync(path, renderProductReport({ head: ws.homeHead, evidenceDir: '/tmp/e', rows: ROWS, participants: pins }));
      return path;
    };
    const args = (path) => ['coverage', '--report', path, '--commit', ws.homeHead, '--pack', MAP, '--participants', participants.lines];

    const full = run(ws.home, args(report('full.md', participants.pinned)));
    assert.equal(full.code, 0, full.stdout);

    const short = run(ws.home, args(report('short.md', participants.pinned.filter((p) => p.name === 'shop'))));
    assert.equal(short.code, 1);
    assert.deepEqual(JSON.parse(short.stdout).participants, [`payments not pinned at ${ws.payments.head}`]);

    const unbound = run(ws.home, ['coverage', '--report', report('unbound.md', []), '--commit', ws.homeHead, '--pack', MAP]);
    assert.equal(unbound.code, 1, 'a product map is never covered without its participants');
    assert.equal(unbound.stderr.split('\n')[0], 'blocked: missing participants');
  });

  test('a default pin needs the remote default branch: a repo without one is unpinned, never pinned at its checkout', (t) => {
    const ws = home(t);
    git(ws.shop.path, 'remote', 'remove', 'origin');
    const { participants } = plan(ws.home);
    assert.deepEqual(participants.unpinned, [{ name: 'shop', reason: 'no remote default branch' }]);
    assert.equal(participants.fetched, false);
  });

  test('AC6: land fast-forwards the home branch to a pack-only repair proved at the pinned revisions, and no code checkout changes', (t) => {
    const ws = home(t);
    const before = codeCheckouts(ws);
    const { participants } = plan(ws.home);
    const sha = candidate(t, ws.root, ws.home, ws.homeHead, { [`${MAP}/features/cli-summary.md`]: repaired });
    const proof = (name, pins) => {
      const path = join(ws.root, name);
      writeFileSync(path, renderProductReport({ head: sha, evidenceDir: '/tmp/e', rows: ROWS, participants: pins }));
      return path;
    };
    const land = (path) => run(ws.home, ['land', '--head', ws.homeHead, '--candidate', sha, '--pack', MAP, '--proof', path, '--participants', participants.lines]);

    const unpinned = land(proof('unpinned.md', []));
    assert.equal(unpinned.code, 1);
    assert.match(unpinned.stderr, /^blocked: repair not proved\nshop not pinned at /);
    assert.equal(git(ws.home, 'rev-parse', 'HEAD'), ws.homeHead);

    const unbound = run(ws.home, ['land', '--head', ws.homeHead, '--candidate', sha, '--pack', MAP, '--proof', proof('unbound.md', [])]);
    assert.equal(unbound.code, 1);
    assert.equal(unbound.stderr, 'blocked: repair not proved\na product map repair needs its participants');
    assert.equal(git(ws.home, 'rev-parse', 'HEAD'), ws.homeHead);

    const landed = land(proof('proof.md', participants.pinned));
    assert.equal(landed.code, 0, landed.stderr);
    assert.equal(landed.stdout, `landed: ${sha}`);
    assert.equal(git(ws.home, 'rev-parse', 'HEAD'), sha);
    assert.equal(git(ws.home, 'branch', '--show-current'), 'main');
    assert.deepEqual(git(ws.home, 'diff', '--name-only', ws.homeHead, 'HEAD').split('\n'), [`${MAP}/features/cli-summary.md`]);
    assert.deepEqual(codeCheckouts(ws), before, 'the code checkouts are preserved');
  });
});
