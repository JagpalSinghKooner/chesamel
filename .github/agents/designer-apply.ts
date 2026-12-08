// The apply job of .github/workflows/role-designer.yml (#81, decision 41). The
// only Designer job holding a write token. It never runs the model's output:
// it reads it as data, validates it (designer-rules.ts), and then:
//
// - ask: `needs-info` on the ticket and the question, @mentioning the
//   Project Manager, whose answer restarts it; the slot is freed. The comment
//   opens with its audience (#176, audience.ts);
// - brief: pushes live's screenshots to the `screenshots` branch in one
//   commit, posts the `## Design Brief` as the handoff on the Designer's
//   ticket and each open ticket it blocks, removes `in-progress`, closes the
//   ticket (and a split parent with its last child, firing `request-done`,
//   as after-merge.ts does for a pull request), and fires `freed` so the
//   dispatcher starts the next frontier ticket (Q76).
//
// #230: the Brief's `### Follow-ups` are opened as sub-issues before the Brief
// is posted and the ticket closes (follow-ups-github.ts), so a parent never
// closes before they exist. A missing section counts as none; a list that
// doesn't read, or opens more than 5 tickets, doesn't hold the Brief up: it
// goes on a `needs-human` sub-issue instead (decided 3 Dec 2026).
//
// #272: the Brief's comment marker names the ticket, never the run, so a
// restarted apply finds the Brief it posted (either marker) and posts it once.
//
// #322: a run that ended on the Claude usage limit waits for the reset and
// runs again (usage-limit-github.ts): no `needs-human`, the slot kept.
// A cap hit, a failed run or output that doesn't validate adds `needs-human`
// and frees the slot. So does a Required step (`## Required steps` in
// run-designer.md) whose command was refused and never ran afterwards, even
// when the answer is a Brief (#171 Q2): no Brief is posted from such a run.
// And so does a `blocked` answer (#171 Q5), the Designer saying it couldn't do
// a Required step (a script error, live that won't load): no Brief, no
// screenshots, the error quoted with markers and @mentions neutralised.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { waitForApiLimit, waitForLimit, waitsSoFar } from './usage-limit-github.ts';
import { MODEL_JOBS } from './usage-limit.ts';
import { BOT, IN_PROGRESS, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, whichCap } from './engine.ts';
import { decode, render } from './run-summary.ts';
import { blockedAnswerText, blockedReason } from './required-steps.ts';
import { quietAllMentions, quietMentions } from './coordinator-rules.ts';
import {
  DESIGNER_TIMEOUT_MINUTES,
  MAX_SCREENSHOT_BYTES,
  SCREENSHOTS_BRANCH,
  SKIP_PAGES,
  briefComment,
  briefTicketMark,
  hasBrief,
  isPng,
  parseOutput,
  shotPath,
  shotUrl,
} from './designer-rules.ts';
import { askHead } from './audience-github.ts';
import { QUESTION_END } from './audience.ts';
import { checkFollowUps, flagBriefFollowUps, openItems } from './follow-ups-github.ts';
import { closeSplitParent, requestDone } from './parent-close.ts';
import { HttpError, all, api, dispatch, post, removeLabel, repo, type Issue } from './github.ts';

const env = (k: string) => process.env[k] ?? '';
const ticket = Number(env('TICKET'));
const run = env('RUN_URL');
const runId = env('RUN_ID');
const shotsDir = env('SHOTS_DIR');
const server = env('GITHUB_SERVER_URL') || 'https://github.com';
if (!ticket || !/^\d+$/.test(runId)) throw new Error('TICKET and RUN_ID are required');

const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });

async function freeSlot(why: string) {
  await removeLabel(ticket, IN_PROGRESS);
  await dispatch({ kind: 'freed', ticket, actor: BOT, message: why });
}

// #156: why the run ended, quoted in a stop comment.
const summary = render(decode(process.env.SUMMARY));
// #171 Q2: Required steps the run was refused and never did.
const blocked = decode(process.env.SUMMARY)?.blocked ?? [];

async function stop(why: string) {
  await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
  await comment(ticket, `@${PROJECT_MANAGER}, the Designer's run on #${ticket} stopped: ${why}\n\n${summary ? `${summary}\n\n` : ''}Run: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to run it again from the latest \`main\`.`);
  await freeSlot(`#${ticket} stopped: needs-human`);
  console.log(`#${ticket} stopped: ${why}`);
}

/** The `screenshots` branch's head, created the first time as an orphan with a README, so no Preview of `main` builds. */
async function branchHead(): Promise<string> {
  try {
    return (await api<{ object: { sha: string } }>(`/git/ref/heads/${SCREENSHOTS_BRANCH}`)).object.sha;
  } catch (e) {
    if ((e as HttpError).status !== 404) throw e;
  }
  const readme = "# Screenshots\n\nLive chesamel.com's screenshots for the Designer's Design Briefs (#81), one folder per ticket and run. Written only by `role-designer.yml`'s apply job.\n";
  const tree = await post<{ sha: string }>('/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: readme }] });
  const commit = await post<{ sha: string }>('/git/commits', { message: `Start the screenshots branch (#81) ${SKIP_PAGES}`, tree: tree.sha, parents: [] });
  await post('/git/refs', { ref: `refs/heads/${SCREENSHOTS_BRANCH}`, sha: commit.sha }).catch((err: HttpError) => {
    if (err.status !== 422) throw err; // another run created it first
  });
  return (await api<{ object: { sha: string } }>(`/git/ref/heads/${SCREENSHOTS_BRANCH}`)).object.sha;
}

/** Pushes the files in one commit; retries when another run moved the branch at the same moment. */
async function pushShots(files: { path: string; bytes: Buffer }[]) {
  const blobs = [];
  for (const f of files) {
    const blob = await post<{ sha: string }>('/git/blobs', { content: f.bytes.toString('base64'), encoding: 'base64' });
    blobs.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (let attempt = 1; ; attempt++) {
    const head = await branchHead();
    const base = await api<{ tree: { sha: string } }>(`/git/commits/${head}`);
    const tree = await post<{ sha: string }>('/git/trees', { base_tree: base.tree.sha, tree: blobs });
    const commit = await post<{ sha: string }>('/git/commits', { message: `Design Brief screenshots for #${ticket} ${SKIP_PAGES}`, tree: tree.sha, parents: [head] });
    try {
      await post(`/git/refs/heads/${SCREENSHOTS_BRANCH}`, { sha: commit.sha }, 'PATCH');
      return console.log(`Pushed ${files.length} screenshots to ${SCREENSHOTS_BRANCH}`);
    } catch (err) {
      if (attempt >= 5 || (err as HttpError).status !== 422) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

/** #272: keyed on the Designer ticket, so a restarted run (a new run ID) never posts the Brief twice; one posted with the old run-keyed marker counts too. */
async function postBriefOnce(n: number, body: string) {
  const comments = await all<{ body: string; user: { login: string } | null }>(`/issues/${n}/comments`, 1000);
  if (hasBrief(comments, ticket, BOT)) return console.log(`#${n} already has the Brief`);
  await comment(n, `${briefTicketMark(ticket)}\n${body}`);
  console.log(`Posted the Brief on #${n}`);
}

/** Decision 40: a split parent closes with its last child, which starts the Coordinator's whole-request check. */
async function closeParent() {
  const parent = await closeSplitParent({ api, post, all }, ticket);
  if (parent) await dispatch(requestDone(parent, ticket));
}

async function main() {
  // #322: the usage limit first, whatever else the run's result says.
  const limit = await waitForLimit({ finalMessage: decode(process.env.SUMMARY)?.finalMessage, waits: waitsSoFar(env('WAITS')), workflow: 'role-designer.yml', subject: ticket, mode: 'build', who: `The Designer's run on #${ticket}`, commentOn: [ticket], run });
  if (limit.do === 'wait') return;
  if (limit.do === 'escalate') return stop(limit.why);
  const capHit = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), DESIGNER_TIMEOUT_MINUTES);
  // #739: a time cap that cut off github.ts's wait for GitHub's API reset waits as the API limit.
  if (capHit === 'time') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-designer.yml', subject: ticket, mode: 'build', who: `The Designer's run on #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.designer, timeCap: true });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (capHit) return stop(capHit === 'turns' ? 'it hit the turn cap (80, Q75).' : `it hit the time cap (${DESIGNER_TIMEOUT_MINUTES} minutes, Q75).`);
  // #569: a work job that failed on GitHub's API limit waits as a builder's does (#435).
  if (env('RESULT') === 'failure') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-designer.yml', subject: ticket, mode: 'build', who: `The Designer's run on #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.designer });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (env('RESULT') !== 'success') return stop('it failed before it answered.');
  if (blocked.length) return stop(blockedReason(blocked));
  const file = env('OUTPUT_FILE');
  if (!file || !existsSync(file)) return stop('it gave no answer.');

  const parsed = parseOutput(readFileSync(file, 'utf8'));
  if (!parsed.ok) return stop(`its answer didn't validate:\n\n${parsed.problems.map((p) => `- ${p}`).join('\n')}`);
  const { action, summary, brief, screenshots, audience } = parsed.output;

  // #171 Q5: never a Brief resting on a step that couldn't run.
  // The model's words can't forge a marker (a posted Brief) or @mention anyone.
  const safe = (t: string) => quietAllMentions(t).replace(/<!--/g, '&lt;!--');
  if (parsed.output.blocked) return stop(`${safe(blockedAnswerText(parsed.output.blocked))}\n\n${safe(summary.trim())}`);

  if (action === 'ask') {
    // #176: the comment opens with its audience; on a GitHub Change Request the Project Manager answers both.
    // #936: a Requester question comes first, ended by QUESTION_END, so a Slack request's thread is asked only that.
    const { decision, head } = await askHead(ticket, audience, summary.trim());
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_INFO] });
    if (decision.audience === 'requester')
      await comment(
        ticket,
        `${head}\n\n${quietMentions(summary.trim())}\n\n${QUESTION_END}\n@${PROJECT_MANAGER}, a question for the Requester before the Design Brief. On a Slack request it is asked in the request's thread, and their reply there restarts the Designer (#936); otherwise answer here from your own account, which restarts it too.`,
      );
    else await comment(ticket, `${head}\n\n@${PROJECT_MANAGER}, a question before the Design Brief:\n\n${quietMentions(summary.trim())}\n\nAnswer here from your own account; that restarts the Designer.`);
    await freeSlot(`#${ticket} asked: needs-info`);
    return console.log(`#${ticket}: asked`);
  }

  // #230: a missing list counts as none; a broken or over-cap list doesn't hold the Brief up (PM, 3 Dec 2026).
  const followUps = checkFollowUps(brief, 3);

  // Every screenshot the answer names must be a PNG shots.mjs wrote in this run.
  const files: { path: string; bytes: Buffer }[] = [];
  for (const s of screenshots) {
    const local = `${shotsDir}/${s.file}`;
    if (!shotsDir || !existsSync(local)) return stop(`its answer names \`${s.file}\`, which \`shots.mjs\` didn't write in this run.`);
    if (statSync(local).size > MAX_SCREENSHOT_BYTES) return stop(`\`${s.file}\` is over ${MAX_SCREENSHOT_BYTES / 1024 / 1024} MB.`);
    const bytes = readFileSync(local);
    if (!isPng(bytes)) return stop(`\`${s.file}\` isn't a PNG.`);
    files.push({ path: shotPath(ticket, runId, s.file), bytes });
  }
  await pushShots(files);

  // #230: follow-ups first, then the Brief, then the close and the parent-close check.
  const origin = { kind: 'brief' as const, ticket, runId, url: run };
  if (followUps.ok) await openItems({ api, post, all }, origin, followUps.items);
  else await flagBriefFollowUps({ api, post, all }, origin, followUps.why, followUps.detail);

  const issue = await api<Issue>(`/issues/${ticket}`);
  const body = briefComment({
    ticket,
    title: issue.title,
    runUrl: run,
    summary: quietMentions(summary),
    brief: quietMentions(brief),
    shots: screenshots.map((s, i) => ({ caption: s.caption, url: shotUrl(server, repo, files[i].path) })),
  });
  const blocks = (await all<Issue>(`/issues/${ticket}/dependencies/blocking`, 200)).filter((b) => b.state === 'open');
  for (const n of [ticket, ...blocks.map((b) => b.number)]) await postBriefOnce(n, body);

  await removeLabel(ticket, IN_PROGRESS);
  if (issue.state === 'open') await post(`/issues/${ticket}`, { state: 'closed', state_reason: 'completed' }, 'PATCH');
  console.log(`Closed #${ticket}`);
  await closeParent();
  await dispatch({ kind: 'freed', ticket, actor: BOT, message: `#${ticket} posted its Design Brief` });
}

await main();
