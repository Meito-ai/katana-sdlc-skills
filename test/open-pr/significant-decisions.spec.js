import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import {
  SIGNIFICANT_DECISIONS_HEADING,
  recoverSignificantDecisions,
  renderSignificantDecisions,
  upsertSignificantDecisions,
  validateSignificantDecisions,
  validatePrSignificantDecisions,
} from '../../src/skills/sdlc/atomic/open-pr/scripts/significant-decisions.mjs';

const CLI = fileURLToPath(new URL(
  '../../src/skills/sdlc/atomic/open-pr/scripts/significant-decisions.mjs',
  import.meta.url,
));

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SHA_STALE = '9'.repeat(40);

const VALID_CHOICE = {
  id: 'SD1',
  source: 'fix',
  decision: 'Store decline state and verification failure in separate fields instead of one combined status',
  alternatives: ['Single status field overwritten by the latest event', 'Separate decline and verification blocker fields'],
  tradeoffs: 'Two fields require both readers and renderers to check each blocker, while avoiding silent loss of later verification failures after a decline.',
  evidence: 'test/repair-pr/decline-sequence.spec.js passes for decline-then-verification-fail sequence',
  commit: SHA_A,
};

const COMPLETE_MODEL = {
  id: 'FM1',
  name: 'RepairBlockerVisibility (TLA+)',
  rule: 'Every active blocker (decline and verification failure) remains visible after any permitted sequence of decline, retry, verification failure and restart',
  failure: 'Combined status overwrites a verification failure with an earlier decline, hiding the blocker from the next engineer',
  verificationGap: 'Hand-written sequence tests exercise specific orderings (decline -> verify-fail -> restart) but cannot exhaustively check arbitrary interleavings of retries, restarts and declined heads',
  modelAdvantage: 'TLC explores every reachable ordering of decline, verification, retry and restart within the state bound to find any trace that drops a blocker',
  assumptions: 'Single PR head per cycle; atomic persistence writes; at most 2 retries and 1 restart per head',
  bounds: '1 PR, 2 repair attempts, 1 restart, 3 verification outcomes (1,482 distinct states explored)',
  results: 'pass — 0 invariant violations across 1,482 distinct states at commit ' + SHA_A,
  limitations: 'Does not model GitHub API pagination, partial disk writes or concurrent pushes from external actors',
  remainingUncertainty: 'Implementation serialization, CLI flag parsing and real git/gh error handling still require executable sequence tests',
  sequenceTests: 'test/repair-pr/decline-sequence.spec.js (exercises decline -> verify-fail -> retry -> restart)',
  commit: SHA_A,
};

function initTempRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-sig-dec-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'app.mjs'), 'export const v = 1;\n', 'utf8');
  git('add', 'app.mjs');
  git('commit', '-q', '-m', 'chore: base');
  const baseSha = git('rev-parse', 'HEAD');
  return { dir, git, baseSha };
}

describe('MEI-335 AC7-AC9: significant decisions and formal model PR evidence', () => {
  test('AC7: routine change with no significant choices omits ## Significant decisions', () => {
    const check = validateSignificantDecisions({ decisions: [], models: [], head: SHA_A });
    assert.equal(check.ok, true);
    assert.equal(renderSignificantDecisions({ decisions: [], models: [] }), '');

    const body = [
      'Closes MEI-335',
      '',
      '## Open findings',
      'None.',
      '',
      '## Evidence',
      '- `npm test` — pass',
    ].join('\n');
    const updated = upsertSignificantDecisions(body, { decisions: [], models: [] });
    assert.doesNotMatch(updated, /^## Significant decisions$/m);
    assert.match(updated, /^## Evidence$/m);

    // An empty ## Significant decisions section fails PR body validation
    const emptyBody = `${body}\n\n${SIGNIFICANT_DECISIONS_HEADING}\n\nNone.\n`;
    const bodyCheck = validatePrSignificantDecisions(emptyBody);
    assert.equal(bodyCheck.ok, false);
    assert.match(bodyCheck.errors.join(' '), /omit|empty/i);
  });

  test('AC7: significant choice requires alternatives, trade-offs, and current-commit evidence', () => {
    const valid = validateSignificantDecisions({
      decisions: [VALID_CHOICE],
      models: [],
      head: SHA_A,
      validCommits: [SHA_A],
    });
    assert.equal(valid.ok, true);

    const rendered = renderSignificantDecisions({ decisions: [VALID_CHOICE], models: [] });
    assert.match(rendered, /^## Significant decisions$/m);
    assert.match(rendered, /Alternatives:/);
    assert.match(rendered, /Trade-offs:/);
    assert.match(rendered, /Evidence:/);
    assert.match(rendered, new RegExp(SHA_A));

    // Missing alternatives, trade-offs, or evidence fails
    const incomplete = validateSignificantDecisions({
      decisions: [{ decision: 'Pick separate fields', commit: SHA_A }],
      models: [],
      head: SHA_A,
    });
    assert.equal(incomplete.ok, false);
    assert.match(incomplete.errors.join(' '), /alternatives/i);
    assert.match(incomplete.errors.join(' '), /trade-offs/i);
    assert.match(incomplete.errors.join(' '), /evidence/i);

    // Stale commit pin fails drift check
    const stale = validateSignificantDecisions({
      decisions: [{ ...VALID_CHOICE, commit: SHA_STALE }],
      models: [],
      head: SHA_B,
      validCommits: [SHA_A, SHA_B],
    });
    assert.equal(stale.ok, false);
    assert.match(stale.errors.join(' '), /stale|commit/i);
  });

  test('AC8-AC9: PR listing only the formal model and its result fails AC9; complete model passes', () => {
    const modelOnly = {
      name: 'RepairBlockerVisibility (TLA+)',
      results: 'pass — 0 violations',
      commit: SHA_A,
    };
    const bad = validateSignificantDecisions({
      decisions: [],
      models: [modelOnly],
      head: SHA_A,
      validCommits: [SHA_A],
    });
    assert.equal(bad.ok, false);
    const errText = bad.errors.join(' ');
    for (const field of [
      /rule/i,
      /failure/i,
      /verification gap|insufficient/i,
      /model advantage|more effectively/i,
      /assumptions/i,
      /bounds/i,
      /limitations/i,
      /remaining uncertainty/i,
      /sequence tests/i,
    ]) {
      assert.match(errText, field, `expected AC9 error naming ${field}`);
    }

    // Complete formal model passes and renders all required fields under ## Significant decisions
    const good = validateSignificantDecisions({
      decisions: [VALID_CHOICE],
      models: [COMPLETE_MODEL],
      head: SHA_A,
      validCommits: [SHA_A],
    });
    assert.equal(good.ok, true);

    const rendered = renderSignificantDecisions({ decisions: [VALID_CHOICE], models: [COMPLETE_MODEL] });
    assert.match(rendered, /^## Significant decisions$/m);
    for (const label of [
      'Rule and failure:',
      'Why ordinary checks were insufficient:',
      'What the model checked more effectively:',
      'Assumptions:',
      'Bounds:',
      'Actual results:',
      'Limitations:',
      'Remaining uncertainty:',
      'Executable sequence tests:',
    ]) {
      assert.ok(rendered.includes(label), `rendered model section missing ${label}`);
    }

    // Rendered body passes PR body validator; truncated model-only body fails it
    assert.equal(validatePrSignificantDecisions(rendered).ok, true);
    const minimalPrModel = [
      '## Significant decisions',
      '',
      '### Formal model: RepairBlockerVisibility (TLA+)',
      '- **Actual results:** pass — 0 violations',
    ].join('\n');
    const minimalCheck = validatePrSignificantDecisions(minimalPrModel);
    assert.equal(minimalCheck.ok, false);
    assert.match(minimalCheck.errors.join(' '), /Why ordinary checks were insufficient|Rule and failure/i);
  });

  test('AC7, AC9: PR refresh updates ## Significant decisions in place without duplicating it and preserves visual-pr and ordinary evidence', () => {
    const initialBody = [
      '<!-- katana:visual-pr:start -->',
      '## Summary',
      'Visual block stays intact.',
      '<!-- katana:visual-pr:end -->',
      '',
      'Closes MEI-335',
      'Design: routine in MEI-335',
      '',
      '## Open findings',
      'None.',
      '',
      '## Evidence',
      '- `npm test` — pass',
    ].join('\n');

    const first = upsertSignificantDecisions(initialBody, {
      decisions: [VALID_CHOICE],
      models: [COMPLETE_MODEL],
    });
    assert.equal((first.match(/^## Significant decisions$/gm) ?? []).length, 1);
    assert.match(first, /<!-- katana:visual-pr:start -->/);
    assert.match(first, /## Open findings/);
    assert.match(first, /## Evidence/);

    // Refresh with updated commit & results replaces section in place without duplicating
    const refreshed = upsertSignificantDecisions(first, {
      decisions: [{ ...VALID_CHOICE, commit: SHA_B }],
      models: [{ ...COMPLETE_MODEL, commit: SHA_B, results: `pass — 0 invariant violations across 1,640 states at commit ${SHA_B}` }],
    });
    assert.equal((refreshed.match(/^## Significant decisions$/gm) ?? []).length, 1);
    assert.match(refreshed, new RegExp(SHA_B));
    assert.doesNotMatch(refreshed, new RegExp(SHA_A));
    assert.match(refreshed, /Visual block stays intact\./);
    assert.match(refreshed, /- `npm test` — pass/);

    // Refresh when significant decisions are no longer present removes stale section cleanly
    const cleared = upsertSignificantDecisions(refreshed, { decisions: [], models: [] });
    assert.doesNotMatch(cleared, /^## Significant decisions$/m);
    assert.match(cleared, /## Evidence/);
  });

  test('Artifact lifecycle: recovers significant decisions from interrupted-session git commits and review ledger', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git(
      'commit',
      '-q',
      '-m',
      [
        'fix: keep decline and verification blockers separate',
        '',
        'Finding: F2',
        'Decided: F2: Keep decline and verification blockers separate -> separate fields, per AC1 (implementer)',
        'Significant-Decision: Store decline and verification blockers in separate fields',
        'Alternatives: single status field | separate blocker fields',
        'Trade-offs: slightly wider schema prevents silent blocker loss after decline',
        'Evidence: test/decline.spec.js passes on decline-then-fail sequence',
      ].join('\n'),
    );
    const fixSha = git('rev-parse', 'HEAD');

    const ledgerPath = join(dir, 'ledger.md');
    writeFileSync(
      ledgerPath,
      [
        'Outcome: clean',
        '',
        '### F2 · Important · Spec',
        '- **Status:** fixed',
        `- **Reason:** ${fixSha.slice(0, 7)} kept decline and verification blockers separate; F2: Keep decline and verification blockers separate -> separate fields, per AC1 (implementer)`,
        '- **Verdict:** closed',
      ].join('\n'),
      'utf8',
    );

    const recovered = recoverSignificantDecisions({
      checkout: dir,
      base: baseSha,
      ledgerPath,
    });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.decisions.length, 1);
    assert.equal(recovered.decisions[0].commit, fixSha);
    assert.deepEqual(recovered.decisions[0].alternatives, ['single status field', 'separate blocker fields']);
    assert.match(recovered.decisions[0].tradeoffs, /silent blocker loss/);
    assert.match(recovered.decisions[0].evidence, /test\/decline\.spec\.js/);
    assert.ok(recovered.validCommits.includes(fixSha));

    // CLI round-trip: recover -> render -> validate
    const recCli = spawnSync(process.execPath, [CLI, 'recover', '--checkout', dir, '--base', baseSha, '--ledger', ledgerPath], {
      encoding: 'utf8',
    });
    assert.equal(recCli.status, 0, recCli.stderr);
    const payload = JSON.parse(recCli.stdout);
    const renderCli = spawnSync(process.execPath, [CLI, 'render'], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
    });
    assert.equal(renderCli.status, 0, renderCli.stderr);
    assert.match(renderCli.stdout, /^## Significant decisions$/m);

    const valCli = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], {
      input: renderCli.stdout,
      encoding: 'utf8',
    });
    assert.equal(valCli.status, 0, valCli.stderr);
  });

  test('F3: recover supersedes earlier entries for the same decision or model and validators reject duplicates', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'feat: initial decision and model',
      '',
      'Significant-Decision: Separate decline and verification fields',
      'Alternatives: combined status | separate fields',
      'Trade-offs: initial schema trade-off',
      'Evidence: test/v1.spec.js pass',
      'Formal-Model: RepairBlockerVisibility (TLA+)',
      'Rule: Active blockers stay visible',
      'Failure: Overwrite hides verification failure',
      'Verification-Gap: Hand tests miss interleavings',
      'Model-Advantage: TLC explores reachable orderings',
      'Assumptions: Single PR head',
      'Bounds: 1 PR, 1 retry (400 states)',
      'Results: pass — 0 violations across 400 states',
      'Limitations: No API pagination',
      'Remaining-Uncertainty: Serialization paths',
      'Sequence-Tests: test/seq-v1.spec.js',
    ].join('\n'));

    writeFileSync(join(dir, 'app.mjs'), 'export const v = 3;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'fix: refresh decision evidence and formal model bounds',
      '',
      'Significant-Decision: Separate decline and verification fields',
      'Alternatives: combined status | separate fields',
      'Trade-offs: updated schema trade-off after fix',
      'Evidence: test/v2.spec.js pass',
      'Formal-Model: RepairBlockerVisibility (TLA+)',
      'Rule: Active blockers stay visible',
      'Failure: Overwrite hides verification failure',
      'Verification-Gap: Hand tests miss interleavings',
      'Model-Advantage: TLC explores reachable orderings',
      'Assumptions: Single PR head',
      'Bounds: 1 PR, 2 retries (1,640 states)',
      'Results: pass — 0 violations across 1,640 states',
      'Limitations: No API pagination',
      'Remaining-Uncertainty: Serialization paths',
      'Sequence-Tests: test/seq-v2.spec.js',
    ].join('\n'));
    const sha2 = git('rev-parse', 'HEAD');

    const recovered = recoverSignificantDecisions({ checkout: dir, base: baseSha });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.decisions.length, 1);
    assert.equal(recovered.decisions[0].commit, sha2);
    assert.match(recovered.decisions[0].evidence, /test\/v2\.spec\.js/);
    assert.equal(recovered.models.length, 1);
    assert.equal(recovered.models[0].commit, sha2);
    assert.match(recovered.models[0].results, /1,640 states/);

    // Duplicate payload entries and duplicate PR subsections are rejected
    const dupPayload = validateSignificantDecisions({
      decisions: [VALID_CHOICE, { ...VALID_CHOICE }],
      models: [COMPLETE_MODEL, { ...COMPLETE_MODEL }],
      head: SHA_A,
      validCommits: [SHA_A],
    });
    assert.equal(dupPayload.ok, false);
    assert.match(dupPayload.errors.join(' '), /duplicate significant decision/i);
    assert.match(dupPayload.errors.join(' '), /duplicate formal model/i);

    const single = renderSignificantDecisions({ decisions: [], models: [COMPLETE_MODEL] });
    const dupModelBody = `${single}\n${single.replace(/^## Significant decisions\n+/m, '')}`;
    const dupPrCheck = validatePrSignificantDecisions(dupModelBody, { head: SHA_A, validCommits: [SHA_A] });
    assert.equal(dupPrCheck.ok, false);
    assert.match(dupPrCheck.errors.join(' '), /duplicate subsection/i);
  });

  test('F4 & F18: recover enforces --base and checks explicit/embedded pins; CLI render/upsert/validate reject stale or unverified pins', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'feat: add decision',
      '',
      'Significant-Decision: Separate blockers',
      'Alternatives: single | separate',
      'Trade-offs: clarity vs width',
      'Evidence: test/a.spec.js pass',
    ].join('\n'));
    const commitSha = git('rev-parse', 'HEAD');

    // F18: recover without --base throws / exits non-zero
    assert.throws(() => recoverSignificantDecisions({ checkout: dir }), /--base/);
    const noBaseCli = spawnSync(process.execPath, [CLI, 'recover', '--checkout', dir], { encoding: 'utf8' });
    assert.notEqual(noBaseCli.status, 0);
    assert.match(noBaseCli.stderr, /--base/);

    // F4: omitted commit pin fails even without head/validCommits
    const omittedPin = validateSignificantDecisions({
      decisions: [{ ...VALID_CHOICE, commit: '' }],
      models: [],
    });
    assert.equal(omittedPin.ok, false);
    assert.match(omittedPin.errors.join(' '), /missing commit pin/i);

    // F4: CLI render/upsert/validate reject stale 40-char SHA or omitted verification context
    const stalePayload = JSON.stringify({ decisions: [{ ...VALID_CHOICE, commit: SHA_STALE }], models: [] });
    const renderNoCtx = spawnSync(process.execPath, [CLI, 'render'], { input: stalePayload, encoding: 'utf8' });
    assert.notEqual(renderNoCtx.status, 0);
    assert.match(renderNoCtx.stderr, /--base|--head|commit verification/i);

    const renderStale = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha], {
      input: stalePayload,
      encoding: 'utf8',
    });
    assert.notEqual(renderStale.status, 0);
    assert.match(renderStale.stderr, /stale commit pin/i);

    const bodyPath = join(dir, 'pr.md');
    writeFileSync(bodyPath, 'Closes MEI-335\n\n## Evidence\n- ok\n', 'utf8');
    const upsertStale = spawnSync(process.execPath, [CLI, 'upsert', '--body', bodyPath, '--checkout', dir, '--base', baseSha], {
      input: stalePayload,
      encoding: 'utf8',
    });
    assert.notEqual(upsertStale.status, 0);
    assert.match(upsertStale.stderr, /stale commit pin/i);

    const staleRendered = renderSignificantDecisions({ decisions: [{ ...VALID_CHOICE, commit: SHA_STALE }], models: [] });
    const valNoCtx = spawnSync(process.execPath, [CLI, 'validate'], { input: staleRendered, encoding: 'utf8' });
    assert.notEqual(valNoCtx.status, 0);
    const valStale = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], {
      input: staleRendered,
      encoding: 'utf8',
    });
    assert.notEqual(valStale.status, 0);
    assert.match(valStale.stderr, /stale commit pin/i);

    // Valid commit passes render and validate with --base
    const freshPayload = JSON.stringify({ decisions: [{ ...VALID_CHOICE, commit: commitSha }], models: [] });
    const renderOk = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha], {
      input: freshPayload,
      encoding: 'utf8',
    });
    assert.equal(renderOk.status, 0, renderOk.stderr);
    const valOk = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], {
      input: renderOk.stdout,
      encoding: 'utf8',
    });
    assert.equal(valOk.status, 0, valOk.stderr);

    // F4: recover rejects explicit stale Commit: trailer or embedded stale commit SHA in Results
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 3;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'fix: stale embedded pin',
      '',
      'Significant-Decision: Stale pin decision',
      'Alternatives: a | b',
      'Trade-offs: x vs y',
      `Evidence: verified at commit ${SHA_STALE}`,
    ].join('\n'));
    const staleRecover = recoverSignificantDecisions({ checkout: dir, base: baseSha });
    assert.equal(staleRecover.ok, false);
    assert.match(staleRecover.errors.join(' '), /stale commit pin/i);
  });
});
