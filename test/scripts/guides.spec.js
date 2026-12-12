import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkLinks } from '../../scripts/guides.js';

test('checks local links, image paths and section fragments across the README and guides', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'guides-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'README.md'), [
    '# Katana', '[setup](./docs/setup.md#pick-skills)', '[guide](docs/missing.md)',
    '<img src="bad.svg">', '![image](https://example.org/image)', '[missing](#absent)',
    '```md', '[example](ignored)', '```',
  ].join('\n'));
  writeFileSync(join(root, 'docs/setup.md'), '## Pick `skills`\n[back](../README.md#katana)\n![lost](gone.svg)');
  writeFileSync(join(root, 'docs/atomic-skills.md'), '## [`draft-spec`](../README.md)\n<!-- stamp: abc -->');
  writeFileSync(join(root, 'docs/orchestration.md'), '[contract](atomic-skills.md#draft-spec)');
  const errors = checkLinks(root);
  assert.equal(errors.length, 4, errors.join('\n'));
  for (const link of ['docs/missing.md', 'bad.svg', '#absent', 'gone.svg']) {
    assert.ok(errors.some(line => line.includes(link) && /\.md:\d+/.test(line)), link);
  }
});
