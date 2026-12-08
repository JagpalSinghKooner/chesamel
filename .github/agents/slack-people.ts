// The people list from #web-pm (#971, ADR-0016 decision 38, Q32 and Q44):
// pure rules with no network, so tests/site-agents-slack-people.spec.ts runs
// them on fixtures. slack-pm-people.ts runs them in the `slack` job.
//
// The Project Manager types, as a top-level message in #web-pm:
//   add @Priya                    makes Priya a Requester
//   add @Priya as content editor  makes her a Content Editor
//   remove @Sam                   takes Sam off the list
// Each change is a commit to .github/policy/people.json on one branch,
// PEOPLE_BRANCH, with one pull request: it is on the Project Manager's list
// (PM_ONLY_PATHS), so it merges only on their GitHub approval (decision 15).
// The bot never adds anyone to a Slack channel; the Project Manager does
// (Q44). A leaver's open requests pass to the Project Manager (Q32, settled
// 8 Dec 2026): each one's marker names them, so they count as its Requester
// as after a handover (decision 32), its thread is told "<first name> has
// this now", and they can hand it on as usual; nothing is cancelled. Only
// the Project Manager's message gets here (slack-pm.ts pmStep).

import { SLACK_REQUEST } from './engine.ts';
import { parseRequest, type Person } from './slack-intake.ts';
import { PM_KIND, ghSafe } from './slack-summary.ts';

export const PEOPLE_PATH = '.github/policy/people.json';
/** The one branch every people-list change goes on, while its pull request is open. */
export const PEOPLE_BRANCH = 'slack-people-list';

export type PeopleKind = 'Requester' | 'Content Editor';
export type PeopleCommand = { do: 'add'; user: string; kind: PeopleKind } | { do: 'remove'; user: string } | { do: 'help' };

const MENTION = '<@([UW][A-Z0-9]{2,})(?:\\|[^>]*)?>';
const END = '\\s*[.!]?\\s*$';
const ADD = new RegExp(`^\\s*add\\s+${MENTION}(?:\\s+as\\s+(?:an?\\s+)?(requester|content\\s+editor))?${END}`, 'i');
const REMOVE = new RegExp(`^\\s*remove\\s+${MENTION}${END}`, 'i');
/** An add or remove of someone, read or not: "add @Priya" typed without picking her from Slack's list is still meant for here. */
const LOOKS_LIKE = /^\s*(?:add|remove)\s+(?:<@|@)/i;

/** The command in a top-level message, `help` for an add or remove it can't read, or null for anything else. */
export function parsePeopleCommand(text: string): PeopleCommand | null {
  const add = text.match(ADD);
  if (add) return { do: 'add', user: add[1], kind: add[2] && /content/i.test(add[2]) ? 'Content Editor' : 'Requester' };
  const remove = text.match(REMOVE);
  if (remove) return { do: 'remove', user: remove[1] };
  return LOOKS_LIKE.test(text) ? { do: 'help' } : null;
}

/** "a Requester", "an Editor": the kind with its article. */
const aKind = (kind: string) => `${/^[AEIOU]/.test(kind) ? 'an' : 'a'} ${kind}`;

export const PEOPLE_REPLY = {
  help: 'To change the people list, @mention them, picked from Slack\'s list: "add @Priya" (a Requester), "add @Priya as content editor", or "remove @Sam".',
  already: (name: string, kind: string) => `${name} is already on the list as ${aKind(kind)}, so nothing changed.`,
  notListed: (user: string) => `<@${user}> isn't on the list, so nothing changed.`,
  pm: 'The Project Manager stays on the list and keeps their kind; change that on GitHub.',
  noName: (user: string, why: string) =>
    `I couldn't read <@${user}>'s first name from Slack (${why}; the bot needs Slack's users:read permission), so nothing changed.`,
  opened: (o: { url: string; pr: number; line: string; fresh: boolean }) =>
    `${o.line}: ${o.fresh ? 'opened' : 'added to'} <${o.url}|pull request #${o.pr}>. It changes who may use Slack, so approve it on GitHub; it takes effect once it is merged. Add new people to the Slack channels yourself: the bot never does.`,
  undone: (o: { url: string; pr: number; line: string }) => `${o.line}: the list is back to what it is now, so I closed <${o.url}|pull request #${o.pr}>.`,
  failed: (why: string) => `I couldn't make that change (${why}). Please send it again; if it fails twice, change it on GitHub.`,
  /** Q32: each of the leaver's requests' own thread. */
  handedToPm: (pm: string) => `${pm} has this now.`,
  /** Q32: #web-pm, the list of what passed to them. */
  leaver: (name: string, list: string[]) =>
    `${name}'s ${list.length} open request${list.length === 1 ? '' : 's'} now pass${list.length === 1 ? 'es' : ''} to you, and you count as the Requester; each thread was told. To hand one on, type "handing this to <name>" in its thread:\n${list.map((l) => `• ${l}`).join('\n')}`,
  handFailed: (n: number, why: string) => `#${n} couldn't pass to you (${why}); it still names its old Requester, so please take it on GitHub.`,
} as const;

/** One line naming the change, for the thread and the commit; `listed`: an add of someone already listed changes their kind. */
export function changeLine(cmd: Exclude<PeopleCommand, { do: 'help' }>, name: string, listed = false): string {
  if (cmd.do === 'remove') return `Remove ${name}`;
  return listed ? `${name} becomes ${aKind(cmd.kind)}` : `Add ${name} as ${aKind(cmd.kind)}`;
}

/**
 * The list after the command, or a reply when nothing changes. An add of
 * someone listed as the other kind changes their kind. The Project Manager is
 * never removed or changed here. `name` is the first name Slack gave for an
 * add (null when it couldn't be read); a remove needs none.
 */
export function peopleChange(
  people: Person[],
  cmd: Exclude<PeopleCommand, { do: 'help' }>,
  name: string | null,
): { do: 'change'; people: Person[]; line: string } | { do: 'reply'; text: string } {
  const listed = people.find((p) => p.slack === cmd.user) ?? null;
  if (listed?.kind === PM_KIND) return { do: 'reply', text: PEOPLE_REPLY.pm };
  if (cmd.do === 'remove') {
    if (!listed) return { do: 'reply', text: PEOPLE_REPLY.notListed(cmd.user) };
    return { do: 'change', people: people.filter((p) => p.slack !== cmd.user), line: changeLine(cmd, listed.name) };
  }
  if (listed?.kind === cmd.kind) return { do: 'reply', text: PEOPLE_REPLY.already(listed.name, listed.kind) };
  if (listed) return { do: 'change', people: people.map((p) => (p.slack === cmd.user ? { ...p, kind: cmd.kind } : p)), line: changeLine(cmd, listed.name, true) };
  if (!name) return { do: 'reply', text: PEOPLE_REPLY.noName(cmd.user, 'no first name') };
  return { do: 'change', people: [...people, { slack: cmd.user, name, kind: cmd.kind }], line: changeLine(cmd, name) };
}

/** people.json with this list, in the file's own shape: its comments as they are, one person per line. */
export function renderPeople(text: string, people: Person[]): string {
  const data = JSON.parse(text) as Record<string, unknown>;
  const other = Object.keys(data).filter((k) => k !== '$comment' && k !== 'people');
  if (other.length) throw new Error(`people.json has a key this can't keep (${other.join(', ')}); change it on GitHub`);
  const comments = Array.isArray(data.$comment) ? data.$comment : [];
  const row = (p: Person) => `    { "slack": ${JSON.stringify(p.slack)}, "name": ${JSON.stringify(p.name)}, "kind": ${JSON.stringify(p.kind)} }`;
  return [
    '{',
    ...(comments.length ? ['  "$comment": [', comments.map((c) => `    ${JSON.stringify(c)}`).join(',\n'), '  ],'] : []),
    '  "people": [',
    people.map(row).join(',\n'),
    '  ]',
    '}',
    '',
  ].join('\n');
}

/** Slack's users.info `user`, the fields read. */
export interface SlackUser {
  is_bot?: boolean;
  deleted?: boolean;
  real_name?: string;
  profile?: { first_name?: string; real_name?: string; display_name?: string };
}

/** The first name only (decision 2: the repo is public): the profile's first name, else the real name's first word; letters, `-` and `'` only. */
export function firstNameOf(u: SlackUser): string | null {
  if (u.is_bot || u.deleted) return null;
  for (const raw of [u.profile?.first_name, u.real_name, u.profile?.real_name]) {
    const word = (raw ?? '').trim().split(/\s+/)[0] ?? '';
    if (/^\p{L}[\p{L}'’-]{0,39}$/u.test(word)) return word;
  }
  return null;
}

/** The pull request's title and body, from main's list to the branch's: every change, so a second change retitles it. */
export function peoplePr(main: Person[], after: Person[]): { title: string; body: string; changes: number } {
  const lines: string[] = [];
  const short: string[] = [];
  for (const p of after) {
    const was = main.find((m) => m.slack === p.slack);
    if (!was) {
      lines.push(`- Add ${ghSafe(p.name)} (\`${p.slack}\`) as ${aKind(p.kind)}`);
      short.push(`add ${p.name}`);
    } else if (was.kind !== p.kind) {
      lines.push(`- ${ghSafe(p.name)} (\`${p.slack}\`) becomes ${aKind(p.kind)}`);
      short.push(`${p.name} becomes ${aKind(p.kind)}`);
    }
  }
  for (const m of main) {
    if (after.some((p) => p.slack === m.slack)) continue;
    lines.push(`- Remove ${ghSafe(m.name)} (\`${m.slack}\`)`);
    short.push(`remove ${m.name}`);
  }
  const title = `People list: ${short.join(', ')}`;
  const body = [
    '## For the Project Manager',
    '',
    'This changes who may use the Slack channels, as you asked in #web-pm. Approve it here on GitHub; it takes effect once it is merged, since the relay reads the list from main. The bot never adds anyone to a Slack channel, so do that yourself. If something is wrong, close this pull request and nothing changes.',
    '',
    `Made from #web-pm (#971, ADR-0016 decision 38). It changes \`${PEOPLE_PATH}\` only, which is on the Project Manager's list, so it waits for their GitHub approval. It has no ticket on purpose: each change comes from #web-pm. A later add or remove from #web-pm is added here while it is open.`,
    '',
    '## Changes',
    '',
    ...lines,
    '',
  ].join('\n');
  return { title: title.length > 200 ? `${title.slice(0, 199)}…` : title, body, changes: lines.length };
}

/** An open issue, the fields leaverRequests reads. */
export type OpenIssue = { number: number; title: string; user: { login: string } | null; labels: { name: string }[]; body: string | null; pull_request?: unknown };

export interface LeaverRequest {
  number: number;
  title: string;
  channel: string;
  thread: string;
  /** The issue's body, whose marker handToPm() rewrites. */
  body: string;
}

/** A leaver's open requests: chesamel-bot's open `slack-request` records whose Requester is them (Q32: they pass to the Project Manager). */
export function leaverRequests(issues: OpenIssue[], leaver: string, bot: string): LeaverRequest[] {
  const out: LeaverRequest[] = [];
  for (const i of issues) {
    if (i.pull_request || i.user?.login !== bot || !i.labels.some((l) => l.name === SLACK_REQUEST)) continue;
    const r = parseRequest(i.body);
    if (r?.user === leaver) out.push({ number: i.number, title: i.title, channel: r.channel, thread: r.thread, body: i.body ?? '' });
  }
  return out;
}

const MARKER = /^<!-- slack-request: (\{.*\}) -->$/m;
/** JSON safe inside an HTML comment, as slack-intake.ts writes the marker. */
const commentJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');

/**
 * Q32 (settled 8 Dec 2026): the request's body with its marker naming the
 * Project Manager as the Requester, as a handover does (decision 32); nothing
 * else changes, so every later step reads them as the Requester. #963's
 * withRequester() (slack-handover.ts, PR #996) does the same for a typed
 * handover: once both are on main, one can call the other. Throws when the
 * body has no marker.
 */
export function handToPm(body: string, pm: Pick<Person, 'slack' | 'name'>): string {
  const m = body.match(MARKER);
  if (!m) throw new Error('no slack-request marker in the issue body');
  const record = { ...(JSON.parse(m[1]) as Record<string, unknown>), user: pm.slack, name: pm.name };
  return body.replace(MARKER, () => `<!-- slack-request: ${commentJson(record)} -->`);
}

/** The issue's record that the request passed to the Project Manager. */
export const HANDED_TO_PM_MARK = '<!-- slack: handed-to-pm -->';
export function handedToPmComment(o: { from: string; pm: string }): string {
  return [
    HANDED_TO_PM_MARK,
    `${ghSafe(o.from)} was taken off the people list in #web-pm, so this request passed to the Project Manager: ${ghSafe(o.pm)} now counts as the Requester, confirms, changes, cancels and approves from here, and may hand it on as usual. The marker above names them (ADR-0016 decisions 32 and 38, Q32, #971).`,
  ].join('\n');
}
