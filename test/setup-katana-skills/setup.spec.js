import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// What setup-katana-skills installs for implement-issue (MEI-219): the atomic skills it calls, and
// no longer Pocock's code-review.

const SKILL = readFileSync(new URL('../../src/skills/setup-katana-skills/SKILL.md', import.meta.url), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

/** A `## <title>` step, up to the next `## ` heading, whitespace collapsed. */
function step(title) {
  const start = SKILL.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" step`);
  const end = SKILL.indexOf('\n## ', start + 1);
  return flat(SKILL.slice(start, end === -1 ? undefined : end));
}

const ROW = SKILL.split('\n').find((line) => line.startsWith('| `implement-issue` |'));
const ATOMIC = ['verify-change', 'review-change', 'address-findings'];

describe('setup-katana-skills for implement-issue', () => {
  test('AC13: picking implement-issue also picks verify-change, review-change and address-findings', () => {
    const choose = step('2. Present and choose');
    assert.match(choose, /Picking `implement-issue` also picks `verify-change`, `review-change` and `address-findings`/);
  });

  test('AC13: implement-issue\'s row says it needs the three atomic skills', () => {
    assert.ok(ROW, 'no implement-issue row');
    for (const name of ATOMIC) assert.ok(ROW.includes(`\`${name}\``), `the row does not name ${name}`);
  });

  test('AC19: code-review is no longer an upstream path implement-issue declares', () => {
    assert.ok(!ROW.includes('code-review'), 'the row still names code-review');
    const pins = flat(SKILL).match(/`implement-issue` declares `mattpocock\/skills` \(([^)]*)\)/);
    assert.ok(pins, 'the upstream pins no longer say what implement-issue declares');
    assert.doesNotMatch(pins[1], /code-review/);
    assert.match(pins[1], /`engineering\/tdd`/);
  });

  test('AC19: the union entry keeps a path the consumer already has', () => {
    assert.match(step('5. Install'), /never removes a path the entry already holds/);
  });
});
