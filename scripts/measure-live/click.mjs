// Clicking for the measuring scripts (#159): motion.mjs --click and
// text.mjs --click open what live loads only on a click (the Founders' bios
// on /who-we-are/our-team/), then read it. Not a script of its own: both
// import it.
//
// A click never follows a link off the page: an element that is, or sits
// inside, a link to another page is skipped and named (offPageLink), and any
// navigation of the page itself is aborted and undone as a backstop.

import { exitOnBotCheck, openPage } from './load.mjs';

export const MAX_WAIT = 3000;
const NETWORK_WAIT = 5000;
const QUIET = 300;

/**
 * Before the clicks: aborts the page's own navigations, closes any new tab or
 * window, and counts requests in flight, so a click can wait for what it fetches.
 * With `samePath` (motion.mjs's click chain, #311), a navigation to this
 * page's own path with another query (live's Careers sorting loads
 * `?sort=old`) goes through; any other is still stopped.
 */
export async function guardPage(page, { samePath = false } = {}) {
  const state = { inflight: 0, lastChange: Date.now(), blocked: [], url: page.url(), allow: false };
  const path = (u) => {
    try {
      const url = new URL(u);
      return url.origin + url.pathname;
    } catch {
      return null;
    }
  };
  const own = path(state.url);
  page.on('request', () => {
    state.inflight++;
    state.lastChange = Date.now();
  });
  const done = () => {
    state.inflight = Math.max(0, state.inflight - 1);
    state.lastChange = Date.now();
  };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.context().on('page', (p) => p.close().catch(() => {}));
  await page.route('**/*', (route) => {
    const r = route.request();
    const sameDocument = samePath && own !== null && path(r.url()) === own;
    if (!state.allow && !sameDocument && r.isNavigationRequest() && r.frame() === page.mainFrame()) {
      state.blocked.push(r.url());
      // 204 No Content keeps the browser on this page; an abort would show an error page.
      return route.fulfill({ status: 204 });
    }
    return route.continue();
  });
  return state;
}

/** Waits until no request has been in flight for 300ms, at most 5000ms. */
export async function settleNetwork(page, state) {
  const start = Date.now();
  while (Date.now() - start < NETWORK_WAIT) {
    if (state.inflight === 0 && Date.now() - state.lastChange >= QUIET) return;
    await page.waitForTimeout(50);
  }
}

/** Whether the page left its address (a link the checks missed): if so, goes back to it. */
export async function stayOnPage(page, state) {
  const strip = (u) => u.replace(/#.*$/, '');
  if (strip(page.url()) === strip(state.url)) return null;
  const left = page.url();
  await reload(page, state);
  return left;
}

/** Loads the page again at its own address: to undo a click that left it or won't close. */
export async function reload(page, state) {
  state.allow = true;
  // Past live's bot check, as the first load (#557).
  await openPage(page, state.url).catch(exitOnBotCheck);
  state.allow = false;
}

/** The address an element leads to off this page (it is, or sits in, such a link), or null. */
export function offPageLink(e) {
  const a = e.closest('a[href], area[href]');
  if (!a) return null;
  const href = a.getAttribute('href');
  let url;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  if (url.protocol === 'javascript:') return null;
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) return href;
  return url.origin + url.pathname + url.search === location.origin + location.pathname + location.search ? null : href;
}

/**
 * The address an element leads to on another path (it is, or sits in, such a
 * link), or null: as offPageLink, but a link to this path with another query
 * (`?sort=old`) counts as this page, for motion.mjs's click chain (#311).
 */
export function offPathLink(e) {
  const a = e.closest('a[href], area[href]');
  if (!a) return null;
  const href = a.getAttribute('href');
  let url;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  if (url.protocol === 'javascript:') return null;
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) return href;
  return url.origin + url.pathname === location.origin + location.pathname ? null : href;
}

/**
 * In the page: the text shown now, in reading order, one entry per element
 * with text of its own (first 80 characters), for what a click chain changed
 * when the page loaded again (#311): ids from visibleNow don't survive a load.
 */
export function readingOrder() {
  const texts = [];
  for (const e of document.body.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(e.tagName)) continue;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim().replace(/\s+/g, ' ');
    if (!own) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (e.checkVisibility && !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    texts.push(own.length > 80 ? `${own.slice(0, 80)}…` : own);
  }
  return texts;
}

/** An element's short label: tag, id, first classes and text. */
export function clickLabel(e) {
  return `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}> "${(e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 24)}"`;
}

/**
 * In the page: every element shown now (a box, not hidden, not transparent),
 * as ids that stay the same across calls. Pass the result to pageChanges.
 */
export function visibleNow() {
  window.__measureClick ??= { ids: new WeakMap(), els: [] };
  const m = window.__measureClick;
  const ids = [];
  for (const e of document.body.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META)$/.test(e.tagName)) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (e.checkVisibility && !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    let id = m.ids.get(e);
    if (id === undefined) {
      id = m.els.length;
      m.els.push(e);
      m.ids.set(e, id);
    }
    ids.push(id);
  }
  return ids;
}

/**
 * In the page: starts noting every transition and animation that runs, each
 * frame, until watchStop. Catches ones that start late and short ones.
 */
export function watchStart() {
  const w = (window.__measureWatch = { seen: new Set(), on: true });
  const tick = () => {
    for (const a of document.getAnimations()) w.seen.add(a);
    if (w.on) requestAnimationFrame(tick);
  };
  tick();
}

/** In the page: the remaining time of the transitions and animations running now (finite ones only). */
export function runningFor() {
  let left = 0;
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running') continue;
    const end = a.effect?.getComputedTiming().endTime;
    if (Number.isFinite(end)) left = Math.max(left, end - (a.currentTime ?? 0));
  }
  return Math.ceil(left);
}

/**
 * In the page: stops watching, and lists what ran, longest (duration + its
 * own delay) first.
 */
export function watchStop() {
  const w = window.__measureWatch;
  if (!w) return { longest: 0, runs: [] };
  w.on = false;
  for (const a of document.getAnimations()) w.seen.add(a);
  const label = (e) => (e ? `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}>` : '(page)');
  const runs = [];
  for (const a of w.seen) {
    const t = a.effect?.getTiming();
    const c = a.effect?.getComputedTiming();
    if (!t || !c || !Number.isFinite(c.endTime)) continue;
    const pseudo = a.effect.pseudoElement ?? '';
    const what = a.transitionProperty ? `transition ${a.transitionProperty}` : a.animationName ? `animation ${a.animationName}` : 'animation';
    runs.push({ total: Math.round(c.endTime), text: `${label(a.effect.target)}${pseudo}: ${what} ${Math.round(c.duration)}ms ${t.easing} delay ${Math.round(t.delay)}ms` });
  }
  runs.sort((a, b) => b.total - a.total);
  // The same timing on many elements (a list of cards) prints once.
  const grouped = new Map();
  for (const r of runs) grouped.set(r.text, { ...r, count: (grouped.get(r.text)?.count ?? 0) + 1 });
  return { longest: runs[0]?.total ?? 0, runs: [...grouped.values()] };
}

/**
 * In the page: what appeared and disappeared between two visibleNow() lists,
 * only the outermost of each (a panel, not each of its paragraphs), at most
 * `limit` of each: box (page coordinates), text (first 200 characters) and
 * its CSS transition. `clip` is the appeared ones' box in the viewport, for a screenshot.
 */
export function pageChanges({ before, after, limit }) {
  const m = window.__measureClick;
  const was = new Set(before);
  const is = new Set(after);
  const outermost = (list) => {
    const set = new Set(list);
    return list.filter((e) => {
      for (let p = e.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
      return true;
    });
  };
  const appeared = outermost(after.filter((id) => !was.has(id)).map((id) => m.els[id]));
  const disappeared = outermost(before.filter((id) => !is.has(id)).map((id) => m.els[id]));
  const label = (e) => `<${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''} ${(e.getAttribute('class') ?? '').split(' ').filter(Boolean).slice(0, 3).join('.')}>`;
  const show = (e) => {
    const c = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    const box = !e.isConnected
      ? 'removed from the page'
      : !r.width && !r.height
        ? 'hidden (no box)'
        : `left ${Math.round(r.left + scrollX)} top ${Math.round(r.top + scrollY)} width ${Math.round(r.width)} height ${Math.round(r.height)}`;
    const text = (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ');
    return {
      label: label(e),
      box,
      text: text.length > 200 ? `${text.slice(0, 200)}…` : text,
      transition: e.isConnected ? `${c.transitionProperty} ${c.transitionDuration} ${c.transitionTimingFunction} delay ${c.transitionDelay}` : '',
    };
  };
  let clip = null;
  for (const e of appeared) {
    const r = e.getBoundingClientRect();
    const x0 = Math.max(0, r.left);
    const y0 = Math.max(0, r.top);
    const x1 = Math.min(innerWidth, r.right);
    const y1 = Math.min(innerHeight, r.bottom);
    if (x1 <= x0 || y1 <= y0) continue;
    clip = clip
      ? { x0: Math.min(clip.x0, x0), y0: Math.min(clip.y0, y0), x1: Math.max(clip.x1, x1), y1: Math.max(clip.y1, y1) }
      : { x0, y0, x1, y1 };
  }
  return {
    appeared: appeared.slice(0, limit).map(show),
    disappeared: disappeared.slice(0, limit).map(show),
    more: { appeared: Math.max(0, appeared.length - limit), disappeared: Math.max(0, disappeared.length - limit) },
    // Still shown: the ids of what appeared, to check it closed again.
    appearedIds: after.filter((id) => !was.has(id)),
    clip: clip && { x: Math.floor(clip.x0), y: Math.floor(clip.y0), width: Math.ceil(clip.x1 - clip.x0), height: Math.ceil(clip.y1 - clip.y0) },
  };
}

/**
 * Runs `act` (a click or Escape), then waits for what it fetches and for every
 * transition and animation it starts, at most 3000ms after the network settles.
 * Returns the transitions that ran and the wait, paired duration + delay.
 */
export async function actAndWait(page, state, act) {
  await page.evaluate(watchStart);
  await act();
  await page.waitForTimeout(100);
  await settleNetwork(page, state);
  const start = Date.now();
  for (;;) {
    const left = await page.evaluate(runningFor);
    const spent = Date.now() - start;
    if (!left || spent >= MAX_WAIT) break;
    await page.waitForTimeout(Math.min(left + 50, MAX_WAIT - spent));
  }
  const { longest, runs } = await page.evaluate(watchStop);
  return { wait: Math.min(longest, MAX_WAIT), runs };
}
