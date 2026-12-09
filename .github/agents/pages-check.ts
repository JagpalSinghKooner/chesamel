// review.yml's `pages` job (#1063 decision 2). The gate found that pull
// request PR changes nothing on the website (needsPreview in
// test-selection.ts), so no Cloudflare Preview is built for it: this posts
// chesamel-bot's green `Cloudflare Pages` on head SHA, which the `main`
// ruleset accepts (it requires that check by name, from any App). Never on a
// pull request that changes the website, so it can't hide a real Cloudflare
// failure there. Main's code, chesamel-bot's token (Checks write).
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo PR=12 SHA=<head sha> node .github/agents/pages-check.ts

import { appendFileSync } from 'node:fs';
import { post } from './github.ts';
import { CLOUDFLARE_PAGES } from './preview-retry.ts';

const pr = process.env.PR ?? '';
const sha = process.env.SHA ?? '';
if (!/^\d+$/.test(pr) || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('PR and SHA are required');

await post('/check-runs', {
  name: CLOUDFLARE_PAGES,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  output: {
    title: 'No Preview needed',
    summary: `Pull request #${pr} changes nothing on the website, so Cloudflare builds no Preview for it and this check stands in for Cloudflare's (#1063).`,
  },
});
const line = `#${pr} at ${sha.slice(0, 7)}: posted a green \`${CLOUDFLARE_PAGES}\`: no Preview needed (#1063)`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
