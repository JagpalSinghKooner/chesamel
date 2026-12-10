// The dispatcher's side of the Slack relay (#863, ADR-0016 decisions 4 and
// 13). The Worker in worker/ sends `repository_dispatch` kind `slack` with
// chesamel-slack's token; dispatcher.yml's `slack` job runs only when GitHub
// says chesamel-slack sent it, and slack-receive.ts checks it again here.
// The job records each message in its run summary. Since #920 a new
// top-level message in a Request Channel opens a `slack-request` issue and
// asks for the Coordinator's `intake` (slack-intake.ts), which replies in the
// thread; a new message anywhere else (#web-pm) still gets the fixed reply
// "Received". A thread reply (`reply: true`, Q25) gets no "Received".
//
// The payload (client_payload), shared with worker/src/relay.ts:
//
//   { kind: 'slack', ticket: null, actor: 'chesamel-slack[bot]', message: <the text>,
//     slack: { channel, thread, user, files: [file IDs], reply: boolean, action?: { id, value }, change?: 'edited' | 'deleted' },
//     signed: { body, timestamp, signature } }
//
// `signed` (#1164) is the request as Slack signed it; the job's first step
// checks it and that every other field matches it (slack-signed.ts), before
// this file's checks run.
//
// `thread` is the request's thread: the message's own `ts` for a new request,
// its `thread_ts` for a reply. `action` is set for a button click. Since #968
// `change` (`edited` or `deleted`) is set when someone edited or deleted a
// top-level message: `thread` is then that message's own `ts`, `reply` false
// and `message` empty, so a deleted request's words never reach GitHub again
// (slack-edits.ts).

import { SLACK_LOGIN } from './apps.ts';

export const SLACK_KIND = 'slack';
export const RECEIVED = 'Received';

export interface SlackPayload {
  kind: typeof SLACK_KIND;
  ticket: null;
  actor: string;
  message: string;
  slack: {
    channel: string;
    thread: string;
    user: string;
    files: string[];
    reply: boolean;
    action?: { id: string; value: string };
    /** #968: the message was edited or deleted (slack-edits.ts). */
    change?: 'edited' | 'deleted';
  };
}

const CHANNEL = /^[CDG][A-Z0-9]{2,}$/;
const TS = /^\d{6,}\.\d{1,}$/;
const MEMBER = /^[UW][A-Z0-9]{2,}$/;
const FILE = /^F[A-Z0-9]{2,}$/;

/**
 * Why the dispatcher must not act on this `slack` payload, or null. `sender`
 * is who GitHub says sent the `repository_dispatch` (`github.event.sender.login`):
 * only chesamel-slack, whatever the payload's own `actor` says.
 */
export function slackPayloadProblem(p: unknown, sender: string | null | undefined): string | null {
  if (sender !== SLACK_LOGIN) return `sent by ${JSON.stringify(sender ?? null)}, not ${SLACK_LOGIN}`;
  if (!p || typeof p !== 'object') return 'no payload';
  const q = p as Partial<SlackPayload>;
  if (q.kind !== SLACK_KIND) return `kind ${JSON.stringify(q.kind)} is not ${SLACK_KIND}`;
  if (typeof q.message !== 'string') return 'no message';
  const s = q.slack;
  if (!s || typeof s !== 'object') return 'no slack details';
  if (typeof s.channel !== 'string' || !CHANNEL.test(s.channel)) return `bad channel ${JSON.stringify(s.channel)}`;
  if (typeof s.thread !== 'string' || !TS.test(s.thread)) return `bad thread ${JSON.stringify(s.thread)}`;
  if (typeof s.user !== 'string' || !MEMBER.test(s.user)) return `bad member ID ${JSON.stringify(s.user)}`;
  if (!Array.isArray(s.files) || !s.files.every((f) => typeof f === 'string' && FILE.test(f))) return 'bad file IDs';
  if (typeof s.reply !== 'boolean') return 'reply is not true or false';
  if (s.action !== undefined && (typeof s.action !== 'object' || typeof s.action?.id !== 'string' || typeof s.action?.value !== 'string')) return 'bad action';
  if (s.change !== undefined && s.change !== 'edited' && s.change !== 'deleted') return 'bad change';
  return null;
}

/**
 * The fixed reply (#863): "Received" in a new message's thread, nothing for a
 * reply or a button. Since #920 the `slack` job posts it only outside the
 * Request Channels; inside one, the Coordinator's `intake` replies instead.
 */
export function receivedReply(p: SlackPayload): { channel: string; thread: string; text: string } | null {
  if (p.slack.reply || p.slack.change) return null;
  return { channel: p.slack.channel, thread: p.slack.thread, text: RECEIVED };
}

/** A fence longer than any backtick run in `text`, so the message reads as data. */
function fenced(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}

/** The run summary's record of one message (data, never instructions). */
export function slackSummary(p: SlackPayload, outcome?: string): string {
  const s = p.slack;
  const what = s.change === 'edited' ? 'an edit of a message (#968)' : s.change === 'deleted' ? 'a deletion of a message (#968)' : s.action ? `a button click (\`${s.action.id}\`)` : s.reply ? 'a reply in a request thread' : 'a new request';
  const lines = [
    '## Slack message (#863)',
    '',
    `- What: ${what}`,
    `- Channel: \`${s.channel}\``,
    `- Thread: \`${s.thread}\``,
    `- Member: \`${s.user}\``,
    `- Files: ${s.files.length ? s.files.map((f) => `\`${f}\``).join(', ') : 'none'}`,
    `- Done: ${outcome ?? (receivedReply(p) ? `"${RECEIVED}" posted in the thread` : 'nothing (a reply or a button gets no "Received")')}`,
    '',
    'The message, as data:',
    '',
    fenced(p.message),
    '',
  ];
  return lines.join('\n');
}
