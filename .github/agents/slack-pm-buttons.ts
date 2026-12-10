// #1219 (security review #1134, ADR-0019): a #web-pm item's Approve comes
// off once it is stale, as #932 does for a Request Summary (slack-buttons.ts),
// so a live button never invites a second press, and an old head's button
// never sits beside a newer head's item. Each item is edited with chat.update
// to the same words without its buttons, plus one line (OFF_LINE):
//
//   - "Approved by <first name>, <time>": the Project Manager's press was
//     recorded (approvedOff(), from approvePull() in slack-pm-receive.ts);
//   - "Replaced by a newer version": a newer head of the same pull request
//     was posted as a new item (replaceOlder(), from slack-pm-post.ts MODE=pr
//     and pr-check-apply.ts, straight after the post);
//   - "Merged" or "Closed": the pull request merged or closed
//     (sweepWebPmButtons(), from slack-due.ts, which runs on every dispatcher
//     run, the one after a merge included; a close without a merge is caught
//     on the next one).
//
// Every #web-pm item with Approve is kind `pr-waiting` with `approveSha` in
// its metadata (a pull request on their list, a Slack request's change put to
// them, an undo), so one rule covers them all. The button's own check of
// `approveSha` against the head is unchanged: this only takes stale buttons
// away. A failed chat.update, or an unreadable history, is a notice, never a
// failed job. No github.ts import: callers pass what they read from GitHub.

import { SLACK_API, updateSlack } from './slack.ts';
import { PM_ACTION, PM_EVENT_TYPE } from './slack-pm.ts';

/** A #web-pm message as conversations.history gives it. */
export interface WebPmMessage {
  ts?: string;
  bot_id?: string;
  text?: string;
  blocks?: unknown[];
  attachments?: { blocks?: unknown[]; color?: string }[];
  metadata?: { event_type?: string; event_payload?: unknown };
}

export type PullState = 'open' | 'merged' | 'closed';

/** The one line each edit adds, word for word (decisions 1 to 3). */
export const OFF_LINE = {
  /** Shown in each reader's own time, with UTC as Slack's fallback (as slack-running-late.ts does). */
  approved: (name: string, at: Date) => `Approved by ${name}, <!date^${Math.floor(at.getTime() / 1000)}^{time}|${at.toISOString().slice(11, 16)} UTC>`,
  replaced: 'Replaced by a newer version',
  merged: 'Merged',
  closed: 'Closed',
} as const;

const SHA = /^[0-9a-f]{40}$/;
const isActions = (b: unknown) => (b as { type?: string } | null)?.type === 'actions';

/** The item's own blocks: inside the brand bar's attachment (#1043) when it has one, else the message's. */
function contentOf(m: WebPmMessage): unknown[] {
  const att = m.attachments?.find((a) => Array.isArray(a.blocks) && a.blocks.length);
  return att?.blocks ?? m.blocks ?? [];
}

/** The pull request and head a #web-pm item waits on, from its metadata, or null for anything that is no pr-waiting item. */
function pendingOf(m: WebPmMessage): { ts: string; number: number; sha: string } | null {
  if (!m.bot_id || !m.ts || m.metadata?.event_type !== PM_EVENT_TYPE) return null;
  const p = m.metadata.event_payload as { kind?: unknown; number?: unknown; sha?: unknown } | undefined;
  if (p?.kind !== 'pr-waiting' || !Number.isInteger(p.number) || (p.number as number) < 1 || typeof p.sha !== 'string' || !SHA.test(p.sha)) return null;
  return { ts: m.ts, number: p.number as number, sha: p.sha };
}

/** A #web-pm item whose Approve is still on it: its `ts`, pull request and head. Null otherwise. */
export function approveItemOf(m: WebPmMessage): { ts: string; number: number; sha: string } | null {
  const i = pendingOf(m);
  if (!i) return null;
  const live = contentOf(m).some((b) => isActions(b) && ((b as { elements?: { action_id?: string }[] }).elements ?? []).some((e) => e.action_id === PM_ACTION.approve));
  return live ? i : null;
}

/**
 * The item's words without its buttons, plus `line` (a context block, and a
 * line of the fallback text). Null when no button is left to take off.
 */
export function withoutApprove(m: WebPmMessage, line: string): { text: string; blocks: unknown[] } | null {
  const content = contentOf(m);
  if (!content.some(isActions)) return null;
  return { text: `${m.text ?? ''}\n${line}`, blocks: [...content.filter((b) => !isActions(b)), { type: 'context', elements: [{ type: 'mrkdwn', text: line }] }] };
}

type Fetch = Parameters<typeof updateSlack>[2];
type RawFetch = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** Edits one item to its words without the buttons, plus `line`. A Slack error is a notice; returns whether it was edited. */
export async function takeApproveOff(p: { channel: string; message: WebPmMessage; line: string; token: string; fetchImpl?: Fetch }): Promise<boolean> {
  const off = withoutApprove(p.message, p.line);
  const ts = p.message.ts ?? '';
  const i = pendingOf(p.message);
  if (!off || !ts) return false;
  try {
    // A #web-pm item is top-level: thread_ts is its own ts, so brandBar() keeps the bar (#1043, #1053).
    await updateSlack({ channel: p.channel, ts, thread_ts: ts, text: off.text, blocks: off.blocks }, p.token, p.fetchImpl);
    return true;
  } catch (e) {
    console.log(`::notice::#web-pm: couldn't take the Approve off ${i ? `pull request #${i.number}'s item` : `message ${ts}`} (${p.line}): ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/**
 * Which items' buttons come off, newest first: a merged or closed pull
 * request's (Merged, Closed), else an older head of a pull request with a
 * newer item posted (Replaced by a newer version). `messages` is #web-pm's
 * history; a pull request missing from `states` counts as open.
 */
export function staleApproveItems(messages: WebPmMessage[], states: Map<number, PullState>): { ts: string; number: number; sha: string; line: string; message: WebPmMessage }[] {
  const newest = new Map<number, { ts: number; sha: string }>();
  for (const m of messages) {
    const i = pendingOf(m);
    if (!i) continue;
    const at = Number(i.ts);
    if (!newest.has(i.number) || at > newest.get(i.number)!.ts) newest.set(i.number, { ts: at, sha: i.sha });
  }
  const out: { ts: string; number: number; sha: string; line: string; message: WebPmMessage }[] = [];
  for (const m of messages) {
    const i = approveItemOf(m);
    if (!i) continue;
    const state = states.get(i.number) ?? 'open';
    const n = newest.get(i.number)!;
    const line = state === 'merged' ? OFF_LINE.merged : state === 'closed' ? OFF_LINE.closed : Number(i.ts) < n.ts && n.sha !== i.sha ? OFF_LINE.replaced : null;
    if (line) out.push({ ...i, line, message: m });
  }
  return out;
}

/**
 * #web-pm's recent messages with their metadata (the history slack-pm-post.ts's
 * alreadyPosted() reads), by GET, Slack's preferred method for this read, so a
 * run that only reads makes no POST. Throws unless Slack says `ok`.
 */
async function history(channel: string, token: string, fetchImpl: RawFetch = fetch as unknown as RawFetch, extra: Record<string, string> = {}): Promise<WebPmMessage[]> {
  if (!token) throw new Error('No Slack bot token (SLACK_BOT_TOKEN)');
  const query = new URLSearchParams({ channel, limit: '200', include_all_metadata: 'true', ...extra });
  const res = await fetchImpl(`${SLACK_API}/conversations.history?${query}`, { method: 'GET', headers: { authorization: `Bearer ${token}` } });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; messages?: WebPmMessage[] };
  if (res.status !== 200 || !data.ok) throw new Error(`Slack conversations.history failed: ${data.error ?? `HTTP ${res.status}`}`);
  return data.messages ?? [];
}

const done = (i: { number: number; sha: string; line: string }) => `#web-pm: pull request #${i.number} at ${i.sha.slice(0, 7)}: Approve taken off (${i.line})`;

/**
 * slack-due.ts: takes the Approve off every #web-pm item whose pull request
 * merged or closed, or whose head a newer item replaced. `stateOf` reads one
 * pull request (asked once each, only for those with a button still on).
 * Never throws; returns one line per edit or notice, for the run summary.
 */
export async function sweepWebPmButtons(p: { channel: string; token: string; stateOf: (n: number) => Promise<PullState>; fetchImpl?: RawFetch & Fetch }): Promise<string[]> {
  if (!p.channel || !p.token) return [];
  let messages: WebPmMessage[];
  try {
    messages = await history(p.channel, p.token, p.fetchImpl);
  } catch (e) {
    return [`::notice::#web-pm: couldn't read its recent messages, so no stale Approve came off: ${e instanceof Error ? e.message : String(e)}`];
  }
  const lines: string[] = [];
  const states = new Map<number, PullState>();
  const live = [...new Set(messages.map(approveItemOf).filter((i) => i !== null).map((i) => i!.number))];
  const unread = new Set<number>();
  for (const n of live) {
    try {
      states.set(n, await p.stateOf(n));
    } catch (e) {
      unread.add(n);
      lines.push(`::notice::#web-pm: couldn't read pull request #${n}, so its Approve stays for now: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  for (const i of staleApproveItems(messages, states)) {
    if (unread.has(i.number)) continue;
    if (await takeApproveOff({ channel: p.channel, message: i.message, line: i.line, token: p.token, fetchImpl: p.fetchImpl })) lines.push(done(i));
  }
  return lines;
}

/**
 * Decision 2: straight after pull request `number`'s item for head `sha` is
 * posted, its older heads' items lose their Approve ("Replaced by a newer
 * version"). Never throws; returns one line per edit or notice.
 */
export async function replaceOlder(p: { channel: string; number: number; sha: string; token: string; fetchImpl?: RawFetch & Fetch }): Promise<string[]> {
  if (!p.channel || !p.token) return [];
  try {
    const messages = await history(p.channel, p.token, p.fetchImpl);
    const lines: string[] = [];
    for (const m of messages) {
      const i = approveItemOf(m);
      if (!i || i.number !== p.number || i.sha === p.sha) continue;
      if (await takeApproveOff({ channel: p.channel, message: m, line: OFF_LINE.replaced, token: p.token, fetchImpl: p.fetchImpl })) lines.push(done({ ...i, line: OFF_LINE.replaced }));
    }
    return lines;
  } catch (e) {
    return [`::notice::#web-pm: couldn't read its recent messages, so pull request #${p.number}'s older Approve items keep their buttons: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/**
 * Decision 1: once the Project Manager's press is recorded, the pressed item
 * (its `ts` is the press's thread, a #web-pm item being top-level) loses its
 * Approve with "Approved by <first name>, <time>". Only an item for this pull
 * request and head is edited. Never throws; returns a line for the run summary.
 */
export async function approvedOff(p: { channel: string; ts: string; number: number; sha: string; name: string; at: Date; token: string; fetchImpl?: RawFetch & Fetch }): Promise<string> {
  try {
    const [m] = await history(p.channel, p.token, p.fetchImpl, { latest: p.ts, oldest: p.ts, inclusive: 'true', limit: '1' });
    const i = m ? approveItemOf(m) : null;
    if (!i || i.number !== p.number || i.sha !== p.sha) return `#web-pm: the pressed item (${p.ts}) has no Approve for #${p.number} at ${p.sha.slice(0, 7)} left to take off`;
    const line = OFF_LINE.approved(p.name, p.at);
    return (await takeApproveOff({ channel: p.channel, message: m, line, token: p.token, fetchImpl: p.fetchImpl })) ? done({ ...i, line }) : `#web-pm: pull request #${p.number}'s Approve couldn't be taken off`;
  } catch (e) {
    console.log(`::notice::#web-pm: couldn't read the pressed item ${p.ts}, so its Approve stays: ${e instanceof Error ? e.message : String(e)}`);
    return `#web-pm: pull request #${p.number}'s Approve couldn't be taken off`;
  }
}
