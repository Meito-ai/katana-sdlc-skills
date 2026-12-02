import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { exists, skill } from '../helpers/skill-text.js';

// draft-prd (MEI-226, R16, R19, R20 and R39).
const DIR = 'sdlc/atomic/draft-prd';
const { text, section } = skill(DIR);

describe('draft-prd', () => {
  test('R39: holds the card and PRD templates', () => {
    assert.ok(exists(`${DIR}/templates.md`));
    assert.match(text, /\[templates\]\(templates\.md\)/);
  });

  test('R16: drafts the card and PRD from the decisions file, the area notes and the sources', () => {
    const inputs = section('Inputs');
    assert.match(inputs, /\*\*`decisions`\*\* \(required\)/);
    assert.match(inputs, /\*\*`area-notes`\*\* \(optional\)/);
    assert.match(inputs, /\*\*`sources`\*\* \(optional\)/);
    assert.match(section('Outputs'), /\*\*`prd`\*\* \(required\)/);
  });

  test('R16: grounds every statement against its source before it ends', () => {
    assert.match(section('Ground'), /Re-read each statement of the draft against its source/);
  });

  test('R19: writes the design placeholders when design is deferred, and otherwise runs draft-design', () => {
    const design = section('Design sections');
    for (const placeholder of ['[add implementation decisions]', '[add testing seams]']) assert.ok(design.includes(`\`${placeholder}\``), placeholder);
    assert.match(design, /Otherwise, run `draft-design`/);
  });

  test('R20: given the current and available labels, writes the labels plan to its labels port', () => {
    assert.match(section('Outputs'), /\*\*`labels`\*\* \(optional\)/);
    assert.match(section('Labels'), /scripts\/labels\.mjs plan --level epic[^`]*--text -/);
  });
});
