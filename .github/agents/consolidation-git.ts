// Reads which Diary entries exist on `diaries` and on main (#26), and which
// hiccups are on main now and were at the last run (#177), from the
// checkout's git, so no API call lists them. The workflow fetches
// origin/diaries (and origin/main, with its history) first.

import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { HICCUP_TABLE, hiccupFromFile, hiccupsFromTable, isHiccupFile, isEntry, newEntries, openHiccups, type Hiccup, type OpenHiccup } from './consolidation-rules.ts';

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

/** main's commit the daily check pins, so every job reads the same hiccups (#177). */
export function mainHead(): string {
  return git('rev-parse', '--verify', 'origin/main^{commit}').trim();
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

/**
 * What identifies each hiccup on a commit: file paths (from the tree alone,
 * so a partial clone fetches no old file) and the table rows' keys.
 */
export function hiccupKeysOn(ref: string): string[] {
  return [...hiccupPaths(ref), ...tableOn(ref).map((h) => h.key)];
}

/** The newest commit in `ref`'s first-parent history at or before `when`, or '' when none is that old. */
export function commitAt(ref: string, when: string): string {
  try {
    return git('rev-list', '-1', '--first-parent', `--before=${when}`, ref).trim();
  } catch {
    return '';
  }
}

/**
 * This run's open hiccups (Q4) on the pinned main commit, each marked new
 * when it wasn't on main at the last run (`last`, its start time; every one
 * is new with no last run).
 */
export function runHiccups(main: string, last: string): OpenHiccup[] {
  const now = hiccupsOn(main);
  if (!last) return openHiccups(now, null);
  const then = commitAt(main, last);
  return openHiccups(now, then ? hiccupKeysOn(then) : []);
}
