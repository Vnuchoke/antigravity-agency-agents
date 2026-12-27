import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import type {
  ActiveAgentItem,
  AgentProfile,
  CatalogAgentItem,
  CatalogBrowseResult,
  PanelState,
} from '../types.js';

type Locale = 'ru' | 'en';
type TabId = 'active' | 'catalog';

interface Strings {
  connecting: string;
  tabActive: string;
  tabCatalog: string;
  syncTitle: string;
  updateTitle: string;
  summaryCounts: (audit: number, full: number, other: number) => string;
  filterActivePlaceholder: string;
  searchCatalogPlaceholder: string;
  allDivisions: (total: number) => string;
  hideActive: string;
  attachBtn: string;
  attachTitle: string;
  attachedOk: (id: string) => string;
  openBtnTitle: string;
  openFailed: string;
  removeBtn: string;
  removeTitle: string;
  toggleProfileTitle: (next: 'audit' | 'full') => string;
  addBtn: (profile: string) => string;
  activeBadge: string;
  missingFile: string;
  reloadNotice: string;
  emptyActive: string;
  emptyCatalogMatch: string;
  catalogMissingTitle: string;
  catalogMissingHint: string;
  fetchCatalogBtn: string;
  fetchingCatalog: string;
  loading: string;
  loadMore: (remaining: number) => string;
  matchesCount: (shown: number, total: number) => string;
  busySync: string;
  busyUpdate: string;
  busyAdd: (id: string) => string;
  busyRemove: (id: string) => string;
  busyProfile: (id: string, profile: string) => string;
  catalogSourceLabel: (src: PanelState['catalogSource']) => string;
  toolError: (msg: string) => string;
}

const I18N: Record<Locale, Strings> = {
  ru: {
    connecting: 'Подключение к Antigravity…',
    tabActive: 'Активные',
    tabCatalog: 'Каталог',
    syncTitle: 'Синхронизировать agents.json',
    updateTitle: 'Обновить каталог из GitHub и синхронизировать',
    summaryCounts: (audit, full, other) => {
      const parts = [`${audit} audit`, `${full} full`];
      if (other > 0) parts.push(`${other} custom`);
      return parts.join(' · ');
    },
    filterActivePlaceholder: 'Фильтр активных ролей…',
    searchCatalogPlaceholder: 'Поиск по названию, дивизиону или описанию…',
    allDivisions: (total) => `Все дивизионы (${total})`,
    hideActive: 'Скрыть активные',
    attachBtn: '+ В чат',
    attachTitle: 'Прикрепить сабагента к следующему сообщению в чате',
    attachedOk: (id) => `Прикреплено к следующему сообщению: ${id}`,
    openBtnTitle: 'Открыть промпт (.md) в боковой панели',
    openFailed: 'Не удалось открыть файл в боковой панели.',
    removeBtn: 'Убрать',
    removeTitle: 'Убрать роль из активных',
    toggleProfileTitle: (next) => `Переключить профиль на ${next}`,
    addBtn: (profile) => `+ ${profile}`,
    activeBadge: 'Активен',
    missingFile: 'Файл не найден — нажмите Sync',
    reloadNotice:
      'Изменения сохранены. Новые или удалённые сабагенты появятся в новом чате или после перезагрузки Customizations.',
    emptyActive: 'Нет подходящих активных ролей.',
    emptyCatalogMatch: 'По вашему запросу роли не найдены.',
    catalogMissingTitle: 'Локальный каталог ещё не скачан',
    catalogMissingHint:
      '10 стартовых сабагентов уже работают оффлайн. Нажмите кнопку ниже, чтобы скачать только divisions.json и 18 дивизионов (~4 МБ вместо 70 МБ).',
    fetchCatalogBtn: 'Скачать каталог (~4 МБ)',
    fetchingCatalog: 'Скачиваю каталог…',
    loading: 'Загрузка…',
    loadMore: (remaining) => `Показать ещё (${remaining})`,
    matchesCount: (shown, total) => `Показано ${shown} из ${total}`,
    busySync: 'Синхронизация…',
    busyUpdate: 'Обновление каталога…',
    busyAdd: (id) => `Добавляю ${id}…`,
    busyRemove: (id) => `Удаляю ${id}…`,
    busyProfile: (id, profile) => `Меняю профиль ${id} → ${profile}…`,
    catalogSourceLabel: (src) => {
      if (src === 'git') return 'git';
      if (src === 'zip') return 'zip';
      if (src === 'local') return 'локально';
      return 'нет';
    },
    toolError: (msg) => `Ошибка: ${msg}`,
  },
  en: {
    connecting: 'Connecting to Antigravity…',
    tabActive: 'Active',
    tabCatalog: 'Catalog',
    syncTitle: 'Sync agents.json',
    updateTitle: 'Update upstream catalog from GitHub and sync',
    summaryCounts: (audit, full, other) => {
      const parts = [`${audit} audit`, `${full} full`];
      if (other > 0) parts.push(`${other} custom`);
      return parts.join(' · ');
    },
    filterActivePlaceholder: 'Filter active roles…',
    searchCatalogPlaceholder: 'Search by name, division, or description…',
    allDivisions: (total) => `All divisions (${total})`,
    hideActive: 'Hide active',
    attachBtn: '+ Attach',
    attachTitle: 'Attach this subagent to your next chat message',
    attachedOk: (id) => `Attached to next message: ${id}`,
    openBtnTitle: 'Open prompt (.md) in side pane',
    openFailed: 'Could not open file in side pane.',
    removeBtn: 'Remove',
    removeTitle: 'Remove role from active set',
    toggleProfileTitle: (next) => `Switch profile to ${next}`,
    addBtn: (profile) => `+ ${profile}`,
    activeBadge: 'Active',
    missingFile: 'File missing — click Sync',
    reloadNotice:
      'Changes saved. Added or removed subagents take effect in a new conversation or after reloading Customizations.',
    emptyActive: 'No matching active roles.',
    emptyCatalogMatch: 'No roles match your filters.',
    catalogMissingTitle: 'Local catalog not fetched yet',
    catalogMissingHint:
      'The 10 starter subagents already work offline. Click below to fetch only divisions.json and the 18 division folders (~4 MB instead of 70 MB).',
    fetchCatalogBtn: 'Fetch Catalog (~4 MB)',
    fetchingCatalog: 'Fetching catalog…',
    loading: 'Loading…',
    loadMore: (remaining) => `Load more (${remaining})`,
    matchesCount: (shown, total) => `Showing ${shown} of ${total}`,
    busySync: 'Syncing…',
    busyUpdate: 'Updating catalog…',
    busyAdd: (id) => `Adding ${id}…`,
    busyRemove: (id) => `Removing ${id}…`,
    busyProfile: (id, profile) => `Switching ${id} → ${profile}…`,
    catalogSourceLabel: (src) => {
      if (src === 'git') return 'git';
      if (src === 'zip') return 'zip';
      if (src === 'local') return 'local';
      return 'missing';
    },
    toolError: (msg) => `Error: ${msg}`,
  },
};

function resolveLocale(raw?: string): Locale {
  const candidate = (raw || navigator.language || 'en').trim();
  return /^ru\b/i.test(candidate) ? 'ru' : 'en';
}

function toFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  if (/^[A-Za-z]:\//.test(normalized)) {
    return `file:///${encodeURI(normalized)}`;
  }
  if (normalized.startsWith('/')) {
    return `file://${encodeURI(normalized)}`;
  }
  return `file:///${encodeURI(normalized)}`;
}

interface UiState {
  connected: boolean;
  canAttachContext: boolean;
  locale: Locale;
  tab: TabId;
  panel: PanelState | null;
  activeQuery: string;
  catalogQuery: string;
  catalogDivision: string;
  catalogOnlyInactive: boolean;
  catalogItems: CatalogAgentItem[];
  catalogTotal: number;
  catalogLoading: boolean;
  catalogLoadedOnce: boolean;
  busyLabel: string | null;
  statusMsg: string | null;
  errorMsg: string | null;
  showReloadNotice: boolean;
}

const PAGE_SIZE = 30;

const state: UiState = {
  connected: false,
  canAttachContext: false,
  locale: resolveLocale(),
  tab: 'active',
  panel: null,
  activeQuery: '',
  catalogQuery: '',
  catalogDivision: 'all',
  catalogOnlyInactive: false,
  catalogItems: [],
  catalogTotal: 0,
  catalogLoading: false,
  catalogLoadedOnce: false,
  busyLabel: null,
  statusMsg: null,
  errorMsg: null,
  showReloadNotice: false,
};

let searchDebounceTimer: number | null = null;

const app = new App({ name: 'Agency Agents', version: '1.1.0' }, {});
const root = document.getElementById('root')!;
const auxPaneRespSchema = z.object({ isError: z.boolean().optional() }).passthrough();

function t(): Strings {
  return I18N[state.locale];
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  children: (Node | string | null | undefined | false)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else if (k === 'text') node.textContent = String(v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (!child) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function applyThemeAndLocale(ctx?: {
  theme?: 'light' | 'dark';
  locale?: string;
  styles?: { variables?: Parameters<typeof applyHostStyleVariables>[0] };
}): void {
  const hostCtx = ctx ?? app.getHostContext();
  if (hostCtx?.theme) {
    applyDocumentTheme(hostCtx.theme);
    document.documentElement.setAttribute('data-theme', hostCtx.theme);
  }
  if (hostCtx?.styles?.variables) {
    applyHostStyleVariables(hostCtx.styles.variables);
  }
  if (hostCtx?.locale) {
    state.locale = resolveLocale(hostCtx.locale);
    document.documentElement.setAttribute('lang', state.locale);
  }
}

function applyPanelPayload(
  payload: (Partial<PanelState> & { initialTab?: TabId; initialDivision?: string }) | undefined,
): void {
  if (!payload) return;
  if (Array.isArray(payload.activeAgents)) {
    state.panel = {
      pluginRoot: payload.pluginRoot ?? state.panel?.pluginRoot ?? '',
      sourceRepo: payload.sourceRepo ?? state.panel?.sourceRepo ?? '',
      catalogAvailable: Boolean(payload.catalogAvailable),
      catalogSource: payload.catalogSource ?? 'missing',
      activeAgents: payload.activeAgents,
      divisions: Array.isArray(payload.divisions) ? payload.divisions : [],
      totalCatalogAgents: typeof payload.totalCatalogAgents === 'number' ? payload.totalCatalogAgents : 0,
      ...(payload.lastSummary !== undefined ? { lastSummary: payload.lastSummary } : {}),
      ...(payload.needsReload !== undefined ? { needsReload: payload.needsReload } : {}),
    };
    if (payload.needsReload) state.showReloadNotice = true;
  }
  if (payload.initialTab === 'active' || payload.initialTab === 'catalog') {
    state.tab = payload.initialTab;
  }
  if (typeof payload.initialDivision === 'string' && payload.initialDivision.trim()) {
    state.catalogDivision = payload.initialDivision.trim();
  }
}

async function callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const res = await app.callServerTool({ name, arguments: args });
  if (res.isError) {
    const firstText = res.content?.find((c) => c.type === 'text');
    const msg = firstText && 'text' in firstText ? firstText.text : `Tool ${name} failed`;
    throw new Error(msg);
  }
  return res.structuredContent as T;
}

async function loadState(): Promise<void> {
  try {
    const next = await callTool<PanelState>('get_panel_state', {});
    applyPanelPayload(next);
  } catch (err) {
    state.errorMsg = t().toolError(err instanceof Error ? err.message : String(err));
  }
}

async function loadCatalog(reset = true): Promise<void> {
  if (!state.panel?.catalogAvailable) {
    state.catalogItems = [];
    state.catalogTotal = 0;
    state.catalogLoadedOnce = true;
    return;
  }
  const offset = reset ? 0 : state.catalogItems.length;
  state.catalogLoading = true;
  render();
  try {
    const res = await callTool<CatalogBrowseResult>('browse_catalog', {
      query: state.catalogQuery.trim() || undefined,
      division: state.catalogDivision === 'all' ? undefined : state.catalogDivision,
      onlyInactive: state.catalogOnlyInactive,
      limit: PAGE_SIZE,
      offset,
    });
    state.catalogItems = reset ? res.items : [...state.catalogItems, ...res.items];
    state.catalogTotal = res.totalMatches;
    state.catalogLoadedOnce = true;
  } catch (err) {
    state.errorMsg = t().toolError(err instanceof Error ? err.message : String(err));
  } finally {
    state.catalogLoading = false;
    render();
  }
}

async function runMutation(
  label: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<void> {
  state.busyLabel = label;
  state.errorMsg = null;
  state.statusMsg = null;
  render();
  try {
    const next = await callTool<PanelState>(toolName, args);
    applyPanelPayload(next);
    state.statusMsg = next.lastSummary || null;
    if (state.tab === 'catalog' || state.catalogLoadedOnce) {
      await loadCatalog(true);
    }
  } catch (err) {
    state.errorMsg = t().toolError(err instanceof Error ? err.message : String(err));
  } finally {
    state.busyLabel = null;
    render();
  }
}

async function attachAgentToChat(agent: ActiveAgentItem): Promise<void> {
  if (!state.canAttachContext) return;
  try {
    await app.updateModelContext({
      content: [
        {
          type: 'text',
          text: `Use the ${agent.id} subagent for my next request.`,
          _meta: {
            'com.google.antigravity/ui': {
              label: `Subagent: ${agent.id}`,
              description: agent.description || agent.source,
            },
          },
        },
      ],
    });
    state.errorMsg = null;
    state.statusMsg = t().attachedOk(agent.id);
  } catch (err) {
    state.errorMsg = t().toolError(err instanceof Error ? err.message : String(err));
  }
  render();
}

async function openAgentFile(agent: ActiveAgentItem): Promise<void> {
  try {
    const rawRequest = app.request.bind(app) as (
      req: { method: string; params: Record<string, unknown> },
      schema: typeof auxPaneRespSchema,
    ) => Promise<{ isError?: boolean }>;
    const res = await rawRequest(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri: toFileUri(agent.filePath) },
      },
      auxPaneRespSchema,
    );
    if (res.isError) {
      state.errorMsg = t().openFailed;
      render();
    }
  } catch {
    state.errorMsg = t().openFailed;
    render();
  }
}

function profileBadgeClass(profile: AgentProfile): string {
  if (profile === 'audit') return 'badge-audit';
  if (profile === 'full') return 'badge-full';
  return 'badge-other';
}

function renderActiveCard(agent: ActiveAgentItem): HTMLElement {
  const s = t();
  const busy = state.busyLabel !== null;
  const nextProfile: 'audit' | 'full' = agent.profile === 'audit' ? 'full' : 'audit';

  const profileBtn = el('button', {
    class: `badge badge-btn ${profileBadgeClass(agent.profile)}`,
    disabled: busy,
    title: s.toggleProfileTitle(nextProfile),
    text: agent.profile,
  });
  profileBtn.addEventListener('click', () => {
    void runMutation(s.busyProfile(agent.id, nextProfile), 'set_agent_profile', {
      id: agent.id,
      profile: nextProfile,
    });
  });

  const actions: HTMLElement[] = [];

  if (state.canAttachContext) {
    const attachBtn = el('button', {
      class: 'btn btn-sm',
      disabled: busy || !agent.fileExists,
      title: s.attachTitle,
      text: s.attachBtn,
    });
    attachBtn.addEventListener('click', () => void attachAgentToChat(agent));
    actions.push(attachBtn);
  }

  const openBtn = el('button', {
    class: 'btn btn-sm btn-icon',
    disabled: busy || !agent.fileExists,
    title: s.openBtnTitle,
    text: '📄',
  });
  openBtn.addEventListener('click', () => void openAgentFile(agent));
  actions.push(openBtn);

  const removeBtn = el('button', {
    class: 'btn btn-sm btn-danger',
    disabled: busy,
    title: s.removeTitle,
    text: s.removeBtn,
  });
  removeBtn.addEventListener('click', () => {
    void runMutation(s.busyRemove(agent.id), 'remove_agent', { id: agent.id });
  });
  actions.push(removeBtn);

  return el('div', { class: 'card' }, [
    el('div', { class: 'card-header' }, [
      el('div', { class: 'card-title-wrap' }, [
        el('div', { class: 'agent-id', text: agent.id }),
        el('div', { class: 'agent-sub' }, [
          agent.division ? el('span', { class: 'badge badge-div', text: agent.division }) : null,
          agent.fileExists
            ? el('span', { text: `${agent.sizeKb} KB` })
            : el('span', { class: 'muted', text: s.missingFile }),
        ]),
      ]),
      profileBtn,
    ]),
    agent.description ? el('div', { class: 'agent-desc', text: agent.description }) : null,
    el('div', { class: 'card-footer' }, [
      el('span', { class: 'muted', text: `${agent.tools.length} tools` }),
      el('div', { class: 'card-actions' }, actions),
    ]),
  ]);
}

function renderCatalogCard(item: CatalogAgentItem): HTMLElement {
  const s = t();
  const busy = state.busyLabel !== null;
  const altProfile: 'audit' | 'full' = item.defaultProfile === 'audit' ? 'full' : 'audit';
  const actions: HTMLElement[] = [];

  if (item.isActive) {
    actions.push(
      el('span', {
        class: `badge ${profileBadgeClass(item.activeProfile || item.defaultProfile)}`,
        text: `${s.activeBadge} · ${item.activeProfile || item.defaultProfile}`,
      }),
    );
    const removeBtn = el('button', {
      class: 'btn btn-sm btn-danger',
      disabled: busy,
      text: s.removeBtn,
    });
    removeBtn.addEventListener('click', () => {
      void runMutation(s.busyRemove(item.stem), 'remove_agent', { id: item.stem });
    });
    actions.push(removeBtn);
  } else {
    const primaryAdd = el('button', {
      class: 'btn btn-sm btn-primary',
      disabled: busy,
      text: s.addBtn(item.defaultProfile),
    });
    primaryAdd.addEventListener('click', () => {
      void runMutation(s.busyAdd(item.stem), 'add_agent', {
        id: item.stem,
        profile: item.defaultProfile,
      });
    });

    const secondaryAdd = el('button', {
      class: 'btn btn-sm',
      disabled: busy,
      text: s.addBtn(altProfile),
    });
    secondaryAdd.addEventListener('click', () => {
      void runMutation(s.busyAdd(item.stem), 'add_agent', {
        id: item.stem,
        profile: altProfile,
      });
    });

    actions.push(primaryAdd, secondaryAdd);
  }

  return el('div', { class: 'card' }, [
    el('div', { class: 'card-header' }, [
      el('div', { class: 'card-title-wrap' }, [
        el('div', { class: 'agent-id', text: item.stem }),
        el('div', { class: 'agent-sub' }, [
          el('span', { class: 'badge badge-div', text: item.division }),
          item.rawName !== item.stem ? el('span', { text: item.rawName }) : null,
        ]),
      ]),
    ]),
    el('div', { class: 'agent-desc', text: item.description }),
    el('div', { class: 'card-footer' }, [
      el('span', { class: 'muted', text: item.source }),
      el('div', { class: 'card-actions' }, actions),
    ]),
  ]);
}

function renderActiveTab(panel: PanelState): HTMLElement[] {
  const s = t();
  const nodes: HTMLElement[] = [];

  let auditCount = 0;
  let fullCount = 0;
  let otherCount = 0;
  for (const a of panel.activeAgents) {
    if (a.profile === 'audit') auditCount += 1;
    else if (a.profile === 'full') fullCount += 1;
    else otherCount += 1;
  }

  nodes.push(
    el('div', { class: 'meta-bar' }, [
      el('span', { text: s.summaryCounts(auditCount, fullCount, otherCount) }),
      panel.catalogAvailable
        ? el('span', { text: `${panel.totalCatalogAgents} · ${s.catalogSourceLabel(panel.catalogSource)}` })
        : null,
    ]),
  );

  if (panel.activeAgents.length > 5) {
    const input = el('input', {
      class: 'input',
      type: 'search',
      'data-role': 'active-search',
      placeholder: s.filterActivePlaceholder,
    }) as HTMLInputElement;
    input.value = state.activeQuery;
    input.addEventListener('input', () => {
      state.activeQuery = input.value;
      render();
    });
    nodes.push(input);
  }

  const q = state.activeQuery.trim().toLowerCase();
  const filtered = q
    ? panel.activeAgents.filter((a) =>
        `${a.id} ${a.division} ${a.description} ${a.profile}`.toLowerCase().includes(q),
      )
    : panel.activeAgents;

  if (filtered.length === 0) {
    nodes.push(el('div', { class: 'empty-state', text: s.emptyActive }));
    return nodes;
  }

  const list = el('div', { class: 'list' });
  for (const agent of filtered) {
    list.appendChild(renderActiveCard(agent));
  }
  nodes.push(list);
  return nodes;
}

function renderCatalogTab(panel: PanelState): HTMLElement[] {
  const s = t();
  const busy = state.busyLabel !== null;
  const nodes: HTMLElement[] = [];

  if (!panel.catalogAvailable) {
    const fetchBtn = el(
      'button',
      { class: 'btn btn-primary btn-wide', disabled: busy },
      [
        busy ? el('span', { class: 'spinner' }) : null,
        el('span', { text: busy ? s.fetchingCatalog : s.fetchCatalogBtn }),
      ],
    );
    fetchBtn.addEventListener('click', () => {
      void runMutation(s.fetchingCatalog, 'fetch_catalog', {});
    });

    nodes.push(
      el('div', { class: 'empty-state' }, [
        el('strong', { text: s.catalogMissingTitle }),
        el('div', { text: s.catalogMissingHint }),
        fetchBtn,
      ]),
    );
    return nodes;
  }

  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    'data-role': 'catalog-search',
    placeholder: s.searchCatalogPlaceholder,
  }) as HTMLInputElement;
  searchInput.value = state.catalogQuery;
  searchInput.addEventListener('input', () => {
    state.catalogQuery = searchInput.value;
    if (searchDebounceTimer !== null) window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(() => {
      void loadCatalog(true);
    }, 150);
  });

  const select = el('select', { class: 'select' }) as HTMLSelectElement;
  const allOpt = el('option', {
    value: 'all',
    text: s.allDivisions(panel.totalCatalogAgents),
  }) as HTMLOptionElement;
  select.appendChild(allOpt);
  for (const div of panel.divisions) {
    select.appendChild(
      el('option', {
        value: div.id,
        text: `${div.label} (${div.count})`,
      }),
    );
  }
  select.value = state.catalogDivision;
  select.addEventListener('change', () => {
    state.catalogDivision = select.value;
    void loadCatalog(true);
  });

  const hideCheck = el('input', { type: 'checkbox' }) as HTMLInputElement;
  hideCheck.checked = state.catalogOnlyInactive;
  hideCheck.addEventListener('change', () => {
    state.catalogOnlyInactive = hideCheck.checked;
    void loadCatalog(true);
  });

  nodes.push(
    el('div', { class: 'controls' }, [
      searchInput,
      el('div', { class: 'controls-row' }, [
        select,
        el('label', { class: 'checkbox-label' }, [hideCheck, el('span', { text: s.hideActive })]),
      ]),
    ]),
  );

  if (state.catalogLoading && state.catalogItems.length === 0) {
    nodes.push(
      el('div', { class: 'banner banner-info' }, [
        el('span', { class: 'spinner' }),
        el('span', { class: 'banner-text', text: s.loading }),
      ]),
    );
    return nodes;
  }

  if (state.catalogLoadedOnce && state.catalogItems.length === 0) {
    nodes.push(el('div', { class: 'empty-state', text: s.emptyCatalogMatch }));
    return nodes;
  }

  nodes.push(
    el('div', { class: 'meta-bar' }, [
      el('span', { text: s.matchesCount(state.catalogItems.length, state.catalogTotal) }),
      state.catalogLoading ? el('span', { class: 'spinner' }) : null,
    ]),
  );

  const list = el('div', { class: 'list' });
  for (const item of state.catalogItems) {
    list.appendChild(renderCatalogCard(item));
  }
  nodes.push(list);

  const remaining = state.catalogTotal - state.catalogItems.length;
  if (remaining > 0) {
    const moreBtn = el('button', {
      class: 'btn btn-wide',
      disabled: state.catalogLoading,
      text: s.loadMore(remaining),
    });
    moreBtn.addEventListener('click', () => void loadCatalog(false));
    nodes.push(moreBtn);
  }

  return nodes;
}

function render(): void {
  const s = t();
  const activeEl = document.activeElement;
  const focusRole = activeEl instanceof HTMLInputElement ? activeEl.dataset.role : null;
  const selStart = activeEl instanceof HTMLInputElement ? activeEl.selectionStart : null;
  const selEnd = activeEl instanceof HTMLInputElement ? activeEl.selectionEnd : null;

  root.innerHTML = '';
  const wrap = el('div', { class: 'app' });
  const busy = state.busyLabel !== null;

  const syncBtn = el('button', {
    class: 'btn btn-sm btn-icon',
    title: s.syncTitle,
    disabled: !state.connected || busy,
    text: '↻',
  });
  syncBtn.addEventListener('click', () => {
    void runMutation(s.busySync, 'sync_agents', { updateCatalog: false });
  });

  const updateBtn = el('button', {
    class: 'btn btn-sm btn-icon',
    title: s.updateTitle,
    disabled: !state.connected || busy,
    text: '↓',
  });
  updateBtn.addEventListener('click', () => {
    void runMutation(s.busyUpdate, 'sync_agents', { updateCatalog: true });
  });

  wrap.appendChild(
    el('div', { class: 'header' }, [
      el('div', { class: 'header-left' }, [
        el('span', { class: 'brand-dot', text: '◆' }),
        el('h1', { class: 'header-title', text: 'Agency Agents' }),
        state.panel
          ? el('span', { class: 'count-pill', text: String(state.panel.activeAgents.length) })
          : null,
      ]),
      el('div', { class: 'header-actions' }, [syncBtn, updateBtn]),
    ]),
  );

  if (!state.connected || !state.panel) {
    wrap.appendChild(
      el('div', { class: 'banner banner-info' }, [
        el('span', { class: 'spinner' }),
        el('span', { class: 'banner-text', text: s.connecting }),
      ]),
    );
    root.appendChild(wrap);
    return;
  }

  const activeTabBtn = el('button', {
    class: `tab-btn ${state.tab === 'active' ? 'active' : ''}`,
    text: `${s.tabActive} (${state.panel.activeAgents.length})`,
  });
  activeTabBtn.addEventListener('click', () => {
    state.tab = 'active';
    render();
  });

  const catalogTabLabel = state.panel.catalogAvailable
    ? `${s.tabCatalog} (${state.panel.totalCatalogAgents})`
    : s.tabCatalog;
  const catalogTabBtn = el('button', {
    class: `tab-btn ${state.tab === 'catalog' ? 'active' : ''}`,
    text: catalogTabLabel,
  });
  catalogTabBtn.addEventListener('click', () => {
    state.tab = 'catalog';
    render();
    if (!state.catalogLoadedOnce) {
      void loadCatalog(true);
    }
  });

  wrap.appendChild(el('div', { class: 'tabs' }, [activeTabBtn, catalogTabBtn]));

  if (state.busyLabel) {
    wrap.appendChild(
      el('div', { class: 'banner banner-info' }, [
        el('span', { class: 'spinner' }),
        el('span', { class: 'banner-text', text: state.busyLabel }),
      ]),
    );
  }

  if (state.errorMsg) {
    const closeBtn = el('button', { class: 'banner-close', text: '×' });
    closeBtn.addEventListener('click', () => {
      state.errorMsg = null;
      render();
    });
    wrap.appendChild(
      el('div', { class: 'banner banner-error' }, [
        el('span', { class: 'banner-text', text: state.errorMsg }),
        closeBtn,
      ]),
    );
  }

  if (state.showReloadNotice) {
    const closeBtn = el('button', { class: 'banner-close', text: '×' });
    closeBtn.addEventListener('click', () => {
      state.showReloadNotice = false;
      render();
    });
    wrap.appendChild(
      el('div', { class: 'banner banner-warn' }, [
        el('span', { class: 'banner-text', text: s.reloadNotice }),
        closeBtn,
      ]),
    );
  } else if (state.statusMsg && !state.busyLabel) {
    const closeBtn = el('button', { class: 'banner-close', text: '×' });
    closeBtn.addEventListener('click', () => {
      state.statusMsg = null;
      render();
    });
    wrap.appendChild(
      el('div', { class: 'banner banner-ok' }, [
        el('span', { class: 'banner-text', text: state.statusMsg }),
        closeBtn,
      ]),
    );
  }

  const contentNodes =
    state.tab === 'active' ? renderActiveTab(state.panel) : renderCatalogTab(state.panel);
  for (const node of contentNodes) {
    wrap.appendChild(node);
  }

  root.appendChild(wrap);

  if (focusRole) {
    const next = root.querySelector(`input[data-role="${focusRole}"]`);
    if (next instanceof HTMLInputElement) {
      next.focus();
      if (selStart !== null && selEnd !== null) {
        next.setSelectionRange(selStart, selEnd);
      }
    }
  }
}

app.ontoolresult = (result) => {
  applyPanelPayload(
    result.structuredContent as
      | (Partial<PanelState> & { initialTab?: TabId; initialDivision?: string })
      | undefined,
  );
  render();
  if (state.tab === 'catalog' && state.panel?.catalogAvailable && !state.catalogLoadedOnce) {
    void loadCatalog(true);
  }
};

app.onhostcontextchanged = (ctx) => {
  applyThemeAndLocale(ctx);
  render();
};

async function init(): Promise<void> {
  render();
  await app.connect();
  state.connected = true;
  state.canAttachContext = Boolean(app.getHostCapabilities()?.updateModelContext);
  applyThemeAndLocale();
  await loadState();
  render();
  if (state.tab === 'catalog' && state.panel?.catalogAvailable && !state.catalogLoadedOnce) {
    void loadCatalog(true);
  }
}

void init();
