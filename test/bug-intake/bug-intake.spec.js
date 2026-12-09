import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { withSiblings } from '../helpers/skill-text.js';
import { describe, test } from 'node:test';

const SKILLS = new URL('../../src/skills/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');

const BUG_INTAKE = 'sdlc/flows/bug-intake/';
const skill = read(`${BUG_INTAKE}SKILL.md`);

// What triage writes and labels that intake leaves to the repo and to build-up-spec.
const REPO_WRITES = ['domain-modeling', 'GLOSSARY.md', 'docs/adr', '.out-of-scope'];
const OTHER_LABELS = ['needs-triage', 'ready-for-human', 'wontfix', 'enhancement'];
const SEVERITY_LEVELS = ['Critical', 'High', 'Medium', 'Low'];

const section = (markdown, heading) =>
  markdown.match(new RegExp(`^${heading}\\n[\\s\\S]*?(?=^#{1,${heading.indexOf(' ')}} |(?![\\s\\S]))`, 'm'))?.[0];
const tableLevels = (markdown) => [...markdown.matchAll(/^\| \*\*(\w+)\*\* \|/gm)].map((match) => match[1]);

describe('bug-intake', () => {
  test('writes no glossary, ADR or out-of-scope file', () => {
    for (const term of REPO_WRITES) assert.ok(!skill.includes(term), `SKILL.md mentions ${term}`);
  });

  test('applies only ready-for-agent, needs-info and the bug type label', () => {
    for (const label of OTHER_LABELS) assert.ok(!skill.includes(label), `SKILL.md mentions ${label}`);
    const labels = skill.match(/^2\. \*\*Labels\.\*\*[\s\S]*?(?=^3\. )/m)?.[0];
    assert.ok(labels, 'no Labels step');
    for (const label of ['`ready-for-agent`', '`needs-info`', 'label named `bug`']) {
      assert.ok(labels.includes(label), `Labels step does not name ${label}`);
    }
  });

  test('carries the licence of the triage text it reuses', () => {
    const licence = read(`${BUG_INTAKE}LICENSE-mattpocock-skills`);
    assert.match(licence, /`triage` skill of\s+https:\/\/github\.com\/mattpocock\/skills/);
    assert.match(licence, /MIT License/);
    assert.match(licence, /Copyright \(c\) 2026 Matt Pocock/);
    assert.match(skill, /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });

  test('places a bug on the Critical, High, Medium, Low severity scale of draft-issue and hands it to wsjf', () => {
    assert.deepEqual(tableLevels(read('sdlc/atomic/draft-issue/severity.md')), SEVERITY_LEVELS);
    const specify = section(skill, '## 5. Specify the fix');
    assert.match(specify, /`Severity:`/, 'step 5 writes no Severity line');
    assert.match(specify, /run `wsjf`[^.]*severity/i, 'step 5 does not hand the severity to wsjf');
    assert.ok(!specify.includes('story test'), 'step 5 still argues the story test');
  });
});

// MEI-226: the atomic skills each step runs, the run folder and the decisions file (R5 to R9, R37).
describe('bug-intake runs the atomic skills', () => {
  test('R37: each step runs its atomic skill', () => {
    for (const [heading, name] of [
      ['## 2. Restate', 'restate-input'],
      ['## 3. Survey the area', 'survey-area'],
      ['## 4. Reproduce', 'reproduce-bug'],
      ['## 5. Specify the fix', 'draft-issue'],
      ['## 5. Specify the fix', 'wsjf'],
      ['## 6. Ask the reporter', 'draft-issue'],
    ]) {
      assert.match(section(skill, heading), new RegExp(`run\\s+\`${name}\``, 'i'), `${heading} does not run ${name}`);
    }
  });

  test('R5, R12: a feature given as a bug stops on restate-input\'s blocked result', () => {
    assert.match(section(skill, '## 2. Restate'), /`blocked: not a bug`[^.]*\. Stop and point the user to `build-up-spec`/);
  });

  test('MEI-256 AC8: a decision needed from draft-issue is answered with its recommendation, provisional, and no confirm round follows', () => {
    const specify = section(skill, '## 5. Specify the fix');
    assert.match(specify, /`decision needed`: take the recommended option[^]*`<question> -> <option> \(provisional\)`[^]*run `draft-issue` again/);
    assert.ok(!/Confirm the draft/i.test(specify), 'step 5 still confirms the draft');
  });

  test('R6, R7: the run folder is temporary, outside the working tree, and removed at every end', () => {
    const folder = section(skill, '## Run folder');
    assert.match(folder, /Every port of the atomic skills this run calls is bound inside the \*\*run folder\*\*/);
    assert.match(folder, /Remove it \(`rm -rf <run>`\) at every end of the run[^.]*closing the report as a duplicate/);
  });

  test('R9: every answer a gate settles goes to the decisions file', () => {
    assert.match(section(skill, '## Bindings and routing'), /\*\*decisions file\*\*, `<run>\/decisions\.md`, holds every answer[^]*`<question> -> <answer> \(<who answered>\)`[^]*provisional/);
  });

  test('resuming reads the triage notes and the replies into the decisions file, then runs again from survey-area', () => {
    assert.match(section(skill, '## 1. Read the input'), /`## Triage notes` comments, read\s+\[resuming\.md\]\(resuming\.md\)/);
    assert.match(read(`${BUG_INTAKE}resuming.md`), /into the decisions file[^]*run the steps again from step 3/);
  });
});

// MEI-256, reshaped by MEI-263: the flow asks the reporter, and a person running it only when they are the reporter.
describe('bug-intake asks only when the bug is unclear', () => {
  const specify = section(skill, '## 5. Specify the fix');
  const inquiry = read(`${BUG_INTAKE}inquiry.md`);
  const flat = (text) => text.replace(/\s+/g, ' ');

  test('AC1: check-ready runs on the draft with decisions, area-notes and reproduction, and a clear bug publishes without a question', () => {
    assert.match(flat(specify), /Run `check-ready` with `item` set to `<run>\/draft-issue\.md`, and `decisions`, `area-notes` and `reproduction`/);
    assert.match(flat(specify), /`Spec review: not required`: step 7/);
    assert.match(section(skill, '## 7. Publish'), /Done when every write has succeeded/);
  });

  test('AC2: a required review, a placeholder or an unconfirmed behaviour goes to the reporter inquiry', () => {
    const route = flat(specify);
    for (const result of ['`Spec review: required (<reasons>)`', '`blocked: placeholder in criteria`', '`blocked: unconfirmed current behaviour`']) {
      assert.ok(route.includes(result), `step 5 does not route ${result}`);
    }
    assert.match(route, /`blocked: unconfirmed current behaviour`: step 6/);
    assert.match(flat(inquiry), /one numbered list/i);
  });

  test('AC4: insufficient detail publishes with needs-info and the triage notes', () => {
    assert.match(flat(section(skill, '## 4. Reproduce')), /`Reproduction: insufficient detail`: go to step 6/);
    assert.match(flat(section(skill, '## 7. Publish')), /`needs-info` after step 6/);
  });

  test('AC5: a Critical bug is reported first, with "fix now"', () => {
    assert.match(flat(specify), /\*\*Critical\*\* bug is reported first in the reply, with "fix now"/);
  });

  test('AC6: a duplicate gets a comment on the original, a tracker report is closed as its duplicate, and the run stops with both links', () => {
    const matches = flat(read(`${BUG_INTAKE}matches.md`));
    assert.match(matches, /\(\*\*Comment\*\*\)[^]*\(\*\*Close as duplicate\*\*\)[^]*stop, reporting the links of the original and of the closed report/i);
    assert.ok(!/refine it|link it|mark the report/i.test(matches), 'the match menu is still there');
    assert.match(matches, /Already works[^]*no stop and no write[^]*reproduction[^]*settles it/);
  });

  test('AC7: with no Backlog line a person is asked the target, and a missing label is created only on their yes', () => {
    const publish = flat(section(skill, '## 7. Publish'));
    assert.match(publish, /With no `Backlog:` line, ask for the target \(\*\*List targets\*\*\) when a person runs the flow/);
    assert.match(publish, /`missing` is left off and reported; creating it \(\*\*Labels\*\*\) waits for a person's yes/);
  });

  test('a failed reproduction goes to the inquiry', () => {
    assert.match(flat(section(skill, '## 4. Reproduce')), /`Reproduction: failed`: go to step 6/);
  });

  test('resuming no longer shows the user the updated picture', () => {
    const resuming = flat(read(`${BUG_INTAKE}resuming.md`));
    assert.ok(!/Show the user/.test(resuming));
    assert.match(resuming, /run the steps again from step 3/);
  });
});

describe('wsjf', () => {
  const wsjf = read('sdlc/atomic/wsjf/SKILL.md');

  test('scores a bug fix as an issue, from its severity', () => {
    assert.match(section(wsjf, '## What gets scored'), /\*\*bug fix\*\*/);
    // MEI-231: the type hints, the bug's among them, live in a sibling file.
    const bug = section(read('sdlc/atomic/wsjf/type-hints.md'), '## Bug');
    assert.ok(bug, 'no Bug type hint');
    assert.deepEqual(tableLevels(bug), SEVERITY_LEVELS);
  });
});

describe('build-up-spec', () => {
  test('sends a bug to bug-intake', () => {
    const refusal = read('sdlc/flows/build-up-spec/SKILL.md')
      .split('\n\n')
      .find((paragraph) => paragraph.includes('A bug (something broken) is out of'));
    assert.ok(refusal, 'no bug refusal paragraph');
    assert.match(refusal, /`bug-intake`/);
  });
});

describe('setup-katana-skills', () => {
  test('lists bug-intake at a path that holds the skill', () => {
    const row = withSiblings('setup-katana-skills')
      .split('\n')
      .find((line) => line.startsWith('| `bug-intake` |'));
    assert.ok(row, 'no bug-intake row in the skill table');
    const path = row.match(/^\| `bug-intake` \| `([^`]+)` \|/)?.[1];
    assert.equal(path, 'sdlc/flows/bug-intake');
    assert.ok(existsSync(new URL(`${path}/SKILL.md`, SKILLS)), `${path}/SKILL.md does not exist`);
  });

  test('picking bug-intake also picks the skills it needs', () => {
    const prose = withSiblings('setup-katana-skills').replace(/\s+/g, ' ');
    assert.match(prose, /Picking `bug-intake` also picks `restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `wsjf` and `check-ready`/);
  });

  test('wires bug-intake into the Katana skills block', () => {
    assert.match(read('setup-katana-skills/agents-block.md'), /^\[if bug-intake\] .*`\/bug-intake`/m);
  });
});
