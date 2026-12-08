// Decision 40 (Q11): a split parent closes with its last child, which starts
// the Coordinator's whole-request check (decision 35). A `parked` child never
// holds it (#948, ADR-0016 decision 41): the parent closes with its last
// unparked child, and its parked follow-ups stay open on their own. One rule for every
// script that closes a ticket (#680):
//
//   after-merge.ts     a merged agent pull request's ticket, and each its `Also:` line names (#1029); fires `request-done`
//   designer-apply.ts  the Designer's ticket, once its Brief is posted; fires `request-done`
//   watch-apply.ts     a ticket whose pull request merged but stayed open (#632)
//   refresh-apply.ts   a stale ticket closed as done or a duplicate (#633)
//
// The Coordinator's apply job holds no Contents write (decision 41), so it
// can't fire `repository_dispatch`: watch-apply.ts and refresh-apply.ts pass
// the closed parents on as the `request-done` output (requestDoneOutput), and
// role-coordinator.yml's `request-done` job starts the check, as the
// dispatcher does on `request-done`.
//
// It takes the GitHub client as an argument rather than importing github.ts,
// so tests/site-agents-parent-close.spec.ts can run it against an in-memory GitHub.

import { appendFileSync } from 'node:fs';
import { BOT, PARKED, parentDone, type Payload } from './engine.ts';

export interface Client {
  api<T>(path: string): Promise<T>;
  post<T = unknown>(path: string, body: unknown, method?: string): Promise<T>;
  all<T>(path: string, cap?: number): Promise<T[]>;
}

interface Issue {
  number: number;
  state: 'open' | 'closed';
  labels?: { name: string }[];
}

/** A sub-issue as parentDone() reads it: a `parked` one never holds its parent (#948). */
export const childState = (c: Issue) => ({ open: c.state === 'open', parked: (c.labels ?? []).some((l) => l.name === PARKED) });

const status = (e: unknown) => (e as { status?: number }).status;

/**
 * Closes `child`'s split parent when `child` was its last open sub-issue.
 * Returns the parent closed, or null: no parent, a closed one, or one with open children.
 */
export async function closeSplitParent(gh: Client, child: number, say: (line: string) => void = console.log): Promise<number | null> {
  const parent = await gh.api<Issue>(`/issues/${child}/parent`).catch((e) => {
    if (status(e) === 404) return null;
    throw e;
  });
  if (!parent || parent.state !== 'open') return null;
  const children = await gh.all<Issue>(`/issues/${parent.number}/sub_issues`, 100);
  if (!parentDone(children.map(childState))) {
    say(`Parent #${parent.number} still has open children`);
    return null;
  }
  await gh.post(`/issues/${parent.number}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
  say(`Closed parent #${parent.number}`);
  return parent.number;
}

/** The `request-done` a closed parent fires through the entry point. */
export const requestDone = (parent: number, child: number): Payload => ({ kind: 'request-done', ticket: parent, actor: BOT, message: `last child #${child} closed` });

/** The parents a Coordinator apply closed, as its step's `request-done` output (space-separated numbers); nothing when none. */
export function requestDoneOutput(parents: number[], file = process.env.GITHUB_OUTPUT) {
  if (!parents.length) return;
  if (!file) throw new Error('GITHUB_OUTPUT is needed to start the whole-request check');
  appendFileSync(file, `request-done=${parents.join(' ')}\n`);
}
