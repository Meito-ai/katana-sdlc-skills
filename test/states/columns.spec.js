import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { read, skill } from '../helpers/skill-text.js';

// MEI-265: each katana state is a column or label-only, by the team's choice at setup. A flow always sets the
// label, and moves the item to the column when the `States:` line maps its state (R28, R29, R33 to R37).
const flat = (text) => text.replace(/\s+/g, ' ');

const FLOWS = ['sdlc/flows/bug-intake', 'sdlc/flows/build-up-spec', 'sdlc/flows/slice-spec'];
const ORDER = '`wontfix`, `needs-info`, `needs-tech-design`, `needs-ui-design`, `needs-spec`, `ready`';
const moves = (path) => flat(read(`${path}/moves.md`));

describe('the move rule every write step follows', () => {
  test('the three flows carry the same moves.md', () => {
    const [first, ...rest] = FLOWS.map((path) => read(`${path}/moves.md`));
    for (const [i, copy] of rest.entries()) assert.equal(copy, first, `${FLOWS[i + 1]}/moves.md differs`);
  });

  test('AC1 (R28): a state the States: line maps moves the item, through Move an item', () => {
    assert.match(moves(FLOWS[0]), /\*\*Move an item\*\*/);
    assert.match(moves(FLOWS[0]), /`States:` line maps/);
  });

  test('AC2 (R33): the label is set whether or not the state is mapped, and kept after the move', () => {
    assert.match(moves(FLOWS[0]), /label is set whether or not the `States:` line maps its state/);
    assert.match(moves(FLOWS[0]), /stays on the item after a move/);
  });

  test('AC4 (R37): several katana labels move the item to the first mapped state, in the agreed order', () => {
    assert.ok(moves(FLOWS[0]).includes(`first one the line maps, in the order ${ORDER}`));
    assert.match(moves(FLOWS[0]), /`ready-for-agent` for `ready`/);
  });

  test('AC1: katana states are read from the labels under the names label-map gives them', () => {
    assert.match(moves(FLOWS[0]), /labels it carries, under the names `label-map` gives them/);
  });

  test('AC4: a wontfix item moves to `wontfix` alone, never back to a waiting column', () => {
    assert.match(moves(FLOWS[0]), /An item labelled `wontfix` moves to `wontfix` or nowhere/);
  });

  test('AC3 (R34): a mapped state the move cannot reach is reported with its item; an unmapped one is silent', () => {
    assert.match(moves(FLOWS[0]), /the tracker lacks that state, or no transition reaches it\)[^.]*name the item and its katana state in the report/);
    assert.match(moves(FLOWS[0]), /none of the item's states mapped, move nothing and add nothing to the report/);
  });
});

describe('AC1 (R28): each flow\'s write step moves what it labels', () => {
  const writes = {
    'sdlc/flows/bug-intake': flat(read('sdlc/flows/bug-intake/publish.md')),
    'sdlc/flows/build-up-spec': skill('sdlc/flows/build-up-spec').section('8. Preview and publish'),
    'sdlc/flows/slice-spec': skill('sdlc/flows/slice-spec').section('7. Publish'),
  };

  for (const [path, write] of Object.entries(writes)) {
    test(`${path} moves each item it writes as moves.md says`, () => {
      assert.match(write, /\[moves\.md\]\((\.\.\/[a-z-]+\/)?moves\.md\)/);
      assert.doesNotMatch(write, /leaving the state at the tracker's default/);
    });
  }

  for (const file of ['sdlc/flows/bug-intake/inquiry.md', 'sdlc/flows/build-up-spec/wontfix.md']) {
    test(`${file} always closes a wontfix item, then moves it`, () => {
      const text = flat(read(file));
      assert.match(text, /close it in the tracker's closed state, then move it as \[moves\.md\]\(moves\.md\) says/);
      assert.doesNotMatch(text, /later step's work|when that moves nothing/);
    });
  }

  test('build-up-spec moves an epic only to a design state', () => {
    assert.match(flat(read('sdlc/flows/build-up-spec/epic.md')), /Move the epic as \[moves\.md\]\(moves\.md\) says/);
    assert.match(moves(FLOWS[1]), /\*\*An epic\*\* never takes `ready-for-agent`/);
    assert.match(moves(FLOWS[1]), /`build-up-spec` moves it by `wontfix` and its design states alone, `needs-tech-design` and `needs-ui-design`/);
  });

  test('bug-intake reports an item the move left in place', () => {
    assert.match(flat(read('sdlc/flows/bug-intake/publish.md')).split('## The report')[1], /move left in place/);
  });

  test('slice-spec reports each ticket the move left in place', () => {
    assert.match(skill('sdlc/flows/slice-spec').section('7. Publish'), /move left in place/);
  });
});

describe('setup-katana-skills asks which states get a column', () => {
  const states = flat(read('setup-katana-skills/tracker.md')).match(/- \*\*States\*\* (.*?) - \*\*Triage owner\*\*/)?.[1] ?? '';

  test('AC6 (R35): it asks, for each katana state, column or label only, and maps only the columns', () => {
    assert.match(states, /for each katana state[^.]*whether it gets a column or stays a label/);
    assert.match(states, /proposing the tracker state that matches it/);
    assert.match(states, /Map only the states that get a column/);
    assert.doesNotMatch(states, /propose a mapping from each katana state it has a state for/);
  });

  test('AC7 (R36): a waiting state with a column and no `ready` column asks for one before the line is recorded', () => {
    assert.match(states, /If a waiting state \(`needs-info`, `needs-spec`, `needs-tech-design` or `needs-ui-design`\) gets a column and `ready` does not, ask for a `ready` column before recording the line/);
  });
});

describe('AC5 (R29): slice-spec moves the epic to ready after its tickets publish', () => {
  const publish = skill('sdlc/flows/slice-spec').section('7. Publish');

  test('once every ticket is published, the epic moves to `ready`', () => {
    assert.match(publish, /\*\*The epic\*\*, once every ticket is published: move it to `ready`, as \[moves\.md\]\(moves\.md\) says/);
  });

  test('whatever its labels, when the line maps `ready`, and never by taking ready-for-agent', () => {
    const rule = moves(FLOWS[2]);
    assert.match(rule, /`slice-spec` moves it to `ready` once every ticket is published, whatever its labels, when the line maps `ready`/);
    assert.match(rule, /never takes `ready-for-agent`/);
  });
});
