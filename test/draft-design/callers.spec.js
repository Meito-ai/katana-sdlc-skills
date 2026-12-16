import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';

const DIR = join(REPO_ROOT, 'src/skills/sdlc/atomic/draft-design');
const flat = (t) => t.replace(/\s+/g, ' ');
const skill = flat(readFileSync(join(DIR, 'SKILL.md'), 'utf8'));

describe('MEI-311: draft-design names its callers before comparing designs', () => {
  test('callers.md is linked before drafting and the draft carries a Callers section', () => {
    assert.ok(existsSync(join(DIR, 'callers.md')), 'draft-design/callers.md must exist');
    assert.match(skill, /\[callers\.md\]\(callers\.md\)/);
    assert.match(skill, /## Callers/);
    assert.ok(skill.indexOf('[callers.md](callers.md)') < skill.indexOf('#### Parallel alternatives'), 'callers come before alternatives');
  });

  test('callers.md identifies callers, what each supplies and resumes, and who owns timing, persistence, retries and approval', () => {
    const callers = flat(readFileSync(join(DIR, 'callers.md'), 'utf8'));
    for (const who of ['initiating flow', 'people who need the capability on their own', 'external orchestrator']) {
      assert.ok(callers.includes(who), `callers.md lacks ${who}`);
    }
    assert.match(callers, /what it supplies, what it can resume/);
    assert.match(callers, /timing, persistence, retries and approval/);
  });

  test('callers.md compares three placements against the same callers and explains the split', () => {
    const callers = flat(readFileSync(join(DIR, 'callers.md'), 'utf8'));
    for (const placement of ['keep it in the original flow', 'a standalone flow', 'a single headless step']) {
      assert.ok(callers.includes(placement), `callers.md lacks the placement "${placement}"`);
    }
    assert.match(callers, /against the same callers/);
    assert.match(callers, /initial publication, a later manual repair and an event-driven assessment/);
  });
});

describe('MEI-311: the formal-model question is raised only when a model is necessary', () => {
  test('the question names the invariant, the enforcing mechanism and what tests and evals leave uncertain', () => {
    assert.match(skill, /names the invariant, the mechanism that would enforce it, and what ordinary tests and evals leave uncertain/);
    assert.match(skill, /agent follows instructions, prefer simulated workflows and evals: no model/);
  });
});
