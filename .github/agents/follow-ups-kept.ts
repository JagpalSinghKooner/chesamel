// A fix run must not lose a follow-up from its pull request's body (#337).
// A fix round once rebuilt the body from the diff and silently dropped a
// whole `## Follow-ups` item (#305's Blog paging, now #336) and another
// item's `existing: #295`. The Report job compares the body the run started
// from with the body now, using this pure function (tests in
// tests/site-agents-follow-ups-kept.spec.ts).
//
// Settled on #337 (decision 3): items are matched by `where` + `source`. A
// loss is an earlier item with no match afterwards, or a match that lost its
// `existing: #n`. Any other change (a reworded `what`) passes. An earlier line
// that doesn't parse as an item is not compared.

import { followUpsSection, parseLine, type FollowUp } from './follow-ups.ts';

function items(body: string | null | undefined): { line: string; item: FollowUp }[] {
  const section = followUpsSection(body);
  if (section === null) return [];
  const out: { line: string; item: FollowUp }[] = [];
  for (const line of section.split('\n')) {
    if (!/^\s*[-*]\s+/.test(line)) continue;
    const r = parseLine(line);
    if (r.ok) out.push({ line: line.trim(), item: r.item });
  }
  return out;
}

const key = (f: FollowUp) => `${f.where.trim()}\u0000${f.source.trim()}`;

/** The earlier body's follow-up lines the later body lost, as they were written. */
export function lostFollowUps(before: string | null | undefined, after: string | null | undefined): string[] {
  const later = items(after);
  return items(before)
    .filter(({ item }) => {
      const matches = later.filter((l) => key(l.item) === key(item));
      if (!matches.length) return true;
      return item.existing !== null && matches.every((m) => m.item.existing === null);
    })
    .map(({ line }) => line);
}

/** The Report job's comment when a fix run lost follow-ups. */
export function lostComment(pr: number, lost: string[]): string {
  return [
    `the fix run on #${pr} lost ${lost.length === 1 ? 'a follow-up' : `${lost.length} follow-ups`} from the pull request's \`## Follow-ups\` (#337): each is gone, or lost its \`existing: #n\`. Put ${lost.length === 1 ? 'it' : 'them'} back in #${pr}'s body, or confirm the loss is intended:`,
    '',
    ...lost.map((l) => `    ${l}`),
  ].join('\n');
}
