// chesamel-bot's stand-in green `Cloudflare Pages`, where Cloudflare builds
// nothing because nothing on the website changes (needsPreview in
// test-selection.ts). The `main` ruleset accepts it (it requires that check by
// name, from any App). Never where the website changes, so it can't hide a
// real Cloudflare failure there. Main's code, chesamel-bot's token (Checks write).
//
// - review.yml's `pages` job (#1063 decision 2): PR=<number>, on a pull
//   request's head, in place of a Preview.
// - main-pages.yml's `pages` job (#1089): PR=main, on an engine-only commit
//   pushed to main, in place of a production deploy, so the production check
//   and the Coordinator's `preview` job find it green. The production check
//   marks such a run, and the rollback never takes it for a deploy (realDeploy
//   in production-rules.ts).
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR=12|main SHA=<sha> node .github/agents/pages-check.ts

import { appendFileSync } from 'node:fs';
import { post } from './github.ts';
import { CLOUDFLARE_PAGES } from './preview-retry.ts';

const pr = process.env.PR ?? '';
const sha = process.env.SHA ?? '';
if (!(/^\d+$/.test(pr) || pr === 'main') || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('PR (a number or main) and SHA are required');
const onMain = pr === 'main';

await post('/check-runs', {
  name: CLOUDFLARE_PAGES,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  output: onMain
    ? {
        title: 'No deploy needed',
        summary: `Commit ${sha.slice(0, 7)} on main changes nothing on the website, so Cloudflare deploys nothing for it and production keeps serving the deploy before it, which is the same website. This check stands in for Cloudflare's (#1089); a rollback never takes it for a deploy.`,
      }
    : {
        title: 'No Preview needed',
        summary: `Pull request #${pr} changes nothing on the website, so Cloudflare builds no Preview for it and this check stands in for Cloudflare's (#1063).`,
      },
});
const line = onMain
  ? `main at ${sha.slice(0, 7)}: posted a green \`${CLOUDFLARE_PAGES}\`: no deploy needed (#1089)`
  : `#${pr} at ${sha.slice(0, 7)}: posted a green \`${CLOUDFLARE_PAGES}\`: no Preview needed (#1063)`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
