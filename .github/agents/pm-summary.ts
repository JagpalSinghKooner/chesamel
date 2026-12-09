// #658 (ADR-0014 decision 3): a Harness Developer pull request that waits for
// the Project Manager, because it touches a guardrail (PM_ONLY_PATHS: the
// gates, code that runs with secrets and the dependency files since #1160,
// page deletion, URLs and redirects, forms and HubSpot), starts its
// body with `## For the Project Manager`: two or three plain sentences on what
// it changes for them and what could go wrong. review-context.ts adds what
// this finds to the Reviewer's prompt; the Reviewer judges it is plain.
//
// Imports policy.ts, so only a job with a full checkout of main may load it
// (review.yml's review job), never one with a sparse `.github/agents` checkout.

import { pmOnly, type ChangedFile } from '../policy/policy.ts';

export const PM_SECTION = '## For the Project Manager';

type File = { filename: string; status: string; previous_filename?: string };

/** The changed files the Policy check keeps for the Project Manager, whatever the review says. */
export function guardrailFiles(files: File[]): string[] {
  return files.filter((f) => pmOnly(f as ChangedFile)).map((f) => f.filename);
}

/** Null when the body opens with the section and it has text; else what is wrong. */
export function pmSectionProblem(body: string | null | undefined): string | null {
  const lines = (body ?? '').split('\n');
  const at = lines.findIndex((l) => l.trim() === PM_SECTION);
  if (at < 0) return `the body has no \`${PM_SECTION}\` section`;
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first !== at) return `the \`${PM_SECTION}\` section is not at the top of the body`;
  const end = lines.findIndex((l, i) => i > at && /^#{1,2}\s/.test(l));
  const text = lines.slice(at + 1, end < 0 ? undefined : end).join('\n').trim();
  if (!text) return `the \`${PM_SECTION}\` section is empty`;
  return null;
}

/** The Reviewer's section, or null when the pull request needs none. */
export function pmSummarySection(role: string | null, files: File[], body: string | null | undefined): string | null {
  if (role !== 'harness-developer') return null;
  const guardrails = guardrailFiles(files);
  if (!guardrails.length) return null;
  const problem = pmSectionProblem(body);
  return [
    '### For the Project Manager (#658, ADR-0014)',
    `This Harness Developer pull request touches a guardrail, so it waits for the Project Manager's approval:`,
    guardrails.map((g) => `- \`${g}\``).join('\n'),
    problem
      ? `A workflow step found that ${problem}: a \`blocking\` finding (rule \`ADR-0014\`).`
      : `A workflow step found the \`${PM_SECTION}\` section is at the top of the body. Judge whether it is two or three plain sentences on what this changes for the Project Manager and what could go wrong.`,
  ].join('\n\n');
}
