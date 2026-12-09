// The alert job of .github/workflows/consolidation.yml (#323's Q3). After a
// scheduled or manual run: a failed run opens one `consolidation-failed` +
// `needs-human` issue as chesamel-bot, @mentioning the Project Manager with
// the error and the run link, or comments on the one already open; a
// successful Apply comments on an open one. Nothing retries, and the issue
// holds nothing: the next due check is the retry. The Project Manager closes
// it. The rules are alertAction and alertPlan in consolidation-rules.ts.
// Each opening or comment is also one message in #web-pm, linking the issue
// (#373, slack-pm.ts consolidationAlertItem); a Slack error, or no
// SLACK_BOT_TOKEN, is a warning, never a failed job.
//
//   DECIDE=<result> APPLY=<result> ERROR=<apply's stderr> RUN_URL=… GITHUB_TOKEN=… SLACK_BOT_TOKEN=… node .github/agents/consolidation-alert.ts

import { appendFileSync, readFileSync } from 'node:fs';
import { ALERT_LABEL, alertAction, alertPlan, failureText } from './consolidation-rules.ts';
import { HttpError, all, post, repo } from './github.ts';
import { consolidationAlertItem, postPmItem, type ConsolidationAlertEvent } from './slack-pm.ts';
import { parseChannels } from './slack-intake.ts';

const env = (k: string) => process.env[k] ?? '';
const summary = (text: string) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
};

/** Tells #web-pm what was just done on the alert issue; never throws. */
async function tellPm(event: ConsolidationAlertEvent, number: number) {
  const token = env('SLACK_BOT_TOKEN');
  if (!token) return summary('::warning::#web-pm: no SLACK_BOT_TOKEN, so the alert is on GitHub only.');
  try {
    const channels = parseChannels(readFileSync('.github/policy/channels.json', 'utf8'));
    await postPmItem(channels, consolidationAlertItem({ event, number, repo }), token);
    summary(`#web-pm: posted alert #${number} (${event}).`);
  } catch (e) {
    summary(`::warning::#web-pm: couldn't post alert #${number}: ${(e as Error).message}`);
  }
}

// ERROR is the Apply step's stderr; only the thrown error is quoted.
const action = alertAction({ decide: env('DECIDE'), apply: env('APPLY'), error: failureText(env('ERROR')) });
const open = action.kind === 'none' ? [] : await all<Parameters<typeof alertPlan>[1][number]>(`/issues?state=open&labels=${ALERT_LABEL}`, 300);
const plan = alertPlan(action, open, env('RUN_URL'));

if (plan.kind === 'nothing') summary(action.kind === 'succeeded' ? 'This run succeeded and no alert is open.' : 'Not due, so no alert.');
else if (plan.kind === 'comment') {
  await post(`/issues/${plan.number}/comments`, { body: plan.body });
  summary(action.kind === 'succeeded' ? `Commented on alert #${plan.number}: this run succeeded.` : `Alert #${plan.number} was open, so this failure is a comment on it.`);
  await tellPm(action.kind === 'succeeded' ? 'succeeded' : 'again', plan.number);
} else {
  await post('/labels', { name: ALERT_LABEL, color: 'b60205', description: 'A Consolidation run failed (#323)' }).catch((e: HttpError) => {
    if (e.status !== 422) throw e; // it exists
  });
  const issue = await post<{ number: number }>('/issues', plan.issue);
  summary(`Opened alert #${issue.number}.`);
  await tellPm('opened', issue.number);
}
