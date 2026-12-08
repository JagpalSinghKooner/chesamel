// The apply job of .github/workflows/role-coordinator.yml (#79, Q60). The only
// Coordinator job holding Issues write. It never runs the model's output: it
// reads it as data, validates it (coordinator-rules.ts), and then:
//
// - ask: `needs-info` on the request and the question, @mentioning the
//   Project Manager, whose answer restarts it. The comment opens with its
//   audience (#176, audience.ts);
// - split: one issue per Role ticket, each a sub-issue of the request with its
//   blockers (and the request's own open blockers, decision 40), then
//   `ready-for-agent` on every child last, so none starts before its
//   blockers are linked;
// - match: the result on the request, @mentioning the Project Manager;
// - mismatch: reopens the request and opens the send-back tickets the same
//   way, each with `Sent back: #<n>` (#25 Q2), or at the cap adds
//   `needs-human` (Q63).
// - split or mismatch with `related` (#158): one comment on each open related
//   issue saying what the request covers, never a label, edit or blocker;
//   a closed or missing one is named in the request's comment instead.
// - intake (#920): a Slack request's judgement, posted to Slack (`intake()` below),
//   then (#921) a clarifying question or the Request Summary (`nextStep()`).
// - split of a confirmed Slack request (#922, `slackSplit()`): the Role tickets
//   with the Request Summary, words, channel and attachments, the gate (start
//   now, or wait for the Project Manager's go-ahead) and one thread reply.
//
// #322: a run that ended on the Claude usage limit waits for the reset and
// runs again (usage-limit-github.ts) instead of `needs-human`.
// A cap hit, a failed run or output that doesn't validate adds `needs-human`.
// So does (#171) a `blocked` answer, the Coordinator saying it couldn't do a
// Required step of mode `check` (Q3), and a Required step's command the run
// was refused and never ran afterwards, whatever the answer (Q2): a check
// that couldn't look at the Preview never passes. Only in mode `check`: a
// split has no Required steps, so a refused command there stops nothing (#266).
// No slot to free: a Coordinator run never takes one (Q61).

import { existsSync, readFileSync } from 'node:fs';
import { BOT, NEEDS_HUMAN, NEEDS_INFO, PROJECT_MANAGER, READY, SLACK_REQUEST, whichCap } from './engine.ts';
import { copyFiles, permalinkOf, postToSlack } from './slack.ts';
import { channelById, filesFailedText, intakePlan, movedText, parseChannels, parseRequest, requestBody, type IntakeAnswer, type RequestRecord } from './slack-intake.ts';
import { REPLY, carried, ghSafe, parseState, slackSafe, summaryMessage, withState, type IntakeState } from './slack-summary.ts';
import { attachmentsOf, gateOf, goAheadComment, openedText, slackChildHead } from './slack-split.ts';
import { decideAudience, questionHead } from './audience.ts';
import { decode, render } from './run-summary.ts';
import { blockedAnswerText, blockedReason } from './required-steps.ts';
import {
  CHANGE_REQUEST,
  COORDINATOR_TIMEOUT_MINUTES,
  MARK,
  MAX_SEND_BACKS,
  childBody,
  inOrder,
  overlapComment,
  overlapMark,
  parseOutput,
  quietAllMentions,
  quietMentions,
  relatedLines,
  relatedSkip,
  sendBackAllowed,
  type Mode,
  type NewTicket,
  type Related,
} from './coordinator-rules.ts';
import { askHead } from './audience-github.ts';
import { waitForApiLimit, waitForLimit, waitsSoFar } from './usage-limit-github.ts';
import { MODEL_JOBS } from './usage-limit.ts';
import { HttpError, all, api, labels, post, removeLabel, type Issue } from './github.ts';

const env = (k: string) => process.env[k] ?? '';
const ticket = Number(env('TICKET'));
const mode = env('MODE') as Mode;
const run = env('RUN_URL');
if (!ticket || !['split', 'check', 'intake'].includes(mode)) throw new Error('TICKET and MODE (split, check or intake) are required');

type Full = Issue & { id: number };
const comment = (n: number, body: string) => post(`/issues/${n}/comments`, { body });

// #156: why the run ended, quoted in a stop comment.
const summary = render(decode(process.env.SUMMARY));
// #171 Q2: Required steps the run was refused and never did.
const blocked = decode(process.env.SUMMARY)?.blocked ?? [];

async function stop(why: string) {
  await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
  await comment(
    ticket,
    `${MARK.stopped}\n@${PROJECT_MANAGER}, the Coordinator's ${mode} run on #${ticket} stopped: ${why}\n\n${summary ? `${summary}\n\n` : ''}Run: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to run it again.`,
  );
  console.log(`#${ticket} stopped: ${why}`);
}

/**
 * Creates the tickets, links each as a sub-issue with its blockers, then labels them all ready.
 * #922: a Slack request's tickets get `slackHead` in place of the parent's words, and
 * `waitFor` (Q5 on #18) asks the Project Manager "Go ahead?" on each with `needs-info`,
 * before `ready-for-agent`, so none starts before its go-ahead.
 */
async function open(parent: Full, tickets: NewTicket[], slack: { head: string; waitFor: ((n: number) => string) | null } | null = null) {
  const words = { number: parent.number, author: parent.user?.login ?? '', body: parent.body ?? '', changeRequest: labels(parent).includes(CHANGE_REQUEST) };
  const parentBlockers = (await all<Full>(`/issues/${parent.number}/dependencies/blocked_by`, 200)).filter((b) => b.state === 'open');
  const made = new Map<string, Full>();
  for (const t of inOrder(tickets)) {
    const body = slack ? `${slack.head}\n${quietMentions(t.body.trim())}\n` : childBody(words, t);
    const child = await post<Full>('/issues', { title: quietMentions(t.title), body, labels: [`role:${t.role}`] });
    made.set(t.key, child);
    await post(`/issues/${parent.number}/sub_issues`, { sub_issue_id: child.id });
    for (const b of [...t.blockedBy.map((k) => made.get(k)!), ...parentBlockers]) {
      await post(`/issues/${child.number}/dependencies/blocked_by`, { issue_id: b.id });
    }
    console.log(`Opened #${child.number} (role:${t.role})`);
  }
  // #922, Q5 on #18: the question first, then `needs-info`, so status.yml's progress reply sees the go-ahead's marker.
  if (slack?.waitFor) {
    for (const child of made.values()) {
      await comment(child.number, slack.waitFor(child.number));
      await post(`/issues/${child.number}/labels`, { labels: [NEEDS_INFO] });
    }
  }
  // Last, so the dispatcher never sees a child before its blockers exist.
  for (const child of made.values()) await post(`/issues/${child.number}/labels`, { labels: [READY] });
  const lines = inOrder(tickets).map((t) => {
    const c = made.get(t.key)!;
    const by = [...t.blockedBy.map((k) => `#${made.get(k)!.number}`), ...parentBlockers.map((b) => `#${b.number}`)];
    return `- #${c.number} \`role:${t.role}\`${t.sentBack ? `, sent back from #${t.sentBack}` : ''}${by.length ? `, blocked by ${by.join(', ')}` : ''}`;
  });
  return { lines, opened: inOrder(tickets).map((t) => made.get(t.key)!.number) };
}

/**
 * #158: tells each open related ticket what the request covers, with one
 * comment and nothing else. A closed, missing or otherwise ineligible ticket is
 * skipped and named in the request's comment. A marker keeps a re-run from
 * posting the same comment twice.
 */
async function tellRelated(related: Related[], children: number[], opened: number[]) {
  const told: number[] = [];
  const skipped: { ticket: number; why: string }[] = [];
  for (const r of related) {
    let issue: Full | null = null;
    try {
      issue = await api<Full>(`/issues/${r.ticket}`);
    } catch (e) {
      if (!(e instanceof HttpError) || ![404, 410].includes(e.status)) throw e;
    }
    const why = relatedSkip(issue, ticket, [...children, ...opened]);
    if (why) {
      skipped.push({ ticket: r.ticket, why });
      continue;
    }
    const mark = overlapMark(ticket, opened);
    const posted = (await all<{ user: { login: string } | null; body: string }>(`/issues/${r.ticket}/comments`, 1000)).some(
      (c) => c.user?.login === 'chesamel-bot[bot]' && c.body.includes(mark),
    );
    if (!posted) await comment(r.ticket, overlapComment(ticket, opened, r.note));
    told.push(r.ticket);
    console.log(`#${r.ticket}: ${posted ? 'already told' : 'told'} of the overlap with #${ticket}`);
  }
  return relatedLines(told, skipped);
}

async function main() {
  const parent = await api<Full>(`/issues/${ticket}`);
  const capHit = whichCap(env('CAP'), env('RESULT'), Number(env('MINUTES') || 0), COORDINATOR_TIMEOUT_MINUTES);
  if (env('WAIT') === 'failure') return stop("`main`'s `Cloudflare Pages` deploy wasn't green in time, so the Preview couldn't be checked.");
  // #322: the usage limit next, whatever else the run's result says.
  const limit = await waitForLimit({ finalMessage: decode(process.env.SUMMARY)?.finalMessage, waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode, who: `The Coordinator's ${mode} run on #${ticket}`, commentOn: [ticket], run });
  if (limit.do === 'wait') return;
  if (limit.do === 'escalate') return stop(limit.why);
  // #739: a time cap that cut off github.ts's wait for GitHub's API reset waits as the API limit.
  if (capHit === 'time') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode, who: `The Coordinator's ${mode} run on #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.coordinator, timeCap: true });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (capHit) return stop(capHit === 'turns' ? 'it hit the turn cap (80, Q62).' : `it hit the time cap (${COORDINATOR_TIMEOUT_MINUTES} minutes, Q62).`);
  // #569: a work job that failed on GitHub's API limit waits as a builder's does (#435).
  if (env('RESULT') === 'failure') {
    const apiLimit = await waitForApiLimit({ waits: waitsSoFar(env('WAITS')), workflow: 'role-coordinator.yml', subject: ticket, mode, who: `The Coordinator's ${mode} run on #${ticket}`, commentOn: [ticket], run, workJob: MODEL_JOBS.coordinator });
    if (apiLimit.do === 'wait') return;
    if (apiLimit.do === 'escalate') return stop(apiLimit.why);
  }
  if (env('RESULT') !== 'success') return stop('it failed before it answered.');
  // #266: Required steps belong to mode `check` only (#171 Q1), so a refused
  // Preview command in a split run (which never needed one) stops nothing.
  if (blocked.length && mode === 'check') return stop(blockedReason(blocked));
  if (blocked.length) console.log(`#${ticket}: mode split has no Required steps, so the refused ${blocked.map((b) => `"${b.step}"`).join(', ')} doesn't stop it (#266)`);
  const file = env('OUTPUT_FILE');
  if (!file || !existsSync(file)) return stop('it gave no answer.');

  const children = await all<Full>(`/issues/${ticket}/sub_issues`, 100);
  // #922: a confirmed Slack request's split names each ticket's change kind.
  const slack = mode === 'split' && parent.user?.login === BOT && labels(parent).includes(SLACK_REQUEST);
  const parsed = parseOutput(readFileSync(file, 'utf8'), mode, children.map((c) => c.number), { slack });
  if (!parsed.ok) return stop(`its answer didn't validate:\n\n${parsed.problems.map((p) => `- ${p}`).join('\n')}`);
  const { action, summary, tickets, related, audience } = parsed.output;
  const text = quietMentions(summary.trim());

  // #171 Q3: never a match without having looked.
  // The model's words can't forge a marker (a counted mismatch) or @mention anyone.
  const safe = (t: string) => quietAllMentions(t).replace(/<!--/g, '&lt;!--');
  if (action === 'blocked') return stop(`${safe(blockedAnswerText(parsed.output.blocked!))}\n\n${safe(summary.trim())}`);

  // #920: the model's words can't forge a marker here either.
  if (action === 'intake') return intake(parent, parsed.output.intake!, safe(summary.trim()));

  if (action === 'ask') {
    // #176: the comment opens with its audience; until Slack (#18) the Project Manager answers both.
    const { head } = await askHead(ticket, audience, summary.trim());
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_INFO] });
    await comment(ticket, `${MARK.ask}\n${head}\n\n@${PROJECT_MANAGER}, a question before this request is split:\n\n${text}\n\nAnswer here from your own account; that restarts the Coordinator.`);
    // #922: a Slack request's thread is told it waits (decision 14: the Project Manager's question is on GitHub until #865).
    if (slack) await tellThread(parent, REPLY.pmQuestion);
    return console.log(`#${ticket}: asked`);
  }

  const childNumbers = children.map((c) => c.number);
  if (action === 'split') {
    if (children.length) return console.log(`#${ticket} already has sub-issues: not split again`);
    if (slack) return slackSplit(parent, tickets, related ?? [], text);
    const { lines, opened } = await open(parent, tickets);
    const overlaps = await tellRelated(related ?? [], childNumbers, opened);
    await comment(ticket, `${MARK.split}\nSplit into ${tickets.length} Role ticket${tickets.length > 1 ? 's' : ''}:\n\n${[...lines, ...overlaps].join('\n')}\n\n${text}`);
    return console.log(`#${ticket}: split`);
  }

  // The whole-request check (decision 35).
  const bot = (await all<{ user: { login: string } | null; body: string }>(`/issues/${ticket}/comments`, 1000)).filter((c) => c.user?.login === 'chesamel-bot[bot]').map((c) => c.body);
  if (action === 'match') {
    await comment(ticket, `${MARK.match}\n@${PROJECT_MANAGER}, the whole-request check on the Preview matches the request.\n\n${text}`);
    return console.log(`#${ticket}: match`);
  }
  if (!sendBackAllowed(bot)) {
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
    await comment(
      ticket,
      `${MARK.mismatchCap}\n@${PROJECT_MANAGER}, the whole-request check still doesn't match after ${MAX_SEND_BACKS} send-backs, so nothing more is sent back (Q63).\n\n${text}\n\nRun: ${run}\n\nTake \`${NEEDS_HUMAN}\` off, or comment here, to check it once more; a mismatch then sends work back one more time.`,
    );
    return console.log(`#${ticket}: mismatch at the cap`);
  }
  if (parent.state !== 'open') await post(`/issues/${ticket}`, { state: 'open' }, 'PATCH');
  const { lines, opened } = await open(parent, tickets);
  const overlaps = await tellRelated(related ?? [], childNumbers, opened);
  await comment(
    ticket,
    `${MARK.mismatch}\n@${PROJECT_MANAGER}, the whole-request check doesn't match the request yet, so work goes back as new Role tickets:\n\n${[...lines, ...overlaps].join('\n')}\n\n${text}`,
  );
  console.log(`#${ticket}: mismatch, sent back`);
}

/**
 * #920 (ADR-0016 decisions 8, 9 and 11): the Coordinator's judgement of a
 * Slack request, applied with SLACK_BOT_TOKEN (slack.ts), as intakePlan() in
 * slack-intake.ts plans it:
 * - not a request: the one reply in its thread, then the issue closes as not planned;
 * - a request already in its strictest part's channel: the Coordinator's
 *   plain why in its thread;
 * - anywhere else: reposted in that channel (first name, words quoted,
 *   attachments copied into the repost's thread, then the plain why there),
 *   the old thread linked to it ("Moved to …, carry on there", word for word),
 *   and the record's marker moved to the new thread, keeping where it was first posted.
 * #921: then, in the request's thread, the next step (`nextStep()`): a
 * clarifying question or the Request Summary with its three buttons. A later
 * run (the Requester answered, or pressed Change something) posts only the
 * next step: the request was already taken in.
 * A refused Slack or GitHub call stops the run with needs-human, naming the error.
 */
async function intake(issue: Full, answer: IntakeAnswer, text: string) {
  const record = issue.user?.login === BOT ? parseRequest(issue.body) : null;
  if (!record) return stop(`#${ticket} isn't a \`${SLACK_REQUEST}\` record written by ${BOT}.`);
  if (issue.state !== 'open') return console.log(`#${ticket} is closed: nothing to take in`);
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const token = env('SLACK_BOT_TOKEN');
  const name = (id: string) => channelById(channels, id)?.name ?? id;
  const state = parseState(issue.body);
  try {
    if (state) {
      if (state.stage === 'confirmed' || state.stage === 'cancelled' || state.stage === 'expired') return console.log(`#${ticket} is ${state.stage}: nothing posted`);
      if (!answer.request) return stop(`its answer says #${ticket} isn't a request, but it was already taken in, so nothing was posted (#921).`);
      return nextStep(issue, issue.body ?? '', record, state, answer, text, name(record.channel));
    }
    const plan = intakePlan(record, answer, channels);
    const parts = answer.channels.map((c) => `#${c}`).join(', ');
    if (plan.do === 'close') {
      await postToSlack(plan.reply, token);
      await comment(ticket, `${MARK.notRequest}\nNot a request for a change to the website, so nothing started: "${plan.reply.text}" was posted in its thread in #${name(record.channel)} (ADR-0016 decision 11).\n\n${text}`);
      await post(`/issues/${ticket}`, { state: 'closed', state_reason: plan.stateReason }, 'PATCH');
      return console.log(`#${ticket}: not a request, closed as not planned`);
    }
    if (plan.do === 'take') {
      await postToSlack(plan.reply, token);
      await comment(ticket, `${MARK.taken}\nTaken in, in #${plan.to.name} (its parts: ${parts}; ADR-0016 decision 9). Its thread was told: "${quietAllMentions(plan.reply.text)}"\n\n${text}`);
      console.log(`#${ticket}: taken in, in #${plan.to.name}`);
      return nextStep(issue, issue.body ?? '', record, null, answer, text, plan.to.name);
    }
    const ts = await postToSlack(plan.repost, token);
    const copy = plan.files.length ? await copyFiles(plan.files, { channel: plan.to.id, thread: ts }, token) : { copied: [], failed: [] };
    if (copy.failed.length) await postToSlack({ channel: plan.to.id, thread: ts, text: filesFailedText(copy.failed.length) }, token);
    // Decision 8: the new thread says why the request moved, in plain words.
    await postToSlack({ channel: plan.to.id, thread: ts, text: plan.why }, token);
    await postToSlack({ ...plan.oldThread, text: movedText(plan.to.name, await permalinkOf(plan.to.id, ts, token)) }, token);
    const from = name(record.channel);
    const moved = { ...record, channel: plan.to.id, thread: ts };
    const body = requestBody(moved, channels);
    await post(`/issues/${ticket}`, { body }, 'PATCH');
    const failed = copy.failed.map((f) => `- \`${f.file}\`: ${quietAllMentions(f.why)}`);
    await comment(
      ticket,
      `${MARK.moved}\nMoved from #${from} to #${plan.to.name} (its parts: ${parts}; ADR-0016 decisions 8 and 9): reposted there, and the old thread links to it. The conversation carries on only in the new thread, which was told why: "${quietAllMentions(plan.why)}".${record.files.length ? `\n\nAttachments: ${copy.copied.length} of ${record.files.length} copied.${failed.length ? ` Not copied, so the new thread asks for them again:\n\n${failed.join('\n')}` : ''}` : ''}\n\n${text}`,
    );
    console.log(`#${ticket}: moved from #${from} to #${plan.to.name}`);
    return nextStep(issue, body, moved, null, answer, text, plan.to.name);
  } catch (e) {
    return stop(`applying the intake failed (a Slack or GitHub call): ${quietAllMentions(e instanceof Error ? e.message : String(e))}`);
  }
}

/**
 * #921 (decisions 14 and 19 to 21): the request's next step, in its thread.
 * The issue's state section is written first, so a click on the new
 * summary's buttons never finds an older state.
 * - a question for the Requester: posted in the thread, `needs-info` on the
 *   issue; their reply there restarts the Coordinator (Q2 on #18);
 * - a question for the Project Manager (or a Requester question that isn't in
 *   plain words, audience.ts): on the issue with `needs-info`, @mentioning
 *   them, until #865; the thread is told it waits for them;
 * - a Request Summary: "Here's what I'll do:", its lines and the three
 *   buttons, numbered one more than the last; kept on the issue beside the
 *   original words. No Role ticket opens until it is confirmed.
 */
async function nextStep(issue: Full, body: string, record: RequestRecord, state: IntakeState | null, answer: IntakeAnswer, text: string, channel: string) {
  const token = env('SLACK_BOT_TOKEN');
  const here = { channel: record.channel, thread: record.thread };
  const n = state?.n ?? 0;
  const items = state?.items ?? [];
  if (answer.question) {
    const d = decideAudience(answer.question.audience, answer.question.text, true);
    await post(`/issues/${ticket}`, { body: withState(body, { stage: d.audience === 'requester' ? 'question' : 'pm-question', n, items, ...carried(state) }) }, 'PATCH');
    await post(`/issues/${ticket}/labels`, { labels: [NEEDS_INFO] });
    if (d.audience === 'requester') {
      await postToSlack({ ...here, text: slackSafe(answer.question.text) }, token);
      await comment(
        ticket,
        `${MARK.slackQuestion}\n**Question for the Requester, asked in Slack** (#921)\n\nAsked in the request's thread in #${channel}: "${ghSafe(answer.question.text)}"\n\nTheir reply there is copied here and restarts the Coordinator (Q2 on #18).\n\n${text}`,
      );
      return console.log(`#${ticket}: asked the Requester in #${channel}`);
    }
    await postToSlack({ ...here, text: REPLY.pmQuestion }, token);
    await comment(
      ticket,
      `${MARK.slackQuestion}\n${questionHead(d)}\n\n@${PROJECT_MANAGER}, a question before this Slack request's Request Summary:\n\n${quietMentions(answer.question.text.trim())}\n\nAnswer here from your own account; that restarts the Coordinator. Its thread in #${channel} was told it waits for you.\n\n${text}`,
    );
    return console.log(`#${ticket}: asked the Project Manager`);
  }
  const m = n + 1;
  const summaryItems = answer.requestSummary!;
  // #923: `at` starts the summary's 24-hour reminder and 5-day close (slack-remind.ts); who has posted carries over.
  await post(`/issues/${ticket}`, { body: withState(body, { stage: 'summary', n: m, items: summaryItems, at: new Date().toISOString(), ...carried(state) }) }, 'PATCH');
  if (labels(issue).includes(NEEDS_INFO)) await removeLabel(ticket, NEEDS_INFO);
  await postToSlack({ ...here, ...summaryMessage(ticket, m, summaryItems) }, token);
  await comment(
    ticket,
    `${MARK.summary}\nRequest Summary ${m} posted in its thread in #${channel}, with Confirm, Change something and Cancel request (ADR-0016 decisions 19 to 21). It is kept in this issue's body; no Role ticket opens until it is confirmed.\n\n${text}`,
  );
  console.log(`#${ticket}: Request Summary ${m} posted`);
}

/** #922: one reply in a Slack request's thread. A Slack error is logged, never a stop: the GitHub work is done. */
async function tellThread(issue: Full, text: string) {
  const record = parseRequest(issue.body);
  if (!record) return console.log(`::warning::#${issue.number} has no Slack record: nothing told`);
  try {
    await postToSlack({ channel: record.channel, thread: record.thread, text }, env('SLACK_BOT_TOKEN'));
  } catch (e) {
    console.log(`::warning::#${issue.number}: couldn't reply in its Slack thread: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * #922 (part (c) of #18; ADR-0016 decisions 2, 10, 12 and 21, Q5 on #18): a
 * confirmed Slack request becomes one Role ticket per piece, with native
 * blockers, each carrying the confirmed Request Summary, the first name, the
 * first message word for word, the channel first posted in and the links to
 * its attachments (slack-split.ts slackChildHead). The gate is the whole
 * request's (gateOf): content and repair start at once; design, layout or SEO
 * anywhere in it, or a request living in #web-design or #web-seo, makes every
 * ticket wait with `needs-info` and a "Go ahead?" question to the Project
 * Manager, whose own comment restarts it. Then one reply in its thread.
 */
async function slackSplit(parent: Full, tickets: NewTicket[], related: Related[], text: string) {
  const record = parseRequest(parent.body);
  const state = parseState(parent.body);
  if (!record || state?.stage !== 'confirmed') return stop(`#${ticket}'s Request Summary isn't confirmed, so nothing was split (#922).`);
  const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
  const name = (id: string) => channelById(channels, id)?.name ?? id;
  const gate = gateOf(
    tickets.map((t) => t.change!),
    channelById(channels, record.channel)?.name ?? null,
  );
  const head = slackChildHead({ request: ticket, record, state, channelName: name, attachments: attachmentsOf(parent.body) });
  const waitFor = gate.start ? null : () => goAheadComment({ request: ticket, name: record.name, channel: name(record.channel), why: gate.why, pm: PROJECT_MANAGER });
  const { lines, opened } = await open(parent, tickets, { head, waitFor });
  const overlaps = await tellRelated(related, [], opened);
  const gateLine = gate.start
    ? 'Content and repair only, so every ticket starts at once (#922).'
    : `It changes ${gate.why.join(', ')}, so every ticket waits for your go-ahead with \`${NEEDS_INFO}\` and a "Go ahead?" question (Q5 on #18): comment on each from your own account to start it.`;
  const kinds = inOrder(tickets).map((t) => `${t.key}: ${t.change}`).join(', ');
  await comment(
    ticket,
    `${MARK.split}\n${gate.start ? '' : `@${PROJECT_MANAGER}, `}Split the confirmed Request Summary into ${tickets.length} Role ticket${tickets.length > 1 ? 's' : ''} (${kinds}):\n\n${[...lines, ...overlaps].join('\n')}\n\n${gateLine}\n\n${text}`,
  );
  await tellThread(parent, openedText(tickets.length, gate));
  console.log(`#${ticket}: Slack request split, ${gate.start ? 'started' : 'waiting for the go-ahead'}`);
}

await main();
