import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** YAML frontmatter text (without `---` fences), or `''` if absent. */
export function frontmatterOf(markdown) {
  return markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
}

/** Markdown body with any leading YAML frontmatter stripped. */
export function stripFrontmatter(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

/**
 * Body of the `<hashes> <title>` section (ignoring headings inside fenced code blocks),
 * up to the next heading of the same or higher level, or `undefined` if absent.
 */
export function sectionOf(markdown, title, level = 2) {
  const lines = markdown.split(/\r?\n/);
  const hashes = '#'.repeat(level);
  const startPattern = new RegExp(`^${hashes} ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*$`);
  const stopPattern = new RegExp(`^#{1,${level}} `);

  let fenced = false;
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*(```|~~~)/.test(lines[i])) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (start === -1) {
      if (startPattern.test(lines[i])) start = i + 1;
    } else if (stopPattern.test(lines[i])) {
      return lines.slice(start, i).join('\n');
    }
  }
  return start === -1 ? undefined : lines.slice(start).join('\n');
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
