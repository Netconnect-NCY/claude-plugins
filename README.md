# NetConnect plugin marketplace

Choose a plugin, install it in your client, then sign in with your own NetConnect
account. If you already have a working connection to that service, reuse it.

| I want to… | Choose | Before you install |
| --- | --- | --- |
| Get help picking and connecting services | [NetConnect Setup](plugins/netconnect/README.md) (`netconnect`) | The guide opens in your AI client. It has no service sign-in of its own. |
| Find tickets, projects and reports | [Sunday](plugins/sunday/README.md) (`sunday`) | A Sunday account with access to your work. |
| Work with coding projects | [Swarm2](#swarm2-quick-start) (`swarm2`) · [package guide](plugins/swarm2/README.md) | A Swarm2 account and access to your project. |
| Use the Fleet connection | [SSH-Fleet Connect](plugins/ssh-fleet-connect/README.md) (`ssh-fleet-connect`) | A Fleet role. The package source is public. |
| Use Fleet with engineering skills and Claude hooks | [SSH-Fleet](https://github.com/Netconnect-NCY/ssh-fleet-plugin) (`ssh-fleet`) | GitHub read access to the private package and a Fleet role. Choose one Fleet package per client. |
| Follow project delivery checkpoints | [Golden Path](https://github.com/Netconnect-NCY/golden-path) (`golden-path`) | GitHub read access to the private package. It has no bundled service sign-in. |
| Work in Odoo | An existing Odoo connection, where available | A generic marketplace package is pending. Ask your workspace admin which Odoo connection is available to you. |

## Install in your client

[Claude Code](#claude-code) · [Codex CLI](#codex-cli) ·
[ChatGPT / Codex desktop](#chatgpt--codex-desktop) ·
[ChatGPT web](#chatgpt-web) · [Claude Desktop / Cowork](#claude-desktop--cowork) ·
[Swarm2 quick start](#swarm2-quick-start)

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
[Swarm2 quick start](#swarm2-quick-start); its
[package guide](plugins/swarm2/README.md) covers the optional pane token.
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

If Swarm2 is missing from `codex mcp list`, see the
[Swarm2 quick start](#swarm2-quick-start). If Sunday is missing, see
[Codex CLI connection help](#codex-cli-connection-help).

### ChatGPT / Codex desktop

Open **Plugins** and look for the package under your workspace's available
plugins. If you already added the marketplace, these links open the desktop
install flow for
[NetConnect Setup](codex://plugins/install/netconnect?marketplace=netconnect-claude-plugins),
[Sunday](codex://plugins/install/sunday?marketplace=netconnect-claude-plugins),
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
[Custom MCP connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

### Claude Desktop / Cowork

Use the marketplace or connector controls available in your client.
[SSH-Fleet Connect for Cowork](plugins/ssh-fleet-connect/README.md#install-in-claude-desktop) ·
[Sunday remote connector](plugins/sunday/README.md#claude-desktop)

## Swarm2 quick start

- Sources: canonical `Netconnect-NCY/swarm2-mcp`, public catalog
  `Netconnect-NCY/claude-plugins`, Antigravity-only generated mirror
  `Netconnect-NCY/swarm2-plugin`. [Package guide](plugins/swarm2/README.md)
- A listed or installed package is not working access. Working access means you
  signed in with your own account and an authenticated read succeeds.
- Keep an existing private Swarm2 copy or connection until the official one
  works, then disable the duplicate so only one registration is active.

**Authenticated read** (fresh chat): ask “What can my current Swarm2 account do?”
(`swarm_capabilities`), then “List my Swarm2 projects.” (`swarm_projects`).

**Claude Code.** Install, sign in via `/mcp` → `swarm2` (`plugin:swarm2:swarm2`)
→ **Authenticate** (NetConnect Keycloak browser sign-in), then run the read.

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install swarm2@netconnect
```

Updates: third-party marketplaces have auto-update off by default. Opt in via
`/plugin` → **Marketplaces** → `netconnect` → **Enable auto-update**. Manually:
`/plugin marketplace update netconnect`, then `/plugin update swarm2@netconnect`
(terminal: `claude plugin update swarm2@netconnect`). Run `/reload-plugins` after updates.

**Codex CLI.** Install, find `swarm2` in `codex mcp list`, sign in, then run the read.

```bash
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add swarm2@netconnect-claude-plugins
codex mcp list
codex mcp login swarm2
```

Updates: `codex plugin marketplace upgrade netconnect-claude-plugins` updates the
Git catalog and can refresh installed packages from this marketplace (tested on
Codex CLI 0.172.0, desktop 0.174.0-alpha.17 and daemon 0.174.0 with a two-version
Git fixture; no reinstall was needed). Then verify the installed version and open
a fresh chat. Native Codex app-server startup can also refresh configured Git
marketplaces in the background when startup tasks run, with no guaranteed timing
([`rust-v0.172.0`](https://github.com/openai/codex/tree/rust-v0.172.0) `core-plugins/src/manager.rs`,
`maybe_start_plugin_startup_tasks_for_config`).

**Known issue: Swarm2 0.6.280 in Codex.** Both tested Codex versions rejected the
package's `mcp.json` extensions: the skill loaded, but no MCP server was
registered (on Codex CLI 0.172.0, `swarm2` was absent from `codex mcp list`).
Keep any existing working Swarm2 connection meanwhile, and recheck after
updating to a newer release.

**ChatGPT / Codex desktop.** Install with the
[desktop install link](codex://plugins/install/swarm2?marketplace=netconnect-claude-plugins)
or from **Plugins**, sign in with your own account, then run the authenticated
read. Update with the same marketplace upgrade, verify the installed version and
open a fresh chat; see the 0.6.280 known issue above. Where an admin enabled
workspace GitHub import of `https://github.com/Netconnect-NCY/claude-plugins`
(`main`), catalog updates reach the workspace through that import. That catalog sync is
separate from tool refresh (a fresh chat after updating) and from sign-in (each
user signs in with their own account). **Desktop only** entries need the desktop
app. Standalone personal uploads do not follow the catalog; update them per release.
[Plugin management](https://learn.chatgpt.com/docs/enterprise/plugin-management) ·
[Desktop install links](https://learn.chatgpt.com/docs/app/commands#plugin-install)

**ChatGPT web.** Use a web-compatible official cloud package or connected app
where your workspace offers one, or, where custom MCP is enabled, connect
`https://swarm2-mcp.netconnect.ro/mcp`. Sign in with your own account, then run
the authenticated read. Otherwise ask your workspace admin.
[Custom MCP connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

**Antigravity.** Install, check it is listed, sign in with your own account, then
run the authenticated read; sign-in may be refused until Antigravity's OAuth
callbacks are registered. The mirror is generated from the canonical source;
check what is installed with `agy plugin list`. [Details](plugins/swarm2/README.md#antigravity)

```bash
agy plugin install https://github.com/Netconnect-NCY/swarm2-plugin
agy plugin list
```

**Claude Desktop / Cowork and other remote MCP clients**, where supported: add
`https://swarm2-mcp.netconnect.ro/mcp` (public OAuth client `swarm2-mcp`, no
client secret), complete the client's own OAuth sign-in, then run the
authenticated read. Do not add it next to a working plugin connection.

## Check the connection

Start a fresh chat with the plugin enabled and try one small read.

| Service | First check |
| --- | --- |
| Sunday | Ask “Who am I in Sunday?” using the `get_me` tool. |
| Swarm2 | Ask “What can my current Swarm2 account do?” using `swarm_capabilities`, then list your projects with `swarm_projects`. Client steps: [Swarm2 quick start](#swarm2-quick-start). |
| SSH-Fleet | Ask for your Fleet identity or available capabilities. |
| Golden Path | Ask the client to load the Golden Path skill and show its starting checkpoint. |

| If you see… | Try… |
| --- | --- |
| Package missing or old | Refresh the marketplace, then update the package and reload. Claude Code uses `/plugin marketplace update netconnect`. Codex CLI uses `codex plugin marketplace upgrade netconnect-claude-plugins`. |
| Private repository inaccessible | Check GitHub access for the account used by your client. For Fleet connection-only access, choose the public SSH-Fleet Connect package. |
| Installed, but the service or tools are missing | Check the plugin is enabled, reload the client, then check whether the service is listed in its connection settings. Consult the client-specific notes above. For Swarm2 in Codex, see the 0.6.280 known issue in the [Swarm2 quick start](#swarm2-quick-start). |
| Sign-in expired | Reconnect in the same client with your NetConnect account. |
| Signed in but access denied | Ask the service admin about the specific operation or resource. Include the service name and error. |
| Duplicate tools | Identify which connection works, then disable the duplicate through your client's plugin or connection settings. |

For a marketplace problem, include your client and version, plugin name, and the
error with account details and tokens removed. [Marketplace issue tracker](https://github.com/Netconnect-NCY/claude-plugins/issues)

## Codex CLI connection help

On Codex CLI 0.172.0, all six packages installed in a clean profile with the
required GitHub access. Fleet appeared in `codex mcp list`. Sunday and Swarm2
0.6.280 were absent from that list. For Swarm2, see the version-specific known issue in
the [Swarm2 quick start](#swarm2-quick-start) and the
[package's Codex notes](plugins/swarm2/README.md#codex--openai).

**Sunday.** A direct Codex CLI login returned an OAuth issuer mismatch during
discovery. Use your existing Sunday connection, Claude Code, or the
[ChatGPT web setup](plugins/sunday/README.md#chatgpt-web) while that route is
unavailable.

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
The inventory records the observed CLI package checks and leaves unperformed OAuth and service reads as `not_tested`.
An HTTP authentication challenge can indicate a reachable protected service;
it is not the same as an authenticated successful call.

## Package ownership and public content

| Package | Where to change it |
| --- | --- |
| NetConnect Setup | This repository: `plugins/netconnect`. One skill source is shared by all package formats. |
| Swarm2 | Canonical `Netconnect-NCY/swarm2-mcp`: `plugins/swarm2` and `skills/working-with-swarm2`. Its publisher runs on relevant changes to canonical `main` and maintains exactly one `swarm2` entry per catalog, preserving other entries. `Netconnect-NCY/swarm2-plugin` is an Antigravity-only generated mirror. Do not edit the generated copy here. |
| Sunday | This repository: `plugins/sunday`. The service application is maintained separately. |
| SSH-Fleet | Canonical `Netconnect-NCY/ssh-fleet-mcp/claude-plugin`. `ssh-fleet-plugin` is a private generated mirror. |
| SSH-Fleet Connect | This repository: `plugins/ssh-fleet-connect`. |
| Golden Path | The private `Netconnect-NCY/golden-path` repository, under `plugin/`. |
| Odoo | Generic distribution pending; private implementation mappings are not published here. |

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

The tests include Sunday package checks and regressions for omitted entries,
shared-catalog replacement, unresolved local sources, version drift, private
source copying, and accidental credential/tenant artifacts. The checks do not
fetch private repositories or perform service authentication. Artifact checks
help catch mistakes; review content before publication as well. They permit
non-secret `.app.json` references for local/workspace distribution and check the
documented ID/boolean structure; they do not establish app availability or public
directory eligibility. Schema definitions and explicit example placeholders are
not classified as stored credentials solely because of their field names.
The tests also cover exactly one Swarm2 listing per catalog matching the
generated package's identity, source and released version, accepting a native
`.codex-plugin/plugin.json` in place of the portable root `plugin.json`; Codex
readiness evidence is recorded per release in the inventory.

When adding a product, update its inventory record and applicable catalogs
together. Keep a blocked or not-yet-packaged product in the inventory with a
reason rather than advertising a nonexistent install source. Preserve other
owners' entries when a publisher updates its own release.

## License

Each plugin follows its source repository's license. This catalog carries no
separate license.
