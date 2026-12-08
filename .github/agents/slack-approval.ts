// Slack approval (a) (#950, part (a) of #19; ADR-0016 decisions 2, 15 and
// 26, Q1 on #19): the Coordinator checks each pull request of a Slack request
// against the confirmed Request Summary and the original words (the Summary
// wins where they differ, Q42), sends it back to its Role when it doesn't
// match, else posts its Preview in the request's thread with Approve and Needs
// changes; the Requester's Approve leaves "Approved in Slack by <first name>"
// on the pull request (.github/policy/slack-approved.ts), which the `Policy
// check` waits for on the head. Pure rules with no network, so
// tests/site-agents-slack-approval.spec.ts runs them on fixtures. Used by:
//
//   verdict.ts         review.yml           a green `Agent review` on a Slack request's pull request asks for the check (kind `slack-check`)
//   dispatch.ts        dispatcher.yml       kind `slack-check` starts role-coordinator.yml in mode `pr-check`
//   pr-check-context.ts, pr-check-apply.ts   role-coordinator.yml   the check, and what it does
//   slack-receive.ts   dispatcher.yml `slack`  the Approve press
//   context.ts         every builder Role   a fix round reads the Coordinator's send-back
//   diary-run.ts       diary.yml            the send-back's Diary entry (Q2 on #950)
//
// #951 (part (b), Q2 on #19): `content` and `repair` merge on the Requester's
// Approve alone; `design`, `layout` and `seo`, or a strict request, also wait
// for the Project Manager's own Approve press, which their press records with
// its own marker; the Preview post and each Approve reply say, in plain words,
// what it still waits for, the Project Manager's GitHub approval included.
// Stand-ins (#953) and what Needs changes does (#952) come in their own parts.

import { BOT, SLACK_REQUEST } from './engine.ts';
import { slackSafe } from './slack-summary.ts';
import { KIND_WORDS, and } from './slack-split.ts';
import type { ApprovedAs, ChangeKind } from '../policy/slack-approved.ts';

/** The two buttons' action ids; each value is `<pull request>:<head sha>`. */
export const PREVIEW_ACTION = { approve: 'preview_approve', changes: 'preview_changes' } as const;
export type PreviewKind = keyof typeof PREVIEW_ACTION;
export const PREVIEW_BUTTON_TEXT: Record<PreviewKind, string> = { approve: 'Approve', changes: 'Needs changes' };

/**
 * Q1 on #950 (the Project Manager, 8 Dec 2026: "(a), its own cap"): the
 * Coordinator may send one pull request back twice; the third mismatch adds
 * `needs-human`. Each restart by the Project Manager allows one more. The
 * Reviewer's own 3 rounds stay as they are.
 */
export const MAX_PR_SEND_BACKS = 2;

/** Markers on chesamel-bot's comments on the pull request, so later runs can count and find them. */
export const PR_MARK = {
  /** The Preview of `sha` was posted in the thread with its buttons. */
  preview: (sha: string) => `<!-- slack-preview: ${sha} -->`,
  /** A send-back of `sha`, counted by prSendBackAllowed(), read by a fix run (context.ts) and the Diary (diary-run.ts). */
  sendBack: (sha: string) => `<!-- coordinator: pr-send-back ${sha} -->`,
  /** The third mismatch: `needs-human`, nothing sent back. */
  sendBackCap: '<!-- coordinator: pr-send-back-cap -->',
  /** A cap, a failed run or a bad answer. */
  stopped: '<!-- coordinator: pr-check-stopped -->',
} as const;
/** The start every send-back's marker shares. */
export const SEND_BACK_PREFIX = '<!-- coordinator: pr-send-back ';

/** Thread replies, word for word. */
export const PREVIEW_REPLY = {
  approved: 'Approved, thank you.',
  replaced: 'That Preview has been replaced. Please use the buttons on the latest one.',
  alreadyApproved: 'This Preview is already approved, thank you.',
  closed: 'That change has already gone ahead or been closed, so there is nothing to approve.',
  toPm: 'This part has gone to the Project Manager to look at. You will hear here once it moves on.',
} as const;

/** "only <first name> can approve this" (decision 15), the private note anyone else gets. */
export const onlyText = (name: string) => `only ${slackSafe(name)} can approve this`;

/**
 * #951 (Q2 on #19): who a Preview waits for, told in the thread in plain
 * words. `change` is its ticket's kind (null when not recorded); `pm` is
 * pmWait()'s answer (.github/policy/slack-approved.ts); `pmGitHub` is true
 * when it touches the Project Manager's list (PM_ONLY_PATHS, pmOnly() in
 * policy.ts), which still needs their real GitHub approval.
 */
export interface PreviewWaits {
  name: string;
  change: ChangeKind | null;
  pm: { needed: boolean; kinds: ChangeKind[] };
  pmGitHub: boolean;
}

const GITHUB_TEXT =
  "It also changes something only the Project Manager signs off on GitHub (a web address, a redirect, a form or the site's own rules), so it waits for their approval there as well.";

/** #951: the Preview post's sentence on what it waits for. */
export function waitsText(w: PreviewWaits): string {
  const name = slackSafe(w.name);
  let text = `It goes ahead once ${name} presses Approve.`;
  if (w.pm.needed) {
    const both = `${name} and the Project Manager have both pressed Approve`;
    const subject = w.change && w.pm.kinds.includes(w.change) ? 'This part' : 'This request';
    text = w.pm.kinds.length
      ? `${subject} changes ${and(w.pm.kinds.map((k) => KIND_WORDS[k]))}, so it goes ahead once ${both}.`
      : `It goes ahead once ${both}.`;
  }
  return w.pmGitHub ? `${text} ${GITHUB_TEXT}` : text;
}

/**
 * #951: the thread reply after an Approve press, saying what it still waits
 * for, if anything. With nothing left it is #950's "Approved, thank you."
 */
export function approvedText(o: { name: string; requesterDone: boolean; pmDone: boolean; pmGitHub: boolean }): string {
  const left = [...(o.requesterDone ? [] : [`${slackSafe(o.name)}'s Approve`]), ...(o.pmDone ? [] : ["the Project Manager's Approve here"])];
  const parts = [PREVIEW_REPLY.approved];
  if (left.length) parts.push(`It still waits for ${and(left)}.`);
  if (o.pmGitHub) parts.push(GITHUB_TEXT.replace(/^It also changes/, 'It changes'));
  return parts.join(' ');
}

const SHA = /^[0-9a-f]{40}$/;

/** A ticket's parent is a Slack request: a `slack-request` chesamel-bot wrote. */
export const isSlackRequest = (parent: { labels: string[]; author: string } | null | undefined) => !!parent && parent.author === BOT && parent.labels.includes(SLACK_REQUEST);

/** A button's value: the pull request and the head commit its Preview shows. */
export const previewValue = (pr: number, sha: string) => `${pr}:${sha}`;

/** A click's meaning, or null for anything that isn't one of the two Preview buttons. */
export function parsePreviewAction(a: { id: string; value: string } | undefined): { kind: PreviewKind; pr: number; sha: string } | null {
  if (!a) return null;
  const kind = (Object.keys(PREVIEW_ACTION) as PreviewKind[]).find((k) => PREVIEW_ACTION[k] === a.id);
  const m = a.value.match(/^(\d+):([0-9a-f]{40})$/);
  if (!kind || !m) return null;
  return { kind, pr: Number(m[1]), sha: m[2] };
}

/** Whether a click is one of the Preview buttons at all, by its id (its value may still be bad). */
export const isPreviewAction = (a: { id: string } | undefined) => !!a && (Object.values(PREVIEW_ACTION) as string[]).includes(a.id);

/**
 * The Preview post (Q1 on #19): which part of the request it is (its ticket's
 * title, plain words the Coordinator wrote), the Preview's link, and the two
 * buttons, each carrying the pull request and the head it shows.
 */
export function previewMessage(o: { pr: number; sha: string; url: string; part: string; waits?: PreviewWaits }): { text: string; blocks: unknown[] } {
  if (!SHA.test(o.sha)) throw new Error(`bad head commit ${JSON.stringify(o.sha)}`);
  if (!/^https:\/\/[0-9a-f]{8}\.chesamel\.pages\.dev$/.test(o.url)) throw new Error(`not a commit's Preview: ${JSON.stringify(o.url)}`);
  const part = slackSafe(o.part.replace(/\s+/g, ' ')).slice(0, 200);
  // #951: and, in plain words, whose Approve it waits for.
  const waits = o.waits ? `\n${waitsText(o.waits)}` : '';
  const lead = `Ready to look at: *${part}*\nHere is its Preview: <${o.url}|open the Preview>. If it's right, press Approve. If something should be different, press Needs changes.${waits}`;
  const value = previewValue(o.pr, o.sha);
  const button = (kind: PreviewKind) => ({
    type: 'button',
    action_id: PREVIEW_ACTION[kind],
    text: { type: 'plain_text', text: PREVIEW_BUTTON_TEXT[kind] },
    value,
    ...(kind === 'approve' ? { style: 'primary' } : {}),
  });
  return {
    text: `Ready to look at: ${part}. Preview: ${o.url}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: lead } },
      { type: 'actions', block_id: `preview_${o.pr}_${o.sha.slice(0, 7)}`, elements: [button('approve'), button('changes')] },
    ],
  };
}

/**
 * What the `slack` job does with a Preview button click (#950). `pr` is what
 * GitHub says about the pull request the button names, read by the caller:
 * - `ignore`: recorded in the run summary only;
 * - `private`: the private note to the one who pressed (decision 15);
 * - `reply`: a fixed reply in the thread;
 * - `approve`: record "Approved in Slack by <first name>" on the pull request,
 *   reply in the thread and run the `Policy check` again.
 * Only the Requester's press counts in part (a): stand-ins come with #953.
 * Needs changes is recorded only until #952 builds what it does.
 */
export type PreviewStep = { do: 'ignore'; why: string } | { do: 'private'; text: string } | { do: 'reply'; text: string } | { do: 'approve'; pr: number; sha: string; as: ApprovedAs[] };

export function previewStep(p: {
  /** The Slack request's issue whose thread was clicked in. */
  request: number;
  action: { id: string; value: string };
  user: string;
  requester: string;
  requesterName: string;
  /** #951: the Slack member IDs of the Project Manager in people.json (kind `Project Manager`). */
  pms?: string[];
  pr: {
    open: boolean;
    head: string;
    /** The Slack request its ticket belongs to, or null. */
    request: number | null;
    /** A Preview of this head was posted (PR_MARK.preview on chesamel-bot's comment). */
    previewPosted: boolean;
    /** Approved in Slack already, on this head. */
    approved: boolean;
    /** #951 (Q2 on #19): it also waits for the Project Manager's Approve (pmWait() in slack-approved.ts). */
    needsPm?: boolean;
    /** #951: the Project Manager's Approve is recorded on this head already. */
    pmApproved?: boolean;
  } | null;
}): PreviewStep {
  const a = parsePreviewAction(p.action);
  if (!a) return { do: 'ignore', why: `not a Preview button (${p.action.id})` };
  const isRequester = p.user === p.requester;
  // #951: the Project Manager's press counts where their Approve is needed (checked below, once the pull request is read).
  const isPm = (p.pms ?? []).includes(p.user);
  if (a.kind === 'changes') return isRequester ? { do: 'ignore', why: 'Needs changes is recorded only: what it does comes with #952' } : { do: 'private', text: onlyText(p.requesterName) };
  if (!isRequester && !isPm) return { do: 'private', text: onlyText(p.requesterName) };
  if (!p.pr || p.pr.request !== p.request) return { do: 'ignore', why: `pull request #${a.pr} isn't one of request #${p.request}'s` };
  if (!p.pr.open) return { do: 'reply', text: PREVIEW_REPLY.closed };
  if (p.pr.head !== a.sha) return { do: 'reply', text: PREVIEW_REPLY.replaced };
  if (!p.pr.previewPosted) return { do: 'ignore', why: `no Preview of ${a.sha.slice(0, 7)} was posted for #${a.pr}` };
  // #951: a content or repair change needs only the Requester; the Project Manager stands in only with #953.
  if (!isRequester && !p.pr.needsPm) return { do: 'private', text: onlyText(p.requesterName) };
  const as: ApprovedAs[] = [...(isRequester && !p.pr.approved ? ['requester' as const] : []), ...(isPm && p.pr.needsPm && !p.pr.pmApproved ? ['project-manager' as const] : [])];
  if (!as.length) return { do: 'reply', text: PREVIEW_REPLY.alreadyApproved };
  return { do: 'approve', pr: a.pr, sha: a.sha, as };
}

/**
 * Q1 on #950: a mismatch sends the pull request back while fewer than
 * MAX_PR_SEND_BACKS have been sent, plus one more for each time the cap was
 * reached (the Project Manager's restart allows one more). Counted from
 * chesamel-bot's own comments on the pull request.
 */
export function prSendBackAllowed(botComments: string[]): boolean {
  const sent = botComments.filter((c) => c.startsWith(SEND_BACK_PREFIX)).length;
  const capped = botComments.filter((c) => c.startsWith(PR_MARK.sendBackCap)).length;
  return sent < MAX_PR_SEND_BACKS + capped;
}

/** Model text made safe in a GitHub comment: no HTML comment (a forged marker), every @mention in backticks. */
export const quietText = (s: string) =>
  s
    .trim()
    .replace(/<!--/g, '&lt;!--')
    .replace(/(^|[^\w`])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\b/g, (_m, pre: string, login: string) => `${pre}\`@${login}\``);

/** The send-back on the pull request, which the fix run reads (context.ts) and the Diary records (Q2 on #950). */
export function sendBackComment(o: { sha: string; request: number; ticket: number; n: number; summary: string }): string {
  return [
    PR_MARK.sendBack(o.sha),
    `## The Coordinator's check of ${o.sha.slice(0, 7)}: sent back (${o.n} of ${MAX_PR_SEND_BACKS})`,
    '',
    `The Coordinator compared this pull request with Slack request #${o.request}'s confirmed Request Summary and the Requester's words (the Summary wins where they differ) on its Preview, and it doesn't match yet, so ticket #${o.ticket}'s Role fixes it (#950). Its Preview isn't posted in Slack until it matches.`,
    '',
    quietText(o.summary),
  ].join('\n');
}

/** The send-back's text after its marker and heading, for the Diary (quietened already). */
export function sendBackFeedback(body: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  return lines
    .filter((l, i) => !(i === 0 && l.startsWith(SEND_BACK_PREFIX)) && !l.startsWith("## The Coordinator's check of"))
    .join('\n')
    .trim();
}

/** The head commit a send-back names, or null when the comment isn't one. */
export function sendBackSha(body: string | null | undefined): string | null {
  return (body ?? '').match(/^<!-- coordinator: pr-send-back ([0-9a-f]{40}) -->/)?.[1] ?? null;
}
