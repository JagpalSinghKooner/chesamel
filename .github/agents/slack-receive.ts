// dispatcher.yml's `slack` job (#863, #920, #921): one `repository_dispatch` kind
// `slack` from the Worker. Checks who sent it and its shape again
// (slack-rules.ts), records it in the run summary, then (slack-intake.ts):
//
// - a new top-level message in a Request Channel (channels.json) from someone
//   in people.json: opens one `slack-request` issue as chesamel-bot, with the
//   marker, the first name and the words (Q1 on #18), unless that message
//   already has one, and sends kind `request` for it, so the dispatcher's
//   `event` job starts the Coordinator's `intake`. No reply here: the
//   Coordinator's judgement replies (not a request, taken in, or moved);
// - a new top-level message anywhere else (#web-pm, #865): "Received" in its
//   thread, as before;
// - a thread reply or a button click (#921, slack-summary.ts threadStep): on
//   the open request whose thread it is, from its Requester only: Confirm,
//   Change something, Cancel request or a typed "cancel" are done here, with
//   no model; any other reply is copied onto the issue (Q2 on #18), and an
//   answer to the Requester's question, or to Change something, sends kind
//   `slack-restart`, so the Coordinator's intake runs again. Anyone else's,
//   or a thread with no open request, is recorded only (#923 and #924 add
//   stand-ins and others' additions).
// - #922: Confirm also keeps the request's attachments on the `attachments`
//   branch (one over 25 MB gets the thread's link reply), writes them into the
//   request's body, and sends kind `request` again, so the dispatcher starts
//   the Coordinator's `split` of the confirmed Request Summary.
//
//   GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-receive.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, NEEDS_HUMAN, PROJECT_MANAGER, SLACK_REQUEST } from './engine.ts';
import { downloadFile, fileInfo, postToSlack } from './slack.ts';
import { receivedReply, slackPayloadProblem, slackSummary, type SlackPayload } from './slack-rules.ts';
import { filesFailedText, parseChannels, parsePeople, parseRequest, personOf, requestBody, requestTitle, sameMessage, sameThread, slackStep, type RequestRecord } from './slack-intake.ts';
import { REPLY, cancelPlan, cancelledText, parseState, replyComment, threadStep, withState, type IntakeState } from './slack-summary.ts';
import { ATTACHMENTS_BRANCH, SKIP_PAGES, attachmentPlan, attachmentUrl, tooBigText, withAttachments, type KeptAttachments } from './slack-split.ts';
import { HttpError, all, api, dispatch, labels, post, repo, type Issue } from './github.ts';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { client_payload?: unknown; sender?: { login?: string } };
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const slackToken = process.env.SLACK_BOT_TOKEN ?? '';
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });

async function intake(p: SlackPayload): Promise<string> {
  const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
  const person = personOf(people, p.slack.user);
  // The Worker already gave them "Please ask the Project Manager to add you".
  if (!person) return 'nothing: the member is not in people.json';
  const records = await all<Issue>(`/issues?state=all&labels=${SLACK_REQUEST}`, 1000);
  const known = records.find((i) => !i.pull_request && i.user?.login === BOT && sameMessage(parseRequest(i.body), p.slack.channel, p.slack.thread));
  if (known) return `nothing: this message is already #${known.number}`;
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const words = p.message.replace(/\r\n/g, '\n');
  const record = { channel: p.slack.channel, thread: p.slack.thread, user: person.slack, name: person.name, files: p.slack.files, first: { channel: p.slack.channel, thread: p.slack.thread }, words };
  const issue = await post<Issue>('/issues', { title: requestTitle(record), body: requestBody(record, channels), labels: [SLACK_REQUEST] });
  await dispatch({ kind: 'request', ticket: issue.number, actor: BOT, message: `#${issue.number}: a Slack request (#920)` });
  return `opened #${issue.number} (\`${SLACK_REQUEST}\`) and asked for the Coordinator's intake`;
}

/** #921: a thread reply or a button click, on the open request whose thread it is. */
async function thread(p: SlackPayload): Promise<string> {
  const open = await all<Issue>(`/issues?state=open&labels=${SLACK_REQUEST}`, 1000);
  const issue = open.find((i) => !i.pull_request && i.user?.login === BOT && sameThread(parseRequest(i.body), p.slack.channel, p.slack.thread));
  if (!issue) return 'recorded only: no open Slack request lives in this thread';
  const record = parseRequest(issue.body)!;
  // Q1 on #18: a record counts only for someone in people.json.
  if (!personOf(parsePeople(readFileSync('.github/policy/people.json', 'utf8')), record.user)) return `recorded only: #${issue.number}'s Requester isn't in people.json`;
  const state = parseState(issue.body);
  const step = threadStep({ issue: issue.number, open: true, requester: record.user, user: p.slack.user, state, labels: labels(issue), text: p.message, action: p.slack.action });
  const here = { channel: record.channel, thread: record.thread };
  const n = issue.number;
  const body = issue.body ?? '';
  switch (step.do) {
    case 'ignore':
      return `recorded only (#${n}): ${step.why}`;
    case 'reply':
      await postToSlack({ ...here, text: step.text }, slackToken);
      return `#${n}: replied "${step.text}"`;
    case 'copy': {
      await comment(n, replyComment(record.name, p.message));
      if (step.reply) await postToSlack({ ...here, text: step.reply }, slackToken);
      if (step.restart) await dispatch({ kind: 'slack-restart', ticket: n, actor: BOT, message: `#${n}: the Requester answered in Slack (#921)` });
      return `#${n}: copied the Requester's reply onto the issue${step.restart ? ' and restarted its intake (slack-restart)' : ''}${step.reply ? `, replied "${step.reply}"` : ''}`;
    }
    case 'confirm': {
      const confirmed = withState(body, { ...state!, stage: 'confirmed', by: record.name });
      await post(`/issues/${n}`, { body: confirmed }, 'PATCH');
      await comment(n, `<!-- slack: confirmed -->\nRequest Summary ${step.n} confirmed by ${record.name} with the Confirm button in Slack (ADR-0016 decisions 19 and 21). It is in this issue's body, and wins where it differs from the original words.`);
      await postToSlack({ ...here, text: REPLY.confirmed }, slackToken);
      // #922: the attachments are kept on the `attachments` branch, then the Coordinator splits it.
      const kept = await keepAttachments(n, record.files, here);
      await post(`/issues/${n}`, { body: withAttachments(confirmed, kept) }, 'PATCH');
      await dispatch({ kind: 'request', ticket: n, actor: BOT, message: `#${n}: Request Summary confirmed in Slack, split it (#922)` });
      return `#${n}: Request Summary ${step.n} confirmed; attachments kept ${kept.kept.length}, over 25 MB ${kept.tooBig.length}, failed ${kept.failed.length}; asked for the split`;
    }
    case 'change': {
      await post(`/issues/${n}`, { body: withState(body, { ...state!, stage: 'change' }) }, 'PATCH');
      await comment(n, `<!-- slack: change -->\n${record.name} pressed Change something on Request Summary ${step.n}. Their next reply in the thread restarts the Coordinator for a revised summary (ADR-0016 decision 20).`);
      await postToSlack({ ...here, text: REPLY.changeAsk }, slackToken);
      return `#${n}: Change something on Request Summary ${step.n}`;
    }
    case 'cancel':
      return cancel(issue, record, state, here);
  }
}

/**
 * #922 (ADR-0016 decision 12): the request's attachments, copied to the
 * `attachments` branch as `<request number>/<file name>` in one commit. One
 * over 25 MB is refused, and the thread is asked for a link; one that fails
 * is asked for again. The thread's replies are copied onto the request, where
 * its Role tickets' runs read them (#419). Never throws: a failure is listed.
 */
async function keepAttachments(n: number, files: string[], here: { channel: string; thread: string }): Promise<KeptAttachments> {
  const out: KeptAttachments = { kept: [], tooBig: [], failed: [] };
  if (!files.length) return out;
  const infos: { id: string; name: string; size: number; url: string }[] = [];
  for (const f of files) {
    try {
      infos.push(await fileInfo(f, slackToken));
    } catch (e) {
      out.failed.push(f);
      console.log(`::warning::#${n}: couldn't read Slack file ${f}: ${(e as Error).message}`);
    }
  }
  const plan = attachmentPlan(n, infos);
  out.tooBig = plan.tooBig.map((t) => t.name);
  const blobs: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
  const named: { name: string; url: string }[] = [];
  for (const c of plan.copy) {
    try {
      const bytes = await downloadFile(c.url, slackToken);
      const blob = await post<{ sha: string }>('/git/blobs', { content: Buffer.from(bytes).toString('base64'), encoding: 'base64' });
      blobs.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
      named.push({ name: c.name, url: attachmentUrl(process.env.GITHUB_SERVER_URL ?? 'https://github.com', repo, c.path) });
    } catch (e) {
      out.failed.push(c.name);
      console.log(`::warning::#${n}: couldn't copy ${c.name}: ${(e as Error).message}`);
    }
  }
  if (blobs.length) {
    try {
      await pushAttachments(n, blobs);
      out.kept = named;
    } catch (e) {
      out.failed.push(...named.map((k) => k.name));
      console.log(`::warning::#${n}: couldn't push to ${ATTACHMENTS_BRANCH}: ${(e as Error).message}`);
    }
  }
  try {
    if (out.tooBig.length) await postToSlack({ ...here, text: tooBigText(out.tooBig) }, slackToken);
    if (out.failed.length) await postToSlack({ ...here, text: filesFailedText(out.failed.length) }, slackToken);
  } catch (e) {
    console.log(`::warning::#${n}: couldn't reply about the attachments: ${(e as Error).message}`);
  }
  return out;
}

/** The `attachments` branch's head, made the first time as an orphan with a README, so no Preview of `main` builds. */
async function attachmentsHead(): Promise<string> {
  const ref = `/git/ref/heads/${ATTACHMENTS_BRANCH}`;
  try {
    return (await api<{ object: { sha: string } }>(ref)).object.sha;
  } catch (e) {
    if ((e as HttpError).status !== 404) throw e;
  }
  const readme = "# Attachments\n\nSlack requests' attachments, one folder per request (`<request number>/<file name>`, ADR-0016 decision 12, #922). Written only by the dispatcher's `slack` job when a Request Summary is confirmed.\n";
  const tree = await post<{ sha: string }>('/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: readme }] });
  const commit = await post<{ sha: string }>('/git/commits', { message: `Start the attachments branch (#922) ${SKIP_PAGES}`, tree: tree.sha, parents: [] });
  await post('/git/refs', { ref: `refs/heads/${ATTACHMENTS_BRANCH}`, sha: commit.sha }).catch((err: HttpError) => {
    if (err.status !== 422) throw err; // another run made it first
  });
  return (await api<{ object: { sha: string } }>(ref)).object.sha;
}

/** One commit with the request's files; tried again when another run moved the branch at the same moment. */
async function pushAttachments(n: number, blobs: { path: string; mode: '100644'; type: 'blob'; sha: string }[]) {
  for (let attempt = 1; ; attempt++) {
    const head = await attachmentsHead();
    const base = await api<{ tree: { sha: string } }>(`/git/commits/${head}`);
    const tree = await post<{ sha: string }>('/git/trees', { base_tree: base.tree.sha, tree: blobs });
    const commit = await post<{ sha: string }>('/git/commits', { message: `Attachments of Slack request #${n} ${SKIP_PAGES}`, tree: tree.sha, parents: [head] });
    try {
      await post(`/git/refs/heads/${ATTACHMENTS_BRANCH}`, { sha: commit.sha }, 'PATCH');
      return console.log(`#${n}: pushed ${blobs.length} attachments to ${ATTACHMENTS_BRANCH}`);
    } catch (err) {
      if (attempt >= 5 || (err as HttpError).status !== 422) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

/**
 * Decision 13 and Q45: the Cancel request button, or a typed "cancel". The
 * request's tickets not yet started close as not planned; any already under
 * way get `needs-human` and are put to the Project Manager. The request
 * closes as not planned when nothing is under way; otherwise it stays open
 * for the Project Manager.
 */
async function cancel(issue: Issue, record: RequestRecord, state: IntakeState | null, here: { channel: string; thread: string }): Promise<string> {
  const n = issue.number;
  const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
  const plan = cancelPlan(children.map((c) => ({ number: c.number, open: c.state === 'open', labels: labels(c) })));
  // #922: the state first, so status.yml's progress reply never follows the `needs-human` below.
  await post(`/issues/${n}`, { body: withState(issue.body ?? '', { n: state?.n ?? 0, items: state?.items ?? [], stage: 'cancelled', by: record.name }) }, 'PATCH');
  for (const c of plan.close) {
    await comment(c, `Cancelled by ${record.name} in Slack (request #${n}) before it started, so it closes (ADR-0016 decision 13).`);
    await post(`/issues/${c}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  }
  for (const c of plan.toPM) {
    await post(`/issues/${c}/labels`, { labels: [NEEDS_HUMAN] });
    await comment(c, `@${PROJECT_MANAGER}, ${record.name} cancelled request #${n} in Slack, but this ticket had already started, so it is put to you (ADR-0016 decision 13): close it, or take \`${NEEDS_HUMAN}\` off to carry on.`);
  }
  const list = (xs: number[]) => xs.map((x) => `#${x}`).join(', ');
  await comment(
    n,
    `<!-- slack: cancelled -->\nCancelled by ${record.name} in Slack (ADR-0016 decision 13).${plan.close.length ? ` Closed before they started: ${list(plan.close)}.` : ''}${plan.toPM.length ? `\n\n@${PROJECT_MANAGER}, already under way, so put to you with \`${NEEDS_HUMAN}\`: ${list(plan.toPM)}. This request stays open until you decide.` : ''}`,
  );
  if (!plan.toPM.length) await post(`/issues/${n}`, { state: 'closed', state_reason: 'not_planned' }, 'PATCH');
  await postToSlack({ ...here, text: plan.toPM.length ? cancelledText(plan.toPM.length) : REPLY.cancelled }, slackToken);
  return `#${n}: cancelled (closed ${plan.close.length}, put ${plan.toPM.length} to the Project Manager)`;
}

const problem = slackPayloadProblem(event.client_payload, event.sender?.login);
if (problem) {
  summary(`## Slack message (#863)\n\nIgnored: ${problem}`);
} else {
  const p = event.client_payload as SlackPayload;
  const step = slackStep(p, parseChannels(readFileSync('.github/policy/channels.json', 'utf8')));
  let outcome: string | undefined;
  if (step === 'intake') outcome = await intake(p);
  if (step === 'received') {
    const reply = receivedReply(p);
    if (reply) await postToSlack(reply, slackToken);
  }
  if (step === 'record') outcome = await thread(p);
  summary(slackSummary(p, outcome));
}
