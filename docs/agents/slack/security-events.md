# Security events in #web-pm

**Security events** (#1170, ADR-0019 decision 10, finding M12 on #1134): each one posts a single top-level message in `#web-pm` (the `project-manager` channel in `.github/policy/channels.json`). The message says what changed, who changed it and where, with a link. It never includes a message's words or an issue's body. The rules and wording are in `.github/agents/security-events.ts`. Tests are in `tests/site-agents-security-events.spec.ts`.

The Project Manager, 9 Dec 2026 (#1134 grill): "No message text or body content in the alert; names and links only." Never a `cron:` line. No secret in any job that runs a model.

## What posts, and where from

| Event | Posted by | Once because |
|---|---|---|
| A merge to `main` that changes `.github/workflows/**`, `.github/policy/**`, `.github/agents/**`, `.github/actions/**` or `worker/**` | `security-events.yml` `merge` (`security-events-run.ts MODE=merge`, `mergeAlert()`) | One push starts one run |
| `people.json` or `channels.json` changes | The same message, which names them first | They sit under `.github/policy/` |
| A branch protection rule is created, edited or deleted | `security-events.yml` `branch-protection` (`branchProtectionAlert()`) | One event starts one run |
| A ruleset, an Actions secret, an environment (its deployment branch rules included) or an environment secret is added, changed or removed | `status.yml` `status` (`status.ts`'s `watchSettings()`, `settingsChanges()`, `settingsAlert()`) | The status issue keeps a hidden settings line, and a change is posted only when GitHub differs from it (see below) |
| The team resumes | `pause.yml` `guard` (#1165, `resumedMessage()` in `pause-rules.ts`) | One resume event starts one run |
| More than 5 failed Slack signature checks in 10 minutes | The Worker (`noteBadSignature()` in `worker/src/relay.ts`) | A mark in `SLACK_EVENTS` lasts 10 minutes, so a long burst posts at most once every 10 minutes |

## The merge alert

It names the areas the merge changed (workflows, policy, agent code, actions, the Worker), then `people.json` and `channels.json` when either changed. It then lists the first 10 changed files on the watch list and links the pull request (from the squash subject's last `(#n)`) and the commit. It ends with the pusher and the run.

`security-events.yml` reads the changed files with `git diff --name-only <before> <after>` from a checkout that holds every commit's tree but no file contents (`fetch-depth: 0`, `filter: blob:none`). If that fails, it compares the commit with its first parent. If that also fails, it uses the push event's own file lists. It makes no GitHub API call and mints no App token.

## The settings check in the status run

Each status run reads the following, and gives each item a fingerprint:

- the rulesets and environments, read with its own token, plus each environment's deployment branch rules;
- the Actions secrets and environment secrets, read with a separate read-only token. GitHub gives each secret's name and dates, never its value.

The issue body keeps these fingerprints in a hidden line, `<!-- status: settings … -->`, above the compared sections.

- **First reading:** a kind of setting seen for the first time is a baseline. Nothing is posted.
- **A change:** an item added, changed or removed is posted once. The run then keeps the new reading, so the next run finds nothing new.
- **A failed post:** if Slack fails, or `SLACK_BOT_TOKEN` is missing, the old line stays, so the next run posts it again.
- **A failed read:** if a kind can't be read, the run keeps it as it was and warns. It is compared again on the next run.

Secrets are read by the `settings-token` step: chesamel-ops (or chesamel-bot, until chesamel-ops exists) with `permission-secrets: read` and `permission-environments: read`. Its key is mapped in `.github/agents/apps.ts` as `SETTINGS_TOKENS`. If the App lacks those permissions, the step fails but `continue-on-error` lets the status rewrite carry on. In that case secrets aren't watched, and each run says so.

The status run starts on queue events, not on a schedule (#265). A settings change is therefore posted by the next status run, usually within minutes.

## The Worker's burst alert

Each request refused for a bad Slack signature still gets its 401 straight away. It is also counted in the `SLACK_EVENTS` KV namespace, under `security:bad-signatures`, which keeps the times of up to 50 failures from the last 10 minutes. The first time more than 5 are inside the window, one message goes to `#web-pm` (`ALERT_CHANNEL`). It gives the count and links the incident runbook (`docs/agents/incident.md`). After that, a `security:bad-signatures-alerted` mark holds further messages for 10 minutes. A KV or Slack error is logged and never changes the 401.
