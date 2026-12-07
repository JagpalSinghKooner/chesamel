# Build the Components in atomic layers, with semantic HTML and no copied patterns

Decided by the Project Manager on 26 and 28 Nov 2026 (#53). Amended by ADR-0015 (7 Dec 2026): Band `space` steps become standard Tailwind steps, and reuse comes from components, never custom classes. The site must stay easy to manage and update, so every page is built from named Components. Each Component sits in one layer, every visual pattern exists once, and the HTML says what each part is.

## Structure

`src/components/` has five folders:

- **`atoms/`**: the smallest pieces, built from `ui/`, `lib/` and the theme. Button, Icon, Logo, Tag, PillarLabel, ArrowBox, Heading, Band, Container, Prose, Figure, BrandmarkRings, Chip and SidebarHeading.
- **`molecules/`**: built from atoms. These are the cards (Blog Post, Case Study, Careers, Industry, Webinar, Office, Report, Podcast, Team Member, Section card), Pager, Breadcrumb, LabelLinks, PlatformLinks, ReportFace, ReportCover, Slider, SliderItem, SliderBand, SectionHeading, SectionBand, SplitBand, SidebarColumns, ShareBar, InsightClose, CardGrid, CardList, LinkCard, ContactDetails, ButtonRow and the form's fields (FormField, LinkedText).
- **`organisms/`**: whole page parts. These are Header, Footer, the heroes (InsightHero among them), CtaBlock, CookieBanner, Form, the listings, CaseStudySlider, RelatedBlogPosts, OfficeList, PillarCards, VideoPlayer, Sections, Seo (the `<head>` tags, #54) and StyleGuideSample, and in subfolders the homepage parts (`home/`) and the content Sections (`sections/`).
- **`ui/`**: Fulldev's copies, kept as delivered (ADR-0005).
- **`lib/`**: non-visual helpers. These are the shared class helpers (`button.ts`, `card.ts`, `heading.ts`, `layout.ts`, `rings.ts`, `form-styles.ts`), the breadcrumb trails (`trails.ts`), the browser scripts (`form.ts`, `pager.ts`, `follow-reading-direction.ts`) and `ListingRedirect.astro`.

Whole-page templates live in `src/layouts/`: `Base`, `SectionsPage`, `InsightPage` (an Insight's own page) and `BlogPostPage`.

**Imports never point up a layer.** An atom may import atoms, `lib/` and `ui/`. A molecule may also import molecules, and an organism may also import organisms. Nothing in `src/components/` imports a page or a layout, and `lib/` imports no Component. Imports within one layer are allowed, as in Brad Frost's atomic design. `npm run check:toolkit` fails on an upward import and on a Component outside the layers.

## The layout and type atoms

- **`Heading`** draws every heading. `level` is the HTML element, from the page's heading order. `look` is one of `global.css`'s type styles (`heading-1` … `large`), from live; ADR-0015 decision 8 removes those styles, after which `look` maps to plain Tailwind text classes inside the Heading atom. `look` is optional: a heading wearing no type style passes classes, and a look used in more than one place is a named helper in `lib/heading.ts` (`heroTitle`, `insightTitle`, `heading3Small`, `heading3Large`, `cardTitleSemibold`). There are no new type styles.
- **`Band`** is one section of a page: always a `<section>`, named by `labelledby` (its Heading's id) or, with no visible heading, by `label`. `tone` is `light`, `muted`, `dark`, `indigo` or `deep`, which are theme roles (ADR-0006). `space` is a vertical padding step from `lib/layout.ts`, or one step for the top and one for the bottom. `layered` clips and stacks what sits behind the content (BrandmarkRings, the hero's video).
- **`Container`** sets the content's width (`wide`, `medium`, `narrow`) and the side gutters (20px, 24px from 640px). It sits inside every Band. Where content is a list or an article itself, it renders that element (`as="ol"`, `as="article"`) instead of a wrapper.
- **`SectionBand`** (a molecule) is a Band that opens with a SectionHeading: the heading's id is written once and names the section.
- **`SplitBand`** (a molecule) is a Band split into two halves that reach the page's edges from 1024px, each with its own background, or one of them a photo: live's capabilities, Exploratory Assessment, Mission and Secret bands. A Pair Section is two Sections in one.
- **`Tag`** is the Pillar tag on every card.

`Band`'s `space` steps are named by their size in px, on phones and then from 1024px (`72/112`), or one size for both (`60`). They are live's section paddings snapped to Tailwind's 4px scale (#43): a content Section is `72/112` (live's 70/110px) and the default, the closing call to action `84/160` (85/160px), a page hero `128/96` on top (live's 200px, less its header). ADR-0008 (29 Nov 2026) ended the snapping for a while (live's exact paddings, `pt-17.5`); ADR-0015 (7 Dec 2026) snaps the steps to standard Tailwind steps again. The eight steps from before #53 keep their sizes under the new names (`2xl` is `80/112`) where pages outside #43 still use them. Each kind of Section has a default, live's usual for it, and a Section in a content file may set `space` where its page differs on live (Project Manager, 29 Nov 2026).

## Rule of two

A visual pattern used in two or more places is a Component, or a class helper in `components/lib/`. It is never copied. The Reviewer blocks a PR that copies one. "Pattern" includes a combination of classes, such as a card's image zoom (`zoomImage`), the filters' toggle button (`toggleButton`), the compact control size (`compactControl`) or a card grid (`CardGrid`).

## Semantic HTML

- `Band` renders `<section>`. Cards render `<article>`. A card that is one link wraps it as `<article><a>`.
- Lists of items render `<ul>`/`<ol>` with `<li>`. Dates render `<time datetime>`. Figures with captions render `<figure>`/`<figcaption>`. Contact details render `<address>`, and navigation renders `<nav aria-label>`.
- A heading with its eyebrow and line of text is an `<hgroup>` (SectionHeading). An Insight's page is an `<article>` that opens with its hero, a named section holding its `<h1>` (#44).
- A `<div>` is only a pure layout wrapper: a flex or grid row, an image's frame, a positioning box. Before #53 there were 214 `<div>`s outside `ui/`; after it, 123.
- One `<h1>` per page and no skipped heading levels on the way down, site-wide. `tests/headings.spec.ts` checks 322 pages: every page built from a content file plus `tests/pages.ts` (listing pages 3 onwards share page 2's template). Markdown bodies (migrated from WordPress, so they skip levels and some carry their own `<h1>`) are fixed at build, not in the files: `src/lib/heading-levels.ts` moves each body heading to one level below the nearest heading before it that outranks it (h2 if none, never past h6), removes headings with no content, and keeps each moved heading's look in `data-look`, which `.blog-body` sizes by (#58; until the `prose` conversion, ADR-0015 decision 8). A Component that can sit at different depths takes `headingLevel` (a number) and gives its inner headings the level below (`below()` in `lib/heading.ts`).

## Readable for humans

Each Component opens with a short comment saying what it is for and its props. Names say what a thing is (`BlogPostCard`, not `Card2`). Small files win over clever ones.

## Consequences

- The style guide shows `Heading`, `Tag`, `Band` and `Container`, and uses `Container`'s 20px phone gutter like every other page. Before, it had its own 24px.
- A new live padding is a new step: its name in `src/lib/space-steps.ts` (which content files read) and its classes in `lib/layout.ts`, written out in full (standard steps only, `pt-16 lg:pt-28`, then the `pb-` pair, ADR-0015) so Tailwind sees them.
- A new Component goes in the lowest layer whose pieces it needs.
