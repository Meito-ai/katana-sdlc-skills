// What to start for a command such as `git` or `gh`. Windows tries the current folder before PATH, where a
// repository could ship a git.exe of its own, so there it is looked up on PATH alone.
// This file is identical in every skill that ships scripts/program.mjs --
// test/skills/copies-and-licenses.spec.js fails if the copies drift apart.

import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import process from 'node:process';

export function program(name) {
  if (process.platform !== 'win32') return name;
  const folders = (process.env.PATH ?? '').split(delimiter).map((folder) => folder.replaceAll('"', '')).filter(isAbsolute);
  const found = folders.map((folder) => join(folder, `${name}.exe`)).find((path) => existsSync(path));
  return found ?? join(process.execPath, name); // nothing is below a file, so starting it fails as not found
}
