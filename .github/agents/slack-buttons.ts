// #932 (follow-up from #921; the Project Manager's answer, Q3, 8 Dec 2026):
// once a Request Summary is replaced (a revised summary, or a round of
// questions), confirmed, cancelled, closed after 5 days or dropped as a late
// change, its buttons come off with Slack's chat.update, so nobody presses a
// stale one. Each message keeps its words; only the buttons go. The state's
// `buttons` (slack-summary.ts) names the messages: the summary and, once sent,
// its 24-hour reminder. Used by coordinator-apply.ts, slack-receive.ts and
// slack-due.ts, all with `.github/agents` in their sparse checkout.

import { updateSlack } from './slack.ts';
import { parseState, summaryMessage, withState, withoutButtons, type ButtonPost, type IntakeState, type SummaryItem } from './slack-summary.ts';
import { reminderMessage } from './slack-remind.ts';

/**
 * The issue's latest body with `posted` added to summary `n`'s `buttons`, or
 * null when its state has moved on (confirmed, cancelled, closed, or a newer
 * summary): a click may have landed between the post and this write, so the
 * body is read again rather than written from the copy before the post.
 */
export function withButtonPost(body: string | null | undefined, n: number, posted: ButtonPost): string | null {
  const s = parseState(body);
  if (!s || s.n !== n || (s.stage !== 'summary' && s.stage !== 'change')) return null;
  return withState(body ?? '', { ...s, buttons: [...(s.buttons ?? []), posted] });
}

/**
 * Records a just-posted summary or reminder in the request's state, reading
 * the issue again first. If the state has already moved on, the message's
 * buttons come off at once instead. Never throws: a failure is logged. `gh`
 * is the caller's github.ts (`api`, `post`), which needs its job's env to load.
 */
export async function recordButtons(p: {
  channel: string;
  issue: number;
  n: number;
  items: SummaryItem[];
  post: ButtonPost;
  token: string;
  gh: { api: <T>(path: string) => Promise<T>; post: (path: string, body: unknown, method?: string) => Promise<unknown> };
}): Promise<void> {
  try {
    const latest = await p.gh.api<{ body: string | null }>(`/issues/${p.issue}`);
    const body = withButtonPost(latest.body, p.n, p.post);
    if (body) await p.gh.post(`/issues/${p.issue}`, { body }, 'PATCH');
    else await takeButtonsOff({ channel: p.channel, issue: p.issue, state: { stage: 'confirmed', n: p.n, items: p.items, buttons: [p.post] }, token: p.token });
  } catch (e) {
    console.log(`::warning::#${p.issue}: couldn't record where Request Summary ${p.n}'s buttons are: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Takes the buttons off every message the state names, as each was posted.
 * A Slack error is logged, never a stop: the request's own work is done.
 * Returns how many messages were edited.
 */
export async function takeButtonsOff(p: {
  channel: string;
  issue: number;
  state: IntakeState | null | undefined;
  token: string;
  fetchImpl?: Parameters<typeof updateSlack>[2];
}): Promise<number> {
  const s = p.state;
  if (!s?.buttons?.length) return 0;
  let done = 0;
  for (const b of s.buttons) {
    const m = b.reminder ? reminderMessage(p.issue, s.n, s.items) : summaryMessage(p.issue, s.n, s.items);
    try {
      // slack-update: reply (#1053): a Request Summary and its reminder are posted in the request's thread.
      await updateSlack({ channel: p.channel, ts: b.ts, ...withoutButtons(m) }, p.token, p.fetchImpl);
      done++;
    } catch (e) {
      console.log(`::warning::#${p.issue}: couldn't take the buttons off Request Summary ${s.n}${b.reminder ? "'s reminder" : ''}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return done;
}
