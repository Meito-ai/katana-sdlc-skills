import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-334: track fix cycles, validate round measurements before writing completion markers,
// enforce cycle 2 and 3 recurrence reassessment, and allow up to 3 internal correction attempts
// per defect class per outer cycle with persistent attempt recovery across retries and replacement IDs.

const read = (...parts) => readFileSync(join(SKILLS_ROOT, ...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const section = (markdown, title, level = 2) => flat(sectionOf(markdown, title, level) ?? '');

const flow = read('sdlc/flows/implement-issue/SKILL.md');
const rounds = read('sdlc/flows/implement-issue/fix-rounds.md');
const resuming = read('sdlc/flows/implement-issue/resuming.md');
const publish = read('sdlc/flows/implement-issue/repos/publish.md');
const address = read('sdlc/atomic/address-findings/SKILL.md');
const attemptsDoc = read('sdlc/atomic/address-findings/attempts.md');

describe('MEI-334: round measurements and completion gate (AC1-AC3)', () => {
  const measurements = section(rounds, 'Round measurements');

  test('AC1, AC2: flow documents full round measurements, origins and stage dispatch/return times', () => {
    for (const token of [
      '`Schedule`', '`Worker limit`', '`Reviewed commits`',
      '`Verification`', '`Review`', '`Validation`', '`Fixes`',
      '`Closed IDs`', '`Remaining IDs`', '`New finding origins`',
      '`Attempts`', '`Recurrences`', '`Duration`', '`Tokens`', '`Outcome`',
      'count each retry once', 'skipped (<reason>)', 'unavailable (<reason>)',
      'initial (<ref>)', 'introduced-by-fix', 'regression-of-closed-finding',
    ]) {
      assert.ok(measurements.includes(token), `Round measurements missing ${token}`);
    }
  });

  test('AC3: single and multi-repo flows pass reports/ledgers to rounds.mjs complete and withhold on discrepancy', () => {
    const verify = section(flow, '8. Verify independently');
    assert.match(verify, /rounds\.mjs complete <run> <n> <verified-sha> --verification <run>\/verification-<n>\.md --ledger <run>\/review-change-<n>\.md --coverage <run>\/coverage-<n>\.md/);
    assert.match(verify, /--prior-ledger/);
    assert.match(verify, /withholds `round-<n>\.complete`/);
    assert.match(flat(publish), /rounds\.mjs complete <run> <n> <repo>=<head>\.\.\. --verification <run>\/integrated-<n>\.md --ledger <run>\/review-change-<n>\.md --coverage <run>\/coverage-<n>\.md/);
    assert.match(measurements, /justified `unavailable \(<reason>\)` never blocks publication/i);
  });
});

describe('MEI-334: cycle 2 and 3 reassessment gate (AC4-AC6, AC9)', () => {
  const reassess = section(rounds, 'Reassessment and stop');

  test('AC4-AC6: flow requires reassessment before cycle 2 and 3 edits, across IDs, locations and repos, and reuses on resume', () => {
    assert.match(reassess, /Before cycle 2 or 3 edits/);
    assert.match(reassess, /prior open and closed findings/);
    assert.match(reassess, /across ID, location and repo changes/);
    assert.match(reassess, /rounds\.mjs reassess <run> <n>/);
    for (const field of [
      '`Prior`', '`Current`', '`Owners`', '`Pins`', '`Root cause`',
      '`Why prior fix failed`', '`Alternatives`', '`Selected correction`',
      '`Regression cases`', '`Design retention:`', '`Materially different:`',
      '`Status: no-recurrence`', '`Status: scope-conflict`',
    ]) {
      assert.ok(reassess.includes(field), `Reassessment section missing ${field}`);
    }
    assert.match(flat(resuming), /Before cycle 2 or 3 edits.*rounds\.mjs reassess/);
    assert.match(flat(publish), /Before cycle 2 or 3 edits.*rounds\.mjs reassess/);
  });
});

describe('MEI-334: bounded 3-attempt inner loop and recovery (AC7-AC10)', () => {
  test('AC7-AC9: address-findings recovers per-class attempts, retries up to 3, requires passing final checks, and escalates exhaustion or scope conflict', () => {
    assert.match(flat(address), /`cycle`.*1.*3/);
    assert.match(flat(address), /address\.mjs attempts --ledger <ledger> --history <history> --cycle <cycle>/);
    assert.match(flat(address), /up to 3(?: attempts)? per class per outer cycle/);
    assert.match(flat(address), /even under replacement IDs/);
    assert.match(flat(address), /Never mark `fixed` unless final targeted checks pass/);
    assert.match(flat(address), /scope-conflict/);
    assert.match(flat(attemptsDoc), /Never infer unused budget/);
    assert.match(flat(attemptsDoc), /materially different/i);
    assert.match(flat(rounds), /`cycle=<n>`/);
    assert.match(flat(publish), /`cycle=<n>`/);
    assert.match(flat(publish), /share one 3-attempt class budget per cycle/i);
  });
});
