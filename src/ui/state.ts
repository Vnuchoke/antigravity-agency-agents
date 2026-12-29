import type {
  ActiveAgentItem,
  ActiveSort,
  AgentPreviewData,
  AgentProfile,
  CatalogAgentItem,
  CatalogSort,
  OpenPanelPayload,
  PanelScope,
  PanelState,
  PanelTab,
  RecommendationItem,
  UiLocale,
  UndoSnapshot,
  UpdateDiffPreview,
} from '../types.js';
import { resolveLocale } from './utils.js';

export type CatalogFilterMode = 'all' | 'inactive' | 'active' | 'favorites';
export type PreviewDrawerTab = 'overview' | 'overlay' | 'diff';

export interface UiState {
  connected: boolean;
  connectError: string | null;
  canAttachContext: boolean;
  canSendMessage: boolean;
  canOpenLinks: boolean;
  locale: UiLocale;
  localeLockedByUser: boolean;
  scope: PanelScope;
  workspaceRoot?: string;
  tab: PanelTab;
  panel: PanelState | null;
  // Active tab state
  activeQuery: string;
  activeDivision: string;
  activeProfileFilter: 'all' | AgentProfile;
  activeSort: ActiveSort;
  selectedActiveIds: Set<string>;
  // Catalog tab state
  catalogQuery: string;
  catalogDivision: string;
  catalogFilterMode: CatalogFilterMode;
  catalogSort: CatalogSort;
  catalogItems: CatalogAgentItem[];
  catalogTotal: number;
  catalogLoading: boolean;
  catalogLoadedOnce: boolean;
  catalogLoadedKey: string;
  selectedCatalogStems: Set<string>;
  // Packs & Recommendations
  recLoading: boolean;
  recLoadedOnce: boolean;
  recSignals: string[];
  recItems: RecommendationItem[];
  // Status / banners
  busyLabel: string | null;
  statusMsg: string | null;
  errorMsg: string | null;
  showReloadNotice: boolean;
  undo: UndoSnapshot | null;
  // Modals / Drawers
  previewOpen: boolean;
  previewTab: PreviewDrawerTab;
  previewLoading: boolean;
  previewData: AgentPreviewData | null;
  previewError: string | null;
  diffModalOpen: boolean;
  diffLoading: boolean;
  diffData: UpdateDiffPreview | null;
  diffForce: boolean;
  editorAgentId: string | null;
  editorSeed: ActiveAgentItem | AgentPreviewData | null;
}

export const PAGE_SIZE = 30;

export const state: UiState = {
  connected: false,
  connectError: null,
  canAttachContext: false,
  canSendMessage: false,
  canOpenLinks: false,
  locale: resolveLocale(),
  localeLockedByUser: false,
  scope: 'global',
  tab: 'active',
  panel: null,
  activeQuery: '',
  activeDivision: 'all',
  activeProfileFilter: 'all',
  activeSort: 'name',
  selectedActiveIds: new Set(),
  catalogQuery: '',
  catalogDivision: 'all',
  catalogFilterMode: 'all',
  catalogSort: 'relevance',
  catalogItems: [],
  catalogTotal: 0,
  catalogLoading: false,
  catalogLoadedOnce: false,
  catalogLoadedKey: '',
  selectedCatalogStems: new Set(),
  recLoading: false,
  recLoadedOnce: false,
  recSignals: [],
  recItems: [],
  busyLabel: null,
  statusMsg: null,
  errorMsg: null,
  showReloadNotice: false,
  undo: null,
  previewOpen: false,
  previewTab: 'overview',
  previewLoading: false,
  previewData: null,
  previewError: null,
  diffModalOpen: false,
  diffLoading: false,
  diffData: null,
  diffForce: false,
  editorAgentId: null,
  editorSeed: null,
};

export function currentCatalogKey(): string {
  return JSON.stringify([
    state.scope,
    state.workspaceRoot ?? '',
    state.catalogQuery.trim(),
    state.catalogDivision,
    state.catalogFilterMode,
    state.catalogSort,
  ]);
}

export function applyPanelPayload(
  payload: Partial<OpenPanelPayload> | undefined,
): { shouldReloadCatalog: boolean; focusAgentId?: string } {
  let shouldReloadCatalog = false;
  if (!payload) return { shouldReloadCatalog };

  const prevDivision = state.catalogDivision;
  const prevQuery = state.catalogQuery;
  const prevScope = state.scope;

  if (Array.isArray(payload.activeAgents)) {
    state.panel = {
      scope: payload.scope ?? state.scope,
      ...(payload.workspaceRoot !== undefined
        ? { workspaceRoot: payload.workspaceRoot }
        : state.panel?.workspaceRoot !== undefined
          ? { workspaceRoot: state.panel.workspaceRoot }
          : {}),
      workspaceManifestExists: Boolean(payload.workspaceManifestExists),
      pluginRoot: payload.pluginRoot ?? state.panel?.pluginRoot ?? '',
      sourceRepo: payload.sourceRepo ?? state.panel?.sourceRepo ?? '',
      catalogAvailable: Boolean(payload.catalogAvailable),
      catalogSource: payload.catalogSource ?? 'missing',
      contextBudget: payload.contextBudget ?? state.panel?.contextBudget ?? {
        activeCount: payload.activeAgents.length,
        descChars: 0,
        descTokens: 0,
        promptTokens: 0,
        status: 'ok',
        softCapAgents: 15,
        softCapTokens: 3000,
      },
      packs: Array.isArray(payload.packs) ? payload.packs : state.panel?.packs ?? [],
      favorites: Array.isArray(payload.favorites) ? payload.favorites : state.panel?.favorites ?? [],
      preferences: payload.preferences ?? state.panel?.preferences ?? {},
      profiles: Array.isArray(payload.profiles) ? payload.profiles : state.panel?.profiles ?? [],
      ...(payload.updateAvailable !== undefined ? { updateAvailable: payload.updateAvailable } : {}),
      ...(payload.upstreamCommit !== undefined ? { upstreamCommit: payload.upstreamCommit } : {}),
      usageTrackingEnabled: Boolean(payload.usageTrackingEnabled),
      activeAgents: payload.activeAgents,
      divisions: Array.isArray(payload.divisions) ? payload.divisions : [],
      totalCatalogAgents:
        typeof payload.totalCatalogAgents === 'number' ? payload.totalCatalogAgents : 0,
      ...(payload.lastSummary !== undefined ? { lastSummary: payload.lastSummary } : {}),
      ...(payload.needsReload !== undefined ? { needsReload: payload.needsReload } : {}),
      ...(payload.error !== undefined ? { error: payload.error } : {}),
      ...(payload.undo !== undefined ? { undo: payload.undo } : {}),
    };

    state.scope = state.panel.scope;
    if (state.panel.workspaceRoot) {
      state.workspaceRoot = state.panel.workspaceRoot;
    }

    // Apply server-persisted preferences once if user hasn't explicitly toggled in this session
    const prefs = state.panel.preferences;
    if (prefs.locale && !state.localeLockedByUser) {
      state.locale = prefs.locale;
      state.localeLockedByUser = true;
    }
    if (prefs.hideActive && !state.catalogLoadedOnce && state.catalogFilterMode === 'all') {
      state.catalogFilterMode = 'inactive';
    }

    if (payload.needsReload === true) {
      state.showReloadNotice = true;
    } else if (payload.needsReload === false) {
      state.showReloadNotice = false;
    }

    // Prune stale selections for removed active agents
    const activeIds = new Set(state.panel.activeAgents.map((a) => a.id));
    const activeSources = new Set(state.panel.activeAgents.map((a) => a.source.toLowerCase()));
    for (const id of [...state.selectedActiveIds]) {
      if (!activeIds.has(id)) state.selectedActiveIds.delete(id);
    }

    // Keep recommendation cards' active state in sync after installs/removals
    if (state.recItems.length > 0) {
      state.recItems = state.recItems.map((rec) => ({
        ...rec,
        isActive:
          activeIds.has(rec.stem) || activeSources.has(rec.source.toLowerCase()),
      }));
    }

    if (payload.error) {
      state.errorMsg = payload.error;
    }
  }

  if (payload.initialTab === 'active' || payload.initialTab === 'catalog' || payload.initialTab === 'packs') {
    state.tab = payload.initialTab;
  }
  if (typeof payload.initialDivision === 'string' && payload.initialDivision.trim()) {
    state.catalogDivision = payload.initialDivision.trim();
    if (state.catalogDivision !== prevDivision) {
      shouldReloadCatalog = true;
    }
  }
  if (typeof payload.initialQuery === 'string') {
    const nextQ = payload.initialQuery.trim();
    if (nextQ) {
      state.catalogQuery = nextQ;
      state.activeQuery = nextQ;
      if (nextQ !== prevQuery) shouldReloadCatalog = true;
    }
  }
  if (state.scope !== prevScope) {
    shouldReloadCatalog = true;
  }
  if (state.tab === 'catalog' && state.panel?.catalogAvailable && !state.catalogLoadedOnce) {
    shouldReloadCatalog = true;
  }

  return {
    shouldReloadCatalog,
    ...(payload.focusAgentId ? { focusAgentId: payload.focusAgentId } : {}),
  };
}

export function filterAndSortActive(agents: ActiveAgentItem[]): ActiveAgentItem[] {
  const q = state.activeQuery.trim().toLowerCase();
  const filtered = agents.filter((a) => {
    if (state.activeDivision !== 'all' && a.division !== state.activeDivision) return false;
    if (state.activeProfileFilter !== 'all' && a.profile !== state.activeProfileFilter) return false;
    if (q) {
      const hay = `${a.id} ${a.division} ${a.description} ${a.profile} ${a.vibe} ${a.tools.join(' ')} ${a.skills.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (state.activeSort) {
      case 'division': {
        const d = a.division.localeCompare(b.division);
        return d !== 0 ? d : a.id.localeCompare(b.id);
      }
      case 'size':
        return b.tokenEstimate - a.tokenEstimate || a.id.localeCompare(b.id);
      case 'usage':
        return b.usageCount - a.usageCount || a.id.localeCompare(b.id);
      case 'name':
      default:
        return a.id.localeCompare(b.id);
    }
  });
  return sorted;
}

export function getDivisionColor(divisionId: string): string {
  const hit = state.panel?.divisions.find((d) => d.id === divisionId);
  return hit?.color || '#6366f1';
}

export function getFavoriteSet(): Set<string> {
  return new Set(state.panel?.favorites ?? []);
}

export function isCatalogItemActive(item: CatalogAgentItem): boolean {
  if (item.isActive) return true;
  return Boolean(state.panel?.activeAgents.some((a) => a.source.toLowerCase() === item.source.toLowerCase()));
}
