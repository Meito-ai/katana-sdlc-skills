import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { withSiblings } from '../helpers/skill-text.js';

// MEI-263: bug-intake asks the reporter, not the person running it (R6 to R15).
const SKILLS = new URL('../../src/skills/', import.meta.url);
const BUG_INTAKE = 'sdlc/flows/bug-intake';
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const skill = flat(read(`${BUG_INTAKE}/SKILL.md`));
const inquiry = flat(read(`${BUG_INTAKE}/inquiry.md`));
const resuming = flat(read(`${BUG_INTAKE}/resuming.md`));
const everything = flat(withSiblings(BUG_INTAKE));

const step = (heading) =>
  skill.match(new RegExp(`${heading}[\\s\\S]*?(?= ## \\d\\. | ## Run folder|$)`))?.[0] ?? '';

describe('MEI-263 AC1: one reporter inquiry holds every missing fact', () => {
  test('the inquiry is one numbered list of the triage notes\' questions and every other gap', () => {
    assert.match(inquiry, /one numbered list/i);
    for (const gap of [
      /triage notes/,
      /placeholder in the criteria/,
      /unsourced expected behaviour/,
      /condition that may differ/,
      /`\(provisional\)` line/,
    ]) {
      assert.match(inquiry, gap, `the inquiry does not name ${gap}`);
    }
  });

  test('step 6 builds it, and step 5 sends an unclear draft there', () => {
    assert.match(step('## 6\\.'), /\[inquiry\.md\]\(inquiry\.md\)/);
    assert.match(step('## 5\\.'), /`Spec review: required \(<reasons>\)`[^]*step 6/);
  });
});

describe('MEI-263 AC2, AC3: with no reporter known, the person running the flow reports the bug', () => {
  test('they are asked in the conversation, round after round, until answered or told to proceed', () => {
    assert.match(inquiry, /\*\*No reporter known\*\*[^]*a person runs the flow[^]*ask the inquiry in the conversation/i);
    assert.match(inquiry, /run again from step 4/);
    assert.match(inquiry, /until[^.]*answered[^.]*tell it to proceed/i);
    assert.ok(!/two rounds/.test(everything), 'a round cap is still stated');
  });

  test('answers go to the decisions file', () => {
    assert.match(inquiry, /answers? (go|goes|are appended) to the decisions file/i);
  });

  test('told to proceed, the flow publishes the gaps as placeholders, needs-info, with the notes untagged', () => {
    assert.match(inquiry, /tell it to proceed[^]*placeholders?[^]*`needs-info`/i);
  });
});

describe('MEI-263 AC4, AC5: a known reporter is tagged, nobody else is asked', () => {
  test('AC4: the inquiry is a comment mentioning the reporter, with needs-info, and no one running the flow is asked', () => {
    assert.match(inquiry, /\*\*A known reporter\*\*[^.]*names one[^]*comment[^.]*mentioning the reporter[^]*`needs-info`[^]*[Nn]obody running the flow is asked/);
  });

  test('AC5: with nobody to ask and no reporter, the notes are posted untagged with needs-info, and the report says so', () => {
    assert.match(inquiry, /[Nn]obody runs the flow[^]*mentioning nobody[^]*`needs-info`/);
    assert.match(inquiry, /Say in the report that the notes are untagged/);
  });

  test('bug-intake does not judge who is a person, and reads no Triage owner', () => {
    assert.ok(!/Triage owner/.test(everything), 'bug-intake still names the Triage owner');
    assert.ok(!/not a person/.test(everything), 'bug-intake still judges whether the creator is a person');
  });
});

describe('MEI-263 AC6: no grilling, no preview', () => {
  test('bug-intake names no grilling and no spec gate', () => {
    assert.ok(!/grilling/i.test(everything), 'bug-intake still mentions grilling');
    assert.ok(!/spec gate/i.test(everything), 'bug-intake still mentions the spec gate');
    assert.ok(!existsSync(new URL(`${BUG_INTAKE}/spec-gate.md`, SKILLS)), 'spec-gate.md still exists');
  });

  test('bug-intake declares no upstream dependency and no requires', () => {
    assert.ok(!existsSync(new URL(`${BUG_INTAKE}/apm.yml`, SKILLS)), 'bug-intake still has an apm.yml');
    assert.ok(!/^\s+requires:/m.test(read(`${BUG_INTAKE}/SKILL.md`)), 'the frontmatter still has requires');
  });

  test('step 7 publishes without a preview', () => {
    assert.ok(!/preview/i.test(step('## 7\\.')), 'step 7 still previews');
  });

  test('setup-katana-skills lists no grilling for bug-intake', () => {
    const row = read('setup-katana-skills/skills.md').split('\n').find((line) => line.startsWith('| `bug-intake` |'));
    assert.ok(row && !row.includes('grilling'), 'the skill table still lists grilling for bug-intake');
    const pins = flat(read('setup-katana-skills/upstream-pins.md'));
    assert.ok(!/`bug-intake` declares/.test(pins), 'upstream-pins.md still says bug-intake declares an upstream');
  });
});

describe('MEI-263 AC7: a confirmed reproduction settles intake\'s guesses', () => {
  test('the provisional goal and kind lines get reproduce-bug as who answered', () => {
    const reproduce = step('## 4\\.');
    assert.match(reproduce, /`Reproduction: confirmed`[^]*`Does the requester want an answer or a change\?`[^]*`Does this report something broken or ask for something new\?`/);
    assert.match(reproduce, /`\(provisional\)` to `\(reproduce-bug\)`/);
  });
});

describe('MEI-263 AC8: a failed reproduction always asks', () => {
  test('failed goes to the inquiry, and no pick to stop is offered', () => {
    assert.match(step('## 4\\.'), /`Reproduction: failed`: go to step 6/);
    assert.match(flat(read(`${BUG_INTAKE}/unconfirmed.md`)), /`failed`[^.]*asks the reporter[^.]*offers no stop/);
    assert.ok(!/_stop_/.test(everything), 'a stop pick is still offered');
  });
});

describe('MEI-263 AC9: a resume with no reply stays quiet', () => {
  test('no comment after the latest notes but the factory\'s own ends blocked: no reply yet, posting nothing', () => {
    assert.match(resuming, /no comment after the latest[^.]*triage notes[^.]*factory's own[^.]*`blocked: no reply yet`[^.]*posts? nothing/i);
    assert.match(step('## 1\\.'), /resuming\.md/);
  });
});

describe('MEI-263 AC10: the Backlog line and the hand-off', () => {
  test('no Backlog line and nobody running it ends blocked: no Backlog line', () => {
    assert.match(step('## 7\\.'), /no `Backlog:` line[^.]*no person runs[^.]*`blocked: no Backlog line`/i);
  });

  test('a confirmed bug published ready-for-agent ends with /implement-issue <id>', () => {
    assert.match(step('## 7\\.'), /`\/implement-issue <id>`/);
  });
});

describe('MEI-263 AC11: the budget', () => {
  test('the body fits the 1,500-word flow budget', () => {
    const body = read(`${BUG_INTAKE}/SKILL.md`).replace(/^---[\s\S]*?\n---\n/, '');
    const words = body.split(/\s+/).filter(Boolean).length;
    assert.ok(words <= 1500, `SKILL.md body is ${words} words`);
  });

  test('the README flow shows the reporter inquiry where the spec gate was', () => {
    const readme = read('../../README.md');
    const diagram = readme.match(/subgraph bug \[bug-intake\][\s\S]*?\n  end\n/)?.[0];
    assert.ok(diagram, 'no bug-intake subgraph');
    assert.match(diagram, /Reporter inquiry/);
    assert.ok(!/Spec gate|grilling/.test(diagram), 'the bug-intake subgraph still draws the spec gate');
    assert.ok(!/Installs `grilling`[^.]*Needs `restate-input`/.test(readme), 'the README still says bug-intake installs grilling');
  });
});
