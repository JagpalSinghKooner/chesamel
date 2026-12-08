# Local windows claim tickets, and a green Agent review clears every wait but the gates

Decided by the Project Manager on 5 Dec 2026 in a Deciding window ("Decider"), Q1 to Q8 on #430. Amends ADR-0009 (the bootstrap exception, decision 13's rule paths, who merges) and ADR-0010 (decision 3's "changing or deleting one still waits").

Amended by ADR-0017 (8 Dec 2026): a local window may build tickets in parallel, each in its own subagent and worktree, claimed with `ready-for-agent` off.

## Why

Nothing moved unless the Project Manager was at the desk: each local window needed a pasted prompt, and agent pull requests waited for their tap. Facts checked on 5 Dec (#430):

- Three windows each wrote a next-window prompt naming #360 on 4 Dec, and nothing on GitHub showed who held it. One window built it (PR #423).
- `in-progress` can't mark a local claim: the dispatcher counts it against the 3 agent slots (`MAX_IN_FLIGHT` in `.github/agents/engine.ts`).
- `chesamel-bot` has no Workflows permission (ADR-0009 decision 26), so no Site Agent can push `.github/workflows/**`.
- The `Policy check` held every rule-path and out-of-scope change for the Project Manager (#397 and #403 waited on design tokens), though `Agent review` had already checked them.

## Decisions

1. **Claims (Q1).** A local window claims a ticket with the `claimed` label plus a comment "Claimed by <session name>", and takes the label off when its pull request merges or the window stops. A window checks the label before starting anything. Never `in-progress`.
2. **Two local roles (Q2).** Decider and Builder, each with one standing prompt in `docs/agents/local-windows.md`, which replaces next-window prompts. At most 1 Decider and 2 Builders at once.
3. **A green `Agent review` clears the waits (Q3).** With `Agent review` (from `chesamel-bot`) and every other check (`Build and test`, `URL parity on Preview`, `Cloudflare Pages`) green on the head commit, the `Policy check` clears every approval-only wait except the Project Manager's list:
   - the **gates**: `.github/workflows/**`, `.github/policy/**`, `.github/CODEOWNERS`, `site-agents/**`, `.claude/**`, `AGENTS.md`, `docs/adr/**`;
   - **page deletion**: a deleted or renamed file under `src/pages/` or `src/content/`;
   - **URLs and redirects**: `public/_redirects`, `public/_headers`, `urls/**`, `astro.config.mjs`;
   - **forms and HubSpot**: the files listed in `AGENTS.md`.

   So design tokens, out-of-scope changes (Role scope, #95), changed or deleted tests, `docs/agents/**` (hiccup files included), `GLOSSARY.md` and `.github/agents/**` no longer wait for the Project Manager. Production-red, AI attribution and a Change Request's missing Requester are never cleared by a review.
4. **Bootstrap narrowed to gate tickets (Q4).** Only a ticket that must change a gate is worked from a local window. Every other rule-path ticket gets one `role:` label and runs on GitHub Actions; each pull-request Role's never-touch list now names only the gates and its own scope.
5. **Keychain (Q5).** The maintainer key stays "always ask". A ticket needing a workflow push waits for the Project Manager's next sitting.
6. **The Builder loop (Q6).** The Builder runs under `/loop`, self-paced. Each round: take the lowest `ready-for-human` ticket without `claimed`, claim it, build it in a fresh subagent or the `overnight-tickets` Workflow (the loop window holds only the queue), push, wait for `Agent review`, approve and merge, post the handoff, unclaim. An unsettled ticket gets `needs-info` and is skipped; one needing a workflow push waits for the Keychain while the loop moves on. Nothing claimable: sleep 20 to 30 minutes. GitHub labels are the only state, so a new Builder picks up where a dead one stopped. The Decider never loops.
7. **Gate pull requests (Q7).** The Builder approves and merges its own gate pull requests in Chrome from the Project Manager's account once `Agent review` and every other check are green. Agent pull requests on page deletion, URLs and redirects, or forms and HubSpot still wait for the Project Manager.
8. **Agents first (Q8).** The Builder starts a ticket only when fewer than 3 tickets carry `in-progress` and none is waiting on the usage limit (#322).

## How it works

- `.github/policy/policy.ts` splits the old `risky-path` failure in two: `risky-path` for the Project Manager's list (`PM_ONLY_PATHS`, plus page deletion and renames) and `awaits-review` for every other rule path and design token. Both, and `role-scope`, are approval-only. `reviewCleared()` reads the head commit's checks; `run.ts` fetches them with `chesamel-bot`'s App token, which the job already holds for posting the check.
- `.github/workflows/review.yml`'s `policy` job starts `policy.yml` on `main` by `workflow_dispatch` after every verdict, so the `Policy check` re-reads the head's checks once `Agent review` is posted. It holds no secret, only `actions: write`.
- The `Policy check` @mentions the Project Manager only for their own list. A wait the review clears says so in its title ("Waiting for a green Agent review") and carries `<!-- policy-check: awaits-review -->` beside the approval-only marker.
- A new push leaves the new head without `Agent review`, so the wait comes back until the Reviewer passes that head too.

## Consequences

- Agent pull requests on tokens, tests, docs and harness logic auto-merge once reviewed; the Project Manager sees them in the merged list, not as a tap.
- The Reviewer is now the only check on `.github/agents/**` and `docs/agents/**`. A send-back still costs a fix round, and the third adds `needs-human`.
- `in-progress` stays the Site Agents' alone; `claimed` is invisible to the dispatcher.
