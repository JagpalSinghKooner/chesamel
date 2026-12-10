import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { ASTRO_COMMANDS, GIT_COMMANDS, roleTools } from '../.github/agents/engine.ts';
import { NETWORK_ALLOW, READ_DENY, bashAllowed, hostAllowed, modelSettings } from '../.github/agents/model-settings.ts';
import { REDACTED, redact, redactRequest } from '../.github/agents/redact.ts';
import { redact as summaryRedact } from '../.github/agents/run-summary.ts';
import { allowedCommand } from '../scripts/keep-log.mjs';

// #1162 (ADR-0019 decision 4): every model step runs its commands in Claude
// Code's sandbox, reaching only the hosts on one list; builders get git's own
// commands (never `config`, `-c` or `-C`) and astro's build, check and sync
// only; Read is refused outside the workspace; and everything an apply,
// verdict or push job posts is redacted first.

const BUILDERS = ['developer', 'content-writer', 'seo-specialist', 'harness-developer'] as const;
const MODEL_WORKFLOWS = [
  'role-developer.yml',
  'role-content-writer.yml',
  'role-seo-specialist.yml',
  'role-harness-developer.yml',
  'role-coordinator.yml',
  'role-designer.yml',
  'review.yml',
  'consolidation.yml',
];
const SANDBOX_ACTION = 'JagpalSinghKooner/chesamel/.github/actions/model-sandbox@main';
const GH_TOKEN = `ghp_${'A1b2C3d4E5'.repeat(4)}`;

test.describe('the network list', () => {
  test('a host off the list is refused', () => {
    for (const host of ['example.com', 'evil.test', 'chesamel.com.evil.test', 'notchesamel.com', 'pages.dev', 'other.pages.dev', 'api.anthropic.com', '169.254.169.254', 'pastebin.com', 'githubusercontent.com']) {
      expect(hostAllowed(host), host).toBe(false);
    }
  });

  test('GitHub, npm, live, the Previews and Playwright are reached', () => {
    for (const host of ['github.com', 'api.github.com', 'codeload.github.com', 'raw.githubusercontent.com', 'registry.npmjs.org', 'chesamel.com', 'www.chesamel.com', 'chesamel.pages.dev', 'abc123.chesamel.pages.dev', 'cdn.playwright.dev', 'playwright.azureedge.net', 'WWW.CHESAMEL.COM.']) {
      expect(hostAllowed(host), host).toBe(true);
    }
  });

  test('the list is exactly the one the ticket names, nothing wider', () => {
    expect([...NETWORK_ALLOW]).toEqual([
      'github.com',
      '*.github.com',
      '*.githubusercontent.com',
      'registry.npmjs.org',
      'chesamel.com',
      '*.chesamel.com',
      'chesamel.pages.dev',
      '*.chesamel.pages.dev',
      'cdn.playwright.dev',
      'playwright.download.prss.microsoft.com',
      'playwright.azureedge.net',
    ]);
    for (const rule of NETWORK_ALLOW) expect(rule, 'no bare wildcard').not.toMatch(/^\*\.?[a-z]+$|^\*$/);
  });
});

/** The settings JSON a tools script prints first, as its workflow step would. */
function printedSettings(script: string, env: Record<string, string>) {
  const res = spawnSync(process.execPath, [script], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8' });
  expect(res.status, `${script}: ${res.stderr}`).toBe(0);
  return JSON.parse(res.stdout.split('\n')[0]);
}

test.describe('every model step gets the sandbox', () => {
  const cases: [string, string, Record<string, string>][] = [
    ...BUILDERS.map((role) => [`builder ${role}`, '.github/agents/tools.ts', { TICKET: '1162', ROLE: role }] as [string, string, Record<string, string>]),
    ['Reviewer', '.github/agents/review-tools.ts', { MODEL: 'm', PREVIEW: 'https://abc.chesamel.pages.dev' }],
    ['Designer', '.github/agents/designer-tools.ts', { MODEL: 'm' }],
    ['Coordinator split', '.github/agents/coordinator-tools.ts', { MODEL: 'm', MODE: 'split' }],
    ['Coordinator check', '.github/agents/coordinator-tools.ts', { MODEL: 'm', MODE: 'check' }],
    ['Consolidation', '.github/agents/consolidation-tools.ts', { MODEL: 'm', DIARIES: '' }],
  ];
  for (const [name, script, env] of cases) {
    test(`${name}: sandbox on, no way round it, the list, and no Read outside the workspace`, () => {
      const s = printedSettings(script, env);
      expect(s.sandbox).toEqual({ enabled: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false, network: { allowedDomains: [...NETWORK_ALLOW], allowLocalBinding: true } });
      for (const rule of READ_DENY) expect(s.permissions.deny, rule).toContain(rule);
      expect(s.env.NODE_USE_ENV_PROXY).toBe('1');
      // The run summary still reads the allow rules.
      expect(Array.isArray(s.permissions.allow) && s.permissions.allow.includes('Read')).toBe(true);
    });
  }

  test('Read is refused on the process table and the home folder’s credentials', () => {
    expect(READ_DENY).toContain('Read(//proc/**)');
    expect(READ_DENY).toContain('Read(~/.claude/.credentials.json)');
    expect(READ_DENY).toContain('Read(~/.ssh/**)');
    expect(READ_DENY).toContain('Read(~/work/_temp/**)');
    // The workspace itself is never denied.
    for (const rule of READ_DENY) expect(rule).not.toMatch(/^Read\((~|\/\/home\/runner)(\/\*\*|\/work\/\*\*|\/work\/chesamel)?\)$/);
  });

  test('a Role’s own bans are kept, and the settings add no allow rule', () => {
    const tools = roleTools('developer', 1);
    const s = modelSettings(tools);
    expect(s.permissions.allow).toEqual(tools.allowed);
    for (const b of tools.banned) expect(s.permissions.deny).toContain(b);
  });

  for (const file of MODEL_WORKFLOWS) {
    test(`${file}: the sandbox is readied just before the model, under the model's own condition`, () => {
      const wf = parse(readFileSync(`.github/workflows/${file}`, 'utf8')) as { jobs: Record<string, { steps?: { id?: string; uses?: string; if?: string }[] }> };
      const jobs = Object.values(wf.jobs).filter((j) => j.steps?.some((s) => s.uses?.startsWith('anthropics/claude-code-action')));
      expect(jobs.length, file).toBeGreaterThan(0);
      for (const job of jobs) {
        const steps = job.steps!;
        steps.forEach((s, i) => {
          if (!s.uses?.startsWith('anthropics/claude-code-action')) return;
          const before = steps[i - 1];
          expect(before.uses, `${file}: step before ${s.id}`).toBe(SANDBOX_ACTION);
          expect(before.if, `${file}: same condition`).toBe(s.if);
        });
      }
    });
  }

  test('the action installs bubblewrap and socat, and fails unless a sandboxed command is refused a host', () => {
    const action = parse(readFileSync('.github/actions/model-sandbox/action.yml', 'utf8')) as { runs: { using: string; steps: { run: string }[] } };
    expect(action.runs.using).toBe('composite');
    const run = action.runs.steps.map((s) => s.run).join('\n');
    expect(run).toContain('bubblewrap socat');
    expect(run).toContain('--unshare-net curl');
    expect(run).toMatch(/if bwrap [^\n]*example\.com[^\n]*; then\n\s*echo "::error::[^\n]*"\n\s*exit 1/);
    expect(run).toContain('set -euo pipefail');
  });
});

test.describe('narrower git and npx rules', () => {
  for (const role of BUILDERS) {
    test(`${role}: git config, git -c, git -C and npx astro add are refused`, () => {
      const tools = roleTools(role, 1162);
      for (const cmd of [
        'git config user.email x@example.com',
        'git config --global core.hooksPath .site-agent',
        'git -c core.hooksPath=.site-agent commit -m x',
        'git -c credential.helper=x log',
        'git -C /home/runner log',
        'git -C . config core.pager x',
        'git --config-env=core.pager=X log',
        'git push origin 1162-x',
        'git fetch origin',
        'git remote add x https://example.com/x.git',
        'git grep -O x',
        'npx astro add react',
        'npx astro dev',
        'npx astro preview',
        'npx astro telemetry enable',
      ]) {
        expect(bashAllowed(cmd, tools), `${role}: ${cmd}`).toBe(false);
      }
    });

    test(`${role}: the git and astro commands the run rules use still run`, () => {
      const tools = roleTools(role, 1162);
      for (const cmd of [
        'git status',
        'git checkout -b 1162-x',
        'git checkout origin/main',
        'git merge origin/main',
        'git add .github/agents/engine.ts',
        'git commit -m "Narrow the rules (#1162)"',
        'git diff --no-index --stat .site-agent/dist-main .site-agent/dist-branch',
        'git diff --word-diff origin/main...HEAD -- AGENTS.md',
        "git log origin/main --oneline --grep='#1161'",
        'git branch -r',
        'git show HEAD',
        'npx astro build --outDir .site-agent/dist-branch',
        'npx astro check',
        'npx astro sync',
        'npx playwright test tests/site-agents-model-sandbox.spec.ts',
      ]) {
        expect(bashAllowed(cmd, tools), `${role}: ${cmd}`).toBe(true);
      }
      expect(tools.allowed).not.toContain('Bash(git:*)');
      expect(tools.allowed).not.toContain('Bash(npx astro:*)');
    });
  }

  test('the lists are git’s and astro’s own commands, with no setting or folder switch', () => {
    for (const c of GIT_COMMANDS) expect(c).toMatch(/^[a-z][a-z-]+$/);
    expect(GIT_COMMANDS).not.toContain('config');
    expect(GIT_COMMANDS).not.toContain('fetch');
    expect(GIT_COMMANDS).not.toContain('push');
    expect([...ASTRO_COMMANDS]).toEqual(['build', 'check', 'sync']);
  });

  test('keep-log.mjs runs no astro command engine.ts refuses', () => {
    expect(allowedCommand(['npx', 'astro', 'add', 'react'])).toBe(false);
    expect(allowedCommand(['npx', 'astro'])).toBe(false);
    expect(allowedCommand(['npx', 'astro', 'build'])).toBe(true);
    expect(allowedCommand(['npx', 'astro', 'check'])).toBe(true);
    expect(allowedCommand(['npx', 'playwright', 'test'])).toBe(true);
  });
});

test.describe('redaction on every post', () => {
  test('each token shape is redacted, and the run summary uses the same redaction', () => {
    const tokens = [
      GH_TOKEN,
      `ghs_${'x'.repeat(36)}`,
      `github_pat_${'a'.repeat(22)}_${'b'.repeat(40)}`,
      `sk-ant-oat01-${'c'.repeat(40)}`,
      `xoxb-1234567890-${'d'.repeat(20)}`,
      `xapp-1-A0B1C2-${'e'.repeat(20)}`,
    ];
    for (const t of tokens) {
      expect(redact(`before ${t} after`), t).toBe(`before ${REDACTED} after`);
      expect(summaryRedact(`(${t})`)).toBe(`(${REDACTED})`);
    }
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----';
    expect(redact(`key:\n${pem}\nend`)).toBe(`key:\n${REDACTED}\nend`);
    expect(redact('Nothing secret: ghp_short, sk-ant-, a sha 0123456789abcdef0123456789abcdef01234567.')).toBe('Nothing secret: ghp_short, sk-ant-, a sha 0123456789abcdef0123456789abcdef01234567.');
  });

  test('a JSON body is redacted string by string, a token after a newline included', () => {
    const body = JSON.stringify({ title: `T ${GH_TOKEN}`, body: `line one\n${GH_TOKEN}`, comments: [{ path: 'a', body: GH_TOKEN }], output: { summary: `s ${GH_TOKEN}` }, labels: ['x'], n: 3 });
    const out = JSON.parse(redactRequest(body) as string);
    expect(out).toEqual({ title: `T ${REDACTED}`, body: `line one\n${REDACTED}`, comments: [{ path: 'a', body: REDACTED }], output: { summary: `s ${REDACTED}` }, labels: ['x'], n: 3 });
    // A body with nothing to redact goes as it was, byte for byte; a screenshot's base64 can't hold a token's `_`.
    const clean = JSON.stringify({ content: Buffer.from('\x89PNG ghp').toString('base64'), encoding: 'base64' });
    expect(redactRequest(clean)).toBe(clean);
    expect(redactRequest(undefined)).toBeUndefined();
  });

  test('github.ts redacts every request body before sending it', () => {
    const src = readFileSync('.github/agents/github.ts', 'utf8');
    expect(src).toContain("import { redactRequest } from './redact.ts';");
    expect(src).toContain('const body = redactRequest(init.body);');
  });

  test('a token in the comment a builder model left is redacted when the push job posts it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'redact-post-'));
    try {
      const outbox = join(dir, 'outbox');
      mkdirSync(outbox);
      writeFileSync(join(outbox, 'stop.txt'), 'needs-info\n');
      writeFileSync(join(outbox, 'comment.md'), `Audience: Project Manager\n\nThe token was\n${GH_TOKEN}\nin the log.`);
      const sent = join(dir, 'sent.jsonl');
      const stub = join(dir, 'stub.mjs');
      writeFileSync(
        stub,
        `import { appendFileSync } from 'node:fs';
globalThis.fetch = async (input, init = {}) => {
  appendFileSync(${JSON.stringify(sent)}, JSON.stringify({ url: String(input), method: init.method ?? 'GET', body: init.body ?? null }) + '\\n');
  return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
};
`,
      );
      const res = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, resolve('.github/agents/builder-push.ts'), 'outbox'], {
        env: { PATH: process.env.PATH ?? '', GITHUB_REPOSITORY: 'owner/repo', GITHUB_TOKEN: 'x', TICKET: '1162', MODE: 'build', DIR: outbox, BRANCH: '', PUSHED: '' },
        encoding: 'utf8',
      });
      expect(res.status, res.stdout + res.stderr).toBe(0);
      const calls = readFileSync(sent, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      const comment = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues/1162/comments'));
      expect(comment, JSON.stringify(calls)).toBeTruthy();
      expect(JSON.parse(comment.body).body).toBe(`Audience: Project Manager\n\nThe token was\n${REDACTED}\nin the log.`);
      expect(calls.map((c) => c.body ?? '').join('')).not.toContain(GH_TOKEN);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
