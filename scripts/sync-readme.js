#!/usr/bin/env node
/**
 * Keeps the README's skill entries and SDLC flow diagram in step with src/skills/. The prose is
 * written by an agent, not generated here: this script only finds what an agent must (re)write, and
 * stamps entries once it has.
 *
 * A skill is described in exactly one place, by its kind:
 *   - the flows outline, for a skill under src/skills/sdlc/flows/;
 *   - the SDLC adapters and utilities list, for a skill under src/skills/sdlc/adapters/ or src/skills/sdlc/utilities/;
 *   - the atomic contract table, for a skill under src/skills/sdlc/atomic/;
 *   - the "Other skills" list, for every other skill.
 * Each place sits between its own markers, and each entry opens with the skill's linked name and a
 * stamp: "- **[`name`](./src/skills/<path>)** <!-- stamp: <hex> --> ..." in a list, or
 * "| [`name`](./src/skills/<path>) <!-- stamp: <hex> --> | ..." in a table.
 *
 * Checks:
 *
 *  1. Every skill has an entry in its place, and every entry links to a skill that belongs there.
 *     No skill has two.
 *  2. Every entry's stamp matches its skill. The stamp hashes what changes when a skill's
 *     capability, contract or install line changes: the frontmatter `description:`, the
 *     `dependencies:` of the skill's own apm.yml, and (when present) its `## Inputs`,
 *     `## Outputs` and `## Results` sections. Not `version:`, which every release bumps.
 *  3. Every skill under src/skills/sdlc/ appears in the flow diagram.
 *
 * Run with --stamp to write the current stamps into the entries that exist (after they have been
 * rewritten, or judged still accurate). Without it, checks only (used in CI and by the Stop hook,
 * scripts/readme-stop-hook.js).
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const SKILLS_ROOT = "src/skills";
export const SDLC_ROOT = "src/skills/sdlc";
export const ATOMIC_ROOT = "src/skills/sdlc/atomic";
export const FLOWS_ROOT = "src/skills/sdlc/flows";
export const ADAPTERS_ROOT = "src/skills/sdlc/adapters";
export const UTILITIES_ROOT = "src/skills/sdlc/utilities";
export const FLOWS_START = "<!-- flows:start -->";
export const FLOWS_END = "<!-- flows:end -->";
export const SUPPORT_START = "<!-- sdlc-support:start -->";
export const SUPPORT_END = "<!-- sdlc-support:end -->";
export const OTHER_START = "<!-- other-skills:start -->";
export const OTHER_END = "<!-- other-skills:end -->";
export const FLOW_START = "<!-- sdlc-flow:start -->";
export const FLOW_END = "<!-- sdlc-flow:end -->";
export const CONTRACTS_START = "<!-- atomic-contracts:start -->";
export const CONTRACTS_END = "<!-- atomic-contracts:end -->";

// An entry opens a list item, "- **[`name`](./src/skills/<path>)** <!-- stamp: <hex> --> ...", or a
// table row, "| [`name`](./src/skills/<path>) <!-- stamp: <hex> --> | ...". The match ends after the stamp.
const ENTRY = /^(?:-[ \t]+\*\*|\|[ \t]*)\[`([^`]+)`\]\(\.\/(src\/skills\/[^)\s]+?)\/?\)(?:\*\*)?(?:[ \t]*<!--\s*stamp:\s*([^\s>]*)\s*-->)?/;
const STAMP = /[ \t]*<!--\s*stamp:[^>]*-->/;

// Where each kind of skill is described. `owns` takes a skill's repo-relative path.
const PLACES = [
  { start: FLOWS_START, end: FLOWS_END, label: "flows outline", owns: (path) => path.startsWith(`${FLOWS_ROOT}/`) },
  {
    start: SUPPORT_START,
    end: SUPPORT_END,
    label: "SDLC adapters and utilities list",
    owns: (path) => path.startsWith(`${ADAPTERS_ROOT}/`) || path.startsWith(`${UTILITIES_ROOT}/`),
  },
  { start: CONTRACTS_START, end: CONTRACTS_END, label: "atomic contract table", owns: (path) => path.startsWith(`${ATOMIC_ROOT}/`) },
  { start: OTHER_START, end: OTHER_END, label: "Other skills list", owns: () => true },
];

/** The place a skill is described in: the first whose `owns` takes it. */
const placeOf = (path) => PLACES.find((place) => place.owns(path));

/** Every directory at any depth under root that contains a SKILL.md, as repo-relative posix paths. */
export function findSkills(root = SKILLS_ROOT) {
  if (!existsSync(root)) return [];
  const out = [];
  for (const entry of readdirSync(root)) {
    if (entry.startsWith(".")) continue;
    const full = join(root, entry);
    if (!statSync(full).isDirectory()) continue;
    if (existsSync(join(full, "SKILL.md"))) out.push(relative(".", full).split(sep).join("/"));
    else out.push(...findSkills(full));
  }
  return out.sort();
}

/** A SKILL.md's frontmatter block, without its `---` fences ("" when it has none). */
export function frontmatterOf(skillMd) {
  return skillMd.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
}

/** Body of a `<hashes> <title>` section (ignoring headings inside fenced code blocks), or `undefined`. */
export function sectionOf(markdown, title, level = 2) {
  const lines = markdown.split(/\r?\n/);
  const hashes = "#".repeat(level);
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startPattern = new RegExp(`^${hashes} ${escaped}[ \\t]*$`);
  const stopPattern = new RegExp(`^#{1,${level}} `);
  let fence = null;
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const fenceMatch = lines[i].match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!fence) fence = { char: fenceMatch[1][0], len: fenceMatch[1].length };
      else if (fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.len && /^\s*(`+|~+)\s*$/.test(lines[i])) {
        fence = null;
      }
      continue;
    }
    if (fence) continue;
    if (start === -1) {
      if (startPattern.test(lines[i])) start = i + 1;
    } else if (stopPattern.test(lines[i])) {
      return lines.slice(start, i).join("\n");
    }
  }
  return start === -1 ? undefined : lines.slice(start).join("\n");
}

/** Normalized `## Inputs`, `## Outputs`, and `## Results` sections for hashing, or `""` if none exist. */
export function contractOf(skillMd) {
  const body = skillMd.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return ["Inputs", "Outputs", "Results"]
    .map((title) => {
      const text = sectionOf(body, title);
      if (text === undefined) return "";
      const normalized = text
        .split("\n")
        .map((line) => line.trimEnd())
        .join("\n")
        .trim();
      return `## ${title}\n${normalized}`;
    })
    .filter(Boolean)
    .join("\n\n");
}

/** The hash an entry is stamped with, from a skill's SKILL.md text and its apm.yml text (or null). */
export function skillHash(skillMd, apmYml) {
  const frontmatter = frontmatterOf(skillMd);
  const description = frontmatter.match(/^description:[ \t]*(.*)$/m)?.[1].trim() ?? "";
  const contract = contractOf(skillMd);
  const payload = contract
    ? `${description}\n${dependenciesOf(apmYml ?? "")}\n${contract}`
    : `${description}\n${dependenciesOf(apmYml ?? "")}`;
  return createHash("sha256")
    .update(payload)
    .digest("hex")
    .slice(0, 12);
}

/** The top-level `dependencies:` key and everything nested under it, without comments or blank lines. */
function dependenciesOf(apmYml) {
  const out = [];
  let inside = false;
  for (const line of apmYml.split("\n")) {
    if (/^\s*#/.test(line)) continue;
    if (/^\S/.test(line)) inside = /^dependencies:/.test(line);
    const kept = line.replace(/\s+#.*$/, "").trimEnd();
    if (inside && kept) out.push(kept);
  }
  return out.join("\n");
}

function readSkill(path) {
  const apm = join(path, "apm.yml");
  return skillHash(readFileSync(join(path, "SKILL.md"), "utf8"), existsSync(apm) ? readFileSync(apm, "utf8") : null);
}

/** A skill's name: the last segment of its path. */
const nameOf = (path) => path.split("/").pop();

function section(readme, start, end) {
  const from = readme.indexOf(start);
  const to = readme.indexOf(end);
  return from >= 0 && to > from ? { from: from + start.length, to } : null;
}

/** The entries between a place's markers: one per line that opens with a linked skill name. */
function entriesIn(readme, place) {
  const bounds = section(readme, place.start, place.end);
  if (!bounds) return null;
  const entries = [];
  for (const line of readme.slice(bounds.from, bounds.to).split("\n")) {
    const entry = line.match(ENTRY);
    if (entry) entries.push({ name: entry[1], path: entry[2], stamp: entry[3] });
  }
  return entries;
}

/**
 * Compares a README against the skills. `skills` maps each skill path to its
 * hash. Returns the problems, grouped so a caller can phrase each kind.
 */
export function checkReadme(readme, skills) {
  const problems = { markers: [], missing: [], orphaned: [], duplicate: [], unstamped: [], stale: [], notInFlow: [] };

  const flow = section(readme, FLOW_START, FLOW_END);
  if (!flow) problems.markers.push(`${FLOW_START} … ${FLOW_END}`);

  for (const place of PLACES) {
    const entries = entriesIn(readme, place);
    if (!entries) {
      problems.markers.push(`${place.start} … ${place.end}`);
      continue;
    }
    const here = new Map();
    for (const entry of entries) {
      const fits = entry.path in skills && placeOf(entry.path) === place && entry.name === nameOf(entry.path);
      if (!fits) problems.orphaned.push(entry.path);
      else if (here.has(entry.path)) problems.duplicate.push(entry.path);
      else here.set(entry.path, entry);
    }
    for (const [path, hash] of Object.entries(skills)) {
      if (placeOf(path) !== place) continue;
      const entry = here.get(path);
      if (!entry) problems.missing.push(path);
      else if (!entry.stamp) problems.unstamped.push(path);
      else if (entry.stamp !== hash) problems.stale.push(path);
    }
  }
  if (flow) {
    const diagram = readme.slice(flow.from, flow.to);
    for (const path of Object.keys(skills)) {
      // Skill names are lower-case letters, digits and hyphens, so they need no escaping.
      const name = nameOf(path);
      const inFlow = new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`).test(diagram);
      if (path.startsWith(`${SDLC_ROOT}/`) && !inFlow) problems.notInFlow.push(path);
    }
  }

  return problems;
}

/** The README with every existing entry stamped with its skill's current hash. */
export function stampReadme(readme, skills) {
  let out = readme;
  for (const place of PLACES) {
    const bounds = section(out, place.start, place.end);
    if (!bounds) continue;
    const body = out
      .slice(bounds.from, bounds.to)
      .split("\n")
      .map((line) => {
        const entry = line.match(ENTRY);
        if (!entry || !(entry[2] in skills)) return line;
        const head = entry[0].replace(STAMP, "");
        const rest = line.slice(entry[0].length);
        return `${head} <!-- stamp: ${skills[entry[2]]} -->${rest && !/^\s/.test(rest) ? ` ${rest}` : rest}`;
      })
      .join("\n");
    out = out.slice(0, bounds.from) + body + out.slice(bounds.to);
  }
  return out;
}

export function hasProblems(problems) {
  return Object.values(problems).some((list) => list.length > 0);
}

/** One line per problem, each saying what to do. */
export function describe(problems) {
  const lines = [];
  for (const marker of problems.markers) lines.push(`README.md is missing the markers ${marker}.`);
  for (const path of problems.missing) lines.push(`${path}: no entry in the README's ${placeOf(path).label}. Write one.`);
  for (const path of problems.orphaned) {
    lines.push(`${path}: a README entry links to no skill of that name that belongs in its place. Fix or remove it.`);
  }
  for (const path of problems.duplicate) lines.push(`${path}: described more than once in the README. Keep one entry.`);
  for (const path of problems.unstamped) lines.push(`${path}: the README entry has no stamp. Check it against the SKILL.md.`);
  for (const path of problems.stale) {
    lines.push(`${path}: changed since its README entry was written. Rewrite the entry, or keep it if it is still accurate.`);
  }
  for (const path of problems.notInFlow) lines.push(`${path}: not in the README's SDLC flow diagram. Add it.`);
  return lines;
}

export function currentSkills() {
  return Object.fromEntries(findSkills().map((path) => [path, readSkill(path)]));
}

function main() {
  const skills = currentSkills();
  let readme = readFileSync("README.md", "utf8");

  if (process.argv.includes("--stamp")) {
    const stamped = stampReadme(readme, skills);
    if (stamped !== readme) writeFileSync("README.md", stamped);
    readme = stamped;
  }

  const problems = checkReadme(readme, skills);
  if (!hasProblems(problems)) {
    console.log(`ok README.md covers ${Object.keys(skills).length} skill(s), every entry stamped`);
    return;
  }
  console.error(`x README.md is out of step with ${SKILLS_ROOT}/:\n`);
  for (const line of describe(problems)) console.error(`  - ${line}`);
  console.error(`\n  Entry style: AGENTS.md, "README entries". Then: npm run readme:stamp`);
  process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
