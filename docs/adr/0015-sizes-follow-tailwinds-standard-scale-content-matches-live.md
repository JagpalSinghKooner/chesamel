# Sizes and styling follow Tailwind's standard system; content matches live exactly

Decided by the Project Manager on 7 Dec 2026, in a local window, answering the parked parity tickets (#715, #722, #723, #727, #729). Amends ADR-0008 (R1 and R4), ADR-0005 (Toolkit › Layout), ADR-0007 (Band `space` steps) and ADR-0013 decision 9 (at parity).

The Project Manager's words:

> Spacing etc should just follow tailwind responsive classes which are close as possible.

> The Website responsiveness for all sizing, gutters, containers, spacing, grid, typography should now all be converted to use Tailwind system as a standing rule and all custom sizes are removed. They should be a higher priority ticket to do next.

> We don't need it pixel perfect to the live website we must standardise the responsiveness according to tailwinds ruling. Only content must match 100%

## Why

Copying live's exact sizes (ADR-0008 R4) filled the theme with about 113 custom size tokens (53 text, 35 spacing, 14 container, 9 grid, 2 radius) and kept opening tickets for differences of a few pixels. The Project Manager wants a standard, consistent responsive system instead, with live as the source of content, not of pixel sizes.

## Decisions

1. **What must match live exactly:** content (every word, image, alt text and link), brand colours (through the theme roles, ADR-0006), interactions (hovers, sliders, menus, reveals and other motion behave as live's) and page structure (the same Sections in the same order, and the same things beside each other or stacked at each Tailwind breakpoint). Accessibility fixes, additions, better libraries and fixed live bugs stay as ADR-0008 R2, R3 and R5 say.
2. **What follows Tailwind instead of live:** every size. Spacing (padding, margin, gap, space, offsets), sizing (width, height, size), gutters, containers, grids, typography (font size, line height, letter spacing) and corner radius use Tailwind's standard scale, picking the step nearest live's measured value at each breakpoint. Not pixel-perfect.
3. **Tailwind's standard scale means:**
   - **Spacing and sizing:** the standard steps `0`, `px`, `0.5`, `1`, `1.5`, `2`, `2.5`, `3`, `3.5`, `4`, `5`, `6`, `7`, `8`, `9`, `10`, `11`, `12`, `14`, `16`, `20`, `24`, `28`, `32`, `36`, `40`, `44`, `48`, `52`, `56`, `60`, `64`, `72`, `80`, `96`, plus `auto`, `full`, `screen` and the like. Never an in-between step such as `pt-17.5` (Project Manager: standard steps, not any number).
   - **Widths:** Tailwind's fractions (`w-1/2`, `w-5/12`, `basis-1/3` …) and named containers (`max-w-sm` … `max-w-7xl`, `max-w-prose`).
   - **Grids:** `grid-cols-1` … `grid-cols-12` and `col-span-*`; no custom tracks.
   - **Typography:** `text-xs` … `text-9xl`, with `leading-*` and `tracking-*` named steps.
   - **Radius:** `rounded-none` … `rounded-full`.
   - **Breakpoints:** Tailwind's defaults (sm 640, md 768, lg 1024, xl 1280, 2xl 1536), as before. A change live makes at another width happens at the nearest one.
   - **A tie** (live's value exactly halfway between two steps) takes the larger step.
   - **Fluid sizes** (`vw`, `clamp()`, `min()`) become responsive steps (`mt-2 md:mt-4 lg:mt-7`).
4. **No custom size tokens.** The `@theme static` block in `src/styles/global.css` keeps no size tokens (`--text-*`, `--spacing-*`, `--container-*`, `--grid-*`, `--radius-*` that are not Tailwind's own). Colour roles (ADR-0006) and motion tokens (`--ease-*`, `--transition-*` and the like) stay. Arbitrary values stay banned; `ARBITRARY_ALLOWED` keeps only attribute and state variants (`data-[…]:`, `aria-[…]:`) and anything that is not a size, each with its reason.
5. **Existing custom sizes are all converted now**, as `priority:high` tickets that run before other site work, and the check (`npm run check:toolkit`) then fails any new custom size token or in-between step.
6. **At parity** (replaces ADR-0013 decision 9 for sizes): a size that uses the standard step nearest live's value at that breakpoint matches. A size difference from live opens no follow-up, is no send-back and needs no `docs/changes-from-live.md` row of its own; one register row records this rule (`docs/changes-from-live.md`, updated in this decision's pull request). Content, colours, interactions and structure have no tolerance.
7. **Open pixel-only tickets close.** A ticket whose only aim is matching live's pixel size or spacing closes as not planned, citing this record; the conversion sets those sizes. A ticket that also fixes content, colour, interaction or structure keeps that part only.
8. **No custom styling or custom class names** (Project Manager, 7 Dec 2026: "cleanup means removing all the custom styling and the class names"). Markup uses Tailwind's own utility classes only:
   - The custom text styles (`type-heading-1` … `type-caption`, `type-large`) and other `@utility` classes (`mask-fade-x`, `details-expand`) go. Each place uses plain Tailwind classes; reuse comes from shared components (the Heading atom, ADR-0007), never a custom class.
   - Markdown bodies (Blog Posts, Case Studies, Insights, Pages, role descriptions, bios) use Tailwind's official Typography plugin (`@plugin "@tailwindcss/typography"`, `prose` with element modifiers such as `prose-h2:`), replacing `.blog-body`, `.role-body` and the `[data-blog-body]`/`[data-case-study-body]` rules.
   - Component `<style>` blocks and custom CSS rules become Tailwind classes. Only what Tailwind can't express (for example a keyframe animation live has) stays, at its minimum, each listed by name with its reason in the style check.
   - **Brand colours stay** as Tailwind theme colours (live's exact colours, ADR-0006), trimmed to the ones in use. Motion tokens stay.
   - The style check fails any new custom class or CSS rule not on that list.
9. **Tests check content and functionality, not pixels** (Project Manager, 7 Dec 2026: "Tests need to be updated to functionality and content & tests for measuring pixels etc will fail so will need to be removed"). A test asserts what must match live (decision 1): words, images, alt text, links, colours, interactions, structure (order, and whether things sit beside each other or stack, checked relatively, never by pixel values), accessibility, SEO and behaviour. Every assertion of a measured size, spacing, position in px, font size or line height is removed, and a spec left with nothing else is deleted. This happens first, before the conversion tickets, so they don't break tests that are going anyway. A new test never asserts a pixel size.
10. **Edges of the rule** (Project Manager, 7 Dec 2026):
   - **The Fulldev UI kit** in `src/components/ui/` (ADR-0005) stays as it is, exempt from the rule and the style check, so it can still be updated from upstream. Our own code follows the rule.
   - **The kit's add-on stylesheets** (`tw-animate-css` and shadcn's base CSS) stay: the kit's menus and dialogs animate with them.
   - **Aspect ratios** take the nearest common ratio (`aspect-square`, `aspect-video`, `aspect-4/3`, `aspect-3/2`, `aspect-3/4` and the like), not live's exact shapes; images may crop slightly differently from live.
   - **Stacking order** uses Tailwind's `z-*` steps (`z-0` … `z-50`, `z-auto`), not custom values.
   - **Inline `style=""` sizes** count as custom styling: they become classes. Sizes JavaScript sets at run time (sliders, the header, the cookie banner) are behaviour, not styling, and stay.
   - **The scroll reveal and the reduced-motion reset** in `global.css` are interactions live has: they stay, on the style check's named list.

## Considered options

- **Keep exact copies as custom tokens (ADR-0008 R4):** pixel-close, but about 113 tokens and a steady flow of few-pixel tickets; rejected by the Project Manager.
- **Any quarter step (`pt-17.5` = 70px), no tokens:** pixel-close without tokens; rejected for standard steps ("we must standardise the responsiveness according to tailwinds ruling").

## Consequences

- The measuring table in `docs/agents/handoff.md` names the nearest standard step for each size, not live's exact value.
- Reviewers and the Designer check content, colours, interactions and structure against live, and sizes against the standard scale.
- Pages will differ from live by a few pixels wherever live's size falls between two steps. That is intended.
- ADR-0007's Band `space` steps become standard steps in the conversion.
- The `@tailwindcss/typography` plugin becomes a dev dependency.
- Amends ADR-0006 (colours stay as theme colours, trimmed) and ADR-0007 (reuse through components, not custom classes).
