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
27. **Requests are grilled.** In the Project Manager's words: "requests with agents need to work like a conversation, it should be like working in a team." The Coordinator works the request as the Project Manager does locally with Matt Pocock's `grilling` skill: rounds of at most 3 plain numbered questions, each with its recommended answer so "yes" accepts it, asking only what the settled answers make askable, until nothing is open; then "Here's what I'll do". Typed replies are read and the summary revised without a button (8 Dec 2026, Q15, Q18 on #18's follow-ups).
28. **Two steps before work.** After the summary, "Is that everything before I start?" with **That's everything, start** and **Add something**; work starts only on the first. Typing "cancel" or Cancel request stops it at any point before work starts (Q15, Q16).
29. **Whose answer.** The Requester answers what they want; the Project Manager's decisions (brand, the design system, anything risky or costly) go to `#web-pm` and the thread says it waits for them. Every answer goes into the request's and each ticket's Settled decisions; an answer that sets a lasting rule is put to the Project Manager before it reaches `GLOSSARY.md` or an ADR, never written from Slack (Q19, Q20).
30. **Nothing outside the chain.** A Slack request's ticket can't start, and its pull request can't merge, unless the request was grilled and confirmed with "That's everything, start"; anything else goes to the Project Manager (Q21).
31. **Matt Pocock's skills, our own copy.** The Roles load skills from a copy of github.com/mattpocock/skills (MIT) kept in this repository and installed through claude-code-action's `plugins` and `plugin_marketplaces`, never from his repository at run time: Coordinator `grilling`, `domain-modeling`, `to-tickets`, `triage`; Developer and Harness Developer `implement`, `tdd`, `diagnosing-bugs`, `codebase-design`, `pr`, and the Harness Developer also `writing-for-agents`; Reviewer `code-review`; SEO Specialist `research`; none for the Content Writer and Designer, and no skill from his `in-progress` folder. Once a week, on the normal runs (no `cron:` line), a check compares the copy with his repository and asks in `#web-pm` "Update?" with **Update** and **Skip**; Update opens a pull request the Project Manager approves (Q18, Q22 to Q26).
32. **Handover.** The Project Manager may confirm, change, cancel or approve for a Requester at any time. A Requester may hand a request over by typing it ("handing this to Priya"); the named listed person then counts as the Requester (Q13).
33. **Cancelling built work.** Every ticket works on its own branch and pull request, so cancelling closes them unmerged and `main` never sees them. A part already live is never undone automatically: it goes to the Project Manager with a link (Q8, Q14).
34. **Undo.** The Project Manager may undo one live change (a button in `#web-pm` or "undo"); a Role builds the reverse as its own pull request, which passes every check and waits for the Project Manager's approval, and the thread is told "Undone, now live". The whole-site rollback stays for a red production check only (Q17).
35. **Overlaps.** Two open requests on the same page or component are spotted by the Coordinator, both threads are told, and they are combined or built one after the other; a contradiction goes to the Project Manager (Q29).
36. **Urgent.** A breakage (the site broken, legal, losing business, not the word "urgent" alone) is `priority:high` and pings the Project Manager in `#web-pm`; a typo never is (Q30).
37. **Status.** "Where's my request?" in a thread gets a plain status at once ("2 of 3 tasks done, the design part waits for Jag's go-ahead") (Q31).
38. **The people list from Slack.** The Project Manager adds and removes people from `#web-pm` ("add @Priya", "remove @Sam"); a leaver's open requests go to them to reassign or cancel; nobody else may (Q32).
39. **Running late.** Work paused more than about 30 minutes (the usage limit, an outage) tells the thread "Running late, picking this up again around <time>", and again on resuming (Q33).
40. **Edits and deletions.** An edited request gets one reply asking for the change as a reply. A request deleted before "That's everything, start" is cancelled, with "Your message was deleted, so I've cancelled this. No work had started."; after that, it goes to the Project Manager (Q34).
41. **Parked follow-ups never hold their parent.** A `parked` follow-up never keeps its parent open nor blocks a ticket that waits on that parent (Q11, #948).
42. **The Project Manager's press counts twice.** The Project Manager is a named stand-in, so their Approve after a Preview's reminder, on a change that also waits for their own Approve (design, layout, SEO or strict), counts as both the Requester's Approve and their own (#953, the Project Manager, 8 Dec 2026).
43. **"It's live" for a superseded check.** A merge whose own production check was superseded (#292) loaded no page; the next passing check whose commit holds it (one of `main`'s 10 newest commits up to it) tells its thread "It's live" (#953).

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
