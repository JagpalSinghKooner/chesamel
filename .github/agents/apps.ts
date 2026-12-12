// Which GitHub App each workflow job mints its token from (#465, ADR-0012).
// tests/site-agents-apps.spec.ts fails when a job mints a token that isn't on
// this map, or with another App's secrets than the map says.
//
// Four Apps (ADR-0012), each with its own 5,000 GitHub API calls an hour,
// a fifth, chesamel-slack, held only by the Slack relay (#863, below), and a
// sixth, chesamel-records, which writes Slack press records (#1131, below):
// chesamel-bot and chesamel-ops run in workflows; chesamel-reader (local
// reads) is minted only by scripts/bot-token.mjs on the Mac. chesamel-maintainer
// (workflow pushes) is minted on the Mac too, and in one workflow step: the
// Harness Developer's push step (#630, ADR-0013 decision 2, PUSH_TOKENS).
//
// The rule (#465 decision 3): a job stays on chesamel-bot when it posts a
// required check, starts or restarts agents, adds a label agents act on, or
// opens a pull request. Everything else that writes may use chesamel-ops
// (Issues write, Contents write, Pull requests read).
//
// Until the Project Manager creates chesamel-ops and adds its two secrets to
// the `agents` environment, an `ops` job falls back to chesamel-bot's:
// `${{ secrets.CHESAMEL_OPS_APP_ID || secrets.CHESAMEL_BOT_APP_ID }}`, and the
// same for the key. Its token is then chesamel-bot's, which the job's API
// budget line names (the token step's `app-slug` output).

export type App = 'bot' | 'ops' | 'maintainer' | 'records';

/** The logins each App posts as. */
export const BOT_LOGIN = 'chesamel-bot[bot]';
export const OPS_LOGIN = 'chesamel-ops[bot]';
/** The slugs `actions/create-github-app-token` gives as `app-slug`. */
export const BOT_SLUG = 'chesamel-bot';
export const OPS_SLUG = 'chesamel-ops';

/** The `app-id` and `private-key` a job of each App passes, exactly. */
export const SECRETS: Record<App, { appId: string; privateKey: string }> = {
  bot: {
    appId: '${{ secrets.CHESAMEL_BOT_APP_ID }}',
    privateKey: '${{ secrets.CHESAMEL_BOT_PRIVATE_KEY }}',
  },
  ops: {
    appId: '${{ secrets.CHESAMEL_OPS_APP_ID || secrets.CHESAMEL_BOT_APP_ID }}',
    privateKey: '${{ secrets.CHESAMEL_OPS_PRIVATE_KEY || secrets.CHESAMEL_BOT_PRIVATE_KEY }}',
  },
  // #630: in the `agents` environment, which only `main` may use; no fallback.
  maintainer: {
    appId: '${{ secrets.CHESAMEL_MAINTAINER_APP_ID }}',
    privateKey: '${{ secrets.CHESAMEL_MAINTAINER_PRIVATE_KEY }}',
  },
  // #1131: in the `agents` environment; no fallback, ever (RECORDS_TOKENS).
  records: {
    appId: '${{ secrets.CHESAMEL_RECORDS_APP_ID }}',
    privateKey: '${{ secrets.CHESAMEL_RECORDS_PRIVATE_KEY }}',
  },
};

/** Every job that mints a token (its `id: token` step), as `<workflow file>:<job>`. */
export const JOBS: Record<string, App> = {
  // Consolidation: reading the Diaries is housekeeping. Answering the Project
  // Manager's Drop comments pushes to, edits and auto-merges the Lesson pull
  // request, whose CI the Reviewer must accept, so it stays on chesamel-bot, as
  // do opening that pull request, its tickets and the alert issue (#465).
  'consolidation.yml:work': 'ops',
  'consolidation.yml:answer': 'bot',
  'consolidation.yml:apply': 'bot',
  'consolidation.yml:alert': 'bot',
  // #792: opens a ready-for-agent Developer ticket, a label agents act on.
  'main-red.yml:main-red': 'bot',
  // #1089: posts `Cloudflare Pages` on an engine-only main commit, the check the production check waits for.
  'main-pages.yml:pages': 'bot',
  'diary.yml:record': 'ops',
  'status.yml:status': 'ops',
  // Turns auto-merge off: a pull request write chesamel-ops doesn't hold.
  'status.yml:auto-merge-off': 'bot',
  'dispatcher.yml:after-merge': 'bot',
  // #920: opens a slack-request issue and sends kind `request`, which starts the Coordinator.
  'dispatcher.yml:slack': 'bot',
  // #923: reminds and closes a slack-request record; the dispatcher stays on chesamel-bot (ADR-0012 decision 6).
  'dispatcher.yml:slack-due': 'bot',
  // #1295: the watchdog's poke, repository_dispatch kind `freed`, which starts the fill.
  'dispatcher.yml:health': 'bot',
  // #1290: wakes the fill (kind `freed`) once both canaries pass, and opens the `breaker` issue, a label the fill acts on.
  'dispatcher.yml:canary-watch': 'bot',
  // #1292: the circuit breaker opens a `breaker` issue and adds `restart-waiting` (labels the fill and resume act on), and starts the canaries.
  'breaker.yml:count': 'bot',
  'breaker.yml:self-check': 'bot',
  // #1165: puts back a pause anyone but the Project Manager ended (a label agents act on) and turns auto-merge off and on.
  'pause.yml:guard': 'bot',
  'pause.yml:freeze': 'bot',
  'policy.yml:policy': 'bot',
  'production-check.yml:green': 'bot',
  // #953: "It's live" on a Slack request's pull request, beside the record the slack job and the Coordinator wrote as chesamel-bot.
  'production-check.yml:live': 'bot',
  'production-check.yml:rollback': 'bot',
  'production-hold.yml:comment': 'bot',
  // #794: opens a flaky-test ticket and adds `ready-for-agent`, a label agents act on.
  'review.yml:flaky': 'bot',
  // #1063: posts `Cloudflare Pages`, a required check.
  'review.yml:pages': 'bot',
  // #1226: adds `needs-human`, a label agents act on, and starts a `rebase` run.
  'review.yml:missing-preview': 'bot',
  'review.yml:review': 'bot',
  'review.yml:verdict': 'bot',
  // #1289: posts `Canary (<role>)`, the check #1290 holds the queue on (Checks write only).
  'review.yml:canary': 'bot',
  'role-content-writer.yml:canary': 'bot',
  'role-developer.yml:canary': 'bot',
  'role-harness-developer.yml:canary': 'bot',
  'role-seo-specialist.yml:canary': 'bot',
  // #1161 (ADR-0019 decision 4): a builder Role's work job, where its model
  // runs, mints no token; its push job pushes the branch and opens or edits
  // the pull request.
  'role-content-writer.yml:mark-rebase': 'bot',
  'role-content-writer.yml:push': 'bot',
  'role-content-writer.yml:report': 'bot',
  'role-coordinator.yml:apply': 'bot',
  'role-coordinator.yml:slack-due': 'bot',
  'role-coordinator.yml:work': 'bot',
  'role-designer.yml:apply': 'bot',
  'role-designer.yml:work': 'bot',
  'role-developer.yml:mark-rebase': 'bot',
  'role-developer.yml:push': 'bot',
  'role-developer.yml:report': 'bot',
  'role-harness-developer.yml:mark-rebase': 'bot',
  // #630: reads the agents environment's deployment branches, comments, and
  // opens the pull request; its maintainer token is in PUSH_TOKENS.
  'role-harness-developer.yml:push': 'bot',
  'role-harness-developer.yml:report': 'bot',
  'role-seo-specialist.yml:mark-rebase': 'bot',
  'role-seo-specialist.yml:push': 'bot',
  'role-seo-specialist.yml:report': 'bot',
  'usage-limit-wait.yml:failed': 'bot',
};

/**
 * A second token a job mints only to read an App's allowance, as
 * `<workflow file>:<job>:<step id>`: read-only (`permission-metadata: read`),
 * never revoked (revoking costs a call; it expires in an hour), never used to
 * write. The status job reads chesamel-bot's allowance with it, for the
 * status issue's API line.
 */
export const ALLOWANCE_TOKENS: Record<string, App> = {
  'status.yml:status:bot-token': 'bot',
};

/**
 * #1170 (ADR-0019 decision 10): a second token a job mints only to list the
 * repository's Actions and environment secrets (names and dates; GitHub never
 * gives a value), as `<workflow file>:<job>:<step id>`: Secrets and
 * Environments read only, never revoked, never used to write. The status job
 * posts a change in #web-pm.
 */
export const SETTINGS_TOKENS: Record<string, App> = {
  'status.yml:status:settings-token': 'ops',
};

/**
 * #630 (ADR-0013 decision 2): the one step that mints chesamel-maintainer's
 * key, as `<workflow file>:<job>:<step id>`, with Contents and Workflows
 * write, to push a Harness Developer branch that may change
 * .github/workflows/**, and Pull requests write, to turn on its auto-merge
 * (#653). It mints only after the job has read that the
 * `agents` environment lets `main` alone deploy (harness-push-rules.ts).
 */
export const PUSH_TOKENS: Record<string, App> = {
  'role-harness-developer.yml:push:maintainer': 'maintainer',
};

/**
 * #1131 (the Project Manager, 9 Dec 2026: "Security is important"): a sixth
 * App, chesamel-records (Issues and Pull requests write, Metadata read), the
 * only login a Slack press's record counts from (slack-records.ts): an
 * Approve, the Project Manager's Approve, a Lesson answer, a Needs changes
 * press and its reply. Every Role and model job posts as chesamel-bot, so none
 * can write a record that counts. Its key is read by one step only: the
 * `records` mint step of dispatcher.yml's `slack` job, which runs on a Slack
 * event the Worker checked and sent as chesamel-slack, runs no model, and
 * hands the token to slack-receive.ts as RECORDS_TOKEN. No fallback to
 * chesamel-bot: until its secrets exist, a press records nothing.
 */
export const RECORDS_TOKENS: Record<string, App> = {
  'dispatcher.yml:slack:records': 'records',
};
/** The login the records are trusted from (slack-approved.ts RECORDS_LOGIN, kept equal by tests/site-agents-slack-records.spec.ts). */
export const RECORDS_LOGIN = 'chesamel-records[bot]';

/**
 * #863 (ADR-0016 decision 3): a fifth App, chesamel-slack (Contents write,
 * Metadata read), held only by the Slack relay, the Cloudflare Worker in
 * worker/. The Worker mints its token to read the people list and send
 * `repository_dispatch` kind `slack`, and (#1295) on its Cloudflare timer kind
 * `health`; no workflow job ever mints it, so it isn't an `App` above. The
 * dispatcher accepts kinds `slack` and `health` only from this login, and
 * nothing else from it.
 */
export const SLACK_LOGIN = 'chesamel-slack[bot]';
/** chesamel-slack's two secrets in the `agents` environment. */
export const SLACK_SECRETS = ['CHESAMEL_SLACK_APP_ID', 'CHESAMEL_SLACK_PRIVATE_KEY'] as const;
/**
 * The one workflow that names them: it hands them to the Worker with
 * `wrangler secret put` on each deploy, and mints nothing.
 */
export const SLACK_SECRET_WORKFLOWS = ['worker-deploy.yml'];
