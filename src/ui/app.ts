import type {
  ActiveAgentItem,
  AgentPreviewData,
  OpenPanelPayload,
  PanelScope,
  PanelState,
  PanelTab,
  UiLocale,
} from '../types.js';
import {
  apiAddAgent,
  apiBrowseCatalog,
  apiFetchCatalog,
  apiGetAgentDetails,
  apiGetPanelState,
  apiInitWorkspaceManifest,
  apiInstallPack,
  apiPreviewUpdateDiff,
  apiRecommendAgents,
  apiRemoveAgent,
  apiSaveAgentOverlay,
  apiSetAgentConfig,
  apiSetAgentProfile,
  apiSetUiPreferences,
  apiSyncAgents,
  apiToggleFavorite,
  apiBulkUpdateAgents,
  app,
  applyHostContext,
  attachAgentsToChat,
  openExternalUrl,
  openFileInAuxPane,
  refreshHostCapabilities,
  runAgentInNewChat,
  syncDocumentLocale,
} from './api.js';
import { createActiveTab, type ActiveTabController } from './components/ActiveTab.js';
import { renderBanners } from './components/Banners.js';
import { createCatalogTab, type CatalogTabController } from './components/CatalogTab.js';
import { renderDiffModal } from './components/DiffModal.js';
import { renderHeader } from './components/Header.js';
import { createPacksTab, type PacksTabController } from './components/PacksTab.js';
import { renderPreviewDrawer } from './components/PreviewDrawer.js';
import { renderToolEditorModal } from './components/ToolEditorModal.js';
import type { UiActions } from './components/types.js';
import { getStrings, tabLabel } from './i18n.js';
import {
  PAGE_SIZE,
  applyPanelPayload,
  currentCatalogKey,
  state,
  type PreviewDrawerTab,
} from './state.js';
import {
  clearChildren,
  copyTextToClipboard,
  createRequestTracker,
  el,
} from './utils.js';

const root = document.getElementById('root')!;
const catalogTracker = createRequestTracker();
const previewTracker = createRequestTracker();
const recTracker = createRequestTracker();

let searchDebounceTimer: number | null = null;
let undoTimer: number | null = null;
let hydratedFromToolResult = false;

// Persistent DOM shell — never destroyed on keystrokes or filter updates
const shell = el('div', { class: 'app' });
const stickyChrome = el('div', { class: 'sticky-chrome' });
const headerHost = el('header', { class: 'header' });
const tabsHost = el('div', { class: 'tabs', role: 'tablist' });
const bannersHost = el('div', { class: 'banners' });
const connectHost = el('div', { class: 'connect-host' });
const mainHost = el('main', { class: 'main-content' });
const previewHost = el('div', { class: 'overlay-host', hidden: true });
const diffHost = el('div', { class: 'overlay-host', hidden: true });
const editorHost = el('div', { class: 'overlay-host', hidden: true });

stickyChrome.append(headerHost, tabsHost, bannersHost);
shell.append(stickyChrome, connectHost, mainHost);
root.append(shell, previewHost, diffHost, editorHost);

let activeTabCtrl: ActiveTabController;
let catalogTabCtrl: CatalogTabController;
let packsTabCtrl: PacksTabController;

function clearSearchDebounce(): void {
  if (searchDebounceTimer !== null) {
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
}

function scheduleUndoClear(): void {
  if (undoTimer !== null) window.clearTimeout(undoTimer);
  undoTimer = window.setTimeout(() => {
    state.undo = null;
    undoTimer = null;
    renderBanners(bannersHost, actions);
  }, 6000);
}

function clearUndo(): void {
  if (undoTimer !== null) {
    window.clearTimeout(undoTimer);
    undoTimer = null;
  }
  state.undo = null;
}

function renderTabs(): void {
  clearChildren(tabsHost);
  const s = getStrings(state.locale);
  const panel = state.panel;
  if (!state.connected || !panel) {
    tabsHost.hidden = true;
    return;
  }
  tabsHost.hidden = false;

  const tabs: Array<{ id: PanelTab; label: string }> = [
    { id: 'active', label: `${tabLabel('active', s)} (${panel.activeAgents.length})` },
    {
      id: 'catalog',
      label: panel.catalogAvailable
        ? `${tabLabel('catalog', s)} (${panel.totalCatalogAgents})`
        : tabLabel('catalog', s),
    },
    { id: 'packs', label: tabLabel('packs', s) },
  ];

  tabs.forEach((def, idx) => {
    const isActive = state.tab === def.id;
    const btn = el('button', {
      class: `tab-btn ${isActive ? 'active' : ''}`,
      id: `tab-${def.id}`,
      role: 'tab',
      'aria-selected': isActive ? 'true' : 'false',
      'aria-controls': `panel-${def.id}`,
      tabindex: isActive ? '0' : '-1',
      text: def.label,
    });
    btn.addEventListener('click', () => actions.switchTab(def.id));
    btn.addEventListener('keydown', (ev) => {
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        ev.preventDefault();
        const target = tabs[nextIdx];
        if (target) {
          actions.switchTab(target.id);
          const nextEl = tabsHost.querySelector(`#tab-${target.id}`);
          if (nextEl instanceof HTMLElement) nextEl.focus();
        }
      }
    });
    tabsHost.appendChild(btn);
  });
}

function renderConnectState(): void {
  clearChildren(connectHost);
  const s = getStrings(state.locale);

  if (state.connected && state.panel) {
    connectHost.hidden = true;
    mainHost.hidden = false;
    return;
  }

  connectHost.hidden = false;
  mainHost.hidden = true;

  if (state.connectError) {
    const retryBtn = el('button', {
      class: 'btn btn-sm btn-primary',
      text: s.retryBtn,
    });
    retryBtn.addEventListener('click', () => actions.retryConnect());
    connectHost.appendChild(
      el('div', { class: 'empty-state' }, [
        el('div', { class: 'banner-text', text: s.connectFailed(state.connectError) }),
        retryBtn,
      ]),
    );
    return;
  }

  connectHost.appendChild(
    el('div', { class: 'banner banner-info', role: 'status', 'aria-live': 'polite' }, [
      el('span', { class: 'spinner', 'aria-hidden': 'true' }),
      el('span', { class: 'banner-text', text: s.connecting }),
    ]),
  );
}

function updateActiveTabVisibility(): void {
  activeTabCtrl.root.hidden = state.tab !== 'active';
  catalogTabCtrl.root.hidden = state.tab !== 'catalog';
  packsTabCtrl.root.hidden = state.tab !== 'packs';
}

function renderAll(): void {
  renderHeader(headerHost, actions);
  renderTabs();
  renderBanners(bannersHost, actions);
  renderConnectState();
  updateActiveTabVisibility();

  if (state.connected && state.panel) {
    if (state.tab === 'active') activeTabCtrl.update();
    else if (state.tab === 'catalog') catalogTabCtrl.update();
    else packsTabCtrl.update();
  }

  renderPreviewDrawer(previewHost, actions);
  renderDiffModal(diffHost, actions);
  renderToolEditorModal(editorHost, actions);
}

async function loadState(): Promise<void> {
  try {
    const next = await apiGetPanelState();
    applyPanelPayload(next);
    state.errorMsg = null;
  } catch (err) {
    state.errorMsg = getStrings(state.locale).toolError(err instanceof Error ? err.message : String(err));
  }
}

async function loadCatalog(reset = true): Promise<void> {
  if (!state.panel?.catalogAvailable) {
    state.catalogItems = [];
    state.catalogTotal = 0;
    state.catalogLoadedOnce = true;
    state.catalogLoadedKey = currentCatalogKey();
    if (state.tab === 'catalog') catalogTabCtrl.update();
    return;
  }

  const reqId = catalogTracker.next();
  const reqKey = currentCatalogKey();
  const offset = reset ? 0 : state.catalogItems.length;
  state.catalogLoading = true;
  if (state.tab === 'catalog') catalogTabCtrl.update();

  try {
    const res = await apiBrowseCatalog({
      query: state.catalogQuery.trim() || undefined,
      division: state.catalogDivision,
      onlyInactive: state.catalogFilterMode === 'inactive',
      onlyActive: state.catalogFilterMode === 'active',
      onlyFavorites: state.catalogFilterMode === 'favorites',
      sort: state.catalogSort,
      limit: PAGE_SIZE,
      offset,
    });
    if (!catalogTracker.isCurrent(reqId)) return;
    state.catalogItems = reset ? res.items : [...state.catalogItems, ...res.items];
    state.catalogTotal = res.totalMatches;
    state.catalogLoadedOnce = true;
    state.catalogLoadedKey = reqKey;
    state.errorMsg = null;
  } catch (err) {
    if (!catalogTracker.isCurrent(reqId)) return;
    state.errorMsg = getStrings(state.locale).toolError(err instanceof Error ? err.message : String(err));
  } finally {
    if (catalogTracker.isCurrent(reqId)) {
      state.catalogLoading = false;
      renderBanners(bannersHost, actions);
      if (state.tab === 'catalog') catalogTabCtrl.update();
    }
  }
}

async function loadRecommendations(): Promise<void> {
  const reqId = recTracker.next();
  state.recLoading = true;
  if (state.tab === 'packs') packsTabCtrl.update();
  try {
    const res = await apiRecommendAgents(12);
    if (!recTracker.isCurrent(reqId)) return;
    state.recSignals = res.signals;
    state.recItems = res.items;
    state.recLoadedOnce = true;
  } catch (err) {
    if (!recTracker.isCurrent(reqId)) return;
    state.errorMsg = getStrings(state.locale).toolError(err instanceof Error ? err.message : String(err));
  } finally {
    if (recTracker.isCurrent(reqId)) {
      state.recLoading = false;
      renderBanners(bannersHost, actions);
      if (state.tab === 'packs') packsTabCtrl.update();
    }
  }
}

async function runMutation(
  label: string,
  fn: () => Promise<PanelState>,
  opts: { refreshPreviewId?: string; closeEditor?: boolean; closeDiff?: boolean; clearCatalogSel?: boolean; clearActiveSel?: boolean } = {},
): Promise<void> {
  state.busyLabel = label;
  state.errorMsg = null;
  state.statusMsg = null;
  renderHeader(headerHost, actions);
  renderBanners(bannersHost, actions);
  if (state.connected && state.panel) {
    if (state.tab === 'active') activeTabCtrl.update();
    else if (state.tab === 'catalog') catalogTabCtrl.update();
    else packsTabCtrl.update();
  }

  try {
    const next = await fn();
    applyPanelPayload(next);
    state.statusMsg = next.lastSummary || null;
    if (next.undo) {
      state.undo = next.undo;
      scheduleUndoClear();
    }
    if (opts.closeEditor) {
      state.editorAgentId = null;
      state.editorSeed = null;
    }
    if (opts.closeDiff) {
      state.diffModalOpen = false;
      state.diffData = null;
    }
    if (opts.clearCatalogSel) state.selectedCatalogStems.clear();
    if (opts.clearActiveSel) state.selectedActiveIds.clear();

    if (state.tab === 'catalog' || state.catalogLoadedOnce) {
      await loadCatalog(true);
    }
    if (opts.refreshPreviewId && state.previewOpen && state.previewData?.id === opts.refreshPreviewId) {
      try {
        state.previewData = await apiGetAgentDetails(opts.refreshPreviewId);
      } catch {
        // leave current preview visible
      }
    }
  } catch (err) {
    state.errorMsg = getStrings(state.locale).toolError(err instanceof Error ? err.message : String(err));
  } finally {
    state.busyLabel = null;
    renderAll();
  }
}

async function openPreviewInternal(id: string, initialTab: PreviewDrawerTab = 'overview'): Promise<void> {
  const reqId = previewTracker.next();
  state.previewOpen = true;
  state.previewTab = initialTab;
  state.previewLoading = true;
  state.previewError = null;
  renderPreviewDrawer(previewHost, actions);

  try {
    const data = await apiGetAgentDetails(id);
    if (!previewTracker.isCurrent(reqId)) return;
    state.previewData = data;
  } catch (err) {
    if (!previewTracker.isCurrent(reqId)) return;
    state.previewError = getStrings(state.locale).toolError(err instanceof Error ? err.message : String(err));
  } finally {
    if (previewTracker.isCurrent(reqId)) {
      state.previewLoading = false;
      renderPreviewDrawer(previewHost, actions);
    }
  }
}

const actions: UiActions = {
  switchTab(tab) {
    if (state.tab === tab) return;
    state.tab = tab;
    renderTabs();
    updateActiveTabVisibility();
    if (tab === 'active') activeTabCtrl.update();
    if (tab === 'catalog') {
      catalogTabCtrl.update();
      if (!state.catalogLoadedOnce || state.catalogLoadedKey !== currentCatalogKey()) {
        void loadCatalog(true);
      }
    }
    if (tab === 'packs') {
      packsTabCtrl.update();
      if (!state.recLoadedOnce && !state.recLoading) {
        void loadRecommendations();
      }
    }
  },

  switchScope(scope: PanelScope) {
    if (state.scope === scope) return;
    state.scope = scope;
    state.catalogLoadedOnce = false;
    state.selectedActiveIds.clear();
    state.selectedCatalogStems.clear();
    clearSearchDebounce();
    catalogTracker.invalidate();
    void runMutation(getStrings(state.locale).loading, () => apiGetPanelState());
  },

  initWorkspace() {
    if (!state.workspaceRoot) return;
    const ws = state.workspaceRoot;
    void runMutation(getStrings(state.locale).busySync, () => apiInitWorkspaceManifest(ws, true));
  },

  toggleLocale(locale: UiLocale) {
    state.locale = locale;
    state.localeLockedByUser = true;
    syncDocumentLocale();
    renderAll();
    void apiSetUiPreferences({ locale }).catch(() => {
      // non-fatal preference persistence error
    });
  },

  sync() {
    void runMutation(getStrings(state.locale).busySync, () => apiSyncAgents(false, false));
  },

  async openUpdateDiff() {
    state.diffModalOpen = true;
    state.diffLoading = true;
    state.diffData = null;
    state.diffForce = false;
    renderDiffModal(diffHost, actions);
    try {
      state.diffData = await apiPreviewUpdateDiff();
    } catch (err) {
      state.diffModalOpen = false;
      state.errorMsg = getStrings(state.locale).toolError(err instanceof Error ? err.message : String(err));
      renderBanners(bannersHost, actions);
    } finally {
      state.diffLoading = false;
      renderDiffModal(diffHost, actions);
    }
  },

  applyUpdate(force: boolean) {
    void runMutation(
      getStrings(state.locale).busyUpdate,
      () => apiSyncAgents(true, force),
      { closeDiff: true },
    );
  },

  closeDiffModal() {
    state.diffModalOpen = false;
    renderDiffModal(diffHost, actions);
  },

  fetchCatalog() {
    void runMutation(getStrings(state.locale).fetchingCatalog, () => apiFetchCatalog());
  },

  loadCatalog(reset: boolean) {
    void loadCatalog(reset);
  },

  loadRecommendations() {
    void loadRecommendations();
  },

  addAgent(id: string, profile?: 'readonly' | 'audit' | 'full') {
    void runMutation(
      getStrings(state.locale).busyAdd(id),
      () => apiAddAgent(id, profile),
      { refreshPreviewId: id },
    );
  },

  removeAgent(id: string) {
    void runMutation(
      getStrings(state.locale).busyRemove(id),
      () => apiRemoveAgent(id),
      { refreshPreviewId: id },
    );
  },

  setAgentProfile(id: string, profile: 'readonly' | 'audit' | 'full', force = false) {
    void runMutation(
      getStrings(state.locale).busyProfile(id, profile),
      () => apiSetAgentProfile(id, profile, force),
      { refreshPreviewId: id },
    );
  },

  saveAgentConfig(params) {
    void runMutation(
      getStrings(state.locale).busyConfig(params.id),
      () => apiSetAgentConfig(params),
      { closeEditor: true, refreshPreviewId: params.id },
    );
  },

  bulkAction(action, ids, profile) {
    if (ids.length === 0) return;
    void runMutation(
      getStrings(state.locale).busyBulk(ids.length),
      () => apiBulkUpdateAgents({ action, ids, profile }),
      { clearActiveSel: action !== 'add', clearCatalogSel: true },
    );
  },

  installPack(slug: string) {
    void runMutation(getStrings(state.locale).busyPack(slug), () => apiInstallPack(slug));
  },

  toggleFavorite(stem: string) {
    void runMutation(getStrings(state.locale).loading, () => apiToggleFavorite(stem));
  },

  openPreview(id: string, initialTab: PreviewDrawerTab = 'overview') {
    void openPreviewInternal(id, initialTab);
  },

  closePreview() {
    previewTracker.invalidate();
    state.previewOpen = false;
    renderPreviewDrawer(previewHost, actions);
  },

  setPreviewTab(tab: PreviewDrawerTab) {
    state.previewTab = tab;
    renderPreviewDrawer(previewHost, actions);
  },

  async saveOverlay(id: string, content: string) {
    const s = getStrings(state.locale);
    state.busyLabel = s.busyOverlay(id);
    renderBanners(bannersHost, actions);
    renderPreviewDrawer(previewHost, actions);
    try {
      const updated = await apiSaveAgentOverlay(id, content);
      state.previewData = updated;
      state.statusMsg = s.overlaySavedOk(id);
      await loadState();
    } catch (err) {
      state.errorMsg = s.toolError(err instanceof Error ? err.message : String(err));
    } finally {
      state.busyLabel = null;
      renderAll();
    }
  },

  openToolEditor(seed: ActiveAgentItem | AgentPreviewData) {
    state.editorAgentId = seed.id;
    state.editorSeed = seed;
    renderToolEditorModal(editorHost, actions);
  },

  closeToolEditor() {
    state.editorAgentId = null;
    state.editorSeed = null;
    renderToolEditorModal(editorHost, actions);
  },

  async attachOne(agent) {
    const s = getStrings(state.locale);
    try {
      await attachAgentsToChat([agent]);
      state.errorMsg = null;
      state.statusMsg = s.attachedOk(agent.id);
    } catch (err) {
      state.errorMsg = s.toolError(err instanceof Error ? err.message : String(err));
    }
    renderBanners(bannersHost, actions);
  },

  async attachSquad(agents) {
    const s = getStrings(state.locale);
    try {
      await attachAgentsToChat(agents);
      state.errorMsg = null;
      state.statusMsg = s.attachedSquadOk(agents.length);
    } catch (err) {
      state.errorMsg = s.toolError(err instanceof Error ? err.message : String(err));
    }
    renderBanners(bannersHost, actions);
  },

  async runInNewChat(agent) {
    const s = getStrings(state.locale);
    try {
      await runAgentInNewChat(agent);
      state.errorMsg = null;
      state.statusMsg = s.runChatOk(agent.id);
    } catch (err) {
      state.errorMsg = s.toolError(err instanceof Error ? err.message : String(err));
    }
    renderBanners(bannersHost, actions);
  },

  async openFile(filePath: string) {
    const s = getStrings(state.locale);
    const res = await openFileInAuxPane(filePath);
    if (!res.ok) {
      state.errorMsg = s.openFailed;
      renderBanners(bannersHost, actions);
    }
  },

  async copyPrompt(id: string, markdown?: string) {
    const s = getStrings(state.locale);
    try {
      let text = markdown;
      if (text === undefined) {
        const details = await apiGetAgentDetails(id);
        text = details.markdown;
      }
      const ok = await copyTextToClipboard(text);
      if (ok) {
        state.errorMsg = null;
        state.statusMsg = s.copiedOk;
      } else {
        state.errorMsg = s.copyFailed;
      }
    } catch (err) {
      state.errorMsg = s.toolError(err instanceof Error ? err.message : String(err));
    }
    renderBanners(bannersHost, actions);
  },

  openExternal(url: string) {
    void openExternalUrl(url);
  },

  async performUndo() {
    const snap = state.undo;
    if (!snap) return;
    clearUndo();
    const s = getStrings(state.locale);
    await runMutation(s.busyUndo, async () => {
      if (snap.action === 'remove_added') {
        const ids = snap.agents.map((e) => e.id);
        return ids.length === 1
          ? apiRemoveAgent(ids[0]!)
          : apiBulkUpdateAgents({ action: 'remove', ids });
      }
      let latest = state.panel!;
      for (const entry of snap.agents) {
        if (snap.action === 'restore_removed') {
          const prof =
            entry.profile === 'readonly' || entry.profile === 'audit' || entry.profile === 'full'
              ? entry.profile
              : undefined;
          latest = await apiAddAgent(entry.id, prof, entry.compact);
          if (entry.profile === 'custom' && entry.tools) {
            latest = await apiSetAgentConfig({
              id: entry.id,
              profile: 'custom',
              tools: entry.tools,
              disallowedTools: entry.disallowedTools,
              skills: entry.skills,
              model: entry.model,
              commandExecutionPolicy: entry.commandExecutionPolicy,
              compact: entry.compact,
            });
          }
        } else {
          latest = await apiSetAgentConfig({
            id: entry.id,
            profile: entry.profile,
            tools: entry.tools,
            disallowedTools: entry.disallowedTools,
            skills: entry.skills,
            model: entry.model,
            commandExecutionPolicy: entry.commandExecutionPolicy,
            compact: entry.compact,
          });
        }
      }
      return latest;
    });
  },

  dismissUndo() {
    clearUndo();
    renderBanners(bannersHost, actions);
  },

  dismissError() {
    state.errorMsg = null;
    renderBanners(bannersHost, actions);
  },

  dismissStatus() {
    state.statusMsg = null;
    renderBanners(bannersHost, actions);
  },

  dismissReload() {
    state.showReloadNotice = false;
    renderBanners(bannersHost, actions);
  },

  retryConnect() {
    state.connectError = null;
    renderConnectState();
    void init();
  },

  toggleSelectActive(id: string) {
    if (state.selectedActiveIds.has(id)) state.selectedActiveIds.delete(id);
    else state.selectedActiveIds.add(id);
    activeTabCtrl.update();
  },

  toggleSelectCatalog(stem: string) {
    if (state.selectedCatalogStems.has(stem)) state.selectedCatalogStems.delete(stem);
    else state.selectedCatalogStems.add(stem);
    catalogTabCtrl.update();
  },

  clearSelection(kind) {
    if (kind === 'active') {
      state.selectedActiveIds.clear();
      activeTabCtrl.update();
    } else {
      state.selectedCatalogStems.clear();
      catalogTabCtrl.update();
    }
  },

  onActiveFilterChanged() {
    // ActiveTab already updated its list region in place — nothing else needs teardown
  },

  onCatalogFilterChanged(immediate = false) {
    clearSearchDebounce();
    if (immediate) {
      void loadCatalog(true);
    } else {
      searchDebounceTimer = window.setTimeout(() => {
        searchDebounceTimer = null;
        void loadCatalog(true);
      }, 150);
    }
  },

  notifyError(msg: string) {
    state.errorMsg = msg;
    renderBanners(bannersHost, actions);
  },
};

activeTabCtrl = createActiveTab(actions);
catalogTabCtrl = createCatalogTab(actions);
packsTabCtrl = createPacksTab(actions);
mainHost.append(activeTabCtrl.root, catalogTabCtrl.root, packsTabCtrl.root);

// Close active modal/drawer with Escape
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (state.editorAgentId) {
    actions.closeToolEditor();
  } else if (state.diffModalOpen) {
    actions.closeDiffModal();
  } else if (state.previewOpen) {
    actions.closePreview();
  }
});

// Register all MCP App handlers BEFORE app.connect() so no notification is missed
app.ontoolinput = () => {
  if (!state.connected) {
    renderConnectState();
  }
};

app.ontoolcancelled = () => {
  state.busyLabel = null;
  renderBanners(bannersHost, actions);
};

app.ontoolresult = (result) => {
  const payload = result.structuredContent as Partial<OpenPanelPayload> | undefined;
  const { shouldReloadCatalog, focusAgentId } = applyPanelPayload(payload);
  if (Array.isArray(payload?.activeAgents)) {
    hydratedFromToolResult = true;
  }
  renderAll();
  if (shouldReloadCatalog && state.panel?.catalogAvailable) {
    void loadCatalog(true);
  }
  if (state.tab === 'packs' && !state.recLoadedOnce) {
    void loadRecommendations();
  }
  if (focusAgentId) {
    void openPreviewInternal(focusAgentId, 'overview');
  }
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
  renderAll();
};

async function init(): Promise<void> {
  syncDocumentLocale();
  renderAll();
  try {
    await app.connect();
    state.connected = true;
    state.connectError = null;
    refreshHostCapabilities();
    applyHostContext();

    // Avoid redundant get_panel_state if ontoolresult already delivered full state
    const activeCount = state.panel?.activeAgents.length ?? 0;
    const needsFullHydrate =
      !hydratedFromToolResult ||
      !state.panel ||
      (state.panel.contextBudget.activeCount > activeCount);

    if (needsFullHydrate) {
      await loadState();
    }

    renderAll();

    if (state.tab === 'catalog' && state.panel?.catalogAvailable && !state.catalogLoadedOnce) {
      void loadCatalog(true);
    } else if (state.tab === 'packs' && !state.recLoadedOnce) {
      void loadRecommendations();
    }
  } catch (err) {
    state.connected = false;
    state.connectError = err instanceof Error ? err.message : String(err);
    renderAll();
  }
}

void init();
