import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-305: rerunning setup reconfigures the tracker, its filing target, board and state mappings.
// The skills are prose, so each criterion is pinned at the text that carries it.

const SETUP = join(SKILLS_ROOT, 'setup-katana-skills');
const TRACKER = join(SKILLS_ROOT, 'sdlc/adapters/issue-tracker');
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const setupSkill = read(SETUP, 'SKILL.md');
const trackerMd = read(SETUP, 'tracker.md');
const reconfigure = read(SETUP, 'reconfigure.md');
const agentsBlock = read(SETUP, 'agents-block.md');
const contract = read(TRACKER, 'SKILL.md');
const adapters = readdirSync(join(TRACKER, 'trackers'))
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({ name: file.replace(/\.md$/, ''), text: read(TRACKER, 'trackers', file) }));

/** The body of `## <n>. Move an item` (adapter) or `### 12. Move an item` (contract). */
const moveSection = (markdown) => /^#{2,3} 12\. Move an item\n([\s\S]*?)(?=^#{1,3} |(?![\s\S]))/m.exec(markdown)?.[1] ?? '';

/** The `States` question of tracker.md's step 2. */
const statesQuestion = flat(/^- \*\*States\*\*[\s\S]*?(?=^- \*\*)/m.exec(trackerMd)?.[0] ?? '');

const KATANA_STATES = ['needs-info', 'needs-spec', 'needs-tech-design', 'needs-ui-design', 'ready', 'wontfix'];
const TRACKER_LINES = ['Tracker:', 'Backlog:', 'Board:', 'States:', 'WSJF scope:'];

describe('MEI-305 entry points and scope', () => {
  test('AC1: full setup shows the current tracker settings, recommends keeping them, and keeping preserves a labels-only choice', () => {
    const explore = flat(sectionOf(trackerMd, 'Step 1: explore') ?? '');
    assert.match(explore, /show (?:them|the current settings)/i);
    const questions = flat(sectionOf(trackerMd, 'Step 2: questions') ?? '');
    assert.match(questions, /recommend keeping/i);
    assert.match(questions, /`States: none`/);
    assert.match(questions, /keep(?:ing)? (?:them|the settings)[^.]*every line[^.]*`States: none`/i);
  });

  test('AC2: `/setup-katana-skills tracker` and a request to change tracker settings enter focused mode', () => {
    const text = flat(setupSkill);
    assert.match(text, /\[reconfigure\.md\]\(reconfigure\.md\)/);
    assert.match(text, /`\/setup-katana-skills tracker`/);
    assert.match(text, /asks? to change (?:the )?tracker settings/i);
    const focused = flat(reconfigure);
    assert.match(focused, /skip(?:s|ping)? skill selection, upgrades,? (?:and )?install/i);
    assert.match(focused, /`issue-tracker` is not installed[^.]*offer to install only/i);
    assert.match(focused, /consent|on (?:the user's )?yes/i);
    assert.match(flat(contract), /change (?:existing )?tracker settings[^.]*`\/setup-katana-skills tracker`/i);
  });

  test('AC3: with no configuration focused mode offers setup, else it lists the applicable actions', () => {
    const focused = flat(reconfigure);
    assert.match(focused, /no `Tracker:` line[^.]*offer (?:to set (?:it|one) up|setup)/i);
    const actions = flat(sectionOf(reconfigure, 'Actions') ?? '');
    for (const action of [
      /\*\*Keep\*\*/,
      /\*\*Change tracker\*\*/,
      /\*\*Change team or project\*\*/,
      /\*\*Change board\*\*/,
      /\*\*Edit mappings\*\*/,
      /\*\*Edit WSJF scope\*\*/,
      /\*\*Change storage\*\*/,
      /\*\*Refresh adapter\*\*/,
      /\*\*Verify access\*\*/,
      /\*\*Remove\*\*/,
    ]) {
      assert.match(actions, action);
    }
    assert.match(actions, /only (?:when|for) [^.]*adapter[^.]*board/i);
    assert.match(actions, /only (?:when|for) [^.]*`Tracker:`[^.]*path/i);
  });
});

describe('MEI-305 destinations and mappings', () => {
  test('AC4: the board is chosen apart from the filing target, and a GitHub board names its Project', () => {
    const lines = flat(sectionOf(contract, 'Tracker lines') ?? '');
    assert.match(lines, /`Board:`/);
    assert.match(lines, /`Backlog:`[^.]*fil/i);
    const github = adapters.find(({ name }) => name === 'github');
    const githubMove = flat(moveSection(github.text));
    assert.match(githubMove, /`Board:`[^.]*`<owner>\/<number>`/);
    assert.match(githubMove, /`Board:` (?:is )?missing[^.]*leaves state unchanged/i);
    assert.match(flat(trackerMd), /\*\*Board\*\*[^]*GitHub[^.]*Project[^.]*`Board: <owner>\/<number>`/);
    const linear = adapters.find(({ name }) => name === 'linear');
    assert.match(flat(linear.text), /no `Board:`|`Board:` (?:is )?not used/i);
    assert.match(agentsBlock, /Board: \{\{board\}\}/);
  });

  test('AC5: switching tracker starts fresh, a team or project change rediscovers, a board change only revalidates', () => {
    const focused = flat(sectionOf(reconfigure, 'Actions') ?? '');
    assert.match(focused, /\*\*Change tracker\*\*[^*]*fresh[^*]*`Backlog:`, `Board:`, `States:` and `WSJF scope:`/i);
    assert.match(focused, /\*\*Change team or project\*\*[^*]*targets, labels and (?:workflow )?states[^*]*revalidate[^*]*`WSJF scope:`/i);
    assert.match(focused, /\*\*Change board\*\*[^*]*revalidate[^*]*`Backlog:` (?:stays|unchanged|untouched)/i);
  });

  test('AC6: the mapping editor shows current and proposed destinations for the six states', () => {
    for (const state of KATANA_STATES) assert.match(statesQuestion, new RegExp(`\`${state}\``));
    assert.match(statesQuestion, /current (?:and|->|→) proposed/i);
    assert.match(statesQuestion, /keep[^.]*valid/i);
    assert.match(statesQuestion, /flag[^.]*suggest/i);
    assert.match(statesQuestion, /add[^.]*edit[^.]*remove/i);
    assert.match(statesQuestion, /share a (?:destination|column)/i);
    assert.match(statesQuestion, /no moves at all[^.]*`States: none`|`States: none`[^.]*no moves/i);
  });

  test('AC7: labels and state precedence stay, `ready` is required, and labels alone work without transitions', () => {
    assert.match(statesQuestion, /always sets the label/i);
    assert.match(statesQuestion, /waiting state[^.]*column and `ready` does not/i);
    assert.match(statesQuestion, /only once `ready` has a column or no waiting state has one/i);
    assert.match(statesQuestion, /no workflow states[^.]*`States: none`/i);
    const moves = read(SKILLS_ROOT, 'sdlc/flows/build-up-spec/moves.md');
    assert.match(moves, /`wontfix`, `needs-info`, `needs-tech-design`,\s+`needs-ui-design`, `needs-spec`, `ready`/);
    assert.match(flat(moveSection(contract)), /`States: none`/);
  });

  test("AC8: a move checks the item's own workflow, skips and reports an incompatible one, and keeps the defaults", () => {
    const move = flat(moveSection(contract));
    assert.match(move, /item's own workflow/i);
    assert.match(move, /skip/i);
    assert.match(move, /report/i);
    assert.match(move, /never (?:changes?|edits?) (?:a |the )?tracker line|repo defaults? (?:stay|unchanged)/i);
    for (const { name, text } of adapters) {
      assert.match(flat(moveSection(text)), /item's own/i, `${name} adapter's Move does not check the item's own workflow`);
    }
    const github = flat(moveSection(adapters.find(({ name }) => name === 'github').text));
    assert.match(github, /already on (?:the|that) (?:Project|board)/i);
  });
});

describe('MEI-305 applying changes', () => {
  test('AC9: one preview, apply on confirmation, cancel keeps the configuration, edits uncommitted', () => {
    const apply = flat(sectionOf(reconfigure, 'Apply') ?? '');
    assert.match(apply, /preview/i);
    assert.match(apply, /every (?:affected )?(?:setting|line) and file/i);
    assert.match(apply, /only (?:after|on) (?:the user's )?(?:yes|confirmation)/i);
    assert.match(apply, /cancel[^.]*writes nothing/i);
    assert.match(apply, /uncommitted/i);
    assert.match(apply, /outside the markers/i);
  });

  test('AC10: storage stays where it is by default; relocation leaves one authoritative copy', () => {
    const storage = flat(/\*\*Change storage\*\*[^]*?(?=\n- \*\*|\n## |$)/.exec(reconfigure)?.[0] ?? '');
    assert.match(flat(reconfigure), /lines stay where they (?:are|live)/i);
    assert.match(storage, /delete[^.]*(?:old|former) (?:place|location|file)/i);
    assert.match(storage, /one authoritative/i);
  });

  test('AC11: removal clears the tracker lines and keeps skills and adapter files', () => {
    const remove = flat(/\*\*Remove\*\*[^]*?(?=\n- \*\*|\n## |$)/.exec(reconfigure)?.[0] ?? '');
    for (const line of TRACKER_LINES) assert.match(remove, new RegExp(`\`${line}\``));
    assert.match(remove, /keep[^.]*installed skills[^.]*adapter file/i);
    assert.match(remove, /Resolve the adapter/);
  });

  test('AC12: changes apply to later flow runs only, with no migration or bulk moves', () => {
    const focused = flat(reconfigure);
    assert.match(focused, /later flow runs/i);
    assert.match(focused, /never (?:migrates?|moves?)[^.]*(?:existing|bulk)/i);
  });
});
