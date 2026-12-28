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
    (root / "tools.json").write_text(json.dumps({"tools": {}}), encoding="utf-8")
    (root / "strategy").mkdir(parents=True, exist_ok=True)
    (root / "strategy" / "runbooks.json").write_text(
        json.dumps(
            {
                "runbooks": [
                    {
                        "slug": "mini-sprint",
                        "title": "Mini Sprint",
                        "mode": "NEXUS-Micro",
                        "summary": "Small test runbook.",
                        "roster": [
                            {
                                "group": "Core",
                                "activation": "always",
                                "agents": ["engineering-builder", "engineering-reviewer"],
                            }
                        ],
                    }
                ]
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
            "emoji: 🔍\n"
            "color: '#3B82F6'\n"
            "vibe: Crisp and fair.\n"
            "tools: Read, Glob, Bash, WebFetch\n"
            "---\n\n"
            "# Reviewer\n"
        ),
        "engineering/engineering-builder.md": (
            "---\n"
            "name: Builder\n"
            "description: Builds features.\n"
            "---\n\n"
            "# Builder\n\n"
            "## Learning & Memory\n\n"
            "You remember across sessions.\n\n"
            "## Rules\n\n"
            "- **Memory**: Persistent memory enabled.\n"
            "- Ship clean code.\n"
        ),
        "engineering/engineering-software-architect.md": (
            "---\n"
            "name: Software Architect\n"
            "description: Designs systems.\n"
            "---\n\n"
            "# Architect\n"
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
            "  - Agent\n"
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


def _base_config(source_repo: Path, skills_dir: Path | None = None) -> dict:
    cfg: dict = {
        "source_repo": str(source_repo),
        "opencode_agents_dir": str(source_repo / "opencode"),
        "defaults": {
            "model": "inherit",
            "commandExecutionPolicy": "sandbox",
            "subagent": True,
            "mainAgent": False,
        },
        "profiles": {
            "readonly": {
                "tools": ["read_file", "search_web", "send_message"],
                "disallowedTools": ["edit_file", "write_file", "run_command"],
            },
            "audit": {
                "tools": ["read_file", "run_command", "manage_task", "search_web", "send_message"],
                "disallowedTools": ["edit_file", "write_file"],
            },
            "full": {
                "tools": [
                    "read_file",
                    "edit_file",
                    "write_file",
                    "run_command",
                    "manage_task",
                    "search_web",
                    "send_message",
                ],
                "disallowedTools": [],
            },
        },
        "agents": [{"source": "engineering/engineering-builder.md", "profile": "full"}],
    }
    if skills_dir is not None:
        cfg["skills_dir"] = str(skills_dir)
    return cfg


class FrontmatterAndToolsTests(unittest.TestCase):
    def test_parse_frontmatter_variants(self) -> None:
        text = (
            "---\n"
            'name: "Quoted\\nName"\n'
            "description: >-\n"
            "  Line one\n"
            "  line two.\n\n"
            "  Para two.\n"
            "notes: |\n"
            "  def f():\n"
            "    return 1\n"
            "tools: []\n"
            "services:\n"
            "  - name: UIZZE\n"
            "    url: https://uizze.com\n"
            "    tier: free\n"
            "---\n\n"
            "Body text\n"
        )
        fields, body = sync.parse_frontmatter(text)
        self.assertEqual(fields["name"], "Quoted\nName")
        self.assertEqual(fields["description"], "Line one line two.\nPara two.")
        self.assertEqual(fields["notes"], "def f():\n  return 1")
        self.assertEqual(fields["tools"], [])
        self.assertEqual(
            fields["services"],
            [{"name": "UIZZE", "url": "https://uizze.com", "tier": "free"}],
        )
        self.assertIn("Body text", body)

        csv_fields, _ = sync.parse_frontmatter(
            "---\nname: CSV\ndescription: Desc\ntools: Read, Bash, WebSearch, Task\n---\n\nBody\n"
        )
        self.assertEqual(
            sync.map_source_tools(tuple(sync._parse_tools_value(csv_fields["tools"]))),
            [
                "read_file",
                "run_command",
                "manage_task",
                "search_web",
                "invoke_subagent",
                "send_message",
            ],
        )

    def test_resolve_tools_priority_and_architect_heuristic(self) -> None:
        profiles = {
            "readonly": {"tools": ["read_file", "send_message"], "disallowedTools": ["edit_file", "write_file", "run_command"]},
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
        tools, disallowed, _, _, _, _, label = sync.resolve_tool_spec({"profile": "readonly"}, rec, profiles)
        self.assertEqual(label, "profile:readonly")
        self.assertEqual(tools, ["read_file", "send_message"])
        self.assertEqual(disallowed, ["edit_file", "write_file", "run_command"])

        arch_rec = sync.AgentRecord(
            source_rel="engineering/engineering-software-architect.md",
            path=Path("engineering-software-architect.md"),
            division="engineering",
            stem="engineering-software-architect",
            raw_name="Software Architect",
            name_slug="software-architect",
            description="Desc",
            source_tools=(),
            body="# Body\n",
        )
        self.assertEqual(sync.infer_default_profile(arch_rec), "full")

    def test_render_empty_tools_disallowed_skills_and_marker(self) -> None:
        rendered = sync.render_agent_markdown(
            name="demo",
            description="Demo agent",
            subagent=True,
            main_agent=False,
            model="inherit",
            command_execution_policy="sandbox",
            tools=[],
            disallowed_tools=["edit_file", "write_file"],
            skills=["code-review"],
            body="# Demo\n\n## Learning & Memory\n\nForget me.\n\n## Keep\n\nHello.\n",
            source_rel="engineering/demo.md",
            include_adapter=True,
            overlay_text="Always use Go 1.24.",
            source_sha256="abc123",
            compact=True,
        )
        self.assertIn("tools: []\n", rendered)
        self.assertIn("disallowedTools:\n  - edit_file\n  - write_file\n", rendered)
        self.assertIn("skills:\n  - code-review\n", rendered)
        self.assertIn("## Antigravity Runtime Notes", rendered)
        self.assertIn("## Local Project Conventions\n\nAlways use Go 1.24.", rendered)
        self.assertNotIn("Forget me.", rendered)
        self.assertIn("source_sha256=abc123", rendered)
        self.assertIn("rendered_sha256=", rendered)
        self.assertIn("compact=true", rendered)
        self.assertNotIn("\r", rendered)


class ResolutionAndSafetyTests(unittest.TestCase):
    def test_resolve_identifier_variants(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = _write_fake_catalog(Path(tmp) / "repo")
            _, records = sync.discover_catalog(repo)
            indexes = sync.build_catalog_indexes(records)

            self.assertEqual(sync.resolve_identifier("engineering/engineering-reviewer.md", indexes).stem, "engineering-reviewer")
            self.assertEqual(sync.resolve_identifier("engineering-reviewer", indexes).stem, "engineering-reviewer")
            self.assertEqual(sync.resolve_identifier("code-reviewer", indexes).stem, "engineering-reviewer")
            self.assertEqual(sync.resolve_identifier("agency-code-reviewer", indexes).stem, "engineering-reviewer")
            with self.assertRaisesRegex(ValueError, "Ambiguous"):
                sync.resolve_identifier("shared-name", indexes)
            with self.assertRaisesRegex(ValueError, "not found"):
                sync.resolve_identifier("does-not-exist", indexes)

    def test_validate_agent_id_hardening(self) -> None:
        for builtin in ("self", "research", "browser", "image-generator", "Self", "RESEARCH"):
            with self.assertRaisesRegex(ValueError, "collides"):
                sync.validate_agent_id(builtin, f"engineering/{builtin}.md")
        for bad in ("bad/id", "bad\\id", "a,b", "-flag", "has space", "foo:bar", "trail.", "CON", "nul.md", "bad#hash"):
            with self.assertRaises(ValueError, msg=f"Should reject {bad!r}"):
                sync.validate_agent_id(bad, "engineering/bad.md")

    def test_case_insensitive_duplicate_id_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = _write_fake_catalog(Path(tmp) / "repo")
            _, records = sync.discover_catalog(repo)
            indexes = sync.build_catalog_indexes(records)
            cfg = _base_config(repo)
            entries = [
                {"source": "engineering/engineering-builder.md", "name": "MyAgent"},
                {"source": "engineering/engineering-reviewer.md", "name": "myagent"},
            ]
            with self.assertRaisesRegex(ValueError, "case-insensitive"):
                sync.plan_sync(cfg, entries, source_repo=repo, indexes=indexes)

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

    def test_extract_catalog_from_zip_filters_strategy_and_blocks_zip_slip(self) -> None:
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
                zf.writestr("agency-agents-main/tools.json", json.dumps({"tools": {}}))
                zf.writestr("agency-agents-main/LICENSE", "MIT")
                zf.writestr("agency-agents-main/strategy/runbooks.json", json.dumps({"runbooks": []}))
                zf.writestr("agency-agents-main/engineering/engineering-builder.md", "---\nname: B\ndescription: D\n---\n")
                zf.writestr("agency-agents-main/integrations/antigravity/huge.md", "skip me")

            out_dir = tmp_path / "out_clean"
            sync.extract_catalog_from_zip(clean_zip, out_dir, archive_url=clean_zip.as_uri())
            self.assertTrue((out_dir / "divisions.json").is_file())
            self.assertTrue((out_dir / "tools.json").is_file())
            self.assertTrue((out_dir / "strategy" / "runbooks.json").is_file())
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

    def test_atomic_config_write_and_validation_guard(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg_path = tmp_path / "agents.json"
            cfg_data = _base_config(repo, tmp_path / "skills")
            original = json.dumps(cfg_data, indent=2) + "\n"
            cfg_path.write_text(original, encoding="utf-8")

            bad_file = tmp_path / "bad.json"
            bad_file.write_text(
                json.dumps({"agents": [{"source": "engineering/engineering-builder.md", "name": "self"}]}),
                encoding="utf-8",
            )

            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = sync.main(["--config", str(cfg_path), "--agents-file", str(bad_file)])
            self.assertEqual(code, 1)
            self.assertIn("collides", stderr.getvalue())
            self.assertEqual(cfg_path.read_text(encoding="utf-8"), original)

            # Verify no leftover .tmp files after atomic save_config
            sync.save_config(cfg_path, cfg_data)
            tmp_leftovers = list(tmp_path.glob("*.tmp"))
            self.assertEqual(tmp_leftovers, [])

    def test_safe_pruning_preserves_unmarked_matching_stem_unless_opted_in(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(repo)), encoding="utf-8")

            project_dir = tmp_path / "proj"
            proj_agents = project_dir / ".agents" / "agents"
            proj_agents.mkdir(parents=True)
            custom = proj_agents / "my-custom-helper.md"
            custom.write_text("---\nname: my-custom-helper\ndescription: Custom\n---\n\n# Custom\n", encoding="utf-8")
            unmarked_matching_stem = proj_agents / "research-analyst.md"
            unmarked_matching_stem.write_text("---\nname: research-analyst\ndescription: User own\n---\n\n# Own\n", encoding="utf-8")
            stale_marked = proj_agents / "old-renamed-agency.md"
            stale_marked.write_text(
                "---\nname: old-renamed-agency\ndescription: Old\n---\n\n# Old\n\n<!-- agency-agents: source=engineering/old.md -->\n",
                encoding="utf-8",
            )

            with contextlib.redirect_stdout(io.StringIO()):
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
            self.assertTrue(custom.is_file())
            self.assertTrue(unmarked_matching_stem.is_file(), "unmarked file matching upstream stem must NOT be pruned by default")
            self.assertFalse(stale_marked.is_file(), "marked stale agency agent should be pruned")

            # Opt-in --prune-unmanaged-stems removes it
            with contextlib.redirect_stdout(io.StringIO()):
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
                        "--prune-unmanaged-stems",
                    ]
                )
            self.assertEqual(code, 0)
            self.assertFalse(unmarked_matching_stem.is_file())

    def test_custom_config_defaults_to_sibling_agents_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            custom_dir = tmp_path / "isolated"
            custom_dir.mkdir()
            cfg_path = custom_dir / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(repo)), encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                code = sync.main(["--config", str(cfg_path), "--add", "engineering-reviewer", "--profile", "readonly"])
            self.assertEqual(code, 0)
            self.assertTrue((custom_dir / "agents" / "engineering-builder.md").is_file())
            self.assertTrue((custom_dir / "agents" / "engineering-reviewer.md").is_file())
            # Also verify no skills_dir crash happened.

    def test_set_profile_protects_explicit_tools_and_remove_warns_partial(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg = _base_config(repo)
            cfg["agents"] = [
                {"source": "engineering/engineering-builder.md", "name": "my-builder", "tools": ["read_file"]},
                {"source": "engineering/engineering-reviewer.md", "profile": "audit"},
            ]
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(cfg), encoding="utf-8")

            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                code = sync.main(["--config", str(cfg_path), "--set-profile", "my-builder", "full"])
            self.assertEqual(code, 1)
            self.assertIn("explicit 'tools'", stderr.getvalue())

            with contextlib.redirect_stdout(io.StringIO()):
                code = sync.main(["--config", str(cfg_path), "--set-profile", "my-builder", "full", "--force-profile"])
            self.assertEqual(code, 0)
            saved = json.loads(cfg_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["agents"][0]["profile"], "full")
            self.assertNotIn("tools", saved["agents"][0])

            stderr_rm = io.StringIO()
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(stderr_rm):
                code = sync.main(["--config", str(cfg_path), "--remove", "engineering-reviewer,does-not-exist"])
            self.assertEqual(code, 0)
            self.assertIn("does-not-exist", stderr_rm.getvalue())

    def test_local_edit_protection_and_force_overwrite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(repo)), encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                sync.main(["--config", str(cfg_path)])

            agent_file = tmp_path / "agents" / "engineering-builder.md"
            original = agent_file.read_text(encoding="utf-8")
            agent_file.write_text(original.replace("# Builder", "# Hand-edited Builder"), encoding="utf-8")

            stderr = io.StringIO()
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(stderr):
                code = sync.main(["--config", str(cfg_path)])
            self.assertEqual(code, 0)
            self.assertIn("locally modified", stderr.getvalue())
            self.assertIn("Hand-edited Builder", agent_file.read_text(encoding="utf-8"))

            with contextlib.redirect_stdout(io.StringIO()):
                code = sync.main(["--config", str(cfg_path), "--force"])
            self.assertEqual(code, 0)
            self.assertNotIn("Hand-edited Builder", agent_file.read_text(encoding="utf-8"))

    def test_packs_json_status_recommend_and_overlay_merge(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            repo = _write_fake_catalog(tmp_path / "repo")
            cfg_path = tmp_path / "agents.json"
            cfg_path.write_text(json.dumps(_base_config(repo)), encoding="utf-8")

            # List packs JSON
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                rc = sync.main(["--config", str(cfg_path), "--list", "packs", "--json"])
            self.assertEqual(rc, 0)
            packs = json.loads(out.getvalue())["packs"]
            self.assertTrue(any(p["slug"] == "mini-sprint" for p in packs))

            # Runbook selection + overlays
            overlays_dir = tmp_path / "overlays"
            overlays_dir.mkdir()
            (overlays_dir / "_global.md").write_text("Global rule.", encoding="utf-8")
            (overlays_dir / "engineering-builder.md").write_text("Builder rule.", encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()):
                rc = sync.main(["--config", str(cfg_path), "--pack", "mini-sprint"])
            self.assertEqual(rc, 0)
            rendered = (tmp_path / "agents" / "engineering-builder.md").read_text(encoding="utf-8")
            self.assertIn("Global rule.", rendered)
            self.assertIn("Builder rule.", rendered)

            # Status JSON
            out_st = io.StringIO()
            with contextlib.redirect_stdout(out_st):
                rc = sync.main(["--config", str(cfg_path), "--status", "--json"])
            self.assertEqual(rc, 0)
            st = json.loads(out_st.getvalue())
            self.assertIn("contextBudget", st)
            self.assertEqual(len(st["agents"]), 2)

            # Recommend JSON
            proj = tmp_path / "go_proj"
            proj.mkdir()
            (proj / "go.mod").write_text("module example.com/demo\n", encoding="utf-8")
            out_rec = io.StringIO()
            with contextlib.redirect_stdout(out_rec):
                rc = sync.main(["--config", str(cfg_path), "--recommend", str(proj), "--json"])
            self.assertEqual(rc, 0)
            rec_data = json.loads(out_rec.getvalue())
            self.assertTrue(any("Go" in s for s in rec_data["signals"]))

    def test_malformed_upstream_file_does_not_crash_catalog(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = _write_fake_catalog(Path(tmp) / "repo")
            (repo / "engineering" / "broken.md").write_text("---\nname: Broken\n---\nNo desc\n", encoding="utf-8")
            stderr = io.StringIO()
            with contextlib.redirect_stderr(stderr):
                _, records = sync.discover_catalog(repo)
            self.assertIn("skipping malformed agent", stderr.getvalue())
            self.assertGreaterEqual(len(records), 5)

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
        expected_stems = {Path(entry.get("name") or entry["source"]).stem for entry in cfg["agents"]}
        self.assertGreaterEqual(len(expected_stems), 1)
        self.assertIn("readonly", cfg["profiles"])
        self.assertIn("audit", cfg["profiles"])
        self.assertIn("full", cfg["profiles"])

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

    def test_wrappers_use_lf_and_utf8(self) -> None:
        for name in ("sync.sh", "sync.ps1"):
            raw = (REPO_ROOT / name).read_bytes()
            self.assertNotIn(b"\r", raw, f"CRLF found in {name}")
            text = raw.decode("utf-8")
            self.assertIn("PYTHONUTF8", text)
            self.assertIn("PYTHONDONTWRITEBYTECODE", text)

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
        self.assertGreater(len(raw), 0)
        self.assertNotIn(b"\r", raw)
        text = raw.decode("utf-8")
        self.assertFalse(text.startswith("---"), "plugin rules/AGENTS.md should be plain markdown without frontmatter")
        self.assertTrue(bool(text.strip()))


if __name__ == "__main__":
    unittest.main()
