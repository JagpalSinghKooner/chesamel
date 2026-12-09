// ci.yml's "Preview needed?" step (#1063), and main-pages.yml's "Website
// changed?" step (#1089). Reads the changed paths with git and asks
// needsPreview() (test-selection.ts, the one list Cloudflare's build watch
// paths copy) whether the website changes. Writes needed=true or
// needed=false to $GITHUB_OUTPUT. Any doubt, an error or a checkout that isn't
// the commit named means needed=true. No API call.
//
// - A pull request (HEAD_SHA): run from main's copy of the rules
//   (.main-rules/.github/agents), in the pull request's merge checkout
//   (fetched 2 deep, so HEAD^1 is main and HEAD^2 the pull request's head).
// - A push to main (MAIN_SHA, #1089): run in main's checkout of that commit
//   (fetched 2 deep), comparing it with its first parent, HEAD^1.
//
//   HEAD_SHA=<head sha> node .github/agents/preview-check.ts
//   MAIN_SHA=<main commit> node .github/agents/preview-check.ts

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const onMain = !!process.env.MAIN_SHA;
let needed = true;
try {
  // Loaded inside the try, so a missing or broken rule file means a Preview too.
  const { needsPreview, parseNameStatus } = await import('./test-selection.ts');
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  if (onMain) {
    const main = process.env.MAIN_SHA ?? '';
    if (!/^[0-9a-f]{40}$/.test(main) || git('rev-parse', 'HEAD').trim() !== main) throw new Error("HEAD isn't the main commit named");
  } else {
    const head = process.env.HEAD_SHA ?? '';
    if (!/^[0-9a-f]{40}$/.test(head) || git('rev-parse', 'HEAD^2').trim() !== head) throw new Error("HEAD isn't the merge of the pull request's head");
  }
  const changed = parseNameStatus(git('diff', '--name-status', '-M', 'HEAD^1', 'HEAD'));
  const paths = changed.flatMap((c) => (c.previous ? [c.path, c.previous] : [c.path])); // git's shape, not the API's
  needed = needsPreview(paths);
  console.log(`${paths.length} changed path(s); ${onMain ? 'deploy' : 'Preview'} needed: ${needed}`);
  for (const p of paths) console.log(`  ${p}`);
} catch (e) {
  needed = true;
  console.log(`::warning::Couldn't tell whether the website changes, so ${onMain ? "Cloudflare's own check is left to decide" : 'the Preview is waited for'}: ${(e as Error).message}`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${needed}\n`);
if (process.env.GITHUB_STEP_SUMMARY && !needed)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    onMain
      ? "Nothing on the website changes in this commit (#1089), so Cloudflare deploys nothing and chesamel-bot posts a green `Cloudflare Pages` on it.\n"
      : "Nothing on the website changes (#1063), so no Cloudflare Preview is built or waited for, and the review posts chesamel-bot's green `Cloudflare Pages`.\n",
  );
