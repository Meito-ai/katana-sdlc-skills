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
  test('AC1: says it has no port, because its job is the PR block', () => {
    assert.match(section('Outputs'), /None\b[^.]*PR description/);
  });

  test('AC12: pipes the content to the CLI on stdin and leaves no file', () => {
    assert.match(section('Workflow'), /node <skill-dir>\/scripts\/cli\.mjs write <<'MARKDOWN'/);
    assert.match(section('Workflow'), /never saved to a file/);
    assert.doesNotMatch(TEXT, /content\.md/);
  });

  test('AC8: done names the URL the job produces, and a missing content is blocked', () => {
    assert.match(section('Results'), /`done`: `done: <PR url>`/);
    assert.match(section('Results'), /`missing content`/);
  });
});

describe('the flow that calls visual-pr', () => {
  const caller = readFileSync(new URL('../../src/skills/sdlc/flows/implement-issue/SKILL.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');

  test('AC15: implement-issue runs visual-pr on the PR it opened and passes it no run directory', () => {
    assert.match(caller, /when `visual-pr` is installed, run `visual-pr` with `pr` set to the PR's number/);
    assert.doesNotMatch(caller, /run-dir|run directory/);
  });
});
