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
  const lines = apmYml
    .split(/\r?\n/)
    .map((line) => line.replace(/(?:^|\s+)#.*$/, ''))
    .filter((line) => line.trim() !== '');

  const selections = new Map();
  let repo = null;
  let inSkills = false;
  for (const line of lines) {
    if (/^\S/.test(line)) {
      repo = null;
      inSkills = false;
      continue;
    }
    const gitMatch = line.match(/^[ \t]+-[ \t]*git:[ \t]*["']?([^\s"']+)["']?[ \t]*$/);
    if (gitMatch) {
      repo = gitMatch[1];
      inSkills = false;
      continue;
    }
    if (!repo) continue;
    if (/^[ \t]+skills:[ \t]*$/.test(line)) {
      inSkills = true;
      continue;
    }
    if (/^[ \t]+[a-zA-Z0-9_-]+:/.test(line)) {
      inSkills = false;
      continue;
    }
    if (inSkills) {
      const itemMatch = line.match(/^[ \t]+-[ \t]*["']?([^\s"']+)["']?[ \t]*$/);
      if (itemMatch) {
        if (!selections.has(repo)) selections.set(repo, new Set());
        selections.get(repo).add(itemMatch[1]);
      } else {
        inSkills = false;
      }
    }
  }
  return selections;
}

export { posix };
