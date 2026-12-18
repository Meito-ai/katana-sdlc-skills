import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-335 AC6-AC9 (R28, R29): resolve in-scope choices without extra approval steps, keep scope
// changes on the existing gate, allow focused formal models only with a named rule and verification
// gap while keeping executable sequence tests, and surface significant decisions + models in PRs.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');

const buildSkill = read('sdlc/atomic/build-issue/SKILL.md');
const buildDecisions = read('sdlc/atomic/build-issue/significant-decisions.md');
const addressSkill = read('sdlc/atomic/address-findings/SKILL.md');
const addressAttempts = read('sdlc/atomic/address-findings/attempts.md');
const flow = read('sdlc/flows/implement-issue/SKILL.md');
const gate = read('sdlc/flows/implement-issue/design-gate.md');
const resuming = read('sdlc/flows/implement-issue/resuming.md');
const publish = read('sdlc/flows/implement-issue/repos/publish.md');
const openPr = read('sdlc/atomic/open-pr/SKILL.md');
const openPrDecisions = read('sdlc/atomic/open-pr/significant-decisions.md');

describe('MEI-335 AC6-AC9: implementation decisions, formal modelling and PR reporting', () => {
  test('AC6 (guard): build, fixes and resume resolve in-scope choices without another approval step; scope changes keep existing gate', () => {
    assert.match(section(flow, '6. Build'), /No build choice returns to a person/i);
    assert.match(section(gate, 'After approval'), /No implementation choice returns to this gate.*only a \[scope change\]/i);
    assert.match(flat(addressSkill), /decide it yourself by the nearest settled rule/i);
    assert.match(flat(addressAttempts), /Scope conflict.*make no out-of-scope edit/i);
    assert.match(flat(resuming), /significant decisions/i);
    assert.match(flat(resuming), /missing or stale/i);

    // F1/F2 regression: resume restores (implementer) decisions before any step-5 check and
    // skips the design approval gate for resumed in-scope implementation choices.
    const resumingText = flat(resuming);
    assert.doesNotMatch(resumingText, /recheck per step 5/i);
    assert.match(resumingText, /Restore `\(implementer\)` decisions.*skip step 5's approval gate/i);
    assert.match(resumingText, /resolve autonomously.*scope change/i);

    const step5 = section(flow, '5. Settle design');
    assert.doesNotMatch(step5, /On pickup or resume.*bring new or conflicting choices to the Engineer/i);
    assert.match(step5, /On resume with settled design.*skip the gate below for in-scope choices/i);
    assert.match(step5, /resolve autonomously without another approval step/i);
  });

  test('AC7: build, fix, implement-issue and open-pr record, recover, validate and render ## Significant decisions (omitted when none)', () => {
    for (const text of [buildDecisions, flat(`${addressSkill}\n${addressAttempts}`)]) {
      assert.match(text, /alternatives/i);
      assert.match(text, /trade-offs/i);
      assert.match(text, /evidence/i);
    }

    const step9 = section(flow, '9. Open PR');
    assert.match(step9, /significant-decisions/i);
    // F19 regression: PR creation and refresh check recovered decisions against HEAD and the
    // approved constraints (Artifact lifecycle), not only commit pins.
    assert.match(step9, /significant-decisions` \([^)]*verified against HEAD and approved constraints/i);
    assert.match(flat(publish), /significant-decisions/i);
    assert.match(flat(publish), /significant-decisions` \(recovered and commit-verified per SKILL\.md step 9/i);

    const openPrAll = flat(`${openPr}\n${openPrDecisions}`);
    assert.match(openPrAll, /## Significant decisions/);
    assert.match(openPrAll, /alternatives/i);
    assert.match(openPrAll, /trade-offs/i);
    assert.match(openPrAll, /evidence/i);
    assert.match(openPrAll, /omit.*when.*no significant/i);
    assert.match(openPrAll, /significant-decisions\.mjs/);

    // F7/F8/F9 regression: open-pr keeps intermediate JSON on stdin (no scratch payload.json),
    // validates on stdin before writing output in step 1, and never reruns checks in headless open-pr.
    assert.doesNotMatch(openPrAll, /--input\s+<payload\.json>/i);
    assert.match(openPrAll, /stdin/i);
    assert.match(flat(openPr), /validate.*on stdin before writing `output`/i);
    assert.doesNotMatch(flat(openPrDecisions), /recover or rerun the missing or stale check/i);
    assert.match(flat(openPrDecisions), /Never rerun missing or stale checks/i);
    assert.match(flat(openPrDecisions), /blocked: malformed significant decisions/i);
  });

  test('AC8: focused formal model is permitted only with a named rule, verification gap and added coverage; skipped when ordinary checks suffice; sequence tests kept', () => {
    const combined = flat(`${buildSkill}\n${buildDecisions}`);
    assert.match(combined, /specific rule at risk/i);
    assert.match(combined, /leave uncertain|insufficient/i);
    assert.match(combined, /meaningful coverage|adds.*coverage/i);
    assert.match(combined, /ordinary checks.*skip|skip the model/i);
    assert.match(combined, /executable sequence tests/i);

    const fixAll = flat(`${addressSkill}\n${addressAttempts}`);
    assert.match(fixAll, /formal model/i);
    assert.match(fixAll, /executable sequence tests/i);

    // F5 regression: address-findings step 3.2 (Fix: fixed) links significant-choice and formal-model
    // commit trailers directly (even when Decision needed is no), and attempts.md triggers reading for them.
    const step3 = section(addressSkill, '3. Address', 3);
    const fixStep = step3.slice(step3.indexOf('2. **Fix: `fixed`.**'));
    assert.match(fixStep, /significant-choice or focused formal-model trailers.*attempts\.md#significant-decisions-and-formal-models/i);
    assert.match(flat(addressAttempts), /Read when.*significant choice or considers a focused formal model/i);

    // F10 regression: docs/atomic-skills.md and README.md document address-findings's
    // significant-decision trailers and optional focused formal-model procedure.
    const atomicDocs = readFileSync(join(REPO_ROOT, 'docs/atomic-skills.md'), 'utf8');
    const addrSection = flat(sectionOf(atomicDocs, '[`address-findings`](../src/skills/sdlc/atomic/address-findings)') ?? '');
    assert.match(addrSection, /Significant-Decision:/);
    assert.match(addrSection, /Formal-Model:/);
    assert.match(addrSection, /executable sequence tests/i);
    const readme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
    const addrBullet = readme.split('\n').find((line) => line.includes('[`address-findings`]')) ?? '';
    assert.match(addrBullet, /significant-choice.*formal-model/i);
  });

  test('AC9: formal model under ## Significant decisions carries all required fields and refreshes without duplicating', () => {
    const openPrAll = flat(`${openPr}\n${openPrDecisions}`);
    for (const token of [
      /rule and failure/i,
      /tests or other checks were insufficient/i,
      /check more effectively/i,
      /assumptions/i,
      /bounds/i,
      /actual results/i,
      /limitations/i,
      /remaining uncertainty/i,
      /without duplicating/i,
    ]) {
      assert.match(openPrAll, token, `open-pr must specify ${token}`);
    }
  });
});
