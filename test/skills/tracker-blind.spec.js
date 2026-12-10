import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, discoverSkills, skillMarkdownFiles } from '../helpers/skills.js';

// Every SDLC skill except the tracker adapter library itself (identified dynamically by holding
// a `trackers/` directory) must be tracker-blind: no concrete tracker names or tracker CLI/MCP tools.
// Code-host commands (`gh pr`, `glab mr`) stay allowed: the code host is not the tracker.

const SDLC_ROOT = join(SKILLS_ROOT, 'sdlc');
const ALL_SDLC = discoverSkills(SDLC_ROOT);
const ADAPTER_SKILLS = ALL_SDLC.filter(({ dir }) => existsSync(join(dir, 'trackers')));
const TRACKER_BLIND_SKILLS = ALL_SDLC.filter(({ dir }) => !existsSync(join(dir, 'trackers')));

const TRACKER_NAMES = [
  /\bsave_(issue|document|comment|issue_label)\b/,
  /\b(get|list)_(issue|document|issues|comments|issue_labels)\b/,
  /\bgh (issue|label|search issues)\b/,
  /\bglab (issue|api|label|work-items)\b/,
  /\bacli\b/,
  /\bLinear\b/,
  /\bJira\b/,
  /GitHub [Ii]ssues?\b/,
];

describe('all SDLC skills outside the tracker adapter library are tracker-blind', () => {
  test('dynamically discovers the tracker adapter library and non-adapter SDLC skills', () => {
    assert.ok(ADAPTER_SKILLS.length === 1, `expected 1 tracker adapter skill, found ${ADAPTER_SKILLS.length}`);
    assert.ok(TRACKER_BLIND_SKILLS.length > 0, 'no tracker-blind SDLC skills discovered');
  });

  test('no non-adapter SDLC skill names a concrete tracker or tracker tool', () => {
    const offenders = TRACKER_BLIND_SKILLS.flatMap(({ relPath, dir }) =>
      skillMarkdownFiles(dir).flatMap(({ file, text }) =>
        text.split('\n').flatMap((line, index) =>
          TRACKER_NAMES.filter((pattern) => pattern.test(line)).map(
            (pattern) => `${relPath}/${file}:${index + 1} ${pattern}`,
          ),
        ),
      ),
    );
    assert.deepEqual(offenders, []);
  });

  test('no SDLC skill declares the tracker adapter in its own apm.yml', () => {
    const adapterNames = ADAPTER_SKILLS.map(({ name }) => name);
    for (const { relPath, dir } of TRACKER_BLIND_SKILLS) {
      const apmPath = join(dir, 'apm.yml');
      if (!existsSync(apmPath)) continue;
      const manifest = readFileSync(apmPath, 'utf8');
      for (const adapter of adapterNames) {
        assert.ok(!manifest.includes(adapter), `${relPath}/apm.yml declares ${adapter}`);
      }
    }
  });
});
