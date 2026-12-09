import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// #418: a `rebase` run whose merge of `main` changes the pull request's diff
// left the body describing the old branch (#304's stale token names, hiccup
// 2026-12-04-231-body-stale-after-main-merge.md), and the next `Agent review`
// spent a counted round on it. Settled 5 Dec 2026: a rebase run gets the pull
// request's current body in its context file, as a fix run does since #337,
// and edits it in place. The Follow-ups kept check stays on fix runs only
// (out of scope on #418).

const context = readFileSync('.github/agents/context.ts', 'utf8');

test.describe('context.ts', () => {
  test('reads the pull request body in fix and rebase mode', () => {
    expect(context).toMatch(/if \(\(mode === 'fix' \|\| mode === 'rebase'\) && pr\)/);
  });

  test('reads the review and writes body_before for fix runs only', () => {
    expect(context).toMatch(/if \(mode === 'fix'\) \{[^}]*body_before=/);
    expect(context).toMatch(/if \(mode === 'fix'\) \{[\s\S]*\/pulls\/\$\{pr\}\/reviews/);
  });

  test("the rebase run's body section says when to edit it and never to rebuild it", () => {
    expect(context).toContain("mode === 'rebase'");
    expect(context).toContain("changed the pull request's diff so this body no longer describes it");
    expect(context).toContain('never rebuild it from the diff (#418)');
    expect(context).toContain('(#418)');
  });

  test('the body still comes only from a pull request the Project Manager or chesamel-bot opened', () => {
    expect(context).toMatch(/if \(isTrusted\(pull\.user\?\.login\)\)/);
  });
});

for (const r of ['developer', 'content-writer', 'seo-specialist', 'harness-developer']) {
  test(`run-${r}.md tells a rebase run to edit a stale body in place`, () => {
    const md = readFileSync(`.github/agents/run-${r}.md`, 'utf8');
    const rebase = md.slice(md.indexOf('### Mode `rebase`'), md.indexOf('### Mode `fix`'));
    expect(rebase).toContain('(#418)');
    expect(rebase).toContain('git diff origin/main...HEAD');
    // #1161: the push job replaces the body from the model's file.
    expect(rebase).toContain('copy the body to `.site-agent/pr.md`');
    expect(rebase).toContain('the push job replaces the body of #{PR} with it');
    expect(rebase).not.toContain('gh pr edit');
    expect(rebase).toContain('Never rebuild the body from the diff');
    expect(rebase).toContain('`existing: #n`');
  });
}

test('the report job still checks lost follow-ups on fix runs only (out of scope, #418)', () => {
  expect(readFileSync('.github/agents/report.ts', 'utf8')).toContain("mode === 'fix' && bodyBefore");
});

const fixed = [
  '2026-12-02-158-fix-round-body-unreadable.md',
  '2026-12-02-85-fix-round-cannot-edit-pr-body.md',
  '2026-12-03-229-fix-round-cannot-read-pr-body.md',
  '2026-12-03-87-fix-round-rebuilds-body-again.md',
  '2026-12-03-87-fix-run-cannot-read-pr-body.md',
  '2026-12-04-229-body-rebuild-drops-existing.md',
  '2026-12-04-229-fix-round-rebuilds-body.md',
  '2026-12-04-231-fix-round-cannot-read-pr-body.md',
];

const followUp = (f: string) => /^followUp: (.*)$/m.exec(readFileSync(`docs/agents/hiccups/${f}`, 'utf8'))?.[1] ?? '';

for (const f of fixed) {
  test(`${f} is marked fixed in #337`, () => {
    expect(followUp(f)).toMatch(/^Fixed in #337/);
  });
}

test('the stale-body-after-merge hiccup is marked fixed in #418', () => {
  expect(followUp('2026-12-04-231-body-stale-after-main-merge.md')).toMatch(/^Fixed in #418/);
});
