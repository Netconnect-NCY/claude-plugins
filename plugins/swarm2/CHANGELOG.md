# Changelog

## 0.6.407

- The pane shows a run's open agent questions under AGENT ASKS in NEEDS YOU and marks the run row, when the server's feed carries them; older servers show nothing new, and answers still go only through `swarm_run_reply` with the user's explicit reply.
- Adds the AI working contract (exact-path plan format, acceptance per area, supervision loop, recovery playbook by failure code) as `docs/AI-WORKING-CONTRACT.md`; the packaged skill picks it up once the canonical `skills/working-with-swarm2/` tree carries it.
- The pane's NEEDS YOU section and attention toasts show an item's level (`[decide]`, `[review]`, `[ambient]`) and colour it by level (decide red/🔴, review yellow/🟡, ambient plain/🔵); items without a level keep the kind-based colour.
- Stage statistics include the backlog janitor's counts: open findings by kind, findings opened and resolved, and actions by outcome.
- The plugin's tests also run under plain `bun test plugins/swarm2/tests`: a Bun preload stands in for `claude-code/testing` and checks each engine test against one `claude plugin test` run.
- Versions and the changelog are assembled at publication: each change adds a `changes/<slug>.md` fragment, and the
  publisher stamps the next version (latest published or source, patch + 1) and the folded changelog into the staged package.
- The CI status line shows the state of a project's GitHub Actions run (queued, running n/m jobs, rate limited) and drops the run once its pull request is merged or closed.
- Documents how verification reports the affected tier, baseline failures and adaptive admission in the AI working contract and adds verification panels to the placement dashboard.
- Client session coordination: the working-with-swarm2 skill now says a client attaching to a project reads the other live sessions and their plans/claims in the attach result, warns the user about overlaps, and never acts on another live session's plan or next action unless the user explicitly asks to take over.
- The pane shows `waiting: cluster CPU pressure` for a queued run held by the cluster's node CPU pressure, and the CI resources line adds the node CPU pressure (max and average); both are omitted when the metrics are missing, and "(0% throttled)" now reads "(throttled (own limit))".
- Codex native sessions now follow Agent Protocol v1 in the working-with-swarm2 skill: discovery-first, agent event cursor, report and question gates before publication or merge, and receipt-verified replies, with older servers kept on the existing run and event reads.
- Collaboration sessions: `swarm_session_*`, `swarm_sessions_list` and `swarm_supervise*` make advisory organisation-wide soft leases (see docs/COLLABORATION.md); the guide and the working-with-swarm2 skill describe them, and `swarm_task_submit` / `swarm_run_resume` accept `supervise: true` to list overlapping leases as advisory `conflicts`.
- Swarm2 read tools (swarm_open_project, swarm_run_get, swarm_task_get, swarm_attention_list and swarm_plan_get) accept `view: "summary"` for a short overview; the plugin's capture reminder still reads the default full view, so its durable IDs are unchanged.
- Documents the `pending_confirmation` outcome and the `swarm_confirmation_retry` tool (params and outcomes) in `docs/TOOLS.md` and the working-with-swarm2 skill: an unanswered owner prompt applies nothing and only an explicit Yes applies it; a timed-out production deployment or target change prompt is retried with `swarm_confirmation_retry` instead of the web page.
- Tests only: the classic.Stop capture tests use explicit fake clocks instead of a real 1.5 s timer and a wall-clock bound, so they no longer fail on loaded CI machines. No behaviour change.
- The plugin guard adds an opt-in `SWARM2_LOCAL_CODING_MODE=delegation_only` mode: an edit or Bash write into an external git checkout (one that is not a Swarm2 project) is refused unless the audited `/swarm2-local on` override is on; the default mode is unchanged.
- The control feed carries each project's delivery modes (conflict mode, per PR or train batch and wait, CI source) and a queue row's blocking conflict mode, and the plugin has a helper that formats them; the pane does not display them yet, and older servers omit the fields.
- Review-publication guidance: check delivery with `swarm_deploy_status`, not external metrics; it can now look up one run, pull request, merge commit or task.
- The capacity deploy summary and the deploy queue count Autopilot CI waits as "waiting for tests", not as awaiting approval, and a missing count reads as 0; no warning toast for them.
- The deploying-now line shows "waiting for tests" while Autopilot waits for CI; only a real approval wait reads "awaiting approval".
- The deploying line names the merge-train batch that shipped a deploy: its batch id, the PRs (three named, then "+N more") and their titles, when the feed sends a train.
- Approval requests that use elicitation apply only on an explicit Yes; timeout, decline or unsupported clients leave the request pending, and each elicitation ID is single-use, bound to its session and user.
- Skill guidance: claim narrow paths (never `src/**`/`test/**`/`migrations/**`; a waiting run keeps its reservation), steer with `changes_scope: false` unless adding paths, merge only with `evidence.ok` and `base_contained`, plans ship one PR at the end, and hotfixes go as an urgent direct run. Sign-in wording now covers GitHub for external organisations.
- The pane's DELIVERY section shows a line per hotfix in the status feed (`HOTFIX #N · stage … · to prod …`, the stage and the time from approval to production when the server sends them), and the weekly attention digest gives owners a hotfix line (count by stage, median and last time to production) when the week had hotfixes.
- Ideas: swarm_idea_save, swarm_ideas_list and swarm_idea_convert keep ideas that are not ready yet; only a person's Yes turns one into a task. swarm_open_project shows a short `ideas` count when the project has open ideas.
- The `swarm_plan_resume` and `swarm_plan_amend` descriptions and the recovery playbook (guide and AI working contract) explain that a plan paused for infrastructure keeps its pending blocks, that `identity_check_retry` blocks retry automatically (5 attempts within 10 minutes by default) before escalating, and that a repository confirmed forbidden is never retried.
- `swarm_ci_run` can re-verify a head against a moved base by re-running only the affected tests (`incremental: "auto"`); the CI evidence records the mode (`incremental_mode`) and any `escalation_reason`, and full stays the default with any trigger escalating to the full suite.
- Large projects get a measured size profile and tier (`small` or `large`), with automatic verifier defaults that never reduce verification, exceed org caps or override owner settings; documented in docs/TESTING.md and docs/TASK-ENGINE.md.
- The working-with-swarm2 plan-lint step names every lint rule that can fire: `plugin_acceptance`, `duplicate_migration` and `stale_migration` as well as the existing glob, acceptance and block-count rules.
- MCP tools: typed success and error envelope builders (`successResult`, `errorResult`) carrying error code, retryable and next_actions; delivery, CI, deploy and merge train tools return the envelope (contract_status, legacy_state, handles, poll_after_ms) alongside their existing fields and declare it as outputSchema; attention and monitoring tools (attention list, stalled work, activity, health, notices) return the envelope with an outputSchema and poll_after_ms where polling applies; project, settings and credential tools add the standard envelope (status, summary, next_actions, handles, evidence) and an outputSchema, existing fields unchanged and secret keys never in structuredContent; plan tools (`swarm_plan_*`) declare the envelope outputSchema and add status, legacy_state, summary, next_actions and handles to their results. The working-with-swarm2 skill describes the same status vocabulary, wait reasons, envelope fields, `poll_after_ms` and
  `idempotency_key`/`format`/`dry_run` request fields as the server instructions and `swarm_guide`.
- The Swarm2 pane now shows the merge sub-steps of a run while it is merging.
- Documents the merge train's load-aware batching (adaptive settings, busy cap and window, grouping rules), its `swarm2_train_*` metrics and the merge-train Grafana dashboard in `docs/TRAIN.md` and `docs/OBSERVABILITY.md`.
- Finished but unmerged work is never discarded silently: cancel parks it (`parked_work`), resume keeps it, and discarding is owner-only and audited.
- The skill tells the AI to read the goals of active work, not only its paths, before presenting a plan and again before submitting it, and to recommend waiting (scope saved with `swarm_idea_save`) when that work can change the plan; the user decides and urgent fixes are not delayed.
- The pane shows Antigravity usage as attempts (24 h and 7 d), never a percent or remaining quota, for unmeasured accounts and next to the cooldown of cooling accounts.
- Two new pane sections, ORCHESTRATOR and AI SUPERVISOR, directly after the plans, show each agent's state in plain words
  (working now with its duration, idle, stopped with the reason, not responding), today's counts and its three newest
  actions; the text after the arrow says what became of an action (running, failed, succeeded, merged #N, live or not known
  yet). They read the optional `projects[].agents` feed field; an older server shows neither section, and malformed or
  future-stamped data drops only its line. The rule-based supervisor line under CAPACITY & COST is now called "Delivery rules".
- The pane has a sanitised `name (label)` line for the client of a task or run (the version and other fields are never shown); rows show it once the feed carries the client.
- The pane's colours now say what is happening (magenta working, yellow waiting with the reason in plain words, cyan on its
  way to main, green done, red failed or your decision) and tasks carry `⚡ URGENT`, `↻ try 2/3` and `↻ restarted` badges.
- The pane's settings footer shows each repo's train batch/wait and CI source.
- The pane pins DEPLOYING NOW (deploys in progress and those that finished in the last ten minutes) at its top, the status line shows `deploying <repo> 3m` while a deploy is active, and a start toast announces when a deploy starts rolling out.
- The pane now opens in full mode by default and remembers the chosen mode; `/swarm2 full` or `/swarm2 compact` switches it.
- The pane has a full mode that shows every section whole; "▾ show all" switches to it and "▴ fit to pane" back.
- The pane ends with a folded dim `? legend` line; press it to see what each colour and symbol means (at most 8 lines).
- The pane's DELIVERY heading shows the control feed's live merge counts (today, last 24 h, latest merge), dropping the latest merge and then the 24 h count when the pane is too narrow.
- The pane's delivery lines now show the revision a prod deploy observed: "observed 1a2b3c4 · exact" or "· contained" for an earlier merge a later deploy contains, and "health: ok", instead of "observed unavailable" and "health: no record".
- The pane DELIVERY history shows one line per change (by PR, or merge SHA without a PR): its most decisive deployment, with superseded or duplicate rows folded into a "+N replaced" suffix.
- Pane: a plans section lists the plans and tasks that wait for you first, then those planning, then those running (control feed `tasks`); the status line shows the planning count (`K planning`).
- Tests: a regression test pins the pane footer's plugin version and "(latest vY)" notice.
- Pane: a QUEUE CONDUCTOR section shows which client holds the queue conductor lease of each project, with the holder and the time left; nothing is drawn without a holder.
- The pane is laid out against its row budget: a header roll-up with a stale marker, NEEDS YOU never cut, sections cut with "+N more", and a pinned footer with each active repo's conflict mode, autopilot, auto-merge, merge mode and plan_only, the update time, plugin version and the legend (documented in the README; `NO_COLOR` is honoured).
- Pane: the plans section collapses more than six plans to one count line (`N plans · K planning · M waiting for you`) and cuts a short budget with `+N more`; a Cluster line shows the feed's nodes, pods and CPU requested, flagged `pods full, CPU idle` when a node is full on pods while its CPU is idle.
- The Swarm2 pane settles every finished deploy (superseded, outcome unknown, skipped) with a mark instead of the running spinner: a superseded row reads "superseded by" or "already live via" the newer deploy, and older rows of a change collapse once its newer deploy is live.
- The pane shows a Supervisor line with the Delivery Supervisor mode, last tick and decisions.
- Pane: a TEAM section after MY REPOS shows each other member of the projects you own: running and waiting counts, repos and last activity; OTHERS no longer repeats those people.
- Docs: the plan start gates (`after`, `waiting_dependency`) are described as planned in the working contract; they are not available yet.
- `swarm_plan_resume` takes `widening.blocks`: widen only the named blocks (their paths are merged with yours) instead of giving every resumed and pending block the union, which could reserve most of the repository.
- The pane's queue hook parses the plan facts (queue position, project share, lane, PR-published and conflict); the control feed sends them once its schema allows the optional keys.
- The working-with-swarm2 skill documents the public error fields, read-scope policy and notice tools, and server identity fields in swarm_capabilities.
- The pane's Queue section marks a cut queue with a `partial` badge beside the leftover count (`+N more` per repo, `+N more repos` when repos are left out).
- The plugin report carries `skill_version`, the version of the loaded working-with-swarm2 skill. plugin-report.ts reads the bundled SKILL.md lazily, once, and sends the `version` its frontmatter declares, else the plugin version (the skill is released with the plugin). The key is omitted when the skill file cannot be read or the value is not a plain x.y.z.
- When the inner `claude plugin test` run fails or reports no verdict, the Bun shim's error now includes its exit code and a redacted stderr tail.
- Stabilize the capture Stop hook tests by controlling the transcript-read clock in every classic.Stop test.
- Guard tests no longer depend on wall-clock timing: the ssh lookup concurrency test uses a latch, and session tests run on a frozen host clock.
- The token-migration start-up tests run in their own file with fake timers, so they are deterministic under load.
- Tests only: the classic.Stop engine tests get a 60 s engine timeout, so a loaded CI machine no longer fails them on the default bound. No behaviour change.
- The pane's plans section shows a `background` marker on a background task and the waiting reason of a plan or task, after its status.
- The pane's plans section marks an urgent task with `⚡ urgent` after its status.
- Toasts show their severity: a coloured symbol and the project's short name lead the text (🟢 ok 10 s, 🔵 info 8 s, 🟡 warning 20 s, 🔴 problem 30 s), classified by `severityOf(kind, status)` in `hooks/toasts.ts`. The ok, warning and problem durations are plugin settings (`toast_ok_ms`, `toast_warn_ms`, `toast_problem_ms`). Hovering holds a toast; clicking removes it.
- The Swarm2 pane's merge-train lines name only the members still in a batch: evicted members are counted out ("3 of 8") and their reasons listed, and per-PR mode says the waiting changes are finishing instead of waiting for a seal.
- The pane counts a run as running only while a worker is really on it, shows queued, waiting and stalled runs apart (an older server's uncovered runs as "status not reported"), and adds an UNRESOLVED WORK section with the exact total, ages, oldest and newest item, the full list link and the `swarm_unresolved_work` tool.
- Verified-in-production loop: runs and tasks expose the evaluated verify contract verdict (verified_live); owner-only settings, default off, with fix-forward and urgent-lane rollback only when production is affected.

## 0.6.4

- The DELIVERY section treats `superseded` and `cancelled` deployments as settled: a dim `•`, no spinner, plain words. A duplicate
  `already_live` record reads "duplicate record, already live (HH:MM)" and is hidden when the same change has a succeeded row; a
  deploy replaced by a newer one reads "went live with #N at HH:MM" (found from the later succeeded row's merge or carried PRs), else
  `superseded` / `cancelled`. Running deploys keep the spinner with their phase.

## 0.6.3

- Merge train projects get their own lines under the project header instead of a summary appended to it (and cut off): mode and
  parameters with the last batch, the batch in flight (members, CI shards or the pod-slot wait, merging/deploying), the waiting PRs
  and when the next batch seals, holds, evictions in the last hour by reason, and today's totals. Lines wrap rather than truncate.
  Reads the control feed's optional `train.detail`; an older server keeps the one-line summary on the header.

## 0.6.2

- The pane's DELIVERY section reads as a delivery log: a one-line 24 h summary (live, skipped, failed, median merge→live, how far
  main is ahead of prod) and per deployment the time, PR, short title, merge→live time, how the change reached main (direct, train,
  human merge), the merges it carried, and skip/failure reasons in plain words; up to 10 rows plus `+N more`. Display only; an
  older server's feed keeps the old rows.

## 0.6.1

- The classic.Stop hook is bounded: one shared transcript read (capture and checkpoint reminders) with a 1.5 s limit on the last few assistant messages, falling back to the event's last assistant message, so sec-default no longer skips it on long sessions.
