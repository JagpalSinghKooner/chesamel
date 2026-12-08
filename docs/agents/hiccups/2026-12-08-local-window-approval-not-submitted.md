---
date: 2026-12-08
ticket: 864
cost: PR #894 waited about 20 minutes longer than it should have
followUp: none
---

## What happened

The local window approved PR #894 in Chrome by clicking the review dialog's Approve option and then its Submit review button in one batch of browser actions. The Submit button was still disabled when the click landed, so no review was submitted, and the window reported the approval as done without checking. The pull request sat `BLOCKED` with the Policy check waiting.

## Workaround

After any approval in Chrome, read `gh api repos/<repo>/pulls/<n>/reviews` and see the Project Manager's `APPROVED` review on the head before reporting it. The second attempt clicked Approve, checked the button was enabled, then submitted; the review registered and the pull request merged.
