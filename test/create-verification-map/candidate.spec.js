import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { MAP, MAP_FILES, advanceOrigin, driveProductMap, homeWorkspace, participantLines, renderProductReport } from '../helpers/product-map-fixture.js';
import { FIXTURE_PRODUCT_FILES, driveFixtureSelection, renderFeaturesOnlyReport } from '../helpers/verification-fixture.js';

const atomic = new URL('../../src/skills/sdlc/atomic/', import.meta.url);
const featurePlan = fileURLToPath(new URL('verify-behavior/scripts/feature-plan.mjs', atomic));
const checkPackIndex = fileURLToPath(new URL('verify-behavior/scripts/check-pack-index.mjs', atomic));
const candidateScript = fileURLToPath(
  new URL('../../src/skills/sdlc/flows/create-verification-map/scripts/candidate.mjs', import.meta.url),
);

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.test',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.test',
};
const env = { ...process.env, ...IDENTITY };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env }).trim();
const node = (cwd, args) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8', env }).trim();

const AGENTS_MD = [
  '# Product',
  '',
  'Notes the user owns.',
  '',
  '<!-- katana-skills:start -->',
  '## Katana skills',
  '',
  '### Implementation',
  '',
  'Checks: `npm test`',
  '<!-- katana-skills:end -->',
  '',
].join('\n');

/** A product repo with one commit, plus a run folder outside its working tree. */
function fixture(t, files = { 'AGENTS.md': AGENTS_MD, 'src/app.mjs': 'console.log("app");\n' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-cvm-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  git(root, 'init', '-q', '-b', 'main', repo);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'product');
  return { repo, run: join(root, 'run'), head: git(repo, 'rev-parse', 'HEAD') };
}

function candidate(repo, ...args) {
  const result = spawnSync(process.execPath, [candidateScript, ...args], { cwd: repo, encoding: 'utf8', env });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // not JSON
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

test('AC1: begin opens the draft on an isolated candidate at the original HEAD, apart from the active checkout', (t) => {
  const { repo, run, head } = fixture(t);

  const begun = candidate(repo, 'begin', '--run', run, '--pack', 'docs/verification');

  assert.equal(begun.status, 0, begun.stderr);
  assert.equal(begun.json.originalHead, head);
  assert.equal(begun.json.branch, 'main');
  assert.equal(begun.json.pack, 'docs/verification');
  const dir = begun.json.candidate;
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
  assert.notEqual(realpathSync(dir), realpathSync(repo));
  assert.equal(git(repo, 'status', '--porcelain'), '');
});

test('begin refuses a dirty checkout and creates no candidate', (t) => {
  const { repo, run } = fixture(t);
  writeFileSync(join(repo, 'src/app.mjs'), 'console.log("edited");\n');

  const begun = candidate(repo, 'begin', '--run', run, '--pack', 'docs/verification');

  assert.equal(begun.status, 1);
  assert.match(begun.stdout, /^blocked: uncommitted changes/m);
  assert.ok(!existsSync(join(run, 'candidate')));
});

/** Writes a conforming two-feature pack into `dir/pack`. */
function draftPack(dir, pack, note = '') {
  const root = join(dir, pack);
  mkdirSync(join(root, 'features'), { recursive: true });
  writeFileSync(join(root, 'README.md'), [
    '# Verification pack', '', '## Surfaces', '', '### Surface: cli', '', `Launch: node src/app.mjs${note}`, '',
    '## Feature Index', '',
    '| Feature ID | Surface | Summary | File |', '|---|---|---|---|',
    '| app-hello | cli | Prints a greeting | [features/app-hello.md](features/app-hello.md) |', '',
  ].join('\n'));
  writeFileSync(join(root, 'features/app-hello.md'), '# app-hello\n\n## Cases\n\n### prints\n\nPrints `app`.\n');
}

function begun(t) {
  const fx = fixture(t);
  const opened = candidate(fx.repo, 'begin', '--run', fx.run, '--pack', 'docs/verification');
  assert.equal(opened.status, 0, opened.stderr);
  return { ...fx, dir: opened.json.candidate };
}

test('seal commits a pack-only draft on the candidate and leaves the active checkout alone', (t) => {
  const { repo, run, head, dir } = begun(t);
  draftPack(dir, 'docs/verification');

  const sealed = candidate(repo, 'seal', '--run', run);

  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
  assert.equal(sealed.json.sha, git(dir, 'rev-parse', 'HEAD'));
  assert.equal(sealed.json.correction, 0);
  assert.equal(git(dir, 'rev-parse', 'HEAD~1'), head);
  assert.equal(git(dir, 'status', '--porcelain'), '');
  assert.deepEqual(git(dir, 'diff', '--name-only', head, 'HEAD').split('\n').sort(), [
    'docs/verification/README.md',
    'docs/verification/features/app-hello.md',
  ]);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
  assert.ok(!existsSync(join(repo, 'docs/verification')));
});

test('seal refuses a draft that edits anything outside the pack', (t) => {
  const { repo, run, head, dir } = begun(t);
  draftPack(dir, 'docs/verification');
  writeFileSync(join(dir, 'src/app.mjs'), 'console.log("patched to pass");\n');

  const sealed = candidate(repo, 'seal', '--run', run);

  assert.equal(sealed.status, 1);
  assert.match(sealed.stdout, /^blocked: draft escapes the pack: src\/app\.mjs$/m);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head);
});

test('AC5: seal allows the first draft and three corrections, then reports the budget exhausted', (t) => {
  const { repo, run, dir } = begun(t);
  for (let n = 0; n <= 3; n += 1) {
    draftPack(dir, 'docs/verification', ` # attempt ${n}`);
    const sealed = candidate(repo, 'seal', '--run', run);
    assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
    assert.equal(sealed.json.correction, n);
  }
  draftPack(dir, 'docs/verification', ' # attempt 4');

  const fifth = candidate(repo, 'seal', '--run', run);

  assert.equal(fifth.status, 1);
  assert.match(fifth.stdout, /^blocked: correction budget exhausted/m);
});

/** A `verify-change mode=features-only` report stamped with `sha`. */
function proofReport(path, sha, rows) {
  writeFileSync(path, [
    '# Verification report', '', `Commit: ${sha}`, 'Branch: detached', '', '## Checks', 'Checks: skipped', '',
    '## Mutation', 'Mutation: skipped', '', '## Evidence', 'Evidence: /tmp/evidence',
    '| Criterion | Result | Where |', '|---|---|---|',
    ...rows.map(([id, result, where]) => `| Feature: ${id} | ${result} | ${where} |`), '',
  ].join('\n'));
  return path;
}

function sealedDraft(t) {
  const fx = begun(t);
  draftPack(fx.dir, 'docs/verification');
  const sealed = candidate(fx.repo, 'seal', '--run', fx.run);
  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
  return { ...fx, sha: sealed.json.sha };
}

test('AC3, AC4: check accepts a proved journey and keeps each unreachable feature as a named gap', (t) => {
  const { repo, run, sha } = sealedDraft(t);
  const journeys = proofReport(join(run, 'journeys.md'), sha, [['app-hello/prints', 'evidence', 'stdout `app` · `hello.txt`']]);
  const features = proofReport(join(run, 'features.md'), sha, [
    ['app-hello/prints-twice', 'evidence', 'stdout · `twice.txt`'],
    ['billing/invoice', 'gap', 'missing BILLING_TOKEN · attempted `node src/app.mjs invoice`'],
  ]);

  const checked = candidate(repo, 'check', '--run', run, '--journeys', journeys, '--features', features);

  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.equal(checked.json.sha, sha);
  assert.equal(checked.json.evidence, 2);
  assert.equal(checked.json.fail, 0);
  assert.deepEqual(checked.json.gaps, [
    { case: 'billing/invoice', where: 'missing BILLING_TOKEN · attempted `node src/app.mjs invoice`' },
  ]);
});

test('AC5: check keeps the pack a draft when no journey succeeds', (t) => {
  const { repo, run, sha } = sealedDraft(t);
  const journeys = proofReport(join(run, 'journeys.md'), sha, [['app-hello/prints', 'gap', 'startup failed · `npm start` exit 1']]);

  const checked = candidate(repo, 'check', '--run', run, '--journeys', journeys);

  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^blocked: no journey succeeded/m);
});

test('AC5: check keeps the pack a draft when a reachable case fails', (t) => {
  const { repo, run, sha } = sealedDraft(t);
  const journeys = proofReport(join(run, 'journeys.md'), sha, [['app-hello/prints', 'evidence', '`hello.txt`']]);
  const features = proofReport(join(run, 'features.md'), sha, [['app-hello/exit-code', 'fail', 'exit 3, expected 0 · `exit.txt`']]);

  const checked = candidate(repo, 'check', '--run', run, '--journeys', journeys, '--features', features);

  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^blocked: a reachable case failed: app-hello\/exit-code/m);
});

test('check refuses proof of any revision other than the sealed candidate', (t) => {
  const { repo, run, head } = sealedDraft(t);
  const journeys = proofReport(join(run, 'journeys.md'), head, [['app-hello/prints', 'evidence', '`hello.txt`']]);

  const checked = candidate(repo, 'check', '--run', run, '--journeys', journeys);

  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^blocked: .*journeys\.md verifies [0-9a-f]{40}, not the candidate/m);
});

test('AC4: check refuses a gap that names no missing prerequisite or attempted route', (t) => {
  const { repo, run, sha } = sealedDraft(t);
  const journeys = proofReport(join(run, 'journeys.md'), sha, [['app-hello/prints', 'evidence', '`hello.txt`']]);
  const features = proofReport(join(run, 'features.md'), sha, [['billing/invoice', 'gap', '']]);

  const checked = candidate(repo, 'check', '--run', run, '--journeys', journeys, '--features', features);

  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^blocked: gap without its obstacle: billing\/invoice/m);
});

function provedDraft(t, files) {
  const fx = files ? (() => {
    const base = fixture(t, files);
    const opened = candidate(base.repo, 'begin', '--run', base.run, '--pack', 'docs/verification');
    assert.equal(opened.status, 0, opened.stdout + opened.stderr);
    return { ...base, dir: opened.json.candidate };
  })() : begun(t);
  draftPack(fx.dir, 'docs/verification');
  const sealed = candidate(fx.repo, 'seal', '--run', fx.run);
  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
  const journeys = proofReport(join(fx.run, 'journeys.md'), sealed.json.sha, [['app-hello/prints', 'evidence', '`hello.txt`']]);
  const checked = candidate(fx.repo, 'check', '--run', fx.run, '--journeys', journeys);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  return { ...fx, sha: sealed.json.sha, journeys };
}

test('AC6: apply records the proved pack and its Verification: line in one commit on the original branch', (t) => {
  const { repo, run, head, sha, dir, journeys } = provedDraft(t);

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.equal(git(repo, 'symbolic-ref', '--short', 'HEAD'), 'main');
  assert.equal(git(repo, 'rev-parse', 'HEAD~1'), head);
  assert.equal(applied.json.commit, git(repo, 'rev-parse', 'HEAD'));
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.equal(git(repo, 'rev-parse', 'HEAD:docs/verification'), git(repo, 'rev-parse', `${sha}:docs/verification`));
  assert.deepEqual(git(repo, 'diff', '--name-only', head, 'HEAD').split('\n').sort(), [
    'AGENTS.md',
    'docs/verification/README.md',
    'docs/verification/features/app-hello.md',
  ]);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), AGENTS_MD.replace(
    'Checks: `npm test`\n',
    'Checks: `npm test`\nVerification: docs/verification\n',
  ));
  assert.ok(!existsSync(dir), 'the candidate worktree is removed');
  assert.ok(existsSync(journeys), 'the proof reports stay in the run folder');
});

test('AC6: apply writes the pointer where the katana block lives, replacing a disabled one, and adds no second block', (t) => {
  const claude = '# Claude\n\n<!-- katana-skills:start -->\n## Katana skills\n\n### Implementation\n\nChecks: `npm test`\nVerification: none\n\n### PR descriptions\n\nUse visual-pr.\n<!-- katana-skills:end -->\n';
  const agents = '# Product\n\nNo katana block here.\n';
  const { repo, run } = provedDraft(t, { 'AGENTS.md': agents, 'CLAUDE.md': claude, 'src/app.mjs': '' });

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), agents);
  assert.equal(readFileSync(join(repo, 'CLAUDE.md'), 'utf8'), claude.replace('Verification: none', 'Verification: docs/verification'));
});

test('AC6: apply starts a katana block in AGENTS.md when no file has one', (t) => {
  const { repo, run } = provedDraft(t, { 'AGENTS.md': '# Product\n\nNo katana block yet.\n', 'src/app.mjs': '' });

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), [
    '# Product', '', 'No katana block yet.', '',
    '<!-- katana-skills:start -->', '## Katana skills', '', '### Implementation', '', 'Verification: docs/verification',
    '<!-- katana-skills:end -->', '',
  ].join('\n'));
});

test('apply leaves a CLAUDE.md that defers to AGENTS.md untouched', (t) => {
  const { repo, run, head } = provedDraft(t, { 'AGENTS.md': AGENTS_MD, 'CLAUDE.md': '@AGENTS.md\n', 'src/app.mjs': '' });

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.ok(!git(repo, 'diff', '--name-only', head, 'HEAD').split('\n').includes('CLAUDE.md'));
});

function assertNothingInstalled(repo, headBefore) {
  assert.equal(git(repo, 'rev-parse', 'HEAD'), headBefore);
  assert.ok(!existsSync(join(repo, 'docs/verification')), 'no pack in the active checkout');
  assert.doesNotMatch(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), /^Verification:/m);
}

test('AC7: apply installs nothing when the original HEAD moved after the proof', (t) => {
  const { repo, run, head } = provedDraft(t);
  writeFileSync(join(repo, 'src/app.mjs'), 'console.log("moved on");\n');
  git(repo, 'commit', '-q', '-am', 'meanwhile');
  const moved = git(repo, 'rev-parse', 'HEAD');

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 1);
  assert.match(applied.stdout, new RegExp(`^blocked: nothing installed: HEAD moved from ${head} to ${moved}`, 'm'));
  assertNothingInstalled(repo, moved);
});

test('AC7: apply installs nothing when the checkout has uncommitted changes', (t) => {
  const { repo, run, head } = provedDraft(t);
  writeFileSync(join(repo, 'notes.txt'), 'scratch\n');

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 1);
  assert.match(applied.stdout, /^blocked: nothing installed: checkout has uncommitted changes: notes\.txt/m);
  assertNothingInstalled(repo, head);
});

test('AC7: apply installs nothing when the candidate changed after its proof', (t) => {
  const { repo, run, head, dir } = provedDraft(t);
  writeFileSync(join(dir, 'docs/verification/features/app-hello.md'), '# app-hello\n\nweakened\n');
  git(dir, 'commit', '-q', '--no-verify', '-am', 'unproved edit');

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 1);
  assert.match(applied.stdout, /^blocked: nothing installed: the candidate moved from [0-9a-f]{40} to [0-9a-f]{40}/m);
  assertNothingInstalled(repo, head);
});

test('AC7: a correction sealed after the proof needs a new proof before apply', (t) => {
  const { repo, run, head, dir } = provedDraft(t);
  draftPack(dir, 'docs/verification', ' # corrected');
  assert.equal(candidate(repo, 'seal', '--run', run).status, 0);

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 1);
  assert.match(applied.stdout, /^blocked: the candidate has no accepted proof/m);
  assertNothingInstalled(repo, head);
});

test('AC5: discard after a rejected draft keeps the diagnostics and leaves the active pack and pointer unchanged', (t) => {
  const { repo, run, head, dir, journeys } = provedDraft(t);
  const agentsBefore = readFileSync(join(repo, 'AGENTS.md'), 'utf8');
  writeFileSync(join(dir, 'docs/verification/features/app-hello.md'), '# app-hello\n\nunsealed note\n');

  const discarded = candidate(repo, 'discard', '--run', run);

  assert.equal(discarded.status, 0, discarded.stdout + discarded.stderr);
  assert.ok(!existsSync(dir), 'the candidate worktree is removed');
  assert.ok(existsSync(journeys), 'the proof reports stay');
  const patch = readFileSync(discarded.json.draft, 'utf8');
  assert.match(patch, /docs\/verification\/README\.md/);
  assert.match(patch, /unsealed note/);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(repo, 'AGENTS.md'), 'utf8'), agentsBefore);
  assert.equal(candidate(repo, 'apply', '--run', run).status, 1, 'a discarded candidate cannot be applied');
});

test('begin refuses a location that already holds a pack', (t) => {
  const { repo, run } = fixture(t, {
    'AGENTS.md': AGENTS_MD,
    'qa/map/README.md': '# Existing pack\n\n## Feature Index\n',
  });

  const begun = candidate(repo, 'begin', '--run', run, '--pack', 'qa/map/');

  assert.equal(begun.status, 1);
  assert.match(begun.stdout, /^blocked: a pack already exists at qa\/map/m);
  assert.ok(!existsSync(join(run, 'candidate')));
});

test('begin refuses to open a second candidate over an open one', (t) => {
  const { repo, run } = begun(t);

  const again = candidate(repo, 'begin', '--run', run, '--pack', 'docs/verification');

  assert.equal(again.status, 1);
  assert.match(again.stdout, /^blocked: a candidate is already open in /m);
});

test('AC1, AC3, AC4, AC6: a multi-surface pack drafted on the candidate is proved by verify-change and then resolves from the active checkout', async (t) => {
  const PACK = 'docs/verification';
  const packFiles = Object.entries(FIXTURE_PRODUCT_FILES).filter(([path]) => path.startsWith(`${PACK}/`));
  const product = Object.fromEntries(Object.entries(FIXTURE_PRODUCT_FILES).filter(([path]) => !path.startsWith(`${PACK}/`)));
  product['AGENTS.md'] = product['AGENTS.md'].replace(/^Verification: .*\n/m, '');
  const { repo, run, head } = fixture(t, product);

  const opened = candidate(repo, 'begin', '--run', run, '--pack', PACK);
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  const dir = opened.json.candidate;
  for (const [path, text] of packFiles) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const index = spawnSync(process.execPath, [checkPackIndex, join(dir, PACK)], { encoding: 'utf8' });
  assert.equal(index.status, 0, index.stdout + index.stderr);
  const sealed = candidate(repo, 'seal', '--run', run);
  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);

  // One journey per surface, through verify-change's own preflight, in the candidate.
  const output = join(run, 'proof-0-journeys.md');
  const evidence = join(run, 'evidence-0', 'journeys');
  const planned = spawnSync(process.execPath, [featurePlan, 'plan', '--mode', 'features-only',
    '--features', 'orders-export,cli-summary', '--verification-map', PACK, '--output', output, '--evidence', evidence],
  { cwd: dir, encoding: 'utf8' });
  assert.equal(planned.status, 0, planned.stdout + planned.stderr);
  const plan = JSON.parse(planned.stdout);
  assert.equal(plan.head, sealed.json.sha, 'the proof pins the sealed candidate, not the original HEAD');
  const { rows } = await driveFixtureSelection({ repo: dir, plan, evidenceDir: evidence, env: { ORDERS_API_TOKEN: '' } });
  const confirmed = spawnSync(process.execPath, [featurePlan, 'confirm', '--head', plan.head, '--output', output, '--evidence', evidence],
    { cwd: dir, encoding: 'utf8' });
  assert.equal(confirmed.status, 0, confirmed.stdout + confirmed.stderr);
  writeFileSync(output, renderFeaturesOnlyReport({ head: plan.head, evidenceDir: evidence, rows }));

  const checked = candidate(repo, 'check', '--run', run, '--journeys', output);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.equal(checked.json.evidence, 2);
  assert.deepEqual(checked.json.gaps.map((g) => g.case), ['orders-export/filtered-csv'], 'the missing credential stays a named gap');
  assert.match(checked.json.gaps[0].where, /ORDERS_API_TOKEN/);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head);
  assert.ok(!existsSync(join(repo, PACK)), 'the draft never touched the active checkout');

  const applied = candidate(repo, 'apply', '--run', run);
  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  const resolved = spawnSync(process.execPath, [featurePlan, 'plan', '--mode', 'features-only', '--features', 'all',
    '--output', join(run, 'after.md'), '--evidence', join(run, 'after-evidence')], { cwd: repo, encoding: 'utf8' });
  assert.equal(resolved.status, 0, resolved.stdout + resolved.stderr);
  const after = JSON.parse(resolved.stdout);
  assert.equal(realpathSync(after.pack), realpathSync(join(repo, PACK)), 'verify-change resolves the pack through the new Verification: line');
  assert.deepEqual(after.features.map((f) => f.id), ['orders-export', 'cli-summary']);
});

test('seal refuses a product change committed straight onto the candidate', (t) => {
  const { repo, run, dir } = begun(t);
  writeFileSync(join(dir, 'src/app.mjs'), 'console.log("patched to pass");\n');
  git(dir, 'commit', '-q', '-am', 'sneak a product fix in');
  draftPack(dir, 'docs/verification');

  const sealed = candidate(repo, 'seal', '--run', run);

  assert.equal(sealed.status, 1);
  assert.match(sealed.stdout, /^blocked: draft escapes the pack: src\/app\.mjs$/m);
});

test('seal accepts pack paths that porcelain output would quote or split', (t) => {
  const { repo, run, dir } = begun(t);
  draftPack(dir, 'docs/verification');
  writeFileSync(join(dir, 'docs/verification/features/old -> new "notes".md'), 'notes\n');

  const sealed = candidate(repo, 'seal', '--run', run);

  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
});

test('AC5: seal reports the exhausted budget before the agent drafts a fifth version', (t) => {
  const { repo, run, dir } = begun(t);
  for (let n = 0; n <= 3; n += 1) {
    draftPack(dir, 'docs/verification', ` # attempt ${n}`);
    assert.equal(candidate(repo, 'seal', '--run', run).status, 0);
  }

  const fifth = candidate(repo, 'seal', '--run', run);

  assert.equal(fifth.status, 1);
  assert.match(fifth.stdout, /^blocked: correction budget exhausted/m);
});

test('AC3: check refuses a proof that leaves an indexed feature or a surface journey out', (t) => {
  const { repo, run, dir } = begun(t);
  draftPack(dir, 'docs/verification');
  const readme = join(dir, 'docs/verification/README.md');
  writeFileSync(readme, readFileSync(readme, 'utf8').replace(
    '| app-hello | cli |',
    '| app-api | api | Serves health | [features/app-api.md](features/app-api.md) |\n| app-hello | cli |',
  ));
  writeFileSync(join(dir, 'docs/verification/features/app-api.md'), '# app-api\n\n## Cases\n\n### health\n\nReturns 200.\n');
  const sealed = candidate(repo, 'seal', '--run', run);
  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
  const sha = sealed.json.sha;

  const cliOnly = proofReport(join(run, 'j1.md'), sha, [['app-hello/prints', 'evidence', '`hello.txt`']]);
  const missingFeature = candidate(repo, 'check', '--run', run, '--journeys', cliOnly);
  assert.equal(missingFeature.status, 1);
  assert.match(missingFeature.stdout, /^blocked: no journey for surface api/m);

  const apiLater = proofReport(join(run, 'f1.md'), sha, [['app-api/health', 'evidence', '`health.txt`']]);
  const lateSurface = candidate(repo, 'check', '--run', run, '--journeys', cliOnly, '--features', apiLater);
  assert.equal(lateSurface.status, 1);
  assert.match(lateSurface.stdout, /^blocked: no journey for surface api/m);

  const both = proofReport(join(run, 'j2.md'), sha, [
    ['app-hello/prints', 'evidence', '`hello.txt`'],
    ['app-api/health', 'gap', 'commit ' + sha],
  ]);
  const commitOnly = candidate(repo, 'check', '--run', run, '--journeys', both);
  assert.equal(commitOnly.status, 1);
  assert.match(commitOnly.stdout, /^blocked: gap without its obstacle: app-api\/health/m);

  const unknown = proofReport(join(run, 'j3.md'), sha, [
    ['app-hello/prints', 'evidence', '`hello.txt`'],
    ['app-api/health', 'skipped', 'later'],
  ]);
  const odd = candidate(repo, 'check', '--run', run, '--journeys', unknown);
  assert.equal(odd.status, 1);
  assert.match(odd.stdout, /^blocked: unknown result skipped for app-api\/health/m);
});

test('AC3: check refuses a proof that never exercised an indexed feature', (t) => {
  const { repo, run, dir } = begun(t);
  draftPack(dir, 'docs/verification');
  const readme = join(dir, 'docs/verification/README.md');
  writeFileSync(readme, readFileSync(readme, 'utf8').replace(
    '| app-hello | cli |',
    '| app-bye | cli | Says bye | [features/app-bye.md](features/app-bye.md) |\n| app-hello | cli |',
  ));
  writeFileSync(join(dir, 'docs/verification/features/app-bye.md'), '# app-bye\n\n## Cases\n\n### bye\n\nPrints bye.\n');
  const sealed = candidate(repo, 'seal', '--run', run);
  const journeys = proofReport(join(run, 'j.md'), sealed.json.sha, [['app-hello/prints', 'evidence', '`hello.txt`']]);

  const checked = candidate(repo, 'check', '--run', run, '--journeys', journeys);

  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^blocked: features never exercised: app-bye/m);
});

test('AC6: apply installs exactly the proved pack over a tracked custom directory, deletions included', (t) => {
  const base = fixture(t, { 'AGENTS.md': AGENTS_MD, 'qa/map/old-notes.md': 'stale\n', 'src/app.mjs': '' });
  const opened = candidate(base.repo, 'begin', '--run', base.run, '--pack', 'qa/map');
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  const dir = opened.json.candidate;
  rmSync(join(dir, 'qa/map/old-notes.md'));
  draftPack(dir, 'qa/map');
  const sealed = candidate(base.repo, 'seal', '--run', base.run);
  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
  const journeys = proofReport(join(base.run, 'j.md'), sealed.json.sha, [['app-hello/prints', 'evidence', '`hello.txt`']]);
  assert.equal(candidate(base.repo, 'check', '--run', base.run, '--journeys', journeys).status, 0);

  const applied = candidate(base.repo, 'apply', '--run', base.run);

  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.equal(git(base.repo, 'rev-parse', 'HEAD:qa/map'), git(base.repo, 'rev-parse', `${sealed.json.sha}:qa/map`));
  assert.ok(!existsSync(join(base.repo, 'qa/map/old-notes.md')));
});

test('AC7: apply rolls back and installs nothing when the commit itself fails', (t) => {
  const { repo, run, head, dir } = provedDraft(t);
  const hooks = join(dirname(run), 'hooks');
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\necho "lint says no" >&2\nexit 1\n', { mode: 0o755 });
  git(repo, 'config', 'core.hooksPath', hooks);

  const applied = candidate(repo, 'apply', '--run', run);

  assert.equal(applied.status, 1);
  assert.match(applied.stdout, /^blocked: commit failed, nothing installed: lint says no/m);
  assertNothingInstalled(repo, head);
  assert.equal(git(repo, 'status', '--porcelain'), '');
  assert.ok(existsSync(dir), 'the proved candidate stays for another attempt');
});

// ---------------------------------------------------------------------------
// Home route (MEI-300): run from a home repo, one product map recorded in the home repo itself,
// proved against pinned revisions of the code repos it spans
// ---------------------------------------------------------------------------

/** A home repo with no map yet and its linked repos `shop` and `payments`, plus a run folder. */
function home(t, options) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-cvm-home-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ws = homeWorkspace(join(root, 'team'), { withMap: false, ...options });
  return { ...ws, root, run: join(root, 'run') };
}

const codeCheckouts = (ws) => [ws.shop, ws.payments].filter(Boolean).map((r) => ({
  head: git(r.path, 'rev-parse', 'HEAD'),
  branch: git(r.path, 'branch', '--show-current'),
  worktrees: git(r.path, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length,
}));

/** Begins a home run pinning `repos`, drafts the product map on the candidate and seals it. */
function sealedProductMap(t, options) {
  const ws = home(t, options);
  const lines = participantLines([ws.shop, ws.payments]);
  const participants = join(ws.root, 'participants.txt');
  writeFileSync(participants, `${lines}\n`);
  const opened = candidate(ws.home, 'begin', '--run', ws.run, '--pack', MAP, '--participants', participants);
  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  for (const [path, text] of Object.entries(MAP_FILES)) {
    mkdirSync(dirname(join(opened.json.candidate, path)), { recursive: true });
    writeFileSync(join(opened.json.candidate, path), text);
  }
  const sealed = candidate(ws.home, 'seal', '--run', ws.run);
  assert.equal(sealed.status, 0, sealed.stdout + sealed.stderr);
  return { ...ws, lines, opened: opened.json, sha: sealed.json.sha, dir: opened.json.candidate };
}

/** Proves the sealed map the way `verify-change` does: plan, pin, drive, confirm, release, report. */
function proveProductMap(ws, name, features) {
  const evidenceDir = join(ws.run, `evidence-${name}`);
  const output = join(ws.run, `proof-${name}.md`);
  const plan = JSON.parse(node(ws.dir, [featurePlan, 'plan', '--mode', 'features-only', '--features', features,
    '--verification-map', join(ws.dir, MAP), '--participants', ws.lines, '--output', output, '--evidence', evidenceDir]));
  const pinned = JSON.parse(node(ws.dir, [featurePlan, 'pin', '--participants', ws.lines]));
  const { rows } = driveProductMap({ features: plan.features, pins: Object.fromEntries(pinned.pins.map((p) => [p.name, p.worktree])), evidenceDir });
  node(ws.dir, [featurePlan, 'confirm', '--head', plan.head, '--output', output, '--evidence', evidenceDir, '--pins', pinned.dir]);
  node(ws.dir, [featurePlan, 'release', '--pins', pinned.dir]);
  writeFileSync(output, renderProductReport({ head: plan.head, evidenceDir, rows, participants: plan.participants.pinned }));
  return output;
}

test('MEI-300 AC1, AC3: a home run opens the candidate in the home repo and pins each participant at a full revision', (t) => {
  const ws = home(t);
  const before = codeCheckouts(ws);

  const opened = candidate(ws.home, 'begin', '--run', ws.run, '--pack', MAP, '--participants', participantLines([ws.shop, ws.payments]));

  assert.equal(opened.status, 0, opened.stdout + opened.stderr);
  assert.equal(opened.json.repo, ws.home);
  assert.equal(git(opened.json.candidate, 'rev-parse', 'HEAD'), ws.homeHead);
  assert.deepEqual(opened.json.participants, [
    { name: 'shop', ref: 'origin/main', revision: ws.shop.head, repo: ws.shop.path },
    { name: 'payments', ref: 'origin/main', revision: ws.payments.head, repo: ws.payments.path },
  ]);
  assert.equal(opened.json.pins, `shop@${ws.shop.head}: ${ws.shop.path}\npayments@${ws.payments.head}: ${ws.payments.path}`);
  assert.deepEqual(codeCheckouts(ws), before, 'no code checkout is touched');
});

test('MEI-300: begin refuses a participant it cannot pin, opening no candidate', (t) => {
  const ws = home(t);

  const opened = candidate(ws.home, 'begin', '--run', ws.run, '--pack', MAP, '--participants', `shop@no-such-ref: ${ws.shop.path}`);

  assert.equal(opened.status, 1);
  assert.match(opened.stdout, /^blocked: participant shop: revision no-such-ref not found/m);
  assert.ok(!existsSync(join(ws.run, 'candidate.json')));
});

test('MEI-300 AC1, AC3, AC4: a product map proved against pinned code revisions is recorded with its pointer in the home repo, leaving every code checkout as it was', (t) => {
  const ws = sealedProductMap(t);
  const before = codeCheckouts(ws);
  assert.equal(node(ws.dir, [checkPackIndex, join(ws.dir, MAP)]), '', 'the drafted map passes the index checker');
  const journeys = proveProductMap(ws, 'journeys', 'cli-summary,checkout-charge');
  assert.match(readFileSync(journeys, 'utf8'), new RegExp(`^\\| payments \\| ${ws.payments.head} \\|`, 'm'));

  const checked = candidate(ws.home, 'check', '--run', ws.run, '--journeys', journeys);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  const applied = candidate(ws.home, 'apply', '--run', ws.run);

  assert.equal(applied.status, 0, applied.stdout + applied.stderr);
  assert.equal(git(ws.home, 'rev-parse', 'HEAD~1'), ws.homeHead);
  assert.equal(git(ws.home, 'rev-parse', `HEAD:${MAP}`), git(ws.home, 'rev-parse', `${ws.sha}:${MAP}`));
  assert.match(readFileSync(join(ws.home, 'AGENTS.md'), 'utf8'), /^Verification: docs\/verification$/m);
  assert.deepEqual(git(ws.home, 'diff', '--name-only', ws.homeHead, 'HEAD').split('\n').sort(), [
    'AGENTS.md', `${MAP}/README.md`, `${MAP}/features/checkout-charge.md`, `${MAP}/features/cli-summary.md`,
  ]);
  assert.equal(git(ws.home, 'status', '--porcelain'), '');
  assert.deepEqual(codeCheckouts(ws), before, 'the code checkouts are preserved');
});

test('MEI-300 AC3: check refuses a proof that leaves out a participant or ran another revision of one', (t) => {
  const ws = sealedProductMap(t);
  const rows = ['| Feature: cli-summary/summary-counts | evidence | `a.txt` |', '| Feature: checkout-charge/charge-pending | evidence | `b.txt` |'];
  const report = (name, participants) => {
    const path = join(ws.run, name);
    writeFileSync(path, renderProductReport({ head: ws.sha, evidenceDir: '/tmp/e', rows, participants }));
    return path;
  };

  const missing = candidate(ws.home, 'check', '--run', ws.run, '--journeys', report('missing.md', [{ name: 'shop', revision: ws.shop.head }]));
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /^blocked: .*missing\.md does not pin participant payments at [0-9a-f]{40}/m);

  const other = candidate(ws.home, 'check', '--run', ws.run, '--journeys', report('other.md', [
    { name: 'shop', revision: ws.homeHead }, { name: 'payments', revision: ws.payments.head },
  ]));
  assert.equal(other.status, 1);
  assert.match(other.stdout, /^blocked: .*other\.md does not pin participant shop at /m);
});

test('MEI-300 AC5: apply installs nothing when a pinned participant moved after the proof', (t) => {
  const ws = sealedProductMap(t);
  const journeys = proveProductMap(ws, 'journeys', 'all');
  assert.equal(candidate(ws.home, 'check', '--run', ws.run, '--journeys', journeys).status, 0);
  const moved = advanceOrigin(ws.shop, { 'src/cli.mjs': '// moved on\n' }, 'feat: moved on');
  git(ws.shop.path, 'fetch', '-q', 'origin');

  const applied = candidate(ws.home, 'apply', '--run', ws.run);

  assert.equal(applied.status, 1);
  assert.match(applied.stdout, new RegExp(`^blocked: nothing installed: participant shop origin/main moved from ${ws.shop.head} to ${moved}`, 'm'));
  assert.equal(git(ws.home, 'rev-parse', 'HEAD'), ws.homeHead, 'the candidate stays uninstalled');
  assert.ok(!existsSync(join(ws.home, MAP)));
});

test('MEI-300: check refuses to accept a product map proved without pinned participants', (t) => {
  const ws = home(t);
  const opened = candidate(ws.home, 'begin', '--run', ws.run, '--pack', MAP);
  for (const [path, text] of Object.entries(MAP_FILES)) {
    mkdirSync(dirname(join(opened.json.candidate, path)), { recursive: true });
    writeFileSync(join(opened.json.candidate, path), text);
  }
  const sealed = candidate(ws.home, 'seal', '--run', ws.run);
  const journeys = join(ws.run, 'j.md');
  writeFileSync(journeys, renderProductReport({ head: sealed.json.sha, evidenceDir: '/tmp/e', participants: [], rows: [
    '| Feature: cli-summary/summary-counts | evidence | `a.txt` |', '| Feature: checkout-charge/charge-pending | evidence | `b.txt` |',
  ] }));

  const checked = candidate(ws.home, 'check', '--run', ws.run, '--journeys', journeys);

  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^blocked: a product map needs pinned participants: begin again with --participants/m);
});

test('MEI-300: begin reads participants in a code fence and refuses a path that is no git repository', (t) => {
  const ws = home(t);
  const fenced = candidate(ws.home, 'begin', '--run', ws.run, '--pack', MAP, '--participants', `\`\`\`text\n${participantLines([ws.shop])}\n\`\`\``);
  assert.equal(fenced.status, 0, fenced.stdout + fenced.stderr);
  assert.deepEqual(fenced.json.participants.map((p) => p.name), ['shop']);
  assert.equal(candidate(ws.home, 'discard', '--run', ws.run).status, 0);

  const plain = candidate(ws.home, 'begin', '--run', ws.run, '--pack', MAP, '--participants', `shop@main: ${ws.root}`);
  assert.equal(plain.status, 1);
  assert.match(plain.stdout, /^blocked: participant shop: not a git repository: /m);
});

test('MEI-300 AC5: withheld approval leaves the proved candidate uninstalled', (t) => {
  const ws = sealedProductMap(t);
  const journeys = proveProductMap(ws, 'journeys', 'all');
  assert.equal(candidate(ws.home, 'check', '--run', ws.run, '--journeys', journeys).status, 0);

  assert.equal(candidate(ws.home, 'discard', '--run', ws.run).status, 0);

  assert.equal(git(ws.home, 'rev-parse', 'HEAD'), ws.homeHead);
  assert.ok(!existsSync(join(ws.home, MAP)));
  assert.doesNotMatch(readFileSync(join(ws.home, 'AGENTS.md'), 'utf8'), /^Verification:/m);
  assert.match(readFileSync(join(ws.run, 'draft.patch'), 'utf8'), /checkout-charge/);
});

test('AC5: a new run in the folder of a closed one keeps that run\'s diagnostics apart', (t) => {
  const { repo, run, dir } = provedDraft(t);
  writeFileSync(join(run, 'proof-0-features.md'), 'old proof\n');
  assert.equal(candidate(repo, 'discard', '--run', run).status, 0);
  const oldPatch = readFileSync(join(run, 'draft.patch'), 'utf8');
  assert.ok(!existsSync(dir));

  const again = candidate(repo, 'begin', '--run', run, '--pack', 'docs/verification');

  assert.equal(again.status, 0, again.stdout + again.stderr);
  const kept = join(run, 'closed-1');
  assert.equal(readFileSync(join(kept, 'draft.patch'), 'utf8'), oldPatch);
  assert.equal(readFileSync(join(kept, 'proof-0-features.md'), 'utf8'), 'old proof\n');
  assert.ok(existsSync(join(kept, 'journeys.md')));
  assert.ok(!existsSync(join(run, 'draft.patch')));
  assert.ok(!existsSync(join(run, 'proof-0-features.md')));
  assert.equal(JSON.parse(readFileSync(join(run, 'candidate.json'), 'utf8')).seals.length, 0);
});
