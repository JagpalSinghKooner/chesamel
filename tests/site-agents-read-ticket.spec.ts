import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #1039: `gh issue view <n> --comments` with an App token printed nothing and
// exited 0 on four local windows, so each saw an empty ticket. A local window
// reads a ticket with scripts/read-ticket.mjs instead: it mints the reader token
// itself, prints the title, labels, body and every comment, and fails loudly
// (nothing on stdout, a non-zero exit) whenever it can't print all of them.

const REPO = 'JagpalSinghKooner/chesamel';
const READER_TOKEN = 'ghs_reader0123456789abcdefghijABCD';

type Comment = { user: { login: string }; created_at: string; body: string };
type World = {
  issue?: { status: number; body: unknown };
  comments: Comment[];
  /** Drop every comment past this many, as an answer that comes back short. */
  serveOnly?: number;
};

let dir: string;
let server: Server;
let api: string;
let world: World = { comments: [] };
const minted: unknown[] = [];
const authorisations: string[] = [];

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
const READER_KEYS = { 'chesamel-reader-app-id': '3', 'chesamel-reader-private-key': pem };

function comment(i: number, login = 'chesamel-bot[bot]'): Comment {
  return { user: { login }, created_at: `2026-12-08T10:${String(i % 60).padStart(2, '0')}:00Z`, body: `Comment number ${i}.` };
}

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'read-ticket-'));
  // A stand-in for macOS's `security`, as in tests/local-token-guard.spec.ts.
  const fake = join(dir, 'security');
  writeFileSync(
    fake,
    `#!/usr/bin/env node
const [cmd, , service] = process.argv.slice(2);
if (cmd === 'lock-keychain') process.exit(0);
const value = JSON.parse(process.env.FAKE_KEYCHAIN || '{}')[service];
if (value === undefined) { process.stderr.write('security: The specified item could not be found in the keychain.\\n'); process.exit(44); }
process.stdout.write(value + '\\n');
`,
  );
  chmodSync(fake, 0o755);

  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://x');
      const send = (status: number, data: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      if (url.pathname === `/repos/${REPO}/installation`) return send(200, { id: 42 });
      if (url.pathname === '/app/installations/42/access_tokens') {
        minted.push(JSON.parse(body || '{}'));
        return send(201, { token: READER_TOKEN });
      }
      authorisations.push(String(req.headers.authorization));
      const issue = url.pathname.match(new RegExp(`^/repos/${REPO}/issues/(\\d+)$`));
      if (issue) return send(world.issue?.status ?? 200, world.issue?.body);
      const comments = url.pathname.match(new RegExp(`^/repos/${REPO}/issues/(\\d+)/comments$`));
      if (comments) {
        const perPage = Number(url.searchParams.get('per_page') ?? 30);
        const page = Number(url.searchParams.get('page') ?? 1);
        const all = world.comments.slice(0, world.serveOnly ?? world.comments.length);
        return send(200, all.slice((page - 1) * perPage, page * perPage));
      }
      send(404, { message: 'Not Found' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  api = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

test.beforeEach(() => {
  minted.length = 0;
  authorisations.length = 0;
});

function read(args: string[], keychain: Record<string, string> = READER_KEYS) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      BOT_TOKEN_SECURITY: join(dir, 'security'),
      BOT_TOKEN_API: api,
      READ_TICKET_API: api,
      FAKE_KEYCHAIN: JSON.stringify(keychain),
      // A token already in the window is never what the script reads with.
      GH_TOKEN: 'ghs_someone_elses_token_0123456789',
    };
    const child = spawn('node', ['scripts/read-ticket.mjs', ...args], { env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function issue(comments: number, extra: Record<string, unknown> = {}) {
  return {
    status: 200,
    body: {
      number: 1039,
      title: 'Read tickets without gh issue view --comments',
      state: 'open',
      user: { login: 'chesamel-bot[bot]' },
      labels: [{ name: 'ready-for-agent' }, { name: 'role:harness-developer' }],
      body: '## What to build\n\nA small read script.',
      comments,
      ...extra,
    },
  };
}

test('prints the title, labels, body and every comment, read with the reader token', async () => {
  world = {
    issue: issue(3),
    comments: [comment(1, 'JagpalSinghKooner'), comment(2), comment(3, 'someone-else')],
  };
  const r = await read(['1039']);
  expect(r.code, r.stderr).toBe(0);
  expect(r.stdout).toContain('# #1039: Read tickets without gh issue view --comments');
  expect(r.stdout).toContain('Labels: ready-for-agent, role:harness-developer');
  expect(r.stdout).toContain('State: open');
  expect(r.stdout).toContain('Author: chesamel-bot[bot]');
  expect(r.stdout).toContain('## What to build\n\nA small read script.');
  expect(r.stdout).toContain('## Comments (3, oldest first)');
  expect(r.stdout).toContain('### JagpalSinghKooner, 2026-12-08T10:01:00Z\n\nComment number 1.');
  expect(r.stdout).toContain('### chesamel-bot[bot], 2026-12-08T10:02:00Z\n\nComment number 2.');
  expect(r.stdout).toContain('### someone-else, 2026-12-08T10:03:00Z\n\nComment number 3.');
  expect(r.stdout.indexOf('Comment number 1.')).toBeLessThan(r.stdout.indexOf('Comment number 3.'));

  // The reader App's own rights, and every read with its token, never GH_TOKEN.
  expect(minted).toEqual([{ repositories: ['chesamel'], permissions: expect.objectContaining({ issues: 'read', checks: 'read' }) }]);
  expect(authorisations.length).toBeGreaterThan(0);
  for (const a of authorisations) expect(a).toBe(`Bearer ${READER_TOKEN}`);
});

test('reads every page of comments, past the first 100', async () => {
  world = { issue: issue(230), comments: Array.from({ length: 230 }, (_, i) => comment(i + 1)) };
  const r = await read(['1039']);
  expect(r.code, r.stderr).toBe(0);
  expect(r.stdout).toContain('## Comments (230, oldest first)');
  expect(r.stdout).toContain('Comment number 1.');
  expect(r.stdout).toContain('Comment number 230.');
  expect(r.stdout.match(/^### /gm)).toHaveLength(230);
});

test('a ticket with no comments says so', async () => {
  world = { issue: issue(0), comments: [] };
  const r = await read(['1039']);
  expect(r.code, r.stderr).toBe(0);
  expect(r.stdout).toContain('## Comments (0, oldest first)');
  expect(r.stdout).toContain('None.');
});

test('an empty body is printed as such, never as nothing', async () => {
  world = { issue: issue(0, { body: null }), comments: [] };
  const r = await read(['1039']);
  expect(r.code, r.stderr).toBe(0);
  expect(r.stdout).toContain('(The body is empty.)');
});

test.describe('it fails loudly: nothing on stdout and a non-zero exit', () => {
  test('when fewer comments come back than the ticket has', async () => {
    world = { issue: issue(5), comments: Array.from({ length: 5 }, (_, i) => comment(i + 1)), serveOnly: 3 };
    const r = await read(['1039']);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('read-ticket:');
    expect(r.stderr).toContain('3 of 5');
  });

  test('when GitHub refuses the ticket', async () => {
    world = { issue: { status: 404, body: { message: 'Not Found' } }, comments: [] };
    const r = await read(['1039']);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('GitHub 404');
  });

  test('when GitHub answers without a title', async () => {
    world = { issue: { status: 200, body: {} }, comments: [] };
    const r = await read(['1039']);
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('read-ticket:');
  });

  test('when the reader token cannot be minted', async () => {
    world = { issue: issue(0), comments: [] };
    const r = await read(['1039'], {});
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('read-ticket:');
    expect(authorisations).toEqual([]);
  });

  for (const args of [[], ['abc'], ['0'], ['12', '13'], ['#12']]) {
    test(`on a bad argument: ${JSON.stringify(args)}`, async () => {
      const r = await read(args);
      expect(r.code).not.toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('Usage: node scripts/read-ticket.mjs <issue number>');
    });
  }
});

test('the API seam takes only a local address', () => {
  const source = readFileSync('scripts/read-ticket.mjs', 'utf8');
  expect(source).toContain("'https://api.github.com'");
  expect(source).toMatch(/127\\\.0\\\.0\\\.1\|localhost/);
});

test.describe('the docs send a local window to the script, never to gh issue view --comments', () => {
  test('local-windows.md and handoff.md name the script', () => {
    for (const doc of ['docs/agents/local-windows.md', 'docs/agents/handoff.md']) {
      expect(readFileSync(doc, 'utf8'), doc).toContain('node scripts/read-ticket.mjs <n>');
    }
  });

  test('no doc under docs/agents tells anyone to read a ticket with --comments', () => {
    const docs = readdirSync('docs/agents', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.md') && !f.startsWith('hiccups'))
      .map((f) => join('docs/agents', f));
    for (const doc of [...docs, 'AGENTS.md']) {
      expect(readFileSync(doc, 'utf8'), doc).not.toMatch(/gh issue view[^`\n]*--comments/);
    }
  });
});
