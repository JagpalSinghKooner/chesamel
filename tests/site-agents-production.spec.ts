import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PRODUCTION_RED as ENGINE_RED, plan } from '../.github/agents/engine';
import { ticket } from '../.github/agents/fixtures';
import {
  PRODUCTION_URL,
  checkRunId,
  checkUrl,
  failedPages,
  greenComment,
  lastGood,
  pickDeployment,
  productionSection,
  redReport,
  type Deployment,
  type Run,
} from '../.github/agents/production-rules';
import { APPROVAL_ONLY_MARKER, PRODUCTION_RED as POLICY_RED, evaluate, report, type PolicyInput } from '../.github/policy/policy';

// The production safety net (#175, ADR-0010 decisions 6 and 7): the freeze in
// the dispatcher and the Policy check, the rollback's choices, the issue it
// opens, and the workflow rules.

const DEV = new Set(['role-developer.yml']);
const yml = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8');

test('one label: the engine and the Policy check read the same production-red', () => {
  expect(POLICY_RED).toBe('production-red');
  expect(ENGINE_RED).toBe(POLICY_RED);
});

// The freeze: the dispatcher

test('dispatcher: while production is red, no frontier ticket starts', () => {
  const tickets = [ticket(4), ticket(5)];
  expect(plan(tickets, DEV).start.map((s) => s.ticket)).toEqual([4, 5]);
  const held = plan(tickets, DEV, null, 301);
  expect(held.start).toEqual([]);
  expect(held.held).toContain('#301');
});

test('dispatcher: the fill step asks for an open production-red issue before planning', () => {
  const src = readFileSync('.github/agents/dispatch.ts', 'utf8');
  const fill = src.slice(src.indexOf('async function fill('));
  expect(fill.indexOf('await productionRed()')).toBeGreaterThan(-1);
  expect(fill.indexOf('await productionRed()')).toBeLessThan(fill.indexOf('const ready'));
  // Q2 on #175: fix rounds, rebases and Coordinator runs carry on.
  const event = src.slice(src.indexOf("if (process.env.STEP === 'event')"), src.indexOf("if (process.env.STEP !== 'fill')"));
  expect(event).not.toContain('productionRed');
});

// The freeze: the Policy check

const pr = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  author: 'chesamel-bot[bot]',
  headSha: 'head1',
  body: 'Ticket: #12',
  commitMessages: ['A change'],
  files: [{ filename: 'src/pages/index.astro', status: 'modified' }],
  reviews: [],
  isChangeRequest: false,
  ...over,
});

test('policy: a clean pull request passes while production is green', () => {
  expect(evaluate(pr()).conclusion).toBe('success');
  expect(evaluate(pr({ productionRed: null })).conclusion).toBe('success');
});

test("policy: while production is red, anyone else's pull request is held, never a fix round", () => {
  const result = evaluate(pr({ productionRed: 301 }));
  expect(result.conclusion).toBe('failure');
  expect(result.failures.map((f) => f.rule)).toEqual(['production-red']);
  expect(result.approvalOnly).toBe(true);
  const out = report(result);
  expect(out.title).toBe('Held while production is red (approval only)');
  expect(out.summary).toContain(APPROVAL_ONLY_MARKER);
  expect(out.summary).toContain('#301');
});

test("policy: the Project Manager's own pull request is never held, so their fix can merge", () => {
  expect(evaluate(pr({ author: 'JagpalSinghKooner', productionRed: 301 })).conclusion).toBe('success');
});

test("policy: the Project Manager's approval doesn't lift the hold; only closing the issue does", () => {
  const approved = [{ user: 'JagpalSinghKooner', state: 'APPROVED', commit_id: 'head1', submitted_at: '2026-12-02T10:00:00Z' }];
  const result = evaluate(pr({ productionRed: 301, reviews: approved }));
  expect(result.failures.map((f) => f.rule)).toEqual(['production-red']);
});

test('policy: held next to a risky path still only waits, next to attribution it does not', () => {
  const risky = evaluate(pr({ productionRed: 301, files: [{ filename: 'public/_redirects', status: 'modified' }] }));
  expect(risky.failures.map((f) => f.rule)).toEqual(['risky-path', 'production-red']);
  expect(risky.approvalOnly).toBe(true);
  const tagged = evaluate(pr({ productionRed: 301, body: 'Generated with [Claude Code](https://claude.com)' }));
  expect(tagged.approvalOnly).toBe(false);
  expect(report(tagged).summary).not.toContain(APPROVAL_ONLY_MARKER);
});

test('policy: run.ts reads the production hold for every pull request', () => {
  const src = readFileSync('.github/policy/run.ts', 'utf8');
  expect(src).toContain('const hold = await productionRed()');
  expect(src).toContain('input.productionRed = hold?.issue ?? null');
  expect(src).toContain('readHold(');
  // #218: the hold's rule reads every production-red issue, open or closed.
  expect(readFileSync('.github/policy/hold.ts', 'utf8')).toMatch(/issues\?state=all&labels=\$\{PRODUCTION_RED\}/);
});

// The check's report

test('check: the failing pages and their first error line come out of the smoke report', () => {
  const report = {
    suites: [
      {
        suites: [
          {
            specs: [
              { title: '/ loads without errors', ok: true, tests: [{ results: [{ status: 'passed' }] }] },
              {
                title: '/contact/ loads without errors',
                ok: false,
                tests: [{ results: [{ status: 'failed', error: { message: '\u001b[31mError: expect(received).toBe(expected)\u001b[39m\n\nExpected: 200\nReceived: 500' } }] }],
              },
            ],
          },
        ],
      },
    ],
  };
  expect(failedPages(report)).toEqual([{ page: '/contact/', error: 'Error: expect(received).toBe(expected)' }]);
});

test('check: a run that broke before any test still names a failure', () => {
  expect(failedPages({ suites: [], errors: [{ message: 'net::ERR_NAME_NOT_RESOLVED\nat …' }] })).toEqual([
    { page: '(the whole run)', error: 'net::ERR_NAME_NOT_RESOLVED' },
  ]);
});

// The cache-busting query (#216): Cloudflare Pages answers a page missing from
// the current deploy from its edge cache of an earlier deploy, so every load
// carries `?check=<run id>`.

test('check: every page URL carries the check query with the run id', () => {
  expect(checkUrl('/', '123456')).toBe('/?check=123456');
  expect(checkUrl('/contact/', 987)).toBe('/contact/?check=987');
  expect(checkUrl('/404', '1')).toBe('/404?check=1');
  expect(checkUrl('/insights/blog/page/2/', '42')).toBe('/insights/blog/page/2/?check=42');
  // A path that already has a query keeps it.
  expect(checkUrl('/search/?q=a', '7')).toBe('/search/?q=a&check=7');
  // On the production host the URL is the deploy plus the path and query.
  expect(new URL(checkUrl('/contact/', '55'), PRODUCTION_URL).href).toBe('https://chesamel.pages.dev/contact/?check=55');
});

test("check: the run id is the workflow run's id and attempt, or a timestamp for a local run", () => {
  expect(checkRunId({ GITHUB_RUN_ID: '19876543210', GITHUB_RUN_ATTEMPT: '2' })).toBe('19876543210-2');
  expect(checkRunId({ GITHUB_RUN_ID: '19876543210' })).toBe('19876543210-1');
  const before = Date.now();
  const local = Number(checkRunId({}));
  expect(local).toBeGreaterThanOrEqual(before);
  expect(local).toBeLessThanOrEqual(Date.now());
});

test('check: production.spec.ts loads every page through checkUrl, never a bare path', () => {
  const spec = readFileSync('tests/production.spec.ts', 'utf8');
  const gotos = spec.match(/page\.goto\([^)]*\)/g) ?? [];
  expect(gotos.length).toBeGreaterThan(0);
  for (const g of gotos) expect(g).toMatch(/^page\.goto\(checkUrl\(path, runId\)/);
  expect(spec).toContain('const runId = checkRunId();');
  expect(spec).not.toMatch(/\.(request|fetch|get)\(/);
});

// The rollback's choices

const run = (head_sha: string, over: Partial<Run> = {}): Run => ({ head_sha, conclusion: 'success', event: 'push', created_at: '2026-12-01T10:00:00Z', ...over });

test('rollback: the last good deploy is the newest passing check after a merge, never the commit that failed', () => {
  const runs = [
    run('old', { created_at: '2026-11-30T10:00:00Z' }),
    run('newer', { created_at: '2026-12-01T10:00:00Z' }),
    run('manual', { event: 'workflow_dispatch', created_at: '2026-12-02T09:00:00Z' }),
    run('broke', { conclusion: 'failure', created_at: '2026-12-02T10:00:00Z' }),
    run('failed-now', { created_at: '2026-12-02T11:00:00Z' }),
  ];
  expect(lastGood(runs, 'failed-now')).toBe('newer');
  expect(lastGood([], 'x')).toBeNull();
});

const dep = (id: string, sha: string, over: Partial<Deployment> = {}): Deployment => ({
  id,
  environment: 'production',
  created_on: '2026-12-01T10:00:00Z',
  deployment_trigger: { metadata: { commit_hash: sha } },
  latest_stage: { name: 'deploy', status: 'success' },
  ...over,
});

test("rollback: the target is the good commit's newest finished production deployment", () => {
  const deployments = [
    dep('preview', 'good', { environment: 'preview', created_on: '2026-12-02T12:00:00Z' }),
    dep('broken-build', 'good', { latest_stage: { name: 'build', status: 'failure' }, created_on: '2026-12-02T11:00:00Z' }),
    dep('first', 'good', { created_on: '2026-12-01T10:00:00Z' }),
    dep('retry', 'good', { created_on: '2026-12-01T11:00:00Z' }),
    dep('other', 'bad', { created_on: '2026-12-02T13:00:00Z' }),
  ];
  expect(pickDeployment(deployments, 'good')?.id).toBe('retry');
  expect(pickDeployment(deployments, 'missing')).toBeNull();
});

// The production-red issue

test('issue: it @mentions the Project Manager and names the merge, the pages, the rollback and the run', () => {
  const { title, body } = redReport({
    sha: 'abcdef1234567890',
    pull: { number: 190, title: 'Contact form' },
    failures: [{ page: '/contact/', error: 'Expected: 200' }],
    rollback: { rolledBack: true, goodSha: '1234567aaaa', deployment: 'f64788e9', stillFailing: [] },
    runUrl: 'https://github.com/o/r/actions/runs/1',
    url: PRODUCTION_URL,
  });
  expect(title).toBe('Production is red after #190');
  expect(body).toContain('@JagpalSinghKooner');
  expect(body).toContain('#190 (Contact form), commit abcdef1');
  expect(body).toContain('- `/contact/`: Expected: 200');
  expect(body).toContain('**Rolled back** to deployment `f64788e9`');
  expect(body).toContain('every page answered 200');
  expect(body).toContain('https://github.com/o/r/actions/runs/1');
  expect(body).toContain('Closing it lifts both');
});

test('issue: when nothing was rolled back it says why, loudly', () => {
  const { body } = redReport({
    sha: 'abcdef1234567890',
    failures: [],
    rollback: { rolledBack: false, reason: 'Cloudflare API GET /: 403 10000 Authentication error' },
    runUrl: 'u',
    url: PRODUCTION_URL,
  });
  expect(body).toContain('**Not rolled back:** Cloudflare API GET /: 403 10000 Authentication error. Production may still be broken.');
  expect(body).toContain('(no page named: see the run)');
});

test('issue: a green run only comments, and the status section shows red or green with the last good deploy', () => {
  expect(greenComment('abcdef1234', 'u')).toContain('close this issue to lift the hold');
  expect(productionSection({ redIssue: 301, lastGoodSha: 'abcdef1234' })).toContain('**Red:** #301');
  expect(productionSection({ redIssue: null, lastGoodSha: 'abcdef1234', lastGoodAt: '2 Dec 2026, 14:00' })).toBe(
    '## Production\n\n**Green.**\nLast good deploy: commit abcdef1, checked 2 Dec 2026, 14:00.',
  );
  expect(productionSection({ redIssue: null, lastGoodSha: null })).toContain('none yet');
});

// The workflows

test('production-check.yml: runs after every merge to main, once Cloudflare Pages is green, never cancelled', () => {
  const w = yml('production-check.yml');
  expect(w).toMatch(/on:\n\s+push:\n\s+branches: \[main\]/);
  expect(w).toContain('check_name=Cloudflare%20Pages');
  expect(w).toMatch(/concurrency:\n\s+group: production-check\n\s+cancel-in-progress: false/);
  expect(w).toMatch(/^permissions: \{\}$/m);
});

test('production-check.yml: the page check is production.spec.ts, retried once on the failing pages only', () => {
  const w = yml('production-check.yml');
  expect(w).toContain('npx playwright test tests/production.spec.ts --workers=1 --reporter=list,json');
  expect(w).toContain('npx playwright test tests/production.spec.ts --last-failed --workers=1 --reporter=list,json');
  expect(w.match(/npx playwright test /g)).toHaveLength(2);
});

test('production-check.yml: the Cloudflare token is used only by the rollback step, and the job running npm holds no secret', () => {
  const w = yml('production-check.yml');
  expect(w.match(/secrets\.CLOUDFLARE_API_TOKEN/g)).toHaveLength(1);
  const step = w.slice(w.indexOf('- name: Roll back to the last good deploy'), w.indexOf('- id: token\n        if: always()'));
  expect(step).toContain('secrets.CLOUDFLARE_API_TOKEN');
  const check = w.slice(w.indexOf('  check:'), w.indexOf('  rollback:'));
  expect(check).not.toMatch(/secrets\.|environment:/);
  const rest = w.slice(w.indexOf('  rollback:'));
  expect(rest).not.toMatch(/npm (ci|install)|npx /);
});

test('production-check.yml: a manual run with a url only reports', () => {
  const w = yml('production-check.yml');
  // #287: the rollback and green jobs act only on push, which already excludes
  // every manual run, with or without a url.
  for (const job of ['rollback', 'green']) {
    const jobIf = w.slice(w.indexOf(`\n  ${job}:\n`)).match(/^ {4}if: .*$/m)?.[0] ?? '';
    expect(jobIf).toContain("github.event_name == 'push'");
    expect(jobIf).not.toContain('inputs.url');
  }
});

test('production-hold.yml: a production-red change re-runs every Policy check, and closing it wakes the dispatcher', () => {
  const w = yml('production-hold.yml');
  expect(w).toMatch(/issues:\n\s+types: \[opened, reopened, closed, labeled, unlabeled\]/);
  expect(w).toContain("github.event.label.name == 'production-red'");
  expect(w).toContain("contains(github.event.issue.labels.*.name, 'production-red')");
  // #377: one policy.yml run on main per open pull request, which posts as chesamel-bot.
  expect(w).toContain('gh workflow run policy.yml --repo "$GITHUB_REPOSITORY" --ref main -f pr="$n"');
  expect(w).toMatch(/ref: main\n/);
  expect(w).not.toMatch(/npm (ci|install)|npx /);
  expect(w).toContain('kind: "manual"');
  // #218: only the comment job, as chesamel-bot, holds a secret.
  const before = w.slice(0, w.indexOf('  comment:'));
  expect(before).not.toMatch(/secrets\.|environment:/);
});
