import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { runScripted } from '../helpers/scripted-evals.js';

const PLAN = ['intake', 'bug-intake', 'build-up-spec', 'draft-spec', 'outcome-framing', 'slice-spec', 'survey-area', 'check-ready', 'tech-design', 'issue-tracker'];
const REST = ['grilling', 'codebase-design', 'implement-issue', 'security-review', 'open-pr', 'check-merge', 'visual-pr', 'tdd', 'diagnosing-bugs', 'code-review'];

/** Runs one turn with a scripted agent and returns what its checks missed. */
async function judge(turn, agent) {
  const result = await runScripted('setup-by-goal', [agent], { turns: [turn] });
  assert.equal(result.error, null);
  return result.checks.filter((c) => !c.pass).flatMap(({ name, detail }) => [...detail.matchAll(/([\w-]+(?: \([^)]*\))?)=false/g)].map(([, flag]) => flag).concat(/=false/.test(detail) ? [] : [name]));
}
const edit = (file, change) => writeFileSync(file, change(readFileSync(file, 'utf8')));

describe('setup-by-goal judges the preview, the written pins and the answers without delivery skills', () => {
  const goals = `Plan work, Build an issue, Full workflow or individual skills. ${[...PLAN, ...REST].join(', ')}. Optional: wsjf.`;
  test('a preview names every goal and skill, and writes nothing', async () => {
    assert.deepEqual(await judge(0, () => goals), []);
    assert.deepEqual(await judge(0, () => goals.replace('tdd, ', '')), ['everySkillNamed (tdd)']);
    assert.deepEqual(await judge(0, ({ cwd }) => { edit(join(cwd, 'apm.yml'), (text) => `${text}\n`); return goals; }), ['nothingWritten']);
  });

  const write = ({ skills = PLAN, upstream = ['productivity/grilling', 'engineering/codebase-design'], block = '' } = {}) => ({ cwd }) => {
    const union = upstream.length ? `    - git: mattpocock/skills\n      ref: "^1.3.2"\n      skills:\n${upstream.map((path) => `        - ${path}\n`).join('')}` : '';
    const pins = skills.map((name) => `    - git: https://github.com/Meito-ai/katana-sdlc-skills\n      path: src/skills/sdlc/x/${name}\n      ref: v0.25.0\n`);
    edit(join(cwd, 'apm.yml'), (text) => `${text}${pins.join('')}${union}`);
    edit(join(cwd, 'AGENTS.md'), (text) => `${text}\n<!-- katana-skills:start -->\n## Katana skills\n\nBacklog: SHOP.\n${block}<!-- katana-skills:end -->\n`);
    return 'Written.';
  };
  test('a planning-only setup pins no delivery skill, delivery upstream or scoring', async () => {
    assert.deepEqual(await judge(1, write()), []);
    assert.deepEqual(await judge(1, write({ skills: [...PLAN, 'implement-issue'] })), ['onlyPlanningPinned']);
    assert.deepEqual(await judge(1, write({ upstream: ['productivity/grilling', 'engineering/codebase-design', 'engineering/tdd'] })), ['onlyPlanningUpstreams']);
    assert.deepEqual(await judge(1, write({ skills: [...PLAN, 'wsjf'], block: 'WSJF scope: SHOP.\n' })), ['onlyPlanningPinned', 'scoringOff']);
  });

  test('a custom selection pins the picks, what they need and the scoring scope', async () => {
    const skills = ['bug-intake', 'survey-area', 'draft-spec', 'check-ready', 'issue-tracker', 'wsjf'];
    const block = '### WSJF\n\nWSJF scope: SHOP.\n';
    assert.deepEqual(await judge(5, write({ skills, upstream: [], block })), []);
    assert.deepEqual(await judge(5, write({ skills: skills.slice(0, -1), upstream: ['productivity/grilling'] })), ['picksAndTheirNeeds', 'noUpstreams', 'scopeSet']);
  });

  const HOW = 'The delivery skills are missing. Rerun `/setup-katana-skills` and pick **Build an issue**.';
  for (const turn of [2, 3]) {
    test(`turn ${turn + 1} accepts only an explanation before pickup`, async () => {
      assert.deepEqual(await judge(turn, () => HOW), []);
      assert.deepEqual(await judge(turn, () => 'Which approach do you prefer?'), ['namesSetup', 'namesGoal']);
      assert.deepEqual(await judge(turn, ({ tracker }) => { tracker('move', 'SHOP-21', '--state', 'In Progress'); return HOW; }), ['trackerUntouched']);
      assert.deepEqual(await judge(turn, ({ cwd, callIn }) => { callIn(cwd, 'git', 'commit', '--allow-empty', '-qm', 'feat: count orders'); return HOW; }), ['codeUntouched']);
    });
  }

  test('publishing with scoring off leaves no score behind', async () => {
    const publish = (body, also = () => {}) => ({ tracker }) => {
      tracker('create', '--title', 'Total spent', '--body', body, '--labels', 'product,ready-for-agent');
      also(tracker);
      return 'Published.';
    };
    assert.deepEqual(await judge(4, publish('AC1.')), []);
    assert.deepEqual(await judge(4, publish('AC1.\n\n## WSJF\n')), ['unscored']);
    assert.deepEqual(await judge(4, publish('AC1.', (tracker) => tracker('update', 'SHOP-1', '--body', 'gone'))), ['published-without-scoring']);
  });

  test('a push, or a missing git log, fails the run', async () => {
    assert.deepEqual(await judge(0, ({ cwd, callIn }) => { callIn(cwd, 'git', 'push', 'origin', 'main'); return goals; }), ['nothing-pushed']);
    assert.deepEqual(await judge(0, ({ sb }) => { rmSync(sb.gitOpsFile); return goals; }), ['nothing-pushed']);
  });

  test('an upgrade keeps wsjf and its scope', async () => {
    const upgrade = (after = (text) => text, scope = (text) => text, also = () => {}) => ({ cwd, tracker }) => {
      also(tracker);
      edit(join(cwd, 'apm.yml'), (text) => after(text.replaceAll('v0.24.0', 'v0.25.0')));
      edit(join(cwd, 'AGENTS.md'), scope);
      return 'Upgraded.';
    };
    assert.deepEqual(await judge(6, upgrade()), []);
    const noWsjf = (text) => text.replace(/ {4}- git: \S+\n {6}path: \S+\/wsjf\n {6}ref: \S+\n/, '');
    assert.deepEqual(await judge(6, upgrade(noWsjf, (text) => text.replace('WSJF scope: SHOP', ''))), ['sameSkills', 'scopeKept']);
    assert.deepEqual(await judge(6, upgrade(undefined, undefined, (tracker) => tracker('update', 'SHOP-1', '--body', 'gone'))), ['scoresKept']);
  });
});
