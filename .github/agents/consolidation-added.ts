// The hiccup files added to main since the last applied Consolidation run
// (#285). The daily check counts only these toward starting the model, so a
// hiccup it already read doesn't start it again. Reads main's commits that
// touched docs/agents/hiccups since then through the API (Contents read), so
// the shallow checkout needs no history.

import { hiccupFilesAdded, type CommitFiles } from './consolidation-rules.ts';
import { all, api } from './github.ts';

const DIR = 'docs/agents/hiccups';

/** The hiccup files added on main since `since` (an ISO time), or null with no last run (every one counts). */
export async function hiccupFilesAddedSince(since: string | null): Promise<string[] | null> {
  if (!since) return null;
  const commits = await all<{ sha: string }>(`/commits?sha=main&path=${DIR}&since=${encodeURIComponent(since)}`, 1000);
  return hiccupFilesAdded(await Promise.all(commits.map((c) => api<CommitFiles>(`/commits/${c.sha}`))));
}
