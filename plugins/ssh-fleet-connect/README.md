# ssh-fleet-connect

Connects Claude (Desktop, web, Claude Code) to **ssh-fleet**, NetConnect's network and voice assistant.

This plugin contains only the server address and the login setting:
- the MCP server `https://mcp.ssh-fleet.netconnect.ro/mcp/`;
- Keycloak SSO with the public PKCE client `ssh-fleet-cli`.

It contains no infrastructure data and no credentials. Access comes only from signing in with a NetConnect account, and each person gets the rights of their own ssh-fleet role.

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
**Connect** ([desktop steps](#install-in-claude-desktop)). Where
your client supports a custom connector instead, you can try
`https://mcp.ssh-fleet.netconnect.ro/mcp/` with the public PKCE client ID
`ssh-fleet-cli`; sign-in through that route is not verified here.

**Codex.** The native marketplace alias is `netconnect-claude-plugins`. The
[readiness inventory](../../catalog/plugin-readiness.json) records a CLI install test on Codex 0.172.0 only; it does not cover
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

## Install in Claude Desktop

1. *Customize → Cowork → Plugins → Add → Add marketplace → Add from a repository*, then enter `Netconnect-NCY/claude-plugins`.
2. Install **ssh-fleet-connect**.
3. Open its **Connectors** tab, click **Connect** and sign in with your NetConnect account.

## Who should use which plugin

- Use **ssh-fleet-connect** if you are on the routing or commercial team, or if you only want the connection. The network-operations method is served by the ssh-fleet server itself after login.
- Use **ssh-fleet** if you are on OPS or an engineer in Claude Code and want the extra Claude Code hooks and commands. It needs read access to a private repository.

Install one of the two, not both: they connect to the same server.

Guide, in Romanian: https://ssh-fleet.netconnect.ro/ui/docs/ghid-acces-readonly (office or VPN, SSO).
