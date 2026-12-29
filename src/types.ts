export type AgentProfile = 'readonly' | 'audit' | 'full' | 'auto' | 'custom';
export type ResolvedDefaultProfile = 'readonly' | 'audit' | 'full';
export type CatalogSource = 'git' | 'zip' | 'local' | 'missing';
export type PanelScope = 'global' | 'workspace';
export type PanelTab = 'active' | 'catalog' | 'packs';
export type UiLocale = 'en' | 'ru';
export type CatalogSort = 'relevance' | 'name' | 'division' | 'tokens';
export type ActiveSort = 'name' | 'division' | 'size' | 'usage';

export type CompatWarningCode =
  | 'needs_browser'
  | 'needs_subagents'
  | 'external_saas'
  | 'missing_scripts'
  | 'foreign_harness';

export interface CompatWarning {
  code: CompatWarningCode;
  label: string;
  detail: string;
}

export interface ProfileSpec {
  id: string;
  tools: string[];
  disallowedTools: string[];
  model?: string;
  commandExecutionPolicy?: string;
  description?: string;
}

export interface ActiveAgentItem {
  id: string;
  source: string;
  division: string;
  profile: AgentProfile;
  profileSource: string;
  description: string;
  tools: string[];
  disallowedTools: string[];
  skills: string[];
  model: string;
  commandExecutionPolicy: string;
  compact: boolean;
  color: string;
  emoji: string;
  vibe: string;
  fileExists: boolean;
  filePath: string;
  sizeKb: number;
  tokenEstimate: number;
  descTokens: number;
  drifted: boolean;
  locallyModified: boolean;
  hasOverlay: boolean;
  compatWarnings: CompatWarning[];
  usageCount: number;
  lastUsedAt: string | null;
  pairedWith: string[];
}

export interface DivisionSummary {
  id: string;
  label: string;
  color: string;
  count: number;
  activeCount: number;
}

export interface CatalogAgentItem {
  stem: string;
  source: string;
  division: string;
  rawName: string;
  description: string;
  defaultProfile: ResolvedDefaultProfile;
  resolvedTools: string[];
  profileSource: string;
  color: string;
  emoji: string;
  vibe: string;
  author: string;
  services: string[];
  compatWarnings: CompatWarning[];
  tokenEstimate: number;
  isActive: boolean;
  activeProfile?: AgentProfile;
  isFavorite: boolean;
}

export interface ContextBudget {
  activeCount: number;
  descChars: number;
  descTokens: number;
  promptTokens: number;
  status: 'ok' | 'warn' | 'high';
  softCapAgents: number;
  softCapTokens: number;
}

export interface PackGroup {
  group: string;
  activation: string;
  agents: string[];
}

export interface PackSummary {
  slug: string;
  title: string;
  description: string;
  source: 'builtin' | 'upstream';
  mode?: string;
  duration?: string;
  doc?: string;
  agents: string[];
  groups?: PackGroup[];
  installedCount: number;
  totalCount: number;
}

export interface RecommendationItem {
  stem: string;
  source: string;
  division: string;
  rawName: string;
  emoji: string;
  color: string;
  description: string;
  score: number;
  reasons: string[];
  matchedSignals: string[];
  defaultProfile: ResolvedDefaultProfile;
  isActive: boolean;
}

export interface AgentPreviewData {
  id: string;
  source: string;
  division: string;
  rawName: string;
  description: string;
  emoji: string;
  color: string;
  vibe: string;
  author: string;
  services: string[];
  profile: AgentProfile;
  profileSource: string;
  tools: string[];
  disallowedTools: string[];
  skills: string[];
  model: string;
  commandExecutionPolicy: string;
  compact: boolean;
  tokenEstimate: number;
  descTokens: number;
  isActive: boolean;
  fileExists: boolean;
  filePath?: string;
  sourcePath?: string;
  hasOverlay: boolean;
  overlayPath?: string;
  markdown: string;
  overlayMarkdown: string;
  upstreamDiff: string;
  drifted: boolean;
  locallyModified: boolean;
  compatWarnings: CompatWarning[];
  usageCount: number;
  lastUsedAt: string | null;
  pairedWith: string[];
}

export interface UpdateDiffItem {
  id: string;
  source: string;
  status: 'outdated' | 'locally_modified' | 'conflict' | 'new' | 'removed';
  diff: string;
}

export interface UpdateDiffPreview {
  scope: PanelScope;
  sourceRepo: string;
  catalogSource: CatalogSource;
  currentCommit?: string;
  upstreamCommit?: string;
  updateAvailable: boolean;
  items: UpdateDiffItem[];
  outdatedCount: number;
  locallyModifiedCount: number;
  summary: string;
}

export interface UiPreferences {
  locale?: UiLocale;
  defaultSort?: ActiveSort | CatalogSort;
  lastTab?: PanelTab;
  lastDivision?: string;
  hideActive?: boolean;
  defaultScope?: PanelScope;
}

export interface UndoAgentEntry {
  id: string;
  source: string;
  profile?: AgentProfile;
  tools?: string[];
  disallowedTools?: string[];
  skills?: string[];
  model?: string;
  commandExecutionPolicy?: string;
  compact?: boolean;
}

export interface UndoSnapshot {
  action: 'restore_removed' | 'remove_added' | 'restore_config';
  label: string;
  agents: UndoAgentEntry[];
}

export interface PanelState {
  scope: PanelScope;
  workspaceRoot?: string;
  workspaceManifestExists: boolean;
  pluginRoot: string;
  sourceRepo: string;
  catalogAvailable: boolean;
  catalogSource: CatalogSource;
  contextBudget: ContextBudget;
  packs: PackSummary[];
  favorites: string[];
  preferences: UiPreferences;
  profiles: ProfileSpec[];
  updateAvailable?: boolean;
  upstreamCommit?: string;
  usageTrackingEnabled: boolean;
  activeAgents: ActiveAgentItem[];
  divisions: DivisionSummary[];
  totalCatalogAgents: number;
  lastSummary?: string;
  needsReload?: boolean;
  error?: string;
  undo?: UndoSnapshot;
}

export interface CatalogBrowseResult {
  items: CatalogAgentItem[];
  totalMatches: number;
  offset: number;
  limit: number;
}

export interface OpenPanelPayload extends PanelState {
  initialTab?: PanelTab;
  initialDivision?: string;
  initialQuery?: string;
  focusAgentId?: string;
}
