import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import { MAP_FILES } from '../helpers/product-map-fixture.js';

const checker = fileURLToPath(new URL(
  '../../src/skills/sdlc/atomic/verify-behavior/scripts/check-pack-index.mjs',
  import.meta.url,
));

function createPack(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-pack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  return dir;
}

function runChecker(packDir) {
  return spawnSync(process.execPath, [checker, packDir], { encoding: 'utf8' });
}

const CLEAN_README = [
  '# Verification pack',
  '',
  '## Feature Index',
  '',
  '| Feature ID | Surface | Summary | File |',
  '|---|---|---|---|',
  '| orders-export | http | Export filtered orders as CSV | [features/orders-export.md](features/orders-export.md) |',
  '| cli-report | cli | Print summary report on stdout | [features/cli-report.md](features/cli-report.md) |',
  '',
].join('\n');

const ORDERS_FEATURE = [
  '# orders-export',
  '',
  '## Cases',
  '',
  '### expired-session',
  'Returns HTTP 401 for an expired token.',
  '',
].join('\n');

const CLI_FEATURE = [
  '# cli-report',
  '',
  '## Cases',
  '',
  '### summary-table',
  'Prints the summary table and exits 0.',
  '',
].join('\n');

describe('check-pack-index.mjs CLI', () => {
  test('AC4: prints nothing and exits 0 when the index and feature files agree', (t) => {
    const pack = createPack(t, {
      'README.md': CLEAN_README,
      'features/orders-export.md': ORDERS_FEATURE,
      'features/cli-report.md': CLI_FEATURE,
    });
    const res = runChecker(pack);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(res.stdout, '');
    assert.equal(res.stderr, '');
  });

  test('AC4: accepts backticked IDs/surfaces, valid relative links, and ignores links inside code fences', (t) => {
    const readme = [
      '# Verification pack',
      '',
      'Run the [doctor helper](scripts/doctor.mjs) before driving.',
      '',
      '```markdown',
      '[example](does-not-exist.md)',
      '```',
      '',
      '## Feature Index',
      '',
      '| Feature ID | Surface | Summary | File |',
      '| - | -- | :-: | -: |',
      '| `orders-export` | `http` | Export filtered orders | [features/orders-export.md](features/orders-export.md#cases) |',
      '',
    ].join('\n');
    const pack = createPack(t, {
      'README.md': readme,
      'scripts/doctor.mjs': 'console.log("ok");\n',
      'features/orders-export.md': ORDERS_FEATURE + '\nSee [runbook](../README.md).\n',
    });
    const res = runChecker(pack);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.equal(res.stdout, '');
  });

  test('AC3: reports every malformed index row and exits nonzero', (t) => {
    const readme = [
      '# Verification pack',
      '',
      '## Feature Index',
      '',
      '| Feature ID | Surface | Summary | File |',
      '|---|---|---|---|',
      '| orders-export | http | Export orders | [features/orders-export.md](features/orders-export.md) |',
      '| too-few | http | missing file column |',
      '| Bad ID! | http | Invalid characters | [features/orders-export.md](features/orders-export.md) |',
      '| empty-summary | cli |   | [features/cli-report.md](features/cli-report.md) |',
      '| plain-path | cli | Not a markdown link | features/cli-report.md |',
      '| unclosed-row | cli | Missing pipe | [features/cli-report.md](features/cli-report.md)',
      'no-leading-pipe | cli | Missing leading pipe | [features/cli-report.md](features/cli-report.md) |',
      '',
    ].join('\n');
    const pack = createPack(t, {
      'README.md': readme,
      'features/orders-export.md': ORDERS_FEATURE,
      'features/cli-report.md': CLI_FEATURE,
    });
    const res = runChecker(pack);
    assert.notEqual(res.status, 0);
    const lines = res.stdout.trim().split('\n');
    const malformed = lines.filter((line) => line.startsWith('malformed row'));
    assert.equal(malformed.length, 6, `expected 6 malformed row findings, got:\n${res.stdout}`);
  });

  test('AC3: reports duplicate feature IDs and exits nonzero', (t) => {
    const readme = [
      '# Verification pack',
      '',
      '## Feature Index',
      '',
      '| Feature ID | Surface | Summary | File |',
      '|---|---|---|---|',
      '| orders-export | http | First | [features/orders-export.md](features/orders-export.md) |',
      '| orders-export | http | Duplicate | [features/orders-export.md](features/orders-export.md) |',
      '',
    ].join('\n');
    const pack = createPack(t, {
      'README.md': readme,
      'features/orders-export.md': ORDERS_FEATURE,
    });
    const res = runChecker(pack);
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /duplicate feature ID: "orders-export"/);
  });

  test('AC3: reports missing feature files and exits nonzero', (t) => {
    const pack = createPack(t, {
      'README.md': CLEAN_README,
      'features/orders-export.md': ORDERS_FEATURE,
    });
    const res = runChecker(pack);
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /missing feature file.*features\/cli-report\.md.*cli-report/);
  });

  test('AC3: reports unindexed feature files (including nested) and exits nonzero', (t) => {
    const pack = createPack(t, {
      'README.md': CLEAN_README,
      'features/orders-export.md': ORDERS_FEATURE,
      'features/cli-report.md': CLI_FEATURE,
      'features/orphan.md': '# orphan\n',
      'features/nested/extra.md': '# extra\n',
    });
    const res = runChecker(pack);
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /unindexed feature file: features\/orphan\.md/);
    assert.match(res.stdout, /unindexed feature file: features\/nested\/extra\.md/);
  });

  test('AC3: reports dead links in README, feature files, anchors, and escaping pack root', (t) => {
    const readme = [
      '# Verification pack',
      '',
      'See [missing runbook helper](scripts/missing.mjs) and [broken heading](#nope).',
      '',
      '## Feature Index',
      '',
      '| Feature ID | Surface | Summary | File |',
      '|---|---|---|---|',
      '| orders-export | http | Export orders | [features/orders-export.md](features/orders-export.md#missing-anchor) |',
      '| escaped | http | Escapes pack | [outside](../outside.md) |',
      '',
    ].join('\n');
    const pack = createPack(t, {
      'README.md': readme,
      'features/orders-export.md': ORDERS_FEATURE + '\nSee [dead helper](../scripts/nope.mjs).\n',
    });
    const res = runChecker(pack);
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /dead link \(README\.md:\d+\): "scripts\/missing\.mjs"/);
    assert.match(res.stdout, /dead link \(README\.md:\d+\): anchor "#nope"/);
    assert.match(res.stdout, /dead link \(README\.md:\d+\): anchor "#missing-anchor"/);
    assert.match(res.stdout, /dead link \(README\.md:\d+\): "\.\.\/outside\.md" escapes pack directory/);
    assert.match(res.stdout, /dead link \(features\/orders-export\.md:\d+\): "\.\.\/scripts\/nope\.mjs"/);
  });

  test('AC3: reports all categories together in one pass and exits nonzero', (t) => {
    const readme = [
      '# Verification pack',
      '',
      'Helper: [missing](scripts/none.mjs)',
      '',
      '## Feature Index',
      '',
      '| Feature ID | Surface | Summary | File |',
      '|---|---|---|---|',
      '| orders-export | http | Export | [features/orders-export.md](features/orders-export.md) |',
      '| orders-export | http | Dup | [features/orders-export.md](features/orders-export.md) |',
      '| broken-row | http |',
      '| ghost | cli | Missing file | [features/ghost.md](features/ghost.md) |',
      '',
    ].join('\n');
    const pack = createPack(t, {
      'README.md': readme,
      'features/orders-export.md': ORDERS_FEATURE,
      'features/unindexed.md': '# unindexed\n',
    });
    const res = runChecker(pack);
    assert.notEqual(res.status, 0);
    const lines = res.stdout.trim().split('\n');
    assert.equal(lines.length, 5, `expected 5 distinct findings, got:\n${res.stdout}`);
    assert.ok(lines.some((l) => l.startsWith('malformed row')));
    assert.ok(lines.some((l) => l.startsWith('duplicate feature ID')));
    assert.ok(lines.some((l) => l.startsWith('missing feature file')));
    assert.ok(lines.some((l) => l.startsWith('dead link')));
    assert.ok(lines.some((l) => l.startsWith('unindexed feature file')));
  });

  test('MEI-300 AC1: accepts a product map whose repository-qualified references name its listed repositories', (t) => {
    const pack = createPack(t, Object.fromEntries(Object.entries(MAP_FILES).map(([path, text]) => [path.replace('docs/verification/', ''), text])));
    const res = runChecker(pack);
    assert.equal(res.stdout, '');
    assert.equal(res.status, 0);
  });

  test('MEI-300 AC1: in a product map, an unknown repository, an unqualified path and a malformed or duplicate repository row are findings', (t) => {
    const files = Object.fromEntries(Object.entries(MAP_FILES).map(([path, text]) => [path.replace('docs/verification/', ''), text]));
    files['README.md'] = files['README.md'].replace('| payments | Payment charges CLI |', '| payments | Payment charges CLI |\n| shop | Duplicate row |\n| bad name | Spaces are not allowed |');
    files['features/cli-summary.md'] = files['features/cli-summary.md']
      .replace('`shop:src/cli.mjs`', '`src/cli.mjs`')
      .replace('`shop:src/seed.mjs` (order fixture schema)', '`billing:src/seed.mjs` (order fixture schema)');
    const res = runChecker(createPack(t, files));
    assert.equal(res.status, 1);
    assert.deepEqual(res.stdout.trim().split('\n').sort(), [
      'duplicate repository: "shop" (line 11)',
      'malformed repository row (line 12): invalid repository name "bad name"',
      'unknown repository (features/cli-summary.md): "billing" in Shared dependencies "billing:src/seed.mjs"',
      'unqualified reference (features/cli-summary.md): Source paths "src/cli.mjs" names no repository',
    ]);
  });

  test('MEI-300: a host and port in an entry point is no repository qualifier', (t) => {
    const files = Object.fromEntries(Object.entries(MAP_FILES).map(([path, text]) => [path.replace('docs/verification/', ''), text]));
    files['features/cli-summary.md'] = files['features/cli-summary.md'].replace(
      '- **Entry points**: `shop:node src/cli.mjs summary --data-dir <dir>`',
      '- **Entry points**: `shop:node src/cli.mjs summary --data-dir <dir>`, `localhost:3000/checkout`',
    );
    assert.equal(runChecker(createPack(t, files)).stdout, '');
  });

  test('MEI-300: a pack without a Repositories section keeps unqualified references, as in a standalone repo or monorepo', (t) => {
    const pack = createPack(t, {
      'README.md': CLEAN_README,
      'features/orders-export.md': `- **Source paths**: \`src/service.mjs\`\n- **Entry points**: \`GET http://localhost/v1/x\`\n\n${ORDERS_FEATURE}`,
      'features/cli-report.md': CLI_FEATURE,
    });
    assert.equal(runChecker(pack).stdout, '');
  });

  test('exits nonzero on missing pack directory, missing README, missing Feature Index, or missing CLI arg', (t) => {
    const emptyDir = createPack(t, {});
    assert.notEqual(runChecker(emptyDir).status, 0);
    assert.match(runChecker(emptyDir).stdout, /missing pack README/);

    const noIndex = createPack(t, { 'README.md': '# Pack without index\n' });
    assert.notEqual(runChecker(noIndex).status, 0);
    assert.match(runChecker(noIndex).stdout, /missing "## Feature Index"/);

    assert.notEqual(runChecker(join(emptyDir, 'nonexistent')).status, 0);
    const noArg = spawnSync(process.execPath, [checker], { encoding: 'utf8' });
    assert.notEqual(noArg.status, 0);
    assert.match(noArg.stderr, /usage:/);
  });
});
