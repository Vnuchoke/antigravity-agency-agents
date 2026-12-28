import {
  App,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import type {
  ActiveAgentItem,
  AgentPreviewData,
  AgentProfile,
  CatalogBrowseResult,
  PanelScope,
  PanelState,
  RecommendationItem,
  UiPreferences,
  UpdateDiffPreview,
} from '../types.js';
import { state } from './state.js';
import { parseAuxPaneResponse, resolveLocale, toFileUri } from './utils.js';

declare const __PLUGIN_VERSION__: string | undefined;

const APP_VERSION = typeof __PLUGIN_VERSION__ === 'string' ? __PLUGIN_VERSION__ : '1.2.0';

export const app = new App({ name: 'Agency Agents', version: APP_VERSION }, {});

export function syncDocumentLocale(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('lang', state.locale);
  }
}

export function applyHostContext(ctx?: {
  theme?: 'light' | 'dark';
  locale?: string;
  styles?: {
    variables?: Parameters<typeof applyHostStyleVariables>[0];
    css?: { fonts?: string };
  };
}): void {
  const hostCtx = ctx ?? app.getHostContext();
  if (hostCtx?.theme) {
    applyDocumentTheme(hostCtx.theme);
    document.documentElement.setAttribute('data-theme', hostCtx.theme);
  }
  if (hostCtx?.styles?.variables) {
    applyHostStyleVariables(hostCtx.styles.variables);
  }
  const hostFonts = hostCtx?.styles?.css?.fonts;
  if (hostFonts) {
    try {
      applyHostFonts(hostFonts);
    } catch {
      // ignore if host sends unsupported font CSS
    }
  }
  if (hostCtx?.locale && !state.localeLockedByUser) {
    state.locale = resolveLocale(hostCtx.locale);
  }
  syncDocumentLocale();
}

export function refreshHostCapabilities(): void {
  const caps = app.getHostCapabilities();
  state.canAttachContext = Boolean(caps?.updateModelContext);
  state.canSendMessage = Boolean(caps?.message);
  state.canOpenLinks = Boolean(caps?.openLinks);
}

function scopeArgs(): { scope: PanelScope; workspaceRoot?: string } {
  return {
    scope: state.scope,
    ...(state.workspaceRoot ? { workspaceRoot: state.workspaceRoot } : {}),
  };
}

export async function callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await app.callServerTool({ name, arguments: args });
  if (res.isError) {
    const firstText = res.content?.find((c) => c.type === 'text');
    const msg = firstText && 'text' in firstText ? firstText.text : `Tool ${name} failed`;
    throw new Error(msg);
  }
  return res.structuredContent as T;
}

export async function apiGetPanelState(): Promise<PanelState> {
  return callTool<PanelState>('get_panel_state', { ...scopeArgs() });
}

export async function apiBrowseCatalog(params: {
  query?: string;
  division?: string;
  onlyInactive?: boolean;
  onlyActive?: boolean;
  onlyFavorites?: boolean;
  sort?: string;
  limit: number;
  offset: number;
}): Promise<CatalogBrowseResult> {
  return callTool<CatalogBrowseResult>('browse_catalog', {
    ...scopeArgs(),
    query: params.query || undefined,
    division: params.division === 'all' ? undefined : params.division,
    onlyInactive: params.onlyInactive || undefined,
    onlyActive: params.onlyActive || undefined,
    onlyFavorites: params.onlyFavorites || undefined,
    sort: params.sort || undefined,
    limit: params.limit,
    offset: params.offset,
  });
}

export async function apiGetAgentDetails(id: string): Promise<AgentPreviewData> {
  return callTool<AgentPreviewData>('get_agent_details', { id, ...scopeArgs() });
}

export async function apiRecommendAgents(limit = 12): Promise<{
  workspaceRoot: string;
  signals: string[];
  items: RecommendationItem[];
}> {
  return callTool('recommend_agents', {
    ...(state.workspaceRoot ? { workspaceRoot: state.workspaceRoot } : {}),
    limit,
  });
}

export async function apiAddAgent(
  id: string,
  profile?: 'readonly' | 'audit' | 'full',
  compact?: boolean,
): Promise<PanelState> {
  return callTool<PanelState>('add_agent', {
    id,
    ...(profile ? { profile } : {}),
    ...(compact !== undefined ? { compact } : {}),
    ...scopeArgs(),
  });
}

export async function apiRemoveAgent(id: string): Promise<PanelState> {
  return callTool<PanelState>('remove_agent', { id, ...scopeArgs() });
}

export async function apiSetAgentProfile(
  id: string,
  profile: 'readonly' | 'audit' | 'full',
  force = false,
): Promise<PanelState> {
  return callTool<PanelState>('set_agent_profile', {
    id,
    profile,
    ...(force ? { force: true } : {}),
    ...scopeArgs(),
  });
}

export async function apiSetAgentConfig(params: {
  id: string;
  profile?: AgentProfile;
  tools?: string[];
  disallowedTools?: string[];
  skills?: string[];
  model?: string;
  commandExecutionPolicy?: string;
  compact?: boolean;
}): Promise<PanelState> {
  return callTool<PanelState>('set_agent_config', {
    ...params,
    ...scopeArgs(),
  });
}

export async function apiBulkUpdateAgents(params: {
  action: 'add' | 'remove' | 'set_profile';
  ids: string[];
  profile?: 'readonly' | 'audit' | 'full';
  force?: boolean;
}): Promise<PanelState> {
  return callTool<PanelState>('bulk_update_agents', {
    ...params,
    ...scopeArgs(),
  });
}

export async function apiInstallPack(slug: string): Promise<PanelState> {
  return callTool<PanelState>('install_pack', { slug, ...scopeArgs() });
}

export async function apiSyncAgents(updateCatalog = false, force = false): Promise<PanelState> {
  return callTool<PanelState>('sync_agents', {
    updateCatalog,
    ...(force ? { force: true } : {}),
    ...scopeArgs(),
  });
}

export async function apiFetchCatalog(): Promise<PanelState> {
  return callTool<PanelState>('fetch_catalog', {});
}

export async function apiPreviewUpdateDiff(): Promise<UpdateDiffPreview> {
  return callTool<UpdateDiffPreview>('preview_update_diff', { ...scopeArgs() });
}

export async function apiSaveAgentOverlay(id: string, content: string): Promise<AgentPreviewData> {
  return callTool<AgentPreviewData>('save_agent_overlay', { id, content, ...scopeArgs() });
}

export async function apiToggleFavorite(stem: string): Promise<PanelState> {
  return callTool<PanelState>('toggle_favorite', { stem, ...scopeArgs() });
}

export async function apiSetUiPreferences(preferences: UiPreferences): Promise<PanelState> {
  return callTool<PanelState>('set_ui_preferences', { preferences, ...scopeArgs() });
}

export async function apiInitWorkspaceManifest(
  workspaceRoot: string,
  extendsGlobal = true,
): Promise<PanelState> {
  return callTool<PanelState>('init_workspace_manifest', { workspaceRoot, extendsGlobal });
}

const auxPaneRespValidator = {
  safeParse: (data: unknown) => ({
    success: true as const,
    data: parseAuxPaneResponse(data),
  }),
  parse: parseAuxPaneResponse,
};

export async function openFileInAuxPane(filePath: string): Promise<{ ok: boolean; unsupported?: boolean }> {
  try {
    const res = await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: toFileUri(filePath) },
      } as never,
      auxPaneRespValidator as never,
    );
    const parsed = parseAuxPaneResponse(res);
    return { ok: !parsed.isError };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const unsupported = msg.includes('-32601') || /method not found/i.test(msg);
    return { ok: false, unsupported };
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (state.canOpenLinks) {
    try {
      await app.openLink({ url });
      return;
    } catch {
      // fall through
    }
  }
}

export async function attachAgentsToChat(
  agents: Array<{ id: string; description: string; source: string }>,
): Promise<void> {
  if (!state.canAttachContext || agents.length === 0) return;
  const isSquad = agents.length > 1;
  await app.updateModelContext({
    content: agents.map((agent) => ({
      type: 'text' as const,
      text: `Use the ${agent.id} subagent for my next request.`,
      _meta: {
        'com.google.antigravity/ui': {
          label: `Subagent: ${agent.id}`,
          description: agent.description || agent.source,
          ...(isSquad ? { group: { label: `Agency Squad (${agents.length})` } } : {}),
        },
      },
    })),
  });
}

export async function runAgentInNewChat(agent: ActiveAgentItem | AgentPreviewData): Promise<void> {
  if (!state.canSendMessage) return;
  const prompt = [
    `Use the \`${agent.id}\` subagent (${agent.profile} profile) to help with the current workspace.`,
    agent.description ? `Role focus: ${agent.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  await app.sendMessage({
    role: 'user',
    content: [{ type: 'text', text: prompt }],
    _meta: {
      'com.google.antigravity/message': { target: 'new' },
    },
  } as Parameters<typeof app.sendMessage>[0]);
}
