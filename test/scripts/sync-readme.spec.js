import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CONTRACTS_END,
  CONTRACTS_START,
  FLOWS_END,
  FLOWS_START,
  FLOW_END,
  FLOW_START,
  OTHER_END,
  OTHER_START,
  SUPPORT_END,
  SUPPORT_START,
  checkReadme,
  skillHash,
  stampReadme,
} from '../../scripts/sync-readme.js';

const SKILL_MD = (description) => `---\nname: wsjf\ndescription: "${description}"\n---\n\n# WSJF\n\nBody.\n`;
const ATOMIC_SKILL_MD = ({
  description = 'Scores work.',
  inputs = '- **`targets`** (required): targets file.',
  outputs = '- **`output`** (required): scores file.',
  results = '- `done`: `done: <output>`.\n- `decision needed`: none.\n- `blocked`: `blocked: missing <input>`.',
  steps = 'Run the script.',
} = {}) =>
  [
    '---',
    'name: wsjf',
    `description: "${description}"`,
    '---',
    '',
    '# WSJF',
    '',
    'Intro prose.',
    '',
    '## Inputs',
    '',
    inputs,
    '',
    '## Outputs',
    '',
    outputs,
    '',
    '## Results',
    '',
    results,
    '',
    '## Steps',
    '',
    steps,
    '',
  ].join('\n');
const APM_YML = (version, ref) =>
  `# A comment\nname: thing\nversion: ${version}\ndependencies:\n  apm:\n    - git: owner/repo\n      ref: "${ref}"  # why\n`;

const WSJF = 'src/skills/sdlc/atomic/wsjf';
const BUILD = 'src/skills/sdlc/flows/build-up-spec';
const TRACKER = 'src/skills/sdlc/adapters/issue-tracker';
const BRANCH = 'src/skills/sdlc/utilities/branch-shutdown';
const PAAS = 'src/skills/paas/paas-pulumi-infra-setup';

const stampOf = (stamp) => (stamp ? ` <!-- stamp: ${stamp} -->` : '');
const contract = (name, path, stamp, ports = '`targets`') =>
  `| [\`${name}\`](./${path})${stampOf(stamp)} | ${ports} | \`output\` | \`done\` |`;
const flowItem = (name, path, stamp) => `- **[\`${name}\`](./${path})**${stampOf(stamp)} Does things.`;
const supportItem = (name, path, stamp) => `- **[\`${name}\`](./${path})**${stampOf(stamp)} Supports things.`;
const otherItem = (name, path, stamp) => `- **[\`${name}\`](./${path})**${stampOf(stamp)} Does other things.`;

// A README with every place a skill is described: flows outline, adapters & utilities, contract table, Other skills.
function readme({ flows = [], support = [], contracts = [], others = [], diagram = 'wsjf' }) {
  return [
    '# Title',
    FLOWS_START,
    ...flows,
    FLOWS_END,
    SUPPORT_START,
    ...support,
    SUPPORT_END,
    CONTRACTS_START,
    '| Skill | Inputs | Outputs | Results |',
    '|---|---|---|---|',
    ...contracts,
    CONTRACTS_END,
    FLOW_START,
    '```mermaid',
    `flowchart TD\n  a[${diagram}]`,
    '```',
    FLOW_END,
    OTHER_START,
    ...others,
    OTHER_END,
    '',
  ].join('\n');
}

const INSYNC = {
  flows: [flowItem('build-up-spec', BUILD, 'fff')],
  support: [supportItem('issue-tracker', TRACKER, 'ccc'), supportItem('branch-shutdown', BRANCH, 'ddd')],
  contracts: [contract('wsjf', WSJF, 'aaa')],
  others: [otherItem('paas-pulumi-infra-setup', PAAS, 'bbb')],
  diagram: 'wsjf build-up-spec issue-tracker branch-shutdown',
};
const SKILLS = { [BUILD]: 'fff', [TRACKER]: 'ccc', [BRANCH]: 'ddd', [WSJF]: 'aaa', [PAAS]: 'bbb' };

describe('skillHash', () => {
  test('changes with the description and with the dependencies', () => {
    const base = skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.3.2'));
    assert.notEqual(skillHash(SKILL_MD('Scores and ranks work.'), APM_YML('0.2.3', '^1.3.2')), base);
    assert.notEqual(skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.4.0')), base);
  });

  test('ignores the version a release bumps, comments and the SKILL.md body', () => {
    const base = skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.3.2'));
    assert.equal(skillHash(SKILL_MD('Scores work.'), APM_YML('0.3.0', '^1.3.2')), base);
    assert.equal(skillHash(SKILL_MD('Scores work.').replace('Body.', 'Other body.'), APM_YML('0.2.3', '^1.3.2')), base);
    assert.equal(
      skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.3.2').replace('  # why', '  # because')),
      base
    );
  });

  test('a skill without an apm.yml hashes its description alone', () => {
    assert.match(skillHash(SKILL_MD('Scores work.'), null), /^[0-9a-f]{12}$/);
  });

  test('changes when declared Inputs, Outputs, or Results change without a description edit', () => {
    const base = skillHash(ATOMIC_SKILL_MD(), null);
    assert.notEqual(
      skillHash(ATOMIC_SKILL_MD({ inputs: '- **`targets`** (required): targets file.\n- `extra` (optional): extra.' }), null),
      base,
    );
    assert.notEqual(
      skillHash(ATOMIC_SKILL_MD({ outputs: '- **`output`** (required): scores file.\n- `report` (optional): report.' }), null),
      base,
    );
    assert.notEqual(
      skillHash(ATOMIC_SKILL_MD({ results: '- `done`: `done: <output>`.\n- `decision needed`: none.\n- `blocked`: `blocked: bad input`.' }), null),
      base,
    );
  });

  test('ignores prose edits outside Inputs, Outputs, and Results, and headings inside fenced code blocks', () => {
    const base = skillHash(ATOMIC_SKILL_MD(), null);
    assert.equal(skillHash(ATOMIC_SKILL_MD({ steps: 'Run the script carefully.' }), null), base);
    assert.equal(
      skillHash(
        ATOMIC_SKILL_MD({ steps: '```markdown\n## Inputs\n- `fake` (optional): example\n```' }),
        null,
      ),
      base,
    );
  });
});

describe('checkReadme', () => {
  test('a stamped entry in the right place for every skill, and every SDLC skill in the diagram, is clean', () => {
    assert.deepEqual(Object.values(checkReadme(readme(INSYNC), SKILLS)).flat(), []);
  });

  test('names a skill with no entry in the place its kind belongs, flow, adapter/utility, atomic or other', () => {
    const problems = checkReadme(readme({ ...INSYNC, flows: [], support: [], contracts: [], others: [] }), SKILLS);
    assert.deepEqual(problems.missing.sort(), [PAAS, WSJF, BUILD, TRACKER, BRANCH].sort());
  });

  test('an entry in the wrong place does not count: the skill is missing there and the entry is orphaned', () => {
    const problems = checkReadme(
      readme({ ...INSYNC, contracts: [], others: [otherItem('wsjf', WSJF, 'aaa'), otherItem('paas-pulumi-infra-setup', PAAS, 'bbb')] }),
      SKILLS
    );
    assert.deepEqual(problems.missing, [WSJF]);
    assert.deepEqual(problems.orphaned, [WSJF]);
  });

  test('reports an entry linking to no skill, and an entry naming another skill', () => {
    const problems = checkReadme(
      readme({
        ...INSYNC,
        flows: [...INSYNC.flows, flowItem('gone', 'src/skills/sdlc/flows/gone', 'aaa')],
        others: [otherItem('not-paas', PAAS, 'bbb')],
      }),
      SKILLS
    );
    assert.deepEqual(problems.orphaned.sort(), [PAAS, 'src/skills/sdlc/flows/gone'].sort());
    assert.deepEqual(problems.missing, [PAAS]);
  });

  test('reports a skill described in more than one place', () => {
    const problems = checkReadme(
      readme({ ...INSYNC, others: [...INSYNC.others, otherItem('paas-pulumi-infra-setup', PAAS, 'bbb')] }),
      SKILLS
    );
    assert.deepEqual(problems.duplicate, [PAAS]);
  });

  test('tells an unstamped entry from a stale one, in each of the four places', () => {
    const problems = checkReadme(
      readme({
        flows: [flowItem('build-up-spec', BUILD, 'old')],
        support: [supportItem('issue-tracker', TRACKER, 'old'), supportItem('branch-shutdown', BRANCH, 'ddd')],
        contracts: [contract('wsjf', WSJF)],
        others: [otherItem('paas-pulumi-infra-setup', PAAS, 'old')],
        diagram: 'wsjf build-up-spec issue-tracker branch-shutdown',
      }),
      SKILLS
    );
    assert.deepEqual(problems.unstamped, [WSJF]);
    assert.deepEqual(problems.stale.sort(), [BUILD, TRACKER, PAAS].sort());
  });

  test('requires SDLC skills in the diagram by whole name, and only those', () => {
    const problems = checkReadme(readme({ ...INSYNC, diagram: 'wsjf-ranker build-up-spec issue-tracker branch-shutdown' }), SKILLS);
    assert.deepEqual(problems.notInFlow, [WSJF]);
    assert.ok(!problems.notInFlow.includes(PAAS));
  });

  test('reports missing markers', () => {
    assert.equal(checkReadme('# No markers\n', SKILLS).markers.length, 5);
  });

  test('flags an atomic skill entry as stale when its contract changes without a description edit', () => {
    const before = skillHash(ATOMIC_SKILL_MD(), null);
    const doc = readme({ ...INSYNC, contracts: [contract('wsjf', WSJF, before)] });
    assert.deepEqual(checkReadme(doc, { ...SKILLS, [WSJF]: before }).stale, []);

    const after = skillHash(ATOMIC_SKILL_MD({ inputs: '- **`targets`** (required): targets file.\n- `added` (optional): new.' }), null);
    assert.deepEqual(checkReadme(doc, { ...SKILLS, [WSJF]: after }).stale, [WSJF]);
  });
});

describe('stampReadme', () => {
  const STALE = {
    flows: [flowItem('build-up-spec', BUILD, 'old')],
    support: [supportItem('issue-tracker', TRACKER, 'old'), supportItem('branch-shutdown', BRANCH)],
    contracts: [contract('wsjf', WSJF)],
    others: [otherItem('paas-pulumi-infra-setup', PAAS, 'old'), '- A note that links no skill.'],
    diagram: 'wsjf build-up-spec issue-tracker branch-shutdown',
  };

  test('stamps every entry with its skill\'s current hash, in each of the four places', () => {
    const stamped = stampReadme(readme(STALE), SKILLS);
    assert.deepEqual(Object.values(checkReadme(stamped, SKILLS)).flat(), []);
    assert.match(stamped, /^- \*\*\[`build-up-spec`\]\(\.\/src\/skills\/sdlc\/flows\/build-up-spec\)\*\* <!-- stamp: fff --> Does things\.$/m);
    assert.match(stamped, /^- \*\*\[`issue-tracker`\]\(\.\/src\/skills\/sdlc\/adapters\/issue-tracker\)\*\* <!-- stamp: ccc --> Supports things\.$/m);
    assert.match(stamped, /^\| \[`wsjf`\]\(\.\/src\/skills\/sdlc\/atomic\/wsjf\) <!-- stamp: aaa --> \| `targets` \|/m);
  });

  test('leaves every other line as it was, and is idempotent', () => {
    const stamped = stampReadme(readme(STALE), SKILLS);
    assert.match(stamped, /^- A note that links no skill\.$/m);
    assert.equal(stampReadme(stamped, SKILLS), stamped);
  });
});
