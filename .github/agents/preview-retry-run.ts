// review.yml's `preview-retry` job (#791): CI's Preview wait ran out after 30
// minutes on its first attempt, so the gate handed over. Asks Cloudflare to
// retry the commit's Preview deployment (rules in preview-retry.ts), then
// re-runs CI's failed jobs once, which waits up to 30 minutes again. It runs
// from main, never the pull request's code, and the Cloudflare token is used
// only for that one retry. A Cloudflare error never stops the CI re-run.
// #1226: with MISSING_PREVIEW=true (a head with no `Cloudflare Pages` check
// 30 minutes after CI finished) it only retries the deploy, with no CI_RUN.
//
//   GITHUB_TOKEN=… (actions: write) GITHUB_REPOSITORY=owner/repo SHA=<head sha> CI_RUN=<run id> PR=<number>
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_PAGES_PROJECT=…
//   node .github/agents/preview-retry-run.ts

import { appendFileSync } from 'node:fs';
import { post } from './github.ts';
import { alreadyRerunning } from './review-rules.ts';
import { PREVIEW_WAIT_MINUTES, deployRetryPlan, type PreviewDeployment } from './preview-retry.ts';

const sha = process.env.SHA ?? '';
const ciRun = Number(process.env.CI_RUN);
const pr = process.env.PR ?? '';
const cfToken = process.env.CLOUDFLARE_API_TOKEN ?? '';
const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
const project = process.env.CLOUDFLARE_PAGES_PROJECT ?? '';
// #1226: a missing Preview's retry (the gate's `missing-preview`, step `retry`) passes no CI_RUN: it only asks
// Cloudflare, and re-runs no CI.
const missing = process.env.MISSING_PREVIEW === 'true';
if (!sha || (!ciRun && !missing)) throw new Error('SHA and CI_RUN are required');

const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
};

const CF = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}`;

async function cf<T>(path: string, method = 'GET'): Promise<T> {
  const res = await fetch(`${CF}${path}`, { method, headers: { authorization: `Bearer ${cfToken}` } });
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: { code: number; message: string }[] };
  if (!res.ok || !json.success) {
    const why = (json.errors ?? []).map((e) => `${e.code} ${e.message}`).join('; ') || res.statusText;
    throw new Error(`Cloudflare API ${method} ${path}: ${res.status} ${why}`);
  }
  return json.result as T;
}

/** Retries the commit's Preview deployment; says what happened, never throws. */
async function retryDeploy(): Promise<string> {
  if (!cfToken || !account || !project) return 'the Cloudflare secrets are missing from the `agents` environment, so the deploy was not retried';
  try {
    const deployments: PreviewDeployment[] = [];
    for (let page = 1; page <= 4; page++) {
      const batch = await cf<PreviewDeployment[]>(`/deployments?env=preview&page=${page}&per_page=25`);
      deployments.push(...batch);
      if (deployments.some((d) => d.deployment_trigger?.metadata?.commit_hash === sha) || batch.length < 25) break;
    }
    const plan = deployRetryPlan(deployments, sha);
    if (plan.do === 'skip') return plan.why;
    await cf(`/deployments/${plan.id}/retry`, 'POST');
    return `asked Cloudflare to retry Preview deployment ${plan.id} of ${sha.slice(0, 7)} (it was at ${plan.stage})`;
  } catch (err) {
    return `retrying the deploy failed: ${(err as Error).message}`;
  }
}

if (missing) {
  say(`#${pr}: no \`Cloudflare Pages\` check on ${sha.slice(0, 7)} 30 minutes or more after CI finished (#1226)`);
  say(await retryDeploy());
  say('no CI re-run: the retry only asks Cloudflare (#1226)');
  process.exit(0);
}
say(`#${pr}: CI's Preview wait ran out after ${PREVIEW_WAIT_MINUTES} minutes on ${sha.slice(0, 7)} (CI run ${ciRun}) (#791)`);
say(await retryDeploy());
try {
  await post(`/actions/runs/${ciRun}/rerun-failed-jobs`, {});
  say(`re-ran CI run ${ciRun}'s failed jobs once (Q7), which wait up to ${PREVIEW_WAIT_MINUTES} minutes again`);
} catch (e) {
  // #474: a sweep re-ran it first; GitHub refusing a second re-run while it runs counts as done.
  if (!alreadyRerunning(e)) throw e;
  say(`CI run ${ciRun}'s failed jobs are already re-running (#474)`);
}
