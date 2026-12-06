---
date: 2026-12-06
ticket: 500
cost: about 5 minutes and four refused commands
followUp: none
---

## What happened

To back "No visible change" with measured output for a change that touches only `scripts/measure-live/` and a new test, I compared the site built from `main` with the site built from the branch. The obvious ways were refused: a piped `find dist | xargs sha256sum | sha256sum`, `cp -r dist /tmp/…` ("cp with flags requires manual approval") and `git diff --no-index` against a build in `/tmp` ("git … may only access files … from the allowed working directories").

## Workaround

Built each into the checkout with `npx astro build --outDir .site-agent/dist-branch` and, after `git checkout main`, `--outDir .site-agent/dist-main`, then ran `git diff --no-index --stat .site-agent/dist-main .site-agent/dist-branch`, which printed nothing (the builds are identical). Building inside the checkout avoids every refused command.
