#!/usr/bin/env python3
"""Offline catalog integrity checks; never authenticate or fetch private sources."""

import argparse
import json
import re
from pathlib import Path, PurePosixPath


CATALOG_URL = "https://github.com/Netconnect-NCY/claude-plugins.git"
REQUIRED_PRODUCTS = {"swarm2", "sunday", "ssh-fleet", "ssh-fleet-connect", "golden-path", "odoo", "netconnect"}
CATALOGS = {
    "claude_code": ("netconnect", ".claude-plugin/marketplace.json"),
    "codex": ("netconnect-claude-plugins", ".agents/plugins/marketplace.json"),
}
MANIFESTS = ("plugin.json", ".codex-plugin/plugin.json", ".claude-plugin/plugin.json")
PACKAGE_STATES = {"compatible", "repairs_pending", "blocked", "not_packaged"}
SENSITIVE_NAMES = {"credentials.json", "tokens.json", "token.json", "session.json", "cookies.json", "journal.md"}
SENSITIVE_DIRECTORIES = {".git", "node_modules", "tenant-data", "private", "ops-notes", "private-operations"}
SENSITIVE_KEYS = {"clientsecret", "client_secret", "access_token", "refresh_token", "password", "privatekey", "private_key", "tenant_id", "user_id"}
PRIVATE_KEY = re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")
APP_ID = re.compile(r"(?:asdk_app_|connector_|templated_apps_)[A-Za-z0-9][A-Za-z0-9_-]*")
PLACEHOLDER = re.compile(r"(?:\$\{[^}]+\}|<[^>]+>|REPLACE_ME|YOUR_[A-Z_]+|example(?:[-_].*)?)", re.IGNORECASE)
NATIVE_MANIFEST = ".codex-plugin/plugin.json"
# Root files that portable Codex loaders prefer over the native descriptor.
MASKING_FILES = ("plugin.json", "mcp.json")
# Keys a native server descriptor may declare: one public OAuth HTTP connection, optionally explicitly enabled.
NATIVE_SERVER_KEYS = {"url", "oauth", "scopes", "enabled"}
# Products whose Codex listing must stay on the native layout, with their public connection details.
NATIVE_LISTINGS = {
    "odoo": {
        "server": "odoo",
        "url": "https://odoo-mcp.netconnect.ro/mcp",
        "client_id": "odoo-migration-mcp",
        "scopes": {"openid", "profile", "email"},
        "skill": "working-with-odoo",
    },
    "sunday": {
        "server": "sunday",
        "url": "https://sunday.work/api/v1/mcp/rpc",
        "client_id": "sunday-mcp",
        "scopes": {"openid", "profile", "email", "offline_access"},
        "skill": "working-with-sunday",
    },
    "swarm2": {
        "server": "swarm2",
        "url": "https://swarm2-mcp.netconnect.ro/mcp",
        "client_id": "swarm2-mcp",
        "scopes": {"openid", "offline_access", "swarm2.read", "swarm2.write"},
        "skill": "working-with-swarm2",
    },
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def normalized_url(value):
    return value.rstrip("/").removesuffix(".git") if isinstance(value, str) else None


def normalized_path(value):
    if not isinstance(value, str) or not value or "\\" in value:
        return None
    path = PurePosixPath(value)
    if path.is_absolute() or ".." in path.parts:
        return None
    return path.as_posix()


def contained_path(root, relative):
    """Reject traversal and symlinks before reading any package contents."""
    path = normalized_path(relative)
    if path is None:
        return None
    target = root / path
    current = root
    for part in PurePosixPath(path).parts:
        current = current / part
        if current.is_symlink():
            return None
    return target if target.resolve().is_relative_to(root.resolve()) else None


def sensitive_json(value):
    if isinstance(value, dict):
        # Schema definitions and explicit example placeholders are not stored credentials.
        # This is a mistake detector, not a complete secret/content scanner.
        def material(child):
            if isinstance(child, str):
                return bool(child.strip()) and not PLACEHOLDER.fullmatch(child.strip())
            return type(child) in (int, float)
        return any((key.lower() in SENSITIVE_KEYS and material(child)) or sensitive_json(child)
                   for key, child in value.items())
    if isinstance(value, list):
        return any(sensitive_json(child) for child in value)
    return False


def check_app_references(document, relative, errors):
    """Validate supported non-secret app references, never invent or resolve IDs."""
    apps = document.get("apps") if isinstance(document, dict) else None
    if not isinstance(apps, dict):
        errors.append(f"{relative}: app reference manifest needs an apps object")
        return
    for entry in apps.values():
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not APP_ID.fullmatch(entry["id"]):
            errors.append(f"{relative}: app reference needs a supported registered app ID")
            continue
        if any(flag in entry and type(entry[flag]) is not bool for flag in ("required", "optional")):
            errors.append(f"{relative}: app reference required/optional flags must be booleans")


def check_manifest_references(root, package, manifest, relative, errors):
    """Resolve known file/directory declarations without importing or executing code."""
    if not isinstance(manifest, dict):
        errors.append(f"{relative}: package manifest must be an object")
        return
    layers = [manifest]
    extension = manifest.get("extensions", {}).get("com.openai") if isinstance(manifest.get("extensions", {}), dict) else None
    if isinstance(extension, dict):
        layers.append(extension)
    for layer in layers:
        references = [(key, layer[key]) for key in ("skills", "mcpServers", "apps", "hooks", "types", "onboardingSkill") if key in layer]
        interface = layer.get("interface")
        if isinstance(interface, dict):
            references += [(key, interface[key]) for key in ("composerIcon", "logo") if key in interface]
        for key, value in references:
            # Inline MCP/hook configurations are also valid; this check is for paths.
            values = value if isinstance(value, list) else [value]
            for item in values:
                if not isinstance(item, str):
                    continue
                target = contained_path(package, item)
                if target is None or not target.exists():
                    errors.append(f"{relative}: {key} references a missing or unsafe package path")


def check_package_privacy(root, package, errors):
    # This detects risky artifacts, not all possible confidential prose. Source review remains required.
    for path in package.rglob("*"):
        relative = path.relative_to(root).as_posix()
        if path.is_symlink():
            errors.append(f"{relative}: symlinks are not allowed in public packages")
            continue
        if any(part.lower() in SENSITIVE_DIRECTORIES for part in path.relative_to(package).parts):
            errors.append(f"{relative}: private/runtime artifact is not allowed in a public package")
            continue
        if not path.is_file():
            continue
        name = path.name.lower()
        if name in SENSITIVE_NAMES or name.startswith(".env") or path.suffix.lower() in {".pem", ".key", ".p12", ".pfx", ".sqlite", ".db"}:
            errors.append(f"{relative}: private/runtime artifact is not allowed in a public package")
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # Binary assets are permitted; filenames are still checked.
        if PRIVATE_KEY.search(content):
            errors.append(f"{relative}: private key material is not allowed")
        if path.suffix == ".json":
            try:
                document = json.loads(content)
            except json.JSONDecodeError:
                errors.append(f"{relative}: invalid package JSON")
                continue
            if sensitive_json(document):
                errors.append(f"{relative}: embedded credentials or tenant/user data are not allowed")
            if name == ".app.json":
                check_app_references(document, relative, errors)


def package_json(package, relative):
    """Return a contained regular file's JSON, or None when it is unsafe, missing or malformed."""
    path = contained_path(package, relative)
    if path is None or not path.is_file():
        return None
    try:
        return read_json(path)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None


def check_native_listing(name, package, spec, errors):
    """Keep a native Codex listing from regressing to a masked, disconnected or skill-less layout."""
    for masking in MASKING_FILES:
        path = package / masking
        if path.exists() or path.is_symlink():
            errors.append(f"{name}: root {masking} masks the native Codex descriptor")
    manifest = package_json(package, NATIVE_MANIFEST)
    if not isinstance(manifest, dict):
        errors.append(f"{name}/codex: native {NATIVE_MANIFEST} is required")
        return
    servers = manifest.get("mcpServers")
    if isinstance(servers, str):
        # A referenced configuration must live inside the package, never in a masking root file.
        document = package_json(package, servers) if normalized_path(servers) not in MASKING_FILES else None
        servers = document.get("mcpServers") if isinstance(document, dict) else None
    server = servers.get(spec["server"]) if isinstance(servers, dict) and len(servers) == 1 else None
    if not isinstance(server, dict):
        errors.append(f"{name}/codex: native manifest must define exactly one {spec['server']} MCP server")
    else:
        oauth, scopes = server.get("oauth"), server.get("scopes")
        if server.get("url") != spec["url"]:
            errors.append(f"{name}/codex: {spec['server']} MCP server URL changed unexpectedly")
        extra = sorted(str(key) for key in server if key not in NATIVE_SERVER_KEYS)
        if extra:
            errors.append(f"{name}/codex: {spec['server']} MCP server declares unsupported keys: {', '.join(extra)}")
        if "enabled" in server and server["enabled"] is not True:
            errors.append(f"{name}/codex: {spec['server']} MCP server must not be disabled")
        if not isinstance(oauth, dict) or oauth != {"client_id": spec["client_id"]}:
            errors.append(f"{name}/codex: {spec['server']} MCP server OAuth client changed unexpectedly")
        if (not isinstance(scopes, list) or not all(isinstance(scope, str) for scope in scopes)
                or len(set(scopes)) != len(scopes) or set(scopes) != spec["scopes"]):
            errors.append(f"{name}/codex: {spec['server']} MCP server OAuth scopes changed unexpectedly")
    skills = manifest.get("skills")
    found = False
    for item in skills if isinstance(skills, list) else [skills]:
        base = contained_path(package, item)
        if base is not None and base.is_dir():
            skill = contained_path(package, PurePosixPath(normalized_path(item), spec["skill"], "SKILL.md").as_posix())
            found = found or (skill is not None and skill.is_file() and skill.stat().st_size > 0)
    if not found:
        errors.append(f"{name}/codex: {spec['skill']} skill is not discoverable")


def expected_source(distribution, client):
    kind = distribution.get("kind")
    if kind == "local":
        path = normalized_path(distribution.get("path"))
        return ("local", path) if client == "claude_code" else ("git-subdir", normalized_url(CATALOG_URL), path)
    if kind == "url":
        return ("url", normalized_url(distribution.get("url")))
    if kind == "git-subdir":
        return ("git-subdir", normalized_url(distribution.get("url")), normalized_path(distribution.get("path")))
    return None


def actual_source(source):
    if isinstance(source, str):
        return ("local", normalized_path(source))
    if not isinstance(source, dict):
        return None
    kind = source.get("source")
    if kind == "url":
        return (kind, normalized_url(source.get("url")))
    if kind == "git-subdir":
        return (kind, normalized_url(source.get("url")), normalized_path(source.get("path")))
    return None


def validate(root):
    root = Path(root).resolve()
    errors = []

    def load(relative):
        path = contained_path(root, relative)
        if path is None or not path.is_file():
            errors.append(f"{relative}: missing or unsafe local file")
            return None
        try:
            return read_json(path)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            errors.append(f"{relative}: cannot read valid JSON")
            return None

    inventory = load("catalog/plugin-readiness.json")
    if not isinstance(inventory, dict):
        return errors or ["inventory must be an object"]
    if inventory.get("schema_version") != 1:
        errors.append("inventory: unsupported schema_version")
    if sensitive_json(inventory):
        errors.append("inventory: embedded credentials or tenant/user data are not allowed")
    records = inventory.get("plugins")
    if not isinstance(records, list):
        return errors + ["inventory: plugins must be an array"]
    by_name = {}
    for record in records:
        if not isinstance(record, dict) or not isinstance(record.get("name"), str):
            errors.append("inventory: every product needs a name")
            continue
        name = record["name"]
        if name in by_name:
            errors.append(f"inventory: duplicate product {name}")
        by_name[name] = record
    missing = REQUIRED_PRODUCTS - by_name.keys()
    if missing:
        errors.append("inventory: missing required products: " + ", ".join(sorted(missing)))

    packages = {}
    for name, record in by_name.items():
        distribution = record.get("distribution")
        clients = record.get("clients")
        if not isinstance(distribution, dict) or not isinstance(clients, dict):
            errors.append(f"{name}: distribution and clients must be objects")
            continue
        kind = distribution.get("kind")
        if kind == "none" and record.get("canonical_source") != {"status": "private_mapping_not_published"}:
            errors.append(f"{name}: keep private implementation mappings out of an unpackaged product record")
        if kind not in {"local", "url", "git-subdir", "none"}:
            errors.append(f"{name}: unsupported distribution kind")
        if kind in {"url", "git-subdir"}:
            url = distribution.get("url", "")
            if not isinstance(url, str) or not re.fullmatch(r"https://github\.com/[\w.-]+/[\w.-]+(?:\.git)?", url):
                errors.append(f"{name}: external source must be a public-safe GitHub repository URL")
            if distribution.get("access") != "github_repository_permission_required":
                errors.append(f"{name}: external private source must declare GitHub repository access")
            if distribution.get("privacy") != "private_source_do_not_copy_into_public_catalog":
                errors.append(f"{name}: external private source must retain its publication boundary")
        if kind == "local":
            rel = distribution.get("path")
            package = contained_path(root, rel)
            if package is None or not package.is_dir() or not normalized_path(rel).startswith("plugins/"):
                errors.append(f"{name}: local package path is missing or unsafe")
            else:
                packages[name] = package
                check_package_privacy(root, package, errors)
                config = distribution.get("mcp_config")
                if config is not None:
                    path = contained_path(package, config)
                    if path is None:
                        errors.append(f"{name}: MCP configuration path is unsafe")
                    else:
                        document = load(path.relative_to(root).as_posix())
                        if not isinstance(document, dict) or not isinstance(document.get("mcpServers"), dict) or not document["mcpServers"]:
                            errors.append(f"{name}: declared MCP configuration must contain a server")
        for client in CATALOGS:
            state = clients.get(client)
            if not isinstance(state, dict) or type(state.get("listed")) is not bool or state.get("package_status") not in PACKAGE_STATES:
                errors.append(f"{name}/{client}: invalid client readiness")
                continue
            if state["package_status"] == "compatible" and not state["listed"]:
                errors.append(f"{name}/{client}: compatible package must be listed")
            if state["listed"] and kind == "none":
                errors.append(f"{name}/{client}: cannot list a package that does not exist")
            if state["package_status"] != "compatible" and not state.get("reason"):
                errors.append(f"{name}/{client}: non-ready state needs a reason")
            if client == "codex" and state["listed"] and name in packages and name in NATIVE_LISTINGS:
                check_native_listing(name, packages[name], NATIVE_LISTINGS[name], errors)
            if state["listed"] and name in packages:
                declared = state.get("manifest")
                # A generated package may move between layouts; a list names every accepted one.
                candidates = [declared] if isinstance(declared, str) else declared
                if (not isinstance(candidates, list) or not candidates
                        or not all(isinstance(item, str) and item in MANIFESTS for item in candidates)
                        or len(set(candidates)) != len(candidates)):
                    errors.append(f"{name}/{client}: no supported manifest declared")
                    continue
                if isinstance(declared, list):
                    candidates = [item for item in candidates
                                  if (packages[name] / item).is_file() and not (packages[name] / item).is_symlink()]
                    if not candidates:
                        errors.append(f"{name}/{client}: declared manifest is missing")
                        continue
                for item in candidates:
                    relative = (packages[name].relative_to(root) / item).as_posix()
                    # load() returns None both on failure (already reported) and for a JSON null.
                    reported = len(errors)
                    content = load(relative)
                    if len(errors) > reported:
                        continue
                    if not isinstance(content, dict):
                        errors.append(f"{relative}: package manifest must be an object")
                    elif content.get("name") != name:
                        errors.append(f"{name}/{client}: manifest name disagrees with inventory")
        if not isinstance(record.get("live_checks"), dict) or not isinstance(record.get("cloud"), dict):
            errors.append(f"{name}: keep live checks and cloud availability explicit")

    plugins_dir = root / "plugins"
    registered = {package.relative_to(root).as_posix() for package in packages.values()}
    if plugins_dir.is_dir():
        for path in plugins_dir.iterdir():
            if path.relative_to(root).as_posix() not in registered:
                errors.append(f"{path.relative_to(root)}: undeclared package; do not copy private source into this public repository")

    for client, (catalog_name, relative) in CATALOGS.items():
        declared = inventory.get("catalogs", {}).get(client, {})
        if declared != {"name": catalog_name, "path": relative}:
            errors.append(f"inventory: {client} catalog identity/path changed unexpectedly")
        catalog = load(relative)
        if not isinstance(catalog, dict):
            continue
        if catalog.get("name") != catalog_name:
            errors.append(f"{relative}: catalog name must remain {catalog_name}")
        entries = catalog.get("plugins")
        if not isinstance(entries, list):
            errors.append(f"{relative}: plugins must be an array")
            continue
        seen = set()
        for entry in entries:
            if not isinstance(entry, dict) or not isinstance(entry.get("name"), str):
                errors.append(f"{relative}: every entry needs a name")
                continue
            name = entry["name"]
            if name in seen:
                errors.append(f"{relative}: duplicate plugin {name}")
            seen.add(name)
            record = by_name.get(name)
            if record is None:
                errors.append(f"{relative}: {name} is missing from the inventory")
                continue
            state = record.get("clients", {}).get(client, {})
            if not state.get("listed"):
                errors.append(f"{relative}: {name} is listed before it is ready for this catalog")
            distribution = record.get("distribution", {})
            if actual_source(entry.get("source")) != expected_source(distribution, client):
                errors.append(f"{relative}: {name} source does not resolve to its declared distribution")
            if state.get("source_sha") is not None:
                source = entry.get("source")
                expected_sha = state["source_sha"]
                if not isinstance(expected_sha, str) or not re.fullmatch(r"[0-9a-f]{40}", expected_sha):
                    errors.append(f"{name}/{client}: reviewed source pin must be a full commit SHA")
                elif not isinstance(source, dict) or source.get("sha") != expected_sha:
                    errors.append(f"{relative}: {name} must retain its reviewed source pin")
            if client == "codex":
                if entry.get("policy") != {"installation": "AVAILABLE", "authentication": "ON_INSTALL"}:
                    errors.append(f"{relative}: {name} must preserve installation/authentication policy")
                if not re.fullmatch(r"\d+\.\d+\.\d+", str(entry.get("version", ""))):
                    errors.append(f"{relative}: {name} needs a release version")
            if name in packages:
                versions = set()
                for manifest in MANIFESTS:
                    path = packages[name] / manifest
                    if path.is_file() and not path.is_symlink():
                        reported = len(errors)
                        content = load(path.relative_to(root).as_posix())
                        if len(errors) > reported:
                            continue
                        # Also reports manifests that are not JSON objects, including null.
                        check_manifest_references(root, packages[name], content, path.relative_to(root).as_posix(), errors)
                        version = content.get("version") if isinstance(content, dict) else None
                        if not isinstance(version, str):
                            errors.append(f"{name}: manifest version must be a string")
                        else:
                            versions.add(version)
                if len(versions) != 1 or not all(isinstance(v, str) and re.fullmatch(r"\d+\.\d+\.\d+", v) for v in versions):
                    errors.append(f"{name}: local manifest versions must agree")
                elif client == "codex" and entry.get("version") not in versions:
                    errors.append(f"{relative}: {name} version differs from its local package")
        expected = {name for name, record in by_name.items() if record.get("clients", {}).get(client, {}).get("listed")}
        for name in sorted(expected - seen):
            errors.append(f"{relative}: missing required plugin {name} (possible catalog overwrite)")
    return sorted(set(errors))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path, help="catalog root (same as --root)")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    errors = validate(args.directory or args.root)
    if errors:
        for error in errors:
            print(f"ERROR: {error}")
        return 1
    print("Catalog integrity passed. Private source access and live OAuth/tool operations were not tested.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
