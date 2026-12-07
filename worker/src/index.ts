// The Slack relay's Worker entry (#863). All the rules are in relay.ts.

import { handle, type Ctx, type Env } from './relay.ts';

export default {
  fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    return handle(request, env, ctx, {
      fetch: (url, init) => fetch(url, init),
      now: () => Math.floor(Date.now() / 1000),
      log: (line) => console.log(line),
    });
  },
};
