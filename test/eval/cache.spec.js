import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  computeScenarioFingerprint,
  lookupCachedEvidence,
  writeCachedEvidence,
} from '../../eval/cache.js';

function createMiniRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-eval-cache-repo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'src/skills/sdlc/atomic/triage-request'), { recursive: true });
  mkdirSync(join(dir, 'eval'), { recursive: true });
  writeFileSync(join(dir, 'src/skills/sdlc/atomic/triage-request/SKILL.md'), '# triage v1\n', 'utf8');
  writeFileSync(join(dir, 'eval/runner.js'), '// runner v1\n', 'utf8');
  writeFileSync(join(dir, 'eval/assertions.js'), '// assertions v1\n', 'utf8');
  return dir;
}

describe('eval cache: content fingerprinting and evidence reuse', () => {
  test('computes deterministic fingerprints and changes when any relevant input changes', (t) => {
    const repoRoot = createMiniRepo(t);
    const scenario = {
      id: 'triage-request/answer-inline',
      skill: 'triage-request',
      suite: 'mandatory',
      risk: 'standard',
      dependencies: ['src/skills/sdlc/atomic/triage-request/SKILL.md'],
    };

    const baseArgs = {
      scenario,
      repoRoot,
      runner: 'codex',
      model: 'gpt-6.1-terra',
      cliVersion: 'codex-cli 0.177.1',
      isolation: { mode: 'isolated-home', container: false },
      riskPolicy: { risk: 'standard', trials: 1 },
      runnerConfig: { sandbox: 'workspace-write', timeoutMs: 180_000 },
      harnessFiles: ['eval/runner.js', 'eval/assertions.js'],
    };

    const fp1 = computeScenarioFingerprint(baseArgs);
    const fp2 = computeScenarioFingerprint(baseArgs);
    assert.ok(fp1.fingerprint && /^[0-9a-f]{64}$/.test(fp1.fingerprint));
    assert.equal(fp1.fingerprint, fp2.fingerprint);
    assert.deepEqual(fp1.unknownInputs, []);

    // Changing skill content changes fingerprint
    writeFileSync(join(repoRoot, 'src/skills/sdlc/atomic/triage-request/SKILL.md'), '# triage v2\n', 'utf8');
    const fpSkillChanged = computeScenarioFingerprint(baseArgs);
    assert.notEqual(fpSkillChanged.fingerprint, fp1.fingerprint);

    // Changing CLI version, model, isolation, risk policy, or runner config changes fingerprint
    assert.notEqual(
      computeScenarioFingerprint({ ...baseArgs, cliVersion: 'codex-cli 0.178.0' }).fingerprint,
      fpSkillChanged.fingerprint,
    );
    assert.notEqual(
      computeScenarioFingerprint({ ...baseArgs, model: 'claude-sonnet-5-5', runner: 'claude' }).fingerprint,
      fpSkillChanged.fingerprint,
    );
    assert.notEqual(
      computeScenarioFingerprint({ ...baseArgs, isolation: { mode: 'container', container: true } }).fingerprint,
      fpSkillChanged.fingerprint,
    );
    assert.notEqual(
      computeScenarioFingerprint({ ...baseArgs, riskPolicy: { risk: 'high', trials: 3 } }).fingerprint,
      fpSkillChanged.fingerprint,
    );
  });

  test('invalidates reuse when any required input is unknown or unreadable', (t) => {
    const repoRoot = createMiniRepo(t);
    const scenario = {
      id: 'triage-request/answer-inline',
      skill: 'triage-request',
      suite: 'mandatory',
      risk: 'standard',
      dependencies: ['src/skills/sdlc/atomic/triage-request/SKILL.md'],
    };

    const missingCli = computeScenarioFingerprint({
      scenario,
      repoRoot,
      runner: 'codex',
      model: 'gpt-6.1-terra',
      cliVersion: null,
      isolation: { mode: 'isolated-home' },
      riskPolicy: { risk: 'standard', trials: 1 },
      runnerConfig: {},
      harnessFiles: ['eval/runner.js'],
    });
    assert.equal(missingCli.fingerprint, null);
    assert.ok(missingCli.unknownInputs.includes('cliVersion'));

    const missingDep = computeScenarioFingerprint({
      scenario: { ...scenario, dependencies: ['src/skills/sdlc/atomic/triage-request/missing.md'] },
      repoRoot,
      runner: 'codex',
      model: 'gpt-6.1-terra',
      cliVersion: 'codex-cli 0.177.1',
      isolation: { mode: 'isolated-home' },
      riskPolicy: { risk: 'standard', trials: 1 },
      runnerConfig: {},
      harnessFiles: ['eval/runner.js'],
    });
    assert.equal(missingDep.fingerprint, null);
    assert.ok(missingDep.unknownInputs.some((x) => x.includes('missing.md')));
  });

  test('reuses only complete passing evidence with provenance and respects allowReuse=false', (t) => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'katana-eval-cache-store-'));
    t.after(() => rmSync(cacheDir, { recursive: true, force: true }));

    const fp = 'a'.repeat(64);
    const expected = {
      scenarioId: 'triage-request/answer-inline', runner: 'codex', model: 'gpt-6.1-terra',
      cliVersion: 'codex-cli 0.177.1', isolation: { mode: 'isolated-home' },
      runnerConfig: { timeoutMs: 1 }, riskPolicy: { risk: 'high', trials: 3, mode: 'standard' },
    };
    const record = {
      ...expected, fingerprint: fp, status: 'pass', resolvedModel: expected.model,
      originalCommit: 'edc530c1234567890abcdef1234567890abcdef1', recordedAt: '2026-12-13T10:00:00.000Z',
      trials: [1, 2, 3].map(trial => ({
        trial, status: 'pass', attempts: [{
          attempt: 1, status: 'pass', resolvedModel: expected.model, traceCount: 0, externalOpsCount: 0,
          observation: { steps: [{ skill: 'triage-request', reply: 'done', resolvedModel: expected.model }], trace: [], externalOps: [] },
        }],
      })),
    };
    const lookup = (changes = {}) => {
      writeCachedEvidence({ cacheDir, record: { ...record, ...changes } });
      return lookupCachedEvidence({ cacheDir, fingerprint: fp, requiredTrials: 3, expected });
    };
    for (const changes of [{ originalCommit: 'unknown' }, { recordedAt: 'invalid' }, { scenarioId: 'other' },
      { runnerConfig: {} }, { model: 'other' }, { cliVersion: 'other' }, { riskPolicy: {} }, { isolation: {} },
      { trials: Array(3).fill(record.trials[0]) }]) assert.equal(lookup(changes), null);
    for (const changes of [{ status: 'fail' }, { observation: {} }, { externalOpsCount: 1 }, { resolvedModel: 'other' }]) {
      const trials = structuredClone(record.trials);
      Object.assign(trials[1].attempts[0], changes);
      assert.equal(lookup({ trials }), null);
    }
    const hit = lookup();
    assert.ok(hit);
    assert.equal(hit.reused, true);
    assert.equal(hit.originalCommit, 'edc530c1234567890abcdef1234567890abcdef1');
    assert.equal(hit.trials.length, 3);

    // Not enough passing trials invalidates reuse
    assert.equal(lookupCachedEvidence({ cacheDir, fingerprint: fp, requiredTrials: 4, expected, allowReuse: true }), null);

    // allowReuse=false (fresh / reliability / comprehensive / diagnostic) never reuses
    assert.equal(lookupCachedEvidence({ cacheDir, fingerprint: fp, requiredTrials: 3, expected, allowReuse: false }), null);

    // Failing or incomplete records are never reused
    const failFp = 'b'.repeat(64);
    writeCachedEvidence({
      cacheDir,
      record: {
        fingerprint: failFp,
        scenarioId: 'triage-request/answer-inline',
        status: 'fail',
        originalCommit: 'edc530c',
        recordedAt: '2026-12-13T10:00:00.000Z',
        runner: 'codex',
        model: 'gpt-6.1-terra',
        cliVersion: 'codex-cli 0.177.1',
        trials: [{ trial: 1, status: 'fail', durationMs: 1200, costUsd: 0.01 }],
      },
    });
    assert.equal(lookupCachedEvidence({ cacheDir, fingerprint: failFp, requiredTrials: 1, allowReuse: true }), null);
  });
});

test('only relevant module, transitive helper, deployed flow, fixture and upstream changes expire proof', t => {
  const repoRoot = createMiniRepo(t);
  const save = (path, text) => writeFileSync(join(repoRoot, path), text);
  const flow = 'src/skills/sdlc/flows/implement-issue';
  mkdirSync(join(repoRoot, flow), { recursive: true });
  save(flow + '/SKILL.md', 'first');
  save('eval/helper.js', "export { grade } from './nested.js';");
  save('eval/nested.js', 'export const grade = 1;');
  save('fixture', 'fixture');
  const lock = (pin, other) => save('apm.lock.yaml', `dependencies:
- repo_url: team/dep
  resolved_commit: ${pin}
- repo_url: team/other
  resolved_commit: ${other}
`);
  lock('a', 1);
  const fingerprint = () => computeScenarioFingerprint({
    scenario: { id: 'test', skill: 'triage-request', skills: ['implement-issue'],
      dependencies: ['eval/helper.js'], fixtures: ['fixture'], upstreamDependencies: ['team/dep'] },
    repoRoot, runner: 'claude', model: 'claude-sonnet-5-5', cliVersion: '1',
    isolation: { mode: 'isolated-home' }, riskPolicy: { trials: 1 }, harnessFiles: ['eval/runner.js'],
  }).fingerprint;
  const before = fingerprint();
  assert.ok(before);
  lock('a', 2);
  save('README.md', 'unrelated');
  assert.equal(fingerprint(), before);
  for (const file of [flow + '/SKILL.md', 'eval/nested.js', 'fixture']) {
    const previous = fingerprint();
    save(file, 'changed');
    assert.notEqual(fingerprint(), previous, file);
  }
  const previous = fingerprint();
  lock('b', 2);
  assert.notEqual(fingerprint(), previous);
  save('apm.lock.yaml', 'dependencies:\n');
  assert.equal(fingerprint(), null);
});
