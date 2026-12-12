// pause.yml's script (#1165, ADR-0019 decision 9): pause is a freeze, and
// only the Project Manager resumes. The rules are in pause-rules.ts. Runs with
// chesamel-bot's token (GITHUB_TOKEN) from main's checkout, never a model.
//
// - MODE=guard, on the `issues` event (GITHUB_EVENT_PATH): puts back an
//   unlabel or close of a `paused` issue that wasn't the Project Manager's
//   (chesamel-bot's close included, unless chesamel-records' record of their
//   #web-pm "resume" is on the issue, newer than the pause, #1240), commenting on the issue and posting in #web-pm; on a resume that leaves
//   nothing paused, posts in #web-pm naming who and which run (RUN_URL).
// - MODE=freeze, from GitHub's state, not the event: while paused, marks
//   (PAUSED_AUTO_MERGE) and turns off auto-merge on every open pull request
//   that has it; once nothing is paused, turns it back on where it marked it,
//   naming in #web-pm any it didn't.
//
// A Slack error, or no SLACK_BOT_TOKEN, is a warning: the GitHub write is made
// first and the job stays green. A GitHub write that fails fails the job.
//
//   MODE=guard GITHUB_TOKEN=… GITHUB_REPOSITORY=o/r GITHUB_EVENT_PATH=event.json RUN_URL=… SLACK_BOT_TOKEN=… node .github/agents/pause-run.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { PAUSED, pausedBy } from './engine.ts';
import { HttpError, all, api, post, removeLabel, repo, type Issue } from './github.ts';
import { PAUSED_AUTO_MERGE, freezePlan, needsResumeRecord, notRearmedMessage, pauseStep, putBackComment, putBackMessage, rearmPlan, resumedMessage, type PauseEvent, type PausePull } from './pause-rules.ts';
import { resumeRecordProblem, type PauseIssueEvent } from './slack-pm-close-pause.ts';
import { pmChannelOf } from './slack-pm.ts';
import { parseChannels } from './slack-intake.ts';
import { postToSlack } from './slack.ts';

const env = (k: string) => process.env[k] ?? '';
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
};
const run = env('RUN_URL');

/** One top-level message in #web-pm; never throws. */
async function tellPm(text: string) {
  const token = env('SLACK_BOT_TOKEN');
  if (!token) return summary('::warning::#web-pm: no SLACK_BOT_TOKEN, so this is on GitHub only.');
  try {
    const channel = pmChannelOf(parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
    if (!channel) throw new Error('channels.json has no project-manager channel (#web-pm)');
    await postToSlack({ channel: channel.id, text }, token);
    summary('#web-pm: posted.');
  } catch (e) {
    summary(`::warning::#web-pm: couldn't post: ${(e as Error).message}`);
  }
}

const openPaused = async () => (await all<Issue>(`/issues?state=open&labels=${PAUSED}`, 300)).filter((i) => !i.pull_request);

async function guard() {
  const event = JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8')) as { action: string; sender?: { login: string }; label?: { name: string } | null; issue: PauseEvent['issue'] & { created_at?: string } };
  const e: PauseEvent = { action: event.action, sender: event.sender?.login ?? '', label: event.label ?? null, issue: event.issue };
  // #1240: chesamel-bot's close counts only with chesamel-records' record of the Project Manager's "resume", newer than the pause.
  const record = needsResumeRecord(e)
    ? resumeRecordProblem(
        { number: e.issue.number, created_at: event.issue.created_at },
        await all<PauseIssueEvent>(`/issues/${e.issue.number}/events`, 5000),
        await all<{ user: { login: string } | null; body: string | null; created_at: string }>(`/issues/${e.issue.number}/comments`, 1000),
      )
    : undefined;
  const step = pauseStep(e, record);
  if (step.do === 'none' || step.do === 'pause') return summary(step.do === 'pause' ? `#${step.issue} pauses the team: the freeze job turns auto-merge off.` : 'Not a pause or resume: nothing to guard.');
  if (step.do === 'put-back') {
    if (step.how === 'unlabel') await post(`/issues/${step.issue}/labels`, { labels: [PAUSED] });
    else await post(`/issues/${step.issue}`, { state: 'open' }, 'PATCH');
    await post(`/issues/${step.issue}/comments`, { body: putBackComment(step) });
    summary(`Put back: ${step.who}'s ${step.how} of #${step.issue} wasn't the Project Manager's${step.why ? `: ${step.why}` : ''}.`);
    return tellPm(putBackMessage({ ...step, repo, run }));
  }
  const still = pausedBy(await openPaused());
  if (still) return summary(`${step.who}'s ${step.how} of #${step.issue} counts, but #${still} still pauses the team: no resume yet.`);
  summary(`Resumed by ${step.who} (${step.how} of #${step.issue}).`);
  await tellPm(resumedMessage({ ...step, repo, run }));
}

async function graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await api<{ data: T; errors?: { message: string }[] }>('https://api.github.com/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.message).join('; '));
  return res.data;
}

const [owner, name] = repo.split('/');
type Node = { id: string; number: number; headRefName: string; autoMergeRequest: { enabledAt: string | null } | null; labels: { nodes: { name: string }[] }; files: { nodes: { path: string }[] } | null };

/** Every open pull request, with its auto-merge, labels and files (the first 100). */
async function openPulls(): Promise<(PausePull & { id: string; branch: string })[]> {
  const out: (PausePull & { id: string; branch: string })[] = [];
  let after: string | null = null;
  for (let page = 0; page < 10; page++) {
    const data: { repository: { pullRequests: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } } } = await graphql(
      'query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:50,after:$after){pageInfo{hasNextPage endCursor} nodes{id number headRefName autoMergeRequest{enabledAt} labels(first:50){nodes{name}} files(first:100){nodes{path}}}}}}',
      { owner, name, after },
    );
    const prs = data.repository.pullRequests;
    for (const p of prs.nodes)
      out.push({ id: p.id, number: p.number, branch: p.headRefName, autoMerge: !!p.autoMergeRequest, labels: p.labels.nodes.map((l) => l.name), ticketLabels: [], files: (p.files?.nodes ?? []).map((f) => f.path) });
    if (!prs.pageInfo.hasNextPage) break;
    after = prs.pageInfo.endCursor;
  }
  return out;
}

async function freeze() {
  const paused = pausedBy(await openPaused());
  const pulls = await openPulls();
  const id = new Map(pulls.map((p) => [p.number, p.id]));
  const failed: string[] = [];
  if (paused) {
    const plan = freezePlan(pulls);
    if (plan.mark.length)
      await post('/labels', { name: PAUSED_AUTO_MERGE, color: 'fbca04', description: 'Auto-merge turned off by a pause; resume turns it back on (#1165)' }).catch((e: HttpError) => {
        if (e.status !== 422) throw e; // it exists
      });
    // Marked first, so a pull request whose auto-merge went off is always found again at resume.
    for (const n of plan.mark) await post(`/issues/${n}/labels`, { labels: [PAUSED_AUTO_MERGE] });
    for (const n of plan.disable) {
      try {
        await graphql('mutation($id:ID!){disablePullRequestAutoMerge(input:{pullRequestId:$id}){pullRequest{number}}}', { id: id.get(n) });
        console.log(`Auto-merge off for #${n}`);
      } catch (e) {
        console.log(`::error::Auto-merge still on for #${n}: ${(e as Error).message}`);
        failed.push(`#${n}`);
      }
    }
    summary(`Paused by #${paused}: auto-merge off on ${plan.disable.length ? plan.disable.map((n) => `#${n}`).join(', ') : 'no open pull request (none had it on)'}.`);
    if (failed.length) throw new Error(`Couldn't turn auto-merge off for ${failed.join(', ')}`);
    return;
  }
  // Resumed: each marked pull request's ticket labels, for the stop-label check.
  // A branch whose number isn't an issue (404) has a ticket with no labels, so
  // one odd branch never stops the rest being turned back on.
  for (const p of pulls) {
    const t = p.labels.includes(PAUSED_AUTO_MERGE) ? p.branch.match(/^(\d+)-/) : null;
    if (t)
      p.ticketLabels = await api<Issue>(`/issues/${t[1]}`).then(
        (i) => i.labels.map((l) => l.name),
        (e: HttpError) => {
          if (e.status !== 404) throw e;
          console.log(`#${p.number}'s branch names #${t[1]}, which isn't an issue: read as a ticket with no labels.`);
          return [];
        },
      );
  }
  const plan = rearmPlan(pulls);
  const skipped = [...plan.skipped];
  for (const n of plan.rearm) {
    try {
      await graphql('mutation($id:ID!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:SQUASH}){pullRequest{number}}}', { id: id.get(n) });
      console.log(`Auto-merge back on for #${n}`);
    } catch (e) {
      console.log(`::warning::Couldn't turn auto-merge back on for #${n}: ${(e as Error).message}`);
      skipped.push({ number: n, why: 'GitHub refused to turn it on (the run says why)' });
    }
  }
  for (const n of plan.unmark) await removeLabel(n, PAUSED_AUTO_MERGE);
  summary(`Not paused: auto-merge back on for ${plan.rearm.filter((n) => !skipped.some((s) => s.number === n)).map((n) => `#${n}`).join(', ') || 'no pull request'}.`);
  if (skipped.length) await tellPm(notRearmedMessage(skipped, repo, run));
}

const mode = env('MODE');
if (mode === 'guard') await guard();
else if (mode === 'freeze') await freeze();
else throw new Error('MODE must be guard or freeze');
