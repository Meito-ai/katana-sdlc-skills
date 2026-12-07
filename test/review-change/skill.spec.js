import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of review-change (MEI-216, AC1-AC12; MEI-218, AC1-AC6 and AC10; MEI-225, AC3-AC8 and AC10). The ledger script's
// own spec is ledger.spec.js; the atomic contract spec (test/skills/atomic-contract.spec.js) covers AC16. MEI-231 moved
// the re-review rules, the reviewer briefs and the ledger format into sibling files.

const DIR = new URL('../../src/skills/sdlc/atomic/review-change/', import.meta.url);
const flat = (file) => readFileSync(new URL(file, DIR), 'utf8').replace(/\s+/g, ' ');
const TEXT = flat('SKILL.md');
const RE_REVIEW = flat('re-review.md');
const REVIEWERS = flat('reviewers.md');
const LEDGER = flat('ledger.md');

/** The body of the `### <title>` or `## <title>` section of `text`, up to the next heading. */
function sectionOf(text, title) {
  const start = text.search(new RegExp(`#{2,3} ${title}`));
  assert.notEqual(start, -1, `no section "${title}"`);
  const rest = text.slice(start + title.length + 4);
  const next = rest.search(/ #{2,3} /);
  return next === -1 ? rest : rest.slice(0, next);
}

const section = (title) => sectionOf(TEXT, title);

describe('review-change reviews on four axes', () => {
  test('AC1: one fresh-context sub-agent per axis, started together', () => {
    const step = section('3. Review');
    assert.match(step, /Start one sub-agent per axis, all in the same turn[^.]*each with a fresh context/);
    for (const axis of ['Spec', 'Standards', 'Correctness', 'Security']) {
      assert.match(step, new RegExp(`\\*\\*${axis} reviewer\\.\\*\\*`));
    }
  });

  test('AC2: the axes are reported side by side, unranked', () => {
    const step = section('7. Report');
    assert.match(step, /four axes \*\*side by side\*\*/);
    assert.match(step, /with no ranking or winner across axes/);
  });

  test('each reviewer reads only its own axis\'s brief from reviewers.md', () => {
    assert.match(section('3. Review'), /`<skill-dir>\/reviewers\.md` \(`<skill-dir>` is the directory holding this `SKILL\.md`\) with its axis's heading/);
    for (const axis of ['Spec', 'Standards', 'Correctness', 'Security']) assert.match(REVIEWERS, new RegExp(`## ${axis} `));
  });

  test('AC3: the Standards reviewer checks accepted ADRs and those proposed on the branch as standards', () => {
    assert.match(sectionOf(REVIEWERS, 'Standards'), /The accepted ADRs, and those proposed on the branch, are standards/);
  });

  test('the smell baseline is a set of judgement calls that a repo standard overrides', () => {
    const step = sectionOf(REVIEWERS, 'Standards');
    assert.match(step, /a documented repo standard always wins/);
    assert.match(step, /each smell is a judgement call/);
    assert.match(step, /\*\*Shotgun Surgery\*\*/);
  });
});

describe('review-change guards', () => {
  test('AC4: blocks when the harness cannot start sub-agents, and never reviews in its own context', () => {
    const step = section('1. Preconditions');
    assert.match(step, /cannot start sub-agents: `blocked: needs sub-agents`/);
    assert.match(step, /never falls back to reviewing in its own context/);
  });

  test('AC5: every reviewer and validator is told never to call a review or start further agents', () => {
    assert.match(
      section('3. Review'),
      /Every reviewer and every validator is told, verbatim:\*\* "Never call a review[^"]*never start further agents/,
    );
    assert.match(section('4. Validate'), /each told the rule above/);
  });

  test('AC10: blocks when the verification report is not stamped with the current commit', () => {
    const step = section('1. Preconditions');
    assert.match(step, /`blocked: verification is stale`/);
    assert.match(step, /ledger\.mjs stamp --report <verification> --commit "\$\(git rev-parse HEAD\)"/);
  });

  test('AC11: skips the Spec axis, saying why, when no spec is passed', () => {
    const step = section('2. Gather');
    assert.match(step, /neither `issue` nor `prd` was passed, the \*\*Spec axis is skipped\*\*/);
    assert.match(step, /`Spec: skipped, no spec was passed`/);
  });
});

describe('review-change findings', () => {
  test('AC6: a finding is reported only after a fresh-context validator confirmed it', () => {
    const step = section('4. Validate');
    assert.match(step, /one validator per candidate finding[^.]*each with a fresh context/);
    assert.match(step, /file at `HEAD`/);
    assert.match(step, /the spec line or rule it cites/);
    assert.match(step, /A finding is reported only when its validator confirmed it/);
  });

  test('AC7: drops style and cleanup findings unless a documented standard requires them', () => {
    const step = section('5. Triage');
    assert.match(step, /only about style, naming, formatting, structure or cleanup is dropped, unless a documented standard/);
  });

  test('AC8: labels Important, Nit or Pre-existing and keeps at most five Nits', () => {
    const step = section('5. Triage');
    for (const severity of ['Important', 'Nit', 'Pre-existing']) assert.match(step, new RegExp(`\`${severity}\``));
    assert.match(step, /keep the five most useful `Nit`s and drop the rest/);
  });

  test('AC9: marks a finding decision-needed when the criteria, ADRs and standards do not settle its fix', () => {
    const step = section('5. Triage');
    assert.match(step, /Mark decision-needed\*\* when its fix needs a choice that the issue's acceptance criteria, the accepted ADRs and the standards do not settle/);
    assert.match(section('Results'), /`decision needed`: none/);
  });
});

describe('review-change ledger', () => {
  test('AC12: writes the ledger to its output, one fixed block per finding, through the script', () => {
    const step = section('6. Ledger');
    assert.match(step, /ledger\.mjs render --output <output> <<'JSON'/);
    assert.match(step, /ledger\.mjs parse --input <output>/);
    assert.match(LEDGER, /one fixed block per finding/);
    assert.match(section('6. Ledger'), /\[ledger\.md\]\(ledger\.md\)/);
  });

  test('a ledger the script rejects is fixed and rendered again', () => {
    assert.match(section('6. Ledger'), /when it fails, fix the finding\s?it names and run it again/);
  });

  test('a new finding leaves the implementer\'s columns blank', () => {
    assert.match(section('6. Ledger'), /`status: none`, an empty `reason`, `verdict: open` and `round: 1`/);
  });
});

describe('review-change re-review (MEI-218)', () => {
  test('MEI-231 AC1: the re-review rules are read only when since is passed', () => {
    assert.match(TEXT, /When `since` is passed, read \[re-review\.md\]\(re-review\.md\)/);
    assert.match(RE_REVIEW, /^# Re-review Read when `since` is passed\./);
  });

  test('AC1: with since, reviews only the changes after it, plus the ledger', () => {
    assert.match(sectionOf(RE_REVIEW, '3. Review'), /Reviewers read `git diff <since>\.\.HEAD` and the ledger/);
    assert.match(sectionOf(RE_REVIEW, '2. Gather'), /The diff command is `git diff <since>\.\.HEAD`/);
  });

  test('AC2: with since, never reports a finding already in the ledger', () => {
    assert.match(sectionOf(RE_REVIEW, '3. Review'), /A finding already in the ledger, open or closed, stands as the ledger has it: this round reports only findings the ledger does not hold/);
    assert.match(sectionOf(RE_REVIEW, '4. Validate'), /restates a finding already in the ledger[^.]*dropped/);
  });

  test('AC3: with since, names the class of a bug rather than one line', () => {
    assert.match(RE_REVIEW, /names the \*class\* of a bug, not one line of it/);
  });

  test('AC4: a fixed finding closes only if the diff shows the fix', () => {
    assert.match(sectionOf(RE_REVIEW, '4. Validate'), /`fixed`: closed only if the diff since `since` shows the fix/);
  });

  test('AC5: an answered finding closes only if the validator accepts the reason', () => {
    assert.match(sectionOf(RE_REVIEW, '4. Validate'), /`answered`: closed only if the validator accepts the `Reason`/);
  });

  test('AC6: a finding with no status stays open', () => {
    assert.match(sectionOf(RE_REVIEW, '4. Validate'), /`none`: stays open/);
  });

  test('AC10: blocks with "since is not in history" when since is not an ancestor of HEAD', () => {
    assert.match(section('1. Preconditions'), /`since` was passed: the two checks of \[re-review\.md\]\(re-review\.md\), in its order/);
    const step = sectionOf(RE_REVIEW, '1. Preconditions');
    assert.match(step, /git merge-base --is-ancestor <since> HEAD` fails[^.]*: `blocked: since is not in history`/);
    assert.match(step, /`ledger\.mjs parse` rejects the `ledger`: `blocked: malformed ledger`/);
    assert.match(section('Results'), /`since is not in history`/);
  });

  test('the ledger is checked against the previous one before it is written, so a review round cannot rewrite the implementer\'s columns', () => {
    const step = sectionOf(RE_REVIEW, '6. Ledger');
    assert.match(step, /ledger\.mjs render --output <output> --before <ledger> <<'JSON'/);
    assert.match(step, /refuses to write `output` when this round changed a column a review does not own/);
    assert.match(TEXT, /\*\*`ledger`\*\* \(optional, but `since` needs it\)/);
  });
});

describe('review-change gives a ledger a stage can route on (MEI-248)', () => {
  test('AC1: the ledger opens with the outcome line, under the marker', () => {
    assert.match(LEDGER, /<!-- katana:review-ledger:v1 --> Outcome: accepted \| revision needed \| decision needed ## F1/);
    assert.match(LEDGER, /`decision needed` when an open finding is marked `Decision needed: yes`, otherwise `revision needed` when an open `Important` finding remains, otherwise `accepted`/);
    assert.match(section('Results'), /Route on its `Outcome:` line/);
  });

  test('AC2: an outcome that disagrees with the findings is `blocked: malformed ledger`', () => {
    assert.match(section('Results'), /`malformed ledger`[^.]*`Outcome:` line disagrees with its findings/);
    assert.match(sectionOf(RE_REVIEW, '1. Preconditions'), /rejects a malformed block, and an `Outcome:` line that disagrees with the findings/);
  });

  test('AC3: a ledger written before the outcome line is accepted', () => {
    assert.match(LEDGER, /a ledger written before the line existed has none, and `parse` accepts it/);
  });
});

describe('review-change credits', () => {
  test('keeps the licence file of each upstream it adapts, and says the material was changed', () => {
    for (const file of ['LICENSE-mattpocock-skills', 'LICENSE-anthropic-code-review', 'LICENSE-anthropic-security-review']) {
      assert.ok(existsSync(new URL(file, DIR)), `${file} is missing`);
      assert.match(TEXT, new RegExp(file));
    }
    assert.match(readFileSync(new URL('LICENSE-anthropic-code-review', DIR), 'utf8'), /Apache License\s+Version 2\.0/);
    assert.match(TEXT, /The material was changed\./);
  });
});

describe('review-change gives its ledger through a port (MEI-225)', () => {
  test('AC1: the ledger goes to the required output port, and only a missing one blocks', () => {
    assert.match(section('Outputs'), /\*\*`output`\*\* \(required\): the path the ledger is written to/);
    assert.match(section('Results'), /a required input is absent or unreadable, or no `output` was passed/);
  });

  test('AC3, AC4: writes its port only when it ends done, overwriting what is there', () => {
    const outputs = section('Outputs');
    assert.match(outputs, /Writes its ports only on `done`, overwriting any file there, and no other file\./);
  });

  test('AC5: an output that is one of its inputs is blocked', () => {
    assert.match(section('1. Preconditions'), /`output` is the path of one of the inputs[^.]*: `blocked: output overwrites <input>`/);
    assert.match(section('Results'), /`output overwrites <input>`/);
  });

  test('AC6: leaves no file between its steps: the findings go to the script on stdin', () => {
    assert.match(section('6. Ledger'), /passed to the script on stdin and are not saved to a file/);
    assert.doesNotMatch(TEXT, /findings\.json|scratch/);
  });

  test('AC8: done names the output', () => {
    assert.match(section('Results'), /`done`: `done: <output>`/);
    assert.match(section('7. Report'), /then `done: <output>`/);
  });

  test('AC10: the clean-tree check ignores the paths passed to it', () => {
    assert.match(section('1. Preconditions'), /apart from the paths passed to the skill and anything inside a passed directory: `blocked: uncommitted changes`/);
  });
});
