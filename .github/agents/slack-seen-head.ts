// #1237: the head of the `slack-seen` branch (#1164), made the first time as
// an orphan with an empty seen.json, so no Preview of `main` builds.
//
// The first Slack message after #1229 made the branch, then read it straight
// back and got a 404 (run 48512153963): GitHub hadn't caught up with its own
// write. So a branch this run made is used at once, from the commit and tree
// it just wrote, with nothing read back. A 422 on the create counts as "made
// by another run" only once the branch reads back (READ_BACK_TRIES more
// reads, waiting longer each time); else the step fails with the 422's body.
// Every refused git call's body is logged, so the run shows why.

import { SEEN_BRANCH, SEEN_FILE, SEEN_KEEP_SECONDS } from './slack-signed.ts';
import { SKIP_PAGES } from './slack-split.ts';

/** github.ts's api() and post(), passed in so a test can fake them. */
export interface SeenGit {
  api<T>(path: string): Promise<T>;
  post<T = unknown>(path: string, body: unknown, method?: string): Promise<T>;
}

export interface SeenHeadDeps {
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
}

/** `fresh`: this run made the branch, so seen.json is `[]` and `tree` is its tree. */
export type SeenHead = { sha: string; fresh: false } | { sha: string; tree: string; fresh: true };

/** Reads of the branch after a 422 on its create, before the step fails. */
export const READ_BACK_TRIES = 5;
const READ_BACK_WAIT_MS = 1000;

const statusOf = (e: unknown) => (e as { status?: number }).status;

/** Logs a refused call's whole message (github.ts puts the body in it), then hands the error on. */
function logged(deps: SeenHeadDeps) {
  return (e: unknown): never => {
    deps.log(`::warning::slack-seen (#1237): ${(e as Error).message}`);
    throw e;
  };
}

export async function seenHead(git: SeenGit, deps: SeenHeadDeps): Promise<SeenHead> {
  const ref = `/git/ref/heads/${SEEN_BRANCH}`;
  const refuse = logged(deps);

  /** The branch's sha, or null when it 404s. Any other refusal is logged and thrown. */
  const readRef = async (): Promise<string | null> => {
    try {
      return (await git.api<{ object: { sha: string } }>(ref)).object.sha;
    } catch (e) {
      if (statusOf(e) === 404) return null;
      return refuse(e);
    }
  };

  const existing = await readRef();
  if (existing) return { sha: existing, fresh: false };

  const readme = `# Slack requests acted on\n\nThe \`event_id\` or \`trigger_id\` of each Slack message or press the dispatcher's \`slack\` job acted on in the last ${SEEN_KEEP_SECONDS / 60} minutes, so a replay is refused (#1164, ADR-0019 decision 3). Written only by that job.\n`;
  const tree = await git
    .post<{ sha: string }>('/git/trees', {
      tree: [
        { path: 'README.md', mode: '100644', type: 'blob', content: readme },
        { path: SEEN_FILE, mode: '100644', type: 'blob', content: '[]\n' },
      ],
    })
    .catch(refuse);
  const commit = await git
    .post<{ sha: string }>('/git/commits', { message: `Start the ${SEEN_BRANCH} branch (#1164) ${SKIP_PAGES}`, tree: tree.sha, parents: [] })
    .catch(refuse);

  let created: unknown;
  try {
    await git.post('/git/refs', { ref: `refs/heads/${SEEN_BRANCH}`, sha: commit.sha });
    // Made by this run: use it as written, never read back (#1237's 404).
    return { sha: commit.sha, tree: tree.sha, fresh: true };
  } catch (e) {
    deps.log(`::warning::slack-seen (#1237): ${(e as Error).message}`);
    if (statusOf(e) !== 422) throw e;
    created = e;
  }

  // A 422: most likely another run made it first. Believe that only once it reads back.
  for (let attempt = 1; attempt <= READ_BACK_TRIES; attempt++) {
    const sha = await readRef();
    if (sha) return { sha, fresh: false };
    if (attempt < READ_BACK_TRIES) await deps.sleep(attempt * READ_BACK_WAIT_MS);
  }
  throw new Error(
    `couldn't make the ${SEEN_BRANCH} branch: the create was refused (${(created as Error).message}) and the branch still didn't read back after ${READ_BACK_TRIES} tries`,
  );
}
