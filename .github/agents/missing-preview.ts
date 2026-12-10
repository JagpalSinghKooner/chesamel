// review.yml's `missing-preview` job (#1226). The sweep found no `Cloudflare
// Pages` check on a pull request's head 30 minutes or more after CI finished,
// and the gate (which checked again) said `missing-preview` with a STEP. This
// takes that step and marks it with one of chesamel-bot's comments on the pull
// request (missingComment in review-rules.ts), which is how the next sweep
// knows where the head stands, so each step happens once per head:
//
// - retry: the `preview-retry` job already asked Cloudflare to retry the
//   commit's Preview; this comments that it did.
// - rebase (an `agent-pr` pull request with a ticket): comments, then starts
//   the ticket's Role in mode `rebase` (repository_dispatch, kind `rebase`),
//   never a fix round.
// - report: comments once, @mentioning the Project Manager; on an `agent-pr`
//   pull request with a ticket it also adds `needs-human` to the ticket and
//   the pull request and gives the ticket's slot back, as the verdict's
//   escalation does. Anything else gets the comment alone, no label.
//
// It never checks out or runs the pull request's code. GITHUB_TOKEN is
// chesamel-bot's (Issues and Pull requests write), so the label's events
// fire (#286); DISPATCH_TOKEN is the job's own (contents: write), used only
// for repository_dispatch.

import { BOT, EVENT_TYPE, IN_PROGRESS, NEEDS_HUMAN, type Payload } from './engine.ts';
import { all, api, post, removeLabel, repo } from './github.ts';
import { countedFetch } from './call-count.ts';
import { isMissingStep, missingComment, missingMarks, type MissingStep } from './review-rules.ts';

const env = (k: string) => process.env[k] ?? '';
const number = Number(env('PR_NUMBER'));
const sha = env('SHA');
const asked = env('STEP');
const ticket = env('AGENT_PR') === 'true' ? Number(env('TICKET')) || null : null;
const run = env('RUN_URL');
if (!number || !sha || !isMissingStep(asked)) throw new Error('PR_NUMBER, SHA and STEP (retry, rebase or report) are required');
// A rebase needs a ticket whose Role merges `main` in; without one, the Project Manager is told instead.
const step: MissingStep = asked === 'rebase' && !ticket ? 'report' : asked;

async function dispatch(payload: Payload) {
  const res = await countedFetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env('DISPATCH_TOKEN')}`, accept: 'application/vnd.github+json' },
    body: JSON.stringify({ event_type: EVENT_TYPE, client_payload: payload }),
  });
  if (!res.ok) throw new Error(`repository_dispatch: ${res.status} ${await res.text()}`);
  console.log(`repository_dispatch ${EVENT_TYPE}: ${JSON.stringify(payload)}`);
}

const pr = await api<{ state: string; head: { sha: string } }>(`/pulls/${number}`);
if (pr.state !== 'open' || pr.head.sha !== sha) {
  console.log(`#${number} is ${pr.state} at ${pr.head.sha.slice(0, 7)}, not ${sha.slice(0, 7)}: nothing to do`);
} else {
  const marks = missingMarks(await all<{ user: { login: string } | null; body: string | null; created_at: string }>(`/issues/${number}/comments`, 1000));
  if (marks.some((m) => m.step === step && m.sha === sha)) {
    console.log(`#${number} at ${sha.slice(0, 7)}: its \`${step}\` step is already marked, so nothing happens twice (#1226)`);
  } else {
    // The mark goes first: a dispatch that fails then never repeats the step, and the next one follows in 30 minutes.
    await post(`/issues/${number}/comments`, { body: missingComment({ step, sha, ticket, run, retry: env('RETRY') || undefined }) });
    if (step === 'rebase') await dispatch({ kind: 'rebase', ticket: ticket!, actor: BOT, message: String(number) });
    if (step === 'report' && ticket) {
      await post(`/issues/${ticket}/labels`, { labels: [NEEDS_HUMAN] });
      await post(`/issues/${number}/labels`, { labels: [NEEDS_HUMAN] });
      // Give the slot back, as the verdict's escalation does.
      await removeLabel(ticket, IN_PROGRESS);
      await dispatch({ kind: 'freed', ticket, actor: BOT, message: `#${ticket} stopped: needs-human (its Preview never posted, #1226)` });
    }
    console.log(`#${number} at ${sha.slice(0, 7)}: took the \`${step}\` step (#1226)`);
  }
}
