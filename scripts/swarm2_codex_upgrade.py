#!/usr/bin/env python3
"""Opt-in Swarm2 upgrade helper for a local Codex CLI install.

Runs once and exits; it never schedules itself, prompts, removes plugins,
edits Codex config, or handles credentials. Codex CLI commands used:

  codex plugin marketplace list --json
  codex plugin list --json --available
  codex plugin marketplace upgrade <MARKETPLACE> --json
  codex plugin add swarm2@<MARKETPLACE> --json

The catalog version is read from the refreshed marketplace snapshot on disk
(<root>/.agents/plugins/marketplace.json and the swarm2 plugin.json it points
to), never from `plugin list`, which reports only the installed copy.
The marketplace must be configured exactly once with the official Git source.

Success means only "verified installed version X". MCP runtime readiness is
always UNVERIFIED: confirm it by calling a Swarm2 read tool inside Codex.

Exit codes:
  0 noop / upgraded           2 CLI error / unexpected output
  3 unsupported install       4 upgrade failed     5 downgrade refused
  6 version drift             9 another run holds the lock
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

PLUGIN = "swarm2"
MARKETPLACE = "netconnect-claude-plugins"
SOURCE_PATH = "plugins/swarm2"
SOURCE_URL = "https://github.com/Netconnect-NCY/claude-plugins.git"
CATALOG = Path(".agents/plugins/marketplace.json")
VERSION_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")

EXIT = {
    "noop": 0, "upgraded": 0, "cli-error": 2, "unsupported-install": 3,
    "upgrade-failed": 4, "downgrade-refused": 5, "version-drift": 6, "locked": 9,
}


class Failure(Exception):
    def __init__(self, state, detail):
        super().__init__(detail)
        self.state = state
        self.detail = detail


def version_key(v):
    m = VERSION_RE.match(v) if isinstance(v, str) else None
    if not m:
        raise Failure("unsupported-install", "malformed version")
    return tuple(int(p) for p in m.groups())


class Codex:
    def __init__(self, exe, timeout):
        self.exe = exe
        self.timeout = timeout

    def json(self, args, state):
        cmd = "codex " + " ".join(args[:3])
        try:
            p = subprocess.run([self.exe, *args], capture_output=True, text=True,
                               timeout=self.timeout, stdin=subprocess.DEVNULL)
        except (OSError, subprocess.TimeoutExpired):
            raise Failure("cli-error", f"cannot run {cmd}")
        # stderr is never echoed: it may contain URLs, tokens or config.
        if p.returncode != 0:
            raise Failure(state, f"{cmd} exited {p.returncode}")
        try:
            return json.loads(p.stdout)
        except ValueError:
            raise Failure("cli-error", f"{cmd} returned non-JSON output")


def find_marketplace(codex):
    data = codex.json(["plugin", "marketplace", "list", "--json"], "cli-error")
    items = data.get("marketplaces") if isinstance(data, dict) else None
    if not isinstance(items, list) or not all(isinstance(m, dict) for m in items):
        raise Failure("cli-error", "unexpected marketplace list JSON shape")
    match = [m for m in items if m.get("name") == MARKETPLACE]
    if len(match) != 1:
        raise Failure("unsupported-install",
                      f"expected exactly one {MARKETPLACE} marketplace, found {len(match)}")
    m = match[0]
    src = m.get("marketplaceSource")
    if not (isinstance(src, dict) and src.get("sourceType") == "git"
            and src.get("source") == SOURCE_URL):
        raise Failure("unsupported-install", f"{MARKETPLACE} is not the official Git source")
    root = m.get("root")
    if not isinstance(root, str) or not root:
        raise Failure("cli-error", "marketplace root missing")
    return Path(root)


def read_json(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        raise Failure("unsupported-install", f"cannot read {path.name} in marketplace snapshot")


def catalog_version(root):
    data = read_json(root / CATALOG)
    plugins = data.get("plugins") if isinstance(data, dict) else None
    if not isinstance(plugins, list):
        raise Failure("unsupported-install", "malformed marketplace catalog")
    match = [p for p in plugins if isinstance(p, dict) and p.get("name") == PLUGIN]
    if len(match) != 1:
        raise Failure("unsupported-install",
                      f"expected exactly one {PLUGIN} catalog entry, found {len(match)}")
    src = match[0].get("source")
    if not (isinstance(src, dict) and src.get("url") == SOURCE_URL
            and src.get("path") == SOURCE_PATH):
        raise Failure("unsupported-install", f"{PLUGIN} catalog entry has wrong source")
    version = match[0].get("version")
    version_key(version)
    manifest = read_json(root / SOURCE_PATH / "plugin.json")
    if not isinstance(manifest, dict) or manifest.get("name") != PLUGIN \
            or manifest.get("version") != version:
        raise Failure("version-drift", f"{PLUGIN} plugin.json does not match catalog {version}")
    return version


def installed_state(codex):
    data = codex.json(["plugin", "list", "--json", "--available"], "cli-error")
    items = data.get("installed") if isinstance(data, dict) else None
    if not isinstance(items, list):
        raise Failure("cli-error", "unexpected plugin list JSON shape")
    match = [e for e in items if isinstance(e, dict) and e.get("name") == PLUGIN
             and e.get("marketplaceName") == MARKETPLACE]
    if not match:
        return None
    if len(match) > 1:
        raise Failure("unsupported-install", f"{PLUGIN} installed more than once")
    e = match[0]
    if e.get("enabled") is not True:
        raise Failure("unsupported-install", f"{PLUGIN} is disabled; enable it in Codex first")
    src = e.get("source")
    if isinstance(src, dict) and src.get("path") not in (None, SOURCE_PATH):
        raise Failure("unsupported-install", f"installed {PLUGIN} has wrong source")
    if src is not None and not isinstance(src, dict):
        raise Failure("cli-error", "unexpected installed source shape")
    version = e.get("installed_version") or e.get("local_version")
    version_key(version)
    return version


def upgrade(codex):
    root = find_marketplace(codex)
    installed = installed_state(codex)
    codex.json(["plugin", "marketplace", "upgrade", MARKETPLACE, "--json"], "upgrade-failed")
    if find_marketplace(codex) != root:
        raise Failure("version-drift", "marketplace root changed during upgrade")
    catalog = catalog_version(root)
    if installed is not None:
        if version_key(catalog) < version_key(installed):
            raise Failure("downgrade-refused", f"catalog {catalog} < installed {installed}")
        if catalog == installed:
            return "noop", installed, installed
    codex.json(["plugin", "add", f"{PLUGIN}@{MARKETPLACE}", "--json"], "upgrade-failed")
    got = installed_state(codex)
    if got != catalog or catalog_version(root) != catalog:
        raise Failure("version-drift", f"installed {got}, catalog {catalog}")
    return "upgraded", installed, got


def lock(path):
    f = open(path, "w")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        raise Failure("locked", "another swarm2 upgrade run is in progress")
    return f


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--codex", default="codex", help="Codex CLI executable")
    ap.add_argument("--timeout", type=float, default=300)
    ap.add_argument("--lock-file", default=os.path.join(
        tempfile.gettempdir(), f"swarm2-codex-upgrade-{os.getuid()}.lock"))
    a = ap.parse_args(argv)
    result = {"plugin": PLUGIN, "marketplace": MARKETPLACE, "mcp_runtime": "UNVERIFIED"}
    try:
        with lock(a.lock_file):
            state, previous, version = upgrade(Codex(a.codex, a.timeout))
        result.update(state=state, previous=previous, version=version,
                      detail=f"verified installed version {version}",
                      next_step="MCP runtime readiness is UNVERIFIED: in Codex, call a "
                                "Swarm2 read tool; if it asks for sign-in, run `codex mcp "
                                "login <server>` with the server name shown by `codex mcp list`")
    except Failure as f:
        state = f.state
        result.update(state=state, detail=f.detail)
    print(json.dumps(result, sort_keys=True))
    return EXIT[state]


if __name__ == "__main__":
    sys.exit(main())
