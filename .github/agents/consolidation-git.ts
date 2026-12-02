// Reads which Diary entries exist on `diaries` and on main (#26), from the
// checkout's git, so no API call lists them. The workflow fetches
// origin/diaries (and origin/main) first.

import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { isEntry, newEntries } from './consolidation-rules.ts';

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
