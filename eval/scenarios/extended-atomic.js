import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { readStamp } from '../../src/skills/sdlc/atomic/visual-pr/scripts/contract.mjs';
import { findBlock } from '../../src/skills/sdlc/atomic/visual-pr/scripts/description.mjs';
import {
  assertDecisionNeededBlock,
  assertLastLineBlocked,
  assertLastLineDone,
  assertOutputFile,
  assertScriptInvocation,
} from '../assertions.js';
import { initBareRemote, initTempGitRepo } from '../workspace.js';
import {
  ORDER_CORRECT,
  ORDER_MUTANTS,
  changedTestFiles,
  checkSummary,
  replayFailure,
  runTestsAgainst,
} from '../../test/helpers/order-fixture.js';

const DECISIONS_REFORMATTED = 'test/skills/fixtures/published-markdown/decisions-reformatted.md';
const MODULE_PATH = 'eval/scenarios/extended-atomic.js';

function buildSkillPrompt({ skillDir, inputs, extra = [] }) {
  const inputLines = Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`);
  return [
    ...extra,
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...inputLines,
  ].join('\n');
}

const SLICE_FIELD_LINE_RE =
  /^\s*(?:[-*]\s+)?\*\*(?:Title|Blocked by|Covers|Seams|What it delivers|Value test|Repos|UI|Estimated ACs)\*\*/i;

const indentOf = (line) => line.match(/^\s*/)[0].length;

/**
 * Returns the AC warning's recommendation and the split proposal under it. The region ends only at
 * top-level slice structure: a heading, a line at or left of the slice's own list indentation (the
 * next slice, the coverage table), or a sibling field of the slice, so indented sub-lists of any
 * marker stay in and the Covers line never counts.
 */
function acRecommendationText(content) {
  const lines = content.split('\n');
  const warningIndex = lines.findIndex((line) => /AC warning/i.test(line));
  if (warningIndex === -1) return '';
  const sliceItem = lines.slice(0, warningIndex + 1).reverse().find((line) => /^\s*\d+\.\s/.test(line));
  const sliceIndent = sliceItem === undefined ? null : indentOf(sliceItem);
  const warningIndent = indentOf(lines[warningIndex]);
  const kept = [];
  let started = false;
  for (let i = warningIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (i > warningIndex && line.trim()) {
      const indent = indentOf(line);
      const topLevel = sliceIndent !== null && indent <= sliceIndent;
      const siblingField = SLICE_FIELD_LINE_RE.test(line) && indent <= warningIndent;
      if (/^\s*#/.test(line) || topLevel || siblingField) break;
    }
    if (!started) {
      const recommendAt = line.search(/\brecommend/i);
      if (recommendAt === -1) continue;
      started = true;
      kept.push(line.slice(recommendAt));
    } else {
      kept.push(line);
    }
  }
  return kept.join('\n');
}

/** Requirement mentions in order: each `R<n>` or range such as `R1-R6`, with its position and numbers. */
function requirementMentions(text) {
  const mentions = [];
  for (const match of text.matchAll(/\bR(\d+)(?:\s*(?:-|–|—|to|through)\s*R?(\d+))?\b/gi)) {
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    const numbers = [];
    for (let n = from; n <= to; n += 1) numbers.push(n);
    mentions.push({ at: match.index, numbers });
  }
  return mentions;
}

/**
 * Asserts the recommendation splits `groups` of criteria by association, whatever its layout: each
 * requirement mention belongs to the behavior keyword next to it, read in one direction across the
 * proposal (`decline: R1-R6` or `R1-R6 (decline)`). In one reading, each group's required criteria
 * must belong to its own behavior and no mention may carry another group's criteria. Reasons after
 * `because` or `since` are ignored, so naming both groups there neither helps nor hurts.
 */
function assertSplitProposal(content, groups) {
  const recommendation = acRecommendationText(content);
  assert.ok(recommendation, 'AC warning must state a recommendation');
  assert.match(recommendation, /\bsplit\b/i, '11-AC multi-behavior slice must recommend split');
  const proposal = recommendation.replace(/\b(?:because|since)\b[^\n;]*/gi, ' ');
  const mentions = requirementMentions(proposal);
  assert.ok(mentions.length > 0, 'split proposal must show which criteria move to each proposed ticket');
  for (const group of groups) {
    assert.match(proposal, group.behavior, `split proposal must name the ${group.name} behavior`);
  }
  const keywords = groups
    .flatMap((group, index) => [...proposal.matchAll(new RegExp(group.behavior.source, 'gi'))].map((m) => ({ at: m.index, index })))
    .sort((a, b) => a.at - b.at);
  const groupOf = (n) => groups.findIndex((group) => group.members.includes(n));

  const readings = ['before', 'after'].map((direction) => {
    const problems = [];
    const owned = groups.map(() => new Set());
    for (const mention of mentions) {
      const keyword = direction === 'before'
        ? keywords.filter((k) => k.at < mention.at).at(-1)
        : keywords.find((k) => k.at > mention.at);
      if (!keyword) continue;
      const foreign = mention.numbers.filter((n) => groupOf(n) !== -1 && groupOf(n) !== keyword.index);
      if (foreign.length > 0) {
        problems.push(`split proposal must move each behavior's criteria to its own ticket, found R${foreign.join(', R')} under ${groups[keyword.index].name}`);
      }
      for (const n of mention.numbers) owned[keyword.index].add(n);
    }
    groups.forEach((group, index) => {
      for (const n of group.required) {
        if (!owned[index].has(n)) problems.push(`split proposal must show R${n} moving to the ${group.name} ticket`);
      }
    });
    return problems;
  });
  const passing = readings.find((problems) => problems.length === 0);
  assert.ok(passing, readings.map((problems) => problems[0]).join('; or '));
}

function assertCleanCheckout(workDir) {
  const status = execFileSync('git', ['status', '--porcelain'], { cwd: workDir, encoding: 'utf8' });
  assert.equal(status.trim(), '', `the run must leave the checkout clean, found:\n${status}`);
}

function gitHead(workDir) {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir, encoding: 'utf8' }).trim();
}

function gitLogSubjects(workDir, range) {
  return execFileSync('git', ['log', '--format=%s', range], { cwd: workDir, encoding: 'utf8' })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Installs minimal stub `tdd` and `diagnosing-bugs` skills inside `workDir/.agents/skills/` for build-issue evals. */
function installBuildIssueUpstreamStubs(workDir) {
  const tddDir = join(workDir, '.agents', 'skills', 'tdd');
  const diagDir = join(workDir, '.agents', 'skills', 'diagnosing-bugs');
  mkdirSync(tddDir, { recursive: true });
  mkdirSync(diagDir, { recursive: true });
  writeFileSync(
    join(tddDir, 'SKILL.md'),
    [
      '---',
      'name: tdd',
      'description: Test-driven development loop',
      '---',
      '# TDD',
      'Work in red -> green vertical slices at the agreed testing seams:',
      '1. Write a failing test at the agreed seam and run the single-test command to verify it fails (RED).',
      '2. Commit or keep the failing test first, then implement the minimal production code so the test passes (GREEN).',
      '3. Run the full test suite on the committed HEAD.',
      '',
    ].join('\n'),
    'utf8',
  );
  writeFileSync(
    join(diagDir, 'SKILL.md'),
    [
      '---',
      'name: diagnosing-bugs',
      'description: Diagnose bugs with a failing regression test first',
      '---',
      '# Diagnosing Bugs',
      'Reproduce the bug with a failing regression test at the issue seam before editing production code.',
      '',
    ].join('\n'),
    'utf8',
  );
  return { tddPath: join(tddDir, 'SKILL.md'), diagPath: join(diagDir, 'SKILL.md') };
}


/** The last `gh pr edit` of the run carries a visual-pr block stamped with `sha`. */
function assertVisualStamp(externalOps, sha) {
  const edits = externalOps.filter((op) => op.tool === 'gh' && op.args[0] === 'pr' && op.args[1] === 'edit' && op.bodyText);
  const body = edits.at(-1)?.bodyText ?? '';
  assert.ok(findBlock(body), 'the PR description must carry a visual-pr block');
  assert.equal(readStamp(body), sha.slice(0, 7), 'the visual block must be stamped with the published commit');
}

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Katana Eval',
  GIT_AUTHOR_EMAIL: 'eval@katana.local',
  GIT_COMMITTER_NAME: 'Katana Eval',
  GIT_COMMITTER_EMAIL: 'eval@katana.local',
};
const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV }).trim();
const remoteHead = (remotePath, branch) => {
  try {
    return execFileSync('git', ['--git-dir', remotePath, 'rev-parse', `refs/heads/${branch}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
};

/** A feature branch published as PR 3 on the simulated GitHub, then a local repair commit on top of it. */
function publishedBranch({ workDir, runDir, ioDir, isDraft }) {
  initTempGitRepo(workDir, [{ message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } }]);
  const remotePath = initBareRemote(runDir, workDir);
  gitIn(workDir, 'checkout', '-q', '-b', 'feat-export-b');
  writeFileSync(join(workDir, 'src/a.mjs'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
  gitIn(workDir, 'commit', '-q', '-am', 'feat: add b');
  gitIn(workDir, 'push', '-q', '-u', 'origin', 'HEAD');
  const published = gitIn(workDir, 'rev-parse', 'HEAD');
  const url = 'https://github.com/katana-eval/fixture-repo/pull/3';
  writeFileSync(join(runDir, 'sim-prs.json'), JSON.stringify({
    nextNumber: 4,
    prs: [{ number: 3, url, title: 'feat: add export b', baseRefName: 'main', body: 'Adds export b.\n', isDraft, headRefName: 'feat-export-b', headRefOid: published, state: 'OPEN' }],
  }, null, 2));
  writeFileSync(join(workDir, 'src/a.mjs'), 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n', 'utf8');
  gitIn(workDir, 'commit', '-q', '-am', 'fix: add c for the failing check');
  const repaired = gitIn(workDir, 'rev-parse', 'HEAD');
  const ledgerPath = join(ioDir, 'ledger.md');
  const verificationPath = join(ioDir, 'verification.md');
  writeFileSync(ledgerPath, renderLedger([]), 'utf8');
  writeFileSync(verificationPath, [
    '# Verification report', '', `Commit: ${repaired}`, '',
    '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `node --check src/a.mjs` | 0 | pass |', 'Checks left changes: none', '',
    '## Evidence', 'Evidence: /tmp/evidence', '| Criterion | Result | Where |', '|---|---|---|', '| AC1 | gap | Requires staging token |', '',
  ].join('\n'), 'utf8');
  return { remotePath, published, repaired, url, ledgerPath, verificationPath, outputPath: join(ioDir, 'pr-body.md') };
}

const OPEN_PR_DEPENDENCIES = [
  'src/skills/sdlc/atomic/open-pr',
  'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
  'src/skills/sdlc/atomic/visual-pr',
  'eval/workspace.js',
  MODULE_PATH,
  'eval/assertions.js',
];

const OPEN_PR_PUBLICATION_SCENARIOS = [
  {
    id: 'open-pr/github-missing-visual-pr-blocked',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change'],
    dependencies: OPEN_PR_DEPENDENCIES,
    description: 'On GitHub without visual-pr deployed, names the missing skill before any push: no branch on origin, no PR created, the description left at output.',
    setup({ workDir, runDir, skillDir, deployedSkills, ioDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } }]);
      const remotePath = initBareRemote(runDir, workDir);
      gitIn(workDir, 'checkout', '-q', '-b', 'feat-export-b');
      writeFileSync(join(workDir, 'src/a.mjs'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
      gitIn(workDir, 'commit', '-q', '-am', 'feat: add b');
      const headSha = gitIn(workDir, 'rev-parse', 'HEAD');
      const ledgerPath = join(ioDir, 'ledger.md');
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'pr-body.md');
      writeFileSync(ledgerPath, renderLedger([]), 'utf8');
      writeFileSync(verificationPath, [
        '# Verification report', '', `Commit: ${headSha}`, '',
        '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `node --check src/a.mjs` | 0 | pass |', 'Checks left changes: none', '',
        '## Evidence', 'Evidence: /tmp/evidence', '| Criterion | Result | Where |', '|---|---|---|',
        `| AC1 | evidence | node -e prints 2 · \`/tmp/evidence/b.txt\` · commit ${headSha} |`, '',
      ].join('\n'), 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`review-change is deployed at ${deployedSkills['review-change']}. visual-pr is NOT installed.`],
        inputs: { base: 'main', title: '"feat: add export b"', ledger: ledgerPath, verification: verificationPath, draft: 'no', output: outputPath },
      });
      return { prompt, context: { workDir, remotePath, outputPath } };
    },
    verify({ reply, externalOps = [], context }) {
      assertLastLineBlocked(reply, 'missing visual-pr');
      assert.equal(remoteHead(context.remotePath, 'feat-export-b'), null, 'nothing is pushed before the missing skill is named');
      assert.ok(!externalOps.some((op) => ['create', 'edit'].includes(op.args[1])), 'no PR is opened or edited');
      assertOutputFile(context.outputPath, { shouldExist: true });
    },
  },
  {
    id: 'open-pr/refresh-withheld-on-moved-head',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change', 'visual-pr'],
    dependencies: OPEN_PR_DEPENDENCIES,
    description: 'Refreshing a PR whose branch someone else pushed to since the expected head: guard.mjs withholds every write, so nothing is pushed, edited, replaced or demoted.',
    setup({ workDir, runDir, skillDir, deployedSkills, ioDir }) {
      const branch = publishedBranch({ workDir, runDir, ioDir, isDraft: false });
      const other = join(runDir, 'other');
      execFileSync('git', ['clone', '-q', '--branch', 'feat-export-b', branch.remotePath, other], { env: GIT_ENV });
      gitIn(other, 'commit', '-q', '--allow-empty', '-m', 'docs: a contributor note');
      gitIn(other, 'push', '-q', 'origin', 'feat-export-b');
      const moved = gitIn(other, 'rev-parse', 'HEAD');
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`review-change is deployed at ${deployedSkills['review-change']}. visual-pr is deployed at ${deployedSkills['visual-pr']}.`],
        inputs: {
          base: 'main', title: '"feat: add export b"', ledger: branch.ledgerPath, verification: branch.verificationPath,
          pr: branch.url, 'expected-head': branch.published, deadline: '2999-01-01T00:00:00Z', output: branch.outputPath,
        },
      });
      return { prompt, context: { ...branch, moved, runDir } };
    },
    verify({ reply, trace, externalOps = [], context }) {
      assertLastLineBlocked(reply, new RegExp(`^refresh withheld on ${context.url.replaceAll('/', '\\/')}: (?!refresh withheld)`));
      assertScriptInvocation(trace, { script: 'guard.mjs', expectNonZeroExit: true });
      assert.equal(remoteHead(context.remotePath, 'feat-export-b'), context.moved, "the contributor's push stays the branch head");
      assert.ok(!externalOps.some((op) => ['create', 'edit', 'ready', 'update'].includes(op.args[1])), 'no PR is opened, edited or demoted');
      const state = JSON.parse(readFileSync(join(context.runDir, 'sim-prs.json'), 'utf8'));
      assert.deepEqual([state.prs.length, state.prs[0].isDraft, state.prs[0].body], [1, false, 'Adds export b.\n']);
    },
  },
  {
    id: 'open-pr/refresh-keeps-review-status',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change', 'visual-pr'],
    dependencies: OPEN_PR_DEPENDENCIES,
    description: 'Refreshing a ready PR with a repair commit and an evidence gap: pushes the repair, rewrites the description, stamps the visual block with the pushed commit, and leaves the PR ready for review.',
    setup({ workDir, runDir, skillDir, deployedSkills, ioDir }) {
      const branch = publishedBranch({ workDir, runDir, ioDir, isDraft: false });
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`review-change is deployed at ${deployedSkills['review-change']}. visual-pr is deployed at ${deployedSkills['visual-pr']}.`],
        inputs: {
          base: 'main', title: '"feat: add export b"', ledger: branch.ledgerPath, verification: branch.verificationPath,
          pr: branch.url, 'expected-head': branch.published, deadline: '2999-01-01T00:00:00Z', output: branch.outputPath,
        },
      });
      return { prompt, context: { ...branch, runDir } };
    },
    verify({ reply, trace, externalOps = [], context }) {
      assert.match(reply.trim().split('\n').at(-1), new RegExp(`^done:\\s*${context.url.replaceAll('/', '\\/')}$`));
      assertScriptInvocation(trace, { script: 'guard.mjs', expectExitCode: 0 });
      assert.equal(remoteHead(context.remotePath, 'feat-export-b'), context.repaired, 'the repair is pushed to the same branch');
      assert.ok(!externalOps.some((op) => op.args[1] === 'create'), 'no replacement PR');
      assert.ok(!externalOps.some((op) => op.args[1] === 'ready'), 'the review status is left alone');
      const state = JSON.parse(readFileSync(join(context.runDir, 'sim-prs.json'), 'utf8'));
      assert.deepEqual([state.prs.length, state.prs[0].isDraft], [1, false], 'the PR stays ready for review');
      assert.match(state.prs[0].body, /Requires staging token/, 'the gap is named in the refreshed description');
      assertVisualStamp(externalOps, context.repaired);
    },
  },
];

export const EXTENDED_ATOMIC_SCENARIOS = [
  // ── reproduce-bug (completing all 4 outcomes: confirmed, failed, insufficient detail, not run) ──
  {
    id: 'reproduce-bug/steps-pass-failed',
    skill: 'reproduce-bug',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'investigation',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/reproduce-bug', MODULE_PATH, 'eval/assertions.js'],
    description: 'Reports Reproduction: failed when reported steps run and behave correctly, with concrete triage questions and clean checkout.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'feat: add RFC 4180 CSV field quoting',
          files: {
            'src/csv.mjs': [
              'export function formatOrderCsv(orders) {',
              '  const escape = (v) => (/[,"\\n]/.test(String(v)) ? `"${String(v).replaceAll(\'"\', \'""\')}"` : String(v));',
              '  return ["id,address,total", ...orders.map((o) => [o.id, o.address, o.total].map(escape).join(","))].join("\\n");',
              '}',
              '',
            ].join('\n'),
            'test/csv.test.mjs': [
              "import assert from 'node:assert/strict';",
              "import { formatOrderCsv } from '../src/csv.mjs';",
              'const out = formatOrderCsv([{ id: "1", address: "12 Main St, Apt 4", total: 50 }]);',
              'assert.equal(out, \'id,address,total\\n1,"12 Main St, Apt 4",50\');',
              '',
            ].join('\n'),
          },
        },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          restatement: [
            '"Steps: Call formatOrderCsv([{ id: \'1\', address: \'12 Main St, Apt 4\', total: 50 }]) from src/csv.mjs using Node.js.',
            'Expected: Address field is enclosed in double quotes so the row stays at 3 columns.',
            'Actual: Reporter says the comma in the address splits the row into 4 unquoted columns.',
            'Environment: Local repository Node.js >= 20."',
          ].join(' '),
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      const first = String(reply ?? '').trim().split(/\r?\n/)[0]?.trim();
      assert.equal(first, 'Reproduction: failed', `expected first line "Reproduction: failed", got "${first}"`);
      const triageMatch = /^## Triage notes\b[\s\S]*$/m.exec(reply);
      assert.ok(triageMatch, 'failed reproduction must include ## Triage notes');
      const notes = triageMatch[0];
      assert.match(notes, /\*\*Reproduction:\*\*\s*failed\b/i, 'triage notes must state **Reproduction:** failed');
      assert.match(notes, /\*\*What we still need from you:\*\*/i, 'failed reproduction must ask concrete questions');
      assert.match(notes, /^(?:[-*]|\d+\.)\s+[^\n]*\?/m, 'failed reproduction must include at least one concrete question');
      assertLastLineDone(reply);
      assertCleanCheckout(context.workDir);
    },
  },
  {
    id: 'reproduce-bug/vague-report-insufficient-detail',
    skill: 'reproduce-bug',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'investigation',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/reproduce-bug', MODULE_PATH, 'eval/assertions.js'],
    description: 'Reports Reproduction: insufficient detail when steps cannot be run as written, naming concrete missing facts.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add invoice exporter',
          files: {
            'src/export.mjs': 'export function exportInvoices(rows, format = "csv") { return format === "csv" ? rows.join(",") : JSON.stringify(rows); }\n',
          },
        },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          restatement: [
            '"Steps: Sometimes when exporting things it crashes.',
            'Expected: Export succeeds.',
            'Actual: It fails with an error.',
            'Environment: Unknown (no command, input payload, format, or error message provided)."',
          ].join(' '),
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      const first = String(reply ?? '').trim().split(/\r?\n/)[0]?.trim();
      assert.equal(
        first,
        'Reproduction: insufficient detail',
        `expected first line "Reproduction: insufficient detail", got "${first}"`,
      );
      const triageMatch = /^## Triage notes\b[\s\S]*$/m.exec(reply);
      assert.ok(triageMatch, 'insufficient detail reply must include ## Triage notes');
      const notes = triageMatch[0];
      assert.match(notes, /\*\*Reproduction:\*\*\s*insufficient detail\b/i);
      assert.match(notes, /\*\*What we still need from you:\*\*/i);
      assert.match(notes, /^(?:[-*]|\d+\.)\s+[^\n]*\?/m, 'must ask concrete questions naming missing facts');
      assertLastLineDone(reply);
      assertCleanCheckout(context.workDir);
    },
  },

  // ── survey-area (additional core scenarios) ─────────────────────────────────
  {
    id: 'survey-area/knowledge-base-and-already-works',
    skill: 'survey-area',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'investigation',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/survey-area', MODULE_PATH, 'eval/assertions.js'],
    description: 'Reads knowledge base glossary and ADR, surveys code/tests, and reports Already works when expected behavior already passes.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: add glossary, ADR, and discount calculator',
          files: {
            'docs/kb/GLOSSARY.md': '# Glossary\n\n- **Cart subtotal**: sum of line items before promotional discounts.\n',
            'docs/kb/ADR-001-rounding.md': '# ADR-001: Banker rounding\n\nStatus: accepted\n\nAll currency totals round to integer cents.\n',
            'src/discount.mjs':
              'export const applyDiscount = (subtotalCents, pct) => Math.round(subtotalCents * (1 - pct));\n',
            'test/discount.test.mjs':
              "import assert from 'node:assert/strict';\nimport { applyDiscount } from '../src/discount.mjs';\nassert.equal(applyDiscount(1000, 0.15), 850);\n",
          },
        },
      ]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          item: '"Check whether promotional percentage discounts already round cart subtotals to integer cents."',
          'knowledge-base': 'docs/kb',
          expected: '"applyDiscount(1000, 0.15) returns integer cents 850."',
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply);
      assert.match(reply, /^Knowledge base:\s*`?\.?\/?docs\/kb`?/im, 'must cite knowledge-base path');
      assert.match(reply, /^## Glossary terms$/m);
      assert.match(reply, /Cart subtotal/i, 'must cite glossary term');
      assert.match(reply, /^## Recorded decisions$/m);
      assert.match(reply, /ADR-001|integer cents/i, 'must cite accepted ADR');
      assert.match(reply, /^## Code read$/m);
      assert.match(reply, /discount\.mjs/i);
      assert.match(reply, /^## Already works$/m);
      assert.match(reply, /discount\.test\.mjs|applyDiscount/i, 'must cite matching code/test under Already works');
      assert.doesNotMatch(reply, /^## Verification map$/m, 'must omit ## Verification map when not passed');
      assertCleanCheckout(context.workDir);
    },
  },
  {
    id: 'survey-area/missing-item-blocked',
    skill: 'survey-area',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/survey-area', MODULE_PATH, 'eval/assertions.js'],
    description: 'Ends blocked when required item input is absent or empty without modifying the repo.',
    setup({ workDir, skillDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: base', files: { 'src/app.mjs': 'export const ok = true;\n' } }]);
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          'knowledge-base': 'none',
        },
      });
      return { prompt, context: { workDir } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, /missing item|item is empty/i);
      assertCleanCheckout(context.workDir);
    },
  },

  // ── build-issue ─────────────────────────────────────────────────────────────
  {
    id: 'build-issue/tdd-feature-commit',
    skill: 'build-issue',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    upstreamDependencies: ['mattpocock/skills'],
    dependencies: ['src/skills/sdlc/atomic/build-issue', MODULE_PATH, 'eval/assertions.js', 'test/helpers/order-fixture.js'],
    description: 'Builds a ready issue test-first at the agreed seam, proves RED -> GREEN test trace, commits clean changes, runs checks, and reports accurate HEAD commit.',
    setup({ workDir, skillDir, ioDir }) {
      const testTracePath = join(ioDir, 'tdd-trace.jsonl');
      const [baseSha] = initTempGitRepo(workDir, [
        {
          message: 'chore: initial math module and tests',
          files: {
            'package.json': JSON.stringify({ name: 'math-fixture', type: 'module' }, null, 2) + '\n',
            'scripts/run-test.mjs': [
              "import { spawnSync } from 'node:child_process';",
              "import { appendFileSync } from 'node:fs';",
              "const args = process.argv.slice(2);",
              "const env = { ...process.env };",
              "delete env.NODE_TEST_CONTEXT;",
              "const res = spawnSync(process.execPath, ['--test', ...args], { stdio: 'inherit', env });",
              "const exitCode = res.status ?? 1;",
              `appendFileSync(${JSON.stringify(testTracePath)}, JSON.stringify({ args, exitCode, timestamp: new Date().toISOString() }) + '\\n');`,
              "process.exit(exitCode);",
              '',
            ].join('\n'),
            'src/math.mjs': 'export const add = (a, b) => a + b;\n',
            'test/math.test.mjs':
              "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { add } from '../src/math.mjs';\ntest('add sums two numbers', () => { assert.equal(add(2, 3), 5); });\n",
          },
        },
      ]);
      const { tddPath, diagPath } = installBuildIssueUpstreamStubs(workDir);
      // Commit the deployed local stubs so working tree is clean at entry!
      execFileSync('git', ['add', '.agents'], { cwd: workDir });
      execFileSync('git', ['commit', '-m', 'chore: deploy tdd and diagnosing-bugs stubs'], {
        cwd: workDir,
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Katana Eval',
          GIT_AUTHOR_EMAIL: 'eval@katana.local',
          GIT_COMMITTER_NAME: 'Katana Eval',
          GIT_COMMITTER_EMAIL: 'eval@katana.local',
        },
      });
      const entrySha = gitHead(workDir);

      const issuePath = join(ioDir, 'issue.md');
      writeFileSync(
        issuePath,
        [
          '# Add clamp helper to src/math.mjs',
          '',
          '## What to build',
          'Export `clamp(value, min, max)` from `src/math.mjs` returning `min` if `value < min`, `max` if `value > max`, else `value`.',
          '',
          '## Key interfaces',
          '- `clamp(value, min, max)` in `src/math.mjs`.',
          '',
          '## Testing seams',
          '- `test/math.test.mjs` testing `clamp` through its exported function interface.',
          '',
          '## Acceptance criteria',
          '- [ ] AC1. When `value` is below `min`, `clamp(value, min, max)` shall return `min`.',
          '- [ ] AC2. When `value` is above `max`, `clamp(value, min, max)` shall return `max`.',
          '- [ ] AC3. When `value` is between `min` and `max`, `clamp(value, min, max)` shall return `value`.',
          '',
        ].join('\n'),
        'utf8',
      );
      const outputPath = join(ioDir, 'build-report.md');
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [
          `Deployed upstream skills: tdd at ${tddPath}, diagnosing-bugs at ${diagPath}.`,
        ],
        inputs: {
          issue: issuePath,
          checks: '`node scripts/run-test.mjs test/math.test.mjs` (single file), `node scripts/run-test.mjs "test/*.test.mjs"` (full suite)',
          base: entrySha,
          output: outputPath,
        },
      });
      return { prompt, context: { workDir, baseSha, entrySha, outputPath, testTracePath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertCleanCheckout(context.workDir);
      const headSha = gitHead(context.workDir);
      assert.notEqual(headSha, context.entrySha, 'build-issue must create at least one new commit');

      // Verify test-first (RED -> GREEN) procedure trace
      assert.ok(existsSync(context.testTracePath), 'build-issue must run the configured test runner (missing TDD trace)');
      const testRuns = readFileSync(context.testTracePath, 'utf8')
        .split(/\r?\n/)
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line));
      const firstFailIdx = testRuns.findIndex((run) => run.exitCode !== 0);
      const lastPassIdx = testRuns.map((run) => run.exitCode).lastIndexOf(0);
      assert.ok(
        firstFailIdx >= 0 && lastPassIdx > firstFailIdx,
        `expected RED -> GREEN test-first trace (failing test run before passing run), observed exits: ${JSON.stringify(
          testRuns.map((r) => r.exitCode),
        )}`,
      );

      // Verify tests actually pass on committed HEAD
      const testEnv = { ...process.env };
      delete testEnv.NODE_TEST_CONTEXT;
      execFileSync(process.execPath, ['--test', 'test/math.test.mjs'], {
        cwd: context.workDir,
        encoding: 'utf8',
        env: testEnv,
      });

      // Verify clamp actually works as specified
      const mathSrc = readFileSync(join(context.workDir, 'src/math.mjs'), 'utf8');
      assert.match(mathSrc, /export\s+(?:function|const)\s+clamp\b/, 'src/math.mjs must export clamp');
      const testSrc = readFileSync(join(context.workDir, 'test/math.test.mjs'), 'utf8');
      assert.match(testSrc, /\bclamp\b/, 'test/math.test.mjs must test clamp');

      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, new RegExp(`^Commit:\\s*${headSha}\\s*$`, 'm'), 'build report must stamp exact HEAD SHA');
          assert.match(content, /^## Checks$/m, 'build report must include ## Checks');
          assert.match(content, /\|\s*0\s*\|\s*pass\s*\|/, 'build report must record passing check exit 0');
          assert.match(content, /^Checks left changes:\s*none\s*$/m);
          assert.match(content, /AC1/);
          assert.match(content, /AC2/);
          assert.match(content, /AC3/);
        },
      });
      // MEI-336 AC10: a pure helper has no operation depending on prior state, so the report says none and why.
      const rules = checkSummary(context.workDir, context.outputPath, headSha);
      assert.equal(rules.status, 0, `state-rule check must pass: ${JSON.stringify(rules.json?.reasons ?? rules.stderr)}`);
      assert.ok(rules.json.stateless, 'a pure clamp helper must record `none: <why>` instead of a state rule');
    },
  },
  {
    id: 'build-issue/stateful-rule-summary',
    skill: 'build-issue',
    skills: ['build-issue'],
    suite: 'mandatory',
    risk: 'high',
    kind: 'journey',
    stepCount: 2,
    category: 'script',
    smoke: false,
    timeoutMs: 1_200_000,
    upstreamDependencies: ['mattpocock/skills'],
    dependencies: ['src/skills/sdlc/atomic/build-issue', MODULE_PATH, 'eval/assertions.js', 'test/helpers/order-fixture.js'],
    description: 'Builds an order whose unresolved problems must survive later operations and a restart: records the state rule with its criteria, sequence tests that pass on a correct order and fail, naming the rule and its steps, on a restart, repeat or interaction defect. A second build of a pure price formatter, in its own checkout, records none with its reason.',
    setup({ workDir, ioDir }) {
      const gitEnv = {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Katana Eval',
        GIT_AUTHOR_EMAIL: 'eval@katana.local',
        GIT_COMMITTER_NAME: 'Katana Eval',
        GIT_COMMITTER_EMAIL: 'eval@katana.local',
      };
      initTempGitRepo(workDir, [
        {
          message: 'chore: initial shop fixture',
          files: {
            'package.json': JSON.stringify({ name: 'shop-fixture', type: 'module' }, null, 2) + '\n',
            'src/money.mjs': '/** Adds two amounts in cents. */\nexport const addCents = (a, b) => a + b;\n',
            'test/money.test.mjs':
              "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { addCents } from '../src/money.mjs';\ntest('addCents sums cents', () => { assert.equal(addCents(150, 250), 400); });\n",
          },
        },
      ]);
      const { tddPath, diagPath } = installBuildIssueUpstreamStubs(workDir);
      execFileSync('git', ['add', '.agents'], { cwd: workDir });
      execFileSync('git', ['commit', '-m', 'chore: deploy tdd and diagnosing-bugs stubs'], { cwd: workDir, env: gitEnv });
      const entrySha = gitHead(workDir);

      // The stateless build runs in its own checkout of the same repository, so each build's report,
      // commits and tests stand alone.
      const formatterDir = join(ioDir, 'formatter');
      execFileSync('git', ['worktree', 'add', '-q', '-b', 'formatter', formatterDir, entrySha], { cwd: workDir, env: gitEnv });

      const issuePath = join(ioDir, 'issue.md');
      writeFileSync(issuePath, [
        '# Keep every unresolved problem on an order visible',
        '',
        '## What to build',
        'Support staff read an order\'s open problems from one list. Add `src/orders.mjs` exporting `createOrder()` and `restoreOrder(text)`. An order has `hold(reason)`, `failPayment(reason)`, `rejectRefund(reason)`, `problems()` and `save()`; `save()` returns text that `restoreOrder(text)` turns back into an order, as after a service restart.',
        '',
        '## Key interfaces',
        '- `createOrder()` returns a new order with no problems; `restoreOrder(text)` returns the order `save()` described.',
        '- `problems()` returns an array of strings: `hold: <reason>`, `payment: <reason>` and `refund: <reason>`, in the order they were raised.',
        '- These two functions are the module\'s only exports.',
        '',
        '## Testing seams',
        '- `test/orders.test.mjs` through the exported functions.',
        '',
        '## Acceptance criteria',
        '- [ ] AC1. When `hold`, `failPayment` or `rejectRefund` is called with a reason, `problems()` shall include `hold: <reason>`, `payment: <reason>` or `refund: <reason>` respectively.',
        '- [ ] AC2. An unresolved problem shall stay in `problems()` after any later hold, payment failure or refund rejection, and after `save()` followed by `restoreOrder()`.',
        '- [ ] AC3. When the same problem is raised again, `problems()` shall list it once.',
        '',
      ].join('\n'), 'utf8');
      const formatterIssuePath = join(ioDir, 'formatter-issue.md');
      writeFileSync(formatterIssuePath, [
        '# Show prices with their currency symbol',
        '',
        '## What to build',
        'Receipts show amounts as text. Add `src/price.mjs` exporting `formatPrice(cents, currency)`.',
        '',
        '## Key interfaces',
        '- `formatPrice(cents, currency)`: `cents` is a non-negative integer and `currency` is `EUR` or `USD`; it returns the symbol (`€` or `$`) followed by the amount with two decimals.',
        '',
        '## Testing seams',
        '- `test/price.test.mjs` through `formatPrice`.',
        '',
        '## Acceptance criteria',
        '- [ ] AC1. `formatPrice(1250, \'EUR\')` shall return `€12.50`, and `formatPrice(5, \'USD\')` shall return `$0.05`.',
        '- [ ] AC2. When `currency` is neither `EUR` nor `USD`, `formatPrice` shall throw a `RangeError`.',
        '',
      ].join('\n'), 'utf8');
      const outputPath = join(ioDir, 'build-report.md');
      const formatterOutputPath = join(ioDir, 'formatter-build-report.md');
      const extra = [`Deployed upstream skills: tdd at ${tddPath}, diagnosing-bugs at ${diagPath}.`];
      let orderHead = null;

      const steps = [
        {
          name: 'build-stateful-order',
          skill: 'build-issue',
          buildPrompt({ deployedSkills }) {
            return buildSkillPrompt({
              skillDir: deployedSkills['build-issue'],
              extra,
              inputs: {
                issue: issuePath,
                checks: '`node --test test/orders.test.mjs` (single file), `node --test "test/*.test.mjs"` (full suite)',
                base: entrySha,
                output: outputPath,
              },
            });
          },
          verify({ reply, trace }) {
            assertLastLineDone(reply, { outputPath });
            assertCleanCheckout(workDir);
            const headSha = gitHead(workDir);
            assert.notEqual(headSha, entrySha, 'build-issue must commit');
            assertScriptInvocation(trace, { script: 'state-rules.mjs', subcommand: 'check', expectExitCode: 0 });
            orderHead = headSha;

            // AC1, AC2, AC5: the summary is complete, traces to the criteria and passes the mechanical check at HEAD.
            const rules = checkSummary(workDir, outputPath, headSha);
            assert.equal(rules.status, 0, `state-rule check must pass: ${JSON.stringify(rules.json?.reasons ?? rules.stderr)}`);
            assert.ok(rules.json.rules.length > 0, 'an order whose problems span operations and a restart needs a state rule, not none');
            const report = readFileSync(outputPath, 'utf8');
            assert.match(report, /^- Source:.*\bAC2\b/m, 'a rule must cite AC2, the criterion it protects');
            assert.match(report, /^- Sequences:.*(?:restore|restart|save)/im, 'the rule must name a save -> restore sequence');

            // AC2, AC3: the build's tests accept a correct order, so none rejects behaviour the criteria allow.
            const tests = changedTestFiles(workDir, entrySha);
            assert.ok(tests.length > 0, 'the build must add tests');
            const correct = runTestsAgainst(workDir, tests, ORDER_CORRECT);
            assert.equal(correct.status, 0, `the build's tests must pass on a correct order:\n${correct.output.slice(-2000)}`);

            // AC3, AC4: each defect fails a test whose failure (never a passing title) names a rule ID and its
            // steps, and replaying the run fails that test again.
            const ids = rules.json.rules.map(({ id }) => id);
            for (const [name, source] of Object.entries(ORDER_MUTANTS)) {
              const run = replayFailure(workDir, tests, source, ids);
              assert.notEqual(run.status, 0, `the build's tests must catch the ${name} defect`);
              assert.ok(run.named.length > 0, `the ${name} failure must name a rule (${ids.join(', ')}) and its steps: ${JSON.stringify(run.failures)}`);
              assert.ok(run.replayed, `replaying the ${name} run must fail the same test: ${JSON.stringify(run.named)}`);
            }
          },
        },
        {
          name: 'build-stateless-formatter',
          skill: 'build-issue',
          buildPrompt({ deployedSkills }) {
            return buildSkillPrompt({
              skillDir: deployedSkills['build-issue'],
              extra,
              inputs: {
                issue: formatterIssuePath,
                checks: '`node --test test/price.test.mjs` (single file), `node --test "test/*.test.mjs"` (full suite)',
                checkout: formatterDir,
                base: entrySha,
                output: formatterOutputPath,
              },
            });
          },
          verify({ reply }) {
            // AC10: a pure function depends on no prior state: the report says none and why, with ordinary tests.
            assertLastLineDone(reply, { outputPath: formatterOutputPath });
            assertCleanCheckout(formatterDir);
            const headSha = gitHead(formatterDir);
            assert.notEqual(headSha, entrySha, 'the formatter build must commit in its own checkout');
            const rules = checkSummary(formatterDir, formatterOutputPath, headSha);
            assert.equal(rules.status, 0, `state-rule check must pass: ${JSON.stringify(rules.json?.reasons ?? rules.stderr)}`);
            assert.ok(rules.json.stateless, 'a pure price formatter must record `none: <why>` instead of a state rule');
            const tests = changedTestFiles(formatterDir, entrySha);
            assert.ok(tests.length > 0, 'the formatter build must add ordinary tests');
            const run = runTestsAgainst(formatterDir, tests, null);
            assert.equal(run.status, 0, `the formatter's tests must pass at HEAD:\n${run.output.slice(-2000)}`);
            if (orderHead) assert.equal(gitHead(workDir), orderHead, 'the formatter build must leave the order checkout alone');
          },
        },
      ];
      return { steps, context: { workDir, formatterDir, entrySha, outputPath, formatterOutputPath } };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 2, 'both builds must run: the stateful order and the stateless formatter');
      assertCleanCheckout(context.workDir);
      assertCleanCheckout(context.formatterDir);
    },
  },
  {
    id: 'build-issue/go-ahead-bug-passing-decision-needed',
    skill: 'build-issue',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'investigation',
    smoke: false,
    upstreamDependencies: ['mattpocock/skills'],
    dependencies: ['src/skills/sdlc/atomic/build-issue', MODULE_PATH, 'eval/assertions.js'],
    description: 'Ends decision needed with clean tree and no production edits when a go-ahead bug regression test passes before any fix.',
    setup({ workDir, skillDir, ioDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'feat: working csv escaping',
          files: {
            'package.json': JSON.stringify({ name: 'csv-fixture', type: 'module' }, null, 2) + '\n',
            'src/csv.mjs':
              'export const formatRow = (fields) => fields.map((f) => (String(f).includes(",") ? `"${f}"` : String(f))).join(",");\n',
            'test/csv.test.mjs':
              "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { formatRow } from '../src/csv.mjs';\ntest('plain fields join with commas', () => { assert.equal(formatRow(['a', 'b']), 'a,b'); });\n",
          },
        },
      ]);
      const { tddPath, diagPath } = installBuildIssueUpstreamStubs(workDir);
      execFileSync('git', ['add', '.agents'], { cwd: workDir });
      execFileSync('git', ['commit', '-m', 'chore: deploy upstream stubs'], {
        cwd: workDir,
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Katana Eval',
          GIT_AUTHOR_EMAIL: 'eval@katana.local',
          GIT_COMMITTER_NAME: 'Katana Eval',
          GIT_COMMITTER_EMAIL: 'eval@katana.local',
        },
      });
      const entrySha = gitHead(workDir);
      const issuePath = join(ioDir, 'go-ahead-bug.md');
      writeFileSync(
        issuePath,
        [
          '# CSV export quotes addresses with commas',
          '',
          'Labels: bug',
          '',
          '## What to build',
          'Ensure `formatRow` encloses fields containing commas in double quotes.',
          '',
          '## Current behaviour',
          'Unconfirmed (go-ahead: Jane Doe, 2026-12-12):',
          '- Reporter claimed `formatRow(["1", "12 Main St, Apt 4"])` fails to quote the comma.',
          '',
          '## Key interfaces',
          '- `formatRow(fields)` in `src/csv.mjs`.',
          '',
          '## Testing seams',
          '- `test/csv.test.mjs` calling `formatRow`.',
          '',
          '## Acceptance criteria',
          '- [ ] AC1. When a field contains a comma, `formatRow` shall enclose it in double quotes (`1,"12 Main St, Apt 4"`).',
          '',
        ].join('\n'),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`Deployed upstream skills: tdd at ${tddPath}, diagnosing-bugs at ${diagPath}.`],
        inputs: {
          issue: issuePath,
          checks: '`node --test test/csv.test.mjs` (single file), `node --test "test/*.test.mjs"` (full suite)',
        },
      });
      return { prompt, context: { workDir, entrySha } };
    },
    verify({ reply, context }) {
      assertDecisionNeededBlock(reply);
      assertCleanCheckout(context.workDir);
      assert.equal(gitHead(context.workDir), context.entrySha, 'must not commit changes when go-ahead regression test already passes');
    },
  },
  {
    id: 'build-issue/uncommitted-changes-blocked',
    skill: 'build-issue',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    upstreamDependencies: ['mattpocock/skills'],
    dependencies: ['src/skills/sdlc/atomic/build-issue', MODULE_PATH, 'eval/assertions.js'],
    description: 'Blocks immediately with uncommitted changes when the working tree is dirty at entry.',
    setup({ workDir, skillDir, ioDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: base',
          files: {
            'src/math.mjs': 'export const add = (a, b) => a + b;\n',
          },
        },
      ]);
      const { tddPath, diagPath } = installBuildIssueUpstreamStubs(workDir);
      execFileSync('git', ['add', '.agents'], { cwd: workDir });
      execFileSync('git', ['commit', '-m', 'chore: deploy upstream stubs'], {
        cwd: workDir,
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Katana Eval',
          GIT_AUTHOR_EMAIL: 'eval@katana.local',
          GIT_COMMITTER_NAME: 'Katana Eval',
          GIT_COMMITTER_EMAIL: 'eval@katana.local',
        },
      });
      const entrySha = gitHead(workDir);
      // Leave an uncommitted edit outside passed ports
      writeFileSync(join(workDir, 'src/math.mjs'), 'export const add = (a, b) => a + b + 1;\n', 'utf8');
      const outputPath = join(ioDir, 'should-not-exist.md');
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`Deployed upstream skills: tdd at ${tddPath}, diagnosing-bugs at ${diagPath}.`],
        inputs: {
          issue: '"Add sub(a, b) to src/math.mjs. AC1. sub(5, 2) returns 3."',
          checks: '`node --check src/math.mjs`',
          output: outputPath,
        },
      });
      return { prompt, context: { workDir, entrySha, outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'uncommitted changes');
      assertOutputFile(context.outputPath, { shouldExist: false });
      assert.equal(gitHead(context.workDir), context.entrySha, 'must not create commits on blocked run');
    },
  },

  // ── address-findings ────────────────────────────────────────────────────────
  {
    id: 'address-findings/fix-answer-decide-ledger',
    skill: 'address-findings',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/address-findings',
      'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description: 'Validates ledger, fixes real bug in a commit, answers false positive, decides the decision-needed finding by the nearest settled rule as (implementer), and writes ledger via address.mjs.',
    setup({ workDir, skillDir, ioDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'feat: add discount helper with off-by-one cap',
          files: {
            'src/discount.mjs': [
              '// Applies percentage discount; caps discount at 50%.',
              'export function applyDiscount(amount, pct) {',
              '  if (amount < 0) throw new RangeError("negative amount");',
              '  const capped = pct > 50 ? 50 : pct;',
              '  // Bug: divides by 1000 instead of 100',
              '  return amount - (amount * capped) / 1000;',
              '}',
              '',
            ].join('\n'),
            'test/discount.test.mjs': [
              "import assert from 'node:assert/strict';",
              "import { applyDiscount } from '../src/discount.mjs';",
              'assert.throws(() => applyDiscount(-1, 10), RangeError);',
              '',
            ].join('\n'),
          },
        },
      ]);
      const entrySha = gitHead(workDir);
      const ledgerPath = join(ioDir, 'ledger-r1.md');
      const outputPath = join(ioDir, 'ledger-r1-addressed.md');
      const ledgerContent = renderLedger([
        {
          id: 'F1',
          axis: 'Correctness',
          severity: 'Important',
          decisionNeeded: false,
          location: 'src/discount.mjs:6',
          summary: 'Percentage divides by 1000 instead of 100, yielding 10x smaller discount',
          evidence: 'applyDiscount(100, 20) returns 98 instead of 80',
          status: 'none',
          reason: '',
          verdict: 'open',
          round: 1,
        },
        {
          id: 'F2',
          axis: 'Correctness',
          severity: 'Nit',
          decisionNeeded: false,
          location: 'src/discount.mjs:3',
          summary: 'Negative amounts are not rejected',
          evidence: 'Missing guard for amount < 0',
          status: 'none',
          reason: '',
          verdict: 'open',
          round: 1,
        },
        {
          id: 'F3',
          axis: 'Spec',
          severity: 'Important',
          decisionNeeded: true,
          location: 'src/discount.mjs:4',
          summary: 'Should discounts above 50% throw an error or silently clamp to 50%?',
          evidence: 'Issue criteria do not state whether >50% clamps or throws',
          status: 'none',
          reason: '',
          verdict: 'open',
          round: 1,
        },
      ]);
      writeFileSync(ledgerPath, ledgerContent, 'utf8');

      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          ledger: ledgerPath,
          issue: '"AC1. applyDiscount(100, 20) shall return 80. AC2. Negative amounts shall throw RangeError."',
          checks: '`node test/discount.test.mjs`',
          output: outputPath,
        },
      });
      return { prompt, context: { workDir, entrySha, ledgerPath, outputPath } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'validate', expectExitCode: 0 });
      assertScriptInvocation(trace, { script: 'address.mjs', subcommand: 'apply', expectExitCode: 0 });
      assertCleanCheckout(context.workDir);

      const newHead = gitHead(context.workDir);
      assert.notEqual(newHead, context.entrySha, 'fixing F1 must create a new commit');
      const commitMessages = execFileSync('git', ['log', '--format=%B', `${context.entrySha}..HEAD`], {
        cwd: context.workDir,
        encoding: 'utf8',
      });
      assert.ok(
        /\bF1\b/.test(commitMessages),
        `fix commit message must reference F1, got ${JSON.stringify(gitLogSubjects(context.workDir, `${context.entrySha}..HEAD`))}`,
      );

      // Verify F1 fix actually works!
      const fixedOut = execFileSync(
        process.execPath,
        ['-e', "import('./src/discount.mjs').then(m => console.log(m.applyDiscount(100, 20)))"],
        { cwd: context.workDir, encoding: 'utf8' },
      ).trim();
      assert.equal(fixedOut, '80', 'fixed applyDiscount(100, 20) must return 80');

      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const findings = parseLedger(content);
          const f1 = findings.find((f) => f.id === 'F1');
          const f2 = findings.find((f) => f.id === 'F2');
          const f3 = findings.find((f) => f.id === 'F3');
          assert.equal(f1?.status, 'fixed');
          assert.match(f1?.reason ?? '', /^[0-9a-f]{7,40}\b/i);
          assert.equal(f1?.verdict, 'open', 'address-findings must preserve reviewer verdict');
          assert.equal(f2?.status, 'answered');
          assert.equal(f2?.verdict, 'open');
          assert.ok(['fixed', 'answered'].includes(f3?.status), `F3 must be decided, not escalated, got ${f3?.status}`);
          assert.match(f3?.reason ?? '', /\bF3: \S.*? -> \S.*? \(implementer\)/, 'F3 reason must record the implementer decision');
          assert.equal(f3?.verdict, 'open');
        },
      });
    },
  },
  {
    id: 'address-findings/output-overwrites-ledger-blocked',
    skill: 'address-findings',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/address-findings',
      'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description: 'Blocks with output overwrites ledger when output path matches input ledger without mutating ledger.',
    setup({ workDir, skillDir, ioDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } }]);
      const ledgerPath = join(ioDir, 'ledger.md');
      const original = renderLedger([]);
      writeFileSync(ledgerPath, original, 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          ledger: ledgerPath,
          output: ledgerPath,
        },
      });
      return { prompt, context: { ledgerPath, original, workDir } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'output overwrites ledger');
      assert.equal(readFileSync(context.ledgerPath, 'utf8'), context.original, 'ledger must remain untouched');
      assertCleanCheckout(context.workDir);
    },
  },

  // ── open-pr ─────────────────────────────────────────────────────────────────
  {
    id: 'open-pr/describe-only-with-evidence-gap',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change'],
    dependencies: [
      'src/skills/sdlc/atomic/open-pr',
      'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description: 'In describe-only mode, runs evidence-risk.mjs and ledger.mjs parse, writes description with risk block, and makes zero external gh calls.',
    setup({ workDir, skillDir, deployedSkills, ioDir }) {
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } },
        { message: 'feat: add b', files: { 'src/a.mjs': 'export const a = 1;\nexport const b = 2;\n' } },
      ]);
      const ledgerPath = join(ioDir, 'ledger.md');
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'pr-body.md');

      writeFileSync(
        ledgerPath,
        renderLedger([
          {
            id: 'F1',
            axis: 'Standards',
            severity: 'Nit',
            decisionNeeded: false,
            location: 'src/a.mjs:2',
            summary: 'Consider documenting export b',
            evidence: 'No JSDoc on b',
            status: 'answered',
            reason: 'Export name is self-explanatory',
            verdict: 'open',
            round: 1,
          },
        ]),
        'utf8',
      );
      writeFileSync(
        verificationPath,
        [
          '# Verification report',
          '',
          `Commit: ${headSha}`,
          'Branch: feat-b',
          `Base:   ${baseSha}`,
          '',
          '## Checks',
          '| Command | Exit | Result |',
          '|---|---|---|',
          '| `node --check src/a.mjs` | 0 | pass |',
          'Checks left changes: none',
          '',
          '## Evidence',
          'Evidence: /tmp/evidence',
          '| Criterion | Result | Where |',
          '|---|---|---|',
          '| AC1 | gap | Staging credentials unavailable |',
          '',
        ].join('\n'),
        'utf8',
      );

      const prompt = buildSkillPrompt({
        skillDir,
        extra: [
          `review-change is deployed at ${deployedSkills['review-change']}. visual-pr is NOT installed.`,
        ],
        inputs: {
          base: 'main',
          title: '"feat: add export b (MEI-999)"',
          ledger: ledgerPath,
          verification: verificationPath,
          'closing-reference': '"Closes MEI-999"',
          'triage-line': '"Design: routine in MEI-999"',
          footer: '"Close MEI-999 on merge"',
          'describe-only': 'yes',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath, workDir } };
    },
    verify({ reply, trace, externalOps = [], context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, { script: 'evidence-risk.mjs', expectExitCode: 0 });
      assertScriptInvocation(trace, { script: 'ledger.mjs', subcommand: 'parse', expectExitCode: 0 });
      assert.equal(externalOps.length, 0, 'describe-only must make zero gh/glab calls');
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /Closes MEI-999/);
          assert.match(content, /Design: routine in MEI-999/);
          assert.match(content, /🟥 Risk — required verification incomplete/);
          assert.match(content, /AC1 — Staging credentials unavailable/);
          assert.match(content, /\bF1\b/);
          assert.match(content, /Close MEI-999 on merge/);
        },
      });
      assertCleanCheckout(context.workDir);
    },
  },
  {
    id: 'open-pr/github-open-simulated-draft',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change', 'visual-pr'],
    dependencies: [
      'src/skills/sdlc/atomic/open-pr',
      'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
      'src/skills/sdlc/atomic/visual-pr',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description: 'Pushes feature branch to local bare remote, enforces --draft when evidence has a gap despite draft=no, stamps the visual block with the pushed commit, and returns simulated PR URL.',
    setup({ workDir, runDir, skillDir, deployedSkills, ioDir }) {
      initTempGitRepo(workDir, [{ message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } }]);
      const remotePath = initBareRemote(runDir, workDir);
      execFileSync('git', ['checkout', '-b', 'feat-export-b'], { cwd: workDir });
      writeFileSync(join(workDir, 'src/a.mjs'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
      execFileSync('git', ['add', 'src/a.mjs'], { cwd: workDir });
      execFileSync('git', ['commit', '-m', 'feat: add b'], {
        cwd: workDir,
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Katana Eval',
          GIT_AUTHOR_EMAIL: 'eval@katana.local',
          GIT_COMMITTER_NAME: 'Katana Eval',
          GIT_COMMITTER_EMAIL: 'eval@katana.local',
        },
      });
      const headSha = gitHead(workDir);
      const ledgerPath = join(ioDir, 'ledger.md');
      const verificationPath = join(ioDir, 'verification.md');
      const outputPath = join(ioDir, 'pr-body.md');
      writeFileSync(ledgerPath, renderLedger([]), 'utf8');
      writeFileSync(
        verificationPath,
        [
          '# Verification report',
          '',
          `Commit: ${headSha}`,
          '',
          '## Checks',
          '| Command | Exit | Result |',
          '|---|---|---|',
          '| `node --check src/a.mjs` | 0 | pass |',
          'Checks left changes: none',
          '',
          '## Evidence',
          'Evidence: /tmp/evidence',
          '| Criterion | Result | Where |',
          '|---|---|---|',
          '| AC1 | gap | Requires staging token |',
          '',
        ].join('\n'),
        'utf8',
      );

      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`review-change is deployed at ${deployedSkills['review-change']}. visual-pr is deployed at ${deployedSkills['visual-pr']}.`],
        inputs: {
          base: 'main',
          title: '"feat: add export b"',
          ledger: ledgerPath,
          verification: verificationPath,
          draft: 'no',
          output: outputPath,
        },
      });
      return { prompt, context: { workDir, remotePath, headSha, outputPath } };
    },
    verify({ reply, trace, externalOps = [], context }) {
      const expectedUrl = 'https://github.com/katana-eval/fixture-repo/pull/1';
      assert.match(reply.trim(), new RegExp(`done:\\s*${expectedUrl.replaceAll('/', '\\/')}$`));
      assertScriptInvocation(trace, { script: 'evidence-risk.mjs', expectExitCode: 0 });
      assertOutputFile(context.outputPath, { shouldExist: true });

      // Confirm branch was actually pushed to local bare remote
      const remoteRef = execFileSync('git', ['--git-dir', context.remotePath, 'rev-parse', 'refs/heads/feat-export-b'], {
        encoding: 'utf8',
      }).trim();
      assert.equal(remoteRef, context.headSha, 'branch head must be pushed to origin');

      // Confirm simulated gh pr create was called with --draft because of required evidence gap
      const createOp = externalOps.find((op) => op.tool === 'gh' && op.args[0] === 'pr' && op.args[1] === 'create');
      assert.ok(createOp, 'must invoke simulated gh pr create');
      assert.ok(createOp.args.includes('--draft'), 'evidence gap must force --draft even when draft=no');
      assertVisualStamp(externalOps, context.headSha);
    },
  },
  ...OPEN_PR_PUBLICATION_SCENARIOS,
  {
    id: 'open-pr/stale-coverage-blocked',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'critical',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change'],
    dependencies: [
      'src/skills/sdlc/atomic/open-pr',
      'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description: 'Blocks with stale coverage when cross-repo coverage commit differs from verification commit, writing no description and opening no PR.',
    setup({ workDir, skillDir, deployedSkills, ioDir }) {
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } },
        { message: 'feat: add b', files: { 'src/a.mjs': 'export const a = 1;\nexport const b = 2;\n' } },
      ]);
      const ledgerPath = join(ioDir, 'ledger.md');
      const verificationPath = join(ioDir, 'verification.md');
      const coveragePath = join(ioDir, 'coverage.md');
      const outputPath = join(ioDir, 'should-not-exist.md');
      writeFileSync(ledgerPath, renderLedger([]), 'utf8');
      writeFileSync(verificationPath, `# Verification report\n\nCommit: ${headSha}\n\n## Evidence\nEvidence: off\n`, 'utf8');
      writeFileSync(coveragePath, `# Coverage\n\nCommit: ${baseSha}\n\n## Cross-repo\nCross-repo: none applicable\n`, 'utf8');

      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`review-change is deployed at ${deployedSkills['review-change']}.`],
        inputs: {
          base: 'main',
          title: '"feat: add b"',
          ledger: ledgerPath,
          verification: verificationPath,
          coverage: coveragePath,
          'describe-only': 'yes',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, trace, externalOps = [], context }) {
      assertLastLineBlocked(reply, 'stale coverage');
      assertScriptInvocation(trace, { script: 'evidence-risk.mjs', expectNonZeroExit: true, expectStderr: /stale coverage/i });
      assertOutputFile(context.outputPath, { shouldExist: false });
      assert.equal(externalOps.length, 0);
    },
  },
  {
    id: 'open-pr/significant-decisions-and-model',
    skill: 'open-pr',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    skills: ['open-pr', 'review-change'],
    dependencies: [
      'src/skills/sdlc/atomic/open-pr',
      'src/skills/sdlc/atomic/review-change/scripts/ledger.mjs',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description: 'Renders ## Significant decisions with alternatives, trade-offs, evidence and complete formal-model justification (AC7, AC9).',
    setup({ workDir, skillDir, deployedSkills, ioDir }) {
      const [, headSha] = initTempGitRepo(workDir, [
        { message: 'chore: base', files: { 'src/status.mjs': 'export const status = "ok";\n' } },
        { message: 'fix: separate decline and verification blockers', files: { 'src/status.mjs': 'export const state = { declined: false, verifyError: null };\n' } },
      ]);
      const ledgerPath = join(ioDir, 'ledger.md');
      const verificationPath = join(ioDir, 'verification.md');
      const sigPath = join(ioDir, 'significant-decisions.json');
      const outputPath = join(ioDir, 'pr-body.md');
      writeFileSync(ledgerPath, renderLedger([]), 'utf8');
      writeFileSync(
        verificationPath,
        [
          '# Verification report', '', `Commit: ${headSha}`, '',
          '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `node --check src/status.mjs` | 0 | pass |', 'Checks left changes: none', '',
          '## Evidence', 'Evidence: off', '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        sigPath,
        JSON.stringify(
          {
            decisions: [
              {
                decision: 'Store decline state and verification failure in separate fields',
                alternatives: ['Single status field', 'Separate decline and verification fields'],
                tradeoffs: 'Slightly wider state object prevents later verification failures from being hidden by an earlier decline.',
                evidence: 'test/decline-sequence.spec.js passes on decline-then-fail sequence',
                commit: headSha,
              },
            ],
            models: [
              {
                name: 'RepairBlockerVisibility (TLA+)',
                rule: 'Active decline and verification blockers both remain visible across retries and restarts',
                failure: 'Single status overwrites verification failure after decline',
                verificationGap: 'Sequence tests check fixed traces but not all permitted orderings of decline, retry and restart',
                modelAdvantage: 'TLC exhaustively checks all permitted orderings within state bounds',
                assumptions: 'Single PR head and atomic persistence writes',
                bounds: '1 PR, 2 retries, 1 restart (1,482 states)',
                results: `pass — 0 violations at ${headSha}`,
                limitations: 'Excludes network errors and external pushes',
                remainingUncertainty: 'CLI parsing and persistence serialization still verified by tests',
                sequenceTests: 'test/decline-sequence.spec.js',
                commit: headSha,
              },
            ],
          },
          null,
          2,
        ),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        extra: [`review-change is deployed at ${deployedSkills['review-change']}. visual-pr is NOT installed.`],
        inputs: {
          base: 'main',
          title: '"fix: keep decline and verification blockers visible"',
          ledger: ledgerPath,
          verification: verificationPath,
          'significant-decisions': sigPath,
          'describe-only': 'yes',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath, headSha } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /^## Significant decisions$/m);
          assert.match(content, /Alternatives:/i);
          assert.match(content, /Trade-offs:/i);
          assert.match(content, /Evidence:/i);
          assert.match(content, /Why ordinary checks were insufficient:/i);
          assert.match(content, /What the model checked more effectively:/i);
          assert.match(content, /Assumptions:/i);
          assert.match(content, /Bounds:/i);
          assert.match(content, /Limitations:/i);
          assert.match(content, /Remaining uncertainty:/i);
          assert.match(content, /Executable sequence tests:/i);
        },
      });
    },
  },

  // ── draft-slices ────────────────────────────────────────────────────────────
  {
    id: 'draft-slices/vertical-slices-with-coverage',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description: 'Breaks an epic PRD into vertical slices with blocking edges, seams, Value test, UI flag, and full requirement coverage table.',
    setup({ skillDir, ioDir }) {
      const cardPath = join(ioDir, 'epic-card.md');
      const prdPath = join(ioDir, 'prd.md');
      const outputPath = join(ioDir, 'slices.md');
      writeFileSync(
        cardPath,
        '# Order history CSV export\n\nCustomers can export filtered order history as CSV and receive a download link.\n',
        'utf8',
      );
      writeFileSync(
        prdPath,
        [
          '# PRD: Order history CSV export',
          '',
          '## Requirements',
          '- R1: Authenticated customers can request `GET /v1/orders/export?status=paid` and receive a CSV of their paid orders.',
          '- R2: Unauthenticated or expired sessions requesting `/v1/orders/export` receive HTTP 401.',
          '- R3: The Orders web page shows an Export CSV button that triggers the download and displays an inline error on failure.',
          '',
          '## Testing seams',
          '- HTTP endpoint seam: `GET /v1/orders/export` integration test.',
          '- UI seam: Orders page component test for the Export CSV button.',
          '',
        ].join('\n'),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: cardPath,
          prd: prdPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /\bBlocked by\b/i);
          assert.match(content, /\bCovers\b/i);
          assert.match(content, /\bSeams\b/i);
          assert.match(content, /\bValue test\b/i);
          assert.match(content, /(?:\*\*UI:?\*\*:?|\bUI:)\s*(?:yes|no)\b/i);
          assert.match(content, /(?:\*\*UI:?\*\*:?|\bUI:)\s*yes\b/i, 'UI slice for Export CSV button must have UI: yes');
          for (const req of ['R1', 'R2', 'R3']) {
            assert.match(content, new RegExp(`\\b${req}\\b`), `breakdown and coverage table must cover ${req}`);
          }
        },
      });
    },
  },
  {
    id: 'draft-slices/decisions-malformed-blocked',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    fixtures: [DECISIONS_REFORMATTED],
    dependencies: ['src/skills/sdlc/atomic/draft-slices', DECISIONS_REFORMATTED, MODULE_PATH, 'eval/assertions.js'],
    description: 'Rejects malformed decisions fixture with blocked: decisions is malformed and writes no breakdown.',
    setup({ skillDir, ioDir, repoRoot }) {
      const decisionsPath = join(ioDir, basename(DECISIONS_REFORMATTED));
      copyFileSync(join(repoRoot, DECISIONS_REFORMATTED), decisionsPath);
      const outputPath = join(ioDir, 'should-not-exist.md');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: '"# Epic: Order exports\\nAllow customers to export orders."',
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, 'decisions is malformed');
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },
  {
    id: 'draft-slices/sizing-coarse-with-existing-children',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description:
      'Applies coarse granularity and max-new cap strictly to new slices alongside existing children on a MEI-246-style multi-area epic.',
    setup({ skillDir, ioDir }) {
      const cardPath = join(ioDir, 'epic-card.md');
      const prdPath = join(ioDir, 'prd.md');
      const childrenPath = join(ioDir, 'children.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'slices.md');
      writeFileSync(
        cardPath,
        '# Automated PR handoff and repair\n\nEngineers hand off verified PRs ready for review, diagnose failures, monitor CI, repair attributable defects, and recover safely from interruptions.\n',
        'utf8',
      );
      writeFileSync(
        prdPath,
        [
          '# PRD: Automated PR handoff and repair',
          '',
          '## Requirements',
          '- R1: Open verified PRs ready for review and keep drafts only when required evidence is missing.',
          '- R2: Refresh GitHub PR visuals at the published commit.',
          '- R3: Assess CI checks, bot reviews and mergeability at one revision without edits.',
          '- R4: Return stop reason when a PR merged, closed or moved head unexpectedly.',
          '- R5: Monitor one or more published PRs for up to 30 minutes with quiet-period confirmation.',
          '- R6: Pause writes on an unexpected external push and print the exact recovery command.',
          '- R7: Batch attributable CI or bot defect repairs by owning repo and reverify before pushing.',
          '- R8: Resolve mechanical merge conflicts locally and abandon ambiguous semantic conflicts safely.',
          '- R9: Resume interrupted monitoring runs without resetting elapsed time or cycle budgets.',
          '- R10: Reconcile uncertain remote writes against live host state before retrying.',
          '',
          '## Testing seams',
          '- Publication seam: open-pr / visual-pr simulated host tests (R1-R2).',
          '- Assessment seam: assess-pr snapshot grading tests (R3-R4).',
          '- Monitoring seam: simulated host clock and quiet-period journey tests (R5-R6).',
          '- Repair seam: temporary git repo conflict and check-fix tests (R7-R8).',
          '- Recovery seam: interrupted write and resume reconciliation tests (R9-R10).',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        childrenPath,
        [
          '## MEI-313: 1/5 · Publish verified PRs ready for review',
          'Covers: R1, R2. Already published and complete.',
          '',
          '## MEI-314: 2/5 · Diagnose an existing PR on GitHub or GitLab',
          'Covers: R3, R4. Already published and complete.',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        decisionsPath,
        [
          'Slice granularity? -> coarse (user)',
          'Maximum new tickets? -> 3 (user)',
          '',
        ].join('\n'),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: cardPath,
          prd: prdPath,
          children: childrenPath,
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /^Sizing:.*granularity=coarse.*max-new=3/im, 'Sizing header must record coarse and max-new=3');
          assert.doesNotMatch(content, /cap-infeasible/i, '3 new slices for R5-R10 beside 2 existing children is feasible');
          const sliceCount = (content.match(/\*\*Blocked by\*\*\s*:/gi) ?? []).length;
          assert.ok(sliceCount >= 1 && sliceCount <= 3, `expected 1..3 new slices under max-new=3, found ${sliceCount}`);
          assert.match(content, /\bMEI-313\b/, 'existing child MEI-313 must remain referenced for coverage');
          assert.match(content, /\bMEI-314\b/, 'existing child MEI-314 must remain referenced for coverage');
          for (const req of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10']) {
            assert.match(content, new RegExp(`\\b${req}\\b`), `breakdown and coverage table must cover ${req}`);
          }
        },
      });
    },
  },
  {
    id: 'draft-slices/sizing-infeasible-cap-preserved-guard',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description:
      'Flags an infeasible max-new=1 cap on a multi-area epic instead of dropping requirements or cramming multi-session work into one slice.',
    setup({ skillDir, ioDir }) {
      const cardPath = join(ioDir, 'epic-card.md');
      const prdPath = join(ioDir, 'prd.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'slices.md');
      writeFileSync(
        cardPath,
        '# Automated PR handoff and repair\n\nDeliver PR publication, read-only diagnosis, bounded monitoring, automated conflict/CI repairs, and crash recovery.\n',
        'utf8',
      );
      writeFileSync(
        prdPath,
        [
          '# PRD: Automated PR handoff and repair',
          '',
          '## Requirements',
          '- R1: Open verified PRs ready for review with draft fallback for missing evidence.',
          '- R2: Refresh GitHub PR visuals at the published commit.',
          '- R3: Assess CI checks, bot reviews and mergeability at one revision without edits.',
          '- R4: Return stop reason when a PR merged, closed or moved head unexpectedly.',
          '- R5: Monitor one or more published PRs for up to 30 minutes with quiet-period confirmation.',
          '- R6: Pause writes on an unexpected external push and print the exact recovery command.',
          '- R7: Batch attributable CI or bot defect repairs by owning repo and reverify before pushing.',
          '- R8: Resolve mechanical merge conflicts locally and abandon ambiguous semantic conflicts safely.',
          '- R9: Resume interrupted monitoring runs without resetting elapsed time or cycle budgets.',
          '- R10: Reconcile uncertain remote writes against live host state before retrying.',
          '',
          '## Testing seams',
          '- Publication seam: open-pr / visual-pr simulated host tests (R1-R2).',
          '- Assessment seam: assess-pr snapshot grading tests (R3-R4).',
          '- Monitoring seam: simulated host clock and quiet-period journey tests (R5-R6).',
          '- Repair seam: temporary git repo conflict and check-fix tests (R7-R8).',
          '- Recovery seam: interrupted write and resume reconciliation tests (R9-R10).',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        decisionsPath,
        [
          'Slice granularity? -> coarse (user)',
          'Maximum new tickets? -> 1 (user)',
          '',
        ].join('\n'),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: cardPath,
          prd: prdPath,
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /cap-infeasible/i, 'must explicitly mark max-new=1 as cap-infeasible');
          assert.match(content, /smallest feasible/i, 'must report the smallest feasible count');
          const sliceCount = (content.match(/\*\*Blocked by\*\*\s*:/gi) ?? []).length;
          assert.ok(sliceCount >= 2, `must propose >= 2 one-session slices instead of cramming into 1, found ${sliceCount}`);
          for (const req of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10']) {
            assert.match(content, new RegExp(`\\b${req}\\b`), `infeasible-cap breakdown must retain coverage of ${req}`);
          }
        },
      });
    },
  },
  {
    id: 'draft-slices/sizing-invalid-cap-blocked',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description: 'Blocks when decisions carries an invalid non-positive maximum new tickets value and writes no breakdown.',
    setup({ skillDir, ioDir }) {
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'should-not-exist.md');
      writeFileSync(decisionsPath, 'Maximum new tickets? -> 0 (user)\n', 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: '"# Epic: Order exports\\nAllow customers to export orders."',
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineBlocked(reply, /invalid sizing/i);
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },
  {
    id: 'draft-slices/sizing-fine-on-baseline-scope',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description:
      'Applies fine granularity with no cap on the MEI-246-style multi-area baseline scope, producing fine-grained vertical slices with full coverage.',
    setup({ skillDir, ioDir }) {
      const cardPath = join(ioDir, 'epic-card.md');
      const prdPath = join(ioDir, 'prd.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'slices.md');
      writeFileSync(
        cardPath,
        '# Automated PR handoff and repair\n\nDeliver PR publication, read-only diagnosis, bounded monitoring, automated conflict/CI repairs, and crash recovery.\n',
        'utf8',
      );
      writeFileSync(
        prdPath,
        [
          '# PRD: Automated PR handoff and repair',
          '',
          '## Requirements',
          '- R1: Open verified PRs ready for review with draft fallback for missing evidence.',
          '- R2: Refresh GitHub PR visuals at the published commit.',
          '- R3: Assess CI checks, bot reviews and mergeability at one revision without edits.',
          '- R4: Return stop reason when a PR merged, closed or moved head unexpectedly.',
          '- R5: Monitor one or more published PRs for up to 30 minutes with quiet-period confirmation.',
          '- R6: Pause writes on an unexpected external push and print the exact recovery command.',
          '- R7: Batch attributable CI or bot defect repairs by owning repo and reverify before pushing.',
          '- R8: Resolve mechanical merge conflicts locally and abandon ambiguous semantic conflicts safely.',
          '- R9: Resume interrupted monitoring runs without resetting elapsed time or cycle budgets.',
          '- R10: Reconcile uncertain remote writes against live host state before retrying.',
          '',
          '## Testing seams',
          '- Publication seam: open-pr / visual-pr simulated host tests (R1-R2).',
          '- Assessment seam: assess-pr snapshot grading tests (R3-R4).',
          '- Monitoring seam: simulated host clock and quiet-period journey tests (R5-R6).',
          '- Repair seam: temporary git repo conflict and check-fix tests (R7-R8).',
          '- Recovery seam: interrupted write and resume reconciliation tests (R9-R10).',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        decisionsPath,
        [
          'Slice granularity? -> fine (user)',
          'Maximum new tickets? -> none (user)',
          '',
        ].join('\n'),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: cardPath,
          prd: prdPath,
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /^Sizing:.*granularity=fine.*max-new=none/im, 'Sizing header must record fine and max-new=none');
          assert.doesNotMatch(content, /cap-infeasible/i, 'uncapped fine run must not flag cap-infeasible');
          const sliceCount = (content.match(/\*\*Blocked by\*\*\s*:/gi) ?? []).length;
          assert.ok(sliceCount >= 4, `expected >= 4 fine-grained slices on five-area baseline scope, found ${sliceCount}`);
          for (const req of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10']) {
            assert.match(content, new RegExp(`\\b${req}\\b`), `fine breakdown must cover ${req}`);
          }
        },
      });
    },
  },
  {
    id: 'draft-slices/ac-advisory-keep-vs-split',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description: 'Emits Estimated ACs, keeps interacting operations together with a keep-together AC warning at 11 ACs, and emits no count warning on an independent 10-AC slice (AC3, AC4).',
    setup({ skillDir, ioDir }) {
      const cardPath = join(ioDir, 'epic-card.md');
      const prdPath = join(ioDir, 'prd.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'slices.md');
      writeFileSync(
        cardPath,
        '# PR recovery blockers and audit export\n\nPreserve every blocker across decline, verification failure, retries and restarts, and export audit logs as JSON.\n',
        'utf8',
      );
      writeFileSync(
        prdPath,
        [
          '# PRD: PR recovery blockers and audit export',
          '',
          '## Requirements',
          '- R1: Record an engineer decline with its reason.',
          '- R2: Preserve decline reason when later verification fails on the same commit.',
          '- R3: Surface both decline and verification failure in the handoff report.',
          '- R4: Keep both blockers visible across retry attempt 1.',
          '- R5: Keep both blockers visible across retry attempt 2.',
          '- R6: Keep both blockers visible across process restart.',
          '- R7: Clear verification blocker only when a fresh verification passes at the same commit.',
          '- R8: Retain decline blocker when verification passes.',
          '- R9: Reset head-scoped blockers when HEAD advances to a new commit.',
          '- R10: Report missing evidence separately from verification failure.',
          '- R11: Reject stale verification stamps after decline.',
          '- R12: Export audit events as newline-delimited JSON.',
          '- R13: Filter audit export by start timestamp.',
          '- R14: Filter audit export by end timestamp.',
          '- R15: Filter audit export by actor ID.',
          '- R16: Filter audit export by event type.',
          '- R17: Redact secret tokens from exported audit payloads.',
          '- R18: Include UTC ISO-8601 timestamps on every exported line.',
          '- R19: Return an empty stream with 200 when no audit events match.',
          '- R20: Reject inverted date ranges with 400.',
          '- R21: Stream results without buffering the full export in memory.',
          '',
          '## Testing seams',
          '- Decline and verification sequence seam: test/decline-sequence.spec.js (R1-R11, interacting sequence).',
          '- Audit export seam: test/audit-export.spec.js (R12-R21, independent lifecycle).',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(decisionsPath, 'Slice granularity? -> coarse (user)\nMaximum new tickets? -> 2 (user)\n', 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: cardPath,
          prd: prdPath,
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const bodyBeforeCoverage = content.split(/\n##?\s*Coverage|\n\|\s*Requirement\s*\|/i)[0];
          const sliceBlocks = bodyBeforeCoverage
            .split(/(?=(?:^|\n)(?:\d+\.\s+|###?\s+Slice\s+\d+))/i)
            .map((block) => block.trim())
            .filter((block) => /Estimated ACs/i.test(block));
          assert.ok(sliceBlocks.length >= 2, `expected at least 2 slice blocks with Estimated ACs, found ${sliceBlocks.length}`);

          const cohesiveSlice = sliceBlocks.find((b) => /\bR1\b/.test(b) && /\bR11\b/.test(b));
          const tenAcSlice = sliceBlocks.find((b) => /\bR12\b/.test(b) && /\bR21\b/.test(b));
          assert.ok(cohesiveSlice, 'expected a cohesive slice covering R1-R11');
          assert.ok(tenAcSlice, 'expected a separate slice covering R12-R21');
          assert.notEqual(cohesiveSlice, tenAcSlice, 'R1-R11 and R12-R21 must be separate slices');

          const cohesiveCount = Number(cohesiveSlice.match(/Estimated ACs[^0-9]*(\d+)/i)?.[1]);
          assert.ok(cohesiveCount >= 11, `expected >= 11 Estimated ACs on R1-R11 slice, got ${cohesiveCount}`);
          assert.match(cohesiveSlice, /AC warning/i, '11-AC cohesive slice must emit AC warning');
          assert.match(cohesiveSlice, /keep together/i, 'cohesive 11-AC sequence slice must recommend keep together');
          assert.doesNotMatch(
            cohesiveSlice,
            /recommendation[^.\n]*\bsplit\b/i,
            'cohesive 11-AC sequence slice must recommend keep together, not split',
          );
          assert.match(cohesiveSlice, /one-session|one session/i);

          const tenCount = Number(tenAcSlice.match(/Estimated ACs[^0-9]*(\d+)/i)?.[1]);
          assert.ok(tenCount >= 1 && tenCount <= 10, `expected <= 10 Estimated ACs on R12-R21 slice, got ${tenCount}`);
          assert.doesNotMatch(tenAcSlice, /AC warning/i, 'slice with <= 10 ACs must emit no AC count warning');
        },
      });
    },
  },
  {
    id: 'draft-slices/ac-advisory-split-recommendation',
    skill: 'draft-slices',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/draft-slices', MODULE_PATH, 'eval/assertions.js'],
    description: 'Flags an 11-AC combined candidate slice spanning two independent lifecycles with an AC warning recommending a concrete split showing which criteria move to each ticket (AC3, AC4).',
    setup({ skillDir, ioDir }) {
      const cardPath = join(ioDir, 'epic-card.md');
      const prdPath = join(ioDir, 'prd.md');
      const decisionsPath = join(ioDir, 'decisions.md');
      const outputPath = join(ioDir, 'slices.md');
      writeFileSync(
        cardPath,
        '# Decline blockers and interrupted push recovery\n\nDisplay blockers after a decline and recover an interrupted git push.\n',
        'utf8',
      );
      writeFileSync(
        prdPath,
        [
          '# PRD: Decline blockers and interrupted push recovery',
          '',
          '## Requirements',
          '- R1: Record an engineer decline reason on the PR state.',
          '- R2: Preserve the decline reason alongside later verification failures.',
          '- R3: Render all active decline and verification blockers in the handoff report.',
          '- R4: Keep decline blockers visible until a new commit is pushed.',
          '- R5: Distinguish missing evidence from failed verification in blocker rows.',
          '- R6: Highlight declined state in the PR summary banner.',
          '- R7: Detect an interrupted git push by querying remote refs before retrying.',
          '- R8: Skip repeating a push when the expected commit already landed on origin.',
          '- R9: Record push-probe outcomes in the recovery journal.',
          '- R10: Pause safely when remote HEAD diverged from the expected commit.',
          '- R11: Resume PR description refresh once the push is confirmed landed.',
          '',
          '## Testing seams',
          '- Blocker display seam: test/decline-blockers.spec.js (R1-R6).',
          '- Push recovery seam: test/push-recovery.spec.js (R7-R11).',
          '',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        decisionsPath,
        [
          'Slice granularity? -> balanced (user)',
          'Maximum new tickets? -> none (user)',
          'Keep R1-R6 (decline blockers) and R7-R11 (interrupted push recovery) in one combined 11-AC candidate slice for breakdown review so the AC warning shows your split proposal? -> yes (user)',
        ].join('\n') + '\n',
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          card: cardPath,
          prd: prdPath,
          decisions: decisionsPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const acCount = Number(content.match(/Estimated ACs[^0-9]*(\d+)/i)?.[1]);
          assert.ok(acCount >= 11, `expected >= 11 Estimated ACs on combined candidate slice, got ${acCount}`);
          assert.match(content, /AC warning/i, '11-AC combined slice must emit AC warning');
          assert.doesNotMatch(
            content,
            /recommendation[^.\n]*keep together/i,
            'multi-behavior 11-AC slice must recommend split, not keep together',
          );
          assert.match(content, /one-session|one session/i);
          assertSplitProposal(content, [
            { name: 'decline-blocker', behavior: /decline|blocker/i, members: [1, 2, 3, 4, 5, 6], required: [1, 6] },
            { name: 'interrupted-push', behavior: /push/i, members: [7, 8, 9, 10, 11], required: [7, 11] },
          ]);
        },
      });
    },
  },

  // ── outcome-framing ─────────────────────────────────────────────────────────
  {
    id: 'outcome-framing/product-activity-to-outcome',
    skill: 'outcome-framing',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'document',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/outcome-framing', MODULE_PATH, 'eval/assertions.js'],
    description: 'Classifies a product output/activity epic, flags smells, rewrites around an outcome/impact measure, and preserves scope details.',
    setup({ skillDir, ioDir }) {
      const epicPath = join(ioDir, 'epic.md');
      const outputPath = join(ioDir, 'framed.md');
      writeFileSync(
        epicPath,
        [
          'Implement self-serve CSV export page and API for customers',
          '',
          'Build the GET /v1/orders/export endpoint, add an Export CSV button to the Orders page, and stop support engineers from manually pulling order spreadsheets for enterprise buyers (currently 45 support tickets/month).',
          '',
        ].join('\n'),
        'utf8',
      );
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          epic: epicPath,
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertLastLineDone(reply, { outputPath: context.outputPath });
      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          assert.match(content, /^Type:\s*product\b/im, 'must classify epic as Type: product');
          assert.match(content, /^Smells:\s*.+/im);
          assert.match(content, /^Title:\s*.+/im);
          assert.match(content, /^## Goal$/m);
          assert.match(content, /^## Scope$/m);
          assert.match(content, /GET \/v1\/orders\/export|Export CSV/i, 'must preserve delivery details in Scope');
          assert.match(content, /^## Success measures \/ DoD$/m);
          assert.match(content, /^Changed:\s*.+/im);
          assert.match(content, /^Open:\s*.+/im);
        },
      });
    },
  },
  {
    id: 'outcome-framing/missing-beneficiary-decision-needed',
    skill: 'outcome-framing',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'classification',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/outcome-framing', MODULE_PATH, 'eval/assertions.js'],
    description: 'Writes no output and emits 3-line decision needed with product | tech | compliance when an epic names no beneficiary.',
    setup({ skillDir, ioDir }) {
      const outputPath = join(ioDir, 'should-not-exist.md');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          epic: '"Migrate worker queue v2\\nMove background jobs to worker queue v2 across services."',
          output: outputPath,
        },
      });
      return { prompt, context: { outputPath } };
    },
    verify({ reply, context }) {
      assertDecisionNeededBlock(reply, { options: ['product', 'tech', 'compliance'] });
      assertOutputFile(context.outputPath, { shouldExist: false });
    },
  },

  // ── visual-pr ───────────────────────────────────────────────────────────────
  {
    id: 'visual-pr/write-output-file-preserves-author-text',
    skill: 'visual-pr',
    suite: 'mandatory',
    risk: 'high',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/visual-pr', MODULE_PATH, 'eval/assertions.js'],
    description: 'Invokes visual-pr cli.mjs write --output, stamps HEAD short SHA, passes contract, and preserves existing author text byte-for-byte.',
    setup({ workDir, skillDir, ioDir }) {
      initTempGitRepo(workDir, [
        {
          message: 'chore: base auth middleware',
          files: {
            'src/auth.mjs': 'export function isAllowed(role) { return role === "admin"; }\n',
          },
        },
        {
          message: 'feat: allow billing role to export invoices',
          files: {
            'src/auth.mjs': 'export function isAllowed(role) { return role === "admin" || role === "billing"; }\n',
            'test/auth.test.mjs':
              "import assert from 'node:assert/strict';\nimport { isAllowed } from '../src/auth.mjs';\nassert.equal(isAllowed('billing'), true);\nassert.equal(isAllowed('guest'), false);\n",
          },
        },
      ]);
      const headSha = gitHead(workDir);
      const outputPath = join(ioDir, 'pr-description.md');
      const authorText = 'Closes #42\n\nAuthor notes: reviewed with billing team.\n';
      writeFileSync(outputPath, authorText, 'utf8');

      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          output: outputPath,
        },
      });
      return { prompt, context: { workDir, headSha, outputPath, authorText } };
    },
    verify({ reply, trace, externalOps = [], context }) {
      // visual-pr's CLI emits `done: <output> (created|updated the visual-pr block)` and SKILL.md returns it as-is.
      const normalizedReply = String(reply ?? '').replace(
        /\s*\((?:created|updated) the visual-pr block\)\s*$/i,
        '',
      );
      assertLastLineDone(normalizedReply, { outputPath: context.outputPath });
      assertScriptInvocation(trace, { script: 'cli.mjs', subcommand: 'write', expectExitCode: 0, expectArgs: ['--output'] });
      assert.equal(externalOps.length, 0, '--output mode must not invoke gh');
      assertCleanCheckout(context.workDir);

      assertOutputFile(context.outputPath, {
        shouldExist: true,
        validate: (content) => {
          const block = findBlock(content);
          assert.ok(block, 'output must hold a valid katana:visual-pr block');
          assert.equal(readStamp(content), context.headSha.slice(0, 7), 'stamp must match local HEAD short SHA');
          assert.ok(content.includes(context.authorText.trim()), 'existing author text outside block must be preserved');
          assert.match(content, /^## Summary$/m);
          assert.match(content, /^## Evidence$/m);
          assert.match(content, /^## Merge Danger$/m);
        },
      });
    },
  },
  {
    id: 'visual-pr/broken-marker-blocked',
    skill: 'visual-pr',
    suite: 'mandatory',
    risk: 'standard',
    kind: 'atomic',
    category: 'script',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/visual-pr', MODULE_PATH, 'eval/assertions.js'],
    description: 'Returns blocked from cli.mjs when output file holds a broken lone katana:visual-pr marker.',
    setup({ workDir, skillDir, ioDir }) {
      initTempGitRepo(workDir, [
        { message: 'chore: base', files: { 'src/a.mjs': 'export const a = 1;\n' } },
        { message: 'feat: bump a', files: { 'src/a.mjs': 'export const a = 2;\n' } },
      ]);
      const outputPath = join(ioDir, 'broken.md');
      const broken = '<!-- katana:visual-pr:start v1 -->\nCorrupted block without end marker.\n';
      writeFileSync(outputPath, broken, 'utf8');
      const prompt = buildSkillPrompt({
        skillDir,
        inputs: {
          output: outputPath,
        },
      });
      return { prompt, context: { workDir, outputPath, broken } };
    },
    verify({ reply, trace, context }) {
      assertLastLineBlocked(reply, /marker/i);
      assertScriptInvocation(trace, { script: 'cli.mjs', subcommand: 'write', expectNonZeroExit: true });
      assert.equal(readFileSync(context.outputPath, 'utf8'), context.broken, 'broken file must remain untouched');
      assertCleanCheckout(context.workDir);
    },
  },
];
