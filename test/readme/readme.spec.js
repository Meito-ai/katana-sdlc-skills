import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { CONTRACTS_END, CONTRACTS_START, FLOW_END, FLOW_START } from '../../scripts/sync-readme.js';

// What the README promises a reader choosing how to use katana. Which rows the contract table holds,
// and which skills the flow diagram draws, is `npm run readme:check`'s job (scripts/sync-readme.js).

const README = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');

/** The body of the `<level> <title>` heading, up to the next heading of that level or higher. */
function section(text, title, level = 2) {
  const hashes = '#'.repeat(level);
  const heading = new RegExp(`^${hashes} ${title}[ \\t]*$`, 'm').exec(text);
  assert.ok(heading, `README.md has no "${hashes} ${title}" section`);
  const rest = text.slice(heading.index + heading[0].length);
  const next = new RegExp(`^#{1,${level}} `, 'm').exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

const flat = (text) => text.replace(/\s+/g, ' ');

describe('README: two ways to use katana', () => {
  const ways = section(README, 'Two ways to use katana');

  test('describes the flows, run locally, where the gates ask you', () => {
    const flows = flat(section(ways, 'Flows, run locally', 3));
    assert.match(flows, /`flows\/`/);
    assert.match(flows, /\bgates?\b/);
    assert.match(flows, /setup-katana-skills/);
  });

  test('outlines every flow skill, with a high-level diagram that leaves the atomic skills out', () => {
    const flows = section(ways, 'Flows, run locally', 3);
    for (const name of readdirSync(new URL('../../src/skills/sdlc/flows/', import.meta.url))) {
      assert.match(flows, new RegExp(`^- \\*\\*\\[\`${name}\`\\]`, 'm'), `"Flows, run locally" does not outline ${name}`);
    }
    const diagram = /```mermaid\n([\s\S]*?)```/.exec(flows)?.[1];
    assert.ok(diagram, '"Flows, run locally" has no diagram');
    for (const name of readdirSync(new URL('../../src/skills/sdlc/atomic/', import.meta.url))) {
      assert.doesNotMatch(diagram, new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`), `the high-level diagram names ${name}`);
    }
  });

  test('sets the branch-management skills apart, as local work an orchestrator does not need', () => {
    const flows = section(ways, 'Flows, run locally', 3);
    const branches = section(flows, 'Branch management, for local work', 4);
    for (const name of ['bare-clone-workflow', 'branch-shutdown']) {
      assert.match(branches, new RegExp(`^- \\*\\*\\[\`${name}\`\\]`, 'm'), `${name} is not under branch management`);
      const before = flows.slice(0, flows.indexOf('#### Branch management'));
      assert.doesNotMatch(before, new RegExp(`^- \\*\\*\\[\`${name}\`\\]`, 'm'), `${name} is also listed with the item flows`);
    }
    const atomic = flat(section(ways, 'Atomic skills, in your own orchestrator', 3));
    assert.match(atomic, /`bare-clone-workflow` and `branch-shutdown`/);
  });

  test('describes the atomic skills in your own orchestrator, which keeps the gates, loops and limits', () => {
    const atomic = flat(section(ways, 'Atomic skills, in your own orchestrator', 3));
    assert.match(atomic, /`atomic\/`/);
    assert.match(atomic, /orchestrator/);
    assert.match(atomic, /gates, loops and round limits/);
    assert.match(atomic, /`done`.*`decision needed`.*`blocked`/);
    assert.match(atomic, /\bports?\b/);
  });

  test('gives each atomic skill its inputs, outputs and results in one table, inside the section', () => {
    const start = ways.indexOf(CONTRACTS_START);
    const end = ways.indexOf(CONTRACTS_END);
    assert.ok(start >= 0 && end > start, 'the contract table markers sit inside "Two ways to use katana"');
    const table = ways.slice(start, end).split('\n').filter((line) => line.startsWith('|'));
    assert.equal(table[0], '| Skill | Inputs | Outputs | Results | Needs, installs and credit |');
    for (const row of table.slice(2)) assert.match(row, /`done/, `a contract row names no done result: ${row}`);
  });
});

describe('README: the factory set', () => {
  const atomic = flat(section(section(README, 'Two ways to use katana'), 'Atomic skills, in your own orchestrator', 3));

  // Every skill under src/skills/ that is not atomic.
  const localOnly = [];
  (function walk(dir) {
    for (const entry of readdirSync(new URL(`../../${dir}/`, import.meta.url), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = `${dir}/${entry.name}`;
      if (path === 'src/skills/sdlc/atomic') continue;
      if (existsSync(new URL(`../../${path}/SKILL.md`, import.meta.url))) localOnly.push(entry.name);
      else walk(path);
    }
  })('src/skills');

  test('marks the atomic contract table as the factory set', () => {
    assert.match(atomic, /\*\*factory set\*\*/);
    assert.ok(atomic.indexOf('**factory set**') < atomic.indexOf(CONTRACTS_START), 'the factory set is named before the table');
  });

  test('names each skill that stays local-only', () => {
    const intro = atomic.slice(0, atomic.indexOf(CONTRACTS_START));
    assert.match(intro, /local-only/);
    for (const name of localOnly) assert.ok(intro.includes(`\`${name}\``), `the factory set passage does not name ${name} as local-only`);
  });
});

describe('README: calling atomic skills from another orchestrator', () => {
  const ways = section(README, 'Two ways to use katana');
  const calling = section(ways, 'Calling atomic skills from another orchestrator', 3);
  const example = section(calling, 'Worked example: a Warp build stage', 4);
  const rules = flat(calling.slice(0, calling.indexOf('#### Worked example')));

  test('follows the contract table', () => {
    assert.ok(ways.indexOf('### Calling atomic skills from another orchestrator') > ways.indexOf(CONTRACTS_END));
  });

  test('states how to bind files, read the result, route, pass answers back, publish and re-enter', () => {
    assert.match(rules, /\*\*Binding\.\*\*.*<run>.*outside the working tree/);
    assert.match(rules, /\*\*Reading the result\.\*\*.*last line/);
    assert.match(rules, /\*\*Routes\.\*\*.*`done`.*`decision needed`.*`blocked`/);
    assert.match(rules, /\*\*Answers\.\*\*.*`decisions`.*<question> -> <answer> \(<who answered>\)/);
    assert.match(rules, /\*\*What crosses a stage\.\*\*/);
    assert.match(rules, /\*\*Re-entry\.\*\*.*from the top.*skip/);
    assert.match(rules, /\*\*Also\.\*\*.*describe-only.*`Outcome:`/);
  });

  test('gives the published form of each output that crosses a stage', () => {
    const crosses = flat(/\*\*What crosses a stage\.\*\*[\s\S]*?(?=\n- \*\*|$)/.exec(calling)?.[0] ?? '');
    for (const form of [/issue/, /decisions file.*one fenced block.*one issue comment/, /reproduction report.*issue comment/, /ledger.*one PR comment/]) {
      assert.match(crosses, form);
    }
  });

  test('names no orchestrator in its rules, and works a Warp stage through with its gate and routes', () => {
    assert.doesNotMatch(rules, /warp|blueprint|foreman/i);
    const stage = flat(example);
    assert.match(stage, /Warp/);
    assert.match(stage, /gate/);
    for (const result of ['`done`', '`decision needed`', '`blocked`']) assert.ok(stage.includes(result), `the stage does not route ${result}`);
  });
});

describe('README: the SDLC flow', () => {
  test("draws implement-issue's review loop: fix rounds of address-findings, verify-change and review-change", () => {
    const diagram = README.slice(README.indexOf(FLOW_START), README.indexOf(FLOW_END));
    const round = /^\s*subgraph \S+ \[([^\]]*)\]\n([\s\S]*?)^\s*end$/m.exec(
      diagram.slice(diagram.indexOf('subgraph impl [implement-issue]') + 1),
    );
    assert.ok(round, 'implement-issue holds a nested subgraph for its fix rounds');
    assert.match(round[1], /up to 3/);
    for (const name of ['address-findings', 'verify-change', 'review-change']) assert.match(round[2], new RegExp(name));
  });
});

// Every skill under src/skills/, as [path, name].
const SKILLS = [];
(function walk(dir) {
  for (const entry of readdirSync(new URL(`../../${dir}/`, import.meta.url), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = `${dir}/${entry.name}`;
    if (existsSync(new URL(`../../${path}/SKILL.md`, import.meta.url))) SKILLS.push([path, entry.name]);
    else walk(path);
  }
})('src/skills');

/** A skill's entry: from its linked name to the end of its list item or table row. */
function entryOf(path, name) {
  const link = `[\`${name}\`](./${path})`;
  const at = README.indexOf(link);
  assert.ok(at >= 0, `README.md has no entry for ${name}`);
  return flat(README.slice(at).match(/^[\s\S]*?(?=\n- \*\*\[|\n\n|\n<!--|\n\||$)/)[0]);
}

describe('README: each skill in one place', () => {
  test('describes each skill once: in the flows outline, the atomic contract table or "Other skills"', () => {
    assert.doesNotMatch(README, /skills-table/, 'the Skills table is gone');
    assert.doesNotMatch(README, /^## Skills$/m);
    for (const [path, name] of SKILLS) {
      const links = README.split(`](./${path})`).length - 1;
      assert.equal(links, 1, `${name} is linked ${links} times; it has one entry`);
    }
  });

  test('credits the project each skill is adapted from', () => {
    for (const [path, name] of SKILLS) {
      const skill = readFileSync(new URL(`../../${path}/SKILL.md`, import.meta.url), 'utf8');
      const adapted = /^\s+adapted-from: "(.*)"$/m.exec(skill)?.[1];
      if (!adapted) continue;
      const entry = entryOf(path, name);
      for (const [, owner, repo] of adapted.matchAll(/github\.com\/([\w-]+)\/([\w.-]+)/g)) {
        // Anthropic's skills are credited by name: their repos are not what a reader looks for.
        const credited = entry.includes(`${owner}/${repo}`) || (owner === 'anthropics' && entry.includes('Anthropic'));
        assert.ok(credited, `${name}'s entry does not credit ${owner}/${repo}`);
      }
    }
  });

  test('names the upstream skills each skill installs', () => {
    for (const [path, name] of SKILLS) {
      const apm = new URL(`../../${path}/apm.yml`, import.meta.url);
      if (!existsSync(apm)) continue;
      const deps = readFileSync(apm, 'utf8').split(/^dependencies:/m)[1] ?? '';
      const entry = entryOf(path, name);
      for (const [, repo, skills] of deps.matchAll(/git:\s*(\S+)[\s\S]*?skills:((?:\s*-\s*\S+)+)/g)) {
        assert.ok(entry.includes(repo), `${name}'s entry does not name ${repo}`);
        for (const [, skill] of skills.matchAll(/-\s*(?:[\w-]+\/)?([\w-]+)/g)) {
          assert.ok(entry.includes(`\`${skill}\``), `${name}'s entry does not name the upstream skill ${skill}`);
        }
      }
    }
  });
});

describe('README: names no consumer', () => {
  // The repo's own coordinates name its owner; nothing else in the README names it as a consumer, or
  // one of its tracker keys. Other consumers are not listed here, so this public file does not name
  // them either.
  const prose = README.replaceAll('Meito-ai/katana-sdlc-skills', '');

  test("names no consuming team or its tracker keys", () => {
    for (const consumer of [/meito/i, /\bMEI-\d+/]) {
      assert.doesNotMatch(prose, consumer);
    }
  });
});
