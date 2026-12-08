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
fetches, uploads or deletes anything, and it never prints private file
contents. Its JSON plan on stdout holds only status, versions, paths and hashes.

### Inputs

- `--catalog`: a checkout of this marketplace at a verified commit. It must have
  exactly one `swarm2` entry in `.claude-plugin/marketplace.json` and in
  `.agents/plugins/marketplace.json`. The package is read from `plugins/swarm2`.
- `--account`: a private directory holding the current app plugin files, read
  back with Plugin Creator.
- `--previous` (optional): the `plugins/swarm2` package from the previously
  synced trusted release. It is the drift baseline.
- `--expected-release-id`: `swarm2@<version>` from the verified release.
- `--out`: a new `.zip` path. It must not exist, must have an existing real
  parent directory, and must sit outside every input directory.

### Supported account layouts

The account directory must contain `plugin.json`, `.codex-plugin/plugin.json`,
or both. Each manifest must:

- be a JSON object with a `MAJOR.MINOR.PATCH` `version`. If both exist, their
  `name` and `version` must match;
- use the conventional skills path: `skills` absent, or `./skills/`;
- declare no `mcpServers` or `hooks`. The connection belongs to the App binding.

Anything else, any symlink, or an unreadable manifest fails closed.

### What the overlay contains

- Each account manifest that exists, unchanged except that its patch version is
  incremented. The account version is independent from the upstream version.
  All other fields, including the App binding and metadata, are kept as they
  are.
- The official `skills/working-with-swarm2/**/*.md` files.

It never contains `.mcp.json`, `mcp.json`, hooks, App connection files, other
skills or any other account file. Upload it as an overlay so those stay as they
are.

### Decisions

| Account skill | Result |
| --- | --- |
| Identical to upstream | `unchanged`. No ZIP is written. |
| Absent | `first_import`. Adds the skill. No baseline needed. |
| Exactly matches `--previous` | `update`. `delete_paths` lists previously managed files that upstream dropped. |
| Differs from `--previous` (edit, addition or deletion) | Refused as local skill edits. |
| Differs from upstream and no `--previous` | Refused. A baseline is required. |
| Upstream version lower than `--previous` | Refused as a downgrade. |

`delete_paths` only ever names files that matched the baseline. Remove them in a
separate, explicit step. The ZIP never removes anything.

### Scheduled owner automation

The helper sends no account requests. A scheduled owner job does that around it:

1. Before running, confirm the account identity, that the plugin is private and
   owned by you, that it is bound to the Swarm2 App, the release provenance, and
   the source commit.
2. Check out this catalog at the verified source commit, and keep the previously
   synced release package as the baseline.
3. Read back the current app plugin files with Plugin Creator into a private
   directory, the *before* readback.
4. Run:

   ```bash
   python3 -I scripts/swarm2_web_sync.py \
     --catalog ./catalog --account ./private/readback \
     --previous ./baseline/plugins/swarm2 \
     --expected-release-id swarm2@<version> \
     --out ./private/out/swarm2-overlay.zip
   ```

5. On `unchanged`, stop. On a refusal (exit code 1), stop and notify the owner.
6. Upload the overlay ZIP to the same private plugin. Remove only the listed
   `delete_paths`, scoped to `skills/working-with-swarm2/`.
7. Read back again (the *after* readback). Check that the version and skill
   hashes match the plan, and that the App binding and other files are as they
   were.
8. Notify the owner of the result, then record the new release as the next
   baseline.

### Limitations

- The helper only compares markdown files. Non-markdown files in the target
  skill directory are not uploaded or checked.
- Provenance, ownership and App binding checks are the caller's responsibility.
- Without `--previous`, it can only add an absent skill or detect a no-op.
- Overlay upload and path removal behaviour depend on the ChatGPT plugin tools
  available to the owner.
