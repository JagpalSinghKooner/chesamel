// Security events alert #web-pm (#1170, ADR-0019 decision 10, finding M12 on
// #1134). The rules, pure and with no network, so
// tests/site-agents-security-events.spec.ts runs them on fixtures. Each event
// is one top-level message in #web-pm naming what changed, who and where, with
// links only: never a message's words or an issue's body (the Project
// Manager, 9 Dec 2026, #1134).
//
//   event                                       posted by
//   a merge that changes the system's files     security-events.yml `merge` (MODE=merge)
//   (mergeAlert())
//   people.json or channels.json changing       the same message, which names them first
//   a branch protection rule created, edited    security-events.yml `branch-protection`
//   or deleted (branchProtectionAlert())        (MODE=branch-protection)
//   a ruleset, Actions secret, environment or   status.yml `status` (status.ts), from the
//   environment secret added, changed or        hidden settings line it keeps in the status
//   removed (settingsChanges(), settingsAlert()) issue's body
//   the team resumes                            pause.yml `guard` (#1165, resumedMessage()
//                                               in pause-rules.ts)
//   more than 5 failed Slack signature checks   the Worker itself (badSignatureStep() in
//   in 10 minutes                               worker/src/relay.ts)
//
// Once each: a merge and a branch protection event each start one run, which
// posts once. The settings check posts only when the stored line and GitHub
// differ, then stores GitHub's, so the next run finds nothing new; a Slack
// error keeps the old line, so the next run tries again.

/** The folders whose change on main alerts the Project Manager, with the name each is shown by. */
export const WATCHED: { prefix: string; name: string }[] = [
  { prefix: '.github/workflows/', name: 'workflows' },
  { prefix: '.github/policy/', name: 'policy' },
  { prefix: '.github/agents/', name: 'agent code' },
  { prefix: '.github/actions/', name: 'actions' },
  { prefix: 'worker/', name: 'the Worker' },
];

/** Who may post or take requests (#920, #971): named first in a merge's alert. */
export const PEOPLE_FILES = ['.github/policy/people.json', '.github/policy/channels.json'];

/** How many changed files a merge's alert names before "and n more". */
export const FILES_SHOWN = 10;

const commitUrl = (repo: string, sha: string) => `https://github.com/${repo}/commit/${sha}`;
const pullUrl = (repo: string, n: number) => `https://github.com/${repo}/pull/${n}`;

/** The pull request a squash merge's subject names last, `… (#123)`, or null. */
export function pullOfSubject(subject: string): number | null {
  const m = subject.trim().match(/\(#(\d+)\)$/);
  return m ? Number(m[1]) : null;
}

/** The watched files among `files`, in path order, once each. */
export function watchedFiles(files: string[]): string[] {
  return [...new Set(files)].filter((f) => WATCHED.some((w) => f.startsWith(w.prefix))).sort();
}

/**
 * The #web-pm message for a push to main, or null when it changed no watched
 * file. Names the areas, people.json and channels.json first, the files (the
 * first FILES_SHOWN) and links the pull request and commit.
 */
export function mergeAlert(o: { files: string[]; sha: string; pull: number | null; pusher: string; repo: string; run: string }): string | null {
  const files = watchedFiles(o.files);
  if (!files.length) return null;
  const areas = WATCHED.filter((w) => files.some((f) => f.startsWith(w.prefix))).map((w) => w.name);
  const people = PEOPLE_FILES.filter((p) => files.includes(p)).map((p) => `\`${p.split('/').pop()}\``);
  const where = o.pull ? `<${pullUrl(o.repo, o.pull)}|#${o.pull}> (<${commitUrl(o.repo, o.sha)}|${o.sha.slice(0, 7)}>)` : `<${commitUrl(o.repo, o.sha)}|${o.sha.slice(0, 7)}>`;
  const shown = files.slice(0, FILES_SHOWN).map((f) => `• \`${f}\``);
  const more = files.length > FILES_SHOWN ? [`• and ${files.length - FILES_SHOWN} more`] : [];
  return [
    `Security: a merge to main changed ${areas.join(', ')}${people.length ? `, including ${people.join(' and ')}` : ''}: ${where}, pushed by ${o.pusher || 'unknown'}.`,
    ...shown,
    ...more,
    `Run: ${o.run}`,
  ].join('\n');
}

/** The #web-pm message for a `branch_protection_rule` event. */
export function branchProtectionAlert(o: { action: string; pattern: string; sender: string; repo: string; run: string }): string {
  return `Security: the branch protection rule \`${o.pattern || 'unnamed'}\` was ${o.action || 'changed'} by ${o.sender || 'unknown'}. Check it: <https://github.com/${o.repo}/settings/branches|branch settings>. Run: ${o.run}`;
}

// ---------------------------------------------------------------- GitHub settings, in the status run

/** The kinds of setting the status run watches, each with its settings page. */
export type SettingKind = 'ruleset' | 'secret' | 'environment' | 'environment-secret';
export const KINDS: SettingKind[] = ['ruleset', 'secret', 'environment', 'environment-secret'];

/**
 * What the status run read, by kind: each setting's name (an environment
 * secret's as `<environment>/<name>`) and when GitHub last changed it. A kind
 * that couldn't be read (no permission, an error) is absent.
 */
export type Settings = Partial<Record<SettingKind, Record<string, string>>>;

const PREFIX = '<!-- status: settings ';
const SUFFIX = ' -->';

/** The hidden line, names sorted, so the same settings always write the same text. */
export function settingsLine(s: Settings): string {
  const sorted = Object.fromEntries(
    KINDS.filter((k) => s[k]).map((k) => [k, Object.fromEntries(Object.entries(s[k]!).sort(([a], [b]) => a.localeCompare(b)))]),
  );
  return `${PREFIX}${JSON.stringify(sorted)}${SUFFIX}`;
}

/** The settings a body keeps, or null when it has no readable line (a first run). */
export function settingsOf(body: string | null | undefined): Settings | null {
  const line = (body ?? '').replace(/\r\n/g, '\n').split('\n').find((l) => l.startsWith(PREFIX) && l.endsWith(SUFFIX));
  if (!line) return null;
  try {
    const v = JSON.parse(line.slice(PREFIX.length, -SUFFIX.length)) as Record<string, unknown>;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const out: Settings = {};
    for (const k of KINDS) {
      const m = v[k];
      if (m === undefined) continue;
      if (!m || typeof m !== 'object' || Array.isArray(m) || Object.values(m).some((x) => typeof x !== 'string')) return null;
      out[k] = m as Record<string, string>;
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * The settings to keep: each kind read this run, else the kind as kept before,
 * so a failed read never forgets one (and never alerts on it).
 */
export function keptSettings(old: Settings | null, read: Settings): Settings {
  const out: Settings = {};
  for (const k of KINDS) {
    const v = read[k] ?? old?.[k];
    if (v) out[k] = v;
  }
  return out;
}

export interface SettingChange {
  kind: SettingKind;
  name: string;
  how: 'added' | 'changed' | 'removed';
}

/**
 * What changed between the kept settings and this run's reading. A kind not
 * kept before is its first reading, a baseline, so it alerts on nothing; a kind
 * not read this run is compared next run.
 */
export function settingsChanges(old: Settings | null, read: Settings): SettingChange[] {
  if (!old) return [];
  const out: SettingChange[] = [];
  for (const kind of KINDS) {
    const before = old[kind];
    const now = read[kind];
    if (!before || !now) continue;
    for (const name of Object.keys(now).sort()) {
      if (!(name in before)) out.push({ kind, name, how: 'added' });
      else if (before[name] !== now[name]) out.push({ kind, name, how: 'changed' });
    }
    for (const name of Object.keys(before).sort()) if (!(name in now)) out.push({ kind, name, how: 'removed' });
  }
  return out;
}

const LABEL: Record<SettingKind, string> = {
  ruleset: 'ruleset',
  secret: 'Actions secret',
  environment: 'environment',
  'environment-secret': 'environment secret',
};
const PAGE: Record<SettingKind, string> = {
  ruleset: 'settings/rules',
  secret: 'settings/secrets/actions',
  environment: 'settings/environments',
  'environment-secret': 'settings/environments',
};

/** The #web-pm message for the settings that changed, or null for none. Names and links only. */
export function settingsAlert(changes: SettingChange[], repo: string, run: string): string | null {
  if (!changes.length) return null;
  const lines = changes.map((c) => `• ${LABEL[c.kind]} \`${c.name}\` ${c.how}: <https://github.com/${repo}/${PAGE[c.kind]}|check it>`);
  return [`Security: GitHub settings changed since the last status run:`, ...lines, `Run: ${run}`].join('\n');
}

/**
 * The body to write with `kept`'s line: `next` (the rewritten body) when there
 * is one, else `old` when only the line changed, else null (no edit). The line
 * goes just above `marker`, replacing any earlier one; a body without the
 * marker is left as it is.
 */
export function withSettings(old: string | null | undefined, next: string | null, kept: Settings | null, marker: string): string | null {
  const isLine = (l: string) => l.startsWith(PREFIX) && l.endsWith(SUFFIX);
  const lines = (b: string) => b.replace(/\r\n/g, '\n').split('\n');
  const oldLine = lines(old ?? '').find(isLine) ?? null;
  const line = kept ? settingsLine(kept) : oldLine;
  const base = next ?? (old && line !== oldLine ? old : null);
  if (base === null) return null;
  const text = lines(base).filter((l) => !isLine(l)).join('\n');
  const at = text.indexOf(marker);
  if (at < 0 || !line) return text;
  return `${text.slice(0, at)}${line}\n${text.slice(at)}`;
}
