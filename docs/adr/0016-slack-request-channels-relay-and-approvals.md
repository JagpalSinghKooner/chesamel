# Slack: Request Channels, a relay with its own App, and what a Slack button may approve

Decided by the Project Manager on 7 Dec 2026, in a local window, re-grilling #18 and #19. Fills in ADR-0009 decisions 10, 11, 12 and 19, and ADR-0004's "Requesters talk only to the Coordinator, in Slack". Tickets: #862 (setup), #863 (the relay), #864 (connect and test), #18 (intake), #19 (Approve, merge, escalation), #865 (the Project Manager's channel).

## Why

ADR-0009 settled that Slack reaches the agents through a Cloudflare Worker calling `repository_dispatch`, and no more. The Project Manager has now opened a free Slack workspace and wants requests organised: "we need it organised so each type of request has a channel", with the Coordinator routing anything posted in the wrong one so "the right channel has the right requests".

## Decisions

1. **Workspace.** The Project Manager's free Slack workspace, Requesters joining as full members. Its 90-day history limit doesn't matter: GitHub keeps the record of every request.
2. **Requests are public.** The repo is public, so tickets carry the Requester's **first name only**, their first message word for word, and its attachments. Each Request Channel's description warns: "Requests here are posted publicly on GitHub. No client or confidential details."
3. **A fifth App, `chesamel-slack`.** The Worker calls GitHub with its own App (Contents write, Metadata read), never `chesamel-bot`'s key, so a leaked Worker key can do less and can be revoked alone. It joins ADR-0012's map of Apps.
4. **The relay.** The Worker's code lives in `worker/`, deploys from GitHub Actions on merge to `main` with a Workers-only Cloudflare token, and `worker/**` joins the Project Manager's list (`PM_ONLY_PATHS`, `CODEOWNERS`), because it is the front door. It verifies Slack's signature, answers within 3 seconds, skips an event it has already handled, reacts 👀 on taking in a request, and, when GitHub can't be reached, says so in the thread ("Couldn't take this in, please post it again") and alerts `#web-pm`.
5. **Posting back.** Workflows post to Slack with a Slack bot token kept in the `agents` environment, through one shared script.
6. **The people list** (ADR-0009 decision 11) is `.github/policy/people.json`: each person's Slack member ID, first name and kind (Requester, Content Editor or Project Manager), on the Project Manager's list. It starts with **the Project Manager only**; Requesters are added once every channel has been tried.
7. **Request Channels.** Five private channels, one per kind of request: `#web-design` (design or layout), `#web-seo` (titles, descriptions, redirects), `#web-blog` (a Blog Post from a document), `#web-content` (wording and images), `#web-fixes` (something broken). Everyone on the list joins all five. Plus `#web-pm`, the Project Manager and the bot only. Each top-level message is one Change Request and its thread holds the conversation. A direct message to the bot is pointed to the channels.
8. **The channel is a hint; the Coordinator routes.** The Coordinator judges a request by what it asks, and the stricter rule wins. A request in the wrong channel is reposted in the right one (name, words quoted, attachments), the old thread links to it, and the conversation carries on there. The ticket keeps the original words and the channel first posted in.
9. **One request, one thread.** A request spanning channels stays one Change Request in the channel of its strictest part: `#web-design`, `#web-seo`, `#web-blog`, `#web-content`, `#web-fixes`, strictest first. This holds for every request that creates tickets.
10. **Broken things.** `#web-fixes` requests become Developer tickets. A fix that puts the site back as it was starts at once; one that changes the design waits for the Project Manager.
11. **Not a request.** A message that asks for no change to the site gets one reply and no ticket.
12. **Attachments** are copied to an `attachments` branch, one folder per request, at most 25 MB a file; larger ones get a reply asking for a link.
13. **Edits and cancelling.** Edits to the first message are ignored; changes go as thread replies. "Cancel" in the thread closes the request's unstarted tickets and puts any in progress to the Project Manager.
14. **Who counts as whom.** The Project Manager's reply in a `#web-pm` thread, from the Slack member ID marked Project Manager, counts as the Project Manager, as their own GitHub comment does. A Requester's reply in their thread answers only that request's question. The Project Manager keeps 2FA on in Slack.
15. **What a Slack button may approve.** Requester Approval, the Project Manager's design go-ahead, and the weekly Lessons: the bot records the press on the pull request and the `Policy check` trusts that record. The Project Manager's list (the gates, page deletion, URLs and redirects, forms and HubSpot) still needs their real GitHub approval. The one exception is a `consolidation` pull request whose only changes are Lessons and Diary entries, which the Project Manager chose to approve Lesson by Lesson in Slack (ADR-0009 decision 19), although `site-agents/**` is a gate.
16. **`#web-pm`** carries what reaches the Project Manager today by @mention (questions for them, `needs-human`, pull requests waiting on them, `production-red`, relay alerts) and the weekly Lessons, with GitHub still the record (#865).
17. **Setup** (accounts, keys, Slack's URLs) is done by the local window in Chrome; the Project Manager answers only Keychain prompts and 2FA codes.
18. **Order.** #862, #863, #864, then #18, #19, #865. The CMS (#15) no longer blocks Slack; the trial (#20) still waits for both.

Added by the Project Manager later on 7 Dec 2026, in the same window (Q25, Q40 to Q52):

19. **Thread replies.** A reply inside a request's thread is passed on as a reply to that request, with no 👀 and no "Received"; only a new top-level message is a new request (#863).
20. **A Request Summary before any work.** In the Project Manager's words: "there should be a confirmation of understanding from the agent to the team member so once they request, the agent confirms their understanding exactly and team member agrees to it so its built." After any clarifying questions the Coordinator posts "Here's what I'll do:", a short plain list of the exact changes, with **Confirm**, **Change something** and **Cancel request** buttons. No ticket starts until it is confirmed; a design, layout or SEO request then waits for the Project Manager's go-ahead (#18).
21. **The Request Summary wins.** Every ticket carries the original words and the confirmed Request Summary; the Reviewer and the whole-request check compare the work against the Request Summary where the two differ.
22. **No answer.** One reminder after 24 hours, closed after 5 days, with Cancel request on both messages so nothing loops. Plain calendar time, no working days or holidays, checked on the normal runs with no schedule of its own (the Project Manager, 8 Dec 2026, on #18: "keep it simple ... the company is global").
23. **Late changes.** An addition in the thread is read as part of the same request and gets a revised Request Summary: before work starts the tickets are rewritten; during the build it becomes a new ticket behind the running one; after it is live the request reopens with a new ticket. Something unrelated is asked to be posted as a new request.
24. **Stricter changes.** An addition that makes the request stricter (a content change becoming a design change) brings the stricter rule from then on; the request stays in its thread.
25. **Additions by others.** Any listed person's addition is folded into a revised Request Summary that the original Requester confirms.
26. **Stand-ins.** In the Project Manager's words: "if original person is on holiday we need to find better way to handle otherwise it will never be done." Once a Request Summary's or a Preview's 24-hour reminder has gone unanswered, anyone listed who has posted in that thread, or the Project Manager, may confirm, cancel, approve or ask for changes instead, and the record names them (#18, #19).

## Considered

- **Socket Mode** instead of a Worker: needs a process always running, which this setup has nowhere to host.
- **Reusing `chesamel-bot`'s key in the Worker:** one fewer App, but its key can push and merge.
- **One channel for everything:** simpler, but the Project Manager wants each kind of request in its own place.
- **Trusting the channel** to decide the rules: would let a design change skip the go-ahead by being posted in `#web-content`.
- **Confirming only vague requests:** quicker for clear ones, but a quick message is often clear to its writer and not to the agent; one Confirm costs less than a wrong build.
- **Only the original Requester confirms and approves:** simplest, but a holiday would stall the request indefinitely.
- **Slack buttons for every approval:** would put the riskiest paths behind a Slack account rather than the Project Manager's GitHub login.
- **A private store for attachments:** agents would need another key to read it; requests are public anyway (decision 2).

## Consequences

- A fifth App and its secrets to keep; a Worker to keep deployed.
- The `Policy check` gains a second kind of approval (a recorded Slack press) with a fixed list of what it can clear.
- Requests, first names and attachments are public.
