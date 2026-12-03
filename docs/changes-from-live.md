# Changes from live chesamel.com

Every way the rebuild differs from the live WordPress site at chesamel.com: what was removed, changed or added, where, why, and who approved it. Compiled from merged PRs #22 to #57 (and #43's PR #60), their tickets and comments, the ADRs and the code as of 29 Nov 2026 (`main` at #44, f869d48), swept under ADR-0008 the same day. If you find a difference that isn't here, add it.

## How to read this

- **One row per difference.** *What* says it in plain words. *Where* is a page address or a file in this repo, plus the technical name where it helps. *Source* is the GitHub issue (#) or pull request (PR #) where it was decided or built.
- **Most tables have the columns What, Where, Why, Source and Status.** The exceptions:
  - *Colours: contrast fallbacks* puts Live and Ours in place of Why.
  - *Kept as live* has What, Where and Source.
  - *Superseded decisions* has Old decision, Where it was made and Replaced by.
  - *Still to come* has Ticket, What it will change and Status.
  - *Project and process changes* has What and Source.
- **What is not listed:** anything that copies live, including live's own redirects in `public/_redirects` (old Pillar and Service paths, tag archives, removed posts) and media kept at its old `/wp-content/uploads/` address. Code-only changes that visitors can't see are left out, except under *Project and process changes*.
- **Since 29 Nov 2026** (ADR-0008) the rule is: copy live 1:1 (R1), except accessibility fixes (R2), additions (R3) and places where we use a better library or rule than live (R5), with every size and colour a theme variable (R4). Live bugs stay fixed. Every row once "Awaiting approval" or "Merged, not explicitly approved" now has one of the statuses below. A row that now simply copies live is removed (see *What is not listed*).
- **Status** is one of:
  - **Approved:** the Project Manager decided or approved it (a ticket's Settled decisions, an answer to a question on the ticket, the spec #1, or a handoff recording the approval). **Approved (PM, 29 Nov: …)** names the ADR-0008 rule (R2, R3, R5) or answer it rests on. **Approved under R5 (coordinator's reading; PM may revisit)** is R5 applied by the coordinator to a case the Project Manager didn't name.
  - **Back to live: #n:** a difference ticket #n removes, copying live. The row goes when that ticket merges.
  - **To change: #n:** the Project Manager decided a change and ticket #n makes it; the row then describes the new state.
  - **No live counterpart:** there is nothing on live to copy.
  - **Awaiting approval:** a PR listed it for the Project Manager's approval, and no approval is recorded on GitHub. None since the 29 Nov sweep.
  - **Merged, not explicitly approved:** a merged PR described it as a difference from live but didn't ask for approval, and none is recorded. None since the 29 Nov sweep.
  - **In progress:** settled on an open ticket, not merged yet.
  - **Not started** or **Parked:** an open ticket that no one is working on. Parked means the Project Manager has paused it.
  - **Status unclear:** the sources don't settle it. The row says what is missing.
- **Keeping it current:** every PR that changes, removes or adds anything relative to live adds its rows here in the same PR (`docs/agents/handoff.md`, Finishing a ticket). When an approval arrives, the row's status changes and names where the approval was given.

## Contents

1. [Removed from live](#removed-from-live)
2. [Changed visually](#changed-visually)
3. [Changed in content](#changed-in-content)
4. [Changed for SEO and accessibility](#changed-for-seo-and-accessibility)
5. [Added that live doesn't have](#added-that-live-doesnt-have)
6. [Kept as live, waiting on a content decision](#kept-as-live-waiting-on-a-content-decision)
7. [Superseded decisions](#superseded-decisions)
8. [Still to come](#still-to-come)
9. [Project and process changes](#project-and-process-changes)

## Removed from live

### Pages and addresses

The Project Manager approved every redirect from #10, including PR #36's "Needs your OK" list (#10 handoff).

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| About 50 Arabic-address pages that showed English text, plus 26 Arabic Case Study addresses, no longer served. Each redirects to its English twin | `/ar/*`; `public/_redirects`, `urls/decisions.json` | Live showed English under `/ar/`; Arabic content is phase 2 | #10, PR #36 | Approved (#10 handoff) |
| The 3 pages with real Arabic text no longer served. Who We Are goes to `/who-we-are/`, Digital Evolution to `/services/digital-transformation/`, the Saudi Arabia page to `/contact/` | `/ar/who-we-are/`, `/ar/services/digital-evolution/`, the Saudi Arabia page; text saved in `docs/arabic-pages/` | Arabic is phase 2. The WordPress export lacks this text, so it was saved | #10, PR #36 | Approved (#10 handoff) |
| A duplicate Blog Post removed; its address redirects to the original | `/consumer-driven-sustainability-how-marketing-can-lead-the-change-2/` | Same title as the original on live | #54, PR #55 | Approved (#54, option C) |
| 4 empty career-skill archive pages redirect to Careers | `/career-skill/*` → `/careers/` | Empty on live | #10, PR #36 | Approved (#10 handoff) |
| 2 empty tag archive pages redirect to News | `/tag/ai-workflow-automation/`, `/tag/marketing-engine/` → `/insights/blog/` | Empty on live; live already redirects its other tags there | #10, PR #36 | Approved (#10 handoff) |
| 2 doubled Service addresses redirect to the single Service | `/services/…/digital-strategy-and-transformation/digital-strategy-and-transformation/`, `/services/…/environmental-sustainability/environmental-sustainability/` | Live served the same Service twice | #10, PR #36 | Approved (#10 handoff) |
| An old courses page redirects to the homepage | `/product-category/courses/page/2/` → `/` | Live sent it to `/page/2/`, which doesn't exist; courses are gone | #10, PR #36 | Approved (#10 handoff) |
| `/work/` redirects to Our Work | `/work/` → `/insights/our-work/` | Live sent it to an unrelated Blog Post (WordPress guessing) | #10, PR #36 | Approved (#10 handoff) |
| The root-address copies of 3 news items (Augmented Reality, the STEAM skills gap, Mental Health In The Workplace) are no longer built; each address 301s to its News version | `/augmented-reality-bridging-imagination-with-the-everyday/`, `/how-do-we-close-the-skills-gap-in-the-workplace-stemsteamday/`, `/mental-health-in-the-workplace/` → `/news/…`; `public/_redirects`, `urls/decisions.json` | Live serves each item twice | ADR-0008; built by #90 | Approved (PM, 29 Nov, #71) |
| Team Member pages not moved over; every Team Member address 301s to Our Team | `/team-members/*` → `/who-we-are/our-team/` (one wildcard line in `public/_redirects`; `scripts/serve-dist.ts` now serves `*` lines as Cloudflare does) | Empty shells on live, outside its sitemap and our address list. People are shown on Our Team, Who We Are and Our Network | PR #33; `scripts/import-wordpress/people-and-roles.ts`; built by #90 | Approved (PM, 29 Nov, #71: they 301 to Our Team) |
| Showreel video not served | `media-oversized/Showreel-final-V3.mp4` | 34 MB, over Cloudflare's 25 MB file limit | #7, PR #31 | Back to live: #72 (PM, 29 Nov: compressed under 25 MB with no visible loss, or the PM is asked) |

### Sections, links and fields

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Country links that went nowhere (France, Spain, Netherlands, Bulgaria, Turkey, UAE, Japan) removed | Where we are (homepage) | They linked to nothing on live | Spec #1, PR #30 | Approved (spec #1) |
| Admin "Edit Profile" link and other links to nowhere or to the WordPress admin removed | every page (`tests/home.spec.ts` checks it) | The admin link was exposed on the public homepage | Spec #1, PR #30 | Approved (spec #1) |
| "News" shortcut removed from Latest Insights | homepage | It linked to `/insights/news/`, which doesn't exist on live | #7, PR #31 | Approved (PM, 29 Nov: keep live bugs fixed) |
| "Our services" block (six cards linking to old addresses) left out | `/insights/our-work/` | Stale links; the Pillar cards cover the same ground | #8, PR #32 | Back to live: #72 (R1) |
| Placeholder text "Quote on your ethos towards delivering solutions within this sector" left out | 18 Service pages, `/services/*/*/` | Shown on live by mistake | #9, PR #33 | Approved (PM, 29 Nov: keep live bugs fixed) |
| Broken pieces not copied: the broken phone hero, blank slider images, the empty reviews strip, the stray "/" under call-to-action headings | sitewide | Broken on live | #35, PR #40 | Approved (PM, 29 Nov: keep live bugs fixed) |
| 22 Blog Post images left out | listed in `docs/content-team/blog-post-images-to-replace.md` | Already missing on live | #7, PR #31 | Approved (PM, 29 Nov: keep live bugs fixed) |
| Links with no text left out of imported posts | Blog Posts and other imported pages | Screen readers can't name them (they fail the accessibility check) | #7 handoff, `scripts/import-wordpress/html.ts` | Approved (PM, 29 Nov: R2, accessibility) |
| A video embedded twice in a row is shown once | imported pages | Live shows the same video twice | PR #32, `scripts/import-wordpress/html.ts` | Approved (PM, 29 Nov: keep live bugs fixed) |
| Founders' bios missing. Now copied from live word for word (Emma Cofie, John Cofie) | `/who-we-are/our-team/` (`src/content/team/emma-cofie.md`, `john-cofie.md`) | Live shows bios for the Founders, but the imported content had none. Nobody chose this | #42 handoff; copied by #92 (part of #73) | Matches live since #92 (how the bio opens stays with #73's Designer and Developer children) |
| Faint dot pattern on hovered job cards not built. Now built: it matches live (pattern, colour, size and no fade, at 1440px and 390px) | `/careers/` (`CareerCard.astro`, `card-dots` pattern and colour role) | Decorative only | #42, PR #49; built by #151 (Change Request #148) | Matches live since #151 |
| Hidden "brand = Chesamel" form field and the spam check (reCAPTCHA) left out of both forms | `/contact/`, newsletter band | Nothing is sent yet; #48 adds them | #11, PR #51 | Back to live: #48, parked (R1) |
| Footer links "SMEs" and "Employer Branding and Staffing" removed | footer, every page (`legalLinks` in `src/data/site.ts`) | They point at Our Work and Our Team; no such pages exist | #43, PR #60 | Approved (#43 settled) |
| The Contact Qatar office card is not a link, like the other office cards; and the office cards show no arrow box, since none is a link | `/contact/` (`OfficeCard.astro`) | Live links only Qatar's, to `/ar/who-we-are`, and shows an arrow box on every card. #43 settled that the cards behave the same; making none a link is this PR's reading | #43, PR #60 | Back to live: #72 (PM, 29 Nov: only Qatar's card is a link, and the arrow boxes show, as live) |
| Live's full-width mega menu not built: each header section opens a small dropdown | header, every page | Not in #43's list; proposed as a follow-up | #43, PR #60 | Back to live: #66 (PM, 29 Nov: follow-up) |
| An open role's "/ skills required" chips left out of its side column | `/careers/<role>/` (`RolePage`) | Our roles have no skills; live's career-skill archives were empty and redirect to Careers | #44 | Approved (#44 answer 3) |
| Careers' "Sorting" select and "Query Found" count not built | `/careers/` | Not in #43's list | #43, PR #60 | Back to live: #69 (PM, 29 Nov: follow-up) |
| A Blog Post's tag chips (WordPress tags such as "Workforce management") left out of its side column | Blog Posts (`LabelLinks`) | The importer didn't bring tags over; tag archives redirect to News | #44 | Approved (#44 answer 2) |
| The Podcast listing's "Service: All" and "Sorting: New" dropdowns not built | `/insights/podcasts/` | Not in #44's list | #44 | Approved (#44 answer 4) |
| The Podchaser tile on the Podcast listing is not a link: there is no Podchaser address for the show. Spotify, Amazon Music and Podcast Addict link to the show (each checked to open it, 29 Nov 2026); live's tiles aren't links | `/insights/podcasts/` (`src/data/podcast.ts`) | No address yet; add it to `showLinks` when the content team has it | #44 | Approved (#44 answer 8) |
| Three picture-only headings removed from Blog Post bodies. Each held only a picture with no description, linked from a Google Doc (`googleusercontent.com`), which doesn't load on live either | `/how-to-demonstrate-competence-in-your-esg-reporting/` (above "Step 1: Establish Clear ESG Goals & Targets"), `/marketing-transformation-in-healthcare/` (above "Current Challenges for Healthcare Marketers"), `/the-surprising-link-between-capex-opex-and-success-in-people-focused-businesses/` (above "Understanding Capex and Opex") | Broken on live, and a heading with no name for screen readers. Live has no alt text, so any description would be made up | #91 | Approved (PM, 2 Dec: answer A on #91) |

## Changed visually

### Colours: contrast fallbacks

Since 26 Nov the site copies live's colours 1:1 (ADR-0006). The one exception is a live colour pair whose text is too faint to pass WCAG AA contrast. That colour moves to the nearest value that passes, marked `AA:` in `src/styles/theme.css`. The Project Manager approved that rule and the known cases in #52, and on 29 Nov approved every contrast fallback under ADR-0008's R2. The one change: Pillar fills go back to live's colours with dark text (#65).

| What | Where | Live | Ours | Source | Status |
| --- | --- | --- | --- | --- | --- |
| Body text is dark grey, not live's lighter grey. Live's grey stays for large text and icons. Small text follows suit: Blog Post date and reading time, "read full bio", the Our Team filter buttons, Contact form hints and consent text | every page (`body` role); Blog Post cards, `/who-we-are/our-team/`, `/contact/` | rgb(127 132 140), 3.5:1 | rgb(60 70 77) | ADR-0002, #42, #52, PR #49, PR #51, PR #56 | Approved (#5, #52). PR #49 and PR #51 also listed the small-text cases for approval |
| Small lime labels on purple made paler | "/ get the latest industry news" (`label-on-indigo`) | rgb(194 240 15), 4.0:1 | rgb(224 247 131) | #52, PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| Newsletter form fields are 5% white, not 10% | newsletter band (`field-on-indigo`) | 10% white, 4.49:1 | 5% white | #11, PR #51, PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| Text on a Pillar fill is dark, not white. The fills are live's own Pillar colours | Report tiles, Case Study tags, hovered tags and Pillar tiles, the Pillar hero's "Our Work" button (`accent-*-fill`, `on-pillar-fill`) | white on the Pillar colour, 2.3 to 3.2:1 | rgb(20 31 38) on the Pillar colour: Sky 6.6:1, Rose 5.2:1, Mint 6.2:1, Tiger 7.2:1 | #52, PR #56, #85 | Approved (PM, 29 Nov: R2, contrast; ADR-0008). Built in #85 |
| Coloured tag text made darker | tags and Pillar labels on cards and Insight pages (`accent-*-text`) | the Pillar colour, 2.1 to 3.0:1 | for example Sky rgb(25 120 164) | PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| Quiet text on dark bands slightly lighter | dark bands and cards (`muted-on-dark`) | rgb(127 132 140), 4.1:1 | rgb(134 139 147) | PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| Industry step text on purple lighter | Industry pages (`body-on-indigo`) | rgb(217 219 222), 3.8:1 | rgb(236 237 238) | PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| First step word on the dark card a touch lighter | homepage steps (`step-1`) | rgb(115 66 255), 2.9:1 | rgb(118 70 255) | PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| Form error box darker | `/contact/`, newsletter band (`error-fill`) | Rose rgb(255 74 125), 3.2:1 | rgb(211 61 104) | PR #51, PR #56 | Approved (PM, 29 Nov: R2, contrast). Its text is live's 10px since #85 |
| Job card tags on hover stay purple with a white outline | `/careers/` | see-through white, 3.8:1 | Indigo at 10% with a white outline | #42, PR #49, PR #56 | Approved (PM, 29 Nov: R2, contrast) |
| Systango's orange button is darker | `/systango-partnership/` (`partner`) | rgb(240 147 0) under white text, 2.4:1 | rgb(168 103 0) | #43, PR #60 | Approved (PM, 29 Nov: R2, contrast) |
| Search panel text darker: "/ enter your search term below…", "close search", the result count and the excerpts | search panel, every page (`SiteSearch.astro`, `body`) | rgb(127 132 140), 3.5:1 on the panel | rgb(60 70 77) | #13, PR #61 | Approved (PM, 29 Nov: R2, contrast) |
| Grey text on dark bands uses the AA grey everywhere: section text, card text, list text, eyebrows | dark bands on every page (`muted-on-dark`) | rgb(127 132 140) | rgb(134 139 147) | #43, PR #60 | Approved (PM, 29 Nov: R2, contrast) |
| A Podcast guest's name on the dark episode list is a lighter Indigo | `/insights/podcasts/` (`emphasis-on-dark`) | Indigo rgb(115 66 255), 3.2:1 at 18px | rgb(146 108 255) | #44 | Approved (PM, 29 Nov: R2, contrast) |
| The share bar's label, the "Back to …" button's text and the side column's "Explore industry" use dark grey, not live's grey | Blog Post, Case Study, Podcast, Webinar and Report pages (`body`, `button-light-foreground`) | rgb(127 132 140), 3.5:1 | rgb(60 70 77) and rgb(61 69 77) | #44 | Approved (PM, 29 Nov: R2, contrast) |
| An open role's chips ("Hybrid", "Full-Time") have dark grey text, as the Careers cards' chips, not live's Indigo | `/careers/<role>/` (`Chip`) | Indigo rgb(115 66 255), 4.2:1 on the chip's tint | rgb(60 70 77) | #44 | Approved (PM, 29 Nov: R2, contrast) |
| The platform tiles on the light "Listen to Chesamel Unplugged" band and an episode's page are darker, to pass 3:1 as icons: Spotify, Amazon Music and Podcast Addict | `/insights/podcasts/`, `/podcasts/*` (`platform-*-on-light`) | Spotify rgb(30 215 96) 1.8:1, Amazon Music rgb(2 152 231) 2.9:1, Podcast Addict rgb(244 132 45) 2.4:1 | rgb(23 163 73), rgb(2 149 226), rgb(215 116 40) | #44 | Approved (PM, 29 Nov: R2, contrast for icons) |

**Left out of these tables because they copy live:** lime call-to-action buttons (item 2), the Pillar-coloured last button in Pillar and Service heroes (item 2), the Pillar-coloured rings and dark title on those heroes (item 3), and live's off-white page background (item 4).

### Other colour choices

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Each kind of button has one hover colour: dark → lime, purple → darker purple, light → white, outline → black | every button | Live is inconsistent; the homepage hero's and call-to-action's hovers were taken | PR #56 | Approved (PM, 29 Nov: R5, consistent hovers) |

### Layout, type and spacing

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Two section paddings are still rounded: the foot of Contact's hero is 32px on phones (live 31.2px) and Who We Are's intro 52px on phones (live 50.7px). Both are live's fluid values at 390px, not whole pixels, so no Tailwind step holds them. #85 took every other rounded size back to live (the Report tile's 22px title, the 42px pager buttons, the paddings in `layout.ts`) | `/contact/`, `/who-we-are/`, `/who-we-are/network/` (`32/104` and `52/168` in `src/components/lib/layout.ts`) | Not in #84's Design Brief, and a token per fluid padding wasn't settled | #39, #41, #85 | Back to live: #65 (PM, 29 Nov: R4 ends the rounding) |
| Between 390px and 1024px wide, type keeps live's 390px sizes (body 14.44px, Heading 2 44.58px, hero titles 48.25px, quotes 32.73px and so on) and takes live's wide sizes from 1024px. Live's phone type scales with the screen, so between those widths live's sizes differ | every page (the `*-phone` tokens in `global.css`) | The Project Manager on #85: Tailwind's rules and classes for all responsive work, so live's sizes are copied at Tailwind's breakpoints | #85 | Approved (PM, 2 Dec, answer on #85) |
| A section's top or bottom padding is 20px on phones where live's is 19.5px, live's side gutter there (under Culture's values, What We Do's "Why Us", a page hero's foot, Contact's other locations) | `20/48` and `20/64` in `src/components/lib/layout.ts` | Our side gutter is Tailwind's 20px (`px-5`), as the Project Manager answered on #85 for gutters | #85 | Approved (PM, 2 Dec, answer on #85) |
| Screen-width breakpoints are Tailwind's (640, 768, 1024, 1280px), not live's 600, 1000, 1248px | sitewide | Same reason | #39, #43 | Approved (#43 settled; PM, 29 Nov: live's 600, 1000 and 1248px map to Tailwind's 640, 1024 and 1280px) |
| The picture below "Take Regular Breaks" sits 20px below the paragraph above it, not 40px: the empty heading between them, which carried the extra space, is removed | `/how-to-manage-employee-wellbeing/` | Side effect of removing empty headings. The gap now matches the post's other pictures | #58 | Approved (#58, answer to question 5, 29 Nov) |
| Our Work pages are numbered, not live's "1/11" arrows | `/insights/our-work/` | Live's arrows can't be reached by keyboard, and "/11" is about 1.6:1 contrast | #42, PR #49 | Approved (#42 settled) |
| Our Team keeps an "All" tab, placed last | `/who-we-are/our-team/` | 3 Team Members have no team and would be unreachable | #42, PR #49 | Approved (#42 settled) |
| A black logo placeholder on the one Blog Post with no picture, and no placeholder on Case Studies (the ticket thought one Case Study had no picture, but it has one) | `/what-can-programmatic-marketing-do-for-your-business/` | Live has a picture for that Case Study (it loads late) | #42, PR #49 | Back to live: #65 (R1) |
| "Read full bio" can be reached and worked with the keyboard (Tab, then Enter or Space), shows the site's focus outline, and tells screen readers whose bio it is ("read full bio of Emma Cofie"); live's is a plain paragraph with no tab stop. How it opens and closes, its sizes, colours and 300ms timings copy live | `/who-we-are/our-team/` (`TeamCard.astro`, a native `<details>`) | Keyboard and screen-reader users can open a bio | #9, PR #33, PR #38, #73, #94 | Approved (#73: R1 back to live, keeping keyboard support under R2; #94's criterion "by mouse and keyboard") |
| A Team Member's photo shows no hover effect; live lays Indigo at 60% over it, fades in turning rings and lightens the icon buttons over 300ms | `/who-we-are/our-team/` (`TeamCard.astro`) | Not built yet: found while measuring #94 (`motion.mjs --select='.team-member-card .image-container' /who-we-are/our-team/`) | #94 | Not started: a follow-up from #94 |
| The date and reading-time line under a Blog Post title can wrap onto two lines | 201 Blog Posts | It now shares the line used on Podcasts, Webinars and Reports. It only shows where the line is too long, which none of the checked pages is | #53, PR #57 | Back to live: #65 (R1) |
| Industries section text stops at 768px wide | `IndustriesSection` (no page uses it today) | Same width as every other section | #53, PR #57 | No live counterpart: no page uses the Section, here or on live |
| Style guide side margin on phones is 20px, not 24px | `/style-guide/` (not on live) | Same as every page | #53, PR #57 | Approved (#53 answer 5) |
| Other style-guide changes: new sample pieces, sample headings one level lower, each topic in its own section | `/style-guide/` (not on live) | Follows the new building blocks | #53, PR #57 | Approved (PM, 29 Nov: R3, the style guide is not on live) |
| "Our Partner Brands" keeps the list's order: four a page on phones, nine (3 × 3) from 768px. Live's Swiper grid fills each page column by column, so its first phone page shows the 1st, 4th, 7th and 10th partners, and its first wide page shows eight (the ninth slot is empty) with two on page 2 | `/who-we-are/network/` (`CardList.astro`, `paged`) | #67's Settled decisions give four and nine a page; live's column order and empty slot are Swiper's grid filling, not a design | #67 | Status unclear: four and nine a page are settled on #67, but the order and the empty slot aren't. Live bugs stay fixed (ADR-0008) |
| From 768px to 1023px the partners' heading band uses the phone type sizes (as every Section here, below `lg`), where live's are fluid between them | `/who-we-are/network/` | Breakpoints are Tailwind's (R4); #85 answered that phone sizes hold below `lg` | #67 | Approved (PM, #85: "We follow Tailwind rules and classes for all responsive work") |
| "Partner with us" (live's outline button to `/contact/`, under "Our Partner Brands") is missing | `/who-we-are/network/` (the Section's `links` in `src/content/pages/who-we-are/network.md`) | It is wording in a content field, the Content Writer's scope (`site-agents/scopes.json`). The Section already shows `links` as live's dark-band buttons once they are added | #67 | Status unclear: needs a Content Writer ticket |
| The header stays in the page and sticks to the top as it scrolls; live's is fixed over each hero. Each hero's top padding is live's less the header's height, so the pages measure the same. The homepage's header is fixed over its hero, as live | header, every page (`Header.astro`, `src/data/header.ts`) | The breadcrumb test and the heroes stay simple | #43, PR #60 | Approved (PM, 29 Nov: the sticky header) |
| The share bar is shown on phones, with its label, and wraps rather than scrolling sideways; copy link says "Link copied" | Blog Post, News, Case Study, Podcast and Webinar pages (`ShareBar`) | Live hides it on phones, and its Webinar page scrolls to 570px at 390px wide | #44 | Approved (#44 settled) |
| "Back to …" goes to each page's own listing: Blog Posts, Case Studies (`/insights/our-work/`, not live's redirecting `/our-work/`), Podcasts and Webinars | `InsightClose` | Live's Podcast and Webinar pages say "Back to Blog Posts" | #44 | Approved (#44 settled) |
| A Case Study page ends with "Let's talk", not live's "Our Services" | `/case-studies/*` | The same two buttons as every Insight | #44 | Approved (#44 settled) |
| "Our Related Blog Posts" shows one card at a time on phones, two from 768px and three from 1024px | Blog Post, Podcast, Webinar and Report pages | Live squeezes three into about 110px each on phones | #44 | Approved (#44 settled) |
| Podcasts and Webinars show no reading time; live shows "0 min read" | Insight heroes | "0 min read" says nothing | #44 | Approved (#44 settled) |
| Reports show their date in the hero, as #44 settled; live shows none | `/reports/*` | The ticket's settled text and live disagree | #44 | Approved (#44 answer 10) |
| A Podcast's hero shows its guest after the date | `/podcasts/*` | Live shows an empty "/" line and no guest | #44 | Approved (#44 answer 7) |
| Blog Posts and News posts open with the same light hero as the other Insights; an Insight with no Pillar has no rings | Blog Posts, `/podcasts/*`, `/webinars/*` | Live's Blog Post hero; live's Podcast shows Sky rings with no Pillar | #44 | Approved (#44 answer 6) |
| An open role's page follows live: a light hero with solid Indigo rings, the facts as chips, the location and the posted date; "/ about the job" (the description's opening, cut at about 380 characters) and "/ get started now" with the Apply button in the side column; then the dark logo strip and "Our Related Blog Posts". Before #44 the hero had no rings and carried the Apply button. Differences left: the hero's pin and calendar are grey (live's are Indigo), the row's text is 18/20px (live 16px); the title takes an Insight's size since #85, 51.84px and 33.45px on phones (live's is 52px, 44.6px on phones) and its colour the heading grey (live's is black), the description's headings 28px (live 52px, 44.6px on phones), and the Apply button 48px tall (live 56px), left for the parity sweep (R4) | `/careers/<role>/` (`RolePage`) | One hero for every detail page | #44 | Approved (#44 answer 3); the listed differences: Back to live: #65 (R4) |
| A Blog Post's hero image is shown at the top of its body; live's Blog Post page doesn't show it | Blog Posts | Kept from before #44 | #44 | Approved (#44 answer 9) |
| The side column is shown on phones, above the body; live hides it | Blog Post, Case Study, Webinar and Report pages (`SidebarColumns`) | Its links stay reachable on phones, in the same order as on wide screens | #44 | Approved (PM, 29 Nov: R3) |
| Most buttons are 16px text, 48 to 50px tall; live's are mostly 20px and 56px tall (for example Join us' "Get in touch" and "View all Vacancies" on `/culture/` and `/careers/`). Only the buttons #65's rows named are live's size since #85: under an Insight, "View All Blog Posts" and Culture's "Connect" | every page (`Button`, `size="lg"` in `src/components/lib/button.ts`) | Found while measuring for #85; no #65 row names the other buttons | #44, #85 | Status unclear: for the Project Manager to ticket (R1, R4) |
| Our Approach cards: the step titles are 20px (live's 30px, 24.44px on phones), the text 16px (live's 20px, 14.44px on phones), the title 8px over the text (live's 16px), the slides 628px wide (live's 595px, 90px apart), and the first card starts 56px under the heading at 1440px and 40px at 390px (live's 139px and 78px). The drawings, their size, gap and place match live since #68 | `/who-we-are/` (`SectionCard` variant `row`, `CardList` `slider`) | Found while measuring for #68 (`node scripts/measure-live/measure.mjs /who-we-are/` and `--ours`, 2 Dec 2026); #68 covers the icons and their place only | #68 | Status unclear: its ticket opens from #68's follow-up when #68 merges, copying live (R1, R4) |
| A dark Blog Post card turns white when hovered or focused, as live, but its date and reading time take `body` and its calendar and clock icons `subtle`; live's stay grey rgb(127 132 140) and white rgb(245 245 245) on the white fill | "Our Related Blog Posts" (`BlogPostCard tone="dark"`) | Live's grey fails AA on white at 14px, and its white icons vanish | #89 | Approved (PM rules, 29 Nov: R2, contrast) |
| An episode's "Read more" is a real control (a `<details>` toggle) that works by keyboard and without JavaScript, and reads "Read less" while open; it grows the clamped text in place, as live | `/insights/podcasts/` (`PodcastCard`) | Keyboard support, as #44 asked. Unverified: whether live's label changes once open (`motion.mjs --click` saw nothing appear or disappear) | #44, #89 | Approved (PM rules, 29 Nov: R2, keyboard support) |
| No hero text sits on the rings. The text column stops where the rings begin: 112px short of the edge on phones, and from 1024px a column that ends where live's rings begin at 1440px (572px wide there). Below 1440px the rings scale with the screen (920px at 1440px), so they stay clear of the text. On phones the meta row stacks one item a line, as live's. Live runs titles and dates over its rings (grey on a ring colour, under AA): a two-line title such as The Flex Index's wraps to three lines here | Insight and open-role heroes (`InsightHero`, `--container-insight-text` and `--spacing-insight-rings*` in `global.css`) | Accessibility (AA) | #44 review | Approved (PM, 29 Nov: R2, contrast) |

### Components, icons and motion

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| The Menu button's bars and the menu arrow use a standard icon set (Lucide), so they look slightly different | header | All icons come from one place | #41, PR #45 | Approved (#41) |
| Footer social icons come from a standard brand-icon set (Simple Icons). Podchaser shows a generic podcast icon | footer; Podcast pages | One icon set; it has no Podchaser logo | #41, PR #45 | Approved (#41) |
| The footer logo includes the tagline "Believe it’s possible" | footer, every page | Live has no tagline logo. It is built from the live logo and page 11 of the brand guidelines | #6, PR #30 | Approved (#6 acceptance criteria) |
| "Where we are" world map redrawn from live's dots as lighter-weight circles (674 KB to 112 KB) | homepage (`public/images/world-map.svg`) | Page weight. It is meant to look the same, but no side-by-side comparison is recorded, so whether it looks different isn't verified | #6, PR #30 | Back to live: #72 (R1: compared side by side; live's map if they differ) |
| Homepage video made much smaller (1.5 MB, against live's 7.5 MB), with no sound. It plays on phones too, as live, since #89. Visitors who ask for less motion and data-saver users see a still frame | `/` | Page weight and motion preferences | #35, PR #40, #89 | The data-saver still frame: Approved (PM, 29 Nov: R5). The still frame for less motion: decided on the follow-up from #88's Brief. The smaller file, while it looks the same: Approved under R5 (coordinator's reading; PM may revisit). No sound matches live, whose video is muted too |
| The brand rings turn once (4.5 seconds) and stop; live spins them forever | heroes, call-to-action band | Stopping within 5 seconds means no pause button is needed (WCAG 2.2.2) | #35, PR #40 | Approved (PM, 29 Nov: R2, WCAG 2.2.2) |
| Pause buttons on the homepage video and word slider, on the client-logo strips and on the "+ Join us" photo strip | `/`, logo strips, `/who-we-are/`, `/who-we-are/network/` | Moving content longer than 5 seconds must be pausable (WCAG 2.2.2); live has none | #35, #43, PR #40, PR #60 | Approved (#35, #43 settled) |
| Sliders work with the keyboard, right to left and without JavaScript | every slider | Accessibility | #35, PR #40 | Approved (#35) |
| In filters, Tab reaches one button per filter and the arrow keys move between them | News, Our Work, Our Team filters | Standard behaviour of the component used | #37, PR #38 | Approved (PM, 29 Nov: R2, keyboard support) |
| For visitors who ask for less motion: no video, no changing words, a still logo strip, no fade-in | sitewide | Visitor preference | #35, PR #40 | Approved (#35) |
| Careers benefits use standard icons (Lucide award, heart-handshake, party-popper, sun, scale, dog) in place of live's illustrations | `/careers/` | One icon set | #43, PR #60 | Approved (#43 settled) |
| The homepage header also turns white while keyboard focus is in it; live's does on hover only | `/` | Keyboard users see the same as mouse users | #43, PR #60 | Approved (PM, 29 Nov: R2, keyboard support) |
| A partner's Logo Tile takes keyboard focus, and focus shows the same Black panel with its name and line as hover, with a focus outline; live's tiles have no tab stop and show it on hover only | `/who-we-are/network/` (`LogoTile.astro`) | Keyboard users see the same as mouse users | #67 | Approved (#67 Settled decisions and Approved deviations: R2, "focus look matching each hover") |
| The partners' hover panel text is rgb(134 139 147), the AA `muted-on-dark` role; live's is rgb(127 132 140) on Black | `/who-we-are/network/` (`LogoTile.astro`) | Live's grey fails AA at 20px (and 14.44px on phones) on Black | #67 | Approved (PM, 29 Nov: R2, contrast) |
| A job card's faint dot pattern also shows while the card has keyboard focus; live's shows on hover only | `/careers/` (`CareerCard.astro`) | Keyboard users see the same as mouse users | #151 (Change Request #148) | Approved (Change Request #148, Requester: JagpalSinghKooner) |
| Keyboard focus shows a revealing Section at once, so focused content is never faded or moving under the header; live animates it regardless | every page after its first Section (`Base.astro`'s reveal script) | The header's focus fix measures once, one frame after focus: a Section still rising after that carried focused content up to 2rem under the header (WCAG 2.4.11) | #145, PR #162 | Approved (decided on the PM's behalf, 1 Dec: R2, WCAG 2.4.11; the PM to confirm) |
| A marquee row (a client-logo strip, or the Join us photo strip) can be reached with Tab before its script runs (and with no script at all); once the script runs, a moving strip has no tab stop and a still one keeps it only while its logos overflow, as before. Live's strip has no tab stop | every marquee row: the client-logo strips and the Join us photo strip (`JoinUsSection.astro`), through `marquee-content.astro` and `marquee.astro` | A scrolling row a keyboard can't reach fails WCAG 2.1.1, and axe's `scrollable-region-focusable` caught it on Blog Posts when it ran before the script | #163 | Approved (decided on the PM's behalf, 2 Dec: R2, WCAG 2.1.1; the PM to confirm) |
| A delivery model tile takes keyboard focus, and focus shows the same Indigo tile, reverse icon and text as hover; live's tiles have no tab stop and show it on hover only | Pillar pages (`DeliveryModelsSection.astro`) | Keyboard users see the same as mouse users | #43, PR #60, #89 | Approved (PM rules, 29 Nov: R2, keyboard support) |
| Search results are Pagefind's: a bordered card per result with its title and a line of matching text, a count such as "198 results for marketing" on the left, and Pagefind's search box (a bordered box with a small icon inside and a "Clear" button). Live lists numbered titles ("/ 01") with two lines of text, "112 Results Found" on the right, under an underlined field | search panel, every page (`SiteSearch.astro`) | Pagefind replaces WordPress search; its ready-made UI, restyled with the theme's colours and fonts | #13, PR #61 | Approved (#13 settled: approved deviation) |
| The search button is 40px square, the height of the Qatar link beside it; live's is 48px, as are its other header controls | header, every page | One height across our header's controls (#43 made them 40px) | #13, PR #61 | Back to live: #66 (R1, R4) |
| On phones the search panel covers the page under the header, with a "close search" button. Live's sits inside the open menu, over its links, with the menu's buttons still showing below, and has no close button on phones (the search button closes it) | search panel, phones | The panel is a modal dialog, and a touch screen has no Escape key | #13, PR #61 | Approved (PM, 29 Nov: R2; the rule the PM chose lists the phone close button) |
| The search button's magnifier and the panel's cross are Lucide icons, a little different from live's | header, search panel | One icon set (`Icon`) | #13, PR #61 | Approved (#13 settled) |
| Search finds every page's main content except the listings: the Insights hub, News, Our Work, Podcasts, Webinars, Reports, Industries and every paged listing. 404 and the style guide are left out too. Pillars, Services and Industries are found | search panel (`src/data/search.ts`) | Each result is the item itself, not a listing of it | #13 (question and answer on the ticket), PR #61 | Approved (#13 answer, 29 Nov) |
| Search leaves out the parts of a page that aren't its own content: the breadcrumb, Pillar labels, an Insight's date and reading time, a Case Study's date and field labels, buttons, Pillar and Industry links, the closing call to action, the related Insights and Case Studies sliders, and pause, play and number marks | search results, every page (`data-pagefind-ignore` in those Components) | A page is found for what it says, and its excerpt shows its text | #13, PR #61 | Approved under R5 (coordinator's reading; PM may revisit) |
| Matched words in search results are bold Indigo | search results | Pagefind marks them; Indigo makes them stand out from the grey excerpt | #13, PR #61 | Approved under R5 (coordinator's reading; PM may revisit) |
| If search can't load, the panel says "Search couldn’t load." with a "Try again" button | search panel | Live has no such message | #13, PR #61 | Approved (PM, 29 Nov: R3, an addition) |

## Changed in content

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Forms show live's thank-you message but send nothing | `/contact/`, newsletter band (Home, Our Work, Who We Are, Culture) | Sending to HubSpot is parked (#48). It no longer blocks the switch to the new site (#21) | #11, #48, PR #51 | Approved (#11; PM, 29 Nov: #48 is parked, and going live doesn't wait for it) |
| Report pages: "Download Full Report" goes to the Contact page, not live's HubSpot form that emails the report | `/reports/*` | Forms are #11 and #48; the form's ID is kept in each Report's file | #8, #44 | Approved (#44 answer 1) |
| The Contact form's Terms & Conditions and Privacy Policy links point to the current PDFs | `/contact/`; `legalLinks` in `src/data/site.ts` | Live's links (2021 PDFs) lead nowhere | #11, PR #51 | Approved (PM, 29 Nov: keep live bugs fixed) |
| London's "Get Directions" opens Google Maps | `/contact/` | Plain text with no link on live | #9, PR #33 | Approved (#43 settled) |
| The "+ Join us" photo strip shows the published Founders and Executive Leadership (John Cofie, Emma Cofie, Calvin Reeves, Arabella Warden, Charlotte Eastman); live's strip shows other people (Olivia Bennett, Izaac Chong, Christina Germino), who are not Team Members here | `/who-we-are/`, `/who-we-are/network/` (`members` on the joinUs Section) | The Project Manager's answer moved the leadership's photos into the strip; who appears in it is this PR's reading | #9, #43, PR #33, PR #60 | Back to live: #72 (R1) |
| "We're" became "We’re" (curly apostrophe) | "How we add value" on `/insights/our-work/` and its page 2 | One shared copy of the text, using the homepage's wording | #53, PR #57 | Back to live: #72 (R1) |
| Homepage Latest Insights shortcut "Blog" renamed "News" | `/` | It links to News (`/insights/blog/`) | #7, PR #31 | Back to live: #72 (R1) |
| 3 posts that live sent to a picture file are shown as normal Blog Posts | `/the-dos-and-donts-of-using-business-intelligence-in-your-business/`, `/why-now-is-the-time-for-sustainability-consulting/`, `/the-future-of-marketing-is-personal-but-at-what-cost/` | A WordPress bug on live | #10, PR #36 | Approved (#10 handoff) |
| Old listing links with page and filter settings still work: they are translated to our page numbers and filters | News, Our Work, Podcasts (live's `?pages=`, `?a_services=`, `?a_industries=`) | Old links keep working | #42, PR #49 | Approved (#42) |
| Listings split into numbered pages: 6 posts a page on News, 4 on Our Work, 3 on Podcasts, 8 on Our Team | `/insights/blog/page/2/` and so on | Live does the same, at different addresses | #42, PR #49 | Approved (#42) |
| Broken links with a missing "/" (`chesamel.comwp-content`) repaired | imported pages | Broken on live | #7 handoff, `scripts/import-wordpress/html.ts` | Approved (PM, 29 Nov: keep live bugs fixed) |
| YouTube videos use YouTube's privacy-enhanced player | Blog Posts, Webinars, Podcasts (`youtube-nocookie.com`) | No YouTube cookies before consent | #7, PR #31, PR #32 | Approved (PM, 29 Nov: R3, a privacy addition) |
| The Qatar link still points at the old Arabic Who We Are address, which now redirects to the English page. It is still marked as an Arabic link | header on every page (`Header.astro`, `hreflang="ar"`) and "Where we are" on the homepage; `qatarLink` in `src/data/site.ts` | A side effect of the Arabic redirects | #6, #10 | Approved (PM, 29 Nov: keep the link until #14). Its Arabic-language marker goes: #66 |

## Changed for SEO and accessibility

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Page titles and search descriptions copied from live. 3 titles and 117 descriptions fall back to the item's first 155 characters, cut at a word | every page; each item's file or `src/data/page-seo.json` | Keep Google rankings through the switch | #54, PR #55 | Approved (#54 settled) |
| Each page shares the same picture live uses. Without one it shares its own main picture, then one site picture (live's homepage share picture, cut to 1200×630) | every page; `public/images/share/chesamel.jpg` | Live has no default share picture | #54, PR #55 | Approved (#54, option A) |
| Our own preferred-address, social-sharing and X/Twitter card tags replace live's | every page (canonical, Open Graph, `twitter:card`) | SEO standard | #54, PR #55 | Approved (#54 settled) |
| The search panel is a labelled modal dialog: the cursor goes to the search box, Escape closes it, and focus returns to the search button | search panel, every page | Keyboard and screen-reader users | #13, PR #61 | Approved (#13 settled) |
| In the search panel, Tab stays inside it, and a click outside it (the header included) closes it | search panel, every page | How a modal dialog behaves; #13 settled focus in, focus return and Escape only | #13, PR #61 | Approved (PM, 29 Nov: R2) for keeping Tab inside. A click outside: Back to live: #66 (R1) |
| Sharing tags also give the language as British English and the share picture's size | every page (`og:locale en_GB`, image width and height) | Extras added in the PR | PR #55 | Approved (PM, 29 Nov: R3, SEO) |
| Our own structured data for search engines replaces live's: the organisation, website, page, breadcrumb, and each page's type (post, article, job, podcast episode, video, person, service) | every page (JSON-LD, `src/lib/structured-data.ts`) | Search and AI visibility | #54, PR #55 | Approved (#54 settled) |
| Structured-data details: the "last changed" date is the publish date; job pages carry job type and location; offices carry country and postcode; the organisation logo is a 512px picture; no X/Twitter account named | `src/lib/structured-data.ts` | Judgement calls | PR #55 | Approved (PM, 29 Nov: R3, SEO) |
| Page 2 onwards of a listing adds ", page N of M" to its title and description | News, Our Work, Podcasts | Live repeats page 1's title on every page | #54, PR #55 | Approved (PM, 29 Nov: R3, SEO) |
| The "page not found" page is hidden from search engines and names no address | `/404` (`noindex`) | It is shown at every unknown address | PR #55 | Approved (PM, 29 Nov: R3, SEO) |
| The style guide is hidden from search engines and left out of the sitemap | `/style-guide/` (`src/noindex.mjs`) | Private page | Spec #1, PR #29 | Approved (spec #1) |
| Two Case Studies share one search description. Live gives the Financial Services Series the Wembley summary word for word; the fix is on the content team's list | `/case-studies/google-financial-services-series/`, `/case-studies/google-partnership-kickstart-2026-wembley/`; `docs/content-team/content-fixes.md` | No new copy until the content team writes it | #54, PR #55 | Approved (#54, option D) |
| The sitemap is at `/sitemap-index.xml`; live's address, `/sitemap_index.xml`, 301s to it | site root; `public/_redirects` | The name Astro uses | #5 handoff; redirect built by #90 | Approved (PM, 29 Nov, #71: the old address 301s to the new one) |
| News posts (`/news/*`) are marked as news articles (`NewsArticle`) for search engines; other Blog Posts stay blog posts (`BlogPosting`) | `/news/*` (`src/lib/structured-data.ts`, `src/layouts/BlogPostPage.astro`) | Found in the #44 review; outside #44 | #44 review; built by #90 | Approved (PM, 29 Nov, #71: news posts are marked as news articles) |
| Card titles are numbered in the page's heading order, but look like live's smaller headings | Blog Post, Case Study and job cards (h2/h3 styled as live's h5/h4) | No skipped heading levels | #42, #53, PR #49 | Approved (#53 settled) |
| 322 pages are checked for one main heading and no skipped heading levels: every page built from a content file plus `tests/pages.ts` (listing pages 3 onwards share page 2's template) | `tests/headings.spec.ts` | Screen readers and search engines (ADR-0007) | #53, PR #57; #58 | Approved (#53, #58 settled) |
| Headings inside Blog Post and Case Study text are renumbered when the site is built: no main heading inside the text, the text's top heading is a level-2 heading, and no level is skipped. Each keeps live's size, and the content files are unchanged | 141 pages (99 Blog Posts, 42 Case Studies), 576 headings; `src/lib/heading-levels.ts` (`data-look` keeps the size) | Live's text skips levels and 3 posts carry a second main heading. Screen readers and search engines read the outline | #58 | Approved (#58 settled; outline rule in the 29 Nov answers) |
| Headings with nothing in them are removed. Headings holding only a picture stay | `/how-to-manage-employee-wellbeing/` (an empty `# ` and `## `) | Empty headings are noise for screen readers and search engines | #58 | Approved (#58 settled; picture-only headings in the 29 Nov answers) |
| Three headings hold only a picture with no description (alt text), so screen readers find a heading with no name. Kept as live; the content team could add a description or make the picture an ordinary one | `/how-to-demonstrate-competence-in-your-esg-reporting/`, `/marketing-transformation-in-healthcare/`, `/the-surprising-link-between-capex-opex-and-success-in-people-focused-businesses/` | Picture-only headings stay (#58 answer 4), and descriptions are content | #58, PR #63 | Removed by #91 (PM, 2 Dec: answer A on #91; row under *Sections, links and fields*) |
| The page structure is marked up by meaning: sections, articles, lists, dates, addresses, navigation | sitewide | Screen readers and search engines | #53, PR #57 | Approved (#53) |
| "Skip to content" link and one marked main area on every page | every page | Keyboard users | #6, PR #30 | Approved (PM, 29 Nov: R2, keyboard support) |
| Every page button and icon button has a name for screen readers; changing page is announced as "Page n of m" | listings, Our Team | Screen readers | #42, PR #49 | Approved (#42 settled) |
| Every hover effect has a matching keyboard-focus look | sitewide | Keyboard users | #35, PR #40 | Approved (#35) |
| Every link that opens in a new tab tells screen readers so with "(opens in a new tab)", as the team LinkedIn links already did. Nothing visible changes | podcast cards' Spotify play button, share buttons, podcast platform links, card heading links to other sites; brand and team LinkedIn links unchanged (`PodcastCard`, `ShareBar`, `PlatformLinks`, `SectionCard`) | Screen-reader users aren't surprised by a new tab | #136, #137 | Approved (PM, #136: R2, accessibility) |

## Added that live doesn't have

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Cookie banner (Accept all / Reject all) and a "Cookie settings" link in the footer. HubSpot tracking loads only after Accept all | every page (`CookieBanner.astro`) | UK consent rules; live has no banner | #12, PR #50 | Approved (#12 settled) |
| Cloudflare Web Analytics, which sets no cookies | every page, once its token is set | Visitor numbers without needing consent | #12, PR #50 | Approved (#12). The token is a #21 step |
| Fonts served from the site itself; nothing loads from Google before consent | every page | Privacy | #5, PR #29 | Approved (PM, 29 Nov: R3, a privacy addition) |
| A file telling search and AI crawlers they're welcome, naming 10 AI crawlers | `/robots.txt` | AI visibility. The ticket named 4 (GPTBot, ClaudeBot, PerplexityBot, Google-Extended); the PR added 6 more | #54, PR #55 | Approved for all 10 (PM, 29 Nov: R3, SEO) |
| A summary file for AI tools listing the Services, Insights, Case Studies and Company pages | `/llms.txt` | AI visibility | #54, PR #55 | Approved (#54) |
| Preview copies of the site tell search engines not to list them | `*.pages.dev` (`X-Robots-Tag: noindex` in `public/_headers`) | Previews must never show up in search | #54, PR #55 | Approved (#54) |
| A private style guide showing every colour, logo, icon and building block | `/style-guide/` | Design System reference | Spec #1, PR #29 | Approved (spec #1) |
| Every Podcast and Webinar has its own page, linked from its listing. Live's Webinars listing shows 2 of 5, and neither listing links to item pages | `/insights/podcasts/`, `/insights/webinars/` | Every item can be reached | #8, PR #32 | Approved (PM, 29 Nov: R3, an addition) |
| Webinars with no text show their recording (live never shows it) | `/webinars/*` (`scripts/import-wordpress/webinars.ts`) | Makes the recording available | PR #32 (in the code, not in the PR description) | Approved (PM, 29 Nov: R3, an addition) |
| Country addresses (`/france`, `/spain` and so on, for 7 countries) redirect to Contact | `public/_redirects` | Live never had them; they catch guessed or old links | Spec #1 ("redirect to the contact page"), PR #36 | Approved (spec #1) |
| Any group of cards can be shown as a slider | content files (`layout: slider`) | An option for Content Editors | #35, PR #40 | Approved (PM, 29 Nov: R3, an addition) |
| One switch turns the whole site to the brand guidelines' colours | `src/data/theme.ts` | Lets the brand colours replace live's later | #52, PR #56 | Approved (#52) |
| No sideways scroll on phones: long button labels wrap | every page; live's `/services/marketing-engine/` overflows to 465px | Live bug | #43, PR #60 | Approved (#43 settled) |

## Kept as live, waiting on a content decision

No change was made. Each was flagged in a PR for the Project Manager or the content team to decide. The two Case Studies with the same summary are listed under *Changed for SEO and accessibility*.

| What | Where | Source |
| --- | --- | --- |
| All 5 Industry pages say "/ stories from the tech sector" | `/industries/*` | PR #32 |
| Reports 623 and 624 have no intro text | `/reports/*` | PR #32 |
| 162 Blog Posts have no Industry | `docs/content-team/blog-posts-without-industry.md` | PR #31 |
| 24 of 44 Case Studies and 9 of 10 Podcasts have no Industry or Pillar | content files | PR #32 |
| Card pictures have no description for screen readers | cards | PR #32 |
| The author is stored but not shown; 141 posts name `seoworks`, the Agency's account | Blog Posts | PR #31 |
| Jay Ashar's photo file is named `Dilshan-Swaris-4.png` | Our Team | PR #33 |
| 3 Team Members have no team (Paggie Chen, Chelsea Mooney, Alayka Hafiz) | Our Team | PR #33 |
| The "Fixed Term" delivery model says one sentence twice | Pillar and Service pages | PR #33 |
| Team Members' email addresses are published | Our Team | PR #33 |
| 11 pictures in posts are still loaded from Google's servers (`googleusercontent.com`) and may break (3 more, in picture-only headings, were removed by #91) | Blog Posts | PR #31 |

## Superseded decisions

Older handoffs and PRs describe choices that were later reversed. None of these is on the site any more.

| Old decision | Where it was made | Replaced by |
| --- | --- | --- |
| Brand guidelines win over the live look (ADR-0002) | #6, PR #30 | Copy live 1:1, with contrast as the only exception (ADR-0006, #52, decided 26 Nov) |
| Hero word on a purple highlight instead of live's orange | #6, PR #30, PR #40 | Live's word colours: Business purple, Digital sky blue, Marketing rose, Workforce orange (PR #56) |
| Step words with a purple underline instead of live's colours | #6, PR #30 | Live's coloured step words (PR #56) |
| Purple buttons instead of live's lime | #6, PR #30, PR #40 | Lime call-to-action buttons (PR #56) |
| The call-to-action's purple logo watermark left out | #6, PR #30 | Restored (PR #56) |
| Rings only purple or white | #35, PR #40 | Pillar-coloured rings on Pillar, Service and Case Study heroes (PR #56) |
| No Pillar colours | #9, PR #33 | Small Pillar colour touches (#41, PR #45), then live's full fills (PR #56) |
| Pillar colour only as an outline: Report tiles, tags and hovered tiles never filled | #41, #42, PR #49 | Filled with the Pillar colour, darkened for contrast (PR #56), then live's own colour with dark text (ADR-0008, 29 Nov; built in #85, for #65) |
| Live's sizes snapped to the nearest Tailwind step ("approved deviation: Tailwind scale") | #39 triage, #41, #43, ADR-0005, ADR-0007 | Live's exact values, through Tailwind's classes or named theme tokens (ADR-0008, R4, 29 Nov; built in #85, for #65) |
| Tag text in dark grey | #6, #7, PR #49 | Tag text in the Pillar colour (PR #56) |
| DM Sans font for subheadings | ADR-0002, PR #29 | Figtree, as live (PR #56) |
| Heading sizes 56, 40 and 28px | #5, PR #29 | 72, 52 and 30px from 1024px wide (#35, PR #40) |
| Homepage hero a still picture with a fixed heading; client logos wrap | #6, PR #30 | Live's video, changing words and moving logo strip (#35, PR #40) |
| "How we work" and other sliders shown as plain grids | #8, PR #32 | Sliders again (#35, PR #40) |
| Rounded header buttons, footer social links and skip link | #37, PR #38 | Square, as live (#35, PR #40) |
| Form errors in dark grey text with a rose border | #11, PR #51 | A filled error box with white text (PR #56) |
| "Latest Work" slider above the catalogue (#42 ticket text) | #42 | Below the catalogue, as live (#42 answers) |
| "Start with an Exploratory Assessment" as text only (#43 ticket text) | #43 | Copy live, with its photo (#43 answers, 29 Nov) |
| Heading fix rule "distinct levels map to consecutive levels", and removing bold inside headings (#58 ticket text) | #58 | Each heading one level below the one it sits under; bold kept; only headings with nothing in them, not picture-only ones, count as empty (#58 answers, 29 Nov) |
| The main branch unprotected, relying on the rule in AGENTS.md | #2 | Repo made public, with a "Protect main" ruleset (#15, #46) |
| Social icons in the Contact hero not built | PR #51 | Square social tiles under Contact's title, as live (PR #60) |
| The header dark on every page | #35, PR #40 | Live's three header looks: see-through on the homepage, always white on some pages, Black turning white elsewhere (PR #60) |
| Client-logo strips light where live's are dark | PR #56 | Live's dark strips with its grey logo files (PR #60) |
| Contact showing all five offices in one list | #9, PR #33 | "Our London Office" over its map, then a dark "Our Other Locations" band, as live (PR #60) |
| New heading "Our Locations" over a single office list on Contact | #9, PR #33 | Live's "Our London Office" and "Our Other Locations" (PR #60) |
| Culture's "Join our Community" with the newsletter form | #11, PR #51 | Live's LinkedIn, YouTube and Instagram links, no form (#43 answers, 29 Nov; PR #60) |
| The "Our leadership" slider on Who We Are and Our Network | #9, PR #33 | Removed; those photos pass beside "+ Join us" (#43 answers, 29 Nov; PR #60) |

## Still to come

| Ticket | What it will change relative to live | Status |
| --- | --- | --- |
| #14 | Arabic set up under `/ar/`, with one machine-translated sample post marked as a placeholder (it must be replaced or removed before #21) | Not started, blocked by #65 to #73 (ADR-0008) |
| #15 | Sveltia CMS at `/admin/` replaces the WordPress admin for Content Editors | Not started, blocked by #14 |
| #48 | Contact and newsletter forms send to HubSpot | Parked (29 Nov); no longer blocks #21 (PM, 29 Nov) |
| #20 | An employee trial of the whole Site Agent team on the Preview site, through Slack, ending with the Project Manager's sign-off. It happens **before** the DNS switch (ADR-0009, decision 18) | Not started; after Slack (#18, #19) |
| #97 | If the company approves the project, the repo moves to private on GitHub Pro before the switch (ADR-0009, decision 42) | Not started; after #20 |
| #83 | Content changes made on WordPress since the first import, and any new SEO on new or changed posts, brought across just before the switch; all of our SEO and design fixes kept (ADR-0009, decision 21) | Not started; after #20 |
| #21 | The switch to the new site, after the trial (#20) and the content sync (#83): the Web Analytics token, Cloudflare's AI-bot blocking off, HubSpot's own cookie banner off, a fresh check of live's addresses | Not started |
| #65 to #73 | The parity tickets (ADR-0008): theme sizes and Pillar fills (#65), header (#66), Our Network tiles (#67), Our Approach icons (#68), Careers (#69), interactions (#70), SEO (#71), content (#72), Our Team bios (#73). Each takes its rows above back to live | Not started; run by the Site Agent team as its first work, so each is blocked by the whole core team: #24, #76, the four added Roles #79 to #82, and the learning loop #25 and #26 (ADR-0009); #14 waits for all of them |

## Project and process changes

These change how the site is built and run, not what visitors see.

| What | Source |
| --- | --- |
| The site moves off the Agency's WordPress theme to files in Chesamel's own GitHub repo (Astro, hosted on Cloudflare Pages) | ADR-0001, PR #22 |
| The repo was made public with a "Protect main" ruleset: changes only through pull requests, and `Build and test`, `URL parity on Preview` and `Cloudflare Pages` must pass (decided 25 Nov, public by 26 Nov) | #15, #46 |
| Every live address is listed and checked on every pull request (`urls/inventory.json`, `urls/decisions.json`) | #3, #10, PR #28, PR #36 |
| Building blocks come from Fulldev UI, and an automatic check blocks raw colours, inline drawings and one-off sizes | ADR-0005, PR #38, PR #45 |
| The automatic check now also blocks any arbitrary Tailwind value or variant (such as `gap-[8%]` or `[&>li]:`), in pages too, except a named allow-list with reasons | #44 (`scripts/check-toolkit.ts`, ADR-0005) |
| Colours come from one theme file, with `live` and `brand` palettes | ADR-0006, PR #56 |
| A Reviewer agent checks every pull request by the Project Manager or `chesamel-bot` and posts the `Agent review` check; a Developer pull request it sends back, or whose checks are red, gets up to 2 fix rounds before `needs-human` | #24 (`.github/workflows/review.yml`, ADR-0009) |
| An agent pull request that gets `needs-human` after its auto-merge was turned on (for example a Reviewer escalation, or the Project Manager adding the label by hand) has its auto-merge turned off again, so it waits for the Project Manager instead of merging by itself | #286 (`.github/agents/auto-merge-off-rules.ts`) |
| When GitHub drops the event that should start a review after CI, a sweep every 15 minutes finds the pull request that has no `Agent review` yet and starts its review, never a second one on the same commit | #219 (`.github/workflows/review.yml`, `.github/agents/review-sweep.ts`) |
| Copy live 1:1 before any redesign; sizes are theme variables, not rounded; the parity work comes before Arabic and the CMS | ADR-0008, PR #64 |
| Building blocks are organised from smallest to largest, and any pattern used twice becomes a shared piece | ADR-0007, PR #57 |
| The `Policy check` makes a pull request that touches a risky path (page deletion, URLs and redirects, forms and HubSpot, core Design System tokens, the rules themselves) wait for the Project Manager's approval on its latest commit, and fails AI attribution and a Change Request missing its Requester; `.github/CODEOWNERS` names the Project Manager as owner of the whole-file risky paths | #16 |
| A Coordinator agent splits each request the Project Manager writes as a `change-request` issue into Role tickets with blockers, and once they've all merged checks the whole against the request on the Preview, sending gaps back as new tickets | #79 (`.github/workflows/role-coordinator.yml`, ADR-0009 decisions 23 and 35) |
| A Content Writer agent works `role:content-writer` tickets: wording, alt text and new Insights in the content files, taking every fact from live or the Requester's material, and images only copied from live's uploads. It opens pull requests like the Developer, the Reviewer checks its wording against its source, and its own fix rounds and merges of `main` are its own | #80 (`.github/workflows/role-content-writer.yml`, ADR-0009 decisions 23, 32, 36 and 41) |
| An SEO Specialist agent works `role:seo-specialist` tickets: redirects, the URL inventory, search titles and descriptions, share images and structured data, copying live's values word for word. It opens pull requests like the Developer, the Reviewer checks its values against live and its redirects for one hop, and a pull request changing redirects or URLs waits for the Project Manager's approval | #82 (`.github/workflows/role-seo-specialist.yml`, ADR-0009 decisions 23, 36 and 41) |
| After every merge, production is checked by itself: every page must answer, show its heading and log no error. If it fails twice, the site goes back to the last version that passed, the Project Manager is told in a `production-red` issue, and until they close it no new ticket starts and only their own pull requests can merge | #175 (`.github/workflows/production-check.yml`, `production-hold.yml`, ADR-0010 decisions 6 and 7) |
| Site Agents can run every live-measuring script they are told to: each script is allowed by name and takes `--ours` or `--base=` instead of `BASE=…` in front (which Claude Code never allowed), the scripts read only chesamel.com, our local build or a Preview, and a new `text.mjs` gives live's full wording and alt text, hidden text included | #153 (`scripts/measure-live/args.mjs`, `scripts/measure-live/text.mjs`) |
| The measuring scripts can open what live loads only on a click (a Founder's bio): `motion.mjs --click=<css>` prints what appears and disappears, with timings, as it opens and closes (with `--shots`, the opened area at rest and open), and `text.mjs --click=<css>` adds the text each click opens. A link to another page is skipped, never followed | #159 (`scripts/measure-live/click.mjs`, `motion.mjs`, `text.mjs`) |
| Every error or hiccup hit while working a ticket is logged in `docs/agents/hiccups.md`, so the Project Manager can see what keeps going wrong | Project Manager, 29 Nov 2026 (#16) |
| Parallel ticket windows work without merge conflicts: each hiccup is its own file in `docs/agents/hiccups/` instead of a row in one shared table, and `docs/agents/handoff.md` has "Parallel windows" rules (a worktree per window, sessions named after the ticket, one open pull request at a time touching an engine file, merge `main` in on a conflict) | Project Manager, 1 Dec 2026 (#131) |
| AI attribution is blocked in commits, pull requests and comments | PR #34 |
| Local windows post on GitHub as the `chesamel-bot` App through `scripts/bot-token.mjs` (or as `chesamel-maintainer` for workflow files), never with the Project Manager's login. The Developer and Reviewer Roles have their own folders under `site-agents/` (Role description and Lessons), a shared Company Knowledge list, and only the Project Manager can change them (`.github/CODEOWNERS`) | #23 |
| Automated tests run two at a time on GitHub | #46, PR #47 |
| A local test run whose port is taken stops at once, naming the process holding it (PID and command) and a free port to rerun with (`PORT=<n>`), instead of timing out after 2 minutes; it never reuses or stops that process, and nothing changes when `BASE_URL` is set | #180 (`scripts/port-check.ts`, ADR-0010 decision 12) |
| The Site Agent engine runs on GitHub Actions: a `ready-for-agent` label, the Project Manager's answer or a merge reaches one entry point (`repository_dispatch`), which starts up to 3 unblocked tickets; the Developer works each one as `chesamel-bot` and opens a pull request labelled `agent-pr`, and after its merge the handoff is posted, the ticket closed and the next one started. The Project Manager still merges by hand until #76 | #17 |
| Each Role's scope is checked in the `Policy check`: `site-agents/scopes.json` lists the files each Role may change and, inside content files, which fields (design, SEO, alt and wording); a pull request that changes anything outside its ticket's Role waits for the Project Manager's approval, naming each file and field | #95 |
| Repeated hiccups become tickets: the weekly Consolidation also reads every hiccup whose follow-up names no ticket and no "Fixed in", and opens one `needs-triage` ticket (never `ready-for-agent`) for two or more with one cause, @mentioning the Project Manager, when one of them is cited by no earlier Consolidation ticket; at most 5 a run, the rest listed in its Lesson pull request or run summary and eligible again next run | #177, ADR-0010 decision 4 |
| Feedback lands in the Diary of the Role that did the work: Reviewer send-backs (a finding caused by a wrong Design Brief goes to the Designer's), the Project Manager's comments and reviews from their own account, and Coordinator send-backs, each written by a workflow step as `chesamel-bot` to the `diaries` branch, one entry shape linking the ticket and the pull request | #25, ADR-0003, ADR-0009 decisions 19, 24, 28 and 34 |
| A Designer agent writes a Design Brief for each `role:designer` ticket from live's measurements, timings and screenshots, posted as the handoff on the Developer's ticket it blocks; it changes no files, and its screenshots go to the `screenshots` branch | #81 (`.github/workflows/role-designer.yml`, ADR-0009 decisions 23, 34 and 41) |
| Tickets for the team of site agents, with no site change: #16, #17, #18, #19, #20, #23, #24, #25, #26 | Spec #1, ADR-0004 |
| Decided, not built yet (#74, #23, #16, #17, #24, #95, #79 to #82, #25, #26): tickets will be run by Site Agents (all six Roles) on GitHub Actions, posting as the `chesamel-bot` App, instead of from a chat; their pull requests will merge automatically on five green checks (`Build and test`, `URL parity on Preview`, `Cloudflare Pages`, `Policy check`, `Agent review`) unless they touch a risky path or the rules themselves, which will wait for the Project Manager. Chats will post as the bot too; secrets will be reachable only from `main`, a second App alone will push workflow files, and each Role's scope will be checked by field. Diaries and weekly Lessons will run from the start; Slack comes after the parity work, then an employee trial before the DNS switch | ADR-0009 |
| A pull request that changes only Markdown docs (every changed file, old and new path, a `.md` file outside `src/`, `public/` and `.github/`) gets `Build and test` green within a minute and `URL parity on Preview` once the Preview is up (a few minutes): both still run and report, but skip their build and tests (parity still waits for `Cloudflare Pages`, so the Reviewer is started, #132 Q6). Any doubt runs everything. The Reviewer still reviews it, without its browser install, and the Playwright browser install now retries up to 3 times | #132 |
| The automated tests run in 3 parallel shards, each building the site itself and running every third test (so the slow page tests spread evenly) with the browser and its packages cached, and `Build and test` (the required check) waits for all three and fails if any did, so a code pull request gets its result in well under the 15-minute cap; a failing shard uploads its own report, and a docs-only pull request still passes at once | #164 |
| Every Site Agent run says why it ended: its step summary, and any `needs-human` stop comment, quote the model's final message (2,000 characters at most), its turn count and each refused command, with @mentions neutralised and token-shaped strings redacted. The transcript itself never leaves the job | #156 |
| A production check whose Cloudflare Pages deploy never goes green, on a commit `main` has already moved past, no longer waits out red: it skips its page check and says "Skipped: superseded by <sha>" (the newer commit's own check loads every page), and such a run never counts as the last good deploy, the status issue's last good line or a pass that lifts the hold. A run on `main`'s head is unchanged | #292 (`.github/agents/production-superseded.ts`, `deployVerdict()` and `pagesChecked()`) |
| A Site Agent that can't do a step its rules mark Required (screenshots, the measurement table, the checks and tests, reading live's wording, measuring the Preview) stops and asks the Project Manager, naming the step and quoting the error, instead of working around it; a run whose Required command was refused and never ran is stopped by itself, even if its pull request opened. The Reviewer, the Coordinator and the Designer stop the same way instead of passing work they couldn't look at or posting a Design Brief resting on guesses, and the Reviewer sends back a missing Required step or a "No visible change" with no evidence | #171 (`.github/agents/required-steps.ts`, ADR-0010 decision 1) |
| Local windows that run tickets overnight follow one runbook and one saved Workflow (build, fresh review, one fix round, final review, never pushing), and agree claims, an engine queue, turns in the Project Manager's Chrome, approvals and merges between them | #280 (`docs/agents/overnight.md`, `.claude/workflows/overnight-tickets.js`) |
| A re-run of the follow-ups step finishes what an earlier, failed run left: it adds a Design Brief blocker or a `decide` question a ticket is missing before the ticket can start, links a flagged Brief list's `needs-human` issue whose link failed instead of opening a second, and a restarted Designer apply finds the Brief it already posted (by the ticket, not the run) and doesn't post it again | #272 |
