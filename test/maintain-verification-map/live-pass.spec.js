import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// The audit's live pass and its recheck are verify-change runs in full, a case that fails only on the
// pack's stale steps is drift, and the report keeps its template lines so a reader (and a grader) finds
// the scope and the source references where the template puts them.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const skill = read('sdlc/atomic/maintain-verification-map/SKILL.md');
const report = read('sdlc/atomic/maintain-verification-map/report.md');
const step = (title) => flat(sectionOf(skill, title, 3) ?? '');

describe('maintain-verification-map: live pass and report', () => {
  test('the live pass runs verify-change in full: plan, every case, confirm', () => {
    const live = step('5. Live pass');
    assert.match(live, /its `feature-plan\.mjs plan`, driving every case, then `confirm`/);
    assert.match(live, /A report written without them is no live pass/);
  });

  test('a case failing on the pack steps is driven again on the source steps before triage', () => {
    const live = step('5. Live pass');
    assert.match(live, /driven again with steps that match the current source: passing only then makes it drift, not a regression/);
  });

  test('the recheck is a full verify-behavior run whose plan pins the candidate', () => {
    const repair = step('7. Repair on a candidate');
    assert.match(repair, /Recheck live: run `verify-behavior` again in full as in step 5, from the worktree/);
    assert.match(repair, /Its `plan` pins the candidate SHA/);
  });

  test('the report keeps the template lines: a filtered scope and path:line source references', () => {
    assert.match(report, /\| current, drift or suspect, with `path:line` refs \|/);
    assert.match(flat(report), /Keep the header lines and the `## Features` columns as written/);
    assert.match(flat(report), /`Scope:` line reads `surfaces <list> \(filtered: no claim about other surfaces\)`/);
  });
});
