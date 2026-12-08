import { test, expect } from '@playwright/test';
import { heldParents, closeHeldParents, type Node } from '../scripts/close-held-parents.ts';
import type { Client } from '../.github/agents/parent-close.ts';

// #983, a follow-up from #948: since #948 a `parked` follow-up never holds its
// split parent, but a parent already held open only by parked follow-ups when
// #948 merged has no child left to close, so no event closes it. A one-off
// script, run by hand from the local window (dry run unless --apply), closes
// each one, as closeSplitParent() would have, and fires `request-done`.

const node = (number: number, children: number[], over: Partial<Node> = {}): Node => ({ number, open: true, labels: [], children, ...over });
const closed = (number: number): Node => node(number, [], { open: false });
const parked = (number: number): Node => node(number, [], { labels: ['parked'] });
const map = (...nodes: Node[]) => new Map(nodes.map((n) => [n.number, n]));

test.describe('which parents the rule closes (#983)', () => {
  test('a parent whose open children are all parked, one closed, closes', () => {
    expect(heldParents(map(node(70, [1, 2, 3]), closed(1), parked(2), parked(3)))).toEqual([{ number: 70, parked: [2, 3] }]);
  });

  test('an open unparked child holds it', () => {
    expect(heldParents(map(node(70, [1, 2, 3]), closed(1), parked(2), node(3, [])))).toEqual([]);
  });

  test('no closed child: parentDone() never closes it', () => {
    expect(heldParents(map(node(70, [2]), parked(2)))).toEqual([]);
  });

  test('every child closed and none parked: not held by a parked follow-up, so not this fix', () => {
    expect(heldParents(map(node(70, [1]), closed(1)))).toEqual([]);
  });

  test('a parent being worked (in-progress or claimed) is left', () => {
    expect(heldParents(map(node(70, [1, 2], { labels: ['in-progress'] }), closed(1), parked(2)))).toEqual([]);
    expect(heldParents(map(node(70, [1, 2], { labels: ['claimed'] }), closed(1), parked(2)))).toEqual([]);
  });

  test('a closed parent is left', () => {
    expect(heldParents(map(node(70, [1, 2], { open: false }), closed(1), parked(2)))).toEqual([]);
  });

  test('a grandparent whose last unparked children close here closes after them, as a parent closes with its last child', () => {
    const nodes = map(node(39, [66, 70, 77]), node(66, [1, 2]), node(70, [3, 4]), parked(77), closed(1), parked(2), closed(3), parked(4));
    expect(heldParents(nodes)).toEqual([
      { number: 66, parked: [2] },
      { number: 70, parked: [4] },
      { number: 39, parked: [77] },
    ]);
  });

  test('a grandparent with another open unparked child stays open', () => {
    const nodes = map(node(39, [66, 5]), node(66, [1, 2]), node(5, []), closed(1), parked(2));
    expect(heldParents(nodes)).toEqual([{ number: 66, parked: [2] }]);
  });
});

/** An in-memory GitHub: issues with sub-issues, recording every write. */
function fakeGitHub(issues: { number: number; state: 'open' | 'closed'; labels: string[]; children?: number[]; pull?: boolean }[]) {
  const byNumber = new Map(issues.map((i) => [i.number, i]));
  const writes: string[] = [];
  const comments = new Map<number, string[]>();
  const view = (i: (typeof issues)[number]) => ({
    number: i.number,
    state: i.state,
    labels: i.labels.map((name) => ({ name })),
    sub_issues_summary: { total: i.children?.length ?? 0 },
    ...(i.pull ? { pull_request: {} } : {}),
  });
  const gh: Client = {
    async api<T>(path: string) {
      throw new Error(`unexpected GET ${path}`) as T;
    },
    async all<T>(path: string) {
      if (path.startsWith('/issues?state=open')) return issues.filter((i) => i.state === 'open').map(view) as T[];
      if (/^\/issues\/\d+\/comments$/.test(path)) return (comments.get(Number(path.split('/')[2])) ?? []).map((body) => ({ body })) as T[];
      const m = path.match(/^\/issues\/(\d+)\/sub_issues$/);
      if (m) return (byNumber.get(Number(m[1]))?.children ?? []).map((c) => view(byNumber.get(c)!)) as T[];
      throw new Error(`unexpected list ${path}`);
    },
    async post<T>(path: string, body: unknown, method = 'POST') {
      writes.push(`${method} ${path} ${JSON.stringify(body)}`);
      const c = path.match(/^\/issues\/(\d+)\/comments$/);
      if (c) comments.set(Number(c[1]), [...(comments.get(Number(c[1])) ?? []), (body as { body: string }).body]);
      const m = path.match(/^\/issues\/(\d+)$/);
      if (m && method === 'PATCH') byNumber.get(Number(m[1]))!.state = 'closed';
      return undefined as T;
    },
  };
  return { gh, writes, comments };
}

const repo = () =>
  fakeGitHub([
    { number: 39, state: 'open', labels: [], children: [72, 5] },
    { number: 72, state: 'open', labels: ['stale'], children: [1, 904] },
    { number: 5, state: 'open', labels: ['ready-for-agent'] },
    { number: 1, state: 'closed', labels: [] },
    { number: 904, state: 'open', labels: ['role:developer', 'parked'] },
    { number: 900, state: 'open', labels: [], pull: true },
  ]);

test.describe('the script (#983)', () => {
  test('a dry run lists what it would close and writes nothing', async () => {
    const { gh, writes } = repo();
    const lines: string[] = [];
    expect(await closeHeldParents(gh, { apply: false, say: (l) => lines.push(l) })).toEqual([{ number: 72, parked: [904] }]);
    expect(writes).toEqual([]);
    expect(lines.join('\n')).toContain('Would close #72 (open sub-issues all parked: #904)');
    expect(lines.join('\n')).toContain('Dry run: nothing changed. Run again with --apply to close them.');
  });

  test('--apply comments, closes as completed and fires request-done, for each parent in order', async () => {
    const { gh, writes } = repo();
    await closeHeldParents(gh, { apply: true, say: () => {} });
    expect(writes).toHaveLength(3);
    expect(writes[0]).toMatch(/^POST \/issues\/72\/comments .*close-held-parents.*#904.*#948.*#983/);
    expect(writes[1]).toBe('PATCH /issues/72 {"state":"closed","state_reason":"completed"}');
    expect(JSON.parse(writes[2].replace(/^POST \/dispatches /, ''))).toEqual({
      event_type: 'site-agents',
      client_payload: { kind: 'request-done', ticket: 72, actor: 'chesamel-bot[bot]', message: 'held open only by parked follow-ups (#983)' },
    });
  });

  test('a run after a partial --apply (commented, not closed) never comments twice', async () => {
    const { gh, writes, comments } = repo();
    comments.set(72, ['<!-- close-held-parents: #983 -->\nClosed: …']);
    await closeHeldParents(gh, { apply: true, say: () => {} });
    expect(writes.map((w) => w.split(' ').slice(0, 2).join(' '))).toEqual(['PATCH /issues/72', 'POST /dispatches']);
  });

  test('nothing to close says so', async () => {
    const { gh, writes } = fakeGitHub([{ number: 5, state: 'open', labels: [] }]);
    const lines: string[] = [];
    expect(await closeHeldParents(gh, { apply: true, say: (l) => lines.push(l) })).toEqual([]);
    expect(writes).toEqual([]);
    expect(lines).toEqual(['No open parent is held only by parked follow-ups.']);
  });
});
