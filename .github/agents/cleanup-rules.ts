// The one cleanup ticket (#789). A problem the Reviewer finds already on
// `main`, on lines the pull request doesn't add or change, is never a
// send-back: it is a `note` with `cause: on-main`, and the verdict job lists it
// on one open cleanup ticket, opening it when none is open. The ticket is
// labelled `cleanup` and `needs-triage` only, so nothing starts it: it waits
// for the Project Manager, like Consolidation's tickets (#177). Pure rules;
// verdict.ts reads and writes GitHub.

import { createHash } from 'node:crypto';
import { BOT, PROJECT_MANAGER } from './engine.ts';
import { ON_MAIN, quiet, type Finding } from './review-rules.ts';

export const CLEANUP_LABEL = 'cleanup';
export const CLEANUP_LABELS = [CLEANUP_LABEL, 'needs-triage'];
export const CLEANUP_TITLE = 'Cleanup: problems already on main that the Reviewer found';

/** The findings that belong on the cleanup ticket. */
export const onMainFindings = (findings: Finding[]) => findings.filter((f) => f.cause === ON_MAIN);

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** One problem's marker, from where it is and what it is, so a second review finding it again adds nothing. */
export function cleanupMark(f: Finding): string {
  const key = createHash('sha256').update(`${norm(f.file)}\n${norm(f.problem)}`).digest('hex').slice(0, 12);
  return `<!-- on-main: ${key} -->`;
}

/** One problem as a line on the ticket. Model text is quietened. */
export function cleanupLine(f: Finding, pr: number): string {
  const where = f.file ? ` \`${quiet(f.file)}${f.line ? `:${f.line}` : ''}\`` : '';
  const rule = f.rule ? ` (${quiet(f.rule)})` : '';
  const fix = f.fix ? ` Fix: ${quiet(f.fix)}` : '';
  return `- [ ] ${cleanupMark(f)}${where}${rule}: ${quiet(f.problem)}${fix} Found reviewing #${pr}.`;
}

type Candidate = { number: number; user: { login: string } | null; labels: { name: string }[]; pull_request?: unknown };

/** An open cleanup ticket: an issue chesamel-bot opened with the `cleanup` label. */
export const isCleanup = (i: Candidate) => !i.pull_request && i.user?.login === BOT && i.labels.some((l) => l.name === CLEANUP_LABEL);

export type CleanupPlan = { kind: 'none' } | { kind: 'comment'; number: number; body: string } | { kind: 'open'; title: string; body: string; labels: string[] };

/**
 * What the verdict job does with a verdict's `on-main` findings: nothing when
 * there are none or the open ticket already lists each (`known` holds the
 * ticket's body and comments), a comment with the new ones on the oldest open
 * cleanup ticket, or else a new ticket.
 */
export function cleanupPlan(o: { findings: Finding[]; pr: number; open: Candidate[]; known?: string }): CleanupPlan {
  const seen = new Set<string>();
  const fresh = onMainFindings(o.findings).filter((f) => {
    const m = cleanupMark(f);
    if (seen.has(m) || (o.known ?? '').includes(m)) return false;
    seen.add(m);
    return true;
  });
  if (!fresh.length) return { kind: 'none' };
  const lines = fresh.map((f) => cleanupLine(f, o.pr)).join('\n');
  const ticket = o.open.filter(isCleanup).sort((a, b) => a.number - b.number)[0];
  if (ticket) return { kind: 'comment', number: ticket.number, body: `More problems already on \`main\`, found reviewing #${o.pr} (#789):\n\n${lines}\n` };
  return {
    kind: 'open',
    title: CLEANUP_TITLE,
    body: [
      `@${PROJECT_MANAGER}, the Reviewer found problems already on \`main\`, on lines no pull request it reviewed adds or changes (#789). They were notes, never a send-back, so they are listed here to fix in one go.`,
      '',
      lines,
      '',
      `Later reviews add what they find here as comments. Give it a \`role:\` label and settle it like any ticket, or close it; once it is closed, the next problem found opens a new one.`,
      '',
    ].join('\n'),
    labels: CLEANUP_LABELS,
  };
}
