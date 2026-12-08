// Handover, and the Project Manager standing in at any time (#963; ADR-0016
// decision 32, Q13 on #18's follow-ups). Plain rules, no network, so
// tests/site-agents-slack-handover.spec.ts runs them on fixtures. Used by the
// dispatcher's `slack` job (slack-receive.ts).
//
// - The Project Manager may confirm, change, cancel, approve or ask for
//   changes for a Requester at any time, by a button or a typed "cancel"
//   (mayStandIn() in slack-summary.ts, previewStep() in
//   slack-approval.ts); colleagues still wait for the 24-hour reminder
//   (decision 26). standInWhy() gives the record's reason.
// - A Requester may hand a request over by typing it ("handing this to
//   Priya", or an @mention): the named person, who must be in people.json,
//   then counts as the Requester. The issue's marker names them
//   (withRequester()), so every later step reads them as the Requester; the
//   issue records it (handoverComment()) and the thread is told
//   (handoverText()).

import { ghSafe, slackSafe, type IntakeState } from './slack-summary.ts';

/** The issue's record of a handover. */
export const HANDOVER_MARK = '<!-- slack: handover -->';

/** Why a stand-in may act: the Project Manager at any time (decision 32), or anyone else after the 24-hour reminder (decision 26). */
export function standInWhy(pm: boolean, on: 'summary' | 'preview'): string {
  if (pm) return 'as the Project Manager, who may stand in at any time (ADR-0016 decision 32, #963)';
  return on === 'summary' ? 'after the 24-hour reminder went unanswered (ADR-0016 decision 26)' : "after the Preview's 24-hour reminder (ADR-0016 decision 26, #953)";
}

/**
 * A typed handover at the start of a message: "handing this to Priya",
 * "I'm handing this over to Priya", "hand it over to Priya", "handing over to
 * Priya", or the same with a Slack mention (`<@U…>`). The first word after
 * "to" is the name; null when the message is no handover.
 */
export function parseHandover(text: string): { name: string } | { mention: string } | null {
  const m = text
    .trim()
    .match(/^(?:i\s*(?:'|’)?m\s+|i\s+am\s+)?hand(?:ing|ed)?\s+(?:(?:this|it)(?:\s+request)?\s+(?:over\s+)?|over\s+)to\s+(?:<@([UW][A-Z0-9]{2,})(?:\|[^>]*)?>|([\p{L}][\p{L}'’-]*))/iu);
  if (!m) return null;
  return m[1] ? { mention: m[1] } : { name: m[2] };
}

/** The thread's replies when a handover can't be done. */
export const HANDOVER_REPLY = {
  notListed: (name: string | null) => `I can only hand this to someone on the list. Please ask the Project Manager to add ${name ? slackSafe(name) : 'them'}, or name someone else.`,
  twoNamed: (name: string) => `More than one person here is called ${slackSafe(name)}. Please @mention the one you mean.`,
  self: "That's you already: you're this request's Requester.",
} as const;

export type HandoverStep = { do: 'handover'; to: { slack: string; name: string } } | { do: 'reply'; text: string };

/**
 * Is this the Requester's typed handover? Only the Requester's own typed
 * message, on an open request that isn't cancelled or closed after 5 days;
 * null otherwise, so the reply goes on to slack-summary.ts threadStep. The
 * named person must be in people.json (decision 32: "a listed person").
 */
export function handoverStep(p: {
  user: string;
  requester: string;
  text: string;
  action?: unknown;
  open: boolean;
  state: IntakeState | null;
  people: { slack: string; name: string; kind: string }[];
}): HandoverStep | null {
  if (!p.open || p.action || p.user !== p.requester) return null;
  if (p.state?.stage === 'cancelled' || p.state?.stage === 'expired') return null;
  const h = parseHandover(p.text);
  if (!h) return null;
  const found = 'mention' in h ? p.people.filter((x) => x.slack === h.mention) : p.people.filter((x) => x.name.toLowerCase() === h.name.toLowerCase());
  if (!found.length) return { do: 'reply', text: HANDOVER_REPLY.notListed('name' in h ? h.name : null) };
  if (found.length > 1) return { do: 'reply', text: HANDOVER_REPLY.twoNamed(found[0].name) };
  if (found[0].slack === p.requester) return { do: 'reply', text: HANDOVER_REPLY.self };
  return { do: 'handover', to: { slack: found[0].slack, name: found[0].name } };
}

const MARKER = /^<!-- slack-request: (\{.*\}) -->$/m;
/** JSON safe inside an HTML comment, as slack-intake.ts writes the marker. */
const commentJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');

/** The issue's body with its marker naming the new Requester; nothing else changes. Throws when it has no marker. */
export function withRequester(body: string, to: { slack: string; name: string }): string {
  const m = body.match(MARKER);
  if (!m) throw new Error('no slack-request marker in the issue body');
  const record = { ...(JSON.parse(m[1]) as Record<string, unknown>), user: to.slack, name: to.name };
  return body.replace(MARKER, () => `<!-- slack-request: ${commentJson(record)} -->`);
}

/** The issue's record: who handed it to whom. */
export function handoverComment(o: { from: string; to: string }): string {
  return [
    HANDOVER_MARK,
    `${ghSafe(o.from)} handed this request over to ${ghSafe(o.to)} in Slack, so ${ghSafe(o.to)} now counts as the Requester: they confirm, change, cancel and approve from here, and the marker above names them (ADR-0016 decision 32, #963).`,
  ].join('\n');
}

/** The thread is told, the new Requester mentioned so Slack lets them know. */
export function handoverText(o: { from: string; to: { slack: string; name: string } }): string {
  return `Handed over by ${slackSafe(o.from)} to <@${o.to.slack}>, who now counts as the Requester: ${slackSafe(o.to.name)} confirms, changes, cancels and approves from here.`;
}
