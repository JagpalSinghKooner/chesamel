# The Slack self-test after a merge

**The Slack self-test** (#1297, the #1235 grill's decision 10): Approve and Undo live in Slack, so a silent Slack break also stops the way back. After every merge that touches the Slack path, a plain job with no model sends one signed test message through the relay and waits for its reply. The rules are in `.github/agents/slack-self-test.ts`, the script in `.github/agents/slack-self-test-run.ts` and the workflow in `.github/workflows/slack-self-test.yml`. Tests are in `tests/site-agents-slack-self-test.spec.ts`.

## Which merges

A push to `main` that changes a file under `worker/**`, `.github/agents/slack*`, `.github/policy/channels.json`, `.github/policy/people.json` or `.github/workflows/dispatcher.yml`. That is the workflow's `paths:` filter, kept equal to `SELF_TEST_PATHS` by the spec. A merge touching only other files, `src/**` among them, starts nothing. There is no `schedule` trigger (#265).

## What it does

1. It reads the files the merge changed with `git diff --name-only <before> <after>`, from a checkout that holds every commit's tree but no file contents (`fetch-depth: 0`, `filter: blob:none`), as `security-events.yml` does. If that fails it compares the commit with its first parent, and only then uses the push event's own file lists, which came empty on #1348's merge (#1357).
2. If the merge changed `worker/**`, it first waits for `worker-deploy.yml`'s run on the same commit, at most 20 minutes, read with the job's own token (`actions: read`). A deploy that failed or never finished is noted, and the Worker that is live is tested anyway.
3. It posts one top-level message in `#web-selftest` with `SLACK_BOT_TOKEN`. `#web-selftest` is `channels.json`'s one `kind: "test"` channel, never a Request Channel; `parseChannels()` refuses a second one.
4. It signs an Events API callback for that message with `SLACK_SIGNING_SECRET`, from the made-up member `USELFTEST1`, with an `event_id` unique to the run attempt, and sends it to the Worker at the repository variable `SLACK_RELAY_URL`.
5. **The Worker** (`isSelfTest()` in `worker/src/relay.ts`) checks the signature as for any message. For a new top-level message in the test channel (its ID is `SELF_TEST_CHANNEL` in `worker/wrangler.toml`), it skips the people list and the 👀, the Project Manager's option (a) of 12 Dec 2026, and dispatches it as usual. A reply, a press, an edit or a deletion there is checked against the people list as anywhere else.
6. **The dispatcher's `slack` job** checks the signature and the replay as for any message (`relay.md`), then routes the test channel before anything else (`receiveRoute()`). `answerSelfTest()` is given only a Slack post: it posts one fixed reply in the thread, "Self-test received: Slack reached GitHub and GitHub answered (#1297)." It opens no issue, writes no record and starts nothing. A reply, a press, an edit or a deletion there gets nothing.
7. It reads the thread (`conversations.replies`) every 20 seconds. The bot's fixed reply within 10 minutes of sending is a pass.

## When it fails

No reply in 10 minutes, the relay refusing the event (any answer but HTTP 200), an unset `SLACK_RELAY_URL`, or a test message that couldn't be posted: one message in `#web-pm` naming the merge (its first line and its commit, linked), why, and the run, and the run goes red. A re-run sends a new event and may post again. If Slack itself is down, the `#web-pm` message can't be posted either: the red run is then the only sign (Slack's own outages are out of scope).

## What it leaves behind

The test message and its reply stay in `#web-selftest`. The replay check records the test event's id on the `slack-seen` branch, as for every message (#1164), so a replayed test event is refused. Nothing else is written on GitHub.

## Set up by hand

The Project Manager made `#web-selftest` (private, ID `C0CS23QLDHS`) with the bot invited, and set the repository variable `SLACK_RELAY_URL` to the Worker's address (12 Dec 2026, on #1297). The address is a variable, not a file, so fewer random requests with a bad signature reach the Worker and set off #1170's alert.
