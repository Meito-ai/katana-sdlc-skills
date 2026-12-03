import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// branch-shutdown's teardown is prose the agent follows. In a plain clone every branch shares one
// `.git`, so a branch's katana run state outlives the branch unless the teardown removes it (MEI-219).

const SKILL = readFileSync(new URL('../../src/skills/sdlc/flows/branch-shutdown/SKILL.md', import.meta.url), 'utf8');

/** A `## <title>` section, up to the next `## ` heading, whitespace collapsed. */
function section(title) {
  const start = SKILL.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" section`);
  const end = SKILL.indexOf('\n## ', start + 1);
  return SKILL.slice(start, end === -1 ? undefined : end).replace(/\s+/g, ' ');
}

describe('a plain clone', () => {
  // The plain-clone teardown is a branch only some runs reach: a sibling file the SKILL.md points to (MEI-230).
  const plain = readFileSync(new URL('../../src/skills/sdlc/flows/branch-shutdown/plain-clones.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');

  test('the SKILL.md sends a plain clone to plain-clones.md for its teardown', () => {
    assert.match(section('Step 1: Preconditions'), /plain clone: its teardown follows \[plain-clones\.md\]\(plain-clones\.md\)/);
  });

  test('AC18: removes <git-dir>/katana/<branch>/, and any parent left empty, once the branch is deleted', () => {
    assert.match(plain, /`<git-dir>\/katana\/<branch>\/`/);
    assert.match(plain, /`git rev-parse --path-format=absolute --git-dir`/);
    assert.match(plain, /parent[^.]*left empty/);
    assert.ok(plain.indexOf('3e') < plain.indexOf('katana'), 'the run state must be removed only after 3e deletes the branch');
  });

  test('names it as katana run state, without naming the flow that writes it', () => {
    assert.match(plain, /where katana flows keep a branch's run state/);
    assert.doesNotMatch(plain, /implement-issue/);
  });

  test('a bare clone needs no such step: removing the worktree removes its git directory', () => {
    assert.match(plain, /bare clone[^.]*`git worktree remove`/);
  });
});
