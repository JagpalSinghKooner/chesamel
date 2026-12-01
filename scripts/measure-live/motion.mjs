// Dumps a page's interaction timings at 1440 and 390, for the Design Brief's
// interactions (#81): every visible element with a CSS transition or
// animation (property, duration, easing, delay), then, for links, buttons and
// summaries, what changes on hover once the transition has run, and what
// changes inside them (#149): an icon or pattern hidden at rest that fades in.
// Writes out/<TAG>/<page>_<width>_motion.txt.
//
//   node scripts/measure-live/motion.mjs /what-we-do/
//   node scripts/measure-live/motion.mjs --select='.job-card' --shots /careers/
//   BASE=http://localhost:4321 TAG=ours node scripts/measure-live/motion.mjs /   (ours)
//
// --select=<css> hovers only the elements matching it (default: links,
// buttons, summaries and [role="button"]). --shots saves, for the first 3
// hovered elements that change, an element screenshot at rest and hovered:
// out/shots/<TAG>/<page>-hover-<k>_<width>_0.png (rest) and _1.png (hovered).
// MAX=40 limits how many elements are hovered per width.
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const options = { select: 'a, button, summary, [role="button"]', shots: false };
const paths = [];
for (const arg of process.argv.slice(2)) {
  if (arg.startsWith('--select=')) options.select = arg.slice('--select='.length);
  else if (arg === '--shots') options.shots = true;
  else if (arg.startsWith('--')) {
    console.error(`Unknown option ${arg}: use --select=<css> or --shots.`);
    process.exit(1);
  } else if (!arg.startsWith('/')) {
    console.error(`Page ${arg} must start with /, for example /careers/.`);
    process.exit(1);
  } else paths.push(arg);
}
if (!options.select.trim()) {
  console.error('--select needs a CSS selector.');
  process.exit(1);
}

const tag = process.env.TAG ?? 'live';
const out = new URL(`./out/${tag}/`, import.meta.url);
fs.mkdirSync(out, { recursive: true });
const shotsDir = new URL(`./out/shots/${tag}/`, import.meta.url);
if (options.shots) fs.mkdirSync(shotsDir, { recursive: true });
const base = process.env.BASE ?? 'https://chesamel.com';
const widths = (process.env.WIDTHS ?? '1440,390').split(',').map(Number);
const max = Number(process.env.MAX ?? 40);
const MAX_SHOTS = 3;
const MAX_WAIT = 3000;
// What a hover usually changes on the hovered element itself.
const PROPS = ['color', 'backgroundColor', 'borderTopColor', 'opacity', 'transform', 'boxShadow', 'textDecorationLine', 'filter', 'width', 'height'];
// What a hover changes inside it: a hidden child that appears, a colour or fill (#149).
const INNER = ['opacity', 'visibility', 'display', 'fill', 'stroke', 'color', 'backgroundColor', 'backgroundImage', 'transform', 'filter'];
const MAX_DESCENDANTS = 200;

// Reads the hovered element and its first 200 descendants: the INNER values,
// each one's transition, and the longest duration + its own delay among them.
function snapshot(nodes, inner) {
  const toMs = (v) => Math.round(parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000)) || 0;
  const label = (e) =>
    `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}>`;
  let longest = 0;
  const items = nodes.map((e) => {
    const c = getComputedStyle(e);
    const durations = c.transitionDuration.split(',');
    const delays = c.transitionDelay.split(',');
    // CSS repeats the shorter list, so pair the i-th duration with the i-th delay that way.
    for (let i = 0; i < Math.max(durations.length, delays.length); i++) {
      const d = toMs(durations[i % durations.length]);
      if (d > 0) longest = Math.max(longest, d + toMs(delays[i % delays.length]));
    }
    return {
      label: label(e),
      values: Object.fromEntries(inner.map((p) => [p, c[p]])),
      transition: `${c.transitionProperty} ${c.transitionDuration} ${c.transitionTimingFunction} delay ${c.transitionDelay}`,
    };
  });
  return { items, longest };
}

// What a changed node is: an SVG's markup, a background image's address, and its box relative to the hovered element.
function describe(nodes, index) {
  const host = nodes[0].getBoundingClientRect();
  return index.map((i) => {
    const e = nodes[i];
    const r = e.getBoundingClientRect();
    const bg = getComputedStyle(e).backgroundImage;
    return {
      box: `left ${Math.round(r.left - host.left)} top ${Math.round(r.top - host.top)} width ${Math.round(r.width)} height ${Math.round(r.height)}`,
      svg: e.tagName.toLowerCase() === 'svg' ? e.outerHTML.slice(0, 4000) : null,
      image: [...bg.matchAll(/url\(["']?(.*?)["']?\)/g)].map((m) => m[1]),
    };
  });
}

const pageName = (path) => path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home';

const browser = await chromium.launch();
for (const path of paths) {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(base + path, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    // Live's scripts wait for the first mouse move or scroll.
    await page.mouse.move(100, 100);
    await page.mouse.wheel(0, 50);
    // Then off every element, so the first one hovered is read at rest.
    await page.mouse.move(0, 0);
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

    lines.push('', `## Hover (after the transition has run)${options.select === 'a, button, summary, [role="button"]' ? '' : `: ${options.select}`}`);
    const handles = await page.$$(options.select);
    let n = 0;
    let shots = 0;
    for (const h of handles) {
      if (n >= max) break;
      const box = await h.boundingBox();
      if (!box || box.width < 4 || box.height < 4 || !(await h.isVisible())) continue;
      const before = await h.evaluate((e, props) => {
        const c = getComputedStyle(e);
        return { label: `<${e.tagName.toLowerCase()} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}> "${(e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`, values: Object.fromEntries(props.map((p) => [p, c[p]])) };
      }, PROPS);
      const nodes = await h.evaluateHandle((e, limit) => [e, ...e.querySelectorAll('*')].slice(0, limit + 1), MAX_DESCENDANTS);
      const rest = await nodes.evaluate(snapshot, INNER);
      const restShot = options.shots && shots < MAX_SHOTS ? await h.screenshot({ timeout: 5000 }).catch(() => null) : null;

      await h.hover({ timeout: 2000 }).catch(() => {});
      // Entering runs the hovered state's transitions: wait for the rest
      // timings, then top up if the hovered ones are longer.
      const enterFirst = Math.min(rest.longest, MAX_WAIT);
      await page.waitForTimeout(enterFirst + 100);
      let hovered = await nodes.evaluate(snapshot, INNER);
      const enterWait = Math.min(Math.max(rest.longest, hovered.longest), MAX_WAIT);
      if (enterWait > enterFirst) {
        await page.waitForTimeout(enterWait - enterFirst);
        hovered = await nodes.evaluate(snapshot, INNER);
      }
      const after = await h.evaluate((e, props) => Object.fromEntries(props.map((p) => [p, getComputedStyle(e)[p]])), PROPS);
      const changed = PROPS.filter((p) => before.values[p] !== after[p]).map((p) => `${p} ${before.values[p]} -> ${after[p]}`);

      const changedIndex = [];
      for (let i = 0; i < rest.items.length; i++) {
        if (INNER.some((p) => rest.items[i].values[p] !== hovered.items[i]?.values[p])) changedIndex.push(i);
      }
      const details = changedIndex.length ? await nodes.evaluate(describe, changedIndex) : [];
      const hoverShot = restShot && (changed.length || changedIndex.length) ? await h.screenshot({ timeout: 5000 }).catch(() => null) : null;

      // Leaving runs the rest state's transitions.
      await page.mouse.move(0, 0);
      const leaveWait = Math.min(rest.longest, MAX_WAIT);
      await page.waitForTimeout(leaveWait + 100);
      await nodes.dispose();
      n++;

      if (!changed.length && !changedIndex.length) continue;
      lines.push(`${before.label}: ${changed.length ? changed.join('; ') : 'no change on the element itself'}`);
      lines.push(`  wait ${enterWait}ms after hover, ${leaveWait}ms after leave`);
      changedIndex.forEach((i, j) => {
        const a = rest.items[i];
        const b = hovered.items[i];
        const what = INNER.filter((p) => a.values[p] !== b.values[p]).map((p) => `${p} ${a.values[p]} -> ${b.values[p]}`);
        lines.push(`  ${i === 0 ? 'itself' : `inside ${a.label}`}: ${what.join('; ')}`);
        lines.push(`    transition at rest: ${a.transition}`);
        lines.push(`    transition hovered: ${b.transition}`);
        lines.push(`    box (relative to the hovered element): ${details[j].box}`);
        if (details[j].image.length) lines.push(`    background image: ${details[j].image.join(', ')}`);
        if (details[j].svg) lines.push(`    svg: ${details[j].svg}`);
      });
      if (restShot && hoverShot) {
        shots++;
        const file = `${pageName(path)}-hover-${shots}_${width}`;
        fs.writeFileSync(new URL(`${file}_0.png`, shotsDir), restShot);
        fs.writeFileSync(new URL(`${file}_1.png`, shotsDir), hoverShot);
        lines.push(`  screenshots: out/shots/${tag}/${file}_0.png (rest), ${file}_1.png (hovered)`);
      }
    }
    lines.push(`(${n} hovered)`);

    const name = pageName(path) + '_' + width + '_motion';
    fs.writeFileSync(new URL(name + '.txt', out), lines.join('\n') + '\n');
    console.log(name, moving.length, 'timings');
    await page.close();
  }
}
await browser.close();
