// The revert itself (#1293): git only, no network and no model. Run by
// agent-undo-revert.ts in role-harness-developer.yml's work job, mode `undo`,
// on main's checkout; tests/site-agents-agent-undo.spec.ts runs it on a
// throwaway repository.

import { spawnSync } from 'node:child_process';
import { revertArgs } from './agent-undo.ts';

/** The revert commit's author, as every builder's commits (role-harness-developer.yml's Install step). */
export const UNDO_AUTHOR = ['-c', 'user.name=chesamel-bot[bot]', '-c', 'user.email=362847753+chesamel-bot[bot]@users.noreply.github.com'];

export type RevertResult = { ok: true; parents: number } | { ok: false; files: string[] };

/**
 * On a new `branch` from the current HEAD, `git revert --no-edit <sha>` (`-m 1`
 * for a two-parent merge), and nothing else. A conflict is aborted: HEAD goes
 * back to where it was, the branch is deleted, and the conflicting files are
 * returned. Any other failure (a commit not on HEAD, an empty revert) throws.
 */
export function revertMerge(o: { sha: string; branch: string; cwd?: string }): RevertResult {
  const git = (...args: string[]) => spawnSync('git', args, { cwd: o.cwd, encoding: 'utf8' });
  const must = (...args: string[]) => {
    const r = git(...args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout.trim();
  };
  if (git('merge-base', '--is-ancestor', o.sha, 'HEAD').status !== 0) throw new Error(`${o.sha} isn't on the checked-out main, so it isn't reverted`);
  const parents = must('rev-list', '--parents', '-n', '1', o.sha).split(/\s+/).length - 1;
  const start = must('rev-parse', '--abbrev-ref', 'HEAD');
  must('checkout', '-q', '-b', o.branch);
  const r = git(...UNDO_AUTHOR, ...revertArgs(o.sha, parents));
  if (r.status === 0) return { ok: true, parents };
  const files = must('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
  git('revert', '--abort');
  must('checkout', '-q', start);
  must('branch', '-q', '-D', o.branch);
  if (!files.length) throw new Error(`git revert ${o.sha} failed with no conflict: ${(r.stderr || r.stdout).trim()}`);
  return { ok: false, files };
}
