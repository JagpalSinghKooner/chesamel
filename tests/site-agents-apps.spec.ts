import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { ALLOWANCE_TOKENS, JOBS, PUSH_TOKENS, RECORDS_TOKENS, SECRETS, SETTINGS_TOKENS, SLACK_LOGIN, SLACK_SECRETS, SLACK_SECRET_WORKFLOWS, type App } from '../.github/agents/apps.ts';

// #465 (ADR-0012 decision 8): every workflow job that mints an App token is
// on the map in .github/agents/apps.ts, with that App's secrets, so a new job
// can't spend the wrong App's 5,000 calls an hour without saying so.

const MINT = 'uses: actions/create-github-app-token@';
const files = readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'));

// The same parsing as tests/site-agents-api-budget.spec.ts.
function jobs(text: string): { name: string; steps: string[] }[] {
  const body = text.slice(text.indexOf('\njobs:\n'));
  return body
    .split(/\n(?=  [A-Za-z0-9_-]+:\s*\n)/)
    .slice(1)
    .map((job) => ({
      name: job.match(/^ {2}([A-Za-z0-9_-]+):/)![1],
      steps: job.split(/\n(?= {6}- )/).slice(1),
    }));
}

const mints = files.flatMap((file) =>
  jobs(readFileSync(`.github/workflows/${file}`, 'utf8')).flatMap((job) =>
    job.steps
      .filter((s) => s.includes(MINT))
      .map((step) => ({ job: `${file}:${job.name}`, id: step.match(/^ {6}- id: ([A-Za-z0-9_-]+)\n/)?.[1] ?? '', step })),
  ),
);

const tokens = mints.filter((m) => m.id === 'token');
const extra = mints.filter((m) => m.id !== 'token');
const value = (step: string, key: string) => step.match(new RegExp(`^ {10}${key}: (.*)$`, 'm'))?.[1].trim();

test('apps: every mint step has an id', () => {
  expect(mints.filter((m) => !m.id).map((m) => m.job)).toEqual([]);
});

test('apps: the map names exactly the jobs that mint a token, once each', () => {
  expect(tokens.map((m) => m.job).sort()).toEqual(Object.keys(JOBS).sort());
  expect(new Set(tokens.map((m) => m.job)).size).toBe(tokens.length);
  expect(extra.map((m) => `${m.job}:${m.id}`).sort()).toEqual(
    [...Object.keys(ALLOWANCE_TOKENS), ...Object.keys(PUSH_TOKENS), ...Object.keys(RECORDS_TOKENS), ...Object.keys(SETTINGS_TOKENS)].sort(),
  );
});

test('apps: chesamel-ops runs the status, Diary and Consolidation-read jobs only (#465 decision 2)', () => {
  const ops = Object.entries(JOBS)
    .filter(([, app]) => app === 'ops')
    .map(([job]) => job)
    .sort();
  expect(ops).toEqual(['consolidation.yml:work', 'diary.yml:record', 'status.yml:status']);
});

for (const m of mints) {
  const key = `${m.job}:${m.id}`;
  const app: App | undefined = m.id === 'token' ? JOBS[m.job] : (ALLOWANCE_TOKENS[key] ?? PUSH_TOKENS[key] ?? RECORDS_TOKENS[key] ?? SETTINGS_TOKENS[key]);
  test(`apps: ${m.job} ${m.id} mints with ${app ?? 'an App not on the map'}'s secrets`, () => {
    expect(app).toBeDefined();
    expect(value(m.step, 'app-id')).toBe(SECRETS[app!].appId);
    expect(value(m.step, 'private-key')).toBe(SECRETS[app!].privateKey);
  });
}

for (const m of extra.filter((x) => `${x.job}:${x.id}` in ALLOWANCE_TOKENS)) {
  test(`apps: ${m.job} ${m.id} only reads an allowance`, () => {
    const permissions = m.step.match(/^ {10}permission-[a-z-]+: .*$/gm)?.map((l) => l.trim().replace(/\s+#.*$/, ''));
    expect(permissions).toEqual(['permission-metadata: read']);
    expect(value(m.step, 'skip-token-revoke')).toBe('true');
  });
}

// #1170 (ADR-0019 decision 10): the status job lists secrets' names and
// dates with a token that can do nothing else, and a failed mint never stops
// the status rewrite.
test('apps: the settings token only reads secrets and environments, and its failure never fails the status job', () => {
  expect(SETTINGS_TOKENS).toEqual({ 'status.yml:status:settings-token': 'ops' });
  const steps = extra.filter((m) => `${m.job}:${m.id}` in SETTINGS_TOKENS);
  expect(steps).toHaveLength(1);
  const permissions = steps[0].step.match(/^ {10}permission-[a-z-]+: .*$/gm)?.map((l) => l.trim().replace(/\s+#.*$/, ''));
  expect(permissions).toEqual(['permission-secrets: read', 'permission-environments: read']);
  expect(value(steps[0].step, 'skip-token-revoke')).toBe('true');
  expect(steps[0].step).toMatch(/^ {8}continue-on-error: true$/m);
});

// #630 (ADR-0013 decision 2): chesamel-maintainer's key is minted in one
// step, the Harness Developer's push step; chesamel-reader stays on the Mac.
// #653: and to turn on auto-merge for the pull request it pushed (Pull requests write).
test('apps: chesamel-maintainer is minted only by the Harness Developer\'s push step, to push and turn on auto-merge', () => {
  expect(PUSH_TOKENS).toEqual({ 'role-harness-developer.yml:push:maintainer': 'maintainer' });
  const push = extra.filter((m) => `${m.job}:${m.id}` in PUSH_TOKENS);
  expect(push).toHaveLength(1);
  const permissions = push[0].step.match(/^ {10}permission-[a-z-]+: .*$/gm)?.map((l) => l.trim().replace(/\s+#.*$/, ''));
  expect(permissions).toEqual(['permission-contents: write', 'permission-pull-requests: write', 'permission-workflows: write']);
});

test('apps: no workflow names another App\'s secrets (chesamel-reader stays on the Mac; chesamel-maintainer only where PUSH_TOKENS says)', () => {
  const secretsOf = (app: App) => `${SECRETS[app].appId} ${SECRETS[app].privateKey}`.match(/CHESAMEL_[A-Z_]+/g)!;
  const known = new Set((['bot', 'ops'] as App[]).flatMap(secretsOf));
  const maintainerFiles = new Set(Object.keys(PUSH_TOKENS).map((k) => k.split(':')[0]));
  // #1131: chesamel-records only where RECORDS_TOKENS says (tests/site-agents-slack-records.spec.ts checks the one step).
  const recordsFiles = new Set(Object.keys(RECORDS_TOKENS).map((k) => k.split(':')[0]));
  for (const file of files) {
    const allowed = new Set([
      ...known,
      ...(maintainerFiles.has(file) ? secretsOf('maintainer') : []),
      ...(recordsFiles.has(file) ? secretsOf('records') : []),
      ...(SLACK_SECRET_WORKFLOWS.includes(file) ? SLACK_SECRETS : []),
    ]);
    const named = readFileSync(`.github/workflows/${file}`, 'utf8').match(/secrets\.CHESAMEL_[A-Z_]+/g) ?? [];
    expect(named.map((n) => n.slice('secrets.'.length)).filter((n) => !allowed.has(n)), file).toEqual([]);
  }
});

// #863 (ADR-0016 decision 3): chesamel-slack is the Worker's alone. One
// workflow hands its key to the Worker; no workflow mints it.
test('apps: chesamel-slack is never minted in a workflow, and only worker-deploy.yml names its secrets', () => {
  expect(SLACK_LOGIN).toBe('chesamel-slack[bot]');
  expect(SLACK_SECRET_WORKFLOWS).toEqual(['worker-deploy.yml']);
  for (const m of mints) expect(m.step, m.job).not.toContain('CHESAMEL_SLACK_');
  const deploy = readFileSync('.github/workflows/worker-deploy.yml', 'utf8');
  for (const s of SLACK_SECRETS) expect(deploy).toContain(`secrets.${s}`);
  expect(deploy).not.toContain(MINT);
  for (const file of files.filter((f) => !SLACK_SECRET_WORKFLOWS.includes(f))) {
    expect(readFileSync(`.github/workflows/${file}`, 'utf8'), file).not.toContain('CHESAMEL_SLACK_');
  }
});
