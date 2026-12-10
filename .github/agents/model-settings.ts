// Every model step's Claude Code settings (#1162, ADR-0019 decision 4): its
// Role's allowed and banned tools as permission rules, no Read outside the
// workspace, and Claude Code's sandbox around every command it runs, with a
// network allow-list. Each Role's tools script (tools.ts, review-tools.ts,
// coordinator-tools.ts, designer-tools.ts, consolidation-tools.ts) prints
// this as its `settings` output.
//
// The allow-list of commands is advisory: a model that can edit files and run
// `npm run` can run any code (ADR-0019, Context). The sandbox and the model
// job's read-only token (#1161) are the boundary. The sandbox needs bubblewrap
// and socat on the runner, which `.github/actions/model-sandbox` installs and
// checks before each model step.
//
// A command the sandbox refuses (a host off the list, a path it hides) fails;
// the Role then stops with `needs-info`, naming it. The list is never widened
// to get past one (the Project Manager, #1162's Settled decisions).
//
// Pure, no imports: tests/site-agents-model-sandbox.spec.ts runs it directly.

/**
 * The hosts a model's commands may reach: GitHub, the npm registry, live
 * chesamel.com, the Previews and production on chesamel.pages.dev, and
 * Playwright's browser downloads. `*.x` is any subdomain of x, never x itself.
 */
export const NETWORK_ALLOW = [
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
] as const;

/** Whether a model's command may reach `host`, by NETWORK_ALLOW. */
export function hostAllowed(host: string, list: readonly string[] = NETWORK_ALLOW): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return list.some((rule) => (rule.startsWith('*.') ? h.endsWith(rule.slice(1)) && h.length > rule.length - 1 : h === rule));
}

/**
 * Read refused outside the workspace (#1162): the process table (whose
 * `environ` holds the Claude login), the runner's own files and temp folder,
 * and the credentials and config in the home folder. `//` is an absolute
 * path and `~` the home folder (Claude Code's rule shapes). The caches a
 * build needs (`~/.npm`, `~/.cache`) stay readable, since the sandbox reads
 * these rules too.
 */
export const READ_DENY = [
  'Read(//proc/**)',
  'Read(//sys/**)',
  'Read(~/.claude.json)',
  'Read(~/.claude/.credentials.json)',
  'Read(~/.claude/projects/**)',
  'Read(~/.ssh/**)',
  'Read(~/.config/**)',
  'Read(~/.git-credentials)',
  'Read(~/.npmrc)',
  'Read(~/.docker/**)',
  'Read(~/runners/**)',
  'Read(~/work/_temp/**)',
  'Read(~/work/_actions/**)',
] as const;

/**
 * Environment for every command: Node sends its own requests (the measuring
 * scripts' fetch) through the sandbox's proxy, as npm, git and the browser
 * already do, and never sends the local build's requests there.
 */
export const SANDBOX_ENV = { NODE_USE_ENV_PROXY: '1', NO_PROXY: 'localhost,127.0.0.1,::1' } as const;

export interface ModelSettings {
  permissions: { allow: string[]; deny: string[] };
  sandbox: {
    enabled: true;
    autoAllowBashIfSandboxed: false;
    allowUnsandboxedCommands: false;
    network: { allowedDomains: string[]; allowLocalBinding: true };
  };
  env: Record<string, string>;
}

/**
 * The settings for one model step. The sandbox never lets a command through
 * by itself (`autoAllowBashIfSandboxed: false`: the allow-list still decides)
 * and never runs one outside it (`allowUnsandboxedCommands: false`).
 */
export function modelSettings(tools: { allowed: readonly string[]; banned: readonly string[] }): ModelSettings {
  return {
    permissions: { allow: [...tools.allowed], deny: [...tools.banned, ...READ_DENY.filter((r) => !tools.banned.includes(r))] },
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: false,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [...NETWORK_ALLOW], allowLocalBinding: true },
    },
    env: { ...SANDBOX_ENV },
  };
}

/**
 * Whether a permission-rule list lets a Bash command run: an allowed prefix
 * matches it and no banned one does (a ban wins). Rules are `Bash(<cmd>)`,
 * exact, or `Bash(<prefix>:*)`, the prefix then a space or the end. A model of
 * Claude Code's matching for the tests, never used to decide a run.
 */
export function bashAllowed(command: string, rules: { allowed: readonly string[]; banned: readonly string[] }): boolean {
  const matches = (rule: string) => {
    const m = /^Bash\((.*)\)$/.exec(rule);
    if (!m) return false;
    const inner = m[1];
    if (!inner.endsWith(':*')) return command === inner;
    const prefix = inner.slice(0, -2);
    return command === prefix || command.startsWith(`${prefix} `);
  };
  return rules.allowed.some(matches) && !rules.banned.some(matches);
}
