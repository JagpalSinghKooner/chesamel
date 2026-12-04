---
date: 2026-12-04
ticket: 349
cost: about five extra browser round trips
followUp: none
---

## What happened

Taking `needs-human` off tickets in Chrome from the Project Manager's account: GitHub's Labels menu sometimes opens under the sidebar with a loading spinner in its filter box. In that state a click on a label's checkbox closes the menu without changing anything (#235's and #340's first tries). A click by element reference from an earlier `find` also failed, because the reference had gone stale.

## Workaround

Reopen the menu by its gear's coordinates, wait 2 seconds, and screenshot: the working menu opens at the top of the page with no spinner. Click the checkbox there, press Escape, then confirm the label is gone with `gh issue view --json labels`.
