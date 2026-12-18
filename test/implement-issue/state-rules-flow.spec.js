import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-336: state rules travel from the build through the fix to independent review, and the flow
// checks their evidence at every handoff, retry and resume, on one repo or across repos.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');

const flow = read('sdlc/flows/implement-issue/SKILL.md');
const rounds = read('sdlc/flows/implement-issue/fix-rounds.md');
const resuming = read('sdlc/flows/implement-issue/resuming.md');
const repoBuild = read('sdlc/flows/implement-issue/repos/build.md');
const publish = read('sdlc/flows/implement-issue/repos/publish.md');
const build = read('sdlc/atomic/build-issue/SKILL.md');
const rulesDoc = read('sdlc/atomic/build-issue/state-rules.md');
const address = read('sdlc/atomic/address-findings/SKILL.md');
const review = read('sdlc/atomic/review-change/SKILL.md');
const reviewers = read('sdlc/atomic/review-change/reviewers.md');

describe('MEI-336: the build records state rules (AC1-AC4, AC10)', () => {
  test('AC1: a rule records its source, operations, shared state, failure and recovery, sequences and test', () => {
    const format = section(rulesDoc, 'Summary format');
    for (const field of ['Source:', 'Operations:', 'Shared state:', 'Failure and recovery:', 'Sequences:', 'Paths:', 'Test:', 'Result:']) {
      assert.ok(format.includes(field), `summary format lacks ${field}`);
    }
    assert.match(format, /any `fail` result \(naming its `Replay`, which a `fail` needs\)/, 'the format must say every fail result fails the check, as the script does');
    assert.match(format, /a malformed rule heading/);
    assert.match(format, /test or path absent at the commit/);
    assert.match(section(rulesDoc, 'When a rule is needed'), /reads state another operation writes, and correctness depends on their order, repetition, interruption or recovery/);
  });

  test('AC2: rules trace to an approved source and live in the normal suite before first review', () => {
    assert.match(section(rulesDoc, 'When a rule is needed'), /criterion \(`AC2`\), requirement \(`R4`\), confirmed finding \(`F3`\), `design:`, `adr:`, `domain:` or `contract:`/);
    assert.match(section(rulesDoc, 'Sequence tests'), /in the project's normal suite/);
    // Amendment r3: the test runs in the owning repo's normal suite; no end-to-end scenario substitutes.
    assert.match(section(rulesDoc, 'Sequence tests'), /the one the `checks` commands run, in the repo that owns the behaviour; it may drive the whole system when that suite runs it/);
    assert.match(section(rulesDoc, 'Sequence tests'), /An end-to-end verification scenario never stands in for it/);
    assert.match(section(rulesDoc, 'Sequence tests'), /When the suite cannot exercise a rule, write the rule without `Test` and say why in `Sequences`: the check fails it, so the run ends blocked and the handoff waits/);
    assert.doesNotMatch(rulesDoc, /`E2E:`|--checks|--repo|`gap` row/);
    assert.match(section(rulesDoc, 'Sequence tests'), /Test first/);
    assert.match(section(build, '3. Build', 3), /follow \[state-rules\.md\]\(state-rules\.md\) first/);
  });

  test('AC3, AC4: sequences check the rule after each step, prefer bounded properties, and replay', () => {
    const tests = section(rulesDoc, 'Sequence tests');
    assert.match(tests, /after every applicable step/);
    assert.match(tests, /invalid, repeated, interrupted and interacting operations and the recovery path/);
    assert.match(tests, /bounded property-based tests only where the project already has a library/);
    assert.match(tests, /names the rule ID, the starting state, the exact steps and any seed/);
    assert.match(tests, /replaying them on the same revision reproduces it/);
  });

  test('AC10: test-first building still runs typecheck and the single-test command as it goes', () => {
    // `checks` requires the single-test-file command for development; a budget trim must not drop its use.
    assert.match(flat(build), /single-test-file commands \(single-test is dev-only, never final; run only these\)/);
    assert.match(section(build, '3. Build', 3), /Run typecheck and single tests as you go/);
  });

  test('AC10: a change with no state keeps ordinary tests and says why', () => {
    assert.match(section(rulesDoc, 'When a rule is needed'), /`none: <why no operation depends on prior state>` and keep ordinary tests/);
    assert.match(section(build, '3. Build', 3), /otherwise the report says `none` and why/);
    assert.match(section(build, 'Build report'), /\*\*State rules\*\*/);
    assert.match(section(build, '5. Check the committed build and report', 3), /scripts\/state-rules\.mjs check - --commit <HEAD>/);
  });
});

describe('MEI-336: handoff, retry and resume check the evidence (AC5)', () => {
  test('the handoff waits for the state-rule check at the same commit, which reads no verification evidence', () => {
    const handOff = section(flow, '7. Hand off the commit');
    assert.match(handOff, /state-rules\.mjs check <state-rules> --commit <sha>`;/);
    assert.match(section(rulesDoc, 'Summary format'), /It runs no tests and reads no verification evidence/);
    assert.match(handOff, /their `reasons` return to step 6/);
    assert.match(flat(flow), /`state-rules` \(newest `<run>\/state-rules-<n>\.md` or `<run>\/build-<n>\.md`\)/);
    assert.match(section(flow, '6. Build'), /`state-rules` and `output=<run>\/build-0\.md`/);
  });

  test('no caller passes the check a checks report or a repo, and no step keeps state-rule gaps', () => {
    // Amendment r3 removes Run: e2e, so no state rule reads an evidence row or yields a gap.
    assert.match(section(rulesDoc, 'Summary format'), /a `Run` line: the obsolete `Run: e2e` marker fails with a request for a suite test, and dropping the line alone adds no coverage/);
    assert.match(section(repoBuild, '4. Check each target'), /state-rules\.mjs check <state-rules> --commit <head> --checkout <worktree>`/);
    assert.match(section(build, '5. Check the committed build and report', 3), /\(with `--checkout <checkout>` when passed\)/);
    for (const [name, text] of [['flow', flow], ['repos/build.md', repoBuild], ['repos/publish.md', publish], ['build-issue', build], ['address-findings', address]]) {
      assert.doesNotMatch(flat(text), /state-rules\.mjs check[^.;]*--(?:checks|repo)\b/, `${name} passes the state-rule check an option it no longer takes`);
      assert.doesNotMatch(flat(text), /the check's `gaps`|state-rule gaps?|Run: e2e/, `${name} still carries e2e state-rule handling`);
    }
  });

  test('a build rerun may refresh the summary it was given in place, so state-rules equal to output never blocks', () => {
    // Round 0 reruns pass state-rules=<run>/build-0.md with output=<run>/build-0.md; a second rerun in
    // cycle n passes the build-<n>.md it wrote with the same output. Neither may end `output overwrites`.
    assert.match(flat(build), /\*\*`state-rules`\*\* \(optional\): path of an earlier \[state-rule summary\]\(state-rules\.md\) to carry forward, possibly `output` itself/);
    assert.match(section(build, '1. Preconditions', 3), /`output` matching an input path but `state-rules`/);
    assert.match(section(build, 'Results'), /`output overwrites <input>`: `output` matches an input file path but `state-rules`/);
  });

  test('review gets the summary for the same commits; resume and the multi-repo path recheck it', () => {
    assert.match(section(flow, '8. Verify independently'), /`standards`, `state-rules`, `verification-map`/);
    assert.match(flat(resuming), /stale work \(`state-rules` included\)/);
    assert.match(flat(publish), /`state-rules` \(that repo's newest summary\)/);
    assert.match(flat(publish), /`state-rules` \(each repo's newest\)/);
    assert.match(flat(review), /\*\*`state-rules`\*\* \(optional\): paths of the state-rule summaries at the reviewed heads/);
  });
});

describe('MEI-336: the multi-repo path wires state rules as the single-repo path does (AC5)', () => {
  test("each repo's build reruns carry its newest summary, and its gate checks that summary, not round 0's", () => {
    // The flow binds `state-rules` to the newest `<run>/state-rules-<n>.md` or `<run>/build-<n>.md`;
    // across repos the same binding reads that repo's run paths.
    assert.match(flat(repoBuild), /\[SKILL\.md\]\(\.\.\/SKILL\.md\) bindings apply, with run paths under `<run>\/<repo>\/`/);
    assert.match(section(repoBuild, '3. Build each target'), /`decisions`, `state-rules`, `output=<run>\/<repo>\/build-0\.md`/);
    assert.match(section(repoBuild, '4. Check each target'), /state-rules\.mjs check <state-rules> --commit <head> --checkout <worktree>/);
    assert.doesNotMatch(flat(repoBuild), /state-rules\.mjs check <run>\/<repo>\/build-0\.md/);
  });

  test("across repos the fixer checks its summary in the repo's checkout", () => {
    assert.match(flat(address), /state-rules\.mjs check [^.]*--commit <HEAD>[^.]*\(adding `--checkout <checkout>` across repos\)/);
  });
});

describe('MEI-336: a stateful fix proves itself before re-review (AC6, AC7)', () => {
  const fix = flat(sectionOf(address, '3. Address', 3) ?? '');

  test('AC6: the fixer extends the rule test, shows it fail before and pass after, and cites it', () => {
    assert.match(fix, /extend or add its sequence test, show it failing at the reviewed revision and passing after the correction/);
    assert.match(fix, /update its summary entry and follow the SHA with the rule ID and that entry's `Test` reference as written \(`<path>` › `<test>`\)/);
    assert.match(fix, /Group unfinished IDs by shared violated rule \(even when technical causes differ/);
  });

  test('AC7: related sequences that passed before rerun, and a new failure spends an attempt in the same cycle', () => {
    assert.match(fix, /run the related sequences, ones that passed before included; a sequence that now fails fails the attempt/);
    assert.match(fix, /retry up to 3 attempts per class per outer cycle/);
    assert.match(flat(rounds), /`state-rules`, `state-rules-output=<run>\/state-rules-<n>\.md`/);
    assert.match(flat(publish), /`state-rules-output=<run>\/<repo>\/state-rules-<n>\.md`/);
    const record = section(address, '4. Record', 3);
    const checked = record.indexOf('state-rules.mjs check - --commit <HEAD>');
    assert.ok(checked >= 0, 'the fixer pipes its updated summary to the check on stdin');
    assert.ok(checked < record.indexOf('address.mjs apply'), 'the summary is checked before any port is written');
    assert.match(record, /ends `done` only with a ledger the script wrote, then writes the checked summary to `state-rules-output`/);
    assert.doesNotMatch(fix, /write the updated summary to `state-rules-output`/, 'step 3 must not write the port before the check');
    assert.match(section(address, '5. Report', 3), /each rule's test and its before\/after result/);
  });
});

describe('MEI-336: a state-rule check that cannot pass ends in a declared result', () => {
  test('build-issue and address-findings each declare `state rules fail: <rule>` and their steps end with it', () => {
    for (const [name, text, step] of [['build-issue', build, '5. Check the committed build and report'], ['address-findings', address, '4. Record']]) {
      assert.match(section(text, 'Results'), /`state rules fail: <rule>`: a rule still fails the state-rule check/, `${name} declares no result for a failing state-rule check`);
      assert.match(section(text, step, 3), /`blocked: state rules fail: <rule>`/, `${name}'s step does not end with the declared result`);
    }
  });
});

describe('MEI-336: independent review challenges the rules (AC8-AC10)', () => {
  test('AC8, AC9: reviewers derive rules from approved sources and report omissions and over-restrictive tests', () => {
    const brief = flat(reviewers);
    assert.match(brief, /derive each rule's expected behaviour from the approved sources/);
    assert.match(brief, /Report an omitted operation or sequence/);
    assert.match(brief, /a test that rejects behaviour the sources allow/);
    assert.match(brief, /Claim a missing test only by naming the required rule with its source and a sequence the code allows that no existing test exercises/);
    assert.match(section(review, '3. Review', 3), /\*\*Spec\*\*: spec \+ `verification` \+ `standards` \(for mutation rules\) \+ `state-rules`/);
    assert.match(section(review, '3. Review', 3), /\*\*Correctness\*\*: diff \+ `verification` \+ `state-rules`/);
    assert.match(section(review, '5. Triage', 3), /missing state-rule test is Important \(Standards\) only with its named rule and a shown coverage gap/);
  });

  test('AC10: only independent review closes findings', () => {
    assert.match(flat(address), /Only independent review changes verdicts/);
    assert.match(flat(address), /The reviewer owns \*\*Verdict\*\* and \*\*Round\*\*/);
  });
});
