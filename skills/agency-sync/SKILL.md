---
name: agency-sync
description: >-
  Manage curated Agency Agents subagents synced from msitarzewski/agency-agents
  via the agency-agents plugin. Use when the user invokes /agency-sync or asks
  to list divisions/agents/packs, recommend roles for a workspace, inspect
  status/diffs, add, remove, configure profiles/overlays, or sync Agency Agents.
---

# Sync Agency Agents (`/agency-sync`)

Manage native Antigravity subagents packaged by the `agency-agents` plugin via
model-visible MCP discovery tools, the **Agency Agents** side panel
(`agency-agents_manager/open_agency_agents`), and the cross-platform sync CLI
(`sync.ps1` on Windows, `sync.sh` or `python3 sync.py` on macOS/Linux).

## 1. Prefer MCP Tools for Read-Only Discovery

Before shelling out to `sync.ps1` / `sync.sh`, use the plugin's read-only MCP
tools when available (no path guessing, no subprocess overhead):

| User intent | MCP tool to call |
| --- | --- |
| Inspect active roles, context budget, scope, catalog status | `agency-agents_manager/get_panel_state` |
| Search/list divisions or catalog roles | `agency-agents_manager/browse_catalog` |
| Inspect a role's prompt, tools, warnings, or overlay | `agency-agents_manager/get_agent_details` |
| Recommend roles matching the open workspace stack | `agency-agents_manager/recommend_agents` |
| List built-in squad packs & upstream NEXUS runbooks | `agency-agents_manager/list_packs` |
| Open visual manager (`active`, `catalog`, or `packs` tab) | `agency-agents_manager/open_agency_agents` |

Use the CLI below for mutations (`--add`, `--remove`, `--set-profile`,
`--pack`, `--update`), dry-run diffs (`--dry-run`, `--diff`, `--status`,
`--check-update`), project-scoped sync, or when MCP tools are unavailable.

## 2. Locate the Plugin Directory (CLI Fallback & Mutations)

Check in order:

1. Global install:
   - **Windows:** `$env:USERPROFILE\.gemini\config\plugins\agency-agents`
   - **macOS / Linux:** `~/.gemini/config/plugins/agency-agents`
2. Workspace install (if present): `.agents/plugins/agency-agents`

Invoke from the plugin directory:

- **Windows (PowerShell):** `.\sync.ps1 <flags>`
- **macOS / Linux (`bash`):** `./sync.sh <flags>` (or `python3 sync.py <flags>`)

## 3. CLI Command Routing

| User intent / `/agency-sync` input | Flags to pass |
| --- | --- |
| `/agency-sync` or `update` (refresh catalog + resync) | `--update` |
| `status` (drift, local edits, context budget) | `--status` (add `--json` for structured output) |
| `diff` (preview pending file changes) | `--diff` |
| `check-update` (check upstream without mutating cache) | `--check-update` |
| `recommend [dir]` (scan repo stack → suggest roles) | `--recommend [dir]` |
| `list [divisions\|agents\|packs]` | `--list divisions` \| `--list agents` \| `--list packs` |
| `add <id> [--profile readonly\|audit\|full]` | `--add <id>` (plus `--profile <p>` if specified) |
| `remove <id>` | `--remove <id>` |
| `set-profile <id> <profile>` | `--set-profile <id> <profile>` (add `--force-profile` if replacing explicit `tools`) |
| `pack <slug>` / `runbook <slug>` | `--pack <slug>` (alias `--runbook <slug>`; preview with `--dry-run` first) |
| `agent <id...>` / `agents-file <path>` | `--agent <id...>` / `--agents-file <path>` |
| `division <div...>` / `all` | `--division <div...>` / `--all` (preview with `--dry-run` first) |
| `compact` / `no-adapter` | `--compact` (trim boilerplate/tutorial code) / `--no-adapter` |
| `ref <tag\|sha\|branch>` | `--ref <ref>` (pin upstream version) |
| `project [dir] [flags]` | `--scope project` (plus `--project-dir <dir>` if given) |
| `dry-run [flags]` / offline | `--dry-run` / `--no-fetch` |

## 4. Key Architecture Conventions

- **Tool Profiles:**
  - `readonly`: `read_file`, `search_web`, `send_message` with `disallowedTools: [edit_file, write_file, run_command]`.
  - `audit`: inspection + sandbox `run_command` with `disallowedTools: [edit_file, write_file]`.
  - `full`: full workspace editing + command execution.
- **Surviving Prompt Overlays:** Place local instructions in `overlays/_global.md` or `overlays/<agent-id>.md` (or `.agents/agency-overlays/` for project scope). `sync.py` merges them under `## Local Project Conventions` so customizations survive `--update`.
- **Per-Project Manifest & Precedence:** `--scope project` reads/writes `.agents/agency-agents.json` (supporting `"extends": "global"`) and renders to `.agents/agents/`. Per Antigravity discovery precedence, workspace `.agents/agents/<id>.md` overrides global plugin agents of the same name.

## 5. Guardrails

- **Automatic lightweight catalog fetch:** If `~/.agency-agents` is absent, `sync` fetches `divisions.json`, `tools.json`, `strategy/`, and the 18 division folders via sparse `git clone` (or GitHub ZIP fallback). Pass `--no-fetch` for strict offline mode; pre-bundled starter roles always work offline.
- **Preview bulk or destructive changes:** Always run `--dry-run` (or `--diff`) first for `--all`, `--division`, `--pack`, `--clean-skills`, or `--clean-all-agency-skills`, and wait for user confirmation before applying.
- **Protect local edits:** `sync.py` embeds SHA-256 provenance markers and refuses to overwrite hand-edited `agents/*.md` files without `--force`. Never pass `--force` without inspecting `--diff` and getting user confirmation.
- **Never clean skills unprompted:** Do NOT pass `--clean-skills` or `--clean-all-agency-skills` unless the user explicitly requested skill cleanup.
- **Watch the context budget:** Warn when active roles exceed ~15 agents or ~3,000 description tokens; recommend curated packs or project-scoped profiles instead of `--all`.

## 6. Reply Concisely

Report which roles/packs were listed, recommended, added, updated, or removed,
include the sync & context-budget summary line, and note that newly generated or
removed subagents take effect on the next conversation or after reloading
Customizations via [Agency Agents](customization://agency-agents).
