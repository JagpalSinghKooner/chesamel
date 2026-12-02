---
date: 2026-12-02
ticket: 77
cost: three duplicate status issues (#197 to #199, closed), status.yml disabled for a few minutes, a second pull request and approval
followUp: "the fix pull request for #77 (GraphQL lookup, loop guard)"
---

## What happened

Right after #193 merged, the first run created and pinned #196. The next runs looked it up through the REST issue list (`/issues?state=open&labels=status`), which lagged several minutes behind new issues (it still stopped at #193 ten minutes later, while GraphQL listed #196), so each run created another issue. Each new issue's `opened` event started the next run: a loop, stopped only when GitHub's three-pinned limit failed a run and the workflow was disabled from the Project Manager's account. The dry run before merge couldn't show it, since the issue already existed nowhere and it never wrote.

## Workaround

Disabled `status.yml` in Chrome, unpinned and closed #197 to #199 as not planned, and fixed it: the lookup uses GraphQL (and the pinned issues), an `issues` event on the `status` issue never runs the workflow, and a full pinned list only warns. For a Deciding chat: any script that creates something it later looks up should not read it back through a REST list endpoint, and an App-token workflow should never trigger on the events its own writes cause.
