---
date: 2026-12-04
ticket: 231
cost: a rebase run resolving five conflicts in the files both tickets changed
followUp: none
---

## What happened

Pull request #304 (#231) and pull request #305 (#229, merged to `main` as b42a08d) built the same open-role hero work: the black 52px title, the 16px meta row with Indigo icons, the 52px description headings. They used different names (`open-role-title` and `openRoleTitle` here, `role-title` and `text-heading-2` on `main`). The `rebase` merge of `origin/main` conflicted in `docs/changes-from-live.md`, `InsightHero.astro`, `colours.ts`, `global.css` and `theme.css`. Two tickets on the frontier at once covered the same page's differences: #229 (buttons, the role hero) and #231 (the role hero).

## Workaround

Kept `main`'s names and rules, dropped this branch's duplicate token and class, and kept the two values only this branch had: the role's meta row 40px under the title (`mt-10`) and 8px between each icon and its text (`gap-2`). Register row 150 now names #229 and #231.
