import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import { parseStateRules } from '../../src/skills/sdlc/atomic/build-issue/scripts/state-rules.mjs';

// MEI-336 (AC1, AC2, AC4, AC5): the state-rule summary and its mechanical check.

const CLI = new URL('../../src/skills/sdlc/atomic/build-issue/scripts/state-rules.mjs', import.meta.url).pathname;

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'state-rules-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'spec@katana.local');
  git('config', 'user.name', 'Spec');
  const commit = (changes, message) => {
    for (const [path, content] of Object.entries(changes)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  return { dir, commit, first: commit(files, 'initial') };
}

const ORDERS = {
  'src/orders.js': 'export const orders = {};\n',
  'src/format.js': 'export const format = (n) => `${n}`;\n',
  'test/orders.test.js': "test('S1 keeps every unresolved problem visible', () => {});\n",
  'tests/test_orders.py': '@pytest.mark.parametrize("steps", CASES)\ndef test_s2_refund_survives_restart(steps):\n    pass\n',
  'orders_test.go': 'func TestRules(t *testing.T) {\n\tcases := []struct{ name string }{{name: "S3 retry keeps one charge"}}\n\t_ = cases\n}\n',
  'src/test/java/OrdersTest.java': 'class OrdersTest {\n  @Test void s4KeepsStatusAfterReload() {}\n}\n',
  'eval/orders.scenario.js': "export const scenario = { id: 'orders/restart-keeps-problems' };\n",
};

const rule = (id, overrides = {}) => {
  const fields = {
    Source: 'AC2',
    Operations: 'pay (open → paid); failPayment (paid → payment-failed); restart (stored → reloaded)',
    'Shared state': '`problems` written by failPayment, read by visibleProblems and restore',
    'Failure and recovery': 'restore rebuilds every stored problem',
    Sequences: 'pay → failPayment; pay → failPayment → restart',
    Paths: '`src/orders.js`',
    Test: '`test/orders.test.js` › `S1 keeps every unresolved problem visible`',
    Result: 'pass',
    ...overrides,
  };
  return [`### ${id} · Every unresolved problem stays visible`,
    ...Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => `- ${key}: ${value}`), ''].join('\n');
};

const summary = (commit, body) => [
  '# Build report', '', `Commit: ${commit}`, '', '## Criteria', '- AC1: test', '', '## State rules', '', body, '',
  '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `npm test` | 0 | pass |', 'Checks left changes: none', '',
].join('\n');

function check(dir, text, commit, extra = []) {
  const path = join(mkdtempSync(join(tmpdir(), 'summary-')), 'build.md');
  writeFileSync(path, text);
  const result = spawnSync(process.execPath, [CLI, 'check', path, '--commit', commit, '--checkout', dir, ...extra], { encoding: 'utf8' });
  return { code: result.status, stderr: result.stderr, out: result.stdout ? JSON.parse(result.stdout) : null };
}

describe('MEI-336: parseStateRules', () => {
  test('reads the header commit, every rule with its fields, and ignores sections around it', () => {
    const parsed = parseStateRules(summary('a'.repeat(40), [rule('S1'), rule('S2', { Source: 'F3, design: retries' })].join('\n')));
    assert.equal(parsed.commit, 'a'.repeat(40));
    assert.equal(parsed.stateless, null);
    assert.deepEqual(parsed.rules.map((r) => r.id), ['S1', 'S2']);
    assert.equal(parsed.rules[1].fields.Source, 'F3, design: retries');
    assert.equal(parsed.rules[0].title, 'Every unresolved problem stays visible');
  });

  test('reads a none line as a change with no state', () => {
    const parsed = parseStateRules(summary('a'.repeat(40), 'none: a pure formatter; no operation reads state another writes'));
    assert.equal(parsed.stateless, 'a pure formatter; no operation reads state another writes');
    assert.deepEqual(parsed.rules, []);
  });
});

describe('MEI-336: state-rules.mjs check', () => {
  test('a complete summary at the commit is valid, with test names as written in JS, Python, Go and Java', () => {
    const { dir, first } = repo(ORDERS);
    const body = [
      rule('S1'),
      rule('S2', { Test: '`tests/test_orders.py` › `test_s2_refund_survives_restart`' }),
      rule('S3', { Source: 'R4', Paths: '`src/orders.js`', Test: '`orders_test.go` › `S3 retry keeps one charge`' }),
      rule('S4', { Source: 'contract: orders API v2', Test: '`src/test/java/OrdersTest.java` › `s4KeepsStatusAfterReload`' }),
    ].join('\n');
    const { code, out } = check(dir, summary(first, body), first);
    assert.equal(code, 0, JSON.stringify(out));
    assert.equal(out.valid, true);
    assert.deepEqual(out.rules.map(({ id, status }) => [id, status]), [['S1', 'current'], ['S2', 'current'], ['S3', 'current'], ['S4', 'current']]);
  });

  test('none with a reason is valid; none without one and a missing section are not', () => {
    const { dir, first } = repo(ORDERS);
    assert.equal(check(dir, summary(first, 'none: a pure formatter'), first).out.stateless, true);
    const bare = check(dir, summary(first, 'none:'), first);
    assert.equal(bare.code, 3);
    assert.match(bare.out.reasons.join('\n'), /none needs a reason/);
    const missing = check(dir, summary(first, '').replace('## State rules', '## Notes'), first);
    assert.equal(missing.code, 3);
    assert.match(missing.out.reasons.join('\n'), /no State rules section/);
  });

  test('a duplicate ID, an unknown source and an incomplete rule are named', () => {
    const { dir, first } = repo(ORDERS);
    const body = [rule('S1'), rule('S1'), rule('S2', { Source: 'gut feeling' }), rule('S3', { Sequences: undefined, 'Shared state': undefined })].join('\n');
    const { code, out } = check(dir, summary(first, body), first);
    assert.equal(code, 3);
    const reasons = out.reasons.join('\n');
    assert.match(reasons, /S1: duplicate rule ID/);
    assert.match(reasons, /S2: source "gut feeling" is not/);
    assert.match(reasons, /S3: no Sequences/);
    assert.match(reasons, /S3: no Shared state/);
  });

  test('a test file or test name absent at the commit is missing evidence', () => {
    const { dir, first } = repo(ORDERS);
    const body = [
      rule('S1', { Test: '`test/gone.test.js` › `S1 keeps every unresolved problem visible`' }),
      rule('S2', { Test: '`test/orders.test.js` › `S2 a test nobody wrote`' }),
      rule('S3', { Test: 'the orders test' }),
    ].join('\n');
    const { out } = check(dir, summary(first, body), first);
    const reasons = out.reasons.join('\n');
    assert.match(reasons, new RegExp(`S1: test file test/gone.test.js is missing at ${first}`));
    assert.match(reasons, /S2: test "S2 a test nobody wrote" is not in test\/orders.test.js/);
    assert.match(reasons, /S3: Test must name `<path>` › `<test>`/);
    assert.deepEqual(out.rules.map((r) => r.status), ['invalid', 'invalid', 'invalid']);
  });

  test('a failing result must carry replay steps; any result but pass withholds handoff', () => {
    const { dir, first } = repo(ORDERS);
    const noReplay = check(dir, summary(first, rule('S1', { Result: 'fail' })), first);
    assert.match(noReplay.out.reasons.join('\n'), /S1: a fail Result needs Replay/);
    const replayed = check(dir, summary(first, rule('S1', { Result: 'fail', Replay: '`node --test test/orders.test.js` steps pay → failPayment → restart, seed 42' })), first);
    assert.equal(replayed.code, 3);
    assert.match(replayed.out.reasons.join('\n'), /S1: Result is fail: replay `node --test test\/orders.test.js` steps pay → failPayment → restart, seed 42/);
    assert.match(check(dir, summary(first, rule('S1', { Result: 'unknown' })), first).out.reasons.join('\n'), /S1: Result must be pass or fail/);
  });

  test('a rule whose paths or test changed since the summary commit is stale; untouched rules stay current', () => {
    const { dir, first, commit } = repo(ORDERS);
    const later = commit({ 'src/orders.js': 'export const orders = { changed: true };\n' }, 'change orders');
    const body = [rule('S1'), rule('S2', { Paths: '`src/format.js`', Test: '`tests/test_orders.py` › `test_s2_refund_survives_restart`' })].join('\n');
    const { code, out } = check(dir, summary(first, body), later);
    assert.equal(code, 3);
    assert.deepEqual(out.rules.map(({ id, status }) => [id, status]), [['S1', 'stale'], ['S2', 'current']]);
    assert.match(out.reasons.join('\n'), new RegExp(`S1: src/orders.js changed since ${first}; refresh the entry`));
    const testOnly = commit({ 'test/orders.test.js': "test('S1 keeps every unresolved problem visible', () => { /* more */ });\n" }, 'extend test');
    assert.equal(check(dir, summary(later, rule('S1')), testOnly).out.rules[0].status, 'stale');
    assert.equal(check(dir, summary(testOnly, rule('S1')), testOnly).code, 0);
  });

  test('a summary stamped at an unknown commit or with no Commit line is rejected', () => {
    const { dir, first } = repo(ORDERS);
    assert.match(check(dir, summary('b'.repeat(40), rule('S1')), first).out.reasons.join('\n'), /summary commit b{40} is not in history/);
    assert.match(check(dir, summary(first, rule('S1')).replace(/^Commit:.*$/m, ''), first).out.reasons.join('\n'), /summary has no Commit line/);
  });

  const E2E = rule('S1', { Run: 'e2e', Test: '`eval/orders.scenario.js` › `orders/restart-keeps-problems`' });
  const evidenceReport = (commit, rows, mode = 'evidence') => ['# Verification report', '', `Commit: ${commit}`, '', '## Checks', '| Command | Exit | Result |', '|---|---|---|',
    '| `npm test` | 0 | pass |', 'Checks left changes: none', '', '## Evidence', `Evidence: ${mode}`, '| Criterion | Result | Where |', '|---|---|---|', ...rows, ''].join('\n');
  const writeReport = (text) => { const path = join(mkdtempSync(join(tmpdir(), 'checks-')), 'checks.md'); writeFileSync(path, text); return path; };

  test("in one repo an e2e rule is read from its scenario's row in the checks report: evidence or a gap row passes, fail fails", () => {
    const { dir, first } = repo(ORDERS);
    const passed = check(dir, summary(first, E2E), first, ['--checks', writeReport(evidenceReport(first, ['| AC2 | evidence | orders/restart-keeps-problems: `evidence/AC2.txt` |']))]);
    assert.equal(passed.code, 0, JSON.stringify(passed.out));
    assert.equal(passed.out.gaps, undefined, 'the check returns no gaps of its own: a gap lives in the checks report');
    // A gap row (a budget block, a harness error) stays in the persisted checks report, which the
    // route and the PR read; the rule passes and never loops back to the build.
    for (const where of ['Budget-blocked: orders/restart-keeps-problems needs $3.60', 'orders/restart-keeps-problems: harness error']) {
      const gap = check(dir, summary(first, E2E), first, ['--checks', writeReport(evidenceReport(first, [`| AC2 | gap | ${where} |`]))]);
      assert.equal(gap.code, 0, `${where}: ${JSON.stringify(gap.out)}`);
      assert.equal(gap.out.rules[0].status, 'current');
    }
    // A budget-blocked run executes no scenario, so check-change records one gap row per criterion
    // naming only the obstacle: the row for the rule's source criterion carries the rule's gap.
    const blocked = check(dir, summary(first, E2E), first, ['--checks', writeReport(evidenceReport(first, [
      '| AC1 | gap | budget block: estimated $3.60 exceeds the $2.50 ceiling |',
      '| AC2 | gap | budget block: estimated $3.60 exceeds the $2.50 ceiling |',
    ]))]);
    assert.equal(blocked.code, 0, `a budget block never withholds the handoff: ${JSON.stringify(blocked.out)}`);
    assert.equal(blocked.out.rules[0].status, 'current');
    // Criteria carry their requirement tags (`AC2 (R4)`), in the report and in the rule's Source alike.
    const tagged = writeReport(evidenceReport(first, ['| AC2 (R4) | gap | budget block: estimated $3.60 exceeds the $2.50 ceiling |']));
    for (const source of ['AC2', 'AC2 (R4)', 'R4']) {
      const run = check(dir, summary(first, rule('S1', { Run: 'e2e', Source: source, Test: '`eval/orders.scenario.js` › `orders/restart-keeps-problems`' })), first, ['--checks', tagged]);
      assert.equal(run.code, 0, `${source}: ${JSON.stringify(run.out)}`);
    }
    // A design note that mentions a criterion is not that criterion.
    const prose = check(dir, summary(first, rule('S1', { Run: 'e2e', Source: 'design: AC2-era retries', Test: '`eval/orders.scenario.js` › `orders/restart-keeps-problems`' })), first, ['--checks', tagged]);
    assert.equal(prose.code, 3, JSON.stringify(prose.out));
    const failed = check(dir, summary(first, E2E), first, ['--checks', writeReport(evidenceReport(first, [
      '| AC2 | fail | orders/restart-keeps-problems: hold lost after restart |',
      '| AC3 | gap | budget block: estimated $3.60 exceeds the $2.50 ceiling |',
    ]))]);
    assert.equal(failed.code, 3);
    assert.match(failed.out.reasons.join('\n'), /S1: orders\/restart-keeps-problems fails in the checks report: orders\/restart-keeps-problems: hold lost after restart/);
    assert.match(check(dir, summary(first, E2E), first, ['--checks', writeReport(evidenceReport('c'.repeat(40), ['| AC2 | evidence | orders/restart-keeps-problems |']))]).out.reasons.join('\n'),
      /checks report ran on c{40}/);
  });

  test('an e2e rule whose scenario has no row in the checks report is invalid: move its sequence test into the suite', () => {
    // The build's own E2E run must execute the scenario; otherwise the rule's test belongs in the suite.
    const { dir, first } = repo(ORDERS);
    const cases = {
      'Evidence: off': evidenceReport(first, [], 'off'),
      "another scenario's gap": evidenceReport(first, ['| AC3 | gap | orders/export: missing credential |']),
      "another criterion's budget block": evidenceReport(first, ['| AC3 | gap | budget block: estimated $3.60 exceeds the $2.50 ceiling |']),
      "evidence for the source criterion from another scenario": evidenceReport(first, ['| AC2 | evidence | orders/export: `evidence/AC2.txt` |']),
      'a longer scenario name': evidenceReport(first, ['| AC2 | evidence | orders/restart-keeps-problems-extended: `evidence/AC2.txt` |']),
    };
    for (const [name, text] of Object.entries(cases)) {
      const { code, out } = check(dir, summary(first, E2E), first, ['--checks', writeReport(text)]);
      assert.equal(code, 3, `${name}: ${JSON.stringify(out)}`);
      assert.equal(out.rules[0].status, 'invalid', name);
      assert.match(out.reasons.join('\n'), /S1: no row in the checks report names orders\/restart-keeps-problems: .*move the sequence test into the suite/, name);
    }
  });

  test('without --checks, as in build and fix runs in one repo, the e2e row is left to the handoff', () => {
    const { dir, first } = repo(ORDERS);
    const { code, out } = check(dir, summary(first, E2E), first);
    assert.equal(code, 0, JSON.stringify(out));
    assert.equal(out.rules[0].status, 'current');
  });

  test("across repos (--repo) a Run: e2e rule is rejected: its test belongs in that repo's own suite", () => {
    const { dir, first } = repo(ORDERS);
    const report = writeReport(evidenceReport(first, ['| AC2 | evidence | orders/restart-keeps-problems: `evidence/AC2.txt` |']));
    for (const extra of [['--repo', 'orders-api'], ['--repo', 'orders-api', '--checks', report]]) {
      const { code, out } = check(dir, summary(first, E2E), first, extra);
      assert.equal(code, 3, `${extra.join(' ')}: ${JSON.stringify(out)}`);
      assert.match(out.reasons.join('\n'), /S1: Run: e2e is not allowed across repos: put the sequence test in orders-api's own suite/);
    }
    assert.equal(check(dir, summary(first, rule('S1')), first, ['--repo', 'orders-api']).code, 0);
  });

  test('the check fails closed where the format is not met: a malformed heading, a missing path', () => {
    const { dir, first } = repo(ORDERS);
    const dashed = [rule('S1', { Test: '`test/gone.test.js` › `S1 keeps every unresolved problem visible`' }), rule('S2').replace('### S2 ·', '### S2 —')].join('\n');
    const heading = check(dir, summary(first, dashed), first);
    assert.equal(heading.code, 3);
    assert.match(heading.out.reasons.join('\n'), /malformed rule heading "### S2 — Every unresolved problem stays visible"/);
    assert.match(heading.out.reasons.join('\n'), /S1: test file test\/gone.test.js is missing/);
    const typo = check(dir, summary(first, rule('S1', { Paths: '`src/order.js`' })), first);
    assert.equal(typo.code, 3);
    assert.match(typo.out.reasons.join('\n'), new RegExp(`S1: path src/order.js is missing at ${first}`));
  });

  test('headings are read as Markdown reads them: up to three leading spaces and closing hashes', () => {
    const { dir, first } = repo(ORDERS);
    // An indented heading is still a heading: its rule stands alone and is checked, never merged into S1.
    for (const indent of [' ', '  ', '   ']) {
      const body = [rule('S1'), `${indent}${rule('S2', { Test: '`test/gone.test.js` › `S2 restart keeps holds`' })}`].join('\n');
      const { code, out } = check(dir, summary(first, body), first);
      assert.equal(code, 3, `indent ${indent.length}: ${JSON.stringify(out)}`);
      assert.deepEqual(out.rules.map(({ id, status }) => [id, status]), [['S1', 'current'], ['S2', 'invalid']], `indent ${indent.length}`);
      assert.match(out.reasons.join('\n'), /S2: test file test\/gone.test.js is missing/);
      const dashed = check(dir, summary(first, [rule('S1'), `${indent}${rule('S2').replace('### S2 ·', '### S2 —')}`].join('\n')), first);
      assert.match(dashed.out.reasons.join('\n'), /malformed rule heading "### S2 — Every unresolved problem stays visible"/, `indent ${indent.length}`);
    }
    const section = summary(first, rule('S1')).replace('## State rules', '  ## State rules');
    assert.deepEqual(check(dir, section, first).out.rules.map(({ id }) => id), ['S1'], 'an indented section heading is the section');
    const closed = check(dir, summary(first, rule('S1').replace(' · Every unresolved problem stays visible', ' · Every unresolved problem stays visible ###')), first);
    assert.equal(closed.code, 0, JSON.stringify(closed.out));
    assert.equal(parseStateRules(summary(first, rule('S1').replace('visible', 'visible ##'))).rules[0].title, 'Every unresolved problem stays visible');
    // Four spaces make body text, not a heading, so S2 is not a rule, and its fields repeat S1's.
    const code = parseStateRules(summary(first, [rule('S1'), `    ${rule('S2')}`].join('\n')));
    assert.deepEqual(code.rules.map(({ id }) => id), ['S1']);
    assert.ok(code.malformed.includes('S1: repeated field Test'), JSON.stringify(code.malformed));
  });

  test('every other line in State rules is malformed, and a repeated field is never overwritten', () => {
    // Any other way of writing S2's heading must fail the check, never merge S2's fields into S1.
    const { dir, first } = repo(ORDERS);
    const s2 = rule('S2', { Test: '`test/gone.test.js` › `S2 restart keeps holds`' });
    const title = 'S2 · Every unresolved problem stays visible';
    const forms = {
      'a level-1 heading': s2.replace(`### ${title}`, `# ${title}`),
      'a level-2 heading': s2.replace(`### ${title}`, `## ${title}`),
      'a setext heading': s2.replace(`### ${title}`, `${title}\n---`),
      'a blockquote heading': s2.replace(`### ${title}`, `> ### ${title}`),
      'a list-item heading': s2.replace(`### ${title}`, `- ### ${title}`),
      'a bold title': s2.replace(`### ${title}`, `**${title}**`),
    };
    for (const [name, form] of Object.entries(forms)) {
      const { code, out } = check(dir, summary(first, [rule('S1'), form].join('\n')), first);
      assert.equal(code, 3, `${name}: ${JSON.stringify(out)}`);
      assert.match(out.reasons.join('\n'), /malformed /, name);
      assert.deepEqual(out.rules.map(({ id }) => id), ['S1'], name);
      assert.ok(!out.rules[0].reasons.some((reason) => reason.includes('gone.test.js')), `${name}: S2's fields merged into S1`);
    }
    const repeated = check(dir, summary(first, `${rule('S1')}- Test: \`test/gone.test.js\` › \`S2 restart keeps holds\`\n`), first);
    assert.equal(repeated.code, 3, JSON.stringify(repeated.out));
    assert.match(repeated.out.reasons.join('\n'), /S1: repeated field Test/);
    // A field may wrap onto an indented continuation line; it stays part of that field.
    const wrapped = rule('S1').replace('- Sequences: pay → failPayment;', '- Sequences: pay → failPayment;\n  pay → rejectRefund;');
    assert.equal(check(dir, summary(first, wrapped), first).code, 0);
  });

  test('a criterion with its parent requirements is a known source', () => {
    const { dir, first } = repo(ORDERS);
    const { code, out } = check(dir, summary(first, [rule('S1', { Source: 'AC1 (R10)' }), rule('S2', { Source: 'AC2 (R5, R6); design: retries' })].join('\n')), first);
    assert.equal(code, 0, JSON.stringify(out));
  });

  test('reads the summary from stdin when its path is -', () => {
    const { dir, first } = repo(ORDERS);
    const result = spawnSync(process.execPath, [CLI, 'check', '-', '--commit', first, '--checkout', dir],
      { encoding: 'utf8', input: summary(first, rule('S1')) });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(JSON.parse(result.stdout).rules[0].status, 'current');
  });

  test('usage errors exit 1', () => {
    const result = spawnSync(process.execPath, [CLI, 'check'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /usage/);
  });
});
