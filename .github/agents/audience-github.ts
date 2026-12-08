// The network half of #176 (audience.ts holds the rules). Used by report.ts,
// designer-apply.ts and coordinator-apply.ts, which already hold Issues write.

import { BOT, NEEDS_INFO } from './engine.ts';
import { decideAudience, hasRequester, questionHead, relabelStopComment, requesterQuestion, stopComment, type Audience, type Decision } from './audience.ts';
import { HttpError, all, api, labels, post, type Issue } from './github.ts';

/**
 * Whether ticket `n` has a Requester to ask: it is a Change Request itself
 * (#249), or its parent is one. REST's `/issues/{n}/parent` answers 404 only
 * when there is no parent (checked on #85 under #65 and #150 under #148, #249).
 */
export async function ticketHasRequester(n: number): Promise<boolean> {
  const own = labels(await api<Issue>(`/issues/${n}`));
  if (hasRequester(null, own)) return true;
  const parent = await api<Issue>(`/issues/${n}/parent`).catch((e: HttpError) => {
    if (e.status === 404) return null;
    throw e;
  });
  return hasRequester(parent ? labels(parent) : null, own);
}

/** The Designer's and the Coordinator's `ask`: the audience it is sent to, and the comment's head (top line and any relabel note). */
export async function askHead(ticket: number, asked: Audience | undefined, question: string): Promise<{ decision: Decision; head: string }> {
  // A failed parent lookup must never stop the question being asked: it goes
  // to the Project Manager instead, as labelStopQuestion does.
  const requester = await ticketHasRequester(ticket).catch((e: Error) => {
    console.log(`::warning::#${ticket}: couldn't read the parent, so the question goes to the Project Manager: ${e.message}`);
    return false;
  });
  const decision = decideAudience(asked, question, requester);
  if (decision.why) console.log(`#${ticket}: question sent to the Project Manager: ${decision.why}`);
  return { decision, head: questionHead(decision) };
}

type Comment = { id: number; user: { login: string } | null; created_at: string; body: string };
type Event = { event: string; created_at: string; label?: { name: string } };

/**
 * #936: the question ticket `n`'s newest `needs-info` stop comment puts to its
 * Requester (requesterQuestion() in audience.ts), null when it puts it to the
 * Project Manager, or undefined when there is no stop comment (yet). The
 * caller has checked the ticket has a Requester (a Slack request's Role ticket).
 * `slackMinutes` as in stopComment(); 0 counts only a comment made after the
 * label, as a Role labels first and then comments.
 */
export async function pendingRequesterQuestion(n: number, slackMinutes = 10): Promise<string | null | undefined> {
  const events = await all<Event>(`/issues/${n}/events`, 3000);
  const labelled = events.filter((e) => e.event === 'labeled' && e.label?.name === NEEDS_INFO).at(-1)?.created_at ?? null;
  const comment = stopComment(await all<Comment>(`/issues/${n}/comments`, 3000), labelled, BOT, slackMinutes);
  return comment ? requesterQuestion(comment.body) : undefined;
}

/**
 * The Report job's check (#176): finds a PR Role's `needs-info` stop comment
 * and rewrites its first line into the bold top line, relabelled to the
 * Project Manager when a rule says so. Never throws: a failure is logged, and
 * the slot is still freed.
 */
export async function labelStopQuestion(ticket: number): Promise<void> {
  try {
    const events = await all<Event>(`/issues/${ticket}/events`, 3000);
    const labelled = events.filter((e) => e.event === 'labeled' && e.label?.name === NEEDS_INFO).at(-1)?.created_at ?? null;
    const comment = stopComment(await all<Comment>(`/issues/${ticket}/comments`, 3000), labelled, BOT);
    if (!comment) return console.log(`#${ticket}: no stop comment found to name its audience`);
    const out = relabelStopComment(comment.body, await ticketHasRequester(ticket));
    if (!out.changed) return console.log(`#${ticket}: the stop comment already names its audience`);
    await post(`/issues/comments/${comment.id}`, { body: out.body }, 'PATCH');
    console.log(`#${ticket}: stop comment sent as a question for the ${out.decision!.audience}${out.decision!.why ? ` (${out.decision!.why})` : ''}`);
  } catch (e) {
    console.log(`::warning::#${ticket}: couldn't name the question's audience: ${(e as Error).message}`);
  }
}
