---
date: 2026-12-06
ticket: 493
cost: two extra probe runs on live and a re-scope of the fix, about 10 minutes
followUp: none
---

## What happened

The ticket and #396's follow-up said the dark-look header should turn white "as the breadcrumb reaches it", i.e. at the header's foot. A 1px-step scroll of live's /what-we-do/ showed otherwise below 1024px: live's header (73px tall there) turned white with the breadcrumb's top at 103px, 30px before it reaches the header. Live's script (served from `wp-content/plugins/seoworks-blocks`, read in a throwaway Playwright probe) checks `.seoworks-breadcrumbs`' `getBoundingClientRect().top<=103` on every scroll, a fixed line equal to its desktop header's height, at every width. Fixing only the reveal measurement would have left ours at the header's foot, 30px off live on phones.

A second, smaller one: a throwaway spec run while `npm run serve -- 4321` was up refused to start ("Port 4321 is taken"); the screenshot server had to be stopped first.

## Workaround

Copied live's fixed 103px line as a token (`--spacing-header-flip`) and measured the breadcrumb's layout box, so the reveal no longer moves it. Stopped the screenshot server before running Playwright specs.
