import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-238: setup-factory-repo writes the pointers clone-code-repos reads, and both ship their own
// copy of the inventory script. A spec, not just a human reviewer, must catch the two drifting apart.
// MEI-242: what `../<dir>` is relative to, the layout hint on every bare-clone pointer, and grilling
// declared so a user-wide install deploys it too.

// The one sentence that fixes `../<dir>`'s base, so a worktree of a bare-clone factory repo resolves it
// to the team folder rather than inside its own container.
const BASE = '`../<dir>` is relative to the factory repo itself, which is its container in the bare-clone layout, never one of its worktrees: every repo sits beside it, in the team folder.';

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

  test('state what `../<dir>` is relative to, in the pointer format and inside the managed block', () => {
    for (const skill of ['setup-factory-repo', 'clone-code-repos']) {
      assert.ok(section(read(`${skill}/SKILL.md`), 'Pointer format').includes(BASE), `${skill}'s pointer format lacks the base sentence`);
    }
    // The managed block holds it, whether it lists pointers itself or links area files instead.
    for (const file of ['agents-md-template.md', 'area-pointers.md']) {
      const text = read(`setup-factory-repo/${file}`).replace(/\s+/g, ' ');
      const block = text.slice(text.indexOf('<!-- factory-repo:start -->'), text.indexOf('<!-- factory-repo:end -->'));
      assert.ok(block.includes(BASE), `${file}'s managed block lacks the base sentence`);
    }
  });

  test('put the layout hint on every bare-clone pointer, not only where a repo differs', () => {
    const format = section(read('setup-factory-repo/SKILL.md'), 'Pointer format');
    assert.match(format, /Every bare-clone repo's pointer carries the sentence `Bare-clone layout\.`/);
    assert.match(format, /`Likely stale\.`, in either order/);
    assert.match(format, /A pointer without it means a plain clone/);
    assert.doesNotMatch(format, /only where this repo differs/);
  });

  // MEI-243: a user-wide `grilling` from another manager made apm refuse the install, so each skill
  // carries its own interview protocol, credited, and declares no upstream.
  test('carry their own interview protocol instead of declaring grilling', () => {
    for (const skill of ['setup-factory-repo', 'clone-code-repos']) {
      assert.ok(!existsSync(new URL(`${skill}/apm.yml`, SKILLS)), `${skill} still has an apm.yml`);
      assert.doesNotMatch(read(`${skill}/SKILL.md`), /through `grilling`|`grilling` skill/, skill);
      assert.match(read(`${skill}/SKILL.md`), /\[interview\.md\]\(interview\.md\)/, skill);
      assert.match(read(`${skill}/interview.md`), /frontier/, skill);
      assert.match(read(`${skill}/SKILL.md`), /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/, skill);
      assert.match(read(`${skill}/LICENSE-mattpocock-skills`), /^The round-based interview protocol/, skill);
    }
  });

  test('keep the two interview.md copies and their licence identical', () => {
    for (const file of ['interview.md']) {
      assert.equal(read(`setup-factory-repo/${file}`), read(`clone-code-repos/${file}`), file);
    }
    assert.equal(
      read('setup-factory-repo/LICENSE-mattpocock-skills'),
      read('clone-code-repos/LICENSE-mattpocock-skills'),
    );
  });

  test('scan the team folder and match pointers by the remote written back to its real host', () => {
    const setup = read('setup-factory-repo/SKILL.md').replace(/\s+/g, ' ');
    const clone = read('clone-code-repos/SKILL.md').replace(/\s+/g, ' ');
    for (const text of [setup, clone]) {
      assert.match(text, /node <skill-dir>\/scripts\/inventory\.mjs \./);
      assert.doesNotMatch(text, /inventory\.mjs \.\./);
    }
    assert.match(setup, /`unresolvedAlias: true`/);
    assert.match(clone, /Match each pointer to a scan entry by its `remote`/);
  });
});

