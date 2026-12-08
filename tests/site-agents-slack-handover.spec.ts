// #963 (ADR-0016 decision 32, Q13 on #18's follow-ups): the Project Manager
// may confirm, change, cancel or approve for a Requester at any time, with no
// 24-hour reminder first; a Requester may hand a request over by typing it
// ("handing this to Priya"), and the named listed person then counts as the
// Requester, recorded on the issue and told in the thread. Colleagues still
// wait for the 24-hour reminder (decision 26). Pure rules in
// .github/agents/slack-handover.ts, slack-summary.ts mayStandIn(),
// slack-approval.ts previewStep() and slack-approved.ts approvalRecord().

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  HANDOVER_MARK,
  HANDOVER_REPLY,
  handoverComment,
  handoverStep,
  handoverText,
  parseHandover,
  standInWhy,
  withRequester,
} from '../.github/agents/slack-handover.ts';
import { ACTION, actionValue, mayStandIn, threadStep, type IntakeState, type SummaryItem } from '../.github/agents/slack-summary.ts';
import { PREVIEW_ACTION, needsChangesPressComment, onlyText, previewStep, previewValue } from '../.github/agents/slack-approval.ts';
import { approvalRecord as agentsRecord } from '../.github/agents/slack-approved.ts';
import { approvalRecord as policyRecord } from '../.github/policy/slack-approved.ts';
import { parseRequest, requestBody, type Channel } from '../.github/agents/slack-intake.ts';
import { PROJECT_MANAGER, SLACK_REQUEST } from '../.github/agents/engine.ts';

const REQUESTER = 'U0REQUEST01';
const COLLEAGUE = 'U0COLLEAG01';
const PRIYA = 'U0PRIYA0001';
const PM = 'U0CQALB9XJM';
const STRANGER = 'U0STRANGE01';
const PEOPLE = [
  { slack: REQUESTER, name: 'Alex', kind: 'Requester' },
  { slack: COLLEAGUE, name: 'Sam', kind: 'Content Editor' },
  { slack: PRIYA, name: 'Priya', kind: 'Requester' },
  { slack: PM, name: 'Jagpal', kind: 'Project Manager' },
];
const ITEMS: SummaryItem[] = [{ page: 'Home page', change: 'The hero heading reads "Built for growth".', same: 'Everything below the hero.' }];
const state = (over: Partial<IntakeState> = {}): IntakeState => ({ stage: 'summary', n: 1, items: ITEMS, at: '2026-12-08T09:00:00.000Z', ...over });
const click = (kind: keyof typeof ACTION, n = 1) => ({ id: ACTION[kind], value: actionValue(42, n) });
const step = (over: Partial<Parameters<typeof threadStep>[0]> = {}) =>
  threadStep({ issue: 42, open: true, requester: REQUESTER, user: REQUESTER, state: state(), labels: [SLACK_REQUEST], text: 'hello', people: PEOPLE, ...over });
const SHA = 'a'.repeat(40);

test.describe('the Project Manager stands in at any time (decision 32)', () => {
  test('on a Request Summary with no reminder yet, they may confirm, change or cancel, without having posted', () => {
    expect(mayStandIn({ user: PM, requester: REQUESTER, state: state(), people: PEOPLE, act: true })).toBe(true);
    expect(step({ user: PM, action: click('confirm') })).toEqual({ do: 'confirm', n: 1, standIn: true });
    expect(step({ user: PM, action: click('change') })).toEqual({ do: 'change', n: 1, standIn: true });
    expect(step({ user: PM, action: click('cancel') })).toEqual({ do: 'cancel', standIn: true });
    expect(step({ user: PM, text: 'cancel' })).toEqual({ do: 'cancel', standIn: true });
  });

  test('at any stage: a question, Change something pressed by someone else, or no summary yet', () => {
    expect(mayStandIn({ user: PM, requester: REQUESTER, state: state({ stage: 'question' }), people: PEOPLE, act: true })).toBe(true);
    expect(mayStandIn({ user: PM, requester: REQUESTER, state: null, people: PEOPLE, act: true })).toBe(true);
    expect(step({ user: PM, state: null, text: 'cancel' })).toEqual({ do: 'cancel', standIn: true });
    expect(step({ user: PM, state: state({ stage: 'question' }), text: 'cancel' })).toEqual({ do: 'cancel', standIn: true });
    // Their own Change something lets their next reply restart the intake, as the Requester's does.
    expect(step({ user: PM, state: state({ stage: 'change', standIn: PM }), text: 'Make it green' })).toEqual({ do: 'copy', restart: true, standIn: true });
  });

  test("their other typed replies stay a listed person's: an addition is judged (decision 25), an answer isn't the Requester's", () => {
    expect(mayStandIn({ user: PM, requester: REQUESTER, state: state(), people: PEOPLE })).toBe(false);
    expect(step({ user: PM, text: 'Also the footer' })).toEqual({ do: 'copy', restart: true, judge: true, posted: true });
    expect(step({ user: PM, state: state({ stage: 'question' }), text: 'Blue' })).toEqual({ do: 'posted' });
    // The Requester pressed Change something: only their reply restarts it.
    expect(step({ user: PM, state: state({ stage: 'change', posted: [PM] }), text: 'Make it blue' })).toMatchObject({ do: 'ignore' });
  });

  test('colleagues still wait for the 24-hour reminder (decision 26)', () => {
    expect(mayStandIn({ user: COLLEAGUE, requester: REQUESTER, state: state({ posted: [COLLEAGUE] }), people: PEOPLE })).toBe(false);
    // #941: their press gets only the private too-early note.
    expect(step({ user: COLLEAGUE, state: state({ posted: [COLLEAGUE] }), action: click('confirm') })).toMatchObject({ do: 'too-early' });
    expect(mayStandIn({ user: STRANGER, requester: REQUESTER, state: state(), people: PEOPLE })).toBe(false);
  });

  test('the record says why: the Project Manager at any time, or a colleague after the reminder', () => {
    expect(standInWhy(true, 'summary')).toBe('as the Project Manager, who may stand in at any time (ADR-0016 decision 32, #963)');
    expect(standInWhy(false, 'summary')).toBe('after the 24-hour reminder went unanswered (ADR-0016 decision 26)');
    expect(standInWhy(true, 'preview')).toBe('as the Project Manager, who may stand in at any time (ADR-0016 decision 32, #963)');
    expect(standInWhy(false, 'preview')).toBe("after the Preview's 24-hour reminder (ADR-0016 decision 26, #953)");
  });
});

test.describe('the Project Manager on a Preview, at any time (decision 32)', () => {
  const approve = { id: PREVIEW_ACTION.approve, value: previewValue(77, SHA) };
  const changes = { id: PREVIEW_ACTION.changes, value: previewValue(77, SHA) };
  const pr = { open: true, head: SHA, request: 40, previewPosted: true, approved: false };
  const preview = (over: Partial<Parameters<typeof previewStep>[0]> = {}) =>
    previewStep({ request: 40, action: approve, user: PM, requester: REQUESTER, requesterName: 'Alex', pms: [PM], pr, people: PEOPLE, posted: [], ...over });

  test('before any reminder, their Approve counts for the Requester, and as their own where it is needed', () => {
    expect(preview()).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester'], standIn: true });
    expect(preview({ pr: { ...pr, needsPm: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['requester', 'project-manager'], standIn: true });
    // The Requester's Approve already recorded: theirs is only their own.
    expect(preview({ pr: { ...pr, needsPm: true, approved: true } })).toEqual({ do: 'approve', pr: 77, sha: SHA, as: ['project-manager'] });
  });

  test('before any reminder, their Needs changes counts too', () => {
    expect(preview({ action: changes })).toEqual({ do: 'changes', pr: 77, sha: SHA, escalate: false, standIn: true });
  });

  test('a colleague still gets the private note before the reminder', () => {
    expect(preview({ user: COLLEAGUE, posted: [COLLEAGUE] })).toEqual({ do: 'private', text: onlyText('Alex') });
  });

  test("the records give the Project Manager's reason, not the reminder", () => {
    for (const record of [agentsRecord, policyRecord]) {
      const r = record({ sha: SHA, name: 'Jagpal', request: 40, standInFor: 'Alex', standInPm: true });
      expect(r).toContain('Approved in Slack by Jagpal, standing in for Alex');
      expect(r).toContain('decision 32');
      expect(r).not.toContain('24-hour reminder');
      const both = record({ sha: SHA, name: 'Jagpal', request: 40, as: ['requester', 'project-manager'], standInFor: 'Alex', standInPm: true });
      expect(both).toContain('and as the Project Manager');
      expect(both).not.toContain('24-hour reminder');
      // A colleague's record is as before.
      expect(record({ sha: SHA, name: 'Sam', request: 40, standInFor: 'Alex' })).toContain('24-hour reminder');
    }
    const press = needsChangesPressComment({ pr: 77, sha: SHA, name: 'Jagpal', escalate: false, open: [], pm: PROJECT_MANAGER, standInFor: 'Alex', standInPm: true });
    expect(press).toContain('Jagpal, standing in for Alex as the Project Manager');
    expect(press).not.toContain('24-hour reminder');
  });
});

test.describe('handover (decision 32)', () => {
  test('a typed handover names a first name or a Slack mention', () => {
    expect(parseHandover('handing this to Priya')).toEqual({ name: 'Priya' });
    expect(parseHandover('Handing this over to priya, thanks!')).toEqual({ name: 'priya' });
    expect(parseHandover("I'm handing this to Priya while I'm away")).toEqual({ name: 'Priya' });
    expect(parseHandover('hand it over to Priya.')).toEqual({ name: 'Priya' });
    expect(parseHandover('Handing over to Priya')).toEqual({ name: 'Priya' });
    expect(parseHandover(`handing this to <@${PRIYA}>`)).toEqual({ mention: PRIYA });
    expect(parseHandover(`Handing this request to <@${PRIYA}|priya>`)).toEqual({ mention: PRIYA });
  });

  test('anything else is no handover', () => {
    expect(parseHandover('Make the heading bigger')).toBeNull();
    expect(parseHandover('The hand to mouth feeling')).toBeNull();
    expect(parseHandover('Can you hand this to the designer and make it blue')).toBeNull();
    expect(parseHandover('handing this to')).toBeNull();
  });

  const hand = (over: Partial<Parameters<typeof handoverStep>[0]> = {}) => handoverStep({ user: REQUESTER, requester: REQUESTER, text: 'handing this to Priya', people: PEOPLE, open: true, state: state(), ...over });

  test("the Requester's handover to someone listed makes them the Requester", () => {
    expect(hand()).toEqual({ do: 'handover', to: { slack: PRIYA, name: 'Priya' } });
    expect(hand({ text: `handing this to <@${PRIYA}>` })).toEqual({ do: 'handover', to: { slack: PRIYA, name: 'Priya' } });
    expect(hand({ text: 'handing this to jagpal' })).toEqual({ do: 'handover', to: { slack: PM, name: 'Jagpal' } });
    // At any stage while the request is open: a question, a confirmed request with its Previews.
    expect(hand({ state: state({ stage: 'question' }) })).toMatchObject({ do: 'handover' });
    expect(hand({ state: state({ stage: 'confirmed' }) })).toMatchObject({ do: 'handover' });
    expect(hand({ state: null })).toMatchObject({ do: 'handover' });
  });

  test('only the Requester hands over; anyone else, a closed request or a cancelled one, is no handover', () => {
    expect(hand({ user: COLLEAGUE })).toBeNull();
    expect(hand({ user: PM })).toBeNull();
    expect(hand({ open: false })).toBeNull();
    expect(hand({ state: state({ stage: 'cancelled' }) })).toBeNull();
    expect(hand({ state: state({ stage: 'expired' }) })).toBeNull();
    expect(hand({ action: click('confirm') })).toBeNull();
  });

  test('someone not listed, two people of that name, or the Requester themselves gets a plain reply', () => {
    expect(hand({ text: 'handing this to Morgan' })).toEqual({ do: 'reply', text: HANDOVER_REPLY.notListed('Morgan') });
    expect(hand({ text: `handing this to <@${STRANGER}>` })).toEqual({ do: 'reply', text: HANDOVER_REPLY.notListed(null) });
    const twins = [...PEOPLE, { slack: 'U0PRIYA0002', name: 'Priya', kind: 'Requester' }];
    expect(hand({ people: twins })).toEqual({ do: 'reply', text: HANDOVER_REPLY.twoNamed('Priya') });
    expect(hand({ people: twins, text: `handing this to <@${PRIYA}>` })).toMatchObject({ do: 'handover', to: { slack: PRIYA } });
    expect(hand({ text: 'handing this to Alex' })).toEqual({ do: 'reply', text: HANDOVER_REPLY.self });
    expect(HANDOVER_REPLY.notListed('Morgan')).toBe("I can only hand this to someone on the list. Please ask the Project Manager to add Morgan, or name someone else.");
    expect(HANDOVER_REPLY.twoNamed('Priya')).toBe('More than one person here is called Priya. Please @mention the one you mean.');
    expect(HANDOVER_REPLY.notListed('<!channel>')).not.toContain('<!channel>');
  });

  test("the issue's marker names the new Requester, and nothing else in the body changes", () => {
    const channels: Channel[] = [{ name: 'web-content', id: 'C0CONTENT01', kind: 'request', for: 'copy' }];
    const record = { channel: 'C0CONTENT01', thread: '1765190000.000100', user: REQUESTER, name: 'Alex', files: [], first: { channel: 'C0CONTENT01', thread: '1765190000.000100' }, words: 'Change the <b>heading</b>' };
    const body = `${requestBody(record, channels)}\n## Request Summary\n\nsomething\n`;
    const after = withRequester(body, { slack: PRIYA, name: 'Priya' });
    expect(parseRequest(after)).toEqual({ ...record, user: PRIYA, name: 'Priya' });
    expect(after.split('\n').slice(1)).toEqual(body.split('\n').slice(1));
    expect(() => withRequester('no marker', { slack: PRIYA, name: 'Priya' })).toThrow();
  });

  test('the issue records it and the thread is told, with the new Requester mentioned', () => {
    const c = handoverComment({ from: 'Alex', to: 'Priya' });
    expect(c.split('\n')[0]).toBe(HANDOVER_MARK);
    expect(c).toContain('Alex handed this request over to Priya in Slack');
    expect(c).toContain('decision 32');
    expect(handoverComment({ from: '@someone', to: 'Priya' })).not.toMatch(/(^|[^`])@someone/);
    expect(handoverText({ from: 'Alex', to: { slack: PRIYA, name: 'Priya' } })).toBe(
      `Handed over by Alex to <@${PRIYA}>, who now counts as the Requester: Priya confirms, changes, cancels and approves from here.`,
    );
  });

  test('the slack job reads the handover before any other step, and AGENTS.md says so', () => {
    const receive = readFileSync('.github/agents/slack-receive.ts', 'utf8');
    expect(receive).toContain("from './slack-handover.ts'");
    expect(receive.indexOf('handoverStep(')).toBeLessThan(receive.indexOf('threadStep({'));
    expect(readFileSync('AGENTS.md', 'utf8')).toContain('#963');
  });
});
