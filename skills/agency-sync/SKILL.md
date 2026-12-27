---
name: agency-sync
description: >-
  Manage curated Agency Agents subagents synced from msitarzewski/agency-agents
  via the agency-agents plugin. Use when the user invokes /agency-sync or asks
  to list divisions/agents, add, remove, update, or sync Agency Agents roles.
---

# Sync Agency Agents (`/agency-sync`)

Manage native Antigravity subagents packaged by the `agency-agents` plugin using
its cross-platform sync CLI (`sync.ps1` on Windows, `sync.sh` or `python3 sync.py`
on macOS/Linux).

> **Visual UI:** Users can also manage roles from the right-hand **Agency Agents**
> side panel (`+` → **Agency Agents**, or by calling `agency-agents_manager/open_agency_agents`).

## 1. Locate the plugin directory

Check in order:

1. Global install:
   - **Windows:** `$env:USERPROFILE\.gemini\config\plugins\agency-agents`
   - **macOS / Linux:** `~/.gemini/config/plugins/agency-agents`
2. Workspace install (if present): `.agents/plugins/agency-agents`

## 2. Choose the command

| User intent / `/agency-sync` input | Flags to pass |
| --- | --- |
| `/agency-sync` or `update` (refresh catalog + resync configured roles) | `--update` |
| `list` or `list divisions` | `--list divisions` |
| `list agents` | `--list agents` |
| `add <id> [--profile audit\|full]` | `--add <id>` (plus `--profile <p>` if specified) |
| `remove <id>` | `--remove <id>` |
| `division <div...>` | `--division <div...>` (preview with `--dry-run` first) |
| `dry-run [flags]` | `--dry-run` plus the requested flags |
| `project [dir] [flags]` | `--scope project` (plus `--project-dir <dir>` if given) |

Invoke the wrapper from the plugin directory:

- **Windows (PowerShell):** `.\sync.ps1 <flags>`
- **macOS / Linux (`bash`):** `./sync.sh <flags>` (or `python3 sync.py <flags>`)

## 3. Guardrails

- **Automatic lightweight catalog fetch:** If `~/.agency-agents` is not yet
  present, `sync` automatically downloads only `divisions.json` and the 18
  division directories (~4 MB instead of 70 MB) via sparse `git clone`, falling
  back to GitHub ZIP download if `git` is unavailable. Pass `--no-fetch` for
  strict offline mode; the 10 pre-bundled starter agents always work offline.
- **Preview bulk or destructive changes:** Always run `--dry-run` first for
  `--all`, `--division`, `--clean-skills`, or `--clean-all-agency-skills`, and
  wait for user confirmation before applying.
- **Never clean skills unprompted:** Do NOT pass `--clean-skills` or
  `--clean-all-agency-skills` unless the user explicitly requested skill cleanup.
- **Keep project agents safe:** When syncing into a repository, prefer
  `--scope project` so unrelated custom agents in `.agents/agents/` are preserved.

## 4. Reply concisely

Report which roles were listed, added, updated, or removed, include the sync
summary line, and note that newly generated or removed subagents take effect on
the next conversation or after reloading Customizations.
