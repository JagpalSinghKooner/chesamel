# Chesamel Website

The public website of Chesamel Group, a business transformation consultancy. Chesamel owns the site outright. It is maintained by AI agents that act on requests from non-technical staff.

## People

**Requester**:
A non-technical Chesamel staff member who asks for a change to the site, such as a designer or someone on the content team.
_Avoid_: User, client, editor

**Content Editor**:
A Requester allowed to make Direct Edits to content only (text, images, Insights), never to design or layout.
_Avoid_: Author, writer

**Project Manager**:
The in-house person who runs the Site Agent team: hires Roles, approves Lessons, and has full control of the site, including design, layout and settings.
_Avoid_: Developer (that is a Role), admin, webmaster

**Agency**:
The outside website/SEO agency whose proprietary theme the current site depends on.
_Avoid_: Vendor, developer

## Work

**Change Request**:
A single ask from a Requester to change the site, for example "publish this document as a Blog Post" or "change the hero colour". It always carries the Requester's first name and their original words. Once Slack is in use (ADR-0016), a Change Request is a new message in a Request Channel, and its thread holds the conversation; until then it is a GitHub issue the Project Manager writes from their own account and labels `change-request` (#79).
_Avoid_: Ticket, task, job

**Request Channel**:
A Slack channel for one kind of Change Request: design, SEO, Blog Post, content or fixes (ADR-0016). The channel is only a hint: the Coordinator judges each request by what it asks and moves one posted in the wrong channel to the right one.
_Avoid_: Inbox, queue

**Site Agent**:
An AI agent that carries out Change Requests on the site. Every Site Agent holds exactly one Role and is treated like an employee. Site Agents run on GitHub Actions and post as the `chesamel-bot` GitHub App (ADR-0009). Until Slack exists, the Change Requests they work come from the Project Manager, written as GitHub issues.
_Avoid_: Bot, AI, assistant

**Design Brief**:
The Designer's written spec for a change (which Components, which Theme roles, what layout, plus a rough mockup), posted in the ticket notes for the Developer to build from. Since #81 it is a `## Design Brief` section in the handoff a workflow step posts on the Designer's ticket and each ticket it blocks: live's measured table at 1440px and 390px, the Theme roles (colours) and the standard Tailwind step for each live size (ADR-0015), the Component choice and layout, the interaction timings, and live's screenshots from the `screenshots` branch (ADR-0009 decision 41). Live wins over it, and it gets no separate review (decision 34).
_Avoid_: Mockup, design spec, handoff

**Direct Edit**:
A change a Requester makes themselves by logging into the site editor, with no Site Agent involved.
_Avoid_: Manual change, self-serve

**Preview**:
A private, temporary copy of the site showing a proposed change before it goes live.
_Avoid_: Staging, draft site

**Request Summary**:
The Coordinator's plain restatement of exactly what a Change Request will change, which the Requester confirms before any work starts. Where it and the Requester's original words differ, the Request Summary is what gets built and checked (ADR-0016).
_Avoid_: Brief (that is the Designer's Design Brief), spec, confirmation

**Approval**:
The Requester explicitly confirming that a Preview is correct, which is what lets the change go live. A reaction or a casual "looks good" is not Approval.
_Avoid_: Sign-off, merge

## Team

**Role**:
A Site Agent's job: what it does, what it must never touch, and how it knows it is done. Only the Project Manager can create or change a Role. Each Role's description lives in `site-agents/<role>/role.md`, next to its `lessons.md` (#23).
_Avoid_: Persona, agent type

**Coordinator**:
The Role that takes in Change Requests, asks Requesters clarifying questions, splits each request into tickets for the other Roles, tracks them, confirms the finished whole matches the Requester's original words, and collects their Approval. Once #632 merges, its `watch` mode also looks after the queue. It changes no files: it answers in JSON, and a workflow step makes the issues, sub-issues, blockers and comments (#79, Q60, ADR-0013).
_Avoid_: Manager, dispatcher (that is the workflow that starts tickets), orchestrator, supervisor

**watch**:
The Coordinator's mode that looks after the queue on every merge, ticket label change and failed run. On its own it restarts a stalled ticket once, closes done and duplicate tickets, merges circles, refreshes `stale` tickets, suggests priorities and promotes high Parked items. It never answers the Project Manager's questions or edits a Settled decision (ADR-0013, #632).
_Avoid_: Sweep (that is the Reviewer's), monitor, babysitter

**Whole-request check**:
The Coordinator's check, once every Role ticket split from a request has merged and closed, that the finished whole on the Preview matches the request's words. A mismatch sends the gap back as new Role tickets, each naming the child it came from in a `Sent back: #<n>` line; the third mismatch goes to the Project Manager as `needs-human` (#79, Q63).
_Avoid_: Review (that is the Reviewer's, per ticket), QA

**Content Writer**:
The Role that turns a Requester's material into Insights and page copy. It changes only the wording, alt text and entry facts in `src/content/*.md`, takes every fact from live or the Requester's material, and opens pull requests the same way the Developer does (#80).
_Avoid_: Copywriter, editor (a Content Editor edits in the CMS, #15)

**Designer**:
The Role that decides how a change should look and writes the Design Brief. It does not write site code.

**Developer**:
The Role that builds a change into the site from the ticket and its Design Brief.
_Avoid_: Builder, engineer

**Harness Developer**:
The Role that builds gate tickets: changes to the Site Agents' own workflows, rules and tests. Every pull request it opens waits for the Project Manager's approval, and it never writes ADRs or the glossary (ADR-0013, #630).
_Avoid_: Engine Developer (clashes with the Marketing Engine Pillar), Builder, maintainer

**SEO Specialist**:
The Role that owns URLs, redirects and search metadata. It changes only the redirect, URL, SEO data, library and script files, share images and the `seo*` fields, copies live's values word for word unless the ticket gives others, and opens pull requests the same way the Developer does (#82).
_Avoid_: SEO agent, marketer

**Reviewer**:
The Role that checks the quality of each ticket's work against live chesamel.com (which wins), the Design Brief, the brand and the ADRs. Whether the whole Change Request matches what was asked is the Coordinator's check, not the Reviewer's.
_Avoid_: QA, tester

## Harness

**Deciding**:
The job of settling what to build: a fresh chat per topic that only writes decisions into tickets and ADRs, never runs or merges anything (ADR-0009).

**Running**:
The job of doing the work: Site Agents on GitHub Actions, with no chat involved.

**Remembering**:
The job of keeping the record: GitHub only, meaning tickets, labels, pull requests and the pinned status issue.

**Agent review**:
The required check, posted only by `chesamel-bot`, that carries the Reviewer's verdict on a pull request's head commit: success for a pass; failure for a send-back, a red required check, or a review run that failed (#24).
_Avoid_: Approval (that is the Requester's), QA

**Fix round**:
One go by the Developer at fixing a pull request after a send-back or a red required check. A ticket gets at most 2, and one more each time the Project Manager restarts it; rounds are counted from the `Agent review` history. A rebase head, a `Policy check` that only waits for approval, and a failed review run never count (#24).
_Avoid_: Retry, iteration

**Role scope**:
The files, and the fields inside content files, a Role may change, listed in `site-agents/scopes.json`. Fields fall into four groups: design (the Developer's), SEO (the SEO Specialist's), alt and wording (the Content Writer's, with an entry's own facts such as `date` and `author`). A change outside its ticket's Role scope waits in the `Policy check` for a green `Agent review` on its head or the Project Manager's approval (#430), and a field on no list waits for every Role.
_Avoid_: Permissions, access

**needs-human**:
The label a ticket and its pull request get when the fix rounds run out, a run hits a cap, or the Reviewer's output doesn't match its schema. Only the Project Manager's own account restarts it, by taking the label off or commenting on the ticket; with a pull request open, that starts one more fix round (#24).

**in-progress**:
The label a ticket carries from the moment the dispatcher starts it until its pull request merges, or until it stops on `needs-info` or `needs-human`. At most 3 tickets carry it. Only Site Agents use it; a local window uses `claimed` (#430).

**Decider**:
The one local window's settling job: it writes Settled decisions and ADRs with the Project Manager and never loops. Until #630 merges the same window also builds and merges gate tickets (#430, ADR-0013, `docs/agents/local-windows.md`).
_Avoid_: Deciding chat (the older name for the same job)

**Builder**:
A local window that built `ready-for-human` gate tickets under `/loop` (#430). Retired by ADR-0013: until the Harness Developer (#630) merges, the one local window builds gate tickets only while the Project Manager is present, and afterwards the Harness Developer builds them.
_Avoid_: Next-window prompt, overnight lane

**claimed**:
The label a local window puts on a ticket it is working, with a comment "Claimed by <session name>"; taken off when its pull request merges or the window stops. A window checks for it before starting anything, so two windows never build one ticket (#430).
_Avoid_: in-progress (that counts against the Site Agents' 3 slots)

**Gate**:
A rule path that always waits for the Project Manager, even after a green `Agent review`: `.github/workflows/**`, `.github/policy/**`, `.github/CODEOWNERS`, `site-agents/**`, `.claude/**`, `AGENTS.md` and `docs/adr/**`. A gate ticket is built by the Harness Developer once #630 merges, and until then by the one local window (ADR-0011, ADR-0013).
_Avoid_: Bootstrap ticket (narrowed to gate tickets by ADR-0011)

**agent-pr**:
The label on a pull request the Developer job opened, as against one from the Project Manager or a local window. After it merges, the dispatcher copies its `## Handoff` to the ticket and closes it (#17).

**Follow-up**:
Work a ticket found but didn't do, listed in its pull request's `## Follow-ups` section (or a Design Brief's `### Follow-ups`) and opened after merge as a sub-issue of the same parent, titled "<what> (follow-up from #<n>)". A `copy-live` one starts by itself; a `decide` one waits for the Project Manager's answer (#230, `docs/agents/handoff.md`).
_Avoid_: For the next ticket (as the only record), note

**Frontier**:
The tickets that could start now: open, `ready-for-agent`, exactly one `role:` label, every blocker closed, not `in-progress`, `needs-info` or `needs-human`, and written by the Project Manager or `chesamel-bot`. The dispatcher starts them lowest number first (#17); once #631 merges, by Priority first (ADR-0013).
_Avoid_: Queue, backlog

**Site lane**:
The 3 slots for tickets of every Role but the Harness Developer (ADR-0013, #631).
_Avoid_: Site queue, agent slots

**Harness lane**:
The 3 slots for Harness Developer tickets, so harness work and site work never wait behind each other (ADR-0013, #631; 3 since #1250).
_Avoid_: Engine lane

**Priority**:
How soon a ticket should start: `priority:high`, `priority:medium` or `priority:low`. A ticket with none counts as medium (ADR-0013).
_Avoid_: Urgency, severity

**Parked**:
A piece of work written down but not yet a ticket to build: an issue labelled `parked` with a Priority, never in the Frontier. Harness follow-ups and follow-ups three or more deep are Parked; a high one is promoted to `needs-triage` (ADR-0013, #634).
_Avoid_: Backlog, icebox, later

**stale**:
The label on an open ticket that names a file a merge has changed since it was written. It is refreshed against `main` just before it starts (ADR-0013, #633).
_Avoid_: Outdated, old

**Circle**:
Three or more tickets on one area (a page or component and its widths) within 7 days: a sign the work is going round. `watch` merges them into one ticket labelled `circle` (ADR-0013, #637).
_Avoid_: Loop (that is `/loop`), churn

**At parity**:
A page whose content (words, images, alt text, links), brand colours, interactions and structure match live exactly, and whose sizes each use the standard Tailwind step nearest live's value (ADR-0015, replacing ADR-0013's 2px rule for sizes). A size difference opens no follow-up or send-back.
_Avoid_: Pixel-perfect (not the aim since ADR-0015), 1:1 (ADR-0008's aim, now for content, colours, interactions and structure only)

## Brain

**Company Knowledge**:
What every Site Agent knows regardless of Role: `AGENTS.md`, this glossary, the ADRs and `docs/agents/handoff.md`, plus its own Role's `role.md` and `lessons.md` and the brand guidelines when a ticket names them. Listed in `site-agents/company-knowledge.md` (#23).

**Diary**:
A Role's record of the Feedback its work received: one file per entry under `site-agents/<role>/diary/` on the `diaries` branch, which Consolidation's weekly pull request merges (#26). A workflow step writes each entry as `chesamel-bot`, never the agent itself (#25, ADR-0009 decision 28). Every entry has one shape, linking the ticket and the pull request. It records three kinds of Feedback: a Reviewer send-back with its findings, a comment or review typed from the Project Manager's own account on the Role's ticket or its pull request, and a Coordinator send-back (a ticket with one `Sent back: #<n>` line). Each lands in the Diary of the Role that did the work, the ticket's one `role:` label, except that a finding the Reviewer marks as caused by the Design Brief lands in the Designer's Diary (#25, Q1 to Q3). An answer the Project Manager types while a ticket carries `needs-info` is a decision, not Feedback, and gets no entry (2 Dec 2026, #81). A Diary entry is never treated as truth on its own, and no Role loads it.
_Avoid_: Log, memory

**Feedback**:
Any signal that a Site Agent's work fell short: a rejected Preview, a Reviewer sending work back, a Project Manager comment, or a Direct Edit made soon after the agent's change.
_Avoid_: Error, complaint

**Consolidation**:
The periodic step that reads Diaries, merges repeats, drops contradictions, and proposes Lessons. It runs weekly or after 10 finished tickets, whichever comes first, and proposes the Lessons in one pull request the Project Manager approves (#26).
_Avoid_: Training, reflection

**Lesson**:
A piece of experience that has passed Consolidation and been approved by the Project Manager. Lessons, unlike Diary entries, are what a Site Agent acts on. A Role's Lessons live in `site-agents/<role>/lessons.md`; one for every Role lives in Company Knowledge (#26).
_Avoid_: Memory, rule, learning

## Design

**Design System**:
The single, authoritative definition of Chesamel's visual language: colours and fonts (as Theme roles), typography, spacing, and every Component.
_Avoid_: Style guide, theme, UI kit

**Component**:
A reusable, named building block of a page, such as a Pillar card, a hero, or a Case Study slider, defined in the Design System.
_Avoid_: Block, widget, module, section

**Theme role**:
A named purpose a colour or font serves on the site, such as the call to action, headings or the footer, set once in `src/styles/theme.css` and used by every Component instead of a colour (ADR-0006).
_Avoid_: Token, colour (for the role itself), Role (that is a Site Agent's job)

**Palette**:
One complete set of values for the Theme roles: `live` (copied from chesamel.com) or `brand` (from the brand guidelines). One line in `src/data/theme.ts` picks which the whole site uses.
_Avoid_: Theme, colour scheme

**Section**:
One entry in the ordered list a Page, Pillar or Service is built from, such as stats, cards or a call to action. Each kind of Section is drawn by one Component, so a Content Editor can add, remove or reorder Sections without touching the design.
_Avoid_: Block, module, row

## Content

**Pillar**:
One of Chesamel's four service areas: Marketing Engine, Digital Transformation, Hybrid Workforce, Investments & Impact Transformation.
_Avoid_: Service line, division
_Note_: A Blog Post's Pillar labels may also name two further service areas from the current site, AI & Machine Learning and BI & Data Analytics. They are filed with the Pillars: the News Pillar filter lists all six, and both have a page under /services/ built like a Pillar's, as the current site does. Elsewhere, Pillar means only the four. The fourth Pillar's page heading reads "Investments & Impact Transformation", while its tags and breadcrumb read "Investments & Sustainable Transformation", as the current site does (#902).

**Service**:
One of a Pillar's offerings, with its own page under the Pillar's address, such as Customer Experience & Engagement under Marketing Engine.
_Avoid_: Sub-service, capability, product

**Page**:
A standalone page of the site that is not an Insight, a Pillar or a Service, such as Who We Are, Culture, Contact or one open role under Careers.
_Avoid_: Landing page, static page

**Team Member**:
A Chesamel person shown on Our Team, with their role, teams and photo. Team Members have no page of their own.
_Avoid_: Staff, employee, profile

**Office**:
One of Chesamel's office locations, with its address and, where it has one, its phone number. The Office list shows them all.
_Avoid_: Location, branch, hub

**Insight**:
Any published thought-leadership item: Blog Post, Webinar, Podcast, Report, or Case Study.
_Avoid_: Article, resource

**Blog Post**:
A dated written Insight. All Blog Posts live in the News section and are filtered by Pillar and Industry.
_Avoid_: Article, post, news item

**Podcast**:
An Insight that is one episode of Chesamel Unplugged, Chesamel's podcast series, with its guest and links to listen on each platform. The audio lives on those platforms, not on the site.
_Avoid_: Episode (on its own), show

**Webinar**:
An Insight that is a recorded panel, interview or talk, shown as a video.
_Avoid_: Video, event

**Report**:
An Insight that is a downloadable white paper. Its page introduces it; the full report is sent to readers who ask for it.
_Avoid_: White paper, download, gated content

**News**:
The site section that lists every Blog Post. It is a section name, not a kind of content.
_Avoid_: Blog (as a section name)

**Case Study**:
An Insight that describes completed client work. The current site lists these under "Our Work".
_Avoid_: Project, portfolio item
