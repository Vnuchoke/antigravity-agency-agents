#!/usr/bin/env python3
"""Sync selected roles from msitarzewski/agency-agents into native Antigravity subagents."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
import difflib
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from typing import Any, Iterator
import urllib.error
import urllib.request
import zipfile

if sys.platform == "win32":
    import msvcrt
else:
    import fcntl

PLUGIN_DIR = Path(__file__).resolve().parent
CONFIG_PATH = PLUGIN_DIR / "agents.json"
LOCK_FILE_NAME = ".agency-sync.lock"
PROJECT_MANIFEST_REL = Path(".agents") / "agency-agents.json"
PROJECT_OVERLAYS_REL = Path(".agents") / "agency-overlays"
GLOBAL_OVERLAYS_DIR = PLUGIN_DIR / "overlays"

UPSTREAM_REPO_URL = "https://github.com/msitarzewski/agency-agents.git"
UPSTREAM_DEFAULT_REF = "main"
ARCHIVE_MARKER_FILE = ".agency-agents-archive-source.json"
LEGACY_ARCHIVE_MARKER_FILE = ".agency-archive.json"

MAX_ZIP_ENTRIES = 2000
MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024  # 100 MB
DEFAULT_GIT_TIMEOUT_SECONDS = 60.0
DEFAULT_HTTP_TIMEOUT_SECONDS = 60.0
HTTP_RETRY_ATTEMPTS = 3
RETRYABLE_HTTP_STATUS = frozenset({429, 500, 502, 503, 504})

SOFT_CAP_AGENTS = 15
SOFT_CAP_DESC_TOKENS = 3000

BUILTIN_AGENTS = frozenset({"self", "research", "browser", "image-generator"})
WINDOWS_RESERVED_NAMES = frozenset(
    {
        "con",
        "prn",
        "aux",
        "nul",
        *(f"com{i}" for i in range(1, 10)),
        *(f"lpt{i}" for i in range(1, 10)),
    }
)
INVALID_AGENT_ID_CHARS = frozenset(':#/\\,"\'[]{}*&!|>%@`?<=;\x7f')

AUDIT_DIVISIONS = frozenset({"academic", "research"})
AUDIT_ROLE_TOKENS = frozenset({"audit", "auditor", "review", "reviewer"})

CANONICAL_TOOLS = (
    "read_file",
    "edit_file",
    "write_file",
    "run_command",
    "manage_task",
    "search_web",
    "invoke_subagent",
    "run_workflow",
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
    "agent": ("invoke_subagent",),
    "task": ("invoke_subagent",),
}

MANAGED_MARKER_PREFIX = "<!-- agency-agents:"
PROVENANCE_LINE_RE = re.compile(r"^<!--\s*agency-agents:\s+(.+?)\s*-->$")

BUILTIN_PACKS: dict[str, dict[str, Any]] = {
    "pr-review-squad": {
        "slug": "pr-review-squad",
        "title": "PR Review Squad",
        "mode": "compact",
        "summary": "Balanced multi-angle pull request review covering correctness, security, architecture, and performance.",
        "origin": "builtin",
        "agents": [
            "engineering-code-reviewer",
            "security-appsec-engineer",
            "engineering-software-architect",
            "testing-performance-benchmarker",
        ],
    },
    "backend-data": {
        "slug": "backend-data",
        "title": "Backend & Data",
        "mode": "compact",
        "summary": "Service architecture, SQL/schema tuning, database reliability, and API verification.",
        "origin": "builtin",
        "agents": [
            "engineering-backend-architect",
            "engineering-database-optimizer",
            "engineering-database-reliability-engineer",
            "testing-api-tester",
        ],
    },
    "security-audit": {
        "slug": "security-audit",
        "title": "Security Audit",
        "mode": "compact",
        "summary": "Application security, threat modeling, cloud security architecture, and penetration testing.",
        "origin": "builtin",
        "agents": [
            "security-appsec-engineer",
            "security-architect",
            "security-cloud-security-architect",
            "security-penetration-tester",
        ],
    },
    "frontend-a11y": {
        "slug": "frontend-a11y",
        "title": "Frontend & Accessibility",
        "mode": "compact",
        "summary": "Modern UI engineering, UX architecture, pre-ship finish-gate critique, and WCAG audits.",
        "origin": "builtin",
        "agents": [
            "engineering-frontend-developer",
            "design-ux-architect",
            "design-ui-finish-gate-reviewer",
            "testing-accessibility-auditor",
        ],
    },
    "devops-sre": {
        "slug": "devops-sre",
        "title": "DevOps & SRE",
        "mode": "compact",
        "summary": "CI/CD automation, reliability engineering, internal platform tooling, and incident command.",
        "origin": "builtin",
        "agents": [
            "engineering-devops-automator",
            "engineering-sre",
            "engineering-platform-engineer",
            "engineering-incident-response-commander",
        ],
    },
}

ANTIGRAVITY_ADAPTER_SECTION = (
    "## Antigravity Runtime Notes\n\n"
    "- Subagent context is ephemeral per invocation; do not assume persistent cross-session memory.\n"
    "- Use only the tools granted in your frontmatter; treat `disallowedTools` as hard boundaries.\n"
    "- Ground every claim in concrete workspace file paths and line numbers, and return a concise structured report."
)

MEMORY_HEADING_RE = re.compile(
    r"^(#{2,4})\s+.*(?:learning\s*&\s*memory|persistent\s+memory|memory\s+system|your\s+memory).*$",
    re.IGNORECASE,
)
MEMORY_BULLET_RE = re.compile(
    r"^\s*[-*]\s+\*\*(?:memory|persistent\s+memory)\*\*\s*:.*$",
    re.IGNORECASE,
)
BROWSER_RE = re.compile(
    r"\b(?:playwright|puppeteer|selenium|headless\s+browser|browser\s+automation|take\s+screenshots?|visual\s+screenshot)\b",
    re.IGNORECASE,
)
SUBAGENT_RE = re.compile(
    r"\b(?:spawn(?:ing)?\s+(?:sub-?)?agents?|delegate\s+to\s+(?:specialized\s+)?agents?|agents-orchestrator|task\s+tool|agent\s+tool|invoke_subagent)\b",
    re.IGNORECASE,
)
EXTERNAL_SAAS_RE = re.compile(
    r"\b(?:API_KEY|ACCESS_TOKEN|BOT_TOKEN|CLIENT_SECRET|WEBHOOK_URL|UPLOAD_POST)\b"
)
MISSING_SCRIPT_RE = re.compile(r"(?:\./|\b)(?:qa|scripts)/[A-Za-z0-9_.-]+\.(?:sh|py|js|mjs|ps1)\b")
FOREIGN_HARNESS_RE = re.compile(
    r"(?:\.claude/|CLAUDE\.md|\bMultiEdit\b|\bNotebookEdit\b|\bTodoWrite\b|\.cursorrules|\bSOUL\.md\b)"
)

RECOMMENDER_SKIP_DIRS = frozenset(
    {
        ".git",
        "node_modules",
        "dist",
        "build",
        ".venv",
        "venv",
        "__pycache__",
        ".next",
        ".nuxt",
        "target",
        "vendor",
        ".idea",
        ".vscode",
    }
)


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
    source_sha256: str = ""
    emoji: str = ""
    color: str = ""
    vibe: str = ""
    author: str = ""
    services: tuple[dict[str, str], ...] = ()
    token_estimate: int = 0
    desc_tokens: int = 0
    compat_warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class ProfileSpec:
    tools: tuple[str, ...]
    disallowed_tools: tuple[str, ...] = ()
    model: str | None = None
    command_execution_policy: str | None = None


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return math.ceil(len(text) / 4)


def build_archive_url(repo_url: str, ref: str) -> str:
    clean_repo = repo_url.strip().rstrip("/")
    if clean_repo.endswith(".git"):
        clean_repo = clean_repo[:-4]
    clean_ref = ref.strip() or UPSTREAM_DEFAULT_REF
    if re.fullmatch(r"[0-9a-fA-F]{7,40}", clean_ref):
        return f"{clean_repo}/archive/{clean_ref}.zip"
    return f"{clean_repo}/archive/{clean_ref}.zip"


def atomic_write_text(path: Path, content: str) -> None:
    """Write UTF-8 LF text atomically using temp file in the same dir + fsync + os.replace."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        dir=str(path.parent),
        prefix=f".{path.name}.",
        suffix=".tmp",
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        last_err: PermissionError | None = None
        for attempt in range(3):
            try:
                os.replace(str(tmp_path), str(path))
                return
            except PermissionError as exc:
                last_err = exc
                if attempt < 2:
                    time.sleep(0.05 * (attempt + 1))
        if last_err is not None:
            raise last_err
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def atomic_write_json(path: Path, data: Any) -> None:
    atomic_write_text(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")


@contextmanager
def file_lock(lock_path: Path, timeout: float = 15.0) -> Iterator[None]:
    """Cross-platform advisory lock guarding config and agents/ mutations."""
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    fh = lock_path.open("a+b")
    locked = False
    deadline = time.monotonic() + timeout
    try:
        while True:
            try:
                if sys.platform == "win32":
                    fh.seek(0)
                    msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                locked = True
                break
            except OSError:
                if time.monotonic() >= deadline:
                    raise TimeoutError(f"Timed out waiting for sync lock: {lock_path}")
                time.sleep(0.05)
        yield
    finally:
        if locked:
            try:
                if sys.platform == "win32":
                    fh.seek(0)
                    msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass
        fh.close()


def _safe_rmtree(path: Path) -> None:
    """Remove a directory tree including read-only files (e.g. git pack files on Windows)."""

    def _handle_readonly(func: Any, target: str, _exc: Any) -> None:
        try:
            os.chmod(target, stat.S_IWRITE | stat.S_IREAD)
        except OSError:
            return
        func(target)

    if not path.exists():
        return
    if sys.version_info >= (3, 12):
        shutil.rmtree(path, onexc=_handle_readonly)
    else:
        shutil.rmtree(path, onerror=_handle_readonly)


def _unescape_double_quoted(value: str) -> str:
    def _repl(match: re.Match[str]) -> str:
        seq = match.group(0)
        if seq.startswith("\\u") and len(seq) == 6:
            try:
                return chr(int(seq[2:], 16))
            except ValueError:
                return seq
        mapping = {
            r"\"": '"',
            r"\\": "\\",
            r"\n": "\n",
            r"\r": "\r",
            r"\t": "\t",
            r"\/": "/",
        }
        return mapping.get(seq, seq)

    return re.sub(r'\\(?:["\\nrt/]|u[0-9a-fA-F]{4})', _repl, value)


def _unquote_yaml_scalar(value: str) -> str:
    value = value.strip()
    if len(value) >= 2 and value.startswith('"') and value.endswith('"'):
        return _unescape_double_quoted(value[1:-1])
    if len(value) >= 2 and value.startswith("'") and value.endswith("'"):
        return value[1:-1].replace("''", "'")
    return value


def _split_inline_csv(text: str) -> list[str]:
    """Split a comma-separated inline list while respecting single/double quotes."""
    items: list[str] = []
    buf: list[str] = []
    quote: str | None = None
    escaped = False
    for ch in text:
        if escaped:
            buf.append(ch)
            escaped = False
            continue
        if quote == '"' and ch == "\\":
            buf.append(ch)
            escaped = True
            continue
        if quote:
            buf.append(ch)
            if ch == quote:
                quote = None
            continue
        if ch in ('"', "'"):
            quote = ch
            buf.append(ch)
            continue
        if ch == ",":
            token = "".join(buf).strip()
            if token:
                items.append(token)
            buf = []
            continue
        buf.append(ch)
    tail = "".join(buf).strip()
    if tail:
        items.append(tail)
    return items


def _parse_tools_value(raw: str | list[Any]) -> list[str]:
    if isinstance(raw, list):
        items = raw
    else:
        stripped = raw.strip()
        if not stripped:
            return []
        if stripped.startswith("[") and stripped.endswith("]"):
            inner = stripped[1:-1].strip()
            if not inner:
                return []
            items = _split_inline_csv(inner)
        else:
            items = _split_inline_csv(stripped)
    result: list[str] = []
    for item in items:
        cleaned = _unquote_yaml_scalar(str(item))
        if cleaned:
            result.append(cleaned)
    return result


def _strip_common_indent(lines: list[str]) -> list[str]:
    indents = [len(line) - len(line.lstrip(" ")) for line in lines if line.strip()]
    min_indent = min(indents) if indents else 0
    return [line[min_indent:] if len(line) >= min_indent else "" for line in lines]


def parse_frontmatter(text: str) -> tuple[dict[str, Any], str]:
    """Parse leading YAML frontmatter (`--- ... ---`) and return (fields, body)."""
    normalized = text.lstrip("\ufeff")
    lines = normalized.splitlines(keepends=True)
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

    fields: dict[str, Any] = {}
    current_key: str | None = None
    current_parts: list[str] = []
    current_list: list[Any] | None = None
    current_dict_item: dict[str, str] | None = None
    block_mode: str | None = None  # '>' or '|'
    chomp_mode: str = ""  # '', '-', '+'

    def _fold_lines(raw_lines: list[str]) -> str:
        dedented = _strip_common_indent(raw_lines)
        paragraphs: list[str] = []
        cur: list[str] = []
        for ln in dedented:
            if not ln.strip():
                if cur:
                    paragraphs.append(" ".join(cur))
                    cur = []
                else:
                    paragraphs.append("")
            else:
                cur.append(ln.strip())
        if cur:
            paragraphs.append(" ".join(cur))
        return "\n".join(paragraphs).strip()

    def flush() -> None:
        nonlocal current_key, current_parts, current_list, current_dict_item, block_mode, chomp_mode
        if current_key is None:
            return
        if current_dict_item is not None:
            if current_list is None:
                current_list = []
            current_list.append(current_dict_item)
            current_dict_item = None
        if current_list is not None:
            fields[current_key] = current_list
        elif block_mode == "|":
            dedented = _strip_common_indent(current_parts)
            raw = "\n".join(dedented)
            if chomp_mode == "-":
                raw = raw.rstrip("\n")
            elif chomp_mode == "+":
                raw = raw + "\n"
            fields[current_key] = raw
        elif block_mode == ">":
            raw = _fold_lines(current_parts)
            fields[current_key] = raw
        else:
            raw = " ".join(part.strip() for part in current_parts if part.strip())
            fields[current_key] = _unquote_yaml_scalar(raw)
        current_key = None
        current_parts = []
        current_list = None
        block_mode = None
        chomp_mode = ""

    key_re = re.compile(r"^([A-Za-z0-9_-]+):\s*(.*)$")
    nested_kv_re = re.compile(r"^\s+([A-Za-z0-9_-]+):\s*(.*)$")
    list_item_re = re.compile(r"^\s*-\s+(.*)$")

    for line in fm_lines:
        if current_key is not None and block_mode is not None:
            if not line.strip():
                current_parts.append("")
                continue
            if line.startswith((" ", "\t")):
                current_parts.append(line.expandtabs(2))
                continue

        if current_key is not None and (line.startswith(" ") or line.startswith("\t")):
            list_match = list_item_re.match(line)
            if list_match and block_mode is None and (current_list is not None or not current_parts):
                if current_dict_item is not None:
                    if current_list is None:
                        current_list = []
                    current_list.append(current_dict_item)
                    current_dict_item = None
                if current_list is None:
                    current_list = []
                item_text = list_match.group(1).strip()
                item_kv = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", item_text)
                if item_kv:
                    current_dict_item = {
                        item_kv.group(1): _unquote_yaml_scalar(item_kv.group(2))
                    }
                else:
                    current_list.append(_unquote_yaml_scalar(item_text))
                continue

            if current_dict_item is not None:
                nkv = nested_kv_re.match(line)
                if nkv:
                    current_dict_item[nkv.group(1)] = _unquote_yaml_scalar(nkv.group(2))
                    continue

            stripped = line.strip()
            if stripped:
                current_parts.append(stripped)
            continue

        # Handle unindented YAML list items directly after `key:`
        if current_key is not None and block_mode is None and (current_list is not None or not current_parts):
            list_match = list_item_re.match(line)
            if list_match and not line.startswith((" ", "\t")):
                if current_dict_item is not None:
                    if current_list is None:
                        current_list = []
                    current_list.append(current_dict_item)
                    current_dict_item = None
                if current_list is None:
                    current_list = []
                item_text = list_match.group(1).strip()
                item_kv = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", item_text)
                if item_kv:
                    current_dict_item = {
                        item_kv.group(1): _unquote_yaml_scalar(item_kv.group(2))
                    }
                else:
                    current_list.append(_unquote_yaml_scalar(item_text))
                continue

        match = key_re.match(line)
        if match:
            flush()
            current_key = match.group(1)
            rest = match.group(2).strip()
            if rest in (">", ">-", ">+", "|", "|-", "|+"):
                block_mode = rest[0]
                chomp_mode = rest[1:] if len(rest) > 1 else ""
            elif rest == "[]":
                current_list = []
            elif rest:
                current_parts = [rest]
        elif current_key is not None and not line.strip() and block_mode in ("|", ">"):
            current_parts.append("")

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


def _normalize_services(raw: Any) -> tuple[dict[str, str], ...]:
    if not isinstance(raw, list):
        return ()
    result: list[dict[str, str]] = []
    for item in raw:
        if isinstance(item, dict):
            result.append({str(k): str(v) for k, v in item.items()})
        elif isinstance(item, str) and item.strip():
            result.append({"name": item.strip()})
    return tuple(result)


def detect_compat_warnings(
    *,
    body: str,
    source_rel: str,
    services: tuple[dict[str, str], ...],
    source_tools: tuple[str, ...],
) -> tuple[str, ...]:
    """Compute static Antigravity runtime compatibility warning codes."""
    warnings: list[str] = []
    if BROWSER_RE.search(body):
        warnings.append("needs_browser")
    tool_keys = {re.sub(r"[^a-z0-9]", "", t.lower()) for t in source_tools}
    if (
        "agents-orchestrator" in source_rel.lower()
        or "agent" in tool_keys
        or "task" in tool_keys
        or SUBAGENT_RE.search(body)
    ):
        warnings.append("needs_subagents")
    if services or EXTERNAL_SAAS_RE.search(body):
        warnings.append("external_saas")
    if MISSING_SCRIPT_RE.search(body):
        warnings.append("missing_scripts")
    if FOREIGN_HARNESS_RE.search(body):
        warnings.append("foreign_harness")
    return tuple(warnings)


def parse_agent_text(raw: str, *, path: Path, source_repo: Path, division: str) -> AgentRecord:
    fields, body = parse_frontmatter(raw)
    raw_name_val = fields.get("name", "")
    raw_name = raw_name_val.strip() if isinstance(raw_name_val, str) else ""
    desc_val = fields.get("description", "")
    desc_str = " ".join(str(x) for x in desc_val) if isinstance(desc_val, list) else str(desc_val)
    description = re.sub(r"\s+", " ", desc_str).strip()
    if not description:
        raise ValueError(f"Missing 'description' in frontmatter of {path}")
    raw_tools = fields.get("tools", "")
    source_tools = tuple(_parse_tools_value(raw_tools if isinstance(raw_tools, (str, list)) else ""))
    source_rel = normalize_rel_source(path.relative_to(source_repo).as_posix())
    name_slug = slugify(raw_name) if raw_name else slugify(path.stem)
    emoji = str(fields.get("emoji", "")).strip() if isinstance(fields.get("emoji"), str) else ""
    color = str(fields.get("color", "")).strip() if isinstance(fields.get("color"), str) else ""
    vibe = re.sub(r"\s+", " ", str(fields.get("vibe", "")).strip()) if isinstance(fields.get("vibe"), str) else ""
    author = str(fields.get("author", "")).strip() if isinstance(fields.get("author"), str) else ""
    services = _normalize_services(fields.get("services"))
    source_sha = sha256_text(raw.replace("\r\n", "\n").replace("\r", "\n"))
    compat = detect_compat_warnings(
        body=body,
        source_rel=source_rel,
        services=services,
        source_tools=source_tools,
    )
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
        source_sha256=source_sha,
        emoji=emoji,
        color=color,
        vibe=vibe,
        author=author,
        services=services,
        token_estimate=estimate_tokens(body),
        desc_tokens=estimate_tokens(description),
        compat_warnings=compat,
    )


def parse_agent_file(path: Path, *, source_repo: Path, division: str) -> AgentRecord:
    raw = path.read_text(encoding="utf-8-sig")
    return parse_agent_text(raw, path=path, source_repo=source_repo, division=division)


def _validate_zip_member_rel(raw_name: str) -> str:
    """Validate a zip entry path against absolute paths, drive letters, and '..' traversal."""
    normalized = raw_name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise ValueError(f"Unsafe absolute path in archive: {raw_name!r}")
    parts = [p for p in normalized.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ValueError(f"Unsafe path traversal entry in archive: {raw_name!r}")
    return "/".join(parts)


def _is_zip_symlink(info: zipfile.ZipInfo) -> bool:
    mode = (info.external_attr >> 16) & 0o170000
    return mode == 0o120000


def _find_archive_marker(source_repo: Path) -> Path | None:
    for name in (ARCHIVE_MARKER_FILE, LEGACY_ARCHIVE_MARKER_FILE):
        candidate = source_repo / name
        if candidate.is_file():
            return candidate
    return None


def _read_archive_marker(source_repo: Path) -> dict[str, Any]:
    marker = _find_archive_marker(source_repo)
    if marker is None:
        return {}
    try:
        data = json.loads(marker.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def extract_catalog_from_zip(
    zip_path: Path,
    target_dir: Path,
    *,
    archive_url: str,
    ref: str = UPSTREAM_DEFAULT_REF,
    etag: str | None = None,
    last_modified: str | None = None,
) -> None:
    """Extract divisions.json, tools.json, LICENSE, strategy/, and division dirs from a zip safely."""
    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > MAX_ZIP_ENTRIES:
            raise ValueError(
                f"Archive exceeds maximum allowed entries ({len(infos)} > {MAX_ZIP_ENTRIES})"
            )

        safe_members: list[tuple[zipfile.ZipInfo, str]] = []
        total_declared = 0
        for info in infos:
            rel_norm = _validate_zip_member_rel(info.filename)
            if _is_zip_symlink(info):
                raise ValueError(f"Unsafe symlink entry in archive: {info.filename!r}")
            if not info.is_dir() and rel_norm:
                total_declared += info.file_size
                if total_declared > MAX_ZIP_UNCOMPRESSED_BYTES:
                    raise ValueError(
                        f"Archive uncompressed size exceeds limit ({MAX_ZIP_UNCOMPRESSED_BYTES} bytes)"
                    )
                safe_members.append((info, rel_norm))

        div_candidates = [
            rel_norm
            for _, rel_norm in safe_members
            if rel_norm == "divisions.json" or rel_norm.endswith("/divisions.json")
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
        allowed_top_dirs = set(divisions_obj.keys()) | {"strategy"}

        target_dir.mkdir(parents=True, exist_ok=True)
        target_root = target_dir.resolve()

        total_written = 0
        for info, rel_norm in safe_members:
            if prefix and not rel_norm.startswith(prefix):
                continue
            inner = rel_norm[len(prefix) :]
            if not inner:
                continue
            top_segment = inner.split("/", 1)[0]
            keep = inner in ("divisions.json", "tools.json", "LICENSE") or (
                "/" in inner and top_segment in allowed_top_dirs
            )
            if not keep:
                continue

            dest = (target_root / inner).resolve()
            try:
                dest.relative_to(target_root)
            except ValueError as exc:
                raise ValueError(
                    f"Unsafe archive destination outside target dir: {info.filename!r}"
                ) from exc

            dest.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, dest.open("wb") as dst:
                while True:
                    chunk = src.read(65536)
                    if not chunk:
                        break
                    total_written += len(chunk)
                    if total_written > MAX_ZIP_UNCOMPRESSED_BYTES:
                        raise ValueError(
                            f"Archive extraction exceeded byte limit ({MAX_ZIP_UNCOMPRESSED_BYTES} bytes)"
                        )
                    dst.write(chunk)

    meta: dict[str, Any] = {
        "source": "zip",
        "archive_url": archive_url,
        "ref": ref,
        "fetched_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
    if etag:
        meta["etag"] = etag
    if last_modified:
        meta["last_modified"] = last_modified
    atomic_write_json(target_dir / ARCHIVE_MARKER_FILE, meta)


def _run_git(
    args: list[str],
    *,
    cwd: Path | None = None,
    timeout: float = DEFAULT_GIT_TIMEOUT_SECONDS,
) -> subprocess.CompletedProcess[str]:
    env = dict(os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    try:
        return subprocess.run(
            ["git", *args],
            cwd=str(cwd) if cwd else None,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            check=False,
            timeout=timeout,
            env=env,
        )
    except subprocess.TimeoutExpired as exc:
        raise ValueError(f"git {' '.join(args)} timed out after {timeout:.0f}s") from exc


def _place_bootstrapped_dir(tmp_dir: Path, source_repo: Path) -> None:
    """Move a newly fetched catalog dir into source_repo safely (never nesting inside it)."""
    if source_repo.exists():
        if source_repo.is_dir() and not any(source_repo.iterdir()):
            source_repo.rmdir()
        else:
            raise ValueError(f"Target source_repo already exists and is not empty: {source_repo}")
    os.replace(str(tmp_dir), str(source_repo))


def _bootstrap_via_git(
    source_repo: Path,
    repo_url: str,
    *,
    ref: str = UPSTREAM_DEFAULT_REF,
) -> None:
    if not shutil.which("git"):
        raise ValueError("git is not installed")
    source_repo.parent.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix=".agency-agents-tmp-", dir=source_repo.parent))
    moved = False
    try:
        is_sha = bool(re.fullmatch(r"[0-9a-fA-F]{7,40}", ref.strip()))
        clone_args = ["clone", "--depth", "1", "--filter=blob:none", "--no-checkout"]
        if ref and not is_sha:
            clone_args.extend(["--branch", ref])
        clone_args.extend([repo_url, str(tmp_dir)])
        clone_res = _run_git(clone_args)
        if clone_res.returncode != 0:
            raise ValueError(f"git clone failed: {clone_res.stderr.strip() or clone_res.stdout.strip()}")

        if is_sha:
            fetch_res = _run_git(["fetch", "--depth", "1", "origin", ref], cwd=tmp_dir)
            if fetch_res.returncode != 0:
                raise ValueError(f"git fetch {ref} failed: {fetch_res.stderr.strip()}")
            co_ref = ref
        else:
            co_ref = "HEAD"

        div_res = _run_git(["show", f"{co_ref}:divisions.json"], cwd=tmp_dir)
        if div_res.returncode != 0:
            raise ValueError(f"Failed to read divisions.json from clone: {div_res.stderr.strip()}")
        div_data = json.loads(div_res.stdout)
        divisions_obj = div_data.get("divisions")
        if not isinstance(divisions_obj, dict) or not divisions_obj:
            raise ValueError("Invalid divisions.json in upstream repository")
        sparse_dirs = sorted(set(divisions_obj.keys()) | {"strategy"})

        init_res = _run_git(["sparse-checkout", "init", "--cone"], cwd=tmp_dir)
        if init_res.returncode != 0:
            raise ValueError(f"git sparse-checkout init failed: {init_res.stderr.strip()}")

        set_res = _run_git(["sparse-checkout", "set", *sparse_dirs], cwd=tmp_dir)
        if set_res.returncode != 0:
            raise ValueError(f"git sparse-checkout set failed: {set_res.stderr.strip()}")

        co_args = ["checkout", co_ref] if is_sha else ["checkout"]
        co_res = _run_git(co_args, cwd=tmp_dir)
        if co_res.returncode != 0:
            raise ValueError(f"git checkout failed: {co_res.stderr.strip()}")

        _place_bootstrapped_dir(tmp_dir, source_repo)
        moved = True
    finally:
        if not moved and tmp_dir.exists():
            _safe_rmtree(tmp_dir)


def _urlopen_with_retry(
    req: urllib.request.Request,
    *,
    timeout: float = DEFAULT_HTTP_TIMEOUT_SECONDS,
    attempts: int = HTTP_RETRY_ATTEMPTS,
) -> Any:
    last_exc: Exception | None = None
    for attempt in range(attempts):
        try:
            return urllib.request.urlopen(req, timeout=timeout)
        except urllib.error.HTTPError as exc:
            if exc.code == 304:
                return exc
            if exc.code in RETRYABLE_HTTP_STATUS and attempt + 1 < attempts:
                last_exc = exc
                time.sleep(0.5 * (2**attempt))
                continue
            raise
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_exc = exc
            if attempt + 1 < attempts:
                time.sleep(0.5 * (2**attempt))
                continue
            raise
    if last_exc is not None:
        raise last_exc
    raise ValueError("HTTP request failed")


def _download_and_extract_zip(
    target_dir: Path,
    archive_url: str,
    *,
    ref: str = UPSTREAM_DEFAULT_REF,
    etag: str | None = None,
    last_modified: str | None = None,
) -> bool:
    """Download and extract upstream zip. Returns False if HTTP 304 Not Modified."""
    headers = {"User-Agent": "antigravity-agency-agents"}
    if etag:
        headers["If-None-Match"] = etag
    elif last_modified:
        headers["If-Modified-Since"] = last_modified
    req = urllib.request.Request(archive_url, headers=headers)
    with tempfile.TemporaryDirectory(prefix=".agency-agents-dl-") as dl_tmp:
        zip_path = Path(dl_tmp) / "agency-agents.zip"
        try:
            resp = _urlopen_with_retry(req)
            if isinstance(resp, urllib.error.HTTPError) and resp.code == 304:
                return False
            with resp, zip_path.open("wb") as dst:
                total = 0
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > MAX_ZIP_UNCOMPRESSED_BYTES:
                        raise ValueError(
                            f"Downloaded archive exceeds maximum allowed size ({MAX_ZIP_UNCOMPRESSED_BYTES} bytes)"
                        )
                    dst.write(chunk)
                new_etag = resp.headers.get("ETag")
                new_last_mod = resp.headers.get("Last-Modified")
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise ValueError(
                f"Failed to download upstream archive from {archive_url}: {exc} "
                "(check network or HTTPS_PROXY/HTTP_PROXY settings)"
            ) from exc

        extract_catalog_from_zip(
            zip_path,
            target_dir,
            archive_url=archive_url,
            ref=ref,
            etag=new_etag,
            last_modified=new_last_mod,
        )
        return True


def _format_offline_hint(source_repo: Path) -> str:
    return (
        "Pre-bundled starter subagents in agents/ still work offline.\n"
        "Pass --no-fetch to stay offline, or clone manually:\n"
        f'  git clone {UPSTREAM_REPO_URL} "{source_repo}"'
    )


def bootstrap_source_repo(
    source_repo: Path,
    *,
    repo_url: str = UPSTREAM_REPO_URL,
    archive_url: str | None = None,
    ref: str = UPSTREAM_DEFAULT_REF,
) -> str:
    """Fetch a lightweight upstream catalog (divisions.json, tools.json, strategy/, division dirs)."""
    resolved_archive_url = archive_url or build_archive_url(repo_url, ref)
    print(f"Fetching agency-agents catalog ({ref}) into {source_repo}...", file=sys.stderr)
    git_error: str | None = None
    if shutil.which("git"):
        try:
            _bootstrap_via_git(source_repo, repo_url, ref=ref)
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
        _download_and_extract_zip(tmp_dir, resolved_archive_url, ref=ref)
        _place_bootstrapped_dir(tmp_dir, source_repo)
        moved = True
        return "zip"
    except (ValueError, json.JSONDecodeError, zipfile.BadZipFile, OSError) as exc:
        detail = f"{exc} (git error: {git_error})" if git_error else str(exc)
        raise ValueError(
            f"Unable to fetch agency-agents catalog: {detail}\n{_format_offline_hint(source_repo)}"
        ) from exc
    finally:
        if not moved and tmp_dir.exists():
            _safe_rmtree(tmp_dir)


def _rename_with_retry(src: Path, dst: Path, attempts: int = 3) -> None:
    last_err: PermissionError | None = None
    for attempt in range(attempts):
        try:
            src.rename(dst)
            return
        except PermissionError as exc:
            last_err = exc
            if attempt + 1 < attempts:
                time.sleep(0.1 * (attempt + 1))
    if last_err is not None:
        raise last_err


def update_source_repo(
    source_repo: Path,
    *,
    repo_url: str = UPSTREAM_REPO_URL,
    archive_url: str | None = None,
    ref: str | None = None,
) -> str:
    """Refresh source_repo from upstream (git pull/checkout or conditional ZIP re-fetch)."""
    effective_ref = ref or UPSTREAM_DEFAULT_REF
    resolved_archive_url = archive_url or build_archive_url(repo_url, effective_ref)

    if not source_repo.exists():
        return bootstrap_source_repo(
            source_repo,
            repo_url=repo_url,
            archive_url=resolved_archive_url,
            ref=effective_ref,
        )

    if (source_repo / ".git").exists():
        if not shutil.which("git"):
            raise ValueError(f"git is required to update git repository at {source_repo}")
        print(f"Updating git catalog at {source_repo}...", file=sys.stderr)
        if ref:
            fetch_res = _run_git(["fetch", "--depth", "1", "origin", ref], cwd=source_repo)
            if fetch_res.returncode != 0:
                detail = fetch_res.stderr.strip() or fetch_res.stdout.strip()
                raise ValueError(f"git fetch {ref} failed in {source_repo}: {detail}")
            co_res = _run_git(["checkout", "FETCH_HEAD"], cwd=source_repo)
            if co_res.returncode != 0:
                detail = co_res.stderr.strip() or co_res.stdout.strip()
                raise ValueError(f"git checkout {ref} failed in {source_repo}: {detail}")
        else:
            pull_res = _run_git(["pull", "--ff-only"], cwd=source_repo)
            if pull_res.returncode != 0:
                detail = pull_res.stderr.strip() or pull_res.stdout.strip()
                raise ValueError(f"git pull --ff-only failed in {source_repo}: {detail}")

        sparse_res = _run_git(["config", "--bool", "core.sparseCheckout"], cwd=source_repo)
        if sparse_res.returncode == 0 and sparse_res.stdout.strip().lower() == "true":
            div_file = source_repo / "divisions.json"
            if div_file.is_file():
                try:
                    div_data = json.loads(div_file.read_text(encoding="utf-8-sig"))
                except (OSError, json.JSONDecodeError) as exc:
                    raise ValueError(f"Invalid divisions.json in {source_repo}: {exc}") from exc
                divisions_obj = div_data.get("divisions")
                if isinstance(divisions_obj, dict) and divisions_obj:
                    sparse_dirs = sorted(set(divisions_obj.keys()) | {"strategy"})
                    set_res = _run_git(["sparse-checkout", "set", *sparse_dirs], cwd=source_repo)
                    if set_res.returncode != 0:
                        raise ValueError(
                            f"git sparse-checkout set failed in {source_repo}: {set_res.stderr.strip()}"
                        )
        return "git"

    if _find_archive_marker(source_repo) is not None:
        meta = _read_archive_marker(source_repo)
        prev_url = str(meta.get("archive_url", ""))
        prev_ref = str(meta.get("ref", UPSTREAM_DEFAULT_REF))
        same_target = (prev_url == resolved_archive_url and prev_ref == effective_ref)
        print(f"Updating archive catalog at {source_repo}...", file=sys.stderr)
        tmp_new = Path(tempfile.mkdtemp(prefix=".agency-agents-upd-", dir=source_repo.parent))
        backup_dir = source_repo.parent / f".agency-agents-bak-{tmp_new.name.rsplit('-', 1)[-1]}"
        swapped_old = False
        swapped_new = False
        try:
            changed = _download_and_extract_zip(
                tmp_new,
                resolved_archive_url,
                ref=effective_ref,
                etag=str(meta.get("etag")) if same_target and meta.get("etag") else None,
                last_modified=(
                    str(meta.get("last_modified"))
                    if same_target and meta.get("last_modified")
                    else None
                ),
            )
            if not changed:
                print("Archive catalog is already up to date (HTTP 304).", file=sys.stderr)
                return "zip-unchanged"
            _rename_with_retry(source_repo, backup_dir)
            swapped_old = True
            _rename_with_retry(tmp_new, source_repo)
            swapped_new = True
            _safe_rmtree(backup_dir)
            return "zip"
        except (ValueError, json.JSONDecodeError, zipfile.BadZipFile, OSError) as exc:
            if swapped_old and not swapped_new and backup_dir.exists() and not source_repo.exists():
                try:
                    _rename_with_retry(backup_dir, source_repo)
                except OSError as restore_exc:
                    raise ValueError(
                        f"Unable to update archive catalog ({exc}) and rollback failed ({restore_exc}). "
                        f"Backup preserved at: {backup_dir}"
                    ) from exc
            raise ValueError(
                f"Unable to update archive catalog at {source_repo}: {exc}\n{_format_offline_hint(source_repo)}"
            ) from exc
        finally:
            if not swapped_new and tmp_new.exists():
                _safe_rmtree(tmp_new)

    raise ValueError(
        f"Cannot auto-update unmanaged directory: {source_repo} "
        "(not a git repository or auto-fetched archive cache)"
    )


def check_upstream_update(
    source_repo: Path,
    *,
    repo_url: str = UPSTREAM_REPO_URL,
    archive_url: str | None = None,
    ref: str = UPSTREAM_DEFAULT_REF,
) -> dict[str, Any]:
    """Check whether upstream has updates without mutating source_repo."""
    resolved_archive_url = archive_url or build_archive_url(repo_url, ref)
    if not source_repo.exists():
        return {
            "source": "missing",
            "ref": ref,
            "updateAvailable": True,
            "reason": "source_repo not fetched yet",
        }

    if (source_repo / ".git").exists():
        if not shutil.which("git"):
            return {"source": "git", "ref": ref, "updateAvailable": None, "error": "git not installed"}
        local_res = _run_git(["rev-parse", "HEAD"], cwd=source_repo)
        local_sha = local_res.stdout.strip() if local_res.returncode == 0 else ""
        remote_target = ref if ref else "HEAD"
        ls_res = _run_git(["ls-remote", "origin", remote_target], cwd=source_repo, timeout=20.0)
        if ls_res.returncode != 0:
            return {
                "source": "git",
                "ref": ref,
                "localCommit": local_sha,
                "updateAvailable": None,
                "error": ls_res.stderr.strip() or ls_res.stdout.strip(),
            }
        line = ls_res.stdout.strip().splitlines()
        remote_sha = line[0].split()[0] if line else ""
        return {
            "source": "git",
            "ref": ref,
            "localCommit": local_sha,
            "remoteCommit": remote_sha,
            "updateAvailable": bool(local_sha and remote_sha and local_sha != remote_sha),
        }

    marker = _find_archive_marker(source_repo)
    if marker is not None:
        meta = _read_archive_marker(source_repo)
        headers = {"User-Agent": "antigravity-agency-agents"}
        if meta.get("etag"):
            headers["If-None-Match"] = str(meta["etag"])
        elif meta.get("last_modified"):
            headers["If-Modified-Since"] = str(meta["last_modified"])
        req = urllib.request.Request(resolved_archive_url, headers=headers, method="HEAD")
        try:
            resp = _urlopen_with_retry(req, timeout=20.0, attempts=2)
            if isinstance(resp, urllib.error.HTTPError) and resp.code == 304:
                return {
                    "source": "zip",
                    "ref": ref,
                    "etag": meta.get("etag"),
                    "fetchedAt": meta.get("fetched_at"),
                    "updateAvailable": False,
                }
            remote_etag = resp.headers.get("ETag")
            resp.close()
            changed = bool(meta.get("etag") and remote_etag and meta.get("etag") != remote_etag)
            return {
                "source": "zip",
                "ref": ref,
                "etag": meta.get("etag"),
                "remoteEtag": remote_etag,
                "fetchedAt": meta.get("fetched_at"),
                "updateAvailable": changed if (meta.get("etag") and remote_etag) else None,
            }
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            return {
                "source": "zip",
                "ref": ref,
                "fetchedAt": meta.get("fetched_at"),
                "updateAvailable": None,
                "error": str(exc),
            }

    return {"source": "local", "ref": ref, "updateAvailable": None, "reason": "local unmanaged catalog"}


def discover_catalog(source_repo: Path) -> tuple[list[str], list[AgentRecord]]:
    """Discover divisions from divisions.json and scan all frontmatter agent .md files (single-pass)."""
    divisions_file = source_repo / "divisions.json"
    if not divisions_file.is_file():
        raise ValueError(f"divisions.json not found in source_repo: {divisions_file}")

    try:
        with divisions_file.open("r", encoding="utf-8-sig") as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Invalid divisions.json in {source_repo}: {exc}") from exc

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
            try:
                raw = md_path.read_text(encoding="utf-8-sig")
            except OSError as exc:
                print(f"Warning: skipping unreadable file {md_path}: {exc}", file=sys.stderr)
                continue
            first_line = raw.splitlines(keepends=False)[0] if raw else ""
            if first_line != "---":
                continue
            try:
                records.append(parse_agent_text(raw, path=md_path, source_repo=source_repo, division=division))
            except ValueError as exc:
                print(f"Warning: skipping malformed agent {md_path}: {exc}", file=sys.stderr)
                continue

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


def resolve_identifier(identifier: str, indexes: dict[str, Any]) -> AgentRecord:
    """Resolve a relative path, file stem, bare slugified name, or legacy agency-<slug>."""
    cleaned = identifier.strip()
    if not cleaned:
        raise ValueError("Empty agent identifier")

    rel = normalize_rel_source(cleaned)
    by_rel: dict[str, AgentRecord] = indexes["by_rel"]
    by_stem: dict[str, list[AgentRecord]] = indexes["by_stem"]
    by_slug: dict[str, list[AgentRecord]] = indexes["by_slug"]

    if rel.lower() in by_rel:
        return by_rel[rel.lower()]
    if not rel.lower().endswith(".md") and f"{rel.lower()}.md" in by_rel:
        return by_rel[f"{rel.lower()}.md"]

    candidate = Path(rel).name
    if candidate.lower().endswith(".md"):
        candidate = candidate[:-3]
    cand_lower = candidate.lower()

    def pick_unique(matches: list[AgentRecord], label: str) -> AgentRecord:
        if len(matches) == 1:
            return matches[0]
        opts = ", ".join(m.source_rel for m in matches)
        raise ValueError(f"Ambiguous agent identifier '{identifier}' ({label}): matches {opts}")

    if cand_lower in by_stem:
        return pick_unique(by_stem[cand_lower], "stem")

    cand_slug = slugify(candidate)
    if cand_slug in by_slug:
        return pick_unique(by_slug[cand_slug], "name slug")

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
    """Role/division heuristic when neither explicit tools, profile, nor frontmatter tools exist."""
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


def parse_profile_spec(raw: Any, profile_name: str) -> ProfileSpec:
    """Normalize a profile entry (legacy list[str] or rich dict) into a ProfileSpec."""
    if isinstance(raw, list) and all(isinstance(t, str) for t in raw):
        return ProfileSpec(tools=tuple(raw))
    if isinstance(raw, dict):
        tools = raw.get("tools", [])
        disallowed = raw.get("disallowedTools", [])
        if not isinstance(tools, list) or not all(isinstance(t, str) for t in tools):
            raise ValueError(f"Invalid 'tools' in profile '{profile_name}'")
        if not isinstance(disallowed, list) or not all(isinstance(t, str) for t in disallowed):
            raise ValueError(f"Invalid 'disallowedTools' in profile '{profile_name}'")
        model = str(raw["model"]) if raw.get("model") is not None else None
        policy = str(raw["commandExecutionPolicy"]) if raw.get("commandExecutionPolicy") is not None else None
        return ProfileSpec(
            tools=tuple(tools),
            disallowed_tools=tuple(disallowed),
            model=model,
            command_execution_policy=policy,
        )
    raise ValueError(f"Unsupported profile definition for '{profile_name}'")


def resolve_tool_spec(
    entry: dict[str, Any],
    record: AgentRecord,
    profiles: dict[str, Any],
    defaults: dict[str, Any] | None = None,
) -> tuple[list[str], list[str], list[str], str, str, bool, str]:
    """Resolve full effective tool/config spec for an agent entry.

    Returns (tools, disallowed_tools, skills, model, command_execution_policy, compact, source_label).
    """
    defaults = defaults or {}
    base_disallowed: list[str] = []
    spec_model: str | None = None
    spec_policy: str | None = None

    if "tools" in entry and entry["tools"] is not None:
        explicit_tools = entry["tools"]
        if not isinstance(explicit_tools, list) or not all(isinstance(t, str) for t in explicit_tools):
            raise ValueError(f"Invalid 'tools' list for {record.source_rel}")
        tools = list(explicit_tools)
        source_label = "explicit:tools"
    elif "profile" in entry and entry["profile"] is not None:
        profile_name = str(entry["profile"])
        if profile_name not in profiles:
            raise ValueError(f"Unknown profile '{profile_name}' for {record.source_rel}")
        spec = parse_profile_spec(profiles[profile_name], profile_name)
        tools = list(spec.tools)
        base_disallowed = list(spec.disallowed_tools)
        spec_model = spec.model
        spec_policy = spec.command_execution_policy
        source_label = f"profile:{profile_name}"
    elif record.source_tools:
        tools = map_source_tools(record.source_tools)
        source_label = "frontmatter:tools"
    else:
        inferred = infer_default_profile(record)
        if inferred not in profiles:
            raise ValueError(f"Inferred profile '{inferred}' not defined in agents.json profiles")
        spec = parse_profile_spec(profiles[inferred], inferred)
        tools = list(spec.tools)
        base_disallowed = list(spec.disallowed_tools)
        spec_model = spec.model
        spec_policy = spec.command_execution_policy
        source_label = f"auto:{inferred}"

    if "disallowedTools" in entry and entry["disallowedTools"] is not None:
        dt = entry["disallowedTools"]
        if not isinstance(dt, list) or not all(isinstance(t, str) for t in dt):
            raise ValueError(f"Invalid 'disallowedTools' list for {record.source_rel}")
        disallowed_tools = list(dt)
    else:
        disallowed_tools = base_disallowed

    skills: list[str] = []
    if "skills" in entry and entry["skills"] is not None:
        sk = entry["skills"]
        if not isinstance(sk, list) or not all(isinstance(s, str) for s in sk):
            raise ValueError(f"Invalid 'skills' list for {record.source_rel}")
        skills = list(sk)

    model = str(entry.get("model") or spec_model or defaults.get("model", "inherit"))
    policy = str(
        entry.get("commandExecutionPolicy")
        or spec_policy
        or defaults.get("commandExecutionPolicy", "sandbox")
    )
    compact = bool(entry.get("compact", defaults.get("compact", False)))
    return tools, disallowed_tools, skills, model, policy, compact, source_label


def resolve_tools(
    entry: dict[str, Any],
    record: AgentRecord,
    profiles: dict[str, Any],
) -> tuple[list[str], str]:
    """Backwards-compatible helper returning (tools, source_label)."""
    tools, _, _, _, _, _, label = resolve_tool_spec(entry, record, profiles)
    return tools, label


def validate_agent_id(agent_id: str, source_rel: str) -> None:
    if not agent_id or agent_id in (".", ".."):
        raise ValueError(f"Invalid agent ID '{agent_id}' for {source_rel}")
    if agent_id.startswith("-") or agent_id.endswith("."):
        raise ValueError(f"Invalid agent ID '{agent_id}' for {source_rel}")
    if any(ch.isspace() or ord(ch) < 32 or ch in INVALID_AGENT_ID_CHARS for ch in agent_id):
        raise ValueError(f"Invalid characters in agent ID '{agent_id}' for {source_rel}")
    if agent_id.split(".", 1)[0].lower() in WINDOWS_RESERVED_NAMES:
        raise ValueError(f"Agent ID '{agent_id}' uses a Windows reserved device name")
    if agent_id.lower() in BUILTIN_AGENTS:
        raise ValueError(
            f"Agent ID '{agent_id}' from {source_rel} collides with Antigravity built-in '{agent_id}'"
        )


def parse_provenance_marker(content: str) -> dict[str, str] | None:
    """Parse trailing `<!-- agency-agents: ... -->` provenance footer if present."""
    lines = content.splitlines()
    for line in reversed(lines):
        stripped = line.strip()
        if not stripped:
            continue
        match = PROVENANCE_LINE_RE.match(stripped)
        if not match:
            return None
        meta: dict[str, str] = {}
        for token in match.group(1).split():
            if "=" in token:
                k, v = token.split("=", 1)
                meta[k.strip()] = v.strip()
        return meta if "source" in meta else None
    return None


def strip_provenance_footer(content: str) -> str:
    """Return file content excluding the trailing provenance comment line for edit detection."""
    lines = content.replace("\r\n", "\n").replace("\r", "\n").splitlines()
    idx = len(lines) - 1
    while idx >= 0 and not lines[idx].strip():
        idx -= 1
    if idx >= 0 and PROVENANCE_LINE_RE.match(lines[idx].strip()):
        lines = lines[:idx]
        while lines and not lines[-1].strip():
            lines.pop()
    return ("\n".join(lines) + "\n") if lines else ""


def is_managed_agent_file(
    path: Path,
    indexes: dict[str, Any],
    *,
    prune_unmanaged_stems: bool = False,
) -> bool:
    """Return True if a markdown file has a trailing provenance marker (or stem match if opted in)."""
    try:
        content = path.read_text(encoding="utf-8-sig")
    except OSError:
        content = ""
    if parse_provenance_marker(content) is not None:
        return True
    if prune_unmanaged_stems:
        return path.stem.lower() in indexes["by_stem"]
    return False


def compact_agent_body(body: str) -> str:
    """Trim fake persistent-memory sections and collapse oversized tutorial code blocks."""
    lines = body.splitlines()
    out: list[str] = []
    skip_level: int | None = None
    in_fence = False
    fence_marker = ""
    fence_lines: list[str] = []

    for line in lines:
        stripped = line.strip()

        if in_fence:
            if stripped.startswith(fence_marker):
                if len(fence_lines) > 25:
                    out.append(f"{fence_marker}text")
                    out.append(f"# [compact: omitted {len(fence_lines)}-line code example]")
                    out.append(fence_marker)
                else:
                    out.append(fence_lines[0])
                    out.extend(fence_lines[1:])
                    out.append(line)
                in_fence = False
                fence_marker = ""
                fence_lines = []
            else:
                fence_lines.append(line)
            continue

        heading_match = re.match(r"^(#{1,6})\s+", line)
        if heading_match:
            lvl = len(heading_match.group(1))
            if skip_level is not None and lvl <= skip_level:
                skip_level = None
            if skip_level is None and MEMORY_HEADING_RE.match(line):
                skip_level = lvl
                continue

        if skip_level is not None:
            continue

        if MEMORY_BULLET_RE.match(line):
            continue

        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = True
            fence_marker = stripped[:3]
            fence_lines = [line]
            continue

        out.append(line)

    if in_fence and fence_lines:
        out.extend(fence_lines)

    compacted = re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip()
    return (compacted + "\n") if compacted else ""


def condense_description(description: str, max_chars: int | None) -> str:
    if not max_chars or max_chars <= 0 or len(description) <= max_chars:
        return description
    cut = description[: max(max_chars - 1, 1)].rsplit(" ", 1)[0].rstrip(" ,;:-")
    if not cut:
        cut = description[: max(max_chars - 1, 1)]
    return cut + "…"


def load_overlay_text(
    agent_id: str,
    *,
    global_overlays_dir: Path | None = None,
    workspace_overlays_dir: Path | None = None,
) -> str:
    """Load and concatenate global and workspace overlay markdown for an agent."""
    parts: list[str] = []
    for base in (global_overlays_dir, workspace_overlays_dir):
        if not base or not base.is_dir():
            continue
        for fname in ("_global.md", f"{agent_id}.md"):
            fp = base / fname
            if fp.is_file():
                try:
                    txt = fp.read_text(encoding="utf-8-sig").strip()
                except OSError:
                    continue
                if txt:
                    parts.append(txt)
    return "\n\n".join(parts)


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
    disallowed_tools: list[str] | None = None,
    skills: list[str] | None = None,
    include_adapter: bool = False,
    overlay_text: str = "",
    source_sha256: str | None = None,
    compact: bool = False,
    max_description_chars: int | None = None,
    upstream_ref: str | None = None,
) -> str:
    """Render an Antigravity custom subagent markdown file with LF line endings."""
    final_desc = condense_description(description, max_description_chars)
    if tools:
        tools_section = "tools:\n" + "\n".join(f"  - {tool}" for tool in tools) + "\n"
    else:
        tools_section = "tools: []\n"

    extra_sections = ""
    if disallowed_tools:
        extra_sections += "disallowedTools:\n" + "\n".join(f"  - {t}" for t in disallowed_tools) + "\n"
    if skills:
        extra_sections += "skills:\n" + "\n".join(f"  - {s}" for s in skills) + "\n"

    header = (
        "---\n"
        f"name: {name}\n"
        f"description: {json.dumps(final_desc, ensure_ascii=False)}\n"
        f"subagent: {'true' if subagent else 'false'}\n"
        f"mainAgent: {'true' if main_agent else 'false'}\n"
        f"model: {model}\n"
        f"commandExecutionPolicy: {command_execution_policy}\n"
        f"{tools_section}"
        f"{extra_sections}"
        "---\n"
    )
    clean_body = body.replace("\r\n", "\n").replace("\r", "\n").lstrip("\n")
    if compact:
        clean_body = compact_agent_body(clean_body)
    if clean_body and not clean_body.endswith("\n"):
        clean_body += "\n"

    sections = [header + "\n" + clean_body]
    if include_adapter:
        sections.append(ANTIGRAVITY_ADAPTER_SECTION + "\n")
    if overlay_text.strip():
        sections.append("## Local Project Conventions\n\n" + overlay_text.strip() + "\n")

    content_without_marker = "\n".join(s.rstrip("\n") + "\n" for s in sections)
    if not source_rel:
        return content_without_marker

    if source_sha256:
        rendered_sha = sha256_text(content_without_marker)
        parts = [
            f"source={source_rel}",
            f"source_sha256={source_sha256}",
            f"rendered_sha256={rendered_sha}",
        ]
        if upstream_ref:
            parts.append(f"ref={upstream_ref}")
        if compact:
            parts.append("compact=true")
        marker = f"\n{MANAGED_MARKER_PREFIX} {' '.join(parts)} -->\n"
    else:
        marker = f"\n{MANAGED_MARKER_PREFIX} source={source_rel} -->\n"
    return content_without_marker + marker


def load_config(config_path: Path) -> dict[str, Any]:
    if not config_path.is_file():
        raise ValueError(f"Config file not found: {config_path}")
    try:
        data = json.loads(config_path.read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Invalid JSON in config file {config_path}: {exc}") from exc
    if not isinstance(data, dict):
        raise ValueError(f"Config root must be a JSON object: {config_path}")
    return data


def save_config(config_path: Path, config: dict[str, Any]) -> None:
    atomic_write_json(config_path, config)


def merge_project_config(global_cfg: dict[str, Any], project_cfg: dict[str, Any]) -> dict[str, Any]:
    """Merge a workspace `.agents/agency-agents.json` manifest over global defaults."""
    merged = dict(global_cfg)
    merged["defaults"] = {**global_cfg.get("defaults", {}), **project_cfg.get("defaults", {})}
    merged["profiles"] = {**global_cfg.get("profiles", {}), **project_cfg.get("profiles", {})}
    for key in ("source_repo", "source_repo_url", "source_archive_url", "upstream_ref", "max_description_chars"):
        if key in project_cfg:
            merged[key] = project_cfg[key]

    extends_global = project_cfg.get("extends") == "global"
    if extends_global:
        by_rel: dict[str, dict[str, Any]] = {}
        order: list[str] = []
        for entry in global_cfg.get("agents", []):
            key = normalize_rel_source(entry["source"]).lower()
            by_rel[key] = dict(entry)
            order.append(key)
        for entry in project_cfg.get("agents", []):
            key = normalize_rel_source(entry["source"]).lower()
            if key not in by_rel:
                order.append(key)
            by_rel[key] = dict(entry)
        merged["agents"] = [by_rel[k] for k in order]
    elif "agents" in project_cfg:
        merged["agents"] = [dict(e) for e in project_cfg.get("agents", [])]
    return merged


def load_packs(source_repo: Path) -> list[dict[str, Any]]:
    """Combine built-in compact packs with upstream `strategy/runbooks.json`."""
    packs: list[dict[str, Any]] = [dict(p) for p in BUILTIN_PACKS.values()]
    rb_file = source_repo / "strategy" / "runbooks.json"
    if rb_file.is_file():
        try:
            data = json.loads(rb_file.read_text(encoding="utf-8-sig"))
        except (OSError, json.JSONDecodeError):
            return packs
        for rb in data.get("runbooks", []):
            if not isinstance(rb, dict) or not rb.get("slug"):
                continue
            groups = []
            flat_agents: list[str] = []
            for grp in rb.get("roster", []):
                if not isinstance(grp, dict):
                    continue
                agents = [str(a) for a in grp.get("agents", []) if isinstance(a, str)]
                groups.append(
                    {
                        "group": str(grp.get("group", "")),
                        "activation": str(grp.get("activation", "")),
                        "agents": agents,
                    }
                )
                for a in agents:
                    if a not in flat_agents:
                        flat_agents.append(a)
            packs.append(
                {
                    "slug": str(rb["slug"]),
                    "title": str(rb.get("title", rb["slug"])),
                    "mode": str(rb.get("mode", "NEXUS")),
                    "summary": str(rb.get("summary", "")),
                    "duration": str(rb.get("duration", "")),
                    "doc": str(rb.get("doc", "")),
                    "origin": "upstream-runbook",
                    "groups": groups,
                    "agents": flat_agents,
                }
            )
    return packs


def _scan_workspace_markers(target_dir: Path, max_depth: int = 2) -> tuple[set[str], str]:
    """Collect marker filenames/paths and merged manifest text for stack detection."""
    markers: set[str] = set()
    manifest_chunks: list[str] = []
    if not target_dir.is_dir():
        return markers, ""

    def _walk(cur: Path, depth: int) -> None:
        try:
            items = list(cur.iterdir())
        except OSError:
            return
        for item in items:
            name = item.name
            if item.is_dir():
                if name in RECOMMENDER_SKIP_DIRS:
                    continue
                if name in ("ProjectSettings", "migrations", "helm", "k8s"):
                    markers.add(name)
                if name == ".github" and (item / "workflows").is_dir():
                    markers.add(".github/workflows")
                if depth < max_depth:
                    _walk(item, depth + 1)
            elif item.is_file():
                low = name.lower()
                markers.add(low)
                if "." in low:
                    markers.add("*." + low.rsplit(".", 1)[-1])
                if low in ("package.json", "pyproject.toml", "requirements.txt", "go.mod", "cargo.toml", "pubspec.yaml"):
                    try:
                        manifest_chunks.append(item.read_text(encoding="utf-8", errors="ignore")[:32768].lower())
                    except OSError:
                        pass
                if low == "schema.prisma" and cur.name.lower() == "prisma":
                    markers.add("prisma/schema.prisma")

    _walk(target_dir, 0)
    return markers, "\n".join(manifest_chunks)


def recommend_agents(
    target_dir: Path,
    records: list[AgentRecord],
    active_rels: set[str],
    limit: int = 10,
) -> dict[str, Any]:
    """Score catalog roles against detected workspace stack markers."""
    markers, manifests = _scan_workspace_markers(target_dir)
    by_stem = {r.stem: r for r in records}
    scores: dict[str, tuple[int, list[str]]] = {}
    signals: list[str] = []

    def bump(stem: str, pts: int, reason: str) -> None:
        if stem not in by_stem:
            return
        prev_pts, reasons = scores.get(stem, (0, []))
        if reason not in reasons:
            reasons.append(reason)
        scores[stem] = (prev_pts + pts, reasons)

    def detect(label: str, matched: bool, recs_list: list[tuple[str, int]]) -> None:
        if not matched:
            return
        signals.append(label)
        for stem, pts in recs_list:
            bump(stem, pts, label)

    detect("Go (go.mod)", "go.mod" in markers or "*.go" in markers, [
        ("engineering-backend-architect", 4),
        ("engineering-code-reviewer", 3),
        ("testing-performance-benchmarker", 3),
        ("engineering-sre", 2),
    ])
    detect("TypeScript / Node", "tsconfig.json" in markers or "package.json" in markers, [
        ("engineering-code-reviewer", 2),
        ("engineering-software-architect", 2),
        ("engineering-developer-tooling-engineer", 2),
    ])
    detect("Frontend (React/Next/Vite/Vue/Svelte)", any(
        k in manifests for k in ('"react"', '"next"', '"vue"', '"svelte"', '"vite"')
    ) or any(m.startswith(("next.config.", "vite.config.")) for m in markers), [
        ("engineering-frontend-developer", 5),
        ("design-ux-architect", 3),
        ("design-ui-finish-gate-reviewer", 3),
        ("testing-accessibility-auditor", 3),
    ])
    detect("Python", "pyproject.toml" in markers or "requirements.txt" in markers or "*.py" in markers, [
        ("engineering-backend-architect", 3),
        ("engineering-code-reviewer", 2),
        ("testing-test-automation-engineer", 2),
    ])
    detect("AI / LLM Stack", any(
        k in manifests for k in ("torch", "transformers", "openai", "anthropic", "langchain")
    ), [
        ("engineering-ai-engineer", 5),
        ("engineering-rag-pipeline-engineer", 4),
        ("engineering-prompt-engineer", 3),
        ("security-ai-generated-code-auditor", 2),
    ])
    detect("Rust (Cargo.toml)", "cargo.toml" in markers or "*.rs" in markers, [
        ("engineering-rust-refactoring-specialist", 5),
        ("testing-performance-benchmarker", 3),
        ("security-appsec-engineer", 2),
    ])
    detect("Docker / Containers / IaC", any(
        m in markers for m in ("dockerfile", "docker-compose.yml", "docker-compose.yaml", "*.tf", "helm", "k8s")
    ), [
        ("engineering-devops-automator", 5),
        ("engineering-sre", 4),
        ("engineering-platform-engineer", 3),
        ("security-cloud-security-architect", 3),
    ])
    detect("GitHub Actions CI", ".github/workflows" in markers, [
        ("engineering-devops-automator", 3),
        ("testing-test-automation-engineer", 2),
    ])
    detect("SQL / Database", any(
        m in markers for m in ("prisma/schema.prisma", "*.sql", "migrations")
    ) or any(k in manifests for k in ('"prisma"', '"drizzle-orm"', '"pg"', '"sqlalchemy"')), [
        ("engineering-database-optimizer", 5),
        ("engineering-database-reliability-engineer", 4),
        ("testing-api-tester", 2),
    ])
    detect("API / Contracts", any(
        m.startswith("openapi.") or m.startswith("swagger.") for m in markers
    ) or "*.proto" in markers, [
        ("engineering-api-platform-engineer", 4),
        ("testing-api-tester", 4),
        ("security-appsec-engineer", 2),
    ])
    detect("Unity", "ProjectSettings" in markers, [
        ("unity-architect", 5),
        ("unity-editor-tool-developer", 3),
        ("unity-shader-graph-artist", 2),
    ])
    detect("Unreal Engine", "*.uproject" in markers, [
        ("unreal-systems-engineer", 5),
        ("unreal-technical-artist", 3),
    ])
    detect("Godot", "project.godot" in markers, [
        ("godot-gameplay-scripter", 5),
        ("godot-shader-developer", 3),
    ])
    detect("Blender", "*.blend" in markers, [
        ("blender-addon-engineer", 5),
    ])
    detect("Mobile (iOS/Flutter/Android)", any(
        m in markers for m in ("package.swift", "pubspec.yaml")
    ) or any(m.startswith("build.gradle") for m in markers), [
        ("engineering-mobile-app-builder", 5),
        ("engineering-mobile-release-engineer", 3),
    ])
    detect("Playwright / E2E Testing", any(
        k in manifests for k in ('"playwright"', '"@playwright/test"', '"cypress"')
    ), [
        ("testing-test-automation-engineer", 4),
        ("testing-evidence-collector", 3),
    ])
    detect("Security / Auth", ".env.example" in markers or any(
        k in manifests for k in ('"jsonwebtoken"', '"passport"', '"next-auth"', '"pyjwt"')
    ), [
        ("security-appsec-engineer", 4),
        ("security-architect", 3),
        ("engineering-identity-access-engineer", 3),
    ])

    items: list[dict[str, Any]] = []
    for stem, (score, reasons) in sorted(scores.items(), key=lambda kv: (-kv[1][0], kv[0])):
        rec = by_stem[stem]
        items.append(
            {
                "stem": rec.stem,
                "source": rec.source_rel,
                "division": rec.division,
                "rawName": rec.raw_name,
                "description": rec.description,
                "score": score,
                "reasons": reasons,
                "isActive": rec.source_rel.lower() in active_rels,
                "emoji": rec.emoji,
                "color": rec.color,
            }
        )
    return {
        "workspaceRoot": str(target_dir),
        "signals": signals,
        "items": items[: max(limit, 1)],
    }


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
        except (OSError, ValueError):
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
        for part in stripped.split(","):
            token = part.strip()
            if token:
                entries.append({"_id": token})
    return entries


def compute_context_budget(planned_or_descs: list[tuple[str, int]]) -> dict[str, Any]:
    """Calculate active agent count and approximate main-agent description token overhead."""
    active_count = len(planned_or_descs)
    desc_chars = sum(len(d) for d, _ in planned_or_descs)
    desc_tokens = sum(estimate_tokens(d) for d, _ in planned_or_descs)
    prompt_tokens = sum(pt for _, pt in planned_or_descs)
    if active_count > SOFT_CAP_AGENTS * 2 or desc_tokens > SOFT_CAP_DESC_TOKENS * 2:
        status = "high"
    elif active_count > SOFT_CAP_AGENTS or desc_tokens > SOFT_CAP_DESC_TOKENS:
        status = "warn"
    else:
        status = "ok"
    return {
        "activeCount": active_count,
        "descChars": desc_chars,
        "descTokens": desc_tokens,
        "promptTokens": prompt_tokens,
        "softCapAgents": SOFT_CAP_AGENTS,
        "softCapTokens": SOFT_CAP_DESC_TOKENS,
        "status": status,
    }


def _print_context_budget_warning(budget: dict[str, Any]) -> None:
    if budget["status"] == "ok":
        return
    print(
        f"Warning: context budget {budget['status'].upper()}: "
        f"{budget['activeCount']} active agents (~{budget['descTokens']} description tokens; "
        f"soft cap {budget['softCapAgents']} agents / ~{budget['softCapTokens']} tokens).",
        file=sys.stderr,
    )


def cmd_list(
    mode: str,
    divisions: list[str],
    records: list[AgentRecord],
    profiles: dict[str, Any],
    source_repo: Path,
    *,
    as_json: bool = False,
) -> int:
    counts: dict[str, int] = {div: 0 for div in divisions}
    for rec in records:
        counts[rec.division] = counts.get(rec.division, 0) + 1

    if mode == "packs":
        packs = load_packs(source_repo)
        if as_json:
            print(json.dumps({"packs": packs}, indent=2, ensure_ascii=False))
            return 0
        print(f"Packs ({len(packs)}):")
        for p in packs:
            print(f"  {p['slug']:<24} [{p.get('origin', 'builtin'):<16}] {len(p['agents']):>2} agents  {p.get('title', '')}")
        return 0

    if mode == "divisions":
        if as_json:
            print(
                json.dumps(
                    {
                        "divisions": [{"id": d, "count": counts.get(d, 0)} for d in divisions],
                        "total": len(records),
                    },
                    indent=2,
                    ensure_ascii=False,
                )
            )
            return 0
        print(f"Divisions ({len(divisions)} divisions, {len(records)} agents):")
        for div in divisions:
            print(f"  {div:<22} {counts.get(div, 0):>3}")
        print(f"Total: {len(records)} agents")
        return 0

    if as_json:
        items = []
        for rec in records:
            tools, label = resolve_tools({}, rec, profiles)
            items.append(
                {
                    "stem": rec.stem,
                    "source": rec.source_rel,
                    "division": rec.division,
                    "rawName": rec.raw_name,
                    "description": rec.description,
                    "profileSource": label,
                    "resolvedTools": tools,
                    "emoji": rec.emoji,
                    "color": rec.color,
                    "vibe": rec.vibe,
                    "author": rec.author,
                    "services": list(rec.services),
                    "tokenEstimate": rec.token_estimate,
                    "descTokens": rec.desc_tokens,
                    "compatWarnings": list(rec.compat_warnings),
                }
            )
        print(json.dumps({"agents": items, "total": len(items)}, indent=2, ensure_ascii=False))
        return 0

    print(f"Agents ({len(records)} total):")
    for rec in records:
        _, source_label = resolve_tools({}, rec, profiles)
        icon = f"{rec.emoji} " if rec.emoji else ""
        print(f"  {rec.division:<20} {rec.stem:<48} [{source_label}]  {icon}{rec.source_rel}")
    return 0


def _match_entry_for_identifier(
    ident: str,
    entries: list[dict[str, Any]],
    indexes: dict[str, Any],
) -> dict[str, Any] | None:
    ident_low = ident.strip().lower()
    norm_ident = normalize_rel_source(ident).lower()
    for entry in entries:
        entry_name = str(entry.get("name", "")).lower()
        entry_rel = normalize_rel_source(entry["source"]).lower()
        entry_stem = Path(entry_rel).stem.lower()
        if entry_name and entry_name == ident_low:
            return entry
        if entry_rel == norm_ident or entry_stem == ident_low:
            return entry
    try:
        rec = resolve_identifier(ident, indexes)
    except ValueError:
        return None
    target_rel = rec.source_rel.lower()
    for entry in entries:
        if normalize_rel_source(entry["source"]).lower() == target_rel:
            return entry
    return None


def build_selected_entries(
    args: argparse.Namespace,
    config: dict[str, Any],
    divisions: list[str],
    records: list[AgentRecord],
    indexes: dict[str, Any],
    source_repo: Path,
) -> tuple[list[dict[str, Any]], bool]:
    """Build the final list of agent entries to sync and whether selection/mutation flags changed it."""
    existing_entries: list[dict[str, Any]] = [dict(e) for e in config.get("agents", [])]
    existing_by_rel: dict[str, dict[str, Any]] = {}
    for entry in existing_entries:
        rel = normalize_rel_source(entry["source"]).lower()
        existing_by_rel[rel] = entry

    pack_slugs = split_csv_values((args.pack or []) + (args.runbook or []))

    has_selection = any(
        [
            args.all,
            args.division,
            args.agent,
            args.agents_file,
            pack_slugs,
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
                if "tools" in item and not getattr(args, "force_profile", False):
                    raise ValueError(
                        f"Entry '{item.get('name') or rec.stem}' has explicit 'tools'; "
                        "pass --force-profile to replace it with a profile."
                    )
                item["profile"] = args.profile
                item.pop("tools", None)
            if getattr(args, "compact", False):
                item["compact"] = True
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

        if pack_slugs:
            packs_by_slug = {p["slug"].lower(): p for p in load_packs(source_repo)}
            for slug in pack_slugs:
                pack = packs_by_slug.get(slug.lower())
                if not pack:
                    valid = ", ".join(sorted(packs_by_slug.keys()))
                    raise ValueError(f"Unknown pack/runbook '{slug}'. Valid packs: {valid}")
                for ident in pack["agents"]:
                    rec = resolve_identifier(ident, indexes)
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
                raise ValueError(
                    "No OpenCode agents directory specified and 'opencode_agents_dir' is missing in agents.json"
                )
            oc_dir = Path(oc_dir_str).expanduser().resolve()
            if not oc_dir.is_dir():
                raise ValueError(f"OpenCode agents directory not found: {oc_dir}")
            unmatched: list[str] = []
            for md_file in sorted(oc_dir.glob("*.md")):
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
            existing_match = _match_entry_for_identifier(ident, working_entries, indexes)
            if existing_match is not None:
                rec = resolve_identifier(existing_match["source"], indexes)
                if existing_match["source"] != rec.source_rel:
                    existing_match["source"] = rec.source_rel
                    mutated = True
                if args.profile is not None:
                    if "tools" in existing_match and not getattr(args, "force_profile", False):
                        raise ValueError(
                            f"Agent '{ident}' has explicit 'tools'; pass --force-profile to overwrite with profile '{args.profile}'."
                        )
                    if existing_match.get("profile") != args.profile or "tools" in existing_match:
                        existing_match["profile"] = args.profile
                        existing_match.pop("tools", None)
                        mutated = True
                if getattr(args, "compact", False) and not existing_match.get("compact"):
                    existing_match["compact"] = True
                    mutated = True
            else:
                rec = resolve_identifier(ident, indexes)
                key = rec.source_rel.lower()
                if key not in by_rel:
                    new_entry: dict[str, Any] = {"source": rec.source_rel}
                    if args.profile is not None:
                        new_entry["profile"] = args.profile
                    if getattr(args, "compact", False):
                        new_entry["compact"] = True
                    working_entries.append(new_entry)
                    by_rel[key] = new_entry
                    mutated = True

    # Incremental --set-profile ID PROFILE
    set_profile_pairs = getattr(args, "set_profile", None) or []
    profiles = config.get("profiles", {})
    for ident, profile_name in set_profile_pairs:
        if profile_name not in profiles:
            valid = ", ".join(sorted(profiles.keys()))
            raise ValueError(f"Unknown profile '{profile_name}'. Valid profiles: {valid}")
        entry = _match_entry_for_identifier(ident, working_entries, indexes)
        if entry is None:
            raise ValueError(f"Active agent not found for --set-profile: '{ident}'")
        if "tools" in entry and not getattr(args, "force_profile", False):
            raise ValueError(
                f"Agent '{ident}' has explicit 'tools'; pass --force-profile to overwrite with profile '{profile_name}'."
            )
        entry["profile"] = profile_name
        entry.pop("tools", None)
        mutated = True

    # Incremental --remove (warn on EVERY unmatched token)
    remove_ids = split_csv_values(args.remove)
    if remove_ids:
        to_remove_rels: set[str] = set()
        unmatched_removes: list[str] = []
        for ident in remove_ids:
            entry = _match_entry_for_identifier(ident, working_entries, indexes)
            if entry is not None:
                to_remove_rels.add(normalize_rel_source(entry["source"]).lower())
                if entry.get("name"):
                    to_remove_rels.add(str(entry["name"]).lower())
            else:
                unmatched_removes.append(ident)
        if to_remove_rels:
            kept: list[dict[str, Any]] = []
            for entry in working_entries:
                entry_rel = normalize_rel_source(entry["source"]).lower()
                entry_name = str(entry.get("name", "")).lower()
                if entry_rel in to_remove_rels or (entry_name and entry_name in to_remove_rels):
                    continue
                kept.append(entry)
            working_entries = kept
            mutated = True
        if unmatched_removes:
            print(
                f"Warning: {len(unmatched_removes)} identifier(s) did not match active agents: "
                + ", ".join(unmatched_removes),
                file=sys.stderr,
            )

    return working_entries, mutated


def plan_sync(
    config: dict[str, Any],
    entries: list[dict[str, Any]],
    *,
    source_repo: Path,
    indexes: dict[str, Any],
    include_adapter: bool | None = None,
    compact_override: bool = False,
    global_overlays_dir: Path | None = None,
    workspace_overlays_dir: Path | None = None,
    upstream_ref: str | None = None,
) -> tuple[dict[str, str], set[str]]:
    """Validate all selected entries and render target markdown files without touching disk."""
    defaults = config.get("defaults", {})
    profiles = config.get("profiles", {})
    by_rel: dict[str, AgentRecord] = indexes["by_rel"]
    adapter_flag = (
        include_adapter
        if include_adapter is not None
        else bool(defaults.get("adapter", False))
    )
    max_desc = config.get("max_description_chars")
    max_desc_int = int(max_desc) if isinstance(max_desc, (int, float)) and max_desc > 0 else None

    planned: dict[str, str] = {}
    seen_lower: dict[str, str] = {}
    skill_match_names: set[str] = set()

    for entry in entries:
        rel_source = normalize_rel_source(entry["source"])
        rec = by_rel.get(rel_source.lower())
        if rec is None:
            source_path = (source_repo / rel_source).resolve()
            try:
                source_path.relative_to(source_repo.resolve())
            except ValueError as exc:
                raise ValueError(f"source path escapes source_repo: {rel_source}") from exc
            if not source_path.is_file():
                hint = ""
                stem_guess = Path(rel_source).stem.lower()
                close = difflib.get_close_matches(stem_guess, list(indexes["by_stem"].keys()), n=3, cutoff=0.6)
                if close:
                    hint = f" (did you mean: {', '.join(close)}?)"
                raise ValueError(f"source file not found: {source_path}{hint}")
            division = rel_source.split("/", 1)[0] if "/" in rel_source else ""
            rec = parse_agent_file(source_path, source_repo=source_repo, division=division)

        agent_id = str(entry.get("name") or rec.stem)
        validate_agent_id(agent_id, rel_source)
        id_low = agent_id.lower()
        if id_low in seen_lower:
            raise ValueError(
                f"duplicate agent ID '{agent_id}' (case-insensitive collision with '{seen_lower[id_low]}') from {rel_source}"
            )
        seen_lower[id_low] = agent_id

        tools, disallowed_tools, skills, model, policy, entry_compact, _ = resolve_tool_spec(
            entry, rec, profiles, defaults
        )
        overlay_text = load_overlay_text(
            agent_id,
            global_overlays_dir=global_overlays_dir,
            workspace_overlays_dir=workspace_overlays_dir,
        )
        rendered = render_agent_markdown(
            name=agent_id,
            description=rec.description,
            subagent=bool(entry.get("subagent", defaults.get("subagent", True))),
            main_agent=bool(entry.get("mainAgent", defaults.get("mainAgent", False))),
            model=model,
            command_execution_policy=policy,
            tools=tools,
            disallowed_tools=disallowed_tools,
            skills=skills,
            body=rec.body,
            source_rel=rec.source_rel,
            include_adapter=bool(entry.get("adapter", adapter_flag)),
            overlay_text=overlay_text,
            source_sha256=rec.source_sha256 or None,
            compact=bool(compact_override or entry_compact),
            max_description_chars=max_desc_int,
            upstream_ref=upstream_ref,
        )
        planned[agent_id] = rendered
        skill_match_names.add(rec.stem)
        skill_match_names.add(agent_id)
        skill_match_names.add(f"agency-{rec.name_slug}")

    return planned, skill_match_names


def inspect_agent_file_status(target: Path, planned_content: str) -> dict[str, Any]:
    """Compare existing rendered agent file against provenance hash and new planned content."""
    if not target.is_file():
        return {"fileExists": False, "drifted": True, "locallyModified": False, "diff": ""}
    existing_raw = target.read_text(encoding="utf-8", newline="")
    existing_norm = existing_raw.replace("\r\n", "\n").replace("\r", "\n")
    marker = parse_provenance_marker(existing_norm)
    locally_modified = False
    if marker and marker.get("rendered_sha256"):
        actual_body_sha = sha256_text(strip_provenance_footer(existing_norm))
        locally_modified = actual_body_sha != marker["rendered_sha256"]
    drifted = existing_raw != planned_content
    diff_text = ""
    if drifted:
        diff_text = "".join(
            difflib.unified_diff(
                existing_norm.splitlines(keepends=True),
                planned_content.splitlines(keepends=True),
                fromfile=f"a/{target.name}",
                tofile=f"b/{target.name}",
            )
        )
    return {
        "fileExists": True,
        "drifted": drifted,
        "locallyModified": locally_modified,
        "diff": diff_text,
        "provenance": marker,
    }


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
    prune_unmanaged_stems: bool = False,
    force: bool = False,
    show_diff: bool = False,
) -> int:
    if not dry_run:
        dest_dir.mkdir(parents=True, exist_ok=True)

    written = 0
    unchanged = 0
    skipped_modified = 0
    for agent_id, content in planned.items():
        target = dest_dir / f"{agent_id}.md"
        status = inspect_agent_file_status(target, content)
        if status["fileExists"] and not status["drifted"]:
            unchanged += 1
            continue
        if status["locallyModified"] and not force:
            skipped_modified += 1
            print(
                f"Warning: skipping locally modified {target} (use --force to overwrite or move tweaks to overlays/{agent_id}.md)",
                file=sys.stderr,
            )
            if show_diff and status["diff"]:
                print(status["diff"], end="")
            continue
        written += 1
        if dry_run:
            action = "update" if status["fileExists"] else "create"
            print(f"[dry-run] {action}: {target}")
            if show_diff and status["diff"]:
                print(status["diff"], end="")
        else:
            atomic_write_text(target, content)
            print(f"wrote: {target}")

    pruned = 0
    if dest_dir.is_dir():
        for existing in sorted(dest_dir.glob("*.md")):
            if existing.stem not in planned:
                if not prune_unmanaged and not is_managed_agent_file(
                    existing, indexes, prune_unmanaged_stems=prune_unmanaged_stems
                ):
                    continue
                pruned += 1
                if dry_run:
                    print(f"[dry-run] prune stale agent: {existing}")
                else:
                    existing.unlink()
                    print(f"pruned: {existing}")

    removed_skills = 0
    raw_skills_dir = config.get("skills_dir")
    if (clean_skills or clean_all_agency) and raw_skills_dir:
        skills_dir = Path(raw_skills_dir).expanduser().resolve()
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
    elif (clean_skills or clean_all_agency) and not raw_skills_dir:
        print("Warning: 'skills_dir' not configured; skipping skill cleanup.", file=sys.stderr)

    prefix = "[dry-run] " if dry_run else ""
    extra = f", skipped_modified={skipped_modified}" if skipped_modified else ""
    print(
        f"{prefix}Summary: {len(planned)} agents "
        f"(written={written}, unchanged={unchanged}, pruned={pruned}, "
        f"removed_skills={removed_skills}{extra})"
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
    prune_unmanaged_stems: bool = False,
    force: bool = False,
    show_diff: bool = False,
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
        prune_unmanaged_stems=prune_unmanaged_stems,
        force=force,
        show_diff=show_diff,
    )


def _build_status_payload(
    config: dict[str, Any],
    entries: list[dict[str, Any]],
    *,
    source_repo: Path,
    dest_dir: Path,
    indexes: dict[str, Any],
    global_overlays_dir: Path | None,
    workspace_overlays_dir: Path | None,
    upstream_ref: str,
) -> dict[str, Any]:
    planned, _ = plan_sync(
        config,
        entries,
        source_repo=source_repo,
        indexes=indexes,
        global_overlays_dir=global_overlays_dir,
        workspace_overlays_dir=workspace_overlays_dir,
        upstream_ref=upstream_ref,
    )
    by_rel: dict[str, AgentRecord] = indexes["by_rel"]
    defaults = config.get("defaults", {})
    profiles = config.get("profiles", {})

    items: list[dict[str, Any]] = []
    budget_pairs: list[tuple[str, int]] = []
    for entry in entries:
        rel = normalize_rel_source(entry["source"])
        rec = by_rel.get(rel.lower())
        if rec is None:
            items.append({"source": rel, "status": "source-missing", "drifted": True, "locallyModified": False})
            continue
        agent_id = str(entry.get("name") or rec.stem)
        target = dest_dir / f"{agent_id}.md"
        st = inspect_agent_file_status(target, planned[agent_id])
        tools, disallowed, skills, model, policy, compact, label = resolve_tool_spec(entry, rec, profiles, defaults)
        has_overlay = bool(
            load_overlay_text(
                agent_id,
                global_overlays_dir=global_overlays_dir,
                workspace_overlays_dir=workspace_overlays_dir,
            )
        )
        state = (
            "missing-file"
            if not st["fileExists"]
            else "modified"
            if st["locallyModified"]
            else "outdated"
            if st["drifted"]
            else "ok"
        )
        items.append(
            {
                "id": agent_id,
                "source": rec.source_rel,
                "division": rec.division,
                "status": state,
                "profileSource": label,
                "tools": tools,
                "disallowedTools": disallowed,
                "skills": skills,
                "model": model,
                "commandExecutionPolicy": policy,
                "compact": compact,
                "hasOverlay": has_overlay,
                "drifted": st["drifted"],
                "locallyModified": st["locallyModified"],
                "fileExists": st["fileExists"],
                "filePath": str(target),
                "emoji": rec.emoji,
                "color": rec.color,
                "vibe": rec.vibe,
                "tokenEstimate": rec.token_estimate,
                "descTokens": rec.desc_tokens,
                "compatWarnings": list(rec.compat_warnings),
                "diff": st["diff"],
            }
        )
        budget_pairs.append((rec.description, rec.token_estimate))

    return {
        "destDir": str(dest_dir),
        "sourceRepo": str(source_repo),
        "upstreamRef": upstream_ref,
        "contextBudget": compute_context_budget(budget_pairs),
        "agents": items,
    }


def _emit_state_json(
    config: dict[str, Any],
    divisions: list[str],
    records: list[AgentRecord],
    indexes: dict[str, Any],
    *,
    source_repo: Path,
    dest_dir: Path,
    global_overlays_dir: Path | None,
    workspace_overlays_dir: Path | None,
    upstream_ref: str,
) -> int:
    entries = config.get("agents", [])
    status = _build_status_payload(
        config,
        entries,
        source_repo=source_repo,
        dest_dir=dest_dir,
        indexes=indexes,
        global_overlays_dir=global_overlays_dir,
        workspace_overlays_dir=workspace_overlays_dir,
        upstream_ref=upstream_ref,
    )
    payload = {
        **status,
        "divisions": divisions,
        "totalCatalogAgents": len(records),
        "profiles": config.get("profiles", {}),
        "packs": load_packs(source_repo),
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Sync selected msitarzewski/agency-agents roles into native Antigravity subagents."
    )
    parser.add_argument(
        "--list",
        nargs="?",
        const="divisions",
        choices=["divisions", "agents", "packs"],
        metavar="divisions|agents|packs",
        help="List available divisions (default), all agents, or packs/runbooks without syncing.",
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
        default=None,
        metavar="PROFILE",
        help="Tool profile defined in agents.json (e.g. readonly, audit, full) for --add or selection flags.",
    )
    parser.add_argument(
        "--set-profile",
        nargs=2,
        action="append",
        metavar=("ID", "PROFILE"),
        help="Set the profile for an active agent (repeatable). Refuses to overwrite explicit 'tools' without --force-profile.",
    )
    parser.add_argument(
        "--force-profile",
        action="store_true",
        help="Allow --profile / --set-profile to replace an entry's explicit 'tools' list.",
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
        "--pack",
        action="append",
        metavar="SLUG",
        help="Select all agents in a curated pack or upstream runbook (repeatable or comma-separated).",
    )
    parser.add_argument(
        "--runbook",
        action="append",
        metavar="SLUG",
        help="Alias for --pack.",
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
        help="Select agents matching *.md stems in an OpenCode agents directory.",
    )
    parser.add_argument(
        "--scope",
        choices=["user", "project"],
        default="user",
        help="Target scope: 'user' writes to plugin agents/ dir; 'project' writes to <project-dir>/.agents/agents/.",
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
        "--diff",
        action="store_true",
        help="Show unified diffs between installed agents and current upstream renders.",
    )
    parser.add_argument(
        "--status",
        action="store_true",
        help="Inspect installed agent status (ok / outdated / modified / missing-file) and context budget.",
    )
    parser.add_argument(
        "--check-update",
        action="store_true",
        help="Check if upstream catalog has updates without mutating source_repo.",
    )
    parser.add_argument(
        "--recommend",
        nargs="?",
        const=".",
        default=None,
        metavar="DIR",
        help="Inspect a workspace directory and recommend matching catalog agents.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit machine-readable JSON for --list, --status, --diff, --check-update, or --recommend.",
    )
    parser.add_argument(
        "--state-json",
        action="store_true",
        help="Emit full structured state JSON (active status, divisions, packs, profiles, context budget).",
    )
    parser.add_argument(
        "--catalog-json",
        action="store_true",
        help="Emit full catalog JSON with metadata, compatibility flags, and resolved tools.",
    )
    parser.add_argument(
        "--compact",
        action="store_true",
        help="Trim fake persistent-memory boilerplate and collapse oversized tutorial code blocks.",
    )
    parser.add_argument(
        "--no-adapter",
        action="store_true",
        help="Omit the concise Antigravity Runtime Notes section from rendered agents.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Overwrite locally hand-edited agent files during sync.",
    )
    parser.add_argument(
        "--prune-unmanaged-stems",
        action="store_true",
        help="Opt-in: in project/--path scope, also prune unmarked .md files whose stem matches an upstream agent.",
    )
    parser.add_argument(
        "--ref",
        default=None,
        metavar="REF",
        help="Pin upstream git branch, tag, or commit SHA (overrides upstream_ref in agents.json).",
    )
    parser.add_argument(
        "--clean-skills",
        action="store_true",
        help="Opt-in: delete skills in skills_dir matching synced agents by agency-<name_slug> or <stem>.",
    )
    parser.add_argument(
        "--clean-all-agency-skills",
        action="store_true",
        help="Opt-in: delete all skills in skills_dir whose frontmatter name starts with 'agency-'.",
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
    return parser


def _execute_main(args: argparse.Namespace) -> int:
    config_path = Path(args.config).expanduser().resolve() if args.config else CONFIG_PATH.resolve()
    is_default_config = config_path == CONFIG_PATH.resolve()
    config = load_config(config_path)

    project_root: Path | None = None
    workspace_overlays_dir: Path | None = None
    if args.scope == "project":
        project_root = Path(args.project_dir).expanduser().resolve() if args.project_dir else Path.cwd().resolve()
        workspace_overlays_dir = project_root / PROJECT_OVERLAYS_REL
        proj_manifest = project_root / PROJECT_MANIFEST_REL
        if proj_manifest.is_file():
            config = merge_project_config(config, load_config(proj_manifest))

    profiles = config.get("profiles", {})
    if args.profile is not None and args.profile not in profiles:
        valid = ", ".join(sorted(profiles.keys()))
        print(
            f"Error: profile '{args.profile}' not defined in {config_path} (valid: {valid})",
            file=sys.stderr,
        )
        return 1

    source_repo_raw = args.source_repo if args.source_repo else config.get("source_repo", "~/.agency-agents")
    source_repo = Path(source_repo_raw).expanduser().resolve()
    repo_url = str(config.get("source_repo_url", UPSTREAM_REPO_URL))
    upstream_ref = str(args.ref or config.get("upstream_ref") or UPSTREAM_DEFAULT_REF)
    configured_archive_url = config.get("source_archive_url")
    archive_url = (
        str(configured_archive_url)
        if configured_archive_url and not args.ref
        else build_archive_url(repo_url, upstream_ref)
    )

    if args.check_update:
        result = check_upstream_update(
            source_repo,
            repo_url=repo_url,
            archive_url=archive_url,
            ref=upstream_ref,
        )
        if args.json:
            print(json.dumps(result, indent=2, ensure_ascii=False))
        else:
            status_str = (
                "update available"
                if result.get("updateAvailable") is True
                else "up to date"
                if result.get("updateAvailable") is False
                else "unknown"
            )
            detail = result.get("error") or result.get("reason") or ""
            suffix = f" ({detail})" if detail else ""
            print(f"Upstream ({result.get('source')}, ref={upstream_ref}): {status_str}{suffix}")
        return 0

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
            update_source_repo(
                source_repo,
                repo_url=repo_url,
                archive_url=archive_url,
                ref=args.ref,
            )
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
        bootstrap_source_repo(
            source_repo,
            repo_url=repo_url,
            archive_url=archive_url,
            ref=upstream_ref,
        )

    divisions, records = discover_catalog(source_repo)
    indexes = build_catalog_indexes(records)

    if args.path:
        dest_dir = Path(args.path).expanduser().resolve()
        is_global_target = False
        save_target_config = False
    elif args.scope == "project":
        assert project_root is not None
        dest_dir = project_root / ".agents" / "agents"
        is_global_target = False
        save_target_config = False
    elif not is_default_config:
        dest_dir = config_path.parent / "agents"
        is_global_target = False
        save_target_config = not args.no_save
    else:
        dest_dir = PLUGIN_DIR / "agents"
        is_global_target = True
        save_target_config = not args.no_save

    global_overlays_dir = GLOBAL_OVERLAYS_DIR if is_default_config else (config_path.parent / "overlays")

    if args.catalog_json:
        return cmd_list("agents", divisions, records, profiles, source_repo, as_json=True)

    if args.state_json:
        return _emit_state_json(
            config,
            divisions,
            records,
            indexes,
            source_repo=source_repo,
            dest_dir=dest_dir,
            global_overlays_dir=global_overlays_dir,
            workspace_overlays_dir=workspace_overlays_dir,
            upstream_ref=upstream_ref,
        )

    if args.recommend is not None:
        rec_dir = Path(args.recommend).expanduser().resolve()
        active_rels = {normalize_rel_source(e["source"]).lower() for e in config.get("agents", [])}
        rec_payload = recommend_agents(rec_dir, records, active_rels)
        if args.json:
            print(json.dumps(rec_payload, indent=2, ensure_ascii=False))
        else:
            sigs = ", ".join(rec_payload["signals"]) or "none detected"
            print(f"Detected stack in {rec_dir}: {sigs}")
            for item in rec_payload["items"]:
                mark = "[active]" if item["isActive"] else "[new]   "
                print(f"  {mark} {item['stem']:<44} score={item['score']} ({'; '.join(item['reasons'])})")
        return 0

    if args.list is not None:
        return cmd_list(args.list, divisions, records, profiles, source_repo, as_json=args.json)

    if args.status or (args.diff and not any([args.add, args.remove, args.all, args.division, args.agent, args.pack, args.runbook, args.agents_file, args.set_profile])):
        status_payload = _build_status_payload(
            config,
            config.get("agents", []),
            source_repo=source_repo,
            dest_dir=dest_dir,
            indexes=indexes,
            global_overlays_dir=global_overlays_dir,
            workspace_overlays_dir=workspace_overlays_dir,
            upstream_ref=upstream_ref,
        )
        if args.json:
            print(json.dumps(status_payload, indent=2, ensure_ascii=False))
        elif args.diff:
            any_diff = False
            for item in status_payload["agents"]:
                if item.get("diff"):
                    any_diff = True
                    print(item["diff"], end="")
            if not any_diff:
                print("No differences.")
        else:
            print(f"Status ({dest_dir}):")
            for item in status_payload["agents"]:
                tag = item["status"]
                ov = " +overlay" if item.get("hasOverlay") else ""
                print(f"  [{tag:<14}] {item.get('id', item['source']):<44}{ov}")
            _print_context_budget_warning(status_payload["contextBudget"])
        return 0

    entries, mutated = build_selected_entries(args, config, divisions, records, indexes, source_repo)

    if (args.add or args.remove or args.set_profile) and not save_target_config and not args.no_save and args.scope == "project":
        print(
            "Warning: --add/--remove/--set-profile with --scope project does not modify global agents.json.",
            file=sys.stderr,
        )

    include_adapter: bool | None = False if args.no_adapter else None
    planned, skill_match_names = plan_sync(
        config,
        entries,
        source_repo=source_repo,
        indexes=indexes,
        include_adapter=include_adapter,
        compact_override=bool(args.compact),
        global_overlays_dir=global_overlays_dir,
        workspace_overlays_dir=workspace_overlays_dir,
        upstream_ref=upstream_ref,
    )

    if mutated and save_target_config:
        if args.dry_run:
            print(f"[dry-run] would update {config_path} ({len(entries)} agents)")
        else:
            updated_config = dict(config)
            updated_config["agents"] = entries
            save_config(config_path, updated_config)
            print(f"updated: {config_path}")

    rc = apply_sync(
        config,
        planned,
        skill_match_names,
        dest_dir=dest_dir,
        indexes=indexes,
        dry_run=args.dry_run,
        clean_skills=args.clean_skills,
        clean_all_agency=args.clean_all_agency_skills,
        prune_unmanaged=is_global_target,
        prune_unmanaged_stems=args.prune_unmanaged_stems,
        force=args.force,
        show_diff=args.diff,
    )

    by_rel = indexes["by_rel"]
    budget_pairs = []
    for entry in entries:
        rec = by_rel.get(normalize_rel_source(entry["source"]).lower())
        if rec:
            budget_pairs.append((rec.description, rec.token_estimate))
    budget = compute_context_budget(budget_pairs)
    _print_context_budget_warning(budget)
    return rc


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    config_path = Path(args.config).expanduser().resolve() if args.config else CONFIG_PATH.resolve()
    is_read_only = bool(
        args.dry_run
        or args.list is not None
        or args.status
        or args.check_update
        or args.recommend is not None
        or args.state_json
        or args.catalog_json
        or (
            args.diff
            and not any(
                [
                    args.add,
                    args.remove,
                    args.all,
                    args.division,
                    args.agent,
                    args.pack,
                    args.runbook,
                    args.agents_file,
                    args.set_profile,
                ]
            )
        )
    )

    try:
        if is_read_only:
            return _execute_main(args)
        lock_path = config_path.parent / LOCK_FILE_NAME
        with file_lock(lock_path):
            return _execute_main(args)
    except (ValueError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
