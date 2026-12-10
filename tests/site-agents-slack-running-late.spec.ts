// #967 (ADR-0016 decision 39, Q33; Q41 on #18's follow-ups): a Slack
// request's thread is told "Running late, picking this up again around
// <time>" when its work is paused more than about 30 minutes (the usage limit,
// GitHub's API limit, a `paused` issue, an open `production-red`), and told
// again when it resumes. Pure rules in .github/agents/slack-running-late.ts,
// run by slack-due.ts on the normal runs, with no `cron:` line.

import { test, expect } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  LATE_AFTER_MS,
  RESUMED_TEXT,
  lateCauses,
  lateStep,
  lateText,
  parseLate,
  waitOf,
  withLate,
  type LateCause,
} from "../.github/agents/slack-running-late.ts";
import {
  waitComment,
  waitFailedComment,
} from "../.github/agents/usage-limit.ts";
import {
  withState,
  type IntakeState,
} from "../.github/agents/slack-summary.ts";
import {
  parseChannels,
  parsePeople,
  requestBody,
} from "../.github/agents/slack-intake.ts";
import {
  BOT,
  PAUSED,
  PRODUCTION_RED,
  SLACK_REQUEST,
  SLACK_REQUEST_AUTHOR,
} from "../.github/agents/engine.ts";

const MIN = 60_000;
const NOW = new Date("2026-12-08T15:00:00Z");
const ago = (m: number) => new Date(NOW.getTime() - m * MIN).toISOString();
const ahead = (m: number) => new Date(NOW.getTime() + m * MIN);
const botComment = (body: string, created_at: string) => ({
  user: { login: BOT },
  body,
  created_at,
});

test.describe("waitOf reads a usage-limit or API-limit wait comment", () => {
  test("reads when the wait began and when the run starts again, for both limits", () => {
    for (const reason of ["claude", "github-api"] as const) {
      const until = new Date("2026-12-08T16:10:00Z");
      const body = waitComment({
        who: "The build run on #50",
        until,
        resets: "4:05pm (UTC)",
        wait: 1,
        run: "https://run",
        reason,
      });
      expect(waitOf(botComment(body, ago(5)))).toEqual({
        since: ago(5),
        until: until.toISOString(),
      });
    }
  });

  test("ignores anyone else's comment, a comment without the mark and a failed wait", () => {
    const body = waitComment({
      who: "x",
      until: ahead(60),
      resets: "r",
      wait: 1,
      run: "r",
    });
    expect(
      waitOf({ user: { login: "someone" }, body, created_at: ago(1) }),
    ).toBeNull();
    expect(
      waitOf(botComment(body.replace(/^<!--[^\n]*\n/, ""), ago(1))),
    ).toBeNull();
    const failed = waitFailedComment({
      pm: "pm",
      p: {
        workflow: "role-developer.yml",
        subject: 50,
        mode: "build",
        waits: 1,
      } as never,
      run: "r",
    });
    expect(waitOf(botComment(failed, ago(1)))).toBeNull();
  });
});

test.describe("lateCauses: only the limit waits, a pause and an open production-red count (Q41)", () => {
  const wait = (startedAgo: number, untilIn: number) => ({
    since: ago(startedAgo),
    until: ahead(untilIn).toISOString(),
  });

  test("a wait longer than about 30 minutes counts at once, with its time", () => {
    expect(
      lateCauses({
        waits: [wait(1, 60)],
        paused: null,
        red: null,
        working: true,
        told: false,
        now: NOW,
      }),
    ).toEqual([{ why: "limit", until: ahead(60).toISOString() }]);
  });

  test("a short wait, or one already over, does not", () => {
    expect(
      lateCauses({
        waits: [wait(1, 20)],
        paused: null,
        red: null,
        working: true,
        told: false,
        now: NOW,
      }),
    ).toEqual([]);
    expect(
      lateCauses({
        waits: [wait(90, -1)],
        paused: null,
        red: null,
        working: true,
        told: false,
        now: NOW,
      }),
    ).toEqual([]);
  });

  test("a pause or production-red counts once it has held work for about 30 minutes, with no time", () => {
    expect(
      lateCauses({
        waits: [],
        paused: ago(10),
        red: null,
        working: true,
        told: false,
        now: NOW,
      }),
    ).toEqual([]);
    expect(
      lateCauses({
        waits: [],
        paused: ago(31),
        red: null,
        working: true,
        told: false,
        now: NOW,
      }),
    ).toEqual([{ why: PAUSED, until: null }]);
    expect(
      lateCauses({
        waits: [],
        paused: null,
        red: ago(45),
        working: true,
        told: false,
        now: NOW,
      }),
    ).toEqual([{ why: PRODUCTION_RED, until: null }]);
  });

  test("a pause holds nothing on a request with no work to run (waiting for a person or not split yet)", () => {
    expect(
      lateCauses({
        waits: [],
        paused: ago(60),
        red: ago(60),
        working: false,
        told: false,
        now: NOW,
      }),
    ).toEqual([]);
  });

  test("once told, any cause still holding keeps it late, however short", () => {
    expect(
      lateCauses({
        waits: [wait(1, 10)],
        paused: ago(1),
        red: null,
        working: true,
        told: true,
        now: NOW,
      }),
    ).toEqual([
      { why: "limit", until: ahead(10).toISOString() },
      { why: PAUSED, until: null },
    ]);
  });

  test("the threshold is about 30 minutes", () => {
    expect(LATE_AFTER_MS).toBe(30 * MIN);
  });
});

test.describe("lateStep tells the thread once, again on a new time, and on resuming", () => {
  const limit = (m: number): LateCause => ({
    why: "limit",
    until: ahead(m).toISOString(),
  });

  test("late, not told yet: tells it, with the latest time", () => {
    expect(lateStep({ causes: [limit(40), limit(90)], told: null })).toEqual({
      do: "late",
      until: ahead(90).toISOString(),
      text: lateText(ahead(90).toISOString()),
    });
  });

  test("a cause with no time makes the whole wait open-ended", () => {
    expect(
      lateStep({
        causes: [limit(40), { why: PAUSED, until: null }],
        told: null,
      }),
    ).toEqual({ do: "late", until: null, text: lateText(null) });
  });

  test("already told the same time: nothing", () => {
    expect(
      lateStep({
        causes: [limit(40)],
        told: { until: ahead(40).toISOString() },
      }),
    ).toEqual({ do: "none" });
    expect(
      lateStep({
        causes: [{ why: PRODUCTION_RED, until: null }],
        told: { until: null },
      }),
    ).toEqual({ do: "none" });
  });

  test("a new time: told again", () => {
    expect(
      lateStep({
        causes: [limit(120)],
        told: { until: ahead(40).toISOString() },
      }),
    ).toMatchObject({ do: "late", until: ahead(120).toISOString() });
  });

  test("nothing holds it any more: told it resumed", () => {
    expect(lateStep({ causes: [], told: { until: null } })).toEqual({
      do: "resumed",
      text: RESUMED_TEXT,
    });
    expect(lateStep({ causes: [], told: null })).toEqual({ do: "none" });
  });

  test("nothing holds it, but it now waits on a person (a question, or a failed wait): the mark only comes off", () => {
    expect(
      lateStep({ causes: [], told: { until: null }, onPerson: true }),
    ).toEqual({ do: "clear" });
    expect(lateStep({ causes: [], told: null, onPerson: true })).toEqual({
      do: "none",
    });
  });
});

test.describe("the words in the thread", () => {
  test("a known time is shown in each reader's own time, UTC as the fallback", () => {
    const text = lateText("2026-12-08T16:10:00.000Z");
    const unix = Date.parse("2026-12-08T16:10:00Z") / 1000;
    expect(text).toBe(
      `Running late, picking this up again around <!date^${unix}^{time}|16:10 UTC>.`,
    );
  });

  test("an open-ended wait promises the next message instead of a time", () => {
    expect(lateText(null).startsWith("Running late")).toBe(true);
    expect(lateText(null)).toContain("I'll say here when it picks up again");
    expect(RESUMED_TEXT).toBe("Picking this up again now.");
    for (const t of [lateText(null), RESUMED_TEXT])
      expect(t).not.toContain("@");
  });
});

test.describe("the record keeps what the thread was told", () => {
  const channels = parseChannels(
    readFileSync(".github/policy/channels.json", "utf8"),
  );
  const record = {
    channel: channels[0].id,
    thread: "1765100000.000100",
    user: "U0CQREQ0001",
    name: "Sam",
    files: [],
    first: { channel: channels[0].id, thread: "1765100000.000100" },
    words: "Please change the heading.",
  };
  const state: IntakeState = {
    stage: "confirmed",
    n: 1,
    items: [{ page: "Home", change: "The heading.", same: "The rest." }],
  };

  test("written before the state section, so the intake state rewriting it keeps it", () => {
    const body = withState(requestBody(record, channels), state);
    const marked = withLate(body, { until: "2026-12-08T16:10:00.000Z" });
    expect(parseLate(marked)).toEqual({ until: "2026-12-08T16:10:00.000Z" });
    expect(marked.indexOf("slack-running-late")).toBeLessThan(
      marked.indexOf("slack-intake-state"),
    );
    expect(parseLate(withState(marked, { ...state, n: 2 }))).toEqual({
      until: "2026-12-08T16:10:00.000Z",
    });
    // Written again, it replaces itself; null takes it off.
    expect(
      withLate(marked, { until: null }).match(/slack-running-late/g),
    ).toHaveLength(1);
    expect(parseLate(withLate(marked, { until: null }))).toEqual({
      until: null,
    });
    expect(withLate(marked, null)).toBe(body);
    expect(parseLate(body)).toBeNull();
  });
});

// ---------------------------------------------------------------- slack-due.ts, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown };

function runDue(routes: Route[]) {
  const dir = mkdtempSync(join(tmpdir(), "running-late-"));
  try {
    const log = join(dir, "calls.jsonl");
    const stub = join(dir, "stub.mjs");
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) return new Response(JSON.stringify({ ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const path = String(url).replace('https://api.github.com/repos/o/r', '');
  const r = routes.find((r) => (r.method ?? 'GET') === method && (path === r.match || path.startsWith(r.match.includes('?') ? r.match : r.match + '?')));
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const res = spawnSync(
      process.execPath,
      ["--import", stub, resolve(".github/agents/slack-due.ts")],
      {
        env: {
          PATH: process.env.PATH,
          GITHUB_REPOSITORY: "o/r",
          GITHUB_TOKEN: "bot",
          SLACK_BOT_TOKEN: "xoxb",
        },
        encoding: "utf8",
      },
    );
    let calls: { method: string; url: string; body: string }[] = [];
    try {
      calls = readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.describe("slack-due.ts tells a request's thread it runs late, once, and when it resumes", () => {
  const channels = parseChannels(
    readFileSync(".github/policy/channels.json", "utf8"),
  );
  const requester = parsePeople(
    readFileSync(".github/policy/people.json", "utf8"),
  )[0].slack;
  const record = {
    channel: channels[0].id,
    thread: "1765100000.000100",
    user: requester,
    name: "Sam",
    files: [],
    first: { channel: channels[0].id, thread: "1765100000.000100" },
    words: "Please change the heading.",
  };
  const state: IntakeState = {
    stage: "confirmed",
    n: 1,
    items: [{ page: "Home", change: "The heading.", same: "The rest." }],
  };
  const body = withState(requestBody(record, channels), state);
  const request = (b: string) => ({
    number: 40,
    title: "Slack request",
    state: "open",
    user: { login: SLACK_REQUEST_AUTHOR },
    labels: [{ name: SLACK_REQUEST }],
    body: b,
  });
  const ticket = {
    number: 50,
    title: "Home page heading",
    state: "open",
    user: { login: BOT },
    labels: [{ name: "role:content-writer" }, { name: "in-progress" }],
    body: "The heading.",
  };
  const now = Date.now();
  const until = new Date(Math.floor((now + 90 * MIN) / MIN) * MIN); // the wait comment names the minute
  const wait = {
    user: { login: BOT },
    created_at: new Date(now - 2 * MIN).toISOString(),
    body: waitComment({
      who: "The build run on #50",
      until,
      resets: "soon",
      wait: 1,
      run: "r",
    }),
  };
  const slackCalls = (calls: { url: string; body: string }[]) =>
    calls.filter((c) => c.url.includes("slack.com/api/chat.postMessage"));

  test("a Role ticket waiting 90 minutes for the usage limit: the record first, then the thread", () => {
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(body)],
      },
      { match: "/issues/40/sub_issues", body: [ticket] },
      { match: "/issues/50/comments", body: [wait] },
      { match: "/issues/40", body: request(body) },
    ]);
    expect(r.status, r.out).toBe(0);
    const writes = r.calls.filter((c) => c.method !== "GET");
    const patch = writes.findIndex(
      (c) => c.method === "PATCH" && c.url.endsWith("/issues/40"),
    );
    const slack = writes.findIndex((c) =>
      c.url.includes("slack.com/api/chat.postMessage"),
    );
    expect(patch).toBeGreaterThanOrEqual(0);
    expect(slack).toBeGreaterThan(patch);
    expect(parseLate(JSON.parse(writes[patch].body).body)).toEqual({
      until: until.toISOString(),
    });
    const sent = JSON.parse(writes[slack].body);
    expect(sent.text).toBe(lateText(until.toISOString()));
    expect(sent.thread_ts).toBe(record.thread);
  });

  test("already told that time: nothing more", () => {
    const told = withLate(body, { until: until.toISOString() });
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(told)],
      },
      { match: "/issues/40/sub_issues", body: [ticket] },
      { match: "/issues/50/comments", body: [wait] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  test("told, and nothing holds it any more: the thread hears it resumed and the mark comes off", () => {
    const told = withLate(body, {
      until: new Date(now - 5 * MIN).toISOString(),
    });
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(told)],
      },
      { match: "/issues/40/sub_issues", body: [ticket] },
      { match: "/issues/40", body: request(told) },
    ]);
    expect(r.status, r.out).toBe(0);
    const patch = r.calls.find(
      (c) => c.method === "PATCH" && c.url.endsWith("/issues/40"),
    );
    expect(parseLate(JSON.parse(patch!.body).body)).toBeNull();
    expect(slackCalls(r.calls).map((c) => JSON.parse(c.body).text)).toEqual([
      RESUMED_TEXT,
    ]);
  });

  test("told, and its ticket now waits on a person: the mark comes off and the thread hears nothing from here", () => {
    const told = withLate(body, { until: null });
    const stuck = {
      ...ticket,
      labels: [{ name: "role:content-writer" }, { name: "needs-human" }],
    };
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(told)],
      },
      { match: "/issues/40/sub_issues", body: [stuck] },
      { match: "/issues/40", body: request(told) },
    ]);
    expect(r.status, r.out).toBe(0);
    const patch = r.calls.find(
      (c) => c.method === "PATCH" && c.url.endsWith("/issues/40"),
    );
    expect(parseLate(JSON.parse(patch!.body).body)).toBeNull();
    expect(slackCalls(r.calls)).toEqual([]);
  });

  test("a record that reads back empty is never overwritten", () => {
    const told = withLate(body, { until: null });
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(told)],
      },
      { match: "/issues/40/sub_issues", body: [ticket] },
      { match: "/issues/40", body: { ...request(told), body: null } },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  test("a paused queue for an hour holds a request with work to run", () => {
    const pause = {
      number: 99,
      title: "Pause",
      state: "open",
      user: { login: "JagpalSinghKooner" },
      labels: [{ name: PAUSED }],
      body: "",
    };
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(body)],
      },
      { match: "/issues/40/sub_issues", body: [ticket] },
      { match: `/issues?state=open&labels=${PAUSED}`, body: [pause] },
      {
        match: "/issues/99/events",
        body: [
          {
            event: "labeled",
            label: { name: PAUSED },
            created_at: new Date(now - 60 * MIN).toISOString(),
          },
        ],
      },
      { match: "/issues/40", body: request(body) },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(slackCalls(r.calls).map((c) => JSON.parse(c.body).text)).toEqual([
      lateText(null),
    ]);
  });

  test("a ticket waiting for a person is no work held: nothing is told", () => {
    const asking = {
      ...ticket,
      labels: [{ name: "role:designer" }, { name: "needs-info" }],
    };
    const red = {
      number: 98,
      title: "Production red",
      state: "open",
      user: { login: BOT },
      labels: [{ name: PRODUCTION_RED }],
      body: "",
      created_at: new Date(now - 60 * MIN).toISOString(),
    };
    const r = runDue([
      {
        match: "/issues?state=open&labels=slack-request",
        body: [request(body)],
      },
      { match: "/issues/40/sub_issues", body: [asking] },
      { match: `/issues?state=open&labels=${PRODUCTION_RED}`, body: [red] },
    ]);
    expect(r.status, r.out).toBe(0);
    expect(r.calls.filter((c) => c.method !== "GET")).toEqual([]);
  });
});
