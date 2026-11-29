# Copy live 1:1 first, with sizes as theme variables

Decided by the Project Manager on 29 Nov 2026, given directly to the coordinator. Supersedes the "snap live px to the nearest Tailwind step" rule in ADR-0005 (Toolkit › Layout), ADR-0007 (Band's `space` steps) and the handoff's measuring table, and amends ADR-0006 (Pillar fills).

The Project Manager's words:

> everything needs to be copied and functionality, interactions etc. once we have a 1-1 copy we will go through it properly for design and functionality. keep in mind to never hardcode values of color or sizing it should be variables and mainly using the tailwind responsive design

## Rules

- **R1. Copy live 1:1:** look, functionality and interactions. Design and functionality are reviewed once the copy is complete, not before. Where a difference from live is visible or changes what a visitor can do, it goes back to live.
- **R2. Exception: accessibility.** Keep every fix where live fails WCAG AA: the contrast fallbacks (ADR-0006), focus never hidden, keyboard support, and the phone search panel's close button. Each stays listed in `docs/changes-from-live.md`.
- **R3. Exception: additions.** Keep every addition live doesn't have: SEO and structured data, `llms.txt`, the Podcast tile links, the Blog Post hero image, the side column on phones, and so on. Additions approved earlier (the cookie banner, the style guide) are additions too. Each stays listed in the register.
- **R4. No hardcoded colour or size, ever.** Colours are theme roles (ADR-0006). A live size on Tailwind's scale uses Tailwind's class. A live size that isn't on the scale (for example the 42px quote and stat figures, the 42 to 44% photo widths) becomes a **named theme variable** in the theme file, used as a Tailwind class (`--text-quote: 2.625rem` in `@theme` gives `text-quote`). Layout uses Tailwind's responsive variants and its default breakpoints. Live's measured value is copied, not rounded to the nearest step.

### What "on Tailwind's scale" means

- **Spacing and sizing** (`p-`, `m-`, `gap-`, `w-`, `h-`, `size-`, `top-` …) take any multiple of a quarter step, that is any whole px: `pt-17.5` is 70px, `top-18.25` is 73px. So a live padding of 70px is `pt-17.5`, not `pt-18`, and needs no token.
- **Type sizes** are Tailwind's `text-xs` … `text-9xl` and the type styles in `global.css`. Any other size (42px, 22px, 84px, 10px) is a token in `--text-*`.
- **Widths in % or fractions:** Tailwind's fractions (`w-1/2`, `w-5/12`) where one equals live; otherwise a token in a namespace Tailwind reads for that utility (`--container-*` serves `w-`, `max-w-` and `basis-`), holding live's measured value.
- **Breakpoints** stay Tailwind's (sm 640, md 768, lg 1024, xl 1280, 2xl 1536), not live's 600, 1000 and 1248px.
- **Where tokens live:** sizes go in the `@theme` block of `src/styles/global.css`, beside `--container-7xl`; colours stay in `src/styles/theme.css` (ADR-0006). Both files are "the theme file" for R4. Name a token by its role (`--text-quote`, `--text-card-title`), never by its value (`--text-42`).
- **Arbitrary values stay banned.** `npm run check:toolkit` still fails on `p-[13px]`, `min-[1000px]:` and the like. The only arbitrary values allowed are the named list `ARBITRARY_ALLOWED` in `scripts/check-toolkit.ts` (added by #44) with its reasons. A theme token used as a class is not an arbitrary value.

## The Project Manager's specific answers

- **Body text is 20px from 1024px, as live** (was 18px, from the brand guidelines' rule).
- **Pillar fills use live's exact colours, with dark text on them.** This replaces the darkened `accent-*-fill` values (ADR-0006, amended). Live's darkest text, rgb(20 31 38), is the only text role that passes AA on all four fills (Sky 6.6:1, Rose 5.2:1, Mint 6.2:1, Tiger 7.2:1); Dark Grey rgb(61 69 77) fails on Sky, Rose and Mint, so the dark text is rgb(20 31 38).
- **The sticky header is approved** (the header stays in the page and sticks as it scrolls; the homepage's is fixed over its hero).
- **Follow-up tickets:** the header's mega menu; the Our Network partner logo tiles, with the dark heading band and live's phone page size; Who We Are's Our Approach icons; Careers' sorting and count; and everything else that still differs visually or functionally from live.
- **Duplicate news items** (Augmented Reality, the STEAM skills gap, Mental Health In The Workplace): the root-address copies 301 to their `/news/` versions.
- **The Founders' bios** are copied from live.
- **The Qatar link** keeps pointing at `/ar/who-we-are/` until #14 builds Arabic, and drops its `hreflang="ar"` marker until then.
- **`/sitemap_index.xml`** 301s to `/sitemap-index.xml`.
- **`/news/` posts** emit `NewsArticle` structured data.
- **The three picture-only headings with no alt text:** use live's alt text if it has any; otherwise write a short factual alt and flag it in the register for the Project Manager to check.
- **Register sweep:** every row of `docs/changes-from-live.md` that was "Awaiting approval" or "Merged, not explicitly approved" is either a visible difference (it goes back to live under R1, through a ticket) or an accessibility fix or addition (R2, R3: "Approved (PM rules, 29 Nov)").
- **Order:** the parity work is split into separate tickets that can run in parallel, and all of it comes before #14 (Arabic) and #15 (CMS). #14 is blocked by every parity ticket.

## Consequences

- Earlier "approved deviation: Tailwind scale" rows go back to live's values, each through a token or an exact class. The measuring table in `docs/agents/handoff.md` marks a size "matches" when it copies live, and names the token when it is one.
- A PR still lists each difference from live in the register (R2, R3 and anything still in progress), with its status.
- ADR-0007's Band `space` steps are renamed and resized to live's exact paddings (70/110, 85/160, …) in the theme ticket; until then the old steps stand.
- Rules not touched here stand: theme roles (ADR-0006), the Toolkit (ADR-0005), atomic layers and semantic HTML (ADR-0007).
