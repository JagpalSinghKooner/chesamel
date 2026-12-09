# The people list from #web-pm

**The people list from `#web-pm`** (#971, ADR-0016 decision 38): the Project Manager's "add @Priya", "add @Priya as content editor" or "remove @Sam" there commits `.github/policy/people.json` on the `slack-people-list` branch and opens or updates one pull request as `chesamel-bot`, which merges only on their approval (since #1046, their Approve on its own `#web-pm` item, `docs/agents/slack/pm-list-approve.md`); a remove passes each of the leaver's open requests to the Project Manager, who then counts as its Requester as after a handover (decision 32, Q32), each thread told "<first name> has this now", and the bot never adds anyone to a Slack channel (`docs/agents/slack/people-list.md`).

#971, ADR-0016 decision 38 (Q32, Q44). Who may use the Slack channels is `.github/policy/people.json`. The Project Manager changes it from `#web-pm` with a top-level message:

| They type | It does |
|---|---|
| `add @Priya` | adds Priya as a Requester |
| `add @Priya as content editor` | adds her as a Content Editor (`as requester` also works) |
| `remove @Sam` | takes Sam off the list |

`@Priya` must be picked from Slack's list, so the message carries her member ID. An `add` or `remove` the bot can't read gets a reply showing how. Only the Project Manager's message counts (`pmStep`); anyone else's is recorded only.

## What happens

- The first name comes from Slack (`users.info`, the bot's `users:read` scope), first word only, since the repo is public. If Slack won't give it, the thread says so and nothing changes.
- The change is a commit to `people.json` on the branch `slack-people-list`, and one pull request from it, opened as `chesamel-bot`. While that pull request is open, the next add or remove goes on it too, and its title and body are rewritten to list every change against `main`. A change that puts the list back to `main`'s closes it.
- `people.json` is on the Project Manager's list, so the pull request merges only on their approval: since #1046 (ADR-0018 decision 3), their Approve on its own `#web-pm` item, posted once its `Agent review` is green (`docs/agents/slack/pm-list-approve.md`). The add or remove command itself approves nothing. It takes effect once it merges: the relay reads the file from `main`.
- The bot never adds anyone to a Slack channel: the Project Manager does that by hand (Q44). The reply says so.
- An `add` of someone already listed as the other kind changes their kind. The Project Manager is never removed or changed from Slack.
- A `remove` passes each of the leaver's open Slack requests to the Project Manager (Q32, settled 8 Dec 2026), who then counts as its Requester, as after a handover (decision 32):
  - the request's marker names the Project Manager, so every later step reads them as the Requester (`withRequester()` in `slack-handover.ts`, #963);
  - the issue gets a `<!-- slack: handed-to-pm -->` comment saying why;
  - the request's thread is told "<first name> has this now", the Project Manager's first name from `people.json`;
  - `#web-pm` lists them, each with its ticket and Slack thread. The Project Manager can hand any of them on as usual ("handing this to Priya" in its thread, #963).

  Nothing is cancelled. It happens when the Project Manager types `remove`, not when the pull request merges. If one request can't be passed on, `#web-pm` is told and the rest carry on.

## Gotchas

- The pull request has no ticket and its branch no `<n>-` prefix on purpose: each change comes from `#web-pm`. The `Policy check` then waits for the Project Manager, as `people.json` does anyway.
- Slack's `users:read` scope is new for the bot. Until it is granted, an `add` of someone not yet listed replies that it couldn't read their name, and nothing changes.
- Two changes sent at the same moment: the second one's commit is refused (the file changed under it), the thread says "I couldn't make that change, please send it again", and the run is red. With no pull request open, the second can also reset the branch under the first; its pull request then fails to open and the thread says so too. Send it again.
- A failed write after the commit (the pull request couldn't be opened) leaves the branch with no pull request; the next change resets the branch from `main`, so send that change again.

## Where

- Rules (no network): `.github/agents/slack-people.ts`.
- The `slack` job's side: `.github/agents/slack-pm-people.ts`, registered in `slack-pm-receive.ts`'s `PM_COMMANDS`.
- The `slack` job's `chesamel-bot` token has Pull requests write for the pull request (`dispatcher.yml`).
- Tests: `tests/site-agents-slack-people.spec.ts`.
