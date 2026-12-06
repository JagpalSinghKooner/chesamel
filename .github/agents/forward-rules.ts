// #435 decision 6: no silent drops. A forward that still fails after the API
// limit wait (rate-limit.ts) tells the Project Manager on the ticket, so a
// restart never vanishes in a red run nobody reads. Decision 7: posted with the
// forwarder's own GITHUB_TOKEN (as github-actions[bot], `issues: write`); the
// App key never goes into the forwarder. Pure functions for forward.ts. If the
// comment can't be posted either, the run stays red as before.

import { PROJECT_MANAGER, type Payload } from './engine.ts';

export const DROPPED_MARK = '<!-- forward-dropped -->';

/** What the forwarder failed to pass on, and where to say so. */
export interface Dropped {
  /** The ticket, or the merged pull request when it names no ticket. */
  subject: number;
  kind: Payload['kind'];
  /** The payload's message: a comment link, `needs-human removed from #365`… */
  event: string;
  error: string;
}

/** Where a dropped payload is reported, or null when it names nothing (a manual run without a ticket). */
export function droppedFrom(payload: Payload, error: string): Dropped | null {
  const subject = payload.ticket ?? (payload.kind === 'merged' && /^\d+$/.test(payload.message) ? Number(payload.message) : null);
  if (!subject) return null;
  return { subject, kind: payload.kind, event: payload.message, error };
}

const WHAT: Partial<Record<Payload['kind'], string>> = {
  restart: 'restart',
  ready: '`ready-for-agent` label',
  request: '`change-request` label',
  merged: 'merge',
  manual: 'run by hand',
};

/** One line of the error, without backticks, at most 300 characters. */
export function shortError(error: string): string {
  const line = error.replace(/`/g, "'").replace(/\s+/g, ' ').trim();
  return line.length > 300 ? `${line.slice(0, 297)}...` : line;
}

/** Decision 6's comment. */
export function droppedComment(d: Dropped, run: string): string {
  return `${DROPPED_MARK}\n@${PROJECT_MANAGER}, your ${WHAT[d.kind] ?? d.kind} (${d.event}) didn't reach the dispatcher: \`${shortError(d.error)}\`. Re-run ${run} from your account, or comment again (#435).`;
}
