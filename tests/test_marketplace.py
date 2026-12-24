"""Regressions for omitted plugins, publisher overwrites and unsafe public artifacts."""

import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("check_marketplace", ROOT / "scripts/check_marketplace.py")
CHECK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECK)
SWARM = "plugins/swarm2"


class MarketplaceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "catalog"
        shutil.copytree(ROOT, self.root, ignore=shutil.ignore_patterns(".git", "__pycache__"))

    def change_json(self, path, change):
        file = self.root / path
        document = json.loads(file.read_text())
        change(document)
        file.write_text(json.dumps(document))

    def assert_invalid(self, phrase):
        errors = CHECK.validate(self.root)
        self.assertTrue(any(phrase in error for error in errors), errors)
        return errors

    def test_current_catalog_and_inventory_agree(self):
        self.assertEqual(CHECK.validate(self.root), [])

    def test_missing_ready_native_entry_is_rejected(self):
        self.change_json(".agents/plugins/marketplace.json",
                         lambda d: d.update(plugins=[p for p in d["plugins"] if p["name"] != "ssh-fleet"]))
        self.assert_invalid("missing required plugin ssh-fleet")

    def test_publisher_replacing_the_shared_catalog_with_only_its_entry_is_rejected(self):
        self.change_json(".agents/plugins/marketplace.json",
                         lambda d: d.update(plugins=[p for p in d["plugins"] if p["name"] == "swarm2"]))
        errors = self.assert_invalid("possible catalog overwrite")
        for name in ("sunday", "odoo", "ssh-fleet", "ssh-fleet-connect", "golden-path"):
            self.assertTrue(any(f"missing required plugin {name}" in error for error in errors))

    def test_reviewed_external_source_pin_cannot_disappear(self):
        self.change_json(".agents/plugins/marketplace.json",
                         lambda d: next(p for p in d["plugins"] if p["name"] == "golden-path")["source"].pop("sha"))
        self.assert_invalid("golden-path must retain its reviewed source pin")

    def test_ready_product_cannot_be_hidden_by_changing_both_catalog_and_inventory(self):
        self.change_json(".agents/plugins/marketplace.json",
                         lambda d: d.update(plugins=[p for p in d["plugins"] if p["name"] != "sunday"]))
        def hide(document):
            next(p for p in document["plugins"] if p["name"] == "sunday")["clients"]["codex"]["listed"] = False
        self.change_json("catalog/plugin-readiness.json", hide)
        self.assert_invalid("compatible package must be listed")

    def test_required_product_cannot_disappear_from_inventory(self):
        self.change_json("catalog/plugin-readiness.json",
                         lambda d: d.update(plugins=[p for p in d["plugins"] if p["name"] != "odoo"]))
        self.assert_invalid("missing required products: odoo")

    def test_duplicate_catalog_entry_is_rejected(self):
        def duplicate_swarm2(document):
            plugins = document["plugins"]
            plugins.append(next(plugin for plugin in plugins if plugin["name"] == "swarm2"))

        self.change_json(".agents/plugins/marketplace.json", duplicate_swarm2)
        self.assert_invalid("duplicate plugin swarm2")

    def test_nonexistent_package_cannot_be_advertised(self):
        self.change_json("catalog/plugin-readiness.json", lambda d: d["plugins"].append({
            "name": "pending", "canonical_source": {"status": "private_mapping_not_published"},
            "distribution": {"kind": "none"}, "cloud": {}, "live_checks": {},
            "clients": {client: {"listed": False, "package_status": "not_packaged", "reason": "Pending"}
                        for client in CHECK.CATALOGS}}))
        self.change_json(".agents/plugins/marketplace.json", lambda d: d["plugins"].append({
            "name": "pending", "version": "1.0.0", "source": {"source": "git-subdir", "url": CHECK.CATALOG_URL, "path": "plugins/pending"}}))
        self.assert_invalid("pending is listed before it is ready")

    def test_odoo_native_static_client_is_required(self):
        self.change_json("plugins/odoo/.codex-plugin/plugin.json",
                         lambda d: d["mcpServers"]["odoo"].pop("oauth"))
        self.assert_invalid("odoo MCP server OAuth client changed unexpectedly")

    def test_odoo_native_descriptor_must_not_be_masked(self):
        shutil.copyfile(self.root / "plugins/odoo/openai/mcp.json", self.root / "plugins/odoo/mcp.json")
        self.assert_invalid("odoo: root mcp.json masks the native Codex descriptor")

    def test_unresolvable_local_source_is_rejected(self):
        self.change_json(".claude-plugin/marketplace.json",
                         lambda d: next(p for p in d["plugins"] if p["name"] == "sunday").update(source="./plugins/missing"))
        self.assert_invalid("sunday source does not resolve")

    def test_missing_local_manifest_is_rejected(self):
        (self.root / "plugins/ssh-fleet-connect/.claude-plugin/plugin.json").unlink()
        self.assert_invalid("missing or unsafe local file")

    def test_declared_mcp_connection_cannot_disappear(self):
        (self.root / "plugins/ssh-fleet-connect/.mcp.json").unlink()
        self.assert_invalid("declared MCP configuration must contain a server")

    def test_manifest_cannot_point_outside_its_package(self):
        self.change_json("plugins/sunday/.codex-plugin/plugin.json", lambda d: d.update(mcpServers="../../private.json"))
        self.assert_invalid("mcpServers references a missing or unsafe package path")

    def test_declared_app_manifest_must_exist(self):
        self.change_json("plugins/sunday/.codex-plugin/plugin.json", lambda d: d.update(apps="./.app.json"))
        self.assert_invalid("apps references a missing or unsafe package path")

    def test_native_version_must_follow_the_local_package(self):
        self.change_json(".agents/plugins/marketplace.json",
                         lambda d: next(p for p in d["plugins"] if p["name"] == "sunday").update(version="0.0.1"))
        self.assert_invalid("sunday version differs")

    def release_swarm(self, version):
        # A generated release bumps both package manifests and its native catalog entry, never the inventory.
        for name in (".codex-plugin/plugin.json", ".claude-plugin/plugin.json"):
            self.change_json(f"{SWARM}/{name}", lambda d: d.update(version=version))
        self.change_json(".agents/plugins/marketplace.json",
                         lambda d: next(p for p in d["plugins"] if p["name"] == "swarm2").update(version=version))

    def change_native(self, change):
        self.change_json(f"{SWARM}/.codex-plugin/plugin.json", change)

    def change_swarm_server(self, change):
        self.change_native(lambda d: change(d["mcpServers"]["swarm2"]))

    def test_future_native_swarm_release_validates_without_inventory_edits(self):
        self.release_swarm("9.9.9")
        self.assertEqual(CHECK.validate(self.root), [])

    def test_portable_only_swarm_release_is_rejected(self):
        package = self.root / SWARM
        (package / "plugin.json").write_text((package / ".codex-plugin/plugin.json").read_text())
        shutil.rmtree(package / ".codex-plugin")
        self.assert_invalid("swarm2/codex: native .codex-plugin/plugin.json is required")
        self.assert_invalid("swarm2: root plugin.json masks the native Codex descriptor")

    def test_native_swarm_manifest_is_required(self):
        (self.root / SWARM / ".codex-plugin/plugin.json").unlink()
        self.assert_invalid("swarm2/codex: native .codex-plugin/plugin.json is required")

    def test_masking_root_swarm_manifest_is_rejected_even_when_it_agrees(self):
        package = self.root / SWARM
        (package / "plugin.json").write_text((package / ".codex-plugin/plugin.json").read_text())
        self.assert_invalid("swarm2: root plugin.json masks the native Codex descriptor")

    def test_masking_root_swarm_mcp_config_is_rejected_even_when_it_agrees(self):
        package = self.root / SWARM
        servers = json.loads((package / ".codex-plugin/plugin.json").read_text())["mcpServers"]
        (package / "mcp.json").write_text(json.dumps({"mcpServers": servers}))
        self.assert_invalid("swarm2: root mcp.json masks the native Codex descriptor")

    def test_masking_root_swarm_symlink_is_rejected(self):
        (self.root / SWARM / "plugin.json").symlink_to(".codex-plugin/plugin.json")
        self.assert_invalid("swarm2: root plugin.json masks the native Codex descriptor")

    def test_native_swarm_manifest_name_must_match_inventory(self):
        for name, client in ((".codex-plugin/plugin.json", "codex"), (".claude-plugin/plugin.json", "claude_code")):
            with self.subTest(manifest=name):
                self.change_json(f"{SWARM}/{name}", lambda d: d.update(name="swarm3"))
                self.assert_invalid(f"swarm2/{client}: manifest name disagrees with inventory")
                self.change_json(f"{SWARM}/{name}", lambda d: d.update(name="swarm2"))

    def test_native_swarm_manifest_version_must_match_claude_manifest(self):
        self.change_native(lambda d: d.update(version="0.0.1"))
        self.assert_invalid("swarm2: local manifest versions must agree")

    def test_malformed_native_swarm_manifest_is_rejected_without_raising(self):
        for content in ("{not json", "[]", "null", ""):
            with self.subTest(content=content):
                (self.root / SWARM / ".codex-plugin/plugin.json").write_text(content)
                self.assert_invalid("swarm2/codex: native .codex-plugin/plugin.json is required")
        (self.root / SWARM / ".codex-plugin/plugin.json").write_text('{"name": 7, "version": 7}')
        self.assert_invalid("swarm2/codex: native manifest must define exactly one swarm2 MCP server")

    def test_null_swarm_manifest_is_rejected(self):
        (self.root / SWARM / ".codex-plugin/plugin.json").write_text("null")
        self.assert_invalid(f"{SWARM}/.codex-plugin/plugin.json: package manifest must be an object")

    def test_swarm_mcp_server_must_be_exactly_one_swarm2_server(self):
        server = {"url": "https://swarm2-mcp.netconnect.ro/mcp", "oauth": {"client_id": "swarm2-mcp"}, "scopes": []}
        changes = {
            "missing": lambda d: d.pop("mcpServers"),
            "empty": lambda d: d.update(mcpServers={}),
            "null": lambda d: d.update(mcpServers=None),
            "list": lambda d: d.update(mcpServers=[]),
            "null server": lambda d: d.update(mcpServers={"swarm2": None}),
            "renamed": lambda d: d.update(mcpServers={"other": server}),
            "extra": lambda d: d["mcpServers"].update(other=server),
        }
        for label, change in changes.items():
            with self.subTest(change=label):
                original = (self.root / SWARM / ".codex-plugin/plugin.json").read_text()
                self.change_native(change)
                self.assert_invalid("swarm2/codex: native manifest must define exactly one swarm2 MCP server")
                (self.root / SWARM / ".codex-plugin/plugin.json").write_text(original)

    def test_swarm_mcp_server_url_cannot_change(self):
        self.change_swarm_server(lambda s: s.update(url="https://swarm2-mcp.netconnect.ro/other"))
        self.assert_invalid("swarm2/codex: swarm2 MCP server URL changed unexpectedly")

    def test_swarm_mcp_server_oauth_client_cannot_change(self):
        for oauth in ({"client_id": "other"}, {}, None):
            with self.subTest(oauth=oauth):
                self.change_swarm_server(lambda s: s.update(oauth=oauth))
                self.assert_invalid("swarm2/codex: swarm2 MCP server OAuth client changed unexpectedly")

    def test_swarm_mcp_server_scopes_must_be_exact(self):
        scopes = ["openid", "offline_access", "swarm2.read", "swarm2.write"]
        for label, value in (("missing", scopes[:3]), ("duplicate", scopes + ["openid"]),
                             ("extra", scopes + ["swarm2.admin"]), ("absent", None), ("nested", [scopes])):
            with self.subTest(scopes=label):
                self.change_swarm_server(lambda s: s.update(scopes=value))
                self.assert_invalid("swarm2/codex: swarm2 MCP server OAuth scopes changed unexpectedly")
        self.change_swarm_server(lambda s: s.update(scopes=list(reversed(scopes))))
        self.assertEqual(CHECK.validate(self.root), [])

    def test_swarm_mcp_server_oauth_must_be_only_the_public_client(self):
        for field in ({"client_secret": "x"}, {"callbackPort": 33418}, {"clientId": "swarm2-mcp"}):
            with self.subTest(field=field):
                self.change_swarm_server(lambda s: s.update(oauth={"client_id": "swarm2-mcp", **field}))
                self.assert_invalid("swarm2/codex: swarm2 MCP server OAuth client changed unexpectedly")

    def test_swarm_mcp_server_must_not_be_disabled(self):
        for value in (False, "true", 1, None):
            with self.subTest(enabled=value):
                self.change_swarm_server(lambda s: s.update(enabled=value))
                self.assert_invalid("swarm2/codex: swarm2 MCP server must not be disabled")

    def test_swarm_mcp_server_rejects_extensions_and_other_transports(self):
        manifest = self.root / SWARM / ".codex-plugin/plugin.json"
        original = manifest.read_text()
        for key, value in (("extensions", {}), ("command", "invalid"), ("args", []), ("env", {}),
                           ("type", "http"), ("transport", "stdio"), ("headers", {}), ("serverUrl", "x")):
            with self.subTest(key=key):
                self.change_swarm_server(lambda s: s.update({key: value}))
                self.assertEqual(CHECK.validate(self.root),
                                 [f"swarm2/codex: swarm2 MCP server declares unsupported keys: {key}"])
                manifest.write_text(original)

    def test_reviewed_swarm_mcp_server_is_accepted_with_or_without_enabled(self):
        self.assertEqual(CHECK.validate(self.root), [])
        self.change_swarm_server(lambda s: s.update(enabled=True))
        self.assertEqual(CHECK.validate(self.root), [])

    def test_swarm_mcp_servers_may_reference_a_contained_config(self):
        package = self.root / SWARM
        servers = json.loads((package / ".codex-plugin/plugin.json").read_text())["mcpServers"]
        (package / ".codex-plugin/mcp-servers.json").write_text(json.dumps({"mcpServers": servers}))
        self.change_native(lambda d: d.update(mcpServers="./.codex-plugin/mcp-servers.json"))
        self.assertEqual(CHECK.validate(self.root), [])
        for content in ("{not json", "null", "{}"):
            with self.subTest(content=content):
                (package / ".codex-plugin/mcp-servers.json").write_text(content)
                self.assert_invalid("swarm2/codex: native manifest must define exactly one swarm2 MCP server")

    def test_swarm_mcp_servers_cannot_reference_a_masking_or_outside_config(self):
        package = self.root / SWARM
        servers = json.loads((package / ".codex-plugin/plugin.json").read_text())["mcpServers"]
        (package / "mcp.json").write_text(json.dumps({"mcpServers": servers}))
        for reference in ("./mcp.json", "../sunday/mcp.json"):
            with self.subTest(reference=reference):
                self.change_native(lambda d: d.update(mcpServers=reference))
                self.assert_invalid("swarm2/codex: native manifest must define exactly one swarm2 MCP server")

    def test_swarm_skill_must_be_discoverable(self):
        skill = self.root / SWARM / "skills/working-with-swarm2/SKILL.md"
        for label, change in (("missing key", lambda d: d.pop("skills")), ("missing dir", lambda d: d.update(skills="./nowhere/")),
                              ("outside", lambda d: d.update(skills="../netconnect/skills/")), ("null", lambda d: d.update(skills=None))):
            with self.subTest(skills=label):
                original = (self.root / SWARM / ".codex-plugin/plugin.json").read_text()
                self.change_native(change)
                self.assert_invalid("swarm2/codex: working-with-swarm2 skill is not discoverable")
                (self.root / SWARM / ".codex-plugin/plugin.json").write_text(original)
        self.change_native(lambda d: d.update(skills=["./assets/", "./skills/"]))
        self.assertEqual(CHECK.validate(self.root), [])
        skill.write_text("")
        self.assert_invalid("swarm2/codex: working-with-swarm2 skill is not discoverable")
        skill.unlink()
        self.assert_invalid("swarm2/codex: working-with-swarm2 skill is not discoverable")

    def test_unsupported_manifest_declarations_are_rejected(self):
        for declared in ({"path": "plugin.json"}, ["evil.json"], [], 7, ["plugin.json", "plugin.json"], [["plugin.json"]]):
            with self.subTest(declared=declared):
                self.change_json("catalog/plugin-readiness.json", lambda d: next(
                    p for p in d["plugins"] if p["name"] == "swarm2")["clients"]["codex"].update(manifest=declared))
                self.assert_invalid("swarm2/codex: no supported manifest declared")

    def test_private_source_requires_explicit_github_access(self):
        self.change_json("catalog/plugin-readiness.json",
                         lambda d: next(p for p in d["plugins"] if p["name"] == "ssh-fleet")["distribution"].update(access="public"))
        self.assert_invalid("must declare GitHub repository access")

    def test_copying_private_package_into_public_repository_is_rejected(self):
        package = self.root / "plugins/ssh-fleet/skills/network-operations"
        package.mkdir(parents=True)
        (package / "SKILL.md").write_text("Private source content")
        self.assert_invalid("undeclared package; do not copy private source")

    def test_path_traversal_in_local_distribution_is_rejected(self):
        self.change_json("catalog/plugin-readiness.json",
                         lambda d: next(p for p in d["plugins"] if p["name"] == "sunday")["distribution"].update(path="../private"))
        self.assert_invalid("local package path is missing or unsafe")

    def test_symlink_in_package_is_rejected_without_reading_target(self):
        (self.root / "plugins/sunday/secret-link").symlink_to(self.root.parent / "not-present")
        self.assert_invalid("symlinks are not allowed")

    def test_sensitive_artifact_filenames_are_rejected(self):
        for name in (".env", "credentials.json", "inventory.sqlite"):
            with self.subTest(name=name):
                path = self.root / "plugins/sunday" / name
                path.write_text("{}")
                self.assert_invalid("private/runtime artifact")
                path.unlink()

    def test_valid_nonsecret_app_reference_is_supported(self):
        # Synthetic documentation ID only; this does not claim a live app exists.
        path = self.root / "plugins/ssh-fleet-connect/.app.json"
        path.write_text(json.dumps({"apps": {"example": {"id": "asdk_app_example", "required": True}}}))
        self.assertEqual(CHECK.validate(self.root), [])

    def test_app_reference_cannot_embed_credentials(self):
        path = self.root / "plugins/ssh-fleet-connect/.app.json"
        path.write_text(json.dumps({"apps": {"example": {
            "id": "asdk_app_example", "required": True, "clientSecret": "DO_NOT_ECHO_THIS_VALUE"}}}))
        errors = self.assert_invalid("embedded credentials or tenant/user data")
        self.assertNotIn("DO_NOT_ECHO_THIS_VALUE", "\n".join(errors))

    def test_app_reference_flags_and_id_format_are_checked(self):
        path = self.root / "plugins/ssh-fleet-connect/.app.json"
        path.write_text(json.dumps({"apps": {"example": {"id": "asdk_app_example", "required": "yes"}}}))
        self.assert_invalid("flags must be booleans")
        path.write_text(json.dumps({"apps": {"example": {"id": "plugin_asdk_app_example"}}}))
        self.assert_invalid("supported registered app ID")

    def test_schema_field_names_and_explicit_placeholders_are_not_stored_secrets(self):
        path = self.root / "plugins/sunday/example-schema.json"
        path.write_text(json.dumps({"properties": {"password": {"type": "string"},
                                                  "tenant_id": {"type": "string"}},
                                    "example": {"password": "<password>", "tenant_id": "example-tenant"}}))
        self.assertEqual(CHECK.validate(self.root), [])

    def test_unpackaged_product_does_not_publish_a_private_implementation_mapping(self):
        self.change_json("catalog/plugin-readiness.json",
                         lambda d: d["plugins"].append({
                             "name": "pending", "distribution": {"kind": "none"}, "clients": {},
                             "canonical_source": {"repository": "https://github.com/example/private-implementation"}}))
        self.assert_invalid("keep private implementation mappings out")

    def test_embedded_secret_and_tenant_data_are_rejected_without_echoing_values(self):
        for field in ("clientSecret", "access_token", "tenant_id", "user_id"):
            with self.subTest(field=field):
                path = self.root / "plugins/sunday/accidental-export.json"
                path.write_text(json.dumps({field: "DO_NOT_ECHO_THIS_VALUE"}))
                errors = self.assert_invalid("embedded credentials or tenant/user data")
                self.assertNotIn("DO_NOT_ECHO_THIS_VALUE", "\n".join(errors))
                path.unlink()

    def test_claude_compatibility_manifest_and_implicit_mcp_file_are_accepted(self):
        # The real public connection-only package exercises this supported layout.
        package = self.root / "plugins/ssh-fleet-connect"
        self.assertFalse((package / "plugin.json").exists())
        manifest = json.loads((package / ".claude-plugin/plugin.json").read_text())
        self.assertNotIn("mcpServers", manifest)
        self.assertTrue((package / ".mcp.json").is_file())
        self.assertEqual(CHECK.validate(self.root), [])


class CheckerCommandTests(unittest.TestCase):
    def test_root_may_be_given_as_an_argument_or_option(self):
        script = str(ROOT / "scripts/check_marketplace.py")
        for arguments in ([], ["."], ["--root", "."]):
            with self.subTest(arguments=arguments):
                result = subprocess.run([sys.executable, script, *arguments], cwd=ROOT, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


class SshFleetSetupGuideTests(unittest.TestCase):
    """The documented SSH-Fleet setup contract follows the marketplace files."""

    GUIDES = ("README.md", "plugins/ssh-fleet-connect/README.md")
    SKILL = "plugins/netconnect/skills/setup/SKILL.md"
    NAMES = ("ssh-fleet", "ssh-fleet-connect")

    def section(self, path, heading):
        text = (ROOT / path).read_text(encoding="utf-8")
        self.assertIn(f"\n## {heading}\n", text, path)
        return text.split(f"\n## {heading}\n", 1)[1].split("\n## ", 1)[0]

    def guides(self):
        for path in self.GUIDES:
            yield path, self.section(path, "SSH-Fleet quick start")
        yield self.SKILL, self.section(self.SKILL, "SSH-Fleet setup and verification")

    def catalog(self, client):
        document = json.loads((ROOT / CHECK.CATALOGS[client][1]).read_text())
        names = {entry["name"] for entry in document["plugins"]}
        self.assertLessEqual(set(self.NAMES), names)
        return document["name"]

    def test_install_commands_match_the_marketplace_files(self):
        claude, codex = self.catalog("claude_code"), self.catalog("codex")
        for path in self.GUIDES:
            guide = self.section(path, "SSH-Fleet quick start")
            with self.subTest(path=path):
                self.assertIn("/plugin marketplace add Netconnect-NCY/claude-plugins", guide)
                for name in self.NAMES:
                    self.assertIn(f"/plugin install {name}@{claude}", guide)
                self.assertIn(f"codex plugin add ssh-fleet-connect@{codex}", guide)
                for step in ("/reload-plugins", "/mcp", "Netconnect-NCY/ssh-fleet-mcp/claude-plugin"):
                    self.assertIn(step, guide)

    def test_connection_details_match_the_public_package(self):
        servers = json.loads((ROOT / "plugins/ssh-fleet-connect/.mcp.json").read_text())["mcpServers"]
        server = servers["ssh-fleet"]
        for path in self.GUIDES:
            with self.subTest(path=path):
                guide = self.section(path, "SSH-Fleet quick start")
                self.assertIn(server["url"], guide)
                self.assertIn(server["oauth"]["clientId"], guide)

    def test_guides_prevent_duplicates_and_define_the_check(self):
        for path, guide in self.guides():
            text = " ".join(guide.split())
            with self.subTest(path=path):
                for phrase in ("one SSH-Fleet connection", "no public directory listing", "`list_skills`",
                               "`read_skill`", "`network-operations`", "installed", "authenticated",
                               "actual read succeeded", "`not_tested`"):
                    self.assertIn(phrase, text)

    def test_unsafe_auth_workarounds_are_only_mentioned_to_forbid_them(self):
        for path, guide in self.guides():
            sentences = re.split(r"(?<=\.)\s+", " ".join(guide.split()))
            risky = [s for s in sentences if re.search(r"bearer|client secret|dummy", s, re.IGNORECASE)]
            with self.subTest(path=path):
                self.assertTrue(risky)
                for sentence in risky:
                    self.assertRegex(sentence, r"\b(Never|Do not)\b")

    def test_inventory_does_not_claim_fleet_sign_in_or_reads(self):
        records = json.loads((ROOT / "catalog/plugin-readiness.json").read_text())["plugins"]
        checks = {r["name"]: r["live_checks"] for r in records if r["name"] in self.NAMES}
        self.assertEqual(set(checks), set(self.NAMES))
        for check in checks.values():
            self.assertEqual((check["oauth"], check["read_operation"]), ("not_tested", "not_tested"))


if __name__ == "__main__":
    unittest.main()
