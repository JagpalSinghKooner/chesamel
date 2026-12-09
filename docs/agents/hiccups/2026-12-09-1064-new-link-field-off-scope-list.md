---
date: 2026-12-09
ticket: 1064
cost: one fix round and a CI run
followUp: none
---

## What happened

Pull request #1135 added a new frontmatter field, `arrow`, to a content Section's link (`sections.*.links.*.arrow`) to drop Systango's "Read more" ↗. No Role's list in `site-agents/scopes.json` holds that field, so `tests/role-scope.spec.ts` ("every field in the content files is on a list, apart from known ones that wait") went red in `Build and test`. The build run hadn't run that spec, as it touched no file the spec names.

## Workaround

Used the existing design field `icon` instead (`**.icon` is in the `design` group, on the Developer's list): a link's `icon: none` now maps to the Button's `arrow="none"` in `linkTones`. Before adding any content-file field, check it matches a glob in `scopes.json`'s field groups, and run `tests/role-scope.spec.ts` whenever a content file gains a key.
