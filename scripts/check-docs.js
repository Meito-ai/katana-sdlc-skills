#!/usr/bin/env node
// Fast, read-only checks shared by CI and the Stop hook. Report every failure in one pass.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkLinks } from "./guides.js";

for (const name of ["sync-readme", "sync-apm-version", "build-art", "build-diagrams"]) {
  const path = fileURLToPath(new URL(`./${name}.js`, import.meta.url));
  const run = spawnSync(process.execPath, [path, "--check"], { encoding: "utf8" });
  if (run.error) throw run.error;
  if (run.status !== 0) {
    console.error(run.stderr || run.stdout || `${name} check failed.`);
    process.exitCode = 1;
  }
}

const problems = checkLinks();
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
if (!process.exitCode) console.log("Catalog, contracts, release pins, artwork, workflow diagrams and local links are current.");
