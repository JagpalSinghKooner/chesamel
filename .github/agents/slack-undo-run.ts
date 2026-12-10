// Undo one live change from #web-pm (#970): the network side. The rules and
// words are in slack-undo.ts. Three entry points:
// - UNDO_BUTTONS and UNDO_THREAD_COMMANDS, registered in slack-pm-receive.ts
//   (the `slack` job): the undo ticket and its note with chesamel-records'
//   token (RECORDS_TOKEN, #1248), `ready-for-agent` with chesamel-bot's;
// - postLiveItem() and tellUndone(), called by slack-live.ts (production-check.yml's
//   `live` job, chesamel-bot's token: Issues write).
// A Slack error is a warning, never a failed run.

import { readFileSync } from 'node:fs';
import { BOT, READY, ticketOf } from './engine.ts';
import { postToSlack } from './slack.ts';
import { parseChannels, parseRequest } from './slack-intake.ts';
import { isSlackRequest } from './slack-approval.ts';
import { PM_ACTION, parseApproveValue, pmChannelOf, postPmItem } from './slack-pm.ts';
import type { PmButton, PmCommand, PmContext, PmItemRef } from './slack-pm-receive.ts';
import { UNDO_REPLY, isUndoCommand, liveItem, toldUndone, undoTicket, undoTicketOf, undoTicketRecord, undoneRecord } from './slack-undo.ts';
import { trustedUndoOf } from '../policy/slack-undo.ts';
import { openUndoTicket, postRecord, pressOf } from './slack-records.ts';
import { pmApprovedBy } from '../policy/slack-approved.ts';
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
  const already = undoTicketOf(await all<Comment>(`/issues/${pr}/comments`, 1000));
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
  // #1248: the ticket and its note are chesamel-records'; chesamel-bot adds `ready-for-agent` last.
  const press = pressOf(ctx.p);
  const opened = await openUndoTicket({ title: t.title, body: t.body, labels: roles }, press);
  // The note straight away, so a second press points here.
  await postRecord(pr, undoTicketRecord({ ticket: opened.number, by: ctx.person.name }), press);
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
 * The Slack request thread the undone pull request's change came from: its
 * ticket's parent, a `slack-request` chesamel-bot wrote (as slack-live.ts
 * reads it), or null when it has none.
 */
async function requestThreadOf(pr: number): Promise<{ channel: string; thread: string } | null> {
  const pull = await api<MergedPull>(`/pulls/${pr}`).catch((e: HttpError) => notFound<MergedPull>(e));
  const ticket = pull ? ticketOf(pull.body, pull.head.ref) : null;
  const parent = ticket ? await api<Issue>(`/issues/${ticket}/parent`).catch((e: HttpError) => notFound<Issue>(e)) : null;
  const record = parent && isSlackRequest({ labels: labels(parent), author: parent.user?.login ?? '' }) ? parseRequest(parent.body) : null;
  return record ? { channel: record.channel, thread: record.thread } : null;
}

/**
 * slack-live.ts: when the merged pull request is an undo's (its ticket,
 * chesamel-records', opens with the marker, #1248), tells "Undone, now live" once, the
 * record written first: in the Undo thread in #web-pm, and in the Slack
 * request's thread when the undone change came from one (the Project Manager,
 * 8 Dec, on #970). Returns a summary line, or null when it is no undo.
 */
export async function tellUndone(o: { pull: { number: number; body: string | null; head: { ref: string } }; sha: string; checked: string; run: string }): Promise<string | null> {
  const ticket = ticketOf(o.pull.body, o.pull.head.ref);
  if (!ticket) return null;
  const issue = await api<Issue>(`/issues/${ticket}`).catch((e: HttpError) => notFound<Issue>(e));
  const undo = issue && !issue.pull_request ? trustedUndoOf({ author: issue.user?.login, body: issue.body }) : null;
  if (!undo) return null;
  if (toldUndone(await all<Comment>(`/issues/${o.pull.number}/comments`, 1000), BOT)) return null;
  // Read before the record, so a failed read leaves nothing told and the next passing check tries again.
  const request = await requestThreadOf(undo.pr);
  await post(`/issues/${o.pull.number}/comments`, { body: undoneRecord({ sha: o.sha, checked: o.checked, run: o.run, thread: undo.thread }) });
  const text = UNDO_REPLY.undone(undo.pr, issue!.title);
  const pm = pmChannelOf(channels());
  const threads = [...(pm ? [{ where: '#web-pm', channel: pm.id, thread: undo.thread }] : []), ...(request ? [{ where: 'the Slack request', ...request }] : [])];
  if (!pm) console.log('::warning::channels.json has no project-manager channel (#web-pm)');
  for (const t of threads) {
    try {
      await postToSlack({ channel: t.channel, thread: t.thread, text }, process.env.SLACK_BOT_TOKEN ?? '');
    } catch (e) {
      console.log(`::warning::#${o.pull.number}: "Undone, now live" couldn't be posted in ${t.where}'s thread: ${(e as Error).message}`);
    }
  }
  return `#${o.pull.number} (undo #${ticket} of #${undo.pr}): told ${threads.map((t) => `${t.where}'s thread`).join(' and ') || 'no thread'} "Undone, now live", merged as ${o.sha.slice(0, 7)}`;
}

/**
 * slack-pm-post.ts MODE=pr, after a green `Agent review`: an undo's pull
 * request (its ticket, chesamel-records', opens with the marker, #1248) is put to the Project Manager
 * with Approve on its head, on their list or not; the press counts for their
 * list too (#1046, ADR-0018 decision 3), and slack-pm-post.ts adds what it
 * touches there. Null when it is no undo; a reason when nothing is posted.
 */
export async function undoWaiting(o: { n: number; ticket: number; title: string; sha: string }): Promise<PmItem | string | null> {
  const issue = await api<Issue>(`/issues/${o.ticket}`).catch((e: HttpError) => notFound<Issue>(e));
  const undo = issue && !issue.pull_request ? trustedUndoOf({ author: issue.user?.login, body: issue.body }) : null;
  if (!undo) return null;
  if (pmApprovedBy(await all<Comment>(`/issues/${o.n}/comments`, 1000), o.sha)) return `#${o.n}: the undo of #${undo.pr} is already approved in Slack on ${o.sha.slice(0, 7)}`;
  return { kind: 'pr-waiting', number: o.n, pr: true, title: o.title, repo, approveSha: o.sha };
}
