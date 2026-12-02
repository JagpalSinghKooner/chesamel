---
date: 2026-12-02
ticket: 156
cost: one CI run (about 11 minutes) and a second workflow push
followUp: none
---

## What happened

#82 merged `role-seo-specialist.yml` while #165 was open. Its test requires that workflow to equal `role-developer.yml` apart from the Role, so CI on #165 (which runs on the merge with `main`) failed once the Developer's workflow gained the run summary steps and the SEO Specialist's didn't.

## Workaround

Merged `main` in, gave the SEO Specialist's workflow the same steps, and added it to the run summary tests. A change made to every Role workflow should check `main` for new Role workflows just before pushing.
