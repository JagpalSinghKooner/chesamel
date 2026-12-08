// Nothing outside the chain, at the start (#962, ADR-0016 decision 30, Q21):
// the dispatcher's fill starts a Slack request's ticket only once the request
// was grilled and confirmed with That's everything, start. The rule itself is
// .github/policy/slack-chain.ts, shared with the `Policy check`; this file is
// the fill's side, kept apart from dispatch.ts so tests can run it with fakes.

import { NEEDS_HUMAN, plan, readNeededBlockers, type Plan, type Ticket } from './engine.ts';

export interface Outside {
  ticket: number;
  request: number;
  problem: string;
}

/**
 * plan() as the fill runs it (blockers read as #677 reads them), then each
 * ticket it would start is asked whether it is outside the chain
 * (`outsideChain`, read once per ticket, only for a ticket about to start).
 * A ticket outside it takes `needs-human` (here, on its labels, so plan()
 * leaves it; the caller labels it on GitHub) and its slot goes to the next in
 * the frontier, planned again until every start is inside the chain.
 */
export async function planInChain(o: {
  tickets: Ticket[];
  workflows: Set<string>;
  preferred: number | null;
  blockersOf: (n: number) => Promise<number[]>;
  outsideChain: (n: number) => Promise<{ request: number; problem: string } | null>;
}): Promise<{ plan: Plan; outside: Outside[] }> {
  const asked = new Map<number, { request: number; problem: string } | null>();
  const outside: Outside[] = [];
  for (;;) {
    await readNeededBlockers(o.tickets, o.workflows, o.preferred, o.blockersOf);
    const p = plan(o.tickets, o.workflows, o.preferred);
    const held: number[] = [];
    for (const s of p.start) {
      if (!asked.has(s.ticket)) asked.set(s.ticket, await o.outsideChain(s.ticket));
      const why = asked.get(s.ticket);
      if (why) {
        held.push(s.ticket);
        outside.push({ ticket: s.ticket, ...why });
      }
    }
    if (!held.length) return { plan: p, outside };
    for (const t of o.tickets) if (held.includes(t.number)) t.labels = [...t.labels, NEEDS_HUMAN];
  }
}
