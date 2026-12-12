import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { unpinnedUses, usesRefs } from '../.github/agents/pinned-actions.ts';

// #1173 (ADR-0019 decision 4): every `uses:` in a workflow or one of our own
// actions names a full commit SHA, with the version in a comment, so a moved
// tag or branch can never change what runs with our secrets. Our own actions
// too: by SHA, never `@main`.

const workflowFiles = readdirSync('.github/workflows')
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => `.github/workflows/${f}`);
const actionFiles = readdirSync('.github/actions')
  .map((d) => `.github/actions/${d}/action.yml`)
  .filter((f) => existsSync(f));
const files = [...workflowFiles, ...actionFiles];

test.describe('unpinnedUses', () => {
  const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';

  test('a full SHA with its version in a comment passes', () => {
    expect(unpinnedUses(`      - uses: actions/checkout@${sha} # v7.0.1\n`)).toEqual([]);
    expect(unpinnedUses(`        uses: JagpalSinghKooner/chesamel/.github/actions/api-budget@${sha} # main, 10 Dec 2026\n`)).toEqual([]);
  });

  test('a tag, a branch or a short SHA fails, naming the line', () => {
    const text = ['steps:', '  - uses: actions/checkout@v7', '  - uses: owner/repo/.github/actions/x@main', `  - uses: actions/setup-node@${sha.slice(0, 7)} # v7`].join('\n');
    expect(unpinnedUses(text)).toEqual([
      { line: 2, ref: 'actions/checkout@v7', why: 'not a full commit SHA' },
      { line: 3, ref: 'owner/repo/.github/actions/x@main', why: 'not a full commit SHA' },
      { line: 4, ref: `actions/setup-node@${sha.slice(0, 7)}`, why: 'not a full commit SHA' },
    ]);
  });

  test('a SHA with no version comment fails', () => {
    expect(unpinnedUses(`  - uses: actions/checkout@${sha}\n`)).toEqual([{ line: 1, ref: `actions/checkout@${sha}`, why: 'no version comment' }]);
  });

  test('a quoted ref, a local path and a docker image fail too', () => {
    expect(unpinnedUses(`  - uses: "actions/checkout@v7"\n  - uses: ./.github/actions/gh-api-limit\n  - uses: docker://alpine:3`).map((u) => u.ref)).toEqual([
      'actions/checkout@v7',
      './.github/actions/gh-api-limit',
      'docker://alpine:3',
    ]);
  });

  test('a uses: inside a run script or a comment is not a step', () => {
    expect(unpinnedUses('  - run: echo "uses: actions/checkout@v7"\n  # uses: actions/checkout@v7\n')).toEqual([]);
  });
});

test('there are workflows and actions to check', () => {
  expect(workflowFiles.length).toBeGreaterThan(20);
  expect(files.flatMap((f) => usesRefs(readFileSync(f, 'utf8'))).length).toBeGreaterThan(300);
});

for (const file of files) {
  test(`${file}: every uses: names a full commit SHA with its version (#1173)`, () => {
    expect(unpinnedUses(readFileSync(file, 'utf8'))).toEqual([]);
  });
}

test('each action is pinned to one commit and one version everywhere (#1173)', () => {
  const seen = new Map<string, Set<string>>();
  for (const f of files) {
    for (const u of usesRefs(readFileSync(f, 'utf8'))) {
      const [action] = u.ref.split('@');
      seen.set(action, (seen.get(action) ?? new Set()).add(`${u.ref} # ${u.comment}`));
    }
  }
  const split = [...seen].filter(([, pins]) => pins.size > 1).map(([action, pins]) => `${action}: ${[...pins].join(', ')}`);
  expect(split).toEqual([]);
});

test('our own actions are referenced by SHA, never @main (#1173)', () => {
  const own = files.flatMap((f) => usesRefs(readFileSync(f, 'utf8'))).filter((u) => u.ref.startsWith('JagpalSinghKooner/chesamel/'));
  expect(own.length).toBeGreaterThan(0);
  for (const u of own) expect(u.ref).toMatch(/@[0-9a-f]{40}$/);
});
