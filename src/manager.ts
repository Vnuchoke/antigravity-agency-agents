import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type {
  ActiveAgentItem,
  ActiveSort,
  AgentPreviewData,
  AgentProfile,
  CatalogAgentItem,
  CatalogBrowseResult,
  CatalogSort,
  CatalogSource,
  CompatWarning,
  ContextBudget,
  DivisionSummary,
  PackGroup,
  PackSummary,
  PanelScope,
  PanelState,
  ProfileSpec,
  RecommendationItem,
  ResolvedDefaultProfile,
  UiPreferences,
  UndoAgentEntry,
  UndoSnapshot,
  UpdateDiffItem,
  UpdateDiffPreview,
} from './types.js';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));

const ARCHIVE_MARKER_FILES = ['.agency-agents-archive-source.json', '.agency-archive.json'];
const BUILTIN_AGENTS = new Set(['self', 'research', 'browser', 'image-generator']);
const WINDOWS_RESERVED_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);
const AUDIT_DIVISIONS = new Set(['academic', 'research']);
const AUDIT_ROLE_TOKENS = new Set(['audit', 'auditor', 'review', 'reviewer']);
const SOFT_CAP_AGENTS = 15;
const SOFT_CAP_DESC_TOKENS = 3000;
const WORKSPACE_MANIFEST_REL = join('.agents', 'agency-agents.json');
const WORKSPACE_AGENTS_REL = join('.agents', 'agents');
const WORKSPACE_OVERLAYS_REL = join('.agents', 'agency-overlays');
const UNUSED_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const CANONICAL_TOOLS = [
  'read_file',
  'edit_file',
  'write_file',
  'run_command',
  'manage_task',
  'search_web',
  'send_message',
  'invoke_subagent',
  'run_workflow',
] as const;

export const CLAUDE_TOOL_MAP: Record<string, readonly string[]> = {
  read: ['read_file'],
  glob: ['read_file'],
  grep: ['read_file'],
  ls: ['read_file'],
  notebookread: ['read_file'],
  edit: ['edit_file'],
  multiedit: ['edit_file'],
  notebookedit: ['edit_file'],
  write: ['write_file'],
  bash: ['run_command', 'manage_task'],
  websearch: ['search_web'],
  webfetch: ['search_web'],
  agent: ['invoke_subagent'],
  task: ['invoke_subagent'],
};

const DEFAULT_PROFILES: Record<string, { tools: string[]; disallowedTools: string[]; description: string }> = {
  readonly: {
    tools: ['read_file', 'search_web', 'send_message'],
    disallowedTools: ['edit_file', 'write_file', 'run_command'],
    description: 'Read-only inspection and web search (no edits or commands).',
  },
  audit: {
    tools: ['read_file', 'run_command', 'manage_task', 'search_web', 'send_message'],
    disallowedTools: ['edit_file', 'write_file'],
    description: 'Audit & review with read, search, and sandboxed commands (no file edits).',
  },
  full: {
    tools: ['read_file', 'edit_file', 'write_file', 'run_command', 'manage_task', 'search_web', 'send_message'],
    disallowedTools: [],
    description: 'Full read/write/command implementation access.',
  },
};

const BUILTIN_PACKS: Array<{
  slug: string;
  title: string;
  description: string;
  agents: string[];
}> = [
  {
    slug: 'pr-review-squad',
    title: 'PR Review Squad',
    description: 'Parallel code review, AppSec auditing, and software architecture feedback.',
    agents: ['engineering-code-reviewer', 'security-appsec-engineer', 'engineering-software-architect'],
  },
  {
    slug: 'backend-data',
    title: 'Backend & Data',
    description: 'API design, database query optimization, and performance benchmarking.',
    agents: ['engineering-backend-architect', 'engineering-database-optimizer', 'testing-performance-benchmarker'],
  },
  {
    slug: 'security-audit',
    title: 'Security Audit',
    description: 'Focused security review pairing AppSec, code review, and DevOps hardening.',
    agents: ['security-appsec-engineer', 'engineering-code-reviewer', 'engineering-devops-automator'],
  },
  {
    slug: 'frontend-a11y',
    title: 'Frontend & Accessibility',
    description: 'Modern UI implementation, UX architecture, and accessibility verification.',
    agents: ['engineering-frontend-developer', 'design-ux-architect', 'testing-accessibility-auditor'],
  },
  {
    slug: 'devops-sre',
    title: 'DevOps & SRE',
    description: 'CI/CD automation, reliability engineering, observability, and runbooks.',
    agents: ['engineering-devops-automator', 'engineering-sre', 'engineering-technical-writer'],
  },
];

export type RawProfileDef =
  | string[]
  | {
      tools?: string[];
      disallowedTools?: string[];
      model?: string;
      commandExecutionPolicy?: string;
      description?: string;
    };

export interface ConfigEntry {
  source: string;
  name?: string;
  profile?: string;
  tools?: string[];
  disallowedTools?: string[];
  skills?: string[];
  model?: string;
  commandExecutionPolicy?: string;
  compact?: boolean;
}

export interface AgentsConfig {
  source_repo?: string;
  skills_dir?: string;
  opencode_agents_dir?: string;
  upstream_ref?: string;
  extends?: 'global';
  defaults?: {
    model?: string;
    commandExecutionPolicy?: string;
    subagent?: boolean;
    mainAgent?: boolean;
    adapter?: boolean;
    compact?: boolean;
  };
  profiles?: Record<string, RawProfileDef>;
  agents?: ConfigEntry[];
}

interface DivisionMeta {
  id: string;
  label: string;
  color: string;
}

export interface ParsedFrontmatter {
  fields: Record<string, string | string[]>;
  body: string;
}

interface CachedCatalogEntry {
  stem: string;
  source: string;
  division: string;
  rawName: string;
  nameSlug: string;
  description: string;
  sourceTools: string[];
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
  descTokens: number;
  sourceSha256: string;
  searchText: string;
}

interface RawRunbook {
  slug: string;
  title: string;
  summary?: string;
  mode?: string;
  duration?: string;
  doc?: string;
  roster?: Array<{ group?: string; activation?: string; agents?: string[] }>;
}

interface CatalogCache {
  sourceRepo: string;
  fingerprint: string;
  divisions: DivisionMeta[];
  entries: CachedCatalogEntry[];
  bySource: Map<string, CachedCatalogEntry>;
  byStem: Map<string, CachedCatalogEntry>;
  countByDivision: Map<string, number>;
  runbooks: RawRunbook[];
}

interface PythonRunner {
  exe: string;
  prefixArgs: string[];
}

export interface UsageRecord {
  count: number;
  lastUsedAt: string;
  pairedWith: Record<string, number>;
}

export interface UsageStore {
  version: 1;
  agents: Record<string, UsageRecord>;
  conversations?: Record<string, string[]>;
}

interface ProvenanceInfo {
  source?: string;
  sourceSha256?: string;
  renderedSha256?: string;
}

let catalogCache: CatalogCache | null = null;
let cachedPython: PythonRunner | null = null;
let mutationQueue: Promise<unknown> = Promise.resolve();
let pluginRootOverride: string | null = null;
let dataDirOverride: string | null = null;
let syncRunnerOverride: ((args: string[]) => Promise<string>) | null = null;

function resolveArgValue(prefix: string): string | null {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith(prefix)) {
      const value = arg.slice(prefix.length).trim();
      if (value && !value.includes('${')) {
        return resolve(value);
      }
    }
  }
  return null;
}

export function getPluginRoot(): string {
  if (pluginRootOverride) return pluginRootOverride;
  const fromArg = resolveArgValue('--plugin-root=');
  if (fromArg) return fromArg;
  const fromEnv = (process.env.AGENCY_AGENTS_PLUGIN_ROOT || '').trim();
  if (fromEnv && !fromEnv.includes('${')) return resolve(fromEnv);
  return resolve(__dirname, '..');
}

export function getDataDir(): string {
  if (dataDirOverride) return dataDirOverride;
  const fromArg = resolveArgValue('--data-dir=');
  if (fromArg) return fromArg;
  const fromEnv = (process.env.AGENCY_AGENTS_DATA_DIR || process.env.PLUGIN_DATA || '').trim();
  if (fromEnv && !fromEnv.includes('${')) return resolve(fromEnv);
  return join(getPluginRoot(), '.data');
}

/** Testing helper to override roots and sync runner cleanly. */
export function _setTestOverrides(opts: {
  pluginRoot?: string | null;
  dataDir?: string | null;
  syncRunner?: ((args: string[]) => Promise<string>) | null;
}): void {
  if ('pluginRoot' in opts) pluginRootOverride = opts.pluginRoot ?? null;
  if ('dataDir' in opts) dataDirOverride = opts.dataDir ?? null;
  if ('syncRunner' in opts) syncRunnerOverride = opts.syncRunner ?? null;
  catalogCache = null;
}

/** Serialize async mutations behind a FIFO promise queue. */
export function withMutationLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = mutationQueue.then(fn, fn);
  mutationQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function atomicWriteFile(filePath: string, content: string): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const suffix = `${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 10)}`;
  const tmpPath = join(dir, `.${basename(filePath)}.${suffix}.tmp`);
  let fd: number | null = null;
  try {
    fd = openSync(tmpPath, 'w', 0o600);
    const buf = Buffer.from(content, 'utf-8');
    let written = 0;
    while (written < buf.length) {
      written += writeSync(fd, buf, written, buf.length - written);
    }
    try {
      fsyncSync(fd);
    } catch {
      // ignore fsync unsupported on virtual filesystems
    }
    closeSync(fd);
    fd = null;
    try {
      renameSync(tmpPath, filePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (process.platform === 'win32' && (code === 'EPERM' || code === 'EBUSY')) {
        rmSync(filePath, { force: true });
        renameSync(tmpPath, filePath);
      } else {
        throw err;
      }
    }
  } catch (err) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // ignore close error
      }
    }
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function assertContained(baseDir: string, targetPath: string, label = 'path'): string {
  const base = resolve(baseDir);
  const target = resolve(targetPath);
  const rel = relative(base, target);
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Unsafe ${label} outside allowed directory: ${targetPath}`);
  }
  return target;
}

export function validateAgentId(agentId: string): string {
  if (typeof agentId !== 'string') {
    throw new Error('Agent ID must be a string.');
  }
  const id = agentId.trim();
  if (!id) {
    throw new Error('Agent ID cannot be empty.');
  }
  if (id.length > 120) {
    throw new Error(`Agent ID is too long (max 120 characters): "${id.slice(0, 40)}..."`);
  }
  if (id !== agentId) {
    throw new Error(`Agent ID must not have leading or trailing whitespace: ${JSON.stringify(agentId)}`);
  }
  if (/[\x00-\x1f\x7f]/.test(id)) {
    throw new Error('Agent ID must not contain control characters.');
  }
  if (id.startsWith('-')) {
    throw new Error(`Agent ID must not start with "-": ${id}`);
  }
  if (id.includes(',') || id.includes('/') || id.includes('\\') || id.includes('..')) {
    throw new Error(`Agent ID contains forbidden characters: ${id}`);
  }
  if (/[\s:#"'[\]{}&*?|><%@`]/.test(id)) {
    throw new Error(`Agent ID contains unsupported YAML or filename characters: ${id}`);
  }
  if (id.endsWith('.')) {
    throw new Error(`Agent ID must not end with a dot: ${id}`);
  }
  const baseCheck = id.split('.')[0]?.toLowerCase() ?? '';
  if (WINDOWS_RESERVED_NAMES.has(baseCheck)) {
    throw new Error(`Agent ID uses a reserved Windows device name: ${id}`);
  }
  if (BUILTIN_AGENTS.has(id.toLowerCase())) {
    throw new Error(`Agent ID "${id}" collides with an Antigravity built-in subagent.`);
  }
  return id;
}

/** Validate a user-supplied lookup identifier (stem, slug, or relative source path) against CSV/flag injection. */
export function validateIdentifierInput(raw: string): string {
  if (typeof raw !== 'string') throw new Error('Identifier must be a string.');
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('Identifier cannot be empty.');
  if (trimmed.length > 200) throw new Error('Identifier exceeds maximum length (200 chars).');
  if (/[\x00-\x1f\x7f]/.test(trimmed)) throw new Error('Identifier contains control characters.');
  if (trimmed.startsWith('-')) throw new Error(`Identifier must not start with "-": ${trimmed}`);
  if (trimmed.includes(',')) throw new Error(`Identifier must not contain commas: ${trimmed}`);
  if (trimmed.split(/[\\/]+/).includes('..')) throw new Error(`Identifier must not contain path traversal "..": ${trimmed}`);
  return trimmed;
}

function expandHome(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return join(homedir(), trimmed.slice(2));
  }
  return resolve(trimmed);
}

function normalizeRelSource(value: string): string {
  return value.replace(/\\/g, '/').trim().replace(/^(?:\.\/)+/, '');
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function stripMdExt(filePath: string): string {
  const base = basename(filePath);
  return base.toLowerCase().endsWith('.md') ? base.slice(0, -3) : base;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf-8').digest('hex');
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

function unquoteYamlScalar(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    return v
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\r/g, '\r')
      .replace(/\\(["\\])/g, '$1');
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

export function parseToolsValue(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  let items: string[];
  if (Array.isArray(raw)) {
    items = raw;
  } else {
    let stripped = raw.trim();
    if (!stripped || stripped === '[]') return [];
    if (stripped.startsWith('[') && stripped.endsWith(']')) {
      stripped = stripped.slice(1, -1);
    }
    items = stripped.split(',');
  }
  const result: string[] = [];
  for (const item of items) {
    const cleaned = unquoteYamlScalar(String(item));
    if (cleaned) result.push(cleaned);
  }
  return result;
}

export function parseFrontmatterDocument(text: string): ParsedFrontmatter {
  const normalized = text.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);
  if (lines.length === 0 || lines[0] !== '---') {
    return { fields: {}, body: normalized };
  }
  let closingIdx = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '---') {
      closingIdx = i;
      break;
    }
  }
  if (closingIdx === -1) {
    return { fields: {}, body: normalized };
  }

  const fmLines = lines.slice(1, closingIdx);
  const body = lines.slice(closingIdx + 1).join('\n');
  const fields: Record<string, string | string[]> = {};
  let currentKey: string | null = null;
  let currentParts: string[] = [];
  let currentList: string[] | null = null;
  let blockMode: '>' | '|' | null = null;
  let blockIndent: number | null = null;

  const flush = (): void => {
    if (!currentKey) return;
    if (currentList !== null) {
      fields[currentKey] = currentList;
    } else if (blockMode === '|') {
      fields[currentKey] = currentParts.join('\n').replace(/\s+$/, '');
    } else if (blockMode === '>') {
      // Preserve paragraph breaks (empty entries -> newline boundary)
      const paragraphs: string[] = [];
      let cur: string[] = [];
      for (const p of currentParts) {
        if (p === '') {
          if (cur.length) paragraphs.push(cur.join(' '));
          cur = [];
        } else {
          cur.push(p);
        }
      }
      if (cur.length) paragraphs.push(cur.join(' '));
      fields[currentKey] = paragraphs.join('\n\n').trim();
    } else {
      fields[currentKey] = unquoteYamlScalar(currentParts.filter(Boolean).join(' '));
    }
    currentKey = null;
    currentParts = [];
    currentList = null;
    blockMode = null;
    blockIndent = null;
  };

  const keyRe = /^([A-Za-z0-9_-]+):\s*(.*)$/;
  const listItemRe = /^\s*-\s+(.*)$/;
  const nestedMapRe = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/;

  for (const line of fmLines) {
    if (currentKey !== null && (line.startsWith(' ') || line.startsWith('\t'))) {
      if (blockMode === '|') {
        if (blockIndent === null) {
          const m = /^(\s+)/.exec(line);
          blockIndent = m?.[1] ? m[1].length : 0;
        }
        currentParts.push(line.slice(Math.min(blockIndent, line.length)));
        continue;
      }
      if (blockMode === '>') {
        const stripped = line.trim();
        currentParts.push(stripped);
        continue;
      }
      const listMatch = listItemRe.exec(line);
      if (listMatch && listMatch[1] !== undefined && (currentList !== null || currentParts.length === 0)) {
        if (currentList === null) currentList = [];
        currentList.push(unquoteYamlScalar(listMatch[1]));
        continue;
      }
      const nestedMatch = nestedMapRe.exec(line);
      if (nestedMatch && nestedMatch[1] !== undefined && (currentList !== null || currentParts.length === 0)) {
        if (currentList === null) currentList = [];
        currentList.push(nestedMatch[1]);
        continue;
      }
      const stripped = line.trim();
      if (stripped) currentParts.push(stripped);
      continue;
    }

    if (currentKey !== null && blockMode === null && (currentList !== null || currentParts.length === 0)) {
      const listMatch = listItemRe.exec(line);
      if (listMatch && listMatch[1] !== undefined && !line.startsWith(' ') && !line.startsWith('\t')) {
        if (currentList === null) currentList = [];
        currentList.push(unquoteYamlScalar(listMatch[1]));
        continue;
      }
    }

    const match = keyRe.exec(line);
    if (match && match[1] !== undefined && match[2] !== undefined) {
      flush();
      currentKey = match[1];
      const rest = match[2].trim();
      if (rest === '>' || rest === '>-' || rest === '|' || rest === '|-') {
        blockMode = rest[0] as '>' | '|';
      } else if (rest === '[]') {
        currentList = [];
      } else if (rest) {
        currentParts = [rest];
      }
    } else if (currentKey !== null && !line.trim() && (blockMode === '|' || blockMode === '>')) {
      currentParts.push('');
    }
  }

  flush();
  return { fields, body };
}

export function mapSourceTools(sourceTools: readonly string[]): string[] {
  const mapped = new Set<string>(['send_message']);
  for (const raw of sourceTools) {
    const key = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    const targets = CLAUDE_TOOL_MAP[key];
    if (targets) {
      for (const t of targets) mapped.add(t);
    }
  }
  return CANONICAL_TOOLS.filter((t) => mapped.has(t));
}

export function inferDefaultProfile(
  division: string,
  stem: string,
  rawName: string,
): ResolvedDefaultProfile {
  if (AUDIT_DIVISIONS.has(division.toLowerCase())) return 'audit';
  const stemLower = stem.toLowerCase();
  const slugLower = slugify(rawName || stem);
  if (stemLower.includes('security-audit') || slugLower.includes('security-audit')) return 'audit';
  const tokens = `${stemLower} ${slugLower}`.split(/[^a-z0-9]+/);
  for (const token of tokens) {
    if (AUDIT_ROLE_TOKENS.has(token)) return 'audit';
  }
  return 'full';
}

export function normalizeProfileDefs(
  rawProfiles?: Record<string, RawProfileDef>,
): Record<string, { tools: string[]; disallowedTools: string[]; model?: string; commandExecutionPolicy?: string; description?: string }> {
  const result: Record<string, { tools: string[]; disallowedTools: string[]; model?: string; commandExecutionPolicy?: string; description?: string }> = {};
  for (const [key, val] of Object.entries(DEFAULT_PROFILES)) {
    result[key] = { ...val, tools: [...val.tools], disallowedTools: [...val.disallowedTools] };
  }
  if (!rawProfiles) return result;
  for (const [key, def] of Object.entries(rawProfiles)) {
    if (Array.isArray(def)) {
      result[key] = {
        tools: [...def],
        disallowedTools: DEFAULT_PROFILES[key]?.disallowedTools ? [...DEFAULT_PROFILES[key].disallowedTools] : [],
        description: DEFAULT_PROFILES[key]?.description,
      };
    } else if (def && typeof def === 'object') {
      result[key] = {
        tools: Array.isArray(def.tools) ? [...def.tools] : [...(DEFAULT_PROFILES[key]?.tools ?? [])],
        disallowedTools: Array.isArray(def.disallowedTools)
          ? [...def.disallowedTools]
          : [...(DEFAULT_PROFILES[key]?.disallowedTools ?? [])],
        ...(def.model ? { model: def.model } : {}),
        ...(def.commandExecutionPolicy ? { commandExecutionPolicy: def.commandExecutionPolicy } : {}),
        ...(def.description ? { description: def.description } : DEFAULT_PROFILES[key]?.description ? { description: DEFAULT_PROFILES[key].description } : {}),
      };
    }
  }
  return result;
}

export function resolveCatalogTools(
  division: string,
  stem: string,
  rawName: string,
  sourceTools: readonly string[],
  profiles: ReturnType<typeof normalizeProfileDefs>,
): { defaultProfile: ResolvedDefaultProfile; resolvedTools: string[]; profileSource: string } {
  const heuristic = inferDefaultProfile(division, stem, rawName);
  if (sourceTools.length > 0) {
    const mapped = mapSourceTools(sourceTools);
    const hasEdit = mapped.includes('edit_file') || mapped.includes('write_file');
    const hasCmd = mapped.includes('run_command');
    const derivedProfile: ResolvedDefaultProfile = hasEdit ? 'full' : hasCmd ? 'audit' : 'readonly';
    return {
      defaultProfile: derivedProfile,
      resolvedTools: mapped,
      profileSource: 'frontmatter:tools',
    };
  }
  return {
    defaultProfile: heuristic,
    resolvedTools: [...(profiles[heuristic]?.tools ?? DEFAULT_PROFILES['full']!.tools)],
    profileSource: `auto:${heuristic}`,
  };
}

export function detectCompatWarnings(
  fields: Record<string, string | string[]>,
  body: string,
  sourceTools: readonly string[],
): CompatWarning[] {
  const warnings: CompatWarning[] = [];
  const lowerBody = body.toLowerCase();
  const services = Array.isArray(fields.services) ? fields.services : [];

  if (/\b(playwright|puppeteer|selenium|browser-use|browser_navigate|mcp__browser)\b/.test(lowerBody)) {
    warnings.push({
      code: 'needs_browser',
      label: 'Needs Browser',
      detail: 'References browser automation tools (use Antigravity browser subagent when available).',
    });
  }

  const toolsLower = sourceTools.map((t) => t.toLowerCase());
  if (
    toolsLower.includes('agent') ||
    toolsLower.includes('task') ||
    /\b(invoke_subagent|agents-orchestrator|spawn(?:ing)?\s+(?:a\s+)?subagent|multi-agent\s+swarm)\b/.test(lowerBody)
  ) {
    warnings.push({
      code: 'needs_subagents',
      label: 'Needs Subagents',
      detail: 'Designed to orchestrate or delegate work to other subagents.',
    });
  }

  if (
    services.length > 0 ||
    /\b(STRIPE_API_KEY|LINEAR_API_KEY|JIRA_TOKEN|NOTION_TOKEN|SLACK_BOT_TOKEN|FIGMA_TOKEN|HUBSPOT_API_KEY|SALESFORCE_|TWILIO_|SENDGRID_API_KEY)\b/.test(body)
  ) {
    warnings.push({
      code: 'external_saas',
      label: 'External SaaS',
      detail: services.length > 0
        ? `Requires external service integration(s): ${services.join(', ')}.`
        : 'References external SaaS API keys or integrations.',
    });
  }

  if (/(?:\.\/|`)scripts\/[A-Za-z0-9_.-]+\.(?:sh|py|js|ts)/.test(body)) {
    warnings.push({
      code: 'missing_scripts',
      label: 'References Scripts',
      detail: 'References local scripts/ paths that may not exist in the target workspace.',
    });
  }

  if (
    /\b(CLAUDE\.md|\.claude\/|TodoWrite|MultiEdit|NotebookEdit|NotebookRead|WebFetch|\.cursorrules)\b/.test(body) ||
    /mcp__[a-z0-9_-]+__/.test(body)
  ) {
    warnings.push({
      code: 'foreign_harness',
      label: 'Foreign Harness Refs',
      detail: 'Contains Claude Code/Cursor-specific tool or config references.',
    });
  }

  return warnings;
}

function parseProvenance(text: string): ProvenanceInfo {
  const re = /<!--\s*agency-agents:([^>]*?)-->/g;
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    last = m;
  }
  if (!last || !last[1]) return {};
  const attrs = last[1];
  const info: ProvenanceInfo = {};
  const sourceMatch = /source=([^\s]+)/.exec(attrs);
  const srcShaMatch = /source_sha256=([0-9a-fA-F]{16,64})/.exec(attrs);
  const rndShaMatch = /rendered_sha256=([0-9a-fA-F]{16,64})/.exec(attrs);
  if (sourceMatch?.[1]) info.source = sourceMatch[1];
  if (srcShaMatch?.[1]) info.sourceSha256 = srcShaMatch[1].toLowerCase();
  if (rndShaMatch?.[1]) info.renderedSha256 = rndShaMatch[1].toLowerCase();
  return info;
}

function stripTrailingProvenance(text: string): string {
  return text.replace(/\n*<!--\s*agency-agents:[^>]*?-->\s*$/, '\n');
}

function safeReadJson<T>(filePath: string): { ok: true; data: T } | { ok: false; error: string } {
  try {
    if (!existsSync(filePath)) {
      return { ok: false, error: `File not found: ${filePath}` };
    }
    const raw = readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
    return { ok: true, data: JSON.parse(raw) as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function readGlobalConfig(): { config: AgentsConfig; error?: string } {
  const cfgPath = join(getPluginRoot(), 'agents.json');
  const res = safeReadJson<AgentsConfig>(cfgPath);
  if (!res.ok) {
    return { config: { source_repo: '~/.agency-agents', agents: [] }, error: `Failed to read agents.json: ${res.error}` };
  }
  return { config: res.data };
}

function getWorkspacePaths(workspaceRoot?: string): { root?: string; manifestPath?: string; agentsDir?: string; overlaysDir?: string } {
  const clean = (workspaceRoot || '').trim();
  if (!clean || clean.includes('${')) return {};
  const root = resolve(clean);
  return {
    root,
    manifestPath: join(root, WORKSPACE_MANIFEST_REL),
    agentsDir: join(root, WORKSPACE_AGENTS_REL),
    overlaysDir: join(root, WORKSPACE_OVERLAYS_REL),
  };
}

function readEffectiveConfig(scope: PanelScope, workspaceRoot?: string): {
  config: AgentsConfig;
  configPath: string;
  agentsDir: string;
  overlaysDir: string;
  workspaceManifestExists: boolean;
  error?: string;
} {
  const pluginRoot = getPluginRoot();
  const globalRes = readGlobalConfig();
  const globalConfigPath = join(pluginRoot, 'agents.json');
  const globalAgentsDir = join(pluginRoot, 'agents');
  const globalOverlaysDir = join(pluginRoot, 'overlays');

  if (scope === 'workspace') {
    const ws = getWorkspacePaths(workspaceRoot);
    if (ws.root && ws.manifestPath && ws.agentsDir && ws.overlaysDir) {
      const exists = existsSync(ws.manifestPath);
      if (exists) {
        const wsRes = safeReadJson<AgentsConfig>(ws.manifestPath);
        if (!wsRes.ok) {
          return {
            config: { source_repo: globalRes.config.source_repo, agents: [] },
            configPath: ws.manifestPath,
            agentsDir: ws.agentsDir,
            overlaysDir: ws.overlaysDir,
            workspaceManifestExists: true,
            error: `Failed to read workspace manifest: ${wsRes.error}`,
          };
        }
        const wsCfg = wsRes.data;
        const mergedProfiles = {
          ...(globalRes.config.profiles ?? {}),
          ...(wsCfg.profiles ?? {}),
        };
        let mergedAgents = Array.isArray(wsCfg.agents) ? [...wsCfg.agents] : [];
        if (wsCfg.extends === 'global') {
          const seen = new Set(mergedAgents.map((e) => normalizeRelSource(e.source).toLowerCase()));
          const inherited = (globalRes.config.agents ?? []).filter(
            (e) => !seen.has(normalizeRelSource(e.source).toLowerCase()),
          );
          mergedAgents = [...inherited, ...mergedAgents];
        }
        return {
          config: {
            source_repo: wsCfg.source_repo || globalRes.config.source_repo || '~/.agency-agents',
            skills_dir: wsCfg.skills_dir || globalRes.config.skills_dir,
            upstream_ref: wsCfg.upstream_ref || globalRes.config.upstream_ref,
            extends: wsCfg.extends,
            defaults: { ...(globalRes.config.defaults ?? {}), ...(wsCfg.defaults ?? {}) },
            profiles: mergedProfiles,
            agents: mergedAgents,
          },
          configPath: ws.manifestPath,
          agentsDir: ws.agentsDir,
          overlaysDir: ws.overlaysDir,
          workspaceManifestExists: true,
        };
      }
      return {
        config: {
          source_repo: globalRes.config.source_repo || '~/.agency-agents',
          defaults: globalRes.config.defaults,
          profiles: globalRes.config.profiles,
          agents: [],
        },
        configPath: ws.manifestPath,
        agentsDir: ws.agentsDir,
        overlaysDir: ws.overlaysDir,
        workspaceManifestExists: false,
      };
    }
  }

  return {
    config: globalRes.config,
    configPath: globalConfigPath,
    agentsDir: globalAgentsDir,
    overlaysDir: globalOverlaysDir,
    workspaceManifestExists: Boolean(workspaceRoot && existsSync(join(resolve(workspaceRoot), WORKSPACE_MANIFEST_REL))),
    ...(globalRes.error ? { error: globalRes.error } : {}),
  };
}

function getOverlayPath(id: string, overlaysDir: string): string {
  const safeId = validateAgentId(id);
  return assertContained(overlaysDir, join(overlaysDir, `${safeId}.md`), 'overlay path');
}

function detectCatalogSource(sourceRepo: string): CatalogSource {
  if (!existsSync(sourceRepo)) return 'missing';
  if (existsSync(join(sourceRepo, '.git')) && existsSync(join(sourceRepo, 'divisions.json'))) return 'git';
  for (const marker of ARCHIVE_MARKER_FILES) {
    if (existsSync(join(sourceRepo, marker)) && existsSync(join(sourceRepo, 'divisions.json'))) return 'zip';
  }
  if (existsSync(join(sourceRepo, 'divisions.json'))) return 'local';
  return 'missing';
}

function walkMarkdownFiles(dir: string, out: string[] = [], visitedReal = new Set<string>()): string[] {
  let real: string;
  try {
    real = realpathSync(dir);
  } catch {
    return out;
  }
  if (visitedReal.has(real)) return out;
  visitedReal.add(real);

  let items;
  try {
    items = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const item of items) {
    const full = join(dir, item.name);
    let st;
    try {
      st = statSync(full); // follows symlinks safely
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walkMarkdownFiles(full, out, visitedReal);
    } else if (st.isFile() && item.name.toLowerCase().endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function statFingerprint(filePath: string): string {
  try {
    const st = statSync(filePath);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '-';
  }
}

function computeCatalogFingerprint(sourceRepo: string): string {
  const parts: string[] = [
    statFingerprint(join(sourceRepo, 'divisions.json')),
    statFingerprint(join(sourceRepo, '.git', 'HEAD')),
    statFingerprint(join(sourceRepo, '.git', 'packed-refs')),
    statFingerprint(join(sourceRepo, '.git', 'index')),
    statFingerprint(join(sourceRepo, 'strategy', 'runbooks.json')),
  ];
  for (const marker of ARCHIVE_MARKER_FILES) {
    parts.push(statFingerprint(join(sourceRepo, marker)));
  }
  try {
    const divJson = JSON.parse(readFileSync(join(sourceRepo, 'divisions.json'), 'utf-8').replace(/^\uFEFF/, '')) as {
      divisions?: Record<string, unknown>;
    };
    for (const divId of Object.keys(divJson.divisions ?? {}).sort()) {
      parts.push(`${divId}=${statFingerprint(join(sourceRepo, divId))}`);
    }
  } catch {
    parts.push('bad-div');
  }
  return parts.join('|');
}

function loadRunbooks(sourceRepo: string): RawRunbook[] {
  const rbPath = join(sourceRepo, 'strategy', 'runbooks.json');
  const res = safeReadJson<{ runbooks?: RawRunbook[] }>(rbPath);
  if (!res.ok || !Array.isArray(res.data.runbooks)) return [];
  return res.data.runbooks.filter((rb) => rb && typeof rb.slug === 'string' && typeof rb.title === 'string');
}

function loadCatalogCache(sourceRepo: string, profiles: ReturnType<typeof normalizeProfileDefs>): CatalogCache | null {
  const divisionsFile = join(sourceRepo, 'divisions.json');
  if (!existsSync(divisionsFile)) {
    catalogCache = null;
    return null;
  }

  const fingerprint = computeCatalogFingerprint(sourceRepo);
  if (catalogCache && catalogCache.sourceRepo === sourceRepo && catalogCache.fingerprint === fingerprint) {
    return catalogCache;
  }

  const divRes = safeReadJson<{ divisions?: Record<string, { label?: string; color?: string }> }>(divisionsFile);
  if (!divRes.ok || !divRes.data.divisions || typeof divRes.data.divisions !== 'object') {
    catalogCache = null;
    return null;
  }

  const divObj = divRes.data.divisions;
  const divisions: DivisionMeta[] = Object.keys(divObj)
    .sort()
    .map((id) => ({
      id,
      label: typeof divObj[id]?.label === 'string' && divObj[id].label ? divObj[id].label! : id,
      color: typeof divObj[id]?.color === 'string' && divObj[id].color ? divObj[id].color! : '#6366F1',
    }));

  const entries: CachedCatalogEntry[] = [];
  const bySource = new Map<string, CachedCatalogEntry>();
  const byStem = new Map<string, CachedCatalogEntry>();
  const countByDivision = new Map<string, number>();

  for (const div of divisions) {
    const divDir = join(sourceRepo, div.id);
    if (!existsSync(divDir)) {
      countByDivision.set(div.id, 0);
      continue;
    }
    const mdFiles = walkMarkdownFiles(divDir).sort();
    let count = 0;
    for (const filePath of mdFiles) {
      let text: string;
      try {
        text = readFileSync(filePath, 'utf-8');
      } catch {
        continue;
      }
      const normalized = text.replace(/^\uFEFF/, '');
      const firstNl = normalized.indexOf('\n');
      const firstLine = (firstNl === -1 ? normalized : normalized.slice(0, firstNl)).replace(/\r$/, '');
      if (firstLine !== '---') continue;

      const { fields, body } = parseFrontmatterDocument(normalized);
      const rawDesc = fields.description;
      const descStr = Array.isArray(rawDesc) ? rawDesc.join(' ') : rawDesc || '';
      const description = descStr.replace(/\s+/g, ' ').trim();
      if (!description) continue;

      const stem = stripMdExt(filePath);
      const rawName = typeof fields.name === 'string' && fields.name.trim() ? fields.name.trim() : stem;
      const nameSlug = slugify(rawName || stem);
      const source = normalizeRelSource(relative(sourceRepo, filePath));
      const sourceTools = parseToolsValue(fields.tools);
      const { defaultProfile, resolvedTools, profileSource } = resolveCatalogTools(
        div.id,
        stem,
        rawName,
        sourceTools,
        profiles,
      );
      const color = typeof fields.color === 'string' && fields.color.trim() ? fields.color.trim() : div.color;
      const emoji = typeof fields.emoji === 'string' ? fields.emoji.trim() : '';
      const vibe = typeof fields.vibe === 'string' ? fields.vibe.trim() : '';
      const author = typeof fields.author === 'string' ? fields.author.trim() : '';
      const services = Array.isArray(fields.services)
        ? fields.services
        : typeof fields.services === 'string' && fields.services.trim()
          ? parseToolsValue(fields.services)
          : [];
      const compatWarnings = detectCompatWarnings(fields, body, sourceTools);
      const bodySnippet = body.slice(0, 6000).toLowerCase();

      const item: CachedCatalogEntry = {
        stem,
        source,
        division: div.id,
        rawName,
        nameSlug,
        description,
        sourceTools,
        defaultProfile,
        resolvedTools,
        profileSource,
        color,
        emoji,
        vibe,
        author,
        services,
        compatWarnings,
        tokenEstimate: estimateTokens(body),
        descTokens: estimateTokens(description),
        sourceSha256: sha256Hex(normalized),
        searchText: `${stem} ${rawName} ${div.id} ${div.label} ${vibe} ${services.join(' ')} ${description} ${bodySnippet}`.toLowerCase(),
      };
      entries.push(item);
      bySource.set(source.toLowerCase(), item);
      byStem.set(stem.toLowerCase(), item);
      count += 1;
    }
    countByDivision.set(div.id, count);
  }

  const runbooks = loadRunbooks(sourceRepo);
  catalogCache = { sourceRepo, fingerprint, divisions, entries, bySource, byStem, countByDivision, runbooks };
  return catalogCache;
}

function getPreferencesPath(): string {
  return join(getDataDir(), 'preferences.json');
}

function getFavoritesPath(): string {
  return join(getDataDir(), 'favorites.json');
}

function getUsagePath(): string {
  return join(getDataDir(), 'usage.json');
}

export function readPreferences(): UiPreferences {
  const res = safeReadJson<UiPreferences>(getPreferencesPath());
  return res.ok && res.data && typeof res.data === 'object' ? res.data : {};
}

export function readFavorites(): string[] {
  const res = safeReadJson<{ favorites?: string[] } | string[]>(getFavoritesPath());
  if (!res.ok) return [];
  const raw = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.favorites) ? res.data.favorites : [];
  return [...new Set(raw.filter((s): s is string => typeof s === 'string' && s.trim().length > 0))];
}

export function readUsageStore(): UsageStore {
  const res = safeReadJson<UsageStore>(getUsagePath());
  if (!res.ok || !res.data || typeof res.data.agents !== 'object') {
    return { version: 1, agents: {} };
  }
  return {
    version: 1,
    agents: res.data.agents ?? {},
    ...(res.data.conversations ? { conversations: res.data.conversations } : {}),
  };
}

function resolveEntryProfile(entry: ConfigEntry): AgentProfile {
  if (Array.isArray(entry.tools)) return 'custom';
  if (entry.profile === 'readonly' || entry.profile === 'audit' || entry.profile === 'full') {
    return entry.profile;
  }
  return 'auto';
}

export function computeContextBudget(activeAgents: readonly ActiveAgentItem[]): ContextBudget {
  let descChars = 0;
  let descTokens = 0;
  let promptTokens = 0;
  for (const agent of activeAgents) {
    descChars += agent.description.length;
    descTokens += agent.descTokens;
    promptTokens += agent.tokenEstimate;
  }
  const activeCount = activeAgents.length;
  let status: 'ok' | 'warn' | 'high' = 'ok';
  if (activeCount > SOFT_CAP_AGENTS + 5 || descTokens > SOFT_CAP_DESC_TOKENS * 1.5) {
    status = 'high';
  } else if (activeCount > SOFT_CAP_AGENTS || descTokens > SOFT_CAP_DESC_TOKENS) {
    status = 'warn';
  }
  return {
    activeCount,
    descChars,
    descTokens,
    promptTokens,
    status,
    softCapAgents: SOFT_CAP_AGENTS,
    softCapTokens: SOFT_CAP_DESC_TOKENS,
  };
}

function buildPacks(cache: CatalogCache | null, activeStems: Set<string>): PackSummary[] {
  const packs: PackSummary[] = [];
  for (const bp of BUILTIN_PACKS) {
    const validAgents = cache ? bp.agents.filter((s) => cache.byStem.has(s.toLowerCase())) : bp.agents;
    const installedCount = validAgents.filter((s) => activeStems.has(s.toLowerCase())).length;
    packs.push({
      slug: bp.slug,
      title: bp.title,
      description: bp.description,
      source: 'builtin',
      agents: validAgents,
      installedCount,
      totalCount: validAgents.length,
    });
  }
  if (cache) {
    for (const rb of cache.runbooks) {
      const groups: PackGroup[] = (rb.roster ?? []).map((g) => ({
        group: g.group || 'Team',
        activation: g.activation || 'always',
        agents: Array.isArray(g.agents) ? g.agents : [],
      }));
      const flat = [...new Set(groups.flatMap((g) => g.agents))];
      const installedCount = flat.filter((s) => activeStems.has(s.toLowerCase())).length;
      packs.push({
        slug: rb.slug,
        title: rb.title,
        description: rb.summary || rb.title,
        source: 'upstream',
        ...(rb.mode ? { mode: rb.mode } : {}),
        ...(rb.duration ? { duration: rb.duration } : {}),
        ...(rb.doc ? { doc: rb.doc } : {}),
        agents: flat,
        groups,
        installedCount,
        totalCount: flat.length,
      });
    }
  }
  return packs;
}

function readGitCommit(repoDir: string): string | undefined {
  const headFile = join(repoDir, '.git', 'HEAD');
  if (!existsSync(headFile)) return undefined;
  try {
    const head = readFileSync(headFile, 'utf-8').trim();
    if (!head.startsWith('ref:')) return head.slice(0, 12);
    const refPath = join(repoDir, '.git', head.slice(4).trim());
    if (existsSync(refPath)) {
      return readFileSync(refPath, 'utf-8').trim().slice(0, 12);
    }
    const packed = join(repoDir, '.git', 'packed-refs');
    if (existsSync(packed)) {
      const refName = head.slice(4).trim();
      for (const line of readFileSync(packed, 'utf-8').split(/\r?\n/)) {
        if (line.endsWith(` ${refName}`)) return line.split(' ')[0]?.slice(0, 12);
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function toProfileSpecs(profiles: ReturnType<typeof normalizeProfileDefs>): ProfileSpec[] {
  return Object.entries(profiles).map(([id, def]) => ({
    id,
    tools: def.tools,
    disallowedTools: def.disallowedTools,
    ...(def.model ? { model: def.model } : {}),
    ...(def.commandExecutionPolicy ? { commandExecutionPolicy: def.commandExecutionPolicy } : {}),
    ...(def.description ? { description: def.description } : {}),
  }));
}

export function loadPanelState(opts: {
  scope?: PanelScope;
  workspaceRoot?: string;
  lastSummary?: string;
  needsReload?: boolean;
  error?: string;
  undo?: UndoSnapshot;
} = {}): PanelState {
  const scope: PanelScope = opts.scope === 'workspace' && opts.workspaceRoot ? 'workspace' : 'global';
  const pluginRoot = getPluginRoot();
  const effective = readEffectiveConfig(scope, opts.workspaceRoot);
  const cfg = effective.config;
  const profiles = normalizeProfileDefs(cfg.profiles);
  const sourceRepo = expandHome(cfg.source_repo || '~/.agency-agents');
  const catalogSource = detectCatalogSource(sourceRepo);
  const cache = catalogSource !== 'missing' ? loadCatalogCache(sourceRepo, profiles) : null;
  const activeEntries = Array.isArray(cfg.agents) ? cfg.agents : [];
  const favorites = readFavorites();
  const preferences = readPreferences();
  const usage = readUsageStore();

  const activeByDivision = new Map<string, number>();
  const activeStems = new Set<string>();
  const activeAgents: ActiveAgentItem[] = [];

  for (const entry of activeEntries) {
    const source = normalizeRelSource(entry.source || '');
    const division = source.includes('/') ? (source.split('/')[0] ?? '') : '';
    const stem = stripMdExt(source);
    const rawId = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : stem;
    let safeId = rawId;
    let filePath = '';
    let pathUnsafe = false;
    try {
      safeId = validateAgentId(rawId);
      filePath = assertContained(effective.agentsDir, join(effective.agentsDir, `${safeId}.md`), 'agent path');
    } catch {
      pathUnsafe = true;
    }

    const catEntry = cache?.bySource.get(source.toLowerCase()) ?? cache?.byStem.get(stem.toLowerCase());
    let fileExists = false;
    let sizeKb = 0;
    let description = catEntry?.description ?? '';
    let tools: string[] = [];
    let disallowedTools: string[] = Array.isArray(entry.disallowedTools) ? [...entry.disallowedTools] : [];
    let skills: string[] = Array.isArray(entry.skills) ? [...entry.skills] : [];
    let model = entry.model || cfg.defaults?.model || 'inherit';
    let commandExecutionPolicy = entry.commandExecutionPolicy || cfg.defaults?.commandExecutionPolicy || 'sandbox';
    let tokenEstimate = catEntry?.tokenEstimate ?? 0;
    let drifted = false;
    let locallyModified = false;
    let compatWarnings: CompatWarning[] = catEntry?.compatWarnings ?? [];

    if (!pathUnsafe && filePath && existsSync(filePath)) {
      fileExists = true;
      try {
        const raw = readFileSync(filePath, 'utf-8');
        sizeKb = Math.round((statSync(filePath).size / 1024) * 10) / 10;
        const { fields, body } = parseFrontmatterDocument(raw);
        const descRaw = fields.description;
        const parsedDesc = (Array.isArray(descRaw) ? descRaw.join(' ') : descRaw || '').replace(/\s+/g, ' ').trim();
        if (parsedDesc) description = parsedDesc;
        tools = parseToolsValue(fields.tools);
        if (disallowedTools.length === 0) disallowedTools = parseToolsValue(fields.disallowedTools);
        if (skills.length === 0) skills = parseToolsValue(fields.skills);
        if (typeof fields.model === 'string' && fields.model.trim()) model = fields.model.trim();
        if (typeof fields.commandExecutionPolicy === 'string' && fields.commandExecutionPolicy.trim()) {
          commandExecutionPolicy = fields.commandExecutionPolicy.trim();
        }
        tokenEstimate = estimateTokens(body);

        const prov = parseProvenance(raw);
        if (prov.renderedSha256) {
          const contentHash = sha256Hex(stripTrailingProvenance(raw));
          if (contentHash !== prov.renderedSha256) {
            locallyModified = true;
          }
        }
        if (prov.sourceSha256 && catEntry && catEntry.sourceSha256 !== prov.sourceSha256) {
          drifted = true;
        }
      } catch {
        // leave safe defaults
      }
    }

    let hasOverlay = false;
    if (!pathUnsafe) {
      try {
        hasOverlay = existsSync(getOverlayPath(safeId, effective.overlaysDir));
      } catch {
        hasOverlay = false;
      }
    }

    const profile = resolveEntryProfile(entry);
    const profileSource =
      profile === 'custom'
        ? 'explicit:tools'
        : profile === 'auto'
          ? catEntry?.profileSource ?? 'auto'
          : `profile:${profile}`;
    if (tools.length === 0 && catEntry) {
      tools = [...catEntry.resolvedTools];
    }

    const usageRec = usage.agents[safeId] ?? usage.agents[stem];
    const pairedWith = usageRec?.pairedWith
      ? Object.entries(usageRec.pairedWith)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([k]) => k)
      : [];

    if (division) {
      activeByDivision.set(division, (activeByDivision.get(division) ?? 0) + 1);
    }
    activeStems.add(stem.toLowerCase());
    activeStems.add(safeId.toLowerCase());

    activeAgents.push({
      id: safeId,
      source,
      division,
      profile,
      profileSource,
      description,
      tools,
      disallowedTools,
      skills,
      model,
      commandExecutionPolicy,
      compact: Boolean(entry.compact ?? cfg.defaults?.compact),
      color: catEntry?.color ?? '#6366F1',
      emoji: catEntry?.emoji ?? '',
      vibe: catEntry?.vibe ?? '',
      fileExists,
      filePath,
      sizeKb,
      tokenEstimate,
      descTokens: estimateTokens(description),
      drifted,
      locallyModified,
      hasOverlay,
      compatWarnings,
      usageCount: usageRec?.count ?? 0,
      lastUsedAt: usageRec?.lastUsedAt ?? null,
      pairedWith,
    });
  }

  const divisions: DivisionSummary[] = cache
    ? cache.divisions.map((div) => ({
        id: div.id,
        label: div.label,
        color: div.color,
        count: cache.countByDivision.get(div.id) ?? 0,
        activeCount: activeByDivision.get(div.id) ?? 0,
      }))
    : [...activeByDivision.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([id, activeCount]) => ({
          id,
          label: id,
          color: '#6366F1',
          count: activeCount,
          activeCount,
        }));

  const contextBudget = computeContextBudget(activeAgents);
  const packs = buildPacks(cache, activeStems);
  const currentCommit = catalogSource === 'git' ? readGitCommit(sourceRepo) : undefined;
  const updateAvailable = activeAgents.some((a) => a.drifted);
  const combinedError = opts.error ?? effective.error;

  return {
    scope,
    ...(opts.workspaceRoot ? { workspaceRoot: resolve(opts.workspaceRoot) } : {}),
    workspaceManifestExists: effective.workspaceManifestExists,
    pluginRoot,
    sourceRepo,
    catalogAvailable: cache !== null,
    catalogSource,
    contextBudget,
    packs,
    favorites,
    preferences,
    profiles: toProfileSpecs(profiles),
    updateAvailable,
    ...(currentCommit ? { upstreamCommit: currentCommit } : {}),
    usageTrackingEnabled: true,
    activeAgents,
    divisions,
    totalCatalogAgents: cache ? cache.entries.length : 0,
    ...(opts.lastSummary !== undefined ? { lastSummary: opts.lastSummary } : {}),
    ...(opts.needsReload !== undefined ? { needsReload: opts.needsReload } : {}),
    ...(combinedError ? { error: combinedError } : {}),
    ...(opts.undo ? { undo: opts.undo } : {}),
  };
}

export function browseCatalog(params: {
  query?: string;
  division?: string;
  onlyInactive?: boolean;
  onlyActive?: boolean;
  onlyFavorites?: boolean;
  sort?: CatalogSort;
  limit?: number;
  offset?: number;
  scope?: PanelScope;
  workspaceRoot?: string;
}): CatalogBrowseResult {
  const scope: PanelScope = params.scope === 'workspace' && params.workspaceRoot ? 'workspace' : 'global';
  const effective = readEffectiveConfig(scope, params.workspaceRoot);
  const cfg = effective.config;
  const profiles = normalizeProfileDefs(cfg.profiles);
  const sourceRepo = expandHome(cfg.source_repo || '~/.agency-agents');
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? 30), 1), 100);
  const offset = Math.max(Math.trunc(params.offset ?? 0), 0);

  if (detectCatalogSource(sourceRepo) === 'missing') {
    return { items: [], totalMatches: 0, offset, limit };
  }
  const cache = loadCatalogCache(sourceRepo, profiles);
  if (!cache) {
    return { items: [], totalMatches: 0, offset, limit };
  }

  const activeMap = new Map<string, AgentProfile>();
  for (const entry of cfg.agents ?? []) {
    activeMap.set(normalizeRelSource(entry.source).toLowerCase(), resolveEntryProfile(entry));
  }
  const favSet = new Set(readFavorites().map((f) => f.toLowerCase()));

  const query = (params.query || '').trim().toLowerCase();
  const division = (params.division || '').trim().toLowerCase();
  const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

  const matched: Array<{ item: CatalogAgentItem; rank: number }> = [];
  for (const entry of cache.entries) {
    if (division && division !== 'all' && entry.division.toLowerCase() !== division) continue;
    const activeProfile = activeMap.get(entry.source.toLowerCase());
    const isActive = activeProfile !== undefined;
    const isFavorite = favSet.has(entry.stem.toLowerCase()) || favSet.has(entry.source.toLowerCase());
    if (params.onlyInactive && isActive) continue;
    if (params.onlyActive && !isActive) continue;
    if (params.onlyFavorites && !isFavorite) continue;

    let rank = 0;
    if (tokens.length > 0) {
      let ok = true;
      for (const tok of tokens) {
        if (!entry.searchText.includes(tok)) {
          ok = false;
          break;
        }
        if (entry.stem.toLowerCase().includes(tok)) rank += 10;
        else if (entry.rawName.toLowerCase().includes(tok)) rank += 8;
        else if (entry.description.toLowerCase().includes(tok)) rank += 4;
        else rank += 1;
      }
      if (!ok) continue;
    }

    matched.push({
      rank,
      item: {
        stem: entry.stem,
        source: entry.source,
        division: entry.division,
        rawName: entry.rawName,
        description: entry.description,
        defaultProfile: entry.defaultProfile,
        resolvedTools: entry.resolvedTools,
        profileSource: entry.profileSource,
        color: entry.color,
        emoji: entry.emoji,
        vibe: entry.vibe,
        author: entry.author,
        services: entry.services,
        compatWarnings: entry.compatWarnings,
        tokenEstimate: entry.tokenEstimate,
        isActive,
        ...(isActive ? { activeProfile } : {}),
        isFavorite,
      },
    });
  }

  const sort = params.sort ?? 'relevance';
  matched.sort((a, b) => {
    if (sort === 'name') return a.item.stem.localeCompare(b.item.stem);
    if (sort === 'division') {
      return a.item.division.localeCompare(b.item.division) || a.item.stem.localeCompare(b.item.stem);
    }
    if (sort === 'tokens') return a.item.tokenEstimate - b.item.tokenEstimate || a.item.stem.localeCompare(b.item.stem);
    if (b.rank !== a.rank) return b.rank - a.rank;
    if (a.item.isFavorite !== b.item.isFavorite) return a.item.isFavorite ? -1 : 1;
    return a.item.stem.localeCompare(b.item.stem);
  });

  return {
    items: matched.slice(offset, offset + limit).map((m) => m.item),
    totalMatches: matched.length,
    offset,
    limit,
  };
}

/** Generate a compact unified diff between oldText and newText. */
export function computeUnifiedDiff(oldText: string, newText: string, label = 'agent.md', maxLines = 160): string {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');
  if (a.length === b.length && a.every((l, i) => l === b[i])) return '';

  const out: string[] = [`--- local/${label}`, `+++ upstream/${label}`];
  // Simple prefix/suffix trimming + bounded hunk output
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1;
    endB -= 1;
  }

  const ctxStart = Math.max(0, start - 2);
  const ctxEndA = Math.min(a.length - 1, endA + 2);
  const ctxEndB = Math.min(b.length - 1, endB + 2);
  out.push(`@@ -${ctxStart + 1},${Math.max(0, ctxEndA - ctxStart + 1)} +${ctxStart + 1},${Math.max(0, ctxEndB - ctxStart + 1)} @@`);

  for (let i = ctxStart; i < start; i += 1) out.push(` ${a[i]}`);
  const removedSlice = a.slice(start, endA + 1);
  const addedSlice = b.slice(start, endB + 1);
  for (const line of removedSlice) {
    if (out.length >= maxLines) {
      out.push('... (diff truncated)');
      return out.join('\n');
    }
    out.push(`-${line}`);
  }
  for (const line of addedSlice) {
    if (out.length >= maxLines) {
      out.push('... (diff truncated)');
      return out.join('\n');
    }
    out.push(`+${line}`);
  }
  for (let i = endA + 1; i <= ctxEndA; i += 1) {
    if (out.length >= maxLines) break;
    out.push(` ${a[i]}`);
  }
  return out.join('\n');
}

export function getAgentPreview(
  id: string,
  scope: PanelScope = 'global',
  workspaceRoot?: string,
): AgentPreviewData {
  const cleanId = validateIdentifierInput(id);
  const effective = readEffectiveConfig(scope, workspaceRoot);
  const cfg = effective.config;
  const profiles = normalizeProfileDefs(cfg.profiles);
  const sourceRepo = expandHome(cfg.source_repo || '~/.agency-agents');
  const cache = detectCatalogSource(sourceRepo) !== 'missing' ? loadCatalogCache(sourceRepo, profiles) : null;
  const usage = readUsageStore();

  const lower = cleanId.toLowerCase();
  const activeEntry = (cfg.agents ?? []).find((e) => {
    const src = normalizeRelSource(e.source);
    const stem = stripMdExt(src);
    return (
      (e.name && e.name.toLowerCase() === lower) ||
      stem.toLowerCase() === lower ||
      src.toLowerCase() === lower
    );
  });

  const catEntry = activeEntry
    ? cache?.bySource.get(normalizeRelSource(activeEntry.source).toLowerCase()) ??
      cache?.byStem.get(stripMdExt(activeEntry.source).toLowerCase())
    : cache?.bySource.get(lower) ?? cache?.byStem.get(lower);

  if (!activeEntry && !catEntry) {
    throw new Error(`Agent not found: ${cleanId}`);
  }

  const source = activeEntry ? normalizeRelSource(activeEntry.source) : catEntry!.source;
  const stem = stripMdExt(source);
  const safeId = validateAgentId(activeEntry?.name?.trim() || stem);
  const division = catEntry?.division ?? (source.includes('/') ? (source.split('/')[0] ?? '') : '');

  const activeFilePath = assertContained(effective.agentsDir, join(effective.agentsDir, `${safeId}.md`), 'agent path');
  const overlayPath = getOverlayPath(safeId, effective.overlaysDir);
  const sourcePath = cache ? assertContained(sourceRepo, join(sourceRepo, source), 'source path') : undefined;

  const fileExists = existsSync(activeFilePath);
  const installedRaw = fileExists ? readFileSync(activeFilePath, 'utf-8') : '';
  const sourceRaw = sourcePath && existsSync(sourcePath) ? readFileSync(sourcePath, 'utf-8') : '';
  const hasOverlay = existsSync(overlayPath);
  const overlayMarkdown = hasOverlay ? readFileSync(overlayPath, 'utf-8') : '';

  const installedParsed = installedRaw ? parseFrontmatterDocument(installedRaw) : { fields: {}, body: '' };
  const sourceParsed = sourceRaw ? parseFrontmatterDocument(sourceRaw) : { fields: {}, body: '' };
  const markdown = installedRaw ? installedParsed.body : sourceParsed.body;

  const prov = installedRaw ? parseProvenance(installedRaw) : {};
  const locallyModified = Boolean(
    prov.renderedSha256 && sha256Hex(stripTrailingProvenance(installedRaw)) !== prov.renderedSha256,
  );
  const drifted = Boolean(prov.sourceSha256 && catEntry && catEntry.sourceSha256 !== prov.sourceSha256);
  const upstreamDiff =
    installedRaw && sourceRaw ? computeUnifiedDiff(installedParsed.body.trim(), sourceParsed.body.trim(), `${safeId}.md`) : '';

  const profile = activeEntry ? resolveEntryProfile(activeEntry) : catEntry?.defaultProfile ?? 'full';
  const tools = fileExists
    ? parseToolsValue(installedParsed.fields.tools)
    : activeEntry?.tools ?? catEntry?.resolvedTools ?? [];
  const disallowedTools = activeEntry?.disallowedTools ?? parseToolsValue(installedParsed.fields.disallowedTools);
  const skills = activeEntry?.skills ?? parseToolsValue(installedParsed.fields.skills);
  const usageRec = usage.agents[safeId] ?? usage.agents[stem];
  const pairedWith = usageRec?.pairedWith
    ? Object.entries(usageRec.pairedWith)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k]) => k)
    : [];

  return {
    id: safeId,
    source,
    division,
    rawName: catEntry?.rawName ?? safeId,
    description: catEntry?.description ?? (typeof installedParsed.fields.description === 'string' ? installedParsed.fields.description : ''),
    emoji: catEntry?.emoji ?? '',
    color: catEntry?.color ?? '#6366F1',
    vibe: catEntry?.vibe ?? '',
    author: catEntry?.author ?? '',
    services: catEntry?.services ?? [],
    profile,
    profileSource: activeEntry ? (profile === 'custom' ? 'explicit:tools' : `profile:${profile}`) : catEntry?.profileSource ?? 'auto',
    tools,
    disallowedTools,
    skills,
    model: activeEntry?.model || (typeof installedParsed.fields.model === 'string' ? installedParsed.fields.model : cfg.defaults?.model || 'inherit'),
    commandExecutionPolicy:
      activeEntry?.commandExecutionPolicy ||
      (typeof installedParsed.fields.commandExecutionPolicy === 'string'
        ? installedParsed.fields.commandExecutionPolicy
        : cfg.defaults?.commandExecutionPolicy || 'sandbox'),
    compact: Boolean(activeEntry?.compact ?? cfg.defaults?.compact),
    tokenEstimate: estimateTokens(markdown),
    descTokens: estimateTokens(catEntry?.description ?? ''),
    isActive: Boolean(activeEntry),
    fileExists,
    ...(fileExists ? { filePath: activeFilePath } : {}),
    ...(sourcePath && existsSync(sourcePath) ? { sourcePath } : {}),
    hasOverlay,
    overlayPath,
    markdown,
    overlayMarkdown,
    upstreamDiff,
    drifted,
    locallyModified,
    compatWarnings: catEntry?.compatWarnings ?? [],
    usageCount: usageRec?.count ?? 0,
    lastUsedAt: usageRec?.lastUsedAt ?? null,
    pairedWith,
  };
}

export function previewUpdateDiff(scope: PanelScope = 'global', workspaceRoot?: string): UpdateDiffPreview {
  const effective = readEffectiveConfig(scope, workspaceRoot);
  const cfg = effective.config;
  const profiles = normalizeProfileDefs(cfg.profiles);
  const sourceRepo = expandHome(cfg.source_repo || '~/.agency-agents');
  const catalogSource = detectCatalogSource(sourceRepo);
  const cache = catalogSource !== 'missing' ? loadCatalogCache(sourceRepo, profiles) : null;
  const currentCommit = catalogSource === 'git' ? readGitCommit(sourceRepo) : undefined;

  const items: UpdateDiffItem[] = [];
  let outdatedCount = 0;
  let locallyModifiedCount = 0;

  for (const entry of cfg.agents ?? []) {
    const src = normalizeRelSource(entry.source);
    const stem = stripMdExt(src);
    let safeId: string;
    try {
      safeId = validateAgentId(entry.name?.trim() || stem);
    } catch {
      continue;
    }
    const targetPath = join(effective.agentsDir, `${safeId}.md`);
    const catEntry = cache?.bySource.get(src.toLowerCase()) ?? cache?.byStem.get(stem.toLowerCase());
    if (!existsSync(targetPath)) {
      if (catEntry) {
        outdatedCount += 1;
        items.push({ id: safeId, source: src, status: 'new', diff: `New agent file will be created at ${safeId}.md` });
      }
      continue;
    }

    const raw = readFileSync(targetPath, 'utf-8');
    const prov = parseProvenance(raw);
    const locallyModified = Boolean(
      prov.renderedSha256 && sha256Hex(stripTrailingProvenance(raw)) !== prov.renderedSha256,
    );
    const drifted = Boolean(prov.sourceSha256 && catEntry && catEntry.sourceSha256 !== prov.sourceSha256);

    let diff = '';
    if (catEntry && cache) {
      try {
        const upPath = assertContained(sourceRepo, join(sourceRepo, catEntry.source), 'source path');
        if (existsSync(upPath)) {
          const upBody = parseFrontmatterDocument(readFileSync(upPath, 'utf-8')).body.trim();
          const localBody = parseFrontmatterDocument(raw).body.trim();
          diff = computeUnifiedDiff(localBody, upBody, `${safeId}.md`);
        }
      } catch {
        // ignore diff error
      }
    }

    if (locallyModified && drifted) {
      locallyModifiedCount += 1;
      outdatedCount += 1;
      items.push({ id: safeId, source: src, status: 'conflict', diff });
    } else if (locallyModified) {
      locallyModifiedCount += 1;
      items.push({ id: safeId, source: src, status: 'locally_modified', diff });
    } else if (drifted || (diff && !prov.sourceSha256 && !diff.includes('Local Project Conventions'))) {
      if (drifted) {
        outdatedCount += 1;
        items.push({ id: safeId, source: src, status: 'outdated', diff });
      }
    }
  }

  return {
    scope,
    sourceRepo,
    catalogSource,
    ...(currentCommit ? { currentCommit } : {}),
    updateAvailable: outdatedCount > 0,
    items,
    outdatedCount,
    locallyModifiedCount,
    summary:
      items.length === 0
        ? 'All active agents match the local catalog.'
        : `${outdatedCount} outdated, ${locallyModifiedCount} locally modified.`,
  };
}

interface StackRule {
  signal: string;
  match: (ctx: { files: Set<string>; dirs: Set<string>; deps: string }) => boolean;
  agents: Array<{ stem: string; weight: number; reason: string }>;
}

const STACK_RULES: StackRule[] = [
  {
    signal: 'Go',
    match: ({ files }) => files.has('go.mod'),
    agents: [
      { stem: 'engineering-backend-architect', weight: 90, reason: 'Go backend project detected (go.mod)' },
      { stem: 'engineering-code-reviewer', weight: 80, reason: 'Idiomatic Go PR review' },
      { stem: 'testing-performance-benchmarker', weight: 70, reason: 'Go benchmarking & pprof tuning' },
    ],
  },
  {
    signal: 'TypeScript / Node',
    match: ({ files }) => files.has('package.json') || files.has('tsconfig.json'),
    agents: [
      { stem: 'engineering-code-reviewer', weight: 82, reason: 'JS/TS project detected (package.json/tsconfig.json)' },
      { stem: 'engineering-frontend-developer', weight: 75, reason: 'Web/TypeScript UI engineering' },
      { stem: 'testing-api-tester', weight: 60, reason: 'API & integration testing' },
    ],
  },
  {
    signal: 'React / Next.js / Vite',
    match: ({ deps, files }) =>
      /\b(react|next|vue|svelte|astro)\b/.test(deps) ||
      [...files].some((f) => f.startsWith('next.config.') || f.startsWith('vite.config.')),
    agents: [
      { stem: 'engineering-frontend-developer', weight: 92, reason: 'Frontend framework detected' },
      { stem: 'design-ux-architect', weight: 78, reason: 'UX/UI architecture & theming' },
      { stem: 'testing-accessibility-auditor', weight: 72, reason: 'WCAG accessibility auditing' },
    ],
  },
  {
    signal: 'Python',
    match: ({ files }) => files.has('pyproject.toml') || files.has('requirements.txt') || files.has('setup.py'),
    agents: [
      { stem: 'engineering-backend-architect', weight: 82, reason: 'Python project detected' },
      { stem: 'engineering-code-reviewer', weight: 76, reason: 'Python code quality review' },
      { stem: 'engineering-data-engineer', weight: 58, reason: 'Python data/pipeline tooling' },
    ],
  },
  {
    signal: 'Rust',
    match: ({ files }) => files.has('cargo.toml'),
    agents: [
      { stem: 'engineering-backend-architect', weight: 80, reason: 'Rust project detected (Cargo.toml)' },
      { stem: 'testing-performance-benchmarker', weight: 74, reason: 'Systems performance benchmarking' },
      { stem: 'security-appsec-engineer', weight: 68, reason: 'Memory/FFI & dependency security audit' },
    ],
  },
  {
    signal: 'Database / SQL',
    match: ({ files, deps }) =>
      [...files].some((f) => f.endsWith('.sql')) ||
      files.has('schema.prisma') ||
      /\b(pg|postgres|prisma|drizzle|sqlalchemy|gorm|pgx|typeorm)\b/.test(deps),
    agents: [
      { stem: 'engineering-database-optimizer', weight: 90, reason: 'Database schema/queries detected' },
    ],
  },
  {
    signal: 'Docker / IaC / CI',
    match: ({ files, dirs }) =>
      files.has('dockerfile') ||
      [...files].some((f) => f.endsWith('.tf') || f.startsWith('docker-compose.')) ||
      dirs.has('workflows') ||
      dirs.has('helm') ||
      dirs.has('k8s'),
    agents: [
      { stem: 'engineering-devops-automator', weight: 88, reason: 'Containers / CI / IaC detected' },
      { stem: 'engineering-sre', weight: 76, reason: 'Reliability, alerts & runbooks' },
    ],
  },
  {
    signal: 'Security-Sensitive',
    match: ({ deps, files }) =>
      files.has('.env.example') || /\b(jwt|oauth|passport|bcrypt|argon2|helmet|csrf|auth)\b/.test(deps),
    agents: [
      { stem: 'security-appsec-engineer', weight: 86, reason: 'Auth/security configuration detected' },
    ],
  },
  {
    signal: 'Unity / Unreal / Game Dev',
    match: ({ dirs, files }) => dirs.has('projectsettings') || [...files].some((f) => f.endsWith('.uproject')),
    agents: [
      { stem: 'game-designer', weight: 85, reason: 'Game engine project detected' },
      { stem: 'unity-developer', weight: 82, reason: 'Unity project structure detected' },
    ],
  },
  {
    signal: 'Documentation',
    match: ({ files }) => files.has('readme.md') || files.has('mkdocs.yml') || files.has('docusaurus.config.js'),
    agents: [
      { stem: 'engineering-technical-writer', weight: 52, reason: 'Project documentation maintained' },
    ],
  },
];

export function recommendAgents(
  workspaceRoot?: string,
  limit = 8,
): { workspaceRoot: string; signals: string[]; items: RecommendationItem[] } {
  const root = workspaceRoot && !workspaceRoot.includes('${') ? resolve(workspaceRoot) : process.cwd();
  const files = new Set<string>();
  const dirs = new Set<string>();
  let deps = '';

  const scanDir = (dir: string, depth: number): void => {
    if (depth > 2) return;
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const lower = item.name.toLowerCase();
      if (item.isDirectory()) {
        if (['node_modules', '.git', 'dist', 'build', '.venv', 'target', '__pycache__'].includes(lower)) continue;
        dirs.add(lower);
        scanDir(join(dir, item.name), depth + 1);
      } else {
        files.add(lower);
      }
    }
  };
  scanDir(root, 0);

  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    const pkg = safeReadJson<{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(pkgPath);
    if (pkg.ok) {
      deps += ' ' + Object.keys({ ...(pkg.data.dependencies ?? {}), ...(pkg.data.devDependencies ?? {}) }).join(' ').toLowerCase();
    }
  }
  const pyPath = join(root, 'pyproject.toml');
  if (existsSync(pyPath)) {
    try {
      deps += ' ' + readFileSync(pyPath, 'utf-8').slice(0, 4000).toLowerCase();
    } catch {
      // ignore
    }
  }

  const effective = readEffectiveConfig('global');
  const profiles = normalizeProfileDefs(effective.config.profiles);
  const sourceRepo = expandHome(effective.config.source_repo || '~/.agency-agents');
  const cache = detectCatalogSource(sourceRepo) !== 'missing' ? loadCatalogCache(sourceRepo, profiles) : null;
  const activeStems = new Set(
    (effective.config.agents ?? []).map((e) => stripMdExt(e.source).toLowerCase()),
  );

  const signals: string[] = [];
  const scored = new Map<string, { score: number; reasons: Set<string>; signals: Set<string> }>();

  for (const rule of STACK_RULES) {
    if (!rule.match({ files, dirs, deps })) continue;
    signals.push(rule.signal);
    for (const rec of rule.agents) {
      if (cache && !cache.byStem.has(rec.stem.toLowerCase())) continue;
      const cur = scored.get(rec.stem) ?? { score: 0, reasons: new Set(), signals: new Set() };
      cur.score = Math.max(cur.score, rec.weight) + (cur.score > 0 ? 10 : 0);
      cur.reasons.add(rec.reason);
      cur.signals.add(rule.signal);
      scored.set(rec.stem, cur);
    }
  }

  const items: RecommendationItem[] = [...scored.entries()]
    .map(([stem, meta]) => {
      const cat = cache?.byStem.get(stem.toLowerCase());
      return {
        stem,
        source: cat?.source ?? `${stem}.md`,
        division: cat?.division ?? '',
        rawName: cat?.rawName ?? stem,
        emoji: cat?.emoji ?? '',
        color: cat?.color ?? '#6366F1',
        description: cat?.description ?? '',
        score: meta.score,
        reasons: [...meta.reasons],
        matchedSignals: [...meta.signals],
        defaultProfile: cat?.defaultProfile ?? 'full',
        isActive: activeStems.has(stem.toLowerCase()),
      };
    })
    .sort((a, b) => b.score - a.score || a.stem.localeCompare(b.stem))
    .slice(0, Math.min(Math.max(limit, 1), 25));

  return { workspaceRoot: root, signals, items };
}

export function listPacks(scope: PanelScope = 'global', workspaceRoot?: string): { packs: PackSummary[] } {
  const effective = readEffectiveConfig(scope, workspaceRoot);
  const profiles = normalizeProfileDefs(effective.config.profiles);
  const sourceRepo = expandHome(effective.config.source_repo || '~/.agency-agents');
  const cache = detectCatalogSource(sourceRepo) !== 'missing' ? loadCatalogCache(sourceRepo, profiles) : null;
  const activeStems = new Set(
    (effective.config.agents ?? []).flatMap((e) => {
      const st = stripMdExt(e.source).toLowerCase();
      return e.name ? [st, e.name.toLowerCase()] : [st];
    }),
  );
  return { packs: buildPacks(cache, activeStems) };
}

async function resolvePythonRunner(): Promise<PythonRunner> {
  if (cachedPython) return cachedPython;

  const candidates: PythonRunner[] = [
    { exe: 'mise', prefixArgs: ['exec', '--', 'python3'] },
    { exe: 'mise', prefixArgs: ['exec', '--', 'python'] },
    { exe: 'python3', prefixArgs: [] },
    { exe: 'python', prefixArgs: [] },
  ];
  if (process.platform === 'win32') {
    candidates.push({ exe: 'py', prefixArgs: ['-3'] });
  }

  const probe = 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 2)';
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate.exe, [...candidate.prefixArgs, '-c', probe], {
        windowsHide: true,
        timeout: 4000,
      });
      cachedPython = candidate;
      return candidate;
    } catch {
      continue;
    }
  }

  throw new Error('Python 3.11+ was not found (tried mise, python3, python, and py -3).');
}

async function runSync(args: string[]): Promise<string> {
  if (syncRunnerOverride) {
    try {
      return await syncRunnerOverride(args);
    } finally {
      catalogCache = null;
    }
  }

  const pluginRoot = getPluginRoot();
  const syncPy = join(pluginRoot, 'sync.py');
  let attempt = 0;
  while (attempt < 2) {
    attempt += 1;
    const runner = await resolvePythonRunner();
    try {
      const { stdout } = await execFileAsync(runner.exe, [...runner.prefixArgs, syncPy, ...args], {
        cwd: pluginRoot,
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1',
          PYTHONDONTWRITEBYTECODE: '1',
        },
      });
      const lines = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      return [...lines].reverse().find((line) => line.startsWith('Summary:')) ?? lines[lines.length - 1] ?? 'Done';
    } catch (err) {
      const e = err as NodeJS.ErrnoException & { stderr?: string; stdout?: string };
      if (e.code === 'ENOENT' && attempt === 1) {
        cachedPython = null;
        continue;
      }
      const detail = (e.stderr || e.stdout || e.message || String(err)).trim();
      const concise = detail.split(/\r?\n/).slice(-6).join('\n');
      throw new Error(concise || 'Sync command failed.');
    } finally {
      catalogCache = null;
    }
  }
  throw new Error('Sync command failed after retrying Python resolution.');
}

function buildConfigForWorkspaceSync(
  configPath: string,
  effective: ReturnType<typeof readEffectiveConfig>,
): { tempConfigPath: string; cleanup: () => void } {
  const tempConfigPath = join(tmpdir(), `agency-agents-ws-${process.pid}-${Date.now()}.json`);
  atomicWriteFile(tempConfigPath, JSON.stringify(effective.config, null, 2) + '\n');
  void configPath;
  return {
    tempConfigPath,
    cleanup: () => {
      try {
        rmSync(tempConfigPath, { force: true });
      } catch {
        // ignore
      }
    },
  };
}

function findEntryIndex(entries: ConfigEntry[], rawId: string): number {
  const clean = validateIdentifierInput(rawId).toLowerCase();
  const cleanRel = normalizeRelSource(clean);
  return entries.findIndex((e) => {
    const src = normalizeRelSource(e.source).toLowerCase();
    const stem = stripMdExt(src).toLowerCase();
    const name = e.name ? e.name.toLowerCase() : '';
    return src === cleanRel || stem === clean || (name && name === clean) || (clean.startsWith('agency-') && stem === clean.slice(7));
  });
}

function toUndoEntry(entry: ConfigEntry): UndoAgentEntry {
  const src = normalizeRelSource(entry.source);
  const id = entry.name?.trim() || stripMdExt(src);
  return {
    id,
    source: src,
    profile: resolveEntryProfile(entry),
    ...(Array.isArray(entry.tools) ? { tools: [...entry.tools] } : {}),
    ...(Array.isArray(entry.disallowedTools) ? { disallowedTools: [...entry.disallowedTools] } : {}),
    ...(Array.isArray(entry.skills) ? { skills: [...entry.skills] } : {}),
    ...(entry.model ? { model: entry.model } : {}),
    ...(entry.commandExecutionPolicy ? { commandExecutionPolicy: entry.commandExecutionPolicy } : {}),
    ...(entry.compact !== undefined ? { compact: entry.compact } : {}),
  };
}

async function mutateConfigAndSync(
  scope: PanelScope,
  workspaceRoot: string | undefined,
  mutator: (config: AgentsConfig, cache: CatalogCache | null) => { summary?: string; undo?: UndoSnapshot },
  syncOpts: { force?: boolean } = {},
): Promise<PanelState> {
  return withMutationLock(async () => {
    const effective = readEffectiveConfig(scope, workspaceRoot);
    if (scope === 'workspace' && !workspaceRoot) {
      throw new Error('workspaceRoot is required for workspace scope.');
    }
    const diskCfgRes = safeReadJson<AgentsConfig>(effective.configPath);
    const prevRaw = existsSync(effective.configPath) ? readFileSync(effective.configPath, 'utf-8') : null;
    const diskCfg: AgentsConfig = diskCfgRes.ok
      ? structuredClone(diskCfgRes.data)
      : {
          ...(scope === 'workspace' ? { extends: 'global' as const } : { source_repo: '~/.agency-agents' }),
          agents: [],
        };
    if (!Array.isArray(diskCfg.agents)) diskCfg.agents = [];

    const profiles = normalizeProfileDefs(effective.config.profiles);
    const sourceRepo = expandHome(effective.config.source_repo || '~/.agency-agents');
    const cache = detectCatalogSource(sourceRepo) !== 'missing' ? loadCatalogCache(sourceRepo, profiles) : null;

    const { summary, undo } = mutator(diskCfg, cache);
    atomicWriteFile(effective.configPath, JSON.stringify(diskCfg, null, 2) + '\n');

    try {
      let syncSummary: string;
      if (scope === 'workspace' && workspaceRoot) {
        const refreshed = readEffectiveConfig('workspace', workspaceRoot);
        const tmp = buildConfigForWorkspaceSync(effective.configPath, refreshed);
        try {
          const args = ['--config', tmp.tempConfigPath, '--scope', 'project', '--project-dir', resolve(workspaceRoot)];
          if (syncOpts.force) args.push('--force');
          syncSummary = await runSync(args);
        } finally {
          tmp.cleanup();
        }
      } else {
        const args = syncOpts.force ? ['--force'] : [];
        syncSummary = await runSync(args);
      }
      return loadPanelState({
        scope,
        workspaceRoot,
        lastSummary: summary ? `${summary} · ${syncSummary}` : syncSummary,
        needsReload: true,
        ...(undo ? { undo } : {}),
      });
    } catch (err) {
      // Roll back config file on sync failure
      if (prevRaw !== null) {
        atomicWriteFile(effective.configPath, prevRaw);
      } else if (existsSync(effective.configPath)) {
        rmSync(effective.configPath, { force: true });
      }
      throw err;
    }
  });
}

function resolveCatalogSourceForId(rawId: string, cache: CatalogCache | null): string {
  const clean = validateIdentifierInput(rawId);
  const rel = normalizeRelSource(clean);
  if (cache) {
    const bySource = cache.bySource.get(rel.toLowerCase()) ?? cache.bySource.get(`${rel.toLowerCase()}.md`);
    if (bySource) return bySource.source;
    const stem = stripMdExt(rel).toLowerCase();
    const byStem = cache.byStem.get(stem);
    if (byStem) return byStem.source;
    if (stem.startsWith('agency-')) {
      const legacy = cache.byStem.get(stem.slice(7));
      if (legacy) return legacy.source;
    }
    throw new Error(`Agent not found in catalog: ${clean}`);
  }
  if (!rel.includes('/')) {
    throw new Error(`Catalog is not available locally; pass a full relative source path or fetch the catalog first.`);
  }
  return rel.endsWith('.md') ? rel : `${rel}.md`;
}

export async function addAgent(
  id: string,
  profile?: 'readonly' | 'audit' | 'full' | 'auto',
  opts: { compact?: boolean; scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  const cleanId = validateIdentifierInput(id);
  const scope = opts.scope ?? 'global';
  return mutateConfigAndSync(scope, opts.workspaceRoot, (cfg, cache) => {
    const source = resolveCatalogSourceForId(cleanId, cache);
    const entries = cfg.agents!;
    const idx = entries.findIndex((e) => normalizeRelSource(e.source).toLowerCase() === source.toLowerCase());
    if (idx >= 0) {
      const existing = entries[idx]!;
      const prev = toUndoEntry(existing);
      if (profile && profile !== 'auto') {
        existing.profile = profile;
        delete existing.tools;
      }
      if (opts.compact !== undefined) existing.compact = opts.compact;
      return {
        summary: `Updated ${prev.id}`,
        undo: { action: 'restore_config', label: `Revert ${prev.id}`, agents: [prev] },
      };
    }
    const entry: ConfigEntry = { source };
    if (profile && profile !== 'auto') entry.profile = profile;
    if (opts.compact) entry.compact = true;
    entries.push(entry);
    const addedId = stripMdExt(source);
    return {
      summary: `Added ${addedId}`,
      undo: { action: 'remove_added', label: `Undo add ${addedId}`, agents: [{ id: addedId, source }] },
    };
  });
}

export async function removeAgent(
  id: string,
  opts: { scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  const cleanId = validateIdentifierInput(id);
  const scope = opts.scope ?? 'global';
  return mutateConfigAndSync(scope, opts.workspaceRoot, (cfg) => {
    const entries = cfg.agents!;
    const idx = findEntryIndex(entries, cleanId);
    const target = entries[idx];
    if (idx === -1 || !target) {
      throw new Error(`Active agent not found: ${cleanId}`);
    }
    const removed = toUndoEntry(target);
    entries.splice(idx, 1);
    return {
      summary: `Removed ${removed.id}`,
      undo: { action: 'restore_removed', label: `Undo remove ${removed.id}`, agents: [removed] },
    };
  });
}

export async function setAgentProfile(
  id: string,
  profile: 'readonly' | 'audit' | 'full',
  opts: { force?: boolean; scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  const cleanId = validateIdentifierInput(id);
  const scope = opts.scope ?? 'global';
  return mutateConfigAndSync(scope, opts.workspaceRoot, (cfg) => {
    const entries = cfg.agents!;
    const idx = findEntryIndex(entries, cleanId);
    const entry = entries[idx];
    if (idx === -1 || !entry) {
      throw new Error(`Active agent not found: ${cleanId}`);
    }
    if (Array.isArray(entry.tools) && !opts.force) {
      throw new Error(
        `Agent "${entry.name || stripMdExt(entry.source)}" uses a custom tool list. Pass force: true to replace it with profile "${profile}".`,
      );
    }
    const prev = toUndoEntry(entry);
    entry.profile = profile;
    delete entry.tools;
    return {
      summary: `Set ${prev.id} to ${profile}`,
      undo: { action: 'restore_config', label: `Undo profile change on ${prev.id}`, agents: [prev] },
    };
  });
}

export async function setAgentConfig(params: {
  id: string;
  profile?: AgentProfile;
  tools?: string[];
  disallowedTools?: string[];
  skills?: string[];
  model?: string;
  commandExecutionPolicy?: string;
  compact?: boolean;
  scope?: PanelScope;
  workspaceRoot?: string;
}): Promise<PanelState> {
  const cleanId = validateIdentifierInput(params.id);
  const scope = params.scope ?? 'global';
  return mutateConfigAndSync(scope, params.workspaceRoot, (cfg) => {
    const entries = cfg.agents!;
    const idx = findEntryIndex(entries, cleanId);
    const entry = entries[idx];
    if (idx === -1 || !entry) {
      throw new Error(`Active agent not found: ${cleanId}`);
    }
    const prev = toUndoEntry(entry);
    if (params.tools !== undefined) {
      entry.tools = [...params.tools];
      delete entry.profile;
    } else if (params.profile === 'readonly' || params.profile === 'audit' || params.profile === 'full') {
      entry.profile = params.profile;
      delete entry.tools;
    } else if (params.profile === 'auto') {
      delete entry.profile;
      delete entry.tools;
    }
    if (params.disallowedTools !== undefined) {
      if (params.disallowedTools.length > 0) entry.disallowedTools = [...params.disallowedTools];
      else delete entry.disallowedTools;
    }
    if (params.skills !== undefined) {
      if (params.skills.length > 0) entry.skills = [...params.skills];
      else delete entry.skills;
    }
    if (params.model !== undefined) {
      if (params.model.trim()) entry.model = params.model.trim();
      else delete entry.model;
    }
    if (params.commandExecutionPolicy !== undefined) {
      if (params.commandExecutionPolicy.trim()) entry.commandExecutionPolicy = params.commandExecutionPolicy.trim();
      else delete entry.commandExecutionPolicy;
    }
    if (params.compact !== undefined) {
      entry.compact = params.compact;
    }
    return {
      summary: `Updated config for ${prev.id}`,
      undo: { action: 'restore_config', label: `Undo config change on ${prev.id}`, agents: [prev] },
    };
  });
}

export async function bulkUpdateAgents(params: {
  action: 'add' | 'remove' | 'set_profile';
  ids: string[];
  profile?: 'readonly' | 'audit' | 'full';
  force?: boolean;
  scope?: PanelScope;
  workspaceRoot?: string;
}): Promise<PanelState> {
  if (!Array.isArray(params.ids) || params.ids.length === 0) {
    throw new Error('Provide at least one agent ID.');
  }
  const cleanIds = params.ids.map(validateIdentifierInput);
  const scope = params.scope ?? 'global';
  return mutateConfigAndSync(scope, params.workspaceRoot, (cfg, cache) => {
    const entries = cfg.agents!;
    const undoAgents: UndoAgentEntry[] = [];
    let changed = 0;

    if (params.action === 'add') {
      const addedEntries: UndoAgentEntry[] = [];
      const modifiedEntries: UndoAgentEntry[] = [];
      for (const rawId of cleanIds) {
        const source = resolveCatalogSourceForId(rawId, cache);
        const existing = entries.find((e) => normalizeRelSource(e.source).toLowerCase() === source.toLowerCase());
        if (existing) {
          if (params.profile && (!Array.isArray(existing.tools) || params.force)) {
            modifiedEntries.push(toUndoEntry(existing));
            existing.profile = params.profile;
            delete existing.tools;
            changed += 1;
          }
        } else {
          const item: ConfigEntry = { source };
          if (params.profile) item.profile = params.profile;
          entries.push(item);
          addedEntries.push({ id: stripMdExt(source), source });
          changed += 1;
        }
      }
      if (addedEntries.length > 0 && modifiedEntries.length === 0) {
        return {
          summary: `Added/updated ${changed} agent(s)`,
          undo: {
            action: 'remove_added',
            label: `Undo adding ${addedEntries.length} agent(s)`,
            agents: addedEntries,
          },
        };
      }
      if (modifiedEntries.length > 0) {
        return {
          summary: `Added/updated ${changed} agent(s)`,
          undo: {
            action: 'restore_config',
            label: `Undo updating ${modifiedEntries.length} agent(s)`,
            agents: modifiedEntries,
          },
        };
      }
      return { summary: `Added/updated ${changed} agent(s)` };
    }

    if (params.action === 'remove') {
      for (const rawId of cleanIds) {
        const idx = findEntryIndex(entries, rawId);
        const target = entries[idx];
        if (idx >= 0 && target) {
          undoAgents.push(toUndoEntry(target));
          entries.splice(idx, 1);
          changed += 1;
        }
      }
      return {
        summary: `Removed ${changed} agent(s)`,
        ...(undoAgents.length
          ? { undo: { action: 'restore_removed', label: `Undo removing ${changed} agent(s)`, agents: undoAgents } }
          : {}),
      };
    }

    if (!params.profile) {
      throw new Error('profile is required for set_profile action.');
    }
    for (const rawId of cleanIds) {
      const idx = findEntryIndex(entries, rawId);
      const target = entries[idx];
      if (idx === -1 || !target) continue;
      if (Array.isArray(target.tools) && !params.force) continue;
      undoAgents.push(toUndoEntry(target));
      target.profile = params.profile;
      delete target.tools;
      changed += 1;
    }
    return {
      summary: `Set ${changed} agent(s) to ${params.profile}`,
      ...(undoAgents.length
        ? { undo: { action: 'restore_config', label: `Undo profile change (${changed})`, agents: undoAgents } }
        : {}),
    };
  });
}

export async function installPack(
  slug: string,
  opts: { scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  const cleanSlug = validateIdentifierInput(slug);
  const { packs } = listPacks(opts.scope ?? 'global', opts.workspaceRoot);
  const pack = packs.find((p) => p.slug === cleanSlug);
  if (!pack) {
    throw new Error(`Unknown pack or runbook: ${cleanSlug}`);
  }
  if (pack.agents.length === 0) {
    throw new Error(`Pack "${pack.title}" contains no installable catalog agents.`);
  }
  return bulkUpdateAgents({
    action: 'add',
    ids: pack.agents,
    scope: opts.scope,
    workspaceRoot: opts.workspaceRoot,
  });
}

export async function syncAgents(
  updateCatalog = false,
  opts: { force?: boolean; scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  return withMutationLock(async () => {
    const scope = opts.scope ?? 'global';
    const effective = readEffectiveConfig(scope, opts.workspaceRoot);
    const args: string[] = [];
    if (updateCatalog) args.push('--update');
    if (opts.force) args.push('--force');
    let summary: string;
    if (scope === 'workspace' && opts.workspaceRoot) {
      const tmp = buildConfigForWorkspaceSync(effective.configPath, effective);
      try {
        args.push('--config', tmp.tempConfigPath, '--scope', 'project', '--project-dir', resolve(opts.workspaceRoot));
        summary = await runSync(args);
      } finally {
        tmp.cleanup();
      }
    } else {
      summary = await runSync(args);
    }
    return loadPanelState({ scope, workspaceRoot: opts.workspaceRoot, lastSummary: summary, needsReload: false });
  });
}

export async function fetchCatalog(): Promise<PanelState> {
  return withMutationLock(async () => {
    const effective = readEffectiveConfig('global');
    const sourceRepo = expandHome(effective.config.source_repo || '~/.agency-agents');
    const args =
      existsSync(sourceRepo) && !existsSync(join(sourceRepo, 'divisions.json'))
        ? ['--update', '--list', 'divisions']
        : ['--list', 'divisions'];
    const summary = await runSync(args);
    return loadPanelState({ lastSummary: summary, needsReload: false });
  });
}

export async function saveAgentOverlay(
  id: string,
  content: string,
  opts: { scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<AgentPreviewData> {
  const cleanId = validateIdentifierInput(id);
  const scope = opts.scope ?? 'global';
  return withMutationLock(async () => {
    const effective = readEffectiveConfig(scope, opts.workspaceRoot);
    const preview = getAgentPreview(cleanId, scope, opts.workspaceRoot);
    const overlayPath = getOverlayPath(preview.id, effective.overlaysDir);
    const trimmed = content.replace(/\r\n/g, '\n');
    if (!trimmed.trim()) {
      if (existsSync(overlayPath)) rmSync(overlayPath, { force: true });
    } else {
      atomicWriteFile(overlayPath, trimmed.endsWith('\n') ? trimmed : trimmed + '\n');
    }
    if (preview.isActive) {
      if (scope === 'workspace' && opts.workspaceRoot) {
        const tmp = buildConfigForWorkspaceSync(effective.configPath, effective);
        try {
          await runSync([
            '--config',
            tmp.tempConfigPath,
            '--scope',
            'project',
            '--project-dir',
            resolve(opts.workspaceRoot),
          ]);
        } finally {
          tmp.cleanup();
        }
      } else {
        await runSync([]);
      }
    }
    return getAgentPreview(preview.id, scope, opts.workspaceRoot);
  });
}

export async function toggleFavorite(
  stem: string,
  opts: { scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  const clean = validateIdentifierInput(stem);
  return withMutationLock(async () => {
    const favs = readFavorites();
    const idx = favs.findIndex((f) => f.toLowerCase() === clean.toLowerCase());
    let summary: string;
    if (idx >= 0) {
      favs.splice(idx, 1);
      summary = `Removed ${clean} from favorites`;
    } else {
      favs.push(clean);
      summary = `Added ${clean} to favorites`;
    }
    atomicWriteFile(getFavoritesPath(), JSON.stringify({ favorites: favs }, null, 2) + '\n');
    return loadPanelState({ scope: opts.scope, workspaceRoot: opts.workspaceRoot, lastSummary: summary });
  });
}

export async function setUiPreferences(
  preferences: UiPreferences,
  opts: { scope?: PanelScope; workspaceRoot?: string } = {},
): Promise<PanelState> {
  return withMutationLock(async () => {
    const current = readPreferences();
    const merged: UiPreferences = { ...current, ...preferences };
    atomicWriteFile(getPreferencesPath(), JSON.stringify(merged, null, 2) + '\n');
    return loadPanelState({ scope: opts.scope, workspaceRoot: opts.workspaceRoot, lastSummary: 'Preferences saved' });
  });
}

export async function initWorkspaceManifest(
  workspaceRoot: string,
  extendsGlobal = true,
): Promise<PanelState> {
  const root = resolve(workspaceRoot);
  return withMutationLock(async () => {
    const manifestPath = join(root, WORKSPACE_MANIFEST_REL);
    if (!existsSync(manifestPath)) {
      const manifest: AgentsConfig = {
        ...(extendsGlobal ? { extends: 'global' } : {}),
        agents: [],
      };
      atomicWriteFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    }
    return loadPanelState({
      scope: 'workspace',
      workspaceRoot: root,
      lastSummary: `Initialized ${WORKSPACE_MANIFEST_REL}`,
    });
  });
}

export function sortActiveAgents(items: ActiveAgentItem[], sort: ActiveSort): ActiveAgentItem[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sort === 'division') return a.division.localeCompare(b.division) || a.id.localeCompare(b.id);
    if (sort === 'size') return b.sizeKb - a.sizeKb || a.id.localeCompare(b.id);
    if (sort === 'usage') return b.usageCount - a.usageCount || a.id.localeCompare(b.id);
    return a.id.localeCompare(b.id);
  });
  return copy;
}

export { UNUSED_DAYS_MS };
