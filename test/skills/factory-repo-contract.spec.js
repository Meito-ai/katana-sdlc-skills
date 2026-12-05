import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-238: setup-factory-repo writes the pointers clone-code-repos reads, and both ship their own
// copy of the inventory script. A spec, not just a human reviewer, must catch the two drifting apart.

const SKILLS = new URL('../../src/skills/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');

/** A `## <title>` section of a SKILL.md, up to the next `## ` heading, whitespace collapsed. */
function section(text, title) {
  const start = text.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" section`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end === -1 ? undefined : end).replace(/\s+/g, ' ').trim();
}

describe('the factory repo skills stay in sync', () => {
  test('ship byte-identical copies of the inventory script', () => {
    const setup = read('setup-factory-repo/scripts/inventory.mjs');
    const clone = read('clone-code-repos/scripts/inventory.mjs');
    assert.equal(clone, setup, 'clone-code-repos/scripts/inventory.mjs has drifted from setup-factory-repo\'s copy');
  });

  test('agree on where a first run and a rerun of setup-factory-repo start', () => {
    const flat = (path) => read(path).replace(/\s+/g, ' ');
    const skill = flat('setup-factory-repo/SKILL.md');
    assert.match(skill, /first run starts from the folder that holds a team's repos/);
    assert.match(skill, /rerun starts from inside the factory repo/);
    assert.match(flat('setup-factory-repo/existing-factory-repo.md'), /A rerun starts from inside the factory repo/);
    assert.match(flat('setup-factory-repo/apm-manifest.md'), /every rerun of either happens from inside the factory repo/);
    // A user-scope install is for the first run only: the factory repo's manifest declares the skill after it.
    assert.doesNotMatch(skill, /not from inside one/);
  });

  test('state the pointer format and markers identically', () => {
    const setup = section(read('setup-factory-repo/SKILL.md'), 'Pointer format');
    const clone = section(read('clone-code-repos/SKILL.md'), 'Pointer format');
    assert.equal(clone, setup, 'the two skills\' "## Pointer format" sections have drifted apart');
    assert.match(setup, /<!-- factory-repo:start -->/);
    assert.match(setup, /<!-- factory-repo:end -->/);
    assert.match(setup, /<name> \(<what it is>\): \.\.\/<dir>\. Clone from <remote> if missing\./);
  });
});
