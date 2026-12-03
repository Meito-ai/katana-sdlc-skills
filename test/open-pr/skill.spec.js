import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// open-pr (MEI-226, R33 and R34), moved here from implement-issue's step 12 (MEI-219 AC6, AC7, AC15, AC16).
const { text, section } = skill('sdlc/atomic/open-pr');

describe('open-pr', () => {
  test('R33: composes the description from its inputs and fills the repo\'s PR template', () => {
    const inputs = section('Inputs');
    for (const input of ['closing-reference', 'triage-line', 'ledger', 'verification', 'design', 'base']) {
      assert.ok(inputs.includes(`**\`${input}\`**`), `no ${input} input`);
    }
    assert.match(section('Description'), /fills the repo's PR template/);
  });

  test('MEI-219 AC6: the description lists every finding not closed', () => {
    assert.match(section('Description'), /\*\*Open findings\*\*[^.]*every finding of the ledger whose verdict is `open`/);
  });

  test('MEI-219 AC7: the description carries the final report\'s evidence and gaps', () => {
    assert.match(section('Description'), /\*\*Verification\*\*[^.]*`verification`/);
    assert.match(section('Description'), /evidence[^.]*gap[^.]*reason/);
  });

  test('MEI-219 AC16: the author text is the same on every code host', () => {
    assert.match(section('Description'), /same on every code host, with or without `visual-pr`/);
  });

  test('R33: GitHub: opens or refreshes the PR, then runs visual-pr; GitLab: the merge request', () => {
    const open = section('Open');
    assert.match(open, /\*\*GitHub\*\*[^]*`gh pr create`[^.]*then run `visual-pr` with `pr` set to/);
    assert.match(open, /\*\*GitLab\*\*[^]*`glab mr create --target-branch <base>/);
    assert.match(open, /Refresh an open PR or merge request rather than opening another/);
    assert.match(section('Results'), /`done: <PR or merge request url>`/);
  });

  test('R34: another host, or a missing or failing CLI, writes the description and ends blocked', () => {
    const results = section('Results');
    assert.match(results, /`blocked: no PR on <host>`/);
    assert.match(results, /`blocked: <command> failed: <output>`/);
    assert.match(section('Outputs'), /also writes `output` when it ends `blocked` because no PR could be opened/);
  });

  test('passes visual-pr no run directory', () => {
    assert.doesNotMatch(text, /run-dir|run directory/);
  });
});
