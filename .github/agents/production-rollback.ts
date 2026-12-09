// Rolls production back to the last deploy whose check passed (#175,
// ADR-0010 decision 6). Run by .github/workflows/production-check.yml's
// rollback step, the only place the Cloudflare token is used. It writes what
// happened to ROLLBACK_FILE for production-red.ts, and never throws on a
// Cloudflare error: the issue must still open and say what went wrong.
//
//   GITHUB_TOKEN=… (actions: read) GITHUB_REPOSITORY=owner/repo SHA=<failed commit>
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_PAGES_PROJECT=…
//   ROLLBACK_FILE=rollback.json node .github/agents/production-rollback.ts

import { writeFileSync } from 'node:fs';
import { pages } from '../../tests/pages.ts';
import { api } from './github.ts';
import { CHECK_WORKFLOW, PRODUCTION_URL, actsOnProduction, findLastGood, jobsPath, pickDeployment, realDeploy, type Deployment, type Job, type Rollback, type Run } from './production-rules.ts';

const sha = process.env.SHA ?? '';
const out = process.env.ROLLBACK_FILE ?? '';
const cfToken = process.env.CLOUDFLARE_API_TOKEN ?? '';
const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
const project = process.env.CLOUDFLARE_PAGES_PROJECT ?? '';
if (!sha || !out) throw new Error('SHA and ROLLBACK_FILE are required');

const CF = `https://api.cloudflare.com/client/v4/accounts/${account}/pages/projects/${project}`;

async function cf<T>(path: string, method = 'GET'): Promise<T> {
  const res = await fetch(`${CF}${path}`, { method, headers: { authorization: `Bearer ${cfToken}` } });
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: { code: number; message: string }[] };
  if (!res.ok || !json.success) {
    const why = (json.errors ?? []).map((e) => `${e.code} ${e.message}`).join('; ') || res.statusText;
    throw new Error(`Cloudflare API ${method} ${path || '/'}: ${res.status} ${why}`);
  }
  return json.result as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pages that don't answer 200 on production right now. */
async function notAnswering(): Promise<string[]> {
  const bad: string[] = [];
  for (const path of pages) {
    const res = await fetch(`${PRODUCTION_URL}${path}`, { redirect: 'manual' }).catch(() => null);
    if (res?.status !== 200) bad.push(path);
  }
  return bad;
}

async function rollback(): Promise<Rollback> {
  // #256: a manual run only reports. production-check.yml never runs this then; this is the second guard.
  if (!actsOnProduction(process.env.GITHUB_EVENT_NAME)) return { rolledBack: false, reason: `a ${process.env.GITHUB_EVENT_NAME} run only reports, so nothing was rolled back` };
  if (!cfToken || !account || !project) return { rolledBack: false, reason: 'the Cloudflare secrets are missing from the `agents` environment' };

  const runs = await api<{ workflow_runs: Run[] }>(`/actions/workflows/${CHECK_WORKFLOW}/runs?branch=main&event=push&status=success&per_page=50`);
  // #292: a run superseded by a newer merge is green but loaded no page, so only a run whose page step passed counts.
  // #1089: nor does a run on an engine-only commit (chesamel-bot's stand-in check): Cloudflare never deployed it,
  // so the walk goes on to the real deploy behind it.
  const good = await findLastGood(runs.workflow_runs, sha, async (r) => realDeploy((await api<{ jobs: Job[] }>(jobsPath(r.id))).jobs));
  const goodSha = good?.head_sha ?? null;
  if (!goodSha) return { rolledBack: false, reason: 'no earlier deploy has passed the production check yet, so there is nothing known to be good' };

  const deployments: Deployment[] = [];
  let target: Deployment | null = null;
  for (let page = 1; page <= 8 && !target; page++) {
    const batch = await cf<Deployment[]>(`/deployments?env=production&page=${page}&per_page=25`);
    deployments.push(...batch);
    target = pickDeployment(deployments, goodSha);
    if (batch.length < 25) break;
  }
  if (!target) return { rolledBack: false, goodSha, reason: `no finished production deployment of commit ${goodSha} was found on Cloudflare` };

  const live = await cf<{ canonical_deployment?: { id: string } | null }>('');
  if (live.canonical_deployment?.id === target.id) {
    return { rolledBack: false, goodSha, deployment: target.short_id ?? target.id, reason: 'production already serves the last good deploy, so the failure is not in this merge' };
  }

  await cf(`/deployments/${target.id}/rollback`, 'POST');
  console.log(`Rolled back to ${target.id} (commit ${goodSha})`);
  const done: Rollback = { rolledBack: true, goodSha, deployment: target.short_id ?? target.id };
  try {
    // Wait for the rollback to be what production serves, then check the pages answer.
    for (let i = 0; i < 12; i++) {
      const now = await cf<{ canonical_deployment?: { id: string } | null }>('');
      if (now.canonical_deployment?.id === target.id) break;
      await sleep(10_000);
    }
    await sleep(15_000);
    return { ...done, stillFailing: await notAnswering() };
  } catch (err) {
    return { ...done, reason: `the rollback was sent, but checking it failed: ${(err as Error).message}` };
  }
}

let result: Rollback;
try {
  result = await rollback();
} catch (err) {
  result = { rolledBack: false, reason: (err as Error).message };
}
console.log(JSON.stringify(result, null, 2));
writeFileSync(out, JSON.stringify(result));
