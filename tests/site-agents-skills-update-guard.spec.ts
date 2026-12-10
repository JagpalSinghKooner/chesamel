// #1176 (#1134 finding M8, ADR-0019): a skills update refuses any file his
// update adds or changes that isn't a plain file (mode 100644) ending `.md` or
// `.yaml`, so a symlink, an executable or a script never lands through the
// Update button. And the Update pull request's "For the Project Manager"
// section, which the #web-pm item quotes (#1046, pmListOf()), names the
// changed files with their added and removed line counts and his compare link.

import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  PR_LIST_MAX,
  compareUrl,
  fingerprintOf,
  lineCountsOf,
  refusedChanges,
  skillsDiff,
  skillsMessage,
  skillsValue,
  updatePrBody,
  type TreeEntry,
} from '../.github/agents/skills-update.ts';
import { PM_ACTION, pmItemMessage, pmListOf } from '../.github/agents/slack-pm.ts';
import { parseChannels, parsePeople } from '../.github/agents/slack-intake.ts';

const OLD = '9169c92c5e536f285f006f878095963b4afc675e';
const NEW = 'c'.repeat(40);
const blob = (path: string, sha: string, mode = '100644'): TreeEntry => ({ path, mode, type: 'blob', sha });

const OURS: TreeEntry[] = [
  blob('LICENSE', '2'.repeat(40)),
  blob('UPSTREAM.md', '3'.repeat(40)),
  blob('skills/engineering/tdd/SKILL.md', '4'.repeat(40)),
  blob('skills/engineering/tdd/agents/openai.yaml', '5'.repeat(40)),
  blob('skills/engineering/tdd/scripts/old.sh', '6'.repeat(40)),
];
const THEIRS: TreeEntry[] = [
  blob('LICENSE', '2'.repeat(40)),
  blob('skills/engineering/tdd/SKILL.md', '4'.repeat(40)),
  blob('skills/engineering/tdd/agents/openai.yaml', '5'.repeat(40)),
  blob('skills/engineering/tdd/scripts/old.sh', '6'.repeat(40)),
];
const withTheirs = (extra: TreeEntry[], drop: string[] = []) => [...THEIRS.filter((e) => !drop.includes(e.path) && !extra.some((x) => x.path === e.path)), ...extra];

test.describe('odd files are refused (#1176)', () => {
  test('a symlink is refused', () => {
    const d = skillsDiff(OURS, withTheirs([blob('skills/engineering/tdd/link.md', 'a'.repeat(40), '120000')]));
    expect(refusedChanges(d)).toEqual([{ path: 'skills/engineering/tdd/link.md', why: 'a symlink' }]);
  });

  test('an executable is refused, even a .md one', () => {
    const d = skillsDiff(OURS, withTheirs([blob('skills/engineering/tdd/SKILL.md', '4'.repeat(40), '100755')]));
    expect(refusedChanges(d)).toEqual([{ path: 'skills/engineering/tdd/SKILL.md', why: 'an executable' }]);
  });

  test('a plain file that is not .md or .yaml is refused, LICENSE and scripts included', () => {
    const d = skillsDiff(OURS, withTheirs([blob('skills/engineering/tdd/run.js', 'a'.repeat(40)), blob('skills/engineering/tdd/scripts/old.sh', 'b'.repeat(40)), blob('LICENSE', 'c'.repeat(40)), blob('skills/engineering/tdd/x.yml', 'd'.repeat(40))]));
    expect(refusedChanges(d).map((r) => r.path).sort()).toEqual(['LICENSE', 'skills/engineering/tdd/run.js', 'skills/engineering/tdd/scripts/old.sh', 'skills/engineering/tdd/x.yml']);
    expect(refusedChanges(d).every((r) => r.why === 'not a .md or .yaml file')).toBe(true);
  });

  test('plain .md and .yaml files pass, and a removed file of any kind is never refused', () => {
    const d = skillsDiff(OURS, withTheirs([blob('skills/engineering/tdd/SKILL.md', 'a'.repeat(40)), blob('skills/engineering/tdd/agents/openai.yaml', 'b'.repeat(40)), blob('skills/engineering/tdd/NEW.md', 'c'.repeat(40))], ['skills/engineering/tdd/scripts/old.sh']));
    expect(d.changes).toHaveLength(4);
    expect(refusedChanges(d)).toEqual([]);
  });

  test('the "Update?" question marks a file Update would refuse', () => {
    const d = skillsDiff(OURS, withTheirs([blob('skills/engineering/tdd/link.md', 'a'.repeat(40), '120000'), blob('skills/engineering/tdd/SKILL.md', 'b'.repeat(40))]));
    const m = skillsMessage({ from: OLD, to: NEW, diff: d, fingerprint: 'abcdefabcdef' });
    expect(m.text).toContain('`skills/engineering/tdd/link.md`: added, refused: a symlink');
    expect(m.text).toContain('`skills/engineering/tdd/SKILL.md`: changed');
    expect(m.text).not.toContain('SKILL.md`: changed, refused');
    expect(m.text).toMatch(/Update would refuse 1 file/);
  });
});

test.describe('the Project Manager sees what changed (#1176)', () => {
  const diff = skillsDiff(OURS, withTheirs([blob('skills/engineering/tdd/SKILL.md', 'a'.repeat(40)), blob('skills/engineering/tdd/NEW.md', 'b'.repeat(40))], ['skills/engineering/tdd/agents/openai.yaml']));
  const lines = lineCountsOf({
    files: [
      { filename: 'skills/engineering/tdd/SKILL.md', additions: 3, deletions: 1 },
      { filename: 'skills/engineering/tdd/NEW.md', additions: 12, deletions: 0 },
      { filename: 'skills/engineering/tdd/agents/openai.yaml', additions: 0, deletions: 4 },
      { filename: 'README.md', additions: 9, deletions: 9 },
    ],
  });

  test("his compare view's files become line counts; anything else is none", () => {
    expect(lines['skills/engineering/tdd/SKILL.md']).toEqual({ added: 3, removed: 1 });
    expect(lineCountsOf({})).toEqual({});
    expect(lineCountsOf(null)).toEqual({});
    expect(lineCountsOf({ files: [{ filename: 'x.md', additions: 'many' as unknown as number, deletions: 1 }] })).toEqual({});
  });

  test('the "For the Project Manager" section lists each changed file with its line counts and links his compare view', () => {
    const body = updatePrBody({ diff, from: OLD, to: NEW, name: 'Jag', lines });
    const summary = pmListOf(body, ['site-agents/skills/mattpocock/UPSTREAM.md'])!.summary!;
    expect(summary).toContain(compareUrl(OLD, NEW));
    expect(summary).toContain('`skills/engineering/tdd/SKILL.md`: changed, 3 lines added and 1 removed');
    expect(summary).toContain('`skills/engineering/tdd/NEW.md`: added, 12 lines added and 0 removed');
    expect(summary).toContain('`skills/engineering/tdd/agents/openai.yaml`: removed, 0 lines added and 4 removed');
  });

  test('a file his compare view leaves out says so, rather than a made-up count', () => {
    const body = updatePrBody({ diff, from: OLD, to: NEW, name: 'Jag', lines: {} });
    expect(body).toContain("`skills/engineering/tdd/SKILL.md`: changed (his compare view gives no line counts for it)");
  });

  test('the #web-pm item lists the changed files, the counts and the link', () => {
    const body = updatePrBody({ diff, from: OLD, to: NEW, name: 'Jag', lines });
    const text = pmItemMessage({ kind: 'pr-waiting', number: 77, pr: true, title: 'Refresh', repo: 'o/r', approveSha: 'b'.repeat(40), list: pmListOf(body, ['site-agents/skills/mattpocock/UPSTREAM.md']) }).text;
    for (const path of ['skills/engineering/tdd/SKILL.md', 'skills/engineering/tdd/NEW.md', 'skills/engineering/tdd/agents/openai.yaml']) expect(text).toContain(`\`${path}\``);
    expect(text).toContain('3 lines added and 1 removed');
    expect(text).toContain(compareUrl(OLD, NEW));
    expect(text).not.toContain('…');
  });

  test('a long list is cut in the section so the #web-pm item stays whole; the full list follows under its own heading', () => {
    const many = Array.from({ length: 30 }, (_, k) => blob(`skills/engineering/tdd/f${String(k).padStart(2, '0')}.md`, 'a'.repeat(40)));
    const d = skillsDiff(OURS, withTheirs(many));
    const body = updatePrBody({ diff: d, from: OLD, to: NEW, name: 'Jag', lines: lineCountsOf({ files: many.map((m) => ({ filename: m.path, additions: 120, deletions: 0 })) }) });
    const summary = pmListOf(body, ['site-agents/skills/mattpocock/UPSTREAM.md'])!.summary!;
    expect(summary).toContain(`and ${30 - PR_LIST_MAX} more`);
    expect(summary).toContain(compareUrl(OLD, NEW));
    expect(summary.length).toBeLessThan(1500);
    expect(body).toContain('## Changed files');
    expect(body).toContain('`skills/engineering/tdd/f29.md`: added');
  });
});

// ---------------------------------------------------------------- the Update button, against a stand-in GitHub and Slack

type Route = { match: string; method?: string; body: unknown; status?: number };
const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
const people = parsePeople(readFileSync('.github/policy/people.json', 'utf8'));
const PM = people.find((p) => p.kind === 'Project Manager')!.slack;
const WEB_PM = channels.find((c) => c.kind === 'project-manager')!.id;

function press(theirs: TreeEntry[], compare: unknown) {
  const tmp = mkdtempSync(join(tmpdir(), 'skills-guard-'));
  try {
    const routes: Route[] = [
      { match: `/repos/mattpocock/skills/git/trees/${NEW}`, body: { truncated: false, tree: theirs } },
      { match: '/repos/o/r/contents/site-agents/skills?ref=main', body: [{ name: 'mattpocock', type: 'dir', sha: '7'.repeat(40) }] },
      { match: `/repos/o/r/git/trees/${'7'.repeat(40)}`, body: { truncated: false, tree: OURS } },
      { match: '/repos/o/r/contents/site-agents/skills/mattpocock/UPSTREAM.md', body: { content: Buffer.from(`- **Commit:** \`${OLD}\`\n`).toString('base64') } },
      { match: '/repos/o/r/contents/.github/agents/skills.ts?ref=main', body: { content: Buffer.from(`export const SKILLS_COMMIT = '${OLD}';\n`).toString('base64') } },
      { match: '/repos/o/r/pulls?state=open', body: [] },
      { match: '/repos/o/r/git/ref/heads/main', body: { object: { sha: 'm'.repeat(40) } } },
      { match: `/repos/o/r/git/commits/${'m'.repeat(40)}`, body: { tree: { sha: 't'.repeat(40) } } },
      { match: '/repos/mattpocock/skills/git/blobs/', body: { content: Buffer.from('words').toString('base64') } },
      { match: '/repos/o/r/git/blobs', method: 'POST', body: { sha: 'a'.repeat(40) } },
      { match: '/repos/o/r/git/trees', method: 'POST', body: { sha: 'n'.repeat(40) } },
      { match: '/repos/o/r/git/commits', method: 'POST', body: { sha: 'k'.repeat(40) } },
      { match: '/repos/o/r/git/refs', method: 'POST', body: { ref: 'refs/heads/x' } },
      { match: '/repos/o/r/pulls', method: 'POST', body: { number: 77, node_id: 'PR_77' } },
      { match: 'https://api.github.com/graphql', method: 'POST', body: { data: {} } },
      { match: `/repos/mattpocock/skills/compare/${OLD}...${NEW}`, body: compare },
    ];
    const log = join(tmp, 'calls.jsonl');
    const stub = join(tmp, 'stub.mjs');
    writeFileSync(
      stub,
      `import { appendFileSync } from 'node:fs';
const routes = ${JSON.stringify(routes)};
globalThis.fetch = async (url, init = {}) => {
  const method = init.method ?? 'GET';
  appendFileSync(${JSON.stringify(log)}, JSON.stringify({ method, url: String(url), body: init.body ? String(init.body) : '' }) + '\\n');
  if (String(url).startsWith('https://slack.com/')) return new Response(JSON.stringify({ ok: true, ts: '1.2' }), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = routes.find((r) => String(url).includes(r.match) && (r.method ?? 'GET') === method);
  if (!r) return new Response(method === 'GET' ? '[]' : '{}', { status: method === 'GET' ? 200 : 201, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
};
`,
    );
    const event = join(tmp, 'event.json');
    const value = skillsValue(NEW, fingerprintOf(OURS, theirs));
    writeFileSync(
      event,
      JSON.stringify({
        sender: { login: 'chesamel-slack[bot]' },
        client_payload: { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: 'Update?', slack: { channel: WEB_PM, thread: '1733600000.000100', user: PM, files: [], reply: true, action: { id: PM_ACTION.skillsUpdate, value } } },
      }),
    );
    const output = join(tmp, 'output');
    writeFileSync(output, '');
    const res = spawnSync(process.execPath, ['--import', stub, resolve('.github/agents/slack-receive.ts')], {
      env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'o/r', GITHUB_TOKEN: 'bot', SLACK_BOT_TOKEN: 'xoxb', GITHUB_OUTPUT: output, GITHUB_EVENT_PATH: event, JOB_TOKEN: 'job' },
      encoding: 'utf8',
    });
    const calls: { method: string; url: string; body: string }[] = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return {
      status: res.status,
      out: `${res.stdout}${res.stderr}`,
      writes: calls.filter((c) => c.method !== 'GET' && !c.url.includes('slack.com')),
      said: calls.filter((c) => c.url.endsWith('chat.postMessage')).map((c) => JSON.parse(c.body).text as string),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test.describe('the Update button (#1176)', () => {
  test('a symlink upstream: nothing is written, and the thread names the file and why', () => {
    const r = press(withTheirs([blob('skills/engineering/tdd/SKILL.md', 'a'.repeat(40)), blob('skills/engineering/tdd/link.md', 'b'.repeat(40), '120000')]), { status: 'ahead', files: [] });
    expect(r.status, r.out).toBe(0);
    expect(r.writes).toEqual([]);
    expect(r.said).toEqual([expect.stringMatching(/`skills\/engineering\/tdd\/link\.md` \(a symlink\).*nothing was opened/is)]);
  });

  test('an executable upstream: nothing is written, and the thread names the file and why', () => {
    const r = press(withTheirs([blob('skills/engineering/tdd/SKILL.md', 'a'.repeat(40), '100755')]), { status: 'ahead', files: [] });
    expect(r.status, r.out).toBe(0);
    expect(r.writes).toEqual([]);
    expect(r.said).toEqual([expect.stringMatching(/`skills\/engineering\/tdd\/SKILL\.md` \(an executable\)/)]);
  });

  test("plain files: the pull request's body carries his compare view's line counts, read in the one compare call", () => {
    const r = press(withTheirs([blob('skills/engineering/tdd/SKILL.md', 'a'.repeat(40))]), { status: 'ahead', files: [{ filename: 'skills/engineering/tdd/SKILL.md', additions: 5, deletions: 2 }] });
    expect(r.status, r.out).toBe(0);
    const pr = JSON.parse(r.writes.find((w) => w.url.endsWith('/repos/o/r/pulls'))!.body);
    const summary = pmListOf(pr.body, ['site-agents/skills/mattpocock/UPSTREAM.md'])!.summary!;
    expect(summary).toContain('`skills/engineering/tdd/SKILL.md`: changed, 5 lines added and 2 removed');
    expect(summary).toContain(compareUrl(OLD, NEW));
  });
});
