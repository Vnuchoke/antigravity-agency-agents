import type {
  ActiveAgentItem,
  AgentPreviewData,
  AgentProfile,
  PanelScope,
  PanelTab,
  UiLocale,
} from '../../types.js';
import type { PreviewDrawerTab } from '../state.js';

export interface UiActions {
  switchTab: (tab: PanelTab) => void;
  switchScope: (scope: PanelScope) => void;
  initWorkspace: () => void;
  toggleLocale: (locale: UiLocale) => void;
  sync: () => void;
  openUpdateDiff: () => void;
  applyUpdate: (force: boolean) => void;
  closeDiffModal: () => void;
  fetchCatalog: () => void;
  loadCatalog: (reset: boolean) => void;
  loadRecommendations: () => void;
  addAgent: (id: string, profile?: 'readonly' | 'audit' | 'full') => void;
  removeAgent: (id: string) => void;
  setAgentProfile: (id: string, profile: 'readonly' | 'audit' | 'full', force?: boolean) => void;
  saveAgentConfig: (params: {
    id: string;
    profile?: AgentProfile;
    tools?: string[];
    disallowedTools?: string[];
    skills?: string[];
    model?: string;
    commandExecutionPolicy?: string;
    compact?: boolean;
  }) => void;
  bulkAction: (action: 'add' | 'remove' | 'set_profile', ids: string[], profile?: 'readonly' | 'audit' | 'full') => void;
  installPack: (slug: string) => void;
  toggleFavorite: (stem: string) => void;
  openPreview: (id: string, initialTab?: PreviewDrawerTab) => void;
  closePreview: () => void;
  setPreviewTab: (tab: PreviewDrawerTab) => void;
  saveOverlay: (id: string, content: string) => void;
  openToolEditor: (seed: ActiveAgentItem | AgentPreviewData) => void;
  closeToolEditor: () => void;
  attachOne: (agent: { id: string; description: string; source: string }) => void;
  attachSquad: (agents: Array<{ id: string; description: string; source: string }>) => void;
  runInNewChat: (agent: ActiveAgentItem | AgentPreviewData) => void;
  openFile: (filePath: string) => void;
  copyPrompt: (id: string, markdown?: string) => void;
  openExternal: (url: string) => void;
  performUndo: () => void;
  dismissUndo: () => void;
  dismissError: () => void;
  dismissStatus: () => void;
  dismissReload: () => void;
  retryConnect: () => void;
  toggleSelectActive: (id: string) => void;
  toggleSelectCatalog: (stem: string) => void;
  clearSelection: (kind: 'active' | 'catalog') => void;
  onActiveFilterChanged: () => void;
  onCatalogFilterChanged: (immediate?: boolean) => void;
  notifyError: (msg: string) => void;
}
