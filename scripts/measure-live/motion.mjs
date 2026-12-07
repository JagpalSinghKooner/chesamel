// Dumps a page's interaction timings at 1440 and 390, for the Design Brief's
// interactions (#81): every visible element with a CSS transition or
// animation (property, duration, easing, delay), then, for links, buttons and
// summaries, what changes on hover once the transition has run, and what
// changes inside them (#149): an icon or pattern hidden at rest that fades in.
// Writes out/<TAG>/<page>_<width>_motion.txt.
//
//   node scripts/measure-live/motion.mjs /what-we-do/
//   node scripts/measure-live/motion.mjs --select='.job-card' --shots /careers/
//   node scripts/measure-live/motion.mjs --ours /   (ours)
//
// --select=<css> hovers only the elements matching it (default: links,
// buttons, summaries and [role="button"]). --shots saves, for the first 3
// hovered elements that change, an element screenshot at rest and hovered:
// out/shots/<TAG>/<page>-hover-<k>_<width>_0.png (rest) and _1.png (hovered).
// MAX=40 limits how many elements are hovered per width.
//
// --click=<css> (#159) then clicks each element matching it (up to MAX), for
// what live loads only on a click (a Founder's bio): what appeared and
// disappeared on the page (box, first 200 characters of text, transition), the
// transitions that ran and the wait (duration + delay, at most 3000ms after
// what the click fetched has arrived). Then it presses Escape, or clicks
// again, and prints the closing the same way. A link to another page is
// skipped and named, never followed. With --shots, the first 3 clicks that
// open something also save the opened area at rest and open:
// out/shots/<TAG>/<page>-click-<k>_<width>_0.png (rest) and _1.png (open).
//
//   node scripts/measure-live/motion.mjs --click='.read-bio' --shots /who-we-are/our-team/
//
// --widths=1024,1280 (#500, as measure.mjs and shots.mjs) loads each page at
// those widths instead of 1440 and 390 (WIDTHS=… still works by hand).
//
// --click given more than once (#311) is a chain instead: it clicks, in
// order, the first visible element matching each selector (waiting up to
// 3000ms for it to show), without closing anything between, so it can open a
// control and then pick an option. After each click it prints the address and
// what changed, and the text shown once that moved (cards in a new order). A
// click that takes this page to another query is followed (live's Careers
// "Sorting" goes to ?sort=old without a load; ours loads it), and after a load
// it prints the text that appeared, disappeared or moved, in reading order,
// since a load replaces every element. Any other navigation is
// stopped and named, and a link to another path, or a selector nothing visible
// matches, stops the chain. --shots doesn't apply to a chain.
//
//   node scripts/measure-live/motion.mjs --select=h1 --click='span.sort-term' --click='li.dropdown-item:has-text("Old")' /careers/
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { cli, widthsFrom } from './args.mjs';
import { exitOnBotCheck, openPage } from './load.mjs';
import { actAndWait, clickLabel, guardPage, offPageLink, offPathLink, pageChanges, readingOrder, reload, stayOnPage, visibleNow } from './click.mjs';

// Base, tag and pages from args.mjs (#153); --select, --shots (#149), --click (#159, repeatable since #311) and --widths (#500) are this script's own.
const { base, tag, paths, options: given } = cli(['select', 'shots', 'click+', 'widths']);
let widths;
try {
  widths = widthsFrom(given);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
if (given.shots !== undefined && given.shots !== true) {
  console.error('--shots takes no value.');
  process.exit(1);
}
const clickList = given.click === undefined ? [] : [given.click].flat();
const options = {
  select: given.select ?? 'a, button, summary, [role="button"]',
  shots: given.shots === true,
  click: clickList.length === 1 ? clickList[0] : undefined,
  chain: clickList.length > 1 ? clickList : null,
};
if (typeof options.select !== 'string' || !options.select.trim()) {
  console.error('--select needs a CSS selector.');
  process.exit(1);
}
if (clickList.some((c) => typeof c !== 'string' || !c.trim())) {
  console.error('--click needs a CSS selector.');
  process.exit(1);
}

const out = new URL(`./out/${tag}/`, import.meta.url);
fs.mkdirSync(out, { recursive: true });
const shotsDir = new URL(`./out/shots/${tag}/`, import.meta.url);
if (options.shots) fs.mkdirSync(shotsDir, { recursive: true });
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

// Live's scripts wait for the first mouse move or scroll; then the mouse
// goes off every element, so the first one hovered is read at rest.
async function wake(page) {
  await page.mouse.move(100, 100);
  await page.mouse.wheel(0, 50);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(2500);
  await page.evaluate(() => scrollTo(0, 0));
}

const CLICK_LIMIT = 15;
const printChanges = (lines, changes, indent) => {
  for (const kind of ['appeared', 'disappeared']) {
    for (const c of changes[kind]) {
      lines.push(`${indent}${kind}: ${c.label} box ${c.box}`);
      if (c.text) lines.push(`${indent}  text: ${JSON.stringify(c.text)}`);
      if (c.transition) lines.push(`${indent}  transition: ${c.transition}`);
    }
    if (changes.more[kind]) lines.push(`${indent}(and ${changes.more[kind]} more ${kind})`);
  }
  if (!changes.appeared.length && !changes.disappeared.length) lines.push(`${indent}nothing appeared or disappeared`);
};
const printRuns = (lines, runs, indent) => {
  for (const r of runs.slice(0, CLICK_LIMIT)) lines.push(`${indent}ran: ${r.count > 1 ? `${r.count}x ` : ''}${r.text}`);
  if (runs.length > CLICK_LIMIT) lines.push(`${indent}(and ${runs.length - CLICK_LIMIT} more transitions)`);
};

// Clicks each element matching --click and prints what opens and closes (#159).
async function clicks(page, path, width, lines) {
  lines.push('', `## Click: ${options.click}`);
  const state = await guardPage(page);
  let n = 0;
  let shots = 0;
  const count = await page.locator(options.click).count();
  for (let i = 0; i < count && n < max; i++) {
    // Found again each time: a reload after a click that won't close replaces the elements.
    const h = await page.locator(options.click).nth(i).elementHandle({ timeout: 2000 }).catch(() => null);
    if (!h) continue;
    const label = await h.evaluate(clickLabel);
    const away = await h.evaluate(offPageLink);
    if (away) {
      lines.push(`${label}: skipped, a link to another page (${away})`);
      continue;
    }
    if (!(await h.isVisible())) continue;
    n++;

    await h.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    const before = await page.evaluate(visibleNow);
    let clicked = true;
    const blocked = state.blocked.length;
    const open = await actAndWait(page, state, () => h.click({ timeout: 2000 }).catch(() => (clicked = false)));
    const stopped = state.blocked.slice(blocked).map((u) => `  stopped a navigation to ${u}`);
    const left = await stayOnPage(page, state);
    if (left) {
      lines.push(`${label}: the click went to ${left}; went back`);
      await wake(page);
      continue;
    }
    if (!clicked) {
      lines.push(`${label}: could not be clicked (covered or moving)`);
      continue;
    }
    const opened = await page.evaluate(visibleNow);
    const changes = await page.evaluate(pageChanges, { before, after: opened, limit: CLICK_LIMIT });
    lines.push(`${label}:`);
    lines.push(...stopped, `  wait ${open.wait}ms after click`);
    printRuns(lines, open.runs, '  ');
    printChanges(lines, changes, '  ');

    if (!changes.appeared.length && !changes.disappeared.length) {
      await h.dispose();
      continue;
    }

    const wantShot = options.shots && shots < MAX_SHOTS && changes.clip;
    const openShot = wantShot ? await page.screenshot({ clip: changes.clip, timeout: 5000 }).catch(() => null) : null;
    const scrollY = await page.evaluate(() => scrollY);

    // Closing: Escape first, then a second click on the same element.
    let how = 'Escape';
    let close = await actAndWait(page, state, () => page.keyboard.press('Escape'));
    const stillOpen = async () => {
      const now = new Set(await page.evaluate(visibleNow));
      return changes.appearedIds.some((id) => now.has(id));
    };
    if (changes.appearedIds.length && (await stillOpen())) {
      how = 'clicking again';
      close = await actAndWait(page, state, () => h.click({ timeout: 2000 }).catch(() => {}));
      await stayOnPage(page, state);
    }
    let closed = !changes.appearedIds.length || !(await stillOpen());
    if (closed) {
      const after = await page.evaluate(visibleNow);
      const closing = await page.evaluate(pageChanges, { before: opened, after, limit: CLICK_LIMIT });
      lines.push(`  closed by ${how}: wait ${close.wait}ms after close`);
      printRuns(lines, close.runs, '    ');
      printChanges(lines, closing, '    ');
    } else {
      lines.push('  still open after Escape and a second click: reloaded the page');
      await reload(page, state);
      await wake(page);
    }

    if (openShot) {
      await page.evaluate((y) => scrollTo(0, y), scrollY);
      await page.mouse.move(0, 0);
      await page.waitForTimeout(100);
      const restShot = await page.screenshot({ clip: changes.clip, timeout: 5000 }).catch(() => null);
      if (restShot) {
        shots++;
        const file = `${pageName(path)}-click-${shots}_${width}`;
        fs.writeFileSync(new URL(`${file}_0.png`, shotsDir), restShot);
        fs.writeFileSync(new URL(`${file}_1.png`, shotsDir), openShot);
        lines.push(`  screenshots: out/shots/${tag}/${file}_0.png (rest), ${file}_1.png (open)`);
      }
    }
    await h.dispose();
  }
  lines.push(`(${n} clicked)`);
}

// The first element matching `selector` that is visible, waiting up to 3000ms
// for one to show (a dropdown's options are hidden until it opens), or null.
async function firstVisible(page, selector) {
  const end = Date.now() + MAX_WAIT;
  for (;;) {
    for (const h of await page.$$(selector).catch(() => [])) {
      if (await h.isVisible().catch(() => false)) return h;
    }
    if (Date.now() >= end) return null;
    await page.waitForTimeout(100);
  }
}

// What a load at a new address changed in the text, in reading order (#311):
// what appeared, what disappeared, and, for the text shown once on both,
// where the order first differs and the new order from there. `orderOnly` skips the first two,
// when pageChanges has already listed them.
function printTextChanges(lines, before, after, indent, orderOnly = false) {
  const was = new Set(before);
  const is = new Set(after);
  const added = [...new Set(after.filter((t) => !was.has(t)))];
  const gone = [...new Set(before.filter((t) => !is.has(t)))];
  if (!orderOnly) {
    for (const [kind, list] of [['text appeared', added], ['text disappeared', gone]]) {
      for (const t of list.slice(0, CLICK_LIMIT)) lines.push(`${indent}${kind}: ${JSON.stringify(t)}`);
      if (list.length > CLICK_LIMIT) lines.push(`${indent}(and ${list.length - CLICK_LIMIT} more ${kind})`);
    }
  }
  // Only text shown exactly once both times (a card's title, not "Apply Now"),
  // so an opened list repeating a label doesn't read as a new order.
  const once = (list) => {
    const n = new Map();
    for (const t of list) n.set(t, (n.get(t) ?? 0) + 1);
    return (t) => n.get(t) === 1;
  };
  const onceBefore = once(before);
  const onceAfter = once(after);
  const keptBefore = before.filter((t) => onceBefore(t) && onceAfter(t));
  const keptAfter = after.filter((t) => onceBefore(t) && onceAfter(t));
  const first = keptAfter.findIndex((t, i) => t !== keptBefore[i]);
  if (first >= 0) {
    lines.push(`${indent}text in a new order, from ${JSON.stringify(keptBefore[first] ?? keptAfter[first])}; now:`);
    for (const t of keptAfter.slice(first, first + CLICK_LIMIT)) lines.push(`${indent}  ${JSON.stringify(t)}`);
    if (keptAfter.length - first > CLICK_LIMIT) lines.push(`${indent}  (and ${keptAfter.length - first - CLICK_LIMIT} more)`);
  } else if (!orderOnly && !added.length && !gone.length) lines.push(`${indent}no text changed`);
}

// Clicks --click's selectors in order, one element each, and prints the
// address and what changed after each click (#311).
async function chain(page, lines) {
  lines.push('', `## Click chain: ${options.chain.map((s) => JSON.stringify(s)).join(' then ')}`);
  const state = await guardPage(page, { samePath: true });
  const startPath = new URL(page.url()).pathname;
  lines.push(`address before: ${page.url()}`);
  let steps = 0;
  for (const [k, selector] of options.chain.entries()) {
    const step = `${k + 1}. ${selector}`;
    const h = await firstVisible(page, selector);
    if (!h) {
      lines.push(`${step}: nothing visible matches it; the chain stopped`);
      break;
    }
    const label = await h.evaluate(clickLabel);
    const away = await h.evaluate(offPathLink);
    if (away) {
      lines.push(`${step} ${label}: a link to another page (${away}), not followed; the chain stopped`);
      break;
    }
    await h.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    const before = await page.evaluate(visibleNow);
    const textBefore = await page.evaluate(readingOrder);
    // Gone after the click when the page loaded again.
    await page.evaluate(() => (window.__measureChain = true));
    let clicked = true;
    const blocked = state.blocked.length;
    // A load at the new address replaces the page mid-wait: its transitions aren't the click's.
    const done = await actAndWait(page, state, () => h.click({ timeout: 2000 }).catch(() => (clicked = false))).catch(() => ({ wait: 0, runs: [] }));
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await h.dispose().catch(() => {});
    if (!clicked) {
      lines.push(`${step} ${label}: could not be clicked (covered or moving); the chain stopped`);
      break;
    }
    steps++;
    lines.push(`${step} ${label}:`);
    lines.push(...state.blocked.slice(blocked).map((u) => `  stopped a navigation to ${u}`));
    lines.push(`  address: ${page.url()}`);
    if (new URL(page.url()).pathname !== startPath) {
      lines.push('  left the page; the chain stopped');
      break;
    }
    const sameDocument = await page.evaluate(() => window.__measureChain === true).catch(() => false);
    if (sameDocument) {
      const after = await page.evaluate(visibleNow);
      const changes = await page.evaluate(pageChanges, { before, after, limit: CLICK_LIMIT });
      lines.push(`  wait ${done.wait}ms after click`);
      printRuns(lines, done.runs, '  ');
      printChanges(lines, changes, '  ');
      printTextChanges(lines, textBefore, await page.evaluate(readingOrder), '  ', true);
    } else {
      lines.push('  the page loaded again at this address');
      // Live's scripts wait for a mouse move again on the new page.
      await wake(page);
      printTextChanges(lines, textBefore, await page.evaluate(readingOrder), '  ');
    }
  }
  lines.push(`(${steps} of ${options.chain.length} clicked)`);
}

const browser = await chromium.launch();
for (const path of paths) {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await openPage(page, base + path).catch(exitOnBotCheck);
    await wake(page);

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
    if (options.click) await clicks(page, path, width, lines);
    if (options.chain) await chain(page, lines);

    const name = pageName(path) + '_' + width + '_motion';
    fs.writeFileSync(new URL(name + '.txt', out), lines.join('\n') + '\n');
    console.log(name, moving.length, 'timings');
    await page.close();
  }
}
await browser.close();
