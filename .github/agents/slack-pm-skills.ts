// Update and Skip on the weekly skills update question in #web-pm (#972,
// ADR-0016 decision 31): registered in slack-pm-receive.ts's PM_BUTTONS, so
// only the Project Manager's press reaches them (pmStep). Rules in
// skills-update.ts.
//
// - Update: one pull request refreshing our copy at the commit asked about,
//   built with the git data API on main (his changed files copied blob by
//   blob, his removed ones deleted, the pin moved), auto-merge turned on. It
//   is on the Project Manager's list, so it merges only after their GitHub
//   approval (Pre-settled on #972). An open one for the same commit is only
//   linked; an older one is closed in favour of the new one, and an older
//   message's Update never replaces a newer one nor takes the copy back. A
//   GitHub error tells the thread and fails the run.
//   #1176: an update holding a file that isn't a plain `.md` or `.yaml` file
//   (a symlink, an executable, a script) opens nothing and names the file in
//   the thread; the body lists the changed files with his compare view's
//   line counts, read in the same compare call that checks the pin.
// - Skip: nothing is written; the check asks again only about his next change.

import type { PmButton, PmContext } from './slack-pm-receive.ts';
import { PM_ACTION } from './slack-pm.ts';
import { SKILLS_BRANCH_PREFIX, SKILLS_REPLY, SKILLS_TS, UPSTREAM_REPO, lineCountsOf, parseSkillsValue, refusedChanges, skillsDiff, updatePlan, updatePrBody } from './skills-update.ts';
import { readCopy, readOurs, readUpstream } from './skills-read.ts';
import { HttpError, api, post } from './github.ts';

type OpenPull = { number: number; head: { ref: string }; html_url: string };

type Compare = { status: string; files?: unknown };
/** His compare view from `a` to `b`: `status` `ahead` means `b` is newer; `files[]` carries line counts (#1176). */
const compare = (a: string, b: string) => api<Compare>(`/repos/${UPSTREAM_REPO}/compare/${a}...${b}`);
const standing = async (a: string, b: string) => (await compare(a, b)).status;

/** A branch left by an earlier press whose pull request failed or was closed is moved, never refused (422). */
async function setBranch(branch: string, sha: string) {
  try {
    await post('/git/refs', { ref: `refs/heads/${branch}`, sha });
  } catch (e) {
    if (!(e instanceof HttpError) || e.status !== 422) throw e;
    await post(`/git/refs/heads/${branch}`, { sha, force: true }, 'PATCH');
  }
}

async function update(ctx: PmContext, value: string): Promise<string> {
  const v = parseSkillsValue(value);
  if (!v) return `#web-pm: recorded only: a skills Update with a bad value ${JSON.stringify(value)}`;
  try {
    return await openUpdate(ctx, v.commit);
  } catch (e) {
    // The thread is told; the run goes red with the error.
    await ctx.say(SKILLS_REPLY.failed);
    throw e;
  }
}

async function openUpdate(ctx: PmContext, to: string): Promise<string> {
  const short = to.slice(0, 7);
  const branch = `${SKILLS_BRANCH_PREFIX}${short}`;
  const open = (await api<OpenPull[]>('/pulls?state=open&per_page=100')).filter((p) => p.head.ref.startsWith(SKILLS_BRANCH_PREFIX));
  const same = open.find((p) => p.head.ref === branch);
  if (same) {
    await ctx.say(SKILLS_REPLY.open(same.number));
    return `#web-pm: skills Update for ${short}: pull request #${same.number} is already open`;
  }
  // An older message's Update never replaces a newer pull request.
  for (const p of open) {
    if ((await standing(p.head.ref.slice(SKILLS_BRANCH_PREFIX.length), to)) !== 'ahead') {
      await ctx.say(SKILLS_REPLY.newerOpen(p.number));
      return `#web-pm: skills Update for ${short}: #${p.number} already updates to a newer commit`;
    }
  }
  const [upstream, copy] = await Promise.all([readUpstream(to), readCopy('main')]);
  const diff = skillsDiff(copy.tree, upstream.tree);
  if (!diff.changes.length) {
    await ctx.say(SKILLS_REPLY.matches);
    return `#web-pm: skills Update for ${short}: our copy already matches`;
  }
  // Nor takes the copy back to before its pin.
  const fromPin = await compare(copy.commit, to);
  if (fromPin.status === 'behind') {
    await ctx.say(SKILLS_REPLY.older(copy.commit));
    return `#web-pm: skills Update for ${short}: older than our pin ${copy.commit.slice(0, 7)}, so nothing opened`;
  }
  // #1176: a symlink, an executable or any file but a plain .md or .yaml never lands.
  const refused = refusedChanges(diff);
  if (refused.length) {
    await ctx.say(SKILLS_REPLY.refused(refused));
    return `#web-pm: skills Update for ${short}: refused, nothing opened: ${refused.map((r) => `${r.path} (${r.why})`).join(', ')}`;
  }
  const plan = updatePlan({ diff, from: copy.commit, to, upstreamMd: copy.upstreamMd, skillsTs: await readOurs(SKILLS_TS, 'main') });
  const head = (await api<{ object: { sha: string } }>('/git/ref/heads/main')).object.sha;
  const baseTree = (await api<{ tree: { sha: string } }>(`/git/commits/${head}`)).tree.sha;
  // His blobs into ours: the same content gives the same sha, so the tree can name them.
  for (const sha of plan.copy) {
    const b = await api<{ content: string; encoding: string }>(`/repos/${UPSTREAM_REPO}/git/blobs/${sha}`);
    await post('/git/blobs', { content: b.content.replace(/\n/g, ''), encoding: 'base64' });
  }
  const tree = await post<{ sha: string }>('/git/trees', { base_tree: baseTree, tree: plan.tree });
  const commit = await post<{ sha: string }>('/git/commits', { message: plan.message, tree: tree.sha, parents: [head] });
  await setBranch(plan.branch, commit.sha);
  const pr = await post<{ number: number; node_id: string }>('/pulls', { title: plan.title, head: plan.branch, base: 'main', body: updatePrBody({ diff, from: copy.commit, to, name: ctx.person.name, lines: lineCountsOf(fromPin) }) });
  // Merges once every check is green and the Project Manager has approved; a refusal is a notice, as the Developer's Report job's.
  try {
    const r = await post<{ errors?: { message: string }[] }>('https://api.github.com/graphql', {
      query: 'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }',
      variables: { id: pr.node_id },
    });
    if (r?.errors?.length) console.log(`::notice::Auto-merge couldn't be turned on for #${pr.number}: ${r.errors.map((e) => e.message).join('; ')}`);
  } catch (e) {
    console.log(`::notice::Auto-merge couldn't be turned on for #${pr.number}: ${(e as Error).message}`);
  }
  // Every other open one is older (checked above).
  for (const old of open) {
    await post(`/issues/${old.number}/comments`, { body: `Replaced by #${pr.number}, which refreshes our copy to his newer commit \`${short}\` (#972).` });
    await post(`/pulls/${old.number}`, { state: 'closed' }, 'PATCH');
  }
  await ctx.say(SKILLS_REPLY.opened(pr.number));
  return `#web-pm: skills Update by ${ctx.person.name}: opened pull request #${pr.number} refreshing our copy to ${short} (${diff.changes.length} file(s))${open.length ? `, closing ${open.map((p) => `#${p.number}`).join(', ')}` : ''}`;
}

async function skip(ctx: PmContext, value: string): Promise<string> {
  const v = parseSkillsValue(value);
  if (!v) return `#web-pm: recorded only: a skills Skip with a bad value ${JSON.stringify(value)}`;
  await ctx.say(SKILLS_REPLY.skipped);
  return `#web-pm: skills update ${v.commit.slice(0, 7)} skipped by ${ctx.person.name}; the check asks again at his next change`;
}

/** #972's buttons, spread into PM_BUTTONS. */
export const SKILLS_BUTTONS: Record<string, PmButton> = {
  [PM_ACTION.skillsUpdate]: update,
  [PM_ACTION.skillsSkip]: skip,
};
