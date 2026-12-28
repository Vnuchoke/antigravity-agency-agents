import type {
  ActiveSort,
  CatalogSort,
  CatalogSource,
  PanelScope,
  PanelTab,
  UiLocale,
} from '../types.js';

export interface Strings {
  connecting: string;
  connectFailed: (msg: string) => string;
  retryBtn: string;
  tabActive: string;
  tabCatalog: string;
  tabPacks: string;
  scopeGlobal: string;
  scopeWorkspace: string;
  initWorkspaceBtn: string;
  initWorkspaceHint: string;
  syncTitle: string;
  updateTitle: string;
  updateAvailableTitle: string;
  langSwitchTitle: string;
  budgetLabel: (count: number, descTokens: string) => string;
  budgetTitle: (promptTokens: string, capAgents: number, capTokens: string) => string;
  summaryCounts: (readonlyCount: number, audit: number, full: number, custom: number) => string;
  filterActivePlaceholder: string;
  searchCatalogPlaceholder: string;
  allDivisions: (total: number) => string;
  allProfiles: string;
  profileReadonly: string;
  profileAudit: string;
  profileFull: string;
  profileCustom: string;
  profileAuto: string;
  filterModeAll: string;
  filterModeInactive: string;
  filterModeActive: string;
  filterModeFavorites: string;
  sortLabel: string;
  sortName: string;
  sortDivision: string;
  sortSize: string;
  sortUsage: string;
  sortRelevance: string;
  sortTokens: string;
  attachBtn: string;
  attachTitle: string;
  attachSquadBtn: (n: number) => string;
  attachedOk: (id: string) => string;
  attachedSquadOk: (n: number) => string;
  runChatBtn: string;
  runChatTitle: string;
  runChatOk: (id: string) => string;
  copyPromptBtn: string;
  copyPromptTitle: string;
  copiedOk: string;
  copyFailed: string;
  openBtnTitle: string;
  openFailed: string;
  previewBtn: string;
  previewTitle: string;
  configureBtn: string;
  configureTitle: string;
  removeBtn: string;
  removeTitle: string;
  toggleProfileTitle: (next: string) => string;
  customProfileGuardTitle: string;
  addBtn: (profile: string) => string;
  activeBadge: string;
  missingFile: string;
  driftedBadge: string;
  modifiedBadge: string;
  overlayBadge: string;
  compactBadge: string;
  usedBadge: (n: number, rel: string | null) => string;
  unused30dBadge: string;
  favoriteAddTitle: string;
  favoriteRemoveTitle: string;
  selectLabel: (id: string) => string;
  selectedCount: (n: number) => string;
  clearSelection: string;
  bulkAddBtn: string;
  bulkRemoveBtn: string;
  bulkProfileLabel: string;
  reloadNotice: string;
  reloadLinkLabel: string;
  emptyActive: string;
  emptyActiveNone: string;
  emptyCatalogMatch: string;
  catalogMissingTitle: string;
  catalogMissingHint: (activeCount: number) => string;
  fetchCatalogBtn: string;
  fetchingCatalog: string;
  loading: string;
  loadMore: (remaining: number) => string;
  matchesCount: (shown: number, total: number) => string;
  busySync: string;
  busyUpdate: string;
  busyDiff: string;
  busyAdd: (id: string) => string;
  busyRemove: (id: string) => string;
  busyProfile: (id: string, profile: string) => string;
  busyConfig: (id: string) => string;
  busyBulk: (count: number) => string;
  busyPack: (slug: string) => string;
  busyOverlay: (id: string) => string;
  busyUndo: string;
  undoBtn: string;
  undoLabel: (label: string) => string;
  catalogSourceLabel: (src: CatalogSource) => string;
  toolError: (msg: string) => string;
  closeLabel: string;
  // Packs tab
  recommendedTitle: string;
  recommendedSubtitle: (signals: string) => string;
  recommendedEmpty: string;
  recommendedLoading: string;
  recommendedRefresh: string;
  installBtn: string;
  packsBuiltinTitle: string;
  packsUpstreamTitle: string;
  packsEmpty: string;
  packInstalledBadge: (done: number, total: number) => string;
  installPackBtn: (missing: number) => string;
  packAllInstalled: string;
  // Preview drawer
  previewTabOverview: string;
  previewTabOverlay: string;
  previewTabDiff: string;
  overlayHint: string;
  overlaySaveBtn: string;
  overlayClearBtn: string;
  overlaySavedOk: (id: string) => string;
  noDiffMsg: string;
  toolsHeading: string;
  disallowedToolsHeading: string;
  skillsHeading: string;
  warningsHeading: string;
  pairedWithHeading: string;
  promptHeading: string;
  modelLabel: string;
  policyLabel: string;
  compactLabel: string;
  tokensLabel: (total: number, desc: number) => string;
  // Diff modal
  diffModalTitle: string;
  diffCurrentCommit: (commit: string) => string;
  diffUpstreamCommit: (commit: string) => string;
  diffUpToDate: string;
  diffCounts: (outdated: number, modified: number) => string;
  diffForceLabel: string;
  diffApplyBtn: string;
  diffCancelBtn: string;
  diffEmptyItems: string;
  // Tool editor modal
  editorModalTitle: (id: string) => string;
  editorProfileLegend: string;
  editorPresetLabel: string;
  editorToolsLabel: string;
  editorModelPlaceholder: string;
  editorPolicyDefault: string;
  editorSaveBtn: string;
  editorCancelBtn: string;
  editorProfileDescriptions: Record<'readonly' | 'audit' | 'full' | 'custom', string>;
}

const EN: Strings = {
  connecting: 'Connecting to Antigravity…',
  connectFailed: (msg) => `Could not connect to Antigravity: ${msg}`,
  retryBtn: 'Retry',
  tabActive: 'Active',
  tabCatalog: 'Catalog',
  tabPacks: 'Packs',
  scopeGlobal: 'Global',
  scopeWorkspace: 'Workspace',
  initWorkspaceBtn: 'Init .agents/agency-agents.json',
  initWorkspaceHint: 'Create a workspace manifest to override global roles for this project.',
  syncTitle: 'Sync agents.json',
  updateTitle: 'Preview upstream catalog diff & update',
  updateAvailableTitle: 'Upstream updates available — click to review diff',
  langSwitchTitle: 'Switch interface language (EN / RU)',
  budgetLabel: (count, descTokens) => `${count} · ~${descTokens} tok`,
  budgetTitle: (promptTokens, capAgents, capTokens) =>
    `Active description tokens vs soft cap (${capAgents} roles / ~${capTokens} desc tok). Full prompt total: ~${promptTokens} tok.`,
  summaryCounts: (r, a, f, c) => {
    const parts: string[] = [];
    if (r > 0) parts.push(`${r} readonly`);
    parts.push(`${a} audit`, `${f} full`);
    if (c > 0) parts.push(`${c} custom`);
    return parts.join(' · ');
  },
  filterActivePlaceholder: 'Filter active roles…',
  searchCatalogPlaceholder: 'Search name, division, description, body, or services…',
  allDivisions: (total) => `All divisions (${total})`,
  allProfiles: 'All profiles',
  profileReadonly: 'readonly',
  profileAudit: 'audit',
  profileFull: 'full',
  profileCustom: 'custom',
  profileAuto: 'auto',
  filterModeAll: 'All',
  filterModeInactive: 'Hide active',
  filterModeActive: 'Only active',
  filterModeFavorites: 'Favorites',
  sortLabel: 'Sort',
  sortName: 'Name',
  sortDivision: 'Division',
  sortSize: 'Size',
  sortUsage: 'Usage',
  sortRelevance: 'Relevance',
  sortTokens: 'Tokens',
  attachBtn: 'Attach',
  attachTitle: 'Attach this subagent to your next chat message',
  attachSquadBtn: (n) => `Attach squad (${n})`,
  attachedOk: (id) => `Attached to next message: ${id}`,
  attachedSquadOk: (n) => `Attached ${n} subagents to next message`,
  runChatBtn: 'Run',
  runChatTitle: 'Start a new background conversation with this role',
  runChatOk: (id) => `Started new chat with ${id}`,
  copyPromptBtn: 'Copy',
  copyPromptTitle: 'Copy prompt Markdown to clipboard',
  copiedOk: 'Copied to clipboard',
  copyFailed: 'Clipboard copy failed',
  openBtnTitle: 'Open prompt (.md) in side pane',
  openFailed: 'Could not open file in side pane.',
  previewBtn: 'Preview',
  previewTitle: 'Inspect full prompt, warnings, and overlay',
  configureBtn: 'Tools',
  configureTitle: 'Edit profile, tool permissions, model & compact mode',
  removeBtn: 'Remove',
  removeTitle: 'Remove role from active set',
  toggleProfileTitle: (next) => `Switch profile to ${next}`,
  customProfileGuardTitle: 'Custom tools configured — click to open tool editor safely',
  addBtn: (profile) => `+ ${profile}`,
  activeBadge: 'Active',
  missingFile: 'File missing — click Sync',
  driftedBadge: 'Outdated',
  modifiedBadge: 'Modified',
  overlayBadge: 'Overlay',
  compactBadge: 'Compact',
  usedBadge: (n, rel) => (rel ? `Used ${n}× · ${rel}` : `Used ${n}×`),
  unused30dBadge: 'Unused 30d',
  favoriteAddTitle: 'Add to favorites',
  favoriteRemoveTitle: 'Remove from favorites',
  selectLabel: (id) => `Select ${id}`,
  selectedCount: (n) => `${n} selected`,
  clearSelection: 'Clear',
  bulkAddBtn: 'Add',
  bulkRemoveBtn: 'Remove',
  bulkProfileLabel: 'Set profile',
  reloadNotice:
    'Changes saved. Added or removed subagents take effect in a new chat or after reloading ',
  reloadLinkLabel: 'Agency Agents Customizations',
  emptyActive: 'No matching active roles.',
  emptyActiveNone: 'No active roles yet. Browse Catalog or install a Pack.',
  emptyCatalogMatch: 'No roles match your filters.',
  catalogMissingTitle: 'Local catalog not fetched yet',
  catalogMissingHint: (activeCount) =>
    `${activeCount} active subagent${activeCount === 1 ? '' : 's'} already work offline. Fetch the catalog to browse all upstream roles and divisions.`,
  fetchCatalogBtn: 'Fetch Catalog',
  fetchingCatalog: 'Fetching catalog…',
  loading: 'Loading…',
  loadMore: (remaining) => `Load more (${remaining})`,
  matchesCount: (shown, total) => `Showing ${shown} of ${total}`,
  busySync: 'Syncing…',
  busyUpdate: 'Updating catalog…',
  busyDiff: 'Checking upstream diff…',
  busyAdd: (id) => `Adding ${id}…`,
  busyRemove: (id) => `Removing ${id}…`,
  busyProfile: (id, profile) => `Switching ${id} → ${profile}…`,
  busyConfig: (id) => `Saving config for ${id}…`,
  busyBulk: (count) => `Updating ${count} roles…`,
  busyPack: (slug) => `Installing pack ${slug}…`,
  busyOverlay: (id) => `Saving overlay for ${id}…`,
  busyUndo: 'Undoing last change…',
  undoBtn: 'Undo',
  undoLabel: (label) => `${label}`,
  catalogSourceLabel: (src) => {
    if (src === 'git') return 'git';
    if (src === 'zip') return 'zip';
    if (src === 'local') return 'local';
    return 'missing';
  },
  toolError: (msg) => `Error: ${msg}`,
  closeLabel: 'Close',
  recommendedTitle: 'Suggested for this repo',
  recommendedSubtitle: (signals) => `Detected stack: ${signals}`,
  recommendedEmpty: 'No project-specific recommendations found.',
  recommendedLoading: 'Scanning workspace stack…',
  recommendedRefresh: 'Rescan',
  installBtn: 'Install',
  packsBuiltinTitle: 'Curated Squad Packs',
  packsUpstreamTitle: 'Upstream Runbooks',
  packsEmpty: 'No packs available yet. Fetch the catalog for upstream runbooks.',
  packInstalledBadge: (done, total) => `${done}/${total}`,
  installPackBtn: (missing) => `Install pack (+${missing})`,
  packAllInstalled: 'Installed',
  previewTabOverview: 'Overview & Prompt',
  previewTabOverlay: 'Overlay Editor',
  previewTabDiff: 'Upstream Diff',
  overlayHint: 'Local instructions appended during sync and preserved across upstream updates.',
  overlaySaveBtn: 'Save overlay',
  overlayClearBtn: 'Clear',
  overlaySavedOk: (id) => `Saved overlay for ${id}`,
  noDiffMsg: 'No upstream diff available for this role.',
  toolsHeading: 'Tools',
  disallowedToolsHeading: 'Disallowed tools',
  skillsHeading: 'Skills',
  warningsHeading: 'Compatibility notes',
  pairedWithHeading: 'Often paired with',
  promptHeading: 'Prompt preview',
  modelLabel: 'Model',
  policyLabel: 'Execution policy',
  compactLabel: 'Compact prompt (trim verbose sections)',
  tokensLabel: (total, desc) => `~${total} tok prompt · ~${desc} tok desc`,
  diffModalTitle: 'Upstream Update Preview',
  diffCurrentCommit: (c) => `Current: ${c.slice(0, 7)}`,
  diffUpstreamCommit: (c) => `Upstream: ${c.slice(0, 7)}`,
  diffUpToDate: 'Catalog looks up to date.',
  diffCounts: (outdated, modified) => `${outdated} outdated · ${modified} locally modified`,
  diffForceLabel: 'Overwrite locally modified files',
  diffApplyBtn: 'Update & Sync',
  diffCancelBtn: 'Cancel',
  diffEmptyItems: 'No changed active roles detected.',
  editorModalTitle: (id) => `Configure ${id}`,
  editorProfileLegend: 'Profiles control tool permissions granted to the subagent.',
  editorPresetLabel: 'Profile preset',
  editorToolsLabel: 'Allowed tools',
  editorModelPlaceholder: 'inherit (default)',
  editorPolicyDefault: 'default (sandbox)',
  editorSaveBtn: 'Save config',
  editorCancelBtn: 'Cancel',
  editorProfileDescriptions: {
    readonly: 'Read-only inspection (no shell, no writes).',
    audit: 'Read + shell/web checks (no file edits).',
    full: 'Full read, edit, write, shell & web tools.',
    custom: 'Custom explicit tool list preserved across syncs.',
  },
};

const RU: Strings = {
  connecting: 'Подключение к Antigravity…',
  connectFailed: (msg) => `Не удалось подключиться к Antigravity: ${msg}`,
  retryBtn: 'Повторить',
  tabActive: 'Активные',
  tabCatalog: 'Каталог',
  tabPacks: 'Наборы',
  scopeGlobal: 'Глобально',
  scopeWorkspace: 'Проект',
  initWorkspaceBtn: 'Создать .agents/agency-agents.json',
  initWorkspaceHint: 'Создать конфиг проекта для переопределения глобальных ролей.',
  syncTitle: 'Синхронизировать agents.json',
  updateTitle: 'Просмотреть diff каталога и обновить',
  updateAvailableTitle: 'Доступны обновления — нажмите для просмотра diff',
  langSwitchTitle: 'Переключить язык интерфейса (EN / RU)',
  budgetLabel: (count, descTokens) => `${count} · ~${descTokens} ток`,
  budgetTitle: (promptTokens, capAgents, capTokens) =>
    `Токены описаний относительно мягкого лимита (${capAgents} ролей / ~${capTokens} ток). Полный промпт: ~${promptTokens} ток.`,
  summaryCounts: (r, a, f, c) => {
    const parts: string[] = [];
    if (r > 0) parts.push(`${r} readonly`);
    parts.push(`${a} audit`, `${f} full`);
    if (c > 0) parts.push(`${c} custom`);
    return parts.join(' · ');
  },
  filterActivePlaceholder: 'Фильтр активных ролей…',
  searchCatalogPlaceholder: 'Поиск по имени, дивизиону, описанию, тексту или сервисам…',
  allDivisions: (total) => `Все дивизионы (${total})`,
  allProfiles: 'Все профили',
  profileReadonly: 'readonly',
  profileAudit: 'audit',
  profileFull: 'full',
  profileCustom: 'custom',
  profileAuto: 'auto',
  filterModeAll: 'Все',
  filterModeInactive: 'Скрыть активные',
  filterModeActive: 'Только активные',
  filterModeFavorites: 'Избранное',
  sortLabel: 'Сортировка',
  sortName: 'Имя',
  sortDivision: 'Дивизион',
  sortSize: 'Размер',
  sortUsage: 'Частота',
  sortRelevance: 'Релевантность',
  sortTokens: 'Токены',
  attachBtn: 'В чат',
  attachTitle: 'Прикрепить сабагента к следующему сообщению в чате',
  attachSquadBtn: (n) => `В чат (${n})`,
  attachedOk: (id) => `Прикреплено к следующему сообщению: ${id}`,
  attachedSquadOk: (n) => `Прикреплено ролей к сообщению: ${n}`,
  runChatBtn: 'Чат',
  runChatTitle: 'Запустить новый фоновый чат с этой ролью',
  runChatOk: (id) => `Запущен новый чат: ${id}`,
  copyPromptBtn: 'Копия',
  copyPromptTitle: 'Скопировать Markdown-промпт в буфер обмена',
  copiedOk: 'Скопировано в буфер обмена',
  copyFailed: 'Не удалось скопировать',
  openBtnTitle: 'Открыть промпт (.md) в боковой панели',
  openFailed: 'Не удалось открыть файл в боковой панели.',
  previewBtn: 'Обзор',
  previewTitle: 'Открыть полный промпт, предупреждения и overlay',
  configureBtn: 'Инструм.',
  configureTitle: 'Настроить профиль, инструменты, модель и compact-режим',
  removeBtn: 'Убрать',
  removeTitle: 'Убрать роль из активных',
  toggleProfileTitle: (next) => `Переключить профиль на ${next}`,
  customProfileGuardTitle: 'Настроен свой список инструментов — нажмите, чтобы безопасно открыть редактор',
  addBtn: (profile) => `+ ${profile}`,
  activeBadge: 'Активен',
  missingFile: 'Файл не найден — нажмите Sync',
  driftedBadge: 'Устарел',
  modifiedBadge: 'Изменён',
  overlayBadge: 'Overlay',
  compactBadge: 'Compact',
  usedBadge: (n, rel) => (rel ? `${n}× · ${rel}` : `${n}×`),
  unused30dBadge: '30д не исп.',
  favoriteAddTitle: 'Добавить в избранное',
  favoriteRemoveTitle: 'Убрать из избранного',
  selectLabel: (id) => `Выбрать ${id}`,
  selectedCount: (n) => `Выбрано: ${n}`,
  clearSelection: 'Сброс',
  bulkAddBtn: 'Добавить',
  bulkRemoveBtn: 'Убрать',
  bulkProfileLabel: 'Профиль',
  reloadNotice:
    'Изменения сохранены. Новые или удалённые сабагенты появятся в новом чате или после перезагрузки ',
  reloadLinkLabel: 'Agency Agents (Customizations)',
  emptyActive: 'Нет подходящих активных ролей.',
  emptyActiveNone: 'Активных ролей пока нет. Откройте Каталог или Наборы.',
  emptyCatalogMatch: 'По вашему запросу роли не найдены.',
  catalogMissingTitle: 'Локальный каталог ещё не скачан',
  catalogMissingHint: (activeCount) =>
    `Активные роли (${activeCount}) уже работают оффлайн. Скачайте каталог для поиска по всем дивизионам.`,
  fetchCatalogBtn: 'Скачать каталог',
  fetchingCatalog: 'Скачиваю каталог…',
  loading: 'Загрузка…',
  loadMore: (remaining) => `Показать ещё (${remaining})`,
  matchesCount: (shown, total) => `Показано ${shown} из ${total}`,
  busySync: 'Синхронизация…',
  busyUpdate: 'Обновление каталога…',
  busyDiff: 'Проверяю upstream diff…',
  busyAdd: (id) => `Добавляю ${id}…`,
  busyRemove: (id) => `Удаляю ${id}…`,
  busyProfile: (id, profile) => `Меняю профиль ${id} → ${profile}…`,
  busyConfig: (id) => `Сохраняю конфиг ${id}…`,
  busyBulk: (count) => `Обновляю ролей: ${count}…`,
  busyPack: (slug) => `Устанавливаю набор ${slug}…`,
  busyOverlay: (id) => `Сохраняю overlay для ${id}…`,
  busyUndo: 'Отменяю последнее изменение…',
  undoBtn: 'Отмена',
  undoLabel: (label) => `${label}`,
  catalogSourceLabel: (src) => {
    if (src === 'git') return 'git';
    if (src === 'zip') return 'zip';
    if (src === 'local') return 'локально';
    return 'нет';
  },
  toolError: (msg) => `Ошибка: ${msg}`,
  closeLabel: 'Закрыть',
  recommendedTitle: 'Рекомендуется для проекта',
  recommendedSubtitle: (signals) => `Стек: ${signals}`,
  recommendedEmpty: 'Специфичных рекомендаций для проекта не найдено.',
  recommendedLoading: 'Анализирую стек проекта…',
  recommendedRefresh: 'Обновить',
  installBtn: 'Добавить',
  packsBuiltinTitle: 'Готовые команды',
  packsUpstreamTitle: 'Upstream Runbooks',
  packsEmpty: 'Наборы недоступны. Скачайте каталог для runbooks.',
  packInstalledBadge: (done, total) => `${done}/${total}`,
  installPackBtn: (missing) => `Установить набор (+${missing})`,
  packAllInstalled: 'Установлен',
  previewTabOverview: 'Обзор и промпт',
  previewTabOverlay: 'Overlay',
  previewTabDiff: 'Diff',
  overlayHint: 'Локальные инструкции добавляются при sync и сохраняются при обновлениях.',
  overlaySaveBtn: 'Сохранить overlay',
  overlayClearBtn: 'Очистить',
  overlaySavedOk: (id) => `Overlay сохранён для ${id}`,
  noDiffMsg: 'Для этой роли нет upstream diff.',
  toolsHeading: 'Инструменты',
  disallowedToolsHeading: 'Запрещённые инструменты',
  skillsHeading: 'Навыки',
  warningsHeading: 'Совместимость',
  pairedWithHeading: 'Часто в паре с',
  promptHeading: 'Превью промпта',
  modelLabel: 'Модель',
  policyLabel: 'Политика команд',
  compactLabel: 'Compact-промпт (сократить многословные секции)',
  tokensLabel: (total, desc) => `~${total} ток промпт · ~${desc} ток опис.`,
  diffModalTitle: 'Предпросмотр обновления',
  diffCurrentCommit: (c) => `Текущий: ${c.slice(0, 7)}`,
  diffUpstreamCommit: (c) => `Upstream: ${c.slice(0, 7)}`,
  diffUpToDate: 'Каталог актуален.',
  diffCounts: (outdated, modified) => `${outdated} устарело · ${modified} изменено локально`,
  diffForceLabel: 'Перезаписать локально изменённые файлы',
  diffApplyBtn: 'Обновить и синхр.',
  diffCancelBtn: 'Отмена',
  diffEmptyItems: 'Изменённых активных ролей не найдено.',
  editorModalTitle: (id) => `Настройка ${id}`,
  editorProfileLegend: 'Профили задают набор инструментов, доступных сабагенту.',
  editorPresetLabel: 'Пресет профиля',
  editorToolsLabel: 'Разрешённые инструменты',
  editorModelPlaceholder: 'inherit (по умолчанию)',
  editorPolicyDefault: 'по умолчанию (sandbox)',
  editorSaveBtn: 'Сохранить',
  editorCancelBtn: 'Отмена',
  editorProfileDescriptions: {
    readonly: 'Только чтение и анализ (без shell и записи).',
    audit: 'Чтение + shell/web проверки (без правок файлов).',
    full: 'Полный доступ: чтение, правки, запись, shell и web.',
    custom: 'Свой список инструментов, сохраняется при sync.',
  },
};

const I18N: Record<UiLocale, Strings> = { en: EN, ru: RU };

export function getStrings(locale: UiLocale): Strings {
  return I18N[locale];
}

export function sortLabel(sort: ActiveSort | CatalogSort, s: Strings): string {
  switch (sort) {
    case 'name':
      return s.sortName;
    case 'division':
      return s.sortDivision;
    case 'size':
      return s.sortSize;
    case 'usage':
      return s.sortUsage;
    case 'relevance':
      return s.sortRelevance;
    case 'tokens':
      return s.sortTokens;
  }
}

export function scopeLabel(scope: PanelScope, s: Strings): string {
  return scope === 'workspace' ? s.scopeWorkspace : s.scopeGlobal;
}

export function tabLabel(tab: PanelTab, s: Strings): string {
  if (tab === 'catalog') return s.tabCatalog;
  if (tab === 'packs') return s.tabPacks;
  return s.tabActive;
}
