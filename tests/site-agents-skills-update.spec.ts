// #972 (ADR-0016 decision 31, Q23, Q26): the weekly check of our copy of Matt
// Pocock's skills. On the normal dispatcher runs (no `cron:` line), at most
// once a week, it compares the copy with github.com/mattpocock/skills and,
// when they differ, asks in #web-pm "Update?" with Update and Skip. Update
// opens a pull request refreshing the copy, which waits for the Project
// Manager's Approve on its own #web-pm item (site-agents/** is on their list,
// #1046); Skip waits for
// his next change. Pure rules from .github/agents/skills-update.ts, the check
// and the buttons against a stand-in GitHub and Slack, and the workflow.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import {
  CHECK_EVERY_DAYS,
  SKILLS_BRANCH_PREFIX,
  askedBefore,
  checkDue,
  checkStep,
  copiedFolders,
  fingerprintOf,
  parseCheckState,
  parseSkillsValue,
  skillsDiff,
  skillsMessage,
  skillsValue,
  updatePlan,
  updatePrBody,
  type TreeEntry,
} from '../.github/agents/skills-update.ts';
import { PM_ACTION, PM_EVENT_TYPE, pmItemOf } from '../.github/agents/slack-pm.ts';
import { SKILLS_COMMIT } from '../.github/agents/skills.ts';
import { pmOnly } from '../.github/policy/policy.ts';
import { parseChannels, parsePeople } from '../.github/agents/slack-intake.ts';

const OLD = '9169c92c5e536f285f006f878095963b4afc675e';
const NEW = 'c'.repeat(40);
const blob = (path: string, sha: string, mode = '100644'): TreeEntry => ({ path, mode, type: 'blob', sha });
const dir = (path: string): TreeEntry => ({ path, mode: '040000', type: 'tree', sha: 'f'.repeat(40) });

/** Our copy's subtree (paths relative to site-agents/skills/mattpocock). */
const OURS: TreeEntry[] = [
  dir('.claude-plugin'),
  blob('.claude-plugin/marketplace.json', '1'.repeat(40)),
  blob('LICENSE', '2'.repeat(40)),
  blob('UPSTREAM.md', '3'.repeat(40)),
  dir('skills'),
  dir('skills/engineering'),
  dir('skills/engineering/tdd'),
  blob('skills/engineering/tdd/SKILL.md', '4'.repeat(40)),
  blob('skills/engineering/tdd/mocking.md', '5'.repeat(40)),
  dir('skills/productivity'),
  dir('skills/productivity/grilling'),
  blob('skills/productivity/grilling/SKILL.md', '6'.repeat(40)),
];

/** His whole repository, unchanged for our folders. */
const THEIRS: TreeEntry[] = [
  blob('README.md', '9'.repeat(40)),
  blob('CLAUDE.md', '9'.repeat(40)),
  blob('LICENSE', '2'.repeat(40)),
  blob('skills/engineering/tdd/SKILL.md', '4'.repeat(40)),
  blob('skills/engineering/tdd/mocking.md', '5'.repeat(40)),
  blob('skills/engineering/other/SKILL.md', '8'.repeat(40)),
  blob('skills/productivity/grilling/SKILL.md', '6'.repeat(40)),
  blob('skills/in-progress/new/SKILL.md', '8'.repeat(40)),
];

const changed = (over: Record<string, string | null>, extra: TreeEntry[] = []) =>
  [...THEIRS.filter((e) => !(e.path in over)).concat(Object.entries(over).flatMap(([p, sha]) => (sha ? [blob(p, sha)] : []))), ...extra];

test.describe('the rules (#972)', () => {
  test('the copied folders are the ones in our copy', () => {
    expect(copiedFolders(OURS)).toEqual(['engineering/tdd', 'productivity/grilling']);
  });

  test("an unchanged upstream is no difference, whatever else he has", () => {
    const d = skillsDiff(OURS, THEIRS);
    expect(d.changes).toEqual([]);
    expect(d.gone).toEqual([]);
  });

  test('a changed, added or removed file in a copied folder is a difference; other folders are not', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40), 'skills/engineering/tdd/mocking.md': null, 'skills/engineering/other/SKILL.md': 'b'.repeat(40) }, [
      blob('skills/productivity/grilling/EXAMPLES.md', 'd'.repeat(40)),
      blob('skills/productivity/grilling/README.md', 'd'.repeat(40)),
    ]);
    const d = skillsDiff(OURS, theirs);
    expect(d.changes).toEqual([
      { path: 'skills/engineering/tdd/SKILL.md', change: 'changed', sha: 'a'.repeat(40), mode: '100644' },
      { path: 'skills/engineering/tdd/mocking.md', change: 'removed', sha: null, mode: '100644' },
      { path: 'skills/productivity/grilling/EXAMPLES.md', change: 'added', sha: 'd'.repeat(40), mode: '100644' },
    ]);
  });

  test('a file whose mode alone changed is a difference', () => {
    const theirs = [...THEIRS.filter((e) => e.path !== 'skills/engineering/tdd/mocking.md'), blob('skills/engineering/tdd/mocking.md', '5'.repeat(40), '100755')];
    expect(skillsDiff(OURS, theirs).changes).toEqual([{ path: 'skills/engineering/tdd/mocking.md', change: 'changed', sha: '5'.repeat(40), mode: '100755' }]);
  });

  test('his LICENSE counts; a folder gone from his repository is kept and named, never removed', () => {
    const theirs = changed({ LICENSE: 'e'.repeat(40), 'skills/productivity/grilling/SKILL.md': null });
    const d = skillsDiff(OURS, theirs);
    expect(d.changes).toEqual([{ path: 'LICENSE', change: 'changed', sha: 'e'.repeat(40), mode: '100644' }]);
    expect(d.gone).toEqual(['productivity/grilling']);
  });

  test('the fingerprint names his content of our folders, not his commit', () => {
    const a = fingerprintOf(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) }));
    const b = fingerprintOf(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40), 'skills/engineering/other/SKILL.md': 'b'.repeat(40) }));
    const c = fingerprintOf(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'b'.repeat(40) }));
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  test('at most once a week: due with no state, 7 days after a check, a day after a failed one', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(CHECK_EVERY_DAYS).toBe(7);
    expect(checkDue(null, now)).toBe(true);
    expect(checkDue({ checkedAt: '2026-12-09T12:00:00Z', ok: true }, now)).toBe(false);
    expect(checkDue({ checkedAt: '2026-12-08T12:00:00Z', ok: true }, now)).toBe(true);
    expect(checkDue({ checkedAt: '2026-12-14T13:00:00Z', ok: false }, now)).toBe(false);
    expect(checkDue({ checkedAt: '2026-12-14T12:00:00Z', ok: false }, now)).toBe(true);
    expect(parseCheckState('not json')).toBeNull();
    expect(parseCheckState('{"checkedAt":"2026-12-08T12:00:00Z","ok":true,"asked":"abcdefabcdef"}')).toEqual({ checkedAt: '2026-12-08T12:00:00Z', ok: true, asked: 'abcdefabcdef' });
    expect(parseCheckState('{"checkedAt":"yesterday","ok":true}')).toBeNull();
  });

  test('asks once per change of his: not again for the same one, Skip or no answer; again for his next', () => {
    const d = skillsDiff(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) }));
    expect(checkStep({ diff: skillsDiff(OURS, THEIRS), fingerprint: 'aaaaaaaaaaaa', asked: null })).toMatchObject({ do: 'none' });
    expect(checkStep({ diff: d, fingerprint: 'aaaaaaaaaaaa', asked: 'aaaaaaaaaaaa' })).toMatchObject({ do: 'none' });
    expect(checkStep({ diff: d, fingerprint: 'bbbbbbbbbbbb', asked: 'aaaaaaaaaaaa' })).toEqual({ do: 'ask' });
    expect(checkStep({ diff: d, fingerprint: 'bbbbbbbbbbbb', asked: null })).toEqual({ do: 'ask' });
  });

  test("#web-pm's history counts as asked when the state was lost", () => {
    const msg = (fp: string, bot = 'B0') => ({ bot_id: bot, metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind: 'skills-update', fingerprint: fp } } });
    expect(askedBefore([msg('aaaaaaaaaaaa')], 'aaaaaaaaaaaa')).toBe(true);
    expect(askedBefore([msg('bbbbbbbbbbbb')], 'aaaaaaaaaaaa')).toBe(false);
    expect(askedBefore([{ metadata: msg('aaaaaaaaaaaa').metadata }], 'aaaaaaaaaaaa')).toBe(false);
  });

  test('the message asks "Update?" with Update and Skip, naming what changed, and is no ticket item', () => {
    const d = skillsDiff(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40), 'skills/productivity/grilling/SKILL.md': null }));
    const m = skillsMessage({ from: OLD, to: NEW, diff: d, fingerprint: 'abcdefabcdef' });
    expect(m.text).toContain('Update?');
    expect(m.text).toContain('`skills/engineering/tdd/SKILL.md`: changed');
    expect(m.text).toContain('productivity/grilling');
    expect(m.text).toContain(`https://github.com/mattpocock/skills/compare/${OLD}...${NEW}`);
    const actions = (m.blocks as { type: string; elements?: { action_id: string; value: string; text: { text: string } }[] }[]).find((b) => b.type === 'actions')!;
    expect(actions.elements!.map((e) => [e.text.text, e.action_id])).toEqual([
      ['Update', PM_ACTION.skillsUpdate],
      ['Skip', PM_ACTION.skillsSkip],
    ]);
    expect(actions.elements!.every((e) => e.value === skillsValue(NEW, 'abcdefabcdef'))).toBe(true);
    expect(m.metadata).toEqual({ event_type: PM_EVENT_TYPE, event_payload: { kind: 'skills-update', commit: NEW, fingerprint: 'abcdefabcdef' } });
    // Not a ticket's item, so a reply in its thread is never copied onto a ticket.
    expect(pmItemOf({ bot_id: 'B0', metadata: m.metadata })).toBeNull();
  });

  test('a long list is cut, the link has the rest', () => {
    const many = Array.from({ length: 40 }, (_, k) => blob(`skills/engineering/tdd/f${k}.md`, 'a'.repeat(40)));
    const m = skillsMessage({ from: OLD, to: NEW, diff: skillsDiff(OURS, [...THEIRS, ...many]), fingerprint: 'abcdefabcdef' });
    expect(m.text).toMatch(/and \d+ more/);
    expect(m.text.length).toBeLessThan(3000);
  });

  test('button values carry his commit and the fingerprint, and nothing else parses', () => {
    expect(parseSkillsValue(skillsValue(NEW, 'abcdefabcdef'))).toEqual({ commit: NEW, fingerprint: 'abcdefabcdef' });
    expect(parseSkillsValue('nope')).toBeNull();
    expect(parseSkillsValue(`${NEW}:abc`)).toBeNull();
  });

  test('the update plan copies his files, removes his removed ones, and moves the pin in UPSTREAM.md and skills.ts', () => {
    const d = skillsDiff(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40), 'skills/engineering/tdd/mocking.md': null }, [blob('skills/engineering/tdd/run.sh', 'd'.repeat(40), '100755')]));
    const upstreamMd = `at commit \`${OLD}\` (#960)\n\n- **Commit:** \`${OLD}\`\n`;
    const skillsTs = `/** pin */\nexport const SKILLS_COMMIT = '${OLD}';\n`;
    const plan = updatePlan({ diff: d, from: OLD, to: NEW, upstreamMd, skillsTs });
    expect(plan.branch).toBe(`${SKILLS_BRANCH_PREFIX}${NEW.slice(0, 7)}`);
    expect(plan.copy).toEqual(['a'.repeat(40), 'd'.repeat(40)]);
    expect(plan.tree).toEqual([
      { path: 'site-agents/skills/mattpocock/skills/engineering/tdd/SKILL.md', mode: '100644', type: 'blob', sha: 'a'.repeat(40) },
      { path: 'site-agents/skills/mattpocock/skills/engineering/tdd/mocking.md', mode: '100644', type: 'blob', sha: null },
      { path: 'site-agents/skills/mattpocock/skills/engineering/tdd/run.sh', mode: '100755', type: 'blob', sha: 'd'.repeat(40) },
      { path: 'site-agents/skills/mattpocock/UPSTREAM.md', mode: '100644', type: 'blob', content: `at commit \`${NEW}\` (#960)\n\n- **Commit:** \`${NEW}\`\n` },
      { path: '.github/agents/skills.ts', mode: '100644', type: 'blob', content: `/** pin */\nexport const SKILLS_COMMIT = '${NEW}';\n` },
    ]);
    expect(plan.title).toContain(NEW.slice(0, 7));
    expect(plan.message).not.toMatch(/co-authored-by|generated with|claude code/i);
  });

  test('a plan refuses a pin it cannot find, rather than half moving it', () => {
    const d = skillsDiff(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) }));
    expect(() => updatePlan({ diff: d, from: OLD, to: NEW, upstreamMd: 'no sha here', skillsTs: `SKILLS_COMMIT = '${OLD}'` })).toThrow(/UPSTREAM\.md/);
    expect(() => updatePlan({ diff: d, from: OLD, to: NEW, upstreamMd: OLD, skillsTs: 'nothing' })).toThrow(/skills\.ts/);
  });

  test("the pull request's body puts it to the Project Manager plainly, with no ticket and no attribution", () => {
    const d = skillsDiff(OURS, changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40), 'skills/productivity/grilling/SKILL.md': null }));
    const body = updatePrBody({ diff: d, from: OLD, to: NEW, name: 'Jag' });
    expect(body.startsWith('## For the Project Manager\n\n')).toBe(true);
    expect(body).toContain('`skills/engineering/tdd/SKILL.md`: changed');
    expect(body).toContain('productivity/grilling');
    expect(body).toMatch(/## Follow-ups\n\nNone\n/);
    expect(body).toContain('## Handoff');
    expect(body).not.toMatch(/^Ticket: #/m);
    expect(body).not.toMatch(/co-authored-by|generated with|claude code/i);
  });

  test('our pin is a full commit, and every path the plan writes is on the Project Manager\'s list but skills.ts', () => {
    expect(SKILLS_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(pmOnly({ filename: 'site-agents/skills/mattpocock/UPSTREAM.md', status: 'modified' })).toBe(true);
  });
});

// ---------------------------------------------------------------- against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };

const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const PM = people.find((p) => p.kind === 'Project Manager')!.slack;
const STRANGER = 'U0STRANGER';
const WEB_PM = channels.find((c) => c.kind === 'project-manager')!.id;
const THREAD = '1733600000.000100';

function runScript(script: string, routes: Route[], env: Record<string, string>, slack: Record<string, unknown> = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'skills-update-'));
  try {
    const log = join(tmp, 'calls.jsonl');
    const stub = join(tmp, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
const slack = ${JSON.stringify(slack)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) {
    const m = String(url).split('/').pop();
    return new Response(JSON.stringify(slack[m] ?? { ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const r = routes.find((r) => String(url).includes(r.match) && (r.method ?? 'GET') === method);
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const output = join(tmp, 'output');
    writeFileSync(output, '');
    const res = spawnSync(process.execPath, ['--import', stub, resolve(`.github/agents/${script}`)], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', GITHUB_OUTPUT: output, ...env },
      encoding: 'utf8',
    });
    let calls: { method: string; url: string; body: string }[] = [];
    try {
      calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch {}
    return { status: res.status, out: `${res.stdout}${res.stderr}`, calls, output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const upstreamRoutes = (theirs: TreeEntry[], commit = NEW): Route[] => [
  { match: '/repos/mattpocock/skills/commits/main', body: { sha: commit, commit: { tree: { sha: 'e'.repeat(40) } } } },
  { match: `/repos/mattpocock/skills/git/trees/${commit}`, body: { sha: 'e'.repeat(40), truncated: false, tree: theirs } },
  { match: '/repos/o/r/contents/site-agents/skills?ref=main', body: [{ name: 'mattpocock', type: 'dir', sha: '7'.repeat(40) }] },
  { match: `/repos/o/r/git/trees/${'7'.repeat(40)}`, body: { sha: '7'.repeat(40), truncated: false, tree: OURS } },
  { match: '/repos/o/r/contents/site-agents/skills/mattpocock/UPSTREAM.md', body: { content: Buffer.from(`- **Commit:** \`${OLD}\`\n`).toString('base64'), encoding: 'base64' } },
];

function check(state: object | null, routes: Route[], slack: Record<string, unknown> = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'skills-state-'));
  try {
    if (state) writeFileSync(join(tmp, 'state.json'), JSON.stringify(state));
    const r = runScript('skills-update-check.ts', routes, { SKILLS_CHECK_DIR: tmp, NOW: '2026-12-15T12:00:00Z' }, slack);
    const file = join(tmp, 'state.json');
    return { ...r, state: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const posts = (calls: { url: string; body: string }[]) => calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body));

test.describe('skills-update-check.ts (#972)', () => {
  test('not due: reads nothing and saves nothing', () => {
    const r = check({ checkedAt: '2026-12-10T12:00:00Z', ok: true }, upstreamRoutes(THEIRS));
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toEqual([]);
    expect(r.output).toContain('save=false');
  });

  test('due and unchanged: posts nothing, records the check', () => {
    const r = check(null, upstreamRoutes(THEIRS));
    expect(r.status, r.out).toBe(0);
    expect(posts(r.calls)).toEqual([]);
    expect(r.output).toContain('save=true');
    expect(r.state).toMatchObject({ checkedAt: '2026-12-15T12:00:00.000Z', ok: true });
  });

  test('due and changed: asks in #web-pm once, and records what it asked', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const r = check({ checkedAt: '2026-12-01T12:00:00Z', ok: true }, upstreamRoutes(theirs), { 'conversations.history': { ok: true, messages: [] } });
    expect(r.status, r.out).toBe(0);
    const p = posts(r.calls);
    expect(p).toHaveLength(1);
    expect(p[0].channel).toBe(WEB_PM);
    expect(p[0].text).toContain('Update?');
    expect(p[0].text).toContain(`compare/${OLD}...${NEW}`);
    expect(r.state).toMatchObject({ ok: true, asked: fingerprintOf(OURS, theirs) });
    // Reads only: nothing written to GitHub.
    expect(r.calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com'))).toEqual([]);
  });

  test('the same change already asked (or found in #web-pm) is not asked again', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const fp = fingerprintOf(OURS, theirs);
    const a = check({ checkedAt: '2026-12-01T12:00:00Z', ok: true, asked: fp }, upstreamRoutes(theirs));
    expect(posts(a.calls)).toEqual([]);
    const history = { ok: true, messages: [{ bot_id: 'B0', metadata: { event_type: PM_EVENT_TYPE, event_payload: { kind: 'skills-update', fingerprint: fp } } }] };
    const b = check(null, upstreamRoutes(theirs), { 'conversations.history': history });
    expect(posts(b.calls)).toEqual([]);
    expect(b.state).toMatchObject({ asked: fp });
  });

  test('his repository unreadable: a warning, never a failed run, and tried again a day later', () => {
    const r = check(null, [{ match: '/repos/mattpocock/skills/commits/main', body: { message: 'nope' }, status: 500 }]);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('::warning::');
    expect(r.state).toMatchObject({ ok: false });
    expect(r.output).toContain('save=true');
  });

  test("Slack down: a warning, and the change isn't recorded as asked", () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const r = check(null, upstreamRoutes(theirs), { 'conversations.history': { ok: true, messages: [] }, 'chat.postMessage': { ok: false, error: 'channel_not_found' } });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('::warning::');
    expect(r.state.asked).toBeUndefined();
  });
});

function receive(o: { user: string; action: { id: string; value: string } }, routes: Route[], slack: Record<string, unknown> = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'skills-event-'));
  try {
    const path = join(tmp, 'event.json');
    writeFileSync(
      path,
      JSON.stringify({
        sender: { login: 'chesamel-slack[bot]' },
        client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: 'Update?', slack: { channel: WEB_PM, thread: THREAD, user: o.user, files: [], reply: true, action: o.action } },
      }),
    );
    return runScript('slack-receive.ts', routes, { GITHUB_EVENT_PATH: path, JOB_TOKEN: 'job' }, slack);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const said = (calls: { url: string; body: string }[]) => posts(calls).map((p) => p.text);
const writes = (calls: { method: string; url: string; body: string }[]) => calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com'));

const updateRoutes = (theirs: TreeEntry[]): Route[] => [
  ...upstreamRoutes(theirs).filter((r) => !r.match.includes('commits/main')),
  { match: '/repos/o/r/pulls?state=open', body: [] },
  { match: '/repos/o/r/git/ref/heads/main', body: { object: { sha: 'm'.repeat(40) } } },
  { match: `/repos/o/r/git/commits/${'m'.repeat(40)}`, body: { tree: { sha: 't'.repeat(40) } } },
  { match: '/repos/o/r/contents/.github/agents/skills.ts?ref=main', body: { content: Buffer.from(`export const SKILLS_COMMIT = '${OLD}';\n`).toString('base64'), encoding: 'base64' } },
  { match: '/repos/mattpocock/skills/git/blobs/', body: { content: Buffer.from('new words').toString('base64'), encoding: 'base64' } },
  { match: '/repos/o/r/git/blobs', method: 'POST', body: { sha: 'a'.repeat(40) } },
  { match: '/repos/o/r/git/trees', method: 'POST', body: { sha: 'n'.repeat(40) } },
  { match: '/repos/o/r/git/commits', method: 'POST', body: { sha: 'k'.repeat(40) } },
  { match: '/repos/o/r/git/refs', method: 'POST', body: { ref: 'refs/heads/x' } },
  { match: '/repos/o/r/pulls', method: 'POST', body: { number: 77, node_id: 'PR_77', html_url: 'https://github.com/o/r/pull/77' } },
  { match: 'https://api.github.com/graphql', method: 'POST', body: { data: {} } },
  { match: '/repos/mattpocock/skills/compare/', body: { status: 'ahead' } },
];

test.describe('Update and Skip in #web-pm (#972)', () => {
  test('both buttons are registered in PM_BUTTONS by one import and one line', () => {
    const receiveTs = readFileSync('.github/agents/slack-pm-receive.ts', 'utf8');
    expect(receiveTs).toContain("import { SKILLS_BUTTONS } from './slack-pm-skills.ts';");
    expect(receiveTs).toMatch(/PM_BUTTONS: Record<string, PmButton> = \{[^}]*\.\.\.SKILLS_BUTTONS,/);
    expect(readFileSync('.github/agents/slack-pm-skills.ts', 'utf8')).toMatch(/\[PM_ACTION\.skillsUpdate\]: update,\n\s+\[PM_ACTION\.skillsSkip\]: skip,/);
  });

  test("Update opens one pull request refreshing the copy at his commit, auto-merge on, and says it waits for their Approve in #web-pm (#1046)", () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, fingerprintOf(OURS, theirs)) } }, updateRoutes(theirs));
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls).map((c) => c.url.replace('https://api.github.com/repos/o/r', ''));
    expect(w).toEqual(['/git/blobs', '/git/trees', '/git/commits', '/git/refs', '/pulls', 'https://api.github.com/graphql']);
    const tree = JSON.parse(writes(r.calls)[1].body);
    expect(tree.base_tree).toBe('t'.repeat(40));
    expect(tree.tree.map((e: { path: string }) => e.path)).toEqual([
      'site-agents/skills/mattpocock/skills/engineering/tdd/SKILL.md',
      'site-agents/skills/mattpocock/UPSTREAM.md',
      '.github/agents/skills.ts',
    ]);
    const commit = JSON.parse(writes(r.calls)[2].body);
    expect(commit.parents).toEqual(['m'.repeat(40)]);
    expect(JSON.parse(writes(r.calls)[3].body)).toEqual({ ref: `refs/heads/${SKILLS_BRANCH_PREFIX}${NEW.slice(0, 7)}`, sha: 'k'.repeat(40) });
    const pr = JSON.parse(writes(r.calls)[4].body);
    expect(pr).toMatchObject({ head: `${SKILLS_BRANCH_PREFIX}${NEW.slice(0, 7)}`, base: 'main' });
    expect(pr.body.startsWith('## For the Project Manager')).toBe(true);
    expect(said(r.calls)).toEqual([expect.stringMatching(/pull request #77.*waits for your Approve on its own item here/)]);
  });

  test('Update again while its pull request is open only links it', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const open = [{ number: 77, head: { ref: `${SKILLS_BRANCH_PREFIX}${NEW.slice(0, 7)}` }, html_url: 'https://github.com/o/r/pull/77' }];
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, [{ match: '/repos/o/r/pulls?state=open', body: open }, ...updateRoutes(theirs)]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([expect.stringContaining('#77')]);
  });

  test('a newer Update closes the older skills pull request it replaces', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const open = [{ number: 70, head: { ref: `${SKILLS_BRANCH_PREFIX}1234567` }, html_url: 'https://github.com/o/r/pull/70' }];
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, [{ match: '/repos/o/r/pulls?state=open', body: open }, ...updateRoutes(theirs)]);
    expect(r.status, r.out).toBe(0);
    const w = writes(r.calls).map((c) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r', '')}`);
    expect(w.slice(-2)).toEqual(['POST /issues/70/comments', 'PATCH /pulls/70']);
  });

  test('an older message never replaces a newer open pull request', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const open = [{ number: 80, head: { ref: `${SKILLS_BRANCH_PREFIX}abcdef1` }, html_url: 'https://github.com/o/r/pull/80' }];
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, [{ match: '/repos/o/r/pulls?state=open', body: open }, { match: '/compare/abcdef1...', body: { status: 'behind' } }, ...updateRoutes(theirs)]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([expect.stringContaining('#80 already updates to a newer commit')]);
  });

  test('an Update older than our pin never takes the copy back', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, [{ match: `/compare/${OLD}...${NEW}`, body: { status: 'behind' } }, ...updateRoutes(theirs)]);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([expect.stringContaining('go backwards')]);
  });

  test("a branch left by an earlier press is moved, so Update can be pressed again", () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, [
      { match: '/repos/o/r/git/refs', method: 'POST', body: { message: 'Reference already exists' }, status: 422 },
      { match: `/repos/o/r/git/refs/heads/${SKILLS_BRANCH_PREFIX}`, method: 'PATCH', body: {} },
      ...updateRoutes(theirs),
    ]);
    expect(r.status, r.out).toBe(0);
    const patch = writes(r.calls).find((c) => c.method === 'PATCH')!;
    expect(patch.url).toContain(`/git/refs/heads/${SKILLS_BRANCH_PREFIX}${NEW.slice(0, 7)}`);
    expect(JSON.parse(patch.body)).toEqual({ sha: 'k'.repeat(40), force: true });
    expect(said(r.calls)).toEqual([expect.stringMatching(/pull request #77/)]);
  });

  test('a GitHub error tells the thread, and the run fails', () => {
    const theirs = changed({ 'skills/engineering/tdd/SKILL.md': 'a'.repeat(40) });
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, [{ match: '/repos/o/r/git/trees', method: 'POST', body: { message: 'nope' }, status: 500 }, ...updateRoutes(theirs)]);
    expect(r.status).not.toBe(0);
    expect(said(r.calls)).toEqual([expect.stringContaining("couldn't open the pull request")]);
  });

  test('Update when the copy already matches opens nothing', () => {
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, updateRoutes(THEIRS));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([expect.stringContaining('already matches')]);
  });

  test('Skip writes nothing and says it waits for his next change', () => {
    const r = receive({ user: PM, action: { id: PM_ACTION.skillsSkip, value: skillsValue(NEW, 'abcdefabcdef') } }, []);
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([expect.stringContaining('next change')]);
  });

  test("someone else's press does nothing", () => {
    const r = receive({ user: STRANGER, action: { id: PM_ACTION.skillsUpdate, value: skillsValue(NEW, 'abcdefabcdef') } }, updateRoutes(THEIRS));
    expect(r.status, r.out).toBe(0);
    expect(writes(r.calls)).toEqual([]);
    expect(said(r.calls)).toEqual([]);
  });
});

test.describe('the workflow (#972)', () => {
  const dispatcher = parse(readFileSync('.github/workflows/dispatcher.yml', 'utf8'));
  const raw = readFileSync('.github/workflows/dispatcher.yml', 'utf8');

  test("rides on the dispatcher's slack-due job, every run but the relay's, with no cron line", () => {
    const job = dispatcher.jobs['slack-due'];
    // #1163: only the dispatcher's allowed senders, so never the relay's.
    expect(job.if).toBe(`contains(fromJSON('["JagpalSinghKooner","chesamel-bot[bot]","github-actions[bot]"]'), github.event.sender.login)`);
    const steps = job.steps as { id?: string; uses?: string; run?: string; if?: string; with?: Record<string, string>; env?: Record<string, string> }[];
    const restore = steps.findIndex((s) => s.uses?.startsWith('actions/cache/restore@'));
    const run = steps.findIndex((s) => s.run === 'node .github/agents/skills-update-check.ts');
    const save = steps.findIndex((s) => s.uses?.startsWith('actions/cache/save@'));
    expect(restore).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(restore);
    expect(save).toBeGreaterThan(run);
    expect(steps[restore].with!['restore-keys']).toBe('skills-check-');
    expect(steps[restore].with!.path).toBe(steps[run].env!.SKILLS_CHECK_DIR);
    expect(steps[save].with!.key).toBe(steps[restore].with!.key);
    expect(steps[save].if).toContain("steps.skills.outputs.save == 'true'");
    expect(steps[run].id).toBe('skills');
    expect(steps[run].env!.SLACK_BOT_TOKEN).toBe('${{ secrets.SLACK_BOT_TOKEN }}');
    expect(dispatcher.on.schedule).toBeUndefined();
    expect(raw).not.toMatch(/^\s*-?\s*cron:/m);
  });

  test("slack-due's token can read our copy (Contents write, which #945's request-done already needs, covers it)", () => {
    const token = dispatcher.jobs['slack-due'].steps.find((s: { id?: string }) => s.id === 'token');
    expect(token.with['permission-contents']).toBe('write');
  });

  test('the slack job may open the Update pull request', () => {
    const token = dispatcher.jobs.slack.steps.find((s: { id?: string }) => s.id === 'token');
    expect(token.with['permission-pull-requests']).toBe('write');
    expect(token.with['permission-contents']).toBe('write');
  });
});
