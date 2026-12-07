# Build the Components on Fulldev UI, copied into the repo

The Components are built on [Fulldev UI](https://ui.full.dev) (MIT, vanilla Astro and Tailwind v4) instead of being hand-built. Its source is copied into `src/components/ui/` through the shadcn registry (`npx shadcn add @fulldev/<name>`), never imported from an npm package, so every line is ours to read, patch and keep. Chesamel Components stay thin wrappers that pass the brand's classes to the Fulldev building blocks: button, card, breadcrumb, tabs, carousel, marquee, toggle group, navigation menu, sheet and accordion. We chose this so tested, accessible pieces replace hand-written markup and scripts, while the brand stays in charge.

**The theme wins (ADR-0006, which superseded ADR-0002).** Fulldev's theme tokens (`--primary`, `--background`, `--border`, `--ring`, …) are mapped onto the theme roles in `src/styles/theme.css` and never point anywhere else. `--radius: 0` is the one setting for corners: every building block is square, and raising it rounds them all. There is no `.dark` theme. The few corners that were rounded before Fulldev (the header's controls, the footer's social links, the skip link, the style guide's logo panels) follow `--radius` too since #35, through `rounded-md` and `rounded-lg`, because the live site's controls are square. Where a Fulldev default and ADR-0006 disagree, ADR-0006 wins, either through the token mapping or through the classes a Component passes.

## Toolkit

One tool for each job (#41). Later tickets build only with these; anything else needs a new decision first. How the Components are organised (atoms, molecules, organisms), the rule of two and the semantic HTML rules are in [ADR-0007](0007-atomic-components-semantic-html-dry.md).

- **Icons:** the `Icon` Component (`src/components/atoms/Icon.astro`), the only way to show an icon. Interface icons come from Lucide (`@lucide/astro`); brand logos come from [Simple Icons](https://simpleicons.org), saved as SVG files in `src/design-system/icons/`. Every icon is listed by name in `src/design-system/icons.ts`. Icons are decorative (`aria-hidden`) unless given a `label`. Simple Icons has no Podchaser, so `podchaser` shows Lucide's podcast icon. The Chesamel logo is the `Logo` Component, not an icon, and the multi-colour Pillar illustrations in `public/images/pillars/` are images, not icons.
- **Motion:** `data-reveal` in `Base.astro`, `tw-animate-css`, Embla through `Slider` and `Marquee`, and Data Slot. No GSAP, Motion One or other motion library.
- **Sliders:** `Slider` / `SliderItem`, and `Marquee` for a strip that scrolls by itself.
- **Accordions and tabs:** Fulldev `accordion` and `tabs`.
- **Colour:** the theme roles in `src/styles/theme.css`, by role (`text-heading`, `bg-cta`, `border-accent-marketing`, `var(--band-dark)`), never a colour name or value (ADR-0006).
- **Layout:** Tailwind's default breakpoints (sm 640, md 768, lg 1024, xl 1280, 2xl 1536) and its spacing and type scales, with its responsive variants. Since ADR-0015 (7 Dec 2026), every size uses the standard step nearest live's measured value. Before that, live chesamel.com's values were measured and copied, not snapped to the nearest step (ADR-0008, which supersedes the snapping rule). Under ADR-0008, spacing took any whole px (`pt-17.5` is 70px) and a live size off the scale became a named theme token (`text-quote`); ADR-0015 ends both: standard steps only, no custom size tokens. No arbitrary values (`p-[13px]`, `size-[28rem]`, `min-[1000px]:`). The only exceptions are the named `ARBITRARY_ALLOWED` list (Rules, below); after ADR-0015's conversion only attribute and state variants, and what Tailwind can't express, stay allowed.

### Rules

In `src/components/` and `src/layouts/`:

- No inline `<svg>`. Use `Icon`, or a file in `src/design-system/` where it is the logo. `Icon` itself and `BrandmarkRings.astro`, whose rings animate one by one, are the exceptions. So is the **world map** (#629, decided by the Project Manager on 6 Dec 2026 on #564: "Yes, one exception"): live's grey dots turn Lime on hover, which an `<img>` can't do, so the map may be drawn inline in the page, from our own 112 KB drawing (`public/images/world-map.svg`, not live's 674 KB one), in the one Component that shows it (named in `SVG_ALLOWED` by #564). No other picture gets this exception.
- No hex colours (and, everywhere in `src/` outside `theme.css`, no `rgb()` or other colour value and no class naming a colour: ADR-0006).
- No `@keyframes` outside `src/styles/global.css`, `BrandmarkRings.astro` and `Hero.astro`.
- No Tailwind arbitrary value or variant (`p-[13px]`, `gap-[8%]`, `min-[1000px]:`, `[&>li]:`), in `src/pages/` too (#44). The few that no class expresses are allowed by name, each with its reason, in `ARBITRARY_ALLOWED` in `scripts/check-toolkit.ts`: state variants on an attribute (`data-[state=on]:`), `text-[length:inherit]`, named transitions, `fr` column tracks, image ratios, the 85% slide, and the two `calc()`/`min()` heights. A pseudo-element or mask that needed its own CSS was a utility in `global.css` (`mask-fade-x`). Since ADR-0015: no `@utility`, no custom grid tracks or ratios; only what Tailwind can't express stays, listed by name in the style check.

The Fulldev copies in `src/components/ui/` are exempt from every rule, so they stay as delivered.

`scripts/check-toolkit.ts` enforces the rules. It runs in `Build and test` (`npm run check:toolkit`, and again inside `npm test`) and prints each violation's file and line.

## Pinned version

Fulldev UI **v0.26.0** (git tag `fulldev-ui@0.26.0`, 2026-10-26), style `base-vega`, from the registry in `components.json`. The shadcn CLI used was `shadcn@4.23.0`.

The registry serves the newest release, not a pinned one. At the time of copying, the served files matched the `fulldev-ui@0.26.0` source with the Vega style applied.

## Updating safely

Updates are pulled deliberately, one building block at a time, never automatically.

1. Read Fulldev's `CHANGELOG.md` up to the release you want, and confirm the registry now serves it (the newest GitHub release named `fulldev-ui@<version>`).
2. Never run `shadcn init` or `add @fulldev/init` over this setup: `init` replaces the theme tokens.
3. Re-add one item: `npx shadcn@<version> add @fulldev/<name> --overwrite`. On this Mac, prefix `npm_config_os=darwin` (`~/.npmrc` sets `os=linux`).
4. Review the diff. The overwrite drops our local patches, so put back every one listed below. Each is marked `Chesamel patch (ADR-0005)` in the source.
5. Run `npm run check` and the full Playwright and axe suite. Compare before and after screenshots of every page at 1440px and 390px.
6. Update the pinned version above.

## Local patches

- **Carousel works right to left** (`carousel/carousel.astro`, `carousel-content.astro`, `carousel-item.astro`, `carousel-previous.astro`, `carousel-next.astro`). Fulldev's Carousel ignores `dir="rtl"`, and Embla reads its direction only from its options, so a right-to-left page slid every card out of view. The patch passes Embla the computed direction, mirrors the arrow keys, mirrors the default chevrons, and uses logical sides (`-ms-4`, `ps-4`, `-start-12`, `-end-12`) for the slide gaps and the floating buttons.
- **Carousel viewport takes attributes** (`carousel-content.astro`, #35). `viewportProps` reach the scrolling viewport, so the Slider can give a natively scrolling row a tab stop until the carousel starts.
- **Carousel buttons follow `--radius`** (`carousel-previous.astro`, `carousel-next.astro`). Fulldev makes them `rounded-full`, which no radius setting reaches.
- **Inactive tab text passes WCAG AA** (`tabs/tabs-trigger.astro`). Fulldev's 60% foreground is about 3:1 on the muted list with the brand tokens. 80% is about 4.9:1.
- **No faint focus outline everywhere** (`src/styles/global.css`). `@fulldev/init` sets `outline-ring/50` on every element. That would swap the browser's focus outline for a faint Indigo one, which is hard to see on Black, so the base layer leaves it out.

Data Slot's tabs and toggle groups ignore the reading direction for arrow keys. `src/components/lib/follow-reading-direction.ts` fixes that for the Tabs Section and the filters, not in the copies, because the logic lives in the `@data-slot/*` packages.

The Marquee (added in #35 for the client-logo strip) is copied as delivered, with no local patch: it already follows the reading direction, pauses on hover, focus and its toggle, and stays still under reduced motion.

`@fulldev/init` also adds a `prefers-reduced-motion` rule that cuts every animation and transition to almost nothing for visitors who ask for less motion. It is kept as delivered.

## Dependencies

Accepted with the ticket: Embla (`embla-carousel`, and `embla-carousel-auto-scroll` for the Marquee, added in #35), the `@data-slot/*` packages, `tw-animate-css`, `shadcn` (for `shadcn/tailwind.css`), `components.json`, and the `@/*` path alias. Fulldev also brings `cn` and `class-variance-authority` (its class helpers), `@lucide/astro` (its icons), and `@data-slot/dialog` with Fulldev's Dialog, which its Sheet is built on.

## Consequences

- The Header keeps its own disclosure menus. Fulldev's Navigation Menu opens on hover, animates one shared panel and covers wide screens only. On phones it would need a second, Sheet-based menu. Adopting it is a visible change, left to #35 with the rest of the live site's look and motion.
- The Team Member card keeps its native `<details>` for the bio. Fulldev's Accordion needs JavaScript to open; `<details>` works without it.
- The filters' buttons use Data Slot's roving focus: Tab reaches one button per filter, and the arrow keys move between its buttons, as in the WAI-ARIA toolbar pattern. Before, Tab stopped on every button.
- Without JavaScript, every tab panel still shows and the Case Study slider still scrolls natively, as before. The Tabs and Case Study slider Components keep these fallbacks.
- Fulldev's Button and Card bring their own height, padding, weight, rings and shadows. The brand resets for them live in `src/components/lib/button.ts` and `src/components/lib/card.ts`, so each Component passes them in one place.
