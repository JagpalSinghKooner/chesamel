// #935: a follow-up opened under a Slack request carries its Requester line
// and quoted words, from the request's record (its first name and first
// message), so its pull request can meet the Policy check's Requester rule.
// parent.author is chesamel-bot there, never the Requester.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { followUpBody, type FollowUp, type Origin, type ParentInfo } from '../.github/agents/follow-ups.ts';
import { requesterMissing } from '../.github/policy/policy.ts';

const origin: Origin = { kind: 'pr', ticket: 85, pr: 208, url: 'https://github.com/o/r/pull/208' };
const item: FollowUp = { role: 'developer', brief: false, kind: 'decide', what: 'Fix the footer link', where: 'src/components/Footer.astro', source: 'review', existing: null };
const parent = (over: Partial<ParentInfo>): ParentInfo => ({
  number: 40,
  body: '<!-- slack-request: {} -->\nPriya in #web-content',
  author: 'chesamel-bot[bot]',
  changeRequest: false,
  isTicket: false,
  ...over,
});
const body = (p: ParentInfo) => followUpBody({ item, origin, parent: p, mark: '<!-- follow-up: #85 via #208 item 1 -->' });

test("a Slack request's follow-up names its Requester and quotes their first message", () => {
  const out = body(parent({ requester: { name: 'Priya', words: 'Change the hero text\n\non the About page @someone' } }));
  expect(out).toContain('\nRequester: Priya\n');
  expect(out).toContain('> Change the hero text\n>\n> on the About page `@someone`');
  expect(out).not.toContain('Requester: chesamel-bot');
  expect(requesterMissing(out)).toEqual([]);
});

test('a change-request follow-up reads as before', () => {
  const out = body(parent({ author: 'JagpalSinghKooner', changeRequest: true, body: 'Please change the hero.' }));
  expect(out).toContain('\nRequester: JagpalSinghKooner\n');
  expect(out).toContain("The Requester's original words:\n\n> Please change the hero.");
});

test('any other follow-up has no Requester line', () => {
  expect(body(parent({ body: 'A ticket.', author: 'JagpalSinghKooner' }))).not.toContain('Requester:');
});

test('the after-merge read gives a Slack parent its recorded Requester', () => {
  const src = readFileSync('.github/agents/follow-ups-github.ts', 'utf8');
  expect(src).toContain('requester: slackRequesterOf(');
});
