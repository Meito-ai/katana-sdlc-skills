import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';

const DRAFT_SPEC = join(REPO_ROOT, 'src/skills/sdlc/atomic/draft-spec');
const flat = (t) => t.replace(/\s+/g, ' ');
const skill = flat(readFileSync(join(DRAFT_SPEC, 'SKILL.md'), 'utf8'));
const issueTemplate = flat(readFileSync(join(DRAFT_SPEC, 'issue-template.md'), 'utf8'));

describe('MEI-337: draft-spec writes self-contained issues clear without opening the parent spec', () => {
  test('AC1: issue template and SKILL.md require plain-language problem/outcome opening, affected stages and existing-vs-proposed interfaces', () => {
    assert.match(issueTemplate, /what goes wrong today, who is affected, and when and how the workflow changes/i);
    assert.match(issueTemplate, /without opening a parent spec/i);
    assert.match(issueTemplate, /plain-language problem and intended outcome first/i);
    assert.match(issueTemplate, /name each affected stage, who acts there, and what changes compared with today/i);
    assert.match(issueTemplate, /what each interface does today and what changes or is newly added/i);
    assert.match(skill, /self-contained/i);
  });

  test('AC1, AC5: Key interfaces template lines carry no unconditional existing/proposed tag', () => {
    // The distinction is a plain-language rule for settled designs, not a tag on every line.
    assert.doesNotMatch(issueTemplate, /\(existing \| proposed\)/);
  });

  test('AC5: an agent-drafted design marks every interface and seam line it adds as agent-chosen', () => {
    assert.match(skill, /end each `## Key interfaces` and `## Testing seams` line it adds with `\(agent-chosen; prior art: <what it follows>\)`/);
    assert.match(skill, /a seam's own `prior art:` field does not replace the marker/i);
  });

  test('AC2: issue template specifies trigger, why it matters, recipient actions and non-blocking status for warnings', () => {
    assert.match(issueTemplate, /warning/i);
    assert.match(issueTemplate, /what triggers it, why it matters, what the recipient can do, and whether it blocks progress/i);
  });

  test('AC3: issue template specifies concrete step-by-step sequences with observed and expected results when event order matters', () => {
    assert.match(issueTemplate, /order-dependent sequences/i);
    assert.match(issueTemplate, /concrete step-by-step sequence/i);
    assert.match(issueTemplate, /observed and expected results/i);
  });

  test('AC5: simple standalone issues stay concise without invented stages, warnings or requirements, and headings remain intact', () => {
    assert.match(issueTemplate, /keep a simple standalone issue concise/i);
    assert.match(issueTemplate, /no unrequested stages, warnings or requirements/i);
    assert.match(skill, /no invented stages, warnings or requirements/i);
    for (const heading of [
      '## What to build',
      '## Current behaviour',
      '## Key interfaces',
      '## Coupling',
      '## Artifact lifecycle',
      '## Testing seams',
      '## Acceptance criteria',
      '## Out of scope',
      '## Sources',
      '## WSJF',
    ]) {
      assert.ok(issueTemplate.includes(heading), `issue-template.md must keep ${heading}`);
    }
  });
});
