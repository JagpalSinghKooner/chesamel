// The forwarder (#17 item 1): turns one GitHub event into the one entry point,
// repository_dispatch, or drops it. Run by .github/workflows/forwarder.yml with
// the workflow's own GITHUB_TOKEN (contents: write).
//
// #435: that token has its own API limit (1,000 an hour per repository). A
// refused dispatch waits for the reset and is tried once (github.ts). One that
// still fails comments on its ticket with the same token (forward-rules.ts,
// decisions 6 and 7), and the run stays red.
//
//   DRY_RUN=1 GITHUB_EVENT_NAME=issues GITHUB_EVENT_PATH=event.json node .github/agents/forward.ts

import { readFileSync } from 'node:fs';
import { toPayload, type GitHubEvent } from './engine.ts';

const name = process.env.GITHUB_EVENT_NAME ?? '';
const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8')) as GitHubEvent;
const payload = toPayload(name, event, process.env.GITHUB_ACTOR);

if (!payload) {
  console.log(`Not forwarded: ${name}/${event.action ?? ''} from ${event.sender?.login ?? process.env.GITHUB_ACTOR}`);
} else if (process.env.DRY_RUN) {
  console.log(JSON.stringify(payload));
} else {
  const { dispatch, post } = await import('./github.ts');
  try {
    await dispatch(payload);
  } catch (e) {
    const { droppedComment, droppedFrom } = await import('./forward-rules.ts');
    const dropped = droppedFrom(payload, (e as Error).message);
    const run = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
    if (!dropped) console.log('::warning::The forward failed and names no ticket to tell (#435)');
    // A comment that fails too leaves only the red run, as before.
    else await post(`/issues/${dropped.subject}/comments`, { body: droppedComment(dropped, run) }).then(
      () => console.log(`Told the Project Manager on #${dropped.subject} (#435)`),
      (c: Error) => console.log(`::warning::Couldn't comment on #${dropped.subject} either: ${c.message}`),
    );
    throw e;
  }
}
