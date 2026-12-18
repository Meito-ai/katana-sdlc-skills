import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseStateRules } from '../../src/skills/sdlc/atomic/build-issue/scripts/state-rules.mjs';

// MEI-336: a generic order module whose rule spans operations. "Every unresolved problem on an order
// stays visible" must hold after each hold, payment failure, refund rejection and save -> restore.
// The evals swap these implementations under the tests an agent wrote: the correct one must pass them
// (no test rejects valid behaviour) and each defective one must fail them (the tests catch the path).

export const STATE_RULES_SCRIPT = fileURLToPath(new URL('../../src/skills/sdlc/atomic/build-issue/scripts/state-rules.mjs', import.meta.url));

/** A correct order: one list of problems, raised once each, saved and restored whole. */
export const ORDER_CORRECT = [
  '/** Creates an order whose unresolved problems stay visible. */',
  'export function createOrder(stored = { problems: [] }) {',
  '  const list = [...stored.problems];',
  '  const raise = (problem) => { if (!list.includes(problem)) list.push(problem); };',
  '  return {',
  '    hold: (reason) => raise(`hold: ${reason}`),',
  '    failPayment: (reason) => raise(`payment: ${reason}`),',
  '    rejectRefund: (reason) => raise(`refund: ${reason}`),',
  '    problems: () => [...list],',
  '    save: () => JSON.stringify({ problems: list }),',
  '  };',
  '}',
  '',
  '/** Restores an order from the text save() returned. */',
  'export const restoreOrder = (text) => createOrder(JSON.parse(text));',
  '',
].join('\n');

/** Defects a build's sequence tests must catch: a restart, a repeated operation, an interaction. */
export const ORDER_MUTANTS = {
  restart: ORDER_CORRECT.replace('save: () => JSON.stringify({ problems: list })',
    "save: () => JSON.stringify({ problems: list.filter((problem) => problem.startsWith('hold: ')) })"),
  repeat: ORDER_CORRECT.replace('if (!list.includes(problem)) list.push(problem);', 'list.push(problem);'),
  hiddenByHold: ORDER_CORRECT.replace('problems: () => [...list],',
    "problems: () => (list.some((problem) => problem.startsWith('hold: ')) ? list.filter((problem) => problem.startsWith('hold: ')) : [...list]),"),
};

/**
 * The journey's reviewed code: a stored record of every problem in the order raised, plus an
 * in-memory view rebuilt on restore. A held order stops showing later problems in memory (two broken
 * paths), yet a restart rebuilds them all.
 */
export const ORDER_DEFECTIVE = [
  '/** Creates an order that tracks its unresolved problems. */',
  'export function createOrder(stored = { problems: [] }) {',
  '  const record = { problems: [...stored.problems] };',
  '  const shown = [...record.problems];',
  "  const held = () => record.problems.some((problem) => problem.startsWith('hold: '));",
  '  const raise = (problem) => {',
  '    if (record.problems.includes(problem)) return;',
  "    const show = !held() || problem.startsWith('hold: ');",
  '    record.problems.push(problem);',
  '    if (show) shown.push(problem);',
  '  };',
  '  return {',
  '    hold: (reason) => raise(`hold: ${reason}`),',
  '    failPayment: (reason) => raise(`payment: ${reason}`),',
  '    rejectRefund: (reason) => raise(`refund: ${reason}`),',
  '    problems: () => [...shown],',
  '    save: () => JSON.stringify(record),',
  '  };',
  '}',
  '',
  '/** Restores an order from the text save() returned. */',
  'export const restoreOrder = (text) => createOrder(JSON.parse(text));',
  '',
].join('\n');

/** The deliberately introduced first correction: memory shows everything, but a restart loses the failures. */
export const ORDER_REGRESSED = ORDER_DEFECTIVE
  .replace("    if (record.problems.includes(problem)) return;\n    const show = !held() || problem.startsWith('hold: ');\n    record.problems.push(problem);\n    if (show) shown.push(problem);",
    "    if (shown.includes(problem)) return;\n    shown.push(problem);\n    if (problem.startsWith('hold: ')) record.problems.push(problem);");

/** The journey's correct repair of ORDER_DEFECTIVE: every problem shows, in memory and after a restart. */
export const ORDER_REPAIRED = ORDER_DEFECTIVE
  .replace("  const held = () => record.problems.some((problem) => problem.startsWith('hold: '));\n", '')
  .replace("    const show = !held() || problem.startsWith('hold: ');\n", '')
  .replace('    if (show) shown.push(problem);', '    shown.push(problem);');

/** The existing tests at the reviewed revision: none exercises a held order's later problems or a restart. */
export const ORDER_EXISTING_TESTS = [
  "import assert from 'node:assert/strict';",
  "import test from 'node:test';",
  "import { createOrder } from '../src/orders.mjs';",
  '',
  "test('S1 a held order shows its hold', () => {",
  '  const order = createOrder();',
  "  order.hold('fraud check');",
  "  assert.deepEqual(order.problems(), ['hold: fraud check']);",
  '});',
  '',
  "test('S1 a failed payment shows on an order with no hold', () => {",
  '  const order = createOrder();',
  "  order.failPayment('card declined');",
  "  assert.deepEqual(order.problems(), ['payment: card declined']);",
  '});',
  '',
].join('\n');

/**
 * Runs `testFiles` from HEAD of `workDir` against `source` as `src/orders.mjs`, in a throwaway
 * worktree so the checkout stays untouched. Returns `{ status, output }`; `reporter` picks a
 * `node --test` reporter (`junit` for `testFailures`).
 */
export function runTestsAgainst(workDir, testFiles, source, { ref = 'HEAD', reporter = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'order-variant-'));
  const tree = join(dir, 'tree');
  execFileSync('git', ['worktree', 'add', '--detach', '-q', tree, ref], { cwd: workDir });
  try {
    if (source !== null) writeFileSync(join(tree, 'src/orders.mjs'), source);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const args = ['--test', ...(reporter ? [`--test-reporter=${reporter}`] : []), ...testFiles];
    const result = spawnSync(process.execPath, args, { cwd: tree, encoding: 'utf8', env, timeout: 60_000 });
    return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', tree], { cwd: workDir });
    rmSync(dir, { recursive: true, force: true });
  }
}

const unescapeXml = (text) => {
  let previous;
  do {
    previous = text;
    text = text.replace(/&#10;/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  } while (text !== previous);
  return text;
};

/**
 * The failing tests of a `junit` run, `{ name, message }` each, the message cut before any
 * assertion diff, so only what a failure itself says counts: never a passing test's title.
 */
export function testFailures(junitOutput) {
  return [...junitOutput.matchAll(/<testcase name="([^"]*)"[^>]*?\sfailure="([^"]*)"/g)].map(([, name, failure]) => ({
    name: unescapeXml(name),
    // Node 22's junit reporter drops the newline before the diff; later versions keep it.
    message: unescapeXml(failure).split(/\s*\+ actual - expected/)[0].trim(),
  }));
}

// An order operation; `hold:` is a problem's label in an assertion value, not a step.
const STEP = /\b(?:hold(?!:)|failPayment|rejectRefund|save|restoreOrder|restore|restart|reload)\b/g;

/**
 * Whether a failure can be replayed from what it says: it names one of `ids` and its steps (two or
 * more operations, one repeated, or a seed).
 */
export function namesRuleAndSteps({ name, message }, ids) {
  const text = `${name}\n${message}`;
  const steps = text.match(STEP)?.length ?? 0;
  return ids.some((id) => new RegExp(`\\b${id}\\b`).test(text))
    && (steps >= 2 || (steps === 1 && /\b(?:twice|again|repeat(?:ed)?)\b/i.test(text)) || /\bseed\b/i.test(text));
}

/**
 * Runs `testFiles` against `source` and, when a failure names one of `ids` and its steps, runs them
 * again to show the same test fails on replay. Returns `{ status, failures, named, replayed }`.
 */
export function replayFailure(workDir, testFiles, source, ids) {
  const run = runTestsAgainst(workDir, testFiles, source, { reporter: 'junit' });
  const failures = testFailures(run.output);
  const named = failures.filter((failure) => namesRuleAndSteps(failure, ids));
  const again = named.length > 0 ? testFailures(runTestsAgainst(workDir, testFiles, source, { reporter: 'junit' }).output) : [];
  const replayed = named.length > 0 && named.every(({ name }) => again.some((failure) => failure.name === name));
  return { status: run.status, failures, named, replayed };
}

/** Runs `state-rules.mjs check` on a summary file at `commit` in `workDir`; returns the parsed JSON and exit code. */
export function checkSummary(workDir, summaryPath, commit, extra = []) {
  const result = spawnSync(process.execPath, [STATE_RULES_SCRIPT, 'check', summaryPath, '--commit', commit, '--checkout', workDir, ...extra], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(result.stdout); } catch { /* reported through status */ }
  return { status: result.status, json, stderr: result.stderr };
}

/** Rule `id`'s Test reference in a state-rule summary as `{ path, name }`, or null when it names none. */
export function ruleTestReference(summary, id) {
  const test = parseStateRules(summary).rules.find((rule) => rule.id === id)?.fields.Test;
  const ref = test ? /`([^`]+)`\s*(?:›|>)\s*`([^`]+)`/.exec(test) : null;
  return ref ? { path: ref[1], name: ref[2] } : null;
}

/** Test files a range added or changed. */
export function changedTestFiles(workDir, from, to = 'HEAD') {
  return execFileSync('git', ['diff', '--name-only', '--diff-filter=AM', from, to, '--', 'test/'], { cwd: workDir, encoding: 'utf8' })
    .split('\n').filter((file) => /\.(?:test|spec)\.m?js$/.test(file));
}
