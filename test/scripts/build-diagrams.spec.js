import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const build = fileURLToPath(new URL('../../scripts/build-diagrams.js', import.meta.url));
const run = (cwd, ...args) => spawnSync(process.execPath, [build, ...args], { cwd, encoding: 'utf8' });

function fixture(t) {
  const repo = mkdtempSync(join(tmpdir(), 'katana-diagrams-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  cpSync('docs/diagrams/workflows.json', join(repo, 'docs/diagrams/workflows.json'));
  cpSync('src/skills/sdlc', join(repo, 'src/skills/sdlc'), { recursive: true });
  return repo;
}

test('builds five inline diagrams and a full map with text alternatives and dark palettes', (t) => {
  const repo = fixture(t);
  const result = run(repo);
  assert.equal(result.status, 0, result.stderr);
  for (const name of ['lifecycle', 'models', 'intake', 'implementation', 'work-item', 'map']) {
    const svg = readFileSync(join(repo, 'docs/diagrams', name + '.svg'), 'utf8');
    assert.match(svg, /<title[^>]*>[^<]+<\/title>/);
    assert.match(svg, /<desc[^>]*>[^<]+<\/desc>/);
    assert.match(svg, /prefers-color-scheme:\s*dark/);
  }
});

test('--check names stale and missing SVGs without writing, and a repeat build is identical', (t) => {
  const repo = fixture(t);
  const missing = run(repo, '--check');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /lifecycle\.svg/);
  assert.equal(run(repo).status, 0);
  const path = join(repo, 'docs/diagrams/map.svg');
  const fresh = readFileSync(path, 'utf8');
  writeFileSync(path, 'stale');
  const stale = run(repo, '--check');
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /map\.svg/);
  assert.equal(readFileSync(path, 'utf8'), 'stale');
  assert.equal(run(repo).status, 0);
  assert.equal(readFileSync(path, 'utf8'), fresh);
  assert.equal(run(repo, '--check').status, 0);
});

test('requires every SDLC skill as a visible map step or lane, even if its name occurs in prose', (t) => {
  const repo = fixture(t);
  const skill = join(repo, 'src/skills/sdlc/planning/extra-step');
  mkdirSync(skill);
  writeFileSync(join(skill, 'SKILL.md'), '---\nname: extra-step\n---\n');
  const path = join(repo, 'docs/diagrams/workflows.json');
  const source = JSON.parse(readFileSync(path, 'utf8'));
  source.map.summary += ' extra-step';
  writeFileSync(path, JSON.stringify(source));
  const result = run(repo, '--check');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /extra-step/);
  assert.match(result.stderr, /workflows\.json/);
});
