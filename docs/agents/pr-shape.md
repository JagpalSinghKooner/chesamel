# The pull request's shape

Every builder run's context file carries this card (#1037), in place of the handoff guide. The guide, `docs/agents/handoff.md`, is looked up, never read whole: when your work touches the engine, Grep it for the heading you need (`## How the harness runs a ticket`, `## Parallel windows`, `## Finishing a ticket`, `### Measuring live`) and read that section. The Reviewer checks your pull request's shape against this card.

## The body, in this order

1. **`## For the Project Manager`**, only when the pull request touches a path on the Project Manager's list (the gates, page deletion, URLs and redirects, forms and HubSpot): two or three plain sentences on what it changes for them, anything they must do by hand, and what could go wrong. No code, file paths or jargon.
2. **`Ticket: #<n>`** on its own line. Never put `close`, `fix` or `resolve`, in any form, right before an issue number anywhere in the body: GitHub would close that issue on merge.
3. **For a Change Request** (its parent is a `change-request` or a Slack request): a `Requester: <first name>` line and the Requester's original words as a `> …` quote.
4. **What changed and why**, in a few lines, with whatever your run rules ask for (the register rows, the measurement table, screenshots, each Required step's command and what it printed).
5. **`## Follow-ups`**: "None", or one bullet per piece of work found but not done, exactly:

   `- role: <developer|content-writer|seo-specialist|designer|harness-developer> | brief: yes|no | kind: copy-live|decide | what: <a short title> | where: <page or file> | source: <where you found it> | priority: high|medium|low`, optionally ending `| existing: #<n>`.

   No field may hold a `|`. Every item needs a priority.
6. **`## Handoff` last**, with these four fields and no heading of its own (the after-merge workflow adds `## Handoff from #<n>: <title>`):

   ```markdown
   **Landed:** one line on what now works.
   **Settled during work:** each question raised with needs-info and the answer given.
   **Gotchas:** traps the next ticket would otherwise rediscover.
   **For the next ticket:** what it must know or do first, including steps the Project Manager must take by hand.
   ```

   Write only what the next ticket can't learn from the code, the ticket or git history. Every claim about live, production or how the system works names what you checked (the command and what it printed, or a link), or starts with "Unverified:".

No AI attribution anywhere: no co-author trailer, no "Generated with" line.
