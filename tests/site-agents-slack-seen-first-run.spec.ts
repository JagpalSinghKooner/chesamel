// #1237: the first Slack message after #1229 (#1164) failed. With no
// `slack-seen` branch yet, `head()` made the orphan commit and the branch
// (it was there afterwards), then read the branch straight back and got a
// 404: GitHub hadn't caught up with its own write (run 48512153963, the
// ticket's comment of 10 Dec 2026, 09:29). A 422 on the create was also
// swallowed with its body unlogged.
//
// Now a created branch is used at once (its commit and tree are known, so
// nothing is read back), a 422 counts as "made by another run" only once the
// branch reads back (tried a few times), and every refused git call's body
// is logged. These tests run seenHead() against a fake GitHub.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { SEEN_BRANCH, SEEN_FILE } from '../.github/agents/slack-signed.ts';
import { READ_BACK_TRIES, seenHead, type SeenGit } from '../.github/agents/slack-seen-head.ts';

class Refused extends Error {
  status: number;
  constructor(method: string, path: string, status: number, body: string) {
    super(`${method} ${path}: ${status} ${body}`);
    this.status = status;
  }
}

const REF = `/git/ref/heads/${SEEN_BRANCH}`;
const NOT_FOUND = '{"message":"Not Found","status":"404"}';

/** A fake GitHub: `refReads` answers each GET of the branch in turn (a sha, or a status refused). */
function fakeGit(opts: { refReads: (string | number)[]; createRef?: number; createBody?: string; treeStatus?: number }) {
  const calls: string[] = [];
  const posted: { path: string; body: unknown }[] = [];
  let reads = 0;
  const git: SeenGit = {
    async api<T>(path: string): Promise<T> {
      calls.push(`GET ${path}`);
      if (path !== REF) throw new Error(`unexpected read ${path}`);
      const answer = opts.refReads[Math.min(reads++, opts.refReads.length - 1)];
      if (typeof answer === 'number') throw new Refused('GET', path, answer, answer === 404 ? NOT_FOUND : '{"message":"Server Error"}');
      return { object: { sha: answer } } as T;
    },
    async post<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
      calls.push(`${method} ${path}`);
      posted.push({ path, body });
      if (path === '/git/trees') {
        if (opts.treeStatus) throw new Refused(method, path, opts.treeStatus, '{"message":"Resource not accessible by integration"}');
        return { sha: 'tree1' } as T;
      }
      if (path === '/git/commits') return { sha: 'commit1' } as T;
      if (path === '/git/refs') {
        if (opts.createRef && opts.createRef !== 201) throw new Refused(method, path, opts.createRef, opts.createBody ?? '{"message":"Reference already exists"}');
        return { ref: `refs/heads/${SEEN_BRANCH}`, object: { sha: 'commit1' } } as T;
      }
      throw new Error(`unexpected write ${method} ${path}`);
    },
  };
  const logs: string[] = [];
  const sleeps: number[] = [];
  const deps = { log: (l: string) => logs.push(l), sleep: async (ms: number) => void sleeps.push(ms) };
  return { git, deps, calls, posted, logs, sleeps };
}

test('an existing branch is read once and used as it is', async () => {
  const f = fakeGit({ refReads: ['abc123'] });
  expect(await seenHead(f.git, f.deps)).toEqual({ sha: 'abc123', fresh: false });
  expect(f.calls).toEqual([`GET ${REF}`]);
  expect(f.logs).toEqual([]);
});

test('first run: the branch is made and used at once, with no read after the create (the 09:12 404)', async () => {
  // Every read of the branch 404s, as GitHub's did straight after its own create.
  const f = fakeGit({ refReads: [404], createRef: 201 });
  expect(await seenHead(f.git, f.deps)).toEqual({ sha: 'commit1', tree: 'tree1', fresh: true });
  expect(f.calls).toEqual([`GET ${REF}`, 'POST /git/trees', 'POST /git/commits', 'POST /git/refs']);
  const [tree, commit, ref] = f.posted.map((p) => p.body as Record<string, unknown>);
  expect((tree.tree as { path: string; content: string }[]).map((t) => [t.path, t.content.length > 0])).toEqual([
    ['README.md', true],
    [SEEN_FILE, true],
  ]);
  expect((tree.tree as { path: string; content: string }[])[1].content).toBe('[]\n');
  expect(commit).toMatchObject({ tree: 'tree1', parents: [] });
  expect(String(commit.message)).toContain('[CF-Pages-Skip]');
  expect(ref).toEqual({ ref: `refs/heads/${SEEN_BRANCH}`, sha: 'commit1' });
  expect(f.sleeps).toEqual([]);
});

test('a 422 on the create counts as another run only once the branch reads back, tried again while it 404s', async () => {
  const f = fakeGit({ refReads: [404, 404, 404, 'other9'], createRef: 422 });
  expect(await seenHead(f.git, f.deps)).toEqual({ sha: 'other9', fresh: false });
  expect(f.calls.filter((c) => c === `GET ${REF}`)).toHaveLength(4);
  expect(f.sleeps.length).toBe(2);
  // The 422's body is logged, so the run shows why.
  expect(f.logs.join('\n')).toContain('POST /git/refs: 422 {"message":"Reference already exists"}');
});

test('a 422 whose branch never reads back fails the step with the reason', async () => {
  const f = fakeGit({ refReads: [404], createRef: 422, createBody: '{"message":"Reference update failed"}' });
  const error = await seenHead(f.git, f.deps).then(
    () => null,
    (e: Error) => e,
  );
  expect(error?.message).toContain('Reference update failed');
  expect(error?.message).toContain(`${READ_BACK_TRIES}`);
  expect(f.calls.filter((c) => c === `GET ${REF}`)).toHaveLength(1 + READ_BACK_TRIES);
  expect(f.logs.join('\n')).toContain('POST /git/refs: 422 {"message":"Reference update failed"}');
});

test('any other refusal of the create fails at once, its body logged', async () => {
  const f = fakeGit({ refReads: [404], createRef: 403, createBody: '{"message":"Resource not accessible by integration"}' });
  await expect(seenHead(f.git, f.deps)).rejects.toThrow('POST /git/refs: 403');
  expect(f.logs.join('\n')).toContain('POST /git/refs: 403 {"message":"Resource not accessible by integration"}');
  expect(f.calls.filter((c) => c === `GET ${REF}`)).toHaveLength(1);
});

test("a refused tree or a branch read that isn't a 404 is logged and fails", async () => {
  const tree = fakeGit({ refReads: [404], treeStatus: 403 });
  await expect(seenHead(tree.git, tree.deps)).rejects.toThrow('POST /git/trees: 403');
  expect(tree.logs.join('\n')).toContain('Resource not accessible by integration');

  const read = fakeGit({ refReads: [500] });
  await expect(seenHead(read.git, read.deps)).rejects.toThrow(`GET ${REF}: 500`);
  expect(read.logs.join('\n')).toContain('Server Error');
  expect(read.calls).toEqual([`GET ${REF}`]);
});

test('the seen step uses seenHead() and, on a fresh branch, reads no file or commit back', () => {
  const run = readFileSync('.github/agents/slack-signed-run.ts', 'utf8');
  expect(run).toContain("from './slack-seen-head.ts'");
  expect(run).toMatch(/seenHead\(/);
  // The old swallow of any 422 is gone.
  expect(run).not.toMatch(/status !== 422\) throw e; \/\/ another run made it first/);
  expect(run).toMatch(/head\.fresh/);
});
