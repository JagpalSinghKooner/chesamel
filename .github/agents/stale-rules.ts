// Stale tickets (#633, ADR-0013 decision 6), as pure functions with no
// network, so tests/site-agents-stale.spec.ts can run them on fixtures. The
// scripts that use them:
//
//   stale-mark.ts       dispatcher.yml (after-merge job)  labels `stale` after every merge
//   refresh-context.ts  role-coordinator.yml (mode refresh)  the ticket the model refreshes
//   refresh-apply.ts    role-coordinator.yml (mode refresh)  validates the answer and applies it
//
// 1. After every merge, a plain script (no model) labels `stale` every open
//    ticket whose body names a file the merge changed (added, changed,
//    removed or renamed from).
// 2. Just before the dispatcher would start a `stale` ticket, it starts the
//    Coordinator in mode `refresh` instead, holding the ticket's slot
//    (`in-progress`). The model reads the ticket against `main` as it stands
//    then and answers one outcome; the apply job checks it and:
//    - `edit`: fixes facts only (file paths, line numbers, what the ticket
//      quotes from a file), each a find-and-replace outside the Settled
//      decisions, then comments the changes (or that nothing changed), takes
//      `stale` and `in-progress` off and puts `ready-for-agent` back on, so
//      the next fill starts it;
//    - `done`: the work is already on `main`, so it closes the ticket;
//    - `duplicate`: another open ticket covers it, closed by Q6's rule (the
//      ticket holding the Project Manager's answers is kept, else the older);
//    - `contradiction`: a Settled decision `main` now contradicts gets
//      `needs-info`, quoting both and @mentioning the Project Manager. Never
//      rewritten.
//    Every refresh comments what it did, as chesamel-bot. A cap, a failed run
//    or an answer that doesn't validate adds `needs-human` and frees the slot;
//    `stale` stays, so the restart refreshes again.

import { PROJECT_MANAGER, STALE, isTrusted } from './engine.ts';
import { quietAllMentions } from './coordinator-rules.ts';

export { STALE };

export const REFRESH_MARK = {
  refreshed: '<!-- coordinator-refresh: refreshed -->',
  done: '<!-- coordinator-refresh: done -->',
  duplicate: '<!-- coordinator-refresh: duplicate -->',
  kept: '<!-- coordinator-refresh: kept -->',
  contradiction: '<!-- coordinator-refresh: contradiction -->',
  stopped: '<!-- coordinator-refresh: stopped -->',
} as const;

// ---------------------------------------------------------------- labelling after a merge

/** Every path a merge changed, from GET /pulls/<n>/files: each file and, for a rename, its old name. */
export function changedFiles(files: { filename: string; previous_filename?: string }[]): string[] {
  return [...new Set(files.flatMap((f) => [f.filename, f.previous_filename ?? '']).filter(Boolean))];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether a ticket's body names this path: the whole path, not part of a
 * longer name (`Header.astro` isn't `Header.astro.bak`, `src/a.ts` isn't
 * `src/a.tsx`). A sentence's full stop after it still counts. A path inside a
 * longer one (`x/src/a.ts`) counts too: a needless refresh costs less than a
 * ticket starting on stale facts.
 */
export function namesFile(body: string | null | undefined, path: string): boolean {
  if (!path) return false;
  return new RegExp(`(?<![\\w.-])${escape(path)}(?![\\w/-])(?!\\.\\w)`).test(body ?? '');
}

export interface OpenTicket {
  number: number;
  author: string;
  labels: string[];
  body: string | null;
  pull: boolean;
}

/**
 * The open tickets a merge makes stale, with the paths each names: written by
 * the Project Manager or chesamel-bot (no one else's ticket ever starts), not
 * a pull request, not the merged pull request's own ticket, and not already
 * `stale`.
 */
export function staleTickets(open: OpenTicket[], files: string[], mergedTicket: number | null): { number: number; files: string[] }[] {
  const out: { number: number; files: string[] }[] = [];
  for (const t of [...open].sort((a, b) => a.number - b.number)) {
    if (t.pull || !isTrusted(t.author) || t.number === mergedTicket || t.labels.includes(STALE)) continue;
    const named = files.filter((f) => namesFile(t.body, f));
    if (named.length) out.push({ number: t.number, files: named });
  }
  return out;
}

// ---------------------------------------------------------------- the model's answer

export const OUTCOMES = ['edit', 'done', 'duplicate', 'contradiction'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const MAX_EDITS = 20;
export const MAX_EDIT_TEXT = 2000;
export const MAX_NOTE = 2000;

/** One fact fixed: `find` must occur exactly once in the body, outside the Settled decisions. */
export interface Edit {
  find: string;
  replace: string;
  why: string;
}

export interface Refresh {
  outcome: Outcome;
  edits: Edit[];
  /** `done`: the commit or pull request on `main` that already did the work. */
  evidence?: string;
  /** `duplicate`: the other open ticket covering the same work. */
  keep?: number;
  /** `duplicate`: what this ticket adds that the other lacks, or "Nothing". */
  adds?: string;
  /** `contradiction`: the Settled decision, quoted word for word from this ticket. */
  decision?: string;
  /** `contradiction`: what `main` says now, naming where (a file, a commit). */
  main?: string;
}

export interface RefreshOutput {
  action: 'refresh';
  summary: string;
  tickets: [];
  refresh: Refresh;
}

const text = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max;
/** The fields each outcome takes besides `outcome` and `edits`, and whether it may carry edits. */
const FIELDS: Record<Outcome, { needs: (keyof Refresh)[]; edits: boolean }> = {
  edit: { needs: [], edits: true },
  done: { needs: ['evidence'], edits: false },
  duplicate: { needs: ['keep', 'adds'], edits: false },
  contradiction: { needs: ['decision', 'main'], edits: true },
};

/** Validates the model's `refresh` answer. Any problem refuses the whole answer (needs-human). */
export function parseRefresh(raw: string, ticket: number): { ok: true; output: RefreshOutput } | { ok: false; problems: string[] } {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw);
  } catch {
    return { ok: false, problems: ['not JSON'] };
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, problems: ['not an object'] };
  const problems: string[] = [];
  const extra = Object.keys(o).filter((k) => !['action', 'summary', 'tickets', 'refresh'].includes(k));
  if (extra.length) problems.push(`unknown fields: ${extra.join(', ')}`);
  if (o.action !== 'refresh') problems.push(`action ${JSON.stringify(o.action)} isn't refresh in mode refresh`);
  if (!text(o.summary, 4000)) problems.push('summary must be 1 to 4000 characters');
  if (!Array.isArray(o.tickets) || o.tickets.length) problems.push('refresh takes no tickets (an empty list)');
  const r = o.refresh as Record<string, unknown> | undefined;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, problems: [...problems, 'refresh must be an object'] };
  const outcome = r.outcome as Outcome;
  if (!(OUTCOMES as readonly unknown[]).includes(outcome)) return { ok: false, problems: [...problems, `refresh.outcome must be one of ${OUTCOMES.join(', ')}`] };
  const spec = FIELDS[outcome];
  const allowed = ['outcome', 'edits', ...spec.needs];
  const rExtra = Object.keys(r).filter((k) => !allowed.includes(k));
  if (rExtra.length) problems.push(`refresh: ${outcome} takes no ${rExtra.join(', ')}`);
  for (const k of spec.needs) {
    if (k === 'keep') {
      if (typeof r.keep !== 'number' || !Number.isInteger(r.keep) || r.keep < 1) problems.push('refresh.keep must be an issue number');
      else if (r.keep === ticket) problems.push("refresh.keep can't be this ticket");
    } else if (!text(r[k], MAX_NOTE)) problems.push(`refresh.${k} must be 1 to ${MAX_NOTE} characters`);
  }
  if (outcome === 'done' && typeof r.evidence === 'string' && !/\b[0-9a-f]{7,40}\b|#\d+/.test(r.evidence)) problems.push('refresh.evidence must name the commit or pull request on main that did the work');
  if (!Array.isArray(r.edits)) problems.push('refresh.edits must be a list');
  else {
    if (!spec.edits && r.edits.length) problems.push(`refresh: ${outcome} takes no edits`);
    if (r.edits.length > MAX_EDITS) problems.push(`refresh.edits: at most ${MAX_EDITS}`);
    r.edits.forEach((e, i) => {
      const at = `refresh.edits ${i + 1}`;
      if (!e || typeof e !== 'object' || Array.isArray(e)) return problems.push(`${at} isn't an object`);
      const bad = Object.keys(e).filter((f) => !['find', 'replace', 'why'].includes(f));
      if (bad.length) problems.push(`${at}: unknown fields ${bad.join(', ')}`);
      const { find, replace, why } = e as Record<string, unknown>;
      if (!text(find, MAX_EDIT_TEXT)) problems.push(`${at}: find must be 1 to ${MAX_EDIT_TEXT} characters`);
      if (typeof replace !== 'string' || replace.length > MAX_EDIT_TEXT) problems.push(`${at}: replace must be at most ${MAX_EDIT_TEXT} characters`);
      if (!text(why, MAX_NOTE)) problems.push(`${at}: why must be 1 to ${MAX_NOTE} characters`);
      if (typeof find === 'string' && find === replace) problems.push(`${at}: find and replace are the same`);
    });
  }
  return problems.length ? { ok: false, problems } : { ok: true, output: o as unknown as RefreshOutput };
}

// ---------------------------------------------------------------- applying it to the body

const SETTLED = /^## Settled decisions[ \t]*$/m;

/** The Settled decisions section (its heading to the next `## ` heading), or null when the body has none. */
export function settledSection(body: string): { start: number; end: number; text: string } | null {
  const m = SETTLED.exec(body);
  if (!m) return null;
  const after = body.slice(m.index + m[0].length);
  const next = after.search(/^## /m);
  const end = next < 0 ? body.length : m.index + m[0].length + next;
  return { start: m.index, end, text: body.slice(m.index, end) };
}

const headings = (body: string) => body.split('\n').filter((l) => /^#{1,2} /.test(l));
const normal = (body: string | null) => (body ?? '').replace(/\r\n/g, '\n');

/**
 * Applies the edits in order. Facts only: each `find` occurs exactly once,
 * never inside the Settled decisions (a decision `main` contradicts is a
 * question, never an edit), and no edit adds, drops or renames a section or
 * writes a marker. Any problem refuses every edit.
 */
export function applyEdits(original: string | null, edits: Edit[]): { ok: true; body: string } | { ok: false; problems: string[] } {
  let body = normal(original);
  const before = { headings: headings(body), settled: settledSection(body)?.text ?? null };
  const problems: string[] = [];
  edits.forEach((e, i) => {
    const at = `edit ${i + 1}`;
    const find = normal(e.find);
    const replace = quietAllMentions(normal(e.replace));
    if (/<!--/.test(replace)) return problems.push(`${at}: replace must not write a marker (<!--)`);
    const first = body.indexOf(find);
    if (first < 0) return problems.push(`${at}: its find text isn't in the ticket`);
    if (body.indexOf(find, first + 1) >= 0) return problems.push(`${at}: its find text is in the ticket more than once`);
    const s = settledSection(body);
    if (s && first < s.end && first + find.length > s.start) return problems.push(`${at}: it would change the Settled decisions, which a refresh never edits`);
    body = body.slice(0, first) + replace + body.slice(first + find.length);
  });
  if (!problems.length) {
    if (headings(body).join('\n') !== before.headings.join('\n')) problems.push('the edits would add, drop or rename a section');
    if ((settledSection(body)?.text ?? null) !== before.settled) problems.push('the edits would change the Settled decisions');
  }
  return problems.length ? { ok: false, problems } : { ok: true, body };
}

/** Why a contradiction can't be asked, or null: its decision must be quoted word for word from this ticket's Settled decisions. */
export function contradictionProblem(body: string | null, decision: string): string | null {
  const s = settledSection(normal(body));
  if (!s) return 'the ticket has no Settled decisions section';
  const quote = normal(decision).trim();
  if (quote.length < 10) return 'the quoted decision is too short to find';
  if (!s.text.includes(quote)) return "the quoted decision isn't in the ticket's Settled decisions word for word";
  return null;
}

// ---------------------------------------------------------------- comments

/** The model's words, safe to post: no @mention pings anyone and no marker can be forged. */
export const safe = (t: string) => quietAllMentions(t.trim()).replace(/<!--/g, '&lt;!--');

/** A block of text as a fenced block, which a fence inside can't break. */
const fenced = (lang: string, lines: string[]) => `~~~${lang}\n${lines.join('\n').replace(/~~~/g, '~ ~ ~')}\n~~~`;

const at = (sha: string) => (sha ? `\`main\` at ${sha.slice(0, 7)}` : '`main`');

export function refreshedComment(o: { edits: Edit[]; summary: string; sha: string }): string {
  const head = `${REFRESH_MARK.refreshed}\nThis ticket was \`${STALE}\` (a merge changed a file it names), so the Coordinator refreshed it against ${at(o.sha)} before it starts (#633).`;
  const tail = `Facts only: a refresh never edits a Settled decision. \`${STALE}\` is off and \`ready-for-agent\` back on, so it starts at the next free slot.`;
  if (!o.edits.length) return `${head} Every fact it names still holds, so nothing changed.\n\n${safe(o.summary)}\n\n${tail}`;
  const list = o.edits.map((e, i) => `${i + 1}. ${safe(e.why)}\n\n${fenced('diff', [...normal(e.find).split('\n').map((l) => `- ${l}`), ...normal(quietAllMentions(e.replace)).split('\n').map((l) => `+ ${l}`)])}`);
  return `${head} What changed in its body:\n\n${list.join('\n\n')}\n\n${safe(o.summary)}\n\n${tail}`;
}

export function doneComment(o: { evidence: string; summary: string; sha: string }): string {
  return `${REFRESH_MARK.done}\nClosed by the Coordinator's refresh (#633): this ticket was \`${STALE}\`, and its work is already on ${at(o.sha)}: ${safe(o.evidence)}\n\n${safe(o.summary)}\n\nReopen it if work is left.`;
}

export function duplicateClosedComment(o: { keep: number; summary: string }): string {
  return `${REFRESH_MARK.duplicate}\nClosed by the Coordinator's refresh as a duplicate of #${o.keep}, which is kept (#633, Q6's rule: the ticket holding the Project Manager's answers, else the older one). Anything this one added is copied there. Reopen it if they differ.\n\n${safe(o.summary)}`;
}

/**
 * On the kept ticket. `restarts`: the kept ticket is the stale one, so its
 * refresh is done and it starts at the next free slot.
 */
export function keptComment(o: { closed: number; adds: string; restarts: boolean }): string {
  const tail = o.restarts ? `\n\nThis ticket's refresh is done: \`${STALE}\` is off and \`ready-for-agent\` back on, so it starts at the next free slot.` : '';
  return `${REFRESH_MARK.kept}\nThe Coordinator's refresh closed #${o.closed} as a duplicate of this ticket (#633, Q6's rule). What #${o.closed} adds:\n\n${safe(o.adds)}${tail}`;
}

/** What a closed duplicate adds, when the model compared the other way round: its own body, quoted and cut. */
export function bodyQuote(body: string | null, limit = 3000): string {
  const b = normal(body).trim();
  const cut = b.length > limit ? `${b.slice(0, limit)}\n\n(cut at ${limit} characters)` : b;
  return cut
    .split('\n')
    .map((l) => (l ? `> ${l}` : '>'))
    .join('\n');
}

export function contradictionComment(o: { decision: string; main: string; summary: string; edits: Edit[]; sha: string }): string {
  const quote = (t: string) =>
    safe(t)
      .split('\n')
      .map((l) => (l ? `> ${l}` : '>'))
      .join('\n');
  const fixed = o.edits.length ? `\n\nIt also fixed ${o.edits.length} fact${o.edits.length > 1 ? 's' : ''} outside the Settled decisions:\n\n${o.edits.map((e, i) => `${i + 1}. ${safe(e.why)}`).join('\n')}` : '';
  return `${REFRESH_MARK.contradiction}\n**Question for the Project Manager**\n\n@${PROJECT_MANAGER}, this ticket was \`${STALE}\`, and refreshing it against ${at(o.sha)} found a Settled decision that \`main\` now contradicts (#633). A refresh never rewrites a decision, so it waits for you.\n\nThe Settled decision:\n\n${quote(o.decision)}\n\nWhat \`main\` says now:\n\n${quote(o.main)}\n\n${safe(o.summary)}${fixed}\n\nAnswer here from your own account (and change the decision if it should change); that restarts the ticket.`;
}

export function stoppedComment(o: { why: string; summary: string; run: string }): string {
  return `${REFRESH_MARK.stopped}\n@${PROJECT_MANAGER}, the Coordinator's refresh of this \`${STALE}\` ticket stopped before it starts (#633): ${o.why}\n\n${o.summary ? `${o.summary}\n\n` : ''}Run: ${o.run}\n\nIts slot is freed and \`${STALE}\` stays on, so taking \`needs-human\` off, or commenting here, refreshes it again before it starts.`;
}
