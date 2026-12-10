import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { LANES, frontierOrder, laneOf, plan, priorityOf } from '../.github/agents/engine';
import { ticket } from '../.github/agents/fixtures';
import { frontier } from '../.github/agents/status-rules';

// Two lanes and a priority order in the dispatcher (#631, ADR-0013 Q7 and Q13):
// a Site lane of 3 slots for every Role but the Harness Developer, a Harness
// lane of 3 slots for `role:harness-developer` (#1250), and the frontier started
// priority:high, then priority:medium (or no priority label), then
// priority:low, lowest number first inside each.

const ALL = new Set(['role-developer.yml', 'role-harness-developer.yml', 'role-designer.yml']);
const site = (n: number, extra: string[] = []) => ticket(n, { labels: ['ready-for-agent', 'role:developer', ...extra] });
const harness = (n: number, extra: string[] = []) => ticket(n, { labels: ['ready-for-agent', 'role:harness-developer', ...extra] });
const flying = (t: ReturnType<typeof ticket>) => ({ ...t, labels: [...t.labels, 'in-progress'] });

test('lanes: 3 Site slots and 3 Harness slots', () => {
  expect(LANES).toEqual({ site: 3, harness: 3 });
  expect(laneOf(['role:harness-developer'])).toBe('harness');
  for (const role of ['developer', 'content-writer', 'seo-specialist', 'designer']) expect(laneOf([`role:${role}`])).toBe('site');
  // A ticket in flight with no single role: label still counts against the Site lane.
  expect(laneOf(['in-progress'])).toBe('site');
});

test('lanes: up to 3 Harness tickets start at once (#1250)', () => {
  const tickets = [harness(1), harness(2), harness(3), harness(4)];
  expect(plan(tickets, ALL).start).toEqual([
    { ticket: 1, role: 'harness-developer' },
    { ticket: 2, role: 'harness-developer' },
    { ticket: 3, role: 'harness-developer' },
  ]);
  // One already in flight leaves 2 free; three in flight leave none.
  expect(plan([flying(harness(1)), harness(2), harness(3), harness(4)], ALL).start.map((s) => s.ticket)).toEqual([2, 3]);
  expect(plan([flying(harness(1)), flying(harness(2)), flying(harness(3)), harness(4)], ALL).start).toEqual([]);
});

test('lanes: with 3 Site tickets in progress, frontier Harness tickets still start', () => {
  const tickets = [flying(site(1)), flying(site(2)), flying(site(3)), site(4), harness(5), harness(6), harness(7), harness(8)];
  expect(plan(tickets, ALL).start).toEqual([
    { ticket: 5, role: 'harness-developer' },
    { ticket: 6, role: 'harness-developer' },
    { ticket: 7, role: 'harness-developer' },
  ]);
});

test('lanes: with the Harness lane full, frontier Site tickets still start', () => {
  const tickets = [flying(harness(1)), flying(harness(2)), flying(harness(3)), harness(4), site(5), site(6), site(7), site(8)];
  expect(plan(tickets, ALL).start).toEqual([
    { ticket: 5, role: 'developer' },
    { ticket: 6, role: 'developer' },
    { ticket: 7, role: 'developer' },
  ]);
});

test('lanes: each lane counts only its own in-progress tickets', () => {
  const tickets = [flying(site(1)), harness(2), harness(3), site(4), site(5), site(6)];
  expect(plan(tickets, ALL).start.map((s) => s.ticket)).toEqual([2, 3, 4, 5]);
  const full = [flying(harness(1)), flying(harness(2)), flying(harness(3)), flying(site(4)), flying(site(5)), flying(site(6)), harness(7), site(8)];
  expect(plan(full, ALL).start).toEqual([]);
});

test('lanes: a Designer ticket takes a Site slot', () => {
  const designer = ticket(7, { labels: ['ready-for-agent', 'role:designer'] });
  expect(plan([flying(site(1)), flying(site(2)), flying(site(3)), designer], ALL).start).toEqual([]);
  expect(plan([flying(harness(1)), flying(harness(2)), flying(harness(3)), designer], ALL).start).toEqual([{ ticket: 7, role: 'designer' }]);
});

test('priority: high, then medium or none, then low', () => {
  expect(priorityOf(['priority:high'])).toBe(0);
  expect(priorityOf(['priority:medium'])).toBe(1);
  expect(priorityOf([])).toBe(1);
  expect(priorityOf(['priority:low'])).toBe(2);
  // Two priority labels: the higher one counts.
  expect(priorityOf(['priority:low', 'priority:high'])).toBe(0);
});

test('priority: a priority:high ticket starts before a lower-numbered unlabelled one', () => {
  const tickets = [site(10), site(11), site(12), site(40, ['priority:high'])];
  expect(plan(tickets, ALL).start.map((s) => s.ticket)).toEqual([40, 10, 11]);
});

test('priority: low goes after unlabelled and medium, lowest number first inside each', () => {
  const tickets = [site(1, ['priority:low']), site(9), site(5, ['priority:medium']), site(3, ['priority:low']), site(20, ['priority:high'])];
  expect([...tickets].sort(frontierOrder).map((t) => t.number)).toEqual([20, 5, 9, 1, 3]);
  expect(plan(tickets, ALL).start.map((s) => s.ticket)).toEqual([20, 5, 9]);
});

test('priority: orders each lane on its own', () => {
  const tickets = [harness(2), harness(5, ['priority:low']), harness(9), harness(8, ['priority:high']), site(3), site(30, ['priority:high'])];
  expect(plan(tickets, ALL).start).toEqual([
    { ticket: 8, role: 'harness-developer' },
    { ticket: 30, role: 'developer' },
    { ticket: 2, role: 'harness-developer' },
    { ticket: 3, role: 'developer' },
    { ticket: 9, role: 'harness-developer' },
  ]);
});

test('priority: a manual run naming a ticket still starts it first, in its own lane', () => {
  const tickets = [site(4, ['priority:high']), site(5), site(6), site(30, ['priority:low'])];
  expect(plan(tickets, ALL, 30).start.map((s) => s.ticket)).toEqual([30, 4, 5]);
});

test("the status issue's Next up uses the dispatcher's order", () => {
  const ready = [site(10), site(40, ['priority:high']), site(5, ['priority:low'])].map((t) => ({ ...t, title: `T${t.number}` }));
  expect(frontier(ready).map((t) => t.number)).toEqual([40, 10, 5]);
});

test('dispatcher.yml names both lanes', () => {
  const src = readFileSync('.github/workflows/dispatcher.yml', 'utf8');
  expect(src).toContain('3 Site slots and 3 Harness slots');
});
