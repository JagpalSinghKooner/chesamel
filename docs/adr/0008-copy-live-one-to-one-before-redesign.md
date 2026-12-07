# Copy live 1:1 first, with sizes as theme variables

Decided by the Project Manager on 29 Nov 2026, given directly to the coordinator. Supersedes the "snap live px to the nearest Tailwind step" rule in ADR-0005 (Toolkit › Layout), ADR-0007 (Band's `space` steps) and the handoff's measuring table, and amends ADR-0006 (Pillar fills). ADR-0010 (decision 8, 2 Dec 2026) ends R1 ("copy live") when the last parity ticket closes; R2 to R5 and R4 stand (R4's size tokens ended by ADR-0015).

**Amended by ADR-0015 (7 Dec 2026):** sizes now follow Tailwind's standard scale, not live's exact values, and custom size tokens are removed. R1 now means content, brand colours, interactions and page structure match live exactly; sizes do not. Read R4, "What on Tailwind's scale means" and the size lines of the Consequences below as history.

The Project Manager's words:

> everything needs to be copied and functionality, interactions etc. once we have a 1-1 copy we will go through it properly for design and functionality. keep in mind to never hardcode values of color or sizing it should be variables and mainly using the tailwind responsive design

## Rules

- **R1. Copy live 1:1:** look, functionality and interactions. Design and functionality are reviewed once the copy is complete, not before. Where a difference from live is visible or changes what a visitor can do, it goes back to live.
- **R2. Exception: accessibility.** Keep every fix where live fails WCAG AA: the contrast fallbacks (ADR-0006), focus never hidden, keyboard support, and the phone search panel's close button. Each stays listed in `docs/changes-from-live.md`.
- **R3. Exception: additions.** Keep every addition live doesn't have: SEO and structured data, `llms.txt`, the Podcast tile links, the Blog Post hero image, the side column on phones, and so on. Additions approved earlier (the cookie banner, the style guide) are additions too. Each stays listed in the register.
- **R4. No hardcoded colour or size, ever.** Colours are theme roles (ADR-0006). A live size on Tailwind's scale uses Tailwind's class. A live size that isn't on the scale (for example the 42px quote and stat figures, the 42 to 44% photo widths) becomes a **named theme variable** in the theme file, used as a Tailwind class (`--text-quote: 2.625rem` in the `@theme static` block in `src/styles/global.css` gives `text-quote`). Layout uses Tailwind's responsive variants and its default breakpoints. Live's measured value is copied, not rounded to the nearest step.
- **R5. Exception: a better library or rule.** The Project Manager, answering on 29 Nov 2026: "where we can improve and use better library or rules we use that!" Where the rebuild uses a better library or rule than live, it keeps ours, and the register marks it Approved. The Project Manager named: the deviations approved before (Lucide and Simple Icons, the footer's tagline logo, the numbered Our Work pager, Our Team's "All" tab, Pagefind's search and its look, and #44's approvals), one hover colour per button kind where live is inconsistent, and the homepage video's still frame for data-saver visitors. The coordinator also applied R5, a reading the Project Manager may revisit, to what Pagefind indexes, its bold Indigo highlight, and the homepage video's smaller file while it looks the same as live's.
- **Live bugs stay fixed** (Project Manager, 29 Nov): the News link to nowhere, the placeholder quote, the broken phone hero, blank slider images, the empty reviews strip, the stray "/", the 22 missing images, the double video, the dead Terms & Conditions and Privacy PDFs, and the `chesamel.comwp-content` links.

### What "on Tailwind's scale" means

- **Spacing and sizing** (`p-`, `m-`, `gap-`, `w-`, `h-`, `size-`, `top-` …) take any multiple of a quarter step, that is any whole px: `pt-17.5` is 70px, `top-18.25` is 73px. So a live padding of 70px is `pt-17.5`, not `pt-18`, and needs no token.
- **Type sizes** are Tailwind's `text-xs` … `text-9xl` and the type styles in `global.css`. Any other size (42px, 22px, 84px, 10px) is a token in `--text-*`.
- **Widths in % or fractions:** Tailwind's fractions (`w-1/2`, `w-5/12`) where one equals live; otherwise a token in a namespace Tailwind reads for that utility (`--container-*` serves `w-`, `max-w-` and `basis-`), holding live's measured value.
- **Breakpoints** stay Tailwind's (sm 640, md 768, lg 1024, xl 1280, 2xl 1536), not live's 600, 1000 and 1248px (#43). A change live makes at 600, 1000 or 1248px happens at `sm`, `lg` or `xl` (640, 1024, 1280px): the Project Manager's answer of 29 Nov.
- **Where tokens live:** sizes go in the `@theme static` block in `src/styles/global.css`, beside `--container-7xl`; colours stay in `src/styles/theme.css` (ADR-0006). Both files are "the theme file" for R4. Name a token by its role (`--text-quote`, `--text-card-title`), never by its value (`--text-42`).
- **Arbitrary values stay banned.** `npm run check:toolkit` fails on `p-[13px]`, `min-[1000px]:` and the like. A theme token used as a class is not an arbitrary value. Today the named list `ARBITRARY_ALLOWED` in `scripts/check-toolkit.ts` (#44) allows a few. The Project Manager (29 Nov): everything on it (the 85% slide, the `calc()`/`min()` heights, the `fr` column tracks, the image ratios) becomes a named theme token too, so no size is written in markup. #65 does that and tightens the check, so afterwards only attribute and state variants (`data-[…]:`, `aria-[…]:`) stay allowed.

## The Project Manager's specific answers

- **Body text is 20px from 1024px, as live** (was 18px, from the brand guidelines' rule).
- **Pillar fills use live's exact colours, with dark text on them.** This replaces the darkened `accent-*-fill` values (ADR-0006, amended). Live's darkest text, rgb(20 31 38), is the only text role that passes AA on all four fills (Sky 6.6:1, Rose 5.2:1, Mint 6.2:1, Tiger 7.2:1); Dark Grey rgb(61 69 77) fails on all four (3.0 to 4.2:1), so the dark text is rgb(20 31 38).
- **The sticky header is approved** (the header stays in the page and sticks as it scrolls; the homepage's is fixed over its hero).
- **Follow-up tickets:** the header's mega menu; the Our Network partner logo tiles, with the dark heading band and live's phone page size; Who We Are's Our Approach icons; Careers' sorting and count; and everything else that still differs visually or functionally from live.
- **Duplicate news items** (Augmented Reality, the STEAM skills gap, Mental Health In The Workplace): the root-address copies 301 to their `/news/` versions.
- **The Founders' bios** are copied from live.
- **Contact's office cards copy live:** only Qatar's card is a link (as live until #14 builds the Arabic page, then to it), and the arrow boxes show as on live.
- **The Showreel** is compressed under Cloudflare's 25 MB limit with no visible loss, and served. If that isn't possible, the Project Manager is asked.
- **`/team-members/*`** pages 301 to `/who-we-are/our-team/`.
- **Going live no longer waits** for HubSpot form sending (#48, parked) or the Site Agent team (#16 to #26). *The Site Agent part is reversed by ADR-0009 (decision 18, 29 Nov 2026): go-live waits for the team, Slack and an employee trial (#20), which happen before the DNS switch.*
- **The Qatar link** keeps pointing at `/ar/who-we-are/` until #14 builds Arabic, and drops its `hreflang="ar"` marker until then.
- **`/sitemap_index.xml`** 301s to `/sitemap-index.xml`.
- **`/news/` posts** emit `NewsArticle` structured data.
- **The three picture-only headings with no alt text:** use live's alt text if it has any; otherwise write a short factual alt and flag it in the register for the Project Manager to check.
- **Register sweep:** every row of `docs/changes-from-live.md` that was "Awaiting approval" or "Merged, not explicitly approved" is either a visible difference (it goes back to live under R1, through a ticket) or an accessibility fix or addition (R2, R3, R5: "Approved (PM, 29 Nov: …)"). Answers to the questions the sweep raised (the R5 rule, live bugs, office cards, Showreel, Team Member pages, breakpoints) were given the same day and are recorded above.
- **Order:** the parity work is split into separate tickets that can run in parallel, and all of it comes before #14 (Arabic) and #15 (CMS). #14 is blocked by every parity ticket.

## Consequences

- Earlier "approved deviation: Tailwind scale" rows go back to live's values, each through a token or an exact class. The measuring table in `docs/agents/handoff.md` marks a size "matches" when it copies live, and names the token when it is one.
- A PR still lists each difference from live in the register (R2, R3 and anything still in progress), with its status.
- ADR-0007's Band `space` steps are renamed and resized to live's exact paddings (70/110, 85/160, …) in #65; until then the old steps stand.
- IndustriesSection has no live counterpart (no page uses it, here or on live), so there is nothing to copy; the register says so.
- Rules not touched here stand: theme roles (ADR-0006), the Toolkit (ADR-0005), atomic layers and semantic HTML (ADR-0007).
