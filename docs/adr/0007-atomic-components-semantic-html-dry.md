# Build the Components in atomic layers, with semantic HTML and no copied patterns

Decided by the Project Manager on 26 and 28 Nov 2026 (#53). The site must stay easy to manage and update, so every page is built from named Components. Each Component sits in one layer, every visual pattern exists once, and the HTML says what each part is.

## Structure

`src/components/` has five folders:

- **`atoms/`**: the smallest pieces, built from `ui/`, `lib/` and the theme. Button, Icon, Logo, Tag, PillarLabel, ArrowBox, Heading, Band, Container, Prose, Figure, BrandmarkRings and ImagePlaceholder.
- **`molecules/`**: built from atoms. These are the cards (Blog Post, Case Study, Careers, Industry, Webinar, Office, Report, Podcast, Team Member, Section card), Pager, Breadcrumb, LabelLinks, ListenLinks, Slider, SliderItem, SectionHeading, SectionBand, CardGrid, ButtonRow and the form's fields (FormField, LinkedText).
- **`organisms/`**: whole page parts. These are Header, Footer, the heroes, CtaBlock, CookieBanner, Form, the listings, CaseStudySlider, OfficeList, PillarCards, VideoPlayer, Sections, Seo (the `<head>` tags, #54) and StyleGuideSample, and in subfolders the homepage parts (`home/`) and the content Sections (`sections/`).
- **`ui/`**: Fulldev's copies, kept as delivered (ADR-0005).
- **`lib/`**: non-visual helpers. These are the shared class helpers (`button.ts`, `card.ts`, `heading.ts`, `layout.ts`, `rings.ts`, `form-styles.ts`), the breadcrumb trails (`trails.ts`), the browser scripts (`form.ts`, `pager.ts`, `follow-reading-direction.ts`) and `ListingRedirect.astro`.

Whole-page templates live in `src/layouts/`: `Base`, `SectionsPage`, `InsightPage` (an Insight's own page) and `BlogPostPage`.

**Imports never point up a layer.** An atom may import atoms, `lib/` and `ui/`. A molecule may also import molecules, and an organism may also import organisms. Nothing in `src/components/` imports a page or a layout, and `lib/` imports no Component. Imports within one layer are allowed, as in Brad Frost's atomic design. `npm run check:toolkit` fails on an upward import and on a Component outside the layers.

## The layout and type atoms

- **`Heading`** draws every heading. `level` is the HTML element, from the page's heading order. `look` is one of `global.css`'s type styles (`heading-1` … `large`), from live. `look` is optional: a heading wearing no type style passes classes, and a look used in more than one place is a named helper in `lib/heading.ts` (`heroTitle`, `insightTitle`, `heading3Small`, `heading3Large`, `cardTitleSemibold`). There are no new type styles.
- **`Band`** is one section of a page: always a `<section>`, named by `labelledby` (its Heading's id) or, with no visible heading, by `label`. `tone` is `light`, `muted`, `dark` or `indigo`, which are theme roles (ADR-0006). `space` is a vertical padding step from `lib/layout.ts`. `layered` clips and stacks what sits behind the content (BrandmarkRings, the hero's video).
- **`Container`** sets the content's width (`wide`, `medium`, `narrow`) and the side gutters (20px, 24px from 640px). It sits inside every Band. Where content is a list or an article itself, it renders that element (`as="ol"`, `as="article"`) instead of a wrapper.
- **`SectionBand`** (a molecule) is a Band that opens with a SectionHeading: the heading's id is written once and names the section.
- **`Tag`** is the Pillar tag on every card.

`Band`'s `space` steps are the eight padding pairs the site used before #53 (`xs` 40px to `4xl` 96/128px), so nothing moved. Live's section paddings differ: for example a content Section is 70/110px on live and 80/112px here, and the closing call to action 85/160px against 96/128px. Moving to them is #43's job, and it is not a change to `lib/layout.ts` alone: Bands on the same step have different live values (a content Section and the map band are both `2xl` here, 110px and 16px on live), so #43 gives each Band the `space` it needs, adding or changing steps.

## Rule of two

A visual pattern used in two or more places is a Component, or a class helper in `components/lib/`. It is never copied. The Reviewer blocks a PR that copies one. "Pattern" includes a combination of classes, such as a card's image zoom (`zoomImage`), the filters' toggle button (`toggleButton`), the compact control size (`compactControl`) or a card grid (`CardGrid`).

## Semantic HTML

- `Band` renders `<section>`. Cards render `<article>`. A card that is one link wraps it as `<article><a>`.
- Lists of items render `<ul>`/`<ol>` with `<li>`. Dates render `<time datetime>`. Figures with captions render `<figure>`/`<figcaption>`. Contact details render `<address>`, and navigation renders `<nav aria-label>`.
- A heading with its eyebrow and line of text is an `<hgroup>` (SectionHeading). An Insight page's top is a `<header>` inside its `<article>`.
- A `<div>` is only a pure layout wrapper: a flex or grid row, an image's frame, a positioning box. Before #53 there were 214 `<div>`s outside `ui/`; after it, 123.
- One `<h1>` per page and no skipped heading levels on the way down. `tests/headings.spec.ts` checks every page in `tests/pages.ts`, not every page on the site: Blog Post bodies, Markdown migrated from WordPress, still skip levels and some carry their own `<h1>`, and fixing their content is tracked in #58. A Component that can sit at different depths takes `headingLevel` (a number) and gives its inner headings the level below (`below()` in `lib/heading.ts`).

## Readable for humans

Each Component opens with a short comment saying what it is for and its props. Names say what a thing is (`BlogPostCard`, not `Card2`). Small files win over clever ones.

## Consequences

- The style guide shows `Heading`, `Tag`, `Band` and `Container`, and uses `Container`'s 20px phone gutter like every other page. Before, it had its own 24px.
- Moving to live's spacing means choosing a `space` per Band (#43), adding steps to `lib/layout.ts` where live needs one.
- A new Component goes in the lowest layer whose pieces it needs.
