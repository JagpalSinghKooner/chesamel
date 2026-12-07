// #791: CI's "Wait for the Cloudflare Preview" step waits at most 10 minutes.
// When the Preview still isn't up, the step after it, PREVIEW_TIMEOUT_STEP,
// fails: that is the marked reason. review.yml's gate (from main, no secret)
// reads the red first CI attempt's jobs, and on that reason hands over to the
// `preview-retry` job (main only, `agents` environment), which asks Cloudflare
// to retry the commit's Preview deployment with CLOUDFLARE_API_TOKEN and then
// re-runs CI's failed jobs once. The token never reaches pull request code.
// A second timeout (attempt 2) is red as before (Q7: one re-run only).
// The review sweep reaches the same job (#819): for a red first attempt with
// the marked reason it starts review.yml with `sweep: true`, and that run's
// gate reads the head's latest CI run and says `retry-preview` (review-gate.ts).

/** CI's job holding the wait, and the step that fails only when the wait ran out. Pinned by a test against ci.yml. */
export const PREVIEW_JOB = 'URL parity on Preview';
export const PREVIEW_TIMEOUT_STEP = 'Preview not up after 10 minutes';
export const PREVIEW_WAIT_MINUTES = 10;

/** The gate's `go` when it hands a timed-out Preview to the `preview-retry` job. */
export const RETRY_PREVIEW = 'retry-preview';

export interface Job {
  name: string;
  steps?: { name: string; conclusion: string | null }[];
}

/** Whether a CI run's latest jobs show the Preview wait ran out (the marked reason), not any other red. */
export function previewTimedOut(jobs: Job[] | undefined): boolean {
  return (jobs ?? []).some((j) => j.name === PREVIEW_JOB && (j.steps ?? []).some((s) => s.name === PREVIEW_TIMEOUT_STEP && s.conclusion === 'failure'));
}

export interface PreviewDeployment {
  id: string;
  short_id?: string;
  environment: string;
  created_on: string;
  deployment_trigger?: { metadata?: { commit_hash?: string } };
  latest_stage?: { name: string; status: string };
}

export type RetryPlan = { do: 'retry'; id: string; stage: string } | { do: 'skip'; why: string };

/**
 * What to ask Cloudflare for commit `sha`, given its Pages deployments: retry
 * the newest Preview deployment of that commit, unless it already deployed (the
 * CI re-run then finds it green) or there is none (nothing to retry: Cloudflare
 * never started it). Either way the CI re-run still happens.
 */
export function deployRetryPlan(deployments: PreviewDeployment[], sha: string): RetryPlan {
  const newest = deployments
    .filter((d) => d.environment === 'preview' && d.deployment_trigger?.metadata?.commit_hash === sha)
    .sort((a, b) => b.created_on.localeCompare(a.created_on))[0];
  if (!newest) return { do: 'skip', why: `no Cloudflare Preview deployment of ${sha.slice(0, 7)} was found, so there was nothing to retry` };
  const stage = newest.latest_stage ? `${newest.latest_stage.name} ${newest.latest_stage.status}` : 'unknown';
  if (newest.latest_stage?.name === 'deploy' && newest.latest_stage.status === 'success')
    return { do: 'skip', why: `Cloudflare's Preview deployment ${newest.short_id ?? newest.id} of ${sha.slice(0, 7)} has deployed since, so it wasn't retried` };
  return { do: 'retry', id: newest.id, stage };
}
