// Marks a pull request's new head after a rebase run (a conflict, or #221's
// red URL parity behind main's redirects) with a neutral
// `Rebase` check (#17 item 4, Q7, Q9), so #24 never counts it as a fix round
// (decision 17). A script, never the agent: its job alone mints a token with
// Checks write, and it never checks out the pull request.

import { roleTitle } from './engine.ts';
import { api, post } from './github.ts';

const ticket = Number(process.env.TICKET);
if (!ticket) throw new Error('TICKET is required');
const role = roleTitle(process.env.ROLE || 'developer');

const pulls = await api<{ number: number; head: { ref: string; sha: string } }[]>(`/pulls?state=open&per_page=100`);
const pr = pulls.find((p) => p.head.ref.startsWith(`${ticket}-`));
if (!pr) throw new Error(`No open pull request for #${ticket}`);

await post('/check-runs', {
  name: 'Rebase',
  head_sha: pr.head.sha,
  status: 'completed',
  conclusion: 'neutral',
  output: {
    title: 'main merged in (not a fix round)',
    summary: `<!-- site-agents: rebase -->\nThe ${role} merged \`main\` into #${pr.number} to clear a conflict (Q9) or catch up with \`main\`'s redirects (#221). Decision 17: this head is not a fix round.`,
  },
});
console.log(`Marked ${pr.head.sha} on #${pr.number}`);
