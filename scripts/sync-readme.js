#!/usr/bin/env node
// The README indexes every skill. The guide adds a contract for each atomic skill.
// Only --stamp writes, after the author has reviewed both against the shipped sources.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { outsideFences } from "./guides.js";

export const SKILLS_ROOT = "src/skills";
export const SDLC_ROOT = "src/skills/sdlc";
export const ATOMIC_ROOT = "src/skills/sdlc/atomic";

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
  let start = -1;
  for (const [i, line] of outsideFences(lines).entries()) {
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

const catalog = {
  file: "README.md",
  marker: "catalog",
  stampSeparator: " ",
  entry: /^(- \*\*\[`([^`]+)`\]\(\.\/(src\/skills\/[^)\s]+)\)\*\*)(?:[ \t]*<!-- stamp: ([^\s>]+) -->)?/gm,
};
const contracts = {
  file: "docs/atomic-skills.md",
  marker: "atomic-contracts",
  stampSeparator: "\n",
  entry: /^(## \[`([^`]+)`\]\(\.\.\/(src\/skills\/[^)\s]+)\))(?:\r?\n<!-- stamp: ([^\s>]+) -->)?$/gm,
};

function readSkill(path) {
  const markdown = readFileSync(join(path, "SKILL.md"), "utf8");
  const manifest = join(path, "apm.yml");
  const apm = existsSync(manifest) ? readFileSync(manifest, "utf8") : "";
  return { path, name: path.split("/").at(-1), hash: skillHash(markdown, apm), markdown, apm };
}

// Credits and dependency declarations belong with the detailed entry. Atomic skills
// keep those details in the guide, other skills in the catalog.
function requiredCredits(markdown) {
  const metadata = frontmatterOf(markdown);
  const source = metadata.match(/^\s*adapted-from:\s*(.*)$/m)?.[1] ?? "";
  const license = metadata.match(/^\s*adapted-license:\s*(.*)$/m)?.[1] ?? "";
  const projects = [...source.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)/g)];
  const ids = [...license.matchAll(/(?:^["']?|;\s+)([\w.-]+),/g)];
  return projects.map(([, repo], index) => `${repo} (${ids[index]?.[1] ?? "missing license in SKILL.md"})`);
}

function requiredDependencies({ markdown, apm }, skills) {
  const details = new Set();
  const requirements = sectionOf(markdown, "Requirements") ?? "";
  for (const [token, name] of requirements.matchAll(/`([a-z0-9-]+)`/g)) {
    if (skills.some((skill) => skill.name === name)) details.add(token);
  }

  // The skill manifests pin an upstream repo and select skills by folder path.
  const dependencies = dependenciesOf(apm);
  for (const [, value] of dependencies.matchAll(/^\s*(?:- git:|ref:)\s*["']?([^\s"']+)/gm)) details.add("`" + value + "`");
  for (const [, path] of dependencies.matchAll(/^\s*-\s+["']?([^\s"':]+)["']?\s*$/gm)) {
    details.add("`" + path.split("/").at(-1) + "`");
  }
  return details;
}

function checkDocument(doc, skills, stamp) {
  const source = existsSync(doc.file) ? readFileSync(doc.file, "utf8") : "";
  const start = `<!-- ${doc.marker}:start -->`;
  const end = `<!-- ${doc.marker}:end -->`;
  const from = source.indexOf(start);
  const to = source.indexOf(end);
  if (from < 0 || to <= from || source.lastIndexOf(start) !== from || source.lastIndexOf(end) !== to) {
    return [`${doc.file}: expected one pair of markers ${start} … ${end}.`];
  }

  const problems = [];
  const body = source.slice(from, to);
  const entries = [...body.matchAll(doc.entry)];
  const seen = new Set();
  let cursor = 0;
  let updated = "";
  for (const [i, match] of entries.entries()) {
    const [line, head, name, path, hash] = match;
    const skill = skills.find((s) => s.path === path && s.name === name);
    if (!skill) {
      problems.push(`${doc.file}: unexpected entry for ${name} at ${path}. Check the name and link.`);
      continue;
    }
    if (seen.has(path)) problems.push(`${doc.file}: ${path} has a duplicate entry.`);
    seen.add(path);
    if (!stamp && hash !== skill.hash) problems.push(`${doc.file}: ${path} has ${hash ? "a stale stamp" : "no stamp"}.`);
    if (doc === contracts || !path.startsWith(`${ATOMIC_ROOT}/`)) {
      const content = body.slice(match.index + line.length, entries[i + 1]?.index);
      const prose = content.replaceAll("`", "").replace(/\s+/g, " ");
      for (const credit of requiredCredits(skill.markdown)) {
        if (!prose.includes(credit)) problems.push(`${doc.file}: ${name} is missing a credit. Include ${credit}.`);
      }
      for (const token of requiredDependencies(skill, skills)) {
        if (!content.includes(token)) problems.push(`${doc.file}: ${name} is missing a dependency. Include ${token}.`);
      }
    }
    updated += body.slice(cursor, match.index) + head + doc.stampSeparator + `<!-- stamp: ${skill.hash} -->`;
    cursor = match.index + line.length;
  }
  for (const { path } of skills) {
    if (!seen.has(path)) problems.push(`${doc.file}: ${path} is missing an entry. Add its linked name and description.`);
  }
  updated += body.slice(cursor);
  if (stamp && !problems.length && updated !== body) writeFileSync(doc.file, source.slice(0, from) + updated + source.slice(to));
  return problems;
}

function main() {
  const skills = findSkills().map(readSkill);
  const atomic = skills.filter(({ path }) => path.startsWith(`${ATOMIC_ROOT}/`));
  const stamp = process.argv.includes("--stamp");
  const problems = [...checkDocument(catalog, skills, stamp), ...checkDocument(contracts, atomic, stamp)];
  if (problems.length) {
    console.error(problems.join("\n"));
    console.error("Review the catalog and atomic guide against SKILL.md and apm.yml before running npm run readme:stamp.");
    process.exitCode = 1;
    return;
  }
  console.log(`ok README.md covers ${skills.length} skills and ${contracts.file} covers ${atomic.length} contracts`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
