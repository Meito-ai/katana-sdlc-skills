import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, test } from 'node:test';

import { read, skill } from '../helpers/skill-text.js';

// triage-request (MEI-255; R1-R12 and R31-R36 of MEI-244). The routing is prose, so these specs read
// the decision table and the output layout in the skill text.
const PATH = 'sdlc/atomic/triage-request';
const { raw, text, section } = skill(PATH);

/** The rows of the decision table, in the order the skill lists them: `{ number, when, result }`. */
function tableRows() {
  return raw
    .split('\n')
    .filter((line) => /^\|\s*\d+\s*\|/.test(line))
    .map((line) => {
      const [, number, when, result] = line.split('|').map((cell) => cell.trim());
      return { number: Number(number), when, result };
    });
}

/** The row whose number is `n`. */
const row = (n) => tableRows().find((entry) => entry.number === n);

describe('triage-request: the decision table', () => {
  test('AC8 (R34): thirteen rows, numbered in the order they are checked', () => {
    assert.deepEqual(tableRows().map((entry) => entry.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    assert.match(section('Decision table'), /first (?:row that )?match(?:es)? decides/i);
  });

  test('AC7 (R11, R31, R12): row 1 is the malformed origin, row 2 a closed item', () => {
    assert.match(row(1).result, /blocked: missing <input>/);
    assert.match(row(1).result, /blocked: origin is malformed/);
    assert.match(row(1).result, /blocked: output overwrites <input>/);
    assert.match(row(2).result, /blocked: item is closed/);
  });

  test('AC6 (R9): rows 3 and 7 end decision needed with the fixed question texts', () => {
    assert.match(row(3).result, /decision needed/);
    assert.ok(row(3).result.includes('Does the requester want an answer or a change?'));
    assert.match(row(7).result, /decision needed/);
    assert.ok(row(7).result.includes('Does this report something broken or ask for something new?'));
  });

  test('AC9 (R35, R36): an answer goal routes answer at row 4, and a change decision keeps it away', () => {
    assert.match(row(4).result, /Route: answer/);
    assert.match(section('Facts'), /`Does the requester want an answer or a change\?` .{0,40}`change`/);
    assert.match(section('Facts'), /never routes `answer`|cannot route `answer`|row 4 never matches/i);
  });

  test('AC3 (R4, R21): a candidate on the same work routes duplicate at row 5, unless decisions rules it out', () => {
    assert.match(row(5).result, /Route: duplicate/);
    assert.match(row(5).result, /Duplicate of: <candidate>/);
    assert.ok(section('Facts').includes('Is this a duplicate of <id>? -> no'));
  });

  test('AC4 (R5): behaviour already there routes a new request duplicate at row 8, naming the code', () => {
    assert.match(row(8).when, /new/);
    assert.match(row(8).result, /Route: duplicate/);
    assert.match(row(8).result, /Duplicate of: <code location>/);
  });

  test('AC4 (R6): behaviour already there routes a broken request bug at row 12, recording the match', () => {
    assert.match(row(12).result, /Route: bug/);
    assert.match(row(12).result, /match/);
    assert.match(row(13).result, /Route: feature/);
  });

  test('AC5 (R7, R8, R10, R32): readiness decides only ready, slice and an open blocker', () => {
    assert.match(row(6).when, /epic/i);
    assert.match(row(6).result, /Route: ready/);
    assert.match(row(6).result, /blocked: no open child/);
    assert.match(row(9).result, /blocked: open blocker <id>/);
    assert.match(row(10).when, /ready: issue.*ready: epic-as-issue.*ready: trivial/);
    assert.match(row(10).result, /Route: ready/);
    assert.match(row(11).when, /slice first/);
    assert.match(row(11).result, /Route: slice/);
    assert.match(text, /Only `ready: …`, `slice first`, an open blocker and `needs ui design` decide/);
  });

  test('the readiness outcomes that name a kind fall through to rows 12 and 13', () => {
    const facts = section('Facts');
    for (const outcome of ['needs spec', 'needs reproduction', 'placeholder in criteria', 'needs-info', 'unconfirmed current behaviour']) {
      assert.ok(facts.includes(outcome), `no word on ${outcome}`);
    }
  });
});

describe('triage-request: the output', () => {
  test('AC1 (R1, R2, R33): the output opens with the seven lines, in order', () => {
    const layout = section('Output layout');
    const lines = ['Route:', 'Goal:', 'Next:', 'Kind:', 'Duplicate of:', 'Readiness:', 'Tracker search:'];
    const at = lines.map((line) => layout.indexOf(`${line} `));
    assert.ok(at.every((index) => index !== -1), `a line is missing: ${at}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at);
    assert.match(layout, /Route: <answer \| bug \| feature \| slice \| ready \| duplicate>/);
    assert.match(layout, /Goal: <answer \| change>/);
    assert.match(layout, /Next: <spec \| implement \| none>/);
    assert.match(layout, /Kind: <bug \| idea \| none>/);
  });

  test('AC1 (R2, R33): Goal, Next and Kind follow from the route', () => {
    const layout = section('Output layout');
    assert.match(layout, /`ready` gives `implement`/);
    assert.match(layout, /`bug`, `feature` and `slice` give `spec`/);
    assert.match(layout, /`answer` and `duplicate` give `none`/);
    assert.match(layout, /`bug` gives `bug`, `feature` gives `idea`/);
    assert.match(layout, /`answer` gives `answer`/);
  });

  test('AC7 (R12): without candidates, the output says no tracker search was done', () => {
    assert.match(section('Output layout'), /Tracker search: <N candidates judged \| not done>/);
    assert.match(section('Output layout'), /`not done` when `candidates` was not passed/);
  });

  test('AC8 (R34): the evidence names the table row that decided', () => {
    assert.match(section('Output layout'), /- Rule <n>: <why it matched>/);
    assert.match(section('Output layout'), /`Rule <n>`\*\* names the (?:decision )?table row that decided/);
  });

  test('AC1: the route is written only when the skill ends done', () => {
    assert.match(section('Results'), /`done`: `done: <output>`.*opens with the `Route:` line/);
  });
});

describe('triage-request: results and inputs', () => {
  test('AC6 (R9): the decision needed block carries Options, Recommendation, then the question', () => {
    const results = section('Results');
    assert.ok(raw.includes('Options: answer | change'));
    assert.ok(raw.includes('Options: bug | feature'));
    assert.match(results, /`decision needed`/);
    assert.match(raw, /Recommendation: .+\n\s*decision needed: Does the requester want an answer or a change\?/);
  });

  test('AC6: the recommendations and tie-breaks are fixed', () => {
    const questions = section('Questions');
    assert.match(questions, /On a tie: `change`/);
    assert.match(questions, /On a tie: `bug` for a `report`, otherwise `feature`/);
  });

  test('AC7 (R11): the blocked results are listed', () => {
    const results = section('Results');
    for (const reason of ['origin is malformed', 'item is closed', 'no open child', 'open blocker <id>', 'missing <input>', 'output overwrites <input>']) {
      assert.ok(results.includes(reason), `Results lacks ${reason}`);
    }
  });

  test('the inputs: input and origin required; candidates, readiness, area-notes and decisions optional', () => {
    const inputs = section('Inputs');
    for (const name of ['input', 'origin']) assert.match(inputs, new RegExp(`\\*\\*\`${name}\`\\*\\* \\(required\\)`));
    for (const name of ['candidates', 'readiness', 'area-notes', 'decisions']) {
      assert.match(inputs, new RegExp(`\\*\\*\`${name}\`\\*\\* \\(optional\\)`));
    }
    for (const value of ['`text`', '`report`', '`tracker`']) assert.ok(inputs.includes(value), `origin lacks ${value}`);
  });

  test('AC9 (R36): decisions replaces the agent\'s own judgment, the last line for a question holding', () => {
    assert.match(section('Inputs'), /last (?:one|line) holds/);
    assert.match(section('Facts'), /decisions.{0,80}replaces? the agent's own judgment/);
  });

  test('AC2 (R3): a report is broken, unless it asks for a change', () => {
    assert.match(section('Facts'), /A `report` is broken, unless the report itself asks for a change/);
    assert.match(section('Facts'), /A `report` is always `change`/);
  });

  test('AC9 (R35): a question that describes behaviour failing is a change of kind broken', () => {
    assert.match(section('Facts'), /a question that describes behaviour failing is goal `change` and kind `broken`/i);
  });
});

describe('triage-request: credit and shipping', () => {
  test('AC11: adapted from mattpocock/skills\' triage, with its licence beside the skill', () => {
    assert.ok(exists('LICENSE-mattpocock-skills'));
    assert.match(read(`${PATH}/SKILL.md`), /adapted-from: "https:\/\/github\.com\/mattpocock\/skills\/tree\/[^"]*\/skills\/engineering\/triage"/);
    assert.match(read(`${PATH}/SKILL.md`), /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });
});

function exists(file) {
  return existsSync(new URL(`../../src/skills/${PATH}/${file}`, import.meta.url));
}
