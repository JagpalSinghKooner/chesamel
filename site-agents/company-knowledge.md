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

## Lessons for every Role

No Lessons yet. Lessons that apply to every Role arrive here through Consolidation (#26), and only once the Project Manager approves them (ADR-0003).
