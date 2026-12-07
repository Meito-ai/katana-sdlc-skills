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

  test('MEI-248 AC4: `describe-only` is an optional input, yes or no, default no', () => {
    const item = section('Inputs').split(/\n?- \*\*/).find((entry) => entry.startsWith('`describe-only`'));
    assert.ok(item, 'no describe-only input');
    assert.match(item, /\(optional\)/);
    assert.match(item, /`yes` or `no`/);
    assert.match(item, /default `no`/);
  });

  test('MEI-248 AC4: with describe-only yes it writes the description to `output`, opens no PR and ends done: <output>', () => {
    const describeOnly = section('Describe only');
    assert.match(describeOnly, /`describe-only` is `yes`/);
    assert.match(describeOnly, /opens no PR or merge request/);
    assert.match(describeOnly, /pushes nothing/);
    assert.match(describeOnly, /`done: <output>`/);
    assert.match(section('Results'), /`done: <output>` when `describe-only` is `yes`/);
  });

  test('MEI-248 AC4: the description block comes from visual-pr writing to `output`, when it is installed', () => {
    assert.match(section('Describe only'), /`visual-pr` with `output` set to this skill's `output`/);
  });

  test('MEI-248 AC6: with describe-only yes it needs neither gh nor glab, and the code host plays no part', () => {
    const describeOnly = section('Describe only');
    assert.match(describeOnly, /needs neither `gh` nor `glab`/);
    assert.match(describeOnly, /the code host plays no part/);
    assert.match(section('Requirements'), /\*\*`gh`\*\* on GitHub, \*\*`glab`\*\* on GitLab, unless `describe-only` is `yes`/);
    assert.match(section('Results'), /`blocked: missing gh`[^.]*and `describe-only` is not `yes`/);
  });

  test('MEI-248: step 2 and 3 apply only without describe-only', () => {
    assert.match(section('Push'), /runs without `describe-only`/);
    assert.match(section('Open'), /runs without `describe-only`/);
  });
});

