// The CSP line alarm (#1212, the Project Manager's answer): the build fails
// with a clear message once the Content-Security-Policy line in the built
// _headers passes 1,900 characters, leaving room under Cloudflare's 2,000.
import { test, expect } from '@playwright/test';
import { withScriptHashes, PLACEHOLDER, MAX_LINE, CSP_ALARM } from '../scripts/csp-hashes';

const prefix = '  Content-Security-Policy-Report-Only: script-src ';
const at = (length: number) => withScriptHashes(`/*\n${prefix}${PLACEHOLDER}\n`, ['x'.repeat(length - prefix.length)]);

test('the alarm sits at 1,900, under Cloudflare limit', () => {
  expect(CSP_ALARM).toBe(1900);
  expect(CSP_ALARM).toBeLessThan(MAX_LINE);
});

test('a CSP line of exactly 1,900 characters builds', () => {
  expect(at(CSP_ALARM).split('\n')[1]).toHaveLength(CSP_ALARM);
});

test('a CSP line of 1,901 characters fails the build with a clear message', () => {
  expect(() => at(CSP_ALARM + 1)).toThrow(`csp-hashes: the Content-Security-Policy line is ${CSP_ALARM + 1} characters, over the alarm at ${CSP_ALARM}`);
  expect(() => at(CSP_ALARM + 1)).toThrow(`Cloudflare's ${MAX_LINE}`);
  expect(() => at(CSP_ALARM + 1)).toThrow('move inline scripts to files');
});

test("an enforcing policy's line counts too, any other header line only against Cloudflare limit", () => {
  expect(() => withScriptHashes(`/*\n  Content-Security-Policy: ${PLACEHOLDER}\n`, ['x'.repeat(CSP_ALARM)])).toThrow(String(CSP_ALARM));
  expect(() => withScriptHashes(`/*\n  X-Long: ${'y'.repeat(CSP_ALARM)}\n  A: ${PLACEHOLDER}\n`, [])).not.toThrow();
});
