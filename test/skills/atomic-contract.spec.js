import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  SKILLS_ROOT,
  discoverSkills,
  frontmatterOf,
  sectionOf,
  skillMarkdownFiles,
  stripFrontmatter,
} from '../helpers/skills.js';

// Headless contract invariants for skills under src/skills/sdlc/atomic/:
// structural I/O and termination guarantees, no human gates, no tracker coupling,
// no flow calls, no harness-only paths, no run directory, no orchestrator coupling.
// Deliberately avoids asserting verbatim boilerplate sentences so prose can be reworded freely.

const ATOMIC_ROOT = join(SKILLS_ROOT, 'sdlc/atomic');
const FLOWS_ROOT = join(SKILLS_ROOT, 'sdlc/flows');
const UTILITIES_ROOT = join(SKILLS_ROOT, 'sdlc/utilities');

const disallowedLocalSkills = [
  ...(existsSync(FLOWS_ROOT) ? discoverSkills(FLOWS_ROOT) : []),
  ...(existsSync(UTILITIES_ROOT) ? discoverSkills(UTILITIES_ROOT) : []),
].map(({ name }) => name);

/** Wording that asks the user, waits for approval or asks for confirmation. */
const HUMAN_WORDING = [
  /\bask(?:s|ed|ing)?\s+(?:the\s+|a\s+|your\s+)?(?:user|human|person|developer|reviewer|author|owner|people)\b/i,
  /\bask(?:s|ed|ing)?\s+(?:for\s+)?(?:approval|confirmation|permission|a\s+decision)\b/i,
  /\bwait(?:s|ed|ing)?\s+for\s+(?:the\s+|a\s+|their\s+|your\s+)?(?:user|human|person|people|approval|confirmation|answer|reply|response|go-ahead)\b/i,
  /\b(?:get|gets|need|needs|require|requires|await|awaits|seek|seeks)\s+(?:the\s+|an?\s+|their\s+|your\s+)?(?:user'?s?\s+)?(?:approval|confirmation|sign-off)\b/i,
  /\bconfirm(?:s|ed|ing)?\s+(?:it\s+|this\s+|that\s+)?(?:with|to)\s+(?:the\s+)?(?:user|human|person)\b/i,
  /\bstop\s+and\s+ask\b/i,
  /\b(?:approval|human|user)\s+gate\b/i,
  /\bprompt(?:s|ing)?\s+the\s+(?:user|human)\b/i,
];

/** The tracker, by name and by the operations `issue-tracker` defines. */
const TRACKER_WORDING = [
  /issue-tracker/i,
  /\btrackers?\b/i,
  /\bfetch(?:es)? an item\b/i,
  /\bepic PRD\b/i,
  /\bclose as duplicate\b/i,
  /\bfrontier\b/i,
  /\bPR link\b/i,
  /\bmove an item\b/i,
  /`States:`/,
];

/** Skills read from one harness's own directory. */
const HARNESS_DIRECTORIES = /(?:^|[^\w])\.(?:claude|codex|cursor|gemini|windsurf|opencode)\/(?:skills|commands|agents)?/i;

/** A slash command such as `/wsjf` or `/code-review`. Paths hold a second slash and pass. */
const SLASH_COMMAND = /(?:^|[\s(`])\/[a-z][a-z0-9-]*(?=[\s`).,;:!?]|$)/m;

/**
 * The two tokens a headless skill may use though they hold the word: `tracker` as a value of an `origin`
 * input (where a request came from, reaching no tracker), and the `Tracker search:` output line.
 */
function withoutAllowedTrackerTokens(prose) {
  return prose
    .split(/(\n\s*\n|\n(?=[-*] ))/)
    .map((chunk) => (chunk.includes('`origin`') ? chunk.replaceAll('`tracker`', '') : chunk).replaceAll('Tracker search:', ''))
    .join('');
}

const NEGATION = /\b(?:never|not|no|without|nor|neither|cannot|can't|won't|doesn't|don't)\b/i;

function sentenceAround(text, at) {
  const start = Math.max(text.lastIndexOf('. ', at), text.lastIndexOf('\n', at)) + 1;
  const dot = text.indexOf('. ', at);
  const newline = text.indexOf('\n', at);
  const end = [dot, newline].filter((i) => i !== -1).sort((a, b) => a - b)[0] ?? text.length;
  return { before: text.slice(start, at), sentence: text.slice(start, end) };
}

function wordingIn(text, patterns, { allowNegation = false } = {}) {
  const found = [];
  for (const pattern of patterns) {
    const global = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`);
    for (const match of text.matchAll(global)) {
      const { before } = sentenceAround(text, match.index);
      if (allowNegation && NEGATION.test(before)) continue;
      found.push(match[0].trim());
    }
  }
  return found;
}

/** A run directory, by input name or in words. */
const RUN_DIRECTORY = /\brun-dir\b|\brun director(?:y|ies)\b/i;

/** Each input or port marks whether it is required or optional. */
const MARKED = /\*\*(?:required|optional)\*\*|\((?:required|optional)\)|\b(?:required|optional)\b/i;

/** Orchestrator-specific names that headless skills must not mention. */
const ORCHESTRATOR_WORDING = [/\bwarp\b/i, /\bfactory\.yaml\b/i, /\bforeman\b/i, /\bblueprints?\b/i];

/** Competing answer-carrying inputs (`decisions` is the single answer channel). */
const ANSWER_INPUT_NAME = /answer|choice|verdict|pick|formal-model/i;
const ANSWER_INPUT_WORDING = /\banswers?\b/i;

const INLINE_OR_NO_PORTS = /\b(?:none|no (?:port|output)s?|inline)\b/i;
const PORT_WRITE_ON_DONE = /\bonly\s+(?:on|when\b[^.\n]*)\s*`done`/i;
const PORT_OVERWRITE = /\boutput overwrites\b/i;
const LAST_LINE = /\blast line\b/i;

function isRequiredPort(portBullet) {
  const declaration = portBullet.split('\n')[0].split(':')[0];
  return /\brequired\b/i.test(declaration) && !/\boptional\b/i.test(declaration);
}

const RULE = {
  human: 'asks the user, waits for approval or asks for confirmation',
  tracker: 'names the tracker',
  harness: 'reads one harness directory only',
  slash: 'calls a skill by slash command',
  flow: 'calls a flow or local utility',
  runDir: 'names a run directory',
  orchestrator: 'names Warp or a Warp-only concept',
  blockOrder: 'decision needed block lacks Options:, Recommendation: and decision needed: in that order',
  noBlock: 'can end decision needed but shows no Options:, Recommendation:, decision needed: block',
  blockEnd: 'decision needed block does not end with its decision needed: line',
  noDecisions: 'can end decision needed but lacks a decisions input',
  otherAnswerInput: 'takes an answer through an input other than decisions',
  noInputs: 'lacks an Inputs section',
  emptyInputs: 'Inputs lists no input',
  unmarkedInput: 'an input is not marked required or optional',
  noOutputs: 'lacks an Outputs section',
  emptyOutputs: 'Outputs lists no port and does not declare inline return or none',
  noMainPort: 'no port is named `output`',
  unmarkedPort: 'a port is not marked required or optional',
  portWriteRule: 'declares required file/directory ports without stating ports are written only on done',
  portOverwriteRule: 'declares required file/directory ports without documenting output overwrites <input>',
  noResults: 'lacks a Results section',
  noLastLine: 'Results does not state that the result ends on the last line',
};

function listItems(body) {
  return body.split(/\n(?=[-*] )/).filter((item) => /^[-*] /.test(item));
}

function itemName(item) {
  return /^[-*]\s*(?:\*\*)?`([^`]+)`/.exec(item)?.[1];
}

function canAsk(results) {
  const item = listItems(results).find((entry) => /^[-*] `decision needed`/.test(entry));
  return item !== undefined && !/^[-*] `decision needed`:\s*none\b/i.test(item);
}

function decisionBlocks(text) {
  const fenced = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(([, body]) => body);
  const paragraphs = text.replace(/```[^\n]*\n[\s\S]*?```/g, '\n\n').split(/\n\s*\n/);
  return [...fenced, ...paragraphs]
    .map((body) => body.split('\n').map((line) => line.trim().replace(/^>\s*/, '')).filter(Boolean))
    .filter((lines) => lines.some((line) => line.startsWith('decision needed:')));
}

/** Structural contract violations for one headless skill text, each `{ rule, wording }`. */
export function atomicViolations(text, { flows = disallowedLocalSkills, isSkillMd = true } = {}) {
  const prose = stripFrontmatter(text);
  const problems = [];
  const add = (rule, found) => found.forEach((wording) => problems.push({ rule, wording }));

  add(RULE.human, wordingIn(prose, HUMAN_WORDING, { allowNegation: true }));
  add(RULE.tracker, wordingIn(withoutAllowedTrackerTokens(prose), TRACKER_WORDING));
  add(RULE.harness, wordingIn(prose, [HARNESS_DIRECTORIES]));
  add(RULE.slash, wordingIn(prose, [SLASH_COMMAND]));
  add(RULE.runDir, wordingIn(prose, [RUN_DIRECTORY]));
  add(
    RULE.flow,
    flows.flatMap((flow) => wordingIn(prose, [new RegExp(`(?<![\\w-])${flow}(?![\\w-])`, 'i')])),
  );
  add(RULE.orchestrator, wordingIn(text, ORCHESTRATOR_WORDING));

  for (const lines of decisionBlocks(prose)) {
    const at = (prefix) => lines.findIndex((line) => line.startsWith(prefix));
    const [options, recommendation, question] = [at('Options:'), at('Recommendation:'), at('decision needed:')];
    if (question !== lines.length - 1) {
      problems.push({ rule: RULE.blockEnd, wording: lines[lines.length - 1] });
    } else if (options === -1 || recommendation === -1 || !(options < recommendation && recommendation < question)) {
      problems.push({ rule: RULE.blockOrder, wording: lines.join(' / ') });
    }
  }

  if (!isSkillMd) return problems;

  const inputs = sectionOf(prose, 'Inputs');
  if (inputs === undefined) {
    problems.push({ rule: RULE.noInputs, wording: '## Inputs' });
  } else {
    const items = listItems(inputs);
    if (items.length === 0) problems.push({ rule: RULE.emptyInputs, wording: '## Inputs' });
    for (const item of items) {
      if (!MARKED.test(item.split('\n')[0])) {
        problems.push({ rule: RULE.unmarkedInput, wording: item.split('\n')[0] });
      }
    }
  }

  const outputs = sectionOf(prose, 'Outputs');
  if (outputs === undefined) {
    problems.push({ rule: RULE.noOutputs, wording: '## Outputs' });
  } else {
    const ports = listItems(outputs);
    if (ports.length === 0 && !INLINE_OR_NO_PORTS.test(outputs)) {
      problems.push({ rule: RULE.emptyOutputs, wording: '## Outputs' });
    }
    if (ports.length > 0 && !ports.some((port) => /^[-*] (?:\*\*)?`output`/.test(port))) {
      problems.push({ rule: RULE.noMainPort, wording: '## Outputs' });
    }
    for (const port of ports) {
      if (!MARKED.test(port.split('\n')[0])) {
        problems.push({ rule: RULE.unmarkedPort, wording: port.split('\n')[0] });
      }
    }
    const hasRequiredPort = ports.some(isRequiredPort);
    if (hasRequiredPort) {
      if (!PORT_WRITE_ON_DONE.test(outputs)) {
        problems.push({ rule: RULE.portWriteRule, wording: '## Outputs' });
      }
      if (!PORT_OVERWRITE.test(prose)) {
        problems.push({ rule: RULE.portOverwriteRule, wording: '## Outputs' });
      }
    }
  }

  const results = sectionOf(prose, 'Results');
  if (results === undefined) {
    problems.push({ rule: RULE.noResults, wording: '## Results' });
  } else {
    if (!LAST_LINE.test(results)) {
      problems.push({ rule: RULE.noLastLine, wording: '## Results' });
    }
    if (canAsk(results)) {
      if (decisionBlocks(results).length === 0) {
        problems.push({ rule: RULE.noBlock, wording: '## Results' });
      }
      const items = inputs === undefined ? [] : listItems(inputs);
      const decisions = items.find((item) => itemName(item) === 'decisions');
      if (decisions === undefined) {
        problems.push({ rule: RULE.noDecisions, wording: '## Inputs' });
      }
      for (const item of items.filter((entry) => entry !== decisions)) {
        if (ANSWER_INPUT_NAME.test(itemName(item)) || ANSWER_INPUT_WORDING.test(item)) {
          problems.push({ rule: RULE.otherAnswerInput, wording: item.split('\n')[0] });
        }
      }
    }
    for (const result of ['done', 'decision needed', 'blocked']) {
      if (!results.includes(`\`${result}\``)) {
        problems.push({ rule: `Results does not name \`${result}\``, wording: '## Results' });
      }
    }
  }

  return problems;
}

const GOOD_INLINE = [
  '---',
  'name: example',
  '---',
  '',
  '# Example',
  '',
  '## Inputs',
  '',
  '- `item` (required): inline text or file path.',
  '',
  '## Outputs',
  '',
  'Returns the verdict inline by default.',
  '',
  '- `output` (optional): path to write the verdict instead of inline.',
  '',
  '## Results',
  '',
  'Ends with exactly one result on the last line of its reply.',
  '',
  '- `done`: returns the verdict inline and ends with `done`, or `done: <output>` when `output` is passed.',
  '- `decision needed`: none. Every choice is settled by an input.',
  '- `blocked`: `blocked: <reason>`.',
  '',
].join('\n');

const GOOD = [
  '---',
  'name: example',
  '---',
  '',
  '# Example',
  '',
  '## Inputs',
  '',
  '- `pr` (optional): the PR number.',
  '',
  '## Outputs',
  '',
  '- `output` (required): path for the result.',
  '',
  'Writes its ports only on `done`, overwriting any file there, and no other file.',
  '',
  '## Results',
  '',
  'Ends with exactly one result, as the last line of its reply.',
  '',
  '- `done`: `done: <output>`.',
  '- `decision needed`: none. Every choice is settled by an input.',
  '- `blocked`: `blocked: <reason>`, including `output overwrites <input>`.',
  '',
].join('\n');

const ASKS = GOOD.replace(
  '- `pr` (optional): the PR number.',
  '- `pr` (optional): the PR number.\n- `decisions` (optional): settled answers.',
).replace(
  '- `decision needed`: none. Every choice is settled by an input.',
  [
    '- `decision needed`: the PR is ambiguous.',
    '',
    '  ```',
    '  Options: #1 | #2',
    '  Recommendation: #1 - it is the newer',
    '  decision needed: Which PR?',
    '  ```',
    '',
  ].join('\n'),
);

const rules = (text) => atomicViolations(text, { flows: ['implement-issue', 'wsjf'] }).map(({ rule }) => rule);
const withBody = (extra) => GOOD.replace('# Example\n', `# Example\n\n${extra}\n`);

describe('headless contract checker unit tests', () => {
  test('passes a valid headless skill even when boilerplate prose is reworded', () => {
    assert.deepEqual(atomicViolations(GOOD, { flows: ['implement-issue'] }), []);
    assert.deepEqual(atomicViolations(ASKS, { flows: [] }), []);
  });

  test('fails on asking the user, waiting for approval, or human gates, while allowing negations', () => {
    for (const line of [
      'Ask the user which PR to use.',
      'Then wait for approval before writing.',
      'Ask for confirmation first.',
      'There is a human gate here.',
      'Stop and ask where to write it.',
    ]) {
      assert.ok(rules(withBody(line)).includes(RULE.human), `passed: ${line}`);
    }
    assert.deepEqual(rules(withBody('It never asks the user, and it does not wait for approval.')), []);
  });

  test('fails on tracker names/operations except allowed origin=tracker and Tracker search: tokens', () => {
    for (const line of [
      'Read the issue with `issue-tracker`.',
      'Post to the tracker.',
      'Run the Move an item operation.',
      'Read the `States:` line.',
    ]) {
      assert.ok(rules(withBody(line)).includes(RULE.tracker), `passed: ${line}`);
    }
    assert.deepEqual(
      rules(withBody('`origin` is `text`, `report` or `tracker`.\n\nTracker search: <N candidates judged | not done>')),
      [],
    );
  });

  test('fails on calling a flow, slash commands, harness-only dirs, run-dir, or Warp concepts', () => {
    assert.ok(rules(withBody('Then run `implement-issue`.')).includes(RULE.flow));
    assert.ok(rules(withBody('Invoke `/wsjf` next.')).includes(RULE.slash));
    assert.deepEqual(rules(withBody('Write to `/dev/null`.')), []);
    assert.ok(rules(withBody('Read `.claude/skills/x/SKILL.md`.')).includes(RULE.harness));
    assert.ok(rules(withBody('Write into `<run-dir>/example/`.')).includes(RULE.runDir));
    assert.ok(rules(withBody('Read `factory.yaml` first.')).includes(RULE.orchestrator));
    assert.ok(rules(GOOD.replace('name: example', 'name: example\ndescription: "Run by Warp."')).includes(RULE.orchestrator));
    assert.deepEqual(rules(withBody('The factory repo holds the shared skills.')), []);
  });

  test('validates structural Inputs, Outputs, and Results sections', () => {
    assert.ok(rules(GOOD.replace('## Inputs', '## Arguments')).includes(RULE.noInputs));
    assert.ok(rules(GOOD.replace('`pr` (optional)', '`pr`')).includes(RULE.unmarkedInput));
    assert.ok(rules(GOOD.replace('## Outputs', '## Writes')).includes(RULE.noOutputs));
    assert.ok(rules(GOOD.replace('`output` (required)', '`report` (required)')).includes(RULE.noMainPort));
    assert.ok(rules(GOOD.replace('## Results', '## Exit')).includes(RULE.noResults));
    assert.ok(rules(GOOD.replace('`blocked`', 'stuck')).includes('Results does not name `blocked`'));

    const none = GOOD.replace(
      '- `output` (required): path for the result.\n\nWrites its ports only on `done`, overwriting any file there, and no other file.',
      'None: edits the PR directly.',
    );
    assert.deepEqual(rules(none), []);
  });

  test('supports inline-first skills without mandatory port-write or overwrite boilerplate', () => {
    assert.deepEqual(atomicViolations(GOOD_INLINE, { flows: ['implement-issue'] }), []);

    const optionalMentioningRequired = GOOD_INLINE.replace(
      '- `output` (optional): path to write the verdict instead of inline.',
      '- `output` (optional): path to write the verdict; not required for inline return.',
    );
    assert.deepEqual(atomicViolations(optionalMentioningRequired, { flows: ['implement-issue'] }), []);

    const inlineOnly = GOOD_INLINE.replace(
      'Returns the verdict inline by default.\n\n- `output` (optional): path to write the verdict instead of inline.',
      'Returns the verdict inline.',
    );
    assert.deepEqual(atomicViolations(inlineOnly, { flows: ['implement-issue'] }), []);
  });

  test('requires port-write and port-overwrite safety only on skills with required file/directory ports', () => {
    const missingWriteRule = GOOD.replace(
      '\nWrites its ports only on `done`, overwriting any file there, and no other file.\n',
      '\n',
    );
    assert.ok(rules(missingWriteRule).includes(RULE.portWriteRule));

    const missingOverwrite = GOOD.replace(', including `output overwrites <input>`', '');
    assert.ok(rules(missingOverwrite).includes(RULE.portOverwriteRule));
  });

  test('enforces strict last-line termination in Results', () => {
    const noLastLine = GOOD_INLINE.replace('Ends with exactly one result on the last line of its reply.\n\n', '');
    assert.ok(rules(noLastLine).includes(RULE.noLastLine));
  });

  test('enforces decision needed block order, termination, and single decisions channel', () => {
    const swapped = ASKS.replace(
      '  Options: #1 | #2\n  Recommendation: #1 - it is the newer',
      '  Recommendation: #1 - it is the newer\n  Options: #1 | #2',
    );
    assert.ok(rules(swapped).includes(RULE.blockOrder));

    const wrongEnd = ASKS.replace('decision needed: Which PR?', 'decision needed: Which PR?\n  Pick one.');
    assert.ok(rules(wrongEnd).includes(RULE.blockEnd));

    assert.ok(rules(ASKS.replace('`decisions` (optional)', '`context` (optional)')).includes(RULE.noDecisions));
    const extraAnswer = ASKS.replace('## Outputs', '- `answers` (optional): answers.\n\n## Outputs');
    assert.ok(rules(extraAnswer).includes(RULE.otherAnswerInput));
  });
});

const STANDALONE_ATOMIC = new Set(['review-change', 'verify-change', 'visual-pr', 'wsjf', 'outcome-framing']);

describe('every skill in sdlc/atomic satisfies the headless contract', () => {
  const atomicSkills = existsSync(ATOMIC_ROOT) ? discoverSkills(ATOMIC_ROOT) : [];

  test('discovers atomic skills dynamically', () => {
    assert.ok(atomicSkills.length > 0, 'no skills found under src/skills/sdlc/atomic');
  });

  for (const { name, dir } of atomicSkills) {
    test(`${name} follows the headless contract`, () => {
      const problems = skillMarkdownFiles(dir).flatMap(({ file, text }) =>
        atomicViolations(text, { isSkillMd: file === 'SKILL.md' }).map(
          ({ rule, wording }) => `${name}/${file}: ${rule}: "${wording}"`,
        ),
      );
      assert.deepEqual(problems, []);
    });

    test(`${name} obeys the disable-model-invocation policy`, () => {
      const fm = frontmatterOf(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
      const disabled = /^disable-model-invocation:\s*true\b/m.test(fm);
      if (STANDALONE_ATOMIC.has(name)) {
        assert.equal(disabled, false, `standalone skill ${name} must remain model-invoked`);
      } else {
        assert.equal(disabled, true, `helper skill ${name} must set disable-model-invocation: true`);
      }
    });
  }
});
