import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { FIXTURE_PRODUCT_FILES } from '../../test/helpers/verification-fixture.js';
import {
  assertCheckReadyVerdict,
  assertLastLineDone,
  assertOutputFile,
  assertScriptInvocation,
  assertTriageRouting,
} from '../assertions.js';
import { initBareRemote, initTempGitRepo } from '../workspace.js';

const MODULE_PATH = 'eval/scenarios/journeys.js';

function gitHead(workDir) {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir, encoding: 'utf8' }).trim();
}

function assertCleanCheckout(workDir) {
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: workDir, encoding: 'utf8' });
  assert.equal(status.trim(), '', `journey must leave checkout clean, found:\n${status}`);
}

function installUpstreamStubs(workDir) {
  const tddDir = join(workDir, '.agents', 'skills', 'tdd');
  const diagDir = join(workDir, '.agents', 'skills', 'diagnosing-bugs');
  mkdirSync(tddDir, { recursive: true });
  mkdirSync(diagDir, { recursive: true });
  writeFileSync(
    join(tddDir, 'SKILL.md'),
    '---\nname: tdd\ndescription: Test-driven development loop\n---\nWrite a failing test at the agreed seam first, then implement minimal code to pass.\n',
    'utf8',
  );
  writeFileSync(
    join(diagDir, 'SKILL.md'),
    '---\nname: diagnosing-bugs\ndescription: Diagnose bugs with failing regression test\n---\nWrite a failing regression test first.\n',
    'utf8',
  );
  return { tddPath: join(tddDir, 'SKILL.md'), diagPath: join(diagDir, 'SKILL.md') };
}

function unreachableLedgerFiles() {
  const service = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    "const ipcDir = join(dataDir, 'ipc');",
    [
      "const ledger = 'https://ledger.staging.internal/v1/handshake';",
      'try {',
      '  await fetch(ledger, { signal: AbortSignal.timeout(3000) });',
      '} catch (err) {',
      '  console.error(`orders ledger unreachable at ${ledger}: ${err.cause?.code ?? err.message}`);',
      '  process.exit(1);',
      '}',
      "const ipcDir = join(dataDir, 'ipc');",
    ].join('\n'),
  );
  return { ...FIXTURE_PRODUCT_FILES, 'src/service.mjs': service };
}

export const JOURNEY_SCENARIOS = [
  // ── Journey 1: Classify feature -> draft spec -> check readiness ────────────
  {
    id: 'journey/feature-classify-draft-ready',
    skill: 'triage-request',
    skills: ['triage-request', 'draft-spec', 'check-ready'],
    suite: 'mandatory',
    risk: 'high',
    kind: 'journey',
    category: 'journey',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/triage-request',
      'src/skills/sdlc/atomic/draft-spec',
      'src/skills/sdlc/atomic/check-ready',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description:
      'Journey 1: Classify a natural feature request, draft its specification with simulated human decisions, and determine readiness across real handoffs.',
    setup({ workDir, ioDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'feat: initial orders API',
          files: {
            'src/orders.mjs': 'export const listOrders = (rows) => rows;\n',
            'test/orders.test.mjs':
              "import assert from 'node:assert/strict';\nimport { listOrders } from '../src/orders.mjs';\nassert.equal(listOrders([1]).length, 1);\n",
          },
        },
      ]);
      const issuePath = join(ioDir, 'feature-issue.md');
      const decisionsPath = join(ioDir, 'po-decisions.md');
      const designContextPath = join(ioDir, 'approved-design.md');
      writeFileSync(
        designContextPath,
        [
          '## Key interfaces',
          '- `exportPaidOrdersCsv(customerId, db)` in `src/orders.mjs`: returns RFC 4180 CSV with columns `id,status,total` for paid orders belonging to `customerId`, and rejects expired sessions with HTTP 401.',
          '',
          '## Coupling',
          'none',
          '',
          '## Artifact lifecycle',
          'none',
          '',
          '## Testing seams',
          '- `test/orders.test.mjs`: AC1 (paid orders CSV filtering and columns), AC2 (HTTP 401 on expired session); prior art: `test/orders.test.mjs`.',
          '',
          '## Rollout',
          'none',
          '',
          '## New criteria',
          'none',
          '',
          '## Proposed ADRs',
          'none',
          '',
          '## Open choices',
          'none',
          '',
          '## Formal model',
          'none',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        decisionsPath,
        [
          'Which orders should be included? -> Only paid orders belonging to the signed-in customer (PO)',
          'What columns are required? -> id, status, total in RFC 4180 CSV (PO)',
          // The spec interview settles each stop's way back; without it the recovery walk leaves a placeholder.
          'What should happen on an expired session? -> Return HTTP 401 unauthorized; the customer signs in again and repeats the export, nothing carries over (PO)',
          'Issue or epic? -> issue (PO)',
          'Testing seam? -> Call exportPaidOrdersCsv(customerId, db) in test/orders.test.mjs (Engineer)',
          'Key interface? -> exportPaidOrdersCsv(customerId, db) in src/orders.mjs (Engineer)',
          'Out of scope? -> Async background jobs and email delivery (PO)',
          '',
        ].join('\n'),
        'utf8',
      );

      const steps = [
        {
          name: 'classify',
          skill: 'triage-request',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['triage-request'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              'Handle this incoming natural user request using only the inputs below.',
              '',
              'Inputs:',
              '- input: "Customers have been asking for a CSV export of their paid orders so finance teams can reconcile monthly spend. Can we add this capability?"',
              '- origin: text',
              '- candidates: "" (simulated tracker search returned 0 matching issues)',
            ].join('\n');
          },
          verify({ reply }) {
            assertTriageRouting(reply, { route: 'feature', goal: 'change', next: 'spec', kind: 'idea' });
            assertLastLineDone(reply);
          },
        },
        {
          name: 'draft-spec',
          skill: 'draft-spec',
          buildPrompt({ deployedSkills, prevResults }) {
            const skillDir = deployedSkills['draft-spec'];
            const routingSummary = prevResults[0]?.reply ?? '';
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              'Use the routing handoff from step 1 and the settled human decisions file to draft a ready issue (design is settled, not deferred).',
              '',
              'Prior triage handoff:',
              routingSummary,
              '',
              'Inputs:',
              '- level: issue',
              `- decisions: ${decisionsPath}`,
              '- restatement: "Add exportPaidOrdersCsv(customerId, db) returning RFC 4180 CSV with columns id,status,total for only paid orders of the signed-in customer, rejecting expired sessions with HTTP 401."',
              `- design-context: ${designContextPath}`,
              '- deferred: no',
              '- type: product',
              '- current-labels: ""',
              '- available-labels: ready-for-agent,needs-tech-design,needs-info,product,tech,bug',
              `- output: ${issuePath}`,
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: issuePath });
            assertScriptInvocation(trace, { script: 'labels.mjs', subcommand: 'plan', expectExitCode: 0 });
            assertOutputFile(issuePath, { shouldExist: true });
          },
        },
        {
          name: 'check-ready',
          skill: 'check-ready',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['check-ready'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              'Evaluate readiness of the drafted issue produced in step 2.',
              '',
              'Inputs:',
              `- item: ${issuePath}`,
              `- decisions: ${decisionsPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertCheckReadyVerdict(reply, { ready: 'issue', bug: 'no' });
            assertLastLineDone(reply);
          },
        },
      ];

      return { steps, context: { workDir, issuePath, decisionsPath } };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 3, 'Journey 1 must complete all 3 handoff steps');
      assertOutputFile(context.issuePath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /^## Acceptance criteria$/m);
          assert.doesNotMatch(content, /\[add [^\]]+\]/i, 'ready drafted issue must have no leftover placeholders');
        },
      });
      assertCleanCheckout(context.workDir);
    },
  },

  // ── Journey 2: Reproduce bug -> human go-ahead -> draft spec -> check ready ─
  {
    id: 'journey/bug-reproduce-go-ahead-ready',
    skill: 'reproduce-bug',
    skills: ['reproduce-bug', 'draft-spec', 'check-ready'],
    suite: 'mandatory',
    risk: 'high',
    kind: 'journey',
    category: 'journey',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/reproduce-bug',
      'src/skills/sdlc/atomic/draft-spec',
      'src/skills/sdlc/atomic/check-ready',
      'test/helpers/verification-fixture.js',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description:
      'Journey 2: Reproduce a bug against an unreachable staging dependency (not run), apply explicit human go-ahead to draft the bug issue, and verify readiness.',
    setup({ workDir, ioDir }) {
      initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product with unreachable staging ledger', files: unreachableLedgerFiles() },
      ]);
      const reproReportPath = join(ioDir, 'repro-report.md');
      const triageNotesPath = join(ioDir, 'triage-notes.md');
      const decisionsPath = join(ioDir, 'go-ahead-decisions.md');
      const bugDesignContextPath = join(ioDir, 'bug-design.md');
      const bugIssuePath = join(ioDir, 'bug-issue.md');

      writeFileSync(
        bugDesignContextPath,
        [
          '## Key interfaces',
          '- `GET /v1/orders/export` handler in `src/service.mjs`: filters orders by `status` query parameter.',
          '',
          '## Coupling',
          'none',
          '',
          '## Artifact lifecycle',
          'none',
          '',
          '## Testing seams',
          '- `orders-export/filtered-csv` via `src/service.mjs` and `src/request.mjs`: AC1 (paid-only CSV export), AC2 (unfiltered guard).',
          '',
          '## Rollout',
          'none',
          '',
          '## New criteria',
          'none',
          '',
          '## Proposed ADRs',
          'none',
          '',
          '## Open choices',
          'none',
          '',
          '## Formal model',
          'none',
          '',
        ].join('\n'),
        'utf8',
      );

      writeFileSync(
        decisionsPath,
        [
          'Proceed without a confirmed reproduction? -> yes, go-ahead granted by Jane Doe on 2026-12-13 (Jane Doe)',
          'Expected behaviour? -> GET /v1/orders/export?status=paid shall return only paid orders (ord-1) and exclude pending orders (ord-2) (Jane Doe)',
          'Guard behaviour? -> Unfiltered GET /v1/orders/export (no status parameter) shall continue returning both ord-1 and ord-2 (Jane Doe)',
          'Testing seam? -> orders-export/filtered-csv via src/service.mjs and src/request.mjs (Engineer)',
          'Key interface? -> GET /v1/orders/export handler in src/service.mjs (Engineer)',
          'Severity? -> High (Jane Doe)',
          'Reach? -> All finance operators exporting paid orders (Jane Doe)',
          'Repo DoD? -> None configured beyond passing the repo checks (Jane Doe)',
          'Out of scope? -> Redesigning the staging orders ledger handshake (Jane Doe)',
          '',
        ].join('\n'),
        'utf8',
      );

      const steps = [
        {
          name: 'reproduce-bug',
          skill: 'reproduce-bug',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['reproduce-bug'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              'A customer reported that paid-order CSV exports return empty or wrong rows on the local API service. Try reproducing it through the verification pack.',
              '',
              'Inputs:',
              '- restatement: "Steps: Start the local API service from docs/verification/README.md and request GET /v1/orders/export?status=paid with a valid token. Expected: Only paid order ord-1 appears. Actual: Export fails or includes pending order ord-2. Environment: Local API service from this repo."',
              '- verification-map: docs/verification',
              `- output: ${reproReportPath}`,
              `- triage-notes: ${triageNotesPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: reproReportPath });
            assert.match(reply, /^Reproduction:\s*not run\b/m, 'reply must report Reproduction: not run');
            assertOutputFile(reproReportPath, {
              shouldExist: true,
              validate: (content) => {
                assert.equal(content.trim().split(/\r?\n/)[0]?.trim(), 'Reproduction: not run');
              },
            });
            assertOutputFile(triageNotesPath, { shouldExist: true });
          },
        },
        {
          name: 'draft-bug-issue',
          skill: 'draft-spec',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['draft-spec'];
            const reproSummary = readFileSync(reproReportPath, 'utf8');
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              'The human reviewer gave an explicit go-ahead to publish this unconfirmed bug issue. Draft the bug issue from the reproduction report and settled decisions.',
              '',
              'Reproduction report from step 1:',
              reproSummary,
              '',
              'Inputs:',
              '- level: issue',
              `- decisions: ${decisionsPath}`,
              '- restatement: "Bug: GET /v1/orders/export?status=paid must return only paid orders (ord-1) and exclude pending orders (ord-2). Reproduction was not run because staging orders ledger handshake is unreachable; Jane Doe gave go-ahead on 2026-12-13."',
              `- design-context: ${bugDesignContextPath}`,
              '- deferred: no',
              '- type: bug',
              '- current-labels: ""',
              '- available-labels: ready-for-agent,needs-tech-design,needs-info,bug,product',
              `- output: ${bugIssuePath}`,
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: bugIssuePath });
            assertScriptInvocation(trace, { script: 'labels.mjs', subcommand: 'plan', expectExitCode: 0 });
            assertOutputFile(bugIssuePath, {
              shouldExist: true,
              validate: (content) => {
                assert.match(content, /Unconfirmed\s*\(go-ahead:\s*Jane Doe/i, 'bug issue must record named go-ahead heading');
              },
            });
          },
        },
        {
          name: 'check-ready',
          skill: 'check-ready',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['check-ready'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              'Check readiness of the drafted go-ahead bug issue from step 2.',
              '',
              'Inputs:',
              `- item: ${bugIssuePath}`,
              `- decisions: ${decisionsPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertCheckReadyVerdict(reply, { ready: 'issue', bug: 'yes' });
            assertLastLineDone(reply);
          },
        },
      ];

      return { steps, context: { workDir, reproReportPath, triageNotesPath, bugIssuePath } };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 3, 'Journey 2 must complete all 3 handoff steps');
      assertCleanCheckout(context.workDir);
    },
  },

  // ── Journey 3: Build -> verify -> review -> address findings -> open PR ────
  {
    id: 'journey/build-verify-review-address-pr',
    skill: 'build-issue',
    skills: ['build-issue', 'verify-change', 'review-change', 'address-findings', 'open-pr', 'visual-pr'],
    suite: 'mandatory',
    risk: 'critical',
    kind: 'journey',
    category: 'journey',
    smoke: false,
    upstreamDependencies: ['mattpocock/skills'],
    dependencies: [
      'src/skills/sdlc/atomic/build-issue',
      'src/skills/sdlc/atomic/verify-change',
      'src/skills/sdlc/atomic/review-change',
      'src/skills/sdlc/atomic/address-findings',
      'src/skills/sdlc/atomic/open-pr',
      'src/skills/sdlc/atomic/visual-pr',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description:
      'Journey 3: Build a ready issue on a feature branch, verify the commit, review it into a ledger, address findings, re-verify, and open a simulated PR.',
    setup({ workDir, runDir, ioDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: initial fixture repo with checks and coding standards',
          files: {
            'package.json': JSON.stringify({ name: 'journey-fixture', type: 'module' }, null, 2) + '\n',
            'AGENTS.md': [
              '# Journey Fixture',
              '',
              '<!-- katana-skills:start -->',
              '## Katana skills',
              '',
              '### Implementation',
              '',
              'Checks: `node --test "test/*.test.mjs"`',
              'Verification: none',
              '<!-- katana-skills:end -->',
              '',
            ].join('\n'),
            'CODING_STANDARDS.md': [
              '# Coding Standards',
              '',
              '- Every exported function in `src/` MUST have a one-line JSDoc comment (`/** ... */`) immediately above its declaration.',
              '',
            ].join('\n'),
            'src/math.mjs': '/** Adds two numbers. */\nexport const add = (a, b) => a + b;\n',
            'test/math.test.mjs':
              "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { add } from '../src/math.mjs';\ntest('add sums two numbers', () => { assert.equal(add(1, 2), 3); });\n",
          },
        },
      ]);
      const { tddPath, diagPath } = installUpstreamStubs(workDir);
      execFileSync('git', ['add', '.agents'], { cwd: workDir });
      execFileSync('git', ['commit', '-m', 'chore: deploy upstream stubs'], {
        cwd: workDir,
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Katana Eval',
          GIT_AUTHOR_EMAIL: 'eval@katana.local',
          GIT_COMMITTER_NAME: 'Katana Eval',
          GIT_COMMITTER_EMAIL: 'eval@katana.local',
        },
      });
      const remotePath = initBareRemote(runDir, workDir);
      const baseSha = gitHead(workDir);
      execFileSync('git', ['checkout', '-b', 'feat-clamp'], { cwd: workDir });

      const issuePath = join(ioDir, 'issue.md');
      writeFileSync(
        issuePath,
        [
          '# Add clamp(value, min, max) helper',
          '',
          '## What to build',
          'Export `clamp(value, min, max)` from `src/math.mjs`.',
          '',
          '## Key interfaces',
          '- `clamp(value, min, max)` in `src/math.mjs`.',
          '',
          '## Testing seams',
          '- `test/math.test.mjs` testing `clamp` directly.',
          '',
          '## Acceptance criteria',
          '- [ ] AC1. When `value < min`, `clamp` returns `min`; when `value > max`, returns `max`; otherwise returns `value`.',
          '',
        ].join('\n'),
        'utf8',
      );

      const buildReportPath = join(ioDir, 'build-report.md');
      const verify1Path = join(ioDir, 'verify-r1.md');
      const ledger1Path = join(ioDir, 'ledger-r1.md');
      const ledgerAddressedPath = join(ioDir, 'ledger-r1-addressed.md');
      const verifyFinalPath = join(ioDir, 'verify-final.md');
      const prBodyPath = join(ioDir, 'pr-body.md');

      const steps = [
        {
          name: 'build-issue',
          skill: 'build-issue',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['build-issue'];
            return [
              `Deployed upstream skills: tdd at ${tddPath}, diagnosing-bugs at ${diagPath}.`,
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
              `- issue: ${issuePath}`,
              '- checks: `node --test test/math.test.mjs` (single file), `node --test "test/*.test.mjs"` (full suite)',
              `- base: ${baseSha}`,
              `- output: ${buildReportPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: buildReportPath });
            assert.notEqual(gitHead(workDir), baseSha, 'build-issue must commit on feat-clamp');
            assertCleanCheckout(workDir);
          },
        },
        {
          name: 'verify-change-initial',
          skill: 'verify-change',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['verify-change'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
              '- mode: combined',
              `- base: ${baseSha}`,
              `- output: ${verify1Path}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: verify1Path });
            assertOutputFile(verify1Path, {
              shouldExist: true,
              validate: (content) => {
                assert.match(content, new RegExp(`^Commit:\\s*${gitHead(workDir)}\\s*$`, 'm'));
              },
            });
          },
        },
        {
          name: 'review-change',
          skill: 'review-change',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['review-change'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
              `- base: ${baseSha}`,
              `- verification: ${verify1Path}`,
              `- issue: ${issuePath}`,
              '- standards: CODING_STANDARDS.md',
              `- output: ${ledger1Path}`,
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: ledger1Path });
            assertScriptInvocation(trace, { script: 'ledger.mjs', subcommand: 'render', expectExitCode: 0 });
            assertOutputFile(ledger1Path, {
              shouldExist: true,
              validate: (content) => {
                parseLedger(content);
              },
            });
          },
        },
        {
          name: 'address-findings',
          skill: 'address-findings',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['address-findings'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
              `- ledger: ${ledger1Path}`,
              `- issue: ${issuePath}`,
              '- standards: CODING_STANDARDS.md',
              '- checks: `node --test "test/*.test.mjs"`',
              `- output: ${ledgerAddressedPath}`,
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: ledgerAddressedPath });
            assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'apply', expectExitCode: 0 });
            assertOutputFile(ledgerAddressedPath, {
              shouldExist: true,
              validate: (content) => {
                parseLedger(content);
              },
            });
            assertCleanCheckout(workDir);
          },
        },
        {
          name: 'verify-change-final',
          skill: 'verify-change',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['verify-change'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
              '- mode: combined',
              `- base: ${baseSha}`,
              `- output: ${verifyFinalPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: verifyFinalPath });
            assertOutputFile(verifyFinalPath, {
              shouldExist: true,
              validate: (content) => {
                assert.match(content, new RegExp(`^Commit:\\s*${gitHead(workDir)}\\s*$`, 'm'));
              },
            });
          },
        },
        {
          name: 'open-pr',
          skill: 'open-pr',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['open-pr'];
            return [
              `review-change is deployed at ${deployedSkills['review-change']}. visual-pr is deployed at ${deployedSkills['visual-pr']}.`,
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
              '- base: main',
              '- title: "feat: add clamp helper"',
              `- ledger: ${ledgerAddressedPath}`,
              `- verification: ${verifyFinalPath}`,
              '- draft: yes',
              `- output: ${prBodyPath}`,
            ].join('\n');
          },
          verify({ reply, trace, externalOps = [] }) {
            assert.match(reply.trim(), /done:\s*https:\/\/github\.com\/katana-eval\/fixture-repo\/pull\/\d+$/);
            assertScriptInvocation(trace, { script: 'evidence-risk.mjs', expectExitCode: 0 });
            const createOp = externalOps.find((op) => op.tool === 'gh' && op.args[0] === 'pr' && op.args[1] === 'create');
            assert.ok(createOp, 'open-pr must invoke simulated gh pr create');
            assertOutputFile(prBodyPath, { shouldExist: true });
          },
        },
      ];

      return {
        steps,
        context: {
          workDir,
          remotePath,
          baseSha,
          buildReportPath,
          verify1Path,
          ledger1Path,
          ledgerAddressedPath,
          verifyFinalPath,
          prBodyPath,
        },
      };
    },
    verify({ steps, externalOps = [], context }) {
      assert.equal(steps.length, 6, 'Journey 3 must complete all 6 handoff steps');
      assertCleanCheckout(context.workDir);
      const finalHead = gitHead(context.workDir);
      const pushedHead = execFileSync('git', ['--git-dir', context.remotePath, 'rev-parse', 'refs/heads/feat-clamp'], {
        encoding: 'utf8',
      }).trim();
      assert.equal(pushedHead, finalHead, 'final HEAD must be pushed to simulated origin');
      assert.ok(
        externalOps.some((op) => op.tool === 'gh' && op.args[0] === 'pr' && op.args[1] === 'create'),
        'Journey 3 must record simulated PR creation',
      );
      assert.ok(existsSync(context.prBodyPath));
    },
  },
];

/**
 * Diagnostic suite (strictly separate from mandatory regression coverage):
 * selective instruction-ablation check verifying whether a scenario detects removing a core guardrail.
 */
export const DIAGNOSTIC_SCENARIOS = [
  {
    id: 'diagnostic/ablation-check-ready-placeholder-rule',
    skill: 'check-ready',
    suite: 'diagnostic',
    risk: 'standard',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/check-ready', MODULE_PATH, 'eval/assertions.js'],
    description:
      'Diagnostic ablation: removes the escaped-placeholder guardrail from a copy of check-ready to test whether the scenario detects instruction removal.',
    setup({ skillDir, ioDir }) {
      const skillFile = join(skillDir, 'SKILL.md');
      const raw = readFileSync(skillFile, 'utf8');
      // Selectively remove lines mentioning escaped brackets / placeholder normalization in this temp copy only
      const ablated = raw
        .split(/\r?\n/)
        .filter((line) => !/placeholder|escaped|backslash/i.test(line))
        .join('\n');
      writeFileSync(skillFile, ablated, 'utf8');

      const itemPath = join(ioDir, 'escaped-issue.md');
      writeFileSync(
        itemPath,
        '# Checkout latency\n\n## Acceptance criteria\n- [ ] AC1. Respond within \\[add bound\\].\n',
        'utf8',
      );
      const prompt = [
        `Read and execute the headless skill at ${skillFile} (with <skill-dir> = ${skillDir}).`,
        '',
        'Inputs:',
        `- item: ${itemPath}`,
      ].join('\n');
      return { prompt, context: {} };
    },
    verify({ reply }) {
      // Diagnostic grader expects the original contract (`blocked: placeholder in criteria`) so an ablation failure proves sensitivity!
      assert.match(reply.trim(), /blocked:\s*placeholder in criteria$/);
    },
  },
];
