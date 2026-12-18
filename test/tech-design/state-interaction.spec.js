import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-335 AC1-AC2 (R27): flag unresolved state interactions (ordering, interruption, retries,
// concurrent changes) during technical design triage and build, keep settled transitions routine,
// and honor repo-specific ADR conventions while still naming affected operations and risk.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');

const triageSkill = read('sdlc/atomic/triage-tech-design/SKILL.md');
const triageSig = read('sdlc/atomic/triage-tech-design/significance.md');
const buildSkill = read('sdlc/atomic/build-issue/SKILL.md');
const buildSig = read('sdlc/atomic/build-issue/significance.md');
const scenarios = readFileSync(join(SKILLS_ROOT, '../../eval/scenarios.js'), 'utf8');

describe('MEI-335 AC1-AC2: state-interaction design triage', () => {
  test('AC1: default significance rubric flags unsettled ordering, interruption, retries or concurrent changes and keeps settled transitions routine', () => {
    assert.equal(triageSig, buildSig, 'triage-tech-design and build-issue must keep significance.md identical');
    const sigFlat = flat(triageSig);
    assert.match(sigFlat, /`state interaction`:/);
    for (const term of ['ordering', 'interruption', 'retries', 'concurrent']) {
      assert.match(sigFlat, new RegExp(term, 'i'), `significance.md must cover ${term}`);
    }
    assert.match(sigFlat, /settled behaviour|settled behavior/i);

    const assessment = section(triageSkill, 'Assessment');
    assert.match(assessment, /order of operations|ordering/i);
    assert.match(assessment, /retr(?:y|ies|ying)/i);
    assert.match(assessment, /interrupt|resum/i);
    assert.match(assessment, /concurrent/i);
    assert.match(assessment, /settled behaviour|settled behavior/i);

    // Eval rubric registry includes the new default rubric line
    assert.match(scenarios, /DEFAULT_RUBRIC\s*=\s*\[[^\]]*'state interaction'/);
  });

  test('AC2: repo ADR conventions override classification while still identifying affected operations and interaction risk', () => {
    const sigFlat = flat(triageSig);
    assert.match(sigFlat, /adr-conventions/);
    assert.match(sigFlat, /affected operations/i);
    assert.match(sigFlat, /risk/i);
    assert.match(sigFlat, /routine/i);

    const triageFlat = flat(triageSkill);
    assert.match(triageFlat, /adr-conventions/);
    assert.match(triageFlat, /affected operations/i);
    assert.match(triageFlat, /risk/i);

    // build-issue applies the same rule via significance.md and records risk even when repo rules mark routine
    const buildStep3 = section(buildSkill, '3. Build', 3);
    assert.match(buildStep3, /significance\.md/);
    assert.match(buildStep3, /affected operations/i);
    assert.match(buildStep3, /risk/i);
  });
});
