---
date: 2026-12-06
ticket: 454
cost: three refused commands, a minute or two
followUp: none
---

## What happened

In the Developer's run on GitHub Actions, three shell commands were refused although each part was allowed on its own: `cd …; grep …` joined with `;` and an inline `sed -n '/…/,/^}/p'` range, a `cat > /tmp/… <<'EOF'` redirect outside the checkout, and `(test -d node_modules || npm ci --silent) && npx playwright test …` with a subshell and `||`. Plain `cd … && <one allowed command>` ran.

## Workaround

Split each into single commands joined only with `&&`, and used `ls node_modules` to see the dependencies were already installed.
