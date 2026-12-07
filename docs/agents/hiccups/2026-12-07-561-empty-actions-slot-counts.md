---
date: 2026-12-07
ticket: 561
cost: about 5 minutes finding why Our Network's text was 45% wide, not 52%
followUp: none
---

## What happened

`BrandsSection.astro` passes its buttons as `{actions.length > 0 && <ButtonRow slot="actions" … />}`. On Our Network there are no links, so the slot renders nothing, but Astro still counts it: `Astro.slots.has('actions')` is true. `SectionHeading.astro`'s row layout read that as "with buttons" and gave the text live's 45% (the width beside a button) instead of 52%, and kept an empty box at the row's end. The equal grid columns from 1024px hid it; once the row became a flex row, `tests/heading-row-wide.spec.ts` caught Our Network's text at 576px wide at 1440px where live's is 666px.

## Workaround

In a row, `SectionHeading.astro` now renders the slot with `Astro.slots.render('actions')` and counts it as buttons only when that holds some HTML. The stack layout (What We Do's Group Brands, also with no links) is left as it was.
