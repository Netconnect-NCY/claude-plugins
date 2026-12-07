# NetConnect plugin marketplace

Choose a plugin, install it in your client, then sign in with your own NetConnect
account. If you already have a working connection to that service, reuse it.

| I want to… | Choose | Before you install |
| --- | --- | --- |
| Get help picking and connecting services | [NetConnect Setup](plugins/netconnect/README.md) (`netconnect`) | The guide opens in your AI client. It has no service sign-in of its own. |
| Find tickets, projects and reports | [Sunday](plugins/sunday/README.md) (`sunday`) | A Sunday account with access to your work. |
| Work with coding projects | [Swarm2](plugins/swarm2/README.md) (`swarm2`). [Quick start below](#swarm2-quick-start) | A Swarm2 account and access to your project. |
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

If Sunday is missing from `codex mcp list`, see
[Codex CLI connection help](#codex-cli-connection-help). For Swarm2, see the
[Swarm2 quick start](#swarm2-quick-start).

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

Use one Swarm2 entry per client catalog. The source repository
`Netconnect-NCY/swarm2-mcp` publishes relevant `main` changes to this public
`Netconnect-NCY/claude-plugins` catalog. If you already have a working Swarm2
connection, keep it until the official entry is verified, then disable duplicates.

**Claude Code.** Run these inside Claude Code. The last command opens `/mcp`,
where you sign in with NetConnect.

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install swarm2@netconnect
/reload-plugins
/mcp
```

For automatic updates, enable auto-update for this third-party marketplace in
**/plugin → Marketplaces**.

**Codex CLI and desktop.** Run these in your terminal and complete the browser
sign-in. On desktop, use the
[Swarm2 install link](codex://plugins/install/swarm2?marketplace=netconnect-claude-plugins).

```bash
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add swarm2@netconnect-claude-plugins
codex mcp list
codex mcp login swarm2
```

In testing, native Codex app-server startup upgraded both the catalog and the
installed plugin from official 0.6.264 to 0.6.280 in six isolated real GitHub
profiles. This covered CLI 0.172.0, desktop 0.174.0-alpha.17 and daemon 0.174.0
with no config edit or scheduler. Listing plugins alone did not trigger the
update. To update by hand, run `codex plugin marketplace upgrade netconnect-claude-plugins`,
which updates all installed packages from that marketplace. Then check the
version and open a fresh chat. Release 0.6.280 did not load the MCP server on
CLI or desktop because Codex rejected its extensions. Later releases need their
own check.

**ChatGPT workspace.** Where enabled, GitHub sync runs daily. **Sync now** is a
separate step from refreshing tools and from signing in. Desktop-only imports
need the desktop app. Personal uploads need separate official cloud release
updates. On the web, use a supported web-compatible package or a connected app
with its own OAuth.

**Antigravity.** Run `agy plugin install https://github.com/Netconnect-NCY/swarm2-plugin`,
then sign in. Other remote MCP clients can connect to
`https://swarm2-mcp.netconnect.ro/mcp` with the public OAuth client `swarm2-mcp`
where the client supports it.

**Verify.** In a fresh chat, ask Swarm2 to run `swarm_capabilities` and
`swarm_projects`. More client details are in the
[Swarm2 package guide](plugins/swarm2/README.md).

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

## Codex CLI connection help

On Codex CLI 0.172.0, all six packages installed in a clean profile with the
required GitHub access. Fleet appeared in `codex mcp list`. Sunday was absent
from that list.

**Swarm2.** Follow the [Swarm2 quick start](#swarm2-quick-start) for install,
sign-in and update steps.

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
