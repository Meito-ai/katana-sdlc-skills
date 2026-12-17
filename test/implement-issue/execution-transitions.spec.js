import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

const read = (path) => readFileSync(join(SKILLS_ROOT, 'sdlc/flows', path), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title) => flat(sectionOf(markdown, title) ?? '');

describe('MEI-331 implement-issue execution state transitions wiring (AC2-AC6, AC8-AC12)', () => {
  const skill = read('implement-issue/SKILL.md');
  const buildRepos = flat(read('implement-issue/repos/build.md'));
  const publishRepos = flat(read('implement-issue/repos/publish.md'));
  const resuming = flat(read('implement-issue/resuming.md'));

  test('AC3, AC8, AC10, AC11, AC12: captures pickup state on fresh pickup only (not resume) and requests in-progress immediately before first build', () => {
    const branchStep = section(skill, '3. Branch');
    assert.match(branchStep, /scripts\/execution\.mjs capture <run> --item <id> --state <state>/);
    assert.doesNotMatch(section(skill, '1. Read input'), /execution\.mjs capture/, 'must not capture before resume detection');
    const buildStep = section(skill, '6. Build');
    assert.match(buildStep, /scripts\/execution\.mjs decide <run> --milestone in-progress/);
    assert.match(buildStep, /scripts\/execution\.mjs begin <run>/);
    assert.match(buildStep, /\*\*Move an item\*\*/);
    assert.match(buildStep, /scripts\/execution\.mjs confirm <run>/);
    assert.match(buildStep, /before the first build/i);
  });

  test('AC3: cross-repo build requests in-progress immediately before first target build', () => {
    assert.match(buildRepos, /in-progress/i);
    assert.match(buildRepos, /before the first build/i);
  });

  test('AC4: stopping before publication leaves the board state in place', () => {
    assert.match(flat(skill), /stops before publication[^.]*leaves? the board state in place/i);
  });

  test('AC5, AC6: single-repo and linked-PR publication request in-review only when every expected PR (including map PR) is published, open and non-draft', () => {
    const openStep = section(skill, '9. Open PR');
    assert.match(openStep, /scripts\/execution\.mjs decide <run> --milestone in-review/);
    assert.match(openStep, /non-draft/i);
    assert.match(publishRepos, /in-review/i);
    assert.match(publishRepos, /non-draft/i);
    assert.match(publishRepos, /map PR/i);
  });

  test('AC10, AC12: resuming reconciles pending tracker writes and never runs capture or infers missing pickup state', () => {
    assert.match(resuming, /execution\.json|pending/i);
    assert.match(resuming, /reconcil/i);
    assert.match(resuming, /never[^.]*capture|without[^.]*capture/i);
    assert.match(resuming, /pickup/i);
  });
});

describe('MEI-331 repair-pr writer reconciles in-review without charging repair cycles (AC5-AC6, AC8-AC13)', () => {
  const repair = read('repair-pr/SKILL.md');

  test('AC5, AC6: step 1 keeps unpublished linked rows as members so partial sets withhold review', () => {
    const select = section(repair, '1. Select');
    assert.match(select, /unpublished|pending/i);
  });

  test('AC5, AC8-AC13: writer passes established --item to execution.mjs decide --from-monitor, reports conflicts/failures and consumes no repair cycle', () => {
    const assess = section(repair, '5. Assess');
    assert.match(assess, /scripts\/execution\.mjs decide <run> --milestone in-review --item <id>/);
    assert.match(assess, /--from-monitor/);
    assert.match(assess, /--complete/);
    assert.match(assess, /\*\*Move an item\*\*/);
    assert.match(assess, /no (?:repair )?cycle/i);
  });
});
