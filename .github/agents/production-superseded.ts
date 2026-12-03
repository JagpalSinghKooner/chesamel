// Decides a production check whose Cloudflare Pages deploy never went green
// (#292). Run by .github/workflows/production-check.yml's wait step after its
// 20-minute timeout, or once the deploy ended other than `success`. No
// network: the step reads main's head and the compare status with `gh` first.
//
// Superseded (main's head is another commit that contains this one): writes
// `superseded=true` to GITHUB_OUTPUT, a `::notice::` and the run summary, and
// exits 0, so the page, rollback and red steps are skipped and the run is not
// red. Otherwise it writes `superseded=false`, prints `::error::` with WHY and
// exits 1, as before #292.
//
//   SHA=<run commit> MAIN_HEAD=<main's head> COMPARE=<ahead|identical|…> WHY=…
//   GITHUB_OUTPUT=… GITHUB_STEP_SUMMARY=… node .github/agents/production-superseded.ts

import { appendFileSync } from 'node:fs';
import { deployVerdict } from './production-rules.ts';

const verdict = deployVerdict({
  sha: process.env.SHA ?? '',
  head: process.env.MAIN_HEAD ?? '',
  compare: process.env.COMPARE ?? '',
  why: process.env.WHY || 'Cloudflare Pages was not green',
});
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `superseded=${verdict.superseded}\n`);
if (verdict.superseded) {
  console.log(`::notice::${verdict.notice}`);
  console.log(verdict.summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, verdict.summary);
} else {
  console.log(`::error::${verdict.error}`);
  process.exitCode = 1;
}
