---
date: 2026-12-02
ticket: 159
cost: Couldn't check how live's "Read full bio" is built, so the fixture models a fetched modal and an inline panel instead
followUp: none
---

## What happened

From the GitHub Actions runner, `node scripts/measure-live/text.mjs /who-we-are/our-team/` got live's bot check instead of the page: its whole text was "Please wait while your request is being verified...". `curl` to chesamel.com is refused by the run's command rules, as expected.

## Workaround

Built `--click` without live's markup: the test fixture covers a bio fetched on the click into a modal that Escape closes, a panel that only a second click closes, a link to another page and a button that sends the page away. If live keeps refusing the runner, any measuring-script run on live from Actions (a Design Brief, #93) will measure the bot check; worth checking before #93 runs.
