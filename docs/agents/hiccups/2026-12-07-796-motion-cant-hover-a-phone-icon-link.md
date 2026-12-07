---
date: 2026-12-07
ticket: 796
cost: five extra runs of the measuring script, about ten minutes
followUp: none
---

## What happened

Live's homepage Latest Insights shows, on phones, a 56x56 bordered ↗ at the heading's right with no text (`measure.mjs --widths=390 /` printed only `svg 315,101 56x56`). No `measure-live` script prints an `href`, and `text.mjs` lists only links with text, so it wasn't clear where the icon links or whether it changes on hover:

- `motion.mjs --widths=390 "--click=a:has(svg[width='56'])" /` printed `(0 clicked)`: the svg's width isn't an attribute.
- `"--select=.alignwide.is-content-justification-space-between a"` printed `(0 hovered)`, though the icon sits inside such a link.
- `"--click=.alignwide.is-content-justification-space-between svg"` printed `skipped, a link to another page (https://chesamel.com/insights/)`, which gave the link.
- `"--select=.alignwide.is-content-justification-space-between svg"` printed `(1 hovered)` and no change. That covers the svg and what is inside it only, not a change on the link around it.

Separately, a first `--select` with `$=` (`a[href$='/insights/']`) was refused by the runner ("prefix-flag expansion"), and a plain `grep -o` with an interval was sent for approval; `*=` and the Grep tool worked.

## Workaround

Clicking the svg names the link it sits in. Our phone link takes no hover change, from the `(1 hovered)` run; a hover on the link's own box is Unverified: no script reports a hovered link with no text.
