#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  state-rules.mjs check <summary | -> --commit <sha> [--checks <report>] [--checkout <dir>] [--repo <name>]`;
const fullSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const REQUIRED = ['Source', 'Operations', 'Shared state', 'Failure and recovery', 'Sequences', 'Paths', 'Test', 'Result'];
const FIELDS = [...REQUIRED, 'Run', 'Replay'];
const SOURCE = /^(?:(?:AC|R|F)\d+(?:\s*\(\s*R\d+(?:\s*,\s*R\d+)*\s*\))?|(?:design|adr|domain|contract):\s*\S.*)$/i;
const TEST_REF = /`([^`]+)`\s*(?:›|>)\s*`([^`]+)`/;

/** Reads a line as Markdown does: up to three leading spaces carry no meaning, and an ATX heading
 * loses its closing hashes. Four or more spaces make body text, left as it is. */
function asMarkdownLine(line) {
  if (/^ {4}/.test(line)) return line;
  const text = line.replace(/^ {1,3}/, '');
  const heading = /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(text);
  return heading ? (heading[2] ? `${heading[1]} ${heading[2]}` : heading[1]) : text;
}

const asMarkdown = (markdown) => markdown.replaceAll('\r\n', '\n').split('\n').map(asMarkdownLine).join('\n');

/**
 * Parses a report's state-rule summary: the header `Commit:` (before the first `## `) and the
 * `## State rules` section, which runs to the next `## ` heading that is not a rule. Inside it every
 * non-blank line is a `### S<n> · <rule>` heading, a `- <Field>: <value>` line, a `none: <reason>`
 * line or an indented continuation of the field above; any other line, and a repeated field, is
 * kept in `malformed`, and the fields after a malformed line belong to no rule.
 */
export function parseStateRules(markdown) {
  const raw = markdown.replaceAll('\r\n', '\n').split('\n');
  const lines = raw.map(asMarkdownLine);
  const firstSection = lines.findIndex((line) => line.startsWith('## '));
  const header = firstSection === -1 ? lines : lines.slice(0, firstSection);
  const commit = header.map((line) => /^Commit:[ \t]*(\S+)/.exec(line)?.[1]).find(Boolean) ?? null;
  const start = lines.findIndex((line) => /^## State rules[ \t]*$/.test(line));
  if (start === -1) return { commit, hasSection: false, stateless: null, rules: [], malformed: [] };
  let stateless = null;
  const rules = [];
  const malformed = [];
  let current = null;
  let field = null;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^## /.test(line) && !/^## S\d+\b/.test(line)) break;
    if (line.trim() === '') continue;
    const heading = /^###[ \t]+(\S+)[ \t]+[·-][ \t]+(.*?)[ \t]*$/.exec(line);
    const entry = /^[-*][ \t]+([A-Za-z][A-Za-z ]*?):[ \t]*(.*?)[ \t]*$/.exec(line);
    const none = /^none:[ \t]*(.*?)[ \t]*$/i.exec(line);
    if (heading) {
      current = { id: heading[1], title: heading[2], fields: {} };
      rules.push(current);
      field = null;
    } else if (entry && current && FIELDS.includes(entry[1])) {
      if (entry[1] in current.fields) malformed.push(`${current.id ?? 'a malformed rule'}: repeated field ${entry[1]}`);
      else current.fields[entry[1]] = entry[2];
      field = entry[1];
    } else if (none && !current) {
      stateless ??= none[1];
    } else if (field && /^[ \t]/.test(raw[index]) && !line.startsWith('#')) {
      current.fields[field] = `${current.fields[field]} ${line.trim()}`.trim();
    } else {
      malformed.push(/^#/.test(line) ? `malformed rule heading "${line.trim()}": write ### S<n> · <rule>`
        : `malformed line "${line.trim()}" in State rules: write ### S<n> · <rule>, a known field, none: <reason> or an indented continuation`);
      current = { fields: {} };
      field = null;
    }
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
 * `{ criterion, result, where }` per row of its table.
 */
function evidenceOf(report) {
  const section = report.split(/^## /m).find((part) => part.startsWith('Evidence\n')) ?? '';
  const rows = [...section.matchAll(/^\|([^|\n]*)\|([^|\n]*)\|(.*)\|[ \t]*$/gm)]
    .map(([, criterion, result, where]) => ({ criterion: criterion.trim(), result: result.trim().toLowerCase(), where: where.trim() }))
    .filter(({ result }) => result && !/^-+$/.test(result) && result !== 'result');
  return { off: /^Evidence:[ \t]*off[ \t]*$/m.test(section), rows };
}

/**
 * Why a `Run: e2e` rule fails against the checks report, or null: a `fail` row naming its scenario
 * fails it, an `evidence`, `pass` or `gap` row naming it passes it, and so does a `gap` row recorded
 * for one of its `criteria` (a budget-blocked run executes no scenario, so its gap rows name only the
 * obstacle). A gap stays in the report, which the route reads. No such row, as with `Evidence: off`,
 * makes the rule invalid.
 */
/** The criterion and requirement IDs a `Source` value or a criterion cell names (`AC2 (R4)` → AC2, R4); prose sources name none. */
function criterionIds(text) {
  return text.split(/[,;](?![^(]*\))/).map((item) => item.trim())
    .filter((item) => /^(?:AC|R|F)\d+\b/i.test(item))
    .flatMap((item) => item.match(/\b(?:AC|R|F)\d+\b/gi) ?? [])
    .map((id) => id.toUpperCase());
}

function e2eFailure(evidence, scenario, criteria) {
  const rows = evidence.rows.filter(({ where }) => names(where, scenario));
  const failed = rows.find(({ result }) => result === 'fail');
  if (failed) return `${scenario} fails in the checks report: ${failed.where}`;
  if (rows.some(({ result }) => ['evidence', 'pass', 'gap'].includes(result))) return null;
  if (evidence.rows.some(({ criterion, result }) => result === 'gap' && criterionIds(criterion).some((id) => criteria.includes(id)))) return null;
  return `no row in the checks report names ${scenario}: ${evidence.off ? 'the report has Evidence: off; ' : ''}`
    + "the build's E2E run must execute it, or move the sequence test into the suite and drop Run: e2e";
}

/**
 * Checks a state-rule summary against `commit`: each rule's ID, source, required fields, test
 * reference at the commit and result, drift since the summary's own commit and, for `Run: e2e`
 * rules, the row naming its scenario in the `checks` report stamped at the commit (see e2eFailure;
 * without a report the row is left to the handoff). With `repo` (across repos) a `Run: e2e` rule is
 * invalid: its test belongs in that repo's own suite. Runs no tests.
 */
export function checkStateRules({ summary, commit, checkout = '.', checks = null, repo = null }) {
  const git = gitIn(checkout);
  const parsed = parseStateRules(summary);
  const reasons = [];
  const result = (rules = []) => ({
    valid: reasons.length === 0,
    commit,
    summaryCommit: parsed.commit,
    stateless: parsed.stateless !== null && parsed.stateless !== '' && parsed.rules.length === 0,
    rules,
    reasons,
  });

  if (!parsed.commit) reasons.push('summary has no Commit line');
  if (!parsed.hasSection) {
    reasons.push('report has no State rules section');
    return result();
  }
  reasons.push(...parsed.malformed);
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
    if (run === 'e2e' && repo !== null) invalid.push(`Run: e2e is not allowed across repos: put the sequence test in ${repo}'s own suite`);
    else if (run === 'e2e' && ref && evidence) {
      const criteria = criterionIds(fields.Source ?? '');
      const failure = e2eFailure(evidence, ref[2], criteria);
      if (failure) invalid.push(failure);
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
      options: { commit: { type: 'string' }, checks: { type: 'string' }, checkout: { type: 'string' }, repo: { type: 'string' } },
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
      repo: options.repo ?? null,
    });
    console.log(JSON.stringify(result));
    if (!result.valid) process.exitCode = 3;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
