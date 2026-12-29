import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { frontmatterOf, parseApmDependencies, sectionOf } from '../../scripts/sync-readme.js';
export { frontmatterOf, sectionOf };

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const SKILLS_ROOT = join(REPO_ROOT, 'src/skills');

/**
 * Recursively discovers every published skill directory under `root` (any directory holding `SKILL.md`),
 * sorted by `relPath` (always relative to `SKILLS_ROOT`, POSIX-separated). Zero hardcoded skill lists.
 */
export function discoverSkills(root = SKILLS_ROOT) {
  if (!existsSync(root)) return [];
  const out = [];
  for (const entry of readdirSync(root).sort()) {
    if (entry.startsWith('.')) continue;
    const dir = join(root, entry);
    if (!statSync(dir).isDirectory()) continue;
    if (existsSync(join(dir, 'SKILL.md'))) {
      const relPath = relative(SKILLS_ROOT, dir).split(sep).join('/');
      out.push({ name: entry, relPath, dir });
    } else {
      out.push(...discoverSkills(dir));
    }
  }
  return out;
}

/** Every `.md` file inside a skill directory (excluding `LICENSE*`), with `{ file, text }`. */
export function skillMarkdownFiles(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((file) => file.endsWith('.md') && !file.startsWith('LICENSE'))
    .sort()
    .map((file) => ({
      file: file.split('\\').join('/'),
      text: readFileSync(join(dir, file), 'utf8'),
    }));
}

/** Markdown body with any leading YAML frontmatter stripped. */
export function stripFrontmatter(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

/** Extracts `Map<repo, Set<skillPath>>` for every `git: <repo>` entry with a `skills:` list in an `apm.yml`. */
export function parseUpstreamSkillSelections(apmYml) {
  const selections = new Map();
  for (const dep of parseApmDependencies(apmYml, { sections: ['dependencies', 'devDependencies'] })) {
    if (!dep.skills.length) continue;
    if (!selections.has(dep.git)) selections.set(dep.git, new Set());
    for (const rel of dep.skills) selections.get(dep.git).add(rel);
  }
  return selections;
}

export { posix };
