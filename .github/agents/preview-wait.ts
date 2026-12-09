// ci.yml's "Wait for the Cloudflare Preview" step (#1063 decision 3, #791).
// Cloudflare deploys the Preview through its Git integration and reports it
// only as its `Cloudflare Pages` check run, whose summary holds the Preview
// URL. This waits for that check to finish, up to PREVIEW_WAIT_MINUTES (30),
// on the head or a commit below it with the same website (previewCandidates in
// preview-retry.ts: Cloudflare skips a push its build watch paths exclude, and
// posts nothing for it). One call per watched commit every 60 seconds (#576).
//
// Writes url=<Preview URL>, or timed_out=true for the marked step after it to
// fail (the reason review.yml's gate reads), to $GITHUB_OUTPUT. A red deploy
// exits 1 at once, as before.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SHA=<head sha> node .github/agents/preview-wait.ts

import { appendFileSync } from 'node:fs';
import { api } from './github.ts';
import { CLOUDFLARE_PAGES, PREVIEW_WAIT_MINUTES, previewCandidates, waitForPreview, type CfRun, type CommitInfo } from './preview-retry.ts';
import { needsPreview } from './test-selection.ts';

const sha = process.env.SHA ?? '';
if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('SHA is required');
const output = (line: string) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);

/** GET /commits/{sha}: its parents are objects there, and `files` may be missing. */
const readCommit = (c: string) =>
  api<{ sha: string; parents?: { sha: string }[]; files?: CommitInfo['files'] }>(`/commits/${c}`).then(
    (r): CommitInfo => ({ sha: r.sha, parents: (r.parents ?? []).map((p) => p.sha), files: r.files ?? [] }),
  );
const candidates = await previewCandidates(sha, readCommit, needsPreview);
if (candidates.length > 1) console.log(`Cloudflare may have skipped the last push(es), so a Preview of ${candidates.map((c) => c.slice(0, 7)).join(', ')} counts: the website is the same (#1063)`);

const result = await waitForPreview({
  candidates,
  checks: (c) => api<{ check_runs: CfRun[] }>(`/commits/${c}/check-runs?check_name=${encodeURIComponent(CLOUDFLARE_PAGES)}&per_page=20`).then((r) => r.check_runs ?? []),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
  log: (line) => console.log(line),
});

if ('up' in result) {
  console.log(`Preview: ${result.up}`);
  output(`url=${result.up}`);
} else if ('red' in result) {
  console.log(`::error::${result.red}`);
  process.exit(1);
} else {
  console.log(`${result.timedOut} (the wait is ${PREVIEW_WAIT_MINUTES} minutes)`);
  output('timed_out=true');
}
