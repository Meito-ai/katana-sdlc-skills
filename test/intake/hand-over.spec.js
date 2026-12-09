import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-262: intake hands over cleanly (R1-R5), and slice-spec stops once (R16-R18).

const ROOT = new URL('../../', import.meta.url);
const FLOWS = 'src/skills/sdlc/flows/';
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const flow = (name, file = 'SKILL.md') => flat(read(`${FLOWS}${name}/${file}`));
/** A `## <title>` section of a flattened-or-not markdown, up to the next `## ` heading. */
const section = (markdown, title) => {
  const start = markdown.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" section`);
  const end = markdown.indexOf('\n## ', start + 1);
  return flat(markdown.slice(start, end === -1 ? undefined : end));
};

const INTAKE = flow('intake');
const SLICE = read(`${FLOWS}slice-spec/SKILL.md`);
const KIND_QUESTION = 'Does this report something broken or ask for something new?';

describe('AC1: intake\'s area notes are taken from the run folder, not surveyed again', () => {
  test('intake hands the area notes on with the run folder to all three flows', () => {
    assert.match(INTAKE, /`bug-intake`, `build-up-spec` and `slice-spec` take the run folder, its decisions file and area notes included, and run no `survey-area` of their own/);
  });

  test('bug-intake, build-up-spec and slice-spec skip survey-area when a caller\'s folder holds the notes', () => {
    const skip = /When a caller's folder holds `<run>\/survey-area\.md`, run no `survey-area`/;
    assert.match(flow('bug-intake'), skip);
    assert.match(flow('build-up-spec'), skip);
    assert.match(flat(SLICE), skip);
  });

  test('bug-intake runs survey-area with expected only standalone', () => {
    assert.match(flow('bug-intake'), /Otherwise write the restatement's expected behaviour to `<run>\/expected\.md` and run `survey-area`/);
    assert.doesNotMatch(flow('bug-intake', 'run-folder.md'), /`survey-area` runs again here/);
    assert.match(flow('bug-intake', 'run-folder.md'), /holds the area notes `intake` wrote/);
  });
});

describe('AC2: intake hands slice-spec the epic and its run folder', () => {
  test('slice-spec takes the epic\'s identifier with the folder; implement-issue keeps its own', () => {
    assert.match(INTAKE, /`slice-spec` takes the epic's identifier with it/);
    assert.match(INTAKE, /`implement-issue` keeps its own run folder: it starts from the item/);
    assert.doesNotMatch(INTAKE, /`slice-spec` and `implement-issue` keep\s+their own run folders/);
  });

  test('slice-spec takes over the folder, keeping only the notes and the decisions', () => {
    const gather = section(SLICE, '1. Gather the epic');
    assert.match(gather, /Take over the run folder `intake` or `build-up-spec` handed on, keeping its area notes and decisions file and removing every other file/);
    assert.match(flat(SLICE), /the folder `intake` or `build-up-spec` handed on/);
  });
});

describe('AC3: restate-input gets the kind from triage\'s Kind: line', () => {
  for (const [name, other] of [['bug-intake', 'build-up-spec'], ['build-up-spec', 'bug-intake']]) {
    test(`${name} binds kind to the Kind: line of a caller's folder`, () => {
      assert.match(flow(name), /`restate-input` with `kind` set to `(bug|idea)`, or the kind a caller's folder gives \(\[run-folder\.md\]\(run-folder\.md\)\)/);
      assert.match(flow(name, 'run-folder.md'), /Pass `restate-input` `kind` from the `Kind:` line of `<run>\/triage-request\.md`/);
      assert.ok(flow(name, 'run-folder.md').includes(other), `${name} does not name ${other}`);
    });
  }
});

describe('AC4: a provisional kind is corrected once and handed to the other flow', () => {
  for (const [name, other, answer] of [['bug-intake', 'build-up-spec', 'feature'], ['build-up-spec', 'bug-intake', 'bug']]) {
    test(`${name} records the corrected kind and runs ${other}`, () => {
      const text = flow(name, 'run-folder.md');
      assert.ok(text.includes(KIND_QUESTION), 'does not name the kind question');
      assert.match(text, /No line or a `\(provisional\)` line/);
      assert.ok(text.includes(`\`${KIND_QUESTION} -> ${answer} (corrected by restate-input)\``), `no corrected ${answer} line`);
      assert.match(text, new RegExp(`hand the request to \`${other}\` in this conversation, with the same run folder`));
      assert.match(text, /The flow it hands to removes the folder/);
    });
  }
});

describe('AC5: a settled kind that restate-input contradicts ends blocked', () => {
  for (const name of ['bug-intake', 'build-up-spec']) {
    test(`${name} ends blocked: kind disagrees, naming the disagreement`, () => {
      assert.match(flow(name, 'run-folder.md'), /a person settled it, or this run already corrected it: end `blocked: kind disagrees`, naming the question, its answer and the kind `restate-input` reports/);
    });
  }

  test('a standalone run still stops and points to the other flow', () => {
    assert.match(flow('bug-intake'), /`blocked: not a bug`[^.]*\. Stop and point the user to `build-up-spec`/);
    assert.match(flow('build-up-spec'), /`blocked: not a feature`[^.]*\. Stop and point the user to `bug-intake`/);
  });
});

describe('AC6: slice-spec asks once, at the breakdown', () => {
  const text = flat(SLICE);

  test('the approval is the last stop: nothing asks after it', () => {
    assert.match(section(SLICE, '4. Quiz the user'), /From here the run asks nothing/);
  });

  test('no ticket preview, no publish question, no WSJF overrides path', () => {
    assert.doesNotMatch(text, /publish all|edit N|Ask once|`overrides`|## 7\. Preview/);
    assert.match(text, /## 7\. Publish Nothing is previewed or asked\./);
  });

  test('no decisions line for a preview edit', () => {
    assert.doesNotMatch(text, /the preview's/);
  });
});

describe('AC7: a ticket with a placeholder or a provisional design choice is published needs-info and reported', () => {
  const publish = section(SLICE, '7. Publish');

  test('labels it needs-info instead of ready-for-agent', () => {
    assert.match(publish, /criteria keep a placeholder, or whose `<run>\/design-<n>\/design\.md` lists an open choice \(a provisional design choice: recommended, not settled\), is published `needs-info` instead of `ready-for-agent`/);
  });

  test('the end report lists the needs-info tickets, the grounding corrections and the WSJF ranking', () => {
    assert.match(publish, /the `needs-info` tickets, each with the placeholders or open choices that made it so/);
    assert.match(publish, /the corrections each `<run>\/report-<n>\.md` lists/);
    assert.match(publish, /the scored tickets ranked, from `<run>\/wsjf\.json`/);
  });

  test('a missing label is created without a preview', () => {
    const labels = flow('slice-spec', 'labels.md');
    assert.doesNotMatch(labels, /preview/);
    assert.match(labels, /create each missing label \(\*\*Labels\*\*\) before the first ticket/);
  });
});

describe('AC8: build-up-spec runs slice-spec on a designed epic without asking', () => {
  test('the hand-off step and epic.md say so', () => {
    assert.match(section(read(`${FLOWS}build-up-spec/SKILL.md`), '8. Preview and publish'), /An epic not labelled `needs-tech-design` goes on to `slice-spec`, without a question, as \[epic\.md\]\(epic\.md\) says/);
    const epic = flow('build-up-spec', 'epic.md');
    assert.match(epic, /An epic not labelled `needs-tech-design` goes to `slice-spec` in this conversation, without a question/);
    assert.doesNotMatch(epic, /slice it now/);
  });
});

describe('AC9: slice-spec fits the flow budget, and the README shows one slice-spec gate', () => {
  const readme = read('README.md');
  const diagram = readme.match(/<!-- sdlc-flow:start -->\s*```mermaid\n([^]*?)```/)[1];
  const slice = diagram.match(/subgraph slice \[slice-spec\]\n([^]*?)\n  end\n/)[1];

  test('the whole file is within 1,500 words', () => {
    assert.ok(SLICE.split(/\s+/).filter(Boolean).length <= 1500);
  });

  test('the diagram has the breakdown gate only, and no "slice it now?"', () => {
    assert.equal(slice.match(/\{👤/g).length, 1);
    assert.match(slice, /breakdown\{👤 Approve the breakdown\?\}/);
    assert.doesNotMatch(readme, /slice it now/);
  });

  test('the README entry names one approval', () => {
    assert.match(flat(readme), /`slice-spec`\]\(\.\/src\/skills\/sdlc\/flows\/slice-spec\)\*\*[^]*?👤 You approve the breakdown, and it publishes without asking again/);
  });
});
