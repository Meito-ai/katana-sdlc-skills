import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { read, skill } from '../helpers/skill-text.js';

// draft-design (MEI-226, R22 to R24 and R40).
const DIR = 'sdlc/atomic/draft-design';
const { text, section } = skill(DIR);

describe('draft-design', () => {
  test('R22: ends done with a draft of the interfaces, seams, rollout, criteria, ADRs and open choices', () => {
    assert.match(section('Results'), /`done`: `done: <output>`/);
    const draft = section('Design draft');
    for (const part of ['## Key interfaces', '## Testing seams', '## Rollout', '## New criteria', '## Proposed ADRs', '## Open choices']) {
      assert.ok(draft.includes(part), `the draft has no ${part}`);
    }
    assert.match(draft, /an epic's `## Implementation decisions`/);
    assert.match(draft, /each with its options and a recommendation/);
  });

  test('R23: with a formal-model trigger and no model answer in decisions, the one decision it returns', () => {
    const results = section('Results');
    assert.match(results, /concurrency, distributed state, a protocol or a state machine/);
    assert.match(results, /`decisions` holds no model answer/);
    assert.match(results, /the only `decision needed` this skill returns/);
  });

  test('R24: with a model answer of yes, runs formal-model on the drafted design', () => {
    // MEI-231: the formal-model step, reached only with a model answer of `yes`, lives in model.md.
    assert.match(text, /### 5\. Formal model Only with a model answer of `yes`: follow \[model\.md\]\(model\.md\)/);
    assert.match(read(`${DIR}/model.md`).replace(/\s+/g, ' '), /Write the draft to `<model>\/design\.md`, and run `formal-model` with `item` set to it/);
    assert.ok(text.indexOf('### 4. Draft') < text.indexOf('### 5. Formal model'), 'the model is checked before the design is drafted');
  });

  test('R40: declares codebase-design in its own manifest and says so in prose', () => {
    assert.match(read(`${DIR}/apm.yml`), /engineering\/codebase-design/);
    assert.match(section('Requirements'), /`codebase-design`[^.]*`mattpocock\/skills` >= v1\.3\.2/);
  });

  test('takes the tool from its input, rather than asking', () => {
    assert.match(text, /The modelling tool is the `tool` input, and TLA\+ without one/);
  });
});
