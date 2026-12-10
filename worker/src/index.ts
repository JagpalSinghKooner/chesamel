// The Slack relay's Worker entry (#863). All the rules are in relay.ts.
// #1295: Cloudflare's timer (wrangler.toml [triggers]) calls `scheduled`,
// which starts the dispatcher's health check.

import { handle, scheduled, type Ctx, type Deps, type Env } from './relay.ts';

const deps: Deps = {
  fetch: (url, init) => fetch(url, init),
  now: () => Math.floor(Date.now() / 1000),
  log: (line) => console.log(line),
};

export default {
  fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    return handle(request, env, ctx, deps);
  },
  scheduled(controller: { cron: string; scheduledTime: number }, env: Env, ctx: Ctx): void {
    scheduled(controller, env, ctx, deps);
  },
};
