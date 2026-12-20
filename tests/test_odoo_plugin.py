"""Offline release checks for the NetConnect Odoo connection."""

import json
import re
import unittest
from pathlib import Path
from xml.etree import ElementTree


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "plugins/odoo"
ENDPOINT = "https://odoo-mcp.netconnect.ro/mcp"
CLIENT = "odoo-migration-mcp"
SCOPES = ["openid", "profile", "email"]


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


class OdooPackageTests(unittest.TestCase):
    def test_both_catalogs_offer_odoo_and_versions_agree(self):
        codex = load(PACKAGE / ".codex-plugin/plugin.json")
        for path in (".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "openai/plugin.json"):
            manifest = load(PACKAGE / path)
            self.assertEqual(manifest["name"], "odoo")
            self.assertEqual(manifest["version"], codex["version"])
        for path, source in (
            (".agents/plugins/marketplace.json", {
                "source": "git-subdir", "url": "https://github.com/Netconnect-NCY/claude-plugins.git",
                "path": "plugins/odoo",
            }),
            (".claude-plugin/marketplace.json", "./plugins/odoo"),
        ):
            entries = [item for item in load(ROOT / path)["plugins"] if item["name"] == "odoo"]
            self.assertEqual(len(entries), 1)
            self.assertEqual(entries[0]["source"], source)
            if path.startswith(".agents"):
                self.assertEqual(entries[0]["version"], codex["version"])
                self.assertEqual(entries[0]["policy"], {"installation": "AVAILABLE", "authentication": "ON_INSTALL"})

    def test_native_and_claude_use_one_registered_public_client(self):
        native = load(PACKAGE / ".codex-plugin/plugin.json")
        self.assertEqual(native["mcpServers"], {"odoo": {
            "url": ENDPOINT, "oauth": {"client_id": CLIENT}, "scopes": SCOPES,
        }})
        self.assertEqual(load(PACKAGE / ".mcp.json"), {"mcpServers": {"odoo": {
            "type": "http", "url": ENDPOINT, "oauth": {"clientId": CLIENT},
        }}})

    def test_portable_package_preserves_identity_and_uses_pkce(self):
        portable = load(PACKAGE / "openai/plugin.json")
        self.assertEqual(portable["$schema"], "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json")
        self.assertTrue({"mcpServers", "skills", "apps", "interface"}.isdisjoint(portable))
        interface = portable["extensions"]["com.openai"]["interface"]
        self.assertEqual(interface, load(PACKAGE / ".codex-plugin/plugin.json")["interface"])
        self.assertLessEqual(len(interface["shortDescription"]), 30)
        for key in ("logo", "composerIcon"):
            icon = (PACKAGE / interface[key]).resolve()
            self.assertTrue(icon.is_relative_to(PACKAGE.resolve()))
            svg = ElementTree.parse(icon).getroot()
            self.assertEqual(svg.attrib["height"], svg.attrib["width"])
            self.assertGreaterEqual(int(svg.attrib["width"]), 48)
        config = load(PACKAGE / "openai/mcp.json")
        self.assertEqual(config["$schema"], "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json")
        self.assertEqual(list(config["mcpServers"]), ["odoo"])
        server = config["mcpServers"]["odoo"]
        self.assertEqual(server["type"], "streamable-http")
        self.assertEqual(server["url"], ENDPOINT)
        oauth = server["extensions"]["com.openai"]["auth"]
        issuer = "https://auth.netconnect.ro/auth/realms/netconnect/protocol/openid-connect/"
        self.assertEqual(oauth, {
            "type": "oauth", "client": {
                "mode": "provided", "clientId": CLIENT, "tokenEndpointAuthMethod": "none"
            },
            "authorizationUrl": issuer + "auth", "tokenUrl": issuer + "token",
            "resource": ENDPOINT, "defaultScopes": SCOPES,
        })

    def test_skill_and_setup_guide_cover_safe_first_read(self):
        skills = list((PACKAGE / "skills").glob("*/SKILL.md"))
        self.assertEqual([skill.parent.name for skill in skills], ["working-with-odoo"])
        text = skills[0].read_text(encoding="utf-8")
        self.assertRegex(text, r"\A---\nname: working-with-odoo\ndescription: .{20,}\n---\n")
        for term in ("agent_context_bootstrap", "identity_mode", "read_only", "odoo_server_info",
                     "PERMISSION_DENIED", "odoo_describe_model", "odoo_read_group"):
            self.assertIn(term, text)
        guide = (PACKAGE / "README.md").read_text(encoding="utf-8")
        for term in ("odoo@netconnect-claude-plugins", "odoo@netconnect", "codex mcp login odoo",
                     f"codex mcp add odoo --url {ENDPOINT} --oauth-client-id {CLIENT}",
                     "agent_context_bootstrap", "Trusted Hosts", "HTTP 403"):
            self.assertIn(term, guide)

    def test_package_has_no_local_execution_or_private_credentials(self):
        forbidden = re.compile(r'"(?:command|args|env|hooks|headers|apps|authorization|client_?secret|'
                               r'access_token|refresh_token|user_id|company_id)"\s*:', re.IGNORECASE)
        for path in PACKAGE.rglob("*"):
            self.assertFalse(path.is_symlink())
            self.assertNotIn(path.name, {"hooks", "node_modules", ".app.json"})
            if path.is_file():
                text = path.read_text(encoding="utf-8")
                self.assertNotRegex(text, r"odoo-migration-mcp[-_][a-z0-9]+")
                if path.suffix == ".json":
                    self.assertNotRegex(text, forbidden)


if __name__ == "__main__":
    unittest.main()
