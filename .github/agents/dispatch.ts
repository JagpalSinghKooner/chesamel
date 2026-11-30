// The dispatcher (#17 item 2): a plain script, no model call. Run by
// .github/workflows/dispatcher.yml on every repository_dispatch, with the
// workflow's own GITHUB_TOKEN: issues write for labels, actions write to start
// Role jobs. Two steps:
//
// - STEP=event: what this one payload asks for (a restart's label, a
//   `request-done`, a `fix` round (#24), conflicted agent pull requests after a merge). Outside the
//   concurrency group, since GitHub keeps only one pending run per group and
//   would drop an event.
// - STEP=fill: fills free slots from the frontier. In the `dispatcher` group,
//   one at a time, so two events never start the same ticket. It reads all
//   state afresh, so a pending fill GitHub replaces loses nothing.
//
//   DRY_RUN=1 STEP=fill GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo GITHUB_EVENT_PATH=event.json node .github/agents/dispatch.ts

import { appendFileSync, readFileSync } from 'node:fs';
import {
  AGENT_PR,
  IN_PROGRESS,
  NEEDS_HUMAN,
  NEEDS_INFO,
  READY,
  notFrontier,
  payloadProblem,
  plan,
  roleWorkflow,
  ticketOf,
  type Payload,
  type Ticket,
} from './engine.ts';
import { all, api, labels, openBlockers, post, removeLabel, type Issue } from './github.ts';

const dryRun = !!process.env.DRY_RUN;
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: Payload };
const payload = event.client_payload ?? null;
const log: string[] = [];
const say = (line: string) => {
  console.log(line);
  log.push(line);
};

async function roleWorkflows(): Promise<Set<string>> {
  const res = await api<{ workflows: { path: string; state: string }[] }>('/actions/workflows?per_page=100');
  return new Set(res.workflows.filter((w) => w.state === 'active').map((w) => w.path.split('/').pop()!));
}

async function startJob(file: string, inputs: Record<string, string>) {
  if (dryRun) return say(`(dry run) would start ${file} ${JSON.stringify(inputs)}`);
  await post(`/actions/workflows/${file}/dispatches`, { ref: 'main', inputs });
  say(`Started ${file} ${JSON.stringify(inputs)}`);
}

/** The ticket's open agent pull request, found by its `<n>-` branch. */
async function agentPull(n: number) {
  const open = (await all<Issue>(`/issues?state=open&labels=${AGENT_PR}`, 200)).filter((i) => i.pull_request);
  for (const i of open) {
    const p = await api<{ number: number; head: { ref: string }; body: string | null }>(`/pulls/${i.number}`);
    if (ticketOf(p.body, p.head.ref) === n) return p.number;
  }
  return null;
}

/**
 * Q1 and decision 15: the Project Manager's answer takes the stop label off,
 * so the ticket rejoins the frontier. A ticket whose agent pull request is
 * open (a `needs-human` after review, #24 Q3) gets one more fix round on that
 * pull request instead, with the Project Manager's comment as input.
 */
async function restart(n: number, workflows: Set<string>) {
  const issue = await api<Issue>(`/issues/${n}`);
  const stops = labels(issue).filter((l) => l === NEEDS_INFO || l === NEEDS_HUMAN);
  if (!dryRun) for (const l of stops) await removeLabel(n, l);
  say(`Restart #${n}: removed ${stops.join(', ') || 'nothing (already cleared)'}`);
  const pr = await agentPull(n);
  if (!pr || !workflows.has(roleWorkflow('developer'))) return;
  // The Project Manager may both comment and take the label off: two
  // restarts, but only one fix round.
  if (await fixRunning(n)) return say(`#${n}: a fix run is already queued or running`);
  if (!dryRun) {
    await removeLabel(pr, NEEDS_HUMAN);
    await post(`/issues/${n}/labels`, { labels: [IN_PROGRESS] });
  }
  say(`#${n} has pull request #${pr} open: one more fix round (#24 Q3)`);
  await startJob(roleWorkflow('developer'), { ticket: String(n), mode: 'fix' });
}

/** A Developer fix run for ticket `n` already queued or running (its run-name is `Developer: fix #<n>`). */
async function fixRunning(n: number) {
  for (const status of ['queued', 'in_progress', 'waiting', 'pending']) {
    const res = await api<{ workflow_runs: { display_title: string }[] }>(`/actions/workflows/${roleWorkflow('developer')}/runs?status=${status}&per_page=100`);
    if (res.workflow_runs.some((r) => r.display_title === `Developer: fix #${n}`)) return true;
  }
  return false;
}

/** #24: `Agent review` sent the pull request back or found a red check. */
async function fix(n: number, workflows: Set<string>) {
  const file = roleWorkflow('developer');
  if (!workflows.has(file)) return say(`No ${file}: #${n}'s fix round can't start`);
  await startJob(file, { ticket: String(n), mode: 'fix' });
}

/** Q11: the Coordinator's whole-request check, once role-coordinator.yml exists (#79). */
async function requestDone(parent: number, workflows: Set<string>) {
  const file = roleWorkflow('coordinator');
  if (!workflows.has(file)) return say(`#${parent} closed with its last child; no ${file} yet, so no whole-request check (#79)`);
  await startJob(file, { ticket: String(parent), mode: 'request-done' });
}

/** Q7 and Q9: after a merge, an open agent pull request that now conflicts gets main merged in. */
async function conflicts(workflows: Set<string>) {
  const file = roleWorkflow('developer');
  if (!workflows.has(file)) return;
  const open = (await all<Issue>(`/issues?state=open&labels=${AGENT_PR}`, 200)).filter((i) => i.pull_request);
  for (const pr of open) {
    let state = 'unknown';
    let ref = '';
    // GitHub computes mergeability lazily after a merge: ask a few times.
    for (let i = 0; i < 6; i++) {
      const p = await api<{ mergeable: boolean | null; mergeable_state: string; head: { ref: string }; body: string | null }>(`/pulls/${pr.number}`);
      ref = p.head.ref;
      state = p.mergeable_state;
      if (p.mergeable !== null) break;
      await new Promise((r) => setTimeout(r, 10_000));
    }
    if (state !== 'dirty') continue;
    const ticket = ticketOf(pr.body, ref);
    if (!ticket) {
      say(`#${pr.number} conflicts but names no ticket; left for the Project Manager`);
      continue;
    }
    await startJob(file, { ticket: String(ticket), mode: 'rebase' });
  }
}

async function fill(workflows: Set<string>, preferred: number | null) {
  const ready = (await all<Issue>(`/issues?state=open&labels=${READY}`, 500)).filter((i) => !i.pull_request);
  const flying = (await all<Issue>(`/issues?state=open&labels=${IN_PROGRESS}`, 100)).filter((i) => !i.pull_request);
  const byNumber = new Map<number, Issue>([...ready, ...flying].map((i) => [i.number, i]));
  const tickets: Ticket[] = [];
  for (const i of byNumber.values()) {
    const t: Ticket = { number: i.number, open: i.state === 'open', author: i.user?.login ?? '', labels: labels(i), openBlockers: [] };
    // Only look up blockers for tickets that pass every other test.
    if (notFrontier(t) === null) t.openBlockers = await openBlockers(i.number);
    tickets.push(t);
  }
  const p = plan(tickets, workflows, preferred);
  say(`In flight: ${p.inFlight.map((n) => `#${n}`).join(', ') || 'none'}`);
  for (const s of p.skipped) say(`Skipped #${s.ticket}: ${s.reason}`);
  if (!p.start.length) say('Nothing to start');
  for (const s of p.start) {
    if (!dryRun) await post(`/issues/${s.ticket}/labels`, { labels: [IN_PROGRESS] });
    try {
      await startJob(roleWorkflow(s.role), { ticket: String(s.ticket), mode: 'build' });
    } catch (err) {
      if (!dryRun) await removeLabel(s.ticket, IN_PROGRESS);
      throw err;
    }
  }
}

async function main() {
  const problem = payloadProblem(payload);
  if (problem) {
    say(`Ignored: ${problem}`);
    return;
  }
  const p = payload!;
  say(`Payload: ${JSON.stringify(p)}`);
  const workflows = await roleWorkflows();
  if (process.env.STEP === 'event') {
    if (p.kind === 'restart') await restart(p.ticket!, workflows);
    if (p.kind === 'fix') await fix(p.ticket!, workflows);
    if (p.kind === 'request-done') await requestDone(p.ticket!, workflows);
    if (p.kind === 'merged') await conflicts(workflows);
    return;
  }
  if (process.env.STEP !== 'fill') throw new Error('STEP must be event or fill');
  await fill(workflows, p.kind === 'manual' ? p.ticket : null);
}

try {
  await main();
} finally {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Dispatcher (${process.env.STEP})\n\n${log.map((l) => `- ${l}`).join('\n')}\n`);
}
