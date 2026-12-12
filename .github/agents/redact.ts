// Secrets never leave a job in a post (#1222, #1162 decision 6). github.ts runs
// every write it sends to GitHub through redactDeep(), and slack.ts every call
// it sends to Slack, so a token a model printed (or a log quoted) is replaced
// with `[redacted]` before it reaches a comment, review, check run, ticket,
// pull request or Slack message. slack-records.ts, which posts chesamel-records'
// records and requests with its own fetch, scrubs them with redactDeep() too.
// run-summary.ts uses the same redact() (#156).
//
// Pure rules, no client, so the tests import this file directly.

/**
 * The token shapes caught:
 * - GitHub: `ghp_`, `gho_`, `ghs_`, `ghu_`, `ghr_` and fine-grained `github_pat_`;
 * - Anthropic: `sk-ant-`;
 * - Slack: `xoxb-`, `xoxp-`, `xoxa-`, `xoxo-`, `xoxs-`, `xoxr-`, `xoxe-` and app-level `xapp-`;
 * - a PEM private key, from its BEGIN line to its END line, or to the end of
 *   the key's characters when the text was cut before the END line.
 * Each needs a long body after its prefix, so a commit SHA, a short example
 * such as `xoxb-…` or a word that merely contains `gh` passes unchanged.
 */
const TOKEN = /\b(?:gh[opsur]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|xox[abposre]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,})/g;
const PEM = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|[A-Za-z0-9+/=\s:,-]*)/g;

export const REDACTED = '[redacted]';

/** `s` with every secret-shaped string replaced by `[redacted]`. */
export const redact = (s: string): string => s.replace(PEM, REDACTED).replace(TOKEN, REDACTED);

/** A copy of `v` with every string in it (object values and array items, at any depth) redacted. */
export function redactDeep<T>(v: T): T {
  if (typeof v === 'string') return redact(v) as T;
  if (Array.isArray(v)) return v.map((x) => redactDeep(x)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)])) as T;
  return v;
}

/**
 * A request body as sent: a JSON body is parsed, redacted string by string and
 * sent again as JSON (so a token after an escaped `\n` is still caught); any
 * other string is redacted as it is. Anything that isn't a string is left alone.
 */
export function redactBody<T>(body: T): T {
  if (typeof body !== 'string') return body;
  try {
    return JSON.stringify(redactDeep(JSON.parse(body))) as T;
  } catch {
    return redact(body) as T;
  }
}
