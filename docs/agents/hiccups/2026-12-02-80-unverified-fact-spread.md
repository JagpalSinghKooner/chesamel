---
date: 2026-12-02
ticket: 80
cost: #92 briefly blocked, and corrections posted on #92, #153 and #159
followUp: ADR-0010 decision 5 (evidence for facts), its own ticket
---

## What happened

The #80 window said live's Founders' bios load only on a click. Nobody checked it. It went into #153's handoff and #159's description, and briefly blocked #92. On live the bios are already in the page; a click only opens the panel. Handoffs and comments aren't reviewed the way pull requests are.

## Workaround

The #80 window checked live with `text.mjs` and posted corrections on #92, #153 and #159.
