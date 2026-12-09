// Screenshots whole pages in 2000px segments, at 1440 and 390, into
// out/shots/<TAG>/<page>_<width>_<n>.png, for compare.py.
//
//   node scripts/measure-live/shots.mjs /what-we-do/                 (live)
//   node scripts/measure-live/shots.mjs --ours /what-we-do/
//   node scripts/measure-live/shots.mjs --widths=1024,1280 /what-we-do/   (other widths, #405)
//   node scripts/measure-live/shots.mjs --motion --only=0,1 /what-we-do/  (motion on, first two segments, #771)
//
// --widths= (or WIDTHS=1440 by hand) sets the widths, --only= (or ONLY=0,1) the
// segments, --motion (or MOTION=1) keeps motion on. The flag wins over its prefix.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { cli, motionFrom, onlyFrom, widthsFrom } from './args.mjs';
import { exitOnBotCheck } from './load.mjs';
import { liveCopy } from './snapshot.mjs';

// --widths is a flag as well as WIDTHS, since a Site Agent can't put WIDTHS=… in front (#405, as measure.mjs since #67);
// --motion and --only likewise for MOTION and ONLY (#771).
const { base, tag, paths, options } = cli(['widths', 'motion', 'only']);

let widths, motion, only;
try {
  widths = widthsFrom(options);
  motion = motionFrom(options);
  only = onlyFrom(options);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const seg = Number(process.env.SEG ?? 2000);
const dir = new URL(`./out/shots/${tag}/`, import.meta.url);
fs.mkdirSync(dir, { recursive: true });
// Past live's bot check, or else its saved copy (#1122).
const copy = liveCopy(base);
const browser = await chromium.launch();
for (const path of paths) {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: motion ? 'no-preference' : 'reduce' });
    // A cookie choice already made, so our consent bar doesn't cover the page.
    await page.addInitScript(() => localStorage.setItem('chesamel-cookie-consent', JSON.stringify({ choice: 'rejected', at: Date.now() })));
    if (!(await copy.open(page, base + path).catch(exitOnBotCheck))) {
      if (motion) console.error('--motion: the saved copy was taken with motion off.');
      await copy.use('shots', path, width, dir, { only });
      await page.close();
      continue;
    }
    await page.mouse.move(100, 100);
    await page.mouse.wheel(0, 50);
    // Scroll through so lazy images and reveals load.
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 700) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(120);
    }
    await page.evaluate(() => {
      scrollTo(0, 0);
      for (const e of document.querySelectorAll('[data-reveal]')) e.dataset.inView = '';
    });
    await page.waitForTimeout(1200);
    const full = await page.evaluate(() => document.documentElement.scrollHeight);
    const name = (path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home') + '_' + width;
    for (let i = 0, y = 0; y < full; i++, y += seg) {
      if (only && !only.includes(i)) continue;
      await page.screenshot({ path: new URL(`${name}_${i}.png`, dir).pathname, fullPage: true, clip: { x: 0, y, width, height: Math.min(seg, full - y) } });
    }
    console.log(name, full);
    await page.close();
  }
}
await browser.close();
