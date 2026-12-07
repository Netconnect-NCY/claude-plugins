import json
import os
import stat
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "swarm2_codex_upgrade.py"
MP = "netconnect-claude-plugins"

FAKE = textwrap.dedent('''\
    #!PYTHON
    import json, os, sys
    from pathlib import Path
    sc = json.loads(Path(os.environ["FAKE_SCENARIO"]).read_text())
    log = Path(os.environ["FAKE_LOG"])
    a = sys.argv[1:]
    with log.open("a") as f:
        f.write(" ".join(a) + "\\n")
    if a and a[-1] == "--help":
        key = " ".join(a[:-1])
        print(sc.get("help", {}).get(key, "add list marketplace upgrade --json --available"))
        sys.exit(0)
    def entry(v, path="plugins/swarm2"):
        return {"name": "swarm2", "marketplaceName": "%s", "version": v,
                "source": {"source": "git-subdir", "path": path,
                           "url": "https://github.com/Netconnect-NCY/claude-plugins.git"}}
    if a[:2] == ["plugin", "list"]:
        upgraded = any("marketplace upgrade" in l and "--help" not in l for l in log.read_text().splitlines())
        v = sc["catalog"] if upgraded else sc["installed"]
        print("WARNING: noise")
        print(json.dumps({"installed": [entry(v, sc.get("path", "plugins/swarm2"))]
                          if sc["installed"] else [], "available": []}))
    elif a[:3] == ["plugin", "marketplace", "upgrade"]:
        print("{}")
    elif a[:2] == ["plugin", "add"]:
        if sc.get("add_fail"):
            sys.stderr.write("boom"); sys.exit(1)
        print(json.dumps(entry(sc.get("add_version", sc["catalog"]))))
    elif a[:2] == ["mcp", "list"]:
        print(json.dumps(sc.get("mcp", [{"name": "swarm2", "auth_status": "o_auth"}])))
    else:
        sys.exit(2)
''' % MP).replace("PYTHON", sys.executable)


class UpgradeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.codex = d / "codex"
        self.codex.write_text(FAKE)
        self.codex.chmod(self.codex.stat().st_mode | stat.S_IEXEC)
        self.scenario = d / "scenario.json"
        self.log = d / "log"
        self.log.write_text("")

    def tearDown(self):
        self.tmp.cleanup()

    def run_helper(self, **scenario):
        self.scenario.write_text(json.dumps(scenario))
        env = dict(os.environ, FAKE_SCENARIO=str(self.scenario), FAKE_LOG=str(self.log))
        p = subprocess.run([sys.executable, str(SCRIPT), "--codex", str(self.codex)],
                           capture_output=True, text=True, env=env, timeout=60)
        return p.returncode, json.loads(p.stdout)

    def calls(self):
        return [l for l in self.log.read_text().splitlines() if not l.endswith("--help")]

    def test_upgraded(self):
        rc, out = self.run_helper(installed="0.6.280", catalog="0.6.281")
        self.assertEqual((rc, out["state"], out["ready"]), (0, "upgraded", True))
        self.assertIn(f"plugin add swarm2@{MP} --json", self.calls())
        self.assertFalse(any("remove" in c for c in self.log.read_text().splitlines()
                             if not c.endswith("--help")))

    def test_noop(self):
        rc, out = self.run_helper(installed="0.6.281", catalog="0.6.281")
        self.assertEqual((rc, out["state"]), (0, "noop"))
        self.assertFalse(any(c.startswith("plugin add") for c in self.calls()))

    def test_upgrade_failure(self):
        rc, out = self.run_helper(installed="0.6.280", catalog="0.6.281", add_fail=True)
        self.assertEqual((rc, out["state"]), (4, "upgrade-failed"))

    def test_downgrade_refused(self):
        rc, out = self.run_helper(installed="0.6.281", catalog="0.6.280")
        self.assertEqual((rc, out["state"]), (5, "downgrade-refused"))
        self.assertFalse(any(c.startswith("plugin add") for c in self.calls()))

    def test_version_drift(self):
        rc, out = self.run_helper(installed="0.6.280", catalog="0.6.282", add_version="0.6.281")
        self.assertEqual((rc, out["state"]), (6, "version-drift"))

    def test_missing_mcp_like_0_6_280(self):
        rc, out = self.run_helper(installed="0.6.279", catalog="0.6.280", mcp=[])
        self.assertEqual((rc, out["state"], out["ready"]), (7, "mcp-missing", False))

    def test_sign_in_required(self):
        rc, out = self.run_helper(installed="0.6.281", catalog="0.6.281",
                                  mcp=[{"name": "swarm2", "auth_status": "not_logged_in"}])
        self.assertEqual((rc, out["state"]), (8, "sign-in-required"))

    def test_unsupported_cli(self):
        rc, out = self.run_helper(installed="0.6.281", catalog="0.6.281",
                                  help={"plugin marketplace": "add list remove"})
        self.assertEqual((rc, out["state"]), (2, "unsupported-cli"))
        self.assertEqual(self.calls(), [])

    def test_missing_executable(self):
        self.codex.unlink()
        rc, out = self.run_helper(installed="0.6.281", catalog="0.6.281")
        self.assertEqual((rc, out["state"]), (2, "unsupported-cli"))

    def test_unsupported_install_not_installed(self):
        rc, out = self.run_helper(installed=None, catalog="0.6.281")
        self.assertEqual((rc, out["state"]), (3, "unsupported-install"))

    def test_unsupported_install_wrong_source(self):
        rc, out = self.run_helper(installed="0.6.281", catalog="0.6.281", path="plugins/other")
        self.assertEqual((rc, out["state"]), (3, "unsupported-install"))


if __name__ == "__main__":
    unittest.main()
