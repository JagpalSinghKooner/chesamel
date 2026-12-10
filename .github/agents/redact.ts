// Token-shaped strings never reach GitHub (#156, #1162, ADR-0019 decision 4).
// run-summary.ts redacts what it quotes from a run; github.ts runs every
// request body through redactRequest(), so every comment, review, check run,
// ticket and pull request title or body an apply, verdict or push job posts
// is redacted too, whatever wrote it (a model's answer, a run's log, a file
// the model left in `.site-agent/`).
//
// Pure, no imports: tests/site-agents-redact.spec.ts runs it directly.

/** GitHub tokens (classic, App, OAuth, fine-grained), Anthropic keys, Slack tokens. */
const TOKEN = /\b(gh[opsur]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|xox[abeoprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,})\b/g;
/** A PEM private key, such as an App's, from its first line to its last. */
const PEM = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

export const REDACTED = '[redacted]';

/** The text with every token-shaped string replaced by `[redacted]`. */
export const redact = (s: string) => s.replace(PEM, REDACTED).replace(TOKEN, REDACTED);

/** Every string in a JSON value redacted, keys and shape kept. */
export function redactDeep<T>(value: T): T {
  if (typeof value === 'string') return redact(value) as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v)])) as T;
  return value;
}

/**
 * A request's body, redacted before it is sent: a JSON body string by string
 * (a token just after an escaped newline still matches), anything else as
 * text. A body with nothing to redact is returned as it was.
 */
export function redactRequest(body: RequestInit['body']): RequestInit['body'] {
  if (typeof body !== 'string') return body;
  try {
    const parsed = JSON.parse(body);
    const clean = redactDeep(parsed);
    return JSON.stringify(clean) === JSON.stringify(parsed) ? body : JSON.stringify(clean);
  } catch {
    return redact(body);
  }
}
