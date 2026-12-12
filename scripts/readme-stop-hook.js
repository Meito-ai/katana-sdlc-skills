#!/usr/bin/env node
// Check documentation inputs touched on this branch. A failed Git lookup stays silent.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** Files this branch changes against the default branch: committed, staged, unstaged and untracked. */
function changedFiles() {
  let base = "origin/main";
  try {
    base = git("rev-parse", "--abbrev-ref", "origin/HEAD").trim();
  } catch {}
  const mergeBase = git("merge-base", "HEAD", base).trim();
  return [...git("diff", "--name-only", mergeBase).split("\n"), ...git("ls-files", "--others", "--exclude-standard").split("\n")];
}

function main() {
  const payload = JSON.parse(readFileSync(0, "utf8") || "{}");
  // The agent already continued once because of this hook; let it stop.
  if (payload.stop_hook_active) return;
  if (payload.cwd) process.chdir(payload.cwd);
  process.chdir(git("rev-parse", "--show-toplevel").trim());

  const relevant = /^(?:src\/skills\/|docs\/|scripts\/|README\.md$|AGENTS\.md$|package\.json$|apm\.yml$|\.claude-plugin\/)/;
  if (!changedFiles().some((file) => relevant.test(file))) return;

  const script = fileURLToPath(new URL("./check-docs.js", import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: "utf8" });
  if (result.status !== 0) {
    const reason = result.stderr || result.error?.message || "Run npm run readme:check for details.";
    process.stdout.write(JSON.stringify({ decision: "block", reason }) + "\n");
  }
}

try {
  main();
} catch {}
