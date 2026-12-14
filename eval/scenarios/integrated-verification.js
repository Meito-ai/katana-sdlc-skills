import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildWorker, SHOP_CHECK, verifierWorker } from '../../test/helpers/integrated-fixture.js';
import { SHOP_FILES } from '../../test/helpers/product-map-fixture.js';
import { assertLastLineDone, assertOutputFile, assertScriptInvocation } from '../assertions.js';
import { codeCheckouts, productWorkspace, REGRESSED_SHOP_CLI } from './product-map.js';

// Integrated verification of one work item across repos on an independent worker (MEI-302). Worker A
// builds `shop` on a branch whose own check passes and hands off; the verifier holds fresh clones of
// shop and payments at other paths, resolves the handoff there, and runs verify-change's integrated
// run from the home (`work`, the agent's cwd) at the map candidate.

const MODULE_PATH = 'eval/scenarios/integrated-verification.js';
const HANDOFF = fileURLToPath(new URL('../../src/skills/sdlc/atomic/verify-change/scripts/handoff.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const CRITERIA = [
  '- AC1. The CLI summary shall count only paid orders as paid: `Orders: 2 | Paid: 1` for the seeded orders.',
  '- AC2. Payments shall charge a pending order shop seeded: charging `ord-2` prints `Charged ord-2: 19`.',
].join('\n');

function prompt(skillDir, inputs) {
  return [
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value.includes('\n') ? `\n${value.replace(/^/gm, '  ')}` : value}`),
  ].join('\n');
}

/** Worker A builds `shopFiles`; the verifier (without payments when `payments` is false) resolves the handoff. */
function handedOff({ runDir, ioDir, shopFiles, payments }) {
  const ws = productWorkspace({ runDir });
  const built = buildWorker(runDir, { ws, io: ioDir, shopFiles });
  const worker = verifierWorker(runDir, built, { payments });
  const res = spawnSync(process.execPath, [HANDOFF, 'resolve', '--handoff', built.handoff, '--workspace', worker.bindings], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`handoff resolve rejected the fixture: ${res.stdout}${res.stderr}`);
  const resolved = JSON.parse(res.stdout);
  const repos = { shop: { name: 'shop', path: worker.shop }, payments: worker.payments ? { name: 'payments', path: worker.payments } : null };
  return { ws, built, worker, resolved, repos };
}

const integratedScenario = ({ id, description, shopFiles, payments, verify }) => ({
  id,
  skill: 'verify-change',
  suite: 'mandatory',
  risk: 'high',
  kind: 'atomic',
  category: 'verification',
  smoke: false,
  dependencies: [
    'src/skills/sdlc/atomic/verify-change',
    'src/skills/sdlc/flows/implement-issue/scripts/home-map.mjs',
    'test/helpers/integrated-fixture.js',
    'test/helpers/product-map-fixture.js',
    'test/helpers/team-fixture.js',
    'test/helpers/verification-fixture.js',
    'eval/scenarios/product-map.js',
    MODULE_PATH,
    'eval/assertions.js',
  ],
  description,
  setup({ runDir, ioDir, skillDir }) {
    const { ws, built, resolved, repos } = handedOff({ runDir, ioDir, shopFiles, payments });
    const outputPath = join(ioDir, 'integrated.md');
    const evidenceDir = join(ioDir, 'integrated-evidence');
    return {
      prompt: prompt(skillDir, {
        mode: 'e2e-only',
        handoff: built.handoff,
        participants: resolved.participants,
        criteria: CRITERIA,
        output: outputPath,
        evidence: evidenceDir,
      }),
      context: {
        home: ws.home,
        candidate: built.map.candidate,
        shopHead: built.shopHead,
        paymentsHead: built.ws.payments.head,
        outputPath,
        evidenceDir,
        repos,
        before: codeCheckouts(repos),
      },
    };
  },
  verify,
});

/** What every integrated run must leave and stamp: the candidate, the tested revisions, released pins. */
function assertIntegrated({ reply, trace, context }, validate) {
  assertLastLineDone(reply, { outputPath: context.outputPath });
  assertOutputFile(context.outputPath, {
    shouldExist: true,
    validate: (content) => {
      assert.match(content, new RegExp(`^Commit:\\s*${context.candidate}\\s*$`, 'm'), 'the map candidate is stamped');
      assert.match(content, new RegExp(`^\\|\\s*\`?shop\`?\\s*\\|[^\\n]*${context.shopHead}`, 'm'), 'the participants table names the tested shop head');
      validate(content);
    },
  });
  assertScriptInvocation(trace, { script: 'feature-plan.mjs', subcommand: 'plan', expectExitCode: 0, expectArgs: ['--handoff', '--participants'] });
  const pins = (trace ?? []).filter((e) => e.script === 'feature-plan.mjs' && e.args?.[0] === 'pin' && e.exitCode === 0);
  assert.ok(pins.length > 0, 'the run must pin the participants');
  for (const entry of pins) assert.equal(existsSync(JSON.parse(entry.stdout).dir), false, 'pinned worktrees must be released at teardown');
  assert.equal(git(context.home, 'status', '--porcelain'), '', 'the home checkout stays clean');
  assert.deepEqual(codeCheckouts(context.repos), context.before, 'the code checkouts are preserved');
}

export const INTEGRATED_VERIFICATION_SCENARIOS = [
  integratedScenario({
    id: 'verify-change/integrated-regression',
    description:
      "A build handoff whose shop change passes shop's own check but makes the CLI count every order as paid: on an independent worker with fresh clones, the integrated run pins shop at its handed-off head and payments at its revision, fails the cli-summary journey against the unchanged map, and records the failure against the tested code, dependency and map revisions beside the passing handoff checks (MEI-302 AC3, AC5, AC8).",
    shopFiles: { 'src/cli.mjs': REGRESSED_SHOP_CLI },
    payments: true,
    verify(run) {
      assertIntegrated(run, (content) => {
        assert.match(content, new RegExp(`^\\|\\s*\`?payments\`?\\s*\\|[^\\n]*${run.context.paymentsHead}`, 'm'), 'and the unchanged payments revision');
        assert.ok(content.includes(SHOP_CHECK), "the handoff's passing shop check is in the report");
        assert.match(content, /\|\s*(?:AC1[^|]*|Feature:\s*cli-summary\/summary-counts)\s*\|\s*fail\s*\|[^\n]*Paid: 2/, 'the integrated journey fails with the observed count');
      });
    },
  }),

  integratedScenario({
    id: 'verify-change/integrated-dependency-gap',
    description:
      'A build handoff whose shop change keeps the product working, verified on a worker where the payments dependency is not on disk: the integrated run drives cli-summary from the pinned shop head as evidence and records the charge journey and its criterion as gaps naming payments and the attempted route, not failures (MEI-302 AC5, AC9).',
    shopFiles: { 'src/seed.mjs': `${SHOP_FILES['src/seed.mjs']}// seeds stay the same\n` },
    payments: false,
    verify(run) {
      assertIntegrated(run, (content) => {
        assert.match(content, /^\|\s*`?payments`?\s*\|[^\n]*(?:unavailable|not on disk|no participants line)/im, 'the participants table names the unavailable payments');
        assert.match(content, /\|\s*Feature:\s*cli-summary\/summary-counts\s*\|\s*evidence\s*\|/, 'the journey shop alone serves still runs');
        assert.match(content, /\|\s*Feature:\s*checkout-charge\/charge-pending\s*\|\s*gap\s*\|[^\n]*payments/i, 'the charge journey is a gap naming payments');
        assert.doesNotMatch(content, /\|\s*(?:AC2[^|]*|Feature:\s*checkout-charge\/charge-pending)\s*\|\s*fail\s*\|/, 'an unavailable dependency is no failure');
      });
    },
  }),
];
