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
    writeCachedEvidence({
      cacheDir,
      record: {
        fingerprint: fp,
        scenarioId: 'triage-request/answer-inline',
        status: 'pass',
        originalCommit: 'edc530c1234567890abcdef1234567890abcdef1',
        recordedAt: '2026-12-13T10:00:00.000Z',
        runner: 'codex',
        model: 'gpt-6.1-terra',
        resolvedModel: 'gpt-6.1-terra',
        cliVersion: 'codex-cli 0.177.1',
        trials: [
          { trial: 1, status: 'pass', durationMs: 1200, costUsd: 0.01 },
          { trial: 2, status: 'pass', durationMs: 1300, costUsd: 0.01 },
          { trial: 3, status: 'pass', durationMs: 1100, costUsd: 0.01 },
        ],
      },
    });

    const hit = lookupCachedEvidence({ cacheDir, fingerprint: fp, requiredTrials: 3, allowReuse: true });
    assert.ok(hit);
    assert.equal(hit.reused, true);
    assert.equal(hit.originalCommit, 'edc530c1234567890abcdef1234567890abcdef1');
    assert.equal(hit.trials.length, 3);

    // Not enough passing trials invalidates reuse
    assert.equal(lookupCachedEvidence({ cacheDir, fingerprint: fp, requiredTrials: 4, allowReuse: true }), null);

    // allowReuse=false (fresh / reliability / comprehensive / diagnostic) never reuses
    assert.equal(lookupCachedEvidence({ cacheDir, fingerprint: fp, requiredTrials: 3, allowReuse: false }), null);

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
