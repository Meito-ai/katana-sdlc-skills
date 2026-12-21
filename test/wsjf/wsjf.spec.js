import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

import {
  computeWsjf,
  parseWsjfBlock,
  rankItems,
  renderRanking,
  renderWsjfBlock,
  upsertWsjfSection,
  WSJF_MARKER,
} from '../../src/skills/sdlc/planning/wsjf/scripts/wsjf.mjs';

const CLI_PATH = new URL('../../src/skills/sdlc/planning/wsjf/scripts/wsjf.mjs', import.meta.url).pathname;
const run = promisify(execFile);

// Runs the CLI with `input` on stdin; resolves with stdout, rejects with the exit code and stderr.
const runWithStdin = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn('node', [CLI_PATH, ...args]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (code) => (code === 0 ? resolve(stdout) : reject({ code, stderr })));
    child.stdin.end(input);
  });

const SCORES = { bv: 8, rroe: 3, tc: 5, size: 5, scored: '2026-10-24' };

describe('computeWsjf', () => {
  test('multiplies value by time criticality and divides by size', () => {
    assert.deepEqual(computeWsjf(SCORES), { cod: 55, wsjf: 11 });
  });

  test('rounds WSJF to one decimal', () => {
    assert.equal(computeWsjf({ bv: 5, rroe: 3, tc: 2, size: 3 }).wsjf, 5.3);
  });

  test('rejects values off the Fibonacci scale', () => {
    assert.throws(() => computeWsjf({ ...SCORES, bv: 4 }), /BV must be one of/);
    assert.throws(() => computeWsjf({ ...SCORES, size: 0 }), /Size must be one of/);
    assert.throws(() => computeWsjf({ ...SCORES, tc: 21 }), /TC must be one of/);
  });
});

describe('renderWsjfBlock / parseWsjfBlock', () => {
  test('round-trips a block', () => {
    const block = renderWsjfBlock(SCORES);
    assert.match(block, /^## WSJF\n<!-- katana:wsjf:v1 -->\n/);
    assert.match(block, /\| 8 \| 3 \| 5 \| 55 \| 5 \| 11\.0 \| 2026-10-24 \|$/);
    assert.deepEqual(parseWsjfBlock(`intro\n\n${block}\n`), SCORES);
  });

  test('returns null without a marker', () => {
    assert.equal(parseWsjfBlock('## Goal\nNo score here.'), null);
  });

  test('throws on a marker with a malformed row', () => {
    assert.throws(() => parseWsjfBlock(`${WSJF_MARKER}\n| 8 | 3 | 5 |`), /needs 7 cells/);
    assert.throws(() => parseWsjfBlock(`${WSJF_MARKER}\n| 8 | 3 | 4 | 44 | 5 | 8.8 | 2026-10-24 |`), /TC must be/);
    assert.throws(() => parseWsjfBlock(`${WSJF_MARKER}\nno row`), /no score row/);
  });

  test('recomputes rather than trusting stored CoD and WSJF', () => {
    const tampered = `${WSJF_MARKER}\n| 8 | 3 | 5 | 999 | 5 | 99.9 | 2026-10-24 |`;
    assert.deepEqual(parseWsjfBlock(tampered), SCORES);
  });
});

describe('upsertWsjfSection', () => {
  test('appends the section at the end, after success measures', () => {
    const description = '## Goal\nShip it.\n\n## Success measures / DoD\n- KPI up\n';
    const result = upsertWsjfSection(description, SCORES);
    assert.ok(result.startsWith(description.trimEnd()));
    assert.match(result, /- KPI up\n\n## WSJF\n<!-- katana:wsjf:v1 -->/);
  });

  test('replaces an existing section and leaves the rest untouched', () => {
    const before = `## Goal\nShip it.\n\n${renderWsjfBlock({ ...SCORES, bv: 2 })}\n\n## Notes\nKeep me.\n`;
    const result = upsertWsjfSection(before, SCORES);
    assert.equal(result.match(/## WSJF/g).length, 1);
    assert.match(result, /\| 8 \| 3 \| 5 \| 55 \|/);
    assert.match(result, /^## Goal\nShip it\.\n\n## WSJF/);
    assert.match(result, /\n\n## Notes\nKeep me\.\n$/);
  });

  test('writes into an empty description', () => {
    assert.equal(upsertWsjfSection('', SCORES), `${renderWsjfBlock(SCORES)}\n`);
  });
});

describe('rankItems', () => {
  const block = (scores) => renderWsjfBlock({ scored: '2026-10-01', ...scores });

  test('orders by WSJF, then smaller size, then higher TC', () => {
    const { ranked } = rankItems(
      [
        { id: 'A', description: block({ bv: 5, rroe: 5, tc: 2, size: 5 }) }, // 4.0
        { id: 'B', description: block({ bv: 8, rroe: 2, tc: 2, size: 5 }) }, // 4.0, same size, same TC
        { id: 'C', description: block({ bv: 3, rroe: 1, tc: 2, size: 2 }) }, // 4.0, smaller size
        { id: 'D', description: block({ bv: 13, rroe: 8, tc: 5, size: 3 }) }, // 35.0
        { id: 'E', description: block({ bv: 2, rroe: 3, tc: 5, size: 5 }) }, // 5.0
        { id: 'F', description: block({ bv: 3, rroe: 2, tc: 3, size: 5 }) }, // 3.0
      ],
      { today: '2026-10-24' },
    );
    assert.deepEqual(ranked.map((item) => item.id), ['D', 'E', 'C', 'A', 'B', 'F']);
    assert.deepEqual(ranked.map((item) => item.rank), [1, 2, 3, 4, 5, 6]);
  });

  test('breaks a WSJF and size tie by higher TC', () => {
    const tie = rankItems(
      [
        { id: 'x', bv: 5, rroe: 5, tc: 2, size: 2, scored: '2026-10-24' }, // CoD 20, WSJF 10
        { id: 'y', bv: 1, rroe: 1, tc: 20, size: 2, scored: '2026-10-24' }, // CoD 40, WSJF 20
        { id: 'z', bv: 3, rroe: 2, tc: 2, size: 1, scored: '2026-10-24' }, // CoD 10, WSJF 10, smaller
        { id: 'w', bv: 2, rroe: 3, tc: 2, size: 1, scored: '2026-10-24' }, // CoD 10, WSJF 10, same as z
        { id: 'v', bv: 1, rroe: 1, tc: 5, size: 1, scored: '2026-10-24' }, // CoD 10, WSJF 10, higher TC
      ],
      { today: '2026-10-24' },
    );
    assert.deepEqual(tie.ranked.map((item) => item.id), ['y', 'v', 'z', 'w', 'x']);
  });

  test('explicit scores win over the block and default to today', () => {
    const { ranked } = rankItems(
      [{ id: 'T', target: true, bv: 8, rroe: 3, tc: 5, size: 5, description: block({ bv: 1, rroe: 1, tc: 1, size: 1 }) }],
      { today: '2026-10-24' },
    );
    assert.equal(ranked[0].bv, 8);
    assert.equal(ranked[0].scored, '2026-10-24');
    assert.equal(ranked[0].target, true);
  });

  test('flags scores older than 90 days as stale', () => {
    const { ranked } = rankItems(
      [
        { id: 'old', description: renderWsjfBlock({ ...SCORES, scored: '2026-07-01' }) },
        { id: 'fresh', description: renderWsjfBlock({ ...SCORES, scored: '2026-08-01' }) },
      ],
      { today: '2026-10-24' },
    );
    const byId = Object.fromEntries(ranked.map((item) => [item.id, item]));
    assert.equal(byId.old.stale, true);
    assert.equal(byId.old.age, 115);
    assert.equal(byId.fresh.stale, false);
  });

  test('separates unscored items and malformed blocks from the ranking', () => {
    const result = rankItems(
      [
        { id: 'ok', description: block({ bv: 5, rroe: 3, tc: 2, size: 3 }) },
        { id: 'none', description: '## Goal\nNothing yet.' },
        { id: 'broken', description: `${WSJF_MARKER}\n| 4 | 3 | 5 | 35 | 5 | 7.0 | 2026-10-01 |` },
      ],
      { today: '2026-10-24' },
    );
    assert.deepEqual(result.ranked.map((item) => item.id), ['ok']);
    assert.deepEqual(result.unscored, [{ id: 'none', title: undefined }]);
    assert.equal(result.errors[0].id, 'broken');

    const markdown = renderRanking(result);
    assert.match(markdown, /Unscored \(1\): none/);
    assert.match(markdown, /- broken: BV must be one of/);
  });

  test('keeps calibration examples out of ranked, unscored, and rendered ranking output', () => {
    const result = rankItems(
      [
        { id: 'DONE-1', title: 'Completed export', calibration: true, bv: 13, rroe: 8, tc: 5, size: 3 },
        { id: 'DONE-2', title: 'Completed note-only', calibration: true, description: 'Small 1-day tweak' },
        { id: 'OPEN-1', title: 'Live ref', description: block({ bv: 5, rroe: 3, tc: 2, size: 3 }) },
        { id: 'NEW-1', title: 'Target item', target: true, bv: 8, rroe: 3, tc: 3, size: 5 },
      ],
      { today: '2026-10-24' },
    );

    assert.deepEqual(result.ranked.map(({ id, rank }) => [id, rank]), [['NEW-1', 1], ['OPEN-1', 2]]);
    assert.deepEqual(result.unscored, []);
    assert.deepEqual(result.errors, []);
    assert.equal(result.calibration.length, 2);
    assert.equal(result.calibration[0].id, 'DONE-1');
    assert.equal(result.calibration[0].wsjf, 35);
    assert.equal(result.calibration[0].rank, undefined);
    assert.deepEqual(result.calibration[1], { id: 'DONE-2', title: 'Completed note-only' });

    const markdown = renderRanking(result);
    assert.doesNotMatch(markdown, /DONE-1|DONE-2/);
    assert.match(markdown, /\| 1 \| \*\*NEW-1 Target item\*\* \|/);
    assert.match(markdown, /\| 2 \| OPEN-1 Live ref \|/);
  });

  test('ranks targets alone when only calibration examples supply reference context', () => {
    const result = rankItems(
      [
        { id: 'DONE-1', title: 'Completed anchor', calibration: true, description: block({ bv: 8, rroe: 5, tc: 5, size: 5 }) },
        { id: 'NEW-1', title: 'Target item', target: true, bv: 5, rroe: 2, tc: 3, size: 3 },
      ],
      { today: '2026-10-24' },
    );

    assert.deepEqual(result.ranked.map(({ id, rank }) => [id, rank]), [['NEW-1', 1]]);
    assert.equal(result.calibration.length, 1);
    assert.equal(result.calibration[0].wsjf, 13);
  });

  test('reports errors for conflicting calibration+target flags or malformed calibration blocks', () => {
    const result = rankItems(
      [
        { id: 'BOTH', title: 'Bad flag', calibration: true, target: true, bv: 3, rroe: 2, tc: 2, size: 2 },
        { id: 'BAD-CAL', title: 'Bad block', calibration: true, description: `${WSJF_MARKER}\n| 4 | 2 | 2 | 12 | 2 | 6.0 | 2026-10-01 |` },
      ],
      { today: '2026-10-24' },
    );

    assert.deepEqual(result.ranked, []);
    assert.deepEqual(result.unscored, []);
    assert.deepEqual(result.calibration, []);
    assert.equal(result.errors.length, 2);
    assert.match(result.errors[0].message, /calibration.*target/i);
    assert.match(result.errors[1].message, /BV must be one of/);
  });
});

describe('cli', () => {
  test('rank prints the table with the target in bold', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wsjf-'));
    const input = join(dir, 'items.json');
    await writeFile(
      input,
      JSON.stringify([
        { id: 'ENG-1', title: 'Reference', description: renderWsjfBlock(SCORES) },
        { id: 'ENG-2', title: 'New epic', target: true, bv: 13, rroe: 5, tc: 8, size: 8 },
      ]),
    );
    const { stdout } = await run('node', [CLI_PATH, 'rank', '--input', input, '--today', '2026-10-24']);
    assert.match(stdout, /\| 1 \| \*\*ENG-2 New epic\*\* \| 13 \| 5 \| 8 \| 144 \| 8 \| 18\.0 \| 2026-10-24 \| target \|/);
    assert.match(stdout, /\| 2 \| ENG-1 Reference \|/);
  });

  test('MEI-225 AC6: rank reads the items on stdin when no --input is passed', async () => {
    const stdout = await runWithStdin(
      ['rank', '--today', '2026-10-24', '--format', 'json'],
      JSON.stringify([
        { id: 'ENG-1', title: 'Reference', description: renderWsjfBlock(SCORES) },
        { id: 'ENG-2', title: 'New epic', target: true, bv: 13, rroe: 5, tc: 8, size: 8 },
      ]),
    );
    assert.deepEqual(
      JSON.parse(stdout).ranked.map(({ id, rank }) => [id, rank]),
      [['ENG-2', 1], ['ENG-1', 2]],
    );
  });

  test('MEI-225 AC6: rank with no --input and nothing on stdin fails, naming what it needs', async () => {
    await assert.rejects(runWithStdin(['rank'], ''), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /rank needs --input <items\.json> or the items as JSON on stdin/);
      return true;
    });
  });

  test('upsert writes the block into a description file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wsjf-'));
    const file = join(dir, 'description.md');
    await writeFile(file, '## Goal\nShip it.\n');
    const { stdout } = await run('node', [
      CLI_PATH, 'upsert', '--description', file, '--bv', '8', '--rroe', '3', '--tc', '5', '--size', '5', '--scored', '2026-10-24',
    ]);
    assert.equal(stdout, `## Goal\nShip it.\n\n${renderWsjfBlock(SCORES)}\n`);
  });

  test('rejects an off-scale value with a non-zero exit', async () => {
    await assert.rejects(
      run('node', [CLI_PATH, 'block', '--bv', '4', '--rroe', '3', '--tc', '5', '--size', '5']),
      (error) => error.code === 1 && /BV must be one of/.test(error.stderr),
    );
  });
});
