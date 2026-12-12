# Incident runbook

What the Project Manager does when a key may have leaked or an agent is misbehaving (#1166, ADR-0019 decision 11). Work down the steps in order and stop when the trouble is contained. Each step is one line: what to do, where, and **Phone** or **Laptop**. A **Phone** step works in the phone's browser (switch it to the desktop site for GitHub's and Cloudflare's settings pages) or in the Slack app. A **Laptop** step needs the Mac.

Repository settings: `https://github.com/JagpalSinghKooner/chesamel/settings`. The `agents` environment's secrets: `https://github.com/JagpalSinghKooner/chesamel/settings/environments`, then `agents`.

The pages named for GitHub, Slack, Cloudflare and Anthropic were written from this repository, not clicked through: try the whole runbook once on a quiet day and fix any step whose page has moved.

## 1. Stop it (minutes)

1. **Phone** Freeze: in Slack's `#web-pm`, post `pause` on its own as a new message; the reply links the `paused` issue (`docs/agents/slack/pm-close-pause.md`).
2. **Phone** If Slack is the trouble, freeze from GitHub instead: open any issue from your own account and add the `paused` label.
3. **Phone** Check the freeze: within a few minutes the open pull requests' auto-merge is off (Pull requests tab, each one shows "Enable auto-merge", not "Disable auto-merge").
4. **Phone** Stop auto-merge everywhere: Settings, General, Pull Requests, untick "Allow auto-merge" (fix rounds and harness pushes would otherwise turn it back on, #1243).
5. **Phone** Turn off auto-merge by hand on any open pull request still showing "Disable auto-merge" (open it, press "Disable auto-merge").
6. **Phone** Cancel running work: Actions tab, filter "In progress" and "Queued", open each run, press "Cancel workflow".
7. **Phone** Disable Actions: Settings, Actions, General, note which choice is selected, then "Disable actions", Save. Nothing runs after this, the pause's own workflow included, so do steps 1 to 5 first.
8. **Phone** Suspend `chesamel-bot`: `https://github.com/settings/installations`, Configure beside it, "Suspend" at the bottom.
9. **Phone** Suspend `chesamel-ops` the same way.
10. **Phone** Suspend `chesamel-reader` the same way.
11. **Phone** Suspend `chesamel-maintainer` the same way.
12. **Phone** Suspend `chesamel-slack` the same way (the Slack relay can then send nothing to GitHub).
13. **Phone** Suspend `chesamel-records` the same way (no Slack press is recorded, and no new Slack request is opened, until it comes back).
14. **Laptop** Stop any local window: in each Claude Code window press Esc, type `/exit`, then lock the keys with `security lock-keychain ~/Library/Keychains/chesamel-bot.keychain-db` and the same for `chesamel-maintainer.keychain-db`. Away from the Mac, steps 8 to 13 already stop it reaching GitHub.
15. **Phone** Roll back the site if production is wrong: Cloudflare dashboard, Workers & Pages, the Pages project, Deployments, the last good production deployment (the status issue's "last good" line names its commit), "…", "Rollback to this deployment".

## 2. Change every key that may have leaked

Revoke first (the old key stops working at once), then put the new one where it lives. Revoking is a **Phone** step; putting a new key in usually needs the **Laptop**, because a GitHub App key downloads as a file.

16. **Phone** Revoke a GitHub App's key: `https://github.com/settings/apps/<app>` (for example `chesamel-bot`), Private keys, "Delete" beside each old key.
17. **Laptop** Make its new key: the same page, "Generate a private key"; paste the downloaded file's whole text into that App's `…_PRIVATE_KEY` secret in `agents` (`chesamel-reader` has none: step 18 only), then delete the file.
18. **Laptop** For `chesamel-bot`, `chesamel-maintainer` and `chesamel-reader`, also replace the Mac's copy in Keychain Access (`chesamel-bot-private-key` in `chesamel-bot.keychain-db`, `chesamel-maintainer-private-key` in `chesamel-maintainer.keychain-db`, `chesamel-reader-private-key` in the login keychain).
19. **Phone** Rotate the Slack signing secret: `https://api.slack.com/apps/A0CPVHUS1N3/general`, App Credentials, Signing Secret, "Regenerate".
20. **Phone** Revoke the Slack bot token: `https://api.slack.com/apps/A0CPVHUS1N3/oauth`, "Revoke All OAuth Tokens", then "Reinstall to Workspace" to get a new `xoxb-` token.
21. **Phone** Put both new Slack values in `agents` (`SLACK_SIGNING_SECRET`, `SLACK_BOT_TOKEN`): the workflows read them there, and the next Worker deploy copies them from there.
22. **Phone** Put both in the Worker now: Cloudflare dashboard, Workers & Pages, `chesamel-slack-relay`, Settings, Variables and Secrets, edit `SLACK_SIGNING_SECRET` and `SLACK_BOT_TOKEN` (and `CHESAMEL_SLACK_PRIVATE_KEY` after step 17 for `chesamel-slack`).
23. **Phone** Stop the Claude token being used: delete `CLAUDE_CODE_OAUTH_TOKEN` from `agents`, so no run can read it.
24. **Phone** Revoke the Claude token at Anthropic: sign in at `https://claude.ai`, Settings, and remove the Claude Code token or sign out of all sessions there.
25. **Laptop** Make a new Claude token with `claude setup-token` and put it in `agents` as `CLAUDE_CODE_OAUTH_TOKEN`.
26. **Phone** Roll the Cloudflare tokens: `https://dash.cloudflare.com/profile/api-tokens`, "Roll" beside the Pages token and the Workers token, and paste each new value into `agents` (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_WORKERS_TOKEN`).
27. **Phone** Revoke the Project Manager's approval token (#1167) if it may have leaked: `https://github.com/settings/personal-access-tokens`, Revoke; make a new one on the **Laptop** into its own keychain.
28. **Phone** If one of your own accounts may be in use by someone else: GitHub `https://github.com/settings/sessions` and Slack's "Sign out of all other sessions", then change that password.

## Every key and where to revoke it

| Key | Where it lives | How to revoke it |
| --- | --- | --- |
| `chesamel-bot` (`CHESAMEL_BOT_APP_ID`, `CHESAMEL_BOT_PRIVATE_KEY`) | `agents`; the Mac's `chesamel-bot.keychain-db` | Suspend (step 8); delete its key (step 16); new key in both (steps 17 and 18) |
| `chesamel-ops` (`CHESAMEL_OPS_APP_ID`, `CHESAMEL_OPS_PRIVATE_KEY`) | `agents` | Suspend (step 9); delete its key (step 16); new key (step 17) |
| `chesamel-reader` | the Mac's login keychain only | Suspend (step 10); delete its key (step 16); new key on the Mac only (steps 17 and 18) |
| `chesamel-maintainer` (`CHESAMEL_MAINTAINER_APP_ID`, `CHESAMEL_MAINTAINER_PRIVATE_KEY`) | `agents`; the Mac's `chesamel-maintainer.keychain-db` | Suspend (step 11); delete its key (step 16); new key in both (steps 17 and 18) |
| `chesamel-slack` (`CHESAMEL_SLACK_APP_ID`, `CHESAMEL_SLACK_PRIVATE_KEY`) | `agents`; the Worker | Suspend (step 12); delete its key (step 16); new key in both (steps 17 and 22) |
| `chesamel-records` (`CHESAMEL_RECORDS_APP_ID`, `CHESAMEL_RECORDS_PRIVATE_KEY`) | `agents` | Suspend (step 13); delete its key (step 16); new key (step 17) |
| `SLACK_SIGNING_SECRET` | `agents`; the Worker | Regenerate (step 19); new value in both (steps 21 and 22) |
| `SLACK_BOT_TOKEN` | `agents`; the Worker | Revoke and reinstall (step 20); new value in both (steps 21 and 22) |
| `CLAUDE_CODE_OAUTH_TOKEN` | `agents` | Delete (step 23); revoke at Anthropic (step 24); new one (step 25) |
| `CLOUDFLARE_API_TOKEN` (Pages: rollback and Preview retry) | `agents` | Roll (step 26) |
| `CLOUDFLARE_WORKERS_TOKEN` (deploys the Worker) | `agents` | Roll (step 26) |
| `CLOUDFLARE_ACCOUNT_ID` | `agents` | A name, not a key: nothing to revoke |
| `CLOUDFLARE_PAGES_PROJECT` | `agents` | A name, not a key: nothing to revoke |
| The Project Manager's approval token (#1167) | the Mac, in its own keychain | Revoke (step 27) |

An App's ID isn't secret: deleting its key is what revokes it. A new secret a workflow reads gets a row here in the same pull request (`tests/site-agents-incident.spec.ts` fails otherwise).

## 3. Start again

29. **Laptop** Find out what happened before undoing anything: the Actions runs, the merged pull requests and the `#web-pm` alerts since the trouble began.
30. **Phone** Unsuspend each App you suspended (steps 8 to 13), only once its key is new.
31. **Phone** Enable Actions again: Settings, Actions, General, the choice you noted at step 7, Save.
32. **Phone** Re-run the last "Slack relay deploy" run from the Actions tab, so the Worker gets every secret from `agents` again.
33. **Phone** Tick "Allow auto-merge" again: Settings, General, Pull Requests.
34. **Phone** Resume: post `resume` on its own in `#web-pm`, or close the `paused` issue from your own account; the resume turns auto-merge back on for the pull requests the freeze marked.

## Things to know

- Since #1240, `chesamel-bot` closing the `paused` issue counts as a resume only with `chesamel-records`' record of your `resume` in `#web-pm`, so neither App's leaked key alone can lift the freeze: `pause.yml` reopens the issue. With both leaked, suspend both early (steps 8 and 13).
- The Worker deploy copies its secrets from `agents` each time, so a value changed only in the Worker (step 22) is overwritten by the next deploy unless `agents` has it too (step 21).
- With Actions disabled no check runs, so nothing merges, but the production check's automatic rollback doesn't run either: roll back by hand (step 15).
