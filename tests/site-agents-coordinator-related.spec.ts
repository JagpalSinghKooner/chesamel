import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  MAX_RELATED,
  MAX_RELATED_NOTE,
  overlapComment,
  overlapMark,
  parseOutput,
  relatedLines,
  relatedSkip,
  type NewTicket,
} from '../.github/agents/coordinator-rules';

// #158: the Coordinator tells an overlapping ticket what a request already
// covers. The optional `related` list in its answer, the apply step's choice
// of which tickets get a comment, the comment and its marker, and the run's
// rules that ask for it.

const BODY = '## What to build\n\nThe hero headline.\n\n## Settled decisions\n\n- As asked.\n\n## Acceptance criteria\n\n- [ ] Done';
const t = (over: Partial<NewTicket> = {}): NewTicket => ({ key: 'build', role: 'developer', title: 'Change the hero', body: BODY, blockedBy: [], sentBack: 0, ...over });
const answer = (o: object) => JSON.stringify({ summary: 'Why.', tickets: [], ...o });
const problems = (raw: string, mode: 'split' | 'check' = 'split', children: number[] = []) => {
  const r = parseOutput(raw, mode, children);
  return r.ok ? [] : r.problems;
};

test('schema: related is optional, at most 10, each a whole-number ticket and a 1 to 1000 character note', () => {
  const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
  expect(schema.required).not.toContain('related');
  const related = schema.properties.related;
  expect(related.type).toBe('array');
  expect(related.maxItems).toBe(MAX_RELATED);
  expect(related.items.additionalProperties).toBe(false);
  expect(related.items.required).toEqual(['ticket', 'note']);
  expect(related.items.properties.ticket).toEqual({ type: 'integer', minimum: 1 });
  expect(related.items.properties.note).toEqual({ type: 'string', minLength: 1, maxLength: MAX_RELATED_NOTE });
});

test('parseOutput: a split or mismatch may carry a valid related list, and may leave it out', () => {
  const related = [{ ticket: 69, note: 'Item 3, the dot pattern, is built by this request: only check it against live.' }];
  const split = parseOutput(answer({ action: 'split', tickets: [t()], related }), 'split', []);
  expect(split.ok && split.output.related).toEqual(related);
  expect(parseOutput(answer({ action: 'split', tickets: [t()] }), 'split', []).ok).toBe(true);
  expect(parseOutput(answer({ action: 'split', tickets: [t()], related: [] }), 'split', []).ok).toBe(true);
  expect(parseOutput(answer({ action: 'mismatch', tickets: [t({ sentBack: 150 })], related }), 'check', [150]).ok).toBe(true);
  const ten = Array.from({ length: MAX_RELATED }, (_, i) => ({ ticket: 60 + i, note: 'x'.repeat(MAX_RELATED_NOTE) }));
  expect(parseOutput(answer({ action: 'split', tickets: [t()], related: ten }), 'split', []).ok).toBe(true);
});

test('parseOutput: a bad related list is refused', () => {
  const split = (related: unknown) => problems(answer({ action: 'split', tickets: [t()], related }));
  expect(split('69')).toEqual(['related must be a list']);
  expect(split([69])).toContainEqual('related 1 isn\'t an object');
  expect(split([{ ticket: 69 }])).toContainEqual(expect.stringMatching(/related 1: note must be 1 to 1000/));
  expect(split([{ ticket: 69, note: '   ' }])).toContainEqual(expect.stringMatching(/note must be/));
  expect(split([{ ticket: 69, note: 'x'.repeat(MAX_RELATED_NOTE + 1) }])).toContainEqual(expect.stringMatching(/note must be/));
  expect(split([{ ticket: 6.5, note: 'n' }])).toContainEqual('related 1: ticket must be a whole number');
  expect(split([{ ticket: '69', note: 'n' }])).toContainEqual('related 1: ticket must be a whole number');
  expect(split([{ ticket: 0, note: 'n' }])).toContainEqual('related 1: ticket must be a whole number');
  expect(split([{ ticket: 69, note: 'n', label: 'needs-info' }])).toContainEqual('related 1: unknown fields label');
  expect(split([{ ticket: 69, note: 'a' }, { ticket: 69, note: 'b' }])).toContainEqual('related 2: #69 listed twice');
  const eleven = Array.from({ length: MAX_RELATED + 1 }, (_, i) => ({ ticket: 60 + i, note: 'n' }));
  expect(split(eleven)).toContainEqual('at most 10 related tickets');
});

test('parseOutput: ask, match and an empty answer take no related tickets', () => {
  const related = [{ ticket: 69, note: 'n' }];
  expect(problems(answer({ action: 'ask', related }))).toContainEqual('ask takes no related tickets');
  expect(problems(answer({ action: 'match', related }), 'check')).toContainEqual('match takes no related tickets');
  expect(problems(answer({ action: 'ask', related: [] }))).toEqual([]);
});

// #1177 (the Project Manager, 10 Dec 2026, answer 1): only an open sub-issue
// of the same request opened in an earlier round gets the comment; this run's
// tickets, the request and anything outside it are skipped and named.
test('apply: only an open sub-issue of the request from an earlier round gets the comment; the rest are skipped with a reason', () => {
  const issue = (number: number, over: object = {}) => ({ number, state: 'open' as const, ...over });
  const earlier = [150, 151];
  const opened = [160, 161];
  expect(relatedSkip(issue(150), 148, earlier, opened)).toBeNull();
  expect(relatedSkip(null, 148, earlier, opened)).toBe('missing');
  expect(relatedSkip(issue(151, { state: 'closed' }), 148, earlier, opened)).toBe('closed');
  expect(relatedSkip(issue(157, { pull_request: { url: 'x' } }), 148, earlier, opened)).toBe('a pull request');
  expect(relatedSkip(issue(148), 148, earlier, opened)).toBe('the request itself');
  expect(relatedSkip(issue(161), 148, earlier, opened)).toBe('opened by this run');
});

test('apply: a related naming a ticket outside the request is dropped (#1177)', () => {
  const issue = (number: number) => ({ number, state: 'open' as const });
  expect(relatedSkip(issue(69), 148, [150], [160])).toBe('outside this request');
  // No earlier round (a first split): nothing gets the comment.
  expect(relatedSkip(issue(69), 148, [], [160])).toBe('outside this request');
});

test('apply: tellRelated passes the earlier children and this run\'s tickets apart (#1177)', () => {
  const apply = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
  const tell = apply.slice(apply.indexOf('async function tellRelated'), apply.indexOf('async function main'));
  expect(tell).toContain('relatedSkip(issue, ticket, children, opened)');
});

test('apply: the comment names the request and its new tickets, carries a marker, and quiets every mention', () => {
  const body = overlapComment(148, [161, 160], 'Item 3 is covered; ask @someone-else, or @JagpalSinghKooner.');
  expect(body.startsWith(overlapMark(148, [160, 161]))).toBe(true);
  expect(body).toContain('## Overlap with #148');
  expect(body).toContain('Its Role tickets: #161, #160.');
  expect(body).toContain('`@someone-else`');
  expect(body).toContain('`@JagpalSinghKooner`.');
  expect(body).not.toMatch(/(^|[^`])@JagpalSinghKooner/);
  expect(overlapComment(148, [160], 'n')).toContain('Its Role ticket: #160.');
});

test('apply: the marker is the same for a re-run of one round and differs for a later round', () => {
  expect(overlapMark(148, [161, 160])).toBe(overlapMark(148, [160, 161]));
  expect(overlapMark(148, [160, 161])).toBe('<!-- coordinator: overlap #148 via #160,#161 -->');
  expect(overlapMark(148, [170])).not.toBe(overlapMark(148, [160, 161]));
  expect(overlapMark(149, [160, 161])).not.toBe(overlapMark(148, [160, 161]));
});

test("apply: the request's comment names the told tickets and each skipped one", () => {
  expect(relatedLines([], [])).toEqual([]);
  const lines = relatedLines([69], [{ ticket: 70, why: 'closed' }, { ticket: 999, why: 'missing' }, { ticket: 12, why: 'outside this request' }]).join('\n');
  expect(lines).toContain('- #12: skipped (outside this request)');
  expect(lines).toContain('Overlapping tickets:');
  expect(lines).toContain('- #69: told in a comment');
  expect(lines).toContain('- #70: skipped (closed)');
  expect(lines).toContain('- #999: skipped (missing)');
});

test('apply: a related ticket gets a comment only, never a label, edit or blocker change', () => {
  const apply = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
  const tell = apply.slice(apply.indexOf('async function tellRelated'), apply.indexOf('async function main'));
  expect(tell).toContain('await comment(r.ticket, overlapComment(');
  expect(tell).toContain('overlapMark(ticket, opened)');
  expect(tell).not.toMatch(/\/labels|dependencies|sub_issues|'PATCH'/);
});

test('run rules: in mode split the Coordinator looks for overlapping tickets and lists them in related', () => {
  const run = readFileSync('.github/agents/run-coordinator.md', 'utf8');
  const split = run.slice(run.indexOf('### Mode `split`'), run.indexOf('### Mode `check`'));
  expect(run).toContain('"related": [ … ]');
  expect(split).toMatch(/Look for overlaps/);
  expect(split).toContain('Back to live: #<n>');
  expect(split).toContain('To change: #<n>');
  expect(split).toContain('ADR-0009');
  expect(split).toContain('`related`');
});

test("run rules: the summary and each note carry no @mention, since the apply step adds the Project Manager's", () => {
  const run = readFileSync('.github/agents/run-coordinator.md', 'utf8');
  expect(run).toContain('The `summary` and each `note` carry no @mention of anyone, `@JagpalSinghKooner` included');
  expect(run).toContain("the apply step adds the Project Manager's mention itself");
  expect(run).toMatch(/- `summary`: [^\n]*with no @mention/);
});
