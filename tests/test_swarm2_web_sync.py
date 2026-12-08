"""Offline tests for the ChatGPT web Swarm2 skill sync helper using synthetic fixtures only."""

import contextlib
import importlib.util
import io
import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("swarm2_web_sync", ROOT / "scripts/swarm2_web_sync.py")
sync = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sync)

SKILL = "skills/working-with-swarm2"


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content if isinstance(content, str) else json.dumps(content), encoding="utf-8")


def package(root, version, skill):
    write(root / ".codex-plugin/plugin.json", {"name": "swarm2", "version": version, "skills": "./skills/",
                                               "mcpServers": {"swarm2": {"url": "https://mcp.test/mcp"}}})
    write(root / ".mcp.json", {"mcpServers": {}})
    write(root / "hooks.json", {"hooks": {}})
    for relative, text in skill.items():
        write(root / SKILL / relative, text)
    return root


V1 = {"SKILL.md": "# Skill v1\n", "references/a.md": "a1\n", "references/old.md": "old\n"}
V2 = {"SKILL.md": "# Skill v2\n", "references/a.md": "a2\n", "references/new.md": "new\n"}


class WebSyncTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.catalog = self.tmp / "catalog"
        for relative in sync.CATALOGS:
            write(self.catalog / relative, {"plugins": [{"name": "swarm2"}, {"name": "other"}]})
        package(self.catalog / "plugins/swarm2", "1.4.0", V2)
        self.previous = package(self.tmp / "previous", "1.3.0", V1)
        self.account = self.tmp / "account"
        self.app = {"name": "my-swarm2", "version": "0.0.7", "apps": "./.app.json",
                    "interface": {"displayName": "Swarm2 (private)"}}
        write(self.account / "plugin.json", self.app)
        write(self.account / ".app.json", {"apps": {"swarm2": {"id": "synthetic-app-binding"}}})
        write(self.account / "skills/local-notes/SKILL.md", "# private local skill\n")
        self.out = self.tmp / "out" / "overlay.zip"
        self.out.parent.mkdir()

    def run_cli(self, *extra, previous=True):
        args = ["--catalog", str(self.catalog), "--account", str(self.account), "--out", str(self.out), *extra]
        if "--expected-catalog-version" not in extra:
            args += ["--expected-catalog-version", "1.4.0"]
        if previous:
            args += ["--previous", str(self.previous)]
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = sync.main(args)
        return code, stdout.getvalue(), stderr.getvalue()

    def ok(self, *extra, **kwargs):
        code, stdout, stderr = self.run_cli(*extra, **kwargs)
        self.assertEqual(code, 0, stderr)
        return json.loads(stdout)

    def refused(self, phrase, *extra, **kwargs):
        code, stdout, stderr = self.run_cli(*extra, **kwargs)
        self.assertEqual(code, 1)
        self.assertEqual(stdout, "")
        self.assertIn(phrase, json.loads(stderr)["reason"])
        self.assertFalse(self.out.exists())

    def archive(self):
        with zipfile.ZipFile(self.out) as archive:
            return {name: archive.read(name).decode() for name in archive.namelist()}

    def install(self, skill):
        for relative, text in skill.items():
            write(self.account / SKILL / relative, text)

    def test_first_import_adds_skill_and_bumps_patch(self):
        result = self.ok("--expected-catalog-version", "1.4.0", previous=False)
        self.assertEqual(result["status"], "first_import")
        self.assertEqual(result["next_account_version"], "0.0.8")
        self.assertEqual(result["delete_paths"], [])
        files = self.archive()
        self.assertEqual(set(files), {"plugin.json", *(f"{SKILL}/{path}" for path in V2)})
        self.assertEqual(json.loads(files["plugin.json"]), dict(self.app, version="0.0.8"))

    def test_update_replaces_skill_and_lists_unchanged_obsolete_paths(self):
        self.install(V1)
        result = self.ok()
        self.assertEqual(result["status"], "update")
        self.assertEqual(result["delete_paths"], [f"{SKILL}/references/old.md"])
        files = self.archive()
        self.assertEqual(files[f"{SKILL}/SKILL.md"], V2["SKILL.md"])
        self.assertNotIn(f"{SKILL}/references/old.md", files)
        self.assertEqual({entry["path"] for entry in result["files"]}, set(files))

    def test_unchanged_skill_is_a_no_op_without_zip(self):
        self.install(V2)
        result = self.ok()
        self.assertEqual(result["status"], "unchanged")
        self.assertNotIn("next_account_version", result)
        self.assertFalse(self.out.exists())

    def test_local_skill_edit_is_refused(self):
        self.install(dict(V1, **{"SKILL.md": "# locally edited\n"}))
        self.refused("local skill edits detected")

    def test_local_skill_addition_and_deletion_are_refused(self):
        self.install(dict(V1, **{"references/mine.md": "mine\n"}))
        self.refused("references/mine.md")
        (self.account / SKILL / "references/mine.md").unlink()
        (self.account / SKILL / "references/a.md").unlink()
        self.refused("references/a.md")

    def test_differing_skill_without_baseline_is_refused(self):
        self.install(V1)
        self.refused("previous baseline is required", previous=False)

    def test_upstream_downgrade_is_refused(self):
        package(self.previous, "1.5.0", V1)
        self.install(V1)
        self.refused("downgrade")

    def test_catalog_version_mismatch_is_refused(self):
        self.refused("--expected-catalog-version", "--expected-catalog-version", "9.9.9")
        self.refused("--expected-catalog-version", "--expected-catalog-version", "swarm2@1.4.0")

    def test_upload_preserves_binding_metadata_and_omits_private_and_raw_files(self):
        write(self.account / ".codex-plugin/plugin.json", dict(self.app, skills="./skills/"))
        self.ok(previous=False)
        files = self.archive()
        self.assertEqual(json.loads(files["plugin.json"])["apps"], "./.app.json")
        self.assertEqual(json.loads(files[".codex-plugin/plugin.json"])["version"], "0.0.8")
        self.assertEqual(json.loads(files[".codex-plugin/plugin.json"])["interface"], self.app["interface"])
        for name in files:
            self.assertFalse(name.startswith(("skills/local-notes", ".app.json", ".mcp.json", "hooks")), name)
            self.assertTrue(name.endswith(".md") or name.endswith("plugin.json"), name)
        self.assertNotIn("synthetic-app-binding", "".join(files.values()))

    def test_stdout_never_contains_private_contents(self):
        _, stdout, _ = self.run_cli(previous=False)
        self.assertNotIn("synthetic-app-binding", stdout)
        self.assertNotIn("private local skill", stdout)
        self.assertNotIn("Swarm2 (private)", stdout)

    def test_incompatible_layouts_fail_closed(self):
        cases = [
            ({"skills": "../elsewhere"}, "skills path"),
            ({"mcpServers": {"x": {}}}, "raw MCP"),
            ({"hooks": {}}, "raw MCP"),
            ({"version": "1.0"}, "MAJOR.MINOR.PATCH"),
        ]
        for change, phrase in cases:
            with self.subTest(phrase=phrase, change=change):
                write(self.account / "plugin.json", dict(self.app, **change))
                self.refused(phrase)
        write(self.account / "plugin.json", self.app)
        write(self.account / ".codex-plugin/plugin.json", dict(self.app, version="0.0.9"))
        self.refused("disagree")
        (self.account / ".codex-plugin/plugin.json").unlink()
        (self.account / "plugin.json").unlink()
        self.refused("unsupported layout")

    def test_catalog_must_have_exactly_one_official_listing(self):
        write(self.catalog / sync.CATALOGS[1], {"plugins": [{"name": "swarm2"}, {"name": "swarm2"}]})
        self.refused("exactly one")

    def test_symlinks_are_rejected(self):
        outside = self.tmp / "outside.md"
        write(outside, "secret\n")
        (self.account / SKILL).mkdir(parents=True)
        os.symlink(outside, self.account / SKILL / "SKILL.md")
        self.refused("symlinks")

    def test_unsafe_outputs_are_rejected(self):
        self.out = self.account / "overlay.zip"
        self.refused("outside")
        self.out = self.tmp / "out" / "overlay.txt"
        self.refused(".zip")
        self.out = self.tmp / "missing" / "overlay.zip"
        self.refused("parent")
        self.out = self.tmp / "out" / "overlay.zip"
        write(self.out, "existing")
        code, _, stderr = self.run_cli()
        self.assertEqual(code, 1)
        self.assertIn("overwrite", stderr)
        self.assertEqual(self.out.read_text(), "existing")


    def test_symlinked_parents_are_rejected_under_every_root(self):
        outside = self.tmp / "outside"
        cases = [
            (self.account, "skills"),
            (self.account, SKILL),
            (self.account, ".codex-plugin"),
            (self.previous, "skills"),
            (self.previous, ".codex-plugin"),
            (self.catalog, ".agents"),
            (self.catalog, ".claude-plugin"),
            (self.catalog, "plugins"),
            (self.catalog, "plugins/swarm2/skills"),
        ]
        self.install(V1)
        write(self.account / ".codex-plugin/plugin.json", dict(self.app, skills="./skills/"))
        for root, relative in cases:
            with self.subTest(relative=relative, root=root.name):
                target = root / relative
                outside.mkdir(parents=True)
                target.rename(outside / "moved")
                os.symlink(outside / "moved", target)
                try:
                    self.refused("symlinks")
                finally:
                    target.unlink()
                    (outside / "moved").rename(target)
                    outside.rmdir()
        self.assertEqual(self.ok()["status"], "update")

    def test_managed_skill_rejects_non_markdown_and_nonregular_entries(self):
        self.install(V1)
        write(self.account / SKILL / "assets/logo.svg", "<svg/>")
        self.refused("non-Markdown")
        (self.account / SKILL / "assets/logo.svg").unlink()
        os.mkfifo(self.account / SKILL / "pipe.md")
        self.refused("not a regular file")
        (self.account / SKILL / "pipe.md").unlink()
        write(self.catalog / "plugins/swarm2" / SKILL / "logo.png", "png")
        self.refused("non-Markdown")

    def test_unsafe_names_are_rejected(self):
        self.install(V1)
        write(self.account / SKILL / "references\\evil.md", "x\n")
        self.refused("unsafe file name")
        with self.assertRaises(sync.SyncError):
            sync.safe_name("skills/../plugin.json", "zip")
        with self.assertRaises(sync.SyncError):
            sync.safe_name("/plugin.json", "zip")

    def test_unrelated_account_skills_are_left_alone(self):
        write(self.account / "skills/local-notes/image.png", "binary")
        self.install(V1)
        result = self.ok()
        self.assertEqual(result["status"], "update")
        self.assertFalse(any("local-notes" in name for name in self.archive()))

    def test_invalid_manifests_fail_cleanly_without_private_contents(self):
        secret = "PRIVATE-SECRET-VALUE"
        cases = [
            ('{"name": "a", "name": "b", "version": "0.0.7"}', "malformed JSON"),
            ('{"name": "%s", "version": ' % secret, "malformed JSON"),
            ('{"name": "x", "version": NaN}', "malformed JSON"),
            ('["%s"]' % secret, "JSON object"),
            (b"\xff\xfe", "malformed JSON"),
            ({"version": "0.0.7"}, "non-empty string"),
            ({"name": "", "version": "0.0.7"}, "non-empty string"),
            ({"name": ["x"], "version": "0.0.7"}, "non-empty string"),
            ({"name": "x", "version": 7}, "MAJOR.MINOR.PATCH"),
            ({"name": "x", "version": "01.0.0"}, "MAJOR.MINOR.PATCH"),
            ({"name": "x", "version": "0.0.7", "skills": ["./skills/"]}, "skills path"),
        ]
        for content, phrase in cases:
            with self.subTest(content=content):
                path = self.account / "plugin.json"
                if isinstance(content, bytes):
                    path.write_bytes(content)
                else:
                    write(path, content)
                code, _, stderr = self.run_cli()
                self.assertEqual(code, 1)
                self.assertIn(phrase, json.loads(stderr)["reason"])
                self.assertNotIn(secret, stderr)
                self.assertFalse(self.out.exists())

    def test_unreadable_skill_file_fails_cleanly(self):
        if os.geteuid() == 0:
            self.skipTest("root can read any file")
        self.install(V1)
        (self.account / SKILL / "SKILL.md").chmod(0)
        self.refused("unreadable")

    def test_deleted_managed_skill_with_baseline_is_drift(self):
        result = self.ok(previous=False)
        self.assertEqual(result["status"], "first_import")
        self.out.unlink()
        self.refused("missing but a baseline was given")

    def test_same_version_with_different_upstream_bytes_is_refused(self):
        package(self.previous, "1.4.0", V1)
        self.install(V1)
        self.refused("same version")
        self.previous = package(self.tmp / "same", "1.4.0", V2)
        self.install(V2)
        (self.account / SKILL / "references/old.md").unlink()
        self.assertEqual(self.ok()["status"], "unchanged")

    def test_output_is_private_and_temp_files_are_cleaned(self):
        self.ok(previous=False)
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o600)
        self.assertEqual(sorted(path.name for path in self.out.parent.iterdir()), ["overlay.zip"])

    def test_output_raced_into_existence_is_not_clobbered(self):
        original = sync.write_zip

        def racing(out, entries):
            out.write_text("someone else")
            return original(out, entries)

        sync.write_zip = racing
        try:
            code, stdout, stderr = self.run_cli(previous=False)
        finally:
            sync.write_zip = original
        self.assertEqual(code, 1)
        self.assertIn("overwrite", stderr)
        self.assertEqual(self.out.read_text(), "someone else")
        self.assertEqual(sorted(path.name for path in self.out.parent.iterdir()), ["overlay.zip"])

    def test_failed_write_leaves_no_files(self):
        original = sync.zipfile.ZipFile.writestr

        def failing(*args, **kwargs):
            raise OSError("disk full")

        sync.zipfile.ZipFile.writestr = failing
        try:
            self.refused("could not write", previous=False)
        finally:
            sync.zipfile.ZipFile.writestr = original
        self.assertEqual(list(self.out.parent.iterdir()), [])

    def test_unrelated_files_in_output_directory_are_kept(self):
        keep = self.out.parent / ".overlay.zip.keep.partial"
        write(keep, "not ours")
        self.ok(previous=False)
        self.assertEqual(keep.read_text(), "not ours")

    def test_app_owned_fields_are_preserved_verbatim(self):
        app = {"name": "my-swarm2", "version": "0.0.7", "apps": "./.app.json", "skills": "./skills",
               "interface": {"displayName": "Swarm2 ü", "nested": [1, 2.5, None, True]}, "custom": {"x": "y"}}
        write(self.account / "plugin.json", app)
        self.ok(previous=False)
        written = json.loads(self.archive()["plugin.json"])
        self.assertEqual(written, dict(app, version="0.0.8"))
        self.assertEqual(list(written), list(app))
        self.assertEqual((self.account / ".app.json").read_text(),
                         json.dumps({"apps": {"swarm2": {"id": "synthetic-app-binding"}}}))

if __name__ == "__main__":
    unittest.main()
