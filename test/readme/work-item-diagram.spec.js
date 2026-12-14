import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// MEI-303 AC10: the README shows one work item across repos, drawn by the shared diagram renderer
// from docs/diagrams/workflows.json: scope, a build and check per target, integrated verification and
// review, the combined outcome, and the linked PRs with the home's only when its map changed.

const readme = readFileSync('README.md', 'utf8');
const view = JSON.parse(readFileSync('docs/diagrams/workflows.json', 'utf8'))['work-item'];
const svg = readFileSync('docs/diagrams/work-item.svg', 'utf8');

/** Every step of the view, top to bottom, as `action · caption`. */
const steps = () =>
  view.panels.flatMap(({ bounds: [, top], steps: panelSteps }) =>
    panelSteps.map(([x, y, , , action, caption]) => ({ y: top + y, x, text: `${action} · ${caption}` })),
  ).sort((a, b) => a.y - b.y || a.x - b.x).map(({ text }) => text);

test('the README embeds the rendered work item diagram with a text alternative', () => {
  const embed = /!\[([^\]]+)\]\(\.\/docs\/diagrams\/work-item\.svg\)/.exec(readme);
  assert.ok(embed, 'README embeds docs/diagrams/work-item.svg');
  assert.match(embed[1], /home repo PR only when the map changed/i);
});

test('the view runs from target selection through integrated verification and review to conditional home publication', () => {
  const order = steps();
  const at = (pattern) => {
    const index = order.findIndex((text) => pattern.test(text));
    assert.notEqual(index, -1, `no step matches ${pattern}: ${order.join(' | ')}`);
    return index;
  };
  const scope = at(/resolve-workspace/);
  const build = at(/Build/);
  const checks = at(/own checks/);
  const integrated = at(/Integrated E2E/);
  const review = at(/^Review/);
  const outcome = at(/Blocker\?/);
  const home = at(/^Home PR · If the map changed$/);
  assert.ok(scope < build && build < checks && checks < integrated && integrated < review && review < outcome && outcome < home);
  assert.equal(order.filter((text) => / PR · /.test(text)).length, 3, 'two target PRs and the conditional home PR');
});

test('the SVG is the renderer output for the view, with its title and summary', () => {
  assert.ok(svg.includes(`<title id="title">${view.title}</title>`));
  assert.match(svg, /<desc id="summary">[^<]+<\/desc>/);
});
