#!/usr/bin/env bash
# `gh`, but a call GitHub refuses for its API limit waits for the reset and is
# tried once more (#586), as #435's clients do (.github/agents/rate-limit.ts).
# The gh-api-limit action installs this as `gh` ahead of the real one on PATH,
# so every plain `gh` call later in the job (on the job token or any other)
# gets the wait without changing the call.
#
# - Refused for the limit: gh exits non-zero and its stderr says
#   "API rate limit exceeded", "secondary rate limit" or "HTTP 429".
# - The wait: a secondary limit (or 429) waits SECONDARY_SECONDS. A primary
#   limit reads `gh api rate_limit` (free) and waits until the latest reset of
#   whichever of core and graphql has 0 left, plus MARGIN_SECONDS. A reset
#   that can't be read, or is further away than the token's cap, fails at once.
# - The cap tells the two tokens apart by the same free read's core `limit`,
#   as maxWaitMinutes() in rate-limit.ts does by `x-ratelimit-limit` (#790):
#   the Actions job token (a limit of JOB_TOKEN_LIMIT, 1,000, or less) waits at
#   most GH_API_LIMIT_MAX_MINUTES (default 5, the action's `max-wait-minutes`),
#   so a job fails fast and is retried rather than sleeping until the hour; an
#   App token (chesamel-bot's 5,000), or a limit that can't be read, keeps
#   APP_MAX_MINUTES (60, the limit resets hourly).
# - One retry only: a second refusal fails.
# - A refusal that fails says why in an ::error:: line, and its stdout (only
#   GitHub's error body) is dropped, so `x=$(gh …)` never writes that JSON into
#   $GITHUB_OUTPUT (#586: review.yml's Verdict job, PR #580).
# - Anything else (success or another error) passes stdout, stderr and the
#   exit code through unchanged. stdout is buffered, so a retry never prints
#   twice. stdin is buffered only when the call reads it (`--input -`,
#   `-F x=@-`, `--json`), so it can be sent again.
#
# GH_API_LIMIT_REAL is the real gh (the action sets it), GH_API_LIMIT_NOW
# stands in for the clock in tests.

set -u

real="${GH_API_LIMIT_REAL:-/usr/bin/gh}"
job_max_minutes="${GH_API_LIMIT_MAX_MINUTES:-5}"
APP_MAX_MINUTES=60
JOB_TOKEN_LIMIT=1000
max_minutes=$APP_MAX_MINUTES
MARGIN_SECONDS=5
SECONDARY_SECONDS=60

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

reads_stdin=0
prev=""
for a in "$@"; do
  case "$a" in
    --input=- | *=@- | --json) reads_stdin=1 ;;
    -) [ "$prev" = --input ] && reads_stdin=1 ;;
  esac
  prev="$a"
done
[ "$reads_stdin" = 1 ] && cat >"$tmp/in"

attempt() {
  if [ "$reads_stdin" = 1 ]; then
    "$real" "$@" <"$tmp/in" >"$tmp/out" 2>"$tmp/err"
  else
    "$real" "$@" >"$tmp/out" 2>"$tmp/err"
  fi
}

limited() {
  grep -qiE 'API rate limit exceeded|secondary rate limit|HTTP 429' "$tmp/err"
}

pass() {
  cat "$tmp/out"
  cat "$tmp/err" >&2
  exit "$1"
}

refused() {
  cat "$tmp/err" >&2
  echo "::error::$what: refused for GitHub's API limit; $2 (#586)" >&2
  exit "$1"
}

what="gh ${1:-} ${2:-}"
what="${what% }"

attempt "$@"
code=$?
if [ "$code" = 0 ] || ! limited; then pass "$code"; fi

if grep -qiE 'secondary rate limit|HTTP 429' "$tmp/err"; then
  wait=$SECONDARY_SECONDS
else
  read_out=$("$real" api rate_limit --jq '"\([.resources.core, .resources.graphql] | map(select(.remaining == 0) | .reset) | max // 0) \(.resources.core.limit // "")"' 2>/dev/null) || read_out=""
  reset="" limit=""
  read -r reset limit <<<"$read_out"
  if ! [[ "$reset" =~ ^[0-9]+$ ]]; then refused "$code" "couldn't read when it resets, so not waiting"; fi
  # The job token fails fast (#790); an App token keeps its hour.
  if [[ "$limit" =~ ^[0-9]+$ ]] && [ "$limit" -gt 0 ] && [ "$limit" -le "$JOB_TOKEN_LIMIT" ]; then max_minutes=$job_max_minutes; fi
  now="${GH_API_LIMIT_NOW:-$(date +%s)}"
  wait=$((reset - now))
  [ "$wait" -lt 0 ] && wait=0
  wait=$((wait + MARGIN_SECONDS))
fi

if [ "$wait" -gt $((max_minutes * 60)) ]; then
  refused "$code" "it resets in $(((wait + 59) / 60)) minutes, more than the $max_minutes this job waits, so not waiting"
fi

echo "::notice::$what: refused for GitHub's API limit; waiting $wait seconds for the reset, then trying once more (#586)" >&2
sleep "$wait"

attempt "$@"
code=$?
if [ "$code" != 0 ] && limited; then refused "$code" "refused again after waiting, so not trying a third time"; fi
pass "$code"
