// Writes a page's full text and every image's src and alt, in reading order,
// into out/text/<TAG>/<page>.txt (#153). For copying live's wording and alt
// text word for word: unlike WebFetch it never cuts a long page short, and it
// keeps text that is in the page but hidden (a closed panel, a slide off
// screen), marked [hidden]. Text a page fetches only on a click (live's
// Founders' bios) isn't in the page, so it isn't here either.
//
//   node scripts/measure-live/text.mjs /who-we-are/ /our-team/          (live)
//   node scripts/measure-live/text.mjs --ours /who-we-are/
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { cli } from './args.mjs';
import { extractText } from './text-extract.mjs';

const { base, tag, paths } = cli();

const dir = new URL(`./out/text/${tag}/`, import.meta.url);
fs.mkdirSync(dir, { recursive: true });

const browser = await chromium.launch();
for (const path of paths) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('chesamel-cookie-consent', JSON.stringify({ choice: 'rejected', at: Date.now() })));
  await page.goto(base + path, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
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

  const name = path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home';
  const file = new URL(`${name}.txt`, dir);
  fs.writeFileSync(file, `# ${base}${path}\n\n${lines.join('\n')}\n`);
  console.log(`Wrote ${file.pathname} (${lines.length} lines)`);
  await page.close();
}
await browser.close();
