# Swarm2 in ChatGPT web

How to connect Swarm2 in personal ChatGPT on the web, and how an owner can keep
a private, App-backed Swarm2 plugin's `working-with-swarm2` skill in sync with
this marketplace. This catalog has exactly one official Swarm2 listing per
catalog. Do not add others.

## One-time setup (personal ChatGPT web)

1. In ChatGPT on the web, open **Plugins → Add custom MCP server**.
2. Enter the official server URL `https://swarm2-mcp.netconnect.ro/mcp`.
3. Choose OAuth with the public client ID `swarm2-mcp`. No client secret is
   needed.
4. Complete the NetConnect sign-in and consent in the browser.
5. Install the resulting plugin for your account.
6. Open a **fresh** web chat in Work mode and ask Swarm2 for its capabilities,
   then for your projects. Both should answer from the live service.

OpenAI references:
[Plugins quick start](https://developers.openai.com/plugins/quickstart) ·
[Importing and syncing plugin marketplaces from GitHub](https://help.openai.com/en/articles/20001504-importing-and-syncing-plugin-marketplaces-from-github)

## What updates what

- **Tool discovery / Refresh** reloads the tool list from the MCP server. It
  does not change the plugin's skill files.
- **Consent / sign-in** grants or renews OAuth access. It does not change
  tools or skills.
- **Skill updates** change the plugin's files (for example
  `skills/working-with-swarm2/`). Only a new plugin upload does this.

A raw plugin ZIP that declares an MCP server may be offered on desktop only.
Native GitHub daily sync applies to marketplaces imported into managed
workspaces. A personal install has no GitHub binding, and none should be
invented: keeping its skill current needs a separate, scheduled owner-side sync,
described below.

## Owner-side skill sync

`scripts/swarm2_web_sync.py` is an offline Python standard library helper. It
reads local directories and writes one overlay ZIP. It never authenticates,
fetches, uploads or deletes anything, and its errors and JSON plan (status,
versions, paths and hashes) never include private file contents. It does not
prove that a web update succeeded; only the owner's after readback does.

### Inputs

- `--catalog`: the root of a trusted checkout of this marketplace at a verified
  commit (the directory holding `.claude-plugin/` and `plugins/`). It must list
  exactly one `swarm2` entry in each marketplace file. The package is read from
  `plugins/swarm2`.
- `--expected-catalog-version`: the plain verified package version, for
  example `0.6.314`. It must equal the `plugins/swarm2` manifest version.
- `--account`: a private directory holding the current app plugin files, read
  back with Plugin Creator.
- `--previous`: the `plugins/swarm2` package of the last verified sync, the
  drift baseline. Omit it only for a first import.
- `--out`: a new `.zip` path outside every input, in an existing real
  directory. The ZIP is written to a private (0600) temporary file there and
  published without ever replacing an existing file.

`--expected-catalog-version` is not Plugin Creator's `expected_release_id`.
That value comes from the current account readback and identifies the account
plugin release the update is conditional on.

### Checks

Every path the helper reads is checked component by component below its root.
Symlinks, non-regular files, unsafe names (`..`, backslashes, control
characters), malformed JSON or duplicate keys, invalid names or versions and IO
errors fail closed. Inside `skills/working-with-swarm2/` every file must be
Markdown; any other file is refused rather than dropped. Other skills are not
read or uploaded.

Account manifests (`plugin.json`, `.codex-plugin/plugin.json`, or both) must
have a non-empty `name` and a `MAJOR.MINOR.PATCH` `version` that agree, use the
skills path `./skills/` (or none), and declare no `mcpServers` or `hooks`.

### What the overlay contains

- Each account manifest, unchanged except for an incremented patch version.
  All App-owned fields, including the App binding, are kept.
- The official `skills/working-with-swarm2/**/*.md` files.

Never `.mcp.json`, hooks, App connection files, other skills or other account
files.

### Decisions

| Account skill | Result |
| --- | --- |
| Identical to upstream | `unchanged`. Nothing is written. |
| Absent, no `--previous` | `first_import`. |
| Absent, with `--previous` | Refused as drift. |
| Exactly matches `--previous` | `update`, with obsolete files in `delete_paths`. |
| Differs from `--previous` | Refused as local skill edits. |
| Present and differs, no `--previous` | Refused. A baseline is required. |
| Upstream older than `--previous`, or same version with different skill bytes | Refused. |

### Scheduled owner automation

1. Verify the private web account: identity, that the plugin is private and
   yours, and that it is bound to the Swarm2 App. Verify the release
   provenance and source commit of the trusted checkout.
2. Read back the current plugin files with Plugin Creator into a private
   directory, and note its `expected_release_id`.
3. From a private working directory containing the trusted checkout root
   `swarm2-catalog/`, run for an update:

   ```bash
   python3 -I swarm2-catalog/scripts/swarm2_web_sync.py \
     --catalog swarm2-catalog \
     --expected-catalog-version 0.6.314 \
     --account private/readback \
     --previous baseline/plugins/swarm2 \
     --out private/out/swarm2-overlay.zip
   ```

   For a first import, drop the `--previous` line.
4. On `unchanged`, stop. On a refusal (exit code 1), stop and notify the owner;
   local edits are kept as they are.
5. Apply the overlay ZIP and the plan's `delete_paths` (all scoped to
   `skills/working-with-swarm2/`) together in one conditional update using the
   readback's `expected_release_id`, so it applies atomically or not at all.
   Keep the existing App registration.
6. Read back again. Check the version and skill hashes against the plan and
   that the App binding and other files are unchanged.
7. Only then record this release package as the new baseline. Until then, keep
   the last verified baseline.

### Limitations

- Provenance, ownership and App binding checks are the caller's responsibility.
- The managed skill may only contain Markdown files.
- Conditional update and path removal depend on the Plugin Creator tools
  available to the owner.
