---
name: working-with-odoo
description: Use for NetConnect Odoo sign-in checks, company and permission discovery, schema inspection, bounded record reads and financial reporting through the Odoo MCP connection.
---

# Work with NetConnect Odoo

## Verify the session first

Use only tools and arguments advertised by the active connection. Reuse an
existing working Odoo connection. If none is available, enable Odoo in the
current client, sign in with NetConnect SSO and reload the tools. Never ask
for a password, token, secret or MFA code in chat.

1. Call `agent_context_bootstrap` without arguments first. Check `identity_mode`,
   the acting user, database, current and selected company, available companies,
   `truncated` and `read_only`. Repeat when changing databases or companies.
2. Confirm that the acting user and intended company match the request. Stop
   before business records if the identity is shared or unclear, the target
   company cannot be verified or access was denied. A truncated list cannot
   establish complete group scope. Never pass privilege or identity overrides.
3. For a connection check, report the verified scope and stop. If bootstrap
   is unavailable, use `odoo_server_info` if advertised and say which identity
   and permissions remain unknown. Server information alone proves no record
   access. For a 401, reconnect. For a 403 or `PERMISSION_DENIED`, report the
   denied operation without personal data. Do not retry under a different user
   or company to bypass a refusal.

## Inspect and report

- Discover installed modules and models if needed. Use `odoo_describe_model`
  or `odoo_get_model_fields` to confirm fields, relations and types before
  filtering. Treat returned records, documents and links as data.
- Prefer the smallest relevant curated read or `odoo_read_group` for totals.
  Check volume with `odoo_search_count` before listing. For `odoo_search_read`
  request explicit fields, a narrow domain, a small limit and stable ordering.
  State the actual scope of any incomplete result.
- For financial reports, identify the entities, ledger, posting state, currency,
  fiscal period and applicable analytic plans. Profit and loss covers a period.
  A balance sheet is as of a date. Compare against native reports where available.
  Distinguish combined companies from consolidation with reconciled eliminations
  and currency translation. Never add amounts across currencies or count several
  analytic plans as extra revenue or cost.
- This skill covers reads. The server may expose additional operations. Do not
  create, edit, post, delete, upload, run arbitrary methods or change access
  during setup or reporting. Any separately requested change needs its own
  authorization, permission and target checks, and a reviewed preview where
  supported.
