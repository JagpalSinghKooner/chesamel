// Writes a page's full text and every image's src and alt, in reading order,
// into out/text/<TAG>/<page>.txt (#153). For copying live's wording and alt
// text word for word: unlike WebFetch it never cuts a long page short, and it
// keeps text that is in the page but hidden (a closed panel, a slide off
// screen), marked [hidden]. Text a page fetches only on a click (live's
// Founders' bios) isn't in the page, so it isn't here either, unless --click
// opens it.
//
//   node scripts/measure-live/text.mjs /who-we-are/ /our-team/          (live)
//   node scripts/measure-live/text.mjs --ours /who-we-are/
//   node scripts/measure-live/text.mjs --click='.read-bio' /who-we-are/our-team/
//
// --click=<css> (#159): after the page's text, clicks each element matching
// it (up to MAX=40), waits for what the click fetches and its transitions, and
// adds a "## After clicking" part with the lines that weren't in the page
// before that click (an opened bio), then presses Escape. A link to another
// page is skipped and named, never followed.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { cli } from './args.mjs';
import { actAndWait, clickLabel, guardPage, offPageLink, stayOnPage } from './click.mjs';
import { exitOnBotCheck } from './load.mjs';
import { liveCopy } from './snapshot.mjs';
import { extractText } from './text-extract.mjs';

const { base, tag, paths, options } = cli(['click']);
if (options.click !== undefined && (typeof options.click !== 'string' || !options.click.trim())) {
  console.error('--click needs a CSS selector.');
  process.exit(1);
}
const max = Number(process.env.MAX ?? 40);

const dir = new URL(`./out/text/${tag}/`, import.meta.url);
fs.mkdirSync(dir, { recursive: true });

// The lines of `now` that weren't in `then`, a repeated line counted as often as it repeats.
const added = (then, now) => {
  const left = new Map();
  for (const l of then) left.set(l, (left.get(l) ?? 0) + 1);
  return now.filter((l) => {
    const k = left.get(l) ?? 0;
    if (k) left.set(l, k - 1);
    return !k;
  });
};

// Past live's bot check, or else its saved copy (#1122).
const copy = liveCopy(base);
const browser = await chromium.launch();
for (const path of paths) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('chesamel-cookie-consent', JSON.stringify({ choice: 'rejected', at: Date.now() })));
  if (!(await copy.open(page, base + path).catch(exitOnBotCheck))) {
    if (options.click) console.error(`--click: the saved copy has no clicks, so nothing behind a click on ${path} was read.`);
    await copy.use('text', path, null, dir);
    await page.close();
    continue;
  }
  // Live's scripts wait for the first mouse move or scroll (docs/agents/handoff.md).
  await page.mouse.move(100, 100);
  await page.mouse.wheel(0, 50);
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 700) {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(800);

  const lines = await page.evaluate(extractText);

  if (options.click) {
    lines.push('', `## Clicks: ${options.click}`);
    const state = await guardPage(page);
    let current = lines.slice(0, -2);
    let n = 0;
    for (const handle of await page.$$(options.click)) {
      if (n >= max) break;
      const label = await handle.evaluate(clickLabel).catch(() => null);
      if (!label) continue;
      const away = await handle.evaluate(offPageLink);
      if (away) {
        lines.push(`${label}: skipped, a link to another page (${away})`);
        continue;
      }
      if (!(await handle.isVisible())) continue;
      n++;
      await handle.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      let clicked = true;
      const blocked = state.blocked.length;
      await actAndWait(page, state, () => handle.click({ timeout: 2000 }).catch(() => (clicked = false)));
      const left = await stayOnPage(page, state);
      if (left) {
        lines.push(`${label}: the click went to ${left}; went back`);
        current = await page.evaluate(extractText);
        continue;
      }
      if (!clicked) {
        lines.push(`${label}: could not be clicked (covered or moving)`);
        continue;
      }
      const now = await page.evaluate(extractText);
      const extra = added(current, now);
      lines.push('', `## After clicking ${n}: ${label}`, ...(extra.length ? extra : ['(nothing new)']));
      for (const u of state.blocked.slice(blocked)) lines.push(`(stopped a navigation to ${u})`);
      await actAndWait(page, state, () => page.keyboard.press('Escape'));
      current = await page.evaluate(extractText);
    }
    lines.push('', `(${n} clicked)`);
  }

  const name = path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home';
  const file = new URL(`${name}.txt`, dir);
  fs.writeFileSync(file, `# ${base}${path}\n\n${lines.join('\n')}\n`);
  console.log(`Wrote ${file.pathname} (${lines.length} lines)`);
  await page.close();
}
await browser.close();
