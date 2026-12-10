// Pause is a freeze (#1165, ADR-0019 decision 9, finding H4 on #1134). The
// rules pause.yml's two jobs follow (pause-run.ts); pure, no network, so
// tests/site-agents-pause-freeze.spec.ts runs them on fixtures.
//
// - `guard` (pauseStep()): only the Project Manager resumes. Their own
//   unlabel or close of a `paused` issue resumes. So does chesamel-bot's close,
//   the slack job's "resume" in #web-pm (slack-pm-close-pause-run.ts), but
//   only with chesamel-records' record of the Project Manager's press on that
//   issue, newer than the pause it lifts (#1240, resumeRecordProblem() in
//   slack-pm-close-pause.ts); without one it is put back like anyone else's.
//   Anyone else's unlabel (chesamel-bot's included: the #web-pm resume never
//   unlabels) or close is put back, the label re-added or the issue reopened,
//   and posted in #web-pm. Every resume that leaves nothing paused is posted
//   in #web-pm naming who and which run.
// - `freeze` (freezePlan(), rearmPlan()): while paused, every open pull
//   request with auto-merge on is labelled PAUSED_AUTO_MERGE and has its
//   auto-merge turned off. Once nothing is paused, each labelled one gets it
//   back, unless it or its ticket now carries a stop label (#247, #672) or it
//   changes a workflow file, which chesamel-bot can't merge (the Harness
//   Developer's push job turns auto-merge on with chesamel-maintainer's token
//   for those, #653); those are named in #web-pm instead.
//
// The `Policy check` holds every pull request but the Project Manager's while
// paused (.github/policy/pause.ts), so nothing merges even where a fix round
// turned auto-merge back on during the pause.

import { BOT, NEEDS_HUMAN, NEEDS_INFO, PAUSED, PROJECT_MANAGER } from './engine.ts';

/** On an open pull request whose auto-merge the pause turned off, so resume turns it back on. */
export const PAUSED_AUTO_MERGE = 'paused-auto-merge';

/** Only the fields of an `issues` event pauseStep() reads. */
export interface PauseEvent {
  action: string;
  sender: string;
  label?: { name: string } | null;
  issue: { number: number; state: string; labels: { name: string }[]; pull_request?: unknown };
}

export type PauseHow = 'unlabel' | 'close';
export type PauseStep =
  | { do: 'pause'; issue: number }
  | { do: 'resume'; issue: number; how: PauseHow; who: string }
  | { do: 'put-back'; issue: number; how: PauseHow; who: string; why?: string }
  | { do: 'none' };

/** Whether this event is chesamel-bot closing a `paused` issue: pause.yml then reads the issue for the record (needsResumeRecord). */
export const needsResumeRecord = (e: Pick<PauseEvent, 'action' | 'sender' | 'issue'>) =>
  e.action === 'closed' && e.sender === BOT && !e.issue.pull_request && e.issue.labels.some((l) => l.name === PAUSED);

/**
 * Who may end a pause this way: the Project Manager always; chesamel-bot only
 * by closing (the #web-pm resume), and only when `record` is null: no problem
 * with chesamel-records' record of the Project Manager's press (#1240). An
 * unread record (undefined) never counts.
 */
function mayResume(how: PauseHow, who: string, record: string | null | undefined): boolean {
  return who === PROJECT_MANAGER || (how === 'close' && who === BOT && record === null);
}

/**
 * What an `issues` event on a `paused` issue does. `record`, for
 * chesamel-bot's close only: why the issue has no chesamel-records record of
 * the Project Manager's "resume" newer than its pause (resumeRecordProblem()),
 * or null when it has one.
 */
export function pauseStep(e: PauseEvent, record?: string | null): PauseStep {
  const n = e.issue.number;
  if (e.issue.pull_request) return { do: 'none' };
  const has = e.issue.labels.some((l) => l.name === PAUSED);
  const open = e.issue.state === 'open';
  const named = e.label?.name === PAUSED;
  let how: PauseHow | null = null;
  if (e.action === 'labeled' && named && open) return { do: 'pause', issue: n };
  if ((e.action === 'opened' || e.action === 'reopened') && has) return { do: 'pause', issue: n };
  if (e.action === 'unlabeled' && named && open) how = 'unlabel';
  if (e.action === 'closed' && has) how = 'close';
  if (!how) return { do: 'none' };
  if (mayResume(how, e.sender, record)) return { do: 'resume', issue: n, how, who: e.sender };
  const why = how === 'close' && e.sender === BOT ? (record ?? `#${n}'s chesamel-records record of the Project Manager's "resume" wasn't read`) : undefined;
  return { do: 'put-back', issue: n, how, who: e.sender, ...(why ? { why } : {}) };
}

const issueUrl = (repo: string, n: number) => `https://github.com/${repo}/issues/${n}`;
const pullUrl = (repo: string, n: number) => `https://github.com/${repo}/pull/${n}`;
const did = (how: PauseHow) => (how === 'close' ? 'closed' : `took \`${PAUSED}\` off`);

/** The #web-pm message for a resume that left nothing paused. */
export function resumedMessage(o: { issue: number; how: PauseHow; who: string; repo: string; run: string }): string {
  const via = o.who === BOT ? ', for the "resume" in #web-pm' : '';
  return `Resumed: ${o.who} ${did(o.how)} <${issueUrl(o.repo, o.issue)}|#${o.issue}>${via}. The team runs again and pull requests can merge. Run: ${o.run}`;
}

/** The #web-pm message for an unlabel or close that wasn't the Project Manager's, put back. */
export function putBackMessage(o: { issue: number; how: PauseHow; who: string; repo: string; run: string; why?: string }): string {
  return `${o.who} ${did(o.how)} <${issueUrl(o.repo, o.issue)}|#${o.issue}>, but only the Project Manager resumes, so it was put back and the team stays paused (ADR-0019 decision 9).${noRecord(o.why)} Run: ${o.run}`;
}

/** #1240: why chesamel-bot's close didn't count, and what the Project Manager can do instead. */
const noRecord = (why?: string) => (why ? ` Not the Project Manager's "resume" in #web-pm: ${why} (#1240). Resume on GitHub instead (close the issue or take \`${PAUSED}\` off).` : '');

/** The comment on the issue when it is put back. */
export function putBackComment(o: { how: PauseHow; who: string; why?: string }): string {
  return `${o.who} ${did(o.how)} this issue, but only the Project Manager resumes, so it was put back: ${o.how === 'close' ? 'reopened' : `\`${PAUSED}\` added again`} (ADR-0019 decision 9, #1165).${noRecord(o.why)}`;
}

/** An open pull request as the freeze job reads it. */
export interface PausePull {
  number: number;
  autoMerge: boolean;
  labels: string[];
  /** The labels of its ticket (`<n>-…` branch), when it has one. */
  ticketLabels: string[];
  /** Its changed files (the first 100). */
  files: string[];
}

/** Paused: mark each pull request with auto-merge on (once), and turn it off on every one that has it. */
export function freezePlan(pulls: PausePull[]): { mark: number[]; disable: number[] } {
  const on = pulls.filter((p) => p.autoMerge);
  return { mark: on.filter((p) => !p.labels.includes(PAUSED_AUTO_MERGE)).map((p) => p.number), disable: on.map((p) => p.number) };
}

const STOPS = [NEEDS_HUMAN, NEEDS_INFO];

/** Resumed: turn auto-merge back on where the pause turned it off, and unmark each. */
export function rearmPlan(pulls: PausePull[]): { rearm: number[]; unmark: number[]; skipped: { number: number; why: string }[] } {
  const marked = pulls.filter((p) => p.labels.includes(PAUSED_AUTO_MERGE));
  const rearm: number[] = [];
  const skipped: { number: number; why: string }[] = [];
  for (const p of marked) {
    if (p.autoMerge) continue;
    const stop = STOPS.find((s) => p.labels.includes(s) || p.ticketLabels.includes(s));
    if (stop) skipped.push({ number: p.number, why: `it or its ticket carries \`${stop}\`` });
    else if (p.files.some((f) => f.startsWith('.github/workflows/'))) skipped.push({ number: p.number, why: 'it changes a workflow file, which only its next push (or you) can turn auto-merge on for' });
    else rearm.push(p.number);
  }
  return { rearm, unmark: marked.map((p) => p.number), skipped };
}

/** The #web-pm message naming the pull requests whose auto-merge resume didn't turn back on. */
export function notRearmedMessage(skipped: { number: number; why: string }[], repo: string, run: string): string {
  const lines = skipped.map((s) => `• <${pullUrl(repo, s.number)}|#${s.number}>: ${s.why}`);
  return `Resumed, but auto-merge wasn't turned back on for:\n${lines.join('\n')}\nRun: ${run}`;
}
