# Split chesamel-bot's GitHub budget across four Apps

Decided by the Project Manager on 5 Dec 2026 in a Deciding window ("Bot API budget"), Q1 to Q8 under #432; built in #464 (reader), #465 (housekeeping) and #466 (call counts). Amends ADR-0009 decisions 15 (chats post as the bot) and 26 (two Apps).

## Why

`chesamel-bot`'s App installation has 5,000 GitHub API calls an hour, shared by every Site Agent job and every local window that mints its token with `scripts/bot-token.mjs`. On 5 Dec 2026 it ran out three times:

- about 01:44 UTC, stalling agent work for about 8 hours (hiccup `2026-12-05-432-github-api-limit-stall.md`);
- 21:21 UTC, reset 21:45:41, while a local window polled two pull requests' checks every 10 seconds with the bot's token (hiccup `2026-12-05-348-bot-rate-limit-from-polling.md`, and `2026-12-05-433-api-limit-spent-again.md`);
- about 22:30 UTC, reset 22:46.

`gh pr checks --watch` polls every 10 seconds unless told otherwise. Every GitHub App installation has its own allowance, so splitting the work across Apps gives each part a budget nothing else can spend. `status.yml` alone ran 513 times between 22:00 and 08:00 UTC, about 60 to 70 calls each (an estimate from the code).

Two things can't move off `chesamel-bot`: the ruleset accepts `Agent review` and `Policy check` only from it, and Roles start only from labels or comments by the Project Manager or `chesamel-bot`. The Reviewer also reviews only pull requests by the Project Manager or `chesamel-bot`.

## Decisions

1. **A third App for local reads (Q1).** A new App, `chesamel-reader`, holds only read permissions (Contents, Issues, Pull requests, Checks, Actions, Metadata), is installed on this repo alone, and keeps its key in the login Keychain like `chesamel-bot`'s, so minting asks for no password. `scripts/bot-token.mjs --reader` mints it. Its own 5,000 calls an hour mean no local window can starve the harness, and a write sent with it by mistake is refused.
2. **`chesamel-bot` only for writes.** Local windows read GitHub (checks, pull request and issue state, lists, logs) with the reader's token, and use `chesamel-bot`'s only to write (comments, labels, issues, pushes, pull requests) and for the free `gh api rate_limit` reading. Never the Project Manager's own `gh` login: a comment posted with it by mistake would count as the Project Manager and restart tickets.
3. **Poll once a minute at most (Q2).** Each local watcher polls no more than once every 60 seconds (`gh pr checks --watch --interval 60`, never the 10-second default), stops as soon as its condition holds, and has a deadline. There is no shared watcher.
4. **Count, then cut (Q3).** The harness's shared GitHub clients count their own calls and print each run's total in its job summary, so one job's spend is visible on its own (#433's "n left" is the shared counter, blurred by concurrent jobs). After a busy evening, the top spenders get cut tickets against #432's goal (under 2,500 calls an hour). #434 (the status issue waits 2 minutes so a burst is one run) goes ahead without waiting for the count.
5. **No new alert (Q4).** #433's line on the status issue ("API: n of 5,000 left", ⚠️ under 500) is enough; nobody is @mentioned. #435 makes runs wait out the limit by themselves. A window about to post a burst of writes reads the bot's allowance first and waits for the reset when under 500 are left.
6. **A housekeeping App for background jobs (Q5, Q6).** A new App, `chesamel-ops`, with Issues write, Contents write and Pull requests read, its key only in the `agents` environment, runs: `status.yml`'s `status` job, `diary.yml`'s `record` job (it writes only the `diaries` branch), and `consolidation.yml`'s read-only `work` job. Everything else stays on `chesamel-bot`: the dispatcher, every Role's work, report and apply jobs, the Reviewer, the `Policy check`, `auto-merge-off`, the production jobs, `usage-limit-wait.yml`, and `consolidation.yml`'s `apply` (it opens the Lesson pull request, which the Reviewer must see), `answer` (it pushes to, edits and auto-merges that pull request) and `alert`. A busy agent night then can't stop the status issue or the Diaries, and they can't starve the agents.
7. **Reader and housekeeping stay separate Apps (Q7).** The reader's key lives only on the Mac and can't write; the housekeeping key lives only in Actions. A polling window can't spend the status issue's budget.
8. **One map and a test (Q8).** One list in the repo names every job that mints an App token and the App it uses, with the rule for choosing. A test fails CI when a job mints a token that isn't on the list or uses a different App, as the API budget and allowed-bots tests do today.

## Consequences

- Four Apps instead of two: `chesamel-bot` (agent work, required checks, anything that starts agents or opens a pull request, and local writes), `chesamel-maintainer` (workflow pushes, "always ask"), `chesamel-reader` (local reads) and `chesamel-ops` (status, Diaries, Consolidation's read-only `work`). Each has its own 5,000 calls an hour.
- Two more keys to guard: the reader's in the login Keychain, the housekeeping one in the `agents` environment.
- #433's API budget step reports the App its job minted, and the status issue's line shows both `chesamel-bot` and `chesamel-ops`.
- The Actions job token's own limit (1,000 requests an hour per repository, which failed six forwarder runs and a `Policy check` on 5 Dec) is a separate budget, handled by #435.
- Until each App exists, its jobs and windows stay on `chesamel-bot`; windows follow decision 3 with the bot's token meanwhile.
