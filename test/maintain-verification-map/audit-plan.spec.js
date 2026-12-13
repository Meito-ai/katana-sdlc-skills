import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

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

/** A temp repo holding the fixture product and pack; returns `{ root, repo, initial }`. */
function fixtureRepo(t, files = FIXTURE_PRODUCT_FILES) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-maintain-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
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

describe('factory repo: audit a child repo at its remote default branch, land on a new child branch', () => {
  const FACTORY_AGENTS = [
    '# Team factory',
    '',
    '<!-- factory-repo:start -->',
    '## Other Repos',
    '',
    'shop (fixture product): ../shop. Clone from ../origin.git if missing.',
    '<!-- factory-repo:end -->',
    '',
  ].join('\n');

  const drifted = FIXTURE_PRODUCT_FILES['src/cli.mjs'].replace('usage: cli.mjs', 'usage: node src/cli.mjs');

  /** root/{factory, origin.git, shop}: shop is a clone one commit behind origin, with an uncommitted edit. */
  function factoryLayout(t) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-maintain-factory-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const factory = join(root, 'factory');
    git(root, 'init', '-q', '-b', 'main', factory);
    writeFiles(factory, { 'AGENTS.md': FACTORY_AGENTS });
    commitAll(factory, 'chore: factory repo');

    const seed = join(root, 'seed');
    git(root, 'init', '-q', '-b', 'main', seed);
    writeFiles(seed, FIXTURE_PRODUCT_FILES);
    const initial = commitAll(seed, 'feat: fixture product and verification pack');
    git(root, 'init', '-q', '--bare', '-b', 'main', join(root, 'origin.git'));
    git(seed, 'remote', 'add', 'origin', join(root, 'origin.git'));
    git(seed, 'push', '-q', 'origin', 'main');

    const shop = join(root, 'shop');
    git(root, 'clone', '-q', join(root, 'origin.git'), shop);
    writeFiles(seed, { 'src/cli.mjs': drifted });
    const remoteHead = commitAll(seed, 'refactor(cli): clearer usage line');
    git(seed, 'push', '-q', 'origin', 'main');
    writeFiles(shop, { 'src/cli.mjs': `${FIXTURE_PRODUCT_FILES['src/cli.mjs']}// someone's work in progress\n` });
    return { root, factory, shop, initial, remoteHead };
  }

  const untouched = (shop, initial) => {
    assert.equal(git(shop, 'rev-parse', 'HEAD'), initial, 'the child checkout stays where it was');
    assert.equal(git(shop, 'branch', '--show-current'), 'main');
    assert.match(readFileSync(join(shop, 'src/cli.mjs'), 'utf8'), /someone's work in progress/);
  };

  function open(t, cwd, args) {
    const res = run(cwd, ['open', ...args]);
    assert.equal(res.code, 0, res.stderr);
    const opened = JSON.parse(res.stdout);
    t.after(() => spawnSync('git', ['worktree', 'remove', '--force', opened.worktree], { cwd: opened.repo }));
    return opened;
  }

  test('plan run from a factory repo itself blocks: missing repo, listing each recorded child to pass as repo', (t) => {
    const { root, factory, shop } = factoryLayout(t);
    const plain = join(root, 'www');
    git(root, 'init', '-q', '-b', 'main', plain);
    writeFiles(plain, { 'index.html': '<h1>hi</h1>\n' });
    commitAll(plain, 'feat: site');
    writeFiles(factory, {
      'AGENTS.md': FACTORY_AGENTS.replace(
        '<!-- factory-repo:end -->',
        'More by area: [web](docs/repos/web.md).\n<!-- factory-repo:end -->',
      ),
      'docs/repos/web.md': [
        '## Other Repos',
        '',
        'www (marketing site): ../www. Clone from git@example.test:team/www.git if missing.',
        'billing (billing service): ../billing. Clone from git@example.test:team/billing.git if missing. Bare-clone layout.',
        '',
      ].join('\n'),
    });
    commitAll(factory, 'docs: web area');

    const res = run(factory, ['plan']);
    assert.equal(res.code, 1);
    assert.deepEqual(res.stderr.split('\n'), [
      'blocked: missing repo',
      'a factory repo holds no pack: pass one child repo below as repo',
      `- shop (fixture product): repo=${shop} · pack docs/verification at origin/main`,
      `- www (marketing site): repo=${plain} · no pack at HEAD`,
      `- billing (billing service): repo=${join(root, 'billing')} · not on disk, clone from git@example.test:team/billing.git`,
    ]);
  });

  test('open fetches, pins the remote default branch and opens a clean detached worktree outside the child', (t) => {
    const { factory, shop, initial, remoteHead } = factoryLayout(t);
    const opened = open(t, factory, ['--repo', '../shop']);
    assert.equal(opened.repo, shop);
    assert.equal(opened.ref, 'origin/main');
    assert.equal(opened.head, remoteHead);
    assert.equal(opened.fetched, true);
    assert.equal(opened.branch, `verification-map-audit-${remoteHead.slice(0, 7)}`);
    assert.ok(!opened.worktree.startsWith(shop), 'the worktree sits outside the child checkout');
    assert.equal(git(opened.worktree, 'rev-parse', 'HEAD'), remoteHead);
    assert.equal(git(opened.worktree, 'status', '--porcelain'), '');
    untouched(shop, initial);

    const planned = plan(opened.worktree, ['--surfaces', 'cli']);
    assert.equal(planned.head, remoteHead);
    assert.deepEqual(planned.churn.changed, ['src/cli.mjs']);
  });

  test('open takes an explicit ref and branch, and blocks on a bad ref, a taken or invalid branch, or no default', (t) => {
    const { factory, shop, initial } = factoryLayout(t);
    const opened = open(t, factory, ['--repo', shop, '--ref', initial, '--branch', 'audit/pack']);
    assert.equal(opened.head, initial);
    assert.equal(opened.branch, 'audit/pack');

    const blockedWith = (args, reason) => {
      const res = run(factory, ['open', '--repo', shop, ...args]);
      assert.equal(res.code, 1, res.stdout);
      assert.equal(res.stderr.split('\n')[0], `blocked: ${reason}`);
    };
    blockedWith(['--ref', 'no-such-ref'], 'invalid ref no-such-ref');
    blockedWith(['--branch', 'main'], 'branch main already exists');
    blockedWith(['--branch', 'bad..name'], 'invalid branch name bad..name');

    git(shop, 'remote', 'remove', 'origin');
    blockedWith([], 'missing ref');
    const missing = run(factory, ['open', '--repo', join(shop, '..', 'nowhere')]);
    assert.equal(missing.stderr.split('\n')[0], 'blocked: missing repo');
  });

  test('land with --ref and --branch creates the child branch at the proved candidate and touches no checkout', (t) => {
    const { root, factory, shop, initial, remoteHead } = factoryLayout(t);
    const opened = open(t, factory, ['--repo', shop]);
    const feature = FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'].replace('aggregate order', 'aggregate all order');
    const sha = candidate(t, root, opened.worktree, remoteHead, { 'docs/verification/features/cli-summary.md': feature });
    const proof = proofReport(join(root, 'proof.md'), sha, ALL_CASES);
    const args = ['land', '--head', remoteHead, '--candidate', sha, '--pack', 'docs/verification', '--proof', proof, '--ref', 'origin/main', '--branch', opened.branch];

    const res = run(opened.worktree, args);
    assert.equal(res.code, 0, res.stderr);
    assert.equal(res.stdout, `landed: ${sha} on ${opened.branch}`);
    assert.equal(git(shop, 'rev-parse', `refs/heads/${opened.branch}`), sha);
    assert.equal(git(shop, 'rev-parse', `${opened.branch}^`), remoteHead);
    assert.equal(git(opened.worktree, 'rev-parse', 'HEAD'), remoteHead, 'the audit worktree is not moved');
    untouched(shop, initial);

    const again = run(opened.worktree, args);
    assert.equal(again.stderr.split('\n')[0], `blocked: branch ${opened.branch} already exists`);
  });

  test('land refuses when the audited ref moved, and needs --ref and --branch together', (t) => {
    const { root, factory, shop, remoteHead } = factoryLayout(t);
    const opened = open(t, factory, ['--repo', shop]);
    const sha = candidate(t, root, opened.worktree, remoteHead, { 'docs/verification/README.md': `${FIXTURE_PRODUCT_FILES['docs/verification/README.md']}\n` });
    const proof = proofReport(join(root, 'proof.md'), sha, ALL_CASES);
    const base = ['land', '--head', remoteHead, '--candidate', sha, '--pack', 'docs/verification', '--proof', proof];

    const half = run(opened.worktree, [...base, '--branch', opened.branch]);
    assert.equal(half.code, 1);
    assert.match(half.stderr, /--ref and --branch go together/);

    git(shop, 'update-ref', 'refs/remotes/origin/main', `${remoteHead}^`);
    const moved = run(opened.worktree, [...base, '--ref', 'origin/main', '--branch', opened.branch]);
    assert.equal(moved.stderr.split('\n')[0], 'blocked: checkout changed');
    assert.match(moved.stderr, /ref origin\/main moved/);
    assert.equal(spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${opened.branch}`], { cwd: shop }).status, 1);
  });
});
