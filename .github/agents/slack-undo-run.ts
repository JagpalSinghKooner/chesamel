// Undo one live change from #web-pm (#970): the network side. The rules and
// words are in slack-undo.ts. Three entry points:
// - UNDO_BUTTONS and UNDO_THREAD_COMMANDS, registered in slack-pm-receive.ts
//   (the `slack` job, chesamel-bot's token: Issues write);
// - postLiveItem() and tellUndone(), called by slack-live.ts (production-check.yml's
//   `live` job, chesamel-bot's token: Issues write).
// A Slack error is a warning, never a failed run.

import { readFileSync } from 'node:fs';
import { BOT, READY, ticketOf } from './engine.ts';
import { postToSlack } from './slack.ts';
import { parseChannels } from './slack-intake.ts';
import { PM_ACTION, parseApproveValue, pmChannelOf, postPmItem } from './slack-pm.ts';
import type { PmButton, PmCommand, PmContext, PmItemRef } from './slack-pm-receive.ts';
import { UNDO_REPLY, isUndoCommand, liveItem, toldUndone, undoTicket, undoTicketOf, undoTicketRecord, undoneRecord } from './slack-undo.ts';
import { undoOf } from '../policy/slack-undo.ts';
import { pmApprovedBy } from '../policy/slack-approved.ts';
import { pmOnly, type ChangedFile } from '../policy/policy.ts';
import type { PmItem } from './slack-pm.ts';
import { HttpError, all, api, labels, post, repo, type Issue } from './github.ts';

type Comment = { user: { login: string } | null; body: string | null };
type MergedPull = { number: number; title: string; body: string | null; merged_at: string | null; merge_commit_sha: string | null; head: { ref: string } };

const channels = () => parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const notFound = <T>(e: HttpError): T | null => {
  if (e.status === 404) return null;
  throw e;
};

/**
 * Undo, or "undo" typed in an "It's live" thread (decision 34): opens the
 * undo ticket for the original ticket's Role, `ready-for-agent` last, and
 * records it on the merged pull request; a second press points to it.
 */
async function undoLive(ctx: PmContext, pr: number, sha: string | null): Promise<string> {
  const pull = await api<MergedPull>(`/pulls/${pr}`).catch((e: HttpError) => notFound<MergedPull>(e));
  if (!pull?.merged_at || !pull.merge_commit_sha) {
    await ctx.say(UNDO_REPLY.notMerged(pr));
    return `#web-pm: Undo on #${pr}: not merged, nothing opened`;
  }
  if (sha && sha !== pull.merge_commit_sha) {
    await ctx.say(UNDO_REPLY.moved(pr));
    return `#web-pm: Undo on #${pr}: merged as ${pull.merge_commit_sha.slice(0, 7)}, not ${sha.slice(0, 7)}, nothing opened`;
  }
  const already = undoTicketOf(await all<Comment>(`/issues/${pr}/comments`, 1000), BOT);
  if (already) {
    await ctx.say(UNDO_REPLY.already(pr, already));
    return `#web-pm: Undo on #${pr}: already being undone in #${already}`;
  }
  const ticket = ticketOf(pull.body, pull.head.ref);
  const original = ticket ? await api<Issue>(`/issues/${ticket}`).catch((e: HttpError) => notFound<Issue>(e)) : null;
  const roles = original && !original.pull_request ? labels(original).filter((l) => l.startsWith('role:')) : [];
  if (!ticket || roles.length !== 1) {
    await ctx.say(UNDO_REPLY.noRole(pr));
    return `#web-pm: Undo on #${pr}: its ticket hasn't exactly one Role, nothing opened`;
  }
  const parent = await api<Issue>(`/issues/${ticket}/parent`).catch((e: HttpError) => notFound<Issue>(e));
  const t = undoTicket({ pr, sha: pull.merge_commit_sha, thread: ctx.here.thread, title: pull.title, ticket, request: parent?.number ?? null, by: ctx.person.name });
  const opened = await post<{ number: number }>('/issues', { title: t.title, body: t.body, labels: roles });
  // The record straight away, so a second press points here; `ready-for-agent` last.
  await post(`/issues/${pr}/comments`, { body: undoTicketRecord({ ticket: opened.number, by: ctx.person.name }) });
  await post(`/issues/${opened.number}/labels`, { labels: [READY] });
  await ctx.say(UNDO_REPLY.started(pr, opened.number));
  return `#web-pm: Undo on #${pr} by ${ctx.person.name}: opened #${opened.number} (${roles[0]}) to revert ${pull.merge_commit_sha.slice(0, 7)}`;
}

const undoButton: PmButton = async (ctx, value) => {
  const v = parseApproveValue(value); // the same `<pull request>:<sha>` shape, here the merge commit
  if (!v) return `#web-pm: recorded only: an Undo with a bad value ${JSON.stringify(value)}`;
  return undoLive(ctx, v.pr, v.sha);
};

/** slack-pm-receive.ts PM_BUTTONS: Undo on an "It's live" item. */
export const UNDO_BUTTONS: Record<string, PmButton> = { [PM_ACTION.undo]: undoButton };

/** slack-pm-receive.ts PM_THREAD_COMMANDS: "undo" typed alone in an item's thread. */
export const UNDO_THREAD_COMMANDS: PmCommand<PmContext & { item: PmItemRef }>[] = [
  {
    name: 'undo',
    match: isUndoCommand,
    run: async (ctx) => {
      if (ctx.item.kind !== 'live') {
        await ctx.say(UNDO_REPLY.notLive);
        return `#web-pm: "undo" in a ${ctx.item.kind} thread: nothing undone or written`;
      }
      return undoLive(ctx, ctx.item.number, null);
    },
  },
];

/** slack-live.ts: the "It's live" item with Undo in #web-pm, for a Slack request's change. A Slack error is a warning. */
export async function postLiveItem(o: { pr: number; sha: string; title: string; request: number }): Promise<void> {
  try {
    await postPmItem(channels(), liveItem({ ...o, repo }), process.env.SLACK_BOT_TOKEN ?? '');
  } catch (e) {
    console.log(`::warning::#${o.pr}: the It's live item couldn't be posted in #web-pm: ${(e as Error).message}`);
  }
}

/**
 * slack-live.ts: when the merged pull request is an undo's (its ticket,
 * chesamel-bot's, opens with the marker), tells the Undo thread "Undone, now
 * live" once, the record written first. Returns a summary line, or null when
 * it is no undo.
 */
export async function tellUndone(o: { pull: { number: number; body: string | null; head: { ref: string } }; sha: string; checked: string; run: string }): Promise<string | null> {
  const ticket = ticketOf(o.pull.body, o.pull.head.ref);
  if (!ticket) return null;
  const issue = await api<Issue>(`/issues/${ticket}`).catch((e: HttpError) => notFound<Issue>(e));
  const undo = issue && issue.user?.login === BOT ? undoOf(issue.body) : null;
  if (!undo) return null;
  if (toldUndone(await all<Comment>(`/issues/${o.pull.number}/comments`, 1000), BOT)) return null;
  await post(`/issues/${o.pull.number}/comments`, { body: undoneRecord({ sha: o.sha, checked: o.checked, run: o.run, thread: undo.thread }) });
  try {
    const channel = pmChannelOf(channels());
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    await postToSlack({ channel: channel.id, thread: undo.thread, text: UNDO_REPLY.undone(undo.pr, issue!.title) }, process.env.SLACK_BOT_TOKEN ?? '');
  } catch (e) {
    console.log(`::warning::#${o.pull.number}: "Undone, now live" couldn't be posted in #web-pm: ${(e as Error).message}`);
  }
  return `#${o.pull.number} (undo #${ticket} of #${undo.pr}): told its #web-pm thread "Undone, now live", merged as ${o.sha.slice(0, 7)}`;
}

/**
 * slack-pm-post.ts MODE=pr, after a green `Agent review`: an undo's pull
 * request (its ticket opens with the marker) is put to the Project Manager
 * with Approve on its head, on their list or not; their list also needs their
 * GitHub approval. Null when it is no undo; a reason when nothing is posted.
 */
export async function undoWaiting(o: { n: number; ticket: number; title: string; sha: string; files: ChangedFile[] }): Promise<PmItem | string | null> {
  const issue = await api<Issue>(`/issues/${o.ticket}`).catch((e: HttpError) => notFound<Issue>(e));
  const undo = issue && !issue.pull_request ? undoOf(issue.body) : null;
  if (!undo) return null;
  if (pmApprovedBy(await all<Comment>(`/issues/${o.n}/comments`, 1000), o.sha)) return `#${o.n}: the undo of #${undo.pr} is already approved in Slack on ${o.sha.slice(0, 7)}`;
  return { kind: 'pr-waiting', number: o.n, pr: true, title: o.title, repo, approveSha: o.sha, pmGitHub: o.files.some(pmOnly) };
}
