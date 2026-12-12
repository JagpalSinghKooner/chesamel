// ci.yml's "The lockfile installs only from the npm registry" step (#1173).
// Checks every lockfile in LOCKFILES that exists, from the repository root,
// and fails naming each package that isn't a registry URL with a sha512 hash.
// On a pull request, CI runs main's copy of this check against the branch's
// lockfiles, so a branch can't loosen the check it is judged by.
//
//   node .github/agents/lockfile-check.ts

import { existsSync, readFileSync } from 'node:fs';
import { LOCKFILES, lockfileProblems } from './lockfile-rules.ts';

let failed = false;
for (const file of LOCKFILES) {
  if (!existsSync(file)) {
    if (file === 'package-lock.json') {
      console.log(`::error::${file} is missing, so npm ci can't install from a lockfile.`);
      failed = true;
    }
    continue;
  }
  let problems: string[];
  try {
    problems = lockfileProblems(JSON.parse(readFileSync(file, 'utf8')));
  } catch (e) {
    problems = [`can't be read: ${(e as Error).message}`];
  }
  if (problems.length === 0) {
    console.log(`${file}: every package is from the npm registry with a sha512 hash.`);
    continue;
  }
  failed = true;
  for (const p of problems) console.log(`::error file=${file}::${p}`);
}
process.exit(failed ? 1 : 0);
