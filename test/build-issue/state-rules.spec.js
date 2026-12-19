import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';

import { checkStateRules, parseStateRules } from '../../src/skills/sdlc/atomic/build-issue/scripts/state-rules.mjs';

// MEI-336 (AC1, AC2, AC4, AC5): the state-rule summary and its mechanical check.

const CLI = new URL('../../src/skills/sdlc/atomic/build-issue/scripts/state-rules.mjs', import.meta.url).pathname;

const SCRATCH = mkdtempSync(join(tmpdir(), 'state-rules-suite-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
let scratchSeq = 0;

function repoHandle(dir) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const commit = (changes, message) => {
    for (const [path, content] of Object.entries(changes)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit };
}

function makeRepo(files, dir) {
  mkdirSync(dir, { recursive: true });
  const { git, commit } = repoHandle(dir);
  git('init', '-q');
  git('config', 'user.email', 'spec@katana.local');
  git('config', 'user.name', 'Spec');
  return { dir, commit, first: commit(files, 'initial') };
}

let ordersTemplate = null;
function repo(files) {
  const dir = join(SCRATCH, `repo-${scratchSeq++}`);
  if (files === ORDERS) {
    if (!ordersTemplate) ordersTemplate = makeRepo(ORDERS, join(SCRATCH, 'orders-template'));
    cpSync(ordersTemplate.dir, dir, { recursive: true });
    const { commit } = repoHandle(dir);
    return { dir, commit, first: ordersTemplate.first };
  }
  return makeRepo(files, dir);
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
  if (extra.length === 0) {
    const out = checkStateRules({ summary: text, commit, checkout: dir });
    return { code: out.valid ? 0 : 3, stderr: '', out };
  }
  const path = join(SCRATCH, `summary-${scratchSeq++}.md`);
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

  test('an obsolete Run line fails its rule with a request for a suite test, whatever its value', () => {
    // Amendment r3: every rule's test runs in the owning repo's normal suite; a scenario cannot stand in.
    const { dir, first } = repo(ORDERS);
    for (const value of ['e2e', 'checks', '']) {
      const scenario = rule('S1', { Run: value, Test: '`eval/orders.scenario.js` › `orders/restart-keeps-problems`' });
      const { code, out } = check(dir, summary(first, scenario), first);
      assert.equal(code, 3, `Run: ${value}: ${JSON.stringify(out)}`);
      assert.equal(out.rules[0].status, 'invalid');
      assert.match(out.reasons.join('\n'), /S1: Run: .*is not supported: name a sequence test in the owning repo's normal suite; dropping the Run line alone adds no coverage/);
    }
  });

  test('neither an obsolete Run: e2e rule nor a missing suite test can be rescued by a verification report or budget gap', () => {
    const { dir, first } = repo(ORDERS);
    const report = join(mkdtempSync(join(tmpdir(), 'checks-')), 'checks.md');
    writeFileSync(report, [`Commit: ${first}`, '', '## Evidence', 'Evidence: on', '| Criterion | Result | Where |', '|---|---|---|',
      '| AC2 | evidence | orders/restart-keeps-problems |', '| AC3 | gap | budget block: estimated $3.60 exceeds the $2.50 ceiling |', ''].join('\n'));
    const e2e = rule('S1', { Run: 'e2e', Test: '`eval/orders.scenario.js` › `orders/restart-keeps-problems`' });
    const untested = rule('S1', { Test: undefined, Sequences: 'pay → failPayment → restart; the suite cannot drive a restart yet' });
    for (const [name, body] of [['Run: e2e', e2e], ['no suite test', untested]]) {
      for (const extra of [['--checks', report], ['--repo', 'orders-api']]) {
        const offered = check(dir, summary(first, body), first, extra);
        assert.equal(offered.code, 1, `${name} with ${extra[0]} must be a usage error, not a pass`);
      }
      assert.equal(check(dir, summary(first, body), first).code, 3, name);
    }
    assert.match(check(dir, summary(first, untested), first).out.reasons.join('\n'), /S1: no Test/);
  });

  test('a suite test passes for any approved source, in one repo and in a target checkout across repos', () => {
    const { dir, first } = repo(ORDERS);
    const body = ['F3', 'design: retries', 'domain: refunds', 'adr: 0007-order-storage'].map((source, index) => rule(`S${index + 1}`, { Source: source })).join('\n');
    const path = join(mkdtempSync(join(tmpdir(), 'summary-')), 'build.md');
    writeFileSync(path, summary(first, body));
    const single = spawnSync(process.execPath, [CLI, 'check', path, '--commit', first], { cwd: dir, encoding: 'utf8' });
    assert.equal(single.status, 0, single.stdout + single.stderr);
    assert.equal(check(dir, summary(first, body), first).code, 0, 'from the home repo with --checkout <target>');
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
    // Four spaces make body text, not a heading, so S2 is not a rule, and its heading is malformed.
    const code = parseStateRules(summary(first, [rule('S1'), `    ${rule('S2')}`].join('\n')));
    assert.deepEqual(code.rules.map(({ id }) => id), ['S1']);
    assert.ok(code.malformed.some((reason) => reason.startsWith('malformed rule heading "### S2')), JSON.stringify(code.malformed));
  });

  test('a rule block indented four spaces or a tab is malformed, never a continuation of the field above', () => {
    // F20: S1 ends with Test, so an appended S2 block would leave S1's reference intact and pass.
    const { dir, first } = repo(ORDERS);
    const s1 = rule('S1', { Result: undefined }).replace('- Test:', '- Result: pass\n- Test:');
    const s2 = rule('S2', { Test: '`test/gone.test.js` › `S2 restart keeps holds`' });
    for (const indent of ['    ', '\t']) {
      const nested = s2.split('\n').map((line) => (line ? `${indent}${line}` : line)).join('\n');
      const { code, out } = check(dir, summary(first, [s1, nested].join('\n')), first);
      assert.equal(code, 3, `indent ${JSON.stringify(indent)}: ${JSON.stringify(out)}`);
      assert.match(out.reasons.join('\n'), /malformed rule heading "### S2/);
      assert.equal(parseStateRules(summary(first, [s1, nested].join('\n'))).rules[0].fields.Test, '`test/orders.test.js` › `S1 keeps every unresolved problem visible`');
    }
  });

  test('a rule block behind blockquote or list markers is malformed under a field or a none line, never a continuation', () => {
    // F20: an absorbed S2 would leave S1's Test reference, or the none reason, intact and the check passing.
    const { dir, first } = repo(ORDERS);
    const s1 = rule('S1', { Result: undefined }).replace('- Test:', '- Result: pass\n- Test:');
    const s2 = rule('S2', { Test: '`test/gone.test.js` › `S2 restart keeps holds`' });
    const prefixes = {
      'an indented blockquote': '  > ',
      'a blockquote with no space': '  >',
      'a nested blockquote': '  > > ',
      'an indented list item': '  - ',
      'an ordered list item': '  1. ',
      'a list item in a blockquote': '  > - ',
      'a blockquote in a list item': '    + > ',
    };
    for (const [name, prefix] of Object.entries(prefixes)) {
      const hidden = s2.split('\n').map((line) => (line ? `${prefix}${line}` : line)).join('\n');
      for (const [above, body] of [['a field', [s1, hidden].join('\n')], ['a none line', `none: a pure formatter\n${hidden}`]]) {
        const { code, out } = check(dir, summary(first, body), first);
        assert.equal(code, 3, `${name} under ${above}: ${JSON.stringify(out)}`);
        assert.match(out.reasons.join('\n'), /malformed /, `${name} under ${above}`);
      }
      const parsed = parseStateRules(summary(first, [s1, hidden].join('\n')));
      assert.equal(parsed.rules[0].fields.Test, '`test/orders.test.js` › `S1 keeps every unresolved problem visible`', name);
    }
  });

  test('a field takes one line: a wrapped field value is malformed, whatever it opens with (r4)', () => {
    const { dir, first } = repo(ORDERS);
    const wraps = {
      'a wrapped list of sequences': ['- Sequences: pay → failPayment; pay → failPayment → restart',
        '- Sequences:\n  - pay → failPayment\n  - pay → failPayment → restart'],
      'a wrap that opens with a field name': ['- Failure and recovery: restore rebuilds every stored problem',
        '- Failure and recovery: restore rebuilds every stored problem;\n  Result: no problem is lost'],
      'a plain prose wrap': ['- Sequences: pay → failPayment;', '- Sequences: pay → failPayment;\n  pay → rejectRefund;'],
      'a test reference wrapped at its separator': ['- Test: `test/orders.test.js` › `S1', '- Test: `test/orders.test.js`\n  › `S1'],
    };
    for (const [name, [from, to]] of Object.entries(wraps)) {
      const { code, out } = check(dir, summary(first, rule('S1').replace(from, to)), first);
      assert.equal(code, 3, `${name}: ${JSON.stringify(out)}`);
      assert.match(out.reasons.join('\n'), /malformed line ".*" in State rules: .*a field takes one line/, name);
    }
    // On its one line, a test reference keeps either separator.
    for (const separator of ['›', '>']) {
      const ref = rule('S1', { Test: `\`test/orders.test.js\` ${separator} \`S1 keeps every unresolved problem visible\`` });
      assert.equal(check(dir, summary(first, ref), first).code, 0, separator);
    }
  });

  test('an indented rule title in another form is malformed, so the rule above never takes the next rule\'s evidence', () => {
    // F20, AC5: S1 lacks Test and Result; folding S2's title into S1's Paths would hand S2's evidence to S1.
    const { dir, first } = repo(ORDERS);
    const s1 = rule('S1', { Test: undefined, Result: undefined }).trimEnd();
    const evidence = '- Test: `test/orders.test.js` › `S1 keeps every unresolved problem visible`\n- Result: pass';
    const titles = {
      'a bold title': '  **S2 · Restart keeps holds**',
      'an underscored bold title': '  __S2 · Restart keeps holds__',
      'a setext title': '  S2 · Restart keeps holds\n  ---',
      'a setext title with =': '  S2 · Restart keeps holds\n  ===',
      'a bold title in a blockquote': '  > **S2 · Restart keeps holds**',
      'a bold ID only': '  **S2** · Restart keeps holds',
      'an em dash': '  **S2 — Restart keeps holds**',
      'a colon': '  S2: Restart keeps holds',
      'a title with no ID': '  **Restart keeps holds**',
    };
    for (const [name, title] of Object.entries(titles)) {
      const body = [s1, title, evidence].join('\n');
      const { code, out } = check(dir, summary(first, body), first);
      assert.equal(code, 3, `${name}: ${JSON.stringify(out)}`);
      assert.match(out.reasons.join('\n'), /malformed /, name);
      assert.match(out.reasons.join('\n'), /S1: no Test/, name);
      assert.equal(parseStateRules(summary(first, body)).rules[0].fields.Result, undefined, name);
    }
  });

  test('an indented Run line is rejected as obsolete, never read as a continuation of the field above', () => {
    // Amendment r3: a Run line hidden as a continuation must fail with the same request for a suite test.
    const { dir, first } = repo(ORDERS);
    const s1 = rule('S1', { Result: undefined }).replace('- Test:', '- Result: pass\n- Test:');
    for (const line of ['  Run: e2e', '    - Run: e2e', '  > - Run: e2e', '\tRun: e2e']) {
      const { code, out } = check(dir, summary(first, `${s1}${line}\n`), first);
      assert.equal(code, 3, `${JSON.stringify(line)}: ${JSON.stringify(out)}`);
      assert.match(out.reasons.join('\n'), /S1: Run: e2e is not supported: name a sequence test in the owning repo's normal suite/, JSON.stringify(line));
    }
  });

  test('a none reason may wrap onto an indented plain-text line, never one that opens with a marker or a field', () => {
    // F37 and r4: only a none reason wraps; a wrap that could hide a rule block is malformed.
    const { dir, first } = repo(ORDERS);
    const { code, out } = check(dir, summary(first, 'none: the change adds a pure formatter; no operation reads state\n  another writes'), first);
    assert.equal(code, 0, JSON.stringify(out));
    assert.equal(parseStateRules(summary(first, 'none: a pure formatter; no operation reads state\n  another writes')).stateless,
      'a pure formatter; no operation reads state another writes');
    assert.equal(check(dir, summary(first, 'none: a pure formatter\n- Test: `test/orders.test.js` › `S1 keeps every unresolved problem visible`'), first).code, 3);
    for (const wrap of ['  > no operation reads state', '  - no operation reads state', '  **S2 · Restart keeps holds**', '  Test: `test/orders.test.js` › `S1`']) {
      assert.equal(check(dir, summary(first, `none: a pure formatter\n${wrap}`), first).code, 3, JSON.stringify(wrap));
    }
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

  test('invalid summaries exit 3 from the CLI with structured JSON violations', () => {
    const { dir, first } = repo(ORDERS);
    const result = spawnSync(process.execPath, [CLI, 'check', '-', '--commit', first, '--checkout', dir],
      { encoding: 'utf8', input: summary(first, rule('S1', { Result: 'fail' })) });
    assert.equal(result.status, 3, result.stdout + result.stderr);
    const out = JSON.parse(result.stdout);
    assert.equal(out.valid, false);
    assert.equal(out.rules[0].status, 'invalid');
  });

  test('usage errors exit 1', () => {
    const result = spawnSync(process.execPath, [CLI, 'check'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /usage/);
  });

  test('build-issue/state-rules.md documents every required field parsed by state-rules.mjs', () => {
    const doc = readFileSync(new URL('../../src/skills/sdlc/atomic/build-issue/state-rules.md', import.meta.url), 'utf8');
    for (const field of ['Source:', 'Operations:', 'Shared state:', 'Failure and recovery:', 'Sequences:', 'Paths:', 'Test:', 'Result:']) {
      assert.ok(doc.includes(field), `build-issue/state-rules.md missing parser-required field ${field}`);
    }
  });
});
