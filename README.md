# Agency Agents for Antigravity

**Language:** **English** · [Русский](README.ru.md)

An Antigravity plugin that packages curated roles from [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) as **native Antigravity subagents** (`agents/*.md`) — avoiding the context bloat of installing all 284 roles as skills — with a zero-dependency cross-platform sync CLI and the `/agency-sync` slash command.

## Features

- **Agency Agents side panel (`aux_pane` MCP App):**
  - Browse all active subagents with quick `audit` / `full` profile toggling
  - Search and filter all 18 divisions and 284 catalog roles, with 1-click **Add** / **Remove**
  - **Sync** (`↻`) and **Update** (`↓`) upstream catalog right from the header (or **Fetch Catalog** when offline)
  - **Attach to chat** (`+ Attach`) to drop a subagent pill onto your next message, and **Open** (`📄`) to preview its generated `.md` prompt
  - Follows Antigravity's light/dark theme tokens and auto-selects English or Russian UI based on host locale
- **Native Antigravity subagents (not 284 skills):** Only short `name` and `description` entries are exposed to the main agent; full prompts load inside the delegated subagent context.
- **10 curated starter roles ready out of the box:** Pre-synced engineering, security, and testing roles are committed in `agents/`, so the plugin works immediately without cloning upstream.
- **`/agency-sync` slash command:** List divisions/agents, add or remove roles, preview changes, and pull updates right from any chat.
- **Cross-platform zero-dependency CLI:** `sync.py` (Python 3.11+ stdlib only) wrapped by `sync.sh` (macOS / Linux) and `sync.ps1` (Windows PowerShell 5.1+); prefers `mise` when installed and falls back cleanly to system Python.
- **Smart tool profiles & auto-mapping:** Supports `audit` / `full` profiles, explicit `tools` lists, Claude-to-Antigravity tool mapping from upstream frontmatter, and role-based heuristics.
- **Safe project-scoped sync:** `--scope project` and `--path` write provenance markers and prune only stale agency-managed files, leaving your custom `.agents/agents/*.md` untouched.
- **Atomic config updates:** `agents.json` is written only after every selected entry passes validation (existence, ID validity, built-in collision, and duplicate checks).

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

Because the 10 starter subagents are committed in `agents/`, you can download the repository archive (**Code → Download ZIP**) from GitHub and extract it into:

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

Antigravity automatically discovers global plugins. If newly installed or synced subagents do not appear immediately in the UI cache, reload or restart the Antigravity App.

> **No manual upstream clone required:** The 10 starter subagents work 100% offline immediately. When you run `--list`, `--add`, or `--update`, `sync.py` automatically fetches only `divisions.json` and the 18 division folders (~4 MB instead of ~70 MB with `integrations/`) into `~/.agency-agents` via sparse `git clone` — or falls back to downloading the GitHub ZIP archive with Python stdlib if `git` is not installed. Pass `--no-fetch` to stay strictly offline.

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

Subagent filenames and frontmatter `name` values use the exact division-prefixed source file stem without any `agency-` prefix. Collisions with Antigravity built-ins (`self`, `research`, `browser`, `image-generator`) are rejected.

## Usage

### Side panel (`Agency Agents`)

1. Open any conversation in the Antigravity App.
2. Click **`+`** in the right-hand side panel and select **Agency Agents**.
3. Use the **Active** tab to toggle `audit`/`full` profiles, attach a subagent to your next message, preview its `.md` file, or remove it.
4. Use the **Catalog** tab to search/filter all 18 divisions (or fetch the ~4 MB catalog on first use) and add roles in one click.

### Slash command (`/agency-sync`)

Invoke `/agency-sync` directly in any conversation:

```text
/agency-sync
/agency-sync list divisions
/agency-sync list agents
/agency-sync add engineering-frontend-developer --profile full
/agency-sync remove engineering-technical-writer
/agency-sync dry-run --division security
```

### Sync CLI (`sync.sh` / `sync.ps1`)

Run commands from the plugin directory using `./sync.sh` (macOS / Linux) or `.\sync.ps1` (Windows PowerShell):

```bash
# macOS / Linux
cd ~/.gemini/config/plugins/agency-agents
./sync.sh --update
./sync.sh --dry-run
./sync.sh --list divisions
./sync.sh --list agents
./sync.sh --add engineering/engineering-frontend-developer.md --profile full
./sync.sh --remove engineering-frontend-developer
```

```powershell
# Windows (PowerShell)
Set-Location "$env:USERPROFILE\.gemini\config\plugins\agency-agents"
.\sync.ps1 --update
.\sync.ps1 --dry-run
.\sync.ps1 --list divisions
.\sync.ps1 --list agents
.\sync.ps1 --add engineering/engineering-frontend-developer.md --profile full
.\sync.ps1 --remove engineering-frontend-developer
```

Selection flags (`--division`, `--agent`, `--agents-file`, `--all`, `--sync-from-opencode`) compose as a union. When targeting the default `user` scope without `--path`, `--no-save`, or `--dry-run`, the selection is persisted to `agents.json` after validation succeeds.

### CLI Reference

| Flag | Description |
| --- | --- |
| *(no selection flags)* | Sync `agents.json` into `agents/<stem>.md` and prune stale `.md` files. |
| `--list [divisions\|agents]` | List available divisions (default) or all agents from `source_repo`. |
| `--add ID_OR_PATH` | Add agent(s) by path, stem, slug, or legacy `agency-<slug>` (repeatable or CSV). |
| `--remove ID_OR_PATH` | Remove agent(s) by path, stem, slug, or legacy `agency-<slug>` (repeatable or CSV). |
| `--profile {audit,full}` | Assign a tool profile with `--add` or selection flags (omit to auto-resolve). |
| `--division DIV` | Select all agents in division(s) (repeatable or CSV). |
| `--agent ID_OR_PATH` | Select specific agent(s) (repeatable or CSV). |
| `--agents-file PATH` | Select agents from a text file (`#` comments, CSV) or JSON file (`list` or `{"agents": [...]}`). |
| `--all` | Select all agents across all divisions in `source_repo`. |
| `--sync-from-opencode [DIR]` | Select agents matching `*.md` stems in an OpenCode agents directory. |
| `--scope {user,project}` | `user` (default) writes to plugin `agents/`; `project` writes to `<project-dir>/.agents/agents/` without modifying `agents.json` or pruning custom files. |
| `--project-dir DIR` | Project root used with `--scope project` (default: current directory). |
| `--path DIR` | Custom destination directory (never modifies `agents.json` or prunes custom files). |
| `--config PATH` | Use an alternate `agents.json` config file. |
| `--source-repo DIR` | Override `source_repo` from `agents.json`. |
| `--update` | Refresh `source_repo` from upstream before listing or syncing (or fetch it if missing). |
| `--no-fetch` | Do not automatically clone or download `source_repo` when missing. |
| `--no-save` | Do not persist selection or `--add`/`--remove` changes to `agents.json`. |
| `--dry-run` | Preview planned changes without modifying disk. |
| `--clean-skills` | Opt-in: delete duplicate skills in `skills_dir` matching synced agents. |
| `--clean-all-agency-skills` | Opt-in: delete all skills in `skills_dir` whose frontmatter `name` starts with `agency-`. |

## Tool Profiles & Auto-Mapping

- **`audit`**: `read_file`, `run_command`, `manage_task`, `search_web`, `send_message` (inspection-oriented; note `run_command` still runs inside the workspace sandbox rather than strict read-only).
- **`full`**: `read_file`, `edit_file`, `write_file`, `run_command`, `manage_task`, `search_web`, `send_message`.

Resolution order:
1. Explicit `"tools"` list in the agent's `agents.json` entry.
2. Explicit `"profile"` (`audit` or `full`).
3. Mapped upstream frontmatter `tools:` (`Read`/`Glob`/`Grep`/`LS` → `read_file`, `Edit`/`MultiEdit` → `edit_file`, `Write` → `write_file`, `Bash` → `run_command` + `manage_task`, `WebSearch`/`WebFetch` → `search_web`, always + `send_message`).
4. Division/role heuristic (`audit` for `academic`/`research` or stems containing `audit`, `auditor`, `review`, `reviewer`, `architect`, or `security-audit`; `full` otherwise).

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
npm run build
python -m py_compile sync.py
python -m unittest discover -s tests -v
```

`scripts/build.mjs` bundles:

- `src/server.ts` → `dist/server.mjs` (Node.js ESM MCP server)
- `src/ui/app.ts` + `src/ui/styles.css` + `src/ui/index.html` → `dist/app.html` (single self-contained HTML document for the MCP App iframe CSP)

`tests/test_sync.py` validates frontmatter parsing, identifier resolution, tool mapping, empty tool rendering, built-in collision guards, atomic config preservation on failure, safe project pruning, auto-fetch/ZIP extraction, MCP bundle integrity, and repository/manifest integrity.

## Credits & License

- Role prompts in `agents/` are synced from [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) (MIT License, Copyright (c) 2025 AgentLand Contributors).
- This plugin, sync CLI, tests, and documentation are licensed under the [MIT License](LICENSE).
