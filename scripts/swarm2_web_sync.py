#!/usr/bin/env python3
"""Plan an offline overlay ZIP that syncs the official working-with-swarm2 skill
into a private, App-backed ChatGPT web Swarm2 plugin.

Never authenticates, fetches or uploads. The caller verifies account identity,
private ownership, App binding, release provenance and source revision first.
See docs/swarm2-chatgpt-web.md.
"""

import argparse
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath


PRODUCT = "swarm2"
SKILL = "working-with-swarm2"
SKILL_PREFIX = PurePosixPath("skills", SKILL)
CATALOGS = (".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json")
PACKAGE = PurePosixPath("plugins", PRODUCT)
ACCOUNT_MANIFESTS = ("plugin.json", ".codex-plugin/plugin.json")
UPSTREAM_MANIFESTS = (".codex-plugin/plugin.json", "plugin.json")
SKILL_PATHS = {"./skills/", "./skills", "skills", "skills/"}
# Manifest keys that would carry raw MCP descriptors or hooks into the upload.
RAW_KEYS = {"mcpServers", "hooks"}
VERSION = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
ZIP_TIME = (1980, 1, 1, 0, 0, 0)


class SyncError(Exception):
    pass


def version_tuple(value, where):
    match = VERSION.match(value) if isinstance(value, str) else None
    if not match:
        raise SyncError(f"{where}: version must be MAJOR.MINOR.PATCH")
    return tuple(int(part) for part in match.groups())


def safe_dir(path, where):
    if path.is_symlink() or not path.is_dir():
        raise SyncError(f"{where}: must be a real directory")
    return path


def read_json(path, where):
    if path.is_symlink():
        raise SyncError(f"{where}: symlinks are not allowed")
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise SyncError(f"{where}: unreadable JSON ({error.__class__.__name__})") from None
    if not isinstance(document, dict):
        raise SyncError(f"{where}: must be a JSON object")
    return document


def markdown_files(root, where):
    """Map relative POSIX path -> bytes for every markdown file below root."""
    files = {}
    if not root.exists() and not root.is_symlink():
        return files
    safe_dir(root, where)
    for path in sorted(root.rglob("*")):
        relative = path.relative_to(root)
        if path.is_symlink():
            raise SyncError(f"{where}/{relative.as_posix()}: symlinks are not allowed")
        if path.is_file() and path.suffix == ".md":
            files[relative.as_posix()] = path.read_bytes()
    return files


def upstream_package(catalog):
    safe_dir(catalog, "catalog")
    for relative in CATALOGS:
        entries = read_json(catalog / relative, relative).get("plugins")
        listings = [entry for entry in entries or [] if isinstance(entry, dict) and entry.get("name") == PRODUCT]
        if len(listings) != 1:
            raise SyncError(f"{relative}: expected exactly one official {PRODUCT} listing")
    package = catalog / PACKAGE
    for part in (catalog / "plugins", package):
        safe_dir(part, PACKAGE.as_posix())
    return package


def package_release(package, where):
    for relative in UPSTREAM_MANIFESTS:
        path = package / relative
        if path.exists() or path.is_symlink():
            manifest = read_json(path, f"{where}/{relative}")
            if manifest.get("name") != PRODUCT:
                raise SyncError(f"{where}/{relative}: not the official {PRODUCT} package")
            version = manifest.get("version")
            skills = markdown_files(package / SKILL_PREFIX, f"{where}/{SKILL_PREFIX}")
            if "SKILL.md" not in skills:
                raise SyncError(f"{where}: {SKILL_PREFIX}/SKILL.md is missing")
            return version, version_tuple(version, f"{where}/{relative}"), skills
    raise SyncError(f"{where}: no plugin manifest")


def account_manifests(account):
    safe_dir(account, "account")
    found = {}
    for relative in ACCOUNT_MANIFESTS:
        path = account / relative
        if path.is_symlink() or (relative.startswith(".") and (account / ".codex-plugin").is_symlink()):
            raise SyncError(f"account/{relative}: symlinks are not allowed")
        if path.exists():
            found[relative] = read_json(path, f"account/{relative}")
    if not found:
        raise SyncError("account: no plugin.json or .codex-plugin/plugin.json (unsupported layout)")
    versions = set()
    names = set()
    for relative, manifest in found.items():
        if RAW_KEYS & manifest.keys():
            raise SyncError(f"account/{relative}: declares raw MCP servers or hooks (unsupported layout)")
        if manifest.get("skills", "./skills/") not in SKILL_PATHS:
            raise SyncError(f"account/{relative}: skills path must be ./skills/ (unsupported layout)")
        versions.add(manifest.get("version"))
        names.add(manifest.get("name"))
    if len(versions) != 1 or len(names) != 1:
        raise SyncError("account: manifests disagree on name or version")
    version = versions.pop()
    major, minor, patch = version_tuple(version, "account manifest")
    return found, version, f"{major}.{minor}.{patch + 1}"


def safe_output(out, roots):
    if out.suffix != ".zip":
        raise SyncError("output: must end with .zip")
    if out.exists() or out.is_symlink():
        raise SyncError("output: already exists; refusing to overwrite")
    parent = out.parent
    if parent.is_symlink() or not parent.is_dir():
        raise SyncError("output: parent must be an existing real directory")
    resolved = parent.resolve() / out.name
    for root in roots:
        if root is not None and resolved.is_relative_to(root.resolve()):
            raise SyncError("output: must be outside the catalog, account and previous directories")
    return resolved


def digest(data):
    return hashlib.sha256(data).hexdigest()


def plan(catalog, account, previous=None, expected_release_id=None):
    package = upstream_package(catalog)
    upstream_version, upstream_tuple, upstream = package_release(package, "catalog")
    release_id = f"{PRODUCT}@{upstream_version}"
    if expected_release_id is not None and expected_release_id != release_id:
        raise SyncError(f"catalog: release {release_id} does not match expected_release_id")
    manifests, account_version, next_version = account_manifests(account)
    current = markdown_files(account / SKILL_PREFIX, f"account/{SKILL_PREFIX}")

    baseline = None
    if previous is not None:
        previous_version, previous_tuple, baseline = package_release(previous, "previous")
        if upstream_tuple < previous_tuple:
            raise SyncError(f"catalog: {upstream_version} would downgrade previous {previous_version}")

    result = {
        "release_id": release_id,
        "account_version": account_version,
        "files": [],
        "delete_paths": [],
    }
    if current == upstream:
        return dict(result, status="unchanged"), None
    if current:
        if baseline is None:
            raise SyncError("account: skill differs from upstream; a previous baseline is required")
        drifted = sorted(path for path in current.keys() | baseline.keys() if current.get(path) != baseline.get(path))
        if drifted:
            listed = ", ".join(f"{SKILL_PREFIX}/{path}" for path in drifted)
            raise SyncError(f"account: local skill edits detected, refusing: {listed}")
        result["delete_paths"] = [f"{SKILL_PREFIX}/{path}" for path in sorted(current.keys() - upstream.keys())]

    entries = {}
    for relative, manifest in manifests.items():
        entries[relative] = (json.dumps(dict(manifest, version=next_version), indent=2) + "\n").encode("utf-8")
    for relative, data in upstream.items():
        entries[f"{SKILL_PREFIX}/{relative}"] = data
    result.update(
        status="first_import" if not current else "update",
        next_account_version=next_version,
        files=[{"path": path, "sha256": digest(data)} for path, data in sorted(entries.items())],
    )
    return result, entries


def write_zip(out, entries):
    temporary = out.with_name(f".{out.name}.partial")
    if temporary.exists() or temporary.is_symlink():
        raise SyncError("output: stale partial file present")
    try:
        with zipfile.ZipFile(temporary, "x", zipfile.ZIP_DEFLATED) as archive:
            for path, data in sorted(entries.items()):
                info = zipfile.ZipInfo(path, ZIP_TIME)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                archive.writestr(info, data)
        temporary.rename(out)
    finally:
        temporary.unlink(missing_ok=True)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--catalog", required=True, type=Path, help="trusted catalog checkout root")
    parser.add_argument("--account", required=True, type=Path, help="private readback of the current app plugin files")
    parser.add_argument("--previous", type=Path, help="previous trusted plugins/swarm2 package (drift baseline)")
    parser.add_argument("--expected-release-id", help="for example swarm2@0.6.314")
    parser.add_argument("--out", required=True, type=Path, help="new overlay ZIP path outside all inputs")
    args = parser.parse_args(argv)
    try:
        out = safe_output(args.out, (args.catalog, args.account, args.previous))
        result, entries = plan(args.catalog, args.account, args.previous, args.expected_release_id)
        if entries is not None:
            write_zip(out, entries)
            result["zip"] = str(out)
    except SyncError as error:
        print(json.dumps({"status": "refused", "reason": str(error)}), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
