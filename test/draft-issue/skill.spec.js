import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { exists, read, skill } from '../helpers/skill-text.js';

// draft-issue (MEI-226, R17 to R20 and R39). The labels script's own spec is labels.spec.js.
const DIR = 'sdlc/atomic/draft-issue';
const { text, section } = skill(DIR);

describe('draft-issue', () => {
  test('R39: holds the issue template, the EARS rules and the severity table', () => {
    for (const file of ['issue-template.md', 'ears.md', 'severity.md']) assert.ok(exists(`${DIR}/${file}`), `no ${file}`);
    const levels = [...read(`${DIR}/severity.md`).matchAll(/^\| \*\*(\w+)\*\* \|/gm)].map((match) => match[1]);
    assert.deepEqual(levels, ['Critical', 'High', 'Medium', 'Low']);
  });

  test('R17: drafts one issue from the decisions file, a reproduction report or one approved slice', () => {
    const inputs = section('Inputs');
    assert.match(inputs, /\*\*`decisions`\*\* \(required\)/);
    assert.match(inputs, /\*\*`reproduction`\*\* \(optional\)/);
    assert.match(inputs, /\*\*`slice`\*\* \(optional\)/);
    assert.match(text, /\[issue template\]\(issue-template\.md\)/);
    assert.match(text, /\[EARS rules\]\(ears\.md\)/);
  });

  test('MEI-231 AC1: keeps the bug-only rules in bug.md, read when a reproduction was passed', () => {
    assert.match(section('Read'), /For a bug, read \[bug\.md\]\(bug\.md\)/);
    const bug = read(`${DIR}/bug.md`);
    assert.match(bug, /^# Bug\n\nRead when `reproduction` was passed\./);
    for (const rule of ['`Severity:` line', 'confirmed bug', 'unconfirmed bug', '`(guard)`', 'highest public interface']) {
      assert.ok(bug.includes(rule), `bug.md does not hold: ${rule}`);
    }
  });

  test('R17: grounds every statement against its source before it ends', () => {
    assert.match(section('Ground'), /Re-read each statement of the draft against its source/);
  });

  test('R18: a severity that fits two levels is a decision, naming both and recommending one', () => {
    assert.match(section('Results'), /`decision needed`[^]*fits two \[severity\]\(severity\.md\) levels[^]*names both[^]*recommends one/);
  });

  test('R19: writes the design placeholders when design is deferred, and otherwise runs draft-design', () => {
    const design = section('Design sections');
    for (const placeholder of ['[add key interfaces]', '[add testing seams]']) assert.ok(design.includes(`\`${placeholder}\``), placeholder);
    assert.match(design, /Otherwise, run `draft-design`/);
  });

  test('R20: given the current and available labels, writes the labels plan to its labels port', () => {
    assert.match(section('Outputs'), /\*\*`labels`\*\* \(optional\)/);
    assert.match(section('Labels'), /scripts\/labels\.mjs plan --level issue[^`]*--text -/);
  });
});
