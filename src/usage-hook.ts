import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MAX_TRACKED_CONVERSATIONS = 50;
const MAX_AGENT_NAME_LEN = 120;

interface HookInput {
  conversationId?: string;
  toolCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  error?: string;
}

interface UsageRecord {
  count: number;
  lastUsedAt: string;
  pairedWith: Record<string, number>;
}

interface UsageStore {
  version: 1;
  agents: Record<string, UsageRecord>;
  conversations: Record<string, string[]>;
}

export function resolveHookDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const fromPluginData = (env.PLUGIN_DATA || env.AGENCY_AGENTS_DATA_DIR || '').trim();
  if (fromPluginData && !fromPluginData.includes('${')) {
    return resolve(fromPluginData);
  }
  const fromPluginRoot = (env.PLUGIN_ROOT || '').trim();
  if (fromPluginRoot && !fromPluginRoot.includes('${')) {
    return join(resolve(fromPluginRoot), '.data');
  }
  return join(resolve(__dirname, '..'), '.data');
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = join(dir, `.${basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  try {
    writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf-8', mode: 0o600 });
    renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function recordSubagentUsage(input: HookInput, dataDir: string, nowIso = new Date().toISOString()): boolean {
  const toolName = (input.toolCall?.name || '').toLowerCase();
  if (toolName && toolName !== 'invoke_subagent') return false;

  const args = input.toolCall?.args;
  const rawType =
    (typeof args?.TypeName === 'string' && args.TypeName) ||
    (typeof args?.typeName === 'string' && args.typeName) ||
    (typeof args?.type_name === 'string' && args.type_name) ||
    '';
  const agentName = rawType.trim();
  if (!agentName || agentName.length > MAX_AGENT_NAME_LEN) return false;
  if (/[\x00-\x1f\x7f/\\]/.test(agentName)) return false;

  const usagePath = join(dataDir, 'usage.json');
  let store: UsageStore = { version: 1, agents: {}, conversations: {} };
  if (existsSync(usagePath)) {
    try {
      const parsed = JSON.parse(readFileSync(usagePath, 'utf-8')) as Partial<UsageStore>;
      if (parsed && typeof parsed.agents === 'object' && parsed.agents) {
        store = {
          version: 1,
          agents: parsed.agents,
          conversations: typeof parsed.conversations === 'object' && parsed.conversations ? parsed.conversations : {},
        };
      }
    } catch {
      store = { version: 1, agents: {}, conversations: {} };
    }
  }

  const rec: UsageRecord = store.agents[agentName] ?? { count: 0, lastUsedAt: nowIso, pairedWith: {} };
  rec.count += 1;
  rec.lastUsedAt = nowIso;
  if (!rec.pairedWith || typeof rec.pairedWith !== 'object') rec.pairedWith = {};
  store.agents[agentName] = rec;

  const convId = typeof input.conversationId === 'string' ? input.conversationId.trim() : '';
  if (convId && convId.length <= 128) {
    const seen = Array.isArray(store.conversations[convId]) ? store.conversations[convId] : [];
    if (!seen.includes(agentName)) {
      const others = new Set(seen);
      for (const other of others) {
        rec.pairedWith[other] = (rec.pairedWith[other] ?? 0) + 1;
        const otherRec = store.agents[other];
        if (otherRec) {
          if (!otherRec.pairedWith || typeof otherRec.pairedWith !== 'object') otherRec.pairedWith = {};
          otherRec.pairedWith[agentName] = (otherRec.pairedWith[agentName] ?? 0) + 1;
        }
      }
      seen.push(agentName);
      store.conversations[convId] = seen;
    }
    // Keep only most recent MAX_TRACKED_CONVERSATIONS entries
    const keys = Object.keys(store.conversations);
    if (keys.length > MAX_TRACKED_CONVERSATIONS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_TRACKED_CONVERSATIONS)) {
        delete store.conversations[oldKey];
      }
    }
  }

  atomicWriteJson(usagePath, store);
  return true;
}

function main(): void {
  try {
    const raw = readFileSync(0, 'utf-8').trim();
    if (raw) {
      const input = JSON.parse(raw) as HookInput;
      recordSubagentUsage(input, resolveHookDataDir());
    }
  } catch {
    // Always fail open silently for telemetry hooks
  }
  process.stdout.write('{}\n');
}

const isDirectRun =
  typeof process.argv[1] === 'string' && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main();
}
