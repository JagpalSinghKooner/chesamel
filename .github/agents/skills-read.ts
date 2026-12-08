// Reads his repository and our copy for the skills update check (#972): the
// network half of skills-update.ts, shared by the weekly check
// (skills-update-check.ts) and the Update button (slack-pm-skills.ts). His
// repository is public, so the job's token reads it like ours.

import { COPY_DIR, UPSTREAM_REPO, type TreeEntry } from './skills-update.ts';
import { api } from './github.ts';

type Tree = { truncated?: boolean; tree: TreeEntry[] };

async function wholeTree(path: string): Promise<TreeEntry[]> {
  const t = await api<Tree>(path);
  if (t.truncated) throw new Error(`${path}: GitHub cut the tree short`);
  return t.tree;
}

/** His repository at `commit`, or at his default branch's head. */
export async function readUpstream(commit?: string): Promise<{ commit: string; tree: TreeEntry[] }> {
  const sha = commit ?? (await api<{ sha: string }>(`/repos/${UPSTREAM_REPO}/commits/main`)).sha;
  return { commit: sha, tree: await wholeTree(`/repos/${UPSTREAM_REPO}/git/trees/${sha}?recursive=1`) };
}

const decode = (c: { content: string }) => Buffer.from(c.content, 'base64').toString('utf8');

/** A text file of ours at `ref`. */
export const readOurs = async (path: string, ref: string) => decode(await api<{ content: string }>(`/contents/${path}?ref=${ref}`));

/** Our copy at `ref`: its subtree (paths relative to the copy's folder), UPSTREAM.md and the commit it pins. */
export async function readCopy(ref: string): Promise<{ commit: string; tree: TreeEntry[]; upstreamMd: string }> {
  const parent = COPY_DIR.slice(0, COPY_DIR.lastIndexOf('/'));
  const name = COPY_DIR.slice(COPY_DIR.lastIndexOf('/') + 1);
  const listing = await api<{ name: string; type: string; sha: string }[]>(`/contents/${parent}?ref=${ref}`);
  const folder = listing.find((e) => e.name === name && e.type === 'dir');
  if (!folder) throw new Error(`${COPY_DIR} isn't on ${ref}`);
  const upstreamMd = await readOurs(`${COPY_DIR}/UPSTREAM.md`, ref);
  const commit = upstreamMd.match(/\*\*Commit:\*\* `([0-9a-f]{40})`/)?.[1];
  if (!commit) throw new Error(`${COPY_DIR}/UPSTREAM.md names no **Commit:**`);
  return { commit, tree: await wholeTree(`/git/trees/${folder.sha}?recursive=1`), upstreamMd };
}
