# How the Chesamel rebuild works (plain English)

**In one line:** we are rebuilding chesamel.com as a copy the company owns. A team of AI helpers will finish the job and then look after the site, with the Project Manager in charge.

Written 29 Nov 2026. For the full decisions, see `docs/adr/0008-copy-live-one-to-one-before-redesign.md` and `docs/adr/0009-site-agents-run-on-github-actions.md`.

---

## The whole picture

```
                        ┌─────────────────────────────┐
   TODAY (build phase)  │  YOU (Project Manager)      │   LATER (Slack phase)
   you ask on GitHub ──►│  answer questions, tap      │◄── your team asks in Slack
                        │  Approve on risky things    │    (approved list only)
                        └──────────────┬──────────────┘
                                       │ requests and answers
                                       ▼
          ┌────────────────────────────────────────────────────────┐
          │  GITHUB: the filing cabinet and the robots' workplace  │
          │  (laptop can be off; free while the repo is public)    │
          │                                                        │
          │   COORDINATOR: asks questions, splits into tasks       │
          │        │                                               │
          │        ├──► CONTENT WRITER   (words only)              │
          │        ├──► DESIGNER         (measures live, writes    │
          │        │                      exact instructions)      │
          │        ├──► DEVELOPER        (builds it)               │
          │        └──► SEO SPECIALIST   (titles, redirects)       │
          │                    │                                   │
          │                    ▼                                   │
          │   5 AUTOMATIC CHECKS: builds · no broken addresses ·   │
          │   preview · nothing risky · Reviewer's verdict         │
          │                    │                                   │
          │   REVIEWER: fresh eyes. Not right? Back for fixing     │
          │   (at most twice, then YOU are called in)              │
          │                    │                                   │
          │          risky? ───┼─── yes ──► waits for YOUR tap     │
          │                    │ no                                │
          │                    ▼                                   │
          │   GOES LIVE BY ITSELF · next task starts · status page │
          │   updated                                              │
          │                                                        │
          │   LEARNING: mistakes ► diary ► weekly lesson ► YOU     │
          │             approve ► helpers do better next time      │
          └───────────────────────────┬────────────────────────────┘
                                      ▼
                     ┌──────────────────────────────────┐
                     │ CLOUDFLARE publishes the website │
                     │ now: chesamel.pages.dev (preview)│
                     │ after the switch: chesamel.com   │
                     └──────────────────────────────────┘
```

---

## 1. What we're building

- **The website.** Today chesamel.com runs on WordPress, which an agency controls. We're rebuilding it as a site **the company owns**: plain files kept in GitHub, a secure online filing cabinet for code.
- **An exact copy comes first.** The new site has to **look and behave exactly like the current one** before anyone redesigns anything. The rules:
  - **Copy live 1:1**, including how things move and respond.
  - **Except** where we've made it more accessible, added SEO, or used a better tool.
  - **No hardcoded sizes or colours.** Everything lives in one theme file, so switching to the new brand later is easy.
- **Where it is now.** Most pages already match:
  - colours, layouts, header and footer
  - blog and case study pages
  - search and SEO

  You can see it at **chesamel.pages.dev**, a private preview that Google is told to ignore. What's left is a list of smaller differences: the big dropdown menu, partner logos, some icons, sizes and animations.

## 2. Why we changed how the work is done

Until 29 Nov, **one chat did everything**: it decided things with the PM, ran several AI workers at once, and remembered where everything was. It got overloaded, and it couldn't be reached from a phone.

Now the jobs are separate:
- **Deciding:** a fresh chat per topic, which only writes decisions down.
- **Doing:** the AI team, working on GitHub.
- **Remembering:** GitHub only (tasks, approvals and a pinned status page).

## 3. The team of AI helpers

| Helper | Their job |
|---|---|
| **Coordinator** | Takes requests, asks questions, splits work into tasks |
| **Content Writer** | Words: blog posts, page text |
| **Designer** | Measures the live site and writes exact instructions |
| **Developer** | Builds the change |
| **SEO Specialist** | Google-facing bits: titles, descriptions, redirects |
| **Reviewer** | Checks everyone's work with fresh eyes |

- **Each helper may only touch its own kind of thing.** The Content Writer can't change the design, and the Developer can't rewrite your words. A safety check enforces this, and anything outside a helper's lane waits for the PM.
- **They work on GitHub's computers, not your laptop**, so the laptop can be shut.
- **They learn.** Corrections go into each helper's diary. Each week they're summarised into lessons, and **the PM approves them** before they count.

## 4. How one task flows

```
 1 TASK READY ──► 2 HELPER PICKS IT UP ──► 3 DOES THE WORK ──► 4 FIVE CHECKS
   (decisions        (up to 3 at once,        │ question it            │
    written in)       in order)               │ can't answer?          ▼
                                              ▼                  5 REVIEWER
                                      stops, tags YOU,           │ not right?
                                      you type an answer         │ fix (max 2x)
                                      on your phone              ▼
                                                     6 RISKY? ─ yes ─► YOUR tap
                                                        │ no
                                                        ▼
                                          7 LIVE · next task · status updated
```

1. **The task is ready.** It's written down with the decisions already in it, so nobody guesses.
2. **A helper picks it up**, up to 3 at a time, in order.
3. **The helper does the work.** If it hits a question the decisions don't answer, **it stops and asks the PM** through a GitHub notification on the phone.
4. **Five automatic checks run:**
   - the site still builds
   - no old web address breaks
   - a preview is made
   - nothing risky was touched
   - the Reviewer's verdict
5. **The Reviewer checks it.** If it isn't right, it goes back for fixing, at most twice. After that **the PM is called in**.
6. **It goes live by itself, unless it's risky.** Risky means deleting pages, changing web addresses, forms, core colours, or the helpers' own rules. **Those wait for the PM's tap.**
7. **It tidies up and starts the next task.** A pinned status page always shows what's running, what's waiting and what's done.

**The PM's part:** answer questions when tagged, tap Approve on risky things, and review the changes list (`docs/changes-from-live.md`) whenever it suits.

## 5. Safety

- **The helpers have their own identity, `chesamel-bot`.** You can always tell their work from the PM's, and **only the PM's own typed comment** restarts a stopped task.
- **Nobody can skip the checks**, not even the PM.
- **The helpers can't change their own rules**, and can't approve their own work.
- **Secrets** (the keys that let the helpers work) sit in a locked box that only finished, approved code can open.
- **The repo is public for now.** Strangers can see it, but they can't make the helpers do anything. Once the company approves the project, it goes private, for about $4 a month. **Until then, nothing confidential goes in it.**

## 6. Later: Slack for the team

```
 SARAH in Slack: "Publish this PDF as a blog post"
      │  (on the approved list?)
      ▼
 COORDINATOR asks questions in her thread
      │
      ├─ words only ──────────► starts straight away
      └─ design / SEO ────────► waits for the PM's go-ahead
      │
      ▼
 helpers do the work ► checks ► Reviewer
      │
      ▼
 Sarah gets a preview:  [Approve]  [Needs changes]
      │  (a thumbs-up emoji never counts; design also needs the PM)
      ▼
 live ► "Your blog post is live"
```

## 7. The road from here

1. **The PM sets up the bot** (ticket #74): a one-off of about 30 minutes, guided click by click.
2. **The AI team is built** from the PM's laptop, step by step, with each piece approved.
3. **The team finishes the exact copy of the site.** It runs mostly on its own and calls the PM when needed.
4. **The Arabic version, and a simple editor** for people who only edit text.
5. **Slack is connected.**
6. **Employees trial everything** on the preview site. **The PM decides when it's ready**, using a checklist.
7. **The content catch-up.** Anything changed on WordPress during the trial is brought across, keeping all our fixes. If both sides changed the same thing, **the PM chooses**.
8. **The switch.** chesamel.com points to the new site.
