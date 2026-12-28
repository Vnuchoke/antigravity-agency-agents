# Contributor & Agent Guidelines

This root `AGENTS.md` is for contributors and coding agents working inside this
repository. It is ignored by Antigravity for end users (end-user plugin rules
live under `rules/`).

## Before Making Changes

- Run `git pull --ff-only` before editing so this clone stays in sync with
  `origin/main` and any secondary clones on other machines or environments.

## Build & Verification

- After editing anything under `src/`, `hooks.json`, or `scripts/build.mjs`:
  ```bash
  npm run typecheck
  npm test
  npm run build
  ```
  `npm run typecheck` validates both `tsconfig.server.json` (Node, no DOM) and
  `tsconfig.ui.json` (DOM, no Node). `npm test` runs both backend
  (`tests/ts/*.test.ts`) and UI (`tests/ui/*.test.ts`) suites via `node --test`.
  Always commit the regenerated `dist/server.mjs`, `dist/app.html`, and
  `dist/usage-hook.mjs` bundles — CI enforces `git diff --exit-code -- dist/`.
  Prebuilt `dist/` artifacts are tracked so the plugin works immediately after
  `git clone`, ZIP extraction, or `agy plugin install`.
- Verify the sync CLI and integrity tests:
  ```bash
  python -m py_compile sync.py
  python -m unittest discover -s tests -v
  ```
  Keep `sync.sh` executable (`chmod +x sync.sh`) with LF line endings and valid
  shell syntax (`bash -n sync.sh` on Linux/WSL), and keep `sync.ps1` valid
  PowerShell syntax with LF line endings.
- Validate the plugin manifest and components before committing:
  ```bash
  agy plugin validate .
  ```
  Note: `agy plugin validate --strict` emits an expected non-fatal warning for
  this root `AGENTS.md` contributor file (zero errors).

## Cross-OS Workflow (Windows & WSL)

- Keep separate `node_modules` directories per OS. Never run `npm` or `node`
  builds from WSL against a Windows mount (`/mnt/c/...`), because native
  `esbuild` binaries are platform-specific.
- Keep LF line endings as enforced by `.gitattributes`.
- After `git push`, fast-forward (`git pull --ff-only`) any secondary clone
  (for example, the mirrored copy in Windows or WSL). No rebuild is needed on
  the pulled side because `dist/` is committed — restart the plugin's MCP
  server or reopen the **Agency Agents** side panel to pick up changes.

## Commits

- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, etc.),
  imperative mood, no trailing period, subject ≤ 72 characters.
- Do not add AI attribution or `Co-authored-by` trailers for AI agents.
