// Loading a page for the measuring scripts, past live's bot check (#557).
// Not a script of its own: measure.mjs, colours.mjs, shots.mjs, motion.mjs,
// text.mjs and click.mjs import it.
//
// Live chesamel.com sometimes answers a GitHub runner with a bot check ("Please
// wait while your request is being verified...") instead of the page, so a
// script had nothing to read (#457, #492). openPage() spots that page, gives
// it a few seconds to pass by itself, and otherwise waits and loads the page
// again, a few times. If live still answers with the bot check, it fails with
// a plain message naming it, never measuring the bot check as if it were the
// page. The Project Manager, 6 Dec 2026: "Retry now, host later"; asking
// live's host to let the runners through comes only if retries aren't enough.

/** The words live's bot-check page shows, matched without case. */
export const BOT_CHECK_TEXT = 'Please wait while your request is being verified';

/** How long to wait before each new try, in ms: 30s, 60s, then 120s (4 tries in all). */
export const WAITS = [30_000, 60_000, 120_000];

/** How long a bot check may take to pass by itself before a try counts as blocked, in ms. */
export const SETTLE = 15_000;

/**
 * The waits and settle time, from BOT_CHECK_WAITS (ms, comma-separated, or
 * empty for no retry) and BOT_CHECK_SETTLE: only for the tests, which can't
 * wait minutes. A Site Agent never sets them (no allow rule matches a command
 * with a variable in front), so it always gets the defaults.
 */
export function timingsFrom(env = process.env) {
  const ms = (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new Error(`Bad bot-check timing ${JSON.stringify(v)}: whole milliseconds.`);
    return n;
  };
  const waits = env.BOT_CHECK_WAITS === undefined ? WAITS : env.BOT_CHECK_WAITS === '' ? [] : env.BOT_CHECK_WAITS.split(',').map(ms);
  const settle = env.BOT_CHECK_SETTLE === undefined ? SETTLE : ms(env.BOT_CHECK_SETTLE);
  return { waits, settle };
}

/** Thrown when live still answers with its bot check after every try. */
export class BotCheckError extends Error {
  constructor(url, tries, waited) {
    const minutes = Math.round(waited / 6000) / 10;
    super(
      `Live answered ${url} with its bot check ("${BOT_CHECK_TEXT}...") instead of the page, ` +
        `on all ${tries} tries over about ${minutes} minutes of waiting, so nothing was measured. ` +
        'It is live\'s protection blocking this machine, not a fault in the page or the script: try again in a few minutes. ' +
        'If it keeps happening, the Project Manager may ask live\'s host to let the runners through (#557).',
    );
    this.name = 'BotCheckError';
  }
}

/** In the page: whether it shows the bot check rather than a page. */
export function showsBotCheck(text) {
  const body = document.body;
  if (!body) return false;
  return (body.innerText || body.textContent || '').toLowerCase().includes(text.toLowerCase());
}

// Whether the page still shows the bot check after up to `settle` ms. The
// check may pass by itself and move to the page, so a failed read (the page
// navigating) is read again.
async function stillBlocked(page, settle) {
  const end = Date.now() + settle;
  for (;;) {
    const blocked = await page.evaluate(showsBotCheck, BOT_CHECK_TEXT).catch(() => true);
    if (!blocked) {
      await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
      // Read once more: the load the check moved to may still be finishing.
      if (!(await page.evaluate(showsBotCheck, BOT_CHECK_TEXT).catch(() => true))) return false;
    }
    if (Date.now() >= end) return true;
    await page.waitForTimeout(500);
  }
}

/**
 * Loads `url` in `page` as the scripts always have (networkidle, 60s, a slow
 * load isn't a failure), then, while it shows live's bot check, waits and
 * loads it again. Throws BotCheckError when every try was blocked. `log` gets
 * one line per wait.
 */
export async function openPage(page, url, { env = process.env, log = (m) => console.error(m) } = {}) {
  const { waits, settle } = timingsFrom(env);
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    if (!(await stillBlocked(page, settle))) {
      if (attempt) log(`${url}: live let the page through on try ${attempt + 1}.`);
      return;
    }
    if (attempt >= waits.length) throw new BotCheckError(url, attempt + 1, waited);
    log(`${url}: live answered with its bot check (try ${attempt + 1} of ${waits.length + 1}); waiting ${Math.round(waits[attempt] / 1000)}s, then loading it again.`);
    await page.waitForTimeout(waits[attempt]);
    waited += waits[attempt];
  }
}

/**
 * For a script's own catch: a BotCheckError prints its plain message and ends
 * the script with exit code 1; anything else is thrown on as before.
 */
export function exitOnBotCheck(e) {
  if (!(e instanceof BotCheckError)) throw e;
  console.error(e.message);
  process.exit(1);
}
