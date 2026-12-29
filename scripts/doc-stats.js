#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SCENARIOS } from "../eval/scenarios.js";
import { runSpecs } from "./offline-suite.js";
import { findSkills } from "./sync-readme.js";

function main() {
  const readme = readFileSync("README.md", "utf8");
  const block = /^<!-- stats:start -->$[\s\S]*?^<!-- stats:end -->$/gm;
  if (readme.match(block)?.length !== 1) throw new Error("README.md needs one stats:start / stats:end block.");
  runSpecs("test/**/*.spec.js"); // the same suite as npm test
  const skills = findSkills();
  const plural = (n, one, many) => (n === 1 ? one : many);
  const stats = [
    "<!-- stats:start -->",
    "",
    `**${skills.length}** published ${plural(skills.length, "skill", "skills")} · **${SCENARIOS.length}** optional end-to-end evaluation ${plural(SCENARIOS.length, "scenario", "scenarios")} (\`npm run eval\`; listing runs no model).`,
    "",
    "<!-- stats:end -->",
  ].join("\n");
  const next = readme.replace(block, stats);
  if (next !== readme) {
    if (process.argv.includes("--write")) writeFileSync("README.md", next);
    else {
      console.error("README.md statistics are stale. Run npm run docs:refresh. Expected:\n" + stats);
      process.exitCode = 1;
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
