import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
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
  loadPanelState,
  removeAgent,
  setAgentProfile,
  syncAgents,
} from './manager.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://agency-agents/app.html';
const APP_HTML_PATH = resolve(__dirname, 'app.html');

function readAppHtml(): string {
  const overridePath = (process.env.AGENCY_AGENTS_APP_HTML || '').trim();
  const target = overridePath && existsSync(overridePath) ? overridePath : APP_HTML_PATH;
  if (!existsSync(target)) {
    throw new Error(`UI bundle not found at ${target}. Run "npm run build" in the plugin directory.`);
  }
  return readFileSync(target, 'utf-8');
}

const server = new McpServer({
  name: 'agency-agents',
  version: '1.1.0',
});

registerAppResource(
  server,
  'Agency Agents UI',
  APP_URI,
  {
    description: 'Side-panel manager for browsing, toggling, and syncing curated Agency Agents subagents.',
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

registerAppTool(
  server,
  'open_agency_agents',
  {
    title: 'Agency Agents',
    description: 'Open the Agency Agents side panel to manage active subagents and browse the upstream catalog.',
    inputSchema: {
      tab: z.enum(['active', 'catalog']).optional().describe('Optional initial tab to display.'),
      division: z.string().optional().describe('Optional division filter when opening the catalog tab.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Agency Agents', hideFloatingComposer: true },
        ],
      },
    },
  },
  async ({ tab, division }) => {
    const state = loadPanelState();
    const summary = state.catalogAvailable
      ? `Agency Agents ready: ${state.activeAgents.length} active subagents, ${state.totalCatalogAgents} roles in catalog.`
      : `Agency Agents ready: ${state.activeAgents.length} active subagents (catalog not fetched locally yet).`;
    return {
      content: [{ type: 'text', text: summary }],
      structuredContent: {
        ...state,
        ...(tab ? { initialTab: tab } : {}),
        ...(division ? { initialDivision: division } : {}),
      },
    };
  },
);

registerAppTool(
  server,
  'get_panel_state',
  {
    title: 'Get Panel State',
    description: 'Return current active Agency Agents, division counts, and catalog status.',
    inputSchema: {},
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    const state = loadPanelState();
    return {
      content: [{ type: 'text', text: `${state.activeAgents.length} active agents` }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'browse_catalog',
  {
    title: 'Browse Agency Catalog',
    description: 'Filter and paginate roles from the local agency-agents catalog.',
    inputSchema: {
      query: z.string().optional(),
      division: z.string().optional(),
      onlyInactive: z.boolean().optional(),
      limit: z.number().int().min(1).max(100).optional(),
      offset: z.number().int().min(0).optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (params) => {
    const result = browseCatalog(params);
    return {
      content: [{ type: 'text', text: `${result.totalMatches} matching roles` }],
      structuredContent: { ...result },
    };
  },
);

registerAppTool(
  server,
  'add_agent',
  {
    title: 'Add Agency Agent',
    description: 'Add a role from the catalog into agents.json and sync its generated subagent file.',
    inputSchema: {
      id: z.string().min(1),
      profile: z.enum(['audit', 'full', 'auto']).optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ id, profile }) => {
    const state = await addAgent(id, profile);
    return {
      content: [{ type: 'text', text: state.lastSummary || `Added ${id}` }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'remove_agent',
  {
    title: 'Remove Agency Agent',
    description: 'Remove an active role from agents.json and prune its generated subagent file.',
    inputSchema: {
      id: z.string().min(1),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ id }) => {
    const state = await removeAgent(id);
    return {
      content: [{ type: 'text', text: state.lastSummary || `Removed ${id}` }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'set_agent_profile',
  {
    title: 'Set Agent Profile',
    description: 'Switch an active agent between audit and full tool profiles.',
    inputSchema: {
      id: z.string().min(1),
      profile: z.enum(['audit', 'full']),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ id, profile }) => {
    const state = await setAgentProfile(id, profile);
    return {
      content: [{ type: 'text', text: state.lastSummary || `Updated ${id} to ${profile}` }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'sync_agents',
  {
    title: 'Sync Agency Agents',
    description: 'Re-sync configured agents, optionally refreshing the upstream catalog first.',
    inputSchema: {
      updateCatalog: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ updateCatalog }) => {
    const state = await syncAgents(Boolean(updateCatalog));
    return {
      content: [{ type: 'text', text: state.lastSummary || 'Synced agents' }],
      structuredContent: { ...state },
    };
  },
);

registerAppTool(
  server,
  'fetch_catalog',
  {
    title: 'Fetch Agency Catalog',
    description: 'Automatically fetch the lightweight agency-agents catalog (~4 MB) into source_repo.',
    inputSchema: {},
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    const state = await fetchCatalog();
    return {
      content: [{ type: 'text', text: `Fetched catalog (${state.totalCatalogAgents} roles)` }],
      structuredContent: { ...state },
    };
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('[agency-agents] MCP server connected via stdio.');
