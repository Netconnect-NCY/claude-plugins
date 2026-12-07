import fcntl
import json
import stat
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "swarm2_codex_upgrade.py"
MP = "netconnect-claude-plugins"
URL = "https://github.com/Netconnect-NCY/claude-plugins.git"

# Fake codex mimicking 0.172.0 semantics: `plugin list` reports the installed
# copy only (installed_version preferred over local_version); `marketplace
# upgrade` refreshes the snapshot under the marketplace root.
FAKE = textwrap.dedent('''\
    #!PYTHON
    import json, os, sys
    from pathlib import Path
    URL = "https://github.com/Netconnect-NCY/claude-plugins.git"
    d = Path(os.environ["FAKE_DIR"])
    sc = json.loads((d / "scenario.json").read_text())
    st = json.loads((d / "state.json").read_text())
    a = sys.argv[1:]
    with (d / "log").open("a") as f:
        f.write(" ".join(a) + "\\n")
    def write_catalog(version, entries=None, url=URL, manifest=None):
        root = d / "mp"
        (root / ".agents/plugins").mkdir(parents=True, exist_ok=True)
        (root / "plugins/swarm2").mkdir(parents=True, exist_ok=True)
        e = {"name": "swarm2", "version": version,
             "source": {"source": "git-subdir", "url": url, "path": "plugins/swarm2"}}
        (root / ".agents/plugins/marketplace.json").write_text(
            json.dumps({"plugins": [e] * (entries or 1)}))
        (root / "plugins/swarm2/plugin.json").write_text(
            json.dumps({"name": "swarm2", "version": manifest or version}))
    if sc.get("fail") and sc["fail"] == a[:3]:
        sys.stderr.write("fatal https://user:secret@example.com"); sys.exit(1)
    if a[:3] == ["plugin", "marketplace", "list"]:
        if "raw_mp" in sc:
            print(sc["raw_mp"]); sys.exit(0)
        m = {"name": "MP", "root": str(d / "mp"),
             "marketplaceSource": {"sourceType": "git", "source": sc.get("mp_url", URL)}}
        print(json.dumps({"marketplaces": [m] * sc.get("mp_count", 1)}))
    elif a[:2] == ["plugin", "list"]:
        inst = []
        if st.get("installed"):
            inst = [{"name": "swarm2", "marketplaceName": "MP",
                     "installed_version": st["installed"], "local_version": "0.0.1",
                     "enabled": sc.get("enabled", True),
                     "source": {"path": "plugins/swarm2"}}]
        print(json.dumps({"installed": inst, "available": []}))
    elif a[:3] == ["plugin", "marketplace", "upgrade"]:
        write_catalog(sc["catalog"], sc.get("entries"), sc.get("url", URL), sc.get("manifest"))
        print("{}")
    elif a[:2] == ["plugin", "add"]:
        st["installed"] = sc.get("add_version", sc["catalog"])
        (d / "state.json").write_text(json.dumps(st))
        print("{}")
    else:
        sys.exit(2)
''').replace("PYTHON", sys.executable).replace("MP", MP)


class UpgradeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = Path(self.tmp.name)
        self.codex = self.d / "codex"
        self.codex.write_text(FAKE)
        self.codex.chmod(self.codex.stat().st_mode | stat.S_IEXEC)
        (self.d / "log").write_text("")

    def tearDown(self):
        self.tmp.cleanup()

    def run_tool(self, installed="0.6.280", **sc):
        sc.setdefault("catalog", "0.6.281")
        (self.d / "scenario.json").write_text(json.dumps(sc))
        (self.d / "state.json").write_text(json.dumps({"installed": installed}))
        p = subprocess.run([sys.executable, str(SCRIPT), "--codex", str(self.codex),
                            "--lock-file", str(self.d / "lock")],
                           capture_output=True, text=True, timeout=60,
                           env={"FAKE_DIR": str(self.d), "PATH": "/usr/bin:/bin"})
        self.assertNotIn("secret", p.stdout + p.stderr)
        self.assertNotIn("ready", p.stdout)
        return p.returncode, json.loads(p.stdout)

    def adds(self):
        return [l for l in (self.d / "log").read_text().splitlines()
                if l.startswith("plugin add")]

    def test_upgrade_two_versions(self):
        rc, out = self.run_tool("0.6.280", catalog="0.6.281")
        self.assertEqual((rc, out["state"], out["previous"], out["version"]),
                         (0, "upgraded", "0.6.280", "0.6.281"))
        self.assertEqual(out["detail"], "verified installed version 0.6.281")
        self.assertEqual(out["mcp_runtime"], "UNVERIFIED")
        self.assertEqual(self.adds(), [f"plugin add swarm2@{MP} --json"])

    def test_fresh_install(self):
        rc, out = self.run_tool(None, catalog="0.6.280")
        self.assertEqual((rc, out["state"], out["version"]), (0, "upgraded", "0.6.280"))

    def test_noop(self):
        rc, out = self.run_tool("0.6.281", catalog="0.6.281")
        self.assertEqual((rc, out["state"]), (0, "noop"))
        self.assertEqual(self.adds(), [])

    def test_downgrade_refused(self):
        rc, out = self.run_tool("0.7.0", catalog="0.6.281")
        self.assertEqual((rc, out["state"]), (5, "downgrade-refused"))
        self.assertEqual(self.adds(), [])

    def test_failures(self):
        cases = [
            ({"mp_count": 2}, 3),
            ({"mp_count": 0}, 3),
            ({"entries": 2}, 3),
            ({"mp_url": "https://github.com/evil/claude-plugins.git"}, 3),
            ({"url": "https://github.com/evil/claude-plugins.git"}, 3),
            ({"enabled": False}, 3),
            ({"catalog": "0.6.x"}, 3),
            ({"catalog": "1.0"}, 3),
            ({"manifest": "0.6.999"}, 6),
            ({"add_version": "0.6.280"}, 6),
            ({"fail": ["plugin", "marketplace", "upgrade"]}, 4),
            ({"fail": ["plugin", "add", f"swarm2@{MP}"]}, 4),
            ({"fail": ["plugin", "list", "--json"]}, 2),
            ({"raw_mp": "not json"}, 2),
            ({"raw_mp": "[]"}, 2),
            ({"raw_mp": json.dumps({"marketplaces": [1]})}, 2),
            ({"raw_mp": json.dumps({"marketplaces": [{"name": MP, "root": "/x",
              "marketplaceSource": {"sourceType": "git", "source": ["unhashable"]}}]})}, 3),
            ({"raw_mp": json.dumps({"marketplaces": [{"name": MP, "root": "/x",
              "marketplaceSource": "git"}]})}, 3),
        ]
        for sc, code in cases:
            with self.subTest(sc=sc):
                (self.d / "log").write_text("")
                rc, out = self.run_tool(**sc)
                self.assertEqual(rc, code, out)
                self.assertNotIn("verified", out["detail"])

    def test_lock_contention(self):
        with open(self.d / "lock", "w") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            rc, out = self.run_tool()
        self.assertEqual((rc, out["state"]), (9, "locked"))
        self.assertEqual((self.d / "log").read_text(), "")

    def test_server_names_never_imply_ready(self):
        rc, out = self.run_tool()
        self.assertEqual(out["mcp_runtime"], "UNVERIFIED")
        self.assertNotIn("mcp list", (self.d / "log").read_text())
        src = SCRIPT.read_text()
        self.assertNotIn('"mcp", "list"', src)
        self.assertNotIn("--source-url", src)


if __name__ == "__main__":
    unittest.main()
