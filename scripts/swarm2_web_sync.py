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
import os
import re
import stat
import sys
import tempfile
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
VERSION = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
ZIP_TIME = (1980, 1, 1, 0, 0, 0)


class SyncError(Exception):
    pass


def version_tuple(value, where):
    match = VERSION.match(value) if isinstance(value, str) else None
    if not match:
        raise SyncError(f"{where}: version must be MAJOR.MINOR.PATCH")
    return tuple(int(part) for part in match.groups())


def safe_name(relative, where):
    """Reject names that are unsafe as ZIP entries or account paths."""
    name = str(relative)
    parts = name.split("/")
    try:
        name.encode("utf-8")
    except UnicodeEncodeError:
        raise SyncError(f"{where}: unsafe file name") from None
    if "\\" in name or name.startswith("/") or any(part in ("", ".", "..") for part in parts):
        raise SyncError(f"{where}: unsafe file name")
    if any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise SyncError(f"{where}: unsafe file name")
    return name


def lookup(root, relative, where):
    """lstat every component of relative below root; refuse links. None if absent."""
    path, info = root, None
    for part in PurePosixPath(relative).parts:
        if info is not None and not stat.S_ISDIR(info.st_mode):
            raise SyncError(f"{where}: a parent is not a directory")
        path = path / part
        try:
            info = os.lstat(path)
        except FileNotFoundError:
            return path, None
        except OSError as error:
            raise SyncError(f"{where}: unreadable ({error.__class__.__name__})") from None
        if stat.S_ISLNK(info.st_mode):
            raise SyncError(f"{where}: symlinks are not allowed")
    return path, info


def safe_root(path, where):
    try:
        info = os.lstat(path)
    except OSError:
        raise SyncError(f"{where}: must be a real directory") from None
    if not stat.S_ISDIR(info.st_mode):
        raise SyncError(f"{where}: must be a real directory")
    return path


def require_dir(root, relative, where):
    _, info = lookup(root, relative, where)
    if info is None or not stat.S_ISDIR(info.st_mode):
        raise SyncError(f"{where}: must be a real directory")


def read_file(path, where):
    try:
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    except OSError as error:
        raise SyncError(f"{where}: unreadable ({error.__class__.__name__})") from None
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise SyncError(f"{where}: must be a regular file")
        with os.fdopen(descriptor, "rb", closefd=False) as handle:
            return handle.read()
    except OSError as error:
        raise SyncError(f"{where}: unreadable ({error.__class__.__name__})") from None
    finally:
        os.close(descriptor)


def strict_object(pairs):
    document = {}
    for key, value in pairs:
        if key in document:
            raise ValueError("duplicate key")
        document[key] = value
    return document


def reject_constant(_):
    raise ValueError("non-standard constant")


def read_json(root, relative, where):
    """Read a JSON object at root/relative; None if absent."""
    path, info = lookup(root, relative, where)
    if info is None:
        return None
    if not stat.S_ISREG(info.st_mode):
        raise SyncError(f"{where}: must be a regular file")
    try:
        document = json.loads(read_file(path, where).decode("utf-8"),
                              object_pairs_hook=strict_object, parse_constant=reject_constant)
    except ValueError as error:
        raise SyncError(f"{where}: malformed JSON ({error.__class__.__name__})") from None
    if not isinstance(document, dict):
        raise SyncError(f"{where}: must be a JSON object")
    return document


def skill_files(root, where):
    """Map relative POSIX path -> bytes for the managed skill; None if absent.

    Every entry must be a regular Markdown file or a directory.
    """
    base, info = lookup(root, SKILL_PREFIX, f"{where}/{SKILL_PREFIX}")
    if info is None:
        return None
    if not stat.S_ISDIR(info.st_mode):
        raise SyncError(f"{where}/{SKILL_PREFIX}: must be a real directory")
    files = {}
    pending = [PurePosixPath()]
    while pending:
        directory = pending.pop()
        try:
            with os.scandir(base / directory) as entries:
                children = sorted(entries, key=lambda entry: entry.name)
        except OSError as error:
            raise SyncError(f"{where}/{SKILL_PREFIX}: unreadable ({error.__class__.__name__})") from None
        for entry in children:
            relative = directory / entry.name
            name = safe_name(relative, f"{where}/{SKILL_PREFIX}")
            label = f"{where}/{SKILL_PREFIX}/{name}"
            if entry.is_symlink():
                raise SyncError(f"{label}: symlinks are not allowed")
            if entry.is_dir(follow_symlinks=False):
                pending.append(relative)
            elif not entry.is_file(follow_symlinks=False):
                raise SyncError(f"{label}: not a regular file")
            elif not name.endswith(".md"):
                raise SyncError(f"{label}: non-Markdown file in the managed skill (unsupported)")
            else:
                files[name] = read_file(base / relative, label)
    return files


def upstream_package(catalog):
    safe_root(catalog, "catalog")
    for relative in CATALOGS:
        document = read_json(catalog, relative, relative)
        if document is None:
            raise SyncError(f"{relative}: missing")
        entries = document.get("plugins")
        if not isinstance(entries, list):
            raise SyncError(f"{relative}: plugins must be a list")
        listings = [entry for entry in entries if isinstance(entry, dict) and entry.get("name") == PRODUCT]
        if len(listings) != 1:
            raise SyncError(f"{relative}: expected exactly one official {PRODUCT} listing")
    require_dir(catalog, PACKAGE, PACKAGE.as_posix())
    return catalog / PACKAGE


def package_release(package, where):
    for relative in UPSTREAM_MANIFESTS:
        manifest = read_json(package, relative, f"{where}/{relative}")
        if manifest is None:
            continue
        if manifest.get("name") != PRODUCT:
            raise SyncError(f"{where}/{relative}: not the official {PRODUCT} package")
        version = manifest.get("version")
        parsed = version_tuple(version, f"{where}/{relative}")
        skills = skill_files(package, where)
        if not skills or "SKILL.md" not in skills:
            raise SyncError(f"{where}: {SKILL_PREFIX}/SKILL.md is missing")
        return version, parsed, skills
    raise SyncError(f"{where}: no plugin manifest")


def account_manifests(account):
    safe_root(account, "account")
    found = {}
    for relative in ACCOUNT_MANIFESTS:
        manifest = read_json(account, relative, f"account/{relative}")
        if manifest is not None:
            found[relative] = manifest
    if not found:
        raise SyncError("account: no plugin.json or .codex-plugin/plugin.json (unsupported layout)")
    versions = set()
    names = set()
    for relative, manifest in found.items():
        if RAW_KEYS & manifest.keys():
            raise SyncError(f"account/{relative}: declares raw MCP servers or hooks (unsupported layout)")
        skills = manifest.get("skills", "./skills/")
        if not isinstance(skills, str) or skills not in SKILL_PATHS:
            raise SyncError(f"account/{relative}: skills path must be ./skills/ (unsupported layout)")
        name = manifest.get("name")
        if not isinstance(name, str) or not name.strip():
            raise SyncError(f"account/{relative}: name must be a non-empty string")
        version_tuple(manifest.get("version"), f"account/{relative}")
        versions.add(manifest["version"])
        names.add(name)
    if len(versions) != 1 or len(names) != 1:
        raise SyncError("account: manifests disagree on name or version")
    version = versions.pop()
    major, minor, patch = version_tuple(version, "account manifest")
    return found, version, f"{major}.{minor}.{patch + 1}"


def safe_output(out, roots):
    if out.suffix != ".zip":
        raise SyncError("output: must end with .zip")
    if os.path.lexists(out):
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


def plan(catalog, account, previous=None, expected_catalog_version=None):
    package = upstream_package(catalog)
    upstream_version, upstream_tuple, upstream = package_release(package, "catalog")
    if expected_catalog_version is not None and expected_catalog_version != upstream_version:
        raise SyncError("catalog: plugins/swarm2 version does not match --expected-catalog-version")
    manifests, account_version, next_version = account_manifests(account)
    current = skill_files(account, "account")

    baseline = None
    if previous is not None:
        safe_root(previous, "previous")
        previous_version, previous_tuple, baseline = package_release(previous, "previous")
        if upstream_tuple < previous_tuple:
            raise SyncError(f"catalog: {upstream_version} would downgrade previous {previous_version}")
        if upstream_tuple == previous_tuple and upstream != baseline:
            raise SyncError(f"catalog: skill differs from previous at the same version {upstream_version}")

    result = {
        "catalog_version": upstream_version,
        "account_version": account_version,
        "files": [],
        "delete_paths": [],
    }
    if current == upstream:
        return dict(result, status="unchanged"), None
    if baseline is not None:
        if current is None:
            raise SyncError(f"account: managed {SKILL_PREFIX} is missing but a baseline was given (drift), refusing")
        drifted = sorted(path for path in current.keys() | baseline.keys() if current.get(path) != baseline.get(path))
        if drifted:
            listed = ", ".join(f"{SKILL_PREFIX}/{path}" for path in drifted)
            raise SyncError(f"account: local skill edits detected, refusing: {listed}")
        result["delete_paths"] = [f"{SKILL_PREFIX}/{path}" for path in sorted(current.keys() - upstream.keys())]
    elif current is not None:
        raise SyncError("account: skill differs from upstream; a previous baseline is required")

    entries = {}
    for relative, manifest in manifests.items():
        entries[relative] = (json.dumps(dict(manifest, version=next_version), indent=2, ensure_ascii=False)
                             + "\n").encode("utf-8")
    for relative, data in upstream.items():
        entries[f"{SKILL_PREFIX}/{relative}"] = data
    result.update(
        status="first_import" if current is None else "update",
        next_account_version=next_version,
        files=[{"path": path, "sha256": digest(data)} for path, data in sorted(entries.items())],
    )
    return result, entries


def write_zip(out, entries):
    """Write a private temp file beside out, then publish it without ever replacing out."""
    for path in entries:
        safe_name(path, "output")
    descriptor, temporary = tempfile.mkstemp(prefix=f".{out.name}.", suffix=".partial", dir=out.parent)
    try:
        with os.fdopen(descriptor, "wb") as handle:
            with zipfile.ZipFile(handle, "w", zipfile.ZIP_DEFLATED) as archive:
                for path, data in sorted(entries.items()):
                    info = zipfile.ZipInfo(path, ZIP_TIME)
                    info.compress_type = zipfile.ZIP_DEFLATED
                    info.external_attr = 0o644 << 16
                    archive.writestr(info, data)
            handle.flush()
            os.fsync(handle.fileno())
        os.link(temporary, out)
    except FileExistsError:
        raise SyncError("output: already exists; refusing to overwrite") from None
    except OSError as error:
        raise SyncError(f"output: could not write ({error.__class__.__name__})") from None
    finally:
        os.unlink(temporary)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--catalog", required=True, type=Path, help="trusted marketplace checkout root")
    parser.add_argument("--account", required=True, type=Path, help="private readback of the current app plugin files")
    parser.add_argument("--previous", type=Path,
                        help="last verified plugins/swarm2 package (drift baseline); omit for a first import")
    parser.add_argument("--expected-catalog-version", required=True,
                        help="verified plugins/swarm2 version, for example 0.6.314")
    parser.add_argument("--out", required=True, type=Path, help="new overlay ZIP path outside all inputs")
    args = parser.parse_args(argv)
    try:
        out = safe_output(args.out, (args.catalog, args.account, args.previous))
        result, entries = plan(args.catalog, args.account, args.previous, args.expected_catalog_version)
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
