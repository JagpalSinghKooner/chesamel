# Changes from live chesamel.com

Every way the rebuild differs from the live WordPress site at chesamel.com: what was removed, changed or added, where, why, and who approved it. Complete as of 29 Nov 2026 (`main` at #57).

## How to read this

- **One row per difference.** *Where* is a page address or a file in this repo. *Source* is the GitHub issue (#) or pull request (PR #) where it was decided or built.
- **What is not listed:** anything that copies live, including live's own redirects in `public/_redirects` (old Pillar and Service paths, tag archives, removed posts) and media kept at its old `/wp-content/uploads/` address. Code-only changes that visitors can't see are left out, except under *Project and process changes*.
- **Status** is one of:
  - **Approved:** the Project Manager decided or approved it (a ticket's Settled decisions, an answer to a question on the ticket, the spec #1, or a handoff recording the approval).
  - **Awaiting approval:** a PR listed it for the Project Manager's approval, and no approval is recorded on GitHub.
  - **Merged, not explicitly approved:** a merged PR described it as a difference from live but didn't ask for approval, and none is recorded.
  - **In progress:** settled on an open ticket, not merged yet.
  - **Status unclear:** the sources don't settle it. The row says what is missing.
- **Keeping it current:** every PR that changes, removes or adds anything relative to live adds its rows here in the same PR (`docs/agents/handoff.md`, Finishing a ticket). When an approval arrives, change the row's status and name where it was given.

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

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| About 50 `/ar/` pages that showed English text, plus 26 `/ar/case-studies/*`, no longer served; each 301s to its English twin | `/ar/*`; `public/_redirects`, `urls/decisions.json` | Live showed English under `/ar/`; Arabic content is phase 2 | #10, PR #36 | Approved (#10 handoff) |
| The 3 pages with real Arabic text no longer served: `/ar/who-we-are/` → `/who-we-are/`, `/ar/services/digital-evolution/` → `/services/digital-transformation/`, the Saudi Arabia page → `/contact/` | `/ar/…`; text saved in `docs/arabic-pages/` | Arabic is phase 2; the WordPress export lacks this text, so it was saved | #10, PR #36 | Approved (#10 handoff) |
| Duplicate Blog Post removed; it 301s to the original | `/consumer-driven-sustainability-how-marketing-can-lead-the-change-2/` | Same title as the original on live | #54, PR #55 | Approved (#54, option C) |
| 4 empty `/career-skill/*` archives → `/careers/` | `public/_redirects` | Empty taxonomy archives on live | #10, PR #36 | Approved (#10 handoff) |
| 2 empty tag archives → `/insights/blog/` | `/tag/ai-workflow-automation/`, `/tag/marketing-engine/` | Empty on live; other tags already redirect there on live | #10, PR #36 | Approved (#10 handoff) |
| 2 doubled Service addresses → the single Service | `/services/…/digital-strategy-and-transformation/digital-strategy-and-transformation/`, `/services/…/environmental-sustainability/environmental-sustainability/` | Live served the same Service twice | #10, PR #36 | Approved (#10 handoff) |
| `/product-category/courses/page/2/` → `/` | `public/_redirects` | Live sent it to `/page/2/`, which doesn't exist; courses are gone | #10, PR #36 | Approved (#10 handoff) |
| `/work/` → `/insights/our-work/` | `public/_redirects` | Live sent it to an unrelated Blog Post (WordPress guessing) | #10, PR #36 | Approved (#10 handoff) |
| Team Member pages not migrated (now 404) | `/team-members/*` | Empty shells on live, outside the sitemap and the URL inventory; people are shown on Our Team, Who We Are and Network | PR #33; `scripts/import-wordpress/people-and-roles.ts` | Merged, not explicitly approved |
| Draft and trashed WordPress items not migrated (including 3 draft Industries) | importer | Not published on live either | #7, #8, PR #31, PR #32 | Merged, not explicitly approved |
| `/usa` and `/uk` not created | Where we are (homepage) | They return 404 on live and aren't in the inventory; the spec said "kept" | #6, #9, PR #30, PR #33 | Awaiting approval (PR #33) |
| Showreel video `Showreel-final-V3.mp4` not served | `media-oversized/` | 34 MB, over Cloudflare's 25 MiB file limit | #7, PR #31 | Merged, not explicitly approved |

### Sections, links and fields

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Dead country links (France, Spain, Netherlands, Bulgaria, Turkey, UAE, Japan) removed; any guessed address 301s to `/contact/` | Where we are (homepage); `public/_redirects` | Links went nowhere (`href="#"`) | Spec #1, PR #30, PR #36 | Approved (spec #1) |
| Admin "Edit Profile" link, `href="#"` and wp-admin links removed | every page (`tests/home.spec.ts` guards it) | Admin link exposed on the public homepage | Spec #1, PR #30 | Approved (spec #1) |
| Dead "News" chip removed from Latest Insights | homepage | It linked to `/insights/news/`, a 404 on live | #7, PR #31 | Merged, not explicitly approved |
| "Our services" block (six cards linking to old addresses) dropped | `/insights/our-work/` | Stale links; the Pillar cards cover the same ground | #8, PR #32 | Awaiting approval (PR #32) |
| Placeholder copy "Quote on your ethos towards delivering solutions within this sector" dropped | 18 Service pages, `/services/*/*/` | Placeholder shown on live by mistake | #9, PR #33 | Awaiting approval (PR #33) |
| Broken pieces not copied: the broken phone hero, blank slider images, the empty reviews strip, the stray "/" under CTA headings | sitewide | Broken on live | #35, PR #40 | Merged, not explicitly approved |
| 22 Blog Post body images left out | listed in `docs/content-team/blog-post-images-to-replace.md` | Already lost on live (404) | #7, PR #31 | Awaiting approval (PR #31) |
| Empty links dropped from imported bodies | Blog Posts and other imported bodies | They fail axe (WCAG) | #7 handoff, `scripts/import-wordpress/html.ts` | Merged, not explicitly approved |
| A YouTube player repeated straight after itself is shown once | imported bodies | Live shows the same video twice | PR #32, `scripts/import-wordpress/html.ts` | Merged, not explicitly approved |
| Founders' bios missing | `/who-we-are/our-team/` | Live shows bios for the Founders (e.g. Emma Cofie), but the imported content has none. Nobody chose this | PR #49 notes, #42 handoff | Status unclear: no decision recorded |
| Careers card hover dot pattern not built | `/careers/` | Decorative only | #42, PR #49 | Awaiting approval (PR #49) |
| Social icons in the Contact hero not built | `/contact/` | Outside #11; #43 builds social tiles | PR #51 | Awaiting approval (PR #51) |
| Hidden `associated_brand = Chesamel` field and reCAPTCHA left out of both forms | `/contact/`, newsletter band | Nothing is sent yet; #48 adds them | #11, PR #51 | Awaiting approval (PR #51) |
| Header search button not built | header, every page | Search is #13 | #6 handoff | Approved (#13 builds it) |

## Changed visually

### Colours: WCAG AA fallbacks

Since 26 Nov the site copies live's colours 1:1 (ADR-0006). The only exception is a live pairing that fails WCAG AA contrast: the role then takes the nearest passing value, marked `AA:` in `src/styles/theme.css`. The Project Manager approved that rule and the known cases in #52. PR #56 listed every exact value for approval; none is recorded yet.

| What | Where | Live | Ours | Source | Status |
| --- | --- | --- | --- | --- | --- |
| Body text is Dark Grey, not live's grey (live's grey kept for large text and icons) | every page (`body` role) | rgb(127 132 140), 3.5:1 | rgb(60 70 77) | ADR-0002, #52, PR #56 | Approved (#5, #52) |
| Lime small labels on Indigo lightened | "/ get the latest industry news" (`label-on-indigo`) | rgb(194 240 15), 4.0:1 | rgb(224 247 131) | #52, PR #56 | Approved (#52) |
| Newsletter fields fill at 5% white, not 10% | newsletter band (`field-on-indigo`) | 10% white, 4.49:1 | 5% white | #11, PR #51, PR #56 | Approved (#52) |
| Accent fills under white text darkened | Report tiles, Case Study tags, hovered tags and Pillar tiles, Pillar hero "Our Work" button (`accent-*-fill`) | the accent, 2.3 to 3.2:1 | e.g. Rose rgb(211 61 104), Sky rgb(26 126 172) | #52, PR #56 | Approved in principle (#52); exact values awaiting approval. PR #56 offers an alternative: keep live's fill and use dark text |
| Accent tag text darkened | tags and Pillar labels on cards and Insight pages (`accent-*-text`) | the accent, 2.1 to 3.0:1 | e.g. Sky rgb(25 120 164) | PR #56 | Awaiting approval (PR #56) |
| Quiet text on dark bands slightly lighter | dark bands and cards (`muted-on-dark`) | rgb(127 132 140), 4.1:1 | rgb(134 139 147) | PR #56 | Awaiting approval (PR #56) |
| Industry step text on Indigo lighter | Industry pages (`body-on-indigo`) | rgb(217 219 222), 3.8:1 | rgb(236 237 238) | PR #56 | Awaiting approval (PR #56) |
| First step word on the raised dark card a touch lighter | homepage steps (`step-1`) | rgb(115 66 255), 2.9:1 | rgb(118 70 255) | PR #56 | Awaiting approval (PR #56) |
| Form error box darker; text 12px, not 10px | `/contact/`, newsletter band (`error-fill`) | Rose rgb(255 74 125), 3.2:1 | rgb(211 61 104) | PR #51, PR #56 | Awaiting approval (PR #56) |
| Blog Post date and reading time, "read full bio", Our Team filter buttons in Dark Grey | Blog Post cards, `/who-we-are/our-team/` | grey, 3.5:1 | `body` role | #42, PR #49, PR #56 | Awaiting approval (PR #49, PR #56) |
| Contact form placeholders and consent text in Dark Grey | `/contact/` | grey | Dark Grey | PR #51 | Awaiting approval (PR #51) |
| Careers chips on hover keep Indigo with a white outline | `/careers/` | translucent white, 3.8:1 | Indigo 10% + white outline | #42, PR #49, PR #56 | Awaiting approval (PR #49) |

### Other colour choices

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| One hover colour per button tone (dark → Lime, Indigo → darker Indigo, light → white, outline → black) | every button | Live is inconsistent; the homepage hero's and CTA's hovers were taken | PR #56 | Awaiting approval (PR #56) |
| Header is dark on every page | header | Live switches between white and dark with no pattern. #43 brings back live's three variants | #35, PR #40 | In progress (#43) |
| Client-logo strip is light where live's is dark | logo strips | Needs light logo files first | PR #56 | In progress (#43) |

### Layout, type and spacing

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Every measured px value snapped to Tailwind's scale (e.g. card titles 20px, not 22px; pager buttons 44px, not 42px). Each PR's table lists live next to ours | sitewide; tables in PR #45, #49, #51 | Maintainable, consistent scale (ADR-0005) | #39, #41 | Approved (#39 triage) |
| Breakpoints are Tailwind's (640, 768, 1024, 1280), not live's 600, 1000, 1248 | sitewide | Same reason | #39, #43 | Approved (#43 settled) |
| Type sizes: headings 72/52/30px and body 18px from 1024px (live body text 20px); phones use the guidelines' sizes | every page | Guidelines' faces and order, live's sizes on wide screens | #35, PR #40, ADR-0006 | Approved (#52 carried it over) |
| Homepage hero heading 72px, not 84px | `/` | Snapped to `text-7xl` | #41, PR #45 | Approved (#41) |
| Section padding is the site's own eight steps, not live's (e.g. content Section 80/112px against live's 70/110px; map band 80/112px against 16px) | every Band | Kept for the no-visible-change refactor; #43 moves each Band to live's values | #53, PR #57 | In progress (#43) |
| Newsletter heading column wider (448px against 329px) | newsletter band | H2 stays at 52px, so the column widens to keep it on one line | PR #51 | Merged, not explicitly approved |
| Our Work pager is numbered, not live's "1/11" arrows | `/insights/our-work/` | Live's arrows can't be reached by keyboard and "/11" is about 1.6:1 contrast | #42, PR #49 | Approved (#42 settled) |
| Our Team keeps an "All" tab, placed last | `/who-we-are/our-team/` | 3 Team Members have no team and would be unreachable | #42, PR #49 | Approved (#42 settled) |
| Black brandmark placeholder on the one Blog Post with no hero; no Case Study placeholder (the ticket assumed one Case Study had no image, but it has) | `/what-can-programmatic-marketing-do-for-your-business/` | Live has an image for the Case Study (lazy-loaded) | #42, PR #49 | Awaiting approval (PR #49) |
| Podcast and Webinar pages have their own layout, not the Blog Post one | `/podcasts/*`, `/webinars/*` | Fit their content; #44 rebuilds detail pages to live | #8, PR #32 | Awaiting approval (PR #32) |
| Contact lists all five Offices in one list | `/contact/` | Live splits "Our London Office" from "Our Other Locations"; #43 brings back live's dark "Our Other Locations" band | #9, PR #33 | Awaiting approval (PR #33); #43 changes it |
| Team Member bios open in place under each card ("Read full bio", 18 of 73 have one) | `/who-we-are/our-team/` | Native `<details>`, works without JavaScript. PR #33 lists it as a difference without saying how live opens bios | #9, PR #33, PR #38 | Status unclear: live's behaviour isn't recorded |
| Blog Post date and reading time line can wrap | 201 Blog Posts | Shares the Insight caption line; only shows where the line would wrap | #53, PR #57 | Awaiting approval (PR #57) |
| Industries Section text stops at 768px | `IndustriesSection` (no page uses it today) | Same width as every other Section | #53, PR #57 | Awaiting approval (PR #57) |
| Style guide gutter 20px and other style-guide layout changes | `/style-guide/` (not on live) | Uses `Container` like every page | #53, PR #57 | Approved (#53 answers) |

### Components, icons and motion

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Menu button bars and nav caret are Lucide's glyphs | header | All icons come from one `Icon` Component | #41, PR #45 | Approved (#41) |
| Footer social icons from Simple Icons; Podchaser shows Lucide's podcast icon | footer; Podcast pages | One icon set; Simple Icons has no Podchaser | #41, PR #45 | Approved (#41) |
| Tagline lockup ("Believe it’s possible") in the footer | footer, every page | Live has none; built from the live lockup and page 11 of the brand guidelines | #6, PR #30 | Merged, not explicitly approved |
| Hero video re-encoded to 1.5 MB (live 7.5 MB), no sound, wide screens only; phones, reduced motion and Save-Data get the poster frame | `/` | Page weight and motion preferences | #35, PR #40 | Merged, not explicitly approved |
| Brandmark rings turn once (4.5s) and stop; live spins them forever | heroes, CTA band | Motion over 5 seconds needs a pause control (WCAG 2.2.2) | #35, PR #40 | Approved (#35 settled the 5-second rule) |
| Pause buttons on the hero (video and word slider) and the client-logo strip | `/`, logo strips | WCAG 2.2.2; live has none | #35, PR #40 | Approved (#35) |
| Sliders work by keyboard, right to left and without JavaScript | every slider | Accessibility | #35, PR #40 | Approved (#35) |
| Filters use roving focus: Tab reaches one button per filter, arrow keys move between them | News, Our Work, Our Team filters | Fulldev's Toggle Group behaviour | #37, PR #38 | Merged, not explicitly approved |
| Under reduced motion: no video, no word change, a still logo strip, no reveal animation | sitewide | Visitor preference | #35, PR #40 | Approved (#35) |

## Changed in content

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Forms show live's success message but send nothing | `/contact/`, newsletter band (Home, Our Work, Who We Are, Culture) | HubSpot submission is parked (#48). This blocks the DNS cutover (#21) | #11, #48, PR #51 | Approved (#11; #48 parked 29 Nov) |
| Report pages: "Request the full report" button goes to `/contact/`, not live's HubSpot download form | `/reports/*` | Forms are #11 and #48; the form ID is kept in frontmatter | #8, PR #32 | Awaiting approval (PR #32); #48 has to decide if Report forms are in scope |
| Contact form's Terms & Conditions and Privacy Policy links point to the current 2024/12 PDFs | `/contact/`; `legalLinks` in `src/data/site.ts` | Live's 2021/05 PDFs return 404 | #11, PR #51 | Awaiting approval (PR #51) |
| "Our Locations" heading (new wording) | `/contact/`, `src/content/pages/contact.md` | Follows the single office list above | #9, PR #33 | Awaiting approval (PR #33) |
| London "Get Directions" is a real Google Maps link | `/contact/` | Dead text on live | #9, PR #33 | Approved (#43 settled) |
| Leadership shows the published Founders and Executive Leadership (John Cofie, Emma Cofie, Calvin Reeves, Arabella Warden, Charlotte Eastman) | `/who-we-are/`, `/who-we-are/network/` | Live's slider names people who are no longer Team Members. #43 removes the Section | #9, PR #33 | Awaiting approval (PR #33); superseded by #43 |
| "We're" became "We’re" (curly apostrophe) | "How we add value", `/insights/our-work/` and page 2 | One shared copy of the intro, using the homepage's wording | #53, PR #57 | Awaiting approval (PR #57) |
| Homepage Latest Insights chip "Blog" renamed "News" | `/` | It links to News (`/insights/blog/`) | #7, PR #31 | Merged, not explicitly approved |
| 3 posts that live redirected to their own `.png` are served as Blog Posts | `/the-dos-and-donts-of-using-business-intelligence-in-your-business/`, `/why-now-is-the-time-for-sustainability-consulting/`, `/the-future-of-marketing-is-personal-but-at-what-cost/` | WordPress bug on live | #10, PR #36 | Approved (#10 handoff) |
| Live's `?pages=N`, `?a_services=` and `?a_industries=` addresses are translated by an inline script to `/page/N/` and our filters | News, Our Work, Podcasts | Static pages; old links keep working | #42, PR #49 | Approved (#42) |
| Paged listings live at `/page/N/` (6 posts a page on News, 4 on Our Work, 3 on Podcasts, 8 on Our Team in the browser) | `/insights/blog/page/N/` and the others | Same | #42, PR #49 | Approved (#42) |
| `chesamel.comwp-content` typos repaired in imported links | imported bodies | Broken links on live | #7 handoff, `scripts/import-wordpress/html.ts` | Merged, not explicitly approved |
| YouTube embeds use `youtube-nocookie.com` | Blog Posts, Webinars, Podcasts | No YouTube cookies before consent | #7, PR #31, PR #32 | Merged, not explicitly approved |
| Qatar in "Where we are" still links to `/ar/who-we-are/`, which now redirects to the English Who We Are | `/`; `qatarLink` in `src/data/site.ts` | Side effect of the `/ar/` redirects | #6, #10 | Status unclear: nobody decided whether to repoint it |

## Changed for SEO and accessibility

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Titles and meta descriptions copied from what live renders; 3 titles and 117 descriptions fall back (the item's first 155 characters, cut at a word) | every page; frontmatter or `src/data/page-seo.json` | Keep Google rankings through the cutover | #54, PR #55 | Approved (#54 settled) |
| Share images: live's own `og:image` per page, else the page's hero or card image, else one site image (live's Untitled-design-50.png cut to 1200×630) | every page; `public/images/share/chesamel.jpg` | Live has no default share image | #54, PR #55 | Approved (#54, option A) |
| Our canonical, Open Graph (with `en_GB` locale and image size) and Twitter card replace live's | every page | SEO standard | #54, PR #55 | Approved (#54 settled) |
| Our JSON-LD replaces live's Yoast structured data (Organization, WebSite, WebPage, BreadcrumbList, BlogPosting, Article, JobPosting, PodcastEpisode, VideoObject, Person, Service) | every page | Search and AI visibility | #54, PR #55 | Approved (#54 settled) |
| JSON-LD details: `dateModified` is the publish date; open roles get a `job` field; offices get ISO country and postcode; Organization logo is a 512px PNG; no `twitter:site` | `src/lib/structured-data.ts` | Judgement calls | PR #55 | Awaiting approval (PR #55) |
| Page 2 onwards of a listing adds ", page N of M" to the title and description | News, Our Work, Podcasts | Live repeats page 1's title on every page | #54, PR #55 | Awaiting approval (PR #55) |
| `/404` is `noindex`, with no canonical | `/404` | It is served at every unknown address | PR #55 | Awaiting approval (PR #55) |
| `/style-guide/` is `noindex` and left out of the sitemap | `/style-guide/`; `src/noindex.mjs` | Private page | Spec #1, PR #29 | Approved (spec #1) |
| Two Case Studies share one fallback description and are exempt from the uniqueness test | `/case-studies/google-financial-services-series/`, `/case-studies/google-partnership-kickstart-2026-wembley/` | Live copies the Wembley excerpt word for word; the fix is in `docs/content-team/content-fixes.md` | #54, PR #55 | Approved (#54, option D) |
| Sitemap is `/sitemap-index.xml`; live's is `/sitemap_index.xml`, and no redirect exists | site root | Astro's sitemap name | #5 handoff | Status unclear: #5 flagged a redirect for #10, no decision recorded |
| Card titles use h2/h3 in the page's heading order, styled like live's h5/h4 | Blog Post, Case Study and Careers cards | No skipped heading levels | #42, #53, PR #49 | Approved (#53 settled) |
| One `<h1>` per page and no skipped heading levels on every built page | pages in `tests/pages.ts` | ADR-0007 | #53, PR #57 | Approved (#53) |
| Semantic HTML: sections, articles, lists, `<time>`, `<address>`, `<nav>` in place of plain `<div>`s | sitewide | Screen readers and search engines | #53, PR #57 | Approved (#53) |
| Skip link and one `<main>` on every page | every page | Keyboard users | #6, PR #30 | Merged, not explicitly approved |
| Every pager and icon button has an accessible label; a button pager announces "Page n of m" | listings, Our Team | Screen readers | #42, PR #49 | Approved (#42 settled) |
| Hover effects have matching keyboard-focus states | sitewide | Keyboard users | #35, PR #40 | Approved (#35) |

## Added that live doesn't have

| What | Where | Why | Source | Status |
| --- | --- | --- | --- | --- |
| Cookie banner (Accept all / Reject all) with a "Cookie settings" link in the footer; HubSpot tracking loads only after Accept all | every page; `src/components/organisms/CookieBanner.astro` | UK consent rules; live has no banner | #12, PR #50 | Approved (#12 settled) |
| Cloudflare Web Analytics beacon (no cookies) | every page, once the token is set | Analytics without consent | #12, PR #50 | Approved (#12); the token is a #21 step |
| Fonts self-hosted, with nothing loaded from Google before consent | every page | Privacy | #5, PR #29 | Merged, not explicitly approved |
| `robots.txt` allowing every crawler, naming 10 AI crawlers | `/robots.txt` | AI visibility. The ticket named 4 (GPTBot, ClaudeBot, PerplexityBot, Google-Extended); the other 6 were added in the PR | #54, PR #55 | Approved for the 4; the other 6 are awaiting approval (PR #55) |
| `llms.txt` listing Services, Insights, Case Studies and Company pages with summaries | `/llms.txt` | AI visibility | #54, PR #55 | Approved (#54) |
| Previews send `X-Robots-Tag: noindex` | `*.pages.dev`; `public/_headers` | Previews must never be indexed | #54, PR #55 | Approved (#54) |
| Private style guide showing every colour role, logo, icon and Component | `/style-guide/` | Design System reference | Spec #1, PR #29 | Approved (spec #1) |
| Listings link every Podcast and Webinar to its own page (live's Webinars listing shows 2 of 5, and neither listing links to item pages) | `/insights/podcasts/`, `/insights/webinars/` | Every item reachable | #8, PR #32 | Awaiting approval (PR #32) |
| Webinars with an empty body show their recording (live never shows `webinar_url`) | `/webinars/*` | Make the recording available | `scripts/import-wordpress/webinars.ts` (PR #32) | Merged, not explicitly approved: PR #32 doesn't mention it |
| Country addresses (`/france`, `/france/` and so on for 7 countries) 301 to `/contact/` | `public/_redirects` | Safety net: live never had these addresses | #10, PR #36 | Approved (#10 handoff) |
| Any Cards Section can be a slider (`layout: slider`) | content files | Content Editors' option | #35, PR #40 | Merged, not explicitly approved |
| Brand palette switch: one line in `src/data/theme.ts` flips the whole site to the brand guidelines' colours | sitewide | Lets the brand palette replace live's later | #52, PR #56 | Approved (#52) |

## Kept as live, waiting on a content decision

No change was made. Each was flagged in a PR for the Project Manager or the content team to decide.

| What | Where | Source |
| --- | --- | --- |
| All 5 Industry pages say "/ stories from the tech sector" | `/industries/*` | PR #32 |
| Financial Services Series carries the Wembley excerpt word for word | `/case-studies/google-financial-services-series/`; `docs/content-team/content-fixes.md` | #54, PR #55 |
| Reports 623 and 624 have no intro text | `/reports/*` | PR #32 |
| 162 Blog Posts have no Industry | `docs/content-team/blog-posts-without-industry.md` | PR #31 |
| 24 of 44 Case Studies and 9 of 10 Podcasts have no Industry or Pillar | content files | PR #32 |
| Card images have empty alt text | cards | PR #32 |
| Author stored but not shown (141 posts say `seoworks`, the Agency's account) | Blog Posts | PR #31 |
| Jay Ashar's photo file is named `Dilshan-Swaris-4.png` | Our Team | PR #33 |
| 3 Team Members have no team (Paggie Chen, Chelsea Mooney, Alayka Hafiz) | Our Team | PR #33 |
| "Fixed Term" delivery model repeats a sentence | Pillar and Service pages | PR #33 |
| Team Member email addresses are published | Our Team | PR #33 |
| 14 body images are still hotlinked from `googleusercontent.com` and may break | Blog Posts | PR #31 |

## Superseded decisions

Older handoffs and PRs describe choices that were later reversed. These are not on the site any more.

| Old decision | Where it was made | Replaced by |
| --- | --- | --- |
| Brand guidelines beat the live look (ADR-0002) | #6, PR #30 | Copy live 1:1, AA as the only exception (ADR-0006, #52, decided 26 Nov) |
| Hero word on an Indigo marker instead of live's orange | #6, PR #30, PR #40 | Live's word colours: Business Indigo, Digital Sky, Marketing Rose, Workforce Tiger (PR #56) |
| Step words with an Indigo underline instead of live's colours | #6, PR #30 | Live's coloured step words (PR #56) |
| Indigo buttons instead of live's Lime | #6, PR #30, PR #40 | Lime CTA buttons (PR #56) |
| CTA's Indigo brandmark watermark dropped | #6, PR #30 | Restored (PR #56) |
| Rings only Indigo or white | #35, PR #40 | Pillar-coloured rings on Pillar, Service and Case Study heroes (PR #56) |
| No per-Pillar colours | #9, PR #33 | Small Pillar accents (#41, PR #45), then live's full fills (PR #56) |
| Pillar colour as accent only: Report tiles, tags and hovered tiles outlined, never filled | #41, #42, PR #49 | Filled with the accent, AA-darkened (PR #56) |
| Tag text in Dark Grey | #6, #7, PR #49 | Accent tag text (PR #56) |
| DM Sans subheadings | ADR-0002, PR #29 | Figtree, as live (PR #56) |
| Heading sizes 56/40/28px | #5, PR #29 | 72/52/30px from 1024px (#35, PR #40) |
| Homepage hero is a still frame with a static heading; logo strip wraps | #6, PR #30 | Live's video, word slider and moving strip (#35, PR #40) |
| "How we work" and other sliders shown as static grids | #8, PR #32 | Sliders again (#35, PR #40) |
| Rounded header controls, footer social links and skip link | #37, PR #38 | Square, as live (#35, PR #40) |
| Form errors in Dark Grey text with a Rose border | #11, PR #51 | Filled error box with white text (PR #56) |
| #36's "Needs your OK" redirect list | PR #36 | Approved (#10 handoff) |
| "Latest Work" slider above the catalogue (#42 ticket text) | #42 | Below the catalogue, as live (#42 answers) |
| "Start with an Exploratory Assessment" as text only (#43 ticket text) | #43 | Copy live, with its photo (#43 answers, 29 Nov) |
| Heading remap "distinct levels map to consecutive levels" and dropping `<strong>` in headings (#58 ticket text) | #58 | Outline rule; `<strong>` kept (#58 answers, 29 Nov) |
| `main` unprotected, relying on the AGENTS.md rule | #2 | Repo public with a "Protect main" ruleset (#15, #46) |

## Still to come

| Ticket | What it will change relative to live | Status |
| --- | --- | --- |
| #43 | Section layouts, header and footer to live: live's three header variants, a footer offices accordion on phones, live's section paddings, two "Join us" layouts, a dark logo strip. Settled on 28 and 29 Nov: "Our leadership" removed from Who We Are and Our Network (those photos become the Join us strip); Culture's "Join our Community" becomes live's LinkedIn, YouTube and Instagram buttons, with no form; Exploratory Assessment band with live's photo; Our Partner Brands as a paged grid. It also removes the footer links "SMEs" and "Employer Branding and Staffing" (no real target), uses Lucide icons for the Careers benefits, makes the Contact Qatar card link like the others, and fixes sideways scroll at 390px on `/services/marketing-engine/` | In progress |
| #58 | Blog Post bodies: no `<h1>` in a body, no skipped heading levels, empty headings removed, fixed at build. The look doesn't change | In progress |
| #44 | Insight detail pages to live, with a share bar shown on phones too, "Back to …" buttons pointing at each listing (live's Case Study one points at a 301), related posts at 1 per view on phones, and no "0 min read" | Not started |
| #13 | Header search button and Pagefind search dialog (live uses WordPress search) | Not started, blocked by #43 |
| #14 | Arabic structure under `/ar/`, with one machine-translated sample post flagged as a placeholder (must be replaced or removed before #21) | Not started |
| #15 | Sveltia CMS at `/admin/` replaces the WordPress admin for Content Editors | Not started, blocked by #14 |
| #48 | Contact and newsletter forms send to HubSpot | Parked (29 Nov); blocks #21 |
| #21 | DNS cutover: the Web Analytics token, Cloudflare's AI-bot blocking off, HubSpot's own banner off, a re-run of the URL inventory | Not started |

## Project and process changes

These change how the site is built and run, not what visitors see.

| What | Source |
| --- | --- |
| The site moves off the Agency's WordPress theme to files in Chesamel's own GitHub repo (Astro on Cloudflare Pages) | ADR-0001, PR #22 |
| The repo was made public with a "Protect main" ruleset: PRs only, and `Build and test`, `URL parity on Preview` and `Cloudflare Pages` must pass (decided 25 Nov, public by 26 Nov) | #15, #46 |
| Every live address is inventoried and checked on every PR (`urls/inventory.json`, `urls/decisions.json`) | #3, #10, PR #28, PR #36 |
| Components built on Fulldev UI, with a toolkit check: no raw colours, inline SVG or arbitrary values | ADR-0005, PR #38, PR #45 |
| Colours through theme roles with `live` and `brand` palettes | ADR-0006, PR #56 |
| Atomic component structure and the rule of two | ADR-0007, PR #57 |
| AI attribution blocked in commits, PRs and comments | PR #34 |
| CI runs Playwright with 2 workers | #46, PR #47 |
| Agent-team tickets, with no site change: #16, #17, #18, #19, #20, #23, #24, #25, #26 | open |
