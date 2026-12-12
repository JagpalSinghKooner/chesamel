// Undo on a breaker's #web-pm item (#1293): the `slack` job's side. The rules
// and words are in agent-undo.ts. Registered in slack-pm-receive.ts
// PM_BUTTONS, so pmStep() has already checked it is the Project Manager's
// press: anyone else's is recorded only and never reaches here.
//
// Writes: the undo ticket and its press record with chesamel-records' token
// (RECORDS_TOKEN, slack-records.ts; no fallback to chesamel-bot), then
// role-harness-developer.yml in mode `undo` started with the job's own token
// (JOB_TOKEN, Actions write). It reads with chesamel-bot's (GITHUB_TOKEN).

import { BOT, BREAKER } from './engine.ts';
import { HttpError, all, api, labels, repo, type Issue } from './github.ts';
import { openUndoTicket, postRecord, pressOf } from './slack-records.ts';
import { undoTicketOf } from './slack-undo.ts';
import { AGENT_UNDO_ACTION, AGENT_UNDO_MODE, AGENT_UNDO_REPLY, AGENT_UNDO_ROLE, AGENT_UNDO_WORKFLOW, agentUndoRecord, agentUndoTicket, parseAgentUndoValue } from './agent-undo.ts';
import type { PmButton, PmContext } from './slack-pm-receive.ts';

type Comment = { user: { login: string } | null; body: string | null };
type MergedPull = { number: number; title: string; merged_at: string | null; merge_commit_sha: string | null };

/** What the press reads and writes, so the spec can run it without a network. */
export interface AgentUndoDeps {
  issue(n: number): Promise<Issue | null>;
  pull(n: number): Promise<MergedPull | null>;
  comments(n: number): Promise<Comment[]>;
  /** Pull requests (any state) on a `<ticket>-` branch. */
  pullsOf(ticket: number): Promise<number[]>;
  openTicket(t: { title: string; body: string; labels: string[] }): Promise<{ number: number }>;
  record(pr: number, body: string): Promise<void>;
  /** Starts role-harness-developer.yml in mode `undo` for the ticket. */
  start(ticket: number): Promise<void>;
}

const notFound = <T>(e: HttpError): T | null => {
  if (e.status === 404) return null;
  throw e;
};

/** Whether `issue` is a breaker issue chesamel-bot opened for this merge commit (#1290's names the full sha; #1292's must too). */
export const isBreakerFor = (issue: Issue | null, sha: string) =>
  !!issue && !issue.pull_request && issue.user?.login === BOT && labels(issue).includes(BREAKER) && (issue.body ?? '').includes(sha);

/**
 * The Project Manager's Undo press on a breaker's item: one undo ticket and
 * one revert run per merged pull request; a second press only points to them.
 */
export async function agentUndoPress(deps: AgentUndoDeps, ctx: Pick<PmContext, 'say' | 'here'> & { person: { name: string } }, value: string): Promise<string> {
  const v = parseAgentUndoValue(value);
  if (!v) return `#web-pm: recorded only: an Undo with a bad value ${JSON.stringify(value)}`;
  if (!isBreakerFor(await deps.issue(v.breaker), v.sha)) {
    await ctx.say(AGENT_UNDO_REPLY.notBreaker(v.breaker));
    return `#web-pm: Undo on #${v.breaker}: not a breaker issue for ${v.sha.slice(0, 7)}, nothing opened`;
  }
  const pull = await deps.pull(v.pr);
  if (!pull?.merged_at || !pull.merge_commit_sha) {
    await ctx.say(AGENT_UNDO_REPLY.notMerged(v.pr));
    return `#web-pm: Undo on #${v.pr}: not merged, nothing opened`;
  }
  if (pull.merge_commit_sha !== v.sha) {
    await ctx.say(AGENT_UNDO_REPLY.moved(v.pr));
    return `#web-pm: Undo on #${v.pr}: merged as ${pull.merge_commit_sha.slice(0, 7)}, not ${v.sha.slice(0, 7)}, nothing opened`;
  }
  const already = undoTicketOf(await deps.comments(v.pr));
  if (already) {
    const [pr] = await deps.pullsOf(already);
    await ctx.say(AGENT_UNDO_REPLY.already(v.pr, already, pr ?? null));
    return `#web-pm: Undo on #${v.pr}: already being undone in #${already}${pr ? ` (pull request #${pr})` : ''}`;
  }
  const t = agentUndoTicket({ pr: v.pr, sha: v.sha, thread: ctx.here.thread, title: pull.title, breaker: v.breaker, by: ctx.person.name });
  const opened = await deps.openTicket({ title: t.title, body: t.body, labels: [AGENT_UNDO_ROLE] });
  // The record straight away, so a second press points here.
  await deps.record(v.pr, agentUndoRecord({ ticket: opened.number, breaker: v.breaker, by: ctx.person.name }));
  try {
    await deps.start(opened.number);
  } catch (e) {
    await ctx.say(AGENT_UNDO_REPLY.notStarted(opened.number));
    throw e;
  }
  await ctx.say(AGENT_UNDO_REPLY.started(v.pr, opened.number));
  return `#web-pm: Undo on breaker #${v.breaker} by ${ctx.person.name}: opened #${opened.number} and started its no-model revert of ${v.sha.slice(0, 7)} (#${v.pr})`;
}

/** The live deps: GitHub through chesamel-bot's token, the writes through chesamel-records', the start through the job's own. */
export function liveDeps(ctx: PmContext): AgentUndoDeps {
  const press = pressOf(ctx.p);
  return {
    issue: (n) => api<Issue>(`/issues/${n}`).catch((e: HttpError) => notFound<Issue>(e)),
    pull: (n) => api<MergedPull>(`/pulls/${n}`).catch((e: HttpError) => notFound<MergedPull>(e)),
    comments: (n) => all<Comment>(`/issues/${n}/comments`, 1000),
    pullsOf: async (ticket) => (await all<{ number: number; head: { ref: string } }>('/pulls?state=all&sort=created&direction=desc', 300)).filter((p) => p.head.ref.startsWith(`${ticket}-`)).map((p) => p.number),
    openTicket: (t) => openUndoTicket(t, press),
    record: (pr, body) => postRecord(pr, body, press),
    start: async (ticket) => {
      const token = process.env.JOB_TOKEN ?? '';
      if (!token) throw new Error(`No JOB_TOKEN: #${ticket}'s revert can't be started`);
      const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${AGENT_UNDO_WORKFLOW}/dispatches`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
        body: JSON.stringify({ ref: 'main', inputs: { ticket: String(ticket), mode: AGENT_UNDO_MODE } }),
      });
      if (!res.ok) throw new Error(`${AGENT_UNDO_WORKFLOW} for #${ticket}: ${res.status} ${await res.text()}`);
    },
  };
}

/** slack-pm-receive.ts PM_BUTTONS: Undo on a breaker's item. */
export const AGENT_UNDO_BUTTONS: Record<string, PmButton> = { [AGENT_UNDO_ACTION]: (ctx, value) => agentUndoPress(liveDeps(ctx), ctx, value) };
