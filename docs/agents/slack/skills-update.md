# The weekly skills update check

Once a week, on the dispatcher's `slack-due` runs (no `cron:` line), a check compares the copy with his repository and asks in `#web-pm` "Update?" with **Update** (a pull request refreshing the copy, waiting for the Project Manager's Approve on its own `#web-pm` item, #1046) and **Skip** (#972, `docs/agents/slack/skills-update.md`).

#972, ADR-0016 decision 31: "have a way to check periodically if there is an update then ping me on Slack to ask to update it or not".

Our copy of Matt Pocock's skills is in `site-agents/skills/mattpocock/` (#960), pinned to the commit in its `UPSTREAM.md` and in `SKILLS_COMMIT` in `.github/agents/skills.ts`.

## When it checks

- The check runs in the dispatcher's `slack-due` job, so on every normal dispatcher run except the Slack relay's own. There is no `cron:` line.
- It compares at most once a week. When it can't read his repository, it tries again a day later.
- The time of the last check is kept in the Actions cache. The job restores the newest `skills-check-*` entry before the step and saves a new one after it.
- If the cache entry is lost, the next run checks again. It still doesn't ask twice about the same change, because it finds the earlier question in `#web-pm`'s recent messages.

## What it compares

It reads his default branch and our copy on `main`: 4 GitHub calls, reads only (the `slack-due` token's Contents write, which #945's `request-done` already needs, covers it). The files are compared by git blob sha and mode:

- his `LICENSE`
- every file in the skill folders we copied

It never compares the files the copy leaves out (`README.md`, `CLAUDE.md`, `AGENTS.md`, `GLOSSARY.md`, `docs/`, `in-progress/` and the like). A folder we copied that is gone from his repository is named, and our copy keeps it as it is.

## The question

When the copy and his repository differ, one message goes to `#web-pm`. It says "Update?", lists the changed files (at most 20), links his compare view and has two buttons, **Update** and **Skip**.

It asks once per change of his. The fingerprint is his content of our folders, not his commit, so a commit that touches only other skills asks nothing. Skip, or no answer, waits for his next change: an unanswered question is never asked again, and its buttons keep working.

The message carries Slack metadata (`chesamel_web_pm`, kind `skills-update`). It isn't a ticket's item, so a typed reply in its thread is never copied onto a ticket.

## The buttons

Only the Project Manager's press counts (`pmStep`). The handlers are in `.github/agents/slack-pm-skills.ts`, registered in `PM_BUTTONS`.

- **Update** opens one pull request on branch `skills-update-<his commit>`, built on `main` with the git data API:
  - his added and changed files are copied
  - his removed files are deleted
  - the pin moves in `UPSTREAM.md` and `skills.ts`

  It turns auto-merge on. `site-agents/**` is on the Project Manager's list, so it merges only after their approval: since #1046 (ADR-0018 decision 3), their Approve on its own `#web-pm` item, posted once its `Agent review` is green (`docs/agents/slack/pm-list-approve.md`). The Update button only opens it.

  Pressed again, it only links the open pull request. An Update for a newer commit closes the older pull request. An older message's Update never replaces a newer open pull request and never takes the copy back to before its pin. A branch left by an earlier press (a failed run, or a closed pull request) is moved to the new commit. A GitHub error tells the thread and fails the run.
- **Skip** writes nothing.

## Where it lives

- Rules: `.github/agents/skills-update.ts`
- Reads: `.github/agents/skills-read.ts`
- The check: `.github/agents/skills-update-check.ts`
- The buttons: `.github/agents/slack-pm-skills.ts`
- Tests: `tests/site-agents-skills-update.spec.ts`

The `slack` job's chesamel-bot token has Pull requests write for the Update pull request.

A skill renamed upstream also needs its Role's plugin in `.claude-plugin/marketplace.json` and `ROLE_SKILLS` changed. Until then `tests/site-agents-skills.spec.ts` fails on that pull request.
