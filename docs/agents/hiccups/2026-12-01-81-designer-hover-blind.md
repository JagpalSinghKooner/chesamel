---
date: 2026-12-01
ticket: 81
cost: a needs-info stop on #150 and one extra Developer ticket (#149) before the Design Brief
followUp: #149 (pull request #155), merged
---

## What happened

The first real Designer run (#150, the job card's dot pattern) found that no measuring script could see what changes inside a hovered element: the pattern is an SVG hidden at rest, `motion.mjs` read only the hovered link itself, and `shots.mjs` never hovers. The Designer asked rather than guess, which is the intended behaviour.

## Workaround

Answered A under the Project Manager's delegation: #149 added `motion.mjs --select=<css>` and `--shots` and blocked #150. The Designer's second run measured the SVG's markup and posted a full Brief.
