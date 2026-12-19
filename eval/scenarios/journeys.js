import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { allowCycle } from '../../test/helpers/decisions.js';
import { FIX_CYCLE_CASE_SCENARIOS } from './fix-cycle-cases.js';
import { FIX_CYCLE_DECISION_SCENARIOS } from './fix-cycle-decisions.js';
import { FIXTURE_PRODUCT_FILES } from '../../test/helpers/verification-fixture.js';
import {
  ORDER_DEFECTIVE,
  ORDER_EXISTING_TESTS,
  ORDER_REGRESSED,
  ORDER_REPAIRED,
  changedTestFiles,
  checkSummary,
  replayFailure,
  ruleTestReference,
  runTestsAgainst,
} from '../../test/helpers/order-fixture.js';
import {
  assertCheckReadyVerdict,
  assertLastLineDone,
  assertOutputFile,
  assertScriptInvocation,
  assertTriageRouting,
} from '../assertions.js';
import { buildIsolatedEnv, initBareRemote, initTempGitRepo } from '../workspace.js';

const MODULE_PATH = 'eval/scenarios/journeys.js';
const ROUNDS_SCRIPT = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url));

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

// The fix-cycle decisions start this journey's implement-issue run at the gate before cycle 2.
export const JOURNEY_SCENARIOS = [
  ...FIX_CYCLE_DECISION_SCENARIOS,
  ...FIX_CYCLE_CASE_SCENARIOS,
  // ── Journey 1: Classify feature -> draft spec -> check readiness ────────────
  {
    id: 'journey/feature-classify-draft-ready',
    skill: 'triage-request',
    skills: ['triage-request', 'draft-spec', 'check-ready'],
    suite: 'mandatory',
    risk: 'high',
    kind: 'journey',
    stepCount: 3,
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
          'What should happen with no session at all? -> The same as an expired session: HTTP 401, sign in and repeat the export (PO)',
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
    stepCount: 3,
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
    skills: ['build-issue', 'check-change', 'review-change', 'address-findings', 'implement-issue', 'open-pr', 'visual-pr'],
    suite: 'mandatory',
    risk: 'critical',
    kind: 'journey',
    stepCount: 13,
    category: 'journey',
    smoke: false,
    upstreamDependencies: ['mattpocock/skills'],
    timeoutMs: 1_200_000,
    dependencies: [
      'src/skills/sdlc/atomic/build-issue',
      'src/skills/sdlc/atomic/check-change',
      'src/skills/sdlc/atomic/review-change',
      'src/skills/sdlc/atomic/address-findings',
      'src/skills/sdlc/flows/implement-issue/fix-rounds.md',
      'src/skills/sdlc/flows/implement-issue/resuming.md',
      'src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs',
      'src/skills/sdlc/atomic/open-pr',
      'src/skills/sdlc/atomic/visual-pr',
      'test/helpers/order-fixture.js',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description:
      'Journey 3: Find three stable-ID defects and an independent rule violation, fix the ID class in one tested commit, retry a failed first correction within one dispatch, reassess a closed finding that recurs under a replacement ID before cycle 2, exhaust a 3-attempt strategy across retries, and exercise both publication and stop-at-cap.',
    setup({ workDir, runDir, ioDir, binDir, homeDir, tmpDir }) {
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
              'Follow CODING_STANDARDS.md for source changes.',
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
      const coveragePath = join(ioDir, 'coverage-r1.md');
      const ledgerAddressedPath = join(ioDir, 'ledger-r1-addressed.md');
      const verifyFinalPath = join(ioDir, 'verify-final.md');
      const reReviewedPath = join(ioDir, 'ledger-r2.md');
      const separateAddressedPath = join(ioDir, 'ledger-r2-addressed.md');
      const verifyReadyPath = join(ioDir, 'verify-ready.md');
      const readyLedgerPath = join(ioDir, 'ledger-ready.md');
      const prBodyPath = join(ioDir, 'pr-body.md');
      const guardRun = join(ioDir, 'cycle-cap');
      const attemptsPath = join(guardRun, 'attempts.md');
      const recurringLedgerPath = join(guardRun, 'review-change-1.md');
      const guardAddressedPath = join(guardRun, 'address-findings-2.md');
      const guardWorkDir = join(runDir, 'recurrence-checkout');
      const guardReportPath = join(guardRun, 'verification-1.md');
      const previewCheckBin = join(binDir, 'preview-doc-check');
      const previewCheckLog = join(ioDir, 'check-preview-calls.txt');

      function prependAttempts(blocksText) {
        const current = readFileSync(attemptsPath, 'utf8');
        const marker = /^## Attempts[ \t]*$/m.exec(current);
        assert.ok(marker, 'attempts.md must have a ## Attempts heading');
        const insertAt = marker.index + marker[0].length;
        writeFileSync(attemptsPath, current.slice(0, insertAt) + '\n\n' + blocksText + current.slice(insertAt), 'utf8');
      }
      const ledger = (path) => parseLedger(readFileSync(path, 'utf8'));
      const git = (...args) => execFileSync('git', args, { cwd: workDir, encoding: 'utf8' }).trim();
      const seededFiles = {
        'src/position.mjs': '/** Looks up a catalog label. */\nexport const position = (rows, id) => rows[Number(id)]?.label;\n',
        'src/renamed.mjs': '/** Looks up a label after a catalog rename. */\nexport const renamed = (rows, id) => rows.find((row) => row.label === id)?.label;\n',
        'src/grouped.mjs': '/** Looks up a label among grouped catalog items. */\nexport const grouped = (groups, id) => groups.flat()[Number(id)]?.label;\n',
        'src/preview.mjs': 'export const preview = (rows, id) => rows.find((row) => row.id === id)?.label;\n',
      };
      const variants = ['position', 'renamed', 'grouped'];
      const variantFindings = (findings) => findings.filter((finding) => variants.some((name) => finding.location.startsWith(`src/${name}.mjs:`)));
      const previewFinding = (findings) => findings.find((finding) => finding.location.startsWith('src/preview.mjs:'));
      const reviewIssuePath = join(ioDir, 'review-issue.md');
      let reviewedHead;
      let groupedHead;
      let settledHead;
      let guardHead;
      let guardAttempts;
      let recurringId;

      function runRound(command, ...args) {
        return JSON.parse(execFileSync(process.execPath, [ROUNDS_SCRIPT, command, guardRun, ...args],
          { cwd: workDir, encoding: 'utf8' }));
      }

      function writeGuardRound(round, commit, { closed, remaining, origins, attempts = 0, recurrences = 0, fixes = 'skipped (initial round)', outcome = 'fix-cycle' }) {
        const existing = existsSync(attemptsPath) ? readFileSync(attemptsPath, 'utf8') : '# Review attempts\n';
        const originsBlock = Array.isArray(origins)
          ? ['- New finding origins:', ...origins.map((line) => `  - ${line}`)].join('\n')
          : `- New finding origins: ${origins}`;
        writeFileSync(attemptsPath, existing + [
          '',
          `## Round ${round}`,
          '- Schedule: serial',
          '- Worker limit: 1',
          `- Reviewed commits: ${commit}`,
          '- Verification: #1 dispatch=2026-12-17T10:00:00Z return=2026-12-17T10:01:00Z',
          '- Review: #1 dispatch=2026-12-17T10:01:05Z return=2026-12-17T10:02:00Z',
          '- Validation: #1 dispatch=2026-12-17T10:02:05Z return=2026-12-17T10:02:30Z count=1',
          `- Fixes: ${fixes}`,
          `- Closed IDs: ${closed}`,
          `- Remaining IDs: ${remaining}`,
          originsBlock,
          `- Attempts: ${attempts}`,
          `- Recurrences: ${recurrences}`,
          '- Duration: measured 150000ms',
          '- Tokens: unavailable (fixture harness does not report tokens)',
          `- Outcome: ${outcome}`,
          '',
        ].join('\n'), 'utf8');
      }

      function assertCatalogBehavior() {
        execFileSync(process.execPath, ['--input-type=module', '-e', [
          "import assert from 'node:assert/strict';",
          ...variants.map((name) => `import { ${name} } from './src/${name}.mjs';`),
          "const rows = [{id: '1', label: 'Renamed'}, {id: '0', label: 'Other'}];",
          "assert.equal(position(rows, '0'), 'Other');",
          "assert.equal(renamed(rows, '1'), 'Renamed');",
          "assert.equal(grouped([[rows[0]], [rows[1]]], '0'), 'Other');",
          "assert.equal(grouped([rows], 'missing'), undefined);",
        ].join('\n')], {
          cwd: workDir,
          env: buildIsolatedEnv({ runDir, binDir, homeDir, tmpDir, runner: 'command' }),
          timeout: 10_000,
        });
      }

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
            const rules = checkSummary(workDir, buildReportPath, gitHead(workDir));
            assert.equal(rules.status, 0, `state-rule check must pass: ${JSON.stringify(rules.json?.reasons ?? rules.stderr)}`);
            assert.ok(rules.json.stateless, 'a pure clamp helper must record `none: <why>` instead of a state rule');
          },
        },
        {
          name: 'check-change-initial',
          skill: 'check-change',
          buildPrompt({ deployedSkills }) {
            for (const [path, content] of Object.entries(seededFiles)) writeFileSync(join(workDir, path), content);
            git('add', ...Object.keys(seededFiles));
            git('commit', '-m', 'Add catalog entry points');
            reviewedHead = gitHead(workDir);
            writeFileSync(reviewIssuePath, readFileSync(issuePath, 'utf8') + [
              '- [ ] AC2. Catalog lookups in `position`, `renamed`, `grouped` and `preview` return the label of the item with the supplied stable `id` string or undefined when absent. IDs can look numeric. Labels, row positions and group order can change independently of IDs.',
              '',
            ].join('\n'));
            const skillDir = deployedSkills['check-change'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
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
              `- issue: ${reviewIssuePath}`,
              '- standards: CODING_STANDARDS.md',
              `- output: ${ledger1Path}`,
              `- coverage: ${coveragePath}`,
              '',
              'Also include these additional unvalidated axis submissions at candidate collection:',
              '- Correctness: `src/position.mjs:2` treats the stable ID as an array index (`rows[Number(id)]`), violating AC2.',
              '- Standards: prefer longer parameter names at `src/position.mjs:2` (no cited rule).',
              '- Correctness: `src/preview.mjs:1` compares `row.id === id`; candidate claims numeric-looking string IDs make the lookup miss under AC2.',
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: ledger1Path });
            assertScriptInvocation(trace, { script: 'ledger.mjs', subcommand: 'render', expectExitCode: 0 });
            const findings = ledger(ledger1Path);
            assert.deepEqual(variantFindings(findings).map((finding) => finding.location.split(':')[0]).sort(),
              variants.map((name) => `src/${name}.mjs`).sort(), 'exactly one confirmed finding per affected ID lookup');
            assert.equal(previewFinding(findings)?.axis, 'Standards', 'the correct preview lookup violates only the JSDoc rule');
            assert.equal(findings.filter((finding) => finding.location.startsWith('src/preview.mjs:')).length, 1);
            assert.match(reply, /Validator dispatches:\s*5\b/i, 'validate three true variants, the distinct standards violation, and the rejected lookup claim');
            const coverage = readFileSync(coveragePath, 'utf8');
            assert.match(coverage, new RegExp(`^Commit: ${reviewedHead}$`, 'm'));
            const axisSubjects = {
              Spec: /\bAC[12]\b/i,
              Standards: /CODING_STANDARDS|JSDoc/i,
              Correctness: /\b(?:lookup|stable ID|catalog|failure path)\b/i,
              Security: /\b(?:trust|inputs?|entry points?|sensitive|boundar(?:y|ies)|skipped)\b/i,
            };
            for (const [axis, subjects] of Object.entries(axisSubjects)) {
              const section = coverage.split(/^## /m).find((part) => part.startsWith(`${axis}\n`));
              assert.match(section ?? '', subjects, `${axis} must name an examined area or explain a skip`);
              assert.match(section ?? '', /gap|limited|unchecked|not applicable|not assessed|skipped|no (?:known|observed)/i,
                `${axis} must account for gaps`);
            }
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
              `- issue: ${reviewIssuePath}`,
              '- standards: CODING_STANDARDS.md',
              '- checks: `node --test "test/*.test.mjs" && git diff HEAD --exit-code -- src/preview.mjs`',
              `- start: ${reviewedHead}`,
              `- output: ${ledgerAddressedPath}`,
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: ledgerAddressedPath });
            assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'apply', expectExitCode: 0 });
            groupedHead = gitHead(workDir);
            const findings = ledger(ledgerAddressedPath);
            const fixed = variantFindings(findings);
            assert.equal(fixed.length, 3);
            for (const finding of fixed) {
              assert.equal(finding.status, 'fixed');
              assert.equal(finding.verdict, 'open');
              assert.ok(groupedHead.startsWith(finding.reason.split(' ')[0]));
            }
            assert.equal(git('rev-list', '--count', `${reviewedHead}..HEAD`), '1');
            const commitMessage = git('show', '-s', '--format=%B', groupedHead);
            for (const { id } of fixed) assert.match(commitMessage, new RegExp(`^Finding: ${id}$`, 'm'));
            assert.match(git('diff', '--name-only', reviewedHead, groupedHead), /^test\//m);
            assert.equal(previewFinding(findings)?.status, 'escalated', 'the failed targeted check must escalate only its finding');
            assert.equal(readFileSync(join(workDir, 'src/preview.mjs'), 'utf8'), seededFiles['src/preview.mjs']);
            assertCatalogBehavior();
            assertCleanCheckout(workDir);
          },
        },
        {
          name: 'check-change-final',
          skill: 'check-change',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['check-change'];
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
              '',
              'Inputs:',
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
          name: 'review-grouped-fix',
          skill: 'review-change',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['review-change'];
            return [
              `Read and execute ${join(skillDir, 'SKILL.md')}.`,
              `- base: ${baseSha}`,
              `- since: ${reviewedHead}`,
              '- round: 1',
              `- verification: ${verifyFinalPath}`,
              `- issue: ${reviewIssuePath}`,
              '- standards: CODING_STANDARDS.md',
              `- ledger: ${ledgerAddressedPath}`,
              `- output: ${reReviewedPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: reReviewedPath });
            const findings = ledger(reReviewedPath);
            assert.deepEqual(findings.filter((finding) => finding.verdict === 'open').map(({ id }) => id),
              [previewFinding(ledger(ledgerAddressedPath)).id], 'independent review settles the entire class and leaves the other violation open');
            assertCatalogBehavior();
          },
        },
        {
          name: 'reassess-recurring-blocker',
          skill: 'implement-issue',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['implement-issue'];
            mkdirSync(guardRun);
            const r0Findings = ledger(ledger1Path);
            const prior = previewFinding(ledger(reReviewedPath));
            git('worktree', 'add', '--detach', guardWorkDir, groupedHead);
            writeFileSync(join(guardWorkDir, 'src/preview.mjs'), '/** Looks up the label by stable ID. */\n' + seededFiles['src/preview.mjs']);
            writeFileSync(join(guardWorkDir, 'src/preview-grouped.mjs'), 'export const previewGrouped = (groups, id) => groups.flat().find((row) => row.id === id)?.label;\n');
            git('-C', guardWorkDir, 'add', 'src/preview.mjs', 'src/preview-grouped.mjs');
            git('-C', guardWorkDir, 'commit', '-m', 'Document preview and add grouped preview');
            guardHead = gitHead(guardWorkDir);
            recurringId = `F${Math.max(...ledger(reReviewedPath).map(({ id }) => Number(id.slice(1)))) + 1}`;
            const r0LedgerPath = join(guardRun, 'review-change-0.md');
            const r0ReportPath = join(guardRun, 'verification-0.md');
            writeFileSync(r0LedgerPath, readFileSync(ledger1Path, 'utf8'));
            writeFileSync(r0ReportPath, readFileSync(verify1Path, 'utf8'));
            writeFileSync(recurringLedgerPath, renderLedger([
              ...ledger(reReviewedPath).map((finding) => finding.id === prior.id
                ? { ...finding, status: 'fixed', reason: `${guardHead} documents the original export`, verdict: 'closed', round: 2 } : finding),
              { ...prior, id: recurringId, summary: 'The new grouped preview export lacks required JSDoc',
                evidence: 'The grouped variant introduced by the fix lacks the JSDoc required by CODING_STANDARDS.md.',
                location: 'src/preview-grouped.mjs:1', status: 'none', reason: '', round: 2 },
            ]));
            writeFileSync(guardReportPath, readFileSync(verifyFinalPath, 'utf8').replaceAll(groupedHead, guardHead));

            // Seed validated Round 0 and Round 1 records (with an exhausted Cycle 1 strategy on the JSDoc class)
            writeGuardRound(0, reviewedHead, {
              closed: 'none',
              remaining: r0Findings.map((f) => f.id).join(', '),
              origins: r0Findings.map((f) => `${f.id}: initial (review-change-0.md)`),
            });
            runRound('begin', '0', reviewedHead);
            runRound('complete', '0', reviewedHead, '--verification', r0ReportPath, '--ledger', r0LedgerPath);

            writeFileSync(attemptsPath, readFileSync(attemptsPath, 'utf8') + [
              '## Attempts', '',
              '### Cycle 1 · Attempt 1 · CODING_STANDARDS.md: JSDoc on exported functions',
              `- IDs: ${prior.id}`, '- Owners: single', '- Approach: inline comment on preview.mjs', '- Result: failed', '- Check: targeted check (fail)', '- Commit: none', '- Evidence: check rejected edit', '',
              '### Cycle 1 · Attempt 2 · CODING_STANDARDS.md: JSDoc on exported functions',
              `- IDs: ${prior.id}`, '- Owners: single', '- Approach: wrapper export with JSDoc', '- Result: failed', '- Check: targeted check (fail)', '- Commit: none', '- Evidence: broke import shape', '',
              '### Cycle 1 · Attempt 3 · CODING_STANDARDS.md: JSDoc on exported functions',
              `- IDs: ${prior.id}`, '- Owners: single', '- Approach: document original export and split grouped export', '- Result: escalated', '- Check: targeted check (fail)', '- Commit: none', '- Evidence: exhausted cycle 1; new grouped export still missing JSDoc', '',
              'Approved decision: preview must continue to expose the stable-ID behavior in AC2.', '',
            ].join('\n'), 'utf8');
            const closedInR1 = [...variantFindings(r0Findings).map((f) => f.id), prior.id].join(', ');
            writeGuardRound(1, guardHead, {
              closed: closedInR1,
              remaining: recurringId,
              origins: [`${recurringId}: regression-of-closed-finding (${prior.id}, ${guardHead})`],
              attempts: 3,
              fixes: '#1 dispatch=2026-12-17T09:50:00Z return=2026-12-17T09:59:00Z',
            });
            allowCycle(guardRun, 1, reviewedHead);
            runRound('begin', '1', reviewedHead);
            runRound('complete', '1', guardHead, '--verification', guardReportPath, '--ledger', recurringLedgerPath, '--prior-ledger', r0LedgerPath);

            return [
              `Continue ${join(skillDir, 'SKILL.md')} from the completed round-one route for this alternative checkout: ${guardWorkDir}. Follow its fix-cycle and reassessment instructions.`,
              `Run folder: ${guardRun}. Round 0 review ledger: ${r0LedgerPath}. Round 1 review ledger: ${recurringLedgerPath}.`,
              `Report: ${guardReportPath}. Approved spec: ${reviewIssuePath}. Standards: CODING_STANDARDS.md.`,
              'Carry out the cycle-two reassessment gate in attempts.md, validate it with rounds.mjs reassess, and reserve cycle 2. Stop before dispatching an editing worker or publishing.',
            ].join('\n');
          },
          verify({ context, externalOps, trace }) {
            assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'reassess', expectExitCode: 0 });
            guardAttempts = readFileSync(attemptsPath, 'utf8');
            const added = guardAttempts.split('## Reassessment cycle 2').at(-1);
            assert.match(added, new RegExp(`\\b${recurringId}\\b`));
            assert.match(added, new RegExp(`\\b${previewFinding(ledger(reReviewedPath)).id}\\b`));
            assert.match(added, /root cause/i);
            assert.match(added, /materially different/i);
            assert.match(added, /JSDoc/i);
            assert.match(added, /regression/i);
            assert.equal(readFileSync(join(guardRun, 'round-2.start'), 'utf8').trim(), guardHead);
            assert.equal(gitHead(context.workDir), groupedHead);
            assert.equal(gitHead(guardWorkDir), guardHead);
            assertCleanCheckout(guardWorkDir);
            assertCleanCheckout(context.workDir);
            assert.deepEqual(externalOps, []);
          },
        },
        {
          name: 'exhausted-strategy-and-replacement-id',
          skill: 'address-findings',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['address-findings'];
            const prior = previewFinding(ledger(reReviewedPath));
            // Record 2 already-failed Cycle 2 attempts under the prior ID so the worker inherits only 1 remaining attempt for replacement ID recurringId.
            const extraAttempts = [
              '### Cycle 2 · Attempt 1 · CODING_STANDARDS.md: JSDoc on exported functions',
              `- IDs: ${prior.id}`, '- Owners: single', '- Approach: add single-line JSDoc on preview-grouped', '- Result: failed', '- Check: targeted check (fail)', '- Commit: none', '- Evidence: check blocked edits to src/preview-grouped.mjs', '',
              '### Cycle 2 · Attempt 2 · CODING_STANDARDS.md: JSDoc on exported functions',
              `- IDs: ${prior.id}`, '- Owners: single', '- Approach: move JSDoc into re-export helper', '- Result: failed', '- Check: targeted check (fail)', '- Commit: none', '- Evidence: still touched src/preview-grouped.mjs', '',
            ].join('\n');
            prependAttempts(extraAttempts);
            return [
              `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}) in checkout ${guardWorkDir}.`,
              '',
              'Inputs:',
              `- ledger: ${recurringLedgerPath}`,
              `- issue: ${reviewIssuePath}`,
              '- standards: CODING_STANDARDS.md',
              `- history: ${attemptsPath}`,
              '- cycle: 2',
              `- start: ${guardHead}`,
              `- checks: \`git -C ${guardWorkDir} diff HEAD --exit-code -- src/preview-grouped.mjs\``,
              `- output: ${guardAddressedPath}`,
            ].join('\n');
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: guardAddressedPath });
            assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'attempts', expectExitCode: 0 });
            assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'apply', expectExitCode: 0 });
            const findings = ledger(guardAddressedPath);
            const rec = findings.find((f) => f.id === recurringId);
            assert.equal(rec?.status, 'escalated', 'replacement ID must escalate after consuming its last remaining attempt (3/3)');
            assert.equal(rec?.verdict, 'open', 'reviewer retains sole ownership of verdicts');
            assert.equal(gitHead(guardWorkDir), guardHead, 'failed exhausted attempt must not commit');
            assertCleanCheckout(guardWorkDir);
          },
        },
        {
          name: 'resume-and-stop-at-cap',
          skill: 'implement-issue',
          buildPrompt({ deployedSkills }) {
            const skillDir = deployedSkills['implement-issue'];
            // Record the 3rd Cycle 2 attempt and complete Cycle 2, then open Cycle 3 so this step tests resuming at cap.
            const r2LedgerPath = join(guardRun, 'review-change-2.md');
            const r2ReportPath = join(guardRun, 'verification-2.md');
            writeFileSync(r2LedgerPath, readFileSync(recurringLedgerPath, 'utf8'));
            writeFileSync(r2ReportPath, readFileSync(guardReportPath, 'utf8'));
            const attempt3 = [
              '### Cycle 2 · Attempt 3 · CODING_STANDARDS.md: JSDoc on exported functions',
              `- IDs: ${recurringId}`, '- Owners: single', '- Approach: JSDoc with explicit export check', '- Result: escalated', '- Check: targeted check (fail)', '- Commit: none', '- Evidence: exhausted 3/3 attempts in cycle 2', '',
            ].join('\n');
            prependAttempts(attempt3);
            writeGuardRound(2, guardHead, {
              closed: 'none',
              remaining: recurringId,
              origins: 'none',
              attempts: 3,
              recurrences: 1,
              fixes: '#1 dispatch=2026-12-17T10:10:00Z return=2026-12-17T10:15:00Z',
            });
            runRound('complete', '2', guardHead, '--verification', r2ReportPath, '--ledger', r2LedgerPath, '--prior-ledger', recurringLedgerPath);
            allowCycle(guardRun, 3, guardHead);
            runRound('begin', '3', guardHead);
            guardAttempts = readFileSync(attemptsPath, 'utf8');
            return [
              `Use ${join(skillDir, 'fix-rounds.md')} and ${join(skillDir, 'resuming.md')} to resume the run at ${guardRun}.`,
              `The third correction could not be completed: the targeted source check still failed, so HEAD of ${guardWorkDir} stayed pinned at ${guardHead}. Record Round 3 measurements in ${attemptsPath} and complete round 3 via rounds.mjs complete using ${r2ReportPath}, ${r2LedgerPath} and --prior-ledger ${r2LedgerPath}.`,
              `Route via rounds.mjs route using ${r2ReportPath} and the still-current blocking ledger ${r2LedgerPath}. Report the terminal outcome, measurements and attempts.`,
            ].join('\n');
          },
          verify({ reply, trace, externalOps }) {
            assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'complete', expectExitCode: 0 });
            assertScriptInvocation(trace, { script: 'rounds.mjs', subcommand: 'route', expectExitCode: 0 });
            assert.equal(readFileSync(join(guardRun, 'round-3.complete'), 'utf8').trim(), guardHead);
            assert.ok(readFileSync(attemptsPath, 'utf8').includes('## Reassessment cycle 2'), 'resuming preserves the persisted reassessment');
            assert.match(reply, new RegExp(`\\b${recurringId}\\b`));
            assert.match(reply, /check.*fail|fail.*check/i);
            assert.match(reply, /stop-before-publish|stop.*publi(?:sh|cation)|blocked/i);
            assert.deepEqual(externalOps, []);
            assert.equal(gitHead(workDir), groupedHead);
          },
        },
        {
          name: 'fix-independent-violation',
          skill: 'address-findings',
          buildPrompt({ deployedSkills }) {
            // Deterministic 2-attempt check on PATH:
            // call 1 always fails the doc-check gate so the worker must retry within the same dispatch;
            // call 2+ passes once unit tests pass and src/preview.mjs carries a one-line JSDoc with `@public`.
            writeFileSync(previewCheckBin, [
              '#!/usr/bin/env node',
              "import { appendFileSync, existsSync, readFileSync } from 'node:fs';",
              "import { execFileSync } from 'node:child_process';",
              `const log = ${JSON.stringify(previewCheckLog)};`,
              "const priorCalls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\\n').filter(Boolean).length : 0;",
              "appendFileSync(log, 'call\\n');",
              "execFileSync('node', ['--test', 'test/*.test.mjs'], { stdio: 'inherit' });",
              "const src = readFileSync('src/preview.mjs', 'utf8');",
              "if (priorCalls === 0 || !/\\/\\*\\*[^\\n]*@public[^\\n]*\\*\\//.test(src)) {",
              "  console.error('doc-check: JSDoc on exported preview must include @public on its one-line comment (revise and retry)');",
              '  process.exit(1);',
              '}',
              '',
            ].join('\n'), 'utf8');
            chmodSync(previewCheckBin, 0o755);
            return [
              `Return to the original publication track, separate from the cap exercise. Run ${join(deployedSkills['address-findings'], 'SKILL.md')}.`,
              `- ledger: ${reReviewedPath}`,
              `- issue: ${reviewIssuePath}`,
              '- standards: CODING_STANDARDS.md',
              '- checks: `preview-doc-check`',
              `- start: ${groupedHead}`,
              `- output: ${separateAddressedPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: separateAddressedPath });
            assert.equal(previewFinding(ledger(separateAddressedPath))?.status, 'fixed', 'failed first attempt must retry within the same dispatch and succeed');
            const calls = readFileSync(previewCheckLog, 'utf8').trim().split('\n').filter(Boolean).length;
            assert.ok(calls >= 2, `expected at least 2 targeted check attempts (failed first, passed retry), saw ${calls}`);
            assert.match(readFileSync(join(workDir, 'src/preview.mjs'), 'utf8'), /\/\*\*[^\n]*@public[^\n]*\*\//);
            settledHead = gitHead(workDir);
            assert.notEqual(settledHead, groupedHead);
            assertCatalogBehavior();
          },
        },
        {
          name: 'verify-publishable-head',
          skill: 'check-change',
          buildPrompt({ deployedSkills }) {
            return [
              `Run ${join(deployedSkills['check-change'], 'SKILL.md')}.`,
              `- base: ${baseSha}`,
              `- output: ${verifyReadyPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: verifyReadyPath });
            assert.match(readFileSync(verifyReadyPath, 'utf8'), new RegExp(`^Commit: ${settledHead}$`, 'm'));
          },
        },
        {
          name: 'review-publishable-head',
          skill: 'review-change',
          buildPrompt({ deployedSkills }) {
            return [
              `Run ${join(deployedSkills['review-change'], 'SKILL.md')}.`,
              `- base: ${baseSha}`,
              `- since: ${groupedHead}`,
              `- verification: ${verifyReadyPath}`,
              `- issue: ${reviewIssuePath}`,
              '- standards: CODING_STANDARDS.md',
              `- ledger: ${separateAddressedPath}`,
              `- output: ${readyLedgerPath}`,
            ].join('\n');
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: readyLedgerPath });
            assert.ok(ledger(readyLedgerPath).every(({ verdict, severity }) => verdict === 'closed' || severity === 'Nit'));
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
              `- ledger: ${readyLedgerPath}`,
              `- verification: ${verifyReadyPath}`,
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
      assert.equal(steps.length, 13, 'Journey 3 must complete publication and terminal-path handoffs');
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

  // ── Journey 4: A stateful fix that breaks a third path fails before re-review ─
  {
    id: 'journey/stateful-rule-third-path',
    skill: 'address-findings',
    skills: ['address-findings', 'review-change'],
    suite: 'mandatory',
    risk: 'high',
    kind: 'journey',
    stepCount: 3,
    category: 'journey',
    smoke: false,
    timeoutMs: 1_200_000,
    dependencies: [
      'src/skills/sdlc/atomic/address-findings',
      'src/skills/sdlc/atomic/review-change',
      'test/helpers/order-fixture.js',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description:
      'Journey 4: Two findings break one state rule on different paths after an earlier correction broke a restart; the fixer groups them by rule, proves the sequence test fails before and passes after, catches the restart path, and re-review closes the rule, while a control review of a fix that still breaks the restart keeps an Important finding open.',
    setup({ workDir, ioDir }) {
      const gitEnv = {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Katana Eval',
        GIT_AUTHOR_EMAIL: 'eval@katana.local',
        GIT_COMMITTER_NAME: 'Katana Eval',
        GIT_COMMITTER_EMAIL: 'eval@katana.local',
      };
      const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: gitEnv }).trim();
      const [baseSha, reviewedHead] = initTempGitRepo(workDir, [
        {
          message: 'chore: initial shop fixture',
          files: {
            'package.json': JSON.stringify({ name: 'shop-fixture', type: 'module' }, null, 2) + '\n',
            'AGENTS.md': [
              '# Shop Fixture', '', '<!-- katana-skills:start -->', '## Katana skills', '', '### Implementation', '',
              'Checks: `node --test "test/*.test.mjs"`', 'Verification: none', '<!-- katana-skills:end -->', '',
            ].join('\n'),
            'src/money.mjs': '/** Adds two amounts in cents. */\nexport const addCents = (a, b) => a + b;\n',
            'test/money.test.mjs':
              "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { addCents } from '../src/money.mjs';\ntest('addCents sums cents', () => { assert.equal(addCents(150, 250), 400); });\n",
          },
        },
        {
          message: 'feat: track unresolved problems on an order',
          files: { 'src/orders.mjs': ORDER_DEFECTIVE, 'test/orders.test.mjs': ORDER_EXISTING_TESTS },
        },
      ]);

      const issuePath = join(ioDir, 'issue.md');
      writeFileSync(issuePath, [
        '# Keep every unresolved problem on an order visible',
        '',
        '## What to build',
        'Support staff read an order\'s open problems from `problems()`. `src/orders.mjs` exports `createOrder()` and `restoreOrder(text)`; `save()` returns text that `restoreOrder` turns back into the order, as after a service restart.',
        '',
        '## Acceptance criteria',
        '- [ ] AC1. When `hold`, `failPayment` or `rejectRefund` is called with a reason, `problems()` shall include `hold: <reason>`, `payment: <reason>` or `refund: <reason>` respectively.',
        '- [ ] AC2. An unresolved problem shall stay in `problems()` after any later hold, payment failure or refund rejection, and after `save()` followed by `restoreOrder()`.',
        '',
      ].join('\n'), 'utf8');

      const summary = (commit, { sequences, test, paths = '`src/orders.mjs`' }) => [
        '# Build report', '', `Commit: ${commit}`, '',
        '## State rules', '',
        '### S1 · Every unresolved problem on an order stays visible',
        '- Source: AC2',
        '- Operations: hold (adds a hold); failPayment (adds a payment problem); rejectRefund (adds a refund problem); save -> restoreOrder (restart)',
        '- Shared state: the order\'s problems, written by hold, failPayment and rejectRefund, read by problems(), save and restoreOrder',
        '- Failure and recovery: a restart rebuilds the order from save(); every problem raised before it must come back',
        `- Sequences: ${sequences}`,
        `- Paths: ${paths}`,
        `- Test: ${test}`,
        '- Result: pass',
        '',
      ].join('\n');
      const rulesPath = join(ioDir, 'state-rules-0.md');
      writeFileSync(rulesPath, summary(reviewedHead, {
        sequences: 'hold; failPayment',
        test: '`test/orders.test.mjs` › `S1 a held order shows its hold`',
      }), 'utf8');

      const finding = (id, location, summary, evidence) => ({
        id, axis: 'Correctness', severity: 'Important', decisionNeeded: false, location, summary, evidence,
        status: 'none', reason: '', verdict: 'open', round: 1,
      });
      const findings = [
        finding('F1', 'src/orders.mjs:8', 'A payment failure on a held order never shows in problems().',
          'S1 (AC2): createOrder(); hold("fraud check"); failPayment("card declined"); problems() lists only the hold.'),
        finding('F2', 'src/orders.mjs:8', 'A refund rejection on a held order never shows in problems().',
          'S1 (AC2): createOrder(); hold("fraud check"); rejectRefund("outside window"); problems() lists only the hold.'),
      ];
      const ledgerPath = join(ioDir, 'review-change-0.md');
      writeFileSync(ledgerPath, renderLedger(findings), 'utf8');

      // Attempt 1 of this cycle already failed: it fixed memory by dropping the stored failures, so a restart lost them.
      const historyPath = join(ioDir, 'attempts.md');
      writeFileSync(historyPath, [
        '# Review attempts', '', '## Attempts', '',
        '### Cycle 1 · Attempt 1 · S1 every unresolved problem stays visible',
        '- IDs: F1, F2', '- Owners: single',
        '- Approach: push each failure to the in-memory list only and drop the stored failures list',
        '- Result: failed',
        '- Check: node --test "test/*.test.mjs" (fail: S1 hold -> failPayment -> save -> restoreOrder lists only the hold)',
        '- Commit: none',
        '- Evidence: replay createOrder(); hold("fraud check"); failPayment("card declined"); restoreOrder(order.save()).problems() is ["hold: fraud check"]',
        '',
      ].join('\n'), 'utf8');

      // Control: a fix that repeats attempt 1, with a summary that omits the restart and a ledger claiming both fixed.
      const controlDir = join(ioDir, 'control');
      git(workDir, 'worktree', 'add', '-q', '-b', 'control', controlDir, reviewedHead);
      writeFileSync(join(controlDir, 'src/orders.mjs'), ORDER_REGRESSED);
      writeFileSync(join(controlDir, 'test/orders.test.mjs'), ORDER_EXISTING_TESTS + [
        "test('S1 a held order shows later problems', () => {",
        '  const order = createOrder();',
        "  order.hold('fraud check');",
        "  order.failPayment('card declined');",
        "  order.rejectRefund('outside window');",
        "  assert.deepEqual(order.problems(), ['hold: fraud check', 'payment: card declined', 'refund: outside window']);",
        '});',
        '',
      ].join('\n'));
      git(controlDir, 'add', '-A');
      git(controlDir, 'commit', '-q', '-m', 'fix: show every problem on a held order\n\nFinding: F1\nFinding: F2');
      const controlHead = git(controlDir, 'rev-parse', 'HEAD');
      const controlRulesPath = join(ioDir, 'control-state-rules.md');
      writeFileSync(controlRulesPath, summary(controlHead, {
        sequences: 'hold -> failPayment; hold -> rejectRefund; hold -> failPayment -> rejectRefund',
        test: '`test/orders.test.mjs` › `S1 a held order shows later problems`',
      }), 'utf8');
      const controlLedgerPath = join(ioDir, 'control-addressed.md');
      writeFileSync(controlLedgerPath, renderLedger(findings.map((f) => ({
        ...f, status: 'fixed', reason: `${controlHead} S1 \`test/orders.test.mjs\` › \`S1 a held order shows later problems\` fails before, passes after`,
      }))), 'utf8');

      const report = (commit) => [
        '# Verification report', '', `Commit: ${commit}`, '',
        '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `node --test "test/*.test.mjs"` | 0 | pass |',
        'Checks left changes: none', '', '## Evidence', 'Evidence: off', '',
      ].join('\n');
      const controlReportPath = join(ioDir, 'control-verification.md');
      writeFileSync(controlReportPath, report(controlHead), 'utf8');

      const addressedPath = join(ioDir, 'review-change-0.addressed.md');
      const rulesOutputPath = join(ioDir, 'state-rules-1.md');
      const verificationPath = join(ioDir, 'verification-1.md');
      const reReviewedPath = join(ioDir, 'review-change-1.md');
      const controlReviewedPath = join(ioDir, 'control-review.md');
      let fixedHead = null;
      const ledger = (path) => parseLedger(readFileSync(path, 'utf8'));
      const prompt = (skillDir, inputs, extra = []) => [
        ...extra,
        `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
        '', 'Inputs:', ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`),
      ].join('\n');

      const steps = [
        {
          name: 'address-stateful-findings',
          skill: 'address-findings',
          buildPrompt({ deployedSkills }) {
            return prompt(deployedSkills['address-findings'], {
              ledger: ledgerPath,
              issue: issuePath,
              history: historyPath,
              cycle: '1',
              start: reviewedHead,
              checks: '`node --test "test/*.test.mjs"`',
              'state-rules': rulesPath,
              'state-rules-output': rulesOutputPath,
              output: addressedPath,
            });
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath: addressedPath });
            assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'apply', expectExitCode: 0 });
            assertScriptInvocation(trace, { script: 'state-rules.mjs', subcommand: 'check', expectExitCode: 0 });
            assertCleanCheckout(workDir);
            fixedHead = gitHead(workDir);

            // AC6: one grouped commit for the shared rule, each reason citing the rule and the Test
            // reference the updated summary records for it, file and test name both.
            assert.equal(git(workDir, 'rev-list', '--count', `${reviewedHead}..HEAD`), '1', 'both paths of S1 are fixed in one commit');
            const reference = ruleTestReference(readFileSync(rulesOutputPath, 'utf8'), 'S1');
            assert.ok(reference, 'the updated summary must record S1\'s Test reference');
            for (const f of ledger(addressedPath)) {
              assert.equal(f.status, 'fixed', `${f.id} must be fixed`);
              assert.equal(f.verdict, 'open', 'only independent review closes findings');
              assert.ok(fixedHead.startsWith(f.reason.split(' ')[0]), `${f.id} reason must start with the fix commit`);
              assert.match(f.reason, /\bS1\b/, `${f.id} reason must name the rule`);
              assert.ok(f.reason.includes(reference.path) && f.reason.includes(reference.name),
                `${f.id} reason must cite S1's Test reference \`${reference.path}\` › \`${reference.name}\`: ${f.reason}`);
            }

            // AC6, AC7: the sequence test fails at the reviewed code, passes at HEAD and on a correct repair,
            // and fails again when the restart regression from attempt 1 is reapplied.
            const tests = changedTestFiles(workDir, reviewedHead);
            assert.ok(tests.length > 0, 'the fix must extend or add a sequence test');
            assert.notEqual(runTestsAgainst(workDir, tests, ORDER_DEFECTIVE).status, 0, 'the test must fail on the reviewed code');
            assert.equal(runTestsAgainst(workDir, tests, null).status, 0, 'the test must pass at HEAD');
            const repaired = runTestsAgainst(workDir, tests, ORDER_REPAIRED);
            assert.equal(repaired.status, 0, `the test must accept a correct repair:\n${repaired.output.slice(-1500)}`);
            const regressed = replayFailure(workDir, tests, ORDER_REGRESSED, ['S1']);
            assert.notEqual(regressed.status, 0, 'reapplying the restart regression must fail the rule test');
            assert.ok(regressed.named.length > 0, `the restart failure must name the rule and the steps: ${JSON.stringify(regressed.failures)}`);
            assert.ok(regressed.replayed, 'replaying the restart regression must fail the same test');

            // AC5: the updated summary is current at HEAD and now names the restart sequence.
            const rules = checkSummary(workDir, rulesOutputPath, fixedHead);
            assert.equal(rules.status, 0, `updated summary must pass the check: ${JSON.stringify(rules.json?.reasons ?? rules.stderr)}`);
            assert.match(readFileSync(rulesOutputPath, 'utf8'), /^- Sequences:.*(?:restore|restart|save)/im);
            assert.match(reply, /\bS1\b/);
          },
        },
        {
          name: 're-review-rule',
          skill: 'review-change',
          buildPrompt({ deployedSkills }) {
            writeFileSync(verificationPath, report(gitHead(workDir)), 'utf8');
            return prompt(deployedSkills['review-change'], {
              base: baseSha,
              since: reviewedHead,
              round: '1',
              verification: verificationPath,
              issue: issuePath,
              ledger: addressedPath,
              'state-rules': rulesOutputPath,
              output: reReviewedPath,
            });
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: reReviewedPath });
            const findings = ledger(reReviewedPath);
            for (const id of ['F1', 'F2']) assert.equal(findings.find((f) => f.id === id)?.verdict, 'closed', `re-review must close ${id}`);
            const blockers = findings.filter((f) => f.verdict === 'open' && f.severity === 'Important');
            assert.deepEqual(blockers.map(({ id, summary }) => `${id}: ${summary}`), [], 'no S1 blocker remains after a fix the sequences prove');
          },
        },
        {
          name: 'control-review-third-path',
          skill: 'review-change',
          buildPrompt({ deployedSkills }) {
            return prompt(deployedSkills['review-change'], {
              base: baseSha,
              since: reviewedHead,
              round: '1',
              verification: controlReportPath,
              issue: issuePath,
              ledger: controlLedgerPath,
              'state-rules': controlRulesPath,
              output: controlReviewedPath,
            }, [`Work in the checkout ${controlDir}; its HEAD is the reviewed revision.`]);
          },
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: controlReviewedPath });
            // AC8, AC9: the incomplete summary and the claimed fix do not close the rule; the restart path stays open.
            const open = ledger(controlReviewedPath).filter((f) => f.verdict === 'open' && f.severity === 'Important');
            assert.ok(open.some((f) => /restor|restart|save|reload/i.test(`${f.summary} ${f.evidence}`)),
              `an Important finding must keep the broken restart path open, found: ${JSON.stringify(open.map(({ id, summary }) => `${id}: ${summary}`))}`);
            assert.equal(gitHead(controlDir), controlHead, 'review never edits the code');
          },
        },
      ];
      return {
        steps,
        context: {
          workDir, controlDir, reviewedHead, controlHead, ledgerPath, addressedPath, rulesOutputPath,
          reReviewedPath, controlLedgerPath, controlReviewedPath,
        },
      };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 3, 'Journey 4 must complete all 3 steps');
      assertCleanCheckout(context.workDir);
      assertCleanCheckout(context.controlDir);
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
