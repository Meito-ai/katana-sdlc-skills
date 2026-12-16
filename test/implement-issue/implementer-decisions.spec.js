import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-308: choices settle at the spec and design gates. After design approval implement-issue never
// asks a person: the implementer decides an unsettled choice by the nearest settled rule, records it as
// `(implementer)`, and the PR lists it as a fact of the change. The skills are prose, so each criterion
// is pinned at the text that carries it.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');
/** The list item of `markdown` that opens with `**<label>**`, flattened. */
const item = (markdown, label) =>
  flat(new RegExp(`^ *(?:-|\\d+\\.) \\*\\*${label}[^]*?(?=\\n *(?:-|\\d+\\.) \\*\\*|\\n\\n|(?![^]))`, 'm').exec(markdown)?.[0] ?? '');

const ears = read('sdlc/atomic/draft-spec/ears.md');
const review = read('sdlc/atomic/review-change/SKILL.md');
const address = read('sdlc/atomic/address-findings/SKILL.md');
const openPr = read('sdlc/atomic/open-pr/SKILL.md');
const build = read('sdlc/atomic/build-issue/SKILL.md');
const checkReady = read('sdlc/atomic/check-ready/SKILL.md');
const bug = read('sdlc/atomic/draft-spec/bug.md');
const flow = read('sdlc/flows/implement-issue/SKILL.md');
const gate = read('sdlc/flows/implement-issue/design-gate.md');
const rounds = read('sdlc/flows/implement-issue/fix-rounds.md');
const publish = read('sdlc/flows/implement-issue/repos/publish.md');
const resuming = read('sdlc/flows/implement-issue/resuming.md');
const bugIntake = read('sdlc/flows/bug-intake/SKILL.md');

const IMPLEMENTER_LINE = /F<n>: <question> -> <choice>, per <rule> \(implementer\)/;

describe('MEI-308: implementation decides without asking', () => {
  test('AC1: draft-spec lists every entry path of a failure-case criterion and covers it or scopes it out', () => {
    const rule = item(ears, 'Every `If` names its paths');
    assert.match(rule, /Unwanted criterion/);
    assert.match(rule, /every entry path that reaches the same situation/);
    for (const path of ['setup', 'reconfigure', 'refresh', 'retry', 'resume']) assert.match(rule, new RegExp(path));
    assert.match(rule, /cover each in the criteria or name it under `## Out of scope`/);
    assert.match(rule, /\[add <path> behaviour\]/, 'an unsettled path is a placeholder the spec gate asks');
    assert.match(rule, /recommendation/);
  });

  test('AC1: a situation no input raises gets no placeholder criterion, only a recommendation', () => {
    const rule = item(ears, 'Every `If` names its paths');
    assert.match(rule, /Only an entry path into a situation a criterion already covers gets one/);
    assert.match(rule, /a situation no input raises[^.]*adds no criterion and no placeholder, only a recommendation in `Report:`/);
    assert.match(item(ears, 'Every `When` gets an `If`'), /handling an input settles/);
  });

  test('AC1: a fully decided issue drafts with no placeholder, so check-ready reports it ready', () => {
    const template = read('sdlc/atomic/draft-spec/issue-template.md');
    assert.match(item(template, 'WSJF'), /the heading alone for the caller to score, never a placeholder/);
    const emit = section(checkReady, '7. Emit', 3);
    assert.match(emit, /reasons stay inside the `Spec review:` parentheses: nothing follows the report but the result line/);
  });

  test('AC2: review-change does not flag a fix that follows by direct analogy as decision-needed', () => {
    const rule = item(review, 'Decision-needed');
    assert.match(rule, /mark `true` when fixing requires an unsettled choice/);
    assert.match(rule, /Mark `false` when the fix follows by direct analogy from a criterion, accepted ADR or standard/);
    assert.match(rule, /same situation on another path/);
    assert.match(rule, /name that rule in the evidence/);
  });

  test('AC3: address-findings decides an unsettled choice by the nearest settled rule instead of escalating', () => {
    const steps = section(address, '3. Address', 3);
    const decide = item(address, 'Unsettled choice');
    assert.match(decide, /decide it yourself by the nearest settled rule/);
    assert.match(decide, IMPLEMENTER_LINE);
    assert.doesNotMatch(decide, /Unsettled choice: `escalated`/);
    assert.match(steps, /A failed or incomplete fix is `escalated`/);
    assert.match(section(address, 'Results'), /decided by the nearest settled rule and recorded `\(implementer\)`/);
    assert.match(section(address, '4. Record', 3), /records its own `\(implementer\)` decision/);
  });

  test('AC5: after design approval implement-issue takes no choice back to a person', () => {
    const step6 = section(flow, '6. Build');
    assert.doesNotMatch(step6, /back to the gate/i);
    assert.match(step6, /`decision needed`: decide it as the implementer by the nearest settled rule/);
    assert.match(step6, /<question> -> <choice>, per <rule> \(implementer\)/);
    assert.match(step6, /An `\(implementer\)` answer never replaces a person's: when the build contradicts an approved decision, answer with that decision, and stop as `blocked`/);

    assert.equal(sectionOf(gate, 'Back to the gate'), undefined, 'the mid-build gate is gone');
    assert.match(section(gate, 'After approval'), /No implementation choice returns to this gate after design approval; only a \[scope change\]\(#scope-change\) does/);
    for (const text of [flow, rounds, publish]) assert.doesNotMatch(text, /design-gate\.md#back-to-the-gate/);
    assert.doesNotMatch(section(rounds, 'Fix within a cycle'), /design gate/);
    assert.match(section(rounds, 'Fix within a cycle'), /`address-findings` decides each unsettled choice/);
    assert.match(resuming, /Restore `\(implementer\)` decisions from `Decided:` trailers and the latest ledger's reasons/);

    // The pre-build gate and the scope-change gate stay.
    assert.match(section(flow, '5. Settle design'), /bring the draft to the Engineer at that gate/);
    assert.match(section(gate, 'The gate'), /Stop until approved/);
    assert.match(section(gate, 'Scope change'), /Ask that question only/);
  });

  test('AC5: build-issue records an (implementer) answer in a Decided trailer so the PR and a resume see it', () => {
    const resolve = flat(/Whenever `tdd` or `diagnosing-bugs` raises a question[^]*?\n\n/.exec(build)?.[0] ?? '');
    assert.match(resolve, /Record an `\(implementer\)` answer in the commit that applies it, or an empty commit when none does, as a trailer line `Decided: <question> -> <answer> \(implementer\)`/);
  });

  test('AC6: open-pr lists implementer decisions among the settled ones, with their rule, not as questions', () => {
    const description = section(openPr, '1. Description', 3);
    assert.match(description, /each `\(implementer\)` decision/);
    assert.match(description, /with the settled decisions, with the rule it followed/);
    assert.match(description, /a fact of the change, not a question/);
  });

  test('AC7: rules that need a person go-ahead keep rejecting (implementer)', () => {
    assert.match(flat(checkReady), /from a named person — never `provisional`, `implementer` or another agent/);
    assert.match(flat(bugIntake), /only a named person — never `\(provisional\)`, `\(implementer\)` or another agent — can record/);
    assert.match(flat(bug), /`\(provisional\)`, `\(implementer\)` or another agent/);
  });
});
