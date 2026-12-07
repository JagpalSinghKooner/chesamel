# Company Knowledge

What every Site Agent loads on every run, whatever its Role (#23, Q2). Each Role's `role.md` points here.

1. `AGENTS.md`
2. `GLOSSARY.md`
3. Every ADR in `docs/adr/`
4. `docs/agents/handoff.md`
5. The Role's own `site-agents/<role>/role.md` and `site-agents/<role>/lessons.md`

Nothing from another Role's folder is loaded.

The brand guidelines (`Chesamel-Brand-Guidelines.pdf`) are loaded only when the ticket names them.

Diaries are not loaded. A workflow step writes each Role's Feedback into its Diary on the `diaries` branch (#25), and a Diary entry is never truth on its own: a Role learns from it only once Consolidation (#26) turns it into a Lesson the Project Manager approves (ADR-0003).

## Evidence for facts (ADR-0010 decision 5, #174)

- **Name what you checked.** Every factual claim about live chesamel.com, production, or how the system works (a page, a workflow, a script, a rule, a check), made in a handoff, a Design Brief, a ticket the Coordinator writes, or a comment that changes another ticket, names what it checked: the command and what it printed, or a link (a file, a run, a pull request, an issue). The shape: "<the claim> (`<command>` printed <what>)" or "<the claim> (<link>)". An unchecked claim that live loads the Founders' bios only on a click reached #153's handoff and #159's description, briefly blocked #92, and was false (ADR-0010, "What went wrong").
- **Or say it is unchecked.** A claim you didn't or couldn't check starts with "Unverified:". Never state it as settled.
- **"Unverified:" is a question, not a fact.** An "Unverified:" claim, or a claim with no source, that reaches you in a ticket, a handoff, a Brief or a comment is something to check with your own commands before you act on it. If you can't check it and the work depends on it, stop with `needs-info` and name the claim. If you check it, cite what you ran wherever you repeat it.
- What the pull request itself changes is sourced by the pull request (the handoff's **Landed** link). The Reviewer checks the `## Handoff` section of every agent pull request and sends back a claim with no source and no "Unverified:".
- Deciding chats and local windows follow this too. Nothing checks their comments (ADR-0010, Consequences).

## At parity (ADR-0015, 7 Dec 2026)

- **Exact, no tolerance:** content (every word, image, alt text and link), brand colours (theme roles), interactions (hovers, sliders, menus, reveals) and page structure (the same Sections in the same order, the same things beside each other or stacked at each Tailwind breakpoint).
- **Sizes follow Tailwind, not live:** every padding, margin, gap, width, height, container, grid, font size, line height, letter spacing and radius uses Tailwind's **standard** step nearest live's measured value at that breakpoint (`4`, `5`, `6`, `8`, `10`, `12`, `14`, `16`, `20`, `24` …, `text-xs` … `text-9xl`, fractions, `max-w-*`, `grid-cols-*`). Never an in-between step (`pt-17.5`), a custom size token or an arbitrary value. Fluid `vw`/`clamp()`/`min()` sizes become responsive steps. A size difference from live is no follow-up, no send-back and needs no register row of its own. Not pixel-perfect, on purpose.
- **No custom styling or class names** (ADR-0015 decision 8): Tailwind's own utility classes only. No custom `@utility` or CSS class, no `<style>` block, no `type-*` style; Markdown bodies use Tailwind Typography (`prose`). Reuse comes from shared components. Brand colours stay as theme colours; anything Tailwind can't express is listed by name in the style check.
- **Tests check content and functionality, never pixels** (ADR-0015 decision 9): assert words, images, alt text, links, colours, interactions, structure (relative: beside or stacked), accessibility and behaviour. Never assert a measured size, spacing, px position, font size or line height.
- **Follow-ups that park** (ADR-0013 decisions 7 and 8): every follow-up from a Harness Developer pull request, and any follow-up three or more follow-ups deep, opens labelled `parked`, never in the frontier, until it is promoted (#637).

## Lessons for every Role

No Lessons yet. Lessons that apply to every Role arrive here through Consolidation (#26), and only once the Project Manager approves them (ADR-0003).
