#!/usr/bin/env node
/**
 * Keeps every apm.yml's `version:` in step with package.json's: the root one,
 * and the per-skill ones under src/skills/ (a skill that declares upstream
 * dependencies carries its own manifest, since a subpath install reads that
 * file rather than the root's).
 *
 * package.json is the source of truth because changesets owns it. apm.yml needs
 * the same number because apm mandates a semver `version:` and consumers pin
 * this repo by the matching git tag.
 *
 * It also keeps the install examples that pin this repo (README.md, the guides, AGENTS.md, docs/contributing/,
 * the skills' Markdown) on the version being released.
 *
 * And it writes the apm marketplace, .claude-plugin/marketplace.json: one entry
 * per published skill, pinned to the tag being released.
 *
 * Run with --check to verify instead of write (used in CI).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { guides } from "./guides.js";
import { findSkills, frontmatterOf } from "./sync-readme.js";

const CHECK = process.argv.includes("--check");
const SKILLS_ROOT = "src/skills";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`package.json version "${version}" is not a bare semver.`);
  console.error("apm rejects anything else, so prereleases need a manual decision.");
  process.exit(1);
}

/** Every apm.yml under dir, at any depth. */
function findManifests(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return findManifests(full);
    return entry === "apm.yml" ? [full] : [];
  });
}

// Only the top-level `version:` key. Anchored to column 0 so a `version:`
// nested under a dependency is never touched.
const RE = /^version:[ \t]*["']?([^"'\s#]+)["']?[ \t]*$/m;
let drifted = false;

for (const manifest of ["apm.yml", ...findManifests(SKILLS_ROOT)]) {
  const source = readFileSync(manifest, "utf8");
  const found = source.match(RE);

  if (!found) {
    console.error(`No top-level "version:" key found in ${manifest}.`);
    process.exit(1);
  }

  if (found[1] === version) {
    console.log(`✓ ${manifest} version ${version} matches package.json`);
  } else if (CHECK) {
    console.error(`✗ version drift: package.json is ${version}, ${manifest} is ${found[1]}.`);
    drifted = true;
  } else {
    writeFileSync(manifest, source.replace(RE, `version: ${version}`));
    console.log(`✓ ${manifest} version ${found[1]} -> ${version}`);
  }
}

// Install examples that pin this repo: the `ref:` line of each
// `git: <owner>/<name>/...` entry in README.md, the guides, AGENTS.md and the Markdown
// under src/skills/. An exact tag follows every release; a caret range only
// the minor, because `^X.Y.0` already admits every patch.
const repo = JSON.parse(readFileSync("package.json", "utf8"))
  .repository?.url?.match(/github\.com[/:]([^/]+\/[^/.]+)/)?.[1];
if (!repo) {
  console.error(`package.json has no GitHub repository.url to find this repo's install examples by.`);
  process.exit(1);
}

// The apm marketplace consumers register with `apm marketplace add <repo>`:
// one entry per folder under src/skills/ holding a SKILL.md, named by its
// frontmatter `name:`. No sha: v* tags are immutable, and the Version PR
// writes this file before its tag exists. Each entry declares `version:`
// because apm keys its ref-swap pin on (plugin, version): without it, every
// release moves the ref under the same key and apm refuses the install.
const MARKETPLACE = ".claude-plugin/marketplace.json";
const [owner] = repo.split("/");

/** A top-level frontmatter scalar, without the quotes around it. */
const field = (frontmatter, key) =>
  frontmatter.match(new RegExp(`^${key}:[ \\t]*(["']?)(.*?)\\1[ \\t]*$`, "m"))?.[2];

function gitOut(...args) {
  const res = spawnSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return res.status === 0 ? res.stdout : null;
}

function findSkillsAtTag(tag) {
  if (gitOut("rev-parse", "--verify", "--quiet", `refs/tags/${tag}`) === null) return null;
  const out = gitOut("ls-tree", "-r", "--name-only", tag, "--", SKILLS_ROOT);
  if (out === null) return null;
  const dirs = out
    .split(/\r?\n/)
    .filter((f) => f.endsWith("/SKILL.md"))
    .map((f) => f.slice(0, -"/SKILL.md".length))
    .filter((dir) => !dir.slice(SKILLS_ROOT.length + 1).split("/").some((seg) => seg.startsWith(".")))
    .sort();
  const top = [];
  for (const dir of dirs) {
    if (!top.some((parent) => dir.startsWith(`${parent}/`))) top.push(dir);
  }
  return top.map((dir) => ({ dir, skillMd: gitOut("show", `${tag}:${dir}/SKILL.md`) ?? "" }));
}

function hasPendingChangesets() {
  if (!existsSync(".changeset")) return false;
  return readdirSync(".changeset").some((f) => f.endsWith(".md") && f !== "README.md");
}

function buildPlugins(entries) {
  return entries
    .map(({ dir, skillMd }) => {
      const frontmatter = frontmatterOf(skillMd);
      const name = field(frontmatter, "name");
      if (!name) {
        console.error(`${dir}/SKILL.md has no frontmatter "name:" to list it in the marketplace by.`);
        process.exit(1);
      }
      // What `apm marketplace browse` shows beside the name.
      const description = field(frontmatter, "description");
      return {
        name,
        ...(description && { description }),
        version,
        source: { source: "git-subdir", url: repo, path: dir, ref: `v${version}` },
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Keep .claude-plugin/marketplace.json aligned with the tagged release tree whenever v<version>
// is already tagged (or pending changesets signal unreleased changes on top of v<version>), so
// consumers installing from main before the next release never resolve paths absent from v<version>.
const taggedSkills = findSkillsAtTag(`v${version}`);
const deferToReleasedMarketplace =
  taggedSkills === null && hasPendingChangesets() && existsSync(MARKETPLACE);

if (deferToReleasedMarketplace) {
  let listed = null;
  try {
    const parsed = JSON.parse(readFileSync(MARKETPLACE, "utf8"));
    if (Array.isArray(parsed.plugins) && parsed.plugins.length > 0) listed = parsed.plugins;
  } catch {}
  if (!listed) {
    console.error(`✗ ${MARKETPLACE} is unparseable or empty.`);
    drifted = true;
  } else {
    for (const { name, source } of listed.filter((plugin) => plugin.source?.ref !== `v${version}`)) {
      console.error(`✗ ${name} pins ${source?.ref} in ${MARKETPLACE}, package.json is ${version}.`);
      drifted = true;
    }
    for (const plugin of listed.filter((plugin) => plugin.version !== version)) {
      const declared = plugin.version === undefined ? "no version" : `version ${plugin.version}`;
      console.error(`✗ ${plugin.name} declares ${declared} in ${MARKETPLACE}, package.json is ${version}.`);
      drifted = true;
    }
    if (!drifted && !CHECK) {
      console.log(`✓ ${MARKETPLACE} kept at released v${version} (${listed.length} skills; pending changesets will refresh on release)`);
    }
  }
} else {
  const skillEntries =
    taggedSkills ??
    findSkills(SKILLS_ROOT).map((dir) => ({ dir, skillMd: readFileSync(join(dir, "SKILL.md"), "utf8") }));
  const sourceLabel = taggedSkills ? `tag v${version}` : `${SKILLS_ROOT}/`;
  const plugins = buildPlugins(skillEntries);

  const marketplace = `${JSON.stringify(
    { name: "katana", owner: { name: owner, url: `https://github.com/${owner}` }, plugins },
    null,
    2
  )}\n`;

  if (CHECK) {
    const committed = existsSync(MARKETPLACE) ? readFileSync(MARKETPLACE, "utf8") : null;
    let listed = [];
    try {
      listed = JSON.parse(committed ?? "{}").plugins ?? [];
    } catch {
      // Unparseable: reported as stale below.
    }
    const listedNames = new Set(listed.map((plugin) => plugin.name));
    const skillNames = new Set(plugins.map((plugin) => plugin.name));

    if (committed === null) {
      console.error(`✗ ${MARKETPLACE} is missing.`);
      drifted = true;
    } else if (committed !== marketplace) {
      for (const { name } of plugins.filter((plugin) => !listedNames.has(plugin.name))) {
        console.error(`✗ ${name} has no entry in ${MARKETPLACE}.`);
      }
      for (const { name } of listed.filter((plugin) => !skillNames.has(plugin.name))) {
        console.error(`✗ ${MARKETPLACE} lists ${name}, which is no skill under ${sourceLabel}.`);
      }
      for (const { name, source } of listed.filter((plugin) => plugin.source?.ref !== `v${version}`)) {
        console.error(`✗ ${name} pins ${source?.ref} in ${MARKETPLACE}, package.json is ${version}.`);
      }
      for (const plugin of listed.filter((plugin) => plugin.version !== version)) {
        const declared = plugin.version === undefined ? "no version" : `version ${plugin.version}`;
        console.error(`✗ ${plugin.name} declares ${declared} in ${MARKETPLACE}, package.json is ${version}.`);
      }
      console.error(`✗ ${MARKETPLACE} is stale: it differs from what package.json ${version} and ${sourceLabel} give.`);
      drifted = true;
    }
  } else {
    mkdirSync(dirname(MARKETPLACE), { recursive: true });
    writeFileSync(MARKETPLACE, marketplace);
    console.log(`✓ ${MARKETPLACE} lists ${plugins.length} skills at v${version} (from ${sourceLabel})`);
  }
}

const [major, minor] = version.split(".");
const escapedRepo = repo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ownEntry = new RegExp(`^\\s*(?:-\\s+)?git:\\s*["']?(?:https://github\\.com/)?${escapedRepo}(?:[/"'\\s]|$)`);
// The one-line form (`apm install "<repo>/<subpath>#vX.Y.Z"`) and Warp skill references
// (`github.com:<repo>@vX.Y.Z`): only this repo's pin moves, wherever on the line it sits.
const ownOneLine = new RegExp(`(?<![\\w./-])(${escapedRepo}(?:/[^\\s"'#@]*)?)([#@])v\\d+\\.\\d+\\.\\d+\\b`, "g");

/** Every .md file under dir, at any depth. */
function findMarkdown(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return findMarkdown(full);
    return entry.endsWith(".md") ? [full] : [];
  });
}

const contributing = existsSync("docs/contributing") ? findMarkdown("docs/contributing") : [];
for (const doc of [...guides, "AGENTS.md", ...contributing, ...findMarkdown(SKILLS_ROOT)].filter((f) => existsSync(f))) {
  const lines = readFileSync(doc, "utf8").split("\n");
  let ownDependency = false;
  let changed = false;

  lines.forEach((line, i) => {
    let pinned = line.replace(ownOneLine, `$1$2v${version}`);
    if (/^\s*ref:/.test(line) && ownDependency) {
      pinned = pinned
        .replace(/\bv\d+\.\d+\.\d+\b/g, `v${version}`)
        .replace(/\^\d+\.\d+\.\d+\b/g, `^${major}.${minor}.0`);
    }
    if (pinned !== line) {
      if (CHECK) {
        console.error(`✗ pin drift: ${doc}:${i + 1} reads "${line.trim()}", package.json is ${version}.`);
        drifted = true;
      } else {
        lines[i] = pinned;
        changed = true;
        console.log(`✓ ${doc}:${i + 1} -> "${pinned.trim()}"`);
      }
    }
    // Marketplace entries put the skill path between the repository URL and ref.
    if (line.trim() && !/^\s*(?:path:|#)/.test(line)) ownDependency = ownEntry.test(line);
  });

  if (changed) writeFileSync(doc, lines.join("\n"));
}

if (drifted) {
  console.error(`  Run: npm run version   (or: node scripts/sync-apm-version.js)`);
  process.exit(1);
}
