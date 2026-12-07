// ci.yml's "Docs only?" step (#132). Writes only=true or only=false to
// $GITHUB_OUTPUT. Any error means only=false: the full run (fails closed).
//
// #790: the changed files come from the checkout itself, with no API call:
// on a pull_request run HEAD is GitHub's merge commit, whose first parent is
// the base and second the pull request's head (HEAD_SHA), so `git diff` from
// the first parent is the pull request's change (ci.yml fetches depth 2).
// Only when HEAD isn't that merge (an older ci.yml's depth-1 checkout) does it
// read the files through the API, on the job token, as before.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR_NUMBER=1 CHANGED_FILES=3 HEAD_SHA=… node .github/agents/docs-only-check.ts

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import type { ChangedFile } from './docs-only.ts';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** The merge commit's changed files, or null when HEAD isn't the merge of HEAD_SHA. */
function fromMergeCommit(parse: (z: string) => ChangedFile[]): ChangedFile[] | null {
  const head = process.env.HEAD_SHA ?? '';
  if (!/^[0-9a-f]{40}$/.test(head)) return null;
  try {
    if (git('rev-parse', 'HEAD^2').trim() !== head) return null;
    return parse(git('diff', '--name-status', '-z', '-M', 'HEAD^1', 'HEAD'));
  } catch {
    return null;
  }
}

let only = false;
try {
  // Both load inside the try, so a missing or broken rule file means the full run too.
  const { isDocsOnly, changedFilesFromNameStatus } = await import('./docs-only.ts');
  const number = Number(process.env.PR_NUMBER);
  if (!number) throw new Error('PR_NUMBER is required');
  let files = fromMergeCommit(changedFilesFromNameStatus);
  if (files) console.log(`#${number}: read from the merge commit (no API call, #790)`);
  else {
    const { all } = await import('./github.ts');
    files = await all<ChangedFile>(`/pulls/${number}/files`, 3000);
  }
  only = isDocsOnly(files, Number(process.env.CHANGED_FILES));
  console.log(`#${number}: ${files.length} changed file(s); docs only: ${only}`);
  for (const f of files) console.log(`  ${f.previous_filename ? `${f.previous_filename} -> ` : ''}${f.filename}`);
} catch (e) {
  console.log(`::warning::Couldn't tell whether only docs changed, so everything runs: ${(e as Error).message}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `only=${only}\n`);
