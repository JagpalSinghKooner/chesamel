// Fixtures for the Reviewer's rules (#24). tests/site-agents-review.spec.ts
// runs them in `Build and test`.

import type { CheckRun, Head, Verdict } from './review-rules.ts';

export const PASS: Verdict = {
  verdict: 'pass',
  summary: 'The pull request does what the ticket asks.',
  findings: [{ severity: 'note', file: 'src/pages/index.astro', line: 3, rule: 'ADR-0005', problem: 'A class could be shorter.', fix: 'Use the token.', cause: 'work' }],
};

export const SEND_BACK: Verdict = {
  verdict: 'send_back',
  summary: 'The register row is missing.',
  findings: [
    { severity: 'blocking', file: 'docs/changes-from-live.md', line: 0, rule: 'AGENTS.md: register', problem: 'No row for the new spacing.', fix: 'Add the row.', cause: 'work' },
  ],
};

/** Says pass but carries a blocking finding: still a send-back (Q1). */
export const PASS_WITH_BLOCKING: Verdict = { ...SEND_BACK, verdict: 'pass' };

/** Outputs that don't match the schema: each is a failed run, never a pass (Q1, Q6). */
export const BAD_OUTPUTS: { name: string; raw: string }[] = [
  { name: 'empty', raw: '' },
  { name: 'not JSON', raw: 'Looks good to me!' },
  { name: 'unknown verdict', raw: JSON.stringify({ ...PASS, verdict: 'approve' }) },
  { name: 'missing findings', raw: JSON.stringify({ verdict: 'pass', summary: 'ok' }) },
  { name: 'extra field', raw: JSON.stringify({ ...PASS, merge: true }) },
  { name: 'finding without a problem', raw: JSON.stringify({ ...SEND_BACK, findings: [{ severity: 'blocking', file: '', line: 0, rule: '', fix: '' }] }) },
  { name: 'unknown severity', raw: JSON.stringify({ ...SEND_BACK, findings: [{ ...SEND_BACK.findings[0], severity: 'critical' }] }) },
  { name: 'line not an integer', raw: JSON.stringify({ ...SEND_BACK, findings: [{ ...SEND_BACK.findings[0], line: 1.5 }] }) },
  { name: 'finding without a cause (#25)', raw: JSON.stringify({ ...SEND_BACK, findings: [{ severity: 'blocking', file: '', line: 0, rule: '', problem: 'x', fix: '' }] }) },
  { name: 'unknown cause (#25)', raw: JSON.stringify({ ...SEND_BACK, findings: [{ ...SEND_BACK.findings[0], cause: 'designer' }] }) },
  { name: 'an array', raw: JSON.stringify([PASS]) },
];

const green = (name: string): CheckRun => ({ name, status: 'completed', conclusion: 'success' });
export const GREEN_CHECKS: CheckRun[] = [green('Build and test'), green('URL parity on Preview'), green('Cloudflare Pages'), green('Policy check')];
export const withCheck = (name: string, conclusion: string, summary = ''): CheckRun[] => [
  ...GREEN_CHECKS.filter((c) => c.name !== name),
  { name, status: 'completed', conclusion, summary },
];

export const head = (sha: string, reviews: string[] = [], rebase = false): Head => ({ sha, reviews, rebase });

/**
 * Evidence for facts (#174): a pull request body whose `## Handoff` holds one
 * unsourced claim about live (the one that spread on #92, #153 and #159), next
 * to sourced, "Unverified:" and advice lines. HANDOFF_FLAGGED is what
 * unsourcedHandoffLines() must return for it.
 */
export const HANDOFF_BODY = `Ticket: #92

Builds the Founders' bios.

## Screenshots

No visible change: the bios are in a test.

## Handoff

**Landed:** https://github.com/JagpalSinghKooner/chesamel/pull/999, the Founders' bios open and close.
**Settled during work:** None.
**Gotchas:**
- Live loads the Founders' bios only on a click.
- The bios are in live's page at load (\`node scripts/measure-live/text.mjs /our-team/\` printed them with no [hidden] mark).
- Unverified: live's bio panel closes on Escape.
- **Unverified:** live animates the panel for 300ms.
\`\`\`
Live loads nothing else on a click.
\`\`\`
**For the next ticket:** Start with the card spacing.
`;

export const HANDOFF_FLAGGED = ["- Live loads the Founders' bios only on a click.", '**For the next ticket:** Start with the card spacing.'];

/** What the Reviewer answers for HANDOFF_BODY's unsourced claim: a send-back (#174). */
export const UNSOURCED_CLAIM_SEND_BACK: Verdict = {
  verdict: 'send_back',
  summary: 'The handoff states a fact about live without saying what checked it.',
  findings: [
    {
      severity: 'blocking',
      file: '',
      line: 0,
      rule: 'ADR-0010 decision 5',
      problem: 'The handoff says "Live loads the Founders\' bios only on a click" with no command, output or link, and no "Unverified:".',
      fix: 'Cite the command and what it printed, or start the line with "Unverified:".',
      cause: 'work',
    },
  ],
};
