// The gate job of .github/workflows/review.yml (#24 item 1). No secret: it
// uses the workflow's own GITHUB_TOKEN, and never checks out the pull request.
//
// - Finds the pull request a finished CI run was for (or the one a manual run
//   names), and skips it unless it is open, still on that head, from this
//   repo, and by the Project Manager or chesamel-bot (Q1, decision 16).
// - A red CI run's first attempt is re-run once, and nothing else happens
//   until the retry finishes (Q7).
// - Otherwise it says `review` (the three CI checks green) or `red` (Q2, Q8).
// - A run the sweep started (#219, input `sweep`) skips a head that got
//   `Agent review` since the sweep looked (a late `workflow_run`, say). A
//   review by hand always runs.
//
// - docs_only: true when only Markdown docs changed (#132), so the review job
//   skips its browser install. Any doubt says false.
//
// Writes go, pr, sha, base, ticket, agent_pr, preview, docs_only and reasons to $GITHUB_OUTPUT.

import { appendFileSync, readFileSync } from 'node:fs';
import { AGENT_PR, ticketOf } from './engine.ts';
import { isDocsOnly, type ChangedFile } from './docs-only.ts';
import { all, api, post } from './github.ts';
import { AGENT_REVIEW, BOT_APP, REVIEWED_AUTHORS, ciGreen, fromPolicySource, redReasons, shouldRetry, type CheckRun } from './review-rules.ts';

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

  if (manual && String(event.inputs?.sweep) === 'true') {
    const done = await api<{ check_runs: { app?: { slug: string } | null }[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent(AGENT_REVIEW)}&filter=all&per_page=100`);
    if (done.check_runs.some((c) => c.app?.slug === BOT_APP)) return say(`#${number} at ${sha.slice(0, 7)} already has \`${AGENT_REVIEW}\`: the sweep starts no second review (#219)`);
  }

  // Q7: one retry of a red first attempt, before anything counts.
  const run = event.workflow_run;
  if (!manual && shouldRetry(run.conclusion, Number(run.run_attempt), false)) {
    await post(`/actions/runs/${run.id}/rerun-failed-jobs`, {});
    return say(`CI was ${run.conclusion} on ${sha.slice(0, 7)} (#${number}); re-ran its failed jobs once (Q7)`);
  }

  const runs = await api<{ check_runs: (CheckRun & { output?: { summary?: string | null }; app?: { slug: string } })[] }>(
    `/commits/${sha}/check-runs?filter=latest&per_page=100`,
  );
  const checks: CheckRun[] = runs.check_runs.filter(fromPolicySource).map((c) => ({ name: c.name, status: c.status, conclusion: c.conclusion, summary: c.output?.summary ?? '' }));
  const reasons = redReasons(checks);
  const cf = runs.check_runs.find((c) => c.name === 'Cloudflare Pages');
  const preview = (cf?.output?.summary ?? '').match(/https:\/\/[0-9a-f]{8}\.chesamel\.pages\.dev/)?.[0] ?? '';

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
  const files = await all<ChangedFile>(`/pulls/${number}/files`, 3000).catch(() => []);
  out.docs_only = String(isDocsOnly(files, pr.changed_files));
  out.go = 'review';
  say(`#${number} at ${sha.slice(0, 7)}: review (${out.agent_pr === 'true' ? 'agent-pr' : 'not agent-pr'}, ticket ${out.ticket || 'none'}${out.docs_only === 'true' ? ', docs only' : ''})`);
}

try {
  await main();
} finally {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join(''));
  console.log(JSON.stringify(out));
}
