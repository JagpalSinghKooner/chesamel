// #1175 (ADR-0019, finding M6 on #1134): the Project Manager's own pull
// request skips the Policy check's waits only when it is wholly theirs:
// they opened it, every commit since the base was authored by them, and
// every push to its branch was theirs. A pull request they opened that
// carries a chesamel-bot commit, or a push by anyone else, is judged like
// any other. AI attribution is judged on every pull request, theirs included.
//
// Anything unread or unreadable counts as "not theirs": a fork's branch, a
// pull request with more commits than were read, an activity list that is
// full (it may hold older pushes) or that doesn't reach the head commit, or
// a failed read. policy.ts's evaluate() reads the result through pmOwns();
// run.ts reads the commits it already lists and one page of the branch's
// activity (`GET /repos/{repo}/activity`), only for a pull request the
// Project Manager opened.

import { PROJECT_MANAGER } from './policy.ts';

export interface Ownership {
  /** Each commit's GitHub author login, as the pull request's commits list gives it (null when GitHub links no account). */
  commitAuthors: (string | null)[];
  /** The pull request's own commit count (`commits` on the pull request), so a list cut short is seen. */
  commitCount: number;
  /**
   * Who made each push, force push, creation or deletion of the head branch
   * (pushersOf()), or null when that wasn't read or couldn't be trusted.
   */
  pushers: string[] | null;
}

/** One entry of `GET /repos/{repo}/activity?ref=…` as run.ts reads it. */
export interface Activity {
  after?: string | null;
  actor?: { login?: string | null } | null;
}

/** The activity list's page size run.ts asks for; a full page might not be all of it. */
export const ACTIVITY_PAGE = 100;

/**
 * The actors of every activity on the head branch, or null when the list
 * can't be trusted to hold every push: a full page, or no entry that reaches
 * the head commit (the push that made it is missing, so the list is stale or
 * the branch isn't this repository's).
 */
export function pushersOf(activity: Activity[], headSha: string): string[] | null {
  if (!Array.isArray(activity) || activity.length >= ACTIVITY_PAGE) return null;
  if (!activity.some((a) => a.after === headSha)) return null;
  return activity.map((a) => a.actor?.login ?? '');
}

/** True only when every commit was read and authored by the Project Manager, and every push was theirs. */
export function ownsAll(o: Ownership): boolean {
  if (o.commitCount < 1 || o.commitAuthors.length !== o.commitCount) return false;
  if (!o.commitAuthors.every((a) => a === PROJECT_MANAGER)) return false;
  return !!o.pushers && o.pushers.length > 0 && o.pushers.every((p) => p === PROJECT_MANAGER);
}

/**
 * The first hand on the pull request that isn't the Project Manager's (a
 * commit author or a pusher), or null when none was seen. Unlike ownsAll(),
 * an unread list counts as nobody else's: slack-pm-post.ts uses it to post a
 * pull request of theirs to #web-pm only when someone else's hand is known
 * to be on it.
 */
export function otherHand(o: Ownership): string | null {
  const commit = o.commitAuthors.find((a) => a !== PROJECT_MANAGER);
  if (commit !== undefined) return commit ?? 'a commit with no GitHub account';
  return o.pushers?.find((p) => p !== PROJECT_MANAGER) ?? null;
}

/** The pull request fields readOwnership() needs. */
export interface OwnPull {
  user: { login: string } | null;
  commits?: number;
  head: { sha: string; ref: string; repo?: { full_name?: string } | null };
}

/**
 * Reads who wrote and pushed a pull request the Project Manager opened. Not
 * theirs to begin with (null user, anyone else, a fork), it reads nothing and
 * returns null. A failed activity read leaves `pushers` null (not theirs),
 * and so does a pull request whose commits already aren't all theirs, which
 * reads no activity.
 */
export async function readOwnership(
  repo: string,
  pr: OwnPull,
  commits: { author?: { login?: string | null } | null }[],
  get: <T>(path: string) => Promise<T>,
): Promise<Ownership | null> {
  if (pr.user?.login !== PROJECT_MANAGER) return null;
  const commitAuthors = commits.map((c) => c.author?.login ?? null);
  const commitCount = typeof pr.commits === 'number' ? pr.commits : -1;
  const fork = pr.head.repo?.full_name !== repo;
  // The commits alone already say it isn't wholly theirs: no call spent on the pushes.
  const commitsTheirs = commitCount > 0 && commitAuthors.length === commitCount && commitAuthors.every((a) => a === PROJECT_MANAGER);
  let pushers: string[] | null = null;
  if (!fork && commitsTheirs) {
    const activity = await get<Activity[]>(
      `/repos/${repo}/activity?ref=${encodeURIComponent(`refs/heads/${pr.head.ref}`)}&per_page=${ACTIVITY_PAGE}`,
    ).catch(() => null);
    pushers = activity ? pushersOf(activity, pr.head.sha) : null;
  }
  return { commitAuthors, commitCount, pushers };
}
