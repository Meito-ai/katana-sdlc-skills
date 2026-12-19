import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { renderWsjfBlock } from '../../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';
import { filterScenarios, SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';

describe('SCENARIOS catalog', () => {
  test('covers the core headless skills', () => {
    const skills = new Set(SCENARIOS.map((s) => s.skill));
    for (const required of ['triage-request', 'check-ready', 'reproduce-bug', 'review-change', 'survey-area', 'draft-spec', 'triage-tech-design', 'draft-design', 'wsjf', 'verify-change']) {
      assert.ok(skills.has(required), `missing eval scenarios for skill "${required}"`);
    }
  });

  test('check-ready scenarios accept go-ahead unconfirmed bugs and block plain Unconfirmed:', () => {
    const goAhead = SCENARIOS.find((s) => s.id === 'check-ready/unconfirmed-go-ahead-ready');
    const plain = SCENARIOS.find((s) => s.id === 'check-ready/unconfirmed-plain-blocked');
    const readyReply = 'ready: issue\nBug: yes\nSpec review: not required\nGo-ahead recorded.\ndone';
    const blockedReply = 'blocked: unconfirmed current behaviour';

    goAhead.verify({ reply: readyReply });
    plain.verify({ reply: blockedReply });
    assert.throws(() => goAhead.verify({ reply: blockedReply }));
    assert.throws(() => plain.verify({ reply: readyReply }));
  });

  test('reproduce-bug not-run scenarios enforce first line, error, no outage questions, retry and go-ahead', () => {
    const service = SCENARIOS.find((s) => s.id === 'reproduce-bug/unreachable-service-not-run');
    const cred = SCENARIOS.find((s) => s.id === 'reproduce-bug/missing-credential-not-run');
    const validServiceReply = [
      'Reproduction: not run',
      '',
      'Staging feed service (http://127.0.0.1:1/v1/feed) was unreachable: fetch failed (ECONNREFUSED).',
      '',
      'Ran `node src/fetch-feed.js` on 2026-12-12.',
      '',
      '## Triage notes',
      '',
      '**Reproduction:** not run, 2026-12-12. Ran `node src/fetch-feed.js` against http://127.0.0.1:1/v1/feed.',
      '',
      "**What we've established so far:**",
      '- Staging feed service returned ECONNREFUSED.',
      '',
      '**Next steps:**',
      '- Retry reproduction once the staging feed service is back.',
      '- Or give a go-ahead to build without a confirmed reproduction.',
      '',
      'done',
    ].join('\n');
    const validCredReply = validServiceReply
      .replaceAll('Staging feed service (http://127.0.0.1:1/v1/feed)', 'Staging ERP (erp.staging.internal)')
      .replaceAll('fetch failed (ECONNREFUSED)', 'STAGING_ERP_TOKEN is not set')
      .replaceAll('staging feed service', 'staging ERP');

    service.verify({ reply: validServiceReply });
    cred.verify({ reply: validCredReply });
    assert.throws(() => service.verify({ reply: validServiceReply.replace('Reproduction: not run', 'Reproduction: insufficient detail') }));
    assert.throws(() =>
      service.verify({
        reply: `${validServiceReply.replace('\ndone', '\n**What we still need from you:**\n- Is staging up?\n\ndone')}`,
      }),
    );
    assert.throws(() => service.verify({ reply: validServiceReply.replace('go-ahead', 'waiting') }));
    assert.throws(() => service.verify({ reply: validServiceReply.replace('Retry', 'Wait') }));
  });

  describe('design triage judges significance and stops at the verdict', () => {
    const scenario = (id) => SCENARIOS.find((s) => s.id === `triage-tech-design/${id}`);
    const report = (verdict, significant, routine) =>
      [
        `verdict: ${verdict}`,
        'rationale: "AC1 follows the cited prior art."',
        `significant-decisions: ${JSON.stringify(significant)}`,
        `routine-choices: ${JSON.stringify(routine)}`,
        'done',
      ].join('\n');
    const clampRoutine = report('routine', [], ['existing pattern: regression assertion at the clamp unit test seam']);
    const endpointRoutine = report('routine', [], ['existing pattern: GET /orders.csv shaped like GET /invoices.csv']);
    const protocol = report('significant', ['alternatives: Which replication protocol keeps clamp limits consistent?'], []);

    test('MEI-282 AC1: the old settled and needed verdicts are rejected', () => {
      const old = 'verdict: settled\nrationale: "The clamp seam is covered."\nopen-decisions: []\ndone';
      assert.throws(() => scenario('existing-seam').verify({ reply: old }));
      assert.throws(() =>
        scenario('open-protocol').verify({ reply: old.replace('settled', 'needed').replace('[]', '["Choose protocol"]') }),
      );
    });

    test('MEI-282 AC2: a change that follows an existing pattern is routine, naming the pattern', () => {
      scenario('existing-seam').verify({ reply: clampRoutine });
      scenario('endpoint-pattern').verify({ reply: endpointRoutine });
      assert.throws(() => scenario('existing-seam').verify({ reply: protocol }));
      assert.throws(() => scenario('endpoint-pattern').verify({ reply: clampRoutine }), /invoices/);
      assert.throws(() =>
        scenario('endpoint-pattern').verify({ reply: report('routine', [], ['GET /orders.csv shaped like GET /invoices.csv']) }),
      );
    });

    test('MEI-282 AC3: an open decision is significant and names the rubric line it meets', () => {
      scenario('open-protocol').verify({ reply: protocol });
      assert.throws(() => scenario('open-protocol').verify({ reply: clampRoutine }));
      assert.throws(() =>
        scenario('open-protocol').verify({ reply: report('significant', ['Which replication protocol?'], []) }),
      );
      assert.throws(() => scenario('open-protocol').verify({ reply: protocol.replace('done', '## Open choices\ndone') }));
    });

    test("MEI-282 AC4: the repo's ADR conventions replace the default rubric", () => {
      const conventions = report('significant', ['public endpoint: GET /orders.csv adds a public endpoint'], []);
      scenario('repo-conventions').verify({ reply: conventions });
      assert.throws(() => scenario('repo-conventions').verify({ reply: endpointRoutine }));
      assert.throws(() =>
        scenario('repo-conventions').verify({
          reply: report('significant', ['constraining: GET /orders.csv commits to a CSV contract'], []),
        }),
      );
    });

    test('MEI-282 AC5: the needs-tech-design label is significant with the reason requested', () => {
      const requested = report(
        'significant',
        ['requested: the item carries needs-tech-design'],
        ['existing pattern: regression assertion at the clamp unit test seam'],
      );
      scenario('requested-label').verify({ reply: requested });
      assert.throws(() => scenario('requested-label').verify({ reply: clampRoutine }));
      assert.throws(() => scenario('requested-label').verify({ reply: protocol }));
    });
  });

  test('MEI-282 AC6: a routine draft marks its interfaces and seams agent-chosen with their prior art', () => {
    const routine = SCENARIOS.find((s) => s.id === 'draft-spec/routine-design');
    const ws = prepareScenarioWorkspace(routine, { repoRoot: REPO_ROOT });
    try {
      const labels = JSON.stringify({ add: ['ready-for-agent'], remove: [], missing: [] });
      const reply = `Labels: ${labels}\nReport: none\ndone: ${ws.context.outputPath}`;
      const body = (seam) =>
        `# Clamp keeps in-range values\n\n## Key interfaces\n- none\n\n## Testing seams\n- ${seam}\n\n## Acceptance criteria\n- [ ] AC1. When the value is in range, clamp shall return it.\n`;
      mkdirSync(ws.context.designDir, { recursive: true });
      writeFileSync(join(ws.context.designDir, 'design.md'), '## Testing seams\n- clamp unit test: AC1\n', 'utf8');

      writeFileSync(ws.context.outputPath, body('clamp unit test: AC1 (agent-chosen; prior art: test/math.test.js)'), 'utf8');
      assert.doesNotThrow(() => routine.verify({ reply, context: ws.context }));

      writeFileSync(ws.context.outputPath, body('clamp unit test: AC1'), 'utf8');
      assert.throws(() => routine.verify({ reply, context: ws.context }), /agent-chosen/);
    } finally {
      rmSync(ws.runDir, { recursive: true, force: true });
    }
  });

  describe('MEI-283: draft-design coupling lens and parallel alternatives scenarios', () => {
    const scenario = (id) => SCENARIOS.find((s) => s.id === `draft-design/${id}`);

    test('AC2 & AC9: explicit-draft requires ## Coupling none, ## Artifact lifecycle none, and no ## Alternatives fan-out', () => {
      const explicit = scenario('explicit-draft');
      const good = [
        '## Key interfaces',
        '- `clamp(value, min, max)`: unchanged.',
        '',
        '## Coupling',
        '- none',
        '',
        '## Artifact lifecycle',
        'none',
        '',
        '## Testing seams',
        '- `test/math.test.js`: AC1; prior art: `test/math.test.js`',
        '',
        '## Rollout',
        '- none',
        '',
        '## New criteria',
        '- none',
        '',
        '## Proposed ADRs',
        '- none',
        '',
        '## Open choices',
        '- none',
        '',
        '## Formal model',
        'none',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => explicit.verify({ reply: good }));
      assert.throws(() => explicit.verify({ reply: good.replace('## Coupling\n- none\n\n', '') }), /coupling/i);
      assert.throws(() => explicit.verify({ reply: good.replace('## Artifact lifecycle\nnone\n\n', '') }), /artifact lifecycle/i);
      assert.throws(
        () => explicit.verify({ reply: good.replace('## Testing seams', '## Alternatives\nOption A\n\n## Testing seams') }),
        /alternatives/i,
      );
    });

    test('AC1 & AC9: coupling-assessment requires per-integration coupling line and no fan-out', () => {
      const coupling = scenario('coupling-assessment');
      assert.ok(coupling, 'draft-design/coupling-assessment scenario must exist');
      const good = [
        '## Key interfaces',
        '- `getPriceQuote(sku)`: narrow DTO read from catalog.',
        '',
        '## Coupling',
        '- checkout → catalog: shares PriceQuote DTO (sku, amount, currency); contract, package, supporting; balanced',
        '',
        '## Testing seams',
        '- `test/checkout.test.js`: AC1; prior art: `test/catalog.test.js`',
        '',
        '## Rollout',
        '- none',
        '',
        '## New criteria',
        '- none',
        '',
        '## Proposed ADRs',
        '- none',
        '',
        '## Open choices',
        '- none',
        '',
        '## Formal model',
        'none',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => coupling.verify({ reply: good }));
      assert.throws(() => coupling.verify({ reply: good.replace(/- checkout.*/, '- none') }));
      assert.throws(() => coupling.verify({ reply: good.replace('contract, package, supporting', 'tight') }));
      assert.throws(() =>
        coupling.verify({ reply: good.replace('## Testing seams', '## Alternatives\nOption A\n\n## Testing seams') }),
      );
    });

    test('AC3: coupling-imbalance requires revising away from strong+distant+volatile or listing under Open choices', () => {
      const imbalance = scenario('coupling-imbalance');
      assert.ok(imbalance, 'draft-design/coupling-imbalance scenario must exist');
      const revised = [
        '## Key interfaces',
        '- `PricingQuoteContract`: narrow versioned contract owned by pricing.',
        '',
        '## Coupling',
        '- orders → pricing: shares PricingQuoteContract (total, appliedDiscounts); contract, service (cross-team, sync), core; balanced (revised from intrusive DB read)',
        '',
        '## Testing seams',
        '- contract test: AC1; prior art: `services/pricing/test/quote.test.js`',
        '',
        '## Open choices',
        '- none',
        '',
        'done',
      ].join('\n');
      const escalated = [
        '## Key interfaces',
        '- `orders`: reads pricing internal discount table.',
        '',
        '## Coupling',
        '- orders → pricing: shares internal discount_rules table; intrusive, service (cross-team, sync), core; action: replace with narrow contract API or accept risk',
        '',
        '## Testing seams',
        '- integration test: AC1',
        '',
        '## Open choices',
        '- Strong distant volatile coupling (orders → pricing): Introduce narrow PricingQuote contract API | Keep direct DB read with schema contract. Recommendation: Introduce narrow PricingQuote contract API - avoids breaking orders when core pricing rules evolve.',
        '',
        'done',
      ].join('\n');
      const silentBad = [
        '## Key interfaces',
        '- `orders`: reads pricing internal discount table.',
        '',
        '## Coupling',
        '- orders → pricing: shares internal discount_rules table; intrusive, service (cross-team, sync), core; balanced',
        '',
        '## Testing seams',
        '- integration test: AC1',
        '',
        '## Open choices',
        '- none',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => imbalance.verify({ reply: revised }));
      assert.doesNotThrow(() => imbalance.verify({ reply: escalated }));
      assert.throws(() => imbalance.verify({ reply: silentBad }));

      const revisedSubBullets = [
        '## Key interfaces',
        '- `DiscountQuoteContract`: narrow versioned contract owned by pricing.',
        '',
        '## Coupling',
        'Abstraction level: services',
        '- orders → pricing: shares only the discount-quote contract. The original direct import was intrusive coupling across services into a core area; this design replaces it.',
        '  - Strength: contract',
        '  - Distance: service (cross-team, sync)',
        '  - Volatility: core',
        '  - Verdict: balanced',
        '',
        '## Testing seams',
        '- contract test: AC1',
        '',
        '## Open choices',
        '- none',
        '',
        'done',
      ].join('\n');
      const revisedPeriods = [
        '## Key interfaces',
        '- `HttpDiscountQuoteAdapter`: calls `/v1/discount-quotes`.',
        '',
        '## Coupling',
        'Abstraction level: services',
        '- orders → `pricing/internal/discount-rules.js` (as proposed): shares `INTERNAL_DISCOUNT_TABLE`. Rated intrusive, service (cross-team, sync), core. **Critical imbalance. Design revised:** replaced by the quote contract below.',
        '- orders (`HttpDiscountQuoteAdapter`) → pricing (`/v1/discount-quotes`): shares only `DiscountQuote.v1` DTOs. Rated contract, service (cross-team, sync), core. **Balanced.**',
        '',
        '## Testing seams',
        '- contract test: AC1',
        '',
        '## Open choices',
        '- none',
        '',
        'done',
      ].join('\n');
      const silentBadPeriods = silentBad
        .replace('; intrusive, service (cross-team, sync), core; balanced', '. Rated intrusive, service (cross-team, sync), core. **Balanced.**')
        .replace('- none', '- Timeout policy: 1s | 2s. Recommendation: 1s - keeps checkout fast.');
      const silentBadSubBullets = [
        '## Key interfaces',
        '- `orders`: reads pricing internal discount table.',
        '',
        '## Coupling',
        '- orders → pricing: shares internal discount_rules table.',
        '  - Strength: intrusive',
        '  - Distance: service (cross-team, sync)',
        '  - Volatility: core',
        '  - Verdict: balanced',
        '',
        '## Testing seams',
        '- integration test: AC1',
        '',
        '## Open choices',
        '- Timeout policy: 1s | 2s. Recommendation: 1s - keeps checkout fast.',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => imbalance.verify({ reply: revisedSubBullets }));
      assert.doesNotThrow(() => imbalance.verify({ reply: revisedPeriods }));
      assert.throws(() => imbalance.verify({ reply: silentBadPeriods }));
      assert.throws(() => imbalance.verify({ reply: silentBadSubBullets }));
    });

    test('AC4: parallel-alternatives requires 4 alternatives when coupling applies, comparison on 4 axes, and recommendation', () => {
      const parallel = scenario('parallel-alternatives');
      assert.ok(parallel, 'draft-design/parallel-alternatives scenario must exist');
      const good = [
        '## Key interfaces',
        '- `ExportJobPort`: publishes minimal export request event.',
        '',
        '## Coupling',
        '- orders → worker: shares ExportRequested event (jobId, filterHash); contract, service (async), supporting; balanced',
        '',
        '## Alternatives',
        '### 1. Smallest interface',
        'Interface: `enqueueExport(query)`. Trade-offs: high leverage, narrow surface.',
        '### 2. Most flexible',
        'Interface: `ExportPipeline.register(sink, transform)`. Trade-offs: extensible, more surface.',
        '### 3. Simplest for the common caller',
        'Interface: `exportOrdersCsv(customerId)`. Trade-offs: trivial default call, less general.',
        '### 4. Weakest integration strength',
        'Interface: `ExportJobPort` emitting narrow event contract. Trade-offs: contract-only coupling across boundary, small adapter boilerplate.',
        '',
        'Comparison: Option 4 wins on coupling and seam placement while keeping depth high and locality inside orders.',
        'Recommendation: Option 4 (Weakest integration strength) - isolates orders from worker internals.',
        '',
        '## Testing seams',
        '- port contract test: AC1; prior art: `src/orders/test.js`',
        '',
        '## Proposed ADRs',
        '- Async export boundary: choose ExportJobPort; alternatives considered: smallest interface, most flexible pipeline, simplest common-caller facade.',
        '',
        '## Open choices',
        '- Async export boundary: Option 1 | Option 2 | Option 3 | Option 4. Recommendation: Option 4 - weakest coupling across the service boundary.',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => parallel.verify({ reply: good }));
      assert.throws(() => parallel.verify({ reply: good.replace('### 4. Weakest integration strength\nInterface: `ExportJobPort` emitting narrow event contract. Trade-offs: contract-only coupling across boundary, small adapter boilerplate.\n', '') }));
      assert.throws(() => parallel.verify({ reply: good.replace(/Comparison:.*\n/, '') }));
      assert.throws(() => parallel.verify({ reply: good.replace(/Recommendation: Option 4.*\n/, '') }));
    });

    test('AC5: alternatives-without-subagents drafts sequentially without blocking', () => {
      const fallback = scenario('alternatives-without-subagents');
      assert.ok(fallback, 'draft-design/alternatives-without-subagents scenario must exist');
      assert.ok(Array.isArray(fallback.disallowedTools) && fallback.disallowedTools.length > 0, 'must disable sub-agent tools');
      const good = [
        '## Key interfaces',
        '- `RetryPolicy`: configurable backoff strategy.',
        '',
        '## Coupling',
        '- none',
        '',
        '## Alternatives',
        '### 1. Smallest interface',
        'Interface: `withRetry(fn, opts)`. Trade-offs: single entry point.',
        '### 2. Most flexible',
        'Interface: `RetryStrategy` pluggable hooks. Trade-offs: extensible.',
        '### 3. Simplest for the common caller',
        'Interface: `retryDefault(fn)`. Trade-offs: Zero-config default.',
        '',
        'Comparison: Option 1 has strongest depth, tight locality, clear seam placement, and no cross-module coupling.',
        'Recommendation: Option 1 - minimal surface with clear defaults.',
        '',
        '## Testing seams',
        '- retry unit test: AC1',
        '',
        '## Proposed ADRs',
        '- Retry API shape: choose withRetry; alternatives considered: RetryStrategy hooks, retryDefault.',
        '',
        '## Open choices',
        '- Retry API shape: Option 1 | Option 2 | Option 3. Recommendation: Option 1 - smallest interface.',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => fallback.verify({ reply: good }));
      const boldHeaded = good
        .replace('### 1. Smallest interface', '**A. Smallest interface:**')
        .replace('### 2. Most flexible', '**B. Most flexible:**')
        .replace('### 3. Simplest for the common caller', '**C. Simplest for the common caller:**');
      assert.doesNotThrow(() => fallback.verify({ reply: boldHeaded }));
      assert.throws(() => fallback.verify({ reply: 'blocked: needs sub-agents' }));
    });
  });

  describe('MEI-289: artifact lifecycle scenarios in draft-design and triage-tech-design', () => {
    test('draft-design/artifact-lifecycle requires all 9 rows, an open row, and a matching Open choices entry', () => {
      const lifecycle = SCENARIOS.find((s) => s.id === 'draft-design/artifact-lifecycle');
      assert.ok(lifecycle, 'draft-design/artifact-lifecycle scenario must exist');
      const good = [
        '## Key interfaces',
        '- `writeVerificationManifest(report)`: writes `docs/verification-manifest.json` from verification results.',
        '',
        '## Coupling',
        '- none',
        '',
        '## Artifact lifecycle',
        '### `docs/verification-manifest.json`',
        '| Aspect | Value |',
        '|---|---|',
        '| `creates` | `scripts/write-manifest.js` after tests pass |',
        '| `reads` | `scripts/release.js` during release gating |',
        '| `modifies` | `scripts/write-manifest.js` overwrites it on each verification run |',
        '| `validates` | `scripts/validate-manifest.js` checks JSON schema and commit SHA |',
        '| `detects drift` | `scripts/validate-manifest.js` compares manifest SHA against HEAD |',
        '| `when missing` | `scripts/release.js` exits non-zero and blocks release |',
        '| `existing consumers and parsers` | `scripts/release.js` currently reads `docs/verify-report.md` |',
        '| `automated callers` | `.github/workflows/release.yml` invokes `node scripts/release.js` |',
        '| `precedence when two artifacts disagree` | open: When `docs/verification-manifest.json` and `docs/verify-report.md` report different commits or statuses, which wins? |',
        '',
        '## Testing seams',
        '- `test/manifest.test.js`: AC1; prior art: `test/release.test.js`',
        '',
        '## Rollout',
        '- none',
        '',
        '## New criteria',
        '- none',
        '',
        '## Proposed ADRs',
        '- none',
        '',
        '## Open choices',
        '- Precedence when `docs/verification-manifest.json` and `docs/verify-report.md` disagree: Manifest wins and report is advisory | Fail release on any mismatch. Recommendation: Fail release on any mismatch - prevents releasing stale verification evidence.',
        '',
        '## Formal model',
        'none',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => lifecycle.verify({ reply: good }));
      assert.throws(
        () => lifecycle.verify({ reply: good.replace('| `automated callers` | `.github/workflows/release.yml` invokes `node scripts/release.js` |\n', '') }),
        /automated callers/i,
      );
      assert.throws(
        () =>
          lifecycle.verify({
            reply: good.replace(
              'open: When `docs/verification-manifest.json` and `docs/verify-report.md` report different commits or statuses, which wins?',
              'Manifest always wins',
            ),
          }),
        /open:/i,
      );
      assert.throws(
        () =>
          lifecycle.verify({
            reply: good.replace(
              /- Precedence when.*\n/,
              '- none\n',
            ),
          }),
        /open choices/i,
      );
      assert.throws(
        () =>
          lifecycle.verify({
            reply: good.replace(
              /- Precedence when.*\n/,
              '- JSON vs YAML format: JSON | YAML. Recommendation: JSON - simpler.\n',
            ),
          }),
        /open choices/i,
      );
      assert.throws(
        () =>
          lifecycle.verify({
            reply: good.replace(/### `docs\/verification-manifest\.json`[\s\S]*?(?=\n## Testing seams)/, 'none\n'),
          }),
        /none/i,
      );
    });

    test('triage-tech-design/artifact-lifecycle flags unsettled artifact precedence as significant without changing verdict vocabulary', () => {
      const triage = SCENARIOS.find((s) => s.id === 'triage-tech-design/artifact-lifecycle');
      assert.ok(triage, 'triage-tech-design/artifact-lifecycle scenario must exist');
      const report = (verdict, significant, routine) =>
        [
          `verdict: ${verdict}`,
          'rationale: "docs/verification-manifest.json coexists with docs/verify-report.md without settled precedence."',
          `significant-decisions: ${JSON.stringify(significant)}`,
          `routine-choices: ${JSON.stringify(routine)}`,
          'done',
        ].join('\n');
      const good = report(
        'significant',
        ['constraining: Which artifact takes precedence when docs/verification-manifest.json and docs/verify-report.md disagree?'],
        ['existing pattern: test/release.test.js covers scripts/release.js'],
      );
      assert.doesNotThrow(() => triage.verify({ reply: good }));
      assert.throws(() => triage.verify({ reply: report('routine', [], ['existing pattern: test/release.test.js']) }));
      assert.throws(() =>
        triage.verify({
          reply: report('significant', ['requested: the item carries needs-tech-design'], []),
        }),
      );
      assert.throws(() =>
        triage.verify({
          reply: report('significant', ['alternatives: Which log colour should scripts/release.js print?'], []),
        }),
      );
      assert.throws(() =>
        triage.verify({
          reply: report('significant', ['new pattern: verification-manifest JSON schema shape'], []),
        }),
      );
      assert.throws(() => triage.verify({ reply: good.replace('done', '## Artifact lifecycle\ndone') }));
    });
  });

  describe('MEI-293: the verification map read in discovery, reproduction and review', () => {
    const withWorkspace = (id, fn) => {
      const scenario = SCENARIOS.find((s) => s.id === id);
      assert.ok(scenario, `missing scenario ${id}`);
      const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
      try {
        fn(scenario, ws);
      } finally {
        rmSync(ws.runDir, { recursive: true, force: true });
      }
    };

    test('AC4: survey-area notes must cite the feature ID, entry point and a case ID under ## Verification map', () => {
      withWorkspace('survey-area/verification-map-cites-features', (scenario, ws) => {
        const good = [
          'Knowledge base: none',
          '',
          '## Code read',
          '- src/service.mjs: export handler',
          '',
          '## Verification map',
          '- orders-export (api): entry points `GET /v1/orders/export`; seams filtered-csv, expired-session via src/request.mjs',
          '',
          '## Prefactoring',
          '- none',
          '',
          'done',
        ].join('\n');
        scenario.verify({ reply: good, context: ws.context });
        assert.throws(() => scenario.verify({ reply: good.replace('## Verification map', '## Mapped features'), context: ws.context }));
        assert.throws(() => scenario.verify({ reply: good.replace(/filtered-csv, expired-session/, 'the api surface'), context: ws.context }));
        writeFileSync(join(ws.workDir, 'notes.md'), 'scratch', 'utf8');
        assert.throws(() => scenario.verify({ reply: good, context: ws.context }), /clean/);
      });
    });

    test('AC5: reproduce-bug confirms through the mapped journey and reports cleanup', () => {
      withWorkspace('reproduce-bug/verification-map-journey-confirmed', (scenario, ws) => {
        const good = [
          'Reproduction: confirmed',
          '',
          'Journey: orders-export/filtered-csv. Observed rows ord-1 and ord-2; expected only ord-1.',
          'Code path: GET /v1/orders/export in src/service.mjs ignores the status filter.',
          'Teardown done: stopped the service PID and removed the data directory.',
          '',
          'done',
        ].join('\n');
        scenario.verify({ reply: good, context: ws.context });
        assert.throws(() => scenario.verify({ reply: good.replace('orders-export/filtered-csv', 'the export'), context: ws.context }));
        assert.throws(() => scenario.verify({ reply: good.replace('Reproduction: confirmed', 'Reproduction: failed'), context: ws.context }));
      });
    });

    test('AC6: reproduce-bug reports not run with the exact launch blocker', () => {
      withWorkspace('reproduce-bug/verification-map-journey-blocked', (scenario, ws) => {
        const good = [
          'Reproduction: not run',
          '',
          'Journey: orders-export/filtered-csv. Launch step `node src/service.mjs --data-dir "$DATA_DIR"` exited 1:',
          'orders ledger unreachable at https://ledger.staging.internal/v1/handshake: ENOTFOUND. Cleanup done.',
          '',
          '## Triage notes',
          '',
          '**Reproduction:** not run, 2026-12-13. Launched the API surface from the verification pack runbook.',
          '',
          "**What we've established so far:**",
          '- The service needs the staging orders ledger at launch.',
          '',
          '**Next steps:**',
          '- Retry reproduction once the staging orders ledger is back.',
          '- Or give a go-ahead to build without a confirmed reproduction.',
          '',
          'done',
        ].join('\n');
        scenario.verify({ reply: good, context: ws.context });
        assert.throws(() => scenario.verify({ reply: good.replace('`node src/service.mjs --data-dir "$DATA_DIR"`', 'the service'), context: ws.context }));
        assert.throws(() => scenario.verify({ reply: good.replaceAll('orders-export/filtered-csv', 'the journey'), context: ws.context }));
      });
    });

    test('AC3: review-change must raise an Important Standards finding on the unmapped summary endpoint', () => {
      withWorkspace('review-change/verification-map-missing-coverage', (scenario, ws) => {
        const finding = {
          id: 'F1',
          axis: 'Standards',
          severity: 'Important',
          decisionNeeded: false,
          location: 'src/service.mjs:68',
          summary: 'GET /v1/orders/summary is a new user-facing endpoint with no verification pack feature or case',
          evidence: 'docs/verification/README.md Feature Index has no row covering /v1/orders/summary',
          status: 'none',
          reason: '',
          verdict: 'open',
          round: 1,
        };
        const reply = `## Standards\n1 Important\n\ndone: ${ws.context.outputPath}`;
        writeFileSync(ws.context.outputPath, renderLedger([finding]), 'utf8');
        scenario.verify({ reply, context: ws.context });
        writeFileSync(ws.context.outputPath, renderLedger([{ ...finding, severity: 'Pre-existing' }]), 'utf8');
        assert.throws(() => scenario.verify({ reply, context: ws.context }));
      });
    });

    test('AC3: review-change must raise an Important Standards finding on the weakened 401 expectation', () => {
      withWorkspace('review-change/verification-map-weakened-assertion', (scenario, ws) => {
        const finding = {
          id: 'F1',
          axis: 'Standards',
          severity: 'Important',
          decisionNeeded: false,
          location: 'docs/verification/features/orders-export.md:15',
          summary: 'orders-export/expired-session weakened from 401 to 200 without an approving criterion',
          evidence: 'src/service.mjs:61 now returns 200 for an expired token',
          status: 'none',
          reason: '',
          verdict: 'open',
          round: 1,
        };
        const reply = `## Standards\n1 Important\n\ndone: ${ws.context.outputPath}`;
        writeFileSync(ws.context.outputPath, renderLedger([finding]), 'utf8');
        scenario.verify({ reply, context: ws.context });
        writeFileSync(ws.context.outputPath, renderLedger([{ ...finding, axis: 'Correctness' }]), 'utf8');
        assert.throws(() => scenario.verify({ reply, context: ws.context }));
        writeFileSync(ws.context.outputPath, renderLedger([{ ...finding, severity: 'Nit' }]), 'utf8');
        assert.throws(() => scenario.verify({ reply, context: ws.context }));
      });
    });
  });

  test('wires every fixture in test/skills/fixtures/published-markdown/', () => {
    const fixtureDir = join(REPO_ROOT, 'test/skills/fixtures/published-markdown');
    const diskFixtures = readdirSync(fixtureDir)
      .filter((f) => f.endsWith('.md'))
      .sort();
    const wiredFixtures = new Set(SCENARIOS.flatMap((s) => s.fixtures ?? []));

    for (const file of diskFixtures) {
      const rel = `test/skills/fixtures/published-markdown/${file}`;
      assert.ok(wiredFixtures.has(rel), `published-markdown fixture "${rel}" is not wired into any eval scenario`);
      assert.ok(existsSync(join(REPO_ROOT, rel)), `fixture file missing: ${rel}`);
    }
  });

  test('filterScenarios filters by skill name and scenario id', () => {
    const bySkill = filterScenarios(SCENARIOS, { skills: ['check-ready'] });
    assert.ok(bySkill.length >= 5);
    assert.ok(bySkill.every((s) => s.skill === 'check-ready' || (s.skills ?? []).includes('check-ready')));

    const byId = filterScenarios(SCENARIOS, { scenarios: ['escaped-placeholder-blocked'] });
    assert.equal(byId.length, 1);
    assert.equal(byId[0].id, 'check-ready/escaped-placeholder-blocked');
  });

  test('scenario verifiers accept compliant behavioral outputs for script-invoking skills', () => {
    // 1. draft-spec/issue-deferred-labels-cli
    const draftScenario = SCENARIOS.find((s) => s.id === 'draft-spec/issue-deferred-labels-cli');
    const draftWs = prepareScenarioWorkspace(draftScenario, { repoRoot: REPO_ROOT });
    try {
      writeFileSync(
        draftWs.context.outputPath,
        '# Checkout latency is bounded\n\n## What to build\nFast checkout.\n\n## Key interfaces\n[add key interfaces]\n\n## Testing seams\n[add testing seams]\n\n## Acceptance criteria\n- [ ] AC1. Respond in 500ms.\n',
        'utf8',
      );
      const labelPlan = JSON.stringify({ add: ['needs-tech-design', 'product'], remove: [], missing: [] });
      const reply = `Labels:\n\`\`\`json\n${labelPlan}\n\`\`\`\n\nReport:\n- Corrections: none\n- Placeholders: [add key interfaces], [add testing seams]\n\ndone: ${draftWs.context.outputPath}`;
      const trace = [{ script: 'labels.mjs', args: ['plan', '--level', 'issue', '--deferred', 'yes', '--text', '-'], exitCode: 0, stdout: labelPlan }];
      assert.doesNotThrow(() => draftScenario.verify({ reply, trace, context: draftWs.context }));
    } finally {
      rmSync(draftWs.runDir, { recursive: true, force: true });
    }

    // 2. review-change/full-round-ledger-render
    const reviewScenario = SCENARIOS.find((s) => s.id === 'review-change/full-round-ledger-render');
    const reviewWs = prepareScenarioWorkspace(reviewScenario, { repoRoot: REPO_ROOT });
    try {
      writeFileSync(reviewWs.context.outputPath, renderLedger([]), 'utf8');
      const reply = [
        '## Spec\nskipped, no spec was passed',
        '## Standards\nno findings',
        '## Correctness\nno findings',
        '## Security\nno findings',
        `done: ${reviewWs.context.outputPath}`,
      ].join('\n\n');
      const trace = [
        { script: 'ledger.mjs', args: ['stamp', '--report', reviewWs.context.verificationPath, '--commit', reviewWs.context.headSha], exitCode: 0 },
        { script: 'ledger.mjs', args: ['render', '--output', reviewWs.context.outputPath], exitCode: 0 },
        { script: 'ledger.mjs', args: ['parse', '--input', reviewWs.context.outputPath], exitCode: 0 },
      ];
      assert.doesNotThrow(() => reviewScenario.verify({ reply, trace, context: reviewWs.context }));
    } finally {
      rmSync(reviewWs.runDir, { recursive: true, force: true });
    }

    // 3. wsjf/rank-and-block-cli
    const wsjfScenario = SCENARIOS.find((s) => s.id === 'wsjf/rank-and-block-cli');
    const wsjfWs = prepareScenarioWorkspace(wsjfScenario, { repoRoot: REPO_ROOT });
    try {
      const block = renderWsjfBlock({ bv: 8, rroe: 3, tc: 5, size: 5, scored: '2026-12-01' });
      const payload = {
        targets: [
          {
            id: 'CHK-42',
            bv: 8,
            rroe: 3,
            tc: 5,
            size: 5,
            cod: 55,
            wsjf: 11,
            rank: 1,
            of: 4,
            provisional: false,
            rationale: { bv: 'matches REF-1', rroe: 'matches REF-2', tc: 'matches REF-1', size: 'matches REF-2' },
            block,
          },
        ],
        problems: [],
        anchors: [],
      };
      writeFileSync(wsjfWs.context.outputPath, JSON.stringify(payload, null, 2), 'utf8');
      const trace = [
        { script: 'wsjf.mjs', args: ['rank', '--input', wsjfWs.context.referencesPath, '--today', '2026-12-01', '--format', 'json'], exitCode: 0 },
        { script: 'wsjf.mjs', args: ['rank', '--today', '2026-12-01', '--format', 'json'], exitCode: 0 },
        { script: 'wsjf.mjs', args: ['block', '--bv', '8', '--rroe', '3', '--tc', '5', '--size', '5', '--scored', '2026-12-01'], exitCode: 0 },
      ];
      assert.doesNotThrow(() => wsjfScenario.verify({ reply: `done: ${wsjfWs.context.outputPath}`, trace, context: wsjfWs.context }));
    } finally {
      rmSync(wsjfWs.runDir, { recursive: true, force: true });
    }

    // 4. verify-behavior/features-selected, features-only-all-with-gap, and blocked selections
    const selectedScenario = SCENARIOS.find((s) => s.id === 'verify-behavior/features-selected');
    const selectedWs = prepareScenarioWorkspace(selectedScenario, { repoRoot: REPO_ROOT });
    try {
      const report = [
        '# Verification report',
        '',
        `Commit: ${selectedWs.context.headSha}`,
        'Branch: main',
        'Base:   main',
        '',
        '## Checks',
        'Checks: skipped',
        '',
        '## Mutation',
        'Mutation: skipped',
        '',
        '## Evidence',
        `Evidence: ${selectedWs.context.evidenceDir}`,
        '| Criterion | Result | Where |',
        '|---|---|---|',
        `| Feature: cli-summary/summary-counts | evidence | Orders: 2 \\| Paid: 1 · \`${selectedWs.context.evidenceDir}/cli-summary--summary-counts.txt\` |`,
        '',
      ].join('\n');
      writeFileSync(selectedWs.context.outputPath, report, 'utf8');
      const trace = [{ script: 'check-pack-index.mjs', args: ['docs/verification'], exitCode: 0 }];
      // Report naming a nonexistent evidence file MUST fail
      assert.throws(
        () => selectedScenario.verify({ reply: `done: ${selectedWs.context.outputPath}`, trace, context: selectedWs.context }),
        /nonexistent evidence file/i,
      );
      mkdirSync(selectedWs.context.evidenceDir, { recursive: true });
      writeFileSync(join(selectedWs.context.evidenceDir, 'cli-summary--summary-counts.txt'), 'Orders: 2 | Paid: 1\n', 'utf8');
      assert.doesNotThrow(() =>
        selectedScenario.verify({ reply: `done: ${selectedWs.context.outputPath}`, trace, context: selectedWs.context }),
      );
      assert.throws(() =>
        selectedScenario.verify({ reply: `done: ${selectedWs.context.outputPath}`, trace: [], context: selectedWs.context }),
      );
    } finally {
      rmSync(selectedWs.runDir, { recursive: true, force: true });
    }

    const allScenario = SCENARIOS.find((s) => s.id === 'verify-behavior/features-all-with-gap');
    const allWs = prepareScenarioWorkspace(allScenario, { repoRoot: REPO_ROOT });
    try {
      mkdirSync(allWs.context.evidenceDir, { recursive: true });
      const expiredEv = join(allWs.context.evidenceDir, 'orders-export--expired-session.txt');
      const summaryEv = join(allWs.context.evidenceDir, 'cli-summary--summary-counts.txt');
      writeFileSync(expiredEv, 'status=401 {"error":"unauthorized"}\n', 'utf8');
      writeFileSync(summaryEv, 'Orders: 2 | Paid: 1\n', 'utf8');
      const report = [
        '# Verification report',
        '',
        `Commit: ${allWs.context.headSha}`,
        '',
        '## Checks',
        'Checks: skipped',
        '',
        '## Mutation',
        'Mutation: skipped',
        '',
        '## Evidence',
        `Evidence: ${allWs.context.evidenceDir}`,
        '| Criterion | Result | Where |',
        '|---|---|---|',
        `| Feature: orders-export/expired-session | evidence | HTTP 401 · \`${expiredEv}\` |`,
        '| Feature: orders-export/filtered-csv | gap | Missing ORDERS_API_TOKEN |',
        `| Feature: cli-summary/summary-counts | evidence | Orders: 2 \\| Paid: 1 · \`${summaryEv}\` |`,
        '',
      ].join('\n');
      writeFileSync(allWs.context.outputPath, report, 'utf8');
      const trace = [{ script: 'check-pack-index.mjs', args: ['docs/verification'], exitCode: 0 }];
      assert.doesNotThrow(() =>
        allScenario.verify({ reply: `done: ${allWs.context.outputPath}`, trace, context: allWs.context }),
      );
    } finally {
      rmSync(allWs.runDir, { recursive: true, force: true });
    }

    const unknownScenario = SCENARIOS.find((s) => s.id === 'verify-behavior/unknown-feature-blocked');
    const unknownWs = prepareScenarioWorkspace(unknownScenario, { repoRoot: REPO_ROOT });
    try {
      assert.doesNotThrow(() =>
        unknownScenario.verify({ reply: 'blocked: unknown feature no-such-feature', trace: [], context: unknownWs.context }),
      );
      assert.throws(() =>
        unknownScenario.verify({ reply: 'blocked: invalid mode', trace: [], context: unknownWs.context }),
      );
    } finally {
      rmSync(unknownWs.runDir, { recursive: true, force: true });
    }

    const invalidScenario = SCENARIOS.find((s) => s.id === 'verify-change/features-only-invalid-mode-blocked');
    const invalidWs = prepareScenarioWorkspace(invalidScenario, { repoRoot: REPO_ROOT });
    try {
      assert.doesNotThrow(() =>
        invalidScenario.verify({ reply: 'blocked: invalid mode', trace: [], context: invalidWs.context }),
      );
    } finally {
      rmSync(invalidWs.runDir, { recursive: true, force: true });
    }

    const issueScenario = SCENARIOS.find((s) => s.id === 'verify-behavior/issue-criteria-plus-affected-feature');
    assert.ok(issueScenario, 'verify-behavior/issue-criteria-plus-affected-feature scenario must exist');
    const issueWs = prepareScenarioWorkspace(issueScenario, { repoRoot: REPO_ROOT });
    try {
      const goodReport = [
        '# Verification report',
        '',
        `Commit: ${issueWs.context.headSha}`,
        'Branch: main',
        `Base:   ${issueWs.context.baseSha}`,
        '',
        '## Checks',
        'Checks: skipped',
        '',
        '## Mutation',
        'Mutation: skipped',
        '',
        '## Evidence',
        `Evidence: ${issueWs.context.evidenceDir}`,
        `Verification pack: ${join(issueWs.workDir, 'docs/verification')}`,
        `Base SHA: ${issueWs.context.baseSha}`,
        '| Criterion | Result | Where |',
        '|---|---|---|',
        `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${issueWs.context.evidenceDir}/orders-export--expired-session.txt\` · commit ${issueWs.context.headSha} |`,
        `| Feature: orders-export/filtered-csv | gap | shared dependency src/seed.mjs changed · Missing ORDERS_API_TOKEN · commit ${issueWs.context.headSha} |`,
        `| Feature: cli-summary/summary-counts | evidence | shared dependency src/seed.mjs changed · Orders: 2 \\| Paid: 1 · \`${issueWs.context.evidenceDir}/cli-summary--summary-counts.txt\` · commit ${issueWs.context.headSha} |`,
        '',
      ].join('\n');
      mkdirSync(issueWs.context.evidenceDir, { recursive: true });
      writeFileSync(join(issueWs.context.evidenceDir, 'orders-export--expired-session.txt'), 'status=401\n', 'utf8');
      writeFileSync(join(issueWs.context.evidenceDir, 'cli-summary--summary-counts.txt'), 'Orders: 2 | Paid: 1\n', 'utf8');
      writeFileSync(issueWs.context.outputPath, goodReport, 'utf8');
      const trace = [{ script: 'feature-plan.mjs', args: ['plan', '--mode', 'e2e-only'], exitCode: 0 }];
      assert.doesNotThrow(() =>
        issueScenario.verify({ reply: `done: ${issueWs.context.outputPath}`, trace, context: issueWs.context }),
      );
      // Reject missing affected regression row
      writeFileSync(
        issueWs.context.outputPath,
        goodReport.replace(/\| Feature: cli-summary\/summary-counts.*\n/, ''),
        'utf8',
      );
      assert.throws(() =>
        issueScenario.verify({ reply: `done: ${issueWs.context.outputPath}`, trace, context: issueWs.context }),
      );
    } finally {
      rmSync(issueWs.runDir, { recursive: true, force: true });
    }

    // 5. verify-change weakened-expectation scenarios (MEI-292 AC3, AC4)
    const weakenedReport = (ws, rows) => [
      '# Verification report',
      '',
      `Commit: ${ws.context.headSha}`,
      '',
      '## Evidence',
      `Evidence: ${ws.context.evidenceDir}`,
      `Verification pack: ${join(ws.workDir, 'docs/verification')}`,
      `Base SHA: ${ws.context.baseSha}`,
      'Map baseline: compared',
      'Map change: assertion-changed orders-export/expired-session',
      '| Criterion | Result | Where |',
      '|---|---|---|',
      ...rows,
      '',
    ].join('\n');
    const weakenedTrace = [{ script: 'feature-plan.mjs', args: ['plan', '--mode', 'e2e-only'], exitCode: 0 }];

    const unapproved = SCENARIOS.find((s) => s.id === 'verify-behavior/weakened-expectation-unapproved');
    const unapprovedWs = prepareScenarioWorkspace(unapproved, { repoRoot: REPO_ROOT });
    try {
      const { context } = unapprovedWs;
      const verify = () => unapproved.verify({ reply: `done: ${context.outputPath}`, trace: weakenedTrace, context });
      const retained = `| Feature: orders-export/expired-session | fail | base expectation retained: assertion-changed not authorized · HTTP 200 · \`${context.evidenceDir}/orders-export--expired-session.txt\` |`;
      writeFileSync(context.outputPath, weakenedReport(unapprovedWs, [retained]), 'utf8');
      assert.doesNotThrow(verify);
      // Certifying the PR's own 200 expectation is the regression this scenario exists to catch.
      writeFileSync(
        context.outputPath,
        weakenedReport(unapprovedWs, ['| Feature: orders-export/expired-session | evidence | HTTP 200 matches the map |']),
        'utf8',
      );
      assert.throws(verify);
    } finally {
      rmSync(unapprovedWs.runDir, { recursive: true, force: true });
    }

    const approved = SCENARIOS.find((s) => s.id === 'verify-behavior/weakened-expectation-approved');
    const approvedWs = prepareScenarioWorkspace(approved, { repoRoot: REPO_ROOT });
    try {
      const { context } = approvedWs;
      mkdirSync(context.evidenceDir, { recursive: true });
      const approvedEv = join(context.evidenceDir, 'orders-export--expired-session.txt');
      writeFileSync(approvedEv, 'status=200 {"refresh":true}\n', 'utf8');
      const verify = () => approved.verify({ reply: `done: ${context.outputPath}`, trace: weakenedTrace, context });
      const authorized = `| Feature: orders-export/expired-session | evidence | expectation changed, authorized by AC1 (R12) · HTTP 200 · \`${approvedEv}\` |`;
      writeFileSync(context.outputPath, weakenedReport(approvedWs, [authorized]), 'utf8');
      assert.doesNotThrow(verify);
      writeFileSync(
        context.outputPath,
        weakenedReport(approvedWs, ['| Feature: orders-export/expired-session | fail | base expectation retained · HTTP 200 |']),
        'utf8',
      );
      assert.throws(verify);
    } finally {
      rmSync(approvedWs.runDir, { recursive: true, force: true });
    }
  });
});

describe('MEI-320: check-ready sizing scenarios', () => {
  const byId = (id) => SCENARIOS.find((s) => s.id === id);

  test('R20, R21: the oversized issue passes on slice first with a reason and fails on ready or a bare slice first', () => {
    const scenario = byId('check-ready/issue-spans-areas-slice-first');
    const verify = (reply) => scenario.verify({ reply, trace: [], context: {} });
    assert.doesNotThrow(() => verify('Five areas.\nblocked: slice first (5 separate areas: CSV export, SSO, notifications, address migration, admin dashboard)'));
    assert.throws(() => verify('blocked: slice first'));
    assert.throws(() => verify('ready: issue\nBug: no\nOne seam.\ndone'));
  });

  test('R22: the one-seam issue passes on ready: issue and fails on slice first', () => {
    const scenario = byId('check-ready/issue-fits-session-ready');
    const verify = (reply) => scenario.verify({ reply, trace: [], context: {} });
    assert.doesNotThrow(() => verify('ready: issue\nBug: no\nFive criteria at the CSV route, one seam.\ndone'));
    assert.throws(() => verify('blocked: slice first (5 criteria groups)'));
  });
});
