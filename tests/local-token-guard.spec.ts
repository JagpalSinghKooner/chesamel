import { test, expect } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// #446: a failed bot-token mint once left GH_TOKEN empty, and gh opened a pull
// request as the Project Manager. Three halves: bot-token.mjs prints nothing and
// exits non-zero on a failed mint, a local hook refuses a GitHub write that could
// run without a token, and the documented snippet refuses an empty token.

const HOOK = '.claude/hooks/require-bot-token.sh';

/**
 * Runs the hook on one Bash command, with GH_TOKEN as given (unset when undefined).
 * GITHUB_ACTIONS is removed unless `actions` is set, so these tests check a local
 * window's behaviour even when CI (where GITHUB_ACTIONS=true) runs them.
 */
function hook(command: string, ghToken?: string, actions = false) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GH_TOKEN;
  delete env.GITHUB_ACTIONS;
  if (ghToken !== undefined) env.GH_TOKEN = ghToken;
  if (actions) env.GITHUB_ACTIONS = 'true';
  const r = spawnSync(HOOK, [], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    env,
    encoding: 'utf8',
  });
  return { code: r.status, stderr: r.stderr };
}

const GUARD = 'T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && export GH_TOKEN=$T';

test.describe('the hook refuses a GitHub write that could run without a token', () => {
  const refused: [string, string][] = [
    ['an unguarded export before gh pr create', 'export GH_TOKEN=$(node scripts/bot-token.mjs) && gh pr create --fill'],
    ['gh api -X POST with no token', 'gh api -X POST repos/JagpalSinghKooner/chesamel/issues/1/comments -f body=hi'],
    ['gh api with a field (a POST) with no token', 'gh api repos/JagpalSinghKooner/chesamel/issues/1/labels -f "labels[]=claimed"'],
    ['a GraphQL mutation with no token', `gh api graphql -f query='mutation { addComment(input: {}) { clientMutationId } }'`],
    ['a plain git push with no token', 'git push -u origin 446-token-mint-guard'],
    ['git -C <dir> push with no token', 'git -C .worktrees/x push origin HEAD'],
    ['the inline mint, which runs gh even when the mint fails', 'GH_TOKEN=$(node scripts/bot-token.mjs) gh pr merge 5 --squash'],
    ['the guarded mint on its own line, then gh', `${GUARD}\ngh pr create --fill`],
    ['the guarded mint, then ; and gh', `${GUARD}; gh issue comment 3 --body hi`],
    ['an unexported plain assignment', 'GH_TOKEN=$(node scripts/bot-token.mjs) && gh issue close 3'],
    ['a write inside a command substitution', 'URL=$(gh pr create --fill) && echo "$URL"'],
    ['a write inside bash -c', `bash -c 'gh issue close 3'`],
    ['PM_ACCOUNT=yes on another command of the chain', 'PM_ACCOUNT=yes true && gh issue comment 3 --body hi'],
    ['PM_ACCOUNT=no', 'PM_ACCOUNT=no gh issue comment 3 --body hi'],
    ['a label change with no token', 'gh issue edit 3 --add-label claimed'],
    ['a workflow run with no token', 'gh workflow run dispatcher.yml'],
  ];
  for (const [name, command] of refused) {
    test(name, () => {
      const r = hook(command);
      expect(r.code, r.stderr).toBe(2);
      expect(r.stderr).toContain('PM_ACCOUNT=yes');
      expect(r.stderr).toContain('[ -n "$T" ]');
    });
  }

  test('an unguarded re-mint is refused even when the window already holds a token', () => {
    expect(hook('export GH_TOKEN=$(node scripts/bot-token.mjs) && gh pr create --fill', 'ghs_existing').code).toBe(2);
  });
});

test.describe('the hook lets the normal workflows through', () => {
  const allowed: [string, string][] = [
    ['the guarded snippet, then gh pr create', `${GUARD} && gh pr create --fill`],
    ['the guarded snippet ending || exit 1, then gh on the next line', `${GUARD} || exit 1\ngh pr create --fill`],
    ['the maintainer token, guarded, then a merge', 'T=$(node scripts/bot-token.mjs --maintainer) && [ -n "$T" ] && export GH_TOKEN=$T && gh pr merge 5 --squash'],
    ['a minted variable passed inline', 'T=$(node scripts/bot-token.mjs) && GH_TOKEN=$T gh issue comment 3 --body hi'],
    ['the hiccup workaround length check', 'T=$(node scripts/bot-token.mjs) && [ ${#T} -gt 100 ] && export GH_TOKEN=$T && gh pr create --fill'],
    ['a group after the guard', `${GUARD} && { gh pr create --fill; gh pr merge --auto --squash; }`],
    ['a body from a heredoc with quotes and brackets', `${GUARD} && gh pr create --title x --body "$(cat <<'EOF'\nDon't (really) && gh issue close 1; it's fine\nEOF\n)"`],
    ['gh pr view', 'gh pr view 3 --json state'],
    ['gh pr checks', 'gh pr checks 3 --watch --interval 60'],
    ['a gh api GET', 'gh api repos/JagpalSinghKooner/chesamel/pulls --jq ".[].number"'],
    ['a gh api GET with -X GET and a field', 'gh api -X GET search/issues -f q=repo:JagpalSinghKooner/chesamel'],
    ['a GraphQL query', `gh api graphql -f query='query { viewer { login } }'`],
    ['a reader-token read', 'GH_TOKEN=$(node scripts/bot-token.mjs --reader) gh pr list --label claimed'],
    ['PM_ACCOUNT=yes on the one approval shape (#1167)', 'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/571/reviews -f event=APPROVE -f commit_id=a52eaff2e3af27eb807b4c005132533b57b97367'],
    ['a push naming its token in the URL', 'T=$(node scripts/bot-token.mjs --maintainer) && git push "https://x-access-token:${T}@github.com/JagpalSinghKooner/chesamel.git" HEAD:refs/heads/446-x'],
    ['text that only mentions gh', `echo 'gh pr create' && cat > /dev/null <<'EOF'\ngh issue close 1\ngit push\nEOF`],
    ['git commands other than push', 'git status && git commit -m "x" && git fetch origin'],
  ];
  for (const [name, command] of allowed) {
    test(name, () => {
      const r = hook(command);
      expect(r.code, r.stderr).toBe(0);
    });
  }

  test("a gh write when the hook's own GH_TOKEN is set", () => {
    expect(hook('gh pr create --fill', 'ghs_abc').code).toBe(0);
  });

  test('an empty GH_TOKEN counts as none', () => {
    expect(hook('gh pr create --fill', '').code).toBe(2);
  });
});

// The hook is for local windows only: claude-code-action runs project hooks on
// GitHub Actions too, where a Role pushes with `git push origin <branch>`.
test.describe('on GitHub Actions the hook allows everything', () => {
  test('a plain push to origin with GH_TOKEN set', () => {
    const r = hook('git push origin 446-x', 'ghs_abc', true);
    expect(r.code, r.stderr).toBe(0);
  });

  test('an unguarded gh pr create', () => {
    const r = hook('gh pr create --fill', undefined, true);
    expect(r.code, r.stderr).toBe(0);
  });

  test('the judge alone also allows it', () => {
    const r = spawnSync('node', ['.claude/hooks/require-bot-token.mjs'], {
      input: 'git push origin 446-x',
      env: { ...process.env, GITHUB_ACTIONS: 'true' },
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
  });

  test('without GITHUB_ACTIONS the same push is still refused', () => {
    expect(hook('git push origin 446-x', 'ghs_abc').code).toBe(2);
    expect(hook('gh pr create --fill').code).toBe(2);
  });
});

test('settings.json runs the hook on every Bash command', () => {
  const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
  const bash = settings.hooks.PreToolUse.find((h: { matcher: string }) => h.matcher === 'Bash');
  expect(bash.hooks.map((h: { command: string }) => h.command)).toContain('"$CLAUDE_PROJECT_DIR"/.claude/hooks/require-bot-token.sh');
});

test('the documented snippets refuse an empty token', () => {
  const docs = ['AGENTS.md', 'docs/agents/handoff.md', 'docs/agents/local-windows.md', 'docs/agents/overnight.md'];
  for (const doc of docs) {
    const text = readFileSync(doc, 'utf8');
    expect(text, doc).not.toMatch(/export GH_TOKEN=\$\(node scripts\/bot-token\.mjs/);
    expect(text, doc).not.toMatch(/GH_TOKEN=\$\(node scripts\/bot-token\.mjs\)/);
  }
});

// #572: git signs in with the Keychain's stored login, never GH_TOKEN, so every
// push goes to an x-access-token URL unless that one command is marked as the
// Project Manager's.
test.describe('every git push names its token in the URL, or is marked PM_ACCOUNT=yes (#572)', () => {
  for (const token of [undefined, 'ghs_abc']) {
    const when = token ? 'with GH_TOKEN set' : 'with no GH_TOKEN';

    test(`a plain push is refused ${when}`, () => {
      for (const command of [
        'git push origin HEAD',
        'git push -u origin 446-token-mint-guard',
        'git push origin --delete 446-token-mint-guard',
        `${GUARD} && git push origin HEAD`,
        'git -C .worktrees/x push',
        'PM_ACCOUNT=yes true && git push origin HEAD',
        'PM_ACCOUNT=yes gh pr view 3 && git push origin HEAD',
      ]) {
        const r = hook(command, token);
        expect(r.code, command).toBe(2);
        expect(r.stderr, command).toContain('#572');
        expect(r.stderr, command).toContain('x-access-token:');
      }
    });

    test(`an x-access-token push or a PM_ACCOUNT=yes push is allowed ${when}`, () => {
      for (const command of [
        'T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && git push "https://x-access-token:$T@github.com/JagpalSinghKooner/chesamel.git" HEAD:refs/heads/446-x',
        'T=$(node scripts/bot-token.mjs --maintainer) && [ -n "$T" ] && git push "https://x-access-token:$T@github.com/JagpalSinghKooner/chesamel.git" HEAD:refs/heads/446-x',
        'T=$(node scripts/bot-token.mjs) && [ -n "$T" ] && git push "https://x-access-token:$T@github.com/JagpalSinghKooner/chesamel.git" --delete refs/heads/446-token-mint-guard',
      ]) {
        const r = hook(command, token);
        expect(r.code, `${command}\n${r.stderr}`).toBe(0);
      }
    });

    test(`the Project Manager's approval and merge forms are allowed ${when}`, () => {
      for (const command of [
        'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && PM_ACCOUNT=yes GH_TOKEN=$T gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/571/reviews -f event=APPROVE -f commit_id=a52eaff2e3af27eb807b4c005132533b57b97367',
        'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && export GH_TOKEN=$T && PM_ACCOUNT=yes gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/571/reviews -f event=APPROVE -f commit_id=a52eaff2e3af27eb807b4c005132533b57b97367',
        'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && PM_ACCOUNT=yes GH_TOKEN=$T gh api -X POST repos/JagpalSinghKooner/chesamel/pulls/571/reviews -f commit_id=a52eaff2e3af27eb807b4c005132533b57b97367 -f event=APPROVE',
        'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && GH_TOKEN=$T PM_ACCOUNT=yes gh api --method=POST /repos/JagpalSinghKooner/chesamel/pulls/571/reviews --raw-field event=APPROVE --raw-field commit_id=a52eaff2e3af27eb807b4c005132533b57b97367',
        'T=$(node scripts/bot-token.mjs --pm-review) && [ -n "$T" ] && PM_ACCOUNT=yes env GH_TOKEN=$T gh api --method POST repos/JagpalSinghKooner/chesamel/pulls/571/reviews -f event=APPROVE -f commit_id=a52eaff2e3af27eb807b4c005132533b57b97367',
      ]) {
        const r = hook(command, token);
        expect(r.code, `${command}\n${r.stderr}`).toBe(0);
      }
    });
  }

  test('PM_ACCOUNT=yes does not carry to other commands in a chain', () => {
    for (const command of [
      'PM_ACCOUNT=yes env -u GH_TOKEN gh pr review 571 --approve && gh pr merge 571 --squash',
      'PM_ACCOUNT=yes env -u GH_TOKEN gh pr review 571 --approve; gh issue comment 571 --body hi',
      'env -u GH_TOKEN PM_ACCOUNT=yes gh pr review 571 --approve | gh issue close 3',
      'env -u GH_TOKEN gh pr merge 571 --squash',
      'env -u GH_TOKEN PM_ACCOUNT=no gh pr merge 571 --squash',
    ]) {
      expect(hook(command).code, command).toBe(2);
    }
  });

  test('without the flag, a write that env strips of its token is refused even when the hook holds one', () => {
    // gh would then fall back to the Project Manager's login, unmarked.
    for (const command of [
      'env -u GH_TOKEN gh pr merge 571 --squash',
      'env --unset=GH_TOKEN gh pr merge 571 --squash',
      'env -i PATH=/usr/bin gh issue comment 3 --body hi',
      'GH_TOKEN= gh issue comment 3 --body hi',
    ]) {
      expect(hook(command, 'ghs_abc').code, command).toBe(2);
    }
    expect(hook('PM_ACCOUNT=yes env -i PATH=/usr/bin gh issue comment 3 --body hi', 'ghs_abc').code).toBe(2);
    expect(hook('env -u GH_TOKEN gh pr view 571', 'ghs_abc').code).toBe(0);
  });
});

// ---------- bot-token.mjs ----------

test.describe('bot-token.mjs prints nothing and exits non-zero when a mint fails', () => {
  let dir: string;
  let server: Server;
  let api: string;
  let answer: { status: number; body: unknown } = { status: 200, body: {} };
  const posted: unknown[] = [];
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const ALL_KEYS = {
    'chesamel-bot-app-id': '1',
    'chesamel-bot-private-key': pem,
    'chesamel-maintainer-app-id': '2',
    'chesamel-maintainer-private-key': pem,
    'chesamel-reader-app-id': '3',
    'chesamel-reader-private-key': pem,
  };

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'bot-token-'));
    // A stand-in for macOS's `security`: the entries come from FAKE_KEYCHAIN.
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
        if (req.url?.endsWith('/installation')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: 42 }));
          return;
        }
        posted.push(JSON.parse(body || '{}'));
        res.writeHead(answer.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer.body));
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

  function mint(args: string[], keychain: Record<string, string>, apiUrl = api) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn('node', ['scripts/bot-token.mjs', ...args], {
        env: { ...process.env, BOT_TOKEN_SECURITY: join(dir, 'security'), BOT_TOKEN_API: apiUrl, FAKE_KEYCHAIN: JSON.stringify(keychain) },
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (c) => (stdout += c));
      child.stderr.on('data', (c) => (stderr += c));
      child.on('close', (code) => resolve({ code, stdout, stderr }));
    });
  }

  for (const mode of [[], ['--reader'], ['--maintainer']]) {
    const label = mode[0] ?? 'default';

    test(`${label}: no Keychain entry`, async () => {
      const r = await mint(mode, {});
      expect(r.code).not.toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('bot-token:');
    });

    test(`${label}: the network fails`, async () => {
      const r = await mint(mode, ALL_KEYS, 'http://127.0.0.1:9');
      expect(r.code).not.toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('bot-token:');
    });

    test(`${label}: GitHub refuses the mint`, async () => {
      answer = { status: 401, body: { message: 'Bad credentials' } };
      const r = await mint(mode, ALL_KEYS);
      expect(r.code).not.toBe(0);
      expect(r.stdout).toBe('');
      expect(r.stderr).toContain('GitHub 401');
    });

    test(`${label}: GitHub answers without a token`, async () => {
      answer = { status: 201, body: {} };
      const r = await mint(mode, ALL_KEYS);
      expect(r.code).not.toBe(0);
      expect(r.stdout).toBe('');
    });
  }

  test('a good mint still prints the token and exits 0', async () => {
    answer = { status: 201, body: { token: 'ghs_0123456789abcdefghijABCDEFGHIJ' } };
    const r = await mint([], ALL_KEYS);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('ghs_0123456789abcdefghijABCDEFGHIJ\n');
  });

  test("a good mint of GitHub's long token shape (with . and -) prints it (6 Dec 2026)", async () => {
    const long = 'ghs_' + 'aB3_.-'.repeat(64) + 'xY';
    answer = { status: 201, body: { token: long } };
    const r = await mint([], ALL_KEYS);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe(long + '\n');
  });

  test('a token with a space or newline is still a failed mint', async () => {
    for (const bad of ['ghs_0123456789abcdefghij KLMN', 'ghs_0123456789abcdefghij\nKLMN']) {
      answer = { status: 201, body: { token: bad } };
      const r = await mint([], ALL_KEYS);
      expect(r.code, bad).not.toBe(0);
      expect(r.stdout).toBe('');
    }
  });

  test('--reader still falls back to a read-only chesamel-bot token, and fails cleanly when that fails too', async () => {
    const botOnly = { 'chesamel-bot-app-id': '1', 'chesamel-bot-private-key': pem };
    answer = { status: 201, body: { token: 'ghs_0123456789abcdefghijABCDEFGHIJ' } };
    posted.length = 0;
    const ok = await mint(['--reader'], botOnly);
    expect(ok.code).toBe(0);
    expect(ok.stdout).toBe('ghs_0123456789abcdefghijABCDEFGHIJ\n');
    expect(ok.stderr).toContain('read-only chesamel-bot token');
    expect(posted.at(-1)).toMatchObject({ permissions: { contents: 'read', issues: 'read', pull_requests: 'read' } });

    answer = { status: 500, body: { message: 'boom' } };
    const failed = await mint(['--reader'], botOnly);
    expect(failed.code).not.toBe(0);
    expect(failed.stdout).toBe('');
  });

  test('the API seam takes only a local address', () => {
    const source = readFileSync('scripts/bot-token.mjs', 'utf8');
    expect(source).toContain("'https://api.github.com'");
    expect(source).toMatch(/127\\\.0\\\.0\\\.1\|localhost/);
  });
});

// #588: only known reads run without a token; every other gh command counts as a
// write, and an unquoted heredoc's body runs its substitutions.
test.describe('only known gh reads run without a token (#588)', () => {
  const unlisted = ['gh project item-add 1 --owner x --url y', 'gh repo deploy-key add key.pub', 'gh ssh-key add key.pub', 'gh pr revert 1', 'gh some-future-command do-it'];
  for (const command of unlisted) {
    test(`an unlisted write is refused without a token: ${command}`, () => {
      const r = hook(command);
      expect(r.code, r.stderr).toBe(2);
      expect(r.stderr).toContain('PM_ACCOUNT=yes');
    });
    test(`the same write passes after the guarded mint: ${command}`, () => {
      const r = hook(`${GUARD} && ${command}`);
      expect(r.code, r.stderr).toBe(0);
    });
  }

  const reads = [
    'gh', 'gh status', 'gh version', 'gh help', 'gh --version', 'gh --help', 'gh pr', 'gh pr create --help',
    'gh pr view 3', 'gh pr list', 'gh pr status', 'gh pr checks 3', 'gh pr diff 3',
    'gh issue view 3', 'gh issue list', 'gh issue status',
    'gh run view 1', 'gh run list', 'gh run watch 1', 'gh run download 1',
    'gh workflow view x.yml', 'gh workflow list',
    'gh repo view', 'gh repo list', 'gh repo clone o/r',
    'gh release view v1', 'gh release list', 'gh release download v1',
    'gh label list', 'gh search issues x', 'gh search prs x', 'gh auth status',
    'gh cache list', 'gh secret list', 'gh gist list', 'gh gist view 1', 'gh ruleset list', 'gh ruleset view 1',
    'gh variable list', 'gh variable get X',
  ];
  for (const command of reads) {
    test(`a known read passes without a token: ${command}`, () => {
      const r = hook(command);
      expect(r.code, r.stderr).toBe(0);
    });
  }

  test('a gh call inside an unquoted heredoc is refused without a token', () => {
    const r = hook('cat <<EOF\n$(gh issue close 1)\nEOF');
    expect(r.code, r.stderr).toBe(2);
  });
  test('the backtick form inside an unquoted heredoc is refused too', () => {
    expect(hook('cat <<-EOF\n\t`gh issue close 1`\n\tEOF').code).toBe(2);
  });
  test('a quoted heredoc stays inert', () => {
    for (const op of [`<<'EOF'`, '<<"EOF"', '<<\\EOF']) {
      const r = hook(`cat ${op}\n$(gh issue close 1)\nEOF`);
      expect(r.code, `${op}: ${r.stderr}`).toBe(0);
    }
  });
  test('an escaped substitution in an unquoted heredoc stays literal', () => {
    expect(hook('cat <<EOF\n\\$(gh issue close 1)\nEOF').code).toBe(0);
  });
  test('an unquoted heredoc on a group is read too', () => {
    expect(hook('{ cat; } <<EOF\n$(gh issue close 1)\nEOF').code).toBe(2);
  });
  test('an unquoted heredoc after the guarded mint passes', () => {
    expect(hook(`${GUARD} && cat <<EOF\n$(gh issue close 1)\nEOF`).code).toBe(0);
  });
  test('the word after <<EOF is an argument, not a redirect target', () => {
    expect(hook('cat <<EOF $(gh issue close 1)\nhello\nEOF').code).toBe(2);
  });
  test('--help as a flag value is not a read', () => {
    expect(hook('gh issue comment 1 --body --help').code).toBe(2);
    expect(hook('gh pr create --help').code).toBe(0);
  });
  test('PM_ACCOUNT=yes still passes an unlisted write', () => {
    expect(hook('PM_ACCOUNT=yes env -u GH_TOKEN gh pr revert 1').code).toBe(2);
  });
});
