# Our copy of Matt Pocock's skills

Copied from github.com/mattpocock/skills (MIT, its `LICENSE` kept beside this file) at commit `9169c92c5e536f285f006f878095963b4afc675e` (#960, ADR-0016 decision 31). Nothing is fetched from his repository at run time: the Roles install from this folder through `.claude-plugin/marketplace.json`, a local marketplace.

- **Commit:** `9169c92c5e536f285f006f878095963b4afc675e`
- **Copied:** the skill folders ADR-0016 decision 31 names, unchanged, at his paths under `skills/`: `productivity/grilling`, `productivity/writing-for-agents`, `engineering/domain-modeling`, `engineering/to-tickets`, `engineering/triage`, `engineering/implement`, `engineering/tdd`, `engineering/diagnosing-bugs`, `engineering/codebase-design`, `engineering/pr`, `engineering/code-review`, `engineering/research`.
- **Left out:** his `CLAUDE.md`, `AGENTS.md`, `GLOSSARY.md`, docs, workflows, `.claude-plugin/` (we write our own marketplace), every other skill, and his `in-progress/`, `misc/` and `deprecated/` folders.
- **Who gets what:** one plugin per Role in `.claude-plugin/marketplace.json`, each listing only its own skills. Installed so far: the Coordinator's (`coordinator`: `grilling`, `domain-modeling`, `to-tickets`, `triage`), by `role-coordinator.yml`. The other Roles' plugins come in their own ticket.
- **Our run rules win** wherever a skill says otherwise.

Any change to this folder waits for the Project Manager's approval (`site-agents/**` is on their list).
