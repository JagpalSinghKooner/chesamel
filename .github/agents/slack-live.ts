// "It's live" (#953, part (d) of #19; Q4 on #19): production-check.yml's
// `live` job, after the check loaded every page on production for main's
// commit SHA (a push run, not superseded, #292). For each merged pull request
// among main's LIVE_LOOKBACK newest commits up to SHA (slack-approval.ts
// liveCandidates(): the merge commit itself, or one a newer merge's check now
// holds when its own run was superseded) whose ticket is a Role ticket of a
// Slack request chesamel-bot wrote, and which hasn't been told yet:
//
// - the record first, on the pull request (`<!-- slack-live: <merge sha> -->`,
//   liveComment()), so a failed Slack call never posts twice;
// - then "It's live: <part> is now on the website" in the request's thread.
//
// Once per pull request. A Slack error is a warning, never a failure.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SHA=… RUN_URL=… SLACK_BOT_TOKEN=… node .github/agents/slack-live.ts

import { appendFileSync } from 'node:fs';
import { ticketOf } from './engine.ts';
import { postToSlack } from './slack.ts';
import { parseRequest } from './slack-intake.ts';
import { isSlackRequest, liveCandidates, liveComment, liveText, toldLive } from './slack-approval.ts';
import { PRODUCTION_URL, actsOnProduction } from './production-rules.ts';
import { HttpError, all, api, labels, post, type Issue } from './github.ts';
import { postLiveItem, tellUndone } from './slack-undo-run.ts';

const sha = process.env.SHA ?? '';
const run = process.env.RUN_URL ?? '';
if (!/^[0-9a-f]{40}$/.test(sha) || !run) throw new Error('SHA (main’s checked commit) and RUN_URL are required');
const slackToken = process.env.SLACK_BOT_TOKEN ?? '';
const lines: string[] = [];
const say = (s: string) => {
  console.log(s);
  lines.push(`- ${s}`);
};

type Pull = { number: number; title: string; body: string | null; merged_at: string | null; merge_commit_sha: string | null; head: { ref: string } };

async function main() {
  // #256: only the check after a merge acts; production-check.yml asks the same.
  if (!actsOnProduction(process.env.GITHUB_EVENT_NAME)) return say(`A ${process.env.GITHUB_EVENT_NAME} run only reports: nothing posted`);
  const commits = (await api<{ sha: string }[]>(`/commits?sha=${sha}&per_page=10`)).map((c) => c.sha);
  const pullsOf: Record<string, Pull[]> = {};
  for (const c of commits) pullsOf[c] = await api<Pull[]>(`/commits/${c}/pulls`).catch(() => []);
  for (const { sha: merged, pr } of liveCandidates(commits, pullsOf)) {
    const pull = pullsOf[merged].find((x) => x.number === pr)!;
    const ticket = ticketOf(pull.body, pull.head.ref);
    if (!ticket) continue;
    const parent = await api<Issue>(`/issues/${ticket}/parent`).catch((e: HttpError) => {
      if (e.status === 404) return null;
      throw e;
    });
    const record = parent && isSlackRequest({ labels: labels(parent), author: parent.user?.login ?? '' }) ? parseRequest(parent.body) : null;
    if (!parent) {
      // #970: an undo's ticket has no parent; its merge tells its Undo thread in #web-pm.
      const undone = await tellUndone({ pull, sha: merged, checked: sha, run });
      if (undone) say(undone);
      continue;
    }
    if (!record) continue;
    const comments = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${pr}/comments`, 1000);
    if (toldLive(comments)) continue;
    const issue = await api<Issue>(`/issues/${ticket}`);
    await post(`/issues/${pr}/comments`, { body: liveComment({ sha: merged, checked: sha, request: parent.number, run }) });
    try {
      await postToSlack({ channel: record.channel, thread: record.thread, text: liveText(issue.title, PRODUCTION_URL) }, slackToken);
    } catch (e) {
      console.log(`::warning::#${pr}: "It's live" couldn't be posted in Slack: ${(e as Error).message}`);
    }
    // #970: and the It's live item in #web-pm, with Undo.
    await postLiveItem({ pr, sha: merged, title: issue.title, request: parent.number });
    say(`#${pr} (ticket #${ticket}, Slack request #${parent.number}): told its thread it's live, merged as ${merged.slice(0, 7)}`);
  }
}

await main();
const summary = `## It's live in Slack (#953)\n\nProduction passed on \`${sha.slice(0, 7)}\`.\n\n${lines.length ? lines.join('\n') : 'No Slack request\'s pull request to tell.'}\n`;
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
