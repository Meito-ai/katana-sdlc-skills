import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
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
    for (const required of ['triage-request', 'check-ready', 'reproduce-bug', 'review-change', 'draft-spec', 'triage-tech-design', 'draft-design', 'wsjf']) {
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

  test('design triage distinguishes a covered change from an open choice and stops at the verdict', () => {
    const covered = SCENARIOS.find((s) => s.id === 'triage-tech-design/existing-seam');
    const open = SCENARIOS.find((s) => s.id === 'triage-tech-design/open-protocol');
    const settled = 'verdict: settled\nrationale: "The clamp seam is covered."\nopen-decisions: []\ndone';
    const needed = 'verdict: needed\nrationale: "No replication protocol."\nopen-decisions: ["Choose protocol"]\ndone';
    covered.verify({ reply: settled });
    open.verify({ reply: needed });
    assert.throws(() => covered.verify({ reply: needed }));
    assert.throws(() => open.verify({ reply: settled }));
    assert.throws(() => open.verify({ reply: needed.replace('done', '## Open choices\ndone') }));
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

  test('every scenario prepares its workspace cleanly and rejects malformed outputs in verify()', () => {
    for (const scenario of SCENARIOS) {
      const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
      try {
        assert.ok(ws.prompt.includes(join(ws.skillDir, 'SKILL.md')), `${scenario.id}: prompt must point to isolated SKILL.md`);
        assert.throws(
          () => scenario.verify({ reply: 'Not a valid headless result', trace: [], context: ws.context }),
          `${scenario.id}: verify() must reject malformed replies`,
        );
      } finally {
        ws.cleanup();
      }
    }
  });

  test('filterScenarios filters by skill name and scenario id', () => {
    const bySkill = filterScenarios(SCENARIOS, { skills: ['check-ready'] });
    assert.ok(bySkill.length >= 5);
    assert.ok(bySkill.every((s) => s.skill === 'check-ready'));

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
      draftWs.cleanup();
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
      reviewWs.cleanup();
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
      wsjfWs.cleanup();
    }
  });
});
