// #955 (follow-up from #950): the Coordinator's role.md says it checks each
// Slack request's pull request (mode `pr-check`) and collects Approve, now
// that #950 to #953 built them, and no longer that Approval waits for #19.

import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_PR_SEND_BACKS } from '../.github/agents/slack-approval.ts';

const role = readFileSync(resolve('site-agents/coordinator/role.md'), 'utf8');

test('role.md describes mode pr-check: one pull request, on its own Preview, against the Request Summary', () => {
  expect(role).toContain('mode `pr-check`');
  expect(role).toMatch(/own Preview/);
  expect(role).toMatch(/Request Summary/);
  expect(role).toContain(`after ${MAX_PR_SEND_BACKS} send-backs`);
  expect(role).toContain('**Mode `pr-check`:**');
});

test('role.md says the Coordinator collects Approve, with no wait for #19', () => {
  expect(role).toContain('**Collects Approve**');
  expect(role).toContain('Approved in Slack by <first name>');
  expect(role).toContain('**Needs changes**');
  expect(role).not.toMatch(/once #19 exists/);
});

test('role.md no longer says the Coordinator checks only the whole', () => {
  expect(role).not.toContain('The Coordinator checks only whether the whole is what was asked.');
});
