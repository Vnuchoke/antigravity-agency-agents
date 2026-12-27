from __future__ import annotations

import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import zipfile

import sync

REPO_ROOT = Path(__file__).resolve().parent.parent
ALLOWED_PLUGIN_KEYS = {
    "name",
    "displayName",
    "description",
    "version",
    "author",
    "homepage",
    "repository",
    "logo",
    "suggestedPrompts",
    "disabled",
}
REQUIRED_AGENT_KEYS = {
    "name",
    "description",
    "subagent",
    "mainAgent",
    "model",
    "commandExecutionPolicy",
    "tools",
}


def _write_fake_catalog(root: Path) -> Path:
    """Create a minimal fake msitarzewski/agency-agents repository for unit tests."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "divisions.json").write_text(
        json.dumps(
            {
                "divisions": {
                    "engineering": {"label": "Engineering"},
                    "research": {"label": "Research"},
                    "security": {"label": "Security"},
                }
            }
        ),
        encoding="utf-8",
    )

    agents = {
        "engineering/engineering-reviewer.md": (
            "---\n"
            "name: Code Reviewer\n"
            "description: >-\n"
            "  Reviews code for correctness and security.\n"
            "tools: Read, Glob, Bash, WebFetch\n"
            "---\n\n"
            "# Reviewer\n"
        ),
        "engineering/engineering-builder.md": (
            "---\n"
            "name: Builder\n"
            "description: Builds features.\n"
            "---\n\n"
            "# Builder\n"
        ),
        "research/research-analyst.md": (
            "---\n"
            "name: Research Analyst\n"
            "description: |\n"
            "  Analyzes sources.\n"
            "  Writes briefs.\n"
            "tools:\n"
            "  - Read\n"
            "  - WebSearch\n"
            "---\n\n"
            "# Analyst\n"
        ),
        "security/security-dup-a.md": (
            "---\n"
            "name: Shared Name\n"
            "description: First duplicate.\n"
            "---\n\n"
            "# Dup A\n"
        ),
        "security/security-dup-b.md": (
            "---\n"
            "name: Shared Name\n"
            "description: Second duplicate.\n"
            "---\n\n"
            "# Dup B\n"
        ),
    }

    for rel, content in agents.items():
        target = root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8", newline="\n")

    return root


def _base_config(source_repo: Path, skills_dir: Path) -> dict:
    return {
        "source_repo": str(source_repo),
        "skills_dir": str(skills_dir),
        "opencode_agents_dir": str(source_repo / "opencode"),
        "defaults": {
            "model": "inherit",
            "commandExecutionPolicy": "sandbox",
            "subagent": True,
            "mainAgent": False,
        },
        "profiles": {
            "audit": ["read_file", "run_command", "manage_task", "search_web", "send_message"],
            "full": [
                "read_file",
                "edit_file",
                "write_file",
                "run_command",
                "manage_task",
                "search_web",
                "send_message",
            ],
        },
        "agents": [{"source": "engineering/engineering-builder.md", "profile": "full"}],
    }


class FrontmatterAndToolsTests(unittest.TestCase):
    def test_parse_frontmatter_variants(self) -> None:
        text = (
            "---\n"
            'name: "Quoted Name"\n'
            "description: >-\n"
            "  Line one\n"
            "  line two.\n"
            "tools:\n"
            "  - Read\n"
            "  - Edit\n"
            "---\n\n"
            "Body text\n"
        )
        fields, body = sync.parse_frontmatter(text)
        self.assertEqual(fields["name"], "Quoted Name")
        self.assertEqual(fields["description"], "Line one line two.")
        self.assertEqual(fields["tools"], ["Read", "Edit"])
        self.assertIn("Body text", body)

        csv_fields, _ = sync.parse_frontmatter(
            "---\nname: CSV\ndescription: Desc\ntools: Read, Bash, WebSearch\n---\n\nBody\n"
        )
        self.assertEqual(sync.map_source_tools(tuple(sync._parse_tools_value(csv_fields["tools"]))), [
            "read_file",
            "run_command",
            "manage_task",
            "search_web",
            "send_message",
        ])

    def test_resolve_tools_priority(self) -> None:
        profiles = {
            "audit": ["read_file", "send_message"],
            "full": ["read_file", "edit_file", "write_file", "send_message"],
        }
        rec = sync.AgentRecord(
            source_rel="research/research-x.md",
            path=Path("research-x.md"),
            division="research",
            stem="research-x",
            raw_name="Research X",
            name_slug="research-x",
            description="Desc",
            source_tools=("Read", "Write"),
            body="# Body\n",
        )
        self.assertEqual(sync.resolve_tools({"tools": ["read_file"]}, rec, profiles), (["read_file"], "explicit:tools"))
        self.assertEqual(sync.resolve_tools({"profile": "audit"}, rec, profiles), (["read_file", "send_message"], "profile:audit"))
        self.assertEqual(
            sync.resolve_tools({}, rec, profiles),
            (["read_file", "write_file", "send_message"], "frontmatter:tools"),
        )
        rec_no_tools = sync.AgentRecord(
            source_rel="research/research-x.md",
            path=Path("research-x.md"),
            division="research",
            stem="research-x",
            raw_name="Research X",
            name_slug="research-x",
            description="Desc",
            source_tools=(),
            body="# Body\n",
        )
        self.assertEqual(
            sync.resolve_tools({}, rec_no_tools, profiles),
            (["read_file", "send_message"], "auto:audit"),
        )

    def test_render_empty_tools_and_marker(self) -> None:
        rendered = sync.render_agent_markdown(
            name="demo",
            description="Demo agent",
            subagent=True,
            main_agent=False,
            model="inherit",
            command_execution_policy="sandbox",
            tools=[],
            body="# Demo",
            source_rel="engineering/demo.md",
        )
        self.assertIn("tools: []\n", rendered)
        self.assertTrue(rendered.endswith("\n<!-- agency-agents: source=engineering/demo.md -->\n"))
        self.assertNotIn("\r", rendered)


class ResolutionAndSafetyTests(unittest.TestCase):
    def test_resolve_identifier_variants(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = _write_fake_catalog(Path(tmp) / "repo")
            _, records = sync.discover_catalog(repo)
            indexes = sync.build_catalog_indexes(records)

            self.assertEqual(
                sync.resolve_identifier("engineering/engineering-reviewer.md", indexes).stem,
                "engineering-reviewer",
            )
            self.assertEqual(
                sync.resolve_identifier("engineering-reviewer", indexes).stem,
                "engineering-reviewer",
            )
            self.assertEqual(
                sync.resolve_identifier("code-reviewer", indexes).stem,
                "engineering-reviewer",
            )
            self.assertEqual(
                sync.resolve_identifier("agency-code-reviewer", indexes).stem,
                "engineering-reviewer",
            )
            with self.assertRaisesRegex(ValueError, "Ambiguous"):
                sync.resolve_identifier("shared-name", indexes)
            with self.assertRaisesRegex(ValueError, "not found"):
                sync.resolve_identifier("does-not-exist", indexes)

    def test_validate_agent_id_rejects_builtins(self) -> None:
        for builtin in ("self", "research", "browser", "image-generator"):
            with self.assertRaisesRegex(ValueError, "collides"):
                sync.validate_agent_id(builtin, f"engineering/{builtin}.md")
        with self.assertRaises(ValueError):
            sync.validate_agent_id("bad/id", "engineering/bad.md")

    def test_missing_source_repo_friendly_message(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            missing = tmp_path / "missing"
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(missing, tmp_path / "skills")), encoding="utf-8")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = sync.main(["--config", str(cfg_path), "--no-fetch", "--list", "divisions"])
            self.assertEqual(code, 1)
            self.assertFalse(missing.exists())
            msg = stderr.getvalue()
            self.assertIn("source_repo not found", msg)
            self.assertIn("git clone https://github.com/msitarzewski/agency-agents.git", msg)

    def test_extract_catalog_from_zip_filters_and_blocks_zip_slip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            evil_zip = tmp_path / "evil.zip"
            with zipfile.ZipFile(evil_zip, "w") as zf:
                zf.writestr("agency-agents-main/divisions.json", json.dumps({"divisions": {"engineering": {}}}))
                zf.writestr("agency-agents-main/engineering/engineering-builder.md", "---\nname: B\ndescription: D\n---\n")
                zf.writestr("../evil.txt", "boom")

            with self.assertRaisesRegex(ValueError, "Unsafe"):
                sync.extract_catalog_from_zip(evil_zip, tmp_path / "out_evil", archive_url=evil_zip.as_uri())

            clean_zip = tmp_path / "clean.zip"
            with zipfile.ZipFile(clean_zip, "w") as zf:
                zf.writestr("agency-agents-main/divisions.json", json.dumps({"divisions": {"engineering": {}}}))
                zf.writestr("agency-agents-main/LICENSE", "MIT")
                zf.writestr("agency-agents-main/engineering/engineering-builder.md", "---\nname: B\ndescription: D\n---\n")
                zf.writestr("agency-agents-main/integrations/antigravity/huge.md", "skip me")

            out_dir = tmp_path / "out_clean"
            sync.extract_catalog_from_zip(clean_zip, out_dir, archive_url=clean_zip.as_uri())
            self.assertTrue((out_dir / "divisions.json").is_file())
            self.assertTrue((out_dir / "LICENSE").is_file())
            self.assertTrue((out_dir / "engineering" / "engineering-builder.md").is_file())
            self.assertTrue((out_dir / sync.ARCHIVE_MARKER_FILE).is_file())
            self.assertFalse((out_dir / "integrations").exists())

    def test_auto_bootstrap_zip_fallback_and_update(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            zip_v1 = tmp_path / "v1.zip"
            with zipfile.ZipFile(zip_v1, "w") as zf:
                zf.writestr("agency-agents-main/divisions.json", json.dumps({"divisions": {"engineering": {}}}))
                zf.writestr(
                    "agency-agents-main/engineering/engineering-builder.md",
                    "---\nname: Builder\ndescription: Builds things.\n---\n\n# Builder\n",
                )

            zip_v2 = tmp_path / "v2.zip"
            with zipfile.ZipFile(zip_v2, "w") as zf:
                zf.writestr(
                    "agency-agents-main/divisions.json",
                    json.dumps({"divisions": {"engineering": {}, "security": {}}}),
                )
                zf.writestr(
                    "agency-agents-main/engineering/engineering-builder.md",
                    "---\nname: Builder\ndescription: Builds things.\n---\n\n# Builder\n",
                )
                zf.writestr(
                    "agency-agents-main/security/security-new.md",
                    "---\nname: Security New\ndescription: New security role.\n---\n\n# Sec\n",
                )

            source_repo = tmp_path / "catalog"
            cfg_data = _base_config(source_repo, tmp_path / "skills")
            cfg_data["source_archive_url"] = zip_v1.as_uri()
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(cfg_data), encoding="utf-8")

            stdout = io.StringIO()
            with mock.patch("sync.shutil.which", return_value=None), contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(io.StringIO()):
                code = sync.main(["--config", str(cfg_path), "--list", "divisions"])
            self.assertEqual(code, 0)
            self.assertIn("engineering", stdout.getvalue())
            self.assertTrue((source_repo / sync.ARCHIVE_MARKER_FILE).is_file())

            cfg_data["source_archive_url"] = zip_v2.as_uri()
            cfg_path.write_text(json.dumps(cfg_data), encoding="utf-8")
            stdout2 = io.StringIO()
            with mock.patch("sync.shutil.which", return_value=None), contextlib.redirect_stdout(stdout2), contextlib.redirect_stderr(io.StringIO()):
                code = sync.main(["--config", str(cfg_path), "--update", "--list", "agents"])
            self.assertEqual(code, 0)
            self.assertIn("security-new", stdout2.getvalue())

    def test_update_refuses_unmanaged_non_git_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            unmanaged = tmp_path / "plain_dir"
            unmanaged.mkdir()
            (unmanaged / "keep.txt").write_text("keep", encoding="utf-8")
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(unmanaged, tmp_path / "skills")), encoding="utf-8")

            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = sync.main(["--config", str(cfg_path), "--update", "--list", "divisions"])
            self.assertEqual(code, 1)
            self.assertIn("unmanaged", stderr.getvalue())
            self.assertTrue((unmanaged / "keep.txt").is_file())

    def test_atomic_config_not_saved_on_validation_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg_path = tmp_path / "agents.json"
            cfg_data = _base_config(repo, tmp_path / "skills")
            original = json.dumps(cfg_data, indent=2) + "\n"
            cfg_path.write_text(original, encoding="utf-8")

            bad_file = tmp_path / "bad.json"
            bad_file.write_text(
                json.dumps(
                    {
                        "agents": [
                            {"source": "engineering/engineering-builder.md", "name": "self"},
                        ]
                    }
                ),
                encoding="utf-8",
            )

            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = sync.main(["--config", str(cfg_path), "--agents-file", str(bad_file)])
            self.assertEqual(code, 1)
            self.assertIn("collides", stderr.getvalue())
            self.assertEqual(cfg_path.read_text(encoding="utf-8"), original)

    def test_safe_pruning_project_and_path_preserve_custom_agents(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(repo, tmp_path / "skills")), encoding="utf-8")

            # Prepare a project directory with one custom agent, one stale marked file,
            # and one stale unmarked file matching a known upstream stem.
            project_dir = tmp_path / "proj"
            proj_agents = project_dir / ".agents" / "agents"
            proj_agents.mkdir(parents=True)
            custom = proj_agents / "my-custom-helper.md"
            custom.write_text("---\nname: my-custom-helper\ndescription: Custom\n---\n\n# Custom\n", encoding="utf-8")
            stale_marked = proj_agents / "old-renamed-agency.md"
            stale_marked.write_text(
                "---\nname: old-renamed-agency\ndescription: Old\n---\n\n# Old\n\n<!-- agency-agents: source=engineering/old.md -->\n",
                encoding="utf-8",
            )
            stale_stem = proj_agents / "research-analyst.md"
            stale_stem.write_text("---\nname: research-analyst\ndescription: Stale\n---\n\n# Stale\n", encoding="utf-8")

            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                code = sync.main(
                    [
                        "--config",
                        str(cfg_path),
                        "--scope",
                        "project",
                        "--project-dir",
                        str(project_dir),
                        "--agent",
                        "engineering-builder",
                    ]
                )
            self.assertEqual(code, 0)
            self.assertTrue(custom.is_file(), "custom user agent must not be pruned in project scope")
            self.assertFalse(stale_marked.is_file(), "marked stale agency agent should be pruned")
            self.assertFalse(stale_stem.is_file(), "known upstream stem should be pruned")
            self.assertTrue((proj_agents / "engineering-builder.md").is_file())

            # Verify --path behaves safely too.
            custom_dir = tmp_path / "custom_out"
            custom_dir.mkdir()
            other_custom = custom_dir / "keep-me.md"
            other_custom.write_text("# Keep\n", encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                code = sync.main(
                    [
                        "--config",
                        str(cfg_path),
                        "--path",
                        str(custom_dir),
                        "--agent",
                        "engineering-reviewer",
                    ]
                )
            self.assertEqual(code, 0)
            self.assertTrue(other_custom.is_file())
            self.assertTrue((custom_dir / "engineering-reviewer.md").is_file())

    def test_global_prune_removes_unmanaged_stale_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg = _base_config(repo, tmp_path / "skills")
            _, records = sync.discover_catalog(repo)
            indexes = sync.build_catalog_indexes(records)
            dest = tmp_path / "plugin_agents"
            dest.mkdir()
            stale = dest / "stray-file.md"
            stale.write_text("# Stray\n", encoding="utf-8")

            planned, skill_names = sync.plan_sync(cfg, cfg["agents"], source_repo=repo, indexes=indexes)
            with contextlib.redirect_stdout(io.StringIO()):
                rc = sync.apply_sync(
                    cfg,
                    planned,
                    skill_names,
                    dest_dir=dest,
                    indexes=indexes,
                    dry_run=False,
                    clean_skills=False,
                    clean_all_agency=False,
                    prune_unmanaged=True,
                )
            self.assertEqual(rc, 0)
            self.assertFalse(stale.exists())
            self.assertTrue((dest / "engineering-builder.md").is_file())


class RepoIntegrityTests(unittest.TestCase):
    def test_plugin_manifest_is_valid(self) -> None:
        manifest_path = REPO_ROOT / "plugin.json"
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        self.assertEqual(set(data.keys()) - ALLOWED_PLUGIN_KEYS, set())
        self.assertEqual(data["name"], "agency-agents")
        logo_path = REPO_ROOT / data["logo"]
        self.assertTrue(logo_path.is_file(), f"logo not found: {logo_path}")
        prompts = data["suggestedPrompts"]
        self.assertIsInstance(prompts, list)
        self.assertTrue(1 <= len(prompts) <= 3)
        self.assertTrue(all(isinstance(p, str) and p.strip() for p in prompts))

    def test_agents_dir_matches_agents_json(self) -> None:
        cfg = json.loads((REPO_ROOT / "agents.json").read_text(encoding="utf-8"))
        expected_stems = {Path(entry["source"]).stem for entry in cfg["agents"]}
        self.assertEqual(len(expected_stems), 10)
        self.assertNotIn("engineering-senior-developer", expected_stems)

        actual_files = sorted((REPO_ROOT / "agents").glob("*.md"))
        actual_stems = {p.stem for p in actual_files}
        self.assertEqual(actual_stems, expected_stems)

        for md in actual_files:
            raw = md.read_bytes()
            self.assertNotIn(b"\r", raw, f"CRLF found in {md.name}")
            text = raw.decode("utf-8")
            fields, _ = sync.parse_frontmatter(text)
            self.assertTrue(REQUIRED_AGENT_KEYS.issubset(fields.keys()), f"Missing keys in {md.name}")
            self.assertEqual(fields["name"], md.stem)
            self.assertIn("<!-- agency-agents: source=", text)

    def test_skill_frontmatter_is_valid(self) -> None:
        skill_md = REPO_ROOT / "skills" / "agency-sync" / "SKILL.md"
        self.assertTrue(skill_md.is_file())
        raw = skill_md.read_bytes()
        self.assertNotIn(b"\r", raw)
        fields, _ = sync.parse_frontmatter(raw.decode("utf-8"))
        self.assertEqual(fields.get("name"), "agency-sync")
        self.assertTrue(bool(str(fields.get("description", "")).strip()))

    def test_mcp_app_bundle_and_config_exist(self) -> None:
        mcp_cfg = json.loads((REPO_ROOT / "mcp_config.json").read_text(encoding="utf-8"))
        manager = mcp_cfg.get("mcpServers", {}).get("manager")
        self.assertIsInstance(manager, dict)
        self.assertEqual(manager.get("command"), "node")
        self.assertIn("${PLUGIN_ROOT}/dist/server.mjs", manager.get("args", []))

        server_mjs = REPO_ROOT / "dist" / "server.mjs"
        app_html = REPO_ROOT / "dist" / "app.html"
        self.assertTrue(server_mjs.is_file() and server_mjs.stat().st_size > 0)
        self.assertTrue(app_html.is_file() and app_html.stat().st_size > 0)
        html = app_html.read_text(encoding="utf-8")
        self.assertNotIn("/*__INLINE_CSS__*/", html)
        self.assertNotIn("/*__INLINE_JS__*/", html)

    def test_rules_agents_md_is_valid(self) -> None:
        rule_path = REPO_ROOT / "rules" / "AGENTS.md"
        self.assertTrue(rule_path.is_file())
        raw = rule_path.read_bytes()
        self.assertTrue(0 < len(raw) < 2048)
        self.assertNotIn(b"\r", raw)
        text = raw.decode("utf-8")
        self.assertFalse(text.startswith("---"), "plugin rules/AGENTS.md should be plain markdown without frontmatter")
        self.assertTrue(bool(text.strip()))


if __name__ == "__main__":
    unittest.main()
