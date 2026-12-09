# Trust comes from who holds the key, not from chesamel-bot

Date: 9 Dec 2026. Decided by the Project Manager in a Deciding session after a full security review (#1134). Amends ADR-0016, ADR-0017 and ADR-0018. The fix tickets are sub-issues of #1134.

## Context

A read-only review of the whole system (GitHub Actions, identities and approvals, prompt injection, the Slack relay, secrets, supply chain, the site and operations) found one chain that runs end to end:

1. Text from outside (a Slack request, an attachment, a ticket, a pull request body, a live page) carries instructions.
2. The Coordinator turns a Slack request into a ticket written by `chesamel-bot`, which the builder Roles read as trusted.
3. A builder Role can run any code: `engine.ts` allows `Edit`, `Write`, `npm run`, `npx playwright` and `git`, so writing a script and running it is allowed. The allow-list is not a sandbox.
4. That code holds `chesamel-bot`'s write token (in `GH_TOKEN` and in `.git/config`) and the Claude login token, with no network limit.
5. With the token it can post a `slack-approved-pm` record for its own head, and the `Policy check` takes it as the Project Manager's approval, their list included (#1046).
6. Only GitHub's code-owner review, which ADR-0018 decision 4 planned to remove (#1049, #1050), still stops a gate change merging.

The same token can also fake the Project Manager's restart in a `repository_dispatch` payload, lift a pause, close any issue through an `Also:` line, and push to the branches agents read as truth. Code that runs with secrets (`.github/agents/**`, `.github/actions/**`, `scripts/**`, the dependency files) merges on a green `Agent review` alone. Two scripts on the Mac were approving and merging as the Project Manager whenever checks were green; they were stopped on 9 Dec.

The full ranked findings are in the private report linked from #1134.

## Decision

1. **Trust comes from who holds a key, never from the `chesamel-bot` login.** Every record that unlocks a merge, a restart or a change of state is written by an identity no Role's job holds.
2. **A separate approver App, `chesamel-records`, writes every record that stands for a person's press or command in Slack** (#1131, #1199): `slack-approved`, `slack-approved-pm`, `slack-lesson` approvals and rejects, the Undo ticket and its note, opening the Slack request issue, and a record of each pause, resume and close press. Its key lives only in the dispatcher's `slack` job step, never in an apply job, because those act on a model's output. The `Policy check` and every reader trust only that App's login for these records. Each record names the run that wrote it and the Slack press (user and action id). Records written before this are no longer trusted. Records written outside the `slack` job are machine state, not a person's say-so (`slack-undone`, `pr-send-back`, `slack-preview`, `slack-preview-reminded` and the intake-state edits), so they stay with `chesamel-bot`; decision 4 protects them, since no model holds its write token. *(Narrowed on 9 Dec 2026, answering #1131: the first wording also named records the `slack` job doesn't write, which clashed with keeping the key in that one job.)*
3. **GitHub re-checks Slack's signature.** The Worker forwards the signed request, and the `slack` job verifies it with the signing secret before acting, so a stolen relay key or a changed Worker can't fake a press.
4. **Builder Roles run with a read-only token.** A separate job with no model in it pushes their commits and opens or edits the pull request, as the Harness Developer's `push` job already does. No checkout keeps a token (`persist-credentials: false`). Builders also get a network allow-list, narrower `git` and `npx` rules, no `Read` outside the workspace, and a redaction pass over everything posted.
5. **Code that runs with secrets is on the Project Manager's list:** `.github/agents/**`, `.github/actions/**`, `scripts/**`, `package.json`, `package-lock.json` and `.node-version`, in `PM_ONLY_PATHS` and, while it exists, `.github/CODEOWNERS`.
6. **The dispatcher believes GitHub, not the payload.** It checks `github.event.sender`; a kind only the Project Manager may cause (restart, resume) is accepted only when the event that caused it came from their own account.
7. **The code-owner rule is removed only after decisions 2 to 6 have merged.** Until then #1133 stays on `hold` and #1050 waits. After that, the Project Manager approves their list in one of the two ways decision 8 names: their Slack Approve, or a chat-agreed GitHub approval from a local window through their Keychain-held token. They chose this over keeping GitHub's code-owner rule as a separate guard for the system's own files.
8. **Only the Project Manager decides an approval as the Project Manager.** No script, watcher or unattended job approves or merges with their account. In a local window, once the Project Manager has said yes in that chat to named tickets or pull requests, the window may approve those pull requests as them: only those, only at the head commit it showed them (the review names that commit), each with a `chesamel-bot` note saying it was approved after their yes in chat. It never merges as them; merges happen by auto-merge. Away from the laptop, their Approve press in `#web-pm` (ADR-0018 decision 3, made unforgeable by decision 2) does the same job, so both routes stay. The approving login is a fine-grained token limited to Pull requests on this repository (it can review, comment and label, but can't merge, push or change settings), kept in its own keychain that asks the Project Manager each time it is read, so every batch of approvals needs their press at the Mac. Their full `gh` login is signed out of the Mac's command line, and `chesamel-bot`'s key moves to a keychain that locks after each use, as the maintainer key already does. This replaces the approval routes in ADR-0017 and the local-window notes. *(Amended 9 Dec 2026: the first wording retired every approval as them; the Project Manager chose chat-agreed approvals at the laptop and Slack Approve when away, so they need not sit through every ticket.)*
9. **Pause is a freeze.** While paused, every `Policy check` holds and auto-merge is off on open pull requests. Only the Project Manager resumes, and every resume is posted in `#web-pm` naming who and which run.
10. **Security events alert `#web-pm`:** a merge that changes workflows, policy, agent code, actions or the Worker; a change to `people.json` or `channels.json`; a resume; a GitHub ruleset, secret or environment change; and a burst of failed Slack signature checks.
11. **An incident runbook** (`docs/agents/incident.md`) lists, in order and doable from a phone, how to stop everything: freeze, disable Actions, suspend the Apps, rotate keys and Slack secrets, revoke the Claude token, roll back the site.
12. **The repository stays public until the company approves the project** (#97 unchanged). Slack words and attachments stay on GitHub and are public until then; the Project Manager accepts that risk and trusts Requesters to post nothing confidential. Slack message text comes out of public run summaries. Staff email addresses stay in the content: live publishes them, so they are already public (the Project Manager, 9 Dec 2026, closing #1180).
13. **Every finding is fixed before the stakeholder showcase**, because an approval there means going live the same day. Critical first, then High, Medium and Low.

## Facts recorded

Two-factor sign-in is on for the Project Manager's GitHub, Cloudflare, Claude and Slack accounts. They are the only Slack workspace Owner or Admin.

## Considered

- **Keeping a GitHub approval for the system's own files** (workflows, policy, agent code, the Worker, `people.json`) beside the Slack Approve. Recommended, and declined: once the forgery paths are closed, the Project Manager approves through decision 8's two routes rather than GitHub's code-owner rule.
- **Signed records (HMAC) instead of an approver App.** Declined: an App's name is visible on every record, so a forged one stands out by eye.
- **Moving attachments to private storage, or refusing them, while the repo is public.** Declined: risk accepted until #97.
- **Fixing only #1131 and the Project Manager's list before the showcase.** Declined: a tricked builder would still be `chesamel-bot`.

## Consequences

Until decisions 2 to 6 merge, gate changes need the Project Manager's GitHub approval by hand, since the watchers that gave it are gone. After they merge, two keys open the system's rules: the Project Manager's Slack account, guarded by two-factor sign-in, and their pull-request token on the Mac, in a keychain that asks them on every read. The alerts in decision 10 and the freeze in decision 9 guard both. Builder runs get slower by one job. Anything a colleague posts in a request channel is public until the repository goes private.
