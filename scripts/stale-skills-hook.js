#!/usr/bin/env node
// Warn at session start when any self-referenced skill differs from its deployed copy.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

const TARGET_DIRS = {
  claude: ".claude/skills",
  "agent-skills": ".agents/skills",
};

const stripQuotes = (s) => s.trim().replace(/^["']|["']$/g, "");

function parseTargetDirs(apmYml) {
  const lines = apmYml.split(/\r?\n/);
  const idx = lines.findIndex((line) => /^targets:[ \t]*(?:#.*)?$|^targets:[ \t]+\S/.test(line));
  if (idx === -1) return [TARGET_DIRS.claude];

  const after = lines[idx].slice("targets:".length).replace(/#.*$/, "").trim();
  const names = [];
  if (after.startsWith("[") && after.endsWith("]")) {
    for (const part of after.slice(1, -1).split(",")) {
      const name = stripQuotes(part);
      if (name) names.push(name);
    }
  } else if (after) {
    names.push(stripQuotes(after));
  } else {
    for (let i = idx + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(?:#.*)?$/.test(line)) continue;
      const match = line.match(/^\s*-\s+([^#]+?)\s*(?:#.*)?$/);
      if (match) {
        names.push(stripQuotes(match[1]));
        continue;
      }
      if (/^\S/.test(line)) break;
    }
  }

  return [...new Set(names.map((name) => TARGET_DIRS[name]).filter(Boolean))];
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base));
    else out.push(relative(base, full));
  }
  return out.sort();
}

function dirsMatch(srcDir, depDir) {
  try {
    if (!existsSync(depDir) || !statSync(depDir).isDirectory()) return false;
    const srcFiles = listFiles(srcDir);
    const depFiles = listFiles(depDir);
    if (srcFiles.length !== depFiles.length) return false;
    for (let i = 0; i < srcFiles.length; i++) {
      if (srcFiles[i] !== depFiles[i]) return false;
      const srcBytes = readFileSync(join(srcDir, srcFiles[i]));
      const depBytes = readFileSync(join(depDir, depFiles[i]));
      if (!srcBytes.equals(depBytes)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function findRepoRoot(startDir) {
  if (typeof startDir !== "string" || !startDir) return null;
  let dir = resolve(startDir);
  while (true) {
    if (existsSync(join(dir, "apm.yml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function main() {
  const raw = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
  const payload = JSON.parse(raw.trim() || "{}");
  const root =
    (typeof payload?.cwd === "string" && payload.cwd ? findRepoRoot(payload.cwd) : null) ||
    findRepoRoot(process.env.CLAUDE_PROJECT_DIR) ||
    findRepoRoot(process.cwd());
  if (!root) return;
  const apmPath = join(root, "apm.yml");

  const apmYml = readFileSync(apmPath, "utf8");
  const selfRefs = [...apmYml.matchAll(/^\s*-\s+\.\/(src\/skills\/[^\s#]+?)\/?(?:\s+#.*)?\s*$/gm)].map((m) => m[1]);
  const targetDirs = parseTargetDirs(apmYml);
  const stale = new Set();

  for (const ref of selfRefs) {
    const srcDir = join(root, ref);
    if (!existsSync(srcDir) || !statSync(srcDir).isDirectory()) continue;
    const name = basename(ref);
    for (const targetDir of targetDirs) {
      if (!dirsMatch(srcDir, join(root, targetDir, name))) {
        stale.add(name);
      }
    }
  }

  if (stale.size > 0) {
    process.stdout.write(`stale: ${[...stale].sort().join(", ")}; run apm install\n`);
  }
}

try {
  main();
} catch {}
