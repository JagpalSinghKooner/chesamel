import type { Page } from '@playwright/test';

// Which errors fail the production check (#1184, #1134 finding L5).
// tests/production.spec.ts rolls production back when a page logs an error, so
// an error from an off-site embed (a video player, a map, a tracker) must not
// count: only a console error whose source is the site's own origin does. The
// source is the console message's location: the script that logged it, or the
// resource that failed to load. A message with no readable source isn't the
// site's, so it doesn't count either. Page errors (uncaught exceptions) always
// count, whoever threw them.

function originOf(url: string): string | undefined {
  try {
    const origin = new URL(url).origin;
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

/** Whether a console message of `type` from `sourceUrl` is one of the site's own errors. */
export function isOwnConsoleError(type: string, sourceUrl: string, siteUrl: string): boolean {
  if (type !== 'error') return false;
  const source = originOf(sourceUrl);
  return source !== undefined && source === originOf(siteUrl);
}

/**
 * Listens on `page` and returns the list it fills: every page error, and every
 * console error whose source is `siteUrl`'s origin.
 */
export function collectPageErrors(page: Page, siteUrl: string): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (isOwnConsoleError(msg.type(), msg.location().url, siteUrl)) errors.push(msg.text());
  });
  return errors;
}
