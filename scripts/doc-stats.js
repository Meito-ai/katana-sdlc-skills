#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { SCENARIOS } from "../eval/scenarios.js";
import { findSkills } from "./sync-readme.js";

// The same suite as npm test. TAP keeps the summary stable across Node versions and terminals.
function runOfflineSuite() {
  const started = process.hrtime.bigint();
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "test/**/*.spec.js"], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  const elapsedSeconds = (Number(process.hrtime.bigint() - started) / 1e9).toFixed(2);
  if (run.error) throw run.error;
  const count = (label) => Number(run.stdout.match(new RegExp(`^# ${label} (\\d+)$`, "m"))?.[1] ?? NaN);
  const tests = count("tests");
  const passed = count("pass");
  const failed = count("fail");
  const skipped = count("skipped");
  const todo = count("todo");
  const cancelled = count("cancelled");
  const emptySpecFile = /^ok \d+ - .*\.spec\.js$/m.test(run.stdout);
  if (
    run.status !== 0 ||
    !(tests > 0) ||
    !(passed > 0) ||
    tests !== passed ||
    failed !== 0 ||
    skipped !== 0 ||
    todo !== 0 ||
    cancelled !== 0 ||
    emptySpecFile
  ) {
    console.error(run.stdout, run.stderr);
    throw new Error("The full offline suite must pass with non-empty specs and zero failed, skipped, todo or cancelled tests.");
  }
  console.log(`All ${passed} offline tests passed in ${elapsedSeconds}s (${tests} total, 0 skipped, 0 failed).`);
  return passed;
}

function main() {
  const readme = readFileSync("README.md", "utf8");
  const block = /^<!-- stats:start -->$[\s\S]*?^<!-- stats:end -->$/gm;
  if (readme.match(block)?.length !== 1) throw new Error("README.md needs one stats:start / stats:end block.");
  runOfflineSuite();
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
