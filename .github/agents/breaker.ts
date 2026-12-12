// The circuit breaker (#1292, ADR-0020 decision 4): breaker.yml runs this after
// every finished agent run, as chesamel-bot. A plain script, no model. Rules in
// breaker-rules.ts.
//
// STEP=count (breaker.yml's `count` job, one at a time):
// - reads how the run that finished (RUN_ID) ended, from its marker steps;
//   anything but a failure stops here;
// - a circuit breaker issue is open: each failed run since it opened stopped
//   a ticket, which gets `restart-waiting` and the breaker's comment;
// - else it reads the agent runs that ended since the last trip, newest first,
//   until a run that ended well, three failures, or one more than 60 minutes
//   older (readMore()); three failures within 60 minutes trip it: one `breaker`
//   issue, one #web-pm item, `restart-waiting` on each stopped ticket, and kind
//   `canary` on main's head. It writes `tripped`, `at`, `sha`, `channel` and `ts`
//   for the `self-check` job.
// STEP=self-check (breaker.yml's `self-check` job): every 2 minutes it reads the
// canaries on that commit and after it, finished since the trip
// (selfCheckState()). Both pass: `restart-waiting` comes off the breaker's
// tickets (they stay `needs-human`), it comments and closes the issue and says
// so in the item's thread. Either fails, or no result in 30 minutes: it
// comments, says so in the thread, and the issue stays open.
//
// Tokens: GITHUB_TOKEN is chesamel-bot's (Issues write; Contents write for
// main's commits and repository_dispatch); JOB_TOKEN the job's own, for the
// run's jobs (actions: read) and the canary checks (checks: read).
//
//   STEP=count RUN_ID=… GITHUB_TOKEN=… JOB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/breaker.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, BREAKER, RESTART_WAITING, ticketOf } from './engine.ts';
import { HttpError, all, api, dispatch, labels, post, removeLabel, repo, type Issue } from './github.ts';
import { fetchWithLimit } from './rate-limit.ts';
import { postToSlack } from './slack.ts';
import { CANARY_WAIT_MINUTES, readCanaryChecks, readSystemMerge } from './canary-hold.ts';
import {
  AGENT_WORKFLOWS,
  TRIP_MINUTES,
  breakerIssue,
  breakerOfComment,
  breakerText,
  candidates,
  labelsToWait,
  lastTrip,
  openCircuitBreaker,
  readMore,
  restartComment,
  runOutcome,
  selfCheckPayload,
  selfCheckState,
  selfCheckStep,
  selfCheckText,
  subjectOf,
  tripOf,
  waitsForBreaker,
  type AgentRun,
  type ApiRun,
  type CountedRun,
  type RunJob,
} from './breaker-rules.ts';
import type { Outcome } from './breaker-outcome.ts';

const env = (k: string) => process.env[k] ?? '';
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};
const runUrl = `${env('GITHUB_SERVER_URL') || 'https://github.com'}/${repo}/actions/runs/${env('GITHUB_RUN_ID')}`;
/** Between the self-check's looks. */
const POLL_MS = Number(env('BREAKER_POLL_MS') || 120_000);
/** Looks at most: past the 30 minutes, with room for a canary that recorded late. */
const MAX_LOOKS = Math.ceil(((CANARY_WAIT_MINUTES + 10) * 60_000) / Math.max(POLL_MS, 1)) + 1;
/** At most this many runs' jobs are read in one count. */
const MAX_READS = 30;
/** Runs created this long ago may still have ended within the hour: a 120-minute cap, its queue and a limit wait. */
const LISTED_HOURS = 4;

type Comment = { user: { login: string } | null; created_at: string; body: string | null };

/** A read with the job's own token (actions: read, checks: read): chesamel-bot's App holds neither. */
async function jobRead<T>(path: string): Promise<T> {
  const res = await fetchWithLimit(`https://api.github.com/repos/${repo}${path}`, {
    headers: { authorization: `Bearer ${env('JOB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const output = (pairs: Record<string, string | number>) => {
  if (!env('GITHUB_OUTPUT')) return;
  appendFileSync(env('GITHUB_OUTPUT'), Object.entries(pairs).map(([k, v]) => `${k}=${v}\n`).join(''));
};

const outcomes = new Map<number, Outcome>();
async function outcomeOf(id: number): Promise<Outcome> {
  if (!outcomes.has(id)) outcomes.set(id, runOutcome((await jobRead<{ jobs: RunJob[] }>(`/actions/runs/${id}/jobs?filter=latest&per_page=100`)).jobs));
  return outcomes.get(id)!;
}

/** The agent runs created in the last LISTED_HOURS hours that may count, newest first. */
async function agentRuns(since: string | null): Promise<AgentRun[]> {
  const from = new Date(Date.now() - LISTED_HOURS * 3_600_000).toISOString().replace(/\.\d+Z$/, 'Z');
  const runs: ApiRun[] = [];
  for (const file of AGENT_WORKFLOWS) {
    runs.push(...(await jobRead<{ workflow_runs: ApiRun[] }>(`/actions/workflows/${file}/runs?status=completed&created=${encodeURIComponent(`>=${from}`)}&per_page=100`)).workflow_runs);
  }
  return candidates(runs, since);
}

/** Reads outcomes newest first while readMore() says so; the runs read, with their outcomes. */
async function readStreak(runs: AgentRun[]): Promise<CountedRun[]> {
  const read: CountedRun[] = [];
  for (const r of runs) {
    if (read.length >= MAX_READS || !readMore(read, r)) break;
    read.push({ ...r, outcome: await outcomeOf(r.id) });
  }
  return read;
}

/** The ticket a run worked: its run name's number, or that pull request's ticket. */
async function ticketOfRun(r: AgentRun): Promise<number | null> {
  const n = subjectOf(r.title);
  if (!n) return null;
  const issue = await api<Issue>(`/issues/${n}`).catch((e: HttpError) => {
    if (e.status === 404) return null;
    throw e;
  });
  if (!issue) return null;
  if (!issue.pull_request) return n;
  const pull = await api<{ body: string | null; head: { ref: string } }>(`/pulls/${n}`);
  return ticketOf(pull.body, pull.head.ref);
}

/** `restart-waiting` and the breaker's comment on the ticket a failed run stopped, unless it isn't stopped or waits already. */
async function hold(r: AgentRun, breaker: number) {
  const n = await ticketOfRun(r);
  if (!n) return say(`${r.title}: no ticket to hold`);
  const t = await api<Issue>(`/issues/${n}`);
  if (!labelsToWait({ state: t.state, labels: labels(t) })) return say(`#${n} (${r.title}): not held (closed, not needs-human, or waiting already)`);
  await post(`/issues/${n}/labels`, { labels: [RESTART_WAITING] });
  await post(`/issues/${n}/comments`, { body: restartComment(breaker) });
  say(`#${n} (${r.title}): ${RESTART_WAITING}, until #${breaker} is resumed`);
}

function pmChannel(): string {
  const channels = (JSON.parse(readFileSync('.github/policy/channels.json', 'utf8')) as { channels: { id: string; kind: string }[] }).channels;
  const channel = channels.find((c) => c.kind === 'project-manager')?.id;
  if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
  return channel;
}

async function trip(runs: CountedRun[]) {
  await post('/labels', { name: BREAKER, color: 'b60205', description: 'Holds the fill: a canary failed (#1290) or the circuit breaker tripped (#1292)' }).catch((e: HttpError) => {
    if (e.status !== 422) throw e; // it exists
  });
  const merge = await readSystemMerge(api);
  const head = await api<{ sha: string }>('/commits/main');
  const opened = await post<{ number: number; created_at: string }>('/issues', breakerIssue({ runs, merge, repo, run: runUrl }));
  say(`Tripped: opened #${opened.number} for ${runs.map((r) => r.title).join(', ')}`);
  output({ tripped: opened.number, at: opened.created_at, sha: head.sha });
  try {
    const channel = pmChannel();
    const ts = await postToSlack({ channel, text: breakerText({ issue: opened.number, runs, merge, repo }) }, env('SLACK_BOT_TOKEN'));
    output({ channel, ts });
    say('Told #web-pm once');
  } catch (e) {
    say(`::warning::#web-pm: couldn't post breaker #${opened.number}: ${(e as Error).message}`);
  }
  // The self-check first, so a ticket that can't be read never keeps the canaries from starting.
  await dispatch(selfCheckPayload(opened.number, head.sha));
  say(`Self-check: the canaries start on ${head.sha.slice(0, 7)}`);
  for (const r of runs) await hold(r, opened.number);
}

async function count() {
  const id = Number(env('RUN_ID'));
  if (!id) throw new Error('RUN_ID is required');
  const outcome = await outcomeOf(id);
  if (outcome !== 'failed') return say(`Run ${id} counts as ${outcome}: nothing to do`);
  const issues = (await all<Issue & { created_at: string }>(`/issues?state=all&labels=${BREAKER}`, 300)).filter((i) => !i.pull_request);
  const open = openCircuitBreaker(issues);
  const since = lastTrip(issues);
  if (open) {
    // Each failed run since the breaker opened stopped a ticket that waits too.
    const failed = (await readAll(await agentRuns(since))).filter((r) => r.outcome === 'failed');
    say(`Circuit breaker #${open} is open: ${failed.length} failed run(s) since it opened`);
    for (const r of failed) await hold(r, open);
    return;
  }
  const streak = await readStreak(await agentRuns(since));
  const tripped = tripOf(streak);
  if (!tripped) return say(`No trip: ${streak.filter((r) => r.outcome === 'failed').length} failed in a row within ${TRIP_MINUTES} minutes (${streak.map((r) => `${r.title} ${r.outcome}`).join(', ') || 'none read'})`);
  await trip(tripped);
}

/** Every run's outcome, at most MAX_READS. */
async function readAll(runs: AgentRun[]): Promise<CountedRun[]> {
  const read: CountedRun[] = [];
  for (const r of runs.slice(0, MAX_READS)) read.push({ ...r, outcome: await outcomeOf(r.id) });
  return read;
}

/** The open tickets waiting for this breaker (its restart comment the newest of chesamel-bot's). */
async function waitingFor(breaker: number): Promise<number[]> {
  const out: number[] = [];
  for (const i of (await all<Issue>(`/issues?state=open&labels=${RESTART_WAITING}`, 200)).filter((i) => !i.pull_request)) {
    const comments = await all<Comment>(`/issues/${i.number}/comments`, 1000);
    if (!waitsForBreaker(labels(i), comments)) continue;
    const newest = comments.filter((c) => c.user?.login === BOT).sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
    if (breakerOfComment(newest?.body) === breaker) out.push(i.number);
  }
  return out;
}

async function selfCheck() {
  const issue = Number(env('ISSUE'));
  const at = env('AT');
  const sha = env('SHA');
  if (!issue || !at || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('ISSUE, AT and SHA are required');
  const head = { sha, at, subject: '' };
  const get = <T>(path: string): Promise<T> => (path.includes('/check-runs') ? jobRead<T>(path) : api<T>(path));
  const thread = async (text: string) => {
    if (!env('SLACK_TS') || !env('SLACK_CHANNEL')) return say('No #web-pm item to reply in');
    await postToSlack({ channel: env('SLACK_CHANNEL'), thread: env('SLACK_TS'), text }, env('SLACK_BOT_TOKEN')).catch((e: Error) => say(`::warning::#web-pm: couldn't reply: ${e.message}`));
  };
  for (let look = 1; look <= MAX_LOOKS; look++) {
    const now = await api<Issue>(`/issues/${issue}`);
    const state = selfCheckState({ head, checks: await readCanaryChecks(get, head), now: new Date() });
    const step = selfCheckStep(state, now.state === 'open');
    if (step.do === 'wait') {
      await new Promise((r) => setTimeout(r, POLL_MS));
      continue;
    }
    if (step.do === 'stop') return say(`Stopped: ${step.why}`);
    if (step.do === 'pass') {
      const tickets = await waitingFor(issue);
      for (const n of tickets) await removeLabel(n, RESTART_WAITING);
      await post(`/issues/${issue}/comments`, { body: selfCheckText({ issue, passed: true, state, tickets, md: true }) });
      await post(`/issues/${issue}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
      await thread(selfCheckText({ issue, passed: true, state, tickets, md: false }));
      return say(`Self-check passed: closed #${issue}; ${tickets.map((n) => `#${n}`).join(', ') || 'no ticket'} stay needs-human`);
    }
    await post(`/issues/${issue}/comments`, { body: selfCheckText({ issue, passed: false, state, tickets: [], md: true }) });
    await thread(selfCheckText({ issue, passed: false, state, tickets: [], md: false }));
    return say(`Self-check failed: #${issue} stays open`);
  }
  throw new Error(`The self-check was still pending after ${MAX_LOOKS} looks`);
}

try {
  if (env('STEP') === 'count') await count();
  else if (env('STEP') === 'self-check') await selfCheck();
  else throw new Error('STEP must be count or self-check');
} finally {
  if (env('GITHUB_STEP_SUMMARY')) appendFileSync(env('GITHUB_STEP_SUMMARY'), `## Circuit breaker (#1292)\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
