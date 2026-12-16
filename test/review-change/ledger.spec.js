import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

import {
  checkLedgerChange,
  checkStamp,
  computeOutcome,
  LEDGER_MARKER,
  parseLedger,
  readPreliminary,
  renderLedger,
} from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

// review-change's ledger script (MEI-216, AC13-AC15; MEI-218, AC7-AC9).

const CLI = new URL('../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs', import.meta.url).pathname;
const run = promisify(execFile);

// Runs the CLI with `input` on stdin; rejects with the exit code and stderr on failure.
const runWithStdin = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn('node', [CLI, ...args]);
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (code) => (code === 0 ? resolve() : reject({ code, stderr })));
    child.stdin.end(input);
  });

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

test('re-review selects only outstanding claims across the three replay rounds', async () => {
  let selectedCount = 0;
  for (const [total, closed] of [[9, 0], [10, 9], [11, 10]]) {
    const findings = Array.from({ length: total }, (_, i) => ({
      ...FINDINGS[0], id: `F${i + 1}`, verdict: i < closed ? 'closed' : 'open',
    }));
    const path = join(await mkdtemp(join(tmpdir(), 'review-selection-')), 'ledger.md');
    await writeFile(path, renderLedger(findings));
    const { stdout } = await run('node', [CLI, 'outstanding', '--input', path]);
    const selected = JSON.parse(stdout);
    assert.deepEqual(selected.map((finding) => finding.id), findings.slice(closed).map((finding) => finding.id));
    selectedCount += selected.length;
  }
  assert.equal(selectedCount, 11);
});

test('partial confirmation preserves each related location and the separate blocking claim', () => {
  const base = FINDINGS[0];
  const confirmed = [
    { ...base, id: 'F1', location: 'src/position.mjs:2', evidence: 'AC2: position substitutes for stable ID.' },
    { ...base, id: 'F2', location: 'src/grouped.mjs:7', evidence: 'AC2: group position substitutes for stable ID.' },
    { ...base, id: 'F3', axis: 'Standards', location: 'src/preview.mjs:1', evidence: 'Standards require JSDoc on exports.' },
  ];
  // A sibling candidate about preview lookup was rejected. Its independent documentation finding remains.
  const first = parseLedger(renderLedger(confirmed));
  assert.deepEqual(first, confirmed);
  const addressed = first.map((finding) => finding.id === 'F3' ? finding
    : { ...finding, status: 'fixed', reason: 'abcdef1 looks up stable IDs' });
  const settled = addressed.map((finding) => finding.id === 'F3' ? finding
    : { ...finding, verdict: 'closed', round: 2 });
  assert.equal(checkLedgerChange(first, addressed, 'implementer').ok, true);
  assert.equal(checkLedgerChange(addressed, settled, 'review').ok, true);
  const second = parseLedger(renderLedger(settled));
  assert.deepEqual(second.filter((finding) => finding.verdict === 'open'), [confirmed[2]]);
  assert.equal(computeOutcome(second), 'revision needed');
});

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

describe('the ledger outcome (MEI-248, AC1-AC3)', () => {
  const finding = (patch) => ({ ...FINDINGS[0], ...patch });
  const outcomeLine = (markdown) => /^Outcome: (.*)$/m.exec(markdown)?.[1];

  test('AC1: a ledger with an open finding that needs a decision is `decision needed`', () => {
    assert.equal(computeOutcome([finding({ decisionNeeded: true, severity: 'Nit' }), finding({ id: 'F2' })]), 'decision needed');
  });

  test('AC1: otherwise an open Important finding makes it `revision needed`', () => {
    assert.equal(computeOutcome([finding({})]), 'revision needed');
  });

  test('AC1: otherwise it is `accepted`: no findings, only closed ones, or only open Nits and Pre-existing', () => {
    assert.equal(computeOutcome([]), 'accepted');
    assert.equal(computeOutcome([finding({ verdict: 'closed', decisionNeeded: true })]), 'accepted');
    assert.equal(computeOutcome([finding({ severity: 'Nit' }), finding({ id: 'F2', severity: 'Pre-existing' })]), 'accepted');
  });

  test('AC1: render puts the outcome line under the marker, before the first finding', () => {
    for (const [findings, outcome] of [
      [[], 'accepted'],
      [[finding({})], 'revision needed'],
      [FINDINGS, 'revision needed'],
      [[finding({ decisionNeeded: true })], 'decision needed'],
    ]) {
      const markdown = renderLedger(findings);
      assert.equal(outcomeLine(markdown), outcome);
      assert.ok(markdown.includes(`${LEDGER_MARKER}\n\nOutcome: ${outcome}\n`));
      const firstBlock = markdown.indexOf('## F');
      assert.ok(firstBlock === -1 || markdown.indexOf('Outcome:') < firstBlock);
    }
  });

  test('AC1: the CLI writes the outcome line too', async () => {
    const ledger = join(await mkdtemp(join(tmpdir(), 'ledger-')), 'ledger.md');
    await runWithStdin(['render', '--output', ledger], JSON.stringify([finding({ decisionNeeded: true })]));
    assert.equal(outcomeLine(await readFile(ledger, 'utf8')), 'decision needed');
  });

  test('AC2: parse rejects an outcome line that disagrees with the findings, naming both', () => {
    const markdown = renderLedger([finding({})]).replace('Outcome: revision needed', 'Outcome: accepted');
    assert.throws(() => parseLedger(markdown), /Outcome: accepted does not match the findings, which give revision needed/);
  });

  test('AC2: parse rejects an outcome off the list and a second outcome line', () => {
    const markdown = renderLedger([finding({})]);
    assert.throws(() => parseLedger(markdown.replace('revision needed', 'maybe')), /Outcome must be one of/);
    assert.throws(() => parseLedger(markdown.replace('Outcome: revision needed', 'Outcome: revision needed\nOutcome: revision needed')), /Outcome appears twice/);
  });

  test('AC2: the CLI parse exits non-zero on a mismatch', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ledger-'));
    const ledger = join(dir, 'ledger.md');
    await writeFile(ledger, renderLedger([finding({})]).replace('revision needed', 'accepted'));
    await assert.rejects(run('node', [CLI, 'parse', '--input', ledger]), (error) => {
      assert.match(error.stderr, /does not match the findings/);
      return true;
    });
  });

  test('AC3: parse accepts a ledger written before this change, with no outcome line', () => {
    const legacy = renderLedger(FINDINGS).replace(/^Outcome: .*\n\n/m, '');
    assert.ok(!legacy.includes('Outcome:'));
    assert.deepEqual(parseLedger(legacy), FINDINGS);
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

  test('MEI-225 AC6: render reads the findings on stdin and writes the ledger to --output, which parse reads back', async () => {
    const ledger = join(await mkdtemp(join(tmpdir(), 'ledger-')), 'ledger.md');
    await runWithStdin(['render', '--output', ledger], JSON.stringify(FINDINGS));
    const { stdout } = await run('node', [CLI, 'parse', '--input', ledger]);
    assert.deepEqual(JSON.parse(stdout), FINDINGS);
  });

  test('MEI-225 AC3: render overwrites a file already at --output', async () => {
    const ledger = await file('ledger.md', 'an older ledger\n');
    await runWithStdin(['render', '--output', ledger], JSON.stringify(FINDINGS));
    assert.equal(await readFile(ledger, 'utf8'), renderLedger(FINDINGS));
  });

  test('MEI-225 AC4: render leaves --output as it was when a finding is malformed', async () => {
    const ledger = await file('ledger.md', 'an older ledger\n');
    await assert.rejects(runWithStdin(['render', '--output', ledger], JSON.stringify([{ ...FINDINGS[0], severity: 'Huge' }])), (error) => {
      assert.match(error.stderr, /F1: Severity must be one of/);
      return true;
    });
    assert.equal(await readFile(ledger, 'utf8'), 'an older ledger\n');
  });

  test('MEI-225 AC6: render with nothing on stdin fails, naming what it needs, and writes nothing', async () => {
    const ledger = await file('ledger.md', 'an older ledger\n');
    await assert.rejects(runWithStdin(['render', '--output', ledger], ''), (error) => {
      assert.match(error.stderr, /render needs the findings as JSON on stdin/);
      return true;
    });
    assert.equal(await readFile(ledger, 'utf8'), 'an older ledger\n');
  });

  test('MEI-225 AC4: render --before writes a re-review ledger that changed only what a review owns', async () => {
    const before = await file('before.md', renderLedger([{ ...FINDINGS[0], status: 'fixed', reason: 'abc1234 reads the last item' }]));
    const output = join(await mkdtemp(join(tmpdir(), 'ledger-')), 'ledger.md');
    const closed = [{ ...FINDINGS[0], status: 'fixed', reason: 'abc1234 reads the last item', verdict: 'closed', round: 2 }];
    await runWithStdin(['render', '--output', output, '--before', before], JSON.stringify(closed));
    assert.equal(await readFile(output, 'utf8'), renderLedger(closed));
  });

  test('MEI-225 AC4: render --before leaves --output as it was when the round changed what a review does not own', async () => {
    const before = await file('before.md', renderLedger([FINDINGS[0]]));
    const output = await file('ledger.md', 'an older ledger\n');
    const rewritten = [{ ...FINDINGS[0], status: 'answered', reason: 'not a bug' }];
    await assert.rejects(runWithStdin(['render', '--output', output, '--before', before], JSON.stringify(rewritten)), (error) => {
      assert.match(error.stderr, /F1: Status changed from "none" to "answered", which review may not do/);
      return true;
    });
    assert.equal(await readFile(output, 'utf8'), 'an older ledger\n');
  });

  test('MEI-225 AC6: render takes no input file', async () => {
    const input = await file('findings.json', JSON.stringify(FINDINGS));
    await assert.rejects(run('node', [CLI, 'render', '--input', input]), (error) => {
      assert.match(error.stderr, /render needs --output <ledger\.md>, with the findings on stdin/);
      return true;
    });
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

describe('checkLedgerChange', () => {
  const before = [FINDINGS[0], { ...FINDINGS[1], status: 'none', reason: '', verdict: 'open', round: 1 }];
  const edit = (id, patch, list = before) => list.map((f) => (f.id === id ? { ...f, ...patch } : f));

  test('AC9: passes when only the implementer\'s status and reason changed, by implementer', () => {
    const after = edit('F1', { status: 'fixed', reason: 'Loop bound corrected.' });
    assert.deepEqual(checkLedgerChange(before, after, 'implementer'), { ok: true, problems: [] });
  });

  test('AC7: fails, naming the finding, when a verdict changed by implementer', () => {
    const result = checkLedgerChange(before, edit('F1', { status: 'fixed', verdict: 'closed' }), 'implementer');
    assert.equal(result.ok, false);
    assert.match(result.problems.join('\n'), /F1: Verdict changed/);
  });

  test('AC7: fails when the implementer changes the round or a reviewer\'s field', () => {
    assert.match(checkLedgerChange(before, edit('F1', { round: 2 }), 'implementer').problems.join(), /F1: Round changed/);
    assert.match(checkLedgerChange(before, edit('F2', { severity: 'Important' }), 'implementer').problems.join(), /F2: Severity changed/);
  });

  test('AC8: fails, naming the finding, when it is missing from the newer ledger', () => {
    for (const by of ['implementer', 'review']) {
      const result = checkLedgerChange(before, [before[0]], by);
      assert.equal(result.ok, false);
      assert.match(result.problems.join('\n'), /F2: missing from the newer ledger/);
    }
  });

  test('a finding added by the implementer fails; a review round may add one', () => {
    const added = [...before, { ...FINDINGS[0], id: 'F3' }];
    assert.match(checkLedgerChange(before, added, 'implementer').problems.join(), /F3: added/);
    assert.equal(checkLedgerChange(before, added, 'review').ok, true);
  });

  test('a review round may change a verdict and its round, but not the implementer\'s status or reason', () => {
    const fixed = edit('F1', { status: 'fixed', reason: 'ok' });
    assert.equal(checkLedgerChange(fixed, edit('F1', { verdict: 'closed', round: 2 }, fixed), 'review').ok, true);
    const result = checkLedgerChange(before, edit('F1', { status: 'fixed', reason: 'x' }), 'review');
    assert.match(result.problems.join('\n'), /F1: Status changed/);
    assert.match(result.problems.join('\n'), /F1: Reason changed/);
  });

  test('a review round may not close a finding with no status or reopen one, nor bump a round alone', () => {
    assert.match(checkLedgerChange(before, edit('F2', { verdict: 'closed', round: 2 }), 'review').problems.join(), /F2: closed with status none/);
    const closedBefore = [{ ...FINDINGS[1] }];
    assert.match(checkLedgerChange(closedBefore, edit('F2', { verdict: 'open' }, closedBefore), 'review').problems.join(), /F2: reopened/);
    assert.match(checkLedgerChange(before, edit('F1', { round: 2 }), 'review').problems.join(), /F1: Round changed with no verdict change/);
  });

  test('--by must be review or implementer', () => {
    assert.throws(() => checkLedgerChange(before, before, 'robot'), /--by must be review or implementer/);
  });

  test('CLI: check exits zero when clean and non-zero naming the finding', async () => {
    const write = async (name, findings) => {
      const dir = await mkdtemp(join(tmpdir(), 'ledger-'));
      const path = join(dir, name);
      await writeFile(path, renderLedger(findings));
      return path;
    };
    const b = await write('before.md', before);
    const good = await write('good.md', edit('F1', { status: 'fixed', reason: 'ok' }));
    const bad = await write('bad.md', edit('F1', { verdict: 'closed' }));
    await run('node', [CLI, 'check', '--before', b, '--after', good, '--by', 'implementer']);
    await assert.rejects(run('node', [CLI, 'check', '--before', b, '--after', bad, '--by', 'implementer']), (error) => {
      assert.match(error.stderr, /F1: Verdict changed/);
      return true;
    });
  });
});

// MEI-327 AC7, AC9: a review that started before the runtime evidence finished writes a preliminary
// ledger stamped with the reviewed commit. Nothing routes or publishes from it; only a reconcile
// re-review at that same commit may read it.
describe('preliminary ledgers', () => {
  const PIN = 'a'.repeat(40);
  const OTHER = 'b'.repeat(40);

  const writeLedger = async (text) => {
    const dir = await mkdtemp(join(tmpdir(), 'ledger-pre-'));
    const path = join(dir, 'review-change-0.pre.md');
    await writeFile(path, text);
    return path;
  };

  test('render stamps Preliminary under Outcome and readPreliminary returns the commit', () => {
    const text = renderLedger(FINDINGS, { preliminary: PIN });
    assert.match(text, new RegExp(`^Outcome: revision needed\\n\\nPreliminary: ${PIN}$`, 'm'));
    assert.equal(readPreliminary(text), PIN);
    assert.equal(readPreliminary(renderLedger(FINDINGS)), null);
    assert.deepEqual(parseLedger(text), FINDINGS);
  });

  test('render refuses a preliminary stamp that is not a full commit SHA', () => {
    assert.throws(() => renderLedger(FINDINGS, { preliminary: 'abc123' }), /Preliminary must be a full commit SHA/);
  });

  test('CLI: parse and outstanding refuse a preliminary ledger unless reconciled at its commit', async () => {
    const path = await writeLedger(renderLedger(FINDINGS, { preliminary: PIN }));
    for (const command of ['parse', 'outstanding']) {
      await assert.rejects(run('node', [CLI, command, '--input', path]), (error) => {
        assert.match(error.stderr, new RegExp(`ledger is preliminary at ${PIN}: reconcile the final evidence first`));
        return true;
      });
      await assert.rejects(run('node', [CLI, command, '--input', path, '--preliminary', OTHER]), (error) => {
        assert.match(error.stderr, new RegExp(`preliminary ledger reviewed ${PIN}, not ${OTHER}: review again at the current commit`));
        return true;
      });
      const { stdout } = await run('node', [CLI, command, '--input', path, '--preliminary', PIN]);
      assert.ok(JSON.parse(stdout).length > 0);
    }
  });

  test('CLI: --preliminary on a final ledger is refused, so a reconcile never mistakes one for the other', async () => {
    const path = await writeLedger(renderLedger(FINDINGS));
    await assert.rejects(run('node', [CLI, 'parse', '--input', path, '--preliminary', PIN]), /not a preliminary ledger/);
  });

  test('CLI: a reconcile renders the final ledger from the preliminary one, keeping its entries and round', async () => {
    const before = await writeLedger(renderLedger(FINDINGS, { preliminary: PIN }));
    const output = join(await mkdtemp(join(tmpdir(), 'ledger-final-')), 'review-change-0.md');
    const round = Math.max(...FINDINGS.map((finding) => finding.round));
    const added = {
      ...FINDINGS[0], id: 'F3', round, location: 'src/b.js:4', summary: 'The exported total disagrees with the screen.',
      evidence: 'AC2 evidence row fail: exported total 9, screen total 10.',
    };
    await runWithStdin(['render', '--output', output, '--before', before], JSON.stringify([...FINDINGS, added]));
    const text = await readFile(output, 'utf8');
    assert.equal(readPreliminary(text), null);
    assert.deepEqual(parseLedger(text), [...FINDINGS, added]);
  });

  test('CLI: render --preliminary writes the stamp', async () => {
    const output = join(await mkdtemp(join(tmpdir(), 'ledger-pre-render-')), 'review-change-0.pre.md');
    await runWithStdin(['render', '--output', output, '--preliminary', PIN], JSON.stringify(FINDINGS));
    assert.equal(readPreliminary(await readFile(output, 'utf8')), PIN);
  });
});
