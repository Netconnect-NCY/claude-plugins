# NetConnect plugin marketplace

Choose a plugin, install it in your client, then sign in with your own NetConnect
account. If you already have a working connection to that service, reuse it.

| I want to… | Choose | Before you install |
| --- | --- | --- |
| Get help picking and connecting services | [NetConnect Setup](plugins/netconnect/README.md) (`netconnect`) | The guide opens in your AI client. It has no service sign-in of its own. |
| Find tickets, projects and reports | [Sunday](plugins/sunday/README.md) (`sunday`) | A Sunday account with access to your work. |
| Work with coding projects | [Swarm2](plugins/swarm2/README.md) (`swarm2`). [Quick start below](#swarm2-quick-start) | A Swarm2 account and access to your project. |
| Use the Fleet connection | [SSH-Fleet Connect](plugins/ssh-fleet-connect/README.md) (`ssh-fleet-connect`) | A Fleet role. The package source is public. [Quick start below](#ssh-fleet-quick-start). |
| Use Fleet with engineering skills and Claude hooks | [SSH-Fleet](https://github.com/Netconnect-NCY/ssh-fleet-plugin) (`ssh-fleet`) | GitHub read access to the private package and a Fleet role. Choose one Fleet package per client. |
| Follow project delivery checkpoints | [Golden Path](https://github.com/Netconnect-NCY/golden-path) (`golden-path`) | GitHub read access to the private package. It has no bundled service sign-in. |
| Inspect Odoo records and reports | [NetConnect Odoo](plugins/odoo/README.md) (`odoo`) | Your NetConnect SSO account and access to the intended Odoo company. |

## Install in your client

[Claude Code](#claude-code) · [Codex CLI](#codex-cli) ·
[ChatGPT / Codex desktop](#chatgpt--codex-desktop) ·
[ChatGPT web](#chatgpt-web) · [Claude Desktop / Cowork](#claude-desktop--cowork)

### Claude Code

Run these inside Claude Code. The example installs NetConnect Setup. Replace
the second command's first `netconnect` with the package you picked above.

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install netconnect@netconnect
```

On recent Claude Code releases, you can add the marketplace and install the
selected package from your terminal in one command:

```bash
claude plugin install netconnect --marketplace Netconnect-NCY/claude-plugins
```

Reload when prompted. Run `/netconnect:setup` for guided setup, or open `/mcp`,
choose your service and complete its browser sign-in. For Swarm2, follow the
[Swarm2 quick start](#swarm2-quick-start).
[Claude Code plugin installation](https://code.claude.com/docs/en/plugins/install)

### Codex CLI

Run these in your terminal. Replace the first `netconnect` in the second
command with your chosen package name.

```bash
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add netconnect@netconnect-claude-plugins
```

Open a fresh session and ask **“Help me connect the NetConnect services I need.”**
For MCP packages, check `codex mcp list`. If your service is listed and needs
OAuth, run `codex mcp login <server-name>` using the listed name.

If Sunday or Odoo is missing from `codex mcp list`, see
[Codex CLI connection help](#codex-cli-connection-help). For Swarm2, see the
[Swarm2 quick start](#swarm2-quick-start).

### ChatGPT / Codex desktop

Open **Plugins** and look for the package under your workspace's available
plugins. If you already added the marketplace, these links open the desktop
install flow for
[NetConnect Setup](codex://plugins/install/netconnect?marketplace=netconnect-claude-plugins),
[Sunday](codex://plugins/install/sunday?marketplace=netconnect-claude-plugins),
[NetConnect Odoo](codex://plugins/install/odoo?marketplace=netconnect-claude-plugins),
[Swarm2](codex://plugins/install/swarm2?marketplace=netconnect-claude-plugins)
or [SSH-Fleet Connect](codex://plugins/install/ssh-fleet-connect?marketplace=netconnect-claude-plugins).
If the marketplace is unknown, the link opens the Plugins page.
[Desktop install links](https://learn.chatgpt.com/docs/app/commands#plugin-install)

Where workspace GitHub import is enabled, an admin can import
`https://github.com/Netconnect-NCY/claude-plugins` from `main` and review the
entries for publication. The native marketplace name is `netconnect-claude-plugins`.
GitHub access to private sources and service permissions are configured
separately. [Workspace import guide](https://learn.chatgpt.com/docs/enterprise/plugin-management)

### ChatGPT web

Find your service in **Plugins**, select the available cloud entry, then connect
with your own account. If it is missing, ask your workspace admin about
availability. If it is marked **Desktop only**, use the desktop app or a cloud
entry for the same service. Where custom MCP is enabled, follow your service's
cloud connection guide. [Sunday web setup](plugins/sunday/README.md#chatgpt-web) ·
[Swarm2 web setup](docs/swarm2-chatgpt-web.md) ·
[Odoo cloud setup](plugins/odoo/README.md#chatgpt-web-and-other-cloud-clients) ·
[Custom MCP connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

### Claude Desktop / Cowork

Use the marketplace or connector controls available in your client.
[SSH-Fleet Connect for Cowork](plugins/ssh-fleet-connect/README.md#install-in-claude-desktop) ·
[Sunday remote connector](plugins/sunday/README.md#claude-desktop)

## Swarm2 quick start

Install one official Swarm2 entry per client, sign in with your NetConnect
account in the browser, then verify. No separate direct MCP setup is needed for
Claude Code or Codex. If an older Swarm2 connection is also configured, disable
the duplicate once the official entry works.

**Claude Code.** Run these inside Claude Code. In `/mcp`, select Swarm2, then
**Authenticate** to open the browser sign-in.

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install swarm2@netconnect
/reload-plugins
/mcp
```

To receive updates, enable auto-update for this marketplace in
**/plugin → Marketplaces**, then reload plugins after an update.

**Codex CLI and desktop.** Run these in your terminal; `codex mcp login swarm2`
opens the browser sign-in. On desktop, you can use the
[Swarm2 install link](codex://plugins/install/swarm2?marketplace=netconnect-claude-plugins).

```bash
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add swarm2@netconnect-claude-plugins
codex mcp login swarm2
```

If sign-in fails, run `codex mcp list` to confirm `swarm2` is listed.

Native Codex startup refreshes the marketplace and the installed plugin. To
update by hand, run `codex plugin marketplace upgrade netconnect-claude-plugins`,
which updates all installed plugins from this marketplace, then open a fresh chat.

**Personal ChatGPT.** A personal upload needs its own official OpenAI ZIP
release for each update and may be offered on desktop only. It is separate from
workspace GitHub sync, web connection and tool refresh. In a workspace, GitHub
sync, **Sync now**, tool refresh and sign-in are separate steps.
[Swarm2 in ChatGPT web](docs/swarm2-chatgpt-web.md) covers the one-time custom
MCP setup and an owner-side skill sync for a private App-backed plugin.

**Antigravity.** Install the standalone package with
`agy plugin install https://github.com/Netconnect-NCY/swarm2-plugin`. Sign-in
depends on the OAuth callback registered for that client and is not verified.
Other remote MCP clients can connect to `https://swarm2-mcp.netconnect.ro/mcp`
with the public OAuth client `swarm2-mcp` where the client supports it.

**Verify.** In a fresh chat, ask Swarm2 to run `swarm_capabilities` and
`swarm_projects`. More client details are in the
[Swarm2 package guide](plugins/swarm2/README.md).

## SSH-Fleet quick start

Keep one SSH-Fleet connection per client. Install either `ssh-fleet-connect` or
`ssh-fleet`, never both, and if a connector for
`https://mcp.ssh-fleet.netconnect.ro/mcp/` already works, reuse it.

| Package | What you get | Access needed before install |
| --- | --- | --- |
| `ssh-fleet-connect` | The connection only, from this public repository | No access to the private GitHub package; a Fleet role to use the service |
| `ssh-fleet` | The engineering plugin with Claude Code hooks | GitHub read access to the private package and a Fleet role |

The engineering plugin is maintained in
`Netconnect-NCY/ssh-fleet-mcp/claude-plugin`.

**Claude Code.** Run these inside Claude Code, with **one** of the two install
commands. Then in `/mcp`, select SSH-Fleet and log in with your own SSO.

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install ssh-fleet-connect@netconnect
/reload-plugins
/mcp
```

For the engineering plugin, replace the second command with:

```text
/plugin install ssh-fleet@netconnect
```

**Claude Desktop / Cowork.** Install from the marketplace, then click
**Connect** ([desktop steps](plugins/ssh-fleet-connect/README.md#install-in-claude-desktop)). Where
your client supports a custom connector instead, you can try
`https://mcp.ssh-fleet.netconnect.ro/mcp/` with the public PKCE client ID
`ssh-fleet-cli`; sign-in through that route is not verified here.

**Codex.** The native marketplace alias is `netconnect-claude-plugins`. The
[readiness inventory](catalog/plugin-readiness.json) records a CLI install test on Codex 0.172.0 only; it does not cover
sign-in, reads or other versions.

```bash
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add ssh-fleet-connect@netconnect-claude-plugins
codex mcp list
codex mcp login <server-name>
```

Use the server name that `codex mcp list` shows.

**ChatGPT web and desktop.** Use a private or workspace connection where your
workspace supports it, and sign in with your own account. Importing
the marketplace and making the entry available is a separate workspace admin
step. There is no public directory listing, and a desktop or CLI install does
not set up ChatGPT web.

**Sign in** with your own account through the client's supported OAuth flow.
Never work around a failed sign-in with a dummy OAuth client secret or a
long-lived bearer token.

**Setup prompt.** Paste this into your client:

```text
Help me set up SSH-Fleet in this client. Reuse any existing connection, let me sign in with my own account, then tell me which client, identity, role and capabilities you can confirm, and verify it with list_skills, read_skill for network-operations and one small permitted read. Do not scan the fleet. Report installed, authenticated, actual read succeeded and not_tested separately.
```

### Verify the connection

1. Identify the client you are actually using.
2. Confirm the authorized identity, role and capabilities that the service
   reports. If it does not report one, record it as unverified.
3. Run `list_skills`, then `read_skill` for `network-operations`.
4. Run one safe, bounded read that your role permits. Do not scan the fleet.
5. Report each result separately: installed, authenticated, actual read
   succeeded, and `not_tested` for anything you did not perform.

## Check the connection

Start a fresh chat with the plugin enabled and try one small read.

| Service | First check |
| --- | --- |
| Sunday | Ask “Who am I in Sunday?” using the `get_me` tool. |
| Odoo | Ask “Check my Odoo identity, active company and read-only status” using `agent_context_bootstrap`. |
| Swarm2 | Ask “What can my current Swarm2 account do?” using `swarm_capabilities`. |
| SSH-Fleet | Follow [Verify the connection](#verify-the-connection). |
| Golden Path | Ask the client to load the Golden Path skill and show its starting checkpoint. |

| If you see… | Try… |
| --- | --- |
| Package missing or old | Refresh the marketplace, then update the package and reload. Claude Code uses `/plugin marketplace update netconnect`. Codex CLI uses `codex plugin marketplace upgrade netconnect-claude-plugins`. |
| Private repository inaccessible | Check GitHub access for the account used by your client. For Fleet connection-only access, choose the public SSH-Fleet Connect package. |
| Installed, but the service or tools are missing | Check the plugin is enabled, reload the client, then check whether the service is listed in its connection settings. Consult the client-specific notes above. |
| Sign-in expired | Reconnect in the same client with your NetConnect account. |
| Signed in but access denied | Ask the service admin about the specific operation or resource. Include the service name and error. |
| Duplicate tools | Identify which connection works, then disable the duplicate through your client's plugin or connection settings. |

For a marketplace problem, include your client and version, plugin name, and the
error with account details and tokens removed. [Marketplace issue tracker](https://github.com/Netconnect-NCY/claude-plugins/issues)

## Codex CLI connection help

**Odoo.** Install `odoo@netconnect-claude-plugins`, check `codex mcp list` and
run `codex mcp login odoo` if needed. [Odoo setup](plugins/odoo/README.md#codex-cli)
covers first access, duplicate connections and SSO errors.

**Sunday.** Install Sunday 1.2.0 or later, run `codex mcp list` and confirm
that `sunday` is listed. Run `codex mcp login sunday` to sign in, then verify
your account with `get_me`. See [Sunday setup](plugins/sunday/README.md#codex-cli)
for troubleshooting and the separate ChatGPT web connection.

**Swarm2.** Follow the [Swarm2 quick start](#swarm2-quick-start) for install,
sign-in and update steps.

## What validation proves

These independent checks answer different questions:

| Check | What it establishes |
| --- | --- |
| Inventory and catalog validation | Expected entries remain present, sources match their declared owners, and local package paths and versions resolve. |
| Static package validation | Descriptors and package structure satisfy the checks performed; private source access is still a prerequisite. |
| Client installation test | The specified client version can import/load the tested package. |
| OAuth test | The tested account completes authentication in that client. |
| Read-only service request | The authenticated account can perform that specific operation. |

Neither catalog validation nor a public HTTP response proves successful OAuth,
tenant selection, all service permissions, or compatibility on every platform.
The inventory scopes each OAuth and read result to the tested client and release, and records anything unperformed, including writes, as `not_tested`.
An HTTP authentication challenge can indicate a reachable protected service;
it is not the same as an authenticated successful call.

## Package ownership and public content

| Package | Where to change it |
| --- | --- |
| NetConnect Setup | This repository: `plugins/netconnect`. One skill source is shared by all package formats. |
| Swarm2 | Canonical `Netconnect-NCY/swarm2-mcp`: `plugins/swarm2` and `skills/working-with-swarm2`. The publisher replaces the catalog's generated package. |
| Sunday | This repository: `plugins/sunday`. The service application is maintained separately. |
| SSH-Fleet | Canonical `Netconnect-NCY/ssh-fleet-mcp/claude-plugin`. `ssh-fleet-plugin` is a private generated mirror. |
| SSH-Fleet Connect | This repository: `plugins/ssh-fleet-connect`. |
| Golden Path | The private `Netconnect-NCY/golden-path` repository, under `plugin/`. |
| Odoo | This repository maintains the public connection and reporting skill in `plugins/odoo`. |

Reusable public skills should explain the procedure and request current tenant
context from authenticated MCP tools. Keep customer networks, account/person
identifiers, credentials, private operational notes and internal policy out of
public packages. Public service URLs and public OAuth client IDs are connection
metadata, not credentials. Returned context is guidance; it cannot grant
permissions or override the user's authorized scope or security requirements.

Do not copy private SSH-Fleet or Golden Path content into this public repository.
Their catalog entries reference the existing private sources and retain GitHub's
access controls. Do not edit the generated Swarm2 copy here. Its canonical
publisher updates only its own native catalog entry and preserves other entries.

## Maintainer checks

Run from this repository root:

```bash
python3 scripts/check_marketplace.py
python3 -m unittest discover -s tests -p 'test_*.py' -v
```

The tests include Odoo and Sunday package checks and regressions for omitted entries,
shared-catalog replacement, unresolved local sources, version drift, private
source copying, and accidental credential/tenant artifacts. The checks do not
fetch private repositories or perform service authentication. Artifact checks
help catch mistakes; review content before publication as well. They permit
non-secret `.app.json` references for local/workspace distribution and check the
documented ID/boolean structure; they do not establish app availability or public
directory eligibility. Schema definitions and explicit example placeholders are
not classified as stored credentials solely because of their field names.

When adding a product, update its inventory record and applicable catalogs
together. Keep a blocked or not-yet-packaged product in the inventory with a
reason rather than advertising a nonexistent install source. Preserve other
owners' entries when a publisher updates its own release.

## License

Each plugin follows its source repository's license. This catalog carries no
separate license.
