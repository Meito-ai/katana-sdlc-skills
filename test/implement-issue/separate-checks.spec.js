import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-327: the implementer's scripted checks (check-change) are separate from the independent
// verifier's runtime evidence (verify-behavior), review can overlap runtime verification, and
// verify-change keeps existing callers working. The skills are prose, so each requirement is pinned at
// the text that carries it; the scripts behind them have their own specs (ledger, rounds, check-plan).

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');

const flow = read('sdlc/flows/implement-issue/SKILL.md');
const rounds = read('sdlc/flows/implement-issue/fix-rounds.md');
const publish = flat(read('sdlc/flows/implement-issue/repos/publish.md'));
const check = read('sdlc/atomic/check-change/SKILL.md');
const behavior = read('sdlc/atomic/verify-behavior/SKILL.md');
const facade = read('sdlc/atomic/verify-change/SKILL.md');
const review = flat(read('sdlc/atomic/review-change/SKILL.md'));
const preliminary = read('sdlc/atomic/review-change/preliminary.md');
const openPr = flat(read('sdlc/atomic/open-pr/SKILL.md'));

describe('MEI-327: the implementer checks, the independent worker verifies behavior', () => {
  const handOff = section(flow, '7. Hand off the commit');
  const verify = section(flow, '8. Verify independently');

  test('AC1: the flow names each role’s step, and verify-change maps every old mode onto them', () => {
    assert.match(handOff, /The implementer's step is `check-change`; the fresh verifier's is `verify-behavior`/);
    const mapping = flat(sectionOf(facade, 'Caller mapping', 2) ?? '');
    for (const mode of ['`combined`, no `evidence`', '`combined` with `evidence`', '`e2e-only`', '`e2e-only` with `handoff`', '`features-only`']) {
      assert.ok(mapping.includes(`| ${mode} |`), `the mapping covers ${mode}`);
    }
  });

  test('AC2: check-change reuses current results, failures included, and runs only missing or stale work', () => {
    assert.match(flat(check), /failures included, and run only missing or stale work/);
    assert.match(flat(check), /Keep each row that has `exit`, including failures/);
  });

  test('AC3: the handoff waits for rounds.mjs ready, and a budget-blocked eval stays a gap', () => {
    assert.match(handOff, /Hand off only when `node <skill-dir>\/scripts\/rounds\.mjs ready <run>\/checks-<n>\.md --commit <sha>` exits 0/);
    assert.match(handOff, /budget block is a `gap` row naming the plan's estimate and never withholds it/);
  });

  test('AC4: the verifier works from pinned inputs only and never reruns the suite', () => {
    assert.match(flat(behavior), /Ignore commit-message claims and any implementer reasoning/);
    assert.match(flat(behavior), /Never run the checks or mutation testing/);
    assert.match(flat(behavior), /copy its `Checks` and `Mutation` sections verbatim/);
    assert.match(verify, /Give fresh-context workers only base and HEAD SHAs/);
    assert.match(verify, /`checks-report=<run>\/checks-<n>\.md`/);
  });

  test('AC5: build-time evals drive no map; the verifier drives criteria and map journeys', () => {
    assert.match(flat(check), /Leave map journeys, browser or computer-use driving and approvals to `verify-behavior`/);
    assert.match(flat(behavior), /a resolved pack drives user-visible criteria and affected existing journeys/);
  });

  test('AC6: a recheck retries every failure, gap and uncertain case and carries forward only confirmed passes', () => {
    assert.match(flat(behavior), /retries every prior `fail`, `gap` and uncertain case and carries forward only confirmed unaffected passes/);
  });
});

describe('MEI-327: review overlaps runtime verification without approving early', () => {
  const schedule = section(rounds, 'Schedule');

  test('AC7: with two fresh workers, review starts beside verify-behavior on the checks report', () => {
    assert.match(schedule, /With two fresh workers at once \(\*\*overlapped\*\*\), run `review-change` beside `verify-behavior` with `evidence-pending: yes`, `verification=<run>\/checks-<n>\.md`/);
    assert.match(review, /`evidence-pending`/);
    assert.match(review, /with `evidence-pending`, `check-change`'s, or across repos the `handoff` itself/);
  });

  test('AC8: without concurrency the schedule is serial, and without a fresh worker the flow stops', () => {
    assert.match(schedule, /Otherwise \(\*\*serial\*\*\) review after `verify-behavior`/);
    assert.match(section(flow, '8. Verify independently'), /Run `review-change` with `base`, `verification=<run>\/verification-<n>\.md`/);
    assert.match(section(flow, '8. Verify independently'), /Without an independent worker, stop until one resumes from the pinned reports/);
  });

  test('AC9: only a reconciled or serial ledger routes or publishes, and a moved pin discards it', () => {
    assert.match(schedule, /Only a reconciled or serial ledger routes/);
    assert.match(schedule, /A moved pin, stale report or missing evidence discards the preliminary ledger/);
    assert.match(flat(preliminary), /Render with `--preliminary <pin>`/);
    assert.match(flat(preliminary), /the ledger reviewed another commit, or the pin moved\) ends `blocked: malformed ledger`/);
    assert.match(openPr, /`blocked: preliminary ledger`/);
    assert.match(openPr, /ledger\.mjs parse --input <ledger>`, where `<review-change dir>` is where `review-change` is deployed; a refused preliminary ledger ends `blocked: preliminary ledger`/);
    assert.match(flat(preliminary), /self-check it with `ledger\.mjs parse --input <output> --preliminary <pin>` until it parses/);
    assert.match(publish, /On resume, reuse each checkout's valid outputs and commits before dispatching unfinished work/);
    assert.match(publish, /On the overlapped \[schedule\]\(\.\.\/fix-rounds\.md#schedule\), the preliminary review takes `verification=<run>\/handoff-<n>\.md`/);
  });

  test('AC7, AC9: the reconcile receives the preliminary coverage that holds the evidence-dependent items', () => {
    assert.match(review, /\*\*`preliminary-coverage`\*\* \(required when `ledger` is preliminary\)/);
    assert.match(section(preliminary, 'Reconcile'), /evidence-dependent items of `preliminary-coverage`/);
    assert.match(schedule, /`coverage=<run>\/coverage-<n>\.pre\.md`/);
    assert.match(schedule, /that `ledger` and coverage as `preliminary-coverage`/);
  });

  test('AC9: a reconcile reviews no diff, keeps preliminary entries and marks evidence findings', () => {
    const reconcile = section(preliminary, 'Reconcile');
    assert.match(reconcile, /Review no diff/);
    assert.match(reconcile, /dispatch no validator for it/);
    assert.match(reconcile, /origin `new-evidence`/);
    assert.match(reconcile, /`Validator dispatches: <count>` and `Preliminary validator dispatches: <count>` as `preliminary-coverage` reports it, each on its own \[coverage report\]\(contracts\.md#coverage-report\) line/);
  });

  test('AC11: the coverage report gives each pass’s validator count on a line of its own', () => {
    const coverage = section(read('sdlc/atomic/review-change/contracts.md'), 'Coverage report');
    assert.match(coverage, /Give each pass's validator count on a line of its own holding only the label and the number: `Validator dispatches: <n>` for this pass and, in a reconcile, `Preliminary validator dispatches: <n>`/);
    assert.match(coverage, /A count written only inside a sentence is not reported/);
    assert.match(review, /`Validator dispatches: <actual count>` on its own line/);
  });
});

describe('MEI-327: verify-change keeps existing callers working', () => {
  test('AC10: the facade requires both owners and keeps its modes', () => {
    assert.match(flat(facade), /\*\*`check-change`\*\* and \*\*`verify-behavior`\*\*, deployed beside this skill\. When either is missing, end `blocked: missing <skill>`/);
    assert.match(flat(facade), /`mode`\*\* \(optional\): `combined` \(default\)/);
  });

  test('AC10: verify-behavior gets every caller binding it declares, not only the row’s', () => {
    assert.match(section(facade, '2. Delegate', 3), /`verify-behavior` gets every caller binding it declares \(`output`, `evidence`, `criteria` and the rest\), plus the bindings its row sets/);
  });

  test('AC10: check-change gets only its row’s bindings, so the legacy call runs no build-time evals', () => {
    const delegate = section(facade, '2. Delegate', 3);
    assert.match(delegate, /`check-change` gets only the bindings its row lists, never the caller's `evidence` or `criteria`/);
    assert.doesNotMatch(delegate, /every caller binding that owner declares/);
  });

  test('AC10: when combined checks leave changes, the copied report keeps the caller’s evidence line', () => {
    assert.match(section(facade, '2. Delegate', 3), /copy it to `output` with `Evidence: <evidence>` and a `gap` row for each criterion/);
  });

  test('AC10: the docs row for combined with evidence gives check-change the bindings of the row above', () => {
    const docs = flat(readFileSync(join(REPO_ROOT, 'docs/atomic-skills.md'), 'utf8'));
    assert.match(
      docs,
      /\| `combined` with `evidence` and `criteria` \| `check-change` with the same `base`, `checks`, `mutation`, `checks-report`, `checkout` and `repo`, into a `\$TMPDIR` report outside every port, then `verify-behavior` with that report \|/,
    );
  });

  test('AC10: combined with evidence keeps the checks report out of the ports until done', () => {
    const mapping = flat(sectionOf(facade, 'Caller mapping', 2) ?? '');
    assert.match(mapping, /`output` a fresh file under `\$TMPDIR`, outside every port/);
    assert.doesNotMatch(facade, /<evidence>\/checks\.md/);
    assert.match(section(facade, '3. Return', 3), /Remove any `\$TMPDIR` checks report/);
  });

  test('AC10: the facade ends on its own output, never on an owner’s temporary report', () => {
    const ret = section(facade, '3. Return', 3);
    assert.match(ret, /End `done: <output>` once the report is at `output`, or with the owner's `blocked: <reason>` unchanged/);
    assert.doesNotMatch(ret, /owner's last line unchanged/);
  });

  test('AC10: features-only without evidence keeps its legacy invalid mode result', () => {
    assert.match(flat(facade), /`features-only` missing `evidence`, a readable valid pack or a nonempty `features`/);
    assert.match(flat(section(facade, '1. Check the call', 3)), /Check the mode rules above first, then required bindings/);
  });

  test('AC1: internal callers use the owners, not the facade', () => {
    for (const [name, text] of [
      ['implement-issue', flow],
      ['fix-rounds', rounds],
      ['repos/publish', publish],
      ['create-verification-map', read('sdlc/flows/create-verification-map/SKILL.md')],
      ['maintain-verification-map', read('sdlc/atomic/maintain-verification-map/SKILL.md')],
    ]) {
      assert.doesNotMatch(text, /`verify-change`/, `${name} calls the owning skill`);
    }
  });
});
