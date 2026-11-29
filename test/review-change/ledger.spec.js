import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

import {
  checkStamp,
  LEDGER_MARKER,
  parseLedger,
  renderLedger,
} from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

// review-change's ledger script (MEI-216, AC13-AC15).

const CLI = new URL('../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs', import.meta.url).pathname;
const run = promisify(execFile);

const FINDINGS = [
  {
    id: 'F1',
    axis: 'Correctness',
    severity: 'Important',
    decisionNeeded: false,
    location: 'src/a.js:12',
    summary: 'Off-by-one drops the last item.',
    evidence: 'Loop runs `i < items.length - 1`, so items[items.length - 1] is never read.',
    status: 'none',
    reason: '',
    verdict: 'open',
    round: 1,
  },
  {
    id: 'F2',
    axis: 'Spec',
    severity: 'Nit',
    decisionNeeded: true,
    location: 'src/b.js:3-9',
    summary: 'AC4 leaves the retry limit open.',
    evidence: 'AC4: "retries on failure" gives no limit; the diff retries forever.',
    status: 'answered',
    reason: 'The limit is set by the caller.',
    verdict: 'closed',
    round: 2,
  },
];

describe('renderLedger / parseLedger', () => {
  test('AC13: parsing a rendered ledger returns the same findings', () => {
    const markdown = renderLedger(FINDINGS);
    assert.ok(markdown.includes(LEDGER_MARKER));
    assert.deepEqual(parseLedger(markdown), FINDINGS);
  });

  test('AC13: an empty ledger round-trips', () => {
    assert.deepEqual(parseLedger(renderLedger([])), []);
  });

  test('AC13: one fixed block per finding, in the order given', () => {
    const markdown = renderLedger(FINDINGS);
    assert.equal(markdown.match(/^## F\d+$/gm).length, 2);
    assert.match(markdown, /## F1\n- Axis: Correctness\n- Severity: Important\n- Decision needed: no\n- Location: src\/a\.js:12\n/);
  });

  test('a multi-line value is folded to one line so the block stays parseable', () => {
    const [round] = parseLedger(renderLedger([{ ...FINDINGS[0], evidence: 'line one\nline two' }]));
    assert.equal(round.evidence, 'line one line two');
  });
});

describe('malformed ledgers', () => {
  const broken = (edit) => parseLedger(edit(renderLedger(FINDINGS)));

  test('AC14: names the finding with a missing field', () => {
    assert.throws(() => broken((md) => md.replace(/- Severity: Nit\n/, '')), /F2: missing Severity/);
  });

  test('AC14: names the finding with a value off its list', () => {
    assert.throws(() => broken((md) => md.replace('- Axis: Correctness', '- Axis: Style')), /F1: Axis must be one of/);
    assert.throws(() => broken((md) => md.replace('- Status: answered', '- Status: ignored')), /F2: Status must be one of/);
    assert.throws(() => broken((md) => md.replace('- Decision needed: yes', '- Decision needed: maybe')), /F2: Decision needed must be/);
  });

  test('AC14: rejects a location without a line and a round that is not a number', () => {
    assert.throws(() => broken((md) => md.replace('src/a.js:12', 'src/a.js')), /F1: Location must be/);
    assert.throws(() => broken((md) => md.replace('- Round: 2', '- Round: two')), /F2: Round must be/);
  });

  test('AC14: rejects a duplicate ID and a block without one', () => {
    assert.throws(() => broken((md) => md.replace('## F2', '## F1')), /F1: appears twice/);
    assert.throws(() => broken((md) => md.replace('## F2', '## ')), /block 2: no ID/);
  });

  test('AC14: rejects a file without the ledger marker', () => {
    assert.throws(() => parseLedger('## F1\n- Axis: Spec\n'), /not a review ledger/);
  });

  test('AC14: rejects a field the block does not define', () => {
    assert.throws(() => broken((md) => md.replace('- Axis: Spec', '- Axis: Spec\n- Mood: tired')), /F2: unknown field Mood/);
  });

  test('AC14: rejects a line in a block that is not a field', () => {
    assert.throws(() => broken((md) => md.replace('- Axis: Spec', 'Axis Spec')), /F2: .*not a field/);
  });
});

describe('checkStamp', () => {
  const SHA = 'a'.repeat(40);

  test('AC15: passes when the report was stamped with the commit given', () => {
    assert.deepEqual(checkStamp(`# Verification report\n\nCommit: ${SHA}\nBranch: x\n`, SHA), { ok: true, reported: SHA });
  });

  test('AC15: fails when the report names another commit', () => {
    const result = checkStamp(`# Verification report\n\nCommit: ${'b'.repeat(40)}\n`, SHA);
    assert.equal(result.ok, false);
    assert.match(result.message, /stale/);
  });

  test('AC15: fails when the report has no commit line', () => {
    assert.equal(checkStamp('# Verification report\n', SHA).ok, false);
  });
});

describe('ledger.mjs CLI', () => {
  async function file(name, content) {
    const dir = await mkdtemp(join(tmpdir(), 'ledger-'));
    const path = join(dir, name);
    await writeFile(path, content);
    return path;
  }

  test('render then parse round-trips through files', async () => {
    const input = await file('findings.json', JSON.stringify(FINDINGS));
    const { stdout: markdown } = await run('node', [CLI, 'render', '--input', input]);
    const ledger = await file('ledger.md', markdown);
    const { stdout } = await run('node', [CLI, 'parse', '--input', ledger]);
    assert.deepEqual(JSON.parse(stdout), FINDINGS);
  });

  test('parse exits non-zero naming the malformed finding', async () => {
    const ledger = await file('ledger.md', renderLedger(FINDINGS).replace(/- Severity: Nit\n/, ''));
    await assert.rejects(run('node', [CLI, 'parse', '--input', ledger]), (error) => {
      assert.notEqual(error.code, 0);
      assert.match(error.stderr, /F2: missing Severity/);
      return true;
    });
  });

  test('stamp exits zero for the current commit and non-zero for another', async () => {
    const report = await file('report.md', `# Verification report\n\nCommit: ${'a'.repeat(40)}\n`);
    await run('node', [CLI, 'stamp', '--report', report, '--commit', 'a'.repeat(40)]);
    await assert.rejects(run('node', [CLI, 'stamp', '--report', report, '--commit', 'c'.repeat(40)]), (error) => {
      assert.match(error.stderr, /stale/);
      return true;
    });
  });
});
