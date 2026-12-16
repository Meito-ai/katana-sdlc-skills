import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-320: implement-issue runs the changed eval scenarios in the implementer's own verification,
// keeps fix cycles and eval diagnosis out of the orchestrating context, checks each fix with targeted
// specs, and check-ready sizes issues as well as epics. The skills are prose, so each requirement is
// pinned at the text that carries it.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');

const flow = read('sdlc/flows/implement-issue/SKILL.md');
const rounds = read('sdlc/flows/implement-issue/fix-rounds.md');
const publish = read('sdlc/flows/implement-issue/repos/publish.md');
const notReady = read('sdlc/flows/implement-issue/not-ready.md');
const address = read('sdlc/atomic/address-findings/SKILL.md');
const checkReady = read('sdlc/atomic/check-ready/SKILL.md');

describe('MEI-320: changed evals run before the first review', () => {
  const handOff = section(flow, '7. Hand off the commit');

  test('R1, R2, R5: with E2E configured, the implementer verification collects evidence for the criteria', () => {
    assert.match(handOff, /with `E2E:` configured/i);
    assert.match(handOff, /`criteria` and `evidence=<run>\/build-evidence-<n>\/`/);
    assert.match(handOff, /scenarios the change adds or edits and those of changed skills/);
  });

  test('R3: regression-only scenarios wait for an epic-end or requested run', () => {
    assert.match(handOff, /regression-only scenarios wait for the epic-end run or the user's request/);
  });

  test('R6: a fail row reruns the build before hand-off, diagnosed in a fresh subagent', () => {
    assert.match(handOff, /A `fail` row reruns step 6 with `verification` set to that report/);
    assert.match(handOff, /\[eval failures\]\(fix-rounds\.md#eval-failures\)/);
  });

  test('R7: a budget-blocked run is a gap naming the plan estimate', () => {
    assert.match(handOff, /budget block is a `gap` row naming the plan's estimate/);
  });

  test('R4, R24: the verifier receives the build evidence and the PR names the scenarios it ran', () => {
    const verify = section(flow, '8. Verify independently');
    assert.match(verify, /`previous-evidence=<run>\/checks-<n>\.md` when it holds evidence/);
    assert.match(section(flow, '9. Open PR'), /`## Evidence` names each eval scenario the build ran and its result/);
  });
});

describe('MEI-320: fix cycles and eval diagnosis run in fresh subagents', () => {
  const fix = section(rounds, 'Fix within a cycle');

  test('R12, R14: address-findings runs in a fresh-context subagent that returns only routing state', () => {
    assert.match(fix, /dispatch a fresh-context subagent to run `address-findings`/);
    assert.match(fix, /the ledger as a file/);
    assert.match(fix, /returns only its result line, the commit SHAs and the addressed ledger path/);
    assert.match(fix, /reads no diff/);
  });

  test('R13: eval-failure diagnosis returns one verdict line per failure', () => {
    const evals = section(rounds, 'Eval failures');
    assert.match(evals, /fresh-context subagent/);
    assert.match(evals, /`<scenario>: skill defect \| grader defect \| flake: <what changed>`/);
    assert.match(evals, /run directories and reply excerpts stay in the subagent/);
  });

  test('R12, R14, R15: across repos, each repo\'s fix cycle runs in a fresh-context subagent with its single-test command', () => {
    const findings = flat(publish);
    assert.match(findings, /dispatch a fresh-context subagent to run `address-findings` with that `repo`/);
    assert.match(findings, /`checks` set to the repo's single-test command/);
    assert.match(findings, /returns only its result line, the commit SHAs and the addressed ledger path/);
  });

  test('R15, R16: each fix gets the targeted single-test command; the full Checks run once per cycle', () => {
    assert.match(fix, /`checks` set to the single-test command from `Checks:`/);
    assert.match(fix, /The full Checks run once, on the cycle's final commit at hand-off/);
  });
});

describe('MEI-320: address-findings checks a fix with targeted specs', () => {
  test('R15: a fix runs the checks on the specs covering the touched files, not the full suite', () => {
    assert.match(flat(address), /run `checks` on the specs that cover the touched files/);
    assert.doesNotMatch(flat(address), /full checks run/, "the full Checks' schedule belongs to the caller");
  });
});

describe('MEI-320: check-ready sizes issues as well as epics', () => {
  const step = section(checkReady, '3. One session', 3);

  test('R20: the one-session test applies to issues as well as epics', () => {
    assert.match(step, /an epic with no children or an issue/);
    assert.match(step, /one demoable slice, decisions at one seam, and work one session can hold/);
  });

  test('R21: the verdict names what makes the item too big', () => {
    assert.match(section(checkReady, 'Results'), /`blocked: slice first \(<what makes it too big>\)`: an epic or an issue one fresh session cannot finish/);
    assert.match(step, /separate areas, seams or criteria groups/);
  });

  test('R22: an issue that fits one session stays ready: issue', () => {
    assert.match(step, /An issue that fits stays `ready: issue`/);
    assert.match(step, /several criteria at one seam are one slice/);
  });

  test('R23: implement-issue routes a slice-first issue as it routes an epic', () => {
    assert.match(flat(notReady), /`slice first \(<reason>\)`: report the reason, then `\/slice-spec <id>`, for an issue as for an epic/);
  });
});
