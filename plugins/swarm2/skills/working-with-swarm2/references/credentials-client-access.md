# Credentials, routing and client access

## Trigger

Connect a client, help a project owner approve a pending production deployment, recover the local-edit/client gate, manage authorized credential sharing/pool preferences, or inspect provider/model availability.

## Exclusions

Never request keys, tokens or auth files in chat; use browser intake. Do not silently change sharing, pool use, owner settings or App permissions. An override, stale metadata or detection failure never authorizes local implementation. Repository code must receive only auth-proxy placeholders, never AI secrets.

## Inputs

Intended service URL, current client capabilities/project metadata and role, provider/kind or account ID (not secrets), and explicit authorization for any sharing/contribution/preference change. Organisation membership alone gives neither work authorization nor pool consent.

## Operations

For setup use **Connect** (owner deployment approvals: **Owner approvals through MCP**); for consent and account changes use **Accounts and sharing** or **Organisation AI pool**; for provider eligibility use **Supported credentials**, **Quota weighting**, **Routing defaults** and **Routing inspection**. Guard refusals and `plan_only_client_required` are under **Recovery**.

### Connect

Swarm2 is a remote MCP server (Streamable HTTP, `https://swarm2-mcp.netconnect.ro/mcp`, pre-registered public OAuth client `swarm2-mcp`, PKCE, no client secret: NetConnect staff sign in through Keycloak realm `netconnect`; everyone else uses Swarm2's own OAuth server with **Sign in with GitHub**, which accepts the same client) that keeps a project's plan, decisions, handoffs and runs in PostgreSQL and executes coding tasks on isolated remote workers. For client setup, add that production Streamable HTTP endpoint and complete browser OAuth with the public client above. The Claude Code plugin uses `${user_config.baseUrl}/mcp`; `baseUrl` is configurable and defaults to `https://swarm2-mcp.netconnect.ro`. Use the intended service URL and confirm the connection with `swarm_capabilities` and `swarm_projects`.

Install routes differ per client; use the one for the client you are actually in (ask which client and surface when unclear):

- **Claude Code:** `/plugin marketplace add Netconnect-NCY/claude-plugins`, then `/plugin install swarm2@netconnect`; update an existing install with `/plugin update swarm2`. Authenticate through `/mcp` → `swarm2` → **Authenticate**.
- **Codex CLI:** `codex plugin marketplace add Netconnect-NCY/claude-plugins`, then install `swarm2` from that marketplace (listed as `netconnect-claude-plugins`) in the Codex Plugins directory; to update, refresh that marketplace and install the newer `swarm2` version from the same directory. The Claude Code `/plugin` commands do not exist in Codex. Alternatively add the Streamable HTTP endpoint above as a remote MCP server with the public client `swarm2-mcp` and no client secret.
- **ChatGPT and other remote MCP clients:** add the Streamable HTTP endpoint above as a custom MCP server with OAuth, public client ID `swarm2-mcp`, no client secret, authorization code + PKCE, using the host's own menus. No CLI, terminal or `/plugin` command applies. Full MCP use in ChatGPT depends on the user's plan and workspace settings.

Readiness: the Claude Code plugin is the primary tested route. Codex is not verified live end to end. ChatGPT has partial live evidence only: authenticated Swarm2 operations succeeded in ChatGPT web on one owner account; desktop, mobile, other users, other roles and other workspaces are unverified. Installing a package or adding a server does not prove that OAuth sign-in succeeded, that the account has credentials stored, or that a given project is registered and authorizes this user: confirm each with `swarm_capabilities`, `swarm_projects` and `swarm_open_project`, and report a failure as it is. A shipped catalog entry or package artifact is not an installed, authenticated or live capability on the user's client. Report only what that client currently shows: a successful `swarm_capabilities` / `swarm_projects` call and its tool list. Unknown stays unknown, live tool discovery on the user's own connection wins over this guidance, and a verified callback on one client proves nothing for another.

### Owner approvals through MCP

Live tools may lag the repository; use capability discovery (`swarm_capabilities`, the client's tool list) before naming a tool. When current discovery advertises them, a project owner who explicitly asked to approve an already-pending production deployment may use `swarm_deploy_approval_review` (`repo`, `deployment_id`; read-only; returns the exact SHA, scope and `approval_binding`) and then `swarm_deploy_approve` (the same `repo` and `deployment_id`, `approve: true`, the same `merge_sha`, the complete binding and an `idempotency_key`). The authenticated owner of that request is the approver; any change since the review refuses and needs a new review. A maintainer or an agent acting on its own initiative cannot approve, and these tools never reject, cancel or change targets.

The supported fallbacks remain: the owner's confirmation prompt (MCP elicitation) from `swarm_deploy_request` in the owner's own client, or the deployment web page with fresh login. Any answer other than approval, a timeout or an unsupported client leaves the deployment pending. `swarm_deploy_auto_prod` and `swarm_project_autopilot_set` (enable) only return a confirmation link for the human owner; auto-merge/autopilot is switched on only by that owner in the browser. Scope-changing steering still needs re-approval by an owner or maintainer at the run's `pending_approval_url`. Every membership, RBAC, consent and client-gate check applies unchanged.

### Accounts and sharing

- `swarm_project_share_accounts({ repo, enable })`: owner only, destructive. Lends the owner's AI and GitHub accounts to members' runs on that project; without a consenting owner or an eligible enabled organisation pool, a maintainer's accepted run is `blocked` (repository-access checks may reject submission earlier). Disabling sharing blocks other members' active runs using that owner's accounts. Invitations and promotions never grant consent. Never enable it for the user without their explicit request.

Credentials (each user's own vault; maintainers can use a consenting owner's accounts for runs; registering a repository needs your own GitHub token unless the organisation's GitHub App is installed on it):

- `swarm_credentials_status()`: own provider/kind metadata and top-level `use_org_pool` (default **true**); never returns secrets.
- `swarm_org_pool_usage_set({ user?: UUID, enable: boolean })`: set the caller’s preference when `user` is omitted. Self is allowed; organization admins/owners can edit **any same-org member**, including admins and owners. Ordinary members cannot edit others; cross-org edits are denied. Every accepted call audits actor, target, org and old/new values. Browser controls live on `/me/credentials` (personal, separate from sharing) and `/me/org` (members).
- Pool preference belongs to the **requester**, not the credential owner. Default on; the separate organization-wide `pool_enabled_for_runs` master switch must also be on. Off forbids selecting, decrypting or using organization pool accounts in routing, classification and dispatch. Own and authorized shared accounts remain usable; if unavailable, the exact reason is `org_pool_disabled_for_user`, even with an empty or disabled organization pool. An allowed account cooling down retains its quota wait. Existing sharing consent is unchanged. Disabling cancels active pool-backed runs; enabling does not restart them. Never change the preference without the user’s authorization.
- `swarm_credentials_link()`: one-time URL (15 minutes) to the credential page. Prefer it: the secret never enters the chat.
- `swarm_credentials_set({ provider, kind, secret, config? })` exists for direct storage, but secrets remain in chat history. Use browser intake instead; never request or send secrets in chat/tool arguments.

### Organisation AI pool

`swarm_org_credentials_status()` reports metadata and `pool_enabled_for_runs`, never secrets: one entry per account with its `id`, provider/kind, optional `label`, contributor and `can_remove` for the caller, plus the caller's `your_role` and `permissions`. A provider/kind may hold several accounts (e.g. two GLM keys); each is a separate account for quota failover, remaining-quota weighted selection and per-account concurrency. Refer to accounts by `id` (and label), not by provider/kind alone, which may be ambiguous. Never request keys, tokens or auth files in chat. Organisation scope is not available through `swarm_credentials_login_start`; use the organisation link.

**Every organisation member** may contribute their OWN AI accounts — `swarm_org_credentials_link()` for a single-use, 15-minute browser URL that adds another account (never replaces one), the add form on `/me/org/credentials`, or **Give to pool** — and may remove only accounts they added. There is no separate member opt-in setting for contributions. Owners/admins may remove any account and alone turn **pool enabled for runs** on or off. Removal happens on `/me/org/credentials` by account ID. The page/link always adds; to rotate there, add the new account then remove the old ID. Store `replaceId` replaces exactly one same-pair account, preserves its contributor/date and rotates its version ID; old mounted attempts become stale. Members may replace only their own contributed entries; owners/admins may replace any.

`swarm_org_pool_contribute({ provider, kind, label?, idempotency_key? })` (write scope) copies the caller's OWN stored personal AI credential of that pair into their current organisation's pool without retyping the secret (the browser equivalent is the **Give to pool** button on `/me/credentials`). It is strictly self-only: no user or organisation parameter exists, so never try to contribute someone else's account. GitHub and Bunnyshell credentials are refused. Always pass an `idempotency_key` so a retry does not add a second copy. The server decrypts with personal AAD and re-encrypts with organisation AAD under current-membership and credential locks; it audits `org.pool_credential_contributed` fail-closed. It returns the new entry's metadata only. The copy is independent: changing or deleting the personal credential leaves it, and removing the shared copy leaves the personal credential. Only contribute when the user explicitly asks to share that account with their organisation.

### Supported credentials

The pool accepts exactly the AI provider/kind pairs in `CREDENTIAL_OPTIONS`:

| AI credential provider | Supported kinds |
|---|---|
| `anthropic` | `api_key`, `oauth_token`, `subscription_token` |
| `openai` | `api_key`, `subscription_token` |
| `glm` | `api_key` |
| `deepseek` | `api_key` |
| `kimi` | `api_key`, `subscription_token` (Kimi Code subscription login from `kimi login`) |
| `anthropic_compatible` | `api_key` |
| `qwen` | `api_key` |
| `xai` | `api_key` |
| `gemini` | `api_key`, `subscription_token` (Google AI Pro login file `~/.gemini/oauth_creds.json`; web page only, never chat or `swarm_credentials_set`) |

The pool accepts all AI provider/kind pairs from `CREDENTIAL_OPTIONS`; other combinations are invalid. Anthropic accepts `oauth_token` as well as `subscription_token` (the latter from `claude setup-token`). OpenAI subscription intake takes the complete `~/.codex/auth.json` from `codex login`.

Qwen (Alibaba Model Studio Token Plan) is its own provider `qwen`, separate from `anthropic_compatible` (both may coexist): config `{region, model}` with a region from a fixed allowlist, default `ap-southeast-1` and `qwen3.8-max`; the API key is entered only on the credentials web page. An `anthropic_compatible` gateway requires an API key plus `config.base_url` and `config.model`, validated by the same rules as personal credentials: an HTTPS base URL resolving to public addresses and a single-token model ID (1–200 characters; no whitespace, quotes or control characters). The proxy revalidates the upstream destination at connection time. Kimi `api_key` is a Kimi Platform key from `platform.moonshot.ai` (workers call `api.moonshot.ai`); `platform.moonshot.cn` keys are not supported.

**Kimi Code subscription login.** `kimi/subscription_token` is supported for personal accounts and the organisation pool (including **Give to pool**). The user creates it in their own terminal with Kimi Code 2.3.3 in a dedicated `KIMI_CODE_HOME` (never their everyday `~/.kimi-code`), runs `kimi login`, chooses the region (`mainland-cn` or `global`) and runs the export helper shown on the credentials page; the exported JSON goes only into the page's secure field, never into chat. Legacy `~/.kimi` files are not the 2.3.3 format; do not paste them, re-login with 2.3.3. Start with `swarm_credentials_login_start({ provider: "kimi_code", scope: "me" })` or `swarm_credentials_link()`. `swarm_credentials_set` accepts the pair too, but the login then stays in chat history, so do not use it. After intake Swarm2 refreshes the login itself; the user must not run the CLI with the exported login again.

`github` and `bunnyshell` are excluded from the AI pool. Existing `github_app` rows in `organization_credentials` remain controller-only and separate from AI pool status, management and worker loading; expanding AI support must not alter those rows or expose their secrets. Organisation Bunnyshell secrets also remain a separate controller-only facility.

The organisation-wide pool switch is disabled by default. Credential presence, organisation membership, invitations and promotions grant neither pool consent nor new work authorisation. Keep existing project owner/maintainer rights and owner-sharing consent; select eligible owner accounts before an already enabled, authorised organisation pool, including quota failover. `claude` uses `anthropic`, `codex` uses `openai`, and the other providers use their matching pool credentials; `auto` follows existing routing eligibility. Explicit providers remain pinned; cooldowns, `waiting_quota`, retry timing and the existing wait cap are unchanged. Never silently enable sharing or the pool, or bypass a quota wait.

Pool management retains current RBAC, signed browser sessions, fresh sign-in for storage, same-origin/CSRF protections, single-use nonces, organisation locks and current-membership checks. AI secrets stay in the auth proxy; repository code receives placeholders. Status, logs and events must not reveal secrets or the gateway URL.

### Quota weighting

Same-provider accounts within the selected source/model/billing tier are weighted by remaining current-window quota. The remaining fraction is one minus the larger of provider-reported usage and recorded window tokens divided by measured exhausted-window capacity. Unknown capacity has neutral weight 0.5; weight is proportional at or above 10% remaining and tapers cubically below it (minimum 0.001 for non-exhausted accounts). Exhausted, cooling, invalid/unavailable and concurrency-full pool accounts are excluded. A known reset makes the old reading stale and eligible again. A 90%-versus-20% remaining pair receives about 82% versus 18% of seeded draws over many jobs, not a guarantee for a small batch. Each distinct account ID enters once; catalog duplicates do not multiply weight. Per-account capacity leases and configured concurrency limits apply to personal/shared and pool accounts; organization limits still apply. Owner accounts retain priority over pool accounts. The cubic weight is `max(0.001, 0.10 * (r / 0.10)^3)` for `0 < r < 0.10`; exhausted accounts have weight zero. Window weighting requires an exact subscription link and a configured window (known exhaustion stops still exclude accounts); unlinked accounts stay neutral.

### Routing defaults

**Routing defaults (provider `auto`).** Every organisation starts with a versioned default model catalog (rows marked `default`, editable at `/me/org/routing`; owner edits are never overwritten). Each queued run is classified once, d1–d5, before it is claimed: by a cheap model call when an authorized API key of the run's own credential source exists (eligible Anthropic/OpenAI API keys only; GLM Coding Plan keys and opaque subscription logins use the heuristic, never a standalone HTTP API), otherwise by a local, no-key heuristic (documentation-only scope is easy; a whole-repository refactor is d5). Classification source is `model`, `heuristic` or `fallback` (`fallback`/d3 only after a model error, timeout or invalid output). A run is never claimed before it has a classification: at most ten runs are classified per scheduler tick, the rest wait for the next tick. Policy: d1–d2 prefer GLM (`glm-5.3`/`glm-5.3-flash`), else a lighter Sonnet/Sol tier at medium effort; d3 is cheapest eligible; d4–d5 pick the frontier band at high effort (whole-repository refactors → `claude-opus-5-5` high when eligible; unknown context cannot fall through to legacy defaults). Catalog subscription support is metadata, not proof of account entitlement. Subscriptions are preferred over API at equal expected cost; same-tier accounts are drawn by remaining-quota weight, within configured per-account concurrency leases. Failures and verifier rejections only cascade upward (more effort, then a higher-capability model). Overrides: an explicit `provider` pins the provider (and still applies the difficulty/effort policy inside it); explicit `model`/`effort` are respected over the policy; gateways (`anthropic_compatible`) match only their validated configured model.

### Routing inspection

**Reading the decision.** `swarm_run_get` returns `routing` (null before the first decision): `difficulty`, `classification_source`, requested `provider`/`model`/`effort`, `why` (policy and reason codes) and up to four bounded `reasons`. These are what the router *requested*; `latest_attempt.model` is the model the worker observed. The control pane and `/me/control-panel` show the same line per run; classification reasons are hidden from teammates who cannot see the run's goal and dropped if they cannot be redacted. Free text is redacted before truncation; after mounted credentials are released, raw history model/reasons are withheld. Heuristic reasons require the fixed server allowlist. Malformed history yields no routing summary. Raw candidates and account references are never exposed. Old servers omit `routing`; treat it as optional.

**Seeing the routing table (read before you ask for a specific model).** `swarm_routing_table({repo?})` shows every catalog model with `codingPower`, `tier`, `priceClass` and, per source (own subscription, pool subscription, own API key, pool API key), the state `ok`, `cooling` (until), `reserved` (weekly reserve: used % and reserve %, until = the weekly reset), `exhausted` or `missing`; `reachable` means the router could use it for you now. Call it when a run waits in `waiting_quota`, before pinning a provider/model, or when the human asks what is available. `swarm_routing_explain({repo, difficulty 1-5})` previews, without creating a run, which model and account the router would choose for that difficulty and why each candidate was skipped (stable reasons such as `account_cooling`, `weekly_reserve`, `not_chosen_higher_cost`; `weekly_reserve` = a subscription account kept free for its owner once its weekly usage reaches 100 minus its reserve %, default 2; a run whose every account is reserved waits in `waiting_quota` until the weekly reset); `swarm_run_get` carries the same for a real run as `routing_explanation`. Accounts show as labels only (yours by type, the pool as `pool`). The default source preference is own subscription → pool subscription → own API key → pool API key, but the router really tries all your own accounts first and the pool only when none of them yields a choice, then ranks by difficulty policy, effort fit, capability and expected cost; a subscription without a usage measurement ranks after priced API keys. Trust the explain output over the default order. If the human says their account was reset early, call `swarm_credentials_recheck({scope:'me'})` (`scope:'org'` for pool accounts, owners/admins only): it asks the provider's status endpoint now (only accounts that have one: today Kimi Code, Gemini and Claude (Anthropic) subscription logins and GLM API keys; others report `skipped_no_status_endpoint`), ends the cooldown on a confirmed reset, and is limited to one check per account per minimum interval (10 minutes by default; the tool description states the configured one) and refused with `conflict` when the server disables re-checks. Never paste secrets into any of these.

### xAI (Grok)

- Key: an xAI API key from [console.x.ai](https://console.x.ai/) → API Keys (inference key; billed per token). Personal: `swarm_credentials_login_start({provider:"xai",scope:"me"})` and give the human the browser link; the form offers only *xAI API key*. Organisation: any member contributes *xAI API key* (`swarm_org_credentials_link()` or **Give to pool**), as for every pool provider; runs use it only while **pool enabled for runs** is on. Only `api_key` is accepted for xai; never take the key in chat.
- Run: `provider:"xai"`; default model `grok-4.7`. Allowed: `grok-4.7` (effort `low|medium|high|xhigh`), `grok-4.3` (`none|low|medium|high`), `grok-build-0.1` (no effort); omit effort for the provider default. Any other model/effort is refused with `invalid_input`. `auto` uses calibrated cost/capability routing; legacy fallback orders xai last, with retries preferring a different provider.
- Prices and model facts come from official xAI pages (USD per million tokens; all tokens of a request cost 2x once its prompt reaches 200k tokens). Routing uses the long-context tier because task estimates do not bound request size. Catalog capability stays null until an owner calibrates it; no Grok performance has been measured.
- Runtime: Codex adapter against the xAI Responses API through the auth proxy, which injects only the selected key. A 429 cools that key and fails over owner-first to the enabled pool or waits; 401/403 are not quota. No live/paid xAI probe has been run, so do not claim live acceptance, latency or quality.

## Completion

Confirm connection with `swarm_capabilities` and `swarm_projects`. Report credential metadata and observed routing only; never disclose secrets or gateway URLs. Status reads do not probe providers, repair credentials or authorize fallback spending. Keep sharing consent, requester preference and the organisation pool switch distinct.

## Recovery

### Local-edit guard

The Claude Code plugin enforces the remote-implementation rule. In a checkout where any remote (any name, fetch or push URL) matches one of your Swarm2 projects in the fresh cached project list, or that has `.swarm2/project.yaml` at its root, it refuses Edit, Write, MultiEdit, NotebookEdit, and Bash commands that write into the repository or commit/push, with: "This repo is worked on through Swarm2 — submit a job (swarm_task_submit) or send a plan (swarm_plan_propose) instead". Reads, searches, tests, `gh pr view/diff/review`, writes outside the repository (`/tmp`, `~/.claude`, plan files) and every Swarm2 MCP call are never blocked. If the person explicitly wants a local edit and the plan-only restrictions below permit it, they can run `/swarm2-local on` for this session; it is recorded in an audit log and shown in the pane as "local edits ON". `/swarm2-local off` turns the guard back on. Never ask for the override to get around a refusal: submit a job or send a plan. This is a safety net: it reads commands statically, so other tools and unrecognised command forms can bypass it; the rule itself still applies. Each override is also reported to Swarm2 as an audit event (best-effort; a failed report never blocks it).

Remote matching is case-insensitive for `owner/repo` and supports `github.com`, `www.github.com` and `ssh.github.com`, including HTTPS, git and SSH URL forms. SSH aliases are resolved with `ssh -G`: a supported GitHub hostname matches normally, a resolved non-GitHub hostname does not, and a failed or timed-out lookup conservatively matches the remote's `owner/repo` path against the project list. The list expires after seven days; a missing or stale list cannot establish a remote match. When a fresh, nonempty project list is available and Git lookup succeeds, an unmatched GitHub-like remote warns but permits local edits unless the checkout marker independently guards it.

Fallback is conditional. Git lookup errors fail open outside a checkout with `.swarm2/project.yaml`; the marker keeps that checkout guarded even when Git or the project store fails. After an unexpected guard error, the fallback denies writes when it can identify the marker or a remote matching a fresh cached plan-only project the viewer does not own; otherwise it fails open. This error fallback compares SSH alias paths without resolving their hosts, so an alias path matching such a plan-only project is conservatively denied. A plan-only project elsewhere in the cache does not block an unrelated checkout. None of these detection limits authorizes local implementation.

Both `/swarm2-local on` and `SWARM2_LOCAL_EDITS=1` are refused for plan-only non-owners (including an unknown role). An override enabled elsewhere in the session cannot lift that restriction. For a marked checkout whose project cannot be identified, overrides are also refused while plan-only status is unknown: the list is missing/stale, or no remote matches and fresh metadata does not rule out a plan-only project the viewer does not own. Refresh the control feed with the status token configured via `/swarm2-token` (or call `swarm_projects`) and check `git remote -v`; repo names alone without project metadata do not rule plan-only out. A fresh list with metadata for every project and no plan-only non-owner restriction can rule it out even for an unmatched marked checkout. Refused overrides are audited too; do not use an override or a detection failure to evade the rule.

### Plan-only client gate

On a project with `plan_only` on, non-owners only plan: `swarm_task_submit` / `swarm_task_draft` answer `plan_only_project` (send the plan with `swarm_plan_propose`). Passing the client gate never changes that restriction. Project owners are exempt from the client gate.

For project-acting calls by a non-owner, the server accepts two paths:

- **Local CLI clients:** Claude Code or Codex with the Swarm2 plugin installed and up to date must keep the local-edit guard on and provide a fresh plugin report.
- **Supported remote chat connectors, including ChatGPT:** no local plugin report is required. The server must recognize the client identity carried by the current request. The host manages the session/client-identity binding established during MCP initialization; an earlier connection by the same user does not grant this pass.

On `plan_only_client_required`, do not retry and do not try to work around it. Inspect the returned `reason` and client details, then recover the actual client:

- **Claude Code:** give these exact install/update commands:

```
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install swarm2@netconnect
/plugin update swarm2
```

Keep the guard on (no `/swarm2-local on`, no `SWARM2_LOCAL_EDITS`), set the plugin's status token with `/swarm2-token` or its `statusToken` setting (the user creates it in the browser at `/me/status-tokens`; without a token the plugin never reports), wait up to a minute for the first report, then retry once. Never request the token in chat.

- **Codex CLI:** run `codex plugin marketplace add Netconnect-NCY/claude-plugins` in a terminal, then install or update `swarm2` from the Codex Plugins directory; the Claude Code `/plugin` commands above do not apply. The gate accepts Codex only with a fresh report from a Codex plugin build that sends one (minimum plugin version 0.5.1) with its guard on. The Claude Code hooks in this package do not run in Codex, so this package alone sends no report there; if the refusal stays (for example reason `no_report`), report the exact reason rather than retrying. Never request the token in chat.

- **Antigravity (App, `agy` CLI, IDE):** install or update the swarm2 Antigravity plugin, keep its guard on (no `SWARM2_LOCAL_EDITS`), and let its session-start hook send the plugin report (client `antigravity`), which needs the user's status token in `SWARM2_STATUS_TOKEN` or the plugin data folder. Whether the server accepts that report for the gate is not confirmed; if the refusal stays, report its exact reason. Do not assume slash commands exist there. Never request the token in chat.

- **Remote ChatGPT/Claude connector:** use the host's normal reconnect flow to establish a fresh MCP connection, then check the gate once. If it remains refused, report the exact safe error reason for operator diagnosis of the connector identity and current-request binding. Do not prescribe CLI installation to a remote chat user. Do not forge `clientInfo`, copy/replay session tokens, or change the accepted-client configuration to evade a refusal; any operator configuration change requires separate authorization and evidence.

`swarm_capabilities`, `swarm_projects`, `swarm_open_project` and `swarm_credentials_status` remain available for orientation and expose a `client_gate` notice when applicable. These reads do not lift a refusal. An installed skill or package alone proves neither an authenticated MCP connection nor ChatGPT web compatibility.

For invalid credentials and private diagnostic evidence use [monitoring and recovery](monitoring-recovery.md#recovery). For GitHub identity failures use [review and publication](review-publication.md#recovery).
