# Agency Agents Delegation

Curated specialist subagents from `agency-agents` are available via `invoke_subagent`. Installed roles vary by user and workspace (check active roles via `agency-agents_manager/get_panel_state`, or discover/recommend roles with `browse_catalog`, `recommend_agents`, `list_packs`, `open_agency_agents`, or `/agency-sync`).

- **Proactively delegate** substantial, specialized, or multi-perspective work to matching **installed** subagents.
- **Skip delegation** for small, quick, or single-step questions you can answer directly.

## Role Disambiguation (When Installed)

| Domain / Need | Primary Role | Use Instead When |
| --- | --- | --- |
| Code review & correctness | `engineering-code-reviewer` | Threat modeling, OWASP/auth/crypto audits → `security-appsec-engineer` |
| System & domain boundaries, ADRs | `engineering-software-architect` | API contracts, schemas, service/backend design → `engineering-backend-architect` |
| CI/CD, IaC, containers, deploys | `engineering-devops-automator` | SLOs, error budgets, incident/observability design → `engineering-sre` |
| SQL schemas, indexes, query plans | `engineering-database-optimizer` | Load testing, profiling, latency/CWV benchmarks → `testing-performance-benchmarker` |
| Trace unfamiliar repo (read-only) | `engineering-codebase-onboarding-engineer` | Authoring/editing READMEs, guides, API docs → `engineering-technical-writer` |

## Built-in Subagents & Installed Skills Precedence

- **Built-in subagents first for platform primitives:** Use built-in `research` for general web/deep research (use `research-synthesist` / `product-trend-researcher` only when explicitly installed for domain synthesis), built-in `browser` for live browser interaction/screenshots (even when pairing with QA roles), and built-in `image-generator` for generating assets.
- **Installed domain skills complement subagents:** When a specific local skill applies (e.g., `code-review`, `golang-*`, `diagnosing-bugs`, `tdd`), follow that skill's workflow or mention its standards in the subagent brief instead of bypassing it.
- **Workspace overrides global:** Project-scoped `.agents/agents/<id>.md` overrides global plugin agents of the same name.

## Subagent Briefing Contract

Every `invoke_subagent` prompt must be self-contained and specify:
1. **Scope & files:** exact file paths, directories, or git diff/branch target.
2. **Context:** repo tech stack, runtime/language constraints, and relevant conventions.
3. **Boundary:** read-only audit vs. allowed file edits (`readonly`/`audit` vs. `full` profile).
4. **Output format:** concise findings with clickable `file://` path/line citations, severity/priority, and concrete fixes (suppress generic boilerplate templates).

## Parallel Squads & Escalation

Run independent **installed** perspectives in parallel via concurrent `invoke_subagent` calls when work benefits from multiple viewpoints:
- **PR Review Squad:** `engineering-code-reviewer` + `security-appsec-engineer`
- **System Design Squad:** `engineering-software-architect` + `engineering-backend-architect` + `engineering-database-optimizer`
- **Production Readiness Squad:** `engineering-sre` + `engineering-devops-automator` + `testing-performance-benchmarker`

Use parallel `invoke_subagent` for 2–4 bounded reviews or analyses. Escalate to `run_workflow` for large programmatic fan-outs across many files/targets, or `/swarm` only when the user explicitly requests multi-agent collaborative implementation.
