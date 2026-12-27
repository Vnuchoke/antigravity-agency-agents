export type AgentProfile = 'audit' | 'full' | 'auto' | 'custom';
export type CatalogSource = 'git' | 'zip' | 'local' | 'missing';

export interface ActiveAgentItem {
  id: string;
  source: string;
  division: string;
  profile: AgentProfile;
  description: string;
  tools: string[];
  fileExists: boolean;
  filePath: string;
  sizeKb: number;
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
  defaultProfile: 'audit' | 'full';
  isActive: boolean;
  activeProfile?: AgentProfile;
}

export interface PanelState {
  pluginRoot: string;
  sourceRepo: string;
  catalogAvailable: boolean;
  catalogSource: CatalogSource;
  activeAgents: ActiveAgentItem[];
  divisions: DivisionSummary[];
  totalCatalogAgents: number;
  lastSummary?: string;
  needsReload?: boolean;
}

export interface CatalogBrowseResult {
  items: CatalogAgentItem[];
  totalMatches: number;
  offset: number;
  limit: number;
}
