// #1219 (security review #1134, ADR-0019): a #web-pm item's Approve button
// comes off once the Project Manager's press is recorded ("Approved by <first
// name>, <time>"), once a newer head of the same pull request is posted
// ("Replaced by a newer version"), and once the pull request merges or closes
// ("Merged", "Closed"). Each item keeps its words; chat.update drops only its
// buttons and adds that one line. A Slack error is a notice, never a failure.
// The button's own approveSha check is unchanged (decision 4).

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { brandBar } from '../.github/agents/slack.ts';
import { PM_ACTION, itemMetadata, pmItemMessage, type PmItem } from '../.github/agents/slack-pm.ts';
import {
  OFF_LINE,
  approveItemOf,
  approvedOff,
  replaceOlder,
  staleApproveItems,
  sweepWebPmButtons,
  takeApproveOff,
  withoutApprove,
  type WebPmMessage,
} from '../.github/agents/slack-pm-buttons.ts';

const CHANNEL = 'G0WEBPM';
const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const item = (o: Partial<PmItem> = {}): PmItem => ({ kind: 'pr-waiting', number: 1210, pr: true, title: 'Gate change', repo: 'o/r', approveSha: SHA_A, ...o });

/** The item as conversations.history gives it back: posted top-level, so with the brand bar (#1043). */
function posted(i: PmItem, ts: string): WebPmMessage {
  const m = pmItemMessage(i);
  const branded = brandBar('chat.postMessage', { channel: CHANNEL, text: m.text, blocks: m.blocks });
  return { ts, bot_id: 'B1', text: m.text, blocks: branded.blocks, attachments: branded.attachments, metadata: m.metadata };
}

/** A fake Slack Web API: chat.update by POST with JSON, conversations.history by GET with a query. */
function fakeSlack(o: { history?: WebPmMessage[]; error?: string } = {}) {
  const calls: { method: string; http: string; body: Record<string, unknown> }[] = [];
  const fetchImpl = async (url: string, init: { method: string; body?: string }) => {
    const u = new URL(url);
    const method = u.pathname.split('/').pop()!;
    const body = init.method === 'GET' ? Object.fromEntries(u.searchParams) : JSON.parse(init.body ?? '{}');
    calls.push({ method, http: init.method, body });
    const data = method === 'chat.update' && o.error ? { ok: false, error: o.error } : { ok: true, messages: method === 'conversations.history' ? o.history ?? [] : undefined };
    return { status: 200, headers: { get: () => null }, json: async () => data } as unknown as Response;
  };
  return { calls, fetchImpl };
}

const hasActions = (blocks: unknown[] | undefined) => (blocks ?? []).some((b) => (b as { type?: string }).type === 'actions');

test.describe('which #web-pm messages carry a live Approve (#1219)', () => {
  test('a pr-waiting item with its button is one; its pull request and head come from the metadata', () => {
    expect(approveItemOf(posted(item(), '100.1'))).toEqual({ ts: '100.1', number: 1210, sha: SHA_A });
  });

  test('decision 5: a Slack request change and an undo are pr-waiting items with approveSha too, so the same rule covers them', () => {
    // pr-check-apply.ts and slack-undo-run.ts undoWaiting() both build kind pr-waiting with approveSha.
    expect(readFileSync('.github/agents/pr-check-apply.ts', 'utf8')).toMatch(/kind: 'pr-waiting'[^}]*approveSha: head/);
    expect(readFileSync('.github/agents/slack-undo-run.ts', 'utf8')).toMatch(/kind: 'pr-waiting'[^}]*approveSha: o\.sha/);
    expect(approveItemOf(posted(item({ list: { summary: 'Plain words.', files: [] } }), '100.2'))).not.toBeNull();
  });

  test('anything else is not: no button, another kind, someone else, no metadata', () => {
    const withButton = posted(item(), '100.1');
    expect(approveItemOf({ ...withButton, attachments: [{ blocks: withButton.attachments![0].blocks!.filter((b) => (b as { type: string }).type !== 'actions') }] })).toBeNull();
    expect(approveItemOf(posted(item({ kind: 'live', approveSha: undefined, sha: SHA_A }), '100.3'))).toBeNull();
    expect(approveItemOf(posted({ kind: 'lesson', number: 7, pr: true, title: 'L', repo: 'o/r', lesson: { id: 'L1', batch: '2026-12-01', role: 'Developer' } }, '100.4'))).toBeNull();
    expect(approveItemOf({ ...withButton, bot_id: undefined })).toBeNull();
    expect(approveItemOf({ ...withButton, metadata: undefined })).toBeNull();
    expect(approveItemOf({ ...withButton, metadata: { event_type: 'other', event_payload: itemMetadata(item()).event_payload } })).toBeNull();
  });

  test('an item posted without the brand bar (a plain blocks message) counts too', () => {
    const m = pmItemMessage(item());
    expect(approveItemOf({ ts: '1.1', bot_id: 'B1', text: m.text, blocks: m.blocks, metadata: m.metadata })).toEqual({ ts: '1.1', number: 1210, sha: SHA_A });
  });
});

test.describe('the item without its button (decision 1)', () => {
  test('keeps every word, drops only the actions block, and adds one line', () => {
    const msg = posted(item(), '100.1');
    const off = withoutApprove(msg, OFF_LINE.merged)!;
    const content = msg.attachments![0].blocks!;
    expect(hasActions(off.blocks)).toBe(false);
    expect(off.blocks.slice(0, -1)).toEqual(content.filter((b) => (b as { type: string }).type !== 'actions'));
    expect(off.blocks.at(-1)).toEqual({ type: 'context', elements: [{ type: 'mrkdwn', text: 'Merged' }] });
    expect(off.text).toBe(`${msg.text}\nMerged`);
  });

  test('a message with no button left is not edited again', () => {
    const msg = posted(item(), '100.1');
    const once = withoutApprove(msg, OFF_LINE.merged)!;
    expect(withoutApprove({ ...msg, blocks: [{ type: 'divider' }], attachments: [{ blocks: once.blocks }] }, OFF_LINE.closed)).toBeNull();
  });

  test('the lines, word for word', () => {
    expect(OFF_LINE.replaced).toBe('Replaced by a newer version');
    expect(OFF_LINE.merged).toBe('Merged');
    expect(OFF_LINE.closed).toBe('Closed');
    const at = new Date('2026-12-09T14:05:30Z');
    expect(OFF_LINE.approved('Jagpal', at)).toBe(`Approved by Jagpal, <!date^${Math.floor(at.getTime() / 1000)}^{time}|14:05 UTC>`);
  });

  test('chat.update names thread_ts as its own ts, so the brand bar stays (#1043, #1053)', async () => {
    const slack = fakeSlack();
    const msg = posted(item(), '100.1');
    expect(await takeApproveOff({ channel: CHANNEL, message: msg, line: OFF_LINE.closed, token: 'xoxb', fetchImpl: slack.fetchImpl as never })).toBe(true);
    expect(slack.calls).toHaveLength(1);
    const [call] = slack.calls;
    expect(call.method).toBe('chat.update');
    expect(call.body.ts).toBe('100.1');
    expect(call.body).not.toHaveProperty('thread_ts');
    // brandBar moved the content into one attachment with the bar; no button anywhere.
    expect(call.body.blocks).toEqual([{ type: 'divider' }]);
    const att = (call.body.attachments as { color: string; blocks: unknown[] }[])[0];
    expect(att.color).toBe('#7342FF');
    expect(hasActions(att.blocks)).toBe(false);
    expect(JSON.stringify(att.blocks)).toContain('Closed');
    expect(JSON.stringify(att.blocks)).toContain('waits for your Approve');
  });

  test('decision 6: a failed chat.update logs a notice and never throws', async () => {
    const slack = fakeSlack({ error: 'message_not_found' });
    const logs: string[] = [];
    const log = console.log;
    console.log = (s: string) => logs.push(String(s));
    try {
      expect(await takeApproveOff({ channel: CHANNEL, message: posted(item(), '100.1'), line: OFF_LINE.merged, token: 'xoxb', fetchImpl: slack.fetchImpl as never })).toBe(false);
    } finally {
      console.log = log;
    }
    expect(logs.join('\n')).toMatch(/^::notice::.*#1210.*message_not_found/m);
  });
});

test.describe('which items go stale (decisions 2 and 3)', () => {
  test('merged and closed pull requests lose their buttons with Merged or Closed', () => {
    const history = [posted(item({ number: 1 }), '300.1'), posted(item({ number: 2 }), '200.1'), posted(item({ number: 3 }), '100.1')];
    const plan = staleApproveItems(history, new Map([[1, 'merged'], [2, 'closed'], [3, 'open']] as const));
    expect(plan.map((p) => [p.number, p.line])).toEqual([
      [1, 'Merged'],
      [2, 'Closed'],
    ]);
  });

  test('an older head of a pull request is replaced once a newer head is posted; the newest keeps its button', () => {
    // conversations.history: newest first.
    const newer = posted(item({ approveSha: SHA_B }), '200.1');
    const older = posted(item(), '100.1');
    const plan = staleApproveItems([newer, older], new Map([[1210, 'open']]));
    expect(plan).toEqual([{ ts: '100.1', number: 1210, sha: SHA_A, line: 'Replaced by a newer version', message: older }]);
  });

  test('the newer item counts even once its own button is off', () => {
    const newerOff = posted(item({ approveSha: SHA_B }), '200.1');
    newerOff.attachments = [{ blocks: withoutApprove(newerOff, OFF_LINE.approved('Jagpal', new Date()))!.blocks }];
    const plan = staleApproveItems([newerOff, posted(item(), '100.1')], new Map());
    expect(plan.map((p) => p.ts)).toEqual(['100.1']);
  });

  test('a merged pull request says Merged, not Replaced, on its older items too', () => {
    const plan = staleApproveItems([posted(item({ approveSha: SHA_B }), '200.1'), posted(item(), '100.1')], new Map([[1210, 'merged']]));
    expect(plan.map((p) => [p.ts, p.line])).toEqual([
      ['200.1', 'Merged'],
      ['100.1', 'Merged'],
    ]);
  });

  test('an open pull request posted once keeps its button; an unknown state counts as open', () => {
    expect(staleApproveItems([posted(item(), '100.1')], new Map([[1210, 'open']]))).toEqual([]);
    expect(staleApproveItems([posted(item(), '100.1')], new Map())).toEqual([]);
  });

  test('ts order is numeric, not alphabetical', () => {
    const plan = staleApproveItems([posted(item({ approveSha: SHA_B }), '1000000000.000100'), posted(item(), '999999999.000100')], new Map());
    expect(plan.map((p) => p.sha)).toEqual([SHA_A]);
  });
});

test.describe('the sweep, after a merge and on every dispatcher run (slack-due.ts)', () => {
  test('reads #web-pm once, asks only about pull requests with a live button, and edits each stale item', async () => {
    const history = [posted(item({ number: 5 }), '300.1'), posted(item({ number: 6 }), '200.1'), { ts: '150.1', bot_id: 'B1', text: 'Received' }];
    const slack = fakeSlack({ history });
    const asked: number[] = [];
    const lines = await sweepWebPmButtons({
      channel: CHANNEL,
      token: 'xoxb',
      fetchImpl: slack.fetchImpl as never,
      stateOf: async (n) => {
        asked.push(n);
        return n === 5 ? 'merged' : 'open';
      },
    });
    expect(asked.sort()).toEqual([5, 6]);
    expect(slack.calls.map((c) => [c.method, c.http])).toEqual([
      ['conversations.history', 'GET'],
      ['chat.update', 'POST'],
    ]);
    expect(slack.calls[0].body).toMatchObject({ channel: CHANNEL, include_all_metadata: 'true', limit: '200' });
    expect(slack.calls[1].body.ts).toBe('300.1');
    expect(lines).toEqual(['#web-pm: pull request #5 at aaaaaaa: Approve taken off (Merged)']);
  });

  test('never throws: an unreadable history or pull request is a notice', async () => {
    const broken = async () => ({ status: 200, headers: { get: () => null }, json: async () => ({ ok: false, error: 'not_in_channel' }) }) as unknown as Response;
    const lines = await sweepWebPmButtons({ channel: CHANNEL, token: 'xoxb', fetchImpl: broken as never, stateOf: async () => 'open' });
    expect(lines.join('\n')).toMatch(/::notice::.*not_in_channel/);
    const slack = fakeSlack({ history: [posted(item(), '1.1')] });
    const lines2 = await sweepWebPmButtons({
      channel: CHANNEL,
      token: 'xoxb',
      fetchImpl: slack.fetchImpl as never,
      stateOf: async () => {
        throw new Error('HTTP 502');
      },
    });
    expect(lines2.join('\n')).toMatch(/::notice::.*#1210.*HTTP 502/);
    expect(slack.calls.map((c) => c.method)).toEqual(['conversations.history']);
  });

  test('no token or no channel: nothing is read', async () => {
    const slack = fakeSlack();
    expect(await sweepWebPmButtons({ channel: '', token: 'xoxb', fetchImpl: slack.fetchImpl as never, stateOf: async () => 'open' })).toEqual([]);
    expect(await sweepWebPmButtons({ channel: CHANNEL, token: '', fetchImpl: slack.fetchImpl as never, stateOf: async () => 'open' })).toEqual([]);
    expect(slack.calls).toEqual([]);
  });
});

test.describe('a newer head posted (decision 2)', () => {
  test('replaceOlder takes the buttons off that pull request\'s older heads only', async () => {
    const history = [posted(item({ approveSha: SHA_B }), '300.1'), posted(item(), '200.1'), posted(item({ number: 9 }), '100.1')];
    const slack = fakeSlack({ history });
    const lines = await replaceOlder({ channel: CHANNEL, number: 1210, sha: SHA_B, token: 'xoxb', fetchImpl: slack.fetchImpl as never });
    expect(slack.calls.map((c) => [c.method, c.body.ts])).toEqual([
      ['conversations.history', undefined],
      ['chat.update', '200.1'],
    ]);
    expect(JSON.stringify(slack.calls[1].body)).toContain('Replaced by a newer version');
    expect(lines).toEqual(['#web-pm: pull request #1210 at aaaaaaa: Approve taken off (Replaced by a newer version)']);
  });
});

test.describe('the press recorded (decision 1)', () => {
  test('the pressed item is read by its ts and edited to "Approved by <first name>, <time>"', async () => {
    const msg = posted(item(), '100.1');
    const slack = fakeSlack({ history: [msg] });
    const at = new Date('2026-12-09T14:05:00Z');
    const line = await approvedOff({ channel: CHANNEL, ts: '100.1', number: 1210, sha: SHA_A, name: 'Jagpal', at, token: 'xoxb', fetchImpl: slack.fetchImpl as never });
    expect(slack.calls[0]).toMatchObject({ method: 'conversations.history', body: { channel: CHANNEL, latest: '100.1', oldest: '100.1', inclusive: 'true', limit: '1' } });
    expect(slack.calls[1].method).toBe('chat.update');
    expect(JSON.stringify(slack.calls[1].body)).toContain(OFF_LINE.approved('Jagpal', at));
    expect(line).toMatch(/Approve taken off \(Approved by Jagpal/);
  });

  test('a message that isn\'t this pull request\'s head is left alone', async () => {
    const slack = fakeSlack({ history: [posted(item({ approveSha: SHA_B }), '100.1')] });
    await approvedOff({ channel: CHANNEL, ts: '100.1', number: 1210, sha: SHA_A, name: 'Jagpal', at: new Date(), token: 'xoxb', fetchImpl: slack.fetchImpl as never });
    expect(slack.calls.map((c) => c.method)).toEqual(['conversations.history']);
  });

  test('approvePull takes the button off only once the record is posted, and leaves the approveSha check alone (decision 4)', () => {
    const src = readFileSync('.github/agents/slack-pm-receive.ts', 'utf8');
    const fn = src.slice(src.indexOf('async function approvePull'), src.indexOf('// ---------------------------------------------------------------- Lessons'));
    const record = fn.indexOf('await postRecord(');
    const off = fn.indexOf('approvedOff(');
    expect(record).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(record);
    expect(fn.indexOf('pull.head.sha !== v.sha')).toBeLessThan(record);
  });

  test('every place that posts an Approve item replaces older heads, and slack-due.ts sweeps', () => {
    expect(readFileSync('.github/agents/slack-pm-post.ts', 'utf8')).toContain('replaceOlder(');
    expect(readFileSync('.github/agents/pr-check-apply.ts', 'utf8')).toContain('replaceOlder(');
    expect(readFileSync('.github/agents/slack-due.ts', 'utf8')).toContain('sweepWebPmButtons(');
  });

  test('the Approve button itself is unchanged', () => {
    const m = pmItemMessage(item());
    const actions = m.blocks.find((b) => (b as { type: string }).type === 'actions') as { elements: { action_id: string; value: string }[] };
    expect(actions.elements).toEqual([expect.objectContaining({ action_id: PM_ACTION.approve, value: `1210:${SHA_A}` })]);
  });
});
