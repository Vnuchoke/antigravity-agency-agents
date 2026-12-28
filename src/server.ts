import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import {
  addAgent,
  browseCatalog,
  fetchCatalog,
  getAgentPreview,
  initWorkspaceManifest,
  installPack,
  listPacks,
  loadPanelState,
  previewUpdateDiff,
  recommendAgents,
  removeAgent,
  saveAgentOverlay,
  setAgentConfig,
  setAgentProfile,
  setUiPreferences,
  syncAgents,
  toggleFavorite,
  bulkUpdateAgents,
} from './manager.ts';

declare const __PLUGIN_VERSION__: string | undefined;

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://agency-agents/app.html';
const APP_HTML_PATH = resolve(__dirname, 'app.html');
const MAX_APP_HTML_BYTES = 10 * 1024 * 1024;
const OPEN_RESULT_FULL_LIMIT = 40;
const SERVER_VERSION =
  typeof __PLUGIN_VERSION__ !== 'undefined' && __PLUGIN_VERSION__ ? __PLUGIN_VERSION__ : '1.2.0';

function readAppHtml(): string {
  const overridePath = (process.env.AGENCY_AGENTS_APP_HTML || '').trim();
  let target = APP_HTML_PATH;
  if (overridePath && existsSync(overridePath)) {
    if (!overridePath.toLowerCase().endsWith('.html')) {
      console.error(`[agency-agents] Ignoring non-.html override: ${overridePath}`);
    } else {
      target = resolve(overridePath);
    }
  }
  if (!existsSync(target)) {
    throw new Error(`UI bundle not found at ${target}. Run "npm run build" in the plugin directory.`);
  }
  const size = statSync(target).size;
  if (size > MAX_APP_HTML_BYTES) {
    throw new Error(`UI bundle exceeds 10 MiB limit (${(size / 1024 / 1024).toFixed(2)} MiB).`);
  }
  return readFileSync(target, 'utf-8');
}

const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !v.startsWith('-'), 'Identifier must not start with "-"')
  .refine((v) => !v.includes(','), 'Identifier must not contain commas')
  .refine((v) => !v.split(/[\\/]+/).includes('..'), 'Identifier must not contain ".."')
  .refine((v) => !/[\x00-\x1f\x7f]/.test(v), 'Identifier must not contain control characters');

const scopeSchema = z.enum(['global', 'workspace']).optional();
const workspaceRootSchema = z.string().trim().min(1).max(500).optional();
const profileSchema = z.enum(['readonly', 'audit', 'full']);
const modelNameSchema = z.string().trim().max(120);

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

async function runTool(fn: () => Promise<ToolResult> | ToolResult): Promise<ToolResult> {
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: 'text', text: message }],
      isError: true,
    };
  }
}

export function createAgencyAgentsServer(): McpServer {
  const server = new McpServer({
    name: 'agency-agents',
    version: SERVER_VERSION,
  });

  // --- UI App Resource ---
  registerAppResource(
    server,
    'Agency Agents UI',
    APP_URI,
    {
      description: 'Side-panel and full-page manager for browsing, toggling, previewing, and syncing Agency Agents.',
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: readAppHtml(),
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    }),
  );

  // --- Domain MCP Resources (for model & updateModelContext resource_link pills) ---
  server.registerResource(
    'active-agents',
    'agency://agents/active',
    {
      title: 'Active Agency Agents',
      description: 'JSON summary of all currently active subagents, profiles, tools, and context budget.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const state = loadPanelState();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                contextBudget: state.contextBudget,
                activeAgents: state.activeAgents.map((a) => ({
                  id: a.id,
                  source: a.source,
                  division: a.division,
                  profile: a.profile,
                  tools: a.tools,
                  description: a.description,
                })),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerResource(
    'agent-detail',
    new ResourceTemplate('agency://agents/{id}', { list: undefined }),
    {
      title: 'Agency Agent Spec',
      description: 'Full markdown prompt and metadata for a specific active or catalog Agency Agent.',
      mimeType: 'text/markdown',
    },
    async (uri, vars) => {
      const rawId = Array.isArray(vars.id) ? vars.id[0] : vars.id;
      const preview = getAgentPreview(String(rawId || ''));
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: preview.markdown || preview.description,
          },
        ],
      };
    },
  );

  server.registerResource(
    'catalog-divisions',
    'agency://catalog/divisions',
    {
      title: 'Catalog Divisions',
      description: 'All available upstream agency-agents divisions and agent counts.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const state = loadPanelState();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                catalogAvailable: state.catalogAvailable,
                totalCatalogAgents: state.totalCatalogAgents,
                divisions: state.divisions,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerResource(
    'catalog-agent',
    new ResourceTemplate('agency://catalog/{division}/{stem}', { list: undefined }),
    {
      title: 'Catalog Agent Entry',
      description: 'Full markdown specification of a catalog agent by division and file stem.',
      mimeType: 'text/markdown',
    },
    async (uri, vars) => {
      const div = Array.isArray(vars.division) ? vars.division[0] : vars.division;
      const stem = Array.isArray(vars.stem) ? vars.stem[0] : vars.stem;
      const preview = getAgentPreview(`${div}/${stem}.md`);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: preview.markdown || preview.description,
          },
        ],
      };
    },
  );

  server.registerResource(
    'packs',
    'agency://packs',
    {
      title: 'Squad Packs & Runbooks',
      description: 'Built-in squad packs and upstream NEXUS runbook rosters.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const { packs } = listPacks();
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ packs }, null, 2),
          },
        ],
      };
    },
  );

  // --- Reusable Multi-Agent Delegation Prompts ---
  server.registerPrompt(
    'pr-review-squad',
    {
      title: 'PR Review Squad',
      description: 'Run parallel code review, AppSec audit, and architecture feedback on changes.',
      argsSchema: {
        target: z.string().optional().describe('Branch, PR number, commit range, or file list to review.'),
      },
    },
    ({ target }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Run a parallel PR review squad on ${target || 'the current branch diff'}: delegate correctness/maintainability to \`engineering-code-reviewer\`, security vulnerabilities to \`security-appsec-engineer\`, and structural/boundary impacts to \`engineering-software-architect\`. Synthesize findings prioritized by severity (Blocker / High / Medium / Low) with concrete file:line references.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'security-audit',
    {
      title: 'Security Audit',
      description: 'Audit code, auth, secrets, and dependencies using security-appsec-engineer.',
      argsSchema: {
        scope: z.string().optional().describe('Directory, service, or endpoint scope.'),
      },
    },
    ({ scope }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Delegate a thorough read-only security audit of ${scope || 'this repository'} to \`security-appsec-engineer\`. Focus on injection, auth/authz, secrets, path traversal, SSRF, dependency risk, and race conditions. Cite exact file:line locations and remediation guidance.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'architecture-adr',
    {
      title: 'Architecture Review & ADR',
      description: 'Evaluate system design trade-offs and draft an ADR with engineering-software-architect.',
      argsSchema: {
        topic: z.string().optional().describe('Decision or subsystem being designed.'),
      },
    },
    ({ topic }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Delegate an architecture analysis of ${topic || 'the proposed change'} to \`engineering-software-architect\` (and \`engineering-backend-architect\` if API/data contracts are involved). Return options, trade-offs, risks, and a concise ADR draft.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'onboard-codebase',
    {
      title: 'Onboard Codebase',
      description: 'Map repository architecture, entry points, and workflows using engineering-codebase-onboarding-engineer.',
      argsSchema: {
        area: z.string().optional().describe('Optional subsystem or package to focus on.'),
      },
    },
    ({ area }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Delegate a codebase onboarding walkthrough${area ? ` focused on ${area}` : ''} to \`engineering-codebase-onboarding-engineer\`. Summarize module boundaries, key entry points, data flow, build/test commands, and gotchas.`,
          },
        },
      ],
    }),
  );

  // --- Model + App Read-Only Discovery Tools ---
  registerAppTool(
    server,
    'open_agency_agents',
    {
      title: 'Agency Agents',
      description: 'Open the Agency Agents side panel (or full-page sidebar view) to manage active subagents and browse the catalog.',
      inputSchema: {
        tab: z.enum(['active', 'catalog', 'packs']).optional().describe('Optional initial tab to display.'),
        division: z.string().trim().max(64).optional().describe('Optional division filter when opening the catalog tab.'),
        query: z.string().trim().max(200).optional().describe('Optional initial search query.'),
        focusAgentId: idSchema.optional().describe('Optional agent ID to open in the preview drawer.'),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
          visibility: ['model', 'app'],
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'Agency Agents', hideFloatingComposer: true },
            { type: 'global', title: 'Agency Agents' },
          ],
        },
      },
    },
    async ({ tab, division, query, focusAgentId, scope, workspaceRoot }) =>
      runTool(() => {
        const state = loadPanelState({ scope, workspaceRoot });
        // Keep trajectory CallToolResult compact well below the 1 MiB cap.
        const isLarge = state.activeAgents.length > OPEN_RESULT_FULL_LIMIT;
        const payload = isLarge
          ? {
              ...state,
              activeAgents: state.activeAgents.slice(0, OPEN_RESULT_FULL_LIMIT),
            }
          : state;
        const summary = state.catalogAvailable
          ? `Agency Agents ready: ${state.activeAgents.length} active subagents (~${state.contextBudget.descTokens} desc tokens), ${state.totalCatalogAgents} roles in catalog.`
          : `Agency Agents ready: ${state.activeAgents.length} active subagents (catalog not fetched locally yet).`;
        return {
          content: [{ type: 'text', text: summary }],
          structuredContent: {
            ...payload,
            ...(tab ? { initialTab: tab } : {}),
            ...(division ? { initialDivision: division } : {}),
            ...(query ? { initialQuery: query } : {}),
            ...(focusAgentId ? { focusAgentId } : {}),
          },
        };
      }),
  );

  registerAppTool(
    server,
    'get_panel_state',
    {
      title: 'Get Panel State',
      description: 'Return active Agency Agents, context budget, packs, preferences, division counts, and catalog status.',
      inputSchema: {
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ['model', 'app'] } },
    },
    async ({ scope, workspaceRoot }) =>
      runTool(() => {
        const state = loadPanelState({ scope, workspaceRoot });
        return {
          content: [
            {
              type: 'text',
              text: `${state.activeAgents.length} active (${state.contextBudget.status} budget, ~${state.contextBudget.descTokens} desc tokens); ${state.totalCatalogAgents} catalog roles.`,
            },
          ],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'browse_catalog',
    {
      title: 'Browse Agency Catalog',
      description: 'Search, filter, sort, and paginate roles from the local agency-agents catalog.',
      inputSchema: {
        query: z.string().trim().max(200).optional(),
        division: z.string().trim().max(64).optional(),
        onlyInactive: z.boolean().optional(),
        onlyActive: z.boolean().optional(),
        onlyFavorites: z.boolean().optional(),
        sort: z.enum(['relevance', 'name', 'division', 'tokens']).optional(),
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ['model', 'app'] } },
    },
    async (params) =>
      runTool(() => {
        const result = browseCatalog(params);
        return {
          content: [{ type: 'text', text: `${result.totalMatches} matching roles (showing ${result.items.length})` }],
          structuredContent: { ...result },
        };
      }),
  );

  registerAppTool(
    server,
    'get_agent_details',
    {
      title: 'Get Agent Details',
      description: 'Return full metadata, compatibility warnings, overlay content, upstream diff, and markdown prompt for an agent.',
      inputSchema: {
        id: idSchema,
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ['model', 'app'] } },
    },
    async ({ id, scope, workspaceRoot }) =>
      runTool(() => {
        const preview = getAgentPreview(id, scope, workspaceRoot);
        return {
          content: [
            {
              type: 'text',
              text: `${preview.id} (${preview.division}, profile=${preview.profile}, ~${preview.tokenEstimate} tokens): ${preview.description}`,
            },
          ],
          structuredContent: { ...preview },
        };
      }),
  );

  registerAppTool(
    server,
    'recommend_agents',
    {
      title: 'Recommend Agents for Workspace',
      description: 'Inspect workspace files/dependencies and recommend matching Agency Agents roles.',
      inputSchema: {
        workspaceRoot: workspaceRootSchema,
        limit: z.number().int().min(1).max(25).optional(),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ['model', 'app'] } },
    },
    async ({ workspaceRoot, limit }) =>
      runTool(() => {
        const result = recommendAgents(workspaceRoot, limit);
        const top = result.items.slice(0, 5).map((i) => i.stem).join(', ');
        return {
          content: [
            {
              type: 'text',
              text: `Detected [${result.signals.join(', ') || 'none'}]. Top recommendations: ${top || 'none'}.`,
            },
          ],
          structuredContent: { ...result },
        };
      }),
  );

  registerAppTool(
    server,
    'list_packs',
    {
      title: 'List Squad Packs & Runbooks',
      description: 'List built-in curated squad packs and upstream NEXUS scenario runbooks.',
      inputSchema: {
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
      _meta: { ui: { visibility: ['model', 'app'] } },
    },
    async ({ scope, workspaceRoot }) =>
      runTool(() => {
        const result = listPacks(scope, workspaceRoot);
        return {
          content: [{ type: 'text', text: `${result.packs.length} packs/runbooks available.` }],
          structuredContent: { ...result },
        };
      }),
  );

  // --- App-Only Mutating Tools ---
  registerAppTool(
    server,
    'add_agent',
    {
      title: 'Add Agency Agent',
      description: 'Add a role from the catalog and sync its generated subagent file.',
      inputSchema: {
        id: idSchema,
        profile: z.enum(['readonly', 'audit', 'full', 'auto']).optional(),
        compact: z.boolean().optional(),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ id, profile, compact, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await addAgent(id, profile, { compact, scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || `Added ${id}` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'remove_agent',
    {
      title: 'Remove Agency Agent',
      description: 'Remove an active role and prune its generated subagent file (returns undo snapshot).',
      inputSchema: {
        id: idSchema,
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ id, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await removeAgent(id, { scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || `Removed ${id}` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'set_agent_profile',
    {
      title: 'Set Agent Profile',
      description: 'Switch an active agent between readonly, audit, and full tool profiles.',
      inputSchema: {
        id: idSchema,
        profile: profileSchema,
        force: z.boolean().optional(),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ id, profile, force, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await setAgentProfile(id, profile, { force, scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || `Updated ${id} to ${profile}` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'set_agent_config',
    {
      title: 'Set Agent Configuration',
      description: 'Configure per-agent profile, custom tools, disallowedTools, skills, model, policy, and compact mode.',
      inputSchema: {
        id: idSchema,
        profile: z.enum(['readonly', 'audit', 'full', 'auto', 'custom']).optional(),
        tools: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
        disallowedTools: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
        skills: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
        model: modelNameSchema.optional(),
        commandExecutionPolicy: z.string().trim().max(64).optional(),
        compact: z.boolean().optional(),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (params) =>
      runTool(async () => {
        const state = await setAgentConfig(params);
        return {
          content: [{ type: 'text', text: state.lastSummary || `Updated config for ${params.id}` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'bulk_update_agents',
    {
      title: 'Bulk Update Agents',
      description: 'Add, remove, or change profile for multiple agents in a single atomic sync.',
      inputSchema: {
        action: z.enum(['add', 'remove', 'set_profile']),
        ids: z.array(idSchema).min(1).max(100),
        profile: profileSchema.optional(),
        force: z.boolean().optional(),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (params) =>
      runTool(async () => {
        const state = await bulkUpdateAgents(params);
        return {
          content: [{ type: 'text', text: state.lastSummary || 'Bulk update completed' }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'install_pack',
    {
      title: 'Install Squad Pack',
      description: 'Install all roles from a curated pack or upstream NEXUS runbook in one sync.',
      inputSchema: {
        slug: idSchema,
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ slug, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await installPack(slug, { scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || `Installed pack ${slug}` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'sync_agents',
    {
      title: 'Sync Agency Agents',
      description: 'Re-sync configured agents, optionally refreshing the upstream catalog first.',
      inputSchema: {
        updateCatalog: z.boolean().optional(),
        force: z.boolean().optional(),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ updateCatalog, force, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await syncAgents(Boolean(updateCatalog), { force, scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || 'Synced agents' }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'fetch_catalog',
    {
      title: 'Fetch Agency Catalog',
      description: 'Automatically fetch the lightweight agency-agents catalog into source_repo.',
      inputSchema: {},
      annotations: { readOnlyHint: false, openWorldHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    async () =>
      runTool(async () => {
        const state = await fetchCatalog();
        return {
          content: [{ type: 'text', text: `Fetched catalog (${state.totalCatalogAgents} roles)` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'preview_update_diff',
    {
      title: 'Preview Update Diff',
      description: 'Compare installed agents against the local upstream catalog and detect local hand-edits.',
      inputSchema: {
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ scope, workspaceRoot }) =>
      runTool(() => {
        const preview = previewUpdateDiff(scope, workspaceRoot);
        return {
          content: [{ type: 'text', text: preview.summary }],
          structuredContent: { ...preview },
        };
      }),
  );

  registerAppTool(
    server,
    'save_agent_overlay',
    {
      title: 'Save Agent Overlay',
      description: 'Save or clear a local prompt overlay (overlays/<id>.md) that survives upstream syncs.',
      inputSchema: {
        id: idSchema,
        content: z.string().max(64 * 1024),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ id, content, scope, workspaceRoot }) =>
      runTool(async () => {
        const preview = await saveAgentOverlay(id, content, { scope, workspaceRoot });
        return {
          content: [
            {
              type: 'text',
              text: preview.hasOverlay ? `Saved overlay for ${preview.id}` : `Cleared overlay for ${preview.id}`,
            },
          ],
          structuredContent: { ...preview },
        };
      }),
  );

  registerAppTool(
    server,
    'toggle_favorite',
    {
      title: 'Toggle Favorite Agent',
      description: 'Pin or unpin a role in persistent user favorites.',
      inputSchema: {
        stem: idSchema,
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ stem, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await toggleFavorite(stem, { scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || `Toggled favorite ${stem}` }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'set_ui_preferences',
    {
      title: 'Set UI Preferences',
      description: 'Persist UI preferences (locale, sort, default tab/scope, hideActive) in PLUGIN_DATA.',
      inputSchema: {
        preferences: z.object({
          locale: z.enum(['en', 'ru']).optional(),
          defaultSort: z.enum(['relevance', 'name', 'division', 'tokens', 'size', 'usage']).optional(),
          lastTab: z.enum(['active', 'catalog', 'packs']).optional(),
          lastDivision: z.string().trim().max(64).optional(),
          hideActive: z.boolean().optional(),
          defaultScope: z.enum(['global', 'workspace']).optional(),
        }),
        scope: scopeSchema,
        workspaceRoot: workspaceRootSchema,
      },
      annotations: { readOnlyHint: false, idempotentHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ preferences, scope, workspaceRoot }) =>
      runTool(async () => {
        const state = await setUiPreferences(preferences, { scope, workspaceRoot });
        return {
          content: [{ type: 'text', text: state.lastSummary || 'Preferences saved' }],
          structuredContent: { ...state },
        };
      }),
  );

  registerAppTool(
    server,
    'init_workspace_manifest',
    {
      title: 'Initialize Workspace Manifest',
      description: 'Create .agents/agency-agents.json in a workspace to manage project-scoped agents.',
      inputSchema: {
        workspaceRoot: z.string().trim().min(1).max(500),
        extendsGlobal: z.boolean().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
      _meta: { ui: { visibility: ['app'] } },
    },
    async ({ workspaceRoot, extendsGlobal }) =>
      runTool(async () => {
        const state = await initWorkspaceManifest(workspaceRoot, extendsGlobal ?? true);
        return {
          content: [{ type: 'text', text: state.lastSummary || 'Workspace manifest initialized' }],
          structuredContent: { ...state },
        };
      }),
  );

  return server;
}

const isDirectRun =
  typeof process.argv[1] === 'string' && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const server = createAgencyAgentsServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[agency-agents] MCP server v${SERVER_VERSION} connected via stdio.`);
}
