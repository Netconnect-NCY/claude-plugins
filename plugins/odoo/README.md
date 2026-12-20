# NetConnect Odoo

Use your own NetConnect account to check your company access, inspect Odoo
records and work with financial reports. Choose one connection per client. If a
manual connection or another Odoo plugin already works, keep it until you have
verified the replacement.

## Codex desktop

Open [Install NetConnect Odoo](codex://plugins/install/odoo?marketplace=netconnect-claude-plugins)
if your desktop app already knows this marketplace. Otherwise add
`Netconnect-NCY/claude-plugins` in Plugins or use the CLI steps below. Choose
**NetConnect Odoo**, install and sign in with NetConnect SSO. Start a new chat
and [check access](#check-access).

## Codex CLI

Add the marketplace once. If it is already present and the Odoo entry is
missing, refresh it with `codex plugin marketplace upgrade netconnect-claude-plugins`.
This refresh can also update installed plugins from this marketplace.

```bash
codex plugin marketplace add Netconnect-NCY/claude-plugins
codex plugin add odoo@netconnect-claude-plugins
codex mcp list
```

If `odoo` needs sign-in, run `codex mcp login odoo` and complete the browser
prompt. Restart your session to load the skill. [Check access](#check-access).

## Claude Code

Add the marketplace once, or refresh an existing one with
`/plugin marketplace update netconnect`. Run the following in Claude Code.

```text
/plugin marketplace add Netconnect-NCY/claude-plugins
/plugin install odoo@netconnect
/reload-plugins
/mcp
```

Select the Odoo connection, choose **Authenticate** and finish browser sign-in.
The skill is `odoo:working-with-odoo`. [Check access](#check-access).

## ChatGPT web and other cloud clients

Look for your workspace's Odoo connector. If a plugin is marked **Desktop only**,
use the supported desktop client or an approved cloud connector. Where custom
MCP connections are enabled, consult **MCP Access → How to connect** in Odoo
for the settings specific to your client. Some cloud providers require a
confidential client. Use only the secure setup form. Never paste passwords,
tokens, client secrets or MFA codes into a chat, terminal command or issue.

## Check access

In a fresh chat, ask **“Use Odoo to check my identity, active company and
read-only status. Do not fetch business records or make changes.”**

When advertised, `agent_context_bootstrap` is the first read. Verify the acting
user, database, company scope and read-only flag. If only `odoo_server_info`
works, identity and company access remain unverified. Stop if the company or
user is unexpected. The skill starts with reads. The server may expose more
operations according to your permissions. Installing the plugin grants no
new Odoo rights.

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Missing server or skill | Refresh the catalog, update and enable the plugin, then start a new session. Check the actual server name in the client. |
| Duplicate tools | Identify which connection works before disabling any duplicate. |
| Trusted Hosts or dynamic registration error | Confirm you are using the current package with the registered public client ID. Reconnect in the same client. Do not relax provider checks. |
| HTTP 401 | Reconnect using NetConnect SSO. |
| HTTP 403 after successful login | Stop at the denied operation. Confirm you used the intended account. Ask the service administrator to verify the required realm role, whether the public client includes it in your sign-in, and your Odoo user and company access. Supply only the client version, failed step and sanitized error. Reconnect after correction. |
| Wrong company or shared identity | Pause before fetching records and verify the intended company and caller with your Odoo administrator. |

### Direct Codex connection

Use this alternative only when the package is unavailable and there is no
existing `odoo` entry. It connects the server without installing the skill.
The registered public client ID avoids dynamic client registration.

```bash
codex mcp add odoo --url https://odoo-mcp.netconnect.ro/mcp --oauth-client-id odoo-migration-mcp
```

Complete browser sign-in and repeat the access check. The endpoint's
[OAuth resource metadata](https://odoo-mcp.netconnect.ro/.well-known/oauth-protected-resource)
identifies its issuer and supported scopes. Browser sign-in and a successful
authorized Odoo operation are separate checks.

## Maintainers

The native Codex descriptor and Claude Code connection use the same public
OAuth client. Keep the optional portable manifests in `openai/` to avoid
masking native discovery. When building a portable archive, put the two files
from `openai/`, plus `skills/` and `assets/`, at the archive root. Check
whether the target host supports a public PKCE client before use. Cloud
publication and sign-in are separate from marketplace installation.

Run the [maintainer checks](../../README.md#maintainer-checks) and test
sign-in and the metadata read independently on each target client.
