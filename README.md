# NetConnect plugin marketplace

Choose a plugin, install it in your client, then sign in with your own NetConnect
account. If you already have a working connection to that service, reuse it.

| I want to… | Choose | Before you install |
| --- | --- | --- |
| Get help picking and connecting services | [NetConnect Setup](plugins/netconnect/README.md) (`netconnect`) | The guide opens in your AI client. It has no service sign-in of its own. |
| Find tickets, projects and reports | [Sunday](plugins/sunday/README.md) (`sunday`) | A Sunday account with access to your work. |
| Work with coding projects | [Swarm2](plugins/swarm2/README.md) (`swarm2`) | A Swarm2 account and access to your project. [Per-client steps](#swarm2-by-client). |
| Use the Fleet connection | [SSH-Fleet Connect](plugins/ssh-fleet-connect/README.md) (`ssh-fleet-connect`) | A Fleet role. The package source is public. |
| Use Fleet with engineering skills and Claude hooks | [SSH-Fleet](https://github.com/Netconnect-NCY/ssh-fleet-plugin) (`ssh-fleet`) | GitHub read access to the private package and a Fleet role. Choose one Fleet package per client. |
| Follow project delivery checkpoints | [Golden Path](https://github.com/Netconnect-NCY/golden-path) (`golden-path`) | GitHub read access to the private package. It has no bundled service sign-in. |
| Work in Odoo | An existing Odoo connection, where available | A generic marketplace package is pending. Ask your workspace admin which Odoo connection is available to you. |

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
choose your service and complete its browser sign-in. Swarm2's Claude Code
package has a default production URL and an optional pane token. Follow the
[Swarm2 setup guide](plugins/swarm2/README.md) for its configuration prompts.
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

If Sunday or Swarm2 is missing from `codex mcp list`, see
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

## Check the connection

Start a fresh chat with the plugin enabled and try one small read.

| Service | First check |
| --- | --- |
| Sunday | Ask “Who am I in Sunday?” using the `get_me` tool. |
| Swarm2 | Ask “What can my current Swarm2 account do?” using `swarm_capabilities`. |
| SSH-Fleet | Ask for your Fleet identity or available capabilities. |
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

## Swarm2 by client

Install the official `swarm2` package, sign in with your own NetConnect
account, then run the [first check](#check-the-connection). Details are in the
[Swarm2 setup guide](plugins/swarm2/README.md). The official plugin source is
[Netconnect-NCY/swarm2-plugin](https://github.com/Netconnect-NCY/swarm2-plugin).

**How updates reach you.** The source publishes `plugins/swarm2` here when
relevant changes land on its `main` branch, not on a fixed schedule. A publish
changes this GitHub catalog only. Your client keeps its installed copy until you
refresh the marketplace *and* update the package, then reload. Where a ChatGPT
workspace enables GitHub sync, the workspace copy syncs daily; existing
standalone or private ChatGPT copies do not inherit that sync and must be
updated by their owner.

**Claude Code.** Install with `/plugin marketplace add Netconnect-NCY/claude-plugins`
and `/plugin install swarm2@netconnect`, then sign in through `/mcp` using the
server name `/mcp` lists for the plugin.
Auto-update is off by default for this marketplace. You can turn it on under `/plugin` →
**Marketplaces** → `netconnect`. To update now, run
`/plugin marketplace update netconnect`, then `claude plugin update swarm2@netconnect`,
and reload.

**Codex CLI and Codex desktop.** Install with
`codex plugin marketplace add Netconnect-NCY/claude-plugins` and
`codex plugin add swarm2@netconnect-claude-plugins`, or use the
[desktop link](codex://plugins/install/swarm2?marketplace=netconnect-claude-plugins).
Then find the server name in `codex mcp list` and run `codex mcp login <server-name>`
with that exact name. Running `codex plugin marketplace upgrade netconnect-claude-plugins`
refreshes the Git marketplace snapshot only. It does not update the installed
package, so reinstall the plugin afterwards.

*Opt-in unattended upgrade (Codex CLI).* Clone this repository, then run:

```bash
python3 scripts/swarm2_codex_upgrade.py --codex "$(command -v codex)" >> swarm2-upgrade.log 2>&1; echo "exit $?"
```

It runs once, prints a JSON result, and exits non-zero on any failure (see
`--help` for exit codes); keep the log and check the exit code. It never
schedules itself; if you want it unattended, add the same command to your own
cron or launchd job. Success only means the installed version was verified. It
does not prove the MCP runtime is ready: after an upgrade, sign in if needed and
run the [first check](#check-the-connection) as a real read in your client.
**Known issue:** release 0.6.280 does not work in Codex CLI 0.172.0 or Codex
desktop 0.174.0-alpha.17. The plugin shows its skill but no MCP server, because
its `mcp.json` uses an `extensions` key that Codex rejects. Codex live support
stays marked not ready until a fixed release is verified. In the meantime, see
[Codex CLI connection help](#codex-cli-connection-help) for a recovery step.

**ChatGPT.** The hosted chat in ChatGPT web uses a cloud connector entry. A package
imported from this marketplace marked **Desktop only** works only in the
desktop app. A workspace admin registers the cloud entry or imports the
marketplace once, as described in [ChatGPT web](#chatgpt-web) and
[ChatGPT / Codex desktop](#chatgpt--codex-desktop). After that, each user connects
with their own account.

**Antigravity and other MCP clients.** The package includes an Antigravity
manifest. Follow the [Antigravity steps](plugins/swarm2/README.md#antigravity-app-agy-cli-ide).
Generic MCP clients without plugin support can add the Swarm2 MCP server
directly (see the [Swarm2 setup guide](plugins/swarm2/README.md)), then sign in
using the server name the client discovers.

**Recovery and duplicates.** Use the official plugin as your default. Do not
register the server directly in a client that already has the plugin. If you used a private or hand-made Swarm2
connection before, keep it until the official plugin passes the first check. Then remove the old connection so the tools are not duplicated.

## Codex CLI connection help

On Codex CLI 0.172.0, all six packages installed in a clean profile with the
required GitHub access. Fleet appeared in `codex mcp list`. Sunday and Swarm2
were absent from that list.

**Swarm2.** If the server is absent and you have no existing Swarm2 connection,
as a temporary recovery step (not the default) you can keep the marketplace package for its skill and add these entries to
your Codex user `config.toml`.

```toml
[mcp_servers.swarm2]
url = "https://swarm2-mcp.netconnect.ro/mcp"

[mcp_servers.swarm2.oauth]
client_id = "swarm2-mcp"
callback_port = 33418
```

Run `codex mcp login swarm2` (the name you configured) and complete the browser prompt. This
configuration reached the OAuth authorization URL in the clean-profile check.
Project-specific client requirements are described in the
[Swarm2 client guide](plugins/swarm2/README.md#codex--openai).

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
| Swarm2 | Canonical `Netconnect-NCY/swarm2-mcp`: `plugins/swarm2` and `skills/working-with-swarm2`. The publisher replaces the catalog's generated package. |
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

When adding a product, update its inventory record and applicable catalogs
together. Keep a blocked or not-yet-packaged product in the inventory with a
reason rather than advertising a nonexistent install source. Preserve other
owners' entries when a publisher updates its own release.

## License

Each plugin follows its source repository's license. This catalog carries no
separate license.
