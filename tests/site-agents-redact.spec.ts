import { test, expect } from '@playwright/test';
import { redact, redactDeep } from '../.github/agents/redact';
import { redact as summaryRedact } from '../.github/agents/run-summary';
import { slackApi, slackForm } from '../.github/agents/slack';

// #1222 (#1162 decision 6): every post, on GitHub and in Slack, is scrubbed of
// secrets before it leaves the job. Each fake token is built at run time, so
// no token-shaped string sits in this file for a scanner to flag.

const tail = (n: number, c = 'A1b2') => c.repeat(Math.ceil(n / c.length)).slice(0, n);
const TOKENS: Record<string, string> = {
  'GitHub personal token (ghp_)': `ghp_${tail(36)}`,
  'GitHub OAuth token (gho_)': `gho_${tail(36)}`,
  'GitHub App installation token (ghs_)': `ghs_${tail(36)}`,
  'GitHub user-to-server token (ghu_)': `ghu_${tail(36)}`,
  'GitHub refresh token (ghr_)': `ghr_${tail(36)}`,
  'GitHub fine-grained token (github_pat_)': `github_pat_${tail(22)}_${tail(59)}`,
  'Anthropic key (sk-ant-)': `sk-ant-api03-${tail(80)}-${tail(10)}AA`,
  'Slack bot token (xoxb-)': `xoxb-${'1234567890'}-${'1234567890123'}-${tail(24)}`,
  'Slack user token (xoxp-)': `xoxp-${'1234567890'}-${'1234567890'}-${'1234567890123'}-${tail(32)}`,
  'Slack app token (xapp-)': `xapp-1-${'A0123456789'}-${'1234567890123'}-${tail(64, 'a1')}`,
};
const PEM = ['-----BEGIN RSA PRIVATE KEY-----', tail(64), tail(64), tail(20) + '==', '-----END RSA PRIVATE KEY-----'].join('\n');
const SHA = 'a2cb2d5f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b';
const ORDINARY = [
  `Merged ${SHA} into main.`,
  `The short SHA ${SHA.slice(0, 7)} and #1222 stay.`,
  'Read high_scores_table_of_the_week_here and ghost_story_one_two_three.',
  'A Slack token looks like `xoxb-…` and a key like `sk-ant-…`; neither is one.',
  '-----BEGIN CERTIFICATE----- is not a private key.',
  'Use github_pat_ tokens sparingly.',
];

test.describe('redact() catches every token shape (#1222)', () => {
  for (const [what, token] of Object.entries(TOKENS)) {
    test(what, () => {
      const said = redact(`Here it is: ${token} (do not share)`);
      expect(said).toBe('Here it is: [redacted] (do not share)');
      expect(redact(`TOKEN=${token}`)).toBe('TOKEN=[redacted]');
      expect(redact(`line one\n${token}\nline three`)).toBe('line one\n[redacted]\nline three');
    });
  }

  test('a PEM private key, whole or cut off', () => {
    expect(redact(`before\n${PEM}\nafter`)).toBe('before\n[redacted]\nafter');
    const cut = PEM.split('\n').slice(0, 3).join('\n');
    expect(redact(`before\n${cut}`)).toBe('before\n[redacted]');
    expect(redact(`Key: -----BEGIN OPENSSH PRIVATE KEY-----\n${tail(70)}\n-----END OPENSSH PRIVATE KEY-----`)).toBe('Key: [redacted]');
  });

  test('a commit SHA and ordinary text pass unchanged', () => {
    for (const s of ORDINARY) expect(redact(s), s).toBe(s);
  });

  test('run-summary.ts uses the same redact()', () => {
    expect(summaryRedact).toBe(redact);
  });

  test('redactDeep() scrubs every string in an object, and leaves the rest', () => {
    const t = TOKENS['GitHub App installation token (ghs_)'];
    expect(redactDeep({ body: `x ${t}`, n: 3, ok: true, none: null, list: [`${t}`, SHA, { text: t }] })).toEqual({ body: 'x [redacted]', n: 3, ok: true, none: null, list: ['[redacted]', SHA, { text: '[redacted]' }] });
  });
});

test.describe('every post to GitHub is scrubbed (github.ts)', () => {
  test('a comment, a pull request body and a check run summary carrying a token are redacted before they are sent', async () => {
    process.env.GITHUB_REPOSITORY ??= 'o/r';
    process.env.GITHUB_TOKEN ??= 't';
    const sent: { url: string; method: string; body: string | undefined }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url: String(url), method: init.method ?? 'GET', body: init.body as string | undefined });
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const { api, post } = await import('../.github/agents/github');
      const anthropic = TOKENS['Anthropic key (sk-ant-)'];
      const slack = TOKENS['Slack bot token (xoxb-)'];
      await post('/issues/5/comments', { body: `The model said:\n${anthropic}\nand ${slack}. Commit ${SHA}.` });
      await post('/pulls/6', { title: 'Fine', body: `Body\n${PEM}\nend` }, 'PATCH');
      await post('/check-runs', { name: 'Agent review', output: { title: 'ok', summary: `see ${TOKENS['GitHub personal token (ghp_)']}` } });
      await api('/issues/7/comments', { method: 'POST', body: JSON.stringify({ body: `raw ${TOKENS['Slack app token (xapp-)']}` }) });
      await api('/issues/8/comments', { method: 'POST', body: `not json ${TOKENS['GitHub OAuth token (gho_)']}` });
      const bodies = sent.map((s) => s.body ?? '');
      expect(JSON.parse(bodies[0])).toEqual({ body: `The model said:\n[redacted]\nand [redacted]. Commit ${SHA}.` });
      expect(JSON.parse(bodies[1])).toEqual({ title: 'Fine', body: 'Body\n[redacted]\nend' });
      expect(JSON.parse(bodies[2])).toEqual({ name: 'Agent review', output: { title: 'ok', summary: 'see [redacted]' } });
      expect(JSON.parse(bodies[3])).toEqual({ body: 'raw [redacted]' });
      expect(bodies[4]).toBe('not json [redacted]');
      for (const b of bodies) for (const t of Object.values(TOKENS)) expect(b).not.toContain(t);
    } finally {
      globalThis.fetch = real;
    }
  });

  test('ordinary text and a commit SHA reach GitHub unchanged', async () => {
    process.env.GITHUB_REPOSITORY ??= 'o/r';
    process.env.GITHUB_TOKEN ??= 't';
    const sent: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
      sent.push(String(init.body));
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const { post } = await import('../.github/agents/github');
      const body = { body: ORDINARY.join('\n'), sha: SHA, labels: ['needs-human'] };
      await post('/issues/9/comments', body);
      expect(JSON.parse(sent[0])).toEqual(body);
    } finally {
      globalThis.fetch = real;
    }
  });
});

test.describe("chesamel-records' own posts are scrubbed (slack-records.ts)", () => {
  type Sent = { url: string; body: string };
  const fake = (sent: Sent[]) =>
    (async (url: string, init: RequestInit) => {
      sent.push({ url, body: String(init.body) });
      return new Response(JSON.stringify({ number: 42 }), { status: 201, headers: { 'content-type': 'application/json' } });
    }) as never;
  const RUN = 'https://github.com/o/r/actions/runs/1';

  test("a Requester's Needs changes reply carrying a token is redacted, its markers kept", async () => {
    const { postRecord } = await import('../.github/agents/slack-records');
    const sent: Sent[] = [];
    const t = TOKENS['GitHub personal token (ghp_)'];
    const record = `<!-- slack-needs-changes: ${SHA} -->\nThe Requester replied:\n> use ${t} and ${TOKENS['Slack bot token (xoxb-)']}`;
    await postRecord(7, record, { user: 'U0123ABC', action: null }, { token: 'x', repo: 'o/r', run: RUN, fetch: fake(sent) });
    const body = JSON.parse(sent[0].body).body as string;
    expect(body.split('\n')[0]).toBe(`<!-- slack-needs-changes: ${SHA} -->`);
    expect(body).toContain('> use [redacted] and [redacted]');
    expect(body.trimEnd().split('\n').at(-1)).toBe(`<!-- slack-record-by: run ${RUN} user U0123ABC action none -->`);
    for (const tok of Object.values(TOKENS)) expect(sent[0].body).not.toContain(tok);
  });

  test("a Slack request's issue carrying a token is redacted, and ordinary words pass unchanged", async () => {
    const { openRequest } = await import('../.github/agents/slack-records');
    const { requestBody, parseRequest } = await import('../.github/agents/slack-intake');
    const k = TOKENS['Anthropic key (sk-ant-)'];
    const rec = { channel: 'C0123ABC', thread: '1700000000.000100', user: 'U0123ABC', name: 'Sam', files: [], first: { channel: 'C0123ABC', thread: '1700000000.000100' } };
    const channels = [{ id: 'C0123ABC', name: 'web-requests' }] as never;
    const sent: Sent[] = [];
    await openRequest(`Slack request: key ${k}`, requestBody({ ...rec, words: `Please add this key: ${k}` }, channels), { token: 'x', repo: 'o/r', fetch: fake(sent) });
    const issue = JSON.parse(sent[0].body);
    expect(issue.title).toBe('Slack request: key [redacted]');
    expect(parseRequest(issue.body)?.words).toBe('Please add this key: [redacted]');
    expect(issue.labels).toEqual(['slack-request']);
    expect(sent[0].body).not.toContain(k);

    const plain = requestBody({ ...rec, words: ORDINARY.join('\n') }, channels);
    await openRequest('Slack request: plain', plain, { token: 'x', repo: 'o/r', fetch: fake(sent) });
    expect(JSON.parse(sent[1].body).body).toBe(plain);
  });

  test('an undo ticket copying a pull request title that carries a token is redacted, its marker kept', async () => {
    const { openUndoTicket } = await import('../.github/agents/slack-records');
    const { undoTicket } = await import('../.github/agents/slack-undo');
    const { undoOf } = await import('../.github/agents/slack-undo-mark');
    const t = TOKENS['GitHub App installation token (ghs_)'];
    const u = undoTicket({ pr: 12, sha: SHA, thread: '1700000000.000100', title: `Add the key ${t}`, ticket: 11, request: null, by: 'Sam' });
    const sent: Sent[] = [];
    await openUndoTicket({ ...u, labels: ['role:developer'] }, { user: 'U0123ABC', action: null }, { token: 'x', repo: 'o/r', run: RUN, fetch: fake(sent) });
    const issue = JSON.parse(sent[0].body);
    expect(issue.title).toContain('[redacted]');
    expect(undoOf(issue.body)).toEqual({ pr: 12, sha: SHA, thread: '1700000000.000100' });
    expect(issue.labels).toEqual(['role:developer']);
    expect(sent[0].body).not.toContain(t);
  });
});

test.describe('every post to Slack is scrubbed (slack.ts)', () => {
  type Call = { url: string; body: string };
  const fake = (calls: Call[]) =>
    (async (url: string, init: { body?: unknown }) => {
      calls.push({ url, body: String(init.body) });
      return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ ok: true, ts: '1.1', permalink: 'p' }) };
    }) as never;

  test('a thread reply, a top-level message (with its brand bar), an update and a form call carrying a token are redacted', async () => {
    const calls: Call[] = [];
    const t = TOKENS['Slack bot token (xoxb-)'];
    const k = TOKENS['Anthropic key (sk-ant-)'];
    await slackApi('chat.postMessage', { channel: 'C1', thread_ts: '1.0', text: `reply ${t}` }, 'xoxb-real', fake(calls));
    await slackApi('chat.postMessage', { channel: 'C1', text: `top ${k}` }, 'xoxb-real', fake(calls));
    await slackApi('chat.update', { channel: 'C1', ts: '2.0', text: 'edit', blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `block ${TOKENS['GitHub App installation token (ghs_)']}` } }] }, 'xoxb-real', fake(calls)); // slack-update: reply
    await slackForm('files.completeUploadExternal', { files: JSON.stringify([{ id: 'F1', title: `shot ${TOKENS['GitHub personal token (ghp_)']}` }]), channel_id: 'C1' }, 'xoxb-real', fake(calls));
    expect(JSON.parse(calls[0].body).text).toBe('reply [redacted]');
    const top = JSON.parse(calls[1].body);
    expect(top.text).toBe('top [redacted]');
    expect(top.attachments[0].blocks[0].text.text).toBe('top [redacted]');
    expect(JSON.parse(calls[2].body).blocks[0].text.text).toBe('block [redacted]');
    expect(JSON.parse(new URLSearchParams(calls[3].body).get('files') ?? '')[0].title).toBe('shot [redacted]');
    for (const c of calls) for (const tok of Object.values(TOKENS)) expect(c.body).not.toContain(tok);
  });

  test('ordinary text and a commit SHA reach Slack unchanged', async () => {
    const calls: Call[] = [];
    const text = ORDINARY.join('\n');
    await slackApi('chat.postMessage', { channel: 'C1', thread_ts: '1.0', text }, 'xoxb-real', fake(calls));
    expect(JSON.parse(calls[0].body)).toEqual({ channel: 'C1', thread_ts: '1.0', text });
  });
});
