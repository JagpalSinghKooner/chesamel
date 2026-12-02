# Site Agents learn through Diaries, Consolidation and approved Lessons, kept in git

Since ADR-0009 (decision 28), Diary entries are written by a workflow step from Feedback, never freely by the agent (#25). Timing set by ADR-0009 (29 Nov 2026, decisions 19 and 24): Diaries (#25) and weekly Consolidation (#26) are built in the core team and run from the start, so the agents learn from the parity work. Until Slack exists, the Project Manager approves the weekly Lesson pull request on GitHub; with Slack (#18, #19), Feedback from Slack joins the Diaries and each Lesson gets its own Approve and Reject button. Since ADR-0010 (decision 4, 2 Dec 2026), Consolidation also reads the hiccup files and opens a `needs-triage` ticket for each repeated cause (#177).

Each Site Agent starts every ticket with no memory, so "getting better over time" has to be built around the model, not inside it. Each Role writes a Diary freely, recording what it did and any Feedback it received. Every past ticket, review and correction stays searchable. Consolidation runs weekly or after every 10 finished tickets, whichever comes first. It reads the Diaries, merges repeats, drops contradictions, and proposes Lessons as a pull request. A Lesson only becomes something an agent acts on once the Project Manager approves it. Lessons belong to a Role unless Consolidation promotes them to Company Knowledge. All of it lives as files in Chesamel's own repo.

We rejected three alternatives. Letting agents write lasting memory freely learns fastest, but one wrong lesson gets repeated confidently forever. Retraining the model is costly, and Chesamel could not own the result. Hosted memory services store what agents believe with a third party, the same dependency trap ADR-0001 exists to avoid, and their conclusions are derived automatically rather than approved.

## Consequences

- The Project Manager receives a Lesson pull request roughly weekly and has to review it, or learning stalls.
- A Diary entry is never treated as truth on its own. Only approved Lessons and Company Knowledge are.
