// #945 (Q9 on #18): a late change still waiting when a Slack request's last
// Role ticket closed held back its whole-request check (slack-remind.ts
// lateWaiting). Once the change is dropped (slack-due.ts after 5 days, or
// Cancel request on it, #944), the check runs without it: this sends
// `request-done` for the request when every Role ticket is done and no
// whole-request check has answered since the last one closed. A request
// reopened for a change after its check already ran gets no second check.
// github.ts is imported where it is used, so the pure rule loads without a token.

import { BOT, parentDone } from './engine.ts';
import { MARK } from './coordinator-rules.ts';
import { childState } from './parent-close.ts';
import { lateHoldsCheck } from './slack-remind.ts';

/** The whole-request check's answers on the request (coordinator-apply.ts). */
const CHECK_MARKS = [MARK.match, MARK.mismatch, MARK.mismatchCap];

type Child = { number: number; state: 'open' | 'closed'; closed_at?: string | null; labels?: { name: string }[] };
type Comment = { user: { login: string } | null; body: string | null; created_at: string };

/** #945: the request's whole-request check is owed: its Role tickets are done and no check has answered since the last closed. */
export function checkOwed(children: Child[], comments: Comment[]): boolean {
  if (!parentDone(children.map(childState))) return false;
  const last = children
    .filter((c) => c.state === 'closed')
    .map((c) => Date.parse(c.closed_at ?? ''))
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => b - a)[0];
  if (last === undefined) return false;
  return !comments.some((c) => c.user?.login === BOT && Date.parse(c.created_at) >= last && CHECK_MARKS.some((m) => (c.body ?? '').includes(m)));
}

/** #945: sends `request-done` for request `n` when its check is owed; returns whether it did. */
export async function startOwedCheck(n: number, why: string): Promise<boolean> {
  const { all, dispatch } = await import('./github.ts');
  const children = await all<Child>(`/issues/${n}/sub_issues`, 100);
  if (!parentDone(children.map(childState))) return false;
  if (!checkOwed(children, await all<Comment>(`/issues/${n}/comments`, 1000))) return false;
  await dispatch({ kind: 'request-done', ticket: n, actor: BOT, message: `#${n}: ${why} (#945)` });
  return true;
}

/**
 * #945: a Slack request the watch or a refresh just closed with its last Role
 * ticket, whose late change still waits: its whole-request check is held back
 * (no `request-done` output) until the change is dropped or built.
 */
export async function checkHeld(parent: number, say: (line: string) => void): Promise<boolean> {
  const { api } = await import('./github.ts');
  if (!lateHoldsCheck((await api<{ body: string | null }>(`/issues/${parent}`)).body)) return false;
  say(`#${parent}: its whole-request check waits for the late change in its Slack thread (#945)`);
  return true;
}
