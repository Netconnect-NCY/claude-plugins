#!/usr/bin/env python3
"""Opt-in unattended Swarm2 upgrade helper for a local Codex CLI install.

Runs once and exits; it never schedules itself, prompts, removes or
reinstalls plugins, edits Codex config, or handles tokens. It only uses
Codex CLI commands verified against codex-cli 0.160.0 help output:

  codex plugin list --json --available
  codex plugin marketplace upgrade <MARKETPLACE> --json
  codex plugin add swarm2@<MARKETPLACE> --json
  codex mcp list --json

If any of these subcommands/flags are missing from `--help`, the helper
exits "unsupported" instead of guessing. Codex has no per-plugin "update"
command: `marketplace upgrade` only refreshes the Git marketplace snapshot,
so the helper re-runs `plugin add` for swarm2 when the catalog is newer.

Readiness is never inferred from package install alone: a swarm2 MCP server
must be listed by `codex mcp list` and must not report a pending sign-in.
(Swarm2 0.6.280 installs but exposes zero MCP servers in Codex 0.172.0 and
desktop 0.174.0-alpha.17, so it reports "mcp-missing".)

Exit codes:
  0 noop / upgraded (ready)   2 unsupported CLI       3 unsupported install
  4 upgrade failed            5 downgrade refused     6 version drift
  7 MCP server missing        8 sign-in required

Example schedule (not installed by this script), daily cron:
  15 4 * * * /usr/bin/python3 /path/to/swarm2_codex_upgrade.py --codex /usr/local/bin/codex
launchd: a LaunchAgent plist with ProgramArguments set to the same command
and StartCalendarInterval {Hour=4, Minute=15}.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys

PLUGIN = "swarm2"
DEFAULT_MARKETPLACE = "netconnect-claude-plugins"
SOURCE_PATH = "plugins/swarm2"
SOURCE_URL = "https://github.com/Netconnect-NCY/claude-plugins.git"

EXIT = {
    "noop": 0, "upgraded": 0, "unsupported-cli": 2, "unsupported-install": 3,
    "upgrade-failed": 4, "downgrade-refused": 5, "version-drift": 6,
    "mcp-missing": 7, "sign-in-required": 8,
}
REQUIRED_HELP = [
    (["plugin", "--help"], ["add", "list", "marketplace"]),
    (["plugin", "list", "--help"], ["--json", "--available"]),
    (["plugin", "marketplace", "--help"], ["upgrade"]),
    (["plugin", "marketplace", "upgrade", "--help"], ["--json"]),
    (["plugin", "add", "--help"], ["--json"]),
    (["mcp", "list", "--help"], ["--json"]),
]


class Failure(Exception):
    def __init__(self, state, detail):
        super().__init__(detail)
        self.state = state
        self.detail = detail


def version_key(v):
    parts = []
    for p in str(v).split("-")[0].split("."):
        if not p.isdigit():
            raise Failure("unsupported-install", f"unparseable version {v!r}")
        parts.append(int(p))
    return tuple(parts)


class Codex:
    def __init__(self, exe, timeout):
        self.exe = exe
        self.timeout = timeout

    def run(self, args):
        try:
            p = subprocess.run([self.exe, *args], capture_output=True, text=True,
                               timeout=self.timeout, stdin=subprocess.DEVNULL)
        except (OSError, subprocess.TimeoutExpired) as e:
            raise Failure("unsupported-cli", f"cannot run codex {' '.join(args)}: {e}")
        return p.returncode, p.stdout, p.stderr

    def json(self, args, state):
        rc, out, err = self.run(args)
        if rc != 0:
            raise Failure(state, f"codex {' '.join(args)} exited {rc}: {err.strip()[:300]}")
        start = min((i for i in (out.find("{"), out.find("[")) if i >= 0), default=-1)
        try:
            return json.loads(out[start:]) if start >= 0 else None
        except ValueError:
            raise Failure(state, f"codex {' '.join(args)} returned non-JSON output")


def check_cli(codex):
    for args, needles in REQUIRED_HELP:
        rc, out, _ = codex.run(args)
        missing = [n for n in needles if n not in out]
        if rc != 0 or missing:
            raise Failure("unsupported-cli",
                          f"codex {' '.join(args[:-1])} lacks {missing or 'help'}")


def find_plugin(listing, marketplace):
    if not isinstance(listing, dict):
        raise Failure("unsupported-cli", "unexpected plugin list JSON shape")
    for bucket in ("installed", "available"):
        for e in listing.get(bucket) or []:
            if e.get("name") == PLUGIN and e.get("marketplaceName") == marketplace:
                return bucket, e
    return None, None


def verify_identity(entry, source_url):
    src = entry.get("source") or {}
    if src.get("path") != SOURCE_PATH or (source_url and src.get("url") != source_url):
        raise Failure("unsupported-install",
                      f"swarm2 source is {src.get('url')}:{src.get('path')}, "
                      f"expected {source_url}:{SOURCE_PATH}")


def check_mcp(codex):
    servers = codex.json(["mcp", "list", "--json"], "unsupported-cli") or []
    if isinstance(servers, dict):
        servers = servers.get("servers") or []
    match = [s for s in servers if isinstance(s, dict) and PLUGIN in str(s.get("name", ""))]
    if not match:
        raise Failure("mcp-missing", f"no {PLUGIN} MCP server in `codex mcp list` "
                      f"({len(servers)} servers listed)")
    for s in match:
        auth = str(s.get("auth_status") or s.get("authStatus") or "").lower()
        if auth in ("not_logged_in", "notloggedin", "unauthenticated", "required"):
            raise Failure("sign-in-required",
                          f"run `codex mcp login {s.get('name')}` interactively")


def upgrade(codex, marketplace, source_url):
    check_cli(codex)
    listing_args = ["plugin", "list", "--json", "--available"]
    bucket, before = find_plugin(codex.json(listing_args, "unsupported-cli"), marketplace)
    if bucket != "installed":
        raise Failure("unsupported-install",
                      f"{PLUGIN}@{marketplace} is not installed; install it manually first")
    verify_identity(before, source_url)
    installed = before.get("version")

    codex.json(["plugin", "marketplace", "upgrade", marketplace, "--json"], "upgrade-failed")
    _, after = find_plugin(codex.json(listing_args, "unsupported-cli"), marketplace)
    if after is None:
        raise Failure("unsupported-install", f"{PLUGIN} vanished from {marketplace}")
    verify_identity(after, source_url)
    catalog = after.get("version")

    if version_key(catalog) < version_key(installed):
        raise Failure("downgrade-refused", f"catalog {catalog} < installed {installed}")
    state = "noop"
    if version_key(catalog) > version_key(installed):
        res = codex.json(["plugin", "add", f"{PLUGIN}@{marketplace}", "--json"],
                         "upgrade-failed") or {}
        got = res.get("version") if isinstance(res, dict) else None
        if got != catalog:
            raise Failure("version-drift", f"installed {got}, catalog {catalog}")
        state = "upgraded"
    check_mcp(codex)
    return state, installed, catalog


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--codex", default="codex", help="Codex CLI executable")
    ap.add_argument("--marketplace", default=DEFAULT_MARKETPLACE)
    ap.add_argument("--source-url", default=SOURCE_URL,
                    help="expected plugin source URL ('' to skip URL check)")
    ap.add_argument("--timeout", type=float, default=300)
    a = ap.parse_args(argv)
    result = {"plugin": PLUGIN, "marketplace": a.marketplace}
    try:
        state, installed, catalog = upgrade(Codex(a.codex, a.timeout), a.marketplace,
                                            a.source_url)
        result.update(state=state, ready=True, previous=installed, version=catalog)
    except Failure as f:
        state = f.state
        result.update(state=state, ready=False, detail=f.detail)
    print(json.dumps(result, sort_keys=True))
    return EXIT[state]


if __name__ == "__main__":
    sys.exit(main())
