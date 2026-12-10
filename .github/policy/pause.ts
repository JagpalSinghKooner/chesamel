// Pause is a freeze (#1165, ADR-0019 decision 9): while an open issue carries
// `paused`, the `Policy check` holds every pull request but the Project
// Manager's, as production-red does (hold.ts). pauseHold() is pure; readPause()
// fetches its input. The same rule as engine.ts's pausedBy(), copied here
// because policy.yml checks out .github/policy alone and this folder imports
// nothing outside it.

/** The same label as engine.ts's PAUSED. */
export const PAUSED = 'paused';

/** The oldest open issue labelled `paused`, or null. Pull requests and closed issues never count. */
export function pauseHold(issues: { number: number; state?: string; labels: { name: string }[]; pull_request?: unknown }[]): number | null {
  const open = issues.filter((i) => !i.pull_request && (i.state ?? 'open') === 'open' && i.labels.some((l) => l.name === PAUSED)).map((i) => i.number);
  return open.length ? Math.min(...open) : null;
}

/** A GET on this repository: `path` starts after `/repos/<owner>/<repo>`. */
export type Get = <T>(path: string) => Promise<T>;

/** The issue that pauses the team, read from GitHub in one call, or null. */
export async function readPause(get: Get): Promise<number | null> {
  return pauseHold(await get<Parameters<typeof pauseHold>[0]>(`/issues?state=open&labels=${PAUSED}&per_page=100`));
}
