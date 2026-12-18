#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  state-rules.mjs check <summary | -> --commit <sha> [--checks <report>] [--checkout <dir>]`;
const fullSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const REQUIRED = ['Source', 'Operations', 'Shared state', 'Failure and recovery', 'Sequences', 'Paths', 'Test', 'Result'];
const FIELDS = [...REQUIRED, 'Run', 'Replay'];
const SOURCE = /^(?:(?:AC|R|F)\d+(?:\s*\(\s*R\d+(?:\s*,\s*R\d+)*\s*\))?|(?:design|adr|domain|contract):\s*\S.*)$/i;
const TEST_REF = /`([^`]+)`\s*(?:›|>)\s*`([^`]+)`/;

/**
 * Reads lines as Markdown does: up to three leading spaces carry no meaning, and an ATX heading
 * loses its closing hashes. Four or more spaces make body text, left as it is.
 */
function asMarkdown(markdown) {
  return markdown.replaceAll('\r\n', '\n').split('\n').map((line) => {
    if (/^ {4}/.test(line)) return line;
    const text = line.replace(/^ {1,3}/, '');
    const heading = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(text);
    return heading ? (heading[2] ? `${heading[1]} ${heading[2]}` : heading[1]) : text;
  }).join('\n');
}

/**
 * Parses a report's state-rule summary: the header `Commit:` (before the first `## `), the
 * `## State rules` section, its `none: <reason>` line and each `### S<n> · <rule>` block's fields.
 * Any other `###` line is kept as malformed, and the fields under it belong to no rule.
 */
export function parseStateRules(markdown) {
  const text = asMarkdown(markdown);
  const [header, ...sections] = text.split(/^## /m);
  const commit = /^Commit:[ \t]*(\S+)/m.exec(header)?.[1] ?? null;
  const section = sections.find((part) => /^State rules[ \t]*\n/.test(part));
  if (section === undefined) return { commit, hasSection: false, stateless: null, rules: [], malformed: [] };
  let stateless = null;
  const rules = [];
  const malformed = [];
  let current = null;
  for (const line of section.split('\n').slice(1)) {
    const heading = /^###[ \t]+(\S+)[ \t]+[·-][ \t]+(.*?)[ \t]*$/.exec(line);
    if (heading) {
      current = { id: heading[1], title: heading[2], fields: {} };
      rules.push(current);
      continue;
    }
    if (/^###/.test(line)) {
      malformed.push(line.trim());
      current = { fields: {} };
      continue;
    }
    const none = /^none:[ \t]*(.*?)[ \t]*$/i.exec(line);
    if (none && rules.length === 0) {
      stateless = none[1];
      continue;
    }
    const field = /^[-*][ \t]+([A-Za-z][A-Za-z ]*?):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (field && current && FIELDS.includes(field[1])) current.fields[field[1]] = field[2];
  }
  return { commit, hasSection: true, stateless, rules, malformed };
}

function gitIn(checkout) {
  return (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function succeeds(run, ...args) {
  try {
    run(...args);
    return true;
  } catch {
    return false;
  }
}

/** Whether a report cell names `scenario` whole, not as part of a longer name. */
function names(where, scenario) {
  const escaped = scenario.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w./-])${escaped}(?![\\w/-]|\\.[\\w/-])`).test(where);
}

/**
 * The `## Evidence` section of a verification report: whether it reads `Evidence: off`, and
 * `{ result, where }` per row of its table.
 */
function evidenceOf(report) {
  const section = report.split(/^## /m).find((part) => part.startsWith('Evidence\n')) ?? '';
  const rows = [...section.matchAll(/^\|([^|\n]*)\|([^|\n]*)\|(.*)\|[ \t]*$/gm)]
    .map(([, , result, where]) => ({ result: result.trim().toLowerCase(), where: where.trim() }))
    .filter(({ result }) => result && !/^-+$/.test(result) && result !== 'result');
  return { off: /^Evidence:[ \t]*off[ \t]*$/m.test(section), rows };
}

/**
 * Classifies a `Run: e2e` rule by the rows naming its scenario: a `fail` row fails the rule, an
 * `evidence` (or `pass`) row passes it, and anything else is a gap the caller names and never
 * withholds on: no report, `Evidence: off`, a gap row or no row at all.
 */
function e2eOutcome(evidence, scenario) {
  if (evidence === null) return { gap: 'no checks report at the commit' };
  const rows = evidence.rows.filter(({ where }) => names(where, scenario));
  const failed = rows.find(({ result }) => result === 'fail');
  if (failed) return { fail: failed.where };
  if (rows.some(({ result }) => ['evidence', 'pass'].includes(result))) return {};
  if (evidence.off) return { gap: 'the checks report has Evidence: off' };
  const gap = rows.find(({ result }) => result === 'gap');
  return { gap: gap ? `gap: ${gap.where}` : 'no evidence row in the checks report names it' };
}

/**
 * Checks a state-rule summary against `commit`: each rule's ID, source, required fields, test
 * reference at the commit and result, drift since the summary's own commit and, for `Run: e2e`
 * rules, the row naming its scenario in the `checks` report stamped at the commit (see
 * e2eOutcome). Runs no tests.
 */
export function checkStateRules({ summary, commit, checkout = '.', checks = null }) {
  const git = gitIn(checkout);
  const parsed = parseStateRules(summary);
  const reasons = [];
  const gaps = [];
  const result = (rules = []) => ({
    valid: reasons.length === 0,
    commit,
    summaryCommit: parsed.commit,
    stateless: parsed.stateless !== null && parsed.stateless !== '' && parsed.rules.length === 0,
    rules,
    reasons,
    gaps,
  });

  if (!parsed.commit) reasons.push('summary has no Commit line');
  if (!parsed.hasSection) {
    reasons.push('report has no State rules section');
    return result();
  }
  for (const line of parsed.malformed) reasons.push(`malformed rule heading "${line}": write ### S<n> · <rule>`);
  if (parsed.stateless !== null && parsed.rules.length > 0) reasons.push('State rules: none and rules are both present');
  if (parsed.rules.length === 0) {
    if (parsed.stateless === null) reasons.push('State rules holds neither a rule nor a none line');
    else if (parsed.stateless === '') reasons.push('State rules: none needs a reason');
    return result();
  }

  let summaryCommit = null;
  if (parsed.commit) {
    if (succeeds(git, 'merge-base', '--is-ancestor', parsed.commit, commit)) summaryCommit = parsed.commit;
    else reasons.push(`summary commit ${parsed.commit} is not in history of ${commit}`);
  }

  let evidence = null;
  if (checks !== null) {
    checks = asMarkdown(checks);
    const stamped = /^Commit:[ \t]*(\S+)/m.exec(checks)?.[1];
    if (stamped?.toLowerCase() !== commit.toLowerCase()) reasons.push(`checks report ran on ${stamped ?? 'no commit'}, pinned commit is ${commit}`);
    else evidence = evidenceOf(checks);
  }

  const seen = new Set();
  const rules = parsed.rules.map(({ id, fields }) => {
    const invalid = [];
    const stale = [];
    if (!/^S\d+$/.test(id)) invalid.push(`rule ID must be S<n>`);
    if (seen.has(id)) invalid.push('duplicate rule ID');
    seen.add(id);
    for (const name of REQUIRED) if (!fields[name]) invalid.push(`no ${name}`);

    for (const source of (fields.Source ?? '').split(/[,;](?![^(]*\))/).map((item) => item.trim()).filter(Boolean)) {
      if (!SOURCE.test(source)) {
        invalid.push(`source "${source}" is not a criterion, requirement, finding, design, adr, domain or contract reference`);
      }
    }

    const paths = [...(fields.Paths ?? '').matchAll(/`([^`]+)`/g)].map(([, path]) => path);
    if (fields.Paths && paths.length === 0) invalid.push('Paths must list backticked files');
    for (const path of paths) if (!succeeds(git, 'cat-file', '-e', `${commit}:${path}`)) invalid.push(`path ${path} is missing at ${commit}`);

    const ref = fields.Test ? TEST_REF.exec(fields.Test) : null;
    if (fields.Test && !ref) invalid.push('Test must name `<path>` › `<test>`');
    if (ref) {
      const [, testPath, testName] = ref;
      if (!succeeds(git, 'cat-file', '-e', `${commit}:${testPath}`)) invalid.push(`test file ${testPath} is missing at ${commit}`);
      else if (!git('show', `${commit}:${testPath}`).includes(testName)) invalid.push(`test "${testName}" is not in ${testPath} at ${commit}`);
      paths.push(testPath);
    }

    const outcome = (fields.Result ?? '').toLowerCase();
    if (fields.Result && !['pass', 'fail'].includes(outcome)) invalid.push('Result must be pass or fail');
    if (outcome === 'fail') invalid.push(fields.Replay ? `Result is fail: replay ${fields.Replay}` : 'a fail Result needs Replay');

    const run = (fields.Run ?? 'checks').toLowerCase();
    if (!['checks', 'e2e'].includes(run)) invalid.push('Run must be checks or e2e');
    if (run === 'e2e' && ref) {
      const { fail, gap } = e2eOutcome(evidence, ref[2]);
      if (fail) invalid.push(`${ref[2]} fails in the checks report: ${fail}`);
      else if (gap) gaps.push(`${id}: no e2e evidence for ${ref[2]}: ${gap}`);
    }

    if (summaryCommit && summaryCommit.toLowerCase() !== commit.toLowerCase() && paths.length > 0) {
      const changed = git('diff', '--name-only', summaryCommit, commit, '--', ...paths).split('\n').filter(Boolean);
      for (const file of changed) stale.push(`${file} changed since ${summaryCommit}; refresh the entry`);
    }

    reasons.push(...[...invalid, ...stale].map((reason) => `${id}: ${reason}`));
    return { id, status: invalid.length > 0 ? 'invalid' : stale.length > 0 ? 'stale' : 'current', reasons: [...invalid, ...stale] };
  });
  return result(rules);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: options, positionals } = parseArgs({
      allowPositionals: true,
      options: { commit: { type: 'string' }, checks: { type: 'string' }, checkout: { type: 'string' } },
    });
    const [command, summaryPath] = positionals;
    if (command !== 'check' || !summaryPath || !fullSha.test(options.commit ?? '')) throw new Error(USAGE);
    const checkout = options.checkout ?? '.';
    const commit = gitIn(checkout)('rev-parse', '--verify', `${options.commit}^{commit}`);
    const result = checkStateRules({
      summary: readFileSync(summaryPath === '-' ? 0 : summaryPath, 'utf8'),
      commit,
      checkout,
      checks: options.checks ? readFileSync(options.checks, 'utf8') : null,
    });
    console.log(JSON.stringify(result));
    if (!result.valid) process.exitCode = 3;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
