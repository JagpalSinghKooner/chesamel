// #1043 (the Project Manager's answer, option A): the bot's top-level Slack
// posts carry Chesamel's Indigo #7342FF side bar, done once in
// .github/agents/slack.ts. Top-level `text` stays (notifications and screen
// readers read it), the only top-level block is one divider (so `text` isn't
// shown as well), and the message's content and buttons go in one attachment
// with the colour. Thread replies stay plain.

import { expect, test } from '@playwright/test';
import { BRAND_BAR, brandBar, postToSlack, slackApi } from '../.github/agents/slack.ts';
import { classifyAction } from '../worker/src/relay.ts';

const CHANNEL = 'C0CQEP3738U';

function recorder() {
  const calls: { url: string; body: Record<string, any> }[] = [];
  const fake = async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { status: 200, headers: { get: () => null }, json: async () => ({ ok: true, ts: '9.9' }) };
  };
  return { calls, fake };
}

const buttons = [
  { type: 'section', text: { type: 'mrkdwn', text: '*Request Summary 1*\n• Change the hero' } },
  { type: 'actions', elements: [{ type: 'button', action_id: 'summary_confirm', value: '1', text: { type: 'plain_text', text: 'Confirm' } }] },
];

test.describe('the Indigo brand bar on top-level posts (#1043)', () => {
  test('decision 3: the colour is Indigo #7342FF and only that', () => {
    expect(BRAND_BAR).toBe('#7342FF');
  });

  test('decisions 1 and 4: a top-level post keeps its text, shows one divider, and its words sit once inside the Indigo attachment', async () => {
    const { calls, fake } = recorder();
    expect(await postToSlack({ channel: CHANNEL, text: "It's live: <https://example.com|the page>" }, 'xoxb-1', fake)).toBe('9.9');
    const body = calls[0].body;
    expect(calls[0].url).toBe('https://slack.com/api/chat.postMessage');
    expect(body.text).toBe("It's live: <https://example.com|the page>");
    expect(body.blocks).toEqual([{ type: 'divider' }]);
    expect(body.attachments).toEqual([
      { color: '#7342FF', blocks: [{ type: 'section', text: { type: 'mrkdwn', text: "It's live: <https://example.com|the page>" } }] },
    ]);
    // Read once: the words appear in one rendered place, the attachment; top-level `text` isn't rendered beside blocks.
    const rendered = JSON.stringify([body.blocks, body.attachments]);
    expect(rendered.split("It's live").length - 1).toBe(1);
    expect(body.unfurl_links).toBe(false);
  });

  test('decision 1: a thread reply stays plain', async () => {
    const { calls, fake } = recorder();
    await postToSlack({ channel: CHANNEL, text: 'Received', thread: '1.2' }, 'xoxb-1', fake);
    await postToSlack({ channel: CHANNEL, text: 'Pick one', thread: '1.2', blocks: buttons }, 'xoxb-1', fake);
    expect(calls[0].body).toEqual({ channel: CHANNEL, text: 'Received', thread_ts: '1.2', unfurl_links: false, unfurl_media: false });
    expect(calls[1].body.blocks).toEqual(buttons);
    for (const c of calls) expect(c.body.attachments).toBeUndefined();
  });

  test('decision 2: buttons (blocks) move into the attachment unchanged, metadata stays top-level', async () => {
    const { calls, fake } = recorder();
    const metadata = { event_type: 'pm_item', event_payload: { kind: 'approval' } };
    await postToSlack({ channel: CHANNEL, text: 'Request Summary 1', blocks: buttons, metadata }, 'xoxb-1', fake);
    const body = calls[0].body;
    expect(body.text).toBe('Request Summary 1');
    expect(body.blocks).toEqual([{ type: 'divider' }]);
    expect(body.attachments).toEqual([{ color: '#7342FF', blocks: buttons }]);
    expect(body.metadata).toEqual(metadata);
  });

  test('decision 2: every top-level chat.postMessage through slackApi gets it, other methods do not', async () => {
    const { calls, fake } = recorder();
    await slackApi('chat.postMessage', { channel: CHANNEL, text: 'Hello' }, 'xoxb-1', fake);
    await slackApi('chat.postEphemeral', { channel: CHANNEL, user: 'U1', text: 'Only you' }, 'xoxb-1', fake);
    await slackApi('reactions.add', { channel: CHANNEL, timestamp: '1.2', name: 'eyes' }, 'xoxb-1', fake);
    expect(calls[0].body.attachments[0].color).toBe('#7342FF');
    expect(calls[1].body).toEqual({ channel: CHANNEL, user: 'U1', text: 'Only you' });
    expect(calls[2].body).toEqual({ channel: CHANNEL, timestamp: '1.2', name: 'eyes' });
  });

  test('decision 4: text over 3,000 characters is split into several sections, each within the limit, and reads once in order', () => {
    const line = `${'word '.repeat(19)}<https://example.com/a-long-link|a link with spaces>`;
    const text = Array.from({ length: 60 }, (_, i) => `${i} ${line}`).join('\n') + '\n' + 'x'.repeat(3500);
    expect(text.length).toBeGreaterThan(9000);
    const body = brandBar('chat.postMessage', { channel: CHANNEL, text });
    const sections = body.attachments[0].blocks as { type: string; text: { type: string; text: string } }[];
    expect(sections.length).toBeGreaterThan(3);
    for (const s of sections) {
      expect(s.type).toBe('section');
      expect(s.text.type).toBe('mrkdwn');
      expect(s.text.text.length).toBeGreaterThan(0);
      expect(s.text.text.length).toBeLessThanOrEqual(3000);
      // No link is cut in half.
      expect((s.text.text.match(/</g) ?? []).length).toBe((s.text.text.match(/>/g) ?? []).length);
    }
    expect(sections.map((s) => s.text.text).join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
    expect(body.text).toBe(text);
  });

  test('a hard cut with no line break or space never splits an emoji in two', () => {
    const text = 'a'.repeat(2999) + '😀' + 'b'.repeat(10);
    const parts = (brandBar('chat.postMessage', { channel: CHANNEL, text }).attachments[0].blocks as { text: { text: string } }[]).map((s) => s.text.text);
    expect(parts).toEqual(['a'.repeat(2999), '😀' + 'b'.repeat(10)]);
  });

  test('a message over Slack\'s 50-block limit, or with no words, is left plain rather than refused', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ type: 'section', text: { type: 'mrkdwn', text: `${i}` } }));
    expect(brandBar('chat.postMessage', { channel: CHANNEL, text: 'x', blocks: many })).toEqual({ channel: CHANNEL, text: 'x', blocks: many });
    expect(brandBar('chat.postMessage', { channel: CHANNEL, text: '' })).toEqual({ channel: CHANNEL, text: '' });
    const almost = many.slice(0, 49);
    expect(brandBar('chat.postMessage', { channel: CHANNEL, text: 'x', blocks: almost }).attachments[0].blocks).toHaveLength(49);
  });

  test('decision 5: a chat.update of a top-level message (thread_ts its own ts) keeps the bar, its buttons included or taken off', async () => {
    const { calls, fake } = recorder();
    await slackApi('chat.update', { channel: CHANNEL, ts: '5.5', thread_ts: '5.5', text: 'Approved', blocks: buttons.slice(0, 1) }, 'xoxb-1', fake);
    await slackApi('chat.update', { channel: CHANNEL, ts: '5.5', thread_ts: '5.5', text: 'Approved' }, 'xoxb-1', fake);
    for (const c of calls) {
      expect(c.url).toBe('https://slack.com/api/chat.update');
      expect(c.body.thread_ts).toBeUndefined();
      expect(c.body.text).toBe('Approved');
      expect(c.body.blocks).toEqual([{ type: 'divider' }]);
      expect(c.body.attachments).toHaveLength(1);
      expect(c.body.attachments[0].color).toBe('#7342FF');
    }
    expect(calls[0].body.attachments[0].blocks).toEqual(buttons.slice(0, 1));
    expect(calls[1].body.attachments[0].blocks).toEqual([{ type: 'section', text: { type: 'mrkdwn', text: 'Approved' } }]);
  });

  test('decision 1: a chat.update of a thread reply, or one that doesn\'t say where the message is, stays plain', async () => {
    const { calls, fake } = recorder();
    await slackApi('chat.update', { channel: CHANNEL, ts: '6.6', thread_ts: '5.5', text: 'Summary', blocks: buttons.slice(0, 1) }, 'xoxb-1', fake);
    await slackApi('chat.update', { channel: CHANNEL, ts: '6.6', text: 'Summary', blocks: buttons.slice(0, 1) }, 'xoxb-1', fake);
    expect(calls[0].body).toEqual({ channel: CHANNEL, ts: '6.6', text: 'Summary', blocks: buttons.slice(0, 1) });
    expect(calls[1].body).toEqual({ channel: CHANNEL, ts: '6.6', text: 'Summary', blocks: buttons.slice(0, 1) });
  });

  test('button presses from inside the attachment still reach GitHub (container.type message_attachment)', () => {
    // As Slack sends a press on a button inside a message attachment: the container names the attachment,
    // and the message's blocks sit under message.attachments[0].blocks. The relay reads none of the blocks.
    const press = {
      type: 'block_actions',
      trigger_id: 't1',
      user: { id: 'U0CQALB9XJM' },
      channel: { id: CHANNEL },
      container: { type: 'message_attachment', message_ts: '5.5', attachment_id: 1, channel_id: CHANNEL, is_ephemeral: false, is_app_unfurl: false },
      message: { ts: '5.5', text: 'Request Summary 1', blocks: [{ type: 'divider' }], attachments: [{ id: 1, color: '7342FF', blocks: buttons }] },
      actions: [{ action_id: 'summary_confirm', value: '1', block_id: 'b1', type: 'button' }],
    };
    expect(classifyAction(press)).toEqual({
      do: 'take',
      channel: CHANNEL,
      thread: '5.5',
      ts: '5.5',
      user: 'U0CQALB9XJM',
      text: 'Request Summary 1',
      files: [],
      reply: true,
      action: { id: 'summary_confirm', value: '1' },
    });
    // A press with only the container (no channel or message objects) still finds its message.
    const bare = { type: 'block_actions', user: { id: 'U1' }, container: press.container, actions: press.actions };
    expect(classifyAction(bare)).toMatchObject({ do: 'take', channel: CHANNEL, ts: '5.5', thread: '5.5', action: { id: 'summary_confirm', value: '1' } });
  });
});
