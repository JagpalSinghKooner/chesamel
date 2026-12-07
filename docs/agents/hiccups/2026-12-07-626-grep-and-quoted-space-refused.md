---
date: 2026-12-07
ticket: 626
cost: two refused commands and a few minutes
followUp: none
---

## What happened

The session had no Grep tool, and the plain `grep -n -E "^#{2,4} " .site-agent/context.md` that the run rules allow in its place was refused ("requires approval"). Passing a selector with a space as `--text=.seoworks-call-to-action\ p` was also refused ("Contains backslash-escaped whitespace").

## Workaround

Read the context file in pages with the Read tool, and quoted the whole argument instead: `"--text=.seoworks-call-to-action p"`.
