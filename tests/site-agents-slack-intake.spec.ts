// #920 (part (a) of #18; ADR-0016 decisions 2, 7, 8, 9 and 11): Slack intake.
// The record and its marker check, the routing order, the not-a-request close
// and the move, from the pure rules in .github/agents/slack-intake.ts, the
// Coordinator's `intake` mode in coordinator-rules.ts, and the workflows by
// their YAML.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import {
  NOT_A_REQUEST,
  STRICTEST_FIRST,
  WHY_MAX,
  filesFailedText,
  intakePlan,
  intakeProblems,
  listedRequester,
  movedText,
  parseChannels,
  parsePeople,
  parseRequest,
  repostText,
  requestBody,
  requestTitle,
  route,
  sameMessage,
  slackStep,
  strictest,
  whyText,
  type RequestRecord,
} from '../.github/agents/slack-intake.ts';
import { copyFiles } from '../.github/agents/slack.ts';
import { coordinatorMode, parseOutput, coordinatorTools } from '../.github/agents/coordinator-rules.ts';
import { BOT, PROJECT_MANAGER, SLACK_REQUEST, SLACK_REQUEST_AUTHOR } from '../.github/agents/engine.ts';
import { closeMerged, duplicateSkip, gateSkip, type IssueFacts } from '../.github/agents/watch-rules.ts';
import { WAITING_WORKFLOWS } from '../.github/agents/usage-limit.ts';
import { JOBS } from '../.github/agents/apps.ts';

/** #921: a request carries one next step; these tests are about routing, so a one-line Request Summary. */
const NEXT = { requestSummary: [{ page: 'Home page', change: 'The hero heading changes.', same: 'Everything else.' }] };

const CHANNELS = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const PEOPLE = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const id = (name: string) => CHANNELS.find((c) => c.name === name)!.id;
const PM_SLACK = 'U0CQALB9XJM';
/** A plain why, as the Coordinator gives it for a request (decision 8). */
const WHY = 'Making the hero blue is a design change, and design changes are handled in #web-design, so it carries on there.';

/** copyFiles against a fake Slack: F0GOOD1 is hero.png; anything else isn't found. */
async function copyFilesForTest(files: string[], to: { channel: string; thread: string }) {
  const calls: { url: string; headers: Record<string, string>; body?: string | Uint8Array }[] = [];
  const fake = async (url: string, init: { method: string; headers: Record<string, string>; body?: string | Uint8Array }) => {
    calls.push({ url, headers: init.headers, body: init.body });
    const form = typeof init.body === 'string' ? new URLSearchParams(init.body) : null;
    if (url.endsWith('/files.info'))
      return form?.get('file') === 'F0GOOD1'
        ? Response.json({ ok: true, file: { name: 'hero.png', title: 'hero.png', url_private_download: 'https://files.slack.com/download/hero.png' } })
        : Response.json({ ok: false, error: 'file_not_found' });
    if (url === 'https://files.slack.com/download/hero.png') return new Response(new Uint8Array([1, 2, 3]));
    if (url.endsWith('/files.getUploadURLExternal')) return Response.json({ ok: true, upload_url: 'https://files.slack.com/upload/v1/abc', file_id: 'F0NEW01' });
    if (url === 'https://files.slack.com/upload/v1/abc') return new Response('OK - 3');
    if (url.endsWith('/files.completeUploadExternal')) return Response.json({ ok: true, files: [{ id: 'F0NEW01' }] });
    return new Response('not found', { status: 404 });
  };
  const result = await copyFiles(files, to, 'xoxb-test', fake);
  return { result, calls };
}

const record = (over: Partial<RequestRecord> = {}): RequestRecord => ({
  channel: id('web-content'),
  thread: '1765100000.000100',
  user: PM_SLACK,
  name: 'Jagpal',
  files: [],
  first: { channel: id('web-content'), thread: '1765100000.000100' },
  words: 'Please change the hero heading on the home page',
  ...over,
});

test.describe('the Request Channels (#920, from #862)', () => {
  test('channels.json holds the five Request Channels, #web-pm and (#1297) the self-test channel, with their Slack IDs', () => {
    const byName = Object.fromEntries(CHANNELS.map((c) => [c.name, [c.id, c.kind]]));
    expect(byName).toEqual({
      'web-design': ['C0CR5BYKEJU', 'request'],
      'web-seo': ['C0CQ4Q1K50T', 'request'],
      'web-blog': ['C0CQCTQ2BH7', 'request'],
      'web-content': ['C0CQ4QMMGR1', 'request'],
      'web-fixes': ['C0CQEP3738U', 'request'],
      'web-pm': ['C0CQ4R2MXMZ', 'project-manager'],
      'web-selftest': ['C0CS23QLDHS', 'test'],
    });
  });

  test('a malformed channels list is refused', () => {
    const json = (channels: unknown[]) => JSON.stringify({ channels });
    const good = CHANNELS.map((c) => ({ ...c }));
    expect(() => parseChannels('{}')).toThrow(/no channels list/);
    expect(() => parseChannels(json(good.filter((c) => c.name !== 'web-seo')))).toThrow(/#web-seo must be listed once/);
    expect(() => parseChannels(json([...good, { name: 'web-other', id: 'C0OTHER1', kind: 'request', for: 'x' }]))).toThrow(/isn't a Request Channel/);
    expect(() => parseChannels(json(good.map((c) => (c.name === 'web-blog' ? { ...c, id: '#web-blog' } : c))))).toThrow(/channel ID/);
    expect(() => parseChannels(json(good.map((c) => (c.name === 'web-pm' ? { ...c, id: id('web-seo') } : c))))).toThrow(/listed twice/);
  });

  test('#web-pm is not a Request Channel: a new message there keeps "Received"; a reply or a button is only recorded', () => {
    const p = (channel: string, reply = false, action?: { id: string; value: string }) => ({ slack: { channel, reply, action } });
    for (const name of STRICTEST_FIRST) expect(slackStep(p(id(name)), CHANNELS), name).toBe('intake');
    expect(slackStep(p(id('web-pm')), CHANNELS)).toBe('received');
    expect(slackStep(p('C0UNKNOWN1'), CHANNELS)).toBe('received');
    expect(slackStep(p(id('web-content'), true), CHANNELS)).toBe('record');
    expect(slackStep(p(id('web-content'), true, { id: 'confirm', value: '1' }), CHANNELS)).toBe('record');
  });
});

test.describe('the routing order (#920, ADR-0016 decision 9)', () => {
  test('strictest first: design, seo, blog, content, fixes', () => {
    expect(STRICTEST_FIRST).toEqual(['web-design', 'web-seo', 'web-blog', 'web-content', 'web-fixes']);
    expect(strictest(['web-fixes', 'web-content'])).toBe('web-content');
    expect(strictest(['web-content', 'web-design'])).toBe('web-design');
    expect(strictest(['web-blog', 'web-seo', 'web-fixes'])).toBe('web-seo');
    expect(strictest(['web-fixes'])).toBe('web-fixes');
    expect(strictest([])).toBeNull();
  });

  test('a request already in its strictest part\'s channel is taken in there', () => {
    expect(route(id('web-content'), ['web-content'], CHANNELS)).toMatchObject({ do: 'take', to: { name: 'web-content' } });
    expect(route(id('web-design'), ['web-content', 'web-design'], CHANNELS)).toMatchObject({ do: 'take', to: { name: 'web-design' } });
  });

  test('a request spanning channels is one request in the strictest, moved there from anywhere else', () => {
    expect(route(id('web-content'), ['web-content', 'web-design'], CHANNELS)).toMatchObject({ do: 'move', to: { name: 'web-design', id: 'C0CR5BYKEJU' } });
    expect(route(id('web-fixes'), ['web-seo'], CHANNELS)).toMatchObject({ do: 'move', to: { name: 'web-seo' } });
    expect(() => route(id('web-fixes'), [], CHANNELS)).toThrow(/at least one/);
  });
});

test.describe('the record and its marker (#920, Q1 on #18)', () => {
  test('the body carries the marker, the first name, the channel and the words, and reads back exactly', () => {
    const r = record({ files: ['F0FILE1'], words: 'Line one\n\nA ``` fence and --> and <b>' });
    const body = requestBody(r, CHANNELS);
    expect(body).toMatch(/^<!-- slack-request: \{.*\} -->\n/);
    expect(body.split('\n')[0]).not.toContain('-->"');
    expect(body).toContain('Jagpal posted this in #web-content');
    expect(body).toContain('````text\nLine one\n\nA ``` fence and --> and <b>\n````');
    expect(parseRequest(body)).toEqual(r);
  });

  test('a moved record names both channels and keeps where it was first posted', () => {
    const r = record({ channel: id('web-design'), thread: '1765100999.000200' });
    const body = requestBody(r, CHANNELS);
    expect(body).toContain('posted this in #web-content; it was moved to #web-design');
    expect(parseRequest(body)).toEqual(r);
  });

  test('the title names the first name and the start of the words', () => {
    expect(requestTitle(record())).toBe('Slack request from Jagpal: Please change the hero heading on the home page');
    expect(requestTitle(record({ words: 'x'.repeat(200) })).length).toBeLessThan(110);
  });

  test('a body without a sound marker is no record', () => {
    const body = requestBody(record(), CHANNELS);
    expect(parseRequest(null)).toBeNull();
    expect(parseRequest('Please change the footer')).toBeNull();
    expect(parseRequest(body.replace('"user":"U0CQALB9XJM"', '"user":"JagpalSinghKooner"'))).toBeNull();
    expect(parseRequest(body.replace(/^<!-- slack-request: \{/, '<!-- slack-request: {bad'))).toBeNull();
  });

  test('the same Slack message never opens a second record', () => {
    const r = record();
    expect(sameMessage(r, r.first.channel, r.first.thread)).toBe(true);
    expect(sameMessage(r, r.first.channel, '1765100000.000999')).toBe(false);
    // moved: still matched by where it was first posted
    expect(sameMessage({ ...r, channel: id('web-design'), thread: '1765100999.000200' }, r.first.channel, r.first.thread)).toBe(true);
    expect(sameMessage(null, r.first.channel, r.first.thread)).toBe(false);
  });
});

test.describe('the marker check: who starts the Coordinator (#920, Q1 on #18)', () => {
  const issue = (over: Partial<{ author: string; labels: string[]; body: string | null }> = {}) => ({ author: SLACK_REQUEST_AUTHOR, labels: [SLACK_REQUEST], body: requestBody(record(), CHANNELS), ...over });
  const mode = (over: Parameters<typeof issue>[0] = {}, open = true) => {
    const i = issue(over);
    return coordinatorMode({ author: i.author, labels: i.labels, open, slackRequester: !!listedRequester(i, PEOPLE, SLACK_REQUEST_AUTHOR) }, []);
  };

  test("chesamel-records' slack-request for someone in people.json starts intake (#1247)", () => {
    expect(listedRequester(issue(), PEOPLE, SLACK_REQUEST_AUTHOR)).toEqual({ slack: PM_SLACK, name: 'Jagpal', kind: 'Project Manager' });
    expect(mode()).toBe('intake');
  });

  test('anyone else\'s issue, chesamel-bot\'s included (#1247), an unlisted Slack user, no label, no marker or a closed issue starts nothing', () => {
    expect(mode({ author: BOT })).toBeNull();
    expect(mode({ author: PROJECT_MANAGER })).toBeNull();
    expect(mode({ author: 'someone-else' })).toBeNull();
    expect(mode({ body: requestBody(record({ user: 'U0STRANGER1' }), CHANNELS) })).toBeNull();
    expect(mode({ labels: [] })).toBeNull();
    expect(mode({ body: 'Please change the footer' })).toBeNull();
    expect(mode({}, false)).toBeNull();
    // the flag alone never starts it: the label and the author count too
    expect(coordinatorMode({ author: PROJECT_MANAGER, labels: [SLACK_REQUEST], open: true, slackRequester: true }, [])).toBeNull();
  });

  test("the Project Manager's change-request still splits, and a split slack-request is checked like any split parent", () => {
    expect(coordinatorMode({ author: PROJECT_MANAGER, labels: ['change-request'], open: true }, [])).toBe('split');
    expect(coordinatorMode({ author: SLACK_REQUEST_AUTHOR, labels: [SLACK_REQUEST], open: false, slackRequester: true }, [{ open: false }])).toBe('check');
    expect(coordinatorMode({ author: SLACK_REQUEST_AUTHOR, labels: [SLACK_REQUEST], open: true, slackRequester: true }, [{ open: true }])).toBeNull();
  });
});

test.describe("the Coordinator's intake answer (#920)", () => {
  const answer = (intake: unknown, action = 'intake', tickets: unknown[] = []) => JSON.stringify({ action, summary: 'Asks to change the hero heading.', tickets, intake });

  test('mode intake takes only action intake, with its judgement and no tickets', () => {
    expect(parseOutput(answer({ request: true, channels: ['web-content'], why: WHY, ...NEXT }), 'intake', [])).toMatchObject({ ok: true, output: { intake: { request: true, why: WHY } } });
    expect(parseOutput(answer({ request: false, channels: [] }), 'intake', [])).toMatchObject({ ok: true });
    expect(parseOutput(answer(undefined), 'intake', [])).toMatchObject({ ok: false });
    expect(parseOutput(JSON.stringify({ action: 'ask', summary: 'Which page?', tickets: [] }), 'intake', [])).toMatchObject({ ok: false });
    expect(parseOutput(JSON.stringify({ action: 'split', summary: 's', tickets: [], intake: { request: true, channels: ['web-content'] } }), 'split', [])).toMatchObject({ ok: false });
  });

  test('a request names at least one Request Channel; not a request names none', () => {
    expect(intakeProblems({ request: true, channels: [], why: WHY, ...NEXT })).toEqual(['a request names the Request Channel of each of its parts']);
    expect(intakeProblems({ request: false, channels: ['web-content'] })).toEqual(['not a request: intake.channels must be empty']);
    expect(intakeProblems({ request: true, channels: ['web-pm'], why: WHY, ...NEXT })[0]).toMatch(/isn't a Request Channel/);
    expect(intakeProblems({ request: true, channels: ['web-seo', 'web-seo'], why: WHY, ...NEXT })[0]).toMatch(/listed twice/);
    expect(intakeProblems({ request: 'yes', channels: [] })[0]).toMatch(/true or false/);
    expect(intakeProblems({ request: true, channels: ['web-seo'], why: WHY, ...NEXT, extra: 1 })[0]).toMatch(/unknown fields/);
  });

  test('a request says why in plain words (decision 8); not a request has no why, its one reply is fixed', () => {
    expect(intakeProblems({ request: true, channels: ['web-design'], why: WHY, ...NEXT })).toEqual([]);
    expect(intakeProblems({ request: true, channels: ['web-design'], ...NEXT })).toEqual(['a request says why, in plain words, in intake.why']);
    expect(intakeProblems({ request: true, channels: ['web-design'], why: '  ', ...NEXT })).toEqual(['a request says why, in plain words, in intake.why']);
    expect(intakeProblems({ request: true, channels: ['web-design'], why: 'x'.repeat(WHY_MAX + 1), ...NEXT })).toEqual([`intake.why is over ${WHY_MAX} characters`]);
    expect(intakeProblems({ request: false, channels: [], why: WHY })).toEqual(['not a request: no intake.why (its one reply is fixed, decision 11)']);
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    expect(schema.properties.intake.properties.why).toEqual({ type: 'string', minLength: 1, maxLength: WHY_MAX });
  });

  test('the schema the model gets allows intake with the five channels', () => {
    const schema = JSON.parse(readFileSync('.github/agents/coordinator-output.schema.json', 'utf8'));
    expect(schema.properties.action.enum).toContain('intake');
    expect(schema.properties.intake.properties.channels.items.enum).toEqual([...STRICTEST_FIRST]);
    // coordinator-tools.ts drops only the top-level $comment and refuses a single quote in the rest.
    const { $comment: _, ...sent } = schema;
    expect(JSON.stringify(sent)).not.toContain("'");
  });

  test('intake reads only, as a split does', () => {
    expect(coordinatorTools('intake')).toEqual(coordinatorTools('split'));
  });
});

test.describe('what the apply step does (#920, ADR-0016 decisions 8 and 11)', () => {
  test('not a request: the one reply in its thread, then the issue closes as not planned', () => {
    const r = record();
    expect(NOT_A_REQUEST).toBe('This channel is for website requests, nothing started');
    expect(intakePlan(r, { request: false, channels: [] }, CHANNELS)).toEqual({
      do: 'close',
      reply: { channel: r.channel, thread: r.thread, text: NOT_A_REQUEST },
      stateReason: 'not_planned',
    });
  });

  test('a request in its strictest channel gets why it stays there in its thread, no "Received" (#921)', () => {
    const r = record();
    const why = 'Changing the words on a page is a content change, so it stays in #web-content.';
    expect(intakePlan(r, { request: true, channels: ['web-content', 'web-fixes'], why, ...NEXT }, CHANNELS)).toMatchObject({
      do: 'take',
      reply: { channel: r.channel, thread: r.thread, text: why },
    });
  });

  test('a misplaced request is reposted in the strictest channel with the first name and the words quoted, attachments included, and its new thread says why', () => {
    const r = record({ files: ['F0FILE1'], words: 'Make the hero blue\n\nand change its words' });
    const plan = intakePlan(r, { request: true, channels: ['web-content', 'web-design'], why: WHY, ...NEXT }, CHANNELS);
    expect(plan).toEqual({
      do: 'move',
      from: CHANNELS.find((c) => c.name === 'web-content'),
      to: CHANNELS.find((c) => c.name === 'web-design'),
      repost: { channel: 'C0CR5BYKEJU', text: 'From Jagpal in #web-content:\n> Make the hero blue\n>\n> and change its words' },
      files: ['F0FILE1'],
      why: WHY,
      oldThread: { channel: r.channel, thread: r.thread },
    });
  });

  test("the why is one line with mentions quieted, and a request without one isn't planned", () => {
    expect(whyText('Hi <@U0CQALB9XJM> and <!here>,\n  see @channel & co')).toBe('Hi &lt;@⁠U0CQALB9XJM&gt; and &lt;!here&gt;, see @⁠channel &amp; co');
    expect(() => intakePlan(record(), { request: true, channels: ['web-content'] }, CHANNELS)).toThrow(/why/);
  });

  test('the apply step posts the why in the new thread before the old thread\'s "Moved to …", which stays word for word', () => {
    const src = readFileSync('.github/agents/coordinator-apply.ts', 'utf8');
    const whyAt = src.indexOf('text: plan.why }');
    const movedAt = src.indexOf('text: movedText(plan.to.name');
    expect(whyAt).toBeGreaterThan(0);
    expect(src.slice(src.lastIndexOf('\n', whyAt), whyAt)).toContain('channel: plan.to.id, thread: ts');
    expect(movedAt).toBeGreaterThan(whyAt);
  });

  test('the old thread links to the new one: "Moved to #web-design, carry on there"', () => {
    expect(movedText('web-design', 'https://example.slack.com/archives/C0CR5BYKEJU/p1765100999000200')).toBe(
      'Moved to <https://example.slack.com/archives/C0CR5BYKEJU/p1765100999000200|#web-design>, carry on there',
    );
    expect(repostText('A & <B>', 'web-fixes', 'hi')).toBe('From A &amp; &lt;B&gt; in #web-fixes:\n> hi');
    expect(filesFailedText(1)).toBe("Couldn't copy 1 attachment here, please post it again in this thread");
    expect(filesFailedText(2)).toBe("Couldn't copy 2 attachments here, please post them again in this thread");
  });

  test("attachments are downloaded and uploaded again into the repost's thread; one that fails is listed and the rest still copy", async () => {
    const { result, calls } = await copyFilesForTest(['F0GOOD1', 'F0BAD01'], { channel: 'C0CR5BYKEJU', thread: '1765100999.000200' });
    expect(result).toEqual({ copied: ['F0GOOD1'], failed: [{ file: 'F0BAD01', why: 'Slack files.info failed: file_not_found' }] });
    const complete = calls.find((c) => c.url.endsWith('/files.completeUploadExternal'))!;
    const form = new URLSearchParams(complete.body as string);
    expect(form.get('channel_id')).toBe('C0CR5BYKEJU');
    expect(form.get('thread_ts')).toBe('1765100999.000200');
    expect(JSON.parse(form.get('files')!)).toEqual([{ id: 'F0NEW01', title: 'hero.png' }]);
    expect(calls.find((c) => c.url === 'https://files.slack.com/download/hero.png')!.headers.authorization).toBe('Bearer xoxb-test');
  });
});

test.describe('the watch leaves a Slack request alone, as a change-request (#920)', () => {
  const facts = (n: number, labels: string[]): IssueFacts => ({ number: n, open: true, pull: false, author: BOT, labels, createdAt: '2026-12-08T00:00:00Z', pmComments: 0, botComments: [] });

  test('never closed as a duplicate, given a gate Role, or closed as merged', () => {
    expect(duplicateSkip({ close: 12, keep: 11, adds: 'Nothing' }, facts(12, [SLACK_REQUEST]), facts(11, []))).toBe('#12 is a change request');
    expect(gateSkip({ ticket: 12, why: 'x' }, facts(12, [SLACK_REQUEST]))).toBe('#12 is a change request');
    expect(
      closeMerged({ merged: [{ number: 5, mergedAt: '2026-12-08T01:00:00Z' }], openPull: false, labels: [SLACK_REQUEST], openChildren: 0, body: '', reopenedAt: null, runActive: false } as never),
    ).toEqual({ close: false, why: 'a change request' });
  });
});

test.describe('the workflows (#920)', () => {
  const dispatcher = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const coordinator = parse(readFileSync('.github/workflows/role-coordinator.yml', 'utf8'));

  test("dispatcher.yml's slack job opens the record with chesamel-records' token (#1247), reading people.json and channels.json from main", () => {
    const job = dispatcher.jobs.slack;
    expect(job.environment).toBe('agents');
    // #950: the job's own token starts policy.yml again after an Approve in Slack.
    expect(job.permissions).toEqual({ actions: 'write' });
    expect(job['timeout-minutes']).toBe(70);
    const token = job.steps.find((s: { id?: string }) => s.id === 'token');
    expect(token.with).toMatchObject({ 'app-id': '${{ secrets.CHESAMEL_BOT_APP_ID }}', 'permission-issues': 'write', 'permission-contents': 'write' });
    const checkout = job.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with['sparse-checkout']).toContain('.github/policy');
    const run = job.steps.find((s: { run?: string }) => s.run === 'node .github/agents/slack-receive.ts');
    // #1131: and chesamel-records' token, for a press's record only.
    expect(run.env).toEqual({ GITHUB_TOKEN: '${{ steps.token.outputs.token }}', RECORDS_TOKEN: '${{ steps.records.outputs.token }}', SLACK_BOT_TOKEN: '${{ secrets.SLACK_BOT_TOKEN }}', JOB_TOKEN: '${{ github.token }}' });
    expect(JOBS['dispatcher.yml:slack']).toBe('bot');
  });

  test("role-coordinator.yml runs intake, its apply job holding the Slack token and channels.json", () => {
    expect(coordinator.on.workflow_dispatch.inputs.mode.options).toContain('intake');
    const apply = coordinator.jobs.apply;
    const checkout = apply.steps.find((s: { uses?: string }) => s.uses?.startsWith('actions/checkout'));
    expect(checkout.with['sparse-checkout']).toContain('.github/policy');
    const closeout = apply.steps.find((s: { id?: string }) => s.id === 'closeout');
    expect(closeout.env.SLACK_BOT_TOKEN).toBe('${{ secrets.SLACK_BOT_TOKEN }}');
    expect(WAITING_WORKFLOWS['role-coordinator.yml']).toContain('intake');
  });

  test('the dispatcher reads people.json in its event job, and AGENTS.md records the exception', () => {
    expect(dispatcher.jobs.event.steps[0].with['sparse-checkout']).toContain('.github/policy');
    const agents = readFileSync('AGENTS.md', 'utf8');
    expect(agents).toContain('**The one exception is a Slack request** (#920, Q1 on #18)');
    expect(agents).toContain('labelled `slack-request`');
  });
});
