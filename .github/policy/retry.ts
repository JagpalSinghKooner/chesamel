// #371: the policy job's GitHub calls, retried when GitHub answers 5xx (a
// 502 from `GET /actions/runs/…/jobs` on #353's head 81bb31c turned the check
// "could not run", and `Agent review` red, for a GitHub outage). run.ts sends
// its reads through here: its own api()'s GETs and GraphQL read, and the raw
// read of a file. #474: never a write, which GitHub may have applied before
// its 5xx: the Policy check's POST isn't retried, and the approval comment
// goes through withRetryUnlessApplied(), which looks for it before each retry.
// The policy job checks out .github/policy/ alone, so this can't use
// .github/agents/github.ts.

/** Tries per call, the first included. */
export const TRIES = 3;
/** Waits before the second and third try, in milliseconds. */
export const DELAYS_MS = [2_000, 6_000] as const;

export const isServerError = (status: number) => status >= 500 && status <= 599;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `call` up to TRIES times while GitHub answers 5xx (or the request
 * itself fails, which a dropped connection does), waiting DELAYS_MS between
 * tries. Returns the first answer that isn't 5xx, or the last 5xx answer so
 * the caller reports its status; throws the last network error. Any other
 * answer (a 404, a 403) comes back at once: retrying can't change it.
 */
export async function withRetry(call: () => Promise<Response>, o: { tries?: number; delays?: readonly number[]; sleep?: (ms: number) => Promise<void>; log?: (line: string) => void } = {}): Promise<Response> {
  const tries = o.tries ?? TRIES;
  const delays = o.delays ?? DELAYS_MS;
  const sleep = o.sleep ?? pause;
  const log = o.log ?? ((line: string) => console.log(line));
  for (let attempt = 1; ; attempt++) {
    let res: Response | null = null;
    let error: unknown = null;
    try {
      res = await call();
    } catch (e) {
      error = e;
    }
    if (res && !isServerError(res.status)) return res;
    if (attempt >= tries) {
      if (res) return res;
      throw error;
    }
    const wait = delays[Math.min(attempt - 1, delays.length - 1)] ?? 0;
    log(`::notice::GitHub answered ${res ? res.status : `with an error (${(error as Error)?.message ?? error})`}; try ${attempt + 1} of ${tries} in ${wait / 1000}s (#371)`);
    await sleep(wait);
  }
}

/**
 * #474: withRetry() for a write GitHub may have applied before answering 5xx
 * (or dropping the connection). Before each retry it asks `applied()` (the
 * approval comment: is its marker there now?) and stops, returning null, when
 * it is, so a retry never makes a second copy. `applied()` failing counts as a
 * failed try, so nothing is written blind. Otherwise as withRetry().
 */
export async function withRetryUnlessApplied(
  call: () => Promise<Response>,
  applied: () => Promise<boolean>,
  o: Parameters<typeof withRetry>[1] = {},
): Promise<Response | null> {
  let tried = false;
  let found = false;
  const res = await withRetry(async () => {
    if (tried && (await applied())) {
      found = true;
      return new Response(null, { status: 204 });
    }
    tried = true;
    return call();
  }, o);
  return found ? null : res;
}
