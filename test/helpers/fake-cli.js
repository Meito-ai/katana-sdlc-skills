import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import process from 'node:process';

export const PATH_NAME = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';

/** The environment with `folders` as its PATH, or put first on the current one. */
export function withPath(folders, { env = process.env, only = false } = {}) {
  return { ...env, [PATH_NAME]: [...folders, ...(only ? [] : [process.env[PATH_NAME]])].join(delimiter) };
}

/**
 * Puts a fake program into the new folder `dir` for each `{ name: body }` and returns the environment that
 * makes them answer. A body is CommonJS source that sees `args` (the arguments) and `fs`.
 *
 * Windows starts only real executables, so on every system a fake is Node.js under another name: the
 * preloaded file runs the body and exits before Node.js runs the subcommand as a script. Node.js has made
 * that first argument a path by then, so its base name is restored.
 */
export function fakeClis(dir, bodies) {
  mkdirSync(dir, { recursive: true });
  const preload = join(dir, 'preload.cjs');
  const cases = Object.entries(bodies).map(([name, body]) => `${JSON.stringify(name)}: (args, fs) => {${body}\n}`);
  writeFileSync(
    preload,
    `const { basename } = require('node:path');
const fake = { ${cases.join(',\n')} }[basename(process.argv0).replace(/\\.exe$/i, '')];
if (fake) { fake([basename(process.argv[1] ?? ''), ...process.argv.slice(2)], require('node:fs')); process.exit(); }`,
  );
  for (const name of Object.keys(bodies)) {
    if (process.platform === 'win32') copyFileSync(process.execPath, join(dir, `${name}.exe`));
    else symlinkSync(process.execPath, join(dir, name));
  }
  return { NODE_OPTIONS: `--require "${preload.replaceAll('\\', '/')}"` };
}
