// Posts what reaches the Project Manager in #web-pm (#865, ADR-0016 decision
// 16), one top-level message per item (rules and messages in slack-pm.ts).
// Each workflow runs it with SLACK_BOT_TOKEN from the `agents` environment;
// a Slack error is a warning, never a failed run (GitHub stays the record and
// its @mentions carry on).
//
//   MODE=label    status.yml `web-pm`: chesamel-bot added `needs-info` or
//                 `needs-human` to an issue or pull request (GITHUB_EVENT_PATH).
//                 A Slack request's question for its Requester is asked in the
//                 request's thread instead (slack-progress.ts). Reads only.
//   MODE=pr       review.yml `web-pm`, after each verdict: pull request PR at
//                 head SHA has a green `Agent review`, touches the Project
//                 Manager's list (PM_ONLY_PATHS) and has no approval of theirs
//                 on that head, so it waits for them: Approve on that head,
//                 which counts for their list too (#1046, ADR-0018 decision 3),
//                 with the body's "For the Project Manager" section, else the
//                 files on their list (pmListOf). Once per head, found in #web-pm's
//                 recent messages (alreadyPosted), so it writes nothing to GitHub.
//   MODE=lessons  consolidation.yml Apply: one message per Lesson of each open
//                 Lesson pull request not yet asked (LESSONS_POSTED_MARK, which
//                 it then comments, so the job's token needs Issues write).
//
//   MODE=label GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-pm-post.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { BOT, BREAKER, PROJECT_MANAGER, SLACK_REQUEST, SLACK_REQUEST_AUTHOR, ticketOf } from './engine.ts';
import { requesterQuestion, stopComment } from './audience.ts';
import { parseChannels } from './slack-intake.ts';
import { parseState } from './slack-summary.ts';
import { CONSOLIDATION_FAILED, LESSONS_POSTED_MARK, alreadyPosted, labelItem, lessonsOf, pmChannelOf, pmListOf, postPmItem, type PmItem } from './slack-pm.ts';
import { slackForm } from './slack.ts';
import { pmOnly, type ChangedFile } from '../policy/policy.ts';
import { otherHand, readOwnership, type OwnPull } from '../policy/own.ts';
import { batchOf, isLessonPr, type Pull } from './consolidation-rules.ts';
import { HttpError, all, api, labels, post, repo, type Issue } from './github.ts';
import { undoWaiting } from './slack-undo-run.ts';
import { replaceOlder } from './slack-pm-buttons.ts';

const say = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const token = process.env.SLACK_BOT_TOKEN ?? '';
const notFound = <T>(e: HttpError): T | null => {
  if (e.status === 404) return null;
  throw e;
};

/** Posts one item; a Slack error is a warning. */
async function send(item: PmItem): Promise<boolean> {
  try {
    await postPmItem(channels, item, token);
    say(`#web-pm: posted ${item.kind} for ${item.pr ? 'pull request ' : ''}#${item.number}${item.lesson ? ` (${item.lesson.id})` : ''}`);
    return true;
  } catch (e) {
    say(`::warning::#web-pm: couldn't post ${item.kind} for #${item.number}: ${(e as Error).message}`);
    return false;
  }
}

/** A comment's words without its HTML comment markers. */
const plain = (body: string) =>
  body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

type Comment = { id: number; user: { login: string } | null; created_at: string; body: string };
type Event = { event: string; created_at: string; label?: { name: string } };

/**
 * The stop comment made around the label (a Role labels first and then
 * comments, so this waits up to 3 minutes for it, as slack-progress.ts does);
 * null when none comes.
 */
async function stopCommentOf(n: number, label: string): Promise<Comment | null> {
  for (let i = 0; ; i++) {
    const events = await all<Event>(`/issues/${n}/events`, 3000);
    const at = events.filter((e) => e.event === 'labeled' && e.label?.name === label).at(-1)?.created_at ?? null;
    const c = stopComment(await all<Comment>(`/issues/${n}/comments`, 3000), at, BOT, 2);
    if (c || i === 6) return c;
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

async function label() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as { label?: { name?: string }; issue?: { number?: number }; pull_request?: { number?: number } };
  const name = event.label?.name ?? '';
  const n = Number(event.issue?.number ?? event.pull_request?.number);
  if (!n) throw new Error('No issue or pull request in the event');
  let issue = await api<Issue>(`/issues/${n}`);
  if (!labels(issue).includes(name)) return say(`#${n}: ${name} is already off, so nothing is posted`);
  // A stop usually labels the ticket and its pull request together (the Report, apply and verdict jobs):
  // one item, the ticket's, so the Project Manager's reply restarts the ticket. The pull request's event
  // waits a minute, then leaves it to the ticket's own event when the ticket carries the label too,
  // else posts for the ticket itself.
  if (issue.pull_request) {
    const pull = await api<{ body: string | null; head: { ref: string } }>(`/pulls/${n}`);
    const ticket = ticketOf(pull.body, pull.head.ref);
    if (ticket) {
      await new Promise((r) => setTimeout(r, 60_000));
      const t = await api<Issue>(`/issues/${ticket}`).catch((e: HttpError) => notFound<Issue>(e));
      if (t && labels(t).includes(name)) return say(`#${n} (${name}): its ticket #${ticket} carries ${name} too, so its item is the ticket's`);
      if (t && !t.pull_request) issue = t;
    }
  }
  const own = labels(issue);
  // #373: Consolidation's Alert job posts its own issue; skip before waiting for a stop comment.
  if (name === 'needs-human' && own.includes(CONSOLIDATION_FAILED)) return say(`#${issue.number}: a consolidation-failed issue, posted by Consolidation's Alert job (#373)`);
  // #1290: a breaker issue is posted once by the dispatcher's canary-watch job; skip before waiting for a stop comment.
  if (name === 'needs-human' && own.includes(BREAKER)) return say(`#${issue.number}: a breaker issue, posted by the dispatcher's canary-watch job (#1290)`);
  const slackRequest = own.includes(SLACK_REQUEST) ? { stage: parseState(issue.body)?.stage ?? null } : null;
  const parent =
    slackRequest || issue.pull_request ? null : await api<Issue>(`/issues/${n}/parent`).catch((e: HttpError) => notFound<Issue>(e));
  const slackChild = !!parent && parent.user?.login === SLACK_REQUEST_AUTHOR && labels(parent).includes(SLACK_REQUEST);
  const stop = await stopCommentOf(issue.number, name);
  const step = labelItem({
    label: name,
    number: issue.number,
    pr: !!issue.pull_request,
    title: issue.title,
    labels: own,
    repo,
    slackRequest,
    slackChild,
    requesterQuestion: stop && slackChild ? requesterQuestion(stop.body) : null,
    question: stop ? plain(stop.body) : null,
  });
  if (step.do === 'skip') return say(`#${n} (${name}): nothing posted in #web-pm: ${step.why}`);
  await send(step.item);
}

async function pr() {
  const n = Number(process.env.PR);
  const sha = process.env.SHA ?? '';
  if (!Number.isInteger(n) || n < 1 || !/^[0-9a-f]{40}$/.test(sha)) throw new Error('PR and SHA are needed');
  const pull = await api<{ title: string; state: string; body: string | null } & OwnPull>(`/pulls/${n}`);
  if (pull.state !== 'open' || pull.head.sha !== sha) return say(`#${n} is ${pull.state} at ${pull.head.sha.slice(0, 7)}: nothing posted for ${sha.slice(0, 7)}`);
  // Their own pull requests pass the Policy check (Q4). #1175: unless someone
  // else's commit or push is on it; then it waits like any other, and GitHub
  // won't let them approve their own pull request, so it is posted with its
  // Approve button. Read failing, nobody else's hand is known: nothing posted, as before.
  if (pull.user?.login === PROJECT_MANAGER) {
    const hand = await pmPullHand(n, pull);
    if (!hand) return say(`#${n} is the Project Manager's own: nothing posted`);
    say(`#${n} is the Project Manager's, but ${hand}'s hand is on it too, so it waits like any other (#1175)`);
  }
  // A Slack request's pull request is put to them by pr-check-apply.ts, once its Preview is posted.
  const ticket = ticketOf(pull.body, pull.head.ref);
  const parent = ticket ? await api<Issue>(`/issues/${ticket}/parent`).catch((e: HttpError) => notFound<Issue>(e)) : null;
  if (parent && parent.user?.login === SLACK_REQUEST_AUTHOR && labels(parent).includes(SLACK_REQUEST)) return say(`#${n}: a Slack request's, so pr-check-apply.ts posts it with its Preview`);
  const checks = await api<{ check_runs: { name: string; conclusion: string | null; app?: { slug?: string } | null }[] }>(`/commits/${sha}/check-runs?check_name=${encodeURIComponent('Agent review')}`);
  if (!checks.check_runs.some((c) => c.app?.slug === 'chesamel-bot' && c.conclusion === 'success')) return say(`#${n}: no green Agent review on ${sha.slice(0, 7)}, so it doesn't wait on the Project Manager yet`);
  const files = await all<ChangedFile>(`/pulls/${n}/files`, 3000);
  // #970: an undo's pull request waits for the Project Manager's Approve press, on their list or not.
  const undo = ticket ? await undoWaiting({ n, ticket, title: pull.title, sha }) : null;
  if (typeof undo === 'string') return say(undo);
  const list = pmListOf(pull.body, files.filter(pmOnly).map((f) => f.filename));
  if (!undo && !list) return say(`#${n}: nothing on the Project Manager's list, so it waits on nobody in #web-pm`);
  const reviews = undo ? [] : await all<{ user: { login: string } | null; state: string; commit_id: string }>(`/pulls/${n}/reviews`, 1000);
  if (reviews.some((r) => r.user?.login === PROJECT_MANAGER && r.state === 'APPROVED' && r.commit_id === sha)) return say(`#${n}: already approved by the Project Manager on ${sha.slice(0, 7)}`);
  // #1046 (ADR-0018 decision 3): Approve on this head counts for their list too.
  const item: PmItem = { ...(undo ?? { kind: 'pr-waiting', number: n, pr: true, title: pull.title, repo, approveSha: sha }), ...(list ? { list } : {}) };
  try {
    const history = await slackForm<{ messages?: Parameters<typeof alreadyPosted>[0] }>('conversations.history', { channel: pmChannelOf(channels)!.id, limit: '200', include_all_metadata: 'true' }, token);
    if (alreadyPosted(history.messages ?? [], { ...item, sha: item.approveSha ?? item.sha })) return say(`#${n}: already in #web-pm for ${sha.slice(0, 7)}`);
  } catch (e) {
    return say(`::warning::#web-pm: couldn't read its recent messages, so #${n} isn't posted (it might be twice): ${(e as Error).message}`);
  }
  // #1219 (decision 2): the older heads' items lose their Approve once this head's is posted.
  if (await send(item)) for (const line of await replaceOlder({ channel: pmChannelOf(channels)!.id, number: n, sha, token })) say(line);
}

/** #1175: the first hand on a pull request the Project Manager opened that isn't theirs, or null (none seen, or unread). */
async function pmPullHand(n: number, pull: OwnPull): Promise<string | null> {
  try {
    const commits = await all<{ author?: { login?: string | null } | null }>(`/pulls/${n}/commits`, 250);
    const own = await readOwnership(repo, pull, commits, (path) => api(path));
    return own ? otherHand(own) : null;
  } catch {
    return null;
  }
}

async function lessons() {
  type LessonPull = Pull & { number: number; title: string; body: string | null };
  const open = (await all<LessonPull>('/pulls?state=open', 1000)).filter(isLessonPr);
  for (const pull of open) {
    const batch = batchOf(pull.body);
    if (!batch) continue;
    const comments = await all<{ user: { login: string } | null; body: string | null }>(`/issues/${pull.number}/comments`, 1000);
    if (comments.some((c) => c.user?.login === BOT && (c.body ?? '').startsWith(LESSONS_POSTED_MARK))) {
      say(`#${pull.number}: its Lessons are already in #web-pm`);
      continue;
    }
    const list = lessonsOf(pull.body).filter((l) => !l.dropped);
    const posted: string[] = [];
    for (const l of list) if (await send({ kind: 'lesson', number: pull.number, pr: true, title: l.title, text: l.text, repo, lesson: { id: l.id, batch, role: l.role, pin: l.pin } })) posted.push(l.id);
    if (!posted.length) continue;
    const missed = list.map((l) => l.id).filter((id) => !posted.includes(id));
    await post(`/issues/${pull.number}/comments`, {
      body: `${LESSONS_POSTED_MARK}\nAsked in #web-pm, one message per Lesson (${posted.join(', ')}), each with Approve and Reject (ADR-0016 decision 15, #865). A Reject there drops it here; a press never merges. Commenting \`Drop L2\` here works as before.${missed.length ? `\n\n@${PROJECT_MANAGER}, ${missed.join(', ')} couldn't be posted in #web-pm: answer ${missed.length === 1 ? 'it' : 'them'} here (\`Drop L…\` to reject).` : ''}`,
    });
  }
}

const mode = process.env.MODE ?? '';
if (mode === 'label') await label();
else if (mode === 'pr') await pr();
else if (mode === 'lessons') await lessons();
else throw new Error(`MODE must be label, pr or lessons, not ${JSON.stringify(mode)}`);
