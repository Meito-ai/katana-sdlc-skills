import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export { frontmatterOf, sectionOf } from '../../scripts/sync-readme.js';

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

/**
 * Extracts `Map<repo, Set<skillPath>>` for every `git: <repo>` entry with a `skills:` list in an
 * `apm.yml`, stripping `#` comments first so comments inside a `skills:` block never truncate matches.
 */
export function parseUpstreamSkillSelections(apmYml) {
  const withoutComments = apmYml
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, ''))
    .filter((line) => line.trim() !== '')
    .join('\n');

  const selections = new Map();
  for (const [, repo, skillsBlock] of withoutComments.matchAll(
    /^\s*-\s*git:\s*["']?([^\s"']+)["']?\s*\n(?:[ \t]+(?!skills:).+\n)*?[ \t]+skills:\s*\n((?:[ \t]+-\s*\S+[ \t]*\n?)+)/gm,
  )) {
    if (!selections.has(repo)) selections.set(repo, new Set());
    for (const [, path] of skillsBlock.matchAll(/-\s*["']?([^\s"']+)["']?/g)) {
      selections.get(repo).add(path);
    }
  }
  return selections;
}

export { posix };
