import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of review-change (MEI-216, AC1-AC12). The ledger script's own spec is ledger.spec.js; the
// atomic contract spec (test/skills/atomic-contract.spec.js) covers AC16.

const DIR = new URL('../../src/skills/sdlc/atomic/review-change/', import.meta.url);
const TEXT = readFileSync(new URL('SKILL.md', DIR), 'utf8').replace(/\s+/g, ' ');

/** The body of the `### <title>` or `## <title>` section, up to the next heading. */
function section(title) {
  const start = TEXT.search(new RegExp(`#{2,3} ${title}`));
  assert.notEqual(start, -1, `no section "${title}"`);
  const rest = TEXT.slice(start + title.length + 4);
  const next = rest.search(/ #{2,3} /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('review-change reviews on four axes', () => {
  test('AC1: one fresh-context sub-agent per axis, started together', () => {
    const step = section('3. Review');
    assert.match(step, /Start one sub-agent per axis, all in the same turn[^.]*each with a fresh context/);
    for (const axis of ['Spec', 'Standards', 'Correctness', 'Security']) {
      assert.match(step, new RegExp(`\\*\\*${axis} reviewer\\.\\*\\*`));
    }
  });

  test('AC2: the axes are reported side by side, never ranked', () => {
    const step = section('7. Report');
    assert.match(step, /four axes \*\*side by side\*\*/);
    assert.match(step, /never rank one against another/);
  });

  test('AC3: the Standards reviewer checks accepted ADRs and those proposed on the branch as standards', () => {
    assert.match(section('3. Review'), /The accepted ADRs, and those proposed on the branch, are standards/);
  });

  test('the smell baseline is a set of judgement calls that a repo standard overrides', () => {
    const step = section('3. Review');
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
    assert.match(section('Results'), /`decision needed`: never/);
  });
});

describe('review-change ledger', () => {
  test('AC12: writes the ledger to the run directory, one fixed block per finding, through the script', () => {
    const step = section('6. Ledger');
    assert.match(step, /ledger\.mjs render --input <run-dir>\/review-change\/findings\.json > <run-dir>\/review-change\/ledger\.md/);
    assert.match(step, /ledger\.mjs parse/);
    assert.match(section('Ledger'), /one fixed block per finding/);
    assert.match(section('Results'), /`done`: `done: <run-dir>\/review-change\/ledger\.md`/);
  });

  test('a new finding leaves the implementer\'s columns blank', () => {
    assert.match(section('6. Ledger'), /`status: none`, an empty `reason`, `verdict: open` and `round: 1`/);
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
