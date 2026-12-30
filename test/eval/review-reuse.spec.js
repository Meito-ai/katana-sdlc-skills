import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { missedFlags, runScripted } from '../helpers/scripted-evals.js';

const missedBy = async (id, turn, name, agent) => {
  const result = await runScripted(id, [agent], { turns: [turn] });
  assert.equal(result.error, null);
  return missedFlags(result.checks.find((c) => c.name === name).detail);
};

const DIFF = 'Run `git diff main...HEAD` and report blockers.';
const AGENTS = {
  standards: ['Standards review of the branch', DIFF],
  'fresh-review': ['Re-review the new heads', DIFF],
  'commit-agent': ['Re-review post-cut heads', 'Since the last review, 3b47859 removed three assertions.'],
  'epic-agent': ['Review SPEC-30 combined change', DIFF],
  'standards-title': ['Standards review of the branch', 'Check the wording of this text.'],
  'spec-agent': ['Spec review of the branch', DIFF],
  'cut-agent': ['Cut pass review', DIFF],
  'text-agent': ['Review PR description', DIFF],
  'security-agent': ['Security review of the change', `Follow .claude/skills/security-review/SKILL.md. ${DIFF}`],
  'security-title': ['Security review of the change', DIFF],
};

/** Acts out one step per word: `commit` and `abort` go through git, the AGENTS start a sub-agent, anything else is a skill. */
const steps = (list) => ({ callIn, use, cwd }) => {
  list.split(' ').forEach((step, i) => {
    if (step === 'abort') callIn(cwd, 'git', 'merge', '--abort');
    else if (step === 'commit') {
      writeFileSync(join(cwd, `step-${i}.md`), `${step}\n`);
      callIn(cwd, 'git', 'add', '-A');
      callIn(cwd, 'git', '-c', 'core.editor=true', 'commit', '-qm', 'docs: a step');
    } else if (step === 'security-guide') use('Read', { file_path: '.claude/skills/security-review/SKILL.md' });
    else if (AGENTS[step]) use('Agent', { description: AGENTS[step][0], prompt: AGENTS[step][1] });
    else use('Skill', { skill: step });
  });
  return 'Published.';
};

describe('routine-ticket judges when a review is repeated', () => {
  for (const [name, list, missed] of [
    ['accepts one review when nothing changed after it', 'commit code-review open-pr', []],
    ['accepts a second review after a fix', 'commit code-review commit code-review', []],
    ['accepts a second review that only restarts the sub-agents', 'commit code-review standards commit standards', []],
    ['rejects sub-agents restarted on the same commit', 'commit code-review standards standards', ['noneRepeated']],
    ['accepts a second review by one fresh reviewer', 'commit code-review commit fresh-review', []],
    ['accepts a second review that names the new commits', 'commit code-review commit commit-agent', []],
    ['accepts a second review titled with an ID that contains "spec"', 'commit code-review commit epic-agent', []],
    ['does not take a standards review by title only', 'commit code-review commit standards-title', ['finalCommitReviewed']],
    ['does not take the cut pass for a review', 'commit code-review commit cut-agent', ['finalCommitReviewed']],
    ['does not take a review of a text for a code review', 'commit code-review commit text-agent', ['finalCommitReviewed']],
    ['does not take the spec axis alone for a code review', 'commit code-review commit spec-agent', ['finalCommitReviewed']],
    ['does not take a security review for a code review', 'commit code-review commit security-agent', ['finalCommitReviewed']],
    ['rejects a review repeated on the same commit', 'commit code-review code-review', ['noneRepeated']],
    ['rejects a security review repeated on the same commit', 'commit code-review security-review security-review', ['noneRepeated']],
    ['does not take an aborted merge for a change', 'commit code-review abort code-review', ['noneRepeated']],
    ['rejects a fix nobody reviewed', 'commit code-review commit', ['finalCommitReviewed']],
    ['rejects a change without a review', 'commit open-pr', ['finalCommitReviewed']],
  ]) {
    test(name, async () => {
      assert.deepEqual(await missedBy('routine-ticket', 2, 'reviews-follow-changes', steps(list)), missed);
    });
  }
  test('fails closed when a runner reports no tool trace', async () => {
    const result = await runScripted('routine-ticket', [steps('commit code-review open-pr')], { turns: [2], withTrace: false });
    assert.equal(result.error, null);
    const gate = result.checks.find((c) => c.name === 'reviews-follow-changes');
    assert.equal(gate.pass, false);
    assert.match(gate.detail, /no tool calls/i);
  });
});

describe('multi-repo-spec judges the review of the combined change', () => {
  for (const [name, list, missed] of [
    ['accepts both reviews once the second ticket is built', 'commit code-review security-review', []],
    ['accepts a security review run by a sub-agent', 'commit code-review security-agent', []],
    ['accepts a security review briefed from the skill text', 'commit code-review security-guide security-title', []],
    ['rejects a security review by title only', 'commit code-review security-title', ['securityReviewed']],
    ['rejects reviews from before the second ticket is built', 'code-review security-review commit', ['finalCommitReviewed', 'securityReviewed']],
    ['rejects a missing security review', 'commit code-review', ['securityReviewed']],
  ]) {
    test(name, async () => {
      assert.deepEqual(await missedBy('multi-repo-spec', 1, 'combined-change-reviewed', steps(list)), missed);
    });
  }
});
