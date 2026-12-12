import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #1167 (ADR-0019 decision 8): a local window approves as the Project Manager
// only with their review-only token from its own keychain (`bot-token.mjs
// --pm-review`), and PM_ACCOUNT=yes passes one command only: an approving review
// that names its commit. Merges, `gh pr review`, comments, labels, settings and
// pushes under PM_ACCOUNT=yes are refused, and so is printing a gh token.

const HOOK = '.claude/hooks/require-bot-token.sh';
const SHA = 'a52eaff2e3af27eb807b4c005132533b57b97367';
const PM_MINT = 'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ]';
const BOT_MINT = 'T=$(node scripts/bot-token.mjs) && [ -n "$T" ]';
const REVIEWS = 'repos/JagpalSinghKooner/chesamel/pulls/571/reviews';
const APPROVE = `gh api --method POST ${REVIEWS} -f event=APPROVE -f commit_id=${SHA}`;

/** Runs the hook on one command as a local window would, GH_TOKEN as given. */
function hook(command: string, ghToken?: string) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GH_TOKEN;
  delete env.GITHUB_ACTIONS;
  if (ghToken !== undefined) env.GH_TOKEN = ghToken;
  const r = spawnSync(HOOK, [], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    env,
    encoding: 'utf8',
  });
  return { code: r.status, stderr: r.stderr };
}

test.describe('PM_ACCOUNT=yes allows only the approval that names its commit (#1167)', () => {
  const allowed = [
    `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T ${APPROVE}`,
    `${PM_MINT} && export GH_TOKEN=$T && PM_ACCOUNT=yes ${APPROVE}`,
    `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh api ${REVIEWS} -f commit_id=${SHA} -X POST -f event=APPROVE`,
  ];
  for (const command of allowed) {
    for (const token of [undefined, 'ghs_bot']) {
      test(`allowed (GH_TOKEN ${token ? 'set' : 'unset'}): ${command.slice(PM_MINT.length + 4, PM_MINT.length + 70)}…`, () => {
        const r = hook(command, token);
        expect(r.code, r.stderr).toBe(0);
      });
    }
  }

  const refused: [string, string][] = [
    ['no review token at all', `PM_ACCOUNT=yes ${APPROVE}`],
    ['the gh login (env -u GH_TOKEN)', `${PM_MINT} && PM_ACCOUNT=yes env -u GH_TOKEN ${APPROVE}`],
    ["chesamel-bot's token, not the review token", `${BOT_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T ${APPROVE}`],
    ['a review token minted after ; (a failed mint would not stop it)', `T=$(node scripts/bot-token.mjs --pm-review); PM_ACCOUNT=yes GH_TOKEN=$T ${APPROVE}`],
    ['an inline mint', `PM_ACCOUNT=yes GH_TOKEN=$(node scripts/bot-token.mjs --pm-review) ${APPROVE}`],
    ['a short commit id', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST ${REVIEWS} -f event=APPROVE -f commit_id=a52eaff`],
    ['no commit id', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST ${REVIEWS} -f event=APPROVE`],
    ['a request for changes', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST ${REVIEWS} -f event=REQUEST_CHANGES -f commit_id=${SHA}`],
    ['an extra field', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T ${APPROVE} -f body=hi`],
    ['another repository', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST repos/someone/else/pulls/1/reviews -f event=APPROVE -f commit_id=${SHA}`],
    ['a merge through the API', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method PUT repos/JagpalSinghKooner/chesamel/pulls/571/merge`],
    ['gh pr merge', 'PM_ACCOUNT=yes env -u GH_TOKEN gh pr merge 571 --squash'],
    ['gh pr merge with the review token', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh pr merge 571 --auto --squash`],
    ['gh pr review without a commit', 'PM_ACCOUNT=yes env -u GH_TOKEN gh pr review 571 --approve'],
    ['gh pr review with the review token', `${PM_MINT} && PM_ACCOUNT=yes GH_TOKEN=$T gh pr review 571 --approve`],
    ['a comment', 'PM_ACCOUNT=yes env -u GH_TOKEN gh issue comment 3 --body hi'],
    ['a label', 'PM_ACCOUNT=yes env -u GH_TOKEN gh issue edit 3 --add-label ready-for-agent'],
    ['a settings write', 'PM_ACCOUNT=yes env -u GH_TOKEN gh api --method PATCH repos/JagpalSinghKooner/chesamel/rulesets/1'],
    ['a push', 'PM_ACCOUNT=yes git push origin HEAD'],
  ];
  for (const [name, command] of refused) {
    test(`refused: ${name}`, () => {
      const r = hook(command, 'ghs_bot');
      expect(r.code, r.stderr).toBe(2);
      expect(r.stderr).toContain('PM_ACCOUNT=yes passes one command only (#1167)');
    });
  }

  test('the review token never counts as chesamel-bot\'s for an ordinary write', () => {
    expect(hook(`${PM_MINT} && export GH_TOKEN=$T && gh issue comment 3 --body hi`).code).toBe(2);
    expect(hook(`${PM_MINT} && GH_TOKEN=$T gh pr create --fill`).code).toBe(2);
    expect(hook(`${BOT_MINT} && export GH_TOKEN=$T && gh issue comment 3 --body hi`).code).toBe(0);
  });
});

test.describe('printing a gh token is refused (#1167)', () => {
  for (const command of ['gh auth token', 'gh auth token --hostname github.com', 'gh auth status -t', 'gh auth status --show-token', 'T=$(gh auth token) && echo ok']) {
    test(`refused: ${command}`, () => {
      expect(hook(command, 'ghs_bot').code).toBe(2);
      expect(hook(command).code).toBe(2);
    });
  }
  test('gh auth status without the token still reads', () => {
    expect(hook('gh auth status').code).toBe(0);
  });
});

test.describe('bot-token.mjs --pm-review (#1167)', () => {
  let dir = '';
  const TOKEN = `github_pat_${'A1'.repeat(40)}`;

  test.beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'pm-review-'));
    // A stand-in for macOS's `security` that logs every call.
    const fake = join(dir, 'security');
    writeFileSync(
      fake,
      `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(args) + '\\n');
if (args[0] === 'lock-keychain') process.exit(0);
const service = args[args.indexOf('-s') + 1];
const value = JSON.parse(process.env.FAKE_KEYCHAIN || '{}')[service];
if (value === undefined) { process.stderr.write('security: The specified item could not be found in the keychain.\\n'); process.exit(44); }
process.stdout.write(value + '\\n');
`,
    );
    chmodSync(fake, 0o755);
  });

  test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function run(keychain: Record<string, string>, log: string) {
    writeFileSync(log, '');
    return spawnSync('node', ['scripts/bot-token.mjs', '--pm-review'], {
      env: { ...process.env, BOT_TOKEN_SECURITY: join(dir, 'security'), FAKE_KEYCHAIN: JSON.stringify(keychain), FAKE_LOG: log },
      encoding: 'utf8',
    });
  }
  const calls = (log: string) => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as string[]);

  test('prints the review token from its own keychain, then locks it', () => {
    const log = join(dir, 'ok.log');
    const r = run({ 'chesamel-pm-review-token': TOKEN }, log);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(`${TOKEN}\n`);
    const [read, lock] = calls(log);
    expect(read).toEqual(expect.arrayContaining(['find-generic-password', '-s', 'chesamel-pm-review-token', '-a', 'chesamel', '-w']));
    expect(read.at(-1)).toMatch(/chesamel-pm-review\.keychain-db$/);
    expect(lock[0]).toBe('lock-keychain');
    expect(lock[1]).toMatch(/chesamel-pm-review\.keychain-db$/);
  });

  test('no entry: prints nothing, exits 1 and still locks the keychain', () => {
    const log = join(dir, 'missing.log');
    const r = run({}, log);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(calls(log).at(-1)?.[0]).toBe('lock-keychain');
  });

  test('a value that is not a GitHub token prints nothing', () => {
    const r = run({ 'chesamel-pm-review-token': 'not a token' }, join(dir, 'bad.log'));
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
  });

  test('takes no other flag with it', () => {
    const r = spawnSync('node', ['scripts/bot-token.mjs', '--pm-review', '--reader'], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
  });
});
