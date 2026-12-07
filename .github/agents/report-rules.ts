// Rules for report.ts that need no GitHub call, so a test can read them.

// #652: the Harness Developer's push job posts its own stop comment when it
// fails, naming why the push failed (Project Manager, 6 Dec 2026, option A).
// The Report job then skips its "ended without a pull request" stop, so one
// failure leaves one comment. PUSH_RESULT is `needs.push.result`, set only by
// role-harness-developer.yml; any other Role passes nothing and stops as before.
export function pushJobStopped(pushResult: string | undefined): boolean {
  return pushResult === 'failure';
}
