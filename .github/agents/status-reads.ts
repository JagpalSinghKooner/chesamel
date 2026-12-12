// The status run's two costly reads (#458), with GitHub's client passed in so
// tests/site-agents-status-reads.spec.ts can run them on fixtures and count
// the calls. status.ts calls them with github.ts's api().
//
// 1. Run lookups: production's last good deploy (findLastGood, #292/#309,
//    on realDeploy() as the rollback reads it, so a stand-in run is skipped, #1103),
//    Consolidation's last applied run (findLastRun, #26) and the production
//    hold's lift candidates (readHold, #218) each read Actions runs' jobs, one
//    call a run. A run reuses what the last one stored in the body
//    (status-rules.ts's Stored) and reads them again only when a finished
//    Production check or Consolidation run woke it (refreshes()). A run whose
//    page step was read once is never read again until the next Production
//    check run, so the hold costs no jobs call on any other event.
//    #528: a newer pending status run can replace (drop) the one a Production
//    check or Consolidation run woke, so status.ts also lists each source's
//    newest finished runs (readSeen(), 3 calls) and reads a value again when
//    one of them is new to the stored line (carryForward()).
// 2. Blockers: every open `ready-for-agent` ticket's blockers in one GraphQL
//    query, instead of one `/dependencies/blocked_by` call a ticket. If GitHub
//    refuses the query, each ticket is read as before, with a warning.

import { findLastRun, type RunInfo } from './consolidation-rules.ts';
import { CHECK_JOB, CHECK_WORKFLOW, PAGES_STEP, findLastGood, jobsPath, pagesChecked, realDeploy, type Job } from './production-rules.ts';
import { SEEN_PER_PAGE, blockersFrom, carryForward, refreshes, runKey, type BlockerNode, type Seen, type Stored, type Trigger } from './status-rules.ts';
import { READY } from './engine.ts';
// The one hold rule (#218), shared with the Policy check: status.yml checks out .github/policy too.
import { readHold, type Hold } from '../policy/hold.ts';

/** A GET on this repository: `path` starts after `/repos/<owner>/<repo>`. */
export type Get = <T>(path: string) => Promise<T>;
/** A GraphQL query. Throws on any error GitHub answers. */
export type Graphql = <T>(query: string, variables: Record<string, unknown>) => Promise<T>;

type ProductionRun = { id: number; head_sha: string; conclusion: string | null; event: string; created_at: string; updated_at: string };

export interface RunLookups {
  hold: Hold | null;
  lastGood: { sha: string; at: string } | null;
  consolidation: { id: number; at: string } | null;
  /** What the next run reuses. */
  stored: Stored;
  /** What this run read again, for the log. */
  read: { production: boolean; consolidation: boolean };
}

const JOBS = /^\/actions\/runs\/(\d+)\/jobs(?:\?|$)/;

/** The jobs a checked run's page step passed in, as pagesChecked() reads them: how a stored answer is given back to readHold(). */
const jobsFor = (checked: boolean): Job[] => (checked ? [{ name: CHECK_JOB, conclusion: 'success', steps: [{ name: PAGES_STEP, conclusion: 'success' }] }] : []);

/**
 * #528: the newest finished Production check runs (any event) and schedule
 * and manual Consolidation runs (the only ones findLastRun() counts), as
 * `<id>.<attempt>` keys: 3 calls, whatever woke the run. Read before any
 * refresh read, so a run finishing in between is new to the next status run.
 */
export async function readSeen(get: Get): Promise<Seen> {
  type Listed = { workflow_runs: { id: number; run_attempt?: number }[] };
  const keys = (l: Listed) => l.workflow_runs.map(runKey).filter((k): k is string => k !== null);
  const production = keys(await get<Listed>(`/actions/workflows/${CHECK_WORKFLOW}/runs?status=completed&per_page=${SEEN_PER_PAGE.production}`));
  const consolidation: string[] = [];
  for (const event of ['schedule', 'workflow_dispatch']) {
    consolidation.push(...keys(await get<Listed>(`/actions/workflows/consolidation.yml/runs?event=${event}&status=completed&per_page=${SEEN_PER_PAGE.consolidation}`)));
  }
  return { production, consolidation };
}

/**
 * `carry` (#528): what carryForward() decided from readSeen(). Given, it
 * decides alone which values are read again and its `seen` is stored;
 * left out, the trigger decides, as #458 did.
 */
export async function readRunLookups(o: { get: Get; trigger: Trigger; stored: Stored | null; carry?: ReturnType<typeof carryForward> }): Promise<RunLookups> {
  const again = o.carry?.refresh ?? refreshes(o.trigger);
  const read = { production: !o.stored || again.production, consolidation: !o.stored || again.consolidation };

  // Each production check run's page step, read once (#292). A Production
  // check run starts afresh, so a re-run's new attempt is read again.
  const known: Record<string, boolean> = read.production ? {} : { ...o.stored!.checked };
  // #1103 (#1089 decision 3): whether each run read in this status run loaded
  // the pages on a deploy of its own (realDeploy(): a stand-in run on an
  // engine-only commit doesn't), for the last good line only. Kept in this run
  // alone, never stored: the line is read only when read.production is true,
  // and then `known` starts empty, so every run it asks about was read here.
  const real: Record<string, boolean> = {};
  const readJobs = async (id: number) => {
    const jobs = (await o.get<{ jobs?: Job[] }>(jobsPath(id))).jobs ?? [];
    known[id] = pagesChecked(jobs);
    real[id] = realDeploy(jobs);
  };
  const checked = async (id: number) => {
    if (!(id in known)) await readJobs(id);
    return known[id];
  };
  const deployed = async (id: number) => {
    if (!(id in real)) await readJobs(id);
    return real[id];
  };

  // readHold() (a gate, .github/policy/hold.ts) reads its lift candidates' jobs itself: answer those from `known`.
  const holdGet: Get = async <T>(path: string) => {
    const m = path.match(JOBS);
    return (m ? { jobs: jobsFor(await checked(Number(m[1]))) } : await o.get<T>(path)) as T;
  };
  const hold = await readHold(holdGet);

  let lastGood = o.stored?.lastGood ?? null;
  if (read.production) {
    // 50 runs, as the rollback reads (#309), and the run it would roll back to:
    // a stand-in run is walked past to the real deploy behind it (#1103).
    const runs = (await o.get<{ workflow_runs: ProductionRun[] }>(`/actions/workflows/${CHECK_WORKFLOW}/runs?branch=main&event=push&status=success&per_page=50`)).workflow_runs;
    const good = await findLastGood(runs, '', (r) => deployed(r.id));
    lastGood = good ? { sha: good.head_sha, at: good.updated_at } : null;
  }

  let consolidation = o.stored?.consolidation ?? null;
  if (read.consolidation) {
    // Found as consolidation-due.ts finds it (#26).
    let lastId = 0;
    const at = await findLastRun({
      thisRun: 0,
      runs: async (event) => (await o.get<{ workflow_runs: RunInfo[] }>(`/actions/workflows/consolidation.yml/runs?event=${event}&per_page=60`)).workflow_runs,
      applied: async (id) => {
        const ok = (await o.get<{ jobs: { name: string; conclusion: string | null }[] }>(`/actions/runs/${id}/jobs`)).jobs.some((j) => j.name === 'Apply' && j.conclusion === 'success');
        if (ok) lastId = id;
        return ok;
      },
    });
    consolidation = at ? { id: lastId, at } : null;
  }

  return { hold, lastGood, consolidation, stored: { lastGood, consolidation, checked: known, ...(o.carry ? { seen: o.carry.seen } : {}) }, read };
}

const BLOCKERS_QUERY = `query($owner:String!,$name:String!,$label:String!,$after:String){repository(owner:$owner,name:$name){
  issues(first:100,after:$after,states:OPEN,labels:[$label]){pageInfo{hasNextPage endCursor}
    nodes{number blockedBy(first:100){pageInfo{hasNextPage} nodes{number state}}}}}}`;

type BlockersPage = { repository: { issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: (BlockerNode | null)[] } } };

/**
 * Open blockers for each ticket in `tickets` (#458 decision 2): one GraphQL
 * query for every open `ready-for-agent` ticket (a page per 100 tickets). A
 * ticket the query didn't cover (labelled since the list was read, or with
 * more than 100 blockers) is read with `perTicket`, as before; so is every
 * ticket when GitHub refuses the query.
 */
export async function readBlockers(o: {
  tickets: number[];
  repo: string;
  graphql: Graphql;
  perTicket: (n: number) => Promise<number[]>;
  warn?: (message: string) => void;
}): Promise<{ blockers: Map<number, number[]>; via: 'graphql' | 'per-ticket' }> {
  const [owner, name] = o.repo.split('/');
  let found = new Map<number, number[]>();
  let via: 'graphql' | 'per-ticket' = 'graphql';
  if (o.tickets.length) {
    try {
      let after: string | null = null;
      do {
        const page: BlockersPage = await o.graphql<BlockersPage>(BLOCKERS_QUERY, { owner, name, label: READY, after });
        for (const [n, b] of blockersFrom(page.repository.issues.nodes)) found.set(n, b);
        after = page.repository.issues.pageInfo.hasNextPage ? page.repository.issues.pageInfo.endCursor : null;
      } while (after);
    } catch (e) {
      (o.warn ?? console.log)(`::warning::Couldn't read blockers in one query, reading each ticket's instead (#458): ${(e as Error).message}`);
      found = new Map();
      via = 'per-ticket';
    }
  }
  const blockers = new Map<number, number[]>();
  for (const n of o.tickets) blockers.set(n, found.get(n) ?? (await o.perTicket(n)));
  return { blockers, via };
}
