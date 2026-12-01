// Writes a page's full text and every image's src and alt, in reading order,
// into out/text/<TAG>/<page>.txt (#153). For copying live's wording and alt
// text word for word: unlike WebFetch it never cuts a long page short, and it
// keeps text that is hidden until clicked (a bio behind "Read full bio", a
// slide off screen), marked [hidden].
//
//   node scripts/measure-live/text.mjs /who-we-are/ /our-team/          (live)
//   node scripts/measure-live/text.mjs --ours /who-we-are/
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { cli } from './args.mjs';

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

  const lines = await page.evaluate(() => {
    const BLOCK = /^(H[1-6]|P|LI|BLOCKQUOTE|FIGCAPTION|DT|DD|TD|TH|BUTTON|LABEL|LEGEND|SUMMARY|OPTION|A)$/;
    const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG)$/;
    const out = [];
    const seen = new Set();
    const visible = (el) => (el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true);
    const blockOf = (node) => {
      for (let el = node.parentElement; el; el = el.parentElement) {
        if (SKIP.test(el.tagName.toUpperCase())) return null;
        if (BLOCK.test(el.tagName) || el === document.body) return el;
      }
      return null;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        const el = n;
        if (el.tagName === 'IMG') {
          const alt = el.hasAttribute('alt') ? JSON.stringify(el.getAttribute('alt')) : '(no alt attribute)';
          // A lazy image keeps its real address in a data- attribute until it loads.
          const src = [el.currentSrc, el.src, el.dataset.src, el.dataset.lazySrc].find((u) => u && !u.startsWith('data:')) ?? el.src;
          out.push(`${visible(el) ? '' : '[hidden] '}IMG ${src} alt=${alt}`);
        }
        continue;
      }
      const block = blockOf(n);
      if (!block || seen.has(block)) continue;
      seen.add(block);
      // A block's own text, without nested blocks (they get their own line).
      const own = [];
      const inner = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      for (let t = inner.nextNode(); t; t = inner.nextNode()) if (blockOf(t) === block) own.push(t.textContent);
      const text = own.join('').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const label = block === document.body ? 'TEXT' : block.tagName;
      const href = block.tagName === 'A' ? ` (${block.getAttribute('href')})` : '';
      out.push(`${visible(block) ? '' : '[hidden] '}${label}${href}: ${text}`);
    }
    return out;
  });

  const name = path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home';
  const file = new URL(`${name}.txt`, dir);
  fs.writeFileSync(file, `# ${base}${path}\n\n${lines.join('\n')}\n`);
  console.log(`Wrote ${file.pathname} (${lines.length} lines)`);
  await page.close();
}
await browser.close();
