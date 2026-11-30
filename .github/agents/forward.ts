// The forwarder (#17 item 1): turns one GitHub event into the one entry point,
// repository_dispatch, or drops it. Run by .github/workflows/forwarder.yml with
// the workflow's own GITHUB_TOKEN (contents: write).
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
  const { dispatch } = await import('./github.ts');
  await dispatch(payload);
}
