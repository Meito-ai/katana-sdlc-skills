import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// What a flow may do itself (MEI-226, R3 and R4). Each numbered step of the four flows that were split
// into atomic skills either calls an atomic skill, or does only what a flow owns: tracker reads and
// writes, the branch or worktree, the repo facts, gates, loops and round limits, the run folder and its
// decisions file, and routing on a result. Anything else is work an orchestrator could not run alone.

const SKILLS = new URL('../../src/skills/sdlc/', import.meta.url);
const ATOMIC = readdirSync(new URL('atomic/', SKILLS));
const FLOWS = ['implement-issue', 'build-up-spec', 'bug-intake', 'slice-spec', 'intake'];

/** A step's title says which part of a flow's own job it is. */
const OWNED = [
  { kind: 'tracker reads and writes', title: /\b(read the input|gather the epic|preview and publish|hand off)\b/i },
  { kind: 'the branch or worktree', title: /\b(branch|worktree)\b/i },
  { kind: 'the repo facts', title: /\brepo facts\b/i },
  { kind: 'a gate', title: /\b(grill|quiz|gate)\b/i },
  { kind: 'a loop', title: /\b(rounds?|loop)\b/i },
];

/** Wording that does a step's work inline: what an atomic skill does instead. */
const WORK = [
  /\bexplore (?:the|its)\b/i,
  /\bread the code\b/i,
  /\breproduce (?:it|the)\b/i,
  /\brestate (?:it|the)\b/i,
  /\bdraft (?:the|each|an?|its) (?:issue|ticket|card|PRD|design|slice|requirement)/i,
  /\bfill in the (?:issue )?template\b/i,
  /\binvoke `(?:tdd|diagnosing-bugs|codebase-design)`/i,
  /`gh pr create`|`glab mr create/,
  /\bvertical slices?\b/i,
  /\bin EARS\b/,
];

/** A step calls an atomic skill when it runs one by name. */
const callsAtomic = (body) =>
  ATOMIC.some((name) => new RegExp(`\\b(?:run|runs|call|calls|invoke|invokes|with|from)\\s+\`${name}\``, 'i').test(body));

/** The `## <n>. <title>` steps of a SKILL.md, each with its body. */
export function numberedSteps(markdown) {
  const headings = [...markdown.matchAll(/^## (\d+)\. (.+)$/gm)];
  return headings.map((heading, index) => {
    const next = headings[index + 1]?.index ?? markdown.indexOf('\n## ', heading.index + 1);
    const body = markdown.slice(heading.index + heading[0].length, next === -1 ? undefined : next);
    return { number: Number(heading[1]), title: heading[2], body };
  });
}

/** The steps of one flow that do work of their own, each `<flow> step <n> (<title>): <why>`. */
export function stepsDoingWork(flow, markdown) {
  return numberedSteps(markdown).flatMap(({ number, title, body }) => {
    const where = `${flow} step ${number} (${title})`;
    const owned = OWNED.find(({ title: pattern }) => pattern.test(title));
    const problems = [];
    if (!callsAtomic(body) && !owned) problems.push(`${where}: calls no atomic skill, and its title names nothing a flow owns`);
    // A step that calls an atomic skill still does no work of its own beside the call.
    for (const wording of WORK.map((pattern) => body.match(pattern)?.[0]).filter(Boolean)) {
      problems.push(`${where}: does work inline: "${wording}"`);
    }
    return problems;
  });
}

describe('the flow-steps spec', () => {
  test('passes a step that calls an atomic skill', () => {
    assert.deepEqual(stepsDoingWork('f', '## 1. Draft\n\nRun `draft-issue` with the decisions.\n'), []);
  });

  test('passes a step that only fetches from the tracker', () => {
    assert.deepEqual(stepsDoingWork('f', '## 1. Read the input\n\nFetch the item (**Fetch an item**).\n'), []);
  });

  test('fails a step that names nothing a flow owns, naming the flow and the step', () => {
    assert.deepEqual(stepsDoingWork('f', '## 3. Specify the fix\n\nWrite the title.\n'), [
      'f step 3 (Specify the fix): calls no atomic skill, and its title names nothing a flow owns',
    ]);
  });

  test('fails an owned step that does work inline', () => {
    const [problem] = stepsDoingWork('f', '## 4. Quiz the user\n\nFirst draft the issue from the template.\n');
    assert.equal(problem, 'f step 4 (Quiz the user): does work inline: "draft the issue"');
  });

  test('fails a step that calls an atomic skill and also does work inline', () => {
    const [problem] = stepsDoingWork('f', '## 5. Score\n\nDraft the issue from the template, then run `wsjf`.\n');
    assert.equal(problem, 'f step 5 (Score): does work inline: "Draft the issue"');
  });

  test('a mention of an atomic skill is not a call', () => {
    assert.equal(stepsDoingWork('f', '## 2. Explore\n\nRead the ledger `review-change` wrote.\n').length, 1);
  });
});

describe('every numbered step of a split flow', () => {
  for (const flow of FLOWS) {
    test(`${flow} calls an atomic skill or does only what a flow owns`, () => {
      const markdown = readFileSync(new URL(`flows/${flow}/SKILL.md`, SKILLS), 'utf8');
      assert.ok(numberedSteps(markdown).length > 0, `${flow} has no numbered steps`);
      assert.deepEqual(stepsDoingWork(flow, markdown), []);
    });
  }
});
