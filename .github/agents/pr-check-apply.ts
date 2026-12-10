// The apply job of role-coordinator.yml in mode `pr-check` (#950, part (a) of
// #19; Q1 on #19, Q1 and Q2 on #950). It never runs the model's output: it
// reads it as data, validates it (coordinator-rules.ts parseOutput), and then,
// for the pull request the work job checked (`HEAD`, its Preview `PREVIEW`):
//
// - match: marks the pull request (`<!-- slack-preview: <sha> -->`), then
//   posts its Preview in the Slack request's thread with Approve and Needs
//   changes (slack-approval.ts previewMessage). The `Policy check` waits for
//   the Requester's Approve on that head (.github/policy/slack-approved.ts);
// - mismatch: sends it back to its ticket's Role, a marked comment on the pull
//   request that the fix run reads (context.ts) and diary.yml records in that
//   Role's Diary (Q2 on #950), then the `fix` output, which this workflow's
//   `fix-round` job starts. The third mismatch adds `needs-human` to the
//   ticket and the pull request instead and tells the thread (Q1 on #950: its
//   own cap, MAX_PR_SEND_BACKS; the Project Manager's restart allows one more).
// - a head that moved since the check: nothing, the new head gets its own.
//
// #322, #569, #739: the usage limit and GitHub's API limit wait, as every
// Coordinator mode does. A cap, a failed run, a refused Required step, a
// `blocked` answer or one that doesn't validate adds `needs-human` to the
// ticket and the pull request. No slot to free: a Coordinator run never takes one.
//
//   GITHUB_TOKEN=… SLACK_BOT_TOKEN=… TICKET=<pull request> HEAD=<sha> PREVIEW=<url> … node .github/agents/pr-check-apply.ts

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { NEEDS_HUMAN, PROJECT_MANAGER, prRole, roleWorkflow, ticketOf, whichCap } from './engine.ts';
import { postToSlack } from './slack.ts';
import { parseChannels, parseRequest } from './slack-intake.ts';
import { pmChannelOf, pmListOf, postPmItem } from './slack-pm.ts';
import { replaceOlder } from './slack-pm-buttons.ts';
import { COORDINATOR_TIMEOUT_MINUTES, parseOutput } from './coordinator-rules.ts';
import { MAX_PR_SEND_BACKS, PREVIEW_REPLY, PR_MARK, SEND_BACK_PREFIX, isSlackRequest, prSendBackAllowed, previewMessage, quietText, sendBackComment } from './slack-approval.ts';
import { changeOf, pmWait, strictOf } from './slack-approved.ts';
import { pmOnly, type ChangedFile } from '../policy/policy.ts';
import { decode, render } from './run-summary.ts';
import { blockedAnswerText, blockedReason } from './required-steps.ts';
import { waitForApiLimit, waitForLimit, waitsSoFar } from './usage-limit-github.ts';
import { MODEL_JOBS } from './usage-limit.ts';
import { HttpError, all, api, labels, post, type Issue } from './github.ts';

const env = (k: string) => process.env[k] ?? '';
const pr = Number(env('TICKET'));
const run = env('RUN_URL');
const head = env('HEAD');
const preview = env('PREVIEW');
if (!pr || env('MODE') !== 'pr-check') throw new Error('TICKET (the pull request) and MODE pr-check are required');

const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });
const summary = render(decode(process.env.SUMMARY));
const blocked = decode(process.env.SUMMARY)?.blocked ?? [];
const who = `The Coordinator's check of pull request #${pr}`;

const pull = await api<{ state: string; body: string | null; head: { sha: string; ref: string } }>(`/pulls/${pr}`);
const ticket = ticketOf(pull.body, pull.head.ref);

/** needs-human on the ticket and the pull request, and why, @mentioning the Project Manager. */
async function stop(why: string) {
  for (const n of [ticket, pr]) if (n) await post(`/issues/${n}/labels`, { labels: [NEEDS_HUMAN] });
  await comment(
    pr,
    `${PR_MARK.stopped}\n@${PROJECT_MANAGER}, ${who.charAt(0).toLowerCase()}${who.slice(1)} stopped: ${why}\n\n${summary ? `${summary}\n\n` : ''}Run: ${run}\n\nTake \`${NEEDS_HUMAN}\` off the ticket, or comment there, to run its Role again; its next green \`Agent review\` checks it again.`,
  );
  console.log(`#${pr} stopped: ${why}`);
}

async function main() {
  const capHit = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), COORDINATOR_TIMEOUT_MINUTES);
  const limit = await waitForLimit({ finalMessage: decode(process.env.SUMMARY)?.finalMessage, waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: pr, mode: 'pr-check', who, commentOn: [pr], run });
  if (limit.do === 'wait') return;
  if (limit.do === 'escalate') return stop(limit.why);
  if (capHit === 'time') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: pr, mode: 'pr-check', who, commentOn: [pr], run, workJob: MODEL_JOBS.coordinator, timeCap: true });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (capHit) return stop(capHit === 'turns' ? 'it hit the turn cap (80, Q62).' : `it hit the time cap (${COORDINATOR_TIMEOUT_MINUTES} minutes, Q62).`);
  if (env('RESULT') === 'failure') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: pr, mode: 'pr-check', who, commentOn: [pr], run, workJob: MODEL_JOBS.coordinator });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (env('RESULT') !== 'success') return stop('it failed before it answered (no green Preview, or the pull request is no Slack request\'s: see the run).');
  // #171: a check that never looked at the Preview never passes.
  if (blocked.length) return stop(blockedReason(blocked));
  const file = env('OUTPUT_FILE');
  if (!file || !existsSync(file)) return stop('it gave no answer.');
  const parsed = parseOutput(readFileSync(file, 'utf8'), 'pr-check', []);
  if (!parsed.ok) return stop(`its answer didn't validate:\n\n${parsed.problems.map((p) => `- ${p}`).join('\n')}`);
  const { action } = parsed.output;
  const text = quietText(parsed.output.summary);
  if (action === 'blocked') return stop(`${quietText(blockedAnswerText(parsed.output.blocked!))}\n\n${text}`);

  // A newer head gets its own `Agent review` and its own check.
  if (pull.state !== 'open' || pull.head.sha !== head) return console.log(`#${pr} is ${pull.state} at ${pull.head.sha.slice(0, 7)}, not the checked ${head.slice(0, 7) || '(none)'}: nothing posted`);
  if (!ticket) return stop('the pull request names no ticket.');
  const issue = await api<Issue>(`/issues/${ticket}`);
  const parent = await api<Issue>(`/issues/${ticket}/parent`).catch((e: HttpError) => {
    if (e.status === 404) return null;
    throw e;
  });
  const record = parent && isSlackRequest({ labels: labels(parent), author: parent.user?.login ?? '' }) ? parseRequest(parent.body) : null;
  if (!parent || !record) return stop(`ticket #${ticket} isn't part of a Slack request.`);

  if (action === 'match') {
    // #951 (Q2 on #19): whose Approve it waits for, as the `Policy check` reads it, told in the thread.
    const change = changeOf(issue.body);
    const files = await all<ChangedFile>(`/pulls/${pr}/files`, 3000);
    const listFiles = files.filter(pmOnly).map((f) => f.filename);
    const waits = { name: record.name, change, pm: pmWait({ change, strict: strictOf(parent.body) }), pmList: listFiles.length > 0 };
    // #1046 (ADR-0018 decision 3): the Project Manager's own press also clears their list.
    const also = [
      ...(waits.pm.needed ? [`the Project Manager's own Approve press in Slack (${waits.pm.kinds.length ? waits.pm.kinds.join(', ') : 'no change kind recorded on its ticket'}, Q2 on #19, #951)`] : []),
      ...(waits.pmList && !waits.pm.needed ? ["the Project Manager's own Approve press in Slack (a path on their list, #1046)"] : []),
    ];
    // The mark first: an Approve press counts only for a head whose Preview was posted.
    await comment(
      pr,
      `${PR_MARK.preview(head)}\nThe Coordinator's check of \`${head.slice(0, 7)}\` matches Slack request #${parent.number}'s confirmed Request Summary and the Requester's words, so its Preview (${preview}) was posted in the request's thread with Approve and Needs changes. This pull request waits in the \`Policy check\` for "Approved in Slack" on this head (ADR-0016 decision 15, #950)${also.length ? `, and also for ${also.join(' and ')}` : ''}.\n\n${text}`,
    );
    try {
      await postToSlack({ channel: record.channel, thread: record.thread, ...previewMessage({ pr, sha: head, url: preview, part: issue.title, waits }) }, env('SLACK_BOT_TOKEN'));
    } catch (e) {
      return stop(`its Preview couldn't be posted in Slack: ${quietText(e instanceof Error ? e.message : String(e))}`);
    }
    // #865 (decision 16): a change that also waits for the Project Manager is put to them in #web-pm,
    // with Approve for their own press, which since #1046 counts for their list too.
    const list = pmListOf(pull.body, listFiles);
    if (waits.pm.needed || list) {
      const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
      const posted = await postPmItem(channels, { kind: 'pr-waiting', number: pr, pr: true, title: issue.title, repo: process.env.GITHUB_REPOSITORY ?? '', approveSha: head, ...(list ? { list } : {}) }, env('SLACK_BOT_TOKEN')).then(
        () => true,
        (e: Error) => (console.log(`::warning::#${pr}: couldn't post in #web-pm: ${e.message}`), false),
      );
      // #1219 (decision 2): the older heads' items lose their Approve once this head's is posted.
      if (posted) for (const line of await replaceOlder({ channel: pmChannelOf(channels)?.id ?? '', number: pr, sha: head, token: env('SLACK_BOT_TOKEN') })) console.log(line);
    }
    return console.log(`#${pr}: match, Preview of ${head.slice(0, 7)} posted in #${parent.number}'s thread`);
  }

  // Q1 on #950: its own cap, counted from chesamel-bot's marked comments on the pull request.
  const bot = (await all<{ user: { login: string } | null; body: string }>(`/issues/${pr}/comments`, 1000)).filter((c) => c.user?.login === 'chesamel-bot[bot]').map((c) => c.body);
  if (!prSendBackAllowed(bot)) {
    for (const n of [ticket, pr]) await post(`/issues/${n}/labels`, { labels: [NEEDS_HUMAN] });
    await comment(
      pr,
      `${PR_MARK.sendBackCap}\n@${PROJECT_MANAGER}, the Coordinator's check of \`${head.slice(0, 7)}\` still doesn't match Slack request #${parent.number} after ${MAX_PR_SEND_BACKS} send-backs, so nothing more is sent back (Q1 on #950).\n\n${text}\n\nRun: ${run}\n\nTake \`${NEEDS_HUMAN}\` off the ticket, or comment there, to run its Role once more; a mismatch then sends it back one more time.`,
    );
    try {
      await postToSlack({ channel: record.channel, thread: record.thread, text: PREVIEW_REPLY.toPm }, env('SLACK_BOT_TOKEN'));
    } catch (e) {
      console.log(`::warning::#${pr}: couldn't tell the thread: ${e instanceof Error ? e.message : String(e)}`);
    }
    return console.log(`#${pr}: mismatch at the cap`);
  }
  const role = prRole(labels(issue));
  if (!role) return stop(`ticket #${ticket} has no \`role:\` label for a Role that opens pull requests, so it can't be sent back.`);
  const n = bot.filter((b) => b.startsWith(SEND_BACK_PREFIX)).length + 1;
  await comment(pr, sendBackComment({ sha: head, request: parent.number, ticket, n, summary: parsed.output.summary }));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `fix=${roleWorkflow(role)} ${ticket}\n`);
  console.log(`#${pr}: mismatch, sent back to ${role} (#${ticket}), ${n} of ${MAX_PR_SEND_BACKS}`);
}

await main();
