// The Project Manager's answers on a Lesson pull request (#26, Q97), run by
// .github/workflows/consolidation.yml from main's copy:
//
// - issue_comment: a comment from JagpalSinghKooner's own account with a line
//   `Drop L2` (or `Drop L2, L4`) removes those Lessons from the files, pushes
//   as chesamel-bot, strikes them through in the body and says so.
// - workflow_run of "Diary relay": the Project Manager reviewed it. If their
//   latest review approves the head, auto-merge (squash) is turned on; if
//   that approval names Lessons to drop, it is refused with a comment, since
//   the push would void the approval.
//
// Only a Lesson pull request counts (opened by chesamel-bot from a
// consolidation branch, labelled), and nothing from the pull request is run.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { PROJECT_MANAGER } from './engine.ts';
import { batchOf, bodyAfterDrops, dropsOf, isLessonPr, lessonFile, onReview, removeLesson, COMPANY, type Pull, type Review } from './consolidation-rules.ts';
import { git } from './consolidation-git.ts';
import { all, api, post, repo } from './github.ts';

const eventName = process.env.GITHUB_EVENT_NAME ?? '';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
const token = process.env.GITHUB_TOKEN ?? '';
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });

async function lessonPr(n: number): Promise<(Pull & { node_id: string; auto_merge: unknown }) | null> {
  const pull = await api<Pull & { node_id: string; auto_merge: unknown }>(`/pulls/${n}`);
  if (pull.state !== 'open' || !isLessonPr(pull)) {
    console.log(`#${n} is not an open Lesson pull request`);
    return null;
  }
  return pull;
}

async function drops() {
  const c = event.comment as { user: { login: string }; body: string };
  if (c.user?.login !== PROJECT_MANAGER || event.sender?.login !== PROJECT_MANAGER) return console.log('Not the Project Manager’s own comment');
  const ids = dropsOf(c.body);
  if (!ids.length) return console.log('The comment names no Lesson to drop');
  const pull = await lessonPr(event.issue.number);
  if (!pull) return;
  const batch = batchOf(pull.body);
  if (!batch) throw new Error(`#${pull.number}'s body has no batch mark`);

  git('fetch', '--no-tags', 'origin', `refs/heads/${pull.head.ref}`);
  git('checkout', '-B', pull.head.ref, 'FETCH_HEAD');
  const files = (await all<{ filename: string }>(`/pulls/${pull.number}/files`, 300)).map((f) => f.filename);
  const lessonFiles = [...new Set([lessonFile(COMPANY), ...files.filter((f) => /^site-agents\/[a-z-]+\/lessons\.md$/.test(f))])].filter(existsSync);
  const dropped: string[] = [];
  for (const path of lessonFiles) {
    let text = readFileSync(path, 'utf8');
    for (const id of ids) {
      const r = removeLesson(text, batch, id);
      if (r.found) {
        text = r.text;
        dropped.push(id);
      }
    }
    writeFileSync(path, text);
    git('add', path);
  }
  const missing = ids.filter((id) => !dropped.includes(id));
  if (dropped.length) {
    git('commit', '-m', `Consolidation ${batch}: drop ${dropped.join(', ')} (the Project Manager's comment)`);
    git('push', `https://x-access-token:${token}@github.com/${repo}.git`, `HEAD:refs/heads/${pull.head.ref}`);
    await post(`/pulls/${pull.number}`, { body: bodyAfterDrops(pull.body ?? '', dropped) }, 'PATCH');
  }
  await comment(
    pull.number,
    [
      dropped.length ? `Dropped ${dropped.join(', ')}. Approve when the rest is right; your approval turns on auto-merge.` : '',
      missing.length ? `Not found, so nothing was dropped for: ${missing.join(', ')} (already dropped, or deleted in the diff).` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
}

async function approval() {
  const number = (event.workflow_run as { pull_requests?: { number: number }[] }).pull_requests?.[0]?.number;
  if (!number) return console.log('The relay run names no pull request');
  const pull = await lessonPr(number);
  if (!pull) return;
  const reviews = await all<Review>(`/pulls/${number}/reviews`, 500);
  const { action, review } = onReview(reviews, pull.head.sha);
  if (action === 'nothing') return console.log(`No approval of ${pull.head.sha.slice(0, 7)} from the Project Manager to act on`);
  if (action === 'refuse') {
    const mark = `<!-- consolidation-refused: ${review!.id} -->`;
    const said = (await all<{ body: string }>(`/issues/${number}/comments`, 500)).some((c) => c.body.includes(mark));
    if (!said)
      await comment(
        number,
        `${mark}\n@${PROJECT_MANAGER}, your approval names Lessons to drop, so auto-merge stays off: dropping them needs a push, which would void the approval. Comment \`Drop L…\` on its own, then approve again.`,
      );
    return console.log('Approval names drops: refused');
  }
  if (pull.auto_merge) return console.log('Auto-merge is already on');
  const r = await post<{ errors?: { message: string }[] }>('https://api.github.com/graphql', {
    query: 'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }',
    variables: { id: pull.node_id },
  });
  if (r.errors?.length) {
    // Like the Developer's Report job: a notice, never a red run. The Project Manager merges by hand.
    const why = r.errors.map((e) => e.message).join('; ');
    console.log(`::notice::Auto-merge couldn't be turned on: ${why}`);
    await comment(number, `@${PROJECT_MANAGER}, approved, but auto-merge couldn't be turned on (${why}). Merge it by hand (squash) once every required check is green.`);
    return;
  }
  await comment(number, 'Approved by the Project Manager: auto-merge (squash) is on, so this merges once every required check is green. The Lessons take effect from the next ticket each Role works.');
  console.log(`Auto-merge on for #${number}`);
}

if (eventName === 'issue_comment') await drops();
else if (eventName === 'workflow_run') await approval();
else console.log(`Nothing to do for ${eventName}`);
