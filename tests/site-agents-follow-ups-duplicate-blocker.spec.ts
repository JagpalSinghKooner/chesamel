import { test, expect } from '@playwright/test';
import { addBlockers, alreadyBlocks, type Client } from '../.github/agents/follow-ups-github';

// #306: GitHub refuses a duplicate `blocked_by` link with HTTP 422 "Target
// issue has already been taken" (tested on #175, 4 Dec 2026). addBlockers
// treats only that as "already linked"; any other error still fails the run.

const ALREADY_TAKEN = '{"message":"An error occurred while adding the blocking issue to the issue. Validation failed: Target issue has already been taken","status":"422"}';

/** An error shaped like github.ts's HttpError (github.ts can't be imported without a token). */
const httpError = (status: number, body: string, path = '/issues/175/dependencies/blocked_by') =>
  Object.assign(new Error(`POST ${path}: ${status} ${body}`), { status });

/** A client whose blocker listing fails and whose blocker POST answers `refuse(id)` with an error, or links it. */
function fake(refuse: (id: number) => Error | null) {
  const linked: number[] = [];
  const posts: number[] = [];
  const gh: Client = {
    api: async () => {
      throw new Error('unexpected GET');
    },
    all: async () => {
      throw httpError(502, 'blocker listing failed');
    },
    post: async <T>(_path: string, body: any) => {
      posts.push(body.issue_id);
      const e = refuse(body.issue_id);
      if (e) throw e;
      linked.push(body.issue_id);
      return undefined as T;
    },
  };
  return { gh, linked, posts };
}

async function capture(fn: () => Promise<unknown>) {
  const logs: string[] = [];
  const log = console.log;
  const warn = console.warn;
  console.log = (...a: unknown[]) => void logs.push(a.join(' '));
  console.warn = (...a: unknown[]) => void logs.push(a.join(' '));
  try {
    await fn();
  } finally {
    console.log = log;
    console.warn = warn;
  }
  return logs;
}

test.describe('#306: alreadyBlocks', () => {
  test("a 422 whose message says 'already been taken' is already linked", () => {
    expect(alreadyBlocks(httpError(422, ALREADY_TAKEN))).toBe(true);
  });

  test('a 422 with other text, another status, or a non-error is not', () => {
    expect(alreadyBlocks(httpError(422, '{"message":"Validation failed: Issue is closed","status":"422"}'))).toBe(false);
    expect(alreadyBlocks(httpError(500, ALREADY_TAKEN))).toBe(false);
    expect(alreadyBlocks(httpError(403, 'Resource not accessible by integration'))).toBe(false);
    expect(alreadyBlocks(new Error('already been taken'))).toBe(false);
    expect(alreadyBlocks(null)).toBe(false);
    expect(alreadyBlocks('422 already been taken')).toBe(false);
  });
});

test.describe('#306: addBlockers when the listing fails', () => {
  const blockers = [
    { number: 170, id: 6745630113 },
    { number: 171, id: 6745630114 },
    { number: 172, id: 6745630115 },
  ];

  test("a 422 'already been taken' logs a notice and still adds the other blockers", async () => {
    const g = fake((id) => (id === 6745630113 ? httpError(422, ALREADY_TAKEN) : null));
    const logs = await capture(() => addBlockers(g.gh, 175, blockers, false));
    expect(g.posts).toEqual([6745630113, 6745630114, 6745630115]);
    expect(g.linked).toEqual([6745630114, 6745630115]);
    expect(logs).toContain('::notice::#170 already blocks #175');
    expect(logs).toContain('Added the missing blocker #171 to #175');
    expect(logs).toContain('Added the missing blocker #172 to #175');
    expect(logs).not.toContain('Added the missing blocker #170 to #175');
  });

  test('every blocker already there: the run carries on and links nothing', async () => {
    const g = fake(() => httpError(422, ALREADY_TAKEN));
    await expect(addBlockers(g.gh, 175, blockers, false)).resolves.toBeUndefined();
    expect(g.posts).toHaveLength(3);
    expect(g.linked).toEqual([]);
  });

  test('a 422 with other text throws and adds nothing after it', async () => {
    const g = fake((id) => (id === 6745630114 ? httpError(422, '{"message":"Validation failed: Issue is closed","status":"422"}') : null));
    await expect(capture(() => addBlockers(g.gh, 175, blockers, false))).rejects.toThrow('Issue is closed');
    expect(g.posts).toEqual([6745630113, 6745630114]);
    expect(g.linked).toEqual([6745630113]);
  });

  test("a 500 throws, even with 'already been taken' in its body", async () => {
    const g = fake((id) => (id === 6745630113 ? httpError(500, ALREADY_TAKEN) : null));
    await expect(capture(() => addBlockers(g.gh, 175, blockers, false))).rejects.toThrow(': 500 ');
    expect(g.posts).toEqual([6745630113]);
    expect(g.linked).toEqual([]);
  });

  test('a ticket this run just opened posts each blocker without listing', async () => {
    const g = fake(() => null);
    const logs = await capture(() => addBlockers(g.gh, 175, blockers, true));
    expect(g.linked).toEqual([6745630113, 6745630114, 6745630115]);
    expect(logs).toEqual([]);
  });
});
