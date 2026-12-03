// #253: a GitHub client that can read and never write. review-context.ts hands
// it to reviewFollowUps (follow-ups-github.ts), which only reads, so nothing
// the Reviewer's context gathers can change an issue, a label or a comment.
// tests/site-agents-follow-ups-hardening.spec.ts proves it.

import type { Client } from './follow-ups-github.ts';

/** Passes `api` and `all` through; every `post` (any method) throws before it reaches GitHub. */
export function readOnly(gh: Pick<Client, 'api' | 'all'>): Client {
  return {
    api: <T>(path: string) => gh.api<T>(path),
    all: <T>(path: string, cap?: number) => gh.all<T>(path, cap),
    post: async <T>(path: string, _body: unknown, method = 'POST'): Promise<T> => {
      throw new Error(`read-only client: refused ${method} ${path}`);
    },
  };
}
