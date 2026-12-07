import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of visual-pr and of the flow that calls it (MEI-225, AC6, AC8, AC12, AC15). The CLI's own spec is cli.spec.js; the atomic
// contract spec (test/skills/atomic-contract.spec.js) covers the Inputs, Outputs and Results sections.

const SKILL = new URL('../../src/skills/sdlc/atomic/visual-pr/SKILL.md', import.meta.url);
const TEXT = readFileSync(SKILL, 'utf8').replace(/\s+/g, ' ');

/** The body of the `## <title>` section, up to the next one. */
function section(title) {
  const start = TEXT.search(new RegExp(`## ${title}`));
  assert.notEqual(start, -1, `no section "${title}"`);
  const rest = TEXT.slice(start + title.length + 3);
  const next = rest.search(/ ## /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('visual-pr gives no output but the PR block', () => {
  test('MEI-248 AC5: its one port is the optional `output`, a description file, and no PR is read or changed with it', () => {
    const outputs = section('Outputs');
    assert.match(outputs, /\*\*`output`\*\* \(optional\): the path of a description file/);
    assert.match(outputs, /the skill reads and changes no PR/);
    assert.match(outputs, /The stamp names local `HEAD`/);
    assert.match(section('Workflow'), /`--output <output>` when `output` was passed/);
  });

  test('MEI-248 AC5: with `output` the block goes into the file and the author text around it stays', () => {
    assert.match(section('Outputs'), /keeps every line outside the block/);
    assert.match(section('Requirements'), /With `output`, no `gh` is needed/);
  });

  test('AC12: pipes the content to the CLI on stdin, with no file between the content and the CLI', () => {
    assert.match(section('Workflow'), /node <skill-dir>\/scripts\/cli\.mjs write <<'MARKDOWN'/);
    assert.match(section('Workflow'), /passed on stdin, with no file in between/);
    assert.doesNotMatch(TEXT, /content\.md/);
  });

  test('AC8: done names the URL the job produces, and a missing content is blocked', () => {
    assert.match(section('Results'), /`done`: `done: <PR url>`/);
    assert.match(section('Results'), /with `output`, `done: <output>`/);
    assert.match(section('Results'), /`missing content`/);
  });
});
