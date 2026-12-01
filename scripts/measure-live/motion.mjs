// Dumps a page's interaction timings at 1440 and 390, for the Design Brief's
// interactions (#81): every visible element with a CSS transition or
// animation (property, duration, easing, delay), then, for links, buttons and
// summaries, what changes on hover once the transition has run. Writes
// out/<TAG>/<page>_<width>_motion.txt.
//
//   node scripts/measure-live/motion.mjs /what-we-do/
//   BASE=http://localhost:4321 TAG=ours node scripts/measure-live/motion.mjs /   (ours)
//
// MAX=40 limits how many elements are hovered per width.
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const out = new URL(`./out/${process.env.TAG ?? 'live'}/`, import.meta.url);
fs.mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'https://chesamel.com';
const widths = (process.env.WIDTHS ?? '1440,390').split(',').map(Number);
const max = Number(process.env.MAX ?? 40);
// What a hover usually changes.
const PROPS = ['color', 'backgroundColor', 'borderTopColor', 'opacity', 'transform', 'boxShadow', 'textDecorationLine', 'filter', 'width', 'height'];

const ms = (s) =>
  s
    .split(',')
    .map((v) => Math.round(parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000)))
    .reduce((a, b) => Math.max(a, b), 0);

const browser = await chromium.launch();
for (const path of process.argv.slice(2)) {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(base + path, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    // Live's scripts wait for the first mouse move or scroll.
    await page.mouse.move(100, 100);
    await page.mouse.wheel(0, 50);
    await page.waitForTimeout(2500);
    await page.evaluate(() => scrollTo(0, 0));

    const lines = [`${path} @ ${width}px`, '', '## Transitions and animations'];
    const moving = await page.evaluate(() => {
      const label = (e) => `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}> "${(e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`;
      const seen = new Map();
      for (const e of document.querySelectorAll('body *')) {
        const c = getComputedStyle(e);
        const t = c.transitionDuration.split(',').some((d) => parseFloat(d) > 0);
        const a = c.animationName !== 'none';
        if (!t && !a) continue;
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const sig = `${t ? `transition ${c.transitionProperty} ${c.transitionDuration} ${c.transitionTimingFunction} delay ${c.transitionDelay}` : ''}${a ? ` animation ${c.animationName} ${c.animationDuration} ${c.animationTimingFunction} delay ${c.animationDelay} x${c.animationIterationCount}` : ''}`.trim();
        // Group identical timings, so a grid of cards prints once.
        if (!seen.has(sig)) seen.set(sig, { sig, count: 0, sample: label(e) });
        seen.get(sig).count++;
      }
      return [...seen.values()];
    });
    for (const m of moving) lines.push(`${m.count}x ${m.sample}: ${m.sig}`);
    if (!moving.length) lines.push('None');

    lines.push('', '## Hover (after the transition has run)');
    const handles = await page.$$('a, button, summary, [role="button"]');
    let n = 0;
    for (const h of handles) {
      if (n >= max) break;
      const box = await h.boundingBox();
      if (!box || box.width < 4 || box.height < 4 || !(await h.isVisible())) continue;
      const before = await h.evaluate((e, props) => {
        const c = getComputedStyle(e);
        return { label: `<${e.tagName.toLowerCase()} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}> "${(e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`, wait: c.transitionDuration + ',' + c.transitionDelay, values: Object.fromEntries(props.map((p) => [p, c[p]])) };
      }, PROPS);
      await h.hover({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(Math.min(ms(before.wait) + 100, 2000));
      const after = await h.evaluate((e, props) => Object.fromEntries(props.map((p) => [p, getComputedStyle(e)[p]])), PROPS);
      const changed = PROPS.filter((p) => before.values[p] !== after[p]).map((p) => `${p} ${before.values[p]} -> ${after[p]}`);
      if (changed.length) lines.push(`${before.label}: ${changed.join('; ')}`);
      await page.mouse.move(0, 0);
      n++;
    }
    lines.push(`(${n} hovered)`);

    const name = (path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home') + '_' + width + '_motion';
    fs.writeFileSync(new URL(name + '.txt', out), lines.join('\n') + '\n');
    console.log(name, moving.length, 'timings');
    await page.close();
  }
}
await browser.close();
