import { spawnSync } from "node:child_process";

/**
 * Runs the specs that match `patterns` and returns how many tests passed. Throws unless every spec holds a
 * test and none was failed, skipped, left as a todo or cancelled.
 */
export function runSpecs(...patterns) {
  const started = process.hrtime.bigint();
  // TAP keeps the summary stable across Node versions and terminals.
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...patterns], {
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
    throw new Error("The offline suite must pass with non-empty specs and zero failed, skipped, todo or cancelled tests.");
  }
  console.log(`All ${passed} offline tests passed in ${elapsedSeconds}s (${tests} total, 0 skipped, 0 failed).`);
  return passed;
}
