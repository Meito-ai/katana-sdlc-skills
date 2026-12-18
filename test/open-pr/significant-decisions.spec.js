import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import {
  COMMIT_TRAILER_KEYS,
  DECISION_TRAILER_KEYS,
  MODEL_TRAILER_KEYS,
  SIGNIFICANT_DECISIONS_HEADING,
  recoverSignificantDecisions,
  renderSignificantDecisions,
  upsertSignificantDecisions,
  validateSignificantDecisions,
  validatePrSignificantDecisions,
} from '../../src/skills/sdlc/atomic/open-pr/scripts/significant-decisions.mjs';
import { BLOCK_START, BLOCK_END, buildBlock } from '../../src/skills/sdlc/atomic/visual-pr/scripts/contract.mjs';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { addressLedger } from '../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs';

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

const COMPLETE_MODEL_AT = (commit) => ({ ...COMPLETE_MODEL, commit });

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
    const renderCli = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha], {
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

  test('F4 & F18: recover enforces --base and checks explicit pins; CLI render/upsert/validate reject stale or unverified pins', (t) => {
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
    assert.match(renderNoCtx.stderr, /missing commit verification context: pass --base <ref>/);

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

    // F4: recover rejects an explicit stale Commit: trailer
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 3;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'fix: stale explicit pin',
      '',
      'Significant-Decision: Stale pin decision',
      'Alternatives: a | b',
      'Trade-offs: x vs y',
      'Evidence: test/a.spec.js pass',
      `Commit: ${SHA_STALE}`,
    ].join('\n'));
    const staleRecover = recoverSignificantDecisions({ checkout: dir, base: baseSha });
    assert.equal(staleRecover.ok, false);
    assert.match(staleRecover.errors.join(' '), /stale commit pin/i);
    const staleRecoverCli = spawnSync(process.execPath, [CLI, 'recover', '--checkout', dir, '--base', baseSha], { encoding: 'utf8' });
    assert.notEqual(staleRecoverCli.status, 0);
    assert.match(staleRecoverCli.stderr, /stale commit pin/i);
  });

  test('F4 & F23: render, upsert and validate take pin context only from git with --base; payload context and --head alone are refused', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', 'feat: decision commit');
    const decisionSha = git('rev-parse', 'HEAD');
    const fresh = { ...VALID_CHOICE, commit: decisionSha };

    // Payload head/validCommits never stand in for --base
    const payloadCtx = JSON.stringify({ decisions: [fresh], models: [], head: decisionSha, validCommits: [decisionSha] });
    const bodyPath = join(dir, 'pr.md');
    writeFileSync(bodyPath, 'Closes MEI-335\n\n## Evidence\n- ok\n', 'utf8');
    for (const args of [['render'], ['upsert', '--body', bodyPath], ['render', '--checkout', dir]]) {
      const run = spawnSync(process.execPath, [CLI, ...args], { input: payloadCtx, encoding: 'utf8' });
      assert.notEqual(run.status, 0, `${args.join(' ')} must need --base`);
      assert.match(run.stderr, /pass --base <ref>/);
      assert.doesNotMatch(run.stderr, /or --head/);
    }
    assert.equal(readFileSync(bodyPath, 'utf8'), 'Closes MEI-335\n\n## Evidence\n- ok\n', 'refused upsert writes nothing');

    // A forged payload validCommits cannot make a stale pin current
    const forged = JSON.stringify({ decisions: [{ ...VALID_CHOICE, commit: SHA_STALE }], validCommits: [SHA_STALE] });
    const forgedRun = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha], { input: forged, encoding: 'utf8' });
    assert.notEqual(forgedRun.status, 0);
    assert.match(forgedRun.stderr, /stale commit pin/i);

    // --head without --base exits 1 for every command, even when it names the tip
    const rendered = renderSignificantDecisions({ decisions: [fresh], models: [] });
    for (const args of [['render'], ['validate']]) {
      const run = spawnSync(process.execPath, [CLI, ...args, '--checkout', dir, '--head', decisionSha], {
        input: args[0] === 'render' ? JSON.stringify({ decisions: [fresh] }) : rendered,
        encoding: 'utf8',
      });
      assert.notEqual(run.status, 0, `${args[0]} --head alone must exit 1`);
      assert.match(run.stderr, /pass --base <ref>/);
    }
    const valNoCtx = spawnSync(process.execPath, [CLI, 'validate'], { input: rendered, encoding: 'utf8' });
    assert.notEqual(valNoCtx.status, 0);
    assert.match(valNoCtx.stderr, /pass --base <ref>/);

    // F23: a decision on a non-tip commit (base -> A (decision) -> B) validates with --base and --head B
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 3;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', 'chore: later commit');
    const tipSha = git('rev-parse', 'HEAD');
    const renderNonTip = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha, '--head', tipSha], {
      input: JSON.stringify({ decisions: [fresh] }),
      encoding: 'utf8',
    });
    assert.equal(renderNonTip.status, 0, renderNonTip.stderr);
    const valNonTip = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha, '--head', tipSha], {
      input: renderNonTip.stdout,
      encoding: 'utf8',
    });
    assert.equal(valNonTip.status, 0, valNonTip.stderr);

    // --head that is not the checkout HEAD is refused
    const wrongHead = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha, '--head', decisionSha], {
      input: renderNonTip.stdout,
      encoding: 'utf8',
    });
    assert.notEqual(wrongHead.status, 0);
    assert.match(wrongHead.stderr, /differs from checkout HEAD/);

    // A stale Commit: pin in a composed PR body still exits 1
    const staleModel = renderSignificantDecisions({ decisions: [], models: [{ ...COMPLETE_MODEL, commit: SHA_STALE }] });
    const staleVal = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], { input: staleModel, encoding: 'utf8' });
    assert.notEqual(staleVal.status, 0);
    assert.match(staleVal.stderr, /stale commit pin/i);
  });

  test('F21: Evidence or Results citing a commit outside base..HEAD is evidence, not a pin', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'fix: separate blockers',
      '',
      'Significant-Decision: Separate decline and verification blockers',
      'Alternatives: combined status | separate fields',
      'Trade-offs: wider schema vs silent blocker loss',
      `Evidence: regression introduced in commit ${baseSha}; test/decline.spec.js passes`,
      'Formal-Model: BlockerVisibility (TLA+)',
      'Rule: Active blockers stay visible',
      'Failure: Overwrite hides verification failure',
      'Verification-Gap: Hand tests miss interleavings',
      'Model-Advantage: TLC explores reachable orderings',
      'Assumptions: Single PR head',
      'Bounds: 1 PR, 2 retries',
      `Results: pass, unlike the counterexample found at commit \`${baseSha}\``,
      'Limitations: No API pagination',
      'Remaining-Uncertainty: Serialization paths',
      'Sequence-Tests: test/seq.spec.js',
    ].join('\n'));

    const rec = spawnSync(process.execPath, [CLI, 'recover', '--checkout', dir, '--base', baseSha], { encoding: 'utf8' });
    assert.equal(rec.status, 0, rec.stderr);
    const ren = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha], { input: rec.stdout, encoding: 'utf8' });
    assert.equal(ren.status, 0, ren.stderr);
    assert.match(ren.stdout, new RegExp(`regression introduced in commit ${baseSha}`), 'ordinary evidence stays intact');
    const val = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], { input: ren.stdout, encoding: 'utf8' });
    assert.equal(val.status, 0, val.stderr);
  });

  test('F26: decisions carry the same dedicated Commit: line as models, the only pin validate reads', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', 'feat: decision commit');
    const sha = git('rev-parse', 'HEAD');
    const cli = (args, input) => spawnSync(process.execPath, [CLI, ...args, '--checkout', dir, '--base', baseSha], { input, encoding: 'utf8' });

    // Multi-line evidence round-trips render -> validate with --base
    const multiLine = { ...VALID_CHOICE, evidence: 'test/q.spec.js\n- more: test/r.spec.js', commit: sha };
    const ren = cli(['render'], JSON.stringify({ decisions: [multiLine], models: [COMPLETE_MODEL_AT(sha)] }));
    assert.equal(ren.status, 0, ren.stderr);
    assert.equal(ren.stdout.match(/^- \*\*Commit:\*\* `[a-f0-9]+`$/gm).length, 2, 'one Commit: line per entry');
    assert.doesNotMatch(ren.stdout, /\(commit `/, 'no pin suffix on Evidence');
    assert.equal(cli(['validate'], ren.stdout).status, 0);

    // A decision with no Commit: line fails, even when Evidence carries the old suffix shape
    const suffixOnly = ren.stdout.replace(/^- \*\*Commit:\*\* .*\n/m, '').replace('test/r.spec.js', `test/r.spec.js (commit \`${sha}\`)`);
    const noPin = cli(['validate'], suffixOnly);
    assert.notEqual(noPin.status, 0);
    assert.match(noPin.stderr, /missing commit pin/);

    // A commit cited in Evidence text, even on a Commit:-shaped continuation line, is not a pin
    const cited = { ...multiLine, evidence: `regressed at ${baseSha}\n- Commit: ${baseSha} (counterexample)` };
    const renCited = cli(['render'], JSON.stringify({ decisions: [cited] }));
    assert.equal(renCited.status, 0, renCited.stderr);
    assert.equal(cli(['validate'], renCited.stdout).status, 0, 'the dedicated last Commit: line is the pin');

    // A stale dedicated Commit: line still fails
    const stale = cli(['validate'], renCited.stdout.replace(`\`${sha}\``, `\`${SHA_STALE}\``));
    assert.notEqual(stale.status, 0);
    assert.match(stale.stderr, /stale commit pin/);

    // Repeated upsert stays idempotent
    const bodyPath = join(dir, 'pr.md');
    writeFileSync(bodyPath, 'Closes MEI-335\n\n## Evidence\n- ok\n', 'utf8');
    const payload = JSON.stringify({ decisions: [multiLine] });
    assert.equal(cli(['upsert', '--body', bodyPath], payload).status, 0);
    const once = readFileSync(bodyPath, 'utf8');
    assert.equal(cli(['upsert', '--body', bodyPath], payload).status, 0);
    assert.equal(readFileSync(bodyPath, 'utf8'), once);
    assert.equal(cli(['validate'], once).status, 0);
  });

  test('F22: SHA-256 repositories round-trip recover -> render -> validate with full 64-hex pins', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-sig-dec-256-'));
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
    git('init', '-q', '--object-format=sha256', '-b', 'main');
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 1;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', 'chore: base');
    const baseSha = git('rev-parse', 'HEAD');
    assert.equal(baseSha.length, 64);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'feat: decision',
      '',
      'Significant-Decision: Separate blockers',
      'Alternatives: single | separate',
      'Trade-offs: clarity vs width',
      'Evidence: test/a.spec.js pass',
    ].join('\n'));
    const sha = git('rev-parse', 'HEAD');

    const rec = spawnSync(process.execPath, [CLI, 'recover', '--checkout', dir, '--base', baseSha], { encoding: 'utf8' });
    assert.equal(rec.status, 0, rec.stderr);
    const ren = spawnSync(process.execPath, [CLI, 'render', '--checkout', dir, '--base', baseSha], { input: rec.stdout, encoding: 'utf8' });
    assert.equal(ren.status, 0, ren.stderr);
    assert.match(ren.stdout, new RegExp(`^- \\*\\*Commit:\\*\\* \`${sha}\`$`, 'm'));
    const val = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], { input: ren.stdout, encoding: 'utf8' });
    assert.equal(val.status, 0, val.stderr);

    // A 64-hex pin truncated to its 40-hex prefix is invalid, never silently accepted
    const truncated = ren.stdout.replace(sha, sha.slice(0, 40));
    const valTrunc = spawnSync(process.execPath, [CLI, 'validate', '--checkout', dir, '--base', baseSha], { input: truncated, encoding: 'utf8' });
    assert.notEqual(valTrunc.status, 0);
  });

  test('F11: a commit carrying every COMMIT_TRAILER_KEYS entry round-trips each value through recover', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    assert.deepEqual(COMMIT_TRAILER_KEYS, [...DECISION_TRAILER_KEYS, ...MODEL_TRAILER_KEYS]);
    const valueOf = (key) => `value of ${key}`;
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'feat: every trailer',
      '',
      ...COMMIT_TRAILER_KEYS.map((key) => `${key}: ${valueOf(key)}`),
    ].join('\n'));

    const recovered = recoverSignificantDecisions({ checkout: dir, base: baseSha });
    assert.equal(recovered.ok, true, recovered.errors.join('; '));
    assert.equal(recovered.decisions.length, 1);
    assert.equal(recovered.models.length, 1);
    const fieldValues = (entry) => Object.values(entry).flat().map(String);
    const decisionValues = fieldValues(recovered.decisions[0]);
    const modelValues = fieldValues(recovered.models[0]);
    for (const key of DECISION_TRAILER_KEYS) {
      assert.ok(decisionValues.includes(valueOf(key)), `recover dropped the ${key} trailer`);
    }
    for (const key of MODEL_TRAILER_KEYS) {
      assert.ok(modelValues.includes(valueOf(key)), `recover dropped the ${key} trailer`);
    }
  });

  test('F12: skips real visual-pr v1 blocks so ## Significant decisions is never injected inside visual-pr', () => {
    const visualBlock = buildBlock({
      sha: SHA_A,
      content: [
        '## Summary',
        '_No visual: script-only contract fix._',
        '',
        '## Evidence',
        '**Before:** heading injected inside visual-pr.',
        '**After:** heading inserted outside visual-pr.',
        '',
        '## Merge Danger',
        '**Door:** two-way',
        '**Blast Radius:** narrow',
      ].join('\n'),
    });
    assert.ok(visualBlock.startsWith(BLOCK_START));
    assert.ok(visualBlock.endsWith(BLOCK_END));

    const prBody = [
      visualBlock,
      '',
      'Closes MEI-335',
      '',
      '## Evidence',
      '- `npm test` — pass',
    ].join('\n');

    const upserted = upsertSignificantDecisions(prBody, {
      decisions: [VALID_CHOICE],
      models: [],
    });
    const visualEndIdx = upserted.indexOf(BLOCK_END);
    const sigIdx = upserted.indexOf(SIGNIFICANT_DECISIONS_HEADING);
    const outerEvidenceIdx = upserted.lastIndexOf('## Evidence');
    assert.ok(visualEndIdx > 0, 'visual-pr end marker must remain');
    assert.ok(sigIdx > visualEndIdx, '## Significant decisions must appear AFTER visual-pr block');
    assert.ok(sigIdx < outerEvidenceIdx, '## Significant decisions must appear before outer ## Evidence');

    // Visual-pr block contents remain byte-identical
    assert.ok(upserted.includes(visualBlock), 'visual-pr block must remain intact');
  });

  test('F13: recovers (implementer) decisions from real review-change and address-findings ledger format', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', 'fix: apply implementer decision');
    const fixSha = git('rev-parse', 'HEAD');

    const rawLedger = renderLedger([
      {
        id: 'F1',
        axis: 'Spec',
        severity: 'Important',
        decisionNeeded: true,
        location: 'app.mjs:1',
        summary: 'Choose field layout',
        evidence: 'Rule: AC1',
        status: 'none',
        reason: '',
        verdict: 'open',
        round: 1,
      },
    ]);
    const addressed = addressLedger(rawLedger, [
      {
        id: 'F1',
        status: 'fixed',
        reason: `${fixSha.slice(0, 7)} kept fields separate; F1: Field layout? -> separate fields, per AC1 (implementer)`,
      },
    ]);
    assert.match(addressed, /^- Reason: /m, 'real ledger uses plain - Reason:');
    const ledgerPath = join(dir, 'addressed-ledger.md');
    writeFileSync(ledgerPath, addressed, 'utf8');

    const recovered = recoverSignificantDecisions({ checkout: dir, base: baseSha, ledgerPath });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.ledgerDecisions.length, 1);
    assert.match(recovered.ledgerDecisions[0], /separate fields, per AC1 \(implementer\)/);
  });

  test('F14: validatePrSignificantDecisions rejects empty required fields without bleeding onto the next bullet line', () => {
    const emptyChoiceFields = [
      '## Significant decisions',
      '',
      '### Separate blocker fields',
      '- **Alternatives:**',
      '- **Trade-offs:**',
      '- **Evidence:** test/decline.spec.js',
      `- **Commit:** \`${SHA_A}\``,
    ].join('\n');
    const choiceCheck = validatePrSignificantDecisions(emptyChoiceFields, { head: SHA_A, validCommits: [SHA_A] });
    assert.equal(choiceCheck.ok, false);
    assert.match(choiceCheck.errors.join(' '), /missing Alternatives:/);
    assert.match(choiceCheck.errors.join(' '), /missing Trade-offs:/);

    const emptyModelFields = [
      '## Significant decisions',
      '',
      '### Formal model: RepairBlockerVisibility (TLA+)',
      '- **Rule and failure:**',
      '- **Why ordinary checks were insufficient:**',
      '- **What the model checked more effectively:**',
      '- **Assumptions:**',
      '- **Bounds:**',
      '- **Actual results:** pass',
      '- **Limitations:**',
      '- **Remaining uncertainty:**',
      '- **Executable sequence tests:**',
      `- **Commit:** \`${SHA_A}\``,
    ].join('\n');
    const modelCheck = validatePrSignificantDecisions(emptyModelFields, { head: SHA_A, validCommits: [SHA_A] });
    assert.equal(modelCheck.ok, false);
    for (const label of [
      'Rule and failure:',
      'Why ordinary checks were insufficient:',
      'What the model checked more effectively:',
      'Assumptions:',
      'Bounds:',
      'Limitations:',
      'Remaining uncertainty:',
      'Executable sequence tests:',
    ]) {
      assert.ok(
        modelCheck.errors.some((e) => e.includes(label)),
        `expected missing error for empty ${label}; got: ${modelCheck.errors.join('; ')}`,
      );
    }
  });

  test('F15: CLI upsert writes updated PR body to --body (or --output) so subsequent validate checks the upserted section', (t) => {
    const { dir, git, baseSha } = initTempRepo(t);
    writeFileSync(join(dir, 'app.mjs'), 'export const v = 2;\n', 'utf8');
    git('add', 'app.mjs');
    git('commit', '-q', '-m', [
      'feat: add significant choice',
      '',
      'Significant-Decision: Separate decline and verification blockers',
      'Alternatives: combined status | separate fields',
      'Trade-offs: prevents silent loss of verification failures',
      'Evidence: test/decline.spec.js pass',
    ].join('\n'));
    const sha = git('rev-parse', 'HEAD');

    const prBodyPath = join(dir, 'pr-body.md');
    writeFileSync(prBodyPath, 'Closes MEI-335\n\n## Evidence\n- `npm test` — pass\n', 'utf8');

    const rec = spawnSync(process.execPath, [CLI, 'recover', '--checkout', dir, '--base', baseSha], { encoding: 'utf8' });
    assert.equal(rec.status, 0, rec.stderr);

    const up = spawnSync(process.execPath, [CLI, 'upsert', '--body', prBodyPath, '--checkout', dir, '--base', baseSha], {
      input: rec.stdout,
      encoding: 'utf8',
    });
    assert.equal(up.status, 0, up.stderr);

    const onDisk = readFileSync(prBodyPath, 'utf8');
    assert.match(onDisk, /^## Significant decisions$/m);
    assert.match(onDisk, new RegExp(sha));

    const val = spawnSync(process.execPath, [CLI, 'validate', '--body', prBodyPath, '--checkout', dir, '--base', baseSha], {
      encoding: 'utf8',
    });
    assert.equal(val.status, 0, val.stderr);
    const parsed = JSON.parse(val.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.present, true);
  });
});
