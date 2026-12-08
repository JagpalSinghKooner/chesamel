// Reads why a fix round's check is red (#867), for context.ts. Rules in
// red-check-rules.ts.
//
// The work job's own token (JOB_TOKEN, `actions: read` and `checks: read`)
// reads the head's check runs, the failed jobs' annotations and, when no test
// is named, the failed job's log: chesamel-bot's token holds neither Checks
// nor Actions. Never a Cloudflare call (settled on #867). Nothing here fails
// the step: a read that fails is said in the section, so the run still starts.

import { api } from './github.ts';
import { flakyTests, type Annotation } from './flaky-rules.ts';
import { jobId, redCheckPlan, unreadableSection, whyRedSection, type HeadCheck, type JobDetail } from './red-check-rules.ts';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The `## Why the check is red` section for `head`, or '' when no CI check (nor a Policy check that isn't approval-only, #905) on it is red, or there is no JOB_TOKEN. */
export async function readWhyRed(head: string, jobToken: string | undefined): Promise<string> {
  if (!jobToken) {
    console.log("::notice::No JOB_TOKEN: a red check's failure isn't read into the context file (#867)");
    return '';
  }
  const auth = { headers: { authorization: `Bearer ${jobToken}` } };
  let checks: HeadCheck[];
  try {
    checks = (await api<{ check_runs: HeadCheck[] }>(`/commits/${head}/check-runs?filter=latest&per_page=100`, auth)).check_runs ?? [];
  } catch (e) {
    console.log(`::warning::The check runs on ${head} couldn't be read (#867): ${message(e)}`);
    return unreadableSection(message(e));
  }
  const plan = redCheckPlan(checks);
  if (!plan) return '';
  const jobs: JobDetail[] = [];
  for (const c of plan.jobs) {
    const job: JobDetail = { name: c.name, url: c.html_url ?? c.details_url ?? '', annotations: [], log: null };
    try {
      job.annotations = await api<Annotation[]>(`/check-runs/${c.id}/annotations?per_page=100`, auth);
    } catch (e) {
      job.error = `annotations: ${message(e)}`;
    }
    if (!flakyTests(job.annotations).length) {
      try {
        // Redirects to a signed download link; fetch drops the token on the way (as usage-limit-github.ts).
        job.log = String(await api<string>(`/actions/jobs/${jobId(c)}/logs`, auth));
      } catch (e) {
        job.error = [job.error, `log: ${message(e)}`].filter(Boolean).join('; ');
      }
    }
    jobs.push(job);
  }
  console.log(`Why the check is red: ${plan.red.join(', ')}; read ${jobs.length} failed job(s)`);
  return whyRedSection({ head, plan, jobs });
}
