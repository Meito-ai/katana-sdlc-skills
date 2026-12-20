import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

const SCRIPT_PATH = new URL('../../scripts/sync-apm-version.js', import.meta.url).pathname;

const INSTALL_EXAMPLE = `\`\`\`yaml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills
      ref: v0.2.0        # or "^0.2.0" on apm >= 0.16.0
    - git: mattpocock/skills
      ref: "^1.3.2"
\`\`\`
CI pins \`v0.39.4\`.
`;

const SKILL_EXAMPLE = `---
name: branch-shutdown
description: Retire a branch.
---
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/utilities/branch-shutdown

      ref: "^0.2.0"
`;

function createRepo(version) {
  const repo = mkdtempSync(join(tmpdir(), 'sync-apm-version-'));
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({ version, repository: { type: 'git', url: 'https://github.com/Meito-ai/katana-sdlc-skills' } })
  );
  writeFileSync(join(repo, 'apm.yml'), `name: katana-sdlc-skills\nversion: ${version}\n`);
  writeFileSync(join(repo, 'README.md'), INSTALL_EXAMPLE);
  mkdirSync(join(repo, 'src/skills/branch-shutdown'), { recursive: true });
  writeFileSync(join(repo, 'src/skills/branch-shutdown/SKILL.md'), SKILL_EXAMPLE);
  addSkill(repo, 'sdlc/utilities/bare-clone-workflow');
  return repo;
}

function addSkill(repo, path) {
  const name = path.split('/').at(-1);
  mkdirSync(join(repo, 'src/skills', path), { recursive: true });
  writeFileSync(join(repo, 'src/skills', path, 'SKILL.md'), `---\nname: ${name}\ndescription: "A skill: ${name}."\n---\nBody.\n`);
}

function bump(repo, version) {
  const pkg = JSON.parse(read(repo, 'package.json'));
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ ...pkg, version }));
  writeFileSync(join(repo, 'apm.yml'), `name: katana-sdlc-skills\nversion: ${version}\n`);
}

const run = (repo, ...args) => spawnSync('node', [SCRIPT_PATH, ...args], { cwd: repo, encoding: 'utf8' });
const read = (repo, path) => readFileSync(join(repo, path), 'utf8');

describe('sync-apm-version install examples', () => {
  test('checks and updates guide pins without rewriting historical research or upstream examples', () => {
    const repo = createRepo('0.3.0');
    run(repo);
    mkdirSync(join(repo, 'docs/research'), { recursive: true });
    const install = 'apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.2.0"';
    writeFileSync(join(repo, 'docs/setup.md'), install);
    writeFileSync(join(repo, 'docs/orchestration.md'), INSTALL_EXAMPLE);
    writeFileSync(join(repo, 'docs/research/history.md'), install);
    const result = run(repo, '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/setup.md:1/);
    assert.match(result.stderr, /docs\/orchestration.md:5/);
    assert.equal(read(repo, 'docs/setup.md'), install);
    assert.equal(run(repo).status, 0);
    assert.equal(read(repo, 'docs/setup.md'), install.replace('v0.2.0', 'v0.3.0'));
    assert.match(read(repo, 'docs/orchestration.md'), /ref: "\^1\.3\.2"/);
    assert.equal(read(repo, 'docs/research/history.md'), install);
    assert.equal(run(repo, '--check').status, 0);
  });

  test('a patch release moves exact tags and leaves the caret range on the minor', () => {
    const repo = createRepo('0.2.3');
    assert.equal(run(repo).status, 0);

    assert.match(read(repo, 'README.md'), /ref: v0\.2\.3 {8}# or "\^0\.2\.0" on apm/);
    assert.equal(read(repo, 'src/skills/branch-shutdown/SKILL.md'), SKILL_EXAMPLE);
  });

  test('a minor release moves caret ranges too, and never touches other repos or prose', () => {
    const repo = createRepo('0.3.0');
    assert.equal(run(repo).status, 0);

    const readme = read(repo, 'README.md');
    assert.match(readme, /ref: v0\.3\.0 {8}# or "\^0\.3\.0" on apm/);
    assert.match(readme, /ref: "\^1\.3\.2"/);
    assert.match(readme, /CI pins `v0\.39\.4`/);
    assert.match(read(repo, 'src/skills/branch-shutdown/SKILL.md'), /ref: "\^0\.3\.0"/);
  });

  test('--check reports a stale pin with its line and writes nothing', () => {
    const repo = createRepo('0.2.3');
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /README\.md:5 reads "ref: v0\.2\.0/);
    assert.equal(read(repo, 'README.md'), INSTALL_EXAMPLE);
  });

  test('--check passes once the pins are written', () => {
    const repo = createRepo('0.3.0');
    run(repo);
    assert.equal(run(repo, '--check').status, 0);
  });
});

describe('sync-apm-version manifest versions', () => {
  test('--check reports an apm.yml whose version drifts from package.json, and writes nothing', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    writeFileSync(join(repo, 'apm.yml'), 'name: katana-sdlc-skills\nversion: 0.4.6\n');
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /version drift: package\.json is 0\.4\.7, apm\.yml is 0\.4\.6/);
    assert.equal(read(repo, 'apm.yml'), 'name: katana-sdlc-skills\nversion: 0.4.6\n');
  });

  test('write mode moves a drifted apm.yml to package.json\'s version', () => {
    const repo = createRepo('0.4.7');
    writeFileSync(join(repo, 'apm.yml'), 'name: katana-sdlc-skills\nversion: 0.4.6\n');
    assert.equal(run(repo).status, 0);

    assert.equal(read(repo, 'apm.yml'), 'name: katana-sdlc-skills\nversion: 0.4.7\n');
    assert.equal(run(repo, '--check').status, 0);
  });
});

const MARKETPLACE = '.claude-plugin/marketplace.json';
const marketplace = (repo) => JSON.parse(read(repo, MARKETPLACE));

describe('sync-apm-version marketplace', () => {
  test('write mode lists every published skill at the release tag, with no sha', () => {
    const repo = createRepo('0.4.7');
    assert.equal(run(repo).status, 0);

    assert.deepEqual(marketplace(repo), {
      name: 'katana',
      owner: { name: 'Meito-ai', url: 'https://github.com/Meito-ai' },
      plugins: [
        {
          name: 'bare-clone-workflow',
          description: 'A skill: bare-clone-workflow.',
          version: '0.4.7',
          source: {
            source: 'git-subdir',
            url: 'Meito-ai/katana-sdlc-skills',
            path: 'src/skills/sdlc/utilities/bare-clone-workflow',
            ref: 'v0.4.7',
          },
        },
        {
          name: 'branch-shutdown',
          description: 'Retire a branch.',
          version: '0.4.7',
          source: {
            source: 'git-subdir',
            url: 'Meito-ai/katana-sdlc-skills',
            path: 'src/skills/branch-shutdown',
            ref: 'v0.4.7',
          },
        },
      ],
    });
  });

  test('a skill below another skill, or under a dot-directory, is not listed', () => {
    const repo = createRepo('0.4.7');
    addSkill(repo, 'sdlc/utilities/bare-clone-workflow/examples/nested');
    addSkill(repo, '.drafts/unpublished');
    assert.equal(run(repo).status, 0);

    assert.deepEqual(marketplace(repo).plugins.map((plugin) => plugin.name), ['bare-clone-workflow', 'branch-shutdown']);
  });

  test('--check names a skill with no entry and writes nothing', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    addSkill(repo, 'sdlc/atomic/open-pr');
    const before = read(repo, MARKETPLACE);
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /open-pr has no entry in \.claude-plugin\/marketplace\.json/);
    assert.equal(read(repo, MARKETPLACE), before);
  });

  test('--check names an entry whose skill no longer exists', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    rmSync(join(repo, 'src/skills/branch-shutdown'), { recursive: true });
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /\.claude-plugin\/marketplace\.json lists branch-shutdown, which is no skill under src\/skills/);
  });

  test('--check fails on a stale ref after a version bump', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    bump(repo, '0.4.8');
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /branch-shutdown pins v0\.4\.7 in \.claude-plugin\/marketplace\.json, package\.json is 0\.4\.8/);
    assert.match(result.stderr, /branch-shutdown declares version 0\.4\.7 in \.claude-plugin\/marketplace\.json, package\.json is 0\.4\.8/);
  });

  // apm keys its ref-swap pin on (plugin, version): an entry with no version,
  // or one that stays put while the ref moves, is refused as a ref swap.
  test('--check names an entry with no version', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    const listed = marketplace(repo);
    delete listed.plugins[1].version;
    writeFileSync(join(repo, MARKETPLACE), `${JSON.stringify(listed, null, 2)}\n`);
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /branch-shutdown declares no version in \.claude-plugin\/marketplace\.json, package\.json is 0\.4\.7/);
  });

  test('--check passes once the marketplace is written', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    bump(repo, '0.4.8');
    run(repo);

    assert.equal(run(repo, '--check').status, 0);
    for (const plugin of marketplace(repo).plugins) {
      assert.equal(plugin.version, '0.4.8');
      assert.equal(plugin.source.ref, `v${plugin.version}`);
    }
  });

  test('keeps marketplace aligned to an already-tagged release until package.json bumps to the next version', () => {
    const repo = createRepo('0.4.7');
    assert.equal(run(repo).status, 0);
    const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', env: gitEnv });
    assert.equal(git('init', '-q', '-b', 'main').status, 0);
    assert.equal(git('config', 'user.email', 't@example.com').status, 0);
    assert.equal(git('config', 'user.name', 'Test').status, 0);
    assert.equal(git('add', '.').status, 0);
    assert.equal(git('commit', '-q', '-m', 'release v0.4.7').status, 0);
    assert.equal(git('tag', 'v0.4.7').status, 0);

    // Move/add/remove skills on a branch while package.json is still at already-released 0.4.7.
    rmSync(join(repo, 'src/skills/sdlc/utilities/bare-clone-workflow'), { recursive: true });
    addSkill(repo, 'sdlc/workspace/bare-clone-workflow');
    addSkill(repo, 'sdlc/delivery/security-review');

    // Write and --check must keep v0.4.7's real installable paths rather than pointing v0.4.7 at moved/new paths.
    assert.equal(run(repo).status, 0);
    assert.equal(run(repo, '--check').status, 0);
    assert.deepEqual(
      marketplace(repo).plugins.map((p) => p.source.path),
      ['src/skills/sdlc/utilities/bare-clone-workflow', 'src/skills/branch-shutdown'],
    );

    // Once the release PR bumps package.json to untagged 0.5.0, marketplace switches to the new paths at v0.5.0.
    bump(repo, '0.5.0');
    assert.equal(run(repo).status, 0);
    assert.equal(run(repo, '--check').status, 0);
    assert.deepEqual(
      marketplace(repo).plugins.map((p) => ({ path: p.source.path, ref: p.source.ref })),
      [
        { path: 'src/skills/sdlc/workspace/bare-clone-workflow', ref: 'v0.5.0' },
        { path: 'src/skills/branch-shutdown', ref: 'v0.5.0' },
        { path: 'src/skills/sdlc/delivery/security-review', ref: 'v0.5.0' },
      ],
    );
  });

  test('with pending changesets and no git tag available, keeps released marketplace intact until release', () => {
    const repo = createRepo('0.4.7');
    assert.equal(run(repo).status, 0);
    const released = read(repo, MARKETPLACE);
    mkdirSync(join(repo, '.changeset'), { recursive: true });
    writeFileSync(join(repo, '.changeset/move.md'), '---\n"katana-sdlc-skills": minor\n---\n\nMove skills.\n');
    addSkill(repo, 'sdlc/delivery/security-review');

    assert.equal(run(repo).status, 0);
    assert.equal(read(repo, MARKETPLACE), released);
    assert.equal(run(repo, '--check').status, 0);

    // Bumping version fails --check and refreshes in write mode even if a changeset file remains.
    bump(repo, '0.5.0');
    assert.equal(run(repo, '--check').status, 1);
    assert.equal(run(repo).status, 0);
    assert.equal(run(repo, '--check').status, 0);
    assert.deepEqual(
      marketplace(repo).plugins.map((p) => p.source.ref),
      ['v0.5.0', 'v0.5.0', 'v0.5.0'],
    );
  });
});

const ONE_LINE_EXAMPLE = `Without a marketplace:

\`\`\`bash
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.4.6"
apm install "mattpocock/skills/skills/engineering/grilling#v1.3.2"
\`\`\`

Tag #v0.4.6 was the last before the marketplace.
`;

describe('sync-apm-version one-line install examples', () => {
  test('a release moves this repo\'s #v and @v pins, and never another repo\'s or prose', () => {
    const repo = createRepo('0.4.7');
    writeFileSync(
      join(repo, 'AGENTS.md'),
      ONE_LINE_EXAMPLE + '\nsource: github.com:Meito-ai/katana-sdlc-skills@v0.4.6\nsource: github.com:mattpocock/skills@v1.3.2\n',
    );
    assert.equal(run(repo).status, 0);

    const agents = read(repo, 'AGENTS.md');
    assert.match(agents, /apm install "Meito-ai\/katana-sdlc-skills\/src\/skills\/setup-katana-skills#v0\.4\.7"/);
    assert.match(agents, /source: github\.com:Meito-ai\/katana-sdlc-skills@v0\.4\.7/);
    assert.match(agents, /source: github\.com:mattpocock\/skills@v1\.3\.2/);
    assert.match(agents, /apm install "mattpocock\/skills\/skills\/engineering\/grilling#v1\.3\.2"/);
    assert.match(agents, /Tag #v0\.4\.6 was the last/);
  });

  test('--check reports a stale #v pin with its line and writes nothing', () => {
    const repo = createRepo('0.4.7');
    run(repo);
    writeFileSync(join(repo, 'AGENTS.md'), ONE_LINE_EXAMPLE);
    const result = run(repo, '--check');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /AGENTS\.md:4 reads "apm install "Meito-ai\/katana-sdlc-skills\/src\/skills\/setup-katana-skills#v0\.4\.6""/);
    assert.equal(read(repo, 'AGENTS.md'), ONE_LINE_EXAMPLE);
  });
});

test('checks marketplace URL, path and ref examples without repinning unrelated entries', () => {
  const repo = createRepo('0.3.0');
  run(repo);
  mkdirSync(join(repo, 'docs'));
  const example = [
    '    - git: https://github.com/Meito-ai/katana-sdlc-skills',
    '      path: src/skills/setup-katana-skills',
    '      ref: v0.0.1',
    '    - git: https://github.com/Meito-ai/katana-sdlc-skills-extra',
    '      path: src/skills/other',
    '      ref: v0.0.1',
  ].join('\n');
  writeFileSync(join(repo, 'docs/setup.md'), example);
  const result = run(repo, '--check');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /docs\/setup.md:3/);
  assert.equal(run(repo).status, 0);
  assert.equal(read(repo, 'docs/setup.md'), example.replace('v0.0.1', 'v0.3.0'));
  assert.equal(run(repo, '--check').status, 0);
});
