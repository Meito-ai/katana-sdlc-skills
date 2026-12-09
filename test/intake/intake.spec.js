import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-258: `/intake` routes any request into the right flow (R16-R21, R37, R38, R40, R41).

const ROOT = new URL('../../', import.meta.url);
const FLOW = 'src/skills/sdlc/flows/intake/';
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const SKILL = flat(read(`${FLOW}SKILL.md`));
const ANSWER = flat(read(`${FLOW}answer.md`));

describe('AC1: a route hands off without asking', () => {
  test('each route names its flow or the answer step', () => {
    for (const [route, target] of [
      ['bug', '`bug-intake`'],
      ['feature', '`build-up-spec`'],
      ['slice', '`slice-spec`'],
      ['ready', '`implement-issue`'],
      ['answer', '[the answer step](answer.md)'],
    ]) {
      assert.ok(SKILL.includes(`| \`${route}\` | ${target} |`), `no ${route} -> ${target} row`);
    }
  });

  test('asks a person nothing, and answers a question with its recommendation as provisional', () => {
    assert.match(SKILL, /It asks a person nothing/);
    assert.match(SKILL, /`<question> -> <option> \(provisional\)`/);
    assert.match(SKILL, /Hand off by route, asking nothing/);
  });

  test('searches the tracker for candidates, then runs survey-area, check-ready and triage-request in order', () => {
    assert.match(SKILL, /\*\*search the tracker\*\*[^]*`<run>\/candidates\.md`/);
    assert.match(SKILL, /Run `survey-area`, then `check-ready`[^]*Run `triage-request` with `origin`, `candidates`, `readiness`, `area-notes` and `decisions`/);
  });

  test('a blocked line from check-ready is passed on as readiness, not a stop', () => {
    assert.match(SKILL, /A `blocked` line from `check-ready` is a fact about the request, not a stop: write that line to `<run>\/readiness\.md`/);
  });
});

describe('AC2: the next flow receives the run folder and reuses what still applies', () => {
  test('bug-intake, build-up-spec and slice-spec take the run folder, reusing an output only for the same inputs', () => {
    assert.match(SKILL, /`bug-intake`, `build-up-spec` and `slice-spec` take the run folder, its decisions file and area notes included[^;]*; they reuse any other output already in it only when its skill would run with the same inputs/);
  });

  test('implement-issue keeps its own run folder and starts from the item (MEI-262: slice-spec takes intake\'s)', () => {
    assert.match(SKILL, /`implement-issue` keeps its own run folder: it starts from the item/);
  });

  test('writes current.md for a tracker item, as the flows that refine it in place read', () => {
    assert.match(SKILL, /`<run>\/current\.md`, which\s+the flows that refine an item in place read/);
  });
});

describe('AC3: a duplicate gets a comment, a tracker input is closed, and the run stops', () => {
  test('comments, closes, then stops, in that order', () => {
    assert.match(SKILL, /\(\*\*Comment\*\*\)[^]*\(\*\*Close as duplicate\*\*\)[^]*Stop, reporting the links of the original and of the closed input/);
    assert.match(SKILL, /Free text and a report have nothing to close/);
  });

  test('a code location writes nothing, and the undo is a decisions line', () => {
    assert.match(SKILL, /For a code location, report it and stop: there is no item to write to/);
    assert.match(SKILL, /`Is this a duplicate of <id>\? -> no`/);
  });
});

describe('AC4: decision needed is answered provisionally and triage runs again', () => {
  test('appends the recommended option and runs triage-request again', () => {
    assert.match(SKILL, /`decision needed`:[^]*append `<question> -> <recommended option> \(provisional\)`[^]*run `triage-request` again/);
  });
});

describe('AC5: blocked reports and stops, through the routing default', () => {
  test('routes no blocked result of triage-request itself, apart from the routing loop', () => {
    const step = SKILL.slice(SKILL.indexOf('## 2. Triage the request'), SKILL.indexOf('## 3. Hand off'));
    assert.deepEqual([...step.matchAll(/`blocked: [^`]*`/g)].map(([match]) => match), ['`blocked: routing loop`']);
  });
});

describe('AC6: the answer step is read-only, cited, and ends Change needed', () => {
  test('reads code, docs, configuration and history, cites each finding', () => {
    assert.match(ANSWER, /Search and read the repo's code, docs, configuration and history/);
    assert.match(ANSWER, /Give each finding its file and line, its commit, or its URL/);
  });

  test('writes nothing and starts no other agent', () => {
    assert.match(ANSWER, /Read-only\. Write to no repo, tracker or chat, open no PR or issue, and start no other agent/);
  });

  test('ends with Change needed, yes for a change, a reproduction or more than a bounded lookup', () => {
    assert.match(ANSWER, /`Change needed: yes` or `Change needed: no`/);
    assert.match(ANSWER, /needs a change, a reproduction you cannot do\s+read-only, or more than a bounded lookup/);
  });

  test('is read only on the answer route', () => {
    assert.match(read(`${FLOW}answer.md`), /Read this when `triage-request` routes `answer`/);
    assert.match(SKILL, /\[answer\.md\]\(answer\.md\)/);
  });
});

describe('AC7: Change needed yes writes the provisional answer, adds the findings, and triages again', () => {
  test('writes the decision, adds the findings as a source, and runs triage-request again', () => {
    assert.match(
      SKILL,
      /`Change needed: yes`: append `Does the requester want an answer or a change\? -> change \(provisional\)`[^]*`## Findings`, as a source[^]*run `triage-request` again/,
    );
  });
});

describe('AC8: a routing loop stops with its question', () => {
  test('an answer step that already ran, or a question already answered, ends blocked: routing loop', () => {
    assert.match(SKILL, /if `decisions` already answers that question, stop with `blocked: routing loop`\s+and name the question/);
    assert.match(SKILL, /When `<run>\/answer\.md` exists, the step has already run: stop with `blocked: routing\s+loop`, naming `Does the requester want an answer or a change\?`/);
  });
});

describe('AC9: a missing flow stops with the line that installs it', () => {
  test('names blocked: <flow> not installed and apm install', () => {
    assert.match(SKILL, /stop with `blocked: <flow> not installed`\s+and the line that installs it, `apm install <flow>@katana`/);
  });
});

describe('AC10: frontmatter and credit', () => {
  const frontmatter = read(`${FLOW}SKILL.md`).match(/^---\n([^]*?)\n---/)[1];

  test('is user-invoked, named intake, and credits Warp with its licence file', () => {
    assert.match(frontmatter, /^name: intake$/m);
    assert.match(frontmatter, /^disable-model-invocation: true$/m);
    assert.match(frontmatter, /adapted-from: "https:\/\/github\.com\/warpdotdev\/warp-factory-examples\//);
    assert.match(frontmatter, /adapted-license: "MIT, [^"]*see LICENSE-warp-factory-examples"/);
    assert.ok(existsSync(new URL(`${FLOW}LICENSE-warp-factory-examples`, ROOT)));
    assert.match(read(`${FLOW}LICENSE-warp-factory-examples`), /MIT License/);
  });

  test('declares no upstream skill, and keeps credits out of the body', () => {
    assert.ok(!existsSync(new URL(`${FLOW}apm.yml`, ROOT)));
    assert.doesNotMatch(SKILL.replace(/^---[^]*?--- /, ''), /Warp/);
  });
});

describe('AC11: wiring', () => {
  const setup = (file) => flat(read(`src/skills/setup-katana-skills/${file}`));

  test('the root apm.yml self-references it', () => {
    assert.match(read('apm.yml'), /- \.\/src\/skills\/sdlc\/flows\/intake$/m);
  });

  test('the marketplace lists it', () => {
    assert.ok(JSON.parse(read('.claude-plugin/marketplace.json')).plugins.some((plugin) => plugin.name === 'intake'));
  });

  test('picking intake also picks the three atomic skills and the four flows', () => {
    const picks = setup('skills.md').match(/Picking `intake` also picks ([^.]*)\./)?.[1];
    assert.ok(picks, 'nothing says what picking intake picks');
    for (const name of ['triage-request', 'survey-area', 'check-ready', 'bug-intake', 'build-up-spec', 'slice-spec', 'implement-issue']) {
      assert.ok(picks.includes(`\`${name}\``), `picking intake does not pick ${name}`);
    }
  });

  test('the agents block names /intake under Backlog items', () => {
    assert.match(setup('agents-block.md'), /\[if intake\] Route any incoming request with `\/intake`\./);
    assert.match(setup('agents-block.md'), /`### Backlog items` \| `build-up-spec`, `slice-spec`, `bug-intake`, `intake`/);
  });

  test('the README lists it with the other flows, as local-only, and in both diagrams', () => {
    const readme = read('README.md');
    assert.match(readme, /^- \*\*\[`intake`\]\(\.\/src\/skills\/sdlc\/flows\/intake\)\*\*/m);
    assert.match(flat(readme), /the flows \(`intake`, `build-up-spec`/);
    const diagrams = [...readme.matchAll(/```mermaid\n([^]*?)```/g)].map(([, diagram]) => diagram);
    assert.ok(diagrams.filter((diagram) => /intake/.test(diagram)).length >= 2, 'intake is not in both diagrams');
  });
});
