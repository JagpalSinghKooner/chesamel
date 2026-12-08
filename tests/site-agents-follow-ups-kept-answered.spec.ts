import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { lostFollowUps, unansweredLosses } from '../.github/agents/follow-ups-kept.ts';
import { BOT, PROJECT_MANAGER } from '../.github/agents/engine.ts';

// #977 (follow-up from #953): a fix run that drops a follow-up because the
// Project Manager answered its question about that follow-up isn't stopped a
// second time. The question is chesamel-bot's "Question for the Project
// Manager" on the ticket naming the item's `where` and a follow-up; the answer
// is any Project Manager comment after it. Any other loss still stops (#337).

const item = (what: string, where: string, source: string) =>
  `- role: harness-developer | brief: no | kind: decide | what: ${what} | where: ${where} | source: ${source} | priority: low`;
const body = (...items: string[]) => ['Ticket: #953', '', '## Follow-ups', '', ...items, '', '## Handoff', '', 'Done.'].join('\n');

const adr = item('Record two readings in ADR-0016', 'docs/adr/', '#953 Settled decisions');
const blog = item('Blog paging one page off', '/blog/', 'measure.mjs on /blog/');

const c = (login: string, at: string, text: string) => ({ user: { login }, created_at: at, body: text });
// The question #953's fix round asked, shortened.
const question = c(BOT, '2026-12-08T12:11:21Z', [
  '**Question for the Project Manager**',
  '',
  '@JagpalSinghKooner, fix round 1 on #975 needs your call on its one blocking finding. The Agent review said:',
  '',
  '> The `## Follow-ups` item is `role: harness-developer | where: docs/adr/` (record two #953 readings in ADR-0016).',
  '',
  '**Q. What should happen to this follow-up?**',
  '- (a) **Drop it** and write `None`.',
  '- (b) **Keep it as it is.**',
].join('\n'));
const answer = c(PROJECT_MANAGER, '2026-12-08T12:23:55Z', '(a): drop it and write None.');

test.describe('unansweredLosses', () => {
  test("#953: a drop the Project Manager answered on the ticket doesn't stop the run", () => {
    expect(unansweredLosses(body(adr), body('None'), [question, answer])).toEqual([]);
  });

  test('the same drop with no answer yet still stops it', () => {
    expect(unansweredLosses(body(adr), body('None'), [question])).toEqual([adr]);
  });

  test('an answer before the question is no answer to it', () => {
    const early = { ...answer, created_at: '2026-12-08T12:00:00Z' };
    expect(unansweredLosses(body(adr), body('None'), [early, question])).toEqual([adr]);
  });

  test("a question that doesn't name the item's where covers only the items it names", () => {
    expect(unansweredLosses(body(adr, blog), body('None'), [question, answer])).toEqual([blog]);
  });

  test("someone else's question, or one not about a follow-up, isn't the Project Manager's answer", () => {
    const byOther = { ...question, user: { login: 'someone' } };
    expect(unansweredLosses(body(adr), body('None'), [byOther, answer])).toEqual([adr]);
    const notFollowUp = c(BOT, question.created_at, '**Question for the Project Manager**\n\nShould docs/adr/ be read first?');
    expect(unansweredLosses(body(adr), body('None'), [notFollowUp, answer])).toEqual([adr]);
  });

  test("a bot comment that isn't a question, or an answer by someone else, doesn't count", () => {
    const stop = c(BOT, question.created_at, `@${PROJECT_MANAGER}, the follow-up \`where: docs/adr/\` was lost`);
    expect(unansweredLosses(body(adr), body('None'), [stop, answer])).toEqual([adr]);
    const otherAnswer = { ...answer, user: { login: 'someone' } };
    expect(unansweredLosses(body(adr), body('None'), [question, otherAnswer])).toEqual([adr]);
  });

  test('with no comments it is lostFollowUps', () => {
    expect(unansweredLosses(body(adr, blog), body(blog), [])).toEqual(lostFollowUps(body(adr, blog), body(blog)));
  });
});

test.describe('the wiring', () => {
  test("report.ts reads the ticket's comments and stops only on unanswered losses", () => {
    const src = readFileSync('.github/agents/report.ts', 'utf8');
    expect(src).toContain('unansweredLosses(');
    expect(src).toContain('`/issues/${ticket}/comments`');
  });

  test("a fix run's context says an answered drop passes", () => {
    expect(readFileSync('.github/agents/context.ts', 'utf8')).toContain('(#977)');
  });
});
