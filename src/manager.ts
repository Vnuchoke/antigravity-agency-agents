import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type {
  ActiveAgentItem,
  AgentProfile,
  CatalogAgentItem,
  CatalogBrowseResult,
  CatalogSource,
  DivisionSummary,
  PanelState,
} from './types.js';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));

const ARCHIVE_MARKER_FILE = '.agency-agents-archive-source.json';
const AUDIT_DIVISIONS = new Set(['academic', 'research']);
const AUDIT_ROLE_TOKENS = new Set(['audit', 'auditor', 'review', 'reviewer', 'architect']);

interface ConfigEntry {
  source: string;
  name?: string;
  profile?: string;
  tools?: string[];
}

interface AgentsConfig {
  source_repo: string;
  agents?: ConfigEntry[];
}

interface DivisionMeta {
  id: string;
  label: string;
  color: string;
}

interface CachedCatalogEntry {
  stem: string;
  source: string;
  division: string;
  rawName: string;
  description: string;
  defaultProfile: 'audit' | 'full';
  searchText: string;
}

interface CatalogCache {
  sourceRepo: string;
  mtimeMs: number;
  divisions: DivisionMeta[];
  entries: CachedCatalogEntry[];
  countByDivision: Map<string, number>;
}

interface PythonRunner {
  exe: string;
  prefixArgs: string[];
}

let catalogCache: CatalogCache | null = null;
let cachedPython: PythonRunner | null = null;

function resolvePluginRoot(): string {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--plugin-root=')) {
      const value = arg.slice('--plugin-root='.length).trim();
      if (value) return resolve(value);
    }
  }
  return resolve(__dirname, '..');
}

const PLUGIN_ROOT = resolvePluginRoot();

function expandHome(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return join(homedir(), trimmed.slice(2));
  }
  return resolve(trimmed);
}

function unquoteYamlScalar(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    return v.slice(1, -1).replace(/\\(["\\])/g, '$1');
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

function parseFrontmatter(text: string): Record<string, string | string[]> {
  const normalized = text.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);
  if (lines.length === 0 || lines[0] !== '---') {
    return {};
  }
  let closingIdx = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i] === '---') {
      closingIdx = i;
      break;
    }
  }
  if (closingIdx === -1) return {};

  const fmLines = lines.slice(1, closingIdx);
  const fields: Record<string, string | string[]> = {};
  let currentKey: string | null = null;
  let currentParts: string[] = [];
  let currentList: string[] | null = null;
  let blockMode: '>' | '|' | null = null;

  const flush = (): void => {
    if (!currentKey) return;
    if (currentList !== null) {
      fields[currentKey] = currentList;
    } else if (blockMode === '|') {
      fields[currentKey] = unquoteYamlScalar(currentParts.join('\n'));
    } else {
      fields[currentKey] = unquoteYamlScalar(currentParts.filter(Boolean).join(' '));
    }
    currentKey = null;
    currentParts = [];
    currentList = null;
    blockMode = null;
  };

  const keyRe = /^([A-Za-z0-9_-]+):\s*(.*)$/;
  const listItemRe = /^\s*-\s+(.*)$/;

  for (const line of fmLines) {
    if (currentKey !== null && (line.startsWith(' ') || line.startsWith('\t'))) {
      const listMatch = listItemRe.exec(line);
      if (listMatch && blockMode === null && (currentList !== null || currentParts.length === 0)) {
        if (currentList === null) currentList = [];
        currentList.push(unquoteYamlScalar(listMatch[1]));
        continue;
      }
      const stripped = line.trim();
      if (stripped || blockMode === '|') {
        currentParts.push(stripped);
      }
      continue;
    }

    if (currentKey !== null && blockMode === null && (currentList !== null || currentParts.length === 0)) {
      const listMatch = listItemRe.exec(line);
      if (listMatch && !line.startsWith(' ') && !line.startsWith('\t')) {
        if (currentList === null) currentList = [];
        currentList.push(unquoteYamlScalar(listMatch[1]));
        continue;
      }
    }

    const match = keyRe.exec(line);
    if (match) {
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
    } else if (currentKey !== null && !line.trim() && blockMode === '|') {
      currentParts.push('');
    }
  }

  flush();
  return fields;
}

function normalizeRelSource(value: string): string {
  return value.replace(/\\/g, '/').trim().replace(/^(?:\.\/)+/, '');
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function inferDefaultProfile(division: string, stem: string, rawName: string): 'audit' | 'full' {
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

function readConfig(): AgentsConfig {
  const cfgPath = join(PLUGIN_ROOT, 'agents.json');
  const raw = readFileSync(cfgPath, 'utf-8').replace(/^\uFEFF/, '');
  return JSON.parse(raw) as AgentsConfig;
}

function detectCatalogSource(sourceRepo: string): CatalogSource {
  if (!existsSync(sourceRepo)) return 'missing';
  if (existsSync(join(sourceRepo, '.git'))) return 'git';
  if (existsSync(join(sourceRepo, ARCHIVE_MARKER_FILE))) return 'zip';
  if (existsSync(join(sourceRepo, 'divisions.json'))) return 'local';
  return 'missing';
}

function walkMarkdownFiles(dir: string, out: string[] = []): string[] {
  const items = readdirSync(dir, { withFileTypes: true });
  for (const item of items) {
    const full = join(dir, item.name);
    if (item.isDirectory()) {
      walkMarkdownFiles(full, out);
    } else if (item.isFile() && item.name.toLowerCase().endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function loadCatalogCache(sourceRepo: string): CatalogCache | null {
  const divisionsFile = join(sourceRepo, 'divisions.json');
  if (!existsSync(divisionsFile)) {
    catalogCache = null;
    return null;
  }

  let mtimeMs = 0;
  try {
    mtimeMs = statSync(divisionsFile).mtimeMs;
  } catch {
    return null;
  }

  if (catalogCache && catalogCache.sourceRepo === sourceRepo && catalogCache.mtimeMs === mtimeMs) {
    return catalogCache;
  }

  let divJson: { divisions?: Record<string, { label?: string; color?: string }> };
  try {
    divJson = JSON.parse(readFileSync(divisionsFile, 'utf-8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }

  const divObj = divJson.divisions;
  if (!divObj || typeof divObj !== 'object') return null;

  const divisions: DivisionMeta[] = Object.keys(divObj)
    .sort()
    .map((id) => ({
      id,
      label: typeof divObj[id]?.label === 'string' && divObj[id].label ? divObj[id].label! : id,
      color: typeof divObj[id]?.color === 'string' && divObj[id].color ? divObj[id].color! : '#6366F1',
    }));

  const entries: CachedCatalogEntry[] = [];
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
      if (!text.replace(/^\uFEFF/, '').startsWith('---')) continue;
      const fields = parseFrontmatter(text);
      const rawDesc = fields.description;
      const descStr = Array.isArray(rawDesc) ? rawDesc.join(' ') : rawDesc || '';
      const description = descStr.replace(/\s+/g, ' ').trim();
      if (!description) continue;

      const stem = basename(filePath, '.md');
      const rawNameField = fields.name;
      const rawName = typeof rawNameField === 'string' && rawNameField.trim() ? rawNameField.trim() : stem;
      const source = normalizeRelSource(relative(sourceRepo, filePath));
      const defaultProfile = inferDefaultProfile(div.id, stem, rawName);

      entries.push({
        stem,
        source,
        division: div.id,
        rawName,
        description,
        defaultProfile,
        searchText: `${stem} ${rawName} ${div.id} ${div.label} ${description}`.toLowerCase(),
      });
      count += 1;
    }
    countByDivision.set(div.id, count);
  }

  catalogCache = { sourceRepo, mtimeMs, divisions, entries, countByDivision };
  return catalogCache;
}

function resolveEntryProfile(entry: ConfigEntry): AgentProfile {
  if (Array.isArray(entry.tools)) return 'custom';
  if (entry.profile === 'audit' || entry.profile === 'full') return entry.profile;
  return 'auto';
}

export function loadPanelState(opts: { lastSummary?: string; needsReload?: boolean } = {}): PanelState {
  const cfg = readConfig();
  const sourceRepo = expandHome(cfg.source_repo || '~/.agency-agents');
  const catalogSource = detectCatalogSource(sourceRepo);
  const cache = catalogSource !== 'missing' ? loadCatalogCache(sourceRepo) : null;
  const activeEntries = Array.isArray(cfg.agents) ? cfg.agents : [];

  const activeByDivision = new Map<string, number>();
  const activeAgents: ActiveAgentItem[] = activeEntries.map((entry) => {
    const source = normalizeRelSource(entry.source);
    const division = source.includes('/') ? source.split('/', 1)[0] : '';
    const stem = basename(source, '.md');
    const id = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : stem;
    const filePath = join(PLUGIN_ROOT, 'agents', `${id}.md`);

    let fileExists = false;
    let sizeKb = 0;
    let description = '';
    let tools: string[] = [];

    if (existsSync(filePath)) {
      fileExists = true;
      try {
        sizeKb = Math.round((statSync(filePath).size / 1024) * 10) / 10;
        const fields = parseFrontmatter(readFileSync(filePath, 'utf-8'));
        const descRaw = fields.description;
        description = (Array.isArray(descRaw) ? descRaw.join(' ') : descRaw || '').replace(/\s+/g, ' ').trim();
        if (Array.isArray(fields.tools)) {
          tools = fields.tools;
        }
      } catch {
        // leave defaults on read error
      }
    }

    if (division) {
      activeByDivision.set(division, (activeByDivision.get(division) ?? 0) + 1);
    }

    return {
      id,
      source,
      division,
      profile: resolveEntryProfile(entry),
      description,
      tools,
      fileExists,
      filePath,
      sizeKb,
    };
  });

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

  return {
    pluginRoot: PLUGIN_ROOT,
    sourceRepo,
    catalogAvailable: cache !== null,
    catalogSource,
    activeAgents,
    divisions,
    totalCatalogAgents: cache ? cache.entries.length : 0,
    ...(opts.lastSummary !== undefined ? { lastSummary: opts.lastSummary } : {}),
    ...(opts.needsReload !== undefined ? { needsReload: opts.needsReload } : {}),
  };
}

export function browseCatalog(params: {
  query?: string;
  division?: string;
  onlyInactive?: boolean;
  limit?: number;
  offset?: number;
}): CatalogBrowseResult {
  const cfg = readConfig();
  const sourceRepo = expandHome(cfg.source_repo || '~/.agency-agents');
  const cache = loadCatalogCache(sourceRepo);
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? 30), 1), 100);
  const offset = Math.max(Math.trunc(params.offset ?? 0), 0);

  if (!cache) {
    return { items: [], totalMatches: 0, offset, limit };
  }

  const activeMap = new Map<string, AgentProfile>();
  for (const entry of cfg.agents ?? []) {
    activeMap.set(normalizeRelSource(entry.source).toLowerCase(), resolveEntryProfile(entry));
  }

  const query = (params.query || '').trim().toLowerCase();
  const division = (params.division || '').trim().toLowerCase();
  const onlyInactive = Boolean(params.onlyInactive);

  const matched: CatalogAgentItem[] = [];
  for (const entry of cache.entries) {
    if (division && division !== 'all' && entry.division.toLowerCase() !== division) continue;
    const activeProfile = activeMap.get(entry.source.toLowerCase());
    const isActive = activeProfile !== undefined;
    if (onlyInactive && isActive) continue;
    if (query && !entry.searchText.includes(query)) continue;

    matched.push({
      stem: entry.stem,
      source: entry.source,
      division: entry.division,
      rawName: entry.rawName,
      description: entry.description,
      defaultProfile: entry.defaultProfile,
      isActive,
      ...(isActive ? { activeProfile } : {}),
    });
  }

  return {
    items: matched.slice(offset, offset + limit),
    totalMatches: matched.length,
    offset,
    limit,
  };
}

async function resolvePythonRunner(): Promise<PythonRunner> {
  if (cachedPython) return cachedPython;

  const candidates: PythonRunner[] = [
    { exe: 'python3', prefixArgs: [] },
    { exe: 'python', prefixArgs: [] },
  ];
  if (process.platform === 'win32') {
    candidates.push({ exe: 'py', prefixArgs: ['-3'] });
  }
  candidates.push(
    { exe: 'mise', prefixArgs: ['exec', '--', 'python'] },
    { exe: 'mise', prefixArgs: ['exec', 'python', '--', 'python'] },
  );

  const probe = "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 2)";
  for (const candidate of candidates) {
    try {
      await execFileAsync(candidate.exe, [...candidate.prefixArgs, '-c', probe], {
        windowsHide: true,
        timeout: 15000,
      });
      cachedPython = candidate;
      return candidate;
    } catch {
      continue;
    }
  }

  throw new Error('Python 3.11+ was not found (tried python3, python, py -3, and mise).');
}

async function runSync(args: string[]): Promise<string> {
  const runner = await resolvePythonRunner();
  const syncPy = join(PLUGIN_ROOT, 'sync.py');
  try {
    const { stdout } = await execFileAsync(runner.exe, [...runner.prefixArgs, syncPy, ...args], {
      cwd: PLUGIN_ROOT,
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
    });
    catalogCache = null;
    const lines = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const summary = [...lines].reverse().find((line) => line.startsWith('Summary:')) ?? lines[lines.length - 1] ?? 'Done';
    return summary;
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    const detail = (e.stderr || e.stdout || e.message || String(err)).trim();
    throw new Error(detail);
  }
}

export async function addAgent(id: string, profile?: 'audit' | 'full' | 'auto'): Promise<PanelState> {
  const args = ['--add', id];
  if (profile === 'audit' || profile === 'full') {
    args.push('--profile', profile);
  }
  const summary = await runSync(args);
  return loadPanelState({ lastSummary: summary, needsReload: true });
}

export async function removeAgent(id: string): Promise<PanelState> {
  const summary = await runSync(['--remove', id]);
  return loadPanelState({ lastSummary: summary, needsReload: true });
}

export async function setAgentProfile(id: string, profile: 'audit' | 'full'): Promise<PanelState> {
  const summary = await runSync(['--add', id, '--profile', profile]);
  return loadPanelState({ lastSummary: summary, needsReload: true });
}

export async function syncAgents(updateCatalog = false): Promise<PanelState> {
  const summary = await runSync(updateCatalog ? ['--update'] : []);
  return loadPanelState({ lastSummary: summary, needsReload: false });
}

export async function fetchCatalog(): Promise<PanelState> {
  const summary = await runSync(['--list', 'divisions']);
  return loadPanelState({ lastSummary: summary, needsReload: false });
}
