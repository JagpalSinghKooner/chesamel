// Writes Diary entries to the `diaries` branch (#25, decision 28), through the
// contents API, so nothing is checked out or pushed. Called by diary-run.ts
// (diary.yml, chesamel-ops's token since #465) and verdict.ts (chesamel-bot's).
// GITHUB_TOKEN needs Contents write; the commit is authored by its App.

import { DIARY_BRANCH, SKIP_PAGES, KIND_TITLES, entryPath, entryText, type Entry } from './diary-rules.ts';
import { ticketOf } from './engine.ts';
import { HttpError, api, post, repo } from './github.ts';

const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';

/** Creates `diaries` from main's head the first time; never moves it after. */
async function ensureBranch() {
  try {
    await api(`/branches/${DIARY_BRANCH}`);
  } catch (e) {
    if ((e as HttpError).status !== 404) throw e;
    const main = await api<{ object: { sha: string } }>('/git/ref/heads/main');
    await post('/git/refs', { ref: `refs/heads/${DIARY_BRANCH}`, sha: main.object.sha }).catch((err: HttpError) => {
      if (err.status !== 422) throw err; // another run created it first
    });
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await api(`/contents/${path}?ref=${DIARY_BRANCH}`);
    return true;
  } catch (e) {
    if ((e as HttpError).status === 404) return false;
    throw e;
  }
}

/**
 * Writes one entry, or leaves it when its file already exists (a re-run or a
 * second trigger for the same Feedback). Retries when another write moved the
 * branch at the same moment.
 */
export async function writeEntry(e: Entry): Promise<'written' | 'exists'> {
  const path = entryPath(e);
  await ensureBranch();
  for (let attempt = 1; ; attempt++) {
    if (await exists(path)) {
      console.log(`${path} already written`);
      return 'exists';
    }
    try {
      await post(
        `/contents/${path}`,
        {
          message: `Diary: ${KIND_TITLES[e.kind]} on #${e.ticket} (${e.role}) ${SKIP_PAGES}`,
          content: Buffer.from(entryText(e, server, repo)).toString('base64'),
          branch: DIARY_BRANCH,
        },
        'PUT',
      );
      console.log(`Wrote ${path} on ${DIARY_BRANCH}`);
      return 'written';
    } catch (err) {
      const status = (err as HttpError).status;
      if (attempt >= 5 || ![409, 422].includes(status)) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }
}

/** The ticket's latest pull request (its `Ticket: #<n>` line or `<n>-` branch), or null when none was opened yet. */
export async function prOfTicket(ticket: number): Promise<number | null> {
  const q = encodeURIComponent(`repo:${repo} is:pr "Ticket: #${ticket}"`);
  const found = await api<{ items: { number: number; body: string | null }[] }>(`/search/issues?q=${q}&sort=created&order=desc&per_page=30`);
  const byBody = found.items.find((i) => ticketOf(i.body) === ticket);
  if (byBody) return byBody.number;
  const pulls = await api<{ number: number; body: string | null; head: { ref: string } }[]>(`/pulls?state=all&sort=created&direction=desc&per_page=100`);
  return pulls.find((p) => ticketOf(p.body, p.head.ref) === ticket)?.number ?? null;
}
