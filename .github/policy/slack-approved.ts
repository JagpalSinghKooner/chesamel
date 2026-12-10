// "Approved in Slack" (#950, part (a) of #19; ADR-0016 decision 15): the
// record an Approve press leaves on a Slack request's pull request, and how the
// `Policy check` reads it back. Plain logic, no network. Kept in this folder,
// which policy.yml checks out alone, so run.ts can read it. The `slack` job
// (slack-receive.ts, slack-pm-receive.ts) writes the record from its byte-for-
// byte copy in .github/agents, with chesamel-records' token (slack-records.ts).
//
// The record is a comment chesamel-records posts on the pull request, naming
// the head commit it approves:
//
//   <!-- slack-approved: <40-character sha> -->
//   Approved in Slack by <first name>
//
// Only chesamel-records' comment counts (#1131, RECORDS_LOGIN below), and only
// for the head it names: a later push needs a fresh Approve, as the Project
// Manager's GitHub approval does. The record lives on the pull request it
// approves, so a copy on another pull request, or a later head, never counts.
//
// #951 (Q2 on #19): a `design`, `layout` or `seo` pull request, or any of a
// strict request's, also waits for the Project Manager's own press, recorded
// as `<!-- slack-approved-pm: <sha> -->` (both markers, one under the other,
// when the Project Manager is also the Requester). Which kind a pull request
// is comes from its ticket's first line, `<!-- slack-change: <kind> -->`.

/** The label on a Slack request's issue (engine.ts SLACK_REQUEST; this folder can't import it). */
export const SLACK_REQUEST = 'slack-request';
/**
 * #1131 (the Project Manager, 9 Dec 2026: "Security is important"): who writes
 * every Slack record a check or job trusts as a person's press (approvals,
 * Lesson answers, Needs changes). Only the `slack` job, which handles a Slack
 * event the Worker checked, holds this App's token (apps.ts RECORDS_TOKENS), so
 * no Role and no model step can post as it. Every Role posts as chesamel-bot,
 * so chesamel-bot's copy of a record never counts. apps.ts RECORDS_LOGIN.
 * Since #1247 it also opens every `slack-request` issue (isSlackRequest).
 */
export const RECORDS_LOGIN = 'chesamel-records[bot]';

const SHA = /^[0-9a-f]{40}$/;

/** The record's marker for one head commit. */
export const approvedMark = (sha: string) => `<!-- slack-approved: ${sha} -->`;
/**
 * #951 (Q2 on #19): the Project Manager's own Approve press on one head
 * commit, which a `design`, `layout` or `seo` pull request, or any pull
 * request of a strict request, also waits for.
 */
export const pmApprovedMark = (sha: string) => `<!-- slack-approved-pm: ${sha} -->`;

/** Whose Approve a record holds: the Requester's, the Project Manager's, or both when the Project Manager is the Requester. */
export type ApprovedAs = 'requester' | 'project-manager';

const MARK_LINE = /^<!-- [^\n]*? -->$/;
/** The marker lines a comment opens with (one, or two when the Project Manager is also the Requester). */
const leadingMarks = (body: string | null): string[] => {
  const out: string[] = [];
  for (const line of (body ?? '').replace(/\r\n/g, '\n').split('\n')) {
    if (!MARK_LINE.test(line)) break;
    out.push(line);
  }
  return out;
};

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
export function approvalRecord(o: { sha: string; name: string; request: number; as?: ApprovedAs[]; standInFor?: string; standInPm?: boolean }): string {
  if (!SHA.test(o.sha)) throw new Error(`bad head commit ${JSON.stringify(o.sha)}`);
  const as = o.as?.length ? o.as : ['requester'];
  const requester = as.includes('requester');
  const pm = as.includes('project-manager');
  // #953 (ADR-0016 decision 26): a stand-in's press for the Requester names both.
  const standIn = requester && o.standInFor ? `, standing in for ${plainName(o.standInFor)}` : '';
  // #951: the Project Manager's press says so, since it counts for what only they approve.
  // #963 (decision 32): the Project Manager stands in at any time, so their reason is that, not the reminder.
  const forRequester = o.standInPm
    ? ', for the Requester as the Project Manager, who may stand in at any time (decision 32, #963),'
    : ', for the Requester after the Preview had its 24-hour reminder (decision 26, #953),';
  const who = standIn
    ? pm
      ? `${forRequester} and as the Project Manager,`
      : forRequester
    : requester && pm
      ? ', as the Requester and the Project Manager,'
      : pm
        ? ', as the Project Manager,'
        : '';
  const why = pm ? ` This change also needs the Project Manager's Approve, besides the Requester's (Q2 on #19, #951).` : '';
  return [
    ...(requester ? [approvedMark(o.sha)] : []),
    ...(pm ? [pmApprovedMark(o.sha)] : []),
    `Approved in Slack by ${plainName(o.name)}${standIn}`,
    '',
    `With the Approve button${who} on this pull request's Preview in Slack request #${o.request}'s thread, for head commit \`${o.sha.slice(0, 7)}\` (ADR-0016 decision 15, #950).${why} A later push needs a fresh Approve.`,
  ].join('\n');
}

/**
 * #865 (ADR-0016 decision 15): the Project Manager's Approve on a pull request
 * from its item in #web-pm. The same `slack-approved-pm` record as their press
 * on a Slack request's Preview (#951), so pmApprovedBy() reads both, and the
 * `Policy check` trusts it for every approval wait, and since #1046 (ADR-0018
 * decision 3) their list (PM_ONLY_PATHS) too. A later push needs a fresh Approve.
 */
export function webPmApprovalRecord(o: { sha: string; name: string }): string {
  if (!SHA.test(o.sha)) throw new Error(`bad head commit ${JSON.stringify(o.sha)}`);
  return [
    pmApprovedMark(o.sha),
    `Approved in Slack by ${plainName(o.name)}`,
    '',
    `With the Approve button, as the Project Manager, on this pull request's item in #web-pm, for head commit \`${o.sha.slice(0, 7)}\` (ADR-0016 decision 15, #865). It counts as the Project Manager's approval of this head, for their list too (ADR-0018, #1046). A later push needs a fresh Approve.`,
  ].join('\n');
}

/** The first name on chesamel-records' newest comment opening with `mark`, or null (#1131: chesamel-bot's never counts). */
function recordedBy(comments: { user: { login: string } | null; body: string | null }[], sha: string, mark: string, fallback: string): string | null {
  if (!SHA.test(sha)) return null;
  const records = comments.filter((c) => c.user?.login === RECORDS_LOGIN && leadingMarks(c.body).includes(mark));
  const last = records.at(-1);
  if (!last) return null;
  return (last.body ?? '').match(/^Approved in Slack by (.+)$/m)?.[1]?.trim() || fallback;
}

/**
 * Who approved `sha` in Slack, from the pull request's comments: the first
 * name on chesamel-records' newest record for that head, or null when there is none.
 */
export function approvedBy(comments: { user: { login: string } | null; body: string | null }[], sha: string): string | null {
  return recordedBy(comments, sha, approvedMark(sha), 'the Requester');
}

/** #951: who pressed Approve as the Project Manager on `sha`, or null when nobody has. */
export function pmApprovedBy(comments: { user: { login: string } | null; body: string | null }[], sha: string): string | null {
  return recordedBy(comments, sha, pmApprovedMark(sha), 'the Project Manager');
}

// ---------------------------------------------------------------- who must approve (#951)

/** #922's change kinds (slack-split.ts CHANGE_KINDS; this folder can't import it). */
export const CHANGE_KINDS = ['content', 'repair', 'design', 'layout', 'seo'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
/** Q2 on #19: the kinds that also wait for the Project Manager's Approve (slack-split.ts WAITING_KINDS). */
export const PM_KINDS: readonly ChangeKind[] = ['design', 'layout', 'seo'];

/**
 * The first line of a Slack Role ticket's body (#951): its `change` kind,
 * written by the Coordinator's split (coordinator-apply.ts open()), so the
 * `Policy check` knows which kind of change each pull request is.
 */
export const changeMark = (kind: ChangeKind) => `<!-- slack-change: ${kind} -->`;

/**
 * A Slack Role ticket's change kind, from its body's first line only (so
 * nothing the model or the Requester wrote further down can forge it), or
 * null when it has none (a ticket opened before #951, or a follow-up).
 */
export function changeOf(body: string | null | undefined): ChangeKind | null {
  const first = (body ?? '').replace(/\r\n/g, '\n').split('\n')[0];
  const kind = first.match(/^<!-- slack-change: ([a-z]+) -->$/)?.[1];
  return (CHANGE_KINDS as readonly string[]).includes(kind ?? '') ? (kind as ChangeKind) : null;
}

/**
 * A Slack request's `strict` (#924, decision 24): what made any split of it
 * wait for the Project Manager's go-ahead, from the request's state, the
 * last `<!-- slack-intake-state: … -->` line of its body (withState() in
 * slack-summary.ts writes it last, so a forged one in the words above never
 * counts). Kinds outside PM_KINDS are dropped; an unreadable state is [].
 */
export function strictOf(body: string | null | undefined): ChangeKind[] {
  const all = [...(body ?? '').matchAll(/^<!-- slack-intake-state: (\{.*\}) -->$/gm)];
  const last = all.at(-1);
  if (!last) return [];
  try {
    const strict = (JSON.parse(last[1]) as { strict?: unknown }).strict;
    return Array.isArray(strict) ? PM_KINDS.filter((k) => strict.includes(k)) : [];
  } catch {
    return [];
  }
}

/**
 * Q2 on #19 (#951): whether a Slack request's pull request also waits for
 * the Project Manager's Approve press in Slack, and the kinds that make it
 * wait. `content` and `repair` merge on the Requester's Approve alone;
 * `design`, `layout` and `seo`, or a request whose state is `strict`, also
 * wait for the Project Manager. A ticket whose kind isn't recorded waits too:
 * the stricter rule wins (ADR-0016 decision 8).
 */
export function pmWait(o: { change: ChangeKind | null; strict: readonly string[] }): { needed: boolean; kinds: ChangeKind[] } {
  const kinds = PM_KINDS.filter((k) => k === o.change || o.strict.includes(k));
  return { needed: kinds.length > 0 || o.change === null, kinds };
}

/**
 * A pull request's ticket belongs to a Slack request: its parent is a
 * `slack-request` chesamel-records opened (#1247, engine.ts
 * SLACK_REQUEST_AUTHOR). One chesamel-bot opened never counts.
 */
export const isSlackRequest = (parent: { labels: string[]; author: string } | null) => !!parent && parent.author === RECORDS_LOGIN && parent.labels.includes(SLACK_REQUEST);
