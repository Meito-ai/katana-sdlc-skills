import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// implement-issue's verify -> review -> address loop is prose the agent follows. These checks keep each
// rule of MEI-219 in the step that applies it.

const SKILL_DIR = new URL('../../src/skills/sdlc/flows/implement-issue/', import.meta.url);
const SKILL = readFileSync(new URL('SKILL.md', SKILL_DIR), 'utf8');

const flat = (text) => text.replace(/\s+/g, ' ');

/** A `## <title>` section of the SKILL.md, up to the next `## ` heading, whitespace collapsed. */
function section(title) {
  const start = SKILL.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" section`);
  const end = SKILL.indexOf('\n## ', start + 1);
  return flat(SKILL.slice(start, end === -1 ? undefined : end));
}

const ATOMIC = ['verify-change', 'review-change', 'address-findings'];

// MEI-226 R35: the step each atomic skill replaces.
const CALLS = [
  ['2. Check it is ready', 'check-ready'],
  ['5. Triage the design', 'triage-design'],
  ['6. Settle the design', 'draft-design'],
  ['7. Record the ADRs', 'record-adrs'],
  ['8. Build', 'build-issue'],
  ['9. Bring the docs up to date', 'update-docs'],
  ['12. Open the PR', 'open-pr'],
];

describe('requirements', () => {
  const requirements = section('Requirements');

  test('AC11: does not require Pocock\'s code-review', () => {
    const lines = (text) => text.split('\n').filter((line) => line.includes('code-review'));
    assert.deepEqual(lines(SKILL), [], 'SKILL.md still names code-review');
  });

  test('MEI-226 R40: declares no upstream skill of its own; build-issue and draft-design do', () => {
    assert.ok(!existsSync(new URL('apm.yml', SKILL_DIR)), 'implement-issue still has an apm.yml');
    assert.match(requirements, /invokes no upstream skill itself: `build-issue` brings `tdd` and `diagnosing-bugs`, and `draft-design` brings `codebase-design`/);
  });

  test('MEI-226 R41: checks every atomic skill it calls before step 1', () => {
    const item = requirements.split(' - ').find((entry) => entry.includes('`check-ready`'));
    for (const name of CALLS.map(([, name]) => name)) assert.ok(item.includes(`\`${name}\``), `the requirement does not name ${name}`);
    assert.match(item, /Before step 1, check that each is deployed/);
  });

  test('AC12: names the atomic skills it uses, and stops naming one that is not installed', () => {
    const item = requirements.split(' - ').find((entry) => ATOMIC.every((name) => entry.includes(`\`${name}\``)));
    assert.ok(item, 'no requirement names verify-change, review-change and address-findings together');
    assert.match(item, /deployed/);
    assert.match(item, /missing, stop and name it/);
    assert.match(item, /`\/setup-katana-skills`/);
  });
});

/** Every port binding in a section: `<port>` at `<path>`. */
const bindings = (text) => [...text.matchAll(/`(output|evidence)` at `([^`]+)`/g)].map(([, port, path]) => ({ port, path }));

describe('verify, then review', () => {
  test('AC1: the docs update, then verify-change, then review-change, then the PR', () => {
    const order = ['8. Build', '9. Bring the docs up to date', '10. Verify', '11. Review', '12. Open the PR']
      .map((title) => SKILL.indexOf(`\n## ${title}`));
    assert.ok(order.every((at) => at >= 0), 'a step is missing');
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'the steps are out of order');
  });

  test('AC1: the first verification collects evidence', () => {
    const verify = section('10. Verify');
    assert.match(verify, /`verify-change`/);
    assert.ok(bindings(verify).some(({ port }) => port === 'evidence'), 'step 10 does not turn evidence on');
  });

  test('the build no longer reviews; review is step 11\'s', () => {
    assert.doesNotMatch(section('8. Build'), /review|finding/i);
  });

  test('AC14: a blocked verify-change stops the run with its reason', () => {
    assert.match(section('10. Verify'), /`blocked: <reason>`[^.]*stop[^.]*report the reason/);
  });

  test('a failing check goes back to the build before review', () => {
    assert.match(section('10. Verify'), /failing check[^.]*step 8/);
  });
});

/** The part of a step that opens with `**<label>**`, up to the next bold-labelled paragraph. */
function part(title, label) {
  const start = SKILL.indexOf(`\n## ${title}`);
  const end = SKILL.indexOf('\n## ', start + 1);
  const text = SKILL.slice(start, end);
  const at = text.indexOf(`\n**${label}**`);
  assert.notEqual(at, -1, `step "${title}" has no "**${label}**" part`);
  const next = text.indexOf('\n\n**', at + 1);
  return flat(text.slice(at, next === -1 ? undefined : next));
}

describe('the review rounds', () => {
  const review = section('11. Review');

  test('AC1: the first review runs before any fix round', () => {
    const first = part('11. Review', 'Round 0.');
    assert.match(first, /`review-change`/);
    assert.ok(review.indexOf('`review-change`') < review.indexOf('`address-findings`'));
  });

  test('AC2: while Important findings stay open, up to three rounds of address, verify without evidence, review since', () => {
    const rounds = part('11. Review', 'Fix rounds.');
    assert.match(rounds, /While an Important finding[^.]*open[^.]*at most three/);
    const order = ['`address-findings`', '`verify-change`', '`review-change`'].map((name) => rounds.indexOf(name));
    assert.ok(order.every((at) => at >= 0), 'a round misses a skill');
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'a round runs its skills out of order');
    assert.match(rounds, /without `evidence`/);
    assert.ok(!bindings(rounds).some(({ port }) => port === 'evidence'), 'a fix round collects evidence');
    assert.match(rounds, /`since` set to the commit the previous round reviewed/);
  });

  test('a fix round passes the Checks: commands and checks the implementer changed only its columns', () => {
    const rounds = part('11. Review', 'Fix rounds.');
    assert.match(rounds, /`checks` set to the `Checks:` commands/);
    assert.match(rounds, /ledger\.mjs check --before [^ ]+ --after [^ ]+ --by implementer/);
  });

  test('AC3: when the rounds end, verify-change runs with evidence before the PR', () => {
    const final = part('11. Review', 'Final verification.');
    assert.match(final, /When the rounds end/);
    assert.match(final, /`verify-change`/);
    assert.ok(bindings(final).some(({ port }) => port === 'evidence'), 'the final verification collects no evidence');
  });

  test('AC4: Important findings open after round 3 go to the design gate as "reconsider the approach"', () => {
    const after = part('11. Review', 'Still open after round 3.');
    assert.match(after, /Important findings stay open after the third round/);
    assert.match(after, /step 6's gate as _reconsider the approach_/);
  });

  test('AC5: a decision-needed finding goes to the design gate', () => {
    const decisions = part('11. Review', 'Decision-needed findings.');
    assert.match(decisions, /marked decision-needed goes to step 6's gate/);
  });

  test('AC5: a decision built after the gate gets a fix round, so it is reviewed and the finding escalated', () => {
    const rounds = part('11. Review', 'Fix rounds.');
    assert.match(rounds, /or a decision approved at the gate has been built since the last review/);
    assert.match(part('11. Review', 'Decision-needed findings.'), /next fix round's `address-findings` records it `escalated`/);
  });

  test('AC3: the final verification is skipped only when the report already holds evidence at HEAD', () => {
    assert.match(part('11. Review', 'Final verification.'), /Skip it only when `<run>\/verification\.md` already holds evidence and is stamped with `HEAD`/);
  });

  test('a failing check in a round goes back to the build, and the round\'s review covers the fix', () => {
    assert.match(review, /failing check goes back to step 8[^.]*round's `review-change` then reviews the fix/);
  });

  test('each round records the commit it reviewed, so since survives a resumed session', () => {
    assert.match(part('11. Review', 'Round 0.'), /Write the commit it reviewed to `<run>\/review-0\.commit`/);
    assert.match(part('11. Review', 'Fix rounds.'), /read from `<run>\/review-<n-1>\.commit`/);
    assert.match(section('Resuming'), /`<run>\/review-<n>\.commit`/);
  });

  test('AC14: a blocked review-change stops the run with its reason', () => {
    assert.match(review, /`blocked: <reason>`[^.]*stop[^.]*report the reason/);
  });
});

describe('the atomic skills in place of the steps (MEI-226)', () => {
  for (const [title, name] of CALLS) {
    test(`R35: step ${title} runs ${name}`, () => {
      assert.match(section(title), new RegExp(`run \`${name}\``, 'i'));
    });
  }

  test('R35: a build that needs a decision goes back to the gate', () => {
    assert.match(section('8. Build'), /`decision needed`: \*\*back to the gate\*\*/);
  });

  test('R23: the formal-model question comes from draft-design and is asked once', () => {
    assert.match(section('6. Settle the design'), /`decision needed`: its one question is _generate a formal model of this design\?_ Ask the user once/);
  });

  test('steps 1 and 2 bind their ports in a pickup folder outside the working tree, removed after step 2', () => {
    assert.match(section('1. Read the input'), /\*\*pickup folder\*\*: a fresh temporary directory outside the working tree/);
    assert.match(section('2. Check it is ready'), /Remove the pickup folder when the step ends/);
  });
});

describe('the PR', () => {
  const pr = section('12. Open the PR');

  test('AC6, AC7: open-pr gets the last ledger and the final verification report', () => {
    assert.match(pr, /`ledger` to the highest `<run>\/review-<n>\.md`/);
    assert.match(pr, /`verification` to `<run>\/verification\.md`/);
  });

  test('AC15: a blocked visual-pr stops the run with its reason, leaving the PR open', () => {
    assert.match(pr, /`blocked: visual-pr: <reason>`: stop and report the reason, leaving the PR open/);
  });

  test('R34: any other blocked hands back the branch, its base and the description', () => {
    assert.match(pr, /hand back the branch, its base and the description at `<run>\/description\.md`/);
  });

  test('passes visual-pr no run directory', () => {
    assert.doesNotMatch(SKILL, /run-dir|run directory/);
  });
});

describe('a trivial change', () => {
  const trivial = section('Trivial changes');

  test('AC9: verify-change without evidence, then one review-change round without the Spec axis', () => {
    assert.match(trivial, /`verify-change`[^.]*without `evidence`/);
    assert.ok(!bindings(trivial).some(({ port }) => port === 'evidence'), 'the trivial path collects evidence');
    assert.match(trivial, /one round of `review-change`[^.]*without `issue` or `prd`[^.]*Spec axis/);
    assert.ok(!trivial.includes('`address-findings`'), 'the trivial path runs a fix round');
  });

  test('AC10: an Important finding left open stops the run, naming /build-up-spec or /bug-intake', () => {
    assert.match(trivial, /Important finding[^.]*open[^.]*stop and name `\/build-up-spec` or `\/bug-intake`/);
  });
});

describe('the README', () => {
  const README = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const row = README.split('\n').find((line) => line.startsWith('| [`implement-issue`]'));
  const start = README.indexOf('subgraph impl [implement-issue]');
  const diagram = README.slice(start, README.indexOf('\n  end', start));

  test('AC20: the row and the diagram name the atomic skills in place of code-review', () => {
    for (const [where, text] of [['row', row], ['diagram', diagram]]) {
      assert.ok(text && !text.includes('code-review'), `the ${where} still names code-review`);
      for (const name of ATOMIC) assert.ok(text.includes(name), `the ${where} does not name ${name}`);
    }
  });

  test('AC20: the diagram wires the atomic skills into the flow, not as loose nodes', () => {
    for (const name of ATOMIC) {
      const node = diagram.match(new RegExp(`(\\w+)\\[${name}(?:\\]|,)`))?.[1];
      assert.ok(node, `no ${name} node`);
      assert.match(diagram, new RegExp(`(-->|-\\.->)[^\\n]*\\b${node}\\b|\\b${node}\\b[^\\n]*(-->|-\\.->)`), `${name} has no edge`);
    }
  });
});

describe('the run folder', () => {
  const runState = section('Run folder');

  test('AC8: the run folder is <git-dir>/katana/<branch>/, from git rev-parse --git-dir', () => {
    assert.match(runState, /`<run>` is `<git-dir>\/katana\/<branch>\/`/);
    assert.match(runState, /`git rev-parse --path-format=absolute --git-dir`/);
  });

  test('AC8: every port the run binds is inside the run folder', () => {
    for (const title of ['10. Verify', '11. Review', 'Trivial changes']) {
      const found = bindings(section(title));
      assert.ok(found.length > 0, `${title} binds no port`);
      for (const { port, path } of found) assert.match(path, /^<run>\//, `${title} binds ${port} outside <run>: ${path}`);
    }
  });

  test('AC17: no port is bound inside the working tree, so git status never shows one', () => {
    assert.match(runState, /Bind every port there, outside the working tree/);
    assert.match(runState, /`git status` does not show it/);
  });

  test('a plain clone keeps issues apart by branch, and branch-shutdown removes the folder', () => {
    assert.match(runState, /plain clone[^.]*one `\.git`/);
    assert.match(runState, /`branch-shutdown` removes/);
  });
});
