#!/usr/bin/env python3
"""Sync selected roles from msitarzewski/agency-agents into native Antigravity subagents."""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any
import urllib.error
import urllib.request
import zipfile

PLUGIN_DIR = Path(__file__).resolve().parent
CONFIG_PATH = PLUGIN_DIR / "agents.json"

UPSTREAM_REPO_URL = "https://github.com/msitarzewski/agency-agents.git"
UPSTREAM_ARCHIVE_URL = "https://github.com/msitarzewski/agency-agents/archive/refs/heads/main.zip"
ARCHIVE_MARKER_FILE = ".agency-agents-archive-source.json"

BUILTIN_AGENTS = frozenset({"self", "research", "browser", "image-generator"})
AUDIT_DIVISIONS = frozenset({"academic", "research"})
AUDIT_ROLE_TOKENS = frozenset({"audit", "auditor", "review", "reviewer", "architect"})

CANONICAL_TOOLS = (
    "read_file",
    "edit_file",
    "write_file",
    "run_command",
    "manage_task",
    "search_web",
    "send_message",
)

CLAUDE_TOOL_MAP: dict[str, tuple[str, ...]] = {
    "read": ("read_file",),
    "glob": ("read_file",),
    "grep": ("read_file",),
    "ls": ("read_file",),
    "notebookread": ("read_file",),
    "edit": ("edit_file",),
    "multiedit": ("edit_file",),
    "notebookedit": ("edit_file",),
    "write": ("write_file",),
    "bash": ("run_command", "manage_task"),
    "websearch": ("search_web",),
    "webfetch": ("search_web",),
}


@dataclass(frozen=True)
class AgentRecord:
    source_rel: str
    path: Path
    division: str
    stem: str
    raw_name: str
    name_slug: str
    description: str
    source_tools: tuple[str, ...]
    body: str


def _unquote_yaml_scalar(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value.startswith('"') and value.endswith('"'):
        inner = value[1:-1]
        return re.sub(r'\\(["\\])', r"\1", inner)
    if len(value) >= 2 and value.startswith("'") and value.endswith("'"):
        inner = value[1:-1]
        return inner.replace("''", "'")
    return value


def _parse_tools_value(raw: str | list[str]) -> list[str]:
    if isinstance(raw, list):
        items = raw
    else:
        stripped = raw.strip()
        if not stripped:
            return []
        if stripped.startswith("[") and stripped.endswith("]"):
            stripped = stripped[1:-1]
        items = stripped.split(",")
    result: list[str] = []
    for item in items:
        cleaned = _unquote_yaml_scalar(str(item))
        if cleaned:
            result.append(cleaned)
    return result


def parse_frontmatter(text: str) -> tuple[dict[str, str | list[str]], str]:
    """Parse leading YAML frontmatter (`--- ... ---`) and return (fields, body)."""
    lines = text.splitlines(keepends=True)
    if not lines or lines[0].rstrip("\r\n") != "---":
        raise ValueError("Missing opening YAML frontmatter fence '---'")

    closing_idx: int | None = None
    for idx in range(1, len(lines)):
        if lines[idx].rstrip("\r\n") == "---":
            closing_idx = idx
            break

    if closing_idx is None:
        raise ValueError("Missing closing YAML frontmatter fence '---'")

    fm_lines = [line.rstrip("\r\n") for line in lines[1:closing_idx]]
    body = "".join(lines[closing_idx + 1 :]).replace("\r\n", "\n").replace("\r", "\n")

    fields: dict[str, str | list[str]] = {}
    current_key: str | None = None
    current_parts: list[str] = []
    current_list: list[str] | None = None
    block_mode: str | None = None  # '>' or '|'

    def flush() -> None:
        nonlocal current_key, current_parts, current_list, block_mode
        if current_key is None:
            return
        if current_list is not None:
            fields[current_key] = current_list
        elif block_mode == "|":
            raw = "\n".join(current_parts)
            fields[current_key] = _unquote_yaml_scalar(raw)
        else:
            raw = " ".join(part for part in current_parts if part)
            fields[current_key] = _unquote_yaml_scalar(raw)
        current_key = None
        current_parts = []
        current_list = None
        block_mode = None

    key_re = re.compile(r"^([A-Za-z0-9_-]+):\s*(.*)$")
    list_item_re = re.compile(r"^\s*-\s+(.*)$")

    for line in fm_lines:
        if current_key is not None and (line.startswith(" ") or line.startswith("\t")):
            list_match = list_item_re.match(line)
            if list_match and block_mode is None and (current_list is not None or not current_parts):
                if current_list is None:
                    current_list = []
                current_list.append(_unquote_yaml_scalar(list_match.group(1)))
                continue
            stripped = line.strip()
            if stripped or block_mode == "|":
                current_parts.append(stripped)
            continue

        # Handle unindented YAML list items directly after `key:`
        if current_key is not None and block_mode is None and (current_list is not None or not current_parts):
            list_match = list_item_re.match(line)
            if list_match and not line.startswith((" ", "\t")):
                if current_list is None:
                    current_list = []
                current_list.append(_unquote_yaml_scalar(list_match.group(1)))
                continue

        match = key_re.match(line)
        if match:
            flush()
            current_key = match.group(1)
            rest = match.group(2).strip()
            if rest in (">", ">-", "|", "|-"):
                block_mode = rest[0]
            elif rest:
                current_parts = [rest]
        elif current_key is not None and not line.strip():
            if block_mode == "|":
                current_parts.append("")
            continue

    flush()
    return fields, body


def slugify(value: str) -> str:
    """Convert a display name into a lowercase hyphenated slug."""
    lowered = value.lower()
    replaced = re.sub(r"[^a-z0-9]+", "-", lowered)
    return replaced.strip("-")


def normalize_rel_source(value: str) -> str:
    """Normalize a relative source path to forward slashes."""
    normalized = value.replace("\\", "/").strip()
    while normalized.startswith("./"):
        normalized = normalized[2:]
    return normalized


def split_csv_values(values: list[str] | None) -> list[str]:
    """Flatten repeatable and comma-separated CLI flag values while preserving order."""
    if not values:
        return []
    result: list[str] = []
    for raw in values:
        for part in raw.split(","):
            cleaned = part.strip()
            if cleaned:
                result.append(cleaned)
    return result


def parse_agent_file(path: Path, *, source_repo: Path, division: str) -> AgentRecord:
    raw = path.read_text(encoding="utf-8-sig")
    fields, body = parse_frontmatter(raw)
    raw_name_val = fields.get("name", "")
    raw_name = raw_name_val.strip() if isinstance(raw_name_val, str) else ""
    desc_val = fields.get("description", "")
    desc_str = " ".join(desc_val) if isinstance(desc_val, list) else desc_val
    description = re.sub(r"\s+", " ", desc_str).strip()
    if not description:
        raise ValueError(f"Missing 'description' in frontmatter of {path}")
    raw_tools = fields.get("tools", "")
    source_tools = tuple(_parse_tools_value(raw_tools))
    source_rel = normalize_rel_source(path.relative_to(source_repo).as_posix())
    name_slug = slugify(raw_name) if raw_name else slugify(path.stem)
    return AgentRecord(
        source_rel=source_rel,
        path=path,
        division=division,
        stem=path.stem,
        raw_name=raw_name or path.stem,
        name_slug=name_slug,
        description=description,
        source_tools=source_tools,
        body=body,
    )


def _validate_zip_member_rel(raw_name: str) -> str:
    """Validate a zip entry path against absolute paths, drive letters, and '..' traversal."""
    normalized = raw_name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise ValueError(f"Unsafe absolute path in archive: {raw_name!r}")
    parts = [p for p in normalized.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ValueError(f"Unsafe path traversal entry in archive: {raw_name!r}")
    return "/".join(parts)


def extract_catalog_from_zip(
    zip_path: Path,
    target_dir: Path,
    *,
    archive_url: str,
) -> None:
    """Extract only divisions.json, LICENSE, and division directories from an upstream zip."""
    with zipfile.ZipFile(zip_path, "r") as zf:
        safe_members: list[tuple[zipfile.ZipInfo, str]] = []
        for info in zf.infolist():
            rel_norm = _validate_zip_member_rel(info.filename)
            if not info.is_dir() and rel_norm:
                safe_members.append((info, rel_norm))

        # Locate the single root prefix containing divisions.json (e.g. "agency-agents-main/" or "").
        div_candidates = [
            rel_norm for _, rel_norm in safe_members if rel_norm == "divisions.json" or rel_norm.endswith("/divisions.json")
        ]
        if len(div_candidates) != 1:
            raise ValueError(
                f"Expected exactly one divisions.json in archive, found {len(div_candidates)}"
            )
        div_member_path = div_candidates[0]
        prefix = div_member_path[: -len("divisions.json")]

        div_raw = zf.read(next(info for info, rel in safe_members if rel == div_member_path))
        div_data = json.loads(div_raw.decode("utf-8-sig"))
        divisions_obj = div_data.get("divisions")
        if not isinstance(divisions_obj, dict) or not divisions_obj:
            raise ValueError("Invalid divisions.json inside archive: missing 'divisions' object")
        allowed_divisions = set(divisions_obj.keys())

        target_dir.mkdir(parents=True, exist_ok=True)
        target_root = target_dir.resolve()

        for info, rel_norm in safe_members:
            if prefix and not rel_norm.startswith(prefix):
                continue
            inner = rel_norm[len(prefix) :]
            if not inner:
                continue
            top_segment = inner.split("/", 1)[0]
            keep = inner in ("divisions.json", "LICENSE") or (
                "/" in inner and top_segment in allowed_divisions
            )
            if not keep:
                continue

            dest = (target_root / inner).resolve()
            try:
                dest.relative_to(target_root)
            except ValueError as exc:
                raise ValueError(f"Unsafe archive destination outside target dir: {info.filename!r}") from exc

            dest.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, dest.open("wb") as dst:
                shutil.copyfileobj(src, dst)

    marker_path = target_dir / ARCHIVE_MARKER_FILE
    marker_path.write_text(
        json.dumps({"source": "zip", "archive_url": archive_url}, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def _run_git(args: list[str], *, cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )


def _bootstrap_via_git(source_repo: Path, repo_url: str) -> None:
    if not shutil.which("git"):
        raise ValueError("git is not installed")
    source_repo.parent.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix=".agency-agents-tmp-", dir=source_repo.parent))
    moved = False
    try:
        clone_res = _run_git(
            ["clone", "--depth", "1", "--filter=blob:none", "--no-checkout", repo_url, str(tmp_dir)]
        )
        if clone_res.returncode != 0:
            raise ValueError(f"git clone failed: {clone_res.stderr.strip() or clone_res.stdout.strip()}")

        div_res = _run_git(["show", "HEAD:divisions.json"], cwd=tmp_dir)
        if div_res.returncode != 0:
            raise ValueError(f"Failed to read divisions.json from clone: {div_res.stderr.strip()}")
        div_data = json.loads(div_res.stdout)
        divisions_obj = div_data.get("divisions")
        if not isinstance(divisions_obj, dict) or not divisions_obj:
            raise ValueError("Invalid divisions.json in upstream repository")
        division_names = sorted(divisions_obj.keys())

        init_res = _run_git(["sparse-checkout", "init", "--cone"], cwd=tmp_dir)
        if init_res.returncode != 0:
            raise ValueError(f"git sparse-checkout init failed: {init_res.stderr.strip()}")

        set_res = _run_git(["sparse-checkout", "set", *division_names], cwd=tmp_dir)
        if set_res.returncode != 0:
            raise ValueError(f"git sparse-checkout set failed: {set_res.stderr.strip()}")

        co_res = _run_git(["checkout"], cwd=tmp_dir)
        if co_res.returncode != 0:
            raise ValueError(f"git checkout failed: {co_res.stderr.strip()}")

        shutil.move(str(tmp_dir), str(source_repo))
        moved = True
    finally:
        if not moved and tmp_dir.exists():
            shutil.rmtree(tmp_dir, ignore_errors=True)


def _download_and_extract_zip(target_dir: Path, archive_url: str) -> None:
    req = urllib.request.Request(
        archive_url,
        headers={"User-Agent": "antigravity-agency-agents"},
    )
    with tempfile.TemporaryDirectory(prefix=".agency-agents-dl-") as dl_tmp:
        zip_path = Path(dl_tmp) / "agency-agents.zip"
        try:
            with urllib.request.urlopen(req, timeout=60) as resp, zip_path.open("wb") as dst:
                shutil.copyfileobj(resp, dst)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise ValueError(f"Failed to download upstream archive from {archive_url}: {exc}") from exc

        extract_catalog_from_zip(zip_path, target_dir, archive_url=archive_url)


def _format_offline_hint(source_repo: Path) -> str:
    return (
        "The 10 pre-bundled starter subagents in agents/ still work offline.\n"
        "To fetch the catalog manually, run:\n"
        f"  git clone {UPSTREAM_REPO_URL} \"{source_repo}\""
    )


def bootstrap_source_repo(
    source_repo: Path,
    *,
    repo_url: str = UPSTREAM_REPO_URL,
    archive_url: str = UPSTREAM_ARCHIVE_URL,
) -> str:
    """Fetch a lightweight upstream catalog (divisions.json + division dirs) into source_repo."""
    print(f"Fetching agency-agents catalog into {source_repo}...", file=sys.stderr)
    git_error: str | None = None
    if shutil.which("git"):
        try:
            _bootstrap_via_git(source_repo, repo_url)
            return "git"
        except (ValueError, json.JSONDecodeError, OSError) as exc:
            git_error = str(exc)
            print(
                f"Warning: sparse git clone failed ({git_error}); falling back to ZIP archive.",
                file=sys.stderr,
            )

    source_repo.parent.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix=".agency-agents-zip-", dir=source_repo.parent))
    moved = False
    try:
        _download_and_extract_zip(tmp_dir, archive_url)
        shutil.move(str(tmp_dir), str(source_repo))
        moved = True
        return "zip"
    except (ValueError, json.JSONDecodeError, zipfile.BadZipFile, OSError) as exc:
        detail = f"{exc} (git error: {git_error})" if git_error else str(exc)
        raise ValueError(
            f"Unable to fetch agency-agents catalog: {detail}\n{_format_offline_hint(source_repo)}"
        ) from exc
    finally:
        if not moved and tmp_dir.exists():
            shutil.rmtree(tmp_dir, ignore_errors=True)


def update_source_repo(
    source_repo: Path,
    *,
    repo_url: str = UPSTREAM_REPO_URL,
    archive_url: str = UPSTREAM_ARCHIVE_URL,
) -> str:
    """Refresh source_repo from upstream (git pull --ff-only or re-fetch auto-managed ZIP)."""
    if not source_repo.exists():
        return bootstrap_source_repo(source_repo, repo_url=repo_url, archive_url=archive_url)

    if (source_repo / ".git").exists():
        if not shutil.which("git"):
            raise ValueError(f"git is required to update git repository at {source_repo}")
        print(f"Updating git catalog at {source_repo}...", file=sys.stderr)
        pull_res = _run_git(["pull", "--ff-only"], cwd=source_repo)
        if pull_res.returncode != 0:
            detail = pull_res.stderr.strip() or pull_res.stdout.strip()
            raise ValueError(f"git pull --ff-only failed in {source_repo}: {detail}")

        sparse_res = _run_git(["config", "--bool", "core.sparseCheckout"], cwd=source_repo)
        if sparse_res.returncode == 0 and sparse_res.stdout.strip().lower() == "true":
            div_file = source_repo / "divisions.json"
            if div_file.is_file():
                div_data = json.loads(div_file.read_text(encoding="utf-8-sig"))
                divisions_obj = div_data.get("divisions")
                if isinstance(divisions_obj, dict) and divisions_obj:
                    set_res = _run_git(["sparse-checkout", "set", *sorted(divisions_obj.keys())], cwd=source_repo)
                    if set_res.returncode != 0:
                        raise ValueError(
                            f"git sparse-checkout set failed in {source_repo}: {set_res.stderr.strip()}"
                        )
        return "git"

    if (source_repo / ARCHIVE_MARKER_FILE).is_file():
        print(f"Updating archive catalog at {source_repo}...", file=sys.stderr)
        tmp_new = Path(tempfile.mkdtemp(prefix=".agency-agents-upd-", dir=source_repo.parent))
        backup_dir = source_repo.parent / f".agency-agents-bak-{tmp_new.name.rsplit('-', 1)[-1]}"
        swapped_old = False
        swapped_new = False
        try:
            _download_and_extract_zip(tmp_new, archive_url)
            source_repo.rename(backup_dir)
            swapped_old = True
            tmp_new.rename(source_repo)
            swapped_new = True
            shutil.rmtree(backup_dir, ignore_errors=True)
            return "zip"
        except (ValueError, json.JSONDecodeError, zipfile.BadZipFile, OSError) as exc:
            if swapped_old and not swapped_new and backup_dir.exists() and not source_repo.exists():
                backup_dir.rename(source_repo)
            raise ValueError(
                f"Unable to update archive catalog at {source_repo}: {exc}\n{_format_offline_hint(source_repo)}"
            ) from exc
        finally:
            if not swapped_new and tmp_new.exists():
                shutil.rmtree(tmp_new, ignore_errors=True)

    raise ValueError(
        f"Cannot auto-update unmanaged directory: {source_repo} "
        "(not a git repository or auto-fetched archive cache)"
    )


def discover_catalog(source_repo: Path) -> tuple[list[str], list[AgentRecord]]:
    """Discover divisions from divisions.json and scan all frontmatter agent .md files."""
    divisions_file = source_repo / "divisions.json"
    if not divisions_file.is_file():
        raise ValueError(f"divisions.json not found in source_repo: {divisions_file}")

    with divisions_file.open("r", encoding="utf-8-sig") as f:
        data = json.load(f)

    divisions_obj = data.get("divisions")
    if not isinstance(divisions_obj, dict):
        raise ValueError(f"Invalid divisions.json format: missing 'divisions' object in {divisions_file}")

    divisions = sorted(divisions_obj.keys())
    records: list[AgentRecord] = []
    for division in divisions:
        div_dir = source_repo / division
        if not div_dir.is_dir():
            continue
        for md_path in sorted(div_dir.rglob("*.md"), key=lambda p: p.relative_to(source_repo).as_posix()):
            if not md_path.is_file():
                continue
            with md_path.open("r", encoding="utf-8-sig") as f:
                first_line = f.readline()
            if first_line.rstrip("\r\n") != "---":
                continue
            records.append(parse_agent_file(md_path, source_repo=source_repo, division=division))

    return divisions, records


def build_catalog_indexes(records: list[AgentRecord]) -> dict[str, Any]:
    by_rel: dict[str, AgentRecord] = {}
    by_stem: dict[str, list[AgentRecord]] = {}
    by_slug: dict[str, list[AgentRecord]] = {}
    for rec in records:
        by_rel[rec.source_rel.lower()] = rec
        by_stem.setdefault(rec.stem.lower(), []).append(rec)
        by_slug.setdefault(rec.name_slug.lower(), []).append(rec)
    return {
        "by_rel": by_rel,
        "by_stem": by_stem,
        "by_slug": by_slug,
    }


def resolve_identifier(
    identifier: str,
    indexes: dict[str, Any],
) -> AgentRecord:
    """Resolve a relative path, file stem, bare slugified name, or legacy agency-<slug>."""
    cleaned = identifier.strip()
    if not cleaned:
        raise ValueError("Empty agent identifier")

    rel = normalize_rel_source(cleaned)
    by_rel: dict[str, AgentRecord] = indexes["by_rel"]
    by_stem: dict[str, list[AgentRecord]] = indexes["by_stem"]
    by_slug: dict[str, list[AgentRecord]] = indexes["by_slug"]

    # 1. Exact relative path
    if rel.lower() in by_rel:
        return by_rel[rel.lower()]

    # Allow path without .md suffix
    if not rel.lower().endswith(".md") and f"{rel.lower()}.md" in by_rel:
        return by_rel[f"{rel.lower()}.md"]

    # Build stem / slug candidates (strip optional .md and optional legacy agency- prefix)
    candidate = Path(rel).name
    if candidate.lower().endswith(".md"):
        candidate = candidate[:-3]
    cand_lower = candidate.lower()

    def pick_unique(matches: list[AgentRecord], label: str) -> AgentRecord:
        if len(matches) == 1:
            return matches[0]
        opts = ", ".join(m.source_rel for m in matches)
        raise ValueError(f"Ambiguous agent identifier '{identifier}' ({label}): matches {opts}")

    # 2. File stem
    if cand_lower in by_stem:
        return pick_unique(by_stem[cand_lower], "stem")

    # 3. Bare slugified name
    cand_slug = slugify(candidate)
    if cand_slug in by_slug:
        return pick_unique(by_slug[cand_slug], "name slug")

    # 4. Legacy agency-<slug> prefix
    if cand_lower.startswith("agency-"):
        stripped = cand_lower[len("agency-") :]
        if stripped in by_stem:
            return pick_unique(by_stem[stripped], "legacy stem")
        stripped_slug = slugify(stripped)
        if stripped_slug in by_slug:
            return pick_unique(by_slug[stripped_slug], "legacy name slug")

    raise ValueError(f"Agent not found in source_repo: '{identifier}'")


def map_source_tools(source_tools: tuple[str, ...]) -> list[str]:
    """Map Claude Code tool names to Antigravity native tools in canonical order."""
    mapped: set[str] = {"send_message"}
    for raw in source_tools:
        key = re.sub(r"[^a-z0-9]", "", raw.lower())
        if key in CLAUDE_TOOL_MAP:
            mapped.update(CLAUDE_TOOL_MAP[key])
    return [tool for tool in CANONICAL_TOOLS if tool in mapped]


def infer_default_profile(record: AgentRecord) -> str:
    """Smart role/division heuristic when neither explicit tools, profile, nor frontmatter tools exist."""
    if record.division.lower() in AUDIT_DIVISIONS:
        return "audit"
    stem_lower = record.stem.lower()
    slug_lower = record.name_slug.lower()
    if "security-audit" in stem_lower or "security-audit" in slug_lower:
        return "audit"
    tokens = set(re.split(r"[^a-z0-9]+", f"{stem_lower} {slug_lower}"))
    if tokens & AUDIT_ROLE_TOKENS:
        return "audit"
    return "full"


def resolve_tools(
    entry: dict[str, Any],
    record: AgentRecord,
    profiles: dict[str, list[str]],
) -> tuple[list[str], str]:
    """Resolve tools and label describing source of resolution.

    Priority:
      (a) Explicit "tools" list in agents.json entry
      (b) Explicit "profile" in agents.json entry
      (c) Non-empty frontmatter tools: mapped from Claude Code names
      (d) Smart role/division heuristic
    """
    if "tools" in entry:
        explicit_tools = entry["tools"]
        if not isinstance(explicit_tools, list) or not all(isinstance(t, str) for t in explicit_tools):
            raise ValueError(f"Invalid 'tools' list for {record.source_rel}")
        return list(explicit_tools), "explicit:tools"

    if "profile" in entry and entry["profile"] is not None:
        profile_name = str(entry["profile"])
        if profile_name not in profiles:
            raise ValueError(f"Unknown profile '{profile_name}' for {record.source_rel}")
        return list(profiles[profile_name]), f"profile:{profile_name}"

    if record.source_tools:
        return map_source_tools(record.source_tools), "frontmatter:tools"

    inferred = infer_default_profile(record)
    if inferred not in profiles:
        raise ValueError(f"Inferred profile '{inferred}' not defined in agents.json profiles")
    return list(profiles[inferred]), f"auto:{inferred}"


def validate_agent_id(agent_id: str, source_rel: str) -> None:
    if not agent_id or agent_id in (".", "..") or "/" in agent_id or "\\" in agent_id:
        raise ValueError(f"Invalid agent ID '{agent_id}' for {source_rel}")
    if agent_id in BUILTIN_AGENTS:
        raise ValueError(
            f"Agent ID '{agent_id}' from {source_rel} collides with Antigravity built-in '{agent_id}'"
        )


MANAGED_MARKER_PREFIX = "<!-- agency-agents:"


def is_managed_agent_file(path: Path, indexes: dict[str, Any]) -> bool:
    """Return True if a markdown file belongs to agency-agents (marker or known stem)."""
    try:
        content = path.read_text(encoding="utf-8-sig")
    except OSError:
        content = ""
    if MANAGED_MARKER_PREFIX in content:
        return True
    return path.stem.lower() in indexes["by_stem"]


def render_agent_markdown(
    *,
    name: str,
    description: str,
    subagent: bool,
    main_agent: bool,
    model: str,
    command_execution_policy: str,
    tools: list[str],
    body: str,
    source_rel: str | None = None,
) -> str:
    """Render an Antigravity custom subagent markdown file with LF line endings."""
    if tools:
        tools_section = "tools:\n" + "\n".join(f"  - {tool}" for tool in tools) + "\n"
    else:
        tools_section = "tools: []\n"
    header = (
        "---\n"
        f"name: {name}\n"
        f"description: {json.dumps(description, ensure_ascii=False)}\n"
        f"subagent: {'true' if subagent else 'false'}\n"
        f"mainAgent: {'true' if main_agent else 'false'}\n"
        f"model: {model}\n"
        f"commandExecutionPolicy: {command_execution_policy}\n"
        f"{tools_section}"
        "---\n"
    )
    clean_body = body.lstrip("\r\n")
    if clean_body and not clean_body.endswith("\n"):
        clean_body += "\n"
    marker = f"\n{MANAGED_MARKER_PREFIX} source={source_rel} -->\n" if source_rel else ""
    return header + "\n" + clean_body + marker


def load_config(config_path: Path) -> dict[str, Any]:
    with config_path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def save_config(config_path: Path, config: dict[str, Any]) -> None:
    with config_path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(config, f, indent=2, ensure_ascii=False)
        f.write("\n")


def find_skill_dirs_to_clean(
    skills_dir: Path,
    synced_match_names: set[str],
    clean_all_agency: bool,
) -> list[tuple[Path, str]]:
    if not skills_dir.is_dir():
        return []
    targets: list[tuple[Path, str]] = []
    for child in sorted(skills_dir.iterdir()):
        if not child.is_dir():
            continue
        skill_md = child / "SKILL.md"
        if not skill_md.is_file():
            continue
        try:
            fields, _ = parse_frontmatter(skill_md.read_text(encoding="utf-8-sig"))
        except ValueError:
            continue
        raw_skill_name = fields.get("name", "")
        if not isinstance(raw_skill_name, str):
            continue
        skill_name = raw_skill_name.strip()
        if not skill_name:
            continue
        if skill_name in synced_match_names or (clean_all_agency and skill_name.startswith("agency-")):
            targets.append((child, skill_name))
    return targets


def read_agents_file(file_path: Path) -> list[dict[str, Any]]:
    """Read agent identifiers or entry objects from a text or JSON file."""
    if not file_path.is_file():
        raise ValueError(f"agents-file not found: {file_path}")
    text = file_path.read_text(encoding="utf-8-sig")
    if file_path.suffix.lower() == ".json":
        data = json.loads(text)
        raw_items = data.get("agents", []) if isinstance(data, dict) else data
        if not isinstance(raw_items, list):
            raise ValueError(f"Invalid JSON structure in agents-file: {file_path}")
        entries: list[dict[str, Any]] = []
        for item in raw_items:
            if isinstance(item, str):
                entries.append({"_id": item})
            elif isinstance(item, dict) and "source" in item:
                entries.append(dict(item))
            else:
                raise ValueError(f"Unsupported item in JSON agents-file {file_path}: {item!r}")
        return entries

    entries = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        # Allow inline comments after whitespace
        if " #" in stripped:
            stripped = stripped.split(" #", 1)[0].strip()
        for part in stripped.split(","):
            token = part.strip()
            if token:
                entries.append({"_id": token})
    return entries


def cmd_list(
    mode: str,
    divisions: list[str],
    records: list[AgentRecord],
    profiles: dict[str, list[str]],
) -> int:
    counts: dict[str, int] = {div: 0 for div in divisions}
    for rec in records:
        counts[rec.division] = counts.get(rec.division, 0) + 1

    if mode == "divisions":
        print(f"Divisions ({len(divisions)} divisions, {len(records)} agents):")
        for div in divisions:
            print(f"  {div:<22} {counts.get(div, 0):>3}")
        print(f"Total: {len(records)} agents")
        return 0

    print(f"Agents ({len(records)} total):")
    for rec in records:
        _, source_label = resolve_tools({}, rec, profiles)
        print(f"  {rec.division:<20} {rec.stem:<48} [{source_label}]  {rec.source_rel}")
    return 0


def build_selected_entries(
    args: argparse.Namespace,
    config: dict[str, Any],
    divisions: list[str],
    records: list[AgentRecord],
    indexes: dict[str, Any],
) -> tuple[list[dict[str, Any]], bool]:
    """Build the final list of agent entries to sync and whether selection/mutation flags changed it."""
    existing_entries: list[dict[str, Any]] = [dict(e) for e in config.get("agents", [])]
    existing_by_rel: dict[str, dict[str, Any]] = {}
    for entry in existing_entries:
        rel = normalize_rel_source(entry["source"]).lower()
        existing_by_rel[rel] = entry

    has_selection = any(
        [
            args.all,
            args.division,
            args.agent,
            args.agents_file,
            args.sync_from_opencode is not None,
        ]
    )

    if has_selection:
        selected_by_rel: dict[str, dict[str, Any]] = {}

        def add_record(rec: AgentRecord, override_entry: dict[str, Any] | None = None) -> None:
            key = rec.source_rel.lower()
            if key in selected_by_rel:
                return
            if override_entry is not None:
                item = dict(override_entry)
                item["source"] = rec.source_rel
            elif key in existing_by_rel:
                item = dict(existing_by_rel[key])
                item["source"] = rec.source_rel
            else:
                item = {"source": rec.source_rel}
            if args.profile is not None:
                item["profile"] = args.profile
                item.pop("tools", None)
            selected_by_rel[key] = item

        if args.all:
            for rec in records:
                add_record(rec)

        if args.division:
            known_divs = {d.lower(): d for d in divisions}
            for raw_div in split_csv_values(args.division):
                div_key = raw_div.lower()
                if div_key not in known_divs:
                    valid = ", ".join(divisions)
                    raise ValueError(f"Unknown division '{raw_div}'. Valid divisions: {valid}")
                target_div = known_divs[div_key]
                for rec in records:
                    if rec.division == target_div:
                        add_record(rec)

        if args.agent:
            for ident in split_csv_values(args.agent):
                rec = resolve_identifier(ident, indexes)
                add_record(rec)

        if args.agents_file:
            for file_path_str in args.agents_file:
                file_entries = read_agents_file(Path(file_path_str).expanduser())
                for fe in file_entries:
                    if "_id" in fe:
                        rec = resolve_identifier(fe["_id"], indexes)
                        add_record(rec)
                    else:
                        rec = resolve_identifier(fe["source"], indexes)
                        add_record(rec, override_entry=fe)

        if args.sync_from_opencode is not None:
            oc_dir_str = args.sync_from_opencode or config.get("opencode_agents_dir", "")
            if not oc_dir_str:
                raise ValueError("No OpenCode agents directory specified and 'opencode_agents_dir' is missing in agents.json")
            oc_dir = Path(oc_dir_str).expanduser().resolve()
            if not oc_dir.is_dir():
                raise ValueError(f"OpenCode agents directory not found: {oc_dir}")
            unmatched: list[str] = []
            oc_files = sorted(oc_dir.glob("*.md"))
            for md_file in oc_files:
                try:
                    rec = resolve_identifier(md_file.stem, indexes)
                    add_record(rec)
                except ValueError:
                    unmatched.append(md_file.stem)
            if unmatched:
                print(
                    f"Warning: {len(unmatched)} OpenCode agent file(s) did not match source_repo: "
                    + ", ".join(unmatched),
                    file=sys.stderr,
                )

        working_entries = list(selected_by_rel.values())
        mutated = True
    else:
        working_entries = existing_entries
        mutated = False

    # Incremental --add
    add_ids = split_csv_values(args.add)
    if add_ids:
        by_rel = {normalize_rel_source(e["source"]).lower(): e for e in working_entries}
        for ident in add_ids:
            rec = resolve_identifier(ident, indexes)
            key = rec.source_rel.lower()
            if key in by_rel:
                entry = by_rel[key]
                if entry["source"] != rec.source_rel:
                    entry["source"] = rec.source_rel
                    mutated = True
                if args.profile is not None and entry.get("profile") != args.profile:
                    entry["profile"] = args.profile
                    entry.pop("tools", None)
                    mutated = True
            else:
                new_entry: dict[str, Any] = {"source": rec.source_rel}
                if args.profile is not None:
                    new_entry["profile"] = args.profile
                working_entries.append(new_entry)
                by_rel[key] = new_entry
                mutated = True

    # Incremental --remove
    remove_ids = split_csv_values(args.remove)
    if remove_ids:
        to_remove_rels: set[str] = set()
        for ident in remove_ids:
            try:
                rec = resolve_identifier(ident, indexes)
                to_remove_rels.add(rec.source_rel.lower())
            except ValueError:
                # Allow removing stale entries by raw source path or explicit name override
                to_remove_rels.add(normalize_rel_source(ident).lower())
        kept: list[dict[str, Any]] = []
        removed_any = False
        for entry in working_entries:
            entry_rel = normalize_rel_source(entry["source"]).lower()
            entry_name = str(entry.get("name", "")).lower()
            if entry_rel in to_remove_rels or (entry_name and entry_name in to_remove_rels):
                removed_any = True
                continue
            kept.append(entry)
        if not removed_any:
            print(
                f"Warning: none of {remove_ids} matched active agents",
                file=sys.stderr,
            )
        else:
            working_entries = kept
            mutated = True

    return working_entries, mutated


def plan_sync(
    config: dict[str, Any],
    entries: list[dict[str, Any]],
    *,
    source_repo: Path,
    indexes: dict[str, Any],
) -> tuple[dict[str, str], set[str]]:
    """Validate all selected entries and render target markdown files without touching disk."""
    defaults = config.get("defaults", {})
    profiles = config.get("profiles", {})
    by_rel: dict[str, AgentRecord] = indexes["by_rel"]

    planned: dict[str, str] = {}
    skill_match_names: set[str] = set()

    for entry in entries:
        rel_source = normalize_rel_source(entry["source"])
        rec = by_rel.get(rel_source.lower())
        if rec is None:
            source_path = (source_repo / rel_source).resolve()
            if not source_path.is_file():
                raise ValueError(f"source file not found: {source_path}")
            division = rel_source.split("/", 1)[0] if "/" in rel_source else ""
            rec = parse_agent_file(source_path, source_repo=source_repo, division=division)

        agent_id = str(entry.get("name") or rec.stem)
        validate_agent_id(agent_id, rel_source)
        if agent_id in planned:
            raise ValueError(f"duplicate agent ID '{agent_id}' from {rel_source}")

        tools, _ = resolve_tools(entry, rec, profiles)

        rendered = render_agent_markdown(
            name=agent_id,
            description=rec.description,
            subagent=bool(entry.get("subagent", defaults.get("subagent", True))),
            main_agent=bool(entry.get("mainAgent", defaults.get("mainAgent", False))),
            model=str(entry.get("model", defaults.get("model", "inherit"))),
            command_execution_policy=str(
                entry.get(
                    "commandExecutionPolicy",
                    defaults.get("commandExecutionPolicy", "sandbox"),
                )
            ),
            tools=tools,
            body=rec.body,
            source_rel=rec.source_rel,
        )
        planned[agent_id] = rendered
        skill_match_names.add(rec.stem)
        skill_match_names.add(agent_id)
        skill_match_names.add(f"agency-{rec.name_slug}")

    return planned, skill_match_names


def apply_sync(
    config: dict[str, Any],
    planned: dict[str, str],
    skill_match_names: set[str],
    *,
    dest_dir: Path,
    indexes: dict[str, Any],
    dry_run: bool,
    clean_skills: bool,
    clean_all_agency: bool,
    prune_unmanaged: bool = True,
) -> int:
    skills_dir = Path(config["skills_dir"]).expanduser().resolve()

    if not dry_run:
        dest_dir.mkdir(parents=True, exist_ok=True)

    written = 0
    unchanged = 0
    for agent_id, content in planned.items():
        target = dest_dir / f"{agent_id}.md"
        if target.is_file():
            with target.open("r", encoding="utf-8", newline="") as f:
                existing_content = f.read()
            if existing_content == content:
                unchanged += 1
                continue
        written += 1
        if dry_run:
            action = "update" if target.is_file() else "create"
            print(f"[dry-run] {action}: {target}")
        else:
            with target.open("w", encoding="utf-8", newline="\n") as f:
                f.write(content)
            print(f"wrote: {target}")

    pruned = 0
    if dest_dir.is_dir():
        for existing in sorted(dest_dir.glob("*.md")):
            if existing.stem not in planned:
                if not prune_unmanaged and not is_managed_agent_file(existing, indexes):
                    continue
                pruned += 1
                if dry_run:
                    print(f"[dry-run] prune stale agent: {existing}")
                else:
                    existing.unlink()
                    print(f"pruned: {existing}")

    removed_skills = 0
    if clean_skills or clean_all_agency:
        to_clean = find_skill_dirs_to_clean(
            skills_dir,
            skill_match_names if clean_skills else set(),
            clean_all_agency,
        )
        for skill_path, skill_name in to_clean:
            removed_skills += 1
            if dry_run:
                print(f"[dry-run] remove duplicate skill ({skill_name}): {skill_path}")
            else:
                shutil.rmtree(skill_path)
                print(f"removed skill ({skill_name}): {skill_path}")

    prefix = "[dry-run] " if dry_run else ""
    print(
        f"{prefix}Summary: {len(planned)} agents "
        f"(written={written}, unchanged={unchanged}, pruned={pruned}, "
        f"removed_skills={removed_skills})"
    )
    return 0


def sync(
    config: dict[str, Any],
    entries: list[dict[str, Any]],
    *,
    source_repo: Path,
    dest_dir: Path,
    indexes: dict[str, Any],
    dry_run: bool,
    clean_skills: bool,
    clean_all_agency: bool,
    prune_unmanaged: bool = True,
) -> int:
    try:
        planned, skill_match_names = plan_sync(
            config,
            entries,
            source_repo=source_repo,
            indexes=indexes,
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    return apply_sync(
        config,
        planned,
        skill_match_names,
        dest_dir=dest_dir,
        indexes=indexes,
        dry_run=dry_run,
        clean_skills=clean_skills,
        clean_all_agency=clean_all_agency,
        prune_unmanaged=prune_unmanaged,
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Sync selected msitarzewski/agency-agents roles into native Antigravity subagents."
    )
    parser.add_argument(
        "--list",
        nargs="?",
        const="divisions",
        choices=["divisions", "agents"],
        metavar="divisions|agents",
        help="List available divisions (default) or all agents from source_repo without syncing.",
    )
    parser.add_argument(
        "--add",
        action="append",
        metavar="ID_OR_PATH",
        help="Add agent(s) by path, stem, slug, or legacy agency-<slug> (repeatable or comma-separated).",
    )
    parser.add_argument(
        "--remove",
        action="append",
        metavar="ID_OR_PATH",
        help="Remove agent(s) by path, stem, slug, or legacy agency-<slug> (repeatable or comma-separated).",
    )
    parser.add_argument(
        "--profile",
        choices=["audit", "full"],
        default=None,
        help="Tool profile to assign with --add or selection flags (omit to auto-resolve from frontmatter/heuristics).",
    )
    parser.add_argument(
        "--division",
        action="append",
        metavar="DIV",
        help="Select all agents in division(s) (repeatable or comma-separated).",
    )
    parser.add_argument(
        "--agent",
        action="append",
        metavar="ID_OR_PATH",
        help="Select specific agent(s) by path, stem, slug, or legacy agency-<slug> (repeatable or comma-separated).",
    )
    parser.add_argument(
        "--agents-file",
        action="append",
        metavar="PATH",
        help="Select agents listed in a text file (one per line, # comments ignored) or JSON file (repeatable).",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Select all agents across all divisions in source_repo.",
    )
    parser.add_argument(
        "--sync-from-opencode",
        nargs="?",
        const="",
        default=None,
        metavar="DIR",
        help="Select agents matching *.md stems in an OpenCode agents directory (defaults to opencode_agents_dir in agents.json).",
    )
    parser.add_argument(
        "--scope",
        choices=["user", "project"],
        default="user",
        help="Target scope: 'user' writes to plugin agents/ dir; 'project' writes to <project-dir>/.agents/agents/ without modifying agents.json.",
    )
    parser.add_argument(
        "--project-dir",
        default=None,
        metavar="DIR",
        help="Project root used with --scope project (default: current working directory).",
    )
    parser.add_argument(
        "--path",
        default=None,
        metavar="DIR",
        help="Override destination directory for generated *.md files (never modifies agents.json).",
    )
    parser.add_argument(
        "--no-save",
        action="store_true",
        help="Do not persist --add/--remove/selection changes to agents.json.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show planned writes, pruned agents, config updates, and skill removals without modifying disk.",
    )
    parser.add_argument(
        "--clean-skills",
        action="store_true",
        help="Opt-in: delete skills in skills_dir matching synced agents by agency-<name_slug> or <stem>.",
    )
    parser.add_argument(
        "--config",
        default=None,
        metavar="PATH",
        help="Path to agents.json config file (defaults to plugin agents.json).",
    )
    parser.add_argument(
        "--source-repo",
        default=None,
        metavar="DIR",
        help="Override source_repo directory from agents.json.",
    )
    parser.add_argument(
        "--update",
        action="store_true",
        help="Refresh source_repo from upstream before listing or syncing (or fetch it if missing).",
    )
    parser.add_argument(
        "--no-fetch",
        action="store_true",
        help="Do not automatically clone or download source_repo when missing.",
    )
    parser.add_argument(
        "--clean-all-agency-skills",
        action="store_true",
        help="Opt-in: delete all skills in skills_dir whose frontmatter name starts with 'agency-'.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    config_path = Path(args.config).expanduser().resolve() if args.config else CONFIG_PATH
    config = load_config(config_path)
    profiles = config.get("profiles", {})
    if args.profile is not None and args.profile not in profiles:
        print(f"Error: profile '{args.profile}' not defined in {config_path}", file=sys.stderr)
        return 1

    source_repo_raw = args.source_repo if args.source_repo else config["source_repo"]
    source_repo = Path(source_repo_raw).expanduser().resolve()
    repo_url = str(config.get("source_repo_url", UPSTREAM_REPO_URL))
    archive_url = str(config.get("source_archive_url", UPSTREAM_ARCHIVE_URL))

    if args.update:
        if args.dry_run:
            if source_repo.is_dir():
                print(f"[dry-run] would update source_repo: {source_repo}")
            else:
                print(
                    f"[dry-run] would fetch source_repo into {source_repo}\n"
                    "Re-run without --dry-run to download the catalog automatically.",
                    file=sys.stderr,
                )
                return 1
        else:
            try:
                update_source_repo(source_repo, repo_url=repo_url, archive_url=archive_url)
            except ValueError as exc:
                print(f"Error: {exc}", file=sys.stderr)
                return 1
    elif not source_repo.is_dir():
        if args.no_fetch or args.dry_run:
            print(
                f"Error: source_repo not found: {source_repo}\n"
                "The pre-bundled starter subagents in agents/ already work out of the box.\n"
                "Re-run without --no-fetch/--dry-run to fetch the lightweight catalog (~4 MB) automatically,\n"
                "or clone upstream manually:\n"
                f"  git clone {UPSTREAM_REPO_URL} ~/.agency-agents\n"
                "Or pass --source-repo <path> / update \"source_repo\" in agents.json.",
                file=sys.stderr,
            )
            return 1
        try:
            bootstrap_source_repo(source_repo, repo_url=repo_url, archive_url=archive_url)
        except ValueError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1

    try:
        divisions, records = discover_catalog(source_repo)
        indexes = build_catalog_indexes(records)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.list is not None:
        return cmd_list(args.list, divisions, records, profiles)

    try:
        entries, mutated = build_selected_entries(args, config, divisions, records, indexes)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if args.path:
        dest_dir = Path(args.path).expanduser().resolve()
        is_global_target = False
    elif args.scope == "project":
        project_root = Path(args.project_dir).expanduser().resolve() if args.project_dir else Path.cwd().resolve()
        dest_dir = project_root / ".agents" / "agents"
        is_global_target = False
    else:
        dest_dir = PLUGIN_DIR / "agents"
        is_global_target = True

    try:
        planned, skill_match_names = plan_sync(
            config,
            entries,
            source_repo=source_repo,
            indexes=indexes,
        )
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if mutated and is_global_target and not args.no_save:
        if args.dry_run:
            print(f"[dry-run] would update {config_path} ({len(entries)} agents)")
        else:
            updated_config = dict(config)
            updated_config["agents"] = entries
            save_config(config_path, updated_config)
            print(f"updated: {config_path}")

    return apply_sync(
        config,
        planned,
        skill_match_names,
        dest_dir=dest_dir,
        indexes=indexes,
        dry_run=args.dry_run,
        clean_skills=args.clean_skills,
        clean_all_agency=args.clean_all_agency_skills,
        prune_unmanaged=is_global_target,
    )


if __name__ == "__main__":
    raise SystemExit(main())
