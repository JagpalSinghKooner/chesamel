---
date: 2026-12-06
ticket: 455
cost: five refused commands and a re-run of each
followUp: none
---

## What happened

The run's shell guard refused ordinary commands with "can't be checked before it runs": `npm ci > /tmp/ci.log 2>&1; echo $?` ("A variable in this command"), a `grep` inside `$( … )` ("A nested command"), and `ls … | tail -3 && cat "…$(ls …)"`. Each had to be split into plain commands. Also, the ticket's title says "30px above and below", but live's h2 also carries a 2vw (up to 40px) bottom padding, so live's text starts 58.8px under a heading's line at 1440px, not 30px: the padding only showed by subtracting the heights (`measure.mjs` prints margins, not a heading's padding).

## Workaround

Ran each command on its own, without `$?`, `$( … )` or redirects. Confirmed the padding with `measure.mjs --widths=1920` (the text after "Does Programmatic Work?" 125px under its top, 57.2 + 38.4 + 30) and copied it, as `.role-body`'s h2 already does (#412).
