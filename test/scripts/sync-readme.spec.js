import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  CONTRACTS_END,
  CONTRACTS_START,
  FLOW_END,
  FLOW_START,
  TABLE_END,
  TABLE_START,
  checkReadme,
  declaredPorts,
  requiredAtomic,
  skillHash,
  stampReadme,
} from '../../scripts/sync-readme.js';

const SKILL_MD = (description) => `---\nname: wsjf\ndescription: "${description}"\n---\n\n# WSJF\n\nBody.\n`;
const APM_YML = (version, ref) =>
  `# A comment\nname: thing\nversion: ${version}\ndependencies:\n  apm:\n    - git: owner/repo\n      ref: "${ref}"  # why\n`;

const WSJF = 'src/skills/sdlc/atomic/wsjf';
const PAAS = 'src/skills/paas/paas-pulumi-infra-setup';

const contract = (name, path, ports = '`targets`') => `| [\`${name}\`](./${path}) | ${ports} | \`output\` | \`done\` |`;

function readme({ rows, flow = 'wsjf', contracts = [contract('wsjf', WSJF)] }) {
  return [
    '# Title',
    CONTRACTS_START,
    '| Skill | Inputs | Outputs | Results |',
    '|---|---|---|---|',
    ...contracts,
    CONTRACTS_END,
    FLOW_START,
    '```mermaid',
    `flowchart TD\n  a[${flow}]`,
    '```',
    FLOW_END,
    TABLE_START,
    '| Skill | What it does |',
    '|---|---|',
    ...rows,
    TABLE_END,
    '',
  ].join('\n');
}

const row = (name, path, stamp) => `| [\`${name}\`](./${path})${stamp ? ` <!-- stamp: ${stamp} -->` : ''} | Does things. |`;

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
});

describe('checkReadme', () => {
  test('a stamped row for every skill and every SDLC skill in the flow is clean', () => {
    const problems = checkReadme(readme({ rows: [row('wsjf', WSJF, 'aaa'), row('paas-pulumi-infra-setup', PAAS, 'bbb')] }), {
      [WSJF]: 'aaa',
      [PAAS]: 'bbb',
    });
    assert.deepEqual(Object.values(problems).flat(), []);
  });

  test('reports a skill with no row, a row with no skill, and a row naming another skill', () => {
    const problems = checkReadme(
      readme({ rows: [row('gone', 'src/skills/sdlc/gone', 'aaa'), row('not-paas', PAAS, 'bbb')] }),
      { [WSJF]: 'aaa', [PAAS]: 'bbb' }
    );
    assert.deepEqual(problems.missing, [WSJF]);
    assert.deepEqual(problems.orphaned.sort(), [PAAS, 'src/skills/sdlc/gone']);
  });

  test('tells an unstamped row from a stale one', () => {
    const problems = checkReadme(readme({ rows: [row('wsjf', WSJF), row('paas-pulumi-infra-setup', PAAS, 'old')] }), {
      [WSJF]: 'aaa',
      [PAAS]: 'bbb',
    });
    assert.deepEqual(problems.unstamped, [WSJF]);
    assert.deepEqual(problems.stale, [PAAS]);
  });

  test('requires SDLC skills in the flow by whole name, and only those', () => {
    const problems = checkReadme(readme({ rows: [row('wsjf', WSJF, 'aaa')], flow: 'wsjf-ranker' }), { [WSJF]: 'aaa' });
    assert.deepEqual(problems.notInFlow, [WSJF]);

    const paasOnly = checkReadme(readme({ rows: [row('paas-pulumi-infra-setup', PAAS, 'bbb')], flow: 'x' }), { [PAAS]: 'bbb' });
    assert.deepEqual(paasOnly.notInFlow, []);
  });

  test('reports missing markers', () => {
    assert.equal(checkReadme('# No markers\n', { [WSJF]: 'aaa' }).markers.length, 3);
  });
});

describe('checkReadme: the atomic contract table', () => {
  test('reports an atomic skill with no contract row, and only atomic skills', () => {
    const problems = checkReadme(
      readme({ rows: [row('wsjf', WSJF, 'aaa'), row('paas-pulumi-infra-setup', PAAS, 'bbb')], contracts: [] }),
      { [WSJF]: 'aaa', [PAAS]: 'bbb' }
    );
    assert.deepEqual(problems.noContract, [WSJF]);
  });

  test('reports a contract row for no atomic skill, a flow or another skill included', () => {
    const problems = checkReadme(
      readme({
        rows: [row('wsjf', WSJF, 'aaa'), row('paas-pulumi-infra-setup', PAAS, 'bbb')],
        contracts: [contract('wsjf', WSJF), contract('paas-pulumi-infra-setup', PAAS), contract('not-wsjf', WSJF)],
      }),
      { [WSJF]: 'aaa', [PAAS]: 'bbb' }
    );
    assert.deepEqual(problems.orphanedContract, [PAAS, WSJF]);
    assert.deepEqual(problems.noContract, []);
  });

  test('reports each input or port a skill declares that its contract row leaves out', () => {
    const ports = { [WSJF]: ['targets', 'level', 'overrides', 'output'] };
    const problems = checkReadme(readme({ rows: [row('wsjf', WSJF, 'aaa')], contracts: [contract('wsjf', WSJF, '`targets`, `levels`')] }), {
      [WSJF]: 'aaa',
    }, { ports });
    assert.deepEqual(problems.contractDrift, [`${WSJF}: \`level\`, \`overrides\``]);

    const clean = checkReadme(readme({ rows: [row('wsjf', WSJF, 'aaa')], contracts: [contract('wsjf', WSJF, '`targets`, `level`; `overrides`')] }), {
      [WSJF]: 'aaa',
    }, { ports });
    assert.deepEqual(clean.contractDrift, []);
  });
});

describe('stampReadme', () => {
  test('stamps unstamped rows, replaces stale stamps and keeps the rest of the line', () => {
    const before = readme({ rows: [row('wsjf', WSJF), row('paas-pulumi-infra-setup', PAAS, 'old')] });
    const after = stampReadme(before, { [WSJF]: 'aaa', [PAAS]: 'bbb' });

    assert.ok(after.includes(row('wsjf', WSJF, 'aaa')));
    assert.ok(after.includes(row('paas-pulumi-infra-setup', PAAS, 'bbb')));
    assert.deepEqual(Object.values(checkReadme(after, { [WSJF]: 'aaa', [PAAS]: 'bbb' })).flat(), []);
  });

  test('leaves rows for skills that no longer exist alone, so the check still reports them', () => {
    const before = readme({ rows: [row('gone', 'src/skills/sdlc/gone', 'old')] });
    assert.equal(stampReadme(before, {}), before);
  });
});

describe('checkReadme: the flows drawn as subgraphs', () => {
  const IMPL = 'src/skills/sdlc/flows/implement-issue';
  const skills = { [WSJF]: 'aaa', [IMPL]: 'ccc' };
  const rows = [row('wsjf', WSJF, 'aaa'), row('implement-issue', IMPL, 'ccc')];
  const flow = (body) =>
    ['flowchart TD', '  subgraph impl [implement-issue]', ...body, '  end', '  after[review-change] --> wsjf'].join('\n');
  const requires = { 'implement-issue': ['verify-change', 'review-change', 'address-findings'] };

  test('reports each atomic skill a flow requires that its subgraph leaves out', () => {
    const problems = checkReadme(readme({ rows, flow: flow(['    a[verify-change] --> b[wsjf]']) }), skills, { requires });
    assert.deepEqual(problems.notInSubgraph, ['implement-issue: `review-change`, `address-findings`']);
  });

  test('counts the nodes of a subgraph nested inside it, such as a loop', () => {
    const nested = flow([
      '    a[verify-change] --> r0[review-change]',
      '    subgraph round [Fix round, up to 3]',
      '      f[address-findings] --> v[verify-change]',
      '    end',
    ]);
    assert.deepEqual(checkReadme(readme({ rows, flow: nested }), skills, { requires }).notInSubgraph, []);
  });

  test('reports a flow that requires atomic skills but is not drawn as a subgraph', () => {
    const problems = checkReadme(readme({ rows, flow: 'flowchart TD\n  a[implement-issue] --> b[wsjf]' }), skills, { requires });
    assert.deepEqual(problems.noSubgraph, ['implement-issue']);
    assert.deepEqual(problems.notInSubgraph, []);
  });
});

describe('declaredPorts', () => {
  test('names every input and port a skill lists, and nothing from the rest of the text', () => {
    const md = [
      '---',
      'name: x',
      '---',
      '',
      '## Inputs',
      '',
      '- **`issue`** (required): the path of the issue, not `prd`.',
      '- **`current-card`** and **`current-prd`** (optional): the paths of the card and PRD.',
      '- **`ledger`** (optional, but `since` needs it): the path of the ledger.',
      '  A continuation naming `other`.',
      '',
      'A missing input ends `blocked: missing <input>`.',
      '',
      '## Outputs',
      '',
      '- **`output`** (required): the report.',
      '',
      '## Results',
      '',
      '- `done`: `done: <output>`.',
    ].join('\n');
    assert.deepEqual(declaredPorts(md), ['issue', 'current-card', 'current-prd', 'ledger', 'output']);
  });

  test('a skill whose Outputs says none declares only its inputs', () => {
    const md = '## Inputs\n\n- **`pr`** (optional): the PR number.\n\n## Outputs\n\nNone: it writes no file.\n';
    assert.deepEqual(declaredPorts(md), ['pr']);
  });
});

describe('requiredAtomic', () => {
  test('names the atomic skills a flow requires, in its Requirements section only', () => {
    const md = [
      '## Requirements',
      '',
      '- **`check-ready` and `review-change`**, the atomic katana skills the steps run.',
      '- **`issue-tracker`**, and `bare-clone-workflow` when installed.',
      '',
      '## 1. Steps',
      '',
      'Run `wsjf`.',
    ].join('\n');
    assert.deepEqual(requiredAtomic(md, ['check-ready', 'review-change', 'wsjf']), ['check-ready', 'review-change']);
  });

  test('a skill with no Requirements section requires none', () => {
    assert.deepEqual(requiredAtomic('# Skill\n\nRun `wsjf`.\n', ['wsjf']), []);
  });
});
