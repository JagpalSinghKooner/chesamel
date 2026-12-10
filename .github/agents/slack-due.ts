// Slack intake (d) (#923, ADR-0016 decision 22, Q3 on #18): the due check,
// run on every dispatcher run (dispatcher.yml `slack-due`) and every
// Coordinator watch (role-coordinator.yml `slack-due`), with no `cron:` line.
// Both jobs share one `slack-due` concurrency group, so two runs never send
// the same reminder. For every open `slack-request` record chesamel-bot wrote
// whose Requester is in people.json, it applies dueStep() (slack-remind.ts):
//
// - `remind`: the state's `reminded` is written first (so a failed Slack call
//   never loops into a second reminder), then the thread gets the reminder
//   with the same three buttons, and the record a comment;
// - `close`: the state becomes `expired`, the thread is told they can post
//   again, the record gets a comment and closes as not planned.
// - `drop` (#924): a late change's summary had no answer for 5 days: only the
//   change is dropped, the summary confirmed before it is kept, the thread is
//   told, and a request reopened for it with every Role ticket closed closes
//   again as completed.
//
// #953 (Q4 on #19): then, on a request already split into Role tickets, each
// open pull request of its tickets whose Preview has waited 24 hours for the
// Requester's Approve gets one reminder (slack-approval.ts previewDue): the
// pull request's record first (`<!-- slack-preview-reminded: <sha> -->`, which
// lets stand-ins press), then the Preview again in the thread with the same
// two buttons. A Preview never closes by itself.
//
// #967 (decision 39, Q41 on #18's follow-ups): then, on every open request,
// its thread is told "Running late, picking this up again around <time>"
// when a usage-limit or API-limit wait, a `paused` issue or an open
// `production-red` holds its work more than about 30 minutes, and told again
// when it resumes (slack-running-late.ts). The record's marker line first.
//
// #939: a round of questions for the Requester, or an Add something waiting
// for its reply, is reminded, closed or (on a late change) dropped the same
// way; its reminder is one plain line (slack-remind.ts waitReminder), and a
// question's `needs-info` comes off the record once it is dropped or closed.
//
// #945 (Q9 on #18): a request closed with its last Role ticket while a late
// change still waits (slack-remind.ts lateWaiting) is read too, from the
// closed records updated in the last LATE_CLOSED_WINDOW_MS: its change is
// reminded and dropped the same way. Once a late change is dropped, this run
// sends `request-done` when the request's check is owed (slack-late-check.ts:
// every Role ticket done and no check since the last closed; the job's token
// has Contents write for that), so the check it held back runs without it.
//
// A Slack error is a warning, never a failure: the record is already right.
//
//   GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo SLACK_BOT_TOKEN=… node .github/agents/slack-due.ts

import { appendFileSync, readFileSync } from "node:fs";
import {
  NEEDS_HUMAN,
  NEEDS_INFO,
  PARKED,
  PAUSED,
  PRODUCTION_RED,
  SLACK_REQUEST,
  SLACK_REQUEST_AUTHOR,
  pausedBy,
  ticketOf,
} from "./engine.ts";
import { postToSlack } from "./slack.ts";
import { recordButtons, takeButtonsOff } from "./slack-buttons.ts";
import { sweepWebPmButtons } from "./slack-pm-buttons.ts";
import { pmChannelOf } from "./slack-pm.ts";
import {
  parseChannels,
  parsePeople,
  parseRequest,
  personOf,
  type RequestRecord,
} from "./slack-intake.ts";
import { parseState, withState, type IntakeState } from "./slack-summary.ts";
import {
  CLOSED_TEXT,
  DROPPED_TEXT,
  dropLate,
  droppedComment,
  dueStep,
  expiredComment,
  reminderMessage,
  remindedComment,
} from "./slack-remind.ts";
import {
  previewDue,
  previewReminderMessage,
  previewRemindedComment,
} from "./slack-approval.ts";
import { changeOf, pmWait, strictOf } from "./slack-approved.ts";
import { pmOnly, type ChangedFile } from "../policy/policy.ts";
import { all, api, labels, post, removeLabel, type Issue } from "./github.ts";
import { startOwedCheck } from "./slack-late-check.ts";
import {
  lateCauses,
  lateStep,
  parseLate,
  waitOf,
  withLate,
  type LateMark,
} from "./slack-running-late.ts";
import { MAX_WAIT_MINUTES } from "./usage-limit.ts";
import {
  waitDroppedComment,
  waitExpiredComment,
  waitReminder,
  waitRemindedComment,
  LATE_CLOSED_WINDOW_MS,
  lateWaiting,
} from "./slack-remind.ts";

/** #939: a round of questions or an Add something waiting in Slack, or null for a Request Summary. */
const waitingStage = (s: IntakeState) =>
  s.stage === "question" || s.stage === "change" ? s.stage : null;
/** #939: a question's `needs-info` comes off once nothing waits for the answer. */
const dropNeedsInfo = async (issue: Issue) => {
  if (labels(issue).includes(NEEDS_INFO))
    await removeLabel(issue.number, NEEDS_INFO);
};

const slackToken = process.env.SLACK_BOT_TOKEN ?? "";
const now = new Date();
const lines: string[] = [];
const say = (s: string) => {
  console.log(s);
  lines.push(`- ${s}`);
};

const people = parsePeople(readFileSync(".github/policy/people.json", "utf8"));
const open = await all<Issue>(
  `/issues?state=open&labels=${SLACK_REQUEST}`,
  1000,
);
// #945: closed as completed with its last Role ticket while a late change waits.
const since = new Date(now.getTime() - LATE_CLOSED_WINDOW_MS).toISOString();
const closedLateWaiting = (
  await all<Issue & { state_reason?: string | null }>(
    `/issues?state=closed&labels=${SLACK_REQUEST}&since=${since}`,
    1000,
  )
).filter(
  (i) => i.state_reason === "completed" && lateWaiting(parseState(i.body)),
);

type Pull = {
  number: number;
  body: string | null;
  head: { sha: string; ref: string };
};
let pulls: Pull[] | null = null;
type PrComment = {
  user: { login: string } | null;
  body: string | null;
  created_at: string;
};

// #967: one read of each list per run, shared by the Preview reminders and the running-late check.
const subIssues = new Map<number, Promise<Issue[]>>();
const childrenOf = (n: number) =>
  subIssues.get(n) ??
  (subIssues.set(n, all<Issue>(`/issues/${n}/sub_issues`, 100)),
  subIssues.get(n)!);
const openPulls = async () =>
  (pulls ??= await all<Pull>("/pulls?state=open", 1000));

/**
 * #967: since when an open `paused` or `production-red` issue has held the
 * queue (ISO), read once per run and only when a request has work to run.
 */
let holds: Promise<{ paused: string | null; red: string | null }> | null = null;
async function readHolds() {
  const paused = pausedBy(
    await all<Issue>(`/issues?state=open&labels=${PAUSED}`, 100),
  );
  let pausedSince: string | null = null;
  if (paused) {
    const events = await all<{
      event: string;
      label?: { name: string };
      created_at: string;
    }>(`/issues/${paused}/events`, 1000);
    pausedSince =
      events
        .filter((e) => e.event === "labeled" && e.label?.name === PAUSED)
        .map((e) => e.created_at)
        .sort()
        .pop() ?? now.toISOString();
  }
  const reds = (
    await all<Issue & { created_at?: string }>(
      `/issues?state=open&labels=${PRODUCTION_RED}`,
      100,
    )
  ).filter((i) => !i.pull_request);
  const red = reds.length
    ? (reds.map((i) => i.created_at ?? now.toISOString()).sort()[0] ?? null)
    : null;
  return { paused: pausedSince, red };
}

/**
 * #967: a wait comment is at most MAX_WAIT_MINUTES old while it holds, so a
 * subject untouched for longer has none to read (GitHub's `updated_at`).
 */
const mayWait = (updated: string | undefined) =>
  !updated ||
  now.getTime() - Date.parse(updated) <= (MAX_WAIT_MINUTES + 30) * 60_000;

async function runningLate(
  issue: Issue & { updated_at?: string },
  record: RequestRecord,
  state: IntakeState | null,
) {
  if (state && (state.stage === "cancelled" || state.stage === "expired"))
    return;
  const n = issue.number;
  const told = parseLate(issue.body);
  const children = await childrenOf(n);
  const active = (children as (Issue & { updated_at?: string })[]).filter(
    (c) =>
      c.state === "open" &&
      !c.labels.some((l) => [NEEDS_INFO, NEEDS_HUMAN, PARKED].includes(l.name)),
  );
  const subjects: { number: number; updated_at?: string }[] = [
    issue,
    ...active,
  ];
  if (active.length) {
    const numbers = new Set(active.map((c) => c.number));
    for (const p of await openPulls())
      if (numbers.has(ticketOf(p.body, p.head.ref) ?? 0)) subjects.push(p);
  }
  const waits: { since: string; until: string }[] = [];
  for (const s of subjects) {
    if (!mayWait(s.updated_at)) continue;
    for (const c of await all<PrComment>(
      `/issues/${s.number}/comments`,
      1000,
    )) {
      const w = waitOf(c);
      if (w) waits.push(w);
    }
  }
  const held = active.length
    ? await (holds ??= readHolds())
    : { paused: null, red: null };
  const onPerson = children.some((c) => c.state === "open") && !active.length;
  const stepFor = (told: LateMark | null) =>
    lateStep({
      causes: lateCauses({
        waits,
        ...held,
        working: active.length > 0,
        told: !!told,
        now,
      }),
      told,
      onPerson,
    });
  if (stepFor(told).do === "none") return;
  // The record first, read afresh so a change made since the list is kept and decides; a failed Slack call never repeats.
  const fresh = await api<Issue>(`/issues/${n}`);
  if (!fresh.body) throw new Error(`#${n}'s body couldn't be read`);
  const step = stepFor(parseLate(fresh.body));
  if (step.do === "none") return;
  const body = withLate(
    fresh.body,
    step.do === "late" ? { until: step.until } : null,
  );
  await post(`/issues/${n}`, { body }, "PATCH");
  issue.body = body; // a reminder or close later in this run writes on top of it
  if (step.do === "clear") {
    say(
      `#${n}: no longer running late, but it waits on a person, so its thread hears that instead (#967)`,
    );
    return;
  }
  try {
    await postToSlack(
      { channel: record.channel, thread: record.thread, text: step.text },
      slackToken,
    );
  } catch (e) {
    console.log(
      `::warning::#${n}: the running-late note couldn't be posted in Slack: ${(e as Error).message}`,
    );
  }
  say(
    `#${n}: ${step.do === "late" ? `told its thread it runs late${step.until ? ` until about ${step.until}` : ""}` : "told its thread it resumed"} (#967)`,
  );
}

/**
 * #953 (Q4 on #19): one reminder for each of the request's open pull requests
 * whose Preview has waited 24 hours for the Requester's Approve. Only a request
 * confirmed at least once (its Role tickets exist) has any; open pull requests
 * are listed once per run, and only when a request might have one.
 */
async function previewReminders(
  issue: Issue,
  record: RequestRecord,
  state: IntakeState,
) {
  if (state.stage !== "confirmed" && !state.late) return;
  const n = issue.number;
  const children = await childrenOf(n);
  if (!children.length) return;
  const byNumber = new Map(children.map((c) => [c.number, c]));
  for (const pull of await openPulls()) {
    const ticket = byNumber.get(ticketOf(pull.body, pull.head.ref) ?? 0);
    if (!ticket) continue;
    const comments = await all<PrComment>(
      `/issues/${pull.number}/comments`,
      1000,
    );
    const due = previewDue({
      pr: pull.number,
      head: pull.head.sha,
      comments,
      now,
      pending: state.changes ?? null,
    });
    if (due.do === "none") continue;
    // The record first, so a failed Slack call never loops into a second reminder; it also lets stand-ins press.
    await post(`/issues/${pull.number}/comments`, {
      body: previewRemindedComment(pull.head.sha, n),
    });
    try {
      const change = changeOf(ticket.body);
      const files = await all<ChangedFile>(`/pulls/${pull.number}/files`, 3000);
      const waits = {
        name: record.name,
        change,
        pm: pmWait({ change, strict: strictOf(issue.body) }),
        pmList: files.some(pmOnly),
      };
      await postToSlack(
        {
          channel: record.channel,
          thread: record.thread,
          ...previewReminderMessage({
            pr: pull.number,
            sha: pull.head.sha,
            url: due.url,
            part: ticket.title,
            waits,
          }),
        },
        slackToken,
      );
    } catch (e) {
      console.log(
        `::warning::#${pull.number}: the Preview reminder couldn't be posted in Slack: ${(e as Error).message}`,
      );
    }
    say(
      `#${n}: reminded on the Preview of pull request #${pull.number} at ${pull.head.sha.slice(0, 7)} (#953)`,
    );
  }
}

for (const issue of [...open, ...closedLateWaiting]) {
  // #1247: a request counts only when chesamel-records opened it.
  if (issue.pull_request || issue.user?.login !== SLACK_REQUEST_AUTHOR) continue;
  // #945: a closed one has no work left to remind on or run late; only its late change is timed.
  const closed = issue.state === "closed";
  const record = parseRequest(issue.body);
  if (!record || !personOf(people, record.user)) continue;
  const state = parseState(issue.body);
  const step = dueStep(state, now);
  const n = issue.number;
  const here = { channel: record.channel, thread: record.thread };
  // #953: a Preview's reminder is apart from the Request Summary's; one failing never stops the rest.
  if (state && !closed) {
    try {
      await previewReminders(issue, record, state);
    } catch (e) {
      console.log(
        `::warning::#${n}: couldn't check its Previews for a reminder: ${(e as Error).message}`,
      );
    }
  }
  // #967: running late is apart from the reminders too; a request about to close is told only that.
  if (step.do !== "close" && !closed) {
    try {
      await runningLate(issue, record, state);
    } catch (e) {
      console.log(
        `::warning::#${n}: couldn't check whether its work runs late: ${(e as Error).message}`,
      );
    }
  }
  if (step.do === "none") continue;
  // #939: what waits: a round of questions or an Add something (null: a Request Summary).
  const q = waitingStage(state!);
  const what =
    q === "question"
      ? "its questions"
      : q === "change"
        ? `Add something on Request Summary ${state!.n}`
        : `Request Summary ${state!.n}`;
  if (step.do === "remind") {
    await post(
      `/issues/${n}`,
      {
        body: withState(issue.body ?? "", {
          ...state!,
          reminded: now.toISOString(),
        }),
      },
      "PATCH",
    );
    let ts = "";
    try {
      ts = await postToSlack(
        {
          ...here,
          ...(q
            ? { text: waitReminder(q, !!(state!.late && state!.prior)) }
            : reminderMessage(n, state!.n, state!.items)),
        },
        slackToken,
      );
    } catch (e) {
      console.log(
        `::warning::#${n}: the reminder couldn't be posted in Slack: ${(e as Error).message}`,
      );
    }
    // #932: the reminder carries the same buttons, so they come off with the summary's (recordButtons never throws).
    // #939: a question's or Add something's reminder is one plain line with no buttons, so nothing to record.
    if (ts && !q)
      await recordButtons({
        channel: record.channel,
        issue: n,
        n: state!.n,
        items: state!.items,
        post: { ts, reminder: true },
        token: slackToken,
        gh: { api, post },
      });
    await post(`/issues/${n}/comments`, {
      body: q ? waitRemindedComment(state!) : remindedComment(state!.n),
    });
    say(`#${n}: reminded on ${what}`);
    continue;
  }
  if (step.do === "drop") {
    // #924: a late change unanswered for 5 days is dropped; the request and its Role tickets carry on.
    await post(
      `/issues/${n}`,
      { body: withState(issue.body ?? "", dropLate(state!)) },
      "PATCH",
    );
    // #932: the dropped summary's buttons come off.
    await takeButtonsOff({
      channel: record.channel,
      issue: n,
      state,
      token: slackToken,
    });
    try {
      await postToSlack({ ...here, text: DROPPED_TEXT }, slackToken);
    } catch (e) {
      console.log(
        `::warning::#${n}: the dropped note couldn't be posted in Slack: ${(e as Error).message}`,
      );
    }
    await post(`/issues/${n}/comments`, {
      body: q
        ? waitDroppedComment(state!)
        : droppedComment(state!.n, state!.prior!.n),
    });
    await dropNeedsInfo(issue);
    // Reopened for the change after its work was live: every Role ticket is closed, so it closes again.
    if (!closed) {
      const children = await all<Issue>(`/issues/${n}/sub_issues`, 100);
      if (children.length && children.every((c) => c.state !== "open"))
        await post(
          `/issues/${n}`,
          { state: "closed", state_reason: "completed" },
          "PATCH",
        );
    }
    // #945: a whole-request check the change held back runs now, without it.
    const checked = await startOwedCheck(n, "its late change was dropped after 5 days");
    say(
      `#${n}: dropped the late change (${what}) after 5 days with no answer, back to Request Summary ${state!.prior!.n}${checked ? ", and started the whole-request check it held back (#945)" : ""}`,
    );
    continue;
  }
  await post(
    `/issues/${n}`,
    {
      body: withState(issue.body ?? "", {
        ...state!,
        stage: "expired",
        buttons: undefined,
      }),
    },
    "PATCH",
  );
  // #932: the closed summary's buttons come off.
  await takeButtonsOff({
    channel: record.channel,
    issue: n,
    state,
    token: slackToken,
  });
  try {
    await postToSlack({ ...here, text: CLOSED_TEXT }, slackToken);
  } catch (e) {
    console.log(
      `::warning::#${n}: the close note couldn't be posted in Slack: ${(e as Error).message}`,
    );
  }
  await post(`/issues/${n}/comments`, {
    body: q ? waitExpiredComment(state!) : expiredComment(state!.n),
  });
  await dropNeedsInfo(issue);
  await post(
    `/issues/${n}`,
    { state: "closed", state_reason: "not_planned" },
    "PATCH",
  );
  say(
    `#${n}: closed after 5 days with no answer on ${what}`,
  );
}

// #1219: a #web-pm item's Approve comes off once its pull request merged or
// closed, or a newer head's item replaced it (slack-pm-buttons.ts). This runs
// on every dispatcher run, the one after a merge included. Never a failure.
for (const line of await sweepWebPmButtons({
  channel:
    pmChannelOf(
      parseChannels(readFileSync(".github/policy/channels.json", "utf8")),
    )?.id ?? "",
  token: slackToken,
  stateOf: async (n) => {
    const pull = await api<{ state: string; merged_at: string | null }>(
      `/pulls/${n}`,
    );
    return pull.merged_at ? "merged" : pull.state === "open" ? "open" : "closed";
  },
}))
  say(line);

const summary = `## Slack requests due a reminder, a close or a running-late note (#923, #953, #967)\n\n${open.length} open \`${SLACK_REQUEST}\` records checked, and ${closedLateWaiting.length} closed with a late change waiting (#945).\n\n${lines.length ? lines.join("\n") : "Nothing due."}\n`;
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
