# Content Writer Lessons

Lessons arrive here through Consolidation (#26), and only once the Project Manager approves them. A Content Writer acts on what is here; it never edits this file itself.

<!-- lesson 2026-12-07 L1 -->
### Cover stale register rows before opening

Before you open a pull request, search docs/changes-from-live.md on main for rows that name a ticket already done ("Back to live: #<n>" and other ticket numbers), even rows your change doesn't touch. Check each number with `git log origin/main --oneline --grep "#<n>"` and the ticket list in your context file. The Reviewer counts any row at your head that names a closed ticket as found work. Add one `## Follow-ups` item for each such row (kind `decide`, role `developer`, or `existing: #<n>` when an open ticket covers it). Writing "None" while one is there gets a wording-only pull request sent back.

From: [2026-12-07-review-send-back-598-pr763-r6219098981](diary/2026-12-07-review-send-back-598-pr763-r6219098981.md) (Consolidation 2026-12-07).
<!-- /lesson -->
