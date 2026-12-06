// Reads which Diary entries exist on `diaries` and on main (#26), and the
// hiccups on main's checkout (#177), from the checkout's git, so no API call
// lists them. The workflow fetches origin/diaries (and origin/main) first.

import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { HICCUP_TABLE, closedHiccupsFromEnv, todayFrom, hiccupFromFile, hiccupsFromTable, isHiccupFile, isEntry, newEntries, openHiccups, type Counting, type Hiccup } from './consolidation-rules.ts';

export const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** Every Diary entry on a ref (empty when the ref doesn't exist). */
export function entriesOn(ref: string): string[] {
  try {
    return git('ls-tree', '-r', '--name-only', ref, '--', 'site-agents').split('\n').filter(isEntry).sort();
  } catch {
    return [];
  }
}

/** The `diaries` commit a run reads, or '' when the branch doesn't exist yet. */
export function diariesHead(): string {
  try {
    return git('rev-parse', '--verify', 'origin/diaries^{commit}').trim();
  } catch {
    return '';
  }
}

/**
 * This run's batch (on `diaries` at `diaries`, the commit the daily check
 * pinned, not on main) and the history already on main.
 */
export function batchAndHistory(diaries: string): { batch: string[]; history: string[] } {
  const history = entriesOn('origin/main');
  return { batch: diaries ? newEntries(entriesOn(diaries), history) : [], history };
}

/** The Roles with a folder and a role.md on main's checkout: the only ones a Lesson can go to. */
export function rolesOnMain(): string[] {
  return readdirSync('site-agents', { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(`site-agents/${d.name}/role.md`))
    .map((d) => d.name)
    .sort();
}

const hiccupPaths = (ref: string) => {
  try {
    return git('ls-tree', '-r', '--name-only', ref, '--', 'docs/agents/hiccups').split('\n').filter(isHiccupFile).sort();
  } catch {
    return [];
  }
};
const tableOn = (ref: string) => {
  try {
    return hiccupsFromTable(git('show', `${ref}:${HICCUP_TABLE}`));
  } catch {
    return []; // no table on this commit
  }
};

/** Every hiccup on a commit: each file under docs/agents/hiccups/ and each row of the old table (#177). */
export function hiccupsOn(ref: string): Hiccup[] {
  return [...hiccupPaths(ref).map((p) => hiccupFromFile(p, git('show', `${ref}:${p}`))), ...tableOn(ref)];
}

/** This run's open hiccups (Q6) on main's checkout that still count (#356). */
export const runHiccups = (ref = 'HEAD', counting?: Counting): Hiccup[] => openHiccups(hiccupsOn(ref), counting);

/** The run's day, `YYYY-MM-DD`: TODAY from the daily check (#476), else the clock's day, UTC. An invalid TODAY throws. */
export const todayUtc = () => todayFrom(process.env.TODAY);

/**
 * #356: the counting rules in the model job, which holds no token to read
 * issues: the daily check passes the hiccups closed Consolidation tickets
 * cite as CLOSED_HICCUPS.
 */
export const countingFromEnv = (): Counting => ({ closedCited: closedHiccupsFromEnv(process.env.CLOSED_HICCUPS), today: todayUtc() });
