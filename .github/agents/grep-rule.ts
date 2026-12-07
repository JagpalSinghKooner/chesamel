// One plain grep, whatever its pattern, in every Role run (#869).
//
// No Role's settings allowed `grep`, so a plain `grep` call only ran when
// Claude Code's built-in read-only check let it through, and that check asks
// for approval (refused in a headless run) when the quoted pattern holds an
// interval (`{0,200}`), an anchor (`^`, `$`), alternation (`|`) or a backtick:
// 8 hiccups (2026-12-06 to 2026-12-07) logged it. This allow rule lets one
// plain `grep` through with any quoted pattern.
//
// It stays read-only and inside the checkout: Claude Code checks every path a
// `grep` names (files, `-f`, `--exclude-from`) against the session's working
// directory whatever the allow rules say, as it does for `ls` under
// `Bash(ls:*)` (checked on #869: `grep -c root /etc/passwd` was blocked,
// "Claude Code may only search for patterns in files from the allowed working
// directories"). The one-command rule (#416) is unchanged: one `grep` per
// call, never piped, chained or redirected.
//
// Pure, no imports, so every Role's tool list and the tests import it.

/** The allow rule every Role's settings carry (#869). */
export const GREP_RULE = 'Bash(grep:*)';
