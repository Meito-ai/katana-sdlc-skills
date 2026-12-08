import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The atomic contract (AGENTS.md, "Atomic skills"): a skill in sdlc/atomic does one step, never
// involves a human, never touches the tracker, never calls a flow, and takes its inputs and returns
// its results in a fixed shape. This spec reads the skill text and fails when the text breaks it.

const SKILLS = new URL('../../src/skills/', import.meta.url);
const ATOMIC = new URL('sdlc/atomic/', SKILLS);
const FLOWS = new URL('sdlc/flows/', SKILLS);

const flowNames = existsSync(FLOWS) ? readdirSync(FLOWS) : [];

/** Wording that asks the user, waits for approval or asks for confirmation (AC1). */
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

/** The tracker, by name and by the operations `issue-tracker` defines (AC2). */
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

/** Skills read from one harness's own directory (AC3). */
const HARNESS_DIRECTORIES = /(?:^|[^\w])\.(?:claude|codex|cursor|gemini|windsurf|opencode)\/(?:skills|commands|agents)?/i;

/** A slash command such as `/wsjf` or `/code-review` (AC3). Paths hold a second slash and pass. */
const SLASH_COMMAND = /(?:^|[\s(`])\/[a-z][a-z0-9-]*(?=[\s`).,;:!?]|$)/m;

/**
 * The two tokens an atomic skill may use though they hold the word: `tracker` as a value of an `origin`
 * input (it says where a request came from, and reaches no tracker), and the `Tracker search:` line of an
 * output that reports whether a search happened. Every other use of the word still fails (AC2).
 * `tracker` passes only in a list item or paragraph that names `origin`.
 */
function withoutAllowedTrackerTokens(prose) {
  return prose
    .split(/(\n\s*\n|\n(?=[-*] ))/)
    .map((chunk) => (chunk.includes('`origin`') ? chunk.replaceAll('`tracker`', '') : chunk).replaceAll('Tracker search:', ''))
    .join('');
}

const NEGATION = /\b(?:never|not|no|without|nor|neither|cannot|can't|won't|doesn't|don't)\b/i;

/** The sentence of `text` holding index `at`. */
function sentenceAround(text, at) {
  const start = Math.max(text.lastIndexOf('. ', at), text.lastIndexOf('\n', at)) + 1;
  const dot = text.indexOf('. ', at);
  const newline = text.indexOf('\n', at);
  const end = [dot, newline].filter((i) => i !== -1).sort((a, b) => a - b)[0] ?? text.length;
  return { before: text.slice(start, at), sentence: text.slice(start, end) };
}

/** Every match of `patterns` in `text` whose sentence does not negate it. */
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

/** A run directory, by its input name or in words (AC5). A port replaces it, so no skill mentions one. */
const RUN_DIRECTORY = /\brun-dir\b|\brun director(?:y|ies)\b/i;

/** The first line of an input or a port says whether the caller must pass it (AC4). */
const MARKED = /\*\*(?:required|optional)\*\*|\((?:required|optional)\)|\b(?:required|optional)\b/i;

/** Warp, and the concepts only Warp has (rule AC6). katana's own term "factory repo" is none of them. */
const WARP_WORDING = [/\bwarp\b/i, /\bfactory\.yaml\b/i, /\bforeman\b/i, /\bblueprints?\b/i];

/** An input that carries an answer to a `decision needed`, by name or by what its line says (`decisions` replaces it). */
const ANSWER_INPUT_NAME = /answer|choice|verdict|pick|formal-model/i;
const ANSWER_INPUT_WORDING = /\banswers?\b/i;

/** What a `decisions` input says about a question with several lines (rule v2 AC3). */
const LAST_LINE_HOLDS = /\blast (?:line|one)\b[^.;]*\bholds?\b/i;

/** The MEI-247 rules, each named once: the check, its failure and its tests all use these strings. */
const RULE = {
  blockOrder: 'v2 AC1 a decision needed block lacks Options:, Recommendation: and decision needed: in that order',
  noBlock: 'v2 AC1 can end decision needed but shows no Options:, Recommendation:, decision needed: block',
  blockEnd: 'v2 AC2 a decision needed block does not end with its decision needed: line',
  lastLineHolds: 'v2 AC3 can end decision needed but its decisions input does not say the last line for a question holds',
  noDecisions: 'v2 AC4 can end decision needed but lacks a decisions input',
  otherAnswerInput: 'v2 AC4 takes an answer through an input other than decisions',
  warp: 'v2 AC5 names Warp or a Warp-only concept',
};

/** An Outputs section with no list item says the skill has no port (AC4). */
const NO_PORTS = /\b(?:none|no (?:port|output)s?)\b/i;

/** The port rule every atomic skill with a port states, word for word, in its Outputs. */
export const PORTS_SENTENCE = 'Writes its ports only on `done`, overwriting any file there, and no other file.';

/** The result rule every atomic skill states, word for word, in its Results. */
export const RESULT_SENTENCE = 'Ends with exactly one result, as the last line of its reply.';

/** A restatement of either rule in a skill's own words: what the shared sentences replace. */
const RESTATED_PORTS = /\bwrites? its ports? only\b|\bonly when it ends `done`/i;
const RESTATED_RESULT = /\bexactly one result\b/i;

/** Whether `body`, whitespace collapsed, holds `sentence` once and no other wording of the same rule. */
function statesOnly(body, sentence, restated) {
  const flat = body.replace(/\s+/g, ' ');
  const parts = flat.split(sentence);
  return parts.length === 2 && !parts.some((part) => restated.test(part));
}

/** The list items of a section body, each with its continuation lines. */
function listItems(body) {
  return body.split(/\n(?=[-*] )/).filter((item) => /^[-*] /.test(item));
}

/** The name an input or a port is listed under, from the first backticked word of its list item. */
function itemName(item) {
  return /^[-*]\s*(?:\*\*)?`([^`]+)`/.exec(item)?.[1];
}

/** Whether a Results section lists a `decision needed` the skill can actually end with. */
function canAsk(results) {
  const item = listItems(results).find((entry) => /^[-*] `decision needed`/.test(entry));
  return item !== undefined && !/^[-*] `decision needed`:\s*none\b/i.test(item);
}

/**
 * The lines of every `decision needed` block in `text`, trimmed, without a blockquote marker and non-empty:
 * a fenced block, or a paragraph outside a fence, that holds a `decision needed:` line.
 */
function decisionBlocks(text) {
  const fenced = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(([, body]) => body);
  const paragraphs = text.replace(/```[^\n]*\n[\s\S]*?```/g, '\n\n').split(/\n\s*\n/);
  return [...fenced, ...paragraphs]
    .map((body) => body.split('\n').map((line) => line.trim().replace(/^>\s*/, '')).filter(Boolean))
    .filter((lines) => lines.some((line) => line.startsWith('decision needed:')));
}

/** The body of the `## <title>` section, or undefined. */
function section(text, title) {
  const heading = new RegExp(`^## ${title}[ \\t]*$`, 'm').exec(text);
  if (!heading) return undefined;
  const rest = text.slice(heading.index + heading[0].length);
  const next = /^## /m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/** The problems with one skill's text, each `{ rule, wording }`. */
export function atomicViolations(text, { flows = flowNames } = {}) {
  const prose = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const problems = [];
  const add = (rule, found) => found.forEach((wording) => problems.push({ rule, wording }));

  add('AC1 asks the user, waits for approval or asks for confirmation', wordingIn(prose, HUMAN_WORDING, { allowNegation: true }));
  add('AC2 names the tracker', wordingIn(withoutAllowedTrackerTokens(prose), TRACKER_WORDING));
  add('AC3 reads one harness directory only', wordingIn(prose, [HARNESS_DIRECTORIES]));
  add('AC3 calls a skill by slash command', wordingIn(prose, [SLASH_COMMAND]));
  add('AC5 names a run directory', wordingIn(prose, [RUN_DIRECTORY]));
  add(
    'AC3 calls a flow',
    flows.flatMap((flow) => wordingIn(prose, [new RegExp(`(?<![\\w-])${flow}(?![\\w-])`, 'i')])),
  );

  add(RULE.warp, wordingIn(text, WARP_WORDING));

  for (const lines of decisionBlocks(prose)) {
    const at = (prefix) => lines.findIndex((line) => line.startsWith(prefix));
    const [options, recommendation, question] = [at('Options:'), at('Recommendation:'), at('decision needed:')];
    if (question !== lines.length - 1) {
      problems.push({ rule: RULE.blockEnd, wording: lines[lines.length - 1] });
    } else if (options === -1 || recommendation === -1 || !(options < recommendation && recommendation < question)) {
      problems.push({ rule: RULE.blockOrder, wording: lines.join(' / ') });
    }
  }

  const inputs = section(prose, 'Inputs');
  if (inputs === undefined) {
    problems.push({ rule: 'AC4 lacks an Inputs section', wording: '## Inputs' });
  } else {
    const items = listItems(inputs);
    if (items.length === 0) problems.push({ rule: 'AC4 Inputs lists no input', wording: '## Inputs' });
    for (const item of items) {
      if (!MARKED.test(item.split('\n')[0])) {
        problems.push({ rule: 'AC4 an input is not marked required or optional', wording: item.split('\n')[0] });
      }
    }
  }

  const outputs = section(prose, 'Outputs');
  if (outputs === undefined) {
    problems.push({ rule: 'AC4 lacks an Outputs section', wording: '## Outputs' });
  } else {
    const ports = listItems(outputs);
    if (ports.length === 0 && !NO_PORTS.test(outputs)) {
      problems.push({ rule: 'AC4 Outputs lists no port and does not say there is none', wording: '## Outputs' });
    }
    if (ports.length > 0 && !ports.some((port) => /^[-*] (?:\*\*)?`output`/.test(port))) {
      problems.push({ rule: 'AC4 no port is named `output`', wording: '## Outputs' });
    }
    for (const port of ports) {
      if (!MARKED.test(port.split('\n')[0])) {
        problems.push({ rule: 'AC4 a port is not marked required or optional', wording: port.split('\n')[0] });
      }
    }
    if (ports.length > 0 && !statesOnly(outputs, PORTS_SENTENCE, RESTATED_PORTS)) {
      problems.push({ rule: 'AC4 Outputs does not state the shared port sentence as it is', wording: PORTS_SENTENCE });
    }
  }

  const results = section(prose, 'Results');
  if (results === undefined) {
    problems.push({ rule: 'AC4 lacks a Results section', wording: '## Results' });
  } else {
    if (canAsk(results)) {
      if (decisionBlocks(results).length === 0) {
        problems.push({ rule: RULE.noBlock, wording: '## Results' });
      }
      const items = inputs === undefined ? [] : listItems(inputs);
      const decisions = items.find((item) => itemName(item) === 'decisions');
      if (decisions === undefined) {
        problems.push({ rule: RULE.noDecisions, wording: '## Inputs' });
      } else if (!LAST_LINE_HOLDS.test(decisions.replace(/\s+/g, ' '))) {
        problems.push({ rule: RULE.lastLineHolds, wording: decisions.split('\n')[0] });
      }
      for (const item of items.filter((entry) => entry !== decisions)) {
        if (ANSWER_INPUT_NAME.test(itemName(item)) || ANSWER_INPUT_WORDING.test(item)) {
          problems.push({ rule: RULE.otherAnswerInput, wording: item.split('\n')[0] });
        }
      }
    }
    for (const result of ['done', 'decision needed', 'blocked']) {
      if (!results.includes(`\`${result}\``)) {
        problems.push({ rule: `AC4 Results does not name \`${result}\``, wording: '## Results' });
      }
    }
    if (!statesOnly(results, RESULT_SENTENCE, RESTATED_RESULT)) {
      problems.push({ rule: 'AC4 Results does not state the shared result sentence as it is', wording: RESULT_SENTENCE });
    }
  }

  return problems;
}

/** The markdown files a skill ships: its text, whatever else an agent reads. */
function skillTexts(name) {
  const directory = new URL(`${name}/`, ATOMIC);
  return readdirSync(directory, { recursive: true })
    .filter((file) => file.endsWith('.md') && !file.startsWith('LICENSE'))
    .map((file) => ({ file: `${name}/${file}`, text: readFileSync(new URL(file, directory), 'utf8') }));
}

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
  '- `output` (required): the path the result goes to.',
  '',
  PORTS_SENTENCE,
  '',
  '## Results',
  '',
  RESULT_SENTENCE,
  '',
  '- `done`: with output paths.',
  '- `decision needed`: none. Every choice is settled by an input.',
  '- `blocked`: a reason.',
  '',
].join('\n');

/** A skill that can end `decision needed`: it reads `decisions` and shows its block, result line last. */
const ASKS = GOOD.replace(
  '- `pr` (optional): the PR number.',
  '- `pr` (optional): the PR number.\n- `decisions` (optional): the path of a file of `<question> -> <answer> (<who answered>)` lines; the last line for a question holds.',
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

describe('the atomic contract spec', () => {
  test('passes a skill that follows the contract', () => {
    assert.deepEqual(atomicViolations(GOOD, { flows: ['implement-issue'] }), []);
  });

  test('AC1: fails on asking the user, waiting for approval or asking for confirmation', () => {
    for (const line of [
      'Ask the user which PR to use.',
      'Then wait for approval before writing.',
      'Waits for the user to answer.',
      'Ask for confirmation first.',
      'Confirm with the user.',
      'There is a human gate here.',
      'Stop and ask where to write it.',
    ]) {
      assert.ok(rules(withBody(line)).some((rule) => rule.startsWith('AC1')), `passed: ${line}`);
    }
  });

  test('AC1: names the wording that broke the rule', () => {
    const [problem] = atomicViolations(withBody('Ask the user which PR to use.'));
    assert.match(problem.wording, /Ask the user/);
  });

  test('AC1: lets a skill say that it never asks', () => {
    assert.deepEqual(rules(withBody('It never asks the user, and it does not wait for approval.')), []);
  });

  test('AC2: fails on issue-tracker or a tracker operation', () => {
    for (const line of ['Read the issue with `issue-tracker`.', 'Post to the tracker.', 'Run the epic PRD operation.']) {
      assert.ok(rules(withBody(line)).some((rule) => rule.startsWith('AC2')), `passed: ${line}`);
    }
  });

  test('AC2: allows the `tracker` value of an origin input and the Tracker search line, and nothing else', () => {
    assert.deepEqual(rules(withBody('`origin` is `text`, `report` or `tracker`.\n\nTracker search: <N candidates judged | not done>')), []);
    for (const line of ['Search the tracker for matches.', 'Read the `tracker` for matches.', 'Read the `tracker`.\n\n`origin` is `tracker`.', 'The trackers differ.']) {
      assert.ok(rules(withBody(line)).some((rule) => rule.startsWith('AC2')), `passed: ${line}`);
    }
  });

  test('MEI-261 AC8: fails on a tracker state move, naming the wording', () => {
    for (const [line, wording] of [['Then run the Move an item operation.', /move an item/i], ['Read the `States:` line.', /States:/]]) {
      const problem = atomicViolations(withBody(line)).find(({ rule }) => rule.startsWith('AC2'));
      assert.ok(problem, `passed: ${line}`);
      assert.match(problem.wording, wording);
    }
  });

  test('AC3: fails on calling a flow', () => {
    assert.ok(rules(withBody('Then run `implement-issue`.')).some((rule) => rule === 'AC3 calls a flow'));
  });

  test('AC3: fails on a slash command', () => {
    assert.ok(rules(withBody('Invoke `/wsjf` next.')).includes('AC3 calls a skill by slash command'));
    assert.deepEqual(rules(withBody('Write to `/dev/null`.')), []);
  });

  test('AC3: fails on a harness-only skills directory', () => {
    assert.ok(rules(withBody('Read `.claude/skills/x/SKILL.md`.')).includes('AC3 reads one harness directory only'));
  });

  test('AC4: fails without an Inputs section, or with an input not marked required or optional', () => {
    assert.ok(rules(GOOD.replace('## Inputs', '## Arguments')).includes('AC4 lacks an Inputs section'));
    assert.ok(rules(GOOD.replace('`pr` (optional)', '`pr`')).includes('AC4 an input is not marked required or optional'));
  });

  test('AC4: fails without an Outputs section, or with a port not marked required or optional', () => {
    assert.ok(rules(GOOD.replace('## Outputs', '## Writes')).includes('AC4 lacks an Outputs section'));
    assert.ok(rules(GOOD.replace('`output` (required)', '`output`')).includes('AC4 a port is not marked required or optional'));
  });

  test('AC4: fails when no port is the main one, named output', () => {
    assert.ok(rules(GOOD.replace('`output` (required)', '`report` (required)')).includes('AC4 no port is named `output`'));
  });

  test('AC4: passes an Outputs section that says the skill has none, and fails an empty one', () => {
    const none = GOOD.replace('- `output` (required): the path the result goes to.', 'None: the job is the PR description.').replace(PORTS_SENTENCE, '');
    assert.deepEqual(rules(none), []);
    const empty = GOOD.replace('- `output` (required): the path the result goes to.', 'Ports go here.').replace(PORTS_SENTENCE, '');
    assert.ok(rules(empty).includes('AC4 Outputs lists no port and does not say there is none'));
  });

  test('AC5: fails on a run directory, negated or not', () => {
    for (const line of [
      'Write into `<run-dir>/example/`.',
      'It takes no `run-dir`.',
      'It never writes outside the run directory.',
    ]) {
      assert.ok(rules(withBody(line)).includes('AC5 names a run directory'), `passed: ${line}`);
    }
  });

  test('AC4: fails without a Results section naming every result', () => {
    assert.ok(rules(GOOD.replace('## Results', '## Output')).includes('AC4 lacks a Results section'));
    assert.ok(rules(GOOD.replace('`blocked`', 'stuck')).includes('AC4 Results does not name `blocked`'));
    assert.ok(rules(GOOD.replace('`decision needed`', 'unsure')).includes('AC4 Results does not name `decision needed`'));
  });

  test('AC4: fails, naming the rule, when a skill with a port lacks or alters the shared port sentence', () => {
    const rule = 'AC4 Outputs does not state the shared port sentence as it is';
    assert.ok(rules(GOOD.replace(PORTS_SENTENCE, '')).includes(rule));
    assert.ok(rules(GOOD.replace(PORTS_SENTENCE, PORTS_SENTENCE.replace('any file', 'a file'))).includes(rule));
    assert.ok(rules(GOOD.replace(PORTS_SENTENCE, PORTS_SENTENCE.replace(' `done`', '\n`done`'))).every((r) => r !== rule));
    const restated = GOOD.replace(PORTS_SENTENCE, `${PORTS_SENTENCE} The skill writes its port only when it ends \`done\`.`);
    assert.ok(rules(restated).includes(rule));
  });

  test('AC4: lets a skill add its own exception after the shared port sentence', () => {
    const exception = GOOD.replace(PORTS_SENTENCE, `${PORTS_SENTENCE} It also writes \`output\` when it ends \`blocked\` for want of a PR.`);
    assert.deepEqual(rules(exception), []);
  });

  test('AC4: fails, naming the rule, when Results lacks or alters the shared result sentence', () => {
    const rule = 'AC4 Results does not state the shared result sentence as it is';
    assert.ok(rules(GOOD.replace(RESULT_SENTENCE, '')).includes(rule));
    assert.ok(rules(GOOD.replace(RESULT_SENTENCE, RESULT_SENTENCE.replace('last line', 'last lines'))).includes(rule));
    assert.ok(rules(GOOD.replace(RESULT_SENTENCE, 'The skill ends with exactly one result, as the last line of its reply.')).includes(rule));
  });

  test('AC1: passes a skill whose decision needed block is Options, Recommendation, then the result line', () => {
    assert.deepEqual(atomicViolations(ASKS, { flows: [] }), []);
  });

  test('AC1: fails when a block lacks Options or Recommendation or has them out of order', () => {
    const rule = RULE.blockOrder;
    assert.ok(rules(ASKS.replace('  Options: #1 | #2\n', '')).includes(rule));
    assert.ok(rules(ASKS.replace('  Recommendation: #1 - it is the newer\n', '')).includes(rule));
    const swapped = ASKS.replace('  Options: #1 | #2\n  Recommendation: #1 - it is the newer', '  Recommendation: #1 - it is the newer\n  Options: #1 | #2');
    assert.ok(rules(swapped).includes(rule));
  });

  test('AC1: fails a skill that can end decision needed and shows no block', () => {
    const noBlock = ASKS.replace(/\n {2}```[\s\S]*?```\n/, '\n');
    assert.ok(rules(noBlock).includes(RULE.noBlock));
  });

  test('AC2: fails, naming the rule, when the block does not end with its decision needed: line', () => {
    const rule = RULE.blockEnd;
    const opening = ASKS.replace('  Options: #1 | #2\n  Recommendation: #1 - it is the newer\n  decision needed: Which PR?', '  decision needed: Which PR?\n  Options: #1 | #2\n  Recommendation: #1 - it is the newer');
    assert.ok(rules(opening).includes(rule));
    assert.ok(rules(ASKS.replace('decision needed: Which PR?', 'decision needed: Which PR?\n  Pick one.')).includes(rule));
    assert.ok(!rules(ASKS).includes(rule));
  });

  test('AC4: fails, naming the rule, when a skill that can end decision needed lacks a decisions input', () => {
    const rule = RULE.noDecisions;
    assert.ok(rules(ASKS.replace('`decisions` (optional)', '`context` (optional)')).includes(rule));
    assert.ok(rules(ASKS.replace('## Inputs', '## Arguments')).includes(rule));
    assert.ok(!rules(GOOD).includes(rule));
  });

  test('AC4: fails, naming the rule, when a skill takes an answer through answers or formal-model', () => {
    const rule = RULE.otherAnswerInput;
    for (const name of ['answers', 'formal-model', 'answer', 'model-answer', 'severity-pick']) {
      const extra = ASKS.replace('## Outputs', `- \`${name}\` (optional): a value.\n\n## Outputs`);
      assert.ok(rules(extra).includes(rule), `passed: ${name}`);
    }
    const byWording = ASKS.replace('## Outputs', '- `severity` (optional): the answer to the question this skill returned.\n\n## Outputs');
    assert.ok(rules(byWording).includes(rule), 'passed an answer-carrying input of another name');
    assert.ok(!rules(ASKS).includes(rule));
  });

  test('AC3: fails, naming the rule, when the decisions input does not say the last line for a question holds', () => {
    const rule = RULE.lastLineHolds;
    assert.ok(rules(ASKS.replace('; the last line for a question holds', '')).includes(rule));
    assert.ok(rules(ASKS.replace('the last line for a question holds', 'the last line for a question\nholds')).every((r) => r !== rule));
    assert.ok(!rules(ASKS).includes(rule));
    assert.ok(!rules(GOOD).includes(rule));
  });

  test('AC1/AC2: checks a decision needed block a skill writes without a fence, in any of its files', () => {
    const unfenced = (lines) => withBody(lines.join('\n'));
    assert.deepEqual(rules(unfenced(['Options: a | b', 'Recommendation: a - why', 'decision needed: Which?'])), []);
    assert.ok(rules(unfenced(['decision needed: Which?', 'Options: a | b', 'Recommendation: a - why'])).includes(RULE.blockEnd));
    assert.ok(rules(unfenced(['Recommendation: a - why', 'decision needed: Which?'])).includes(RULE.blockOrder));
    assert.ok(rules(unfenced(['> Options: a | b', '> Recommendation: a - why', '> decision needed: Which?'])).every((r) => r !== RULE.blockOrder));
  });

  test('AC4: a skill whose decision needed is none needs no decisions input', () => {
    assert.deepEqual(rules(GOOD), []);
  });

  test('AC6: fails on Warp, factory.yaml, foreman or blueprint, and passes katana\'s "factory repo"', () => {
    for (const line of ['Warp runs the stage.', 'Read `factory.yaml` first.', 'The foreman calls it.', 'Follow the blueprint.', 'It never names a Warp stage.']) {
      assert.ok(rules(withBody(line)).includes(RULE.warp), `passed: ${line}`);
    }
    assert.deepEqual(rules(withBody('The factory repo holds the shared skills.')), []);
  });

  test('AC5: fails on Warp named in the frontmatter, where only the description and metadata live', () => {
    assert.ok(rules(GOOD.replace('name: example', 'name: example\ndescription: "Run by Warp."')).includes(RULE.warp));
    assert.ok(rules(GOOD.replace('name: example', 'name: example\nmetadata:\n  adapted-from: factory.yaml')).includes(RULE.warp));
    assert.deepEqual(rules(GOOD.replace('name: example', 'name: example\ndescription: "A factory repo step."')), []);
  });
});

describe('every skill in the atomic folder', () => {
  const names = existsSync(ATOMIC) ? readdirSync(ATOMIC) : [];

  test('exists', () => {
    assert.ok(names.includes('visual-pr'), 'visual-pr is not in sdlc/atomic');
  });

  for (const name of names) {
    test(`${name} follows the atomic contract`, () => {
      const problems = skillTexts(name).flatMap(({ file, text }) =>
        atomicViolations(text)
          // Only SKILL.md is a skill; its siblings are reference text and carry no Inputs or Results.
          .filter(({ rule }) => file === `${name}/SKILL.md` || !rule.startsWith('AC4'))
          .map(({ rule, wording }) => `${file}: ${rule}: "${wording}"`),
      );
      assert.deepEqual(problems, []);
    });
  }
});
