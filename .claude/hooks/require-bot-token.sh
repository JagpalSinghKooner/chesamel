#!/bin/bash
# Refuses a GitHub write (a gh command that changes GitHub, or `git push`) that
# could run without a chesamel-bot token, so gh or git would fall back to the
# Project Manager's own login (#446): a failed mint once opened a pull request
# as the Project Manager. require-bot-token.mjs judges the command; this only
# skips commands that name neither gh nor git.
cmd=$(jq -r '.tool_input.command // ""')

if ! printf '%s' "$cmd" | grep -Eq '(^|[^[:alnum:]_.-])(gh|git)([^[:alnum:]_.-]|$)'; then
  exit 0
fi
printf '%s' "$cmd" | exec node "$(dirname "$0")/require-bot-token.mjs"
