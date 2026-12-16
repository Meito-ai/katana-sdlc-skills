import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';

const flat = (t) => t.replace(/\s+/g, ' ');
const survey = flat(readFileSync(join(REPO_ROOT, 'src/skills/sdlc/atomic/survey-area/SKILL.md'), 'utf8'));
const buildUpSpec = flat(readFileSync(join(REPO_ROOT, 'src/skills/sdlc/flows/build-up-spec/SKILL.md'), 'utf8'));

describe('MEI-311: survey-area researches cited behavioural references', () => {
  test('a cited workflow, product or implementation is read at its primary source before scope or architecture', () => {
    assert.match(survey, /### \d\. Reference behaviour/);
    assert.match(survey, /cites a workflow, product or implementation as a model/);
    assert.match(survey, /primary documentation or source/);
  });

  test('the notes say what it does, what needs configuration, what fits, what conflicts and what is unverified', () => {
    assert.match(survey, /## Reference behaviour/);
    for (const field of ['Source read:', 'Does:', 'Needs configuration:', 'Fits:', 'Conflicts:', 'Unverified:']) {
      assert.ok(survey.includes(field), `area notes lack ${field}`);
    }
    assert.match(survey, /A missing local installation never shows a capability is absent/);
  });

  test('a reference supplied later reruns the survey and reopens only the decisions it affects', () => {
    assert.match(buildUpSpec, /reference supplied later/);
    assert.match(buildUpSpec, /reopen only the decisions it affects/);
  });
});
