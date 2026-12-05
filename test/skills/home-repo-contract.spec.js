import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-238: setup-home-repo writes the pointers clone-home-repos reads, and both ship their own copy
// of the inventory script. A spec, not just a human reviewer, must catch the two drifting apart.

const SKILLS = new URL('../../src/skills/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');

/** A `## <title>` section of a SKILL.md, up to the next `## ` heading, whitespace collapsed. */
function section(text, title) {
  const start = text.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" section`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end).replace(/\s+/g, ' ').trim();
}

describe('the Home Repo skills stay in sync', () => {
  test('ship byte-identical copies of the inventory script', () => {
    const setup = read('setup-home-repo/scripts/inventory.mjs');
    const clone = read('clone-home-repos/scripts/inventory.mjs');
    assert.equal(clone, setup, 'clone-home-repos/scripts/inventory.mjs has drifted from setup-home-repo\'s copy');
  });

  test('state the pointer format and markers identically', () => {
    const setup = section(read('setup-home-repo/SKILL.md'), 'Pointer format');
    const clone = section(read('clone-home-repos/SKILL.md'), 'Pointer format');
    assert.equal(clone, setup, 'the two skills\' "## Pointer format" sections have drifted apart');
    assert.match(setup, /<!-- home-repo:start -->/);
    assert.match(setup, /<!-- home-repo:end -->/);
    assert.match(setup, /<name> \(<what it is>\): \.\.\/<dir>\. Clone from <remote> if missing\./);
  });
});
