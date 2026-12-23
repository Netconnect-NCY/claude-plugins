# Swarm2

Install **Swarm2** from the [NetConnect marketplace](https://github.com/Netconnect-NCY/claude-plugins). Choose your client below and sign in to NetConnect once per client. In a new chat, ask Swarm2 to list your projects. This checks access without changing a project.

[Claude Code](#install-in-claude-code) · [Codex](#codex--openai) · [ChatGPT](#personal-chatgpt) · [Antigravity](#antigravity)

## What the plugin includes

- **The Swarm2 MCP server** (`swarm2`). It logs in with NetConnect Keycloak using the pre-registered public OAuth client `swarm2-mcp` (Claude Code callback port 33418).
- **The shared `working-with-swarm2` skill.** It tells the agent how to open a project, save decisions, submit work, resume (Claude ↔ Codex), steer, and use members, messages and Git memory.
- **The live control pane in Claude Code.** `/swarm2` opens the pane, with a spinner while work is active, a status line and toasts. Nothing from the pane is sent to the model.
- **The local-edit guard in Claude Code.** In a checkout of a Swarm2 project it refuses local edits and commits: Swarm2 writes the code (see [below](#local-edit-guard)).
- **Antigravity (App, `agy` CLI, IDE).** The same folder is an Antigravity plugin: the MCP server, the skill and a local-edit guard for Antigravity's file and shell tools (see [Antigravity](#antigravity)).

## Install in Claude Code

These commands are for Claude Code only; Codex has its own steps (see [Codex / OpenAI](#codex--openai)).

Run these commands in Claude Code:

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install swarm2@netconnect
```

Already installed? `/plugin update swarm2` fetches the current version (needed for [plan-only projects](#plan-only-client-gate)).

The plugin targets `https://swarm2-mcp.netconnect.ro` by default. Its `baseUrl` setting supplies `${user_config.baseUrl}/mcp` and the pane URL. Target repositories can still use dev/prod deployment APIs.

**Keep it updated automatically.** Claude Code turns auto-update OFF by default for third-party marketplaces such as `netconnect`, so a new plugin version is not installed until you update it. Turn it on once: `/plugin` → **Marketplaces** → `netconnect` → **Enable auto-update** (Claude Code then checks a few minutes after a session starts and asks for `/reload-plugins`). Update now with `claude plugin update swarm2@netconnect`. Every catalog sync publishes a higher version (latest published patch + 1, stamped at publication), and the pane footer shows the version you run. Repositories can turn it on for everyone who opens them with `extraKnownMarketplaces.netconnect.autoUpdate: true` in `.claude/settings.json`.


If the marketplace is unavailable, add the MCP server manually instead:

```bash
claude mcp add --transport http --scope user --client-id swarm2-mcp --callback-port 33418 swarm2 https://swarm2-mcp.netconnect.ro/mcp
```

That fallback connects the server only; the plugin supplies the pane and bundled skill. Setup for other clients is on the [Swarm2 home page](https://swarm2-mcp.netconnect.ro/).

## First steps

1. **Authenticate the Swarm2 server:** open `/mcp` → `swarm2` (shown as `plugin:swarm2:swarm2` for a plugin connection) → **Authenticate**, then complete NetConnect Keycloak SSO. This MCP login is separate from credentials for remote workers.
2. **Store provider credentials:** ask the agent for `swarm_credentials_link` or `swarm_credentials_login_start({provider:"codex",scope:"me"})`, then open its one-time browser intake link (not provider OAuth) to store your AI-provider and GitHub credentials. Keep secrets out of chat.
3. **Optional: light up the control pane.** Create a read-only status token at `https://swarm2-mcp.netconnect.ro/me/status-tokens`, then run `/swarm2-token s2s_…` or set the plugin's sensitive optional `statusToken` setting. Use the same service as `baseUrl`. The status token authenticates the pane, not MCP.

**Token precedence and 401 recovery.** A token saved with `/swarm2-token` (kept in the plugin store) wins over the configured `statusToken` setting; `/swarm2-token clear` removes it so the setting applies again. The setting is read once when the plugin starts. On an HTTP 401 the pane re-reads the store and retries once, only if the token changed; otherwise it shows "status token rejected" with the `/me/status-tokens` link. Create a new token and run `/swarm2-token s2s_…`, with no restart needed. The token is never logged or displayed.

The MCP server sends initialize `instructions` directing clients through `swarm_capabilities` → `swarm_projects` → `swarm_open_project`. Choose an authorized project returned by the server, then follow the [bundled skill](skills/working-with-swarm2/SKILL.md).

<a id="local-edit-guard"></a>

## The rule and the local-edit guard

Code for Swarm2 projects is written only by Swarm2, on the server. Your connected AI plans, reads, reviews and gives instructions:

**Plan locally → swarm_plan_propose; implement only via Swarm2 runs (swarm_task_submit); review and steer.**

Read the current plan with `swarm_plan_get`, send yours with `swarm_plan_propose` (or `swarm_plan_save` on a server without them), submit the work with `swarm_task_submit`, then follow, steer and review the run and its PR.

In Claude Code the plugin enforces the rule with a `tool.call` guard (`hooks/guard.ts` classifies, `hooks/guard-hook.ts` looks up the checkout). A checkout counts as a Swarm2 project when:

- any of its git remotes (`git remote -v`, every remote name, fetch and push) is a GitHub URL naming a repository in your Swarm2 project list (ssh, https and `.git` spellings normalized, owner/repo compared case-insensitively). Accepted hosts: `github.com`, `ssh.github.com` (e.g. `ssh://git@ssh.github.com:443/Org/repo.git`) and `www.github.com`. A remote on another host that is an ssh form (`git@github-work:Org/repo.git`, `ssh://…`) may be an `~/.ssh/config` alias: the guard runs `ssh -G <host>` (3 s timeout, cached per host) and reads its `hostname` line; a GitHub hostname counts, any other hostname (a real GitLab, say) does not. If `ssh -G` fails, times out or prints no hostname, the guard **fails closed** for that remote: the owner/repo path alone is compared with your projects, so a match blocks. https, git and local-path remotes never trigger an alias lookup. When no remote matches a project but one looks like GitHub, the guard prints `swarm2 guard: no Swarm2 project matches this checkout's remotes (<list>); local edits are allowed` to stderr, once per checkout per minute. The list comes from the pane's control feed and from any `swarm_projects` call, and is cached in the plugin store for 7 days; or
- it has `.swarm2/project.yaml` at its root (no list needed).

There it refuses Edit, Write, MultiEdit and NotebookEdit on files in the repository, and Bash commands that write into it or change its history: redirections (`>`, `>>`), `tee`, `sed -i`/`perl -i`, `mv`/`cp`/`rm`/`touch`/`mkdir`/`ln`/`chmod` into the tree, `git commit/push/apply/am/cherry-pick/merge/rebase/reset/checkout/stash/add`…, package changes (`npm install <pkg>`, `bun add`…) and formatters that write (`prettier --write`, `eslint --fix`…). The refusal reads: "This repo is worked on through Swarm2 — submit a job (swarm_task_submit) or send a plan (swarm_plan_propose) instead".

Never refused: reads, searches, `ls`/`cat`/`grep`, tests and builds, `git status/log/diff/show/fetch`, `gh pr view/diff/review`, writes outside the repository (`/tmp`, `~/.claude`, plan files), and every MCP call (plans and decisions sent to Swarm2 included). The guard fails open: if the checkout, its git remotes or the project list cannot be read, the call runs (only an unresolvable ssh alias fails closed, as above, and a checkout with `.swarm2/project.yaml` or of a plan_only project, below). It reads commands statically, so it is a guard rail, not a sandbox: a safety net, not enforcement. Other tools, other remotes or a determined user can bypass it.

**Plan-only projects (plugin 0.5.0, refined in 0.5.1).** An owner can switch a project to `plan_only`. The control feed then lists it as `{ repo, role, plan_only }` (an older server omits `plan_only`; the plugin reads that as false, and the plugin caches `role` and `plan_only` with the project list). In a checkout of a plan_only project, `/swarm2-local on` and `SWARM2_LOCAL_EDITS=1` are refused for every role except `owner`, with a message saying to plan locally and send the plan with `swarm_plan_propose`; an override already set elsewhere does not lift the guard for that checkout either. A refused attempt is written to the audit log and reported to `POST /me/guard/override` like an accepted one, with `action: "refused"` (accepted ones carry `action: "applied"`). Projects without `plan_only` behave exactly as before. **Known limit:** this is a guard rail for Claude Code only. Other clients, other tools or a plain `git push` from a terminal are not stopped.

- **Plan-only unknown (0.5.1).** A checkout with `.swarm2/project.yaml` whose project the plugin cannot identify from a fresh project list — the cached list is empty or older than 7 days, or no remote matches one of your projects (a fork, a renamed repository, or `git remote -v` failed) — may be a plan_only project. There the override (`/swarm2-local on`, `SWARM2_LOCAL_EDITS=1`) is refused and reported with `action: "refused"`, and an override set elsewhere does not lift the guard, until a fresh feed rules plan_only out: the remote matches a listed project that is not plan_only (or that you own), or the fresh list holds no plan_only project you do not own (then no project you can reach is plan_only for you, so owners and everyone in such an organisation can override as before). The refusal says why and how to fix it: open a Claude Code session with the status token set (`/swarm2-token`) so the control feed refreshes the list (or call `swarm_projects`), and check that `git remote -v` names the project's GitHub repository. A directory without `.swarm2/project.yaml` and without a remote of a plan_only project keeps the behaviour above.
- **Where the guard fails closed (0.5.1).** Only inside a checkout that belongs to a project it must not guess about: one with `.swarm2/project.yaml`, or one whose remote names a cached plan_only project you do not own. There, an internal guard error denies the edit, and in a `.swarm2/project.yaml` checkout a failing `git remote -v` leaves plan_only unknown (see above). Anywhere else — no `.swarm2/project.yaml` and no remote of such a project, including a directory whose `git remote -v` fails — an error lets the edit run, even while the cache lists a plan_only project elsewhere.

**Override.** `/swarm2-local on` allows local edits for the current session; `/swarm2-local off` turns the guard back on; `/swarm2-local` shows the setting. Each change is appended to an audit log in the plugin store (`localEditsAudit`: timestamp, session id, value; the newest 1000 entries are kept) and reported to Swarm2 as an audit event (`POST /me/guard/override` with your status token, recorded as `plugin.local_edit_override`; best-effort, a failed report never blocks the override), and while it is on the pane shows a red **local edits ON** line and the status line says so. An automated environment (for example a CI or server-side agent with this plugin installed) can set `SWARM2_LOCAL_EDITS=1` before starting Claude Code; that is audited too, with source `env`.

<a id="plan-only-client-gate"></a>

## Plan-only projects: the client gate and the plugin report

On a `plan_only` project the Swarm2 server accepts Swarm2 tool calls from a non-owner only from a client that identifies as Claude Code (or Codex) **and** whose plugin recently reported to the server that it is installed, recent enough and has its edit guard on. Otherwise the call is refused with `plan_only_client_required` and a message saying what to install. Project owners are exempt, and orientation tools (`swarm_capabilities`, `swarm_projects`, `swarm_open_project`, `swarm_credentials_status`) stay available and show the same notice. Projects without `plan_only` are not affected.

What you need as a non-owner member of a plan_only project:

1. The plugin installed: `/plugin marketplace add Netconnect-NCY/claude-plugins`, then `/plugin install swarm2@netconnect`; an older install: `/plugin update swarm2`. The server's minimum is **0.5.1**, the first version that sends the report.
2. The status token set (`/swarm2-token s2s_…` or the `statusToken` setting): the report is sent with it.
3. The guard on: no `/swarm2-local on` and no `SWARM2_LOCAL_EDITS` in the session.
4. A recent report: the plugin sends one when the session starts, then at most every 5 minutes while the session works (tool calls, pane polls), and at once when the guard state changes. The server counts a report as recent for 15 minutes by default.

**The report.** `POST {baseUrl}/me/plugin/report` with the status token, body `{"client":"claude-code","plugin_version":"0.6.x","guard":"on"|"off","session":"<session id>"}` (the session id only when it matches `[\w-]{1,100}`). `guard` is `"off"` while `/swarm2-local on` or `SWARM2_LOCAL_EDITS` is in effect, so **turning the override on makes Swarm2 refuse your calls on plan_only projects you do not own** (from the next report, sent at once); `/swarm2-local off` reports `"on"` again. The report is best-effort: in the background, a 4 s timeout, retried after 30 s when it fails; it never blocks or fails a session, an edit or a tool call. It carries nothing else and the token is never logged or shown (code: `hooks/plugin-report.ts`, `hooks/connection.ts`).

**Not a security boundary.** The client name (MCP `initialize` `clientInfo.name`) and the report are both self-declared by the client: anyone can send them on purpose, and other tools or a plain `git push` are not stopped. The gate keeps honest clients on the plan-only workflow; it does not enforce it.

## Work protocol

After opening the project, call `swarm_context_search` / `swarm_context_get` before planning and `swarm_code_map({repo,ref?,query?})` for bounded, read-only orientation at a resolved base SHA. For definitions, references, callers, symbol search and file outlines prefer `swarm_code_definition`, `swarm_code_references`, `swarm_code_callers`, `swarm_code_symbols` and `swarm_code_outline` (cache-only; `not_indexed`/`index_unavailable` start no work, fall back to the map or grep). Save decisions during work with `swarm_memory_propose` (`type:"decision"`). Check active claims, submit narrow authorized paths with a real acceptance command, and preserve exact head/verifier/test evidence in a checkpoint. Success, PR publication, merge and deployment are separate outcomes.

**CI and merge (all clients):** **CI/CD for this repo goes through Swarm2: swarm_ci_run (full) on the exact head, then merge via Swarm2, then swarm_deploy_request.** Do not run the full suite locally by default; call `swarm_ci_run({repo,ref,suite:"full",idempotency_key})` and read `swarm_ci_status({ci_run_id})`. Before merging, bring the branch up to date with the default branch and run full CI on runners on that exact head. Judge failures by `new_failures` against the default branch, not raw failures. Merge only with passing evidence (the gate refuses `ci_evidence_missing` / `ci_failed`; a pass sets the optional, informational `swarm2/ci-full` commit status; anyone merging outside Swarm2 does so at their own responsibility). When `swarm_ci_run`/`swarm_ci_status` fail (`ci_unavailable` with a reason) you MAY run tests locally as a fallback for development feedback only, and MUST tell the human (1) that runner CI is unavailable, with the exact error, (2) that you ran tests locally, with which command and result, (3) that local results are NOT merge evidence; the merge still waits for runner CI or the owner's audited emergency bypass. `swarm_merge_record` with `emergency_bypass` is owner-only and audited. Deploy with `swarm_deploy_request`.

Default roles are viewer (reads), developer (plans/memory/own runs/PRs), maintainer (also scope approval/merge/deploy requests), owner (also settings/members/targets/production approval). Effective overrides, non-owner `branch_scope` and private-run visibility still apply.

`swarm_account_sharing_set({enable})` changes your AI lending consent on owned projects, never GitHub; project overrides win. Enable only on explicit request. `swarm_org_credentials_status` reports the pool and enablement; org owners/admins manage it through `swarm_org_credentials_link` and the browser.

The routing catalog selects provider/model/effort by difficulty and cost with bounded failure cascades. `/me/org/routing` shows catalog, difficulty matrix and simulation. Explicit model/effort need an explicit provider. Quota behavior is described below; credential presence never grants pool consent.

Owners inspect `swarm_deploy_targets_get` / `swarm_deploy_targets_discover`; singular `swarm_deploy_target_set` configures a target. Review `swarm_project_setup_plan` before `swarm_project_setup_apply`. Production target changes need a fresh-login owner's confirmation URL; every production deploy request separately needs owner approval. Org owners/admins use `swarm_org_secret_link({kind:"bunnyshell"})` for secret intake in the browser. Never paste keys in chat.

See the [skill](skills/working-with-swarm2/SKILL.md) for exact procedures, including per-client connection and authentication steps. A configured repository denylist returns `forbidden_repo`; there is no fixed ban on Swarm2 repositories.

## Control pane and commands

- `/swarm2` opens the control pane.
- `/swarm2-token s2s_…` sets its read-only status token; the plugin's `statusToken` setting is the alternative.
- `/swarm2-local on|off` allows or blocks local edits to Swarm2 repos for this session (audited; see [the local-edit guard](#local-edit-guard)).

The pane polls `GET <baseUrl>/me/control` with `Authorization: Bearer <statusToken>`, falling back to `GET <baseUrl>/me/runs/status` for older servers. It shows a spinner during active work and keeps the status line. The control sections are:

- **ACCOUNTS:** provider accounts and their reported health/usage.
  Each account is named `<account type> · <chosen name>` (the type alone when nobody chose a name). Usage figures that no
  longer hold are not shown as live (0.5.2): a window whose reset time has passed reads `<window> last measured <ago> ago`
  (dim, no bar); an account whose newest figure is older than 6 hours is dimmed and marked `stale`; an account without
  any figure reads `usage not measured for this provider` (no measurement path, e.g. DeepSeek) or `no usage figure yet`.
  Provider-defined windows show as `primary window` / `secondary window`.
- **NEEDS YOU:** items requiring your attention. Scope and production deploy approvals appear only where your rights in that
  project include `run.approve_scope` / `deploy.prod.approve` (the project row's `capabilities`); the basic status feed carries
  no rights, so on it a deployment awaiting approval is listed under DELIVERY only.
- **MY REPOS:** your repository runs and progress. A run whose merge waits for CI (or that sits in a merge train) gets one more
  line: `CI queued 2m (waiting for pod slots)` (or `waiting for a GitHub runner`), `CI running 3/8 shards 1m40s`,
  `CI passed → merging`, `CI failed (2 shards)` or `CI cancelled`, with the train state appended
  (`· train batch #57 verifying`, `train: waiting for the next batch`). Merged runs draw none; finished runs with such a line are
  listed first. An older server without `runs[].ci` draws nothing new.
  With a server that sends `runs[].lifecycle`, every run instead shows where it stands in its whole lifecycle, from the queue to
  the deploy: one line with the stage, an eight-step progress bar, the server's detail and the elapsed time
  (`⚙ coding ▰▰▱▱▱▱▱▱ · claude-sonnet-4-5, attempt 2/3, 3 workers · 4m12s`, `⛭ CI ▰▰▰▰▰▱▱▱ · CI full suite 5/8 shards running on
  verifier pods · 1m40s`, `⇡ deploying ▰▰▰▰▰▰▰▱ · deploy to prod via Bunnyshell, pipeline running · 2m`, `✔ deployed ▰▰▰▰▰▰▰▰ ·
  deployed to prod via Bunnyshell, revision 1a2b3c4 · 30s`), then `↳ <what comes next or blocks it>` (`awaiting owner approval:
  <link>`, `starts when run 4dfe12ab releases its paths`, `auto-deploy to dev after merge`). Finished runs whose PR, CI, merge
  train, merge or deploy still moves, or that need attention, are all listed first, so a merged run stays in sight until its deploy
  settles.
  While a merge is in flight, a server that also sends `runs[].lifecycle.mergeSteps` replaces the opaque merging line with its
  sub-steps: `⤵ merging · waiting: main moved, updating branch from main`, `⤵ merging · updated from main (abc1234) · CI queued:
  waiting for pod slots · 1m`, `⤵ merging · CI on updated branch 6/16 shards · 2m10s`, `⤵ merging · CI passed · merging pull request
  #872`, `⤵ merging · merged abc1234 · deploying` (then the deploy stage). More than one branch update reads `updated from main 2x`; a
  blocker reads `blocked: CI failed (2 shards)`. Older servers draw the line as before.
- **CI:** Swarm2's CI machinery (control feed `ci_overview`), a
  collapsible section (press `▾ CI` to fold it to its summary lines). The header: pod slots used of the organisation run limit,
  shard pods running (and starting), test processes per shard (`GATE_PROCS` of the test command, else the gate script's default 8)
  and the organisation's shard limit. Then one line per active verifier job of the projects you can view (`example-project #561 a1b2c3d
  12/16 shards ✓11 ✗1  1m40s (slowest 1m32s)`, or `queued 40s (wants 8 shard pods · 0 slots free)`) with its pods' CPU and memory
  under it, `+N more` / `N in projects you cannot view`, and the last 24 hours (`24h: 37 runs · p50 3m10s · p90 5m20s · 92% pass ·
  shard avg 1m30s · CPU/run …`). A separate line covers the GitHub Actions runs Swarm2 dispatched (`GitHub CI (dispatched by Swarm2;
  runners not controlled): 1 queued 12m · 0 running`, each run with when Swarm2 last read it): Swarm2 does not control or poll
  GitHub's runners. `Resources ·` shows Swarm2's pods and the cluster (platform administrators), or the organisation's run and shard
  pods (organisation owners/admins), and the 24 h CPU throttling; without metrics access it says `live usage no RBAC access` and
  shows limits only. An older server without `ci_overview` draws no CI section.
- **`<repo> queue` (0.5.3):** every unfinished run of each repository you can read (project role viewer or above), in the
  server's order: active runs first (running, verifying, waiting for quota, awaiting approval; oldest first), then queued runs
  in the first-come-first-served start order of the path wait queue (resumes and Task Engine runs first). One line per run:
  position, status, `you` (your own) or the requester, the title (the redacted goal, cut short), the requested
  provider / model / effort when you may see them, and its age; a dim second line says what it waits for (the blocking run's
  short id and path, or the quota retry time). At most 10 repos × 20 runs, with `+N more` / `+N more repos` for the rest.
  Provider, model and effort appear only where `swarm_run_get` would show them to you; the queue never carries account labels,
  billing or costs. Nothing is drawn when no repository has an unfinished run, nor from a server without the `queue` field; a
  malformed queue is ignored.
- **TEAM:** for project owners, one line per other member of your projects: name, `2 running, 1 waiting` (spinner for running, `⏸` for
  waiting, never mixed) or `idle`, their repos (`+N more`), and `active 5 min ago` / `active 3 h ago` / `active 12 days ago` / `no
  activity recorded`. The heading counts who is working (`TEAM  1 working of 4`). Drawn after MY REPOS; absent on older servers and for
  non-owners; a malformed or future-dated person is skipped. A person shown here is not repeated in OTHERS.
- **OTHERS:** other visible activity (people in projects you are not a member of).
- **DELIVERY (0.6.2):** active and recent deployments, newest first, at most 10 rows and a `+N more` line. The heading is a
  one-line summary: `DELIVERY · 24 h: 10 live · 2 skipped · 0 failed · median merge→live 4m · main ahead of prod: 1 (#850)`
  (`prod = main` when nothing merged since the live revision; the median and the main-ahead part only when the server sends what
  they need). Each row starts with the local time (`12-07 20:37` when not today), the PR and a short title:
  `✓ 00:45 #849 Finish NCI deployment observability · merged 00:37 → live 8m · direct` — how the change reached main (`direct`,
  `train (1 change)` or `human merge`) and the other merges this deploy carried (`· +2 carried (#846, #787)`). A skipped deploy is
  dim (`• 13:24 #827 … · skipped: no API changes`), a failed one red with its reason in plain words (`replaced by a newer deploy
  (its code went live at 00:30)` when a later deploy shipped its code), a running one shows its phase and elapsed time. The
  repository is named once above the rows when they all share it, else (short) on each row; a target other than prod is named.
  The title is the run goal's first line, shown only to the run's readers and left out when it looks like a credential. An older
  server without these feed fields keeps the old row: `✓ owner/repo → prod 00:45`.
- **CAPACITY:** reported usage and capacity; `CI 2 waiting for pod slots · 1 running` counts the organisation's verifier CI jobs
  (`capacity.ci_queue`) when there are any. `deploys: 1 running · 2 awaiting approval · 1 queued` counts the unsettled deployments of your
  projects (`capacity.deploys`).
- **MESSAGES:** project messages from the last 24 h (time, sender, repo, body).

Merge toasts use the recorded merge outcome: “merged” appears once on a change
to `merge_status: merged`, with the short merge SHA when available. A pending
merge that becomes blocked, times out, fails or is skipped reports that outcome
and its reason. The `merging` phase alone never announces success. PR-opened
and terminal run status toasts remain; the first poll does not replay history.

Deployments toast when they reach `done`, `failed` or `awaiting_approval`
(including a new prod request that starts out waiting for approval). Each new
project message toasts once; more than three at once collapse into one summary
toast. Servers older than M-G send no deployments or messages; the pane then
shows runs only.

Toast severity (`severityOf(kind, status)` in `hooks/toasts.ts`): the host toast has no colour, so each toast starts with a
coloured symbol and the project's short name, e.g. `🟢 app 12345678 merged (acme/app)`.

| Symbol | Severity | Toasts | Stays |
| --- | --- | --- | --- |
| 🟢 | ok | PR merged, run succeeded, deploy done, observed deploy ok | 10 s (`toast_ok_ms`) |
| 🔵 | info | PR opened, quota wait ended, run cancelled, project messages, notices, plugin outdated | 8 s |
| 🟡 | warning | deploy awaiting approval, merge blocked/timed out/skipped, account degraded/exhausted/past 90%, items that need you, token migration required | 20 s (`toast_warn_ms`) |
| 🔴 | problem | deploy failed, run failed/interrupted/blocked, merge failed, account invalid, observed deploy failed | 30 s (`toast_problem_ms`) |

The durations are plugin settings (`/plugin` → swarm2 → Configure options), in milliseconds. Hovering a toast holds it; clicking
removes it.

## `/swarm2-doctor`: what the plugin can see about itself

`/swarm2-doctor` prints one plain-text report (`hooks/doctor.ts`):

- **Header lines:** host version and surface, plugin / package / skill names and versions, service URL and profile, the status token as `set (redacted)` or `not set`, MCP server state (`connected` or `not connected (<reason>)`), mod state (commands registered, panel `open` / `open (not placed)` / `closed`, guard `on` / `off`, with `SWARM2_LOCAL_EDITS` named when it is the override), the age of the last successful feed poll (`never this session` before the first), and the age of the last acknowledged plugin report (`none this session`).
- **Poll diagnostics** (`hooks/diagnostics.ts`, kept in memory only):
  - `Poll loop:` `running (timer active)` or `not running (no timer; run /swarm2)`, and `poll in flight for N s` / `no poll in flight`.
  - `Attempts:` total attempts, consecutive failures, and how long ago the plugin loaded.
  - `Last attempt:` its age, outcome (`ok`, `final`, `transient`) and duration, each request (`/me/control`, `/me/runs/status`) as `HTTP <status> in <ms> ms`, `timeout after 20 s` or an error class (`network`, `dns`, `tls`, `timeout`, `abort`, `json_parse`, `schema`) with a short redacted message, and the token candidate used as `token #<n> (configured|stored)`: an index and a source only, never the token or any part of it.
  - `Last error:` the newest failed request among the last 20 attempts.
  - `Latency:` p50 and max over the answered requests of the last 20 attempts.
  - `Start-up:` the guard init and the token migration, each `ok`, `timeout`, `error <class>` or `running`, with its duration. Both run after the pane and the poll loop started, in parallel, each bounded to 5 s: neither can hold or stop polling.
  - `Likely cause:` the next step: no token or token rejected → `/swarm2-token`; loop not running → `/swarm2`; slow server → the latency; unreachable → network/VPN; parse or schema error → a plugin/server version mismatch (both versions shown); else `none found — the feed works`.
- **`/swarm2-doctor log`:** the last 20 attempts as a table (`ago`, `outcome`, `control`, `status`, `token`).
- **Server readiness:** `not checked (run /swarm2-doctor check)` by default. `/swarm2-doctor check` reads the public `GET <baseUrl>/readyz` once (4 s timeout, no retry) and reports `ready`, `not ready` or `unreachable`, with the HTTP status when there is one. **No credential is sent** to `/readyz`.
- **Try:** repair commands, only when something is wrong and only on a CLI, desktop or IDE host: `/mcp` (server not connected), `/swarm2-token s2s_…` (token not set), `/plugin` (commands not registered). On headless, web/mobile and unknown hosts the section is never printed.

**Unknown stays unknown.** A fact that no host API answers (for example the host application's name, or the skill's version, which the skill does not declare) or whose lookup fails is printed as `unknown`, never guessed. The token is never part of the report, only whether one is set. Any argument other than `check` or `log` prints `Usage: /swarm2-doctor [check | log]`.

Each feed request is bounded to 20 s on the client and then recorded as `timeout`. The pane's footer shows `connecting… (N s, waiting for Swarm2)` while the first poll runs, the last failure's reason (`last try: HTTP 503`, `last try: timeout after 20 s`, `last try: network error`), and `not polling: run /swarm2` when the poll timer is gone; `/swarm2` starts it again.

## Status token storage and handling

- **Where it is kept.** `/swarm2-token` writes the token to the plugin's `statusToken` option, declared `sensitive` in the manifest, which the host keeps in its secure option storage (`hooks/token-storage.ts`). The save counts only after reading it back equal; otherwise the command reports `migration_required` and you re-enter it in `/config` (a masked field). Older versions kept a plain copy in the plugin store; it is moved once and deleted only after the secure copy verifies. Tokens saved for other profiles of the same origin may still sit in the plugin store as fallbacks (`hooks/token-selection.ts`).
- **Only to its own origin.** A token is sent only to the configured `baseUrl` origin (`mayCarryToken`); a request to any other origin is refused before anything is sent. A redirect answer is returned as is and never followed, so no credential follows a redirect. A stored token saved for another origin is never a candidate.
- **A 403 is final.** Only a 401 moves on to the next candidate token (configured option, stored value of this origin and profile, then other profiles of the same origin). A 403 is never retried with another credential, and never retried at all.
- **Never logged.** The token is not logged, not shown in the pane, the toasts or the doctor report, and not part of any state key (state is keyed by origin + profile).

## Feed freshness

The pane polls the control feed every **5 s** (`POLL_MS`). Freshness is read from the time data last arrived, not the last attempt:

| State | When | Shown |
| --- | --- | --- |
| connecting | no data yet | `connecting…` |
| fresh | data arrived 30 s ago or less | `updated <time>` |
| stale | last data older than **30 s** (`STALE_MS`), failures included | `stale · updated <time>` in yellow |
| reconnecting | a transient control-feed failure (unreachable, 408, 429, 5xx) within **2 min** (`CONTROL_GRACE_MS`) of the last full feed | the last full feed with `reconnecting… (… showing data from N s ago)` |

A transient failure of a poll is retried up to 3 tries in all, pausing 1 s, then 2 s (doubling, capped at 8 s). A 401, 403 or other 4xx is final and not retried. A change of origin, profile or credential drops the shown feed and the freshness clock. Per-account usage is separately marked `stale` when its newest figure is older than 6 hours (see ACCOUNTS above). An older server without `/me/control` (404, or 403 for a status token) is asked again every 5 minutes.

## Client capability matrix

"Verified" means the cell follows from this plugin's code (`hooks/doctor.ts` surfaces: `terminal` → CLI, `desktop`, `vscode` → IDE, `mobile` → web, none → headless) or from the host types the plugin was built against; nothing was checked against a live host. Anything not shown by either is `unverified`: no host behaviour is assumed.

| Client | Commands | Panel / pane | Hooks / guard | Feed poll | Doctor repair hints | MCP tools |
| --- | --- | --- | --- | --- | --- | --- |
| Terminal CLI | registered at session start (verified in code) | unverified (the pane is registered by the plugin; its drawing per surface is unverified) | unverified (hooks and the guard are plugin code; whether this host runs them is unverified) | unverified | shown (verified: `mayRepair`) | unverified (the MCP server is declared in the Claude package; the host connection is read by the doctor) |
| Claude Desktop | unverified | unverified | unverified | unverified | shown (verified: `mayRepair`) | unverified |
| VS Code | unverified | unverified | unverified | unverified | shown (verified: `mayRepair`) | unverified |
| Headless (`-p` / SDK) | unverified | unverified | unverified | unverified | never shown (verified: no surface is `headless`) | unverified |
| Codex | none | none | none | none | none | Native `.codex-plugin/plugin.json` supplies the server and skill |
| Personal ChatGPT | none | none | none | none | none | The release ZIP supplies the server and skill. Availability depends on the account and client. |

Web/mobile hosts (surface `mobile`) get no repair hints either; the other cells for them are unverified.

## Codex / OpenAI

In Codex, add the NetConnect marketplace and install **Swarm2**. You can also use the CLI. Skip the first command if you already have this marketplace.

```sh
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add swarm2@netconnect-claude-plugins
codex mcp login swarm2
```

Complete the browser sign-in. Open a new chat and ask for `swarm_capabilities` and `swarm_projects`. The plugin supplies the server, public client `swarm2-mcp`, PKCE and scopes. You do not need a secret or a second MCP entry.

Codex checks for marketplace updates on app server startup. To refresh now, run `codex plugin marketplace upgrade netconnect-claude-plugins`. This refreshes installed plugins from that marketplace. Open a new chat to load the tools. If tools are missing, check `codex plugin list` and `codex mcp list`, then sign in again if prompted.

Codex loads `.codex-plugin/plugin.json` and the shared skill. This package runs no Claude hooks in Codex. It cannot provide the guard report required for non-owners on [plan-only projects](#plan-only-client-gate). Codex sign-in is not verified live here, and ChatGPT sign-in has only partial live evidence (one owner account, web); an installed package does not prove a working connection, stored credentials or access to any project.

### Personal ChatGPT

Use the official release's `swarm2-openai.zip` to create or update a personal plugin. Update the existing entry for each release. The build puts the descriptors from `openai/` at the ZIP root and includes the shared skill. A personal upload has its own update and sign-in process. If ChatGPT shows only **Open in desktop app**, that account has no web connection through this listing. Verify access in the client where you intend to use it.

<a id="antigravity"></a>

## Antigravity (App, `agy` CLI, IDE)

Antigravity reads `.antigravity-plugin/plugin.json`, `mcp_config.json` and its own hooks.

- **Install or update** with `agy plugin install https://github.com/Netconnect-NCY/swarm2-plugin`. Check `agy plugin list`. In the app or IDE, open **Customizations → Plugins** and select the plugin folder.
- **Sign in.** `mcp_config.json` names `https://swarm2-mcp.netconnect.ro/mcp` with the public OAuth client `swarm2-mcp` (no client secret, nothing to fill in). Authenticate through **Customizations → MCP Servers → swarm2**; the browser completes NetConnect Keycloak SSO. Sign-in requires the exact Google callback to be registered. Verify it by listing your projects after sign-in.
- **Guard.** Before `write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content` and `run_command`, `node ./scripts/agy-guard.mjs` answers allow or deny. A write into a checkout with `.swarm2/project.yaml`, or one whose git remote is a Swarm2 project, is denied with the Swarm2 message; read-only commands and repositories that are not Swarm2 projects stay usable. `SWARM2_LOCAL_EDITS=1` lifts the guard only where the control feed confirms the project's policy: a plan-only project for a non-owner, a project whose policy the feed leaves unknown, or a marked checkout without a fresh feed stays guarded.
- **Status token (optional).** Put a read-only `s2s_` status token in `SWARM2_STATUS_TOKEN`, or in the file `status-token` in the plugin data folder (`$PLUGIN_DATA`, else `~/.gemini/antigravity/plugin_data/swarm2`). With it the guard reads the control feed (cached for two minutes per conversation in that folder, never in a repository) and the session-start hook reports `client antigravity`, the plugin version and whether the guard is on. Neither script prints the token; both always answer, within seconds, even when Swarm2 is unreachable.
- **No slash commands are assumed.** `/swarm2`, `/swarm2-local`, `/swarm2-token` and the pane are Claude Code features; in Antigravity use the MCP tools and the skill.

The hook scripts are generated: `bun scripts/build-antigravity-plugin.ts` bundles `antigravity/` (which reuses `hooks/guard.ts`) into dependency-free Node ESM; `--check` verifies the committed output.

<a id="mirror"></a>

## Publishing

This plugin is published to the public catalog [Netconnect-NCY/claude-plugins](https://github.com/Netconnect-NCY/claude-plugins) at `plugins/swarm2`. It is generated from its source and copied into the catalog automatically; changes made directly in the catalog copy are overwritten.

Quota waits appear under NEEDS YOU and as a paused “waiting for quota” run, with the earliest automatic retry when known. An account's “quota cooldown” window shows when it becomes eligible again, without inventing a remaining balance. The scheduler resumes eligible work automatically; updating the credentials owner's account can permit an earlier retry. Explicit providers stay pinned and the organisation pool is used only when already enabled and authorized. The default maximum wait is 24 hours (`SWARM2_QUOTA_MAX_WAIT_SECONDS`); expiry fails with `quota_exhausted`. Quota retries keep the run's accepted portable checkpoints and handoffs; they do not transfer hidden model reasoning or guarantee a native provider session continues. Retry timing and quota attention follow run-detail visibility: the requester, the credentials owner, or a run explicitly shared within an authorized project; other members get no retry timestamp for a private run.

Code map refs are cache-only: full commit SHA or a unique cached hex prefix of at least 7 characters. Omit `ref` for the most recently built/used cached map, which may differ from the current branch head. Branch/tag names are refused. `status:not_cached` means no usable cached map exists; `status:withheld` means safety checks could not pass. Neither starts work. Maps are built at run startup; retain the returned `sha`. Queries match any of at most eight whitespace-separated terms on paths/symbol names (case-insensitive, 200 characters maximum). Map text is capped at 24 KiB, and the complete MCP result at 64 KiB; `truncated` reports omitted content.

## Contributing: versions and changelog

Do not edit version fields (`.claude-plugin`, `.codex-plugin`, `.antigravity-plugin`, `openai/plugin.json`, `PLUGIN_VERSION`) or
`CHANGELOG.md` in a change. Add one bullet in `changes/<slug>.md` instead; the publisher stamps the version and folds the
fragments into the published changelog (see `changes/README.md`).

## Pane layout

The pane body is a fixed number of rows (`bodyRows`) and is laid out against that budget, top to bottom:

1. **Header**: the environment badge with a roll-up (`2 need you · 1 running · 1 waiting for quota · 1 deploying`, or `idle`). When
   the feed is older than 30 s the header adds `⚠ stale 1m`; the warnings (local edits ON, the feed's error) follow.
2. **NEEDS YOU** (with the top blocker): never cut, whatever the budget. A link in an item wraps instead of being cut.
3. **Sections**, most important first when rows are short: MY REPOS (runs), TEAM, MY ACCOUNTS and ORG POOL, the queue, delivery
   (ship), CI, then the smaller ones (other people's runs, speed, messages, capacity). Each takes a line budget and, when it gets
   less than it wants, is cut at the end with a dim `+N more` line. With 40 rows or more a blank row separates the sections;
   sections that do not fit at all are counted in a final `+N more sections` line.
4. **Footer**, pinned at the bottom: one line per active repo (three at most, the rest counted) with its conflict mode, autopilot,
   auto-merge, merge mode and `plan_only`; then `updated HH:MM · plugin vX   ▸ legend`.

The folds work as before: CI and each repo's settings fold and unfold by pressing their line. A line that ends in a link and is too
long for the pane drops the link whole rather than showing half of it. Toasts, the status line, the 5 s poll, the 30 s stale
mark and reconnect are unchanged. Durations ("45s", "8m", "1h07", "2d03") come from one formatter and long names are cut in the
middle or at the end by shared helpers (`hooks/pane/format.ts`).

## Pane legend

The footer ends with a dim `▸ legend` toggle. Press it to expand the legend (at most 8 lines); press it again to fold it. The
state words, marks and colours are defined once, in `hooks/pane/legend.ts`, and every section asks it for a state instead of
picking a colour. With `NO_COLOR` set every colour is off and the marks and words still say the same. The colours:

- Account dot: green healthy; yellow cooling, degraded or a usage window at 80% or more; red exhausted or invalid (re-link);
  no colour when unknown.
- Usage windows: blue time to reset; yellow at 80% or more; red at 90% or more; a green check when just reset.
- Colour says what is happening: magenta (spinner) working now; yellow (`⏸` or `·`) waiting by itself; cyan (`⇶`) on its
  way to main (PR, train, merging), and headings; green (`✓`) done; red `✗` failed or `!` an owner decision is needed; dim
  for details, idle, cancelled or replaced. Every waiting line says why: files used by run X, another task, a free place,
  AI quota or your approval (only that one is red).
- Badges say what kind of task it is, in front of the task: `⚡ URGENT` (dark text on orange, the only filled badge);
  `↻ try 2/3` in blue from the second attempt in the same run (`↻ try 2` when the maximum is unknown); `↻ restarted` in blue
  for a run that continues an earlier one (only when there is no try badge). Urgent runs come first in MY REPOS and are the
  last dropped when rows are short; the queue keeps the server's order. An older server sends no badge fields: no badges.
- Env badge: PROD in the default colour, DEV green, others yellow.

### Orchestrator and AI supervisor in the pane

The pane shows two sections after the plans: ORCHESTRATOR and AI SUPERVISOR. Each shows whether the agent is working now, idle,
stopped (with the reason) or not responding, today's counts, and its three newest actions with what became of them. With several
projects there is one status line per repository. The sections are absent when the server sends no agent activity. The
"Delivery rules" line under CAPACITY & COST is the separate rule-based delivery supervisor.
