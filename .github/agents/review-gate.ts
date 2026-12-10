// The gate job of .github/workflows/review.yml (#24 item 1). No secret: it
// uses the workflow's own GITHUB_TOKEN, and never checks out the pull request.
//
// - Finds the pull request a finished CI run was for (or the one a manual run
//   names), and skips it unless it is open, still on that head, from this
//   repo, and by the Project Manager or chesamel-bot (Q1, decision 16).
// - A red CI run's first attempt is re-run once, and nothing else happens
//   until the retry finishes (Q7). When its Preview wait ran out (#791), it
//   says `retry-preview` instead, and review.yml's `preview-retry` job retries
//   the Cloudflare deploy before that one re-run. A run the sweep started
//   (`sweep: true`) reads the head's latest CI run and does the same (#819), so
//   the sweep reaches the Preview retry without holding the Cloudflare token.
//   When that latest CI run hasn't completed (running, or re-running), a swept
//   run skips (#1065): the check runs would still show the last attempt's red.
// - Otherwise it says `review` (the three CI checks green) or `red` (Q2, Q8).
// - A run the sweep started (#219, input `sweep`) skips a head that got
//   `Agent review` since the sweep looked (a late `workflow_run`, say). A
//   "didn't run" `Agent review` (a required check was red) doesn't count
//   (#454). A review by hand always runs.
//
// - #1063 decision 5: a later CI attempt (2 on) red only because the Preview
//   wait ran out says `preview-down`: no `Agent review`, never a fix round.
//   review.yml's `preview-down` job posts one #web-pm message per outage, and
//   preview-late.yml re-runs CI once Cloudflare's own check finishes.
// - #1063 decision 2: a pull request that changes nothing on the website
//   (needsPreview in test-selection.ts) needs no Preview: Cloudflare's own
//   `Cloudflare Pages` doesn't count (withoutPreview), and `pages=post` has
//   review.yml's `pages` job post chesamel-bot's green one in its place.
// - #1255: a website head with no `Cloudflare Pages` of Cloudflare's own (it
//   skipped the push) counts the Preview of the commit below it with the same
//   website, as CI's wait does (previewBelow in preview-retry.ts): `preview`
//   is that Preview's URL, and `pages=post` with `pages_sha` and `pages_url`
//   has the `pages` job post chesamel-bot's green check naming it.
//
// - docs_only: true when only Markdown docs changed (#132), so the review job
//   skips its browser install. Any doubt says false.
//
// - unchanged (#793): a run a fix run started with `unchanged: true` is a
//   re-review of a head the fix left unchanged only when that head already
//   has chesamel-bot's `Agent review` (unchangedReReview); else a normal review.
//
// - #1226: a run the sweep started with `missing_preview` (retry, rebase or
//   report) says `missing-preview` with that `step`, unless the head has a
//   `Cloudflare Pages` check by now; review.yml's `missing-preview` job (and,
//   for `retry`, `preview-retry`) takes it.
//
// Writes go, step, pr, sha, base, ticket, agent_pr, preview, docs_only, reasons, unchanged, ci_run, pages, pages_sha and pages_url to $GITHUB_OUTPUT.

import { appendFileSync, readFileSync } from 'node:fs';
import { AGENT_PR, ticketOf } from './engine.ts';
import { isDocsOnly, type ChangedFile } from './docs-only.ts';
import { all, api, post } from './github.ts';
import { PREVIEW_DOWN, RETRY_PREVIEW, onlyPreviewTimedOut, previewBelow, previewTimedOut, toCommitInfo, type CfRun, type Job } from './preview-retry.ts';
import { changedPaths, needsPreview } from './test-selection.ts';
import { AGENT_REVIEW, BOT_APP, CLOUDFLARE_PAGES, MISSING_PREVIEW, REVIEWED_AUTHORS, alreadyRerunning, isMissingStep, ciGreen, withoutPreview, couldNotRunPolicy, fromPolicySource, hasRealReview, policyAction, unchangedReReview, policyRunId, redReasons, shouldRetry, unreadablePolicyRun, type CheckRun } from './review-rules.ts';

interface Pull {
  number: number;
  state: string;
  body: string | null;
  user: { login: string } | null;
  labels: { name: string }[];
  head: { sha: string; ref: string; repo: { full_name: string } | null };
  base: { sha: string; ref: string };
  changed_files: number;
}

const eventName = process.env.GITHUB_EVENT_NAME ?? '';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
const out: Record<string, string> = { go: 'skip' };
const say = (line: string) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
};

async function main() {
  const manual = eventName === 'workflow_dispatch';
  let number: number;
  let sha: string;
  if (manual) {
    number = Number(event.inputs?.pr);
    if (!number) return say('No pull request given');
    sha = (await api<Pull>(`/pulls/${number}`)).head.sha;
  } else {
    const run = event.workflow_run;
    if (run?.event !== 'pull_request') return say(`CI ran for ${run?.event}, not a pull request`);
    if (run.head_repository?.full_name !== process.env.GITHUB_REPOSITORY) return say('CI ran on a fork: not reviewed');
    number = Number(run.pull_requests?.[0]?.number);
    sha = run.head_sha;
    if (!number) return say(`CI run ${run.id} names no pull request`);
  }

  const pr = await api<Pull>(`/pulls/${number}`);
  const author = pr.user?.login ?? '';
  if (pr.state !== 'open') return say(`#${number} is ${pr.state}`);
  if (pr.head.repo?.full_name !== process.env.GITHUB_REPOSITORY) return say(`#${number} comes from a fork`);
  if (!(REVIEWED_AUTHORS as readonly string[]).includes(author)) return say(`#${number} was opened by ${author}: not reviewed (Q1)`);
  if (pr.head.sha !== sha) return say(`#${number} has moved on from ${sha.slice(0, 7)}; the newer head gets its own review`);

  // #1226: the sweep found no `Cloudflare Pages` check on the head 30 minutes after CI finished, and asks for the
  // next step. A check posted since ends it; otherwise the `missing-preview` job (and, for `retry`, `preview-retry`)
  // takes it. Never a review, never a CI re-run.
  const step = manual ? String(event.inputs?.missing_preview ?? '') : '';
  if (step) {
    if (!isMissingStep(step)) return say(`#${number}: unknown missing-Preview step "${step.slice(0, 40)}"`);
    const cf = await api<{ check_runs: unknown[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent(CLOUDFLARE_PAGES)}&filter=all&per_page=20`);
    if (cf.check_runs.length) return say(`#${number} at ${sha.slice(0, 7)} has a \`Cloudflare Pages\` check now: no missing-Preview step (#1226)`);
    Object.assign(out, {
      go: MISSING_PREVIEW,
      step,
      pr: String(number),
      sha,
      ticket: String(ticketOf(pr.body, pr.head.ref) ?? ''),
      agent_pr: String(pr.labels.some((l) => l.name === AGENT_PR)),
    });
    return say(`#${number} at ${sha.slice(0, 7)}: no \`Cloudflare Pages\` check 30 minutes or more after CI finished; the \`${step}\` step (#1226)`);
  }

  if (manual && String(event.inputs?.sweep) === 'true') {
    const done = await api<{ check_runs: { app?: { slug: string } | null; output?: { title?: string | null } }[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent(AGENT_REVIEW)}&filter=all&per_page=100`);
    // #454: a "didn't run" `Agent review` (a required check was red) isn't a review: the sweep starts one once the checks are green.
    if (hasRealReview(done.check_runs.filter((c) => c.app?.slug === BOT_APP).map((c) => c.output?.title)))
      return say(`#${number} at ${sha.slice(0, 7)} already has \`${AGENT_REVIEW}\`: the sweep starts no second review (#219)`);
  }

  // #793: a fix run that left this head unchanged asked for its review again; it counts as a round only if the head was reviewed.
  if (manual && String(event.inputs?.unchanged) === 'true') {
    const done = await api<{ check_runs: { app?: { slug: string } | null; output?: { title?: string | null } }[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent(AGENT_REVIEW)}&filter=all&per_page=100`);
    out.unchanged = String(unchangedReReview(true, done.check_runs.filter((c) => c.app?.slug === BOT_APP).map((c) => c.output?.title ?? '')));
  }

  // Q7: one retry of a red first attempt, before anything counts. #819: a run the sweep started reads the
  // head's latest CI run (the sweep starts one for a red first attempt whose Preview wait ran out); a review by
  // hand never retries.
  const swept = manual && String(event.inputs?.sweep) === 'true';
  const latest = swept
    ? await api<{ workflow_runs: { id: number; status: string; conclusion: string | null; run_attempt: number }[] }>(`/actions/workflows/ci.yml/runs?head_sha=${sha}&event=pull_request&per_page=1`)
        .then((r) => r.workflow_runs?.[0])
        .catch(() => undefined)
    : undefined;
  // #1065: while the head's CI is running or re-running, its check runs still show the last attempt's red,
  // so a swept gate reading them would post a stray "didn't run" `Red check`. CI's own finish wakes the review.
  if (latest && latest.status !== 'completed')
    return say(`#${number} at ${sha.slice(0, 7)}: CI is still running on this head (run ${latest.id}, attempt ${latest.run_attempt}, ${latest.status}); its own finish wakes the review (#1065)`);
  const run: { id: number; conclusion: string | null; run_attempt: number } | undefined = !manual ? event.workflow_run : latest;
  if (run && shouldRetry(run.conclusion ?? '', Number(run.run_attempt), false)) {
    // #791: the Preview wait ran out (its marked step failed), so the `preview-retry` job (main only, the
    // `agents` environment) retries the Cloudflare deploy first, then re-runs CI. An unreadable jobs list
    // is any other red: a plain re-run.
    const jobs = await api<{ jobs?: Job[] }>(`/actions/runs/${run.id}/jobs?filter=latest`).then((r) => r?.jobs ?? []).catch(() => []);
    if (previewTimedOut(jobs)) {
      Object.assign(out, { go: RETRY_PREVIEW, pr: String(number), sha, ci_run: String(run.id) });
      return say(`#${number} at ${sha.slice(0, 7)}: CI's Preview wait ran out; retrying the Cloudflare deploy, then re-running CI once (#791)`);
    }
    try {
      await post(`/actions/runs/${run.id}/rerun-failed-jobs`, {});
    } catch (e) {
      // #474: a sweep re-ran it first; GitHub refusing a second re-run while it runs counts as done.
      if (!alreadyRerunning(e)) throw e;
      return say(`CI was ${run.conclusion} on ${sha.slice(0, 7)} (#${number}); its failed jobs are already re-running (#474)`);
    }
    return say(`CI was ${run.conclusion} on ${sha.slice(0, 7)} (#${number}); re-ran its failed jobs once (Q7)`);
  }
  // #1063 decision 5: a later attempt red only on the Preview wait is Cloudflare's, never the pull request's.
  if (run && run.conclusion !== 'success' && Number(run.run_attempt) > 1) {
    const jobs = await api<{ jobs?: Job[] }>(`/actions/runs/${run.id}/jobs?filter=latest`).then((r) => r?.jobs ?? []).catch(() => []);
    if (onlyPreviewTimedOut(jobs)) {
      Object.assign(out, { go: PREVIEW_DOWN, pr: String(number), sha, ci_run: String(run.id) });
      return say(`#${number} at ${sha.slice(0, 7)}: CI's Preview wait ran out again; no review and no fix round, and CI re-runs once Cloudflare finishes (#1063)`);
    }
  }

  const runs = await api<{ check_runs: (CheckRun & { output?: { summary?: string | null }; app?: { slug: string }; external_id?: string | null })[] }>(
    `/commits/${sha}/check-runs?filter=latest&per_page=100`,
  );
  let checks: CheckRun[] = runs.check_runs
    .filter(fromPolicySource)
    .map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, summary: c.output?.summary ?? '', externalId: c.external_id ?? null }));

  // #371: a Policy check that couldn't run (a GitHub 5xx) is re-run once, as Q7 does for CI, and
  // nothing counts until it finishes; its finish wakes review-sweep.yml. A review by hand still runs.
  const policyId = policyRunId(couldNotRunPolicy(checks));
  if (policyId && (!manual || String(event.inputs?.sweep) === 'true')) {
    // GitHub failing this read too (the same outage) waits, never counts red: the next sweep reads it again.
    const run = await api<{ id: number; run_attempt: number; status: string }>(`/actions/runs/${policyId}`).catch(() => null);
    const action = policyAction(checks, run ? { id: run.id, attempt: Number(run.run_attempt), status: run.status } : unreadablePolicyRun(policyId));
    if (action?.do === 'retry-policy') {
      try {
        await post(`/actions/runs/${action.run}/rerun-failed-jobs`, {});
      } catch (e) {
        // #474: a sweep re-ran it first; GitHub refusing a second re-run while it runs counts as done.
        if (!alreadyRerunning(e)) throw e;
        return say(`#${number} at ${sha.slice(0, 7)}: its \`Policy check\` couldn't run; Policy run ${action.run} is already re-running (#474), no review until it finishes`);
      }
      return say(`#${number} at ${sha.slice(0, 7)}: its \`Policy check\` couldn't run; re-ran Policy run ${action.run} once (#371), no review until it finishes`);
    }
    if (action?.do === 'wait-policy') return say(`#${number} at ${sha.slice(0, 7)}: ${action.why}; no review until it finishes (#371)`);
  }
  // #1063 decision 2: the files say whether the website changes. Any doubt (unread, or cut short) needs a Preview.
  const files = await all<ChangedFile>(`/pulls/${number}/files`, 3000).catch(() => null);
  const previewFree = !!files && files.length === pr.changed_files && !needsPreview(changedPaths(files));
  if (previewFree) {
    checks = withoutPreview(checks);
    const posted = runs.check_runs.some((c) => c.name === CLOUDFLARE_PAGES && c.app?.slug === BOT_APP && c.conclusion === 'success');
    if (!posted) out.pages = 'post';
    say(`#${number}: nothing on the website changes, so no Preview is needed (#1063)${posted ? '' : "; chesamel-bot posts a green `Cloudflare Pages`"}`);
  }
  const cf = runs.check_runs.find((c) => c.name === CLOUDFLARE_PAGES && c.app?.slug !== BOT_APP);
  let preview = (cf?.output?.summary ?? '').match(/https:\/\/[0-9a-f]{8}\.chesamel\.pages\.dev/)?.[0] ?? '';
  // #1255: a website head Cloudflare skipped (no check of its own) counts the Preview CI's wait accepted: the
  // commit below it with the same website (previewBelow, the same rule as preview-wait.ts). chesamel-bot then
  // posts the head's green `Cloudflare Pages`, naming that Preview. Without one, chesamel-bot's check never
  // counts on a website head: the gate waits for Cloudflare's, as before.
  if (!previewFree && !cf) {
    const below = await previewBelow({
      head: sha,
      read: (c) => api<Parameters<typeof toCommitInfo>[0]>(`/commits/${c}`).then(toCommitInfo),
      needs: needsPreview,
      checks: (c) => api<{ check_runs: CfRun[] }>(`/commits/${c}/check-runs?check_name=${encodeURIComponent(CLOUDFLARE_PAGES)}&per_page=20`).then((r) => r.check_runs ?? []),
    });
    if (below) {
      checks = withoutPreview(checks);
      preview = below.url;
      const posted = runs.check_runs.some((c) => c.name === CLOUDFLARE_PAGES && c.app?.slug === BOT_APP && c.conclusion === 'success');
      if (!posted) Object.assign(out, { pages: 'post', pages_sha: below.sha, pages_url: below.url });
      say(`#${number}: Cloudflare skipped ${sha.slice(0, 7)}, so the Preview of ${below.sha.slice(0, 7)} counts: the website is the same (#1255)${posted ? '' : "; chesamel-bot posts a green `Cloudflare Pages` naming it"}`);
    } else {
      checks = checks.filter((c) => c.name !== CLOUDFLARE_PAGES);
    }
  }
  const reasons = redReasons(checks);

  Object.assign(out, {
    pr: String(number),
    sha,
    base: pr.base.sha,
    ticket: String(ticketOf(pr.body, pr.head.ref) ?? ''),
    agent_pr: String(pr.labels.some((l) => l.name === AGENT_PR)),
    preview,
    reasons: JSON.stringify(reasons),
  });
  if (reasons.length) {
    out.go = 'red';
    return say(`#${number} at ${sha.slice(0, 7)} is red: ${reasons.join('; ')}`);
  }
  if (!ciGreen(checks)) return say(`#${number} at ${sha.slice(0, 7)}: the CI checks aren't all finished and green yet`);
  // Any doubt is a full review, with the browser installed (#132).
  out.docs_only = String(isDocsOnly(files ?? [], pr.changed_files));
  out.go = 'review';
  say(`#${number} at ${sha.slice(0, 7)}: review (${out.agent_pr === 'true' ? 'agent-pr' : 'not agent-pr'}, ticket ${out.ticket || 'none'}${out.docs_only === 'true' ? ', docs only' : ''})`);
}

try {
  await main();
} finally {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join(''));
  console.log(JSON.stringify(out));
}
