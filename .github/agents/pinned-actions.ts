// #1173 (ADR-0019 decision 4): every `uses:` in a workflow or one of our own
// actions names a full commit SHA, with the version it stands for in a
// comment (`actions/checkout@<40 hex> # v7.0.1`). A tag or a branch can be
// moved to other code; a commit can't. Our own actions are pinned the same
// way, never `@main`. Read by tests/site-agents-pinned-actions.spec.ts.

/** One `uses:` step line: its ref (quotes and comment stripped) and its comment. */
export interface UsesRef {
  line: number;
  ref: string;
  comment: string;
}

const USES_LINE = /^\s*(?:-\s+)?uses:\s*(.*?)\s*$/;
const PINNED = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[^@\s]+)?@[0-9a-f]{40}$/;

/** Every `uses:` step line in a workflow or action file, in order. */
export function usesRefs(text: string): UsesRef[] {
  const out: UsesRef[] = [];
  text.split('\n').forEach((raw, i) => {
    const m = USES_LINE.exec(raw);
    if (!m) return;
    const hash = m[1].search(/\s#/);
    const value = (hash < 0 ? m[1] : m[1].slice(0, hash)).trim().replace(/^(['"])(.*)\1$/, '$2');
    const comment = hash < 0 ? '' : m[1].slice(hash).replace(/^\s*#\s*/, '').trim();
    out.push({ line: i + 1, ref: value, comment });
  });
  return out;
}

/** The `uses:` lines that aren't pinned to a full commit SHA with a version comment. */
export function unpinnedUses(text: string): { line: number; ref: string; why: string }[] {
  return usesRefs(text).flatMap(({ line, ref, comment }) => {
    if (!PINNED.test(ref)) return [{ line, ref, why: 'not a full commit SHA' }];
    if (!comment) return [{ line, ref, why: 'no version comment' }];
    return [];
  });
}
