// The Project Manager's answers on a Lesson pull request (#26, Q97), run by
// .github/workflows/consolidation.yml from main's copy:
//
// - issue_comment: a comment from JagpalSinghKooner's own account with a line
//   `Drop L2` (or `Drop L2, L4`) removes those Lessons from the files, pushes
//   as chesamel-bot, strikes them through in the body and says so. Each run
//   sweeps every such comment, so a run replaced in the queue loses nothing.
// - workflow_run of "Diary relay": the Project Manager reviewed it. If their
//   latest review approves the head, auto-merge (squash) is turned on; if
//   that approval names Lessons to drop, it is refused with a comment, since
//   the push would void the approval. If GitHub refuses auto-merge because
//   the pull request is already clean, it is squash-merged directly once the
//   approval of the current head is re-read (#186).
//
// - #865 (Pre-settled on #865): a Reject pressed on a Lesson in #web-pm is
//   recorded on the pull request by chesamel-records (#1131; slack-pm.ts
//   lessonAnswerComment, `<!-- slack-lesson: <batch> L2 reject -->`), and
//   drops it the same way.
// - #1048 (ADR-0018 decision 5): when a drop leaves every Lesson answered (a
//   record from #web-pm, or a drop), auto-merge is turned on
//   (lesson-auto-merge.ts); the `Policy check` counts the answers as the
//   Project Manager's approval (.github/policy/lessons.ts).
//
// Only a Lesson pull request counts (opened by chesamel-bot from a
// consolidation branch, labelled), and nothing from the pull request is run.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { PROJECT_MANAGER } from './engine.ts';
import { RECORDS_LOGIN } from './slack-approved.ts';
import { everyLessonAnswered, lessonAnswers, lessonsOf, slackRejects } from './slack-pm.ts';
import { turnOnLessonAutoMerge } from './lesson-auto-merge.ts';
import { batchOf, bodyAfterDrops, dropsOf, isLessonPr, lessonFile, mergeOnApproval, onReview, pendingDrops, removeLesson, COMPANY, type Pull, type Review } from './consolidation-rules.ts';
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

/**
 * Applies every drop the Project Manager has asked for in any comment on the
 * pull request, not only the newest: a queued run can be replaced by a later
 * one (GitHub keeps one pending run per concurrency group), so each run sweeps
 * them all and none is lost. A Lesson already gone is skipped. Returns what it
 * dropped now.
 */
async function applyDrops(pull: Pull): Promise<string[]> {
  const comments = await all<{ user: { login: string } | null; body: string }>(`/issues/${pull.number}/comments`, 1000);
  const batch = batchOf(pull.body);
  // #865: and every Lesson rejected in #web-pm.
  const asked = [...new Set([...pendingDrops(comments), ...(batch ? slackRejects(comments, batch) : [])])];
  if (!asked.length) return [];
  if (!batch) throw new Error(`#${pull.number}'s body has no batch mark`);

  git('fetch', '--no-tags', 'origin', `refs/heads/${pull.head.ref}`);
  git('checkout', '-B', pull.head.ref, 'FETCH_HEAD');
  const files = (await all<{ filename: string }>(`/pulls/${pull.number}/files`, 300)).map((f) => f.filename);
  const lessonFiles = [...new Set([lessonFile(COMPANY), ...files.filter((f) => /^site-agents\/[a-z-]+\/lessons\.md$/.test(f))])].filter(existsSync);
  const dropped: string[] = [];
  for (const path of lessonFiles) {
    let text = readFileSync(path, 'utf8');
    for (const id of asked) {
      const r = removeLesson(text, batch, id);
      if (r.found) {
        text = r.text;
        dropped.push(id);
      }
    }
    writeFileSync(path, text);
    git('add', path);
  }
  if (!dropped.length) return [];
  dropped.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  git('commit', '-m', `Consolidation ${batch}: drop ${dropped.join(', ')} (the Project Manager's answer)`);
  git('push', `https://x-access-token:${token}@github.com/${repo}.git`, `HEAD:refs/heads/${pull.head.ref}`);
  await post(`/pulls/${pull.number}`, { body: bodyAfterDrops(pull.body ?? '', dropped) }, 'PATCH');
  return dropped;
}

async function drops() {
  const c = event.comment as { user: { login: string }; body: string };
  // #865: the record of a Reject pressed in #web-pm drops too; #1131: only chesamel-records writes one.
  const slack = c.user?.login === RECORDS_LOGIN && event.sender?.login === RECORDS_LOGIN;
  if (!slack && (c.user?.login !== PROJECT_MANAGER || event.sender?.login !== PROJECT_MANAGER)) return console.log('Not the Project Manager’s own comment, nor a Reject recorded from #web-pm');
  const pull = await lessonPr(event.issue.number);
  if (!pull) return;
  const ids = slack ? slackRejects([c], batchOf(pull.body) ?? '') : dropsOf(c.body);
  if (!ids.length) return console.log(slack ? 'The comment is no Reject from #web-pm' : 'The comment names no Lesson to drop');
  const dropped = await applyDrops(pull);
  const missing = ids.filter((id) => !dropped.includes(id));
  await comment(
    pull.number,
    [
      dropped.length ? `Dropped ${dropped.join(', ')}. Once every Lesson has an answer in #web-pm (or a drop), it merges by itself (ADR-0018 decision 5, #1048); your approval here still works too.` : '',
      missing.length ? `Already gone, so nothing to drop for: ${missing.join(', ')} (dropped by an earlier comment, deleted in the diff, or no such Lesson).` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
  // #1048: a drop may be the last answer (`Drop L2` typed here, or a Reject from #web-pm): auto-merge goes on.
  const body = dropped.length ? bodyAfterDrops(pull.body ?? '', dropped) : pull.body;
  const answers = lessonAnswers(await all<{ user: { login: string } | null; body: string | null }>(`/issues/${pull.number}/comments`, 1000), batchOf(pull.body) ?? '');
  if (everyLessonAnswered(lessonsOf(body), answers)) console.log(await turnOnLessonAutoMerge(pull.number));
}

async function approval() {
  const number = (event.workflow_run as { pull_requests?: { number: number }[] }).pull_requests?.[0]?.number;
  if (!number) return console.log('The relay run names no pull request');
  const pull = await lessonPr(number);
  if (!pull) return;
  // A drop whose run was replaced in the queue is applied first; its push voids the approval.
  const late = await applyDrops(pull);
  if (late.length) {
    await comment(number, `@${PROJECT_MANAGER}, dropped ${late.join(', ')} from your comments before turning on auto-merge. That push voids your approval, so approve again.`);
    return console.log(`Applied late drops ${late.join(', ')}; approval voided`);
  }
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
  const result = await mergeOnApproval({
    enableAutoMerge: async () =>
      (
        await post<{ errors?: { message: string }[] }>('https://api.github.com/graphql', {
          query: 'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }',
          variables: { id: pull.node_id },
        })
      ).errors ?? [],
    // Already clean (#186): re-read that the pull request is still open (#242) and the Project Manager's latest review still approves the current head.
    reread: async () => {
      const now = await api<Pull & { merged?: boolean }>(`/pulls/${number}`);
      return { head: now.head.sha, state: now.state, merged: now.merged, reviews: await all<Review>(`/pulls/${number}/reviews`, 500) };
    },
    squash: async (head) => {
      await post(`/pulls/${number}/merge`, { merge_method: 'squash', sha: head }, 'PUT');
    },
  });
  if (result.outcome === 'refused') {
    // Like the Developer's Report job: a notice, never a red run. The Project Manager merges by hand.
    console.log(`::notice::Auto-merge couldn't be turned on: ${result.why}`);
    await comment(number, `@${PROJECT_MANAGER}, approved, but auto-merge couldn't be turned on (${result.why}). Merge it by hand (squash) once every required check is green.`);
    return;
  }
  // Merged by hand or closed in the gap (#242): nothing to do, and no comment.
  if (result.outcome === 'not-open') return console.log(`#${number} is already ${result.state}: nothing to merge`);
  if (result.outcome === 'not-approved') return console.log(`Already clean, but the Project Manager's latest review no longer approves ${result.head.slice(0, 7)}: not merged`);
  if (result.outcome === 'merged') {
    await comment(number, 'Approved by the Project Manager with every required check already green, so it is merged (squash). The Lessons take effect from the next ticket each Role works.');
    return console.log(`Merged #${number} (squash) at ${result.head.slice(0, 7)}: auto-merge was refused as already clean`);
  }
  await comment(number, 'Approved by the Project Manager: auto-merge (squash) is on, so this merges once every required check is green. The Lessons take effect from the next ticket each Role works.');
  console.log(`Auto-merge on for #${number}`);
}

if (eventName === 'issue_comment') await drops();
else if (eventName === 'workflow_run') await approval();
else console.log(`Nothing to do for ${eventName}`);
