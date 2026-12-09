// Edited and deleted Slack requests (#968, ADR-0016 decision 40, Q34; Q42
// pre-settled). The Worker passes an edit or a deletion of a top-level message
// on as kind `slack` with `slack.change` (`edited` or `deleted`) and no words;
// the dispatcher's `slack` job (slack-receive.ts) finds the request first
// posted as that message and acts by these rules:
//
// - edited: one reply in the request's thread asking for the change as a
//   reply (decision 13: edits to the first message are ignored), once per
//   request (EDIT_ASKED_MARK on the request);
// - deleted before work starts, that is before That's everything, start is
//   pressed (#961; its state never reached `confirmed`, nor a late change of
//   a confirmed one): cancelled, with
//   DELETED_REPLY in the thread, and closed as not planned;
// - deleted once confirmed, or once its work is live: put to the Project
//   Manager (`needs-human` and an @mention);
// - either way, and also for a request already cancelled, expired or closed
//   as not a request: its words leave the issue's body and title, replaced by
//   "Deleted in Slack by <first name>" (Q42).

import { requestTitle, withWords } from './slack-intake.ts';
import type { IntakeState } from './slack-summary.ts';

/** Decision 40: "An edited request gets one reply asking for the change as a reply." */
export const EDIT_REPLY = "I can't see edits to the first message. Please send the change as a reply in this thread.";
/** Decision 40, word for word. */
export const DELETED_REPLY = "Your message was deleted, so I've cancelled this. No work had started.";
export const EDIT_ASKED_MARK = '<!-- slack: edit-asked -->';
export const DELETED_MARK = '<!-- slack: deleted -->';
/**
 * A message posted and deleted within seconds: the `slack` run opening its
 * request may not have finished, so the change's run looks again, every
 * CHANGE_WAIT_MS, up to CHANGE_LOOKS more times, before it records only.
 */
export const CHANGE_LOOKS = 4;
export const CHANGE_WAIT_MS = 20_000;

/** Q42: what stands in the issue for a deleted request's words. */
export const deletedWords = (name: string) => `Deleted in Slack by ${name}`;

interface Where {
  open: boolean;
  /** A closed issue's `state_reason`. */
  reason: string | null | undefined;
  state: IntakeState | null;
}

/** Closed as completed: its work is live (slack-split.ts liveRequest). */
const live = (w: Where) => !w.open && w.reason === 'completed';
const stopped = (w: Where) => (!w.open && !live(w)) || w.state?.stage === 'cancelled' || w.state?.stage === 'expired';

/** The request was confirmed (That's everything, start, #961) at least once: `confirmed`, or a late change to a confirmed one (#924), or its work is live. */
export const confirmedBefore = (w: Where) => live(w) || w.state?.stage === 'confirmed' || !!w.state?.late;

export function editStep(o: Where & { botComments: string[]; user: string; requester: string }): { do: 'ignore'; why: string } | { do: 'reply'; text: string } {
  if (o.user !== o.requester) return { do: 'ignore', why: "not the Requester's own message" };
  if (stopped(o)) return { do: 'ignore', why: 'the request is cancelled, expired or closed' };
  if (o.botComments.some((c) => c.startsWith(EDIT_ASKED_MARK))) return { do: 'ignore', why: 'already asked for changes as replies' };
  return { do: 'reply', text: EDIT_REPLY };
}

export function deleteStep(o: Where & { words: string; name: string }): { do: 'ignore'; why: string } | { do: 'scrub' } | { do: 'cancel' } | { do: 'to-pm' } {
  if (o.words === deletedWords(o.name)) return { do: 'ignore', why: 'its words are already removed' };
  if (stopped(o)) return { do: 'scrub' };
  return confirmedBefore(o) ? { do: 'to-pm' } : { do: 'cancel' };
}

/** The issue's body and title with the request's words replaced (Q42), or null when the body holds no record. */
export function withoutWords(body: string | null | undefined, name: string): { body: string; title: string } | null {
  const words = deletedWords(name);
  const out = withWords(body, words);
  return out === null ? null : { body: out, title: requestTitle({ name, words }) };
}
