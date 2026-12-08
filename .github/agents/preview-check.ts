// ci.yml's "Preview needed?" step (#1063). Run from main's copy of the rules
// (.main-rules/.github/agents), in the pull request's merge checkout (fetched
// 2 deep, so HEAD^1 is main and HEAD^2 the pull request's head): reads the
// changed paths with git and asks needsPreview() (test-selection.ts, the one
// list Cloudflare's build watch paths copy) whether the website changes.
// Writes needed=true or needed=false to $GITHUB_OUTPUT. Any doubt, an error or
// a HEAD that isn't the merge of HEAD_SHA means needed=true. No API call.
//
//   HEAD_SHA=<head sha> node .github/agents/preview-check.ts

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

let needed = true;
try {
  // Loaded inside the try, so a missing or broken rule file means a Preview too.
  const { needsPreview, parseNameStatus } = await import('./test-selection.ts');
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  const head = process.env.HEAD_SHA ?? '';
  if (!/^[0-9a-f]{40}$/.test(head) || git('rev-parse', 'HEAD^2').trim() !== head) throw new Error("HEAD isn't the merge of the pull request's head");
  const changed = parseNameStatus(git('diff', '--name-status', '-M', 'HEAD^1', 'HEAD'));
  const paths = changed.flatMap((c) => (c.previous ? [c.path, c.previous] : [c.path])); // git's shape, not the API's
  needed = needsPreview(paths);
  console.log(`${paths.length} changed path(s); Preview needed: ${needed}`);
  for (const p of paths) console.log(`  ${p}`);
} catch (e) {
  needed = true;
  console.log(`::warning::Couldn't tell whether the website changes, so the Preview is waited for: ${(e as Error).message}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${needed}\n`);
if (process.env.GITHUB_STEP_SUMMARY && !needed)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, "Nothing on the website changes (#1063), so no Cloudflare Preview is built or waited for, and the review posts chesamel-bot's green `Cloudflare Pages`.\n");
