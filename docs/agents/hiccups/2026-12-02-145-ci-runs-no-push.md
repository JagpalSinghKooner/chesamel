---
date: 2026-12-02
ticket: 145
cost: three Developer runs on GitHub Actions (about 90 minutes and 170 turns) that ended without a pull request or a question
followUp: "#156 (Role runs say why they stopped)"
---

## What happened

All three build runs for #145 on GitHub Actions ended "success" with no branch pushed, no pull request and no `needs-info`, and refused 6, 3 and 8 commands. The workflow keeps neither the model's final message nor the refused commands, so the reason couldn't be read. The first two also met the rule-path contradiction above; the third had no known blocker. The same run reproduced locally (same context file, model and allowed commands, with GitHub writes blocked) built the whole ticket and stopped only at the blocked push.

## Workaround

The local run's commit was reviewed and pushed as `chesamel-bot`, and its pull request opened as an `agent-pr`, so Agent review and fix rounds run through the harness as usual.
