export type Locale = 'en' | 'ru';

export function resolveLocale(raw?: string): Locale {
  const fallback =
    typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en';
  const candidate = (raw || fallback).trim();
  return /^ru(?:[-_]|$)/i.test(candidate) ? 'ru' : 'en';
}

export function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function toFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const winMatch = /^([A-Za-z]:)(\/.*)?$/.exec(normalized);
  if (winMatch) {
    const drive = winMatch[1];
    const rest = winMatch[2] || '/';
    const encoded = rest
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `file:///${drive}${encoded}`;
  }
  const stripped = normalized.replace(/^\/+/, '');
  const encoded = stripped
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `file:///${encoded}`;
}

export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens < 1000) return `${Math.round(tokens)}`;
  return `${(tokens / 1000).toFixed(tokens >= 10000 ? 0 : 1)}k`;
}

export function formatRelativeDays(isoDate: string | undefined, locale: Locale): string | null {
  if (!isoDate) return null;
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return null;
  const days = Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
  if (days === 0) return locale === 'ru' ? 'сегодня' : 'today';
  if (days === 1) return locale === 'ru' ? 'вчера' : '1d ago';
  return locale === 'ru' ? `${days}д назад` : `${days}d ago`;
}

export function isUnusedDays(isoDate: string | undefined, thresholdDays = 30): boolean {
  if (!isoDate) return true;
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return true;
  return Date.now() - ms >= thresholdDays * 86_400_000;
}

export function parseAuxPaneResponse(value: unknown): { isError?: boolean } {
  if (typeof value !== 'object' || value === null) return {};
  const rec = value as Record<string, unknown>;
  if (typeof rec.isError === 'boolean') {
    return { isError: rec.isError };
  }
  return {};
}

export function createRequestTracker(): {
  next: () => number;
  isCurrent: (id: number) => boolean;
  invalidate: () => void;
} {
  let latest = 0;
  return {
    next: () => {
      latest += 1;
      return latest;
    },
    isCurrent: (id: number) => id === latest,
    invalidate: () => {
      latest += 1;
    },
  };
}

export function isSafeAttributeName(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith('on')) return false;
  if (lower === 'srcdoc' || lower === 'formaction') return false;
  return true;
}

export type SafeChild = Node | string | number | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | undefined> = {},
  children: SafeChild[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (tag === 'button' && attrs.type === undefined) {
    node.setAttribute('type', 'button');
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') {
      node.className = String(v);
      continue;
    }
    if (k === 'text') {
      node.textContent = String(v);
      continue;
    }
    if (!isSafeAttributeName(k)) continue;
    const lower = k.toLowerCase();
    if (lower === 'href' || lower === 'src') {
      const safe = sanitizeHref(String(v));
      if (!safe) continue;
      node.setAttribute(k, safe);
      continue;
    }
    if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(
      typeof child === 'string' || typeof child === 'number'
        ? document.createTextNode(String(child))
        : child,
    );
  }
  return node;
}

export function clearChildren(node: HTMLElement): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea copy fallback
    }
  }
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(ta);
  }
}

export function safeCssColor(raw: string | undefined, fallback = '#6366f1'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return fallback;
}

export function nextProfileGuard(currentProfile: string): {
  allowedDirectToggle: boolean;
  nextProfile?: 'readonly' | 'audit' | 'full';
  requiresEditor: boolean;
} {
  if (currentProfile === 'custom' || currentProfile === 'auto') {
    return { allowedDirectToggle: false, requiresEditor: true };
  }
  if (currentProfile === 'readonly') {
    return { allowedDirectToggle: true, nextProfile: 'audit', requiresEditor: false };
  }
  if (currentProfile === 'audit') {
    return { allowedDirectToggle: true, nextProfile: 'full', requiresEditor: false };
  }
  return { allowedDirectToggle: true, nextProfile: 'readonly', requiresEditor: false };
}

export type BannerKind = 'busy' | 'error' | 'reload' | 'undo' | 'status';

export interface BannerFlags {
  busyLabel: string | null;
  errorMsg: string | null;
  showReloadNotice: boolean;
  hasUndo: boolean;
  statusMsg: string | null;
}

/**
 * Pure helper computing which banners should be rendered simultaneously.
 * Unlike the old if/else chain, reload notice never suppresses status/error/undo feedback.
 */
export function selectVisibleBanners(flags: BannerFlags): BannerKind[] {
  const out: BannerKind[] = [];
  if (flags.busyLabel) out.push('busy');
  if (flags.errorMsg) out.push('error');
  if (flags.hasUndo) out.push('undo');
  if (flags.statusMsg && !flags.busyLabel) out.push('status');
  if (flags.showReloadNotice) out.push('reload');
  return out;
}
