// "Approved in Slack" (#950, part (a) of #19; ADR-0016 decision 15): the
// record an Approve press leaves on a Slack request's pull request, and how the
// `Policy check` reads it back. Plain logic, no network. Kept in this folder,
// which policy.yml checks out alone, so run.ts can read it; the `slack` job
// (slack-receive.ts) and the Coordinator's apply job check out .github/policy
// too and write the record from here.
//
// The record is a comment chesamel-bot posts on the pull request, naming the
// head commit it approves:
//
//   <!-- slack-approved: <40-character sha> -->
//   Approved in Slack by <first name>
//
// Only chesamel-bot's comment counts, and only for the head it names: a later
// push needs a fresh Approve, as the Project Manager's GitHub approval does.

/** The label on a Slack request's issue (engine.ts SLACK_REQUEST; this folder can't import it). */
export const SLACK_REQUEST = 'slack-request';
/** Who writes the record (engine.ts BOT). */
export const BOT_LOGIN = 'chesamel-bot[bot]';

const SHA = /^[0-9a-f]{40}$/;

/** The record's marker for one head commit. */
export const approvedMark = (sha: string) => `<!-- slack-approved: ${sha} -->`;

/** A first name made safe on one line: no HTML comment, no @mention. */
const plainName = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/</g, '&lt;')
    .replace(/@/g, '@⁠')
    .slice(0, 60);

/**
 * The record's text: the marker, then "Approved in Slack by <first name>"
 * (decision 15, first names only, decision 2), then what it approves.
 */
export function approvalRecord(o: { sha: string; name: string; request: number }): string {
  if (!SHA.test(o.sha)) throw new Error(`bad head commit ${JSON.stringify(o.sha)}`);
  return [
    approvedMark(o.sha),
    `Approved in Slack by ${plainName(o.name)}`,
    '',
    `With the Approve button on this pull request's Preview in Slack request #${o.request}'s thread, for head commit \`${o.sha.slice(0, 7)}\` (ADR-0016 decision 15, #950). A later push needs a fresh Approve.`,
  ].join('\n');
}

/**
 * Who approved `sha` in Slack, from the pull request's comments: the first
 * name on chesamel-bot's newest record for that head, or null when there is none.
 */
export function approvedBy(comments: { user: { login: string } | null; body: string | null }[], sha: string): string | null {
  if (!SHA.test(sha)) return null;
  const mark = approvedMark(sha);
  const records = comments.filter((c) => c.user?.login === BOT_LOGIN && (c.body ?? '').startsWith(mark));
  const last = records.at(-1);
  if (!last) return null;
  return (last.body ?? '').match(/^Approved in Slack by (.+)$/m)?.[1]?.trim() || 'the Requester';
}

/** A pull request's ticket belongs to a Slack request: its parent is a `slack-request` chesamel-bot wrote. */
export const isSlackRequest = (parent: { labels: string[]; author: string } | null) => !!parent && parent.author === BOT_LOGIN && parent.labels.includes(SLACK_REQUEST);
