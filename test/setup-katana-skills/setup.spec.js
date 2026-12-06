import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { withSiblings } from '../helpers/skill-text.js';

// What setup-katana-skills installs for implement-issue (MEI-219): the atomic skills it calls, and
// no longer Pocock's code-review.

const SKILLS = new URL('../../src/skills/', import.meta.url);
const SKILL = readFileSync(new URL('setup-katana-skills/SKILL.md', SKILLS), 'utf8');
// The skill table, the pick rules and each skill's branch live in sibling files SKILL.md points to (MEI-230).
const ALL = withSiblings('setup-katana-skills');
const sibling = (file) => {
  assert.ok(SKILL.includes(`](${file})`), `SKILL.md does not point to ${file}`);
  return flat(readFileSync(new URL(`setup-katana-skills/${file}`, SKILLS), 'utf8'));
};
const flat = (text) => text.replace(/\s+/g, ' ');

/** A `## <title>` step, up to the next `## ` heading, whitespace collapsed. */
function step(title) {
  const start = SKILL.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" step`);
  const end = SKILL.indexOf('\n## ', start + 1);
  return flat(SKILL.slice(start, end === -1 ? undefined : end));
}

const ROW = ALL.split('\n').find((line) => line.startsWith('| `implement-issue` |'));
const ATOMIC = ['verify-change', 'review-change', 'address-findings'];

describe('setup-katana-skills for implement-issue', () => {
  test('AC13: picking implement-issue also picks verify-change, review-change and address-findings', () => {
    assert.match(step('2. Present and choose'), /A pick brings the skills it needs, as \[skills\.md\]\(skills\.md\) says/);
    const choose = sibling('skills.md');
    assert.match(choose, /Picking `implement-issue` also picks [^.]*`verify-change`, `review-change`, `address-findings`/);
  });

  test('AC13: implement-issue\'s row says it needs the three atomic skills', () => {
    assert.ok(ROW, 'no implement-issue row');
    for (const name of ATOMIC) assert.ok(ROW.includes(`\`${name}\``), `the row does not name ${name}`);
  });

  test('AC19: code-review is no longer an upstream path a published skill declares', () => {
    assert.ok(!ROW.includes('code-review'), 'the row still names code-review');
    const pins = flat(ALL).match(/`build-issue` declares `mattpocock\/skills` \(([^)]*)\)/);
    assert.ok(pins, 'the upstream pins do not say what build-issue declares');
    assert.doesNotMatch(pins[1], /code-review/);
    assert.match(pins[1], /`engineering\/tdd`/);
  });

  test('AC19: the union entry keeps a path the consumer already has', () => {
    assert.match(step('5. Install'), /upstream pins/);
    assert.match(sibling('upstream-pins.md'), /Every path the entry already holds stays/);
  });
});

// MEI-226 R42: the fourteen atomic skills the flows now call, installed with the flows that call them.
describe('setup-katana-skills for the split flows', () => {
  const choose = sibling('skills.md');
  const CALLED = {
    'build-up-spec': ['survey-area', 'restate-input', 'draft-prd', 'draft-issue', 'outcome-framing', 'wsjf', 'slice-spec'],
    'slice-spec': ['survey-area', 'draft-slices', 'draft-issue', 'wsjf'],
    'bug-intake': ['restate-input', 'survey-area', 'reproduce-bug', 'draft-issue', 'wsjf'],
    'implement-issue': ['check-ready', 'triage-design', 'draft-design', 'record-adrs', 'build-issue', 'update-docs', 'open-pr'],
  };

  test('every atomic skill has a row at a path that holds it', () => {
    for (const name of readdirSync(new URL('sdlc/atomic/', SKILLS))) {
      assert.match(ALL, new RegExp(`\\| \`${name}\` \\| \`sdlc/atomic/${name}\``), `no row for ${name}`);
      assert.ok(existsSync(new URL(`sdlc/atomic/${name}/SKILL.md`, SKILLS)), `${name} has no SKILL.md`);
    }
  });

  test('picking a flow also picks every atomic skill it calls', () => {
    for (const [flow, names] of Object.entries(CALLED)) {
      const sentence = choose.match(new RegExp(`Picking \`${flow}\` also picks ([^.]*)\\.`))?.[1];
      assert.ok(sentence, `nothing says what picking ${flow} picks`);
      for (const name of names) assert.ok(sentence.includes(`\`${name}\``), `picking ${flow} does not pick ${name}`);
    }
  });

  test('a drafting skill picks draft-design, and draft-design picks formal-model', () => {
    assert.match(choose, /Picking `draft-prd` or `draft-issue` also picks `draft-design`; picking `draft-design` also picks `formal-model`/);
  });

  test('the union entry holds every mattpocock/skills path a published skill declares', () => {
    const root = readFileSync(new URL('../../apm.yml', import.meta.url), 'utf8');
    for (const path of ['productivity/grilling', 'engineering/tdd', 'engineering/diagnosing-bugs', 'engineering/codebase-design']) {
      assert.ok(root.includes(`- ${path}`), `the root entry lacks ${path}`);
    }
  });
});

describe('setup report lists missing labels (MEI-196 AC2)', () => {
  test('names the labels the chosen skills apply that the tracker lacks', () => {
    const dir = new URL('../../src/skills/setup-katana-skills/', import.meta.url);
    const tracker = readFileSync(new URL('tracker.md', dir), 'utf8').replace(/\s+/g, ' ');
    assert.match(tracker, /labels the chosen skills apply that the tracker lacks/);
    for (const label of ['Epic', 'needs-design', 'needs-info', 'ready-for-agent']) assert.ok(tracker.includes(`\`${label}\``), label);
    assert.match(readFileSync(new URL('SKILL.md', dir), 'utf8').replace(/\s+/g, ' '), /the labels the chosen skills apply that the tracker lacks/);
  });
});

// Every skill this repo publishes is one setup can offer: a skill missing from the table is one no
// consumer's /setup-katana-skills ever installs (setup-factory-repo and clone-code-repos were).
describe('setup-katana-skills offers every published skill', () => {
  /** Every `<path>` under src/skills/ that holds a SKILL.md. */
  const published = (dir = '') =>
    readdirSync(new URL(dir, SKILLS), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const path = `${dir}${entry.name}/`;
        return existsSync(new URL(`${path}SKILL.md`, SKILLS)) ? [path.slice(0, -1)] : published(path);
      });

  test('every published skill but setup itself has a row at the path that holds it', () => {
    const table = sibling('skills.md');
    for (const path of published()) {
      const name = path.split('/').pop();
      if (name === 'setup-katana-skills') continue;
      assert.ok(table.includes(`| \`${name}\` | \`${path}\` |`), `no row for ${name} at ${path}`);
    }
  });

  test('the factory repo skills are available only in a factory repo', () => {
    for (const name of ['setup-factory-repo', 'clone-code-repos']) {
      const row = ALL.split('\n').find((line) => line.startsWith(`| \`${name}\` |`));
      assert.ok(row, `no row for ${name}`);
      const available = row.split(' | ').at(-1);
      assert.match(available, /factory-repo:start/, `${name} is not limited to a factory repo`);
    }
  });

  // MEI-242: they declare grilling by its folder path, which a user-wide install deploys, so the union
  // entry need not list it for them.
  test('the upstream pins name what the factory repo skills declare, and keep them out of the union', () => {
    const pins = sibling('upstream-pins.md');
    assert.match(pins, /`setup-factory-repo` and `clone-code-repos` each declare `grilling` by its folder path, `mattpocock\/skills\/skills\/productivity\/grilling`/);
    assert.match(pins, /A folder-path declaration needs no path in the union entry/);
  });
});

// MEI-239: a marketplace install (`apm install setup-katana-skills@katana`) writes setup's own entry as
// `git: <repo url>` + `path:` + `ref:`, and the one-line install writes a plain string. Setup reads its
// pin and the installed skills in any of the three forms, without asking for a ref.
describe('setup-katana-skills reads every apm.yml entry form (MEI-239)', () => {
  const FORMS = [
    'git: Meito-ai/katana-sdlc-skills/src/skills/<path>',
    'git: https://github.com/Meito-ai/katana-sdlc-skills',
    'path: src/skills/<path>',
    'Meito-ai/katana-sdlc-skills/src/skills/<path>#<ref>',
  ];

  test('the skill table names the three entry forms', () => {
    const table = sibling('skills.md');
    for (const form of FORMS) assert.ok(table.includes(`\`${form}\``), `skills.md does not name ${form}`);
    assert.match(table, /shorthand `git: Meito-ai\/katana-sdlc-skills`/);
  });

  test('step 1 finds setup\'s pin and the installed skills in any of the three forms', () => {
    const explore = step('1. Explore');
    assert.match(explore, /Setup's own pin[^-]*in any of the three entry forms in \[skills\.md\]\(skills\.md\)/);
    assert.match(explore, /Installed katana skills[^-]*in any of the three forms/);
  });

  test('step 5 adds each skill in setup\'s own form, with setup\'s ref verbatim', () => {
    const install = step('5. Install');
    assert.match(install, /\[skills\.md\]\(skills\.md\)/);
    assert.match(sibling('skills.md'), /\*\*Add\*\* each newly chosen skill next to setup's entry, in its form, at its ref verbatim/);
    assert.ok(!install.includes('```yaml'), 'step 5 still prints one fixed entry form');
  });

  // Verified with apm 0.32.0: `apm uninstall <repo>/src/skills/<path>` removes a form-2 entry (full URL
  // or shorthand `git:`, with `path:`) and a form-3 string, not only a form-1 entry.
  test('step 5 removes an unselected skill\'s entry in any of the three forms', () => {
    assert.match(step('5. Install'), /remove each unselected skill/);
    assert.match(
      sibling('skills.md'),
      /\*\*Remove\*\* an unselected skill with `apm uninstall Meito-ai\/katana-sdlc-skills\/src\/skills\/<path>`[^.]*the `<path>` its entry pins[^.]*\. That one identifier removes the entry in any of the three forms/
    );
  });

  // Story 11: after `apm install setup-katana-skills@katana` moves setup's own entry to a new tag,
  // rerunning /setup-katana-skills moves every other katana entry there.
  test('a rerun upgrades every installed katana entry to setup\'s ref, keeping its form', () => {
    const install = step('5. Install');
    assert.match(install, /move every installed katana entry to setup's ref/);
    assert.doesNotMatch(install, /Leave an already-installed skill's entry as it is/);
    assert.match(sibling('skills.md'), /\*\*Upgrade\*\* every installed katana entry to setup's ref, in the form it already has/);
    assert.match(step('3. Draft'), /entries to add, upgrade and remove/);
    assert.match(step('7. Report'), /Re-running `\/setup-katana-skills` [^.]*moves every katana entry to setup's ref/);
  });

  test('step 1 asks for the apm the entry forms are verified with, not a range resolver', () => {
    const explore = step('1. Explore');
    assert.doesNotMatch(explore, /semver `ref:` range/);
    assert.match(explore, /`apm --version` must report 0\.32\.0 or later/);
    assert.match(sibling('skills.md'), /pinned to a semver range[\s\S]*?needs apm >= 0\.16 to resolve/);
  });

  test('the moved-path migration matches and rewrites an old path in any of the three forms', () => {
    const moved = sibling('migrations.md');
    assert.match(moved, /An entry in any of the three forms in `skills\.md` whose `<path>` is in this table/);
    assert.match(moved, /keeping the entry's form: the `<path>` in its `git:` value, its `path:` value or its string/);
  });
});
