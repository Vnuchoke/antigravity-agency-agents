# Agency Agents for Antigravity

**Language:** **English** · [Русский](README.ru.md)

An Antigravity plugin that packages curated roles from [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) as **native Antigravity subagents** (`agents/*.md`) — avoiding the context bloat of installing 284+ roles as skills — with an interactive MCP App (`aux_pane` + `global` views), model-visible discovery tools/resources/prompts, privacy-first local usage insights, a zero-dependency cross-platform sync CLI, and `/agency-sync`.

## Features

- **Agency Agents MCP App (`aux_pane` side panel + `global` full-page view):**
  - **Active tab:** search, filter by division/profile, sort (`name`/`division`/`size`/`usage`), toggle `readonly`/`audit`/`full` profiles or open the **Tool & Config Editor**, **Preview Drawer** (overview, compatibility warnings, Markdown prompt, **Overlay Editor**, and upstream diff), **+ Attach** (single role or multi-select **Attach Squad**), **Run in New Chat**, **Copy Prompt**, 6-second **Undo Toast**, and local usage badges (`Used N×`, `Unused 30d`)
  - **Catalog tab:** search across names, divisions, descriptions, bodies, and services across 18 divisions and 284+ roles, filter by `Hide active`/`Only active`/`Favorites ★`, bulk-select install/remove, division color accents, `emoji`/`vibe`, and smooth incremental scrolling
  - **Packs & Recommended tab:** **Suggested for this repo** workspace stack recommender + 1-click **Squad Packs** (5 built-in compact squads + 4 upstream NEXUS `strategy/runbooks.json` runbooks)
  - **Header controls:** live **Context Budget Meter** (warns above 15 active roles or ~3,000 description tokens), **Global / Workspace scope switcher** (with `.agents/agency-agents.json` init), **Upstream Diff Preview** modal before updating, and persisted **EN | RU** locale toggle + Antigravity light/dark theme tokens
- **Native Antigravity subagents (not 284+ skills):** Only short `name` and `description` entries are exposed to the main agent; full prompts load inside the delegated subagent context with `disallowedTools`, `skills`, and an optional concise **Antigravity Runtime Notes** adapter.
- **Model-visible MCP surface:** Read-only discovery tools (`open_agency_agents`, `get_panel_state`, `browse_catalog`, `get_agent_details`, `recommend_agents`, `list_packs`), MCP Resources (`agency://agents/*`, `agency://catalog/*`, `agency://packs`), and MCP Prompts (`pr-review-squad`, `security-audit`, `architecture-adr`, `onboard-codebase`).
- **10 curated starter roles ready out of the box:** Pre-synced engineering, security, and testing roles are committed in `agents/`, so the plugin works immediately without cloning upstream.
- **Surviving prompt overlays & per-project manifests:** Customize any role via `overlays/_global.md` or `overlays/<id>.md` (merged under `## Local Project Conventions` across `--update`), and share repo-specific rosters via `.agents/agency-agents.json` (with `"extends": "global"`).
- **Privacy-first local usage telemetry (`hooks.json`):** A lightweight `PostToolUse` hook (`dist/usage-hook.mjs`) records local `invoke_subagent` counts, timestamps, and co-occurrence pairings under `${PLUGIN_DATA}` (fallback `.data/`) — zero network calls, zero PII.
- **Drift & local-edit protection + cross-platform CLI:** `sync.py` (Python 3.11+ stdlib only) wrapped by `sync.sh` (macOS/Linux) and `sync.ps1` (Windows PowerShell 5.1+) with atomic writes, advisory file locking, SHA-256 provenance markers, `--status`/`--diff`/`--check-update`, `--compact`, `--ref` pinning, and ETag caching.

## Installation

### Recommended: Antigravity CLI

Install directly from GitHub in one command (works across macOS, Linux, and Windows):

```bash
agy plugin install https://github.com/Vnuchoke/antigravity-agency-agents
```

Or inside an interactive `agy` session:

```text
/plugin install https://github.com/Vnuchoke/antigravity-agency-agents
```

Manage the plugin with `agy plugin list`, `agy plugin enable agency-agents`, `agy plugin disable agency-agents`, or `agy plugin uninstall agency-agents`.

### Alternative methods

#### Manual `git clone`

```bash
# macOS / Linux
git clone https://github.com/Vnuchoke/antigravity-agency-agents.git ~/.gemini/config/plugins/agency-agents
```

```powershell
# Windows (PowerShell)
git clone https://github.com/Vnuchoke/antigravity-agency-agents.git "$env:USERPROFILE\.gemini\config\plugins\agency-agents"
```

#### Download ZIP (no `git` or Python required for starter roles)

Because the 10 starter subagents and prebuilt `dist/` bundles are committed, you can download the repository archive (**Code → Download ZIP**) from GitHub and extract it into:

- **macOS / Linux:** `~/.gemini/config/plugins/agency-agents`
- **Windows:** `%USERPROFILE%\.gemini\config\plugins\agency-agents`

#### Workspace-level (single project)

Place the folder (or add it as a git submodule) at `.agents/plugins/agency-agents/` in the root of your repository so it activates only for that workspace.

#### Custom directory via `plugins.json`

Clone the repo anywhere on disk (for example `~/dev/antigravity-agency-agents`) and reference it in `~/.gemini/config/plugins.json` (global) or `.agents/plugins.json` (workspace):

```json
{
  "entries": [
    {
      "path": "~/dev",
      "include_only": ["antigravity-agency-agents"]
    }
  ]
}
```

Antigravity automatically discovers global plugins. If newly installed or synced subagents do not appear immediately in the UI cache, reload Customizations or restart the Antigravity App.

> **No manual upstream clone required:** The 10 starter subagents work 100% offline immediately. When you run `--list`, `--add`, `--pack`, or `--update`, `sync.py` automatically fetches `divisions.json`, `tools.json`, `strategy/`, and the 18 division folders (~4.2 MB instead of ~70 MB with `integrations/`) into `~/.agency-agents` via sparse `git clone` — or falls back to downloading the GitHub ZIP archive with Python stdlib (with ETag/`If-None-Match` caching and retry/backoff) if `git` is unavailable. Standard proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`) are honored by `git` and Python `urllib`; pass `--no-fetch` for strict offline mode, or customize `source_repo_url` / `source_archive_url` / `upstream_ref` in `agents.json` for mirrors or pinned revisions.

## Default Starter Set (10 Roles)

| Subagent ID | Source | Profile |
| --- | --- | --- |
| `engineering-code-reviewer` | `engineering/engineering-code-reviewer.md` | `audit` |
| `engineering-codebase-onboarding-engineer` | `engineering/engineering-codebase-onboarding-engineer.md` | `audit` |
| `engineering-software-architect` | `engineering/engineering-software-architect.md` | `audit` |
| `security-appsec-engineer` | `security/security-appsec-engineer.md` | `audit` |
| `engineering-backend-architect` | `engineering/engineering-backend-architect.md` | `full` |
| `engineering-database-optimizer` | `engineering/engineering-database-optimizer.md` | `full` |
| `engineering-devops-automator` | `engineering/engineering-devops-automator.md` | `full` |
| `engineering-sre` | `engineering/engineering-sre.md` | `full` |
| `engineering-technical-writer` | `engineering/engineering-technical-writer.md` | `full` |
| `testing-performance-benchmarker` | `testing/testing-performance-benchmarker.md` | `full` |

Subagent filenames and frontmatter `name` values use the exact source file stem without any `agency-` prefix. Case-insensitive collisions with Antigravity built-ins (`self`, `research`, `browser`, `image-generator`) and unsafe characters/reserved names are rejected.

## Usage

### MCP App Panel (`Agency Agents`)

1. Open **Agency Agents** from the right-hand side panel (`+` → **Agency Agents**) or the full-page sidebar entrypoint.
2. **Active tab:** filter/sort installed roles, click a profile badge or **Tools** to configure `readonly`/`audit`/`full`/`custom` tools/model/compact mode, open the **Preview Drawer** to inspect prompts or edit surviving `overlays/<id>.md`, or select multiple roles for bulk actions and **Attach Squad**.
3. **Catalog tab:** search 284+ roles across all 18 divisions, star favorites, inspect compatibility warnings, and add roles in one click.
4. **Packs tab:** install workspace-recommended roles from **Suggested for this repo** or deploy curated squads and upstream NEXUS runbooks in one click.

### Slash command (`/agency-sync`)

Invoke `/agency-sync` directly in any conversation (read-only queries automatically prefer the plugin's model-visible MCP tools):

```text
/agency-sync
/agency-sync status
/agency-sync recommend
/agency-sync list packs
/agency-sync pack pr-review-squad
/agency-sync add engineering-frontend-developer --profile full
/agency-sync set-profile engineering-code-reviewer readonly
/agency-sync diff
```

### Sync CLI (`sync.sh` / `sync.ps1`)

Run commands from the plugin directory using `./sync.sh` (macOS / Linux) or `.\sync.ps1` (Windows PowerShell):

```bash
# macOS / Linux
cd ~/.gemini/config/plugins/agency-agents
./sync.sh --status
./sync.sh --check-update
./sync.sh --recommend /path/to/repo
./sync.sh --list packs
./sync.sh --pack pr-review-squad --dry-run
./sync.sh --add engineering-frontend-developer --profile full
./sync.sh --set-profile engineering-code-reviewer readonly
./sync.sh --update --diff
```

```powershell
# Windows (PowerShell)
Set-Location "$env:USERPROFILE\.gemini\config\plugins\agency-agents"
.\sync.ps1 --status
.\sync.ps1 --check-update
.\sync.ps1 --recommend .
.\sync.ps1 --list packs
.\sync.ps1 --pack pr-review-squad --dry-run
.\sync.ps1 --add engineering-frontend-developer --profile full
.\sync.ps1 --set-profile engineering-code-reviewer readonly
.\sync.ps1 --update --diff
```

Selection flags (`--division`, `--agent`, `--agents-file`, `--pack`/`--runbook`, `--all`, `--sync-from-opencode`) compose as a union. When targeting the default `user` scope without `--path`, `--no-save`, or `--dry-run`, the selection is persisted atomically to `agents.json` after validation succeeds.

### CLI Reference

| Flag | Description |
| --- | --- |
| *(no selection flags)* | Sync `agents.json` into `agents/<stem>.md` and prune stale managed `.md` files. |
| `--list [divisions\|agents\|packs]` | List divisions (default), all catalog agents, or built-in + upstream runbook packs. |
| `--status` | Show active agents, upstream drift, local hand-edits, overlay status, and context budget. |
| `--diff` | Preview unified diffs of pending `agents/*.md` changes without modifying disk. |
| `--check-update` | Check whether upstream has newer commits/ETag without modifying the local cache. |
| `--recommend [DIR]` | Scan repository stack markers and suggest matching catalog roles. |
| `--add ID_OR_PATH` | Add agent(s) by path, stem, slug, or legacy `agency-<slug>` (repeatable or CSV). |
| `--remove ID_OR_PATH` | Remove agent(s) by path, stem, slug, or legacy `agency-<slug>` (repeatable or CSV). |
| `--set-profile ID PROFILE` | Switch an active agent's profile (`readonly`, `audit`, `full`, or custom config profile). |
| `--force-profile` | Allow `--set-profile` / `--profile` to replace an agent's explicit custom `tools` list. |
| `--profile PROFILE` | Assign a tool profile with `--add` or selection flags (validated dynamically against `profiles`). |
| `--pack SLUG` / `--runbook SLUG` | Select all roles from a built-in squad pack or upstream `strategy/runbooks.json` runbook. |
| `--division DIV` | Select all agents in division(s) (repeatable or CSV). |
| `--agent ID_OR_PATH` | Select specific agent(s) (repeatable or CSV). |
| `--agents-file PATH` | Select agents from a text file (`#` comments, CSV) or JSON file (`list` or `{"agents": [...]}`). |
| `--all` | Select all agents across all divisions in `source_repo`. |
| `--sync-from-opencode [DIR]` | Select agents matching `*.md` stems in an OpenCode agents directory. |
| `--compact` | Trim repetitive boilerplate and verbose tutorial code blocks during rendering. |
| `--no-adapter` | Omit the concise `## Antigravity Runtime Notes` section from generated prompts. |
| `--ref REF` | Pin upstream catalog fetch/update to a specific branch, tag, or commit SHA. |
| `--force` | Overwrite locally hand-edited `agents/*.md` files whose `rendered_sha256` drifted. |
| `--scope {user,project}` | `user` (default) writes to plugin `agents/`; `project` uses `<project-dir>/.agents/agency-agents.json` (supports `"extends": "global"`) and renders to `<project-dir>/.agents/agents/`. |
| `--project-dir DIR` | Project root used with `--scope project` (default: current directory). |
| `--path DIR` | Custom destination directory (never modifies `agents.json` or prunes unmanaged files). |
| `--config PATH` | Use an alternate config file (defaults output to `<config-dir>/agents/`). |
| `--source-repo DIR` | Override `source_repo` from `agents.json`. |
| `--update` | Refresh `source_repo` from upstream before listing or syncing (or fetch it if missing). |
| `--no-fetch` | Do not automatically clone or download `source_repo` when missing. |
| `--no-save` | Do not persist selection or `--add`/`--remove` changes to config. |
| `--dry-run` | Preview planned changes without modifying disk. |
| `--json` | Emit structured JSON for `--list`, `--status`, `--diff`, `--check-update`, and `--recommend`. |
| `--state-json` / `--catalog-json` | Emit machine-readable full panel state or catalog snapshot JSON. |
| `--prune-unmanaged-stems` | Opt-in: allow pruning unmanaged `.md` files whose stem matches an upstream role. |
| `--clean-skills` | Opt-in: delete duplicate skills in `skills_dir` matching synced agents. |
| `--clean-all-agency-skills` | Opt-in: delete all skills in `skills_dir` whose frontmatter `name` starts with `agency-`. |

## Tool Profiles, Frontmatter & Auto-Mapping

- **`readonly`**: `tools: [read_file, search_web, send_message]`, `disallowedTools: [edit_file, write_file, run_command]` (strictly read-only inspection).
- **`audit`**: `tools: [read_file, run_command, manage_task, search_web, send_message]`, `disallowedTools: [edit_file, write_file]` (code review & analysis with sandboxed test/command execution).
- **`full`**: `tools: [read_file, edit_file, write_file, run_command, manage_task, search_web, send_message]`, `disallowedTools: []`.

Per-agent entries in `agents.json` (or `.agents/agency-agents.json`) also support `disallowedTools`, `skills`, `model`, `commandExecutionPolicy`, and `compact`.

Resolution order:
1. Explicit `"tools"` list in the agent's config entry.
2. Explicit `"profile"` (`readonly`, `audit`, `full`, or custom profile defined under `profiles`).
3. Mapped upstream frontmatter `tools:`:
   - `Read` / `Glob` / `Grep` / `LS` / `NotebookRead` → `read_file`
   - `Edit` / `MultiEdit` / `NotebookEdit` → `edit_file`
   - `Write` → `write_file`
   - `Bash` → `run_command`, `manage_task`
   - `WebSearch` / `WebFetch` → `search_web`
   - `Agent` / `Task` → `invoke_subagent`
   - Always includes `send_message`.
4. Division/role heuristic (`audit` for `academic`/`research` or stems containing `audit`, `auditor`, `review`, `reviewer`, or `security-audit`; `full` otherwise — hands-on `architect` roles default to `full` unless explicitly set to `audit`).

## Prompt Overlays & Project Precedence

- **Surviving overlays:** Create `overlays/_global.md` (applies to all roles) or `overlays/<agent-id>.md` (or `.agents/agency-overlays/` in project scope) to inject project-specific conventions under `## Local Project Conventions`. Overlays survive `--update` and can be edited directly in the Preview Drawer.
- **Workspace precedence:** Per Antigravity discovery precedence, project-scoped `.agents/agents/<id>.md` overrides global plugin subagents of the same name.

## MCP Server Surface & Local Telemetry

- **Model + App read-only tools:** `open_agency_agents`, `get_panel_state`, `browse_catalog`, `get_agent_details`, `recommend_agents`, `list_packs`.
- **App-only mutating tools:** `add_agent`, `remove_agent`, `set_agent_profile`, `set_agent_config`, `bulk_update_agents`, `install_pack`, `sync_agents`, `fetch_catalog`, `preview_update_diff`, `save_agent_overlay`, `toggle_favorite`, `set_ui_preferences`, `init_workspace_manifest`.
- **MCP Resources:** `agency://agents/active`, `agency://agents/{id}`, `agency://catalog/divisions`, `agency://catalog/{division}/{stem}`, `agency://packs`.
- **MCP Prompts:** `pr-review-squad`, `security-audit`, `architecture-adr`, `onboard-codebase`.
- **Local telemetry hook (`hooks.json`):** Runs `node dist/usage-hook.mjs` on `PostToolUse` for `invoke_subagent`, storing local counts, `lastUsedAt`, and same-conversation pairings in `${PLUGIN_DATA}/usage.json` (fallback `.data/usage.json`). Fails open silently and never transmits data externally.

## Opt-In Skill Cleanup

By default, `sync.py` **never** deletes anything in `~/.gemini/config/skills/`. To remove duplicate `agency-*` skills explicitly, preview with `--dry-run` first:

```bash
./sync.sh --clean-skills --dry-run
./sync.sh --clean-skills
./sync.sh --clean-all-agency-skills
```

## Development & Testing

```bash
npm ci
npm run typecheck
npm test
npm run build
python -m py_compile sync.py
python -m unittest discover -s tests -v
agy plugin validate .
```

`scripts/build.mjs` bundles:

- `src/server.ts` → `dist/server.mjs` (minified Node.js ESM MCP server)
- `src/usage-hook.ts` → `dist/usage-hook.mjs` (minified `PostToolUse` local usage hook)
- `src/ui/app.ts` + `src/ui/styles.css` + `src/ui/index.html` → `dist/app.html` (single self-contained HTML document for the MCP App iframe CSP)

Test suites:

- `tests/test_sync.py` (Python): frontmatter parsing, ID hardening, `readonly`/`audit`/`full` profiles, `disallowedTools`/`skills`, packs, recommendations, overlays, SHA-256 local-edit protection, atomic writes, ZIP slip/bomb guards, and repo/manifest integrity.
- `tests/ts/*.test.ts` (Node): manager security, mutex serialization, frontmatter/tools parity, recommender, packs, overlays, MCP server integration, and usage hook.
- `tests/ui/*.test.ts` (Node): locale resolution, `toFileUri`, XSS/Markdown sanitization, request-race cancellation, banner precedence, and custom-profile guards.

## Credits & License

- Role prompts in `agents/` and runbooks in `strategy/` are synced from [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) (MIT License, Copyright (c) 2025 AgentLand Contributors).
- This plugin, sync CLI, MCP App, tests, and documentation are licensed under the [MIT License](LICENSE).
