// Diaries (#25, ADR-0003, ADR-0009 decisions 19, 24, 28 and 34), as pure
// functions with no network, so tests/site-agents-diary.spec.ts can run them
// on fixtures. The scripts that call them:
//
//   diary.ts      writes one entry to the `diaries` branch (contents API, as chesamel-bot)
//   diary-run.ts  .github/workflows/diary.yml: the Project Manager's comments and reviews, and Coordinator send-backs
//   verdict.ts    .github/workflows/review.yml: Reviewer send-backs
//
// A workflow step writes every entry; no agent ever writes one (decision 28).

import { BOT, PROJECT_MANAGER, roleOf } from './engine.ts';
import { findingsList, quiet, type Finding } from './review-rules.ts';

/** Diaries live here until #26's weekly pull request merges them into main (decision 28). */
export const DIARY_BRANCH = 'diaries';
/** Cloudflare Pages builds every branch push; this keeps a diary commit from building a Preview. */
export const SKIP_PAGES = '[CF-Pages-Skip]';
/** Keeps one entry readable; anything longer is cut, with a link to the source. */
export const MAX_FEEDBACK = 20_000;

/** #952 (Q3 on #19): `requester-needs-changes`, a Slack Requester's reply to Needs changes on a Preview. */
export type FeedbackKind = 'review-send-back' | 'pm-comment' | 'coordinator-send-back' | 'requester-needs-changes';
export const KIND_TITLES: Record<FeedbackKind, string> = {
  'review-send-back': 'Reviewer send-back',
  'pm-comment': 'Project Manager comment',
  'coordinator-send-back': 'Coordinator send-back',
  'requester-needs-changes': 'Requester Needs changes',
};

/** One Diary entry. Every kind has this one shape (#25). */
export interface Entry {
  /** The Role that did the work: the entry goes in its Diary and no other (ADR-0003). */
  role: string;
  kind: FeedbackKind;
  /** The ticket the work was done for. */
  ticket: number;
  /** The pull request the work was in, or null when none was opened yet. */
  pr: number | null;
  /** Where the Feedback was given. */
  source: string;
  /** Who gave it: the Project Manager, or chesamel-bot for the Reviewer and the Coordinator. */
  author: string;
  /** When it was given, ISO 8601. */
  date: string;
  /** Unique per piece of Feedback, so a re-run never writes it twice. */
  id: string;
  feedback: string;
}

/** The Role whose Diary takes Feedback on a ticket: its one `role:` label, or null (no entry). */
export function diaryRole(labels: string[]): string | null {
  const role = roleOf(labels);
  return role && /^[a-z][a-z-]{0,30}$/.test(role) ? role : null;
}

export function entryPath(e: Pick<Entry, 'role' | 'kind' | 'ticket' | 'id' | 'date'>): string {
  if (!diaryRole([`role:${e.role}`])) throw new Error(`bad role ${JSON.stringify(e.role)}`);
  if (!/^[a-z0-9-]{1,60}$/.test(e.id)) throw new Error(`bad id ${JSON.stringify(e.id)}`);
  return `site-agents/${e.role}/diary/${e.date.slice(0, 10)}-${e.kind}-${e.ticket}-${e.id}.md`;
}

/** The entry's file: frontmatter for Consolidation (#26) to read, then the Feedback itself. */
export function entryText(e: Entry, server: string, repo: string): string {
  const base = `${server}/${repo}`;
  const feedback = e.feedback.length > MAX_FEEDBACK ? `${e.feedback.slice(0, MAX_FEEDBACK)}\n\n_Cut short: the rest is at the source._` : e.feedback;
  return [
    '---',
    `role: ${e.role}`,
    `kind: ${e.kind}`,
    `ticket: ${e.ticket}`,
    `pullRequest: ${e.pr ?? 'null'}`,
    `source: ${e.source}`,
    `author: ${e.author}`,
    `date: ${e.date}`,
    '---',
    '',
    `# ${KIND_TITLES[e.kind]} on #${e.ticket}`,
    '',
    `- Ticket: ${base}/issues/${e.ticket}`,
    `- Pull request: ${e.pr ? `${base}/pull/${e.pr}` : 'none yet'}`,
    `- Source: ${e.source}`,
    '',
    feedback.trim() || '_No text._',
    '',
  ].join('\n');
}

/**
 * A comment's text as Feedback, or null when it isn't the Project Manager's
 * own (decision 15: chesamel-bot, which chats post as, never counts) or is
 * empty, like a bare approval (Q3).
 */
export function pmFeedback(author: string | null | undefined, body: string | null | undefined): string | null {
  if (author !== PROJECT_MANAGER) return null;
  const text = (body ?? '').trim();
  return text ? text : null;
}

/**
 * A comment typed on a ticket that carried `needs-info` when it was posted is
 * the Project Manager's answer to a Role's question, a decision rather than
 * Feedback on its work, so it gets no Diary entry (decided 2 Dec 2026 on #81's
 * report). Lessons are drawn only from Feedback (#26, ADR-0003).
 */
export const answersQuestion = (labelsAtComment: string[]) => labelsAtComment.includes('needs-info');

/**
 * The child ticket a Coordinator send-back names (Q2): exactly one
 * `Sent back: #<n>` line in a ticket chesamel-bot opened, else null.
 */
export function sentBackOf(author: string | null | undefined, body: string | null | undefined): number | null {
  if (author !== BOT) return null;
  const lines = [...(body ?? '').replace(/\r\n/g, '\n').matchAll(/^Sent back:\s*#(\d+)\s*$/gm)];
  if (lines.length !== 1) return null;
  const n = Number(lines[0][1]);
  return n > 0 ? n : null;
}

/**
 * A Coordinator send-back's Feedback: the ticket's text after its `Sent back:`
 * line (what didn't match and what to do), so the Requester's quoted request
 * above it stays out of the Diary. Model text, so it is quietened.
 */
export function sentBackFeedback(body: string | null | undefined): string {
  const text = (body ?? '').replace(/\r\n/g, '\n');
  const at = text.search(/^Sent back:\s*#\d+\s*$/m);
  const after = at < 0 ? text : text.slice(at).replace(/^.*\n?/, '');
  return quiet(after.trim());
}

export interface Route {
  role: string;
  ticket: number;
  findings: Finding[];
  /** The Designer tickets whose Design Brief a `design-brief` finding blames. */
  briefs: number[];
}

/**
 * Where a Reviewer send-back's findings go (Q1, decision 34): a finding whose
 * `cause` is `design-brief` goes to the Designer's Diary when a Designer
 * ticket blocks the work's ticket; everything else, and every finding when no
 * Designer ticket blocks it, stays with the Role that did the work. An
 * `on-main` finding (#789) goes to no Diary.
 */
export function routeFindings(o: { findings: Finding[]; workRole: string; workTicket: number; blockers: { number: number; labels: string[] }[] }): Route[] {
  const designers = o.blockers
    .filter((b) => roleOf(b.labels) === 'designer')
    .map((b) => b.number)
    .sort((a, b) => a - b);
  // #789: a problem already on main isn't this work's, so it goes to the cleanup ticket, never a Diary.
  const findings = o.findings.filter((f) => f.cause !== 'on-main');
  const brief = designers.length ? findings.filter((f) => f.cause === 'design-brief') : [];
  const work = findings.filter((f) => !brief.includes(f));
  const routes: Route[] = [];
  if (work.length || !brief.length) routes.push({ role: o.workRole, ticket: o.workTicket, findings: work, briefs: [] });
  if (brief.length) routes.push({ role: 'designer', ticket: designers[0], findings: brief, briefs: designers });
  return routes;
}

/** A Reviewer send-back's Feedback text: the summary and the findings routed to this Role. Model text is quietened. */
export function reviewFeedback(o: { summary: string; route: Route; pr: number; workTicket: number }): string {
  const lead =
    o.route.role === 'designer'
      ? `The Reviewer sent back pull request #${o.pr} (ticket #${o.workTicket}) for findings caused by the Design Brief from ${o.route.briefs.map((n) => `#${n}`).join(', ')}.`
      : `The Reviewer sent back pull request #${o.pr}.`;
  return [lead, `## Summary\n\n${quiet(o.summary)}`, `## Findings\n\n${findingsList(o.route.findings)}`].join('\n\n');
}
