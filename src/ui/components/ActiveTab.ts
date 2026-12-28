import type { ActiveAgentItem, ActiveSort, AgentProfile } from '../../types.js';
import { getStrings } from '../i18n.js';
import {
  iconAlert,
  iconChat,
  iconCopy,
  iconEye,
  iconFile,
  iconPlus,
  iconSettings,
  iconTrash,
} from '../icons.js';
import { filterAndSortActive, getDivisionColor, state } from '../state.js';
import {
  clearChildren,
  el,
  formatRelativeDays,
  formatTokens,
  isUnusedDays,
  nextProfileGuard,
  safeCssColor,
} from '../utils.js';
import type { UiActions } from './types.js';

export interface ActiveTabController {
  root: HTMLElement;
  update: () => void;
}

function profileBadgeClass(profile: AgentProfile): string {
  if (profile === 'readonly') return 'badge-readonly';
  if (profile === 'audit') return 'badge-audit';
  if (profile === 'full') return 'badge-full';
  return 'badge-other';
}

function renderActiveCard(agent: ActiveAgentItem, actions: UiActions): HTMLElement {
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const selected = state.selectedActiveIds.has(agent.id);
  const guard = nextProfileGuard(agent.profile);
  const divColor = safeCssColor(agent.color || getDivisionColor(agent.division));

  const checkbox = el('input', {
    type: 'checkbox',
    class: 'card-check',
    'aria-label': s.selectLabel(agent.id),
  }) as HTMLInputElement;
  checkbox.checked = selected;
  checkbox.addEventListener('change', () => actions.toggleSelectActive(agent.id));

  const profileBtn = el('button', {
    class: `badge badge-btn ${profileBadgeClass(agent.profile)}`,
    disabled: busy,
    title: guard.requiresEditor
      ? s.customProfileGuardTitle
      : s.toggleProfileTitle(guard.nextProfile ?? 'audit'),
    'aria-label': guard.requiresEditor
      ? `${agent.profile} — ${s.customProfileGuardTitle}`
      : `${agent.profile} — ${s.toggleProfileTitle(guard.nextProfile ?? 'audit')}`,
    text: agent.profile,
  });
  profileBtn.addEventListener('click', () => {
    if (guard.requiresEditor) {
      actions.openToolEditor(agent);
    } else if (guard.nextProfile) {
      actions.setAgentProfile(agent.id, guard.nextProfile);
    }
  });

  const titleBtn = el('button', {
    class: 'agent-id-btn',
    title: s.previewTitle,
    text: agent.emoji ? `${agent.emoji} ${agent.id}` : agent.id,
  });
  titleBtn.addEventListener('click', () => actions.openPreview(agent.id, 'overview'));

  const subRow = el('div', { class: 'agent-sub' });
  if (agent.division) {
    const dot = el('span', { class: 'div-dot', 'aria-hidden': 'true' });
    dot.style.backgroundColor = divColor;
    subRow.appendChild(el('span', { class: 'badge badge-div' }, [dot, el('span', { text: agent.division })]));
  }
  if (agent.fileExists) {
    subRow.appendChild(el('span', { class: 'muted', text: `~${formatTokens(agent.tokenEstimate)} tok` }));
  } else {
    subRow.appendChild(el('span', { class: 'badge badge-warn-soft', text: s.missingFile }));
  }
  if (agent.compact) {
    subRow.appendChild(el('span', { class: 'badge badge-other', text: s.compactBadge }));
  }
  if (agent.drifted) {
    subRow.appendChild(el('span', { class: 'badge badge-warn-soft', text: s.driftedBadge }));
  }
  if (agent.locallyModified) {
    subRow.appendChild(el('span', { class: 'badge badge-other', text: s.modifiedBadge }));
  }
  if (agent.hasOverlay) {
    subRow.appendChild(el('span', { class: 'badge badge-overlay', text: s.overlayBadge }));
  }
  if (state.panel?.usageTrackingEnabled) {
    if (agent.usageCount > 0) {
      const rel = formatRelativeDays(agent.lastUsedAt ?? undefined, state.locale);
      subRow.appendChild(el('span', { class: 'badge badge-usage', text: s.usedBadge(agent.usageCount, rel) }));
    } else if (isUnusedDays(agent.lastUsedAt ?? undefined, 30)) {
      subRow.appendChild(el('span', { class: 'badge badge-unused', text: s.unused30dBadge }));
    }
  }
  if (agent.compatWarnings.length > 0) {
    const tip = agent.compatWarnings.map((w) => `${w.label}: ${w.detail}`).join('\n');
    subRow.appendChild(
      el('span', { class: 'badge badge-warn-soft', title: tip }, [
        iconAlert(11),
        el('span', { text: String(agent.compatWarnings.length) }),
      ]),
    );
  }

  const cardActions: HTMLElement[] = [];

  if (state.canAttachContext) {
    const attachBtn = el(
      'button',
      {
        class: 'btn btn-sm',
        disabled: busy || !agent.fileExists,
        title: s.attachTitle,
        'aria-label': s.attachTitle,
      },
      [iconPlus(12), el('span', { text: s.attachBtn })],
    );
    attachBtn.addEventListener('click', () => actions.attachOne(agent));
    cardActions.push(attachBtn);
  }

  if (state.canSendMessage) {
    const runBtn = el(
      'button',
      {
        class: 'btn btn-sm btn-icon',
        disabled: busy || !agent.fileExists,
        title: s.runChatTitle,
        'aria-label': s.runChatTitle,
      },
      [iconChat(13)],
    );
    runBtn.addEventListener('click', () => actions.runInNewChat(agent));
    cardActions.push(runBtn);
  }

  const previewBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon',
      disabled: busy,
      title: s.previewTitle,
      'aria-label': s.previewTitle,
    },
    [iconEye(13)],
  );
  previewBtn.addEventListener('click', () => actions.openPreview(agent.id, 'overview'));
  cardActions.push(previewBtn);

  const toolsBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon',
      disabled: busy,
      title: s.configureTitle,
      'aria-label': s.configureTitle,
    },
    [iconSettings(13)],
  );
  toolsBtn.addEventListener('click', () => actions.openToolEditor(agent));
  cardActions.push(toolsBtn);

  const copyBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon',
      disabled: busy || !agent.fileExists,
      title: s.copyPromptTitle,
      'aria-label': s.copyPromptTitle,
    },
    [iconCopy(13)],
  );
  copyBtn.addEventListener('click', () => actions.copyPrompt(agent.id));
  cardActions.push(copyBtn);

  const openBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon',
      disabled: busy || !agent.fileExists,
      title: s.openBtnTitle,
      'aria-label': s.openBtnTitle,
    },
    [iconFile(13)],
  );
  openBtn.addEventListener('click', () => actions.openFile(agent.filePath));
  cardActions.push(openBtn);

  const removeBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon btn-danger',
      disabled: busy,
      title: s.removeTitle,
      'aria-label': s.removeTitle,
    },
    [iconTrash(13)],
  );
  removeBtn.addEventListener('click', () => actions.removeAgent(agent.id));
  cardActions.push(removeBtn);

  const toolsTitle = agent.tools.length > 0 ? agent.tools.join(', ') : '';

  return el('article', { class: `card ${selected ? 'card-selected' : ''}` }, [
    el('div', { class: 'card-header' }, [
      checkbox,
      el('div', { class: 'card-title-wrap' }, [
        titleBtn,
        subRow,
      ]),
      profileBtn,
    ]),
    agent.description ? el('div', { class: 'agent-desc', text: agent.description, title: agent.description }) : null,
    agent.vibe ? el('div', { class: 'agent-vibe', text: agent.vibe }) : null,
    el('div', { class: 'card-footer' }, [
      el('span', { class: 'muted', title: toolsTitle, text: `${agent.tools.length} tools` }),
      el('div', { class: 'card-actions' }, cardActions),
    ]),
  ]);
}

export function createActiveTab(actions: UiActions): ActiveTabController {
  const root = el('section', {
    class: 'tab-panel',
    id: 'panel-active',
    role: 'tabpanel',
    'aria-labelledby': 'tab-active',
  });

  const metaBar = el('div', { class: 'meta-bar' });
  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    'data-role': 'active-search',
  }) as HTMLInputElement;
  const divisionSelect = el('select', { class: 'select' }) as HTMLSelectElement;
  const profileSelect = el('select', { class: 'select' }) as HTMLSelectElement;
  const sortSelect = el('select', { class: 'select' }) as HTMLSelectElement;
  const controls = el('div', { class: 'controls' }, [
    searchInput,
    el('div', { class: 'controls-row controls-row-3' }, [divisionSelect, profileSelect, sortSelect]),
  ]);
  const bulkBar = el('div', { class: 'bulk-bar', hidden: true });
  const listHost = el('div', { class: 'list' });

  root.append(metaBar, controls, bulkBar, listHost);

  searchInput.addEventListener('input', () => {
    state.activeQuery = searchInput.value;
    updateListOnly();
    actions.onActiveFilterChanged();
  });

  divisionSelect.addEventListener('change', () => {
    state.activeDivision = divisionSelect.value;
    updateListOnly();
    actions.onActiveFilterChanged();
  });

  profileSelect.addEventListener('change', () => {
    state.activeProfileFilter = profileSelect.value as 'all' | AgentProfile;
    updateListOnly();
    actions.onActiveFilterChanged();
  });

  sortSelect.addEventListener('change', () => {
    state.activeSort = sortSelect.value as ActiveSort;
    updateListOnly();
    actions.onActiveFilterChanged();
  });

  function updateBulkBar(): void {
    const s = getStrings(state.locale);
    const panel = state.panel;
    const ids = [...state.selectedActiveIds];
    if (!panel || ids.length === 0) {
      bulkBar.hidden = true;
      clearChildren(bulkBar);
      return;
    }
    bulkBar.hidden = false;
    clearChildren(bulkBar);
    const busy = state.busyLabel !== null;

    const actionsWrap = el('div', { class: 'bulk-actions' });
    if (state.canAttachContext) {
      const selectedAgents = panel.activeAgents.filter((a) => state.selectedActiveIds.has(a.id));
      const attachBtn = el('button', {
        class: 'btn btn-sm btn-primary',
        disabled: busy,
        text: s.attachSquadBtn(selectedAgents.length),
      });
      attachBtn.addEventListener('click', () => actions.attachSquad(selectedAgents));
      actionsWrap.appendChild(attachBtn);
    }

    for (const prof of ['readonly', 'audit', 'full'] as const) {
      const pBtn = el('button', {
        class: 'btn btn-sm',
        disabled: busy,
        text: prof,
      });
      pBtn.addEventListener('click', () => actions.bulkAction('set_profile', ids, prof));
      actionsWrap.appendChild(pBtn);
    }

    const rmBtn = el('button', {
      class: 'btn btn-sm btn-danger',
      disabled: busy,
      text: s.bulkRemoveBtn,
    });
    rmBtn.addEventListener('click', () => actions.bulkAction('remove', ids));
    actionsWrap.appendChild(rmBtn);

    const clearBtn = el('button', {
      class: 'btn btn-sm',
      text: s.clearSelection,
    });
    clearBtn.addEventListener('click', () => actions.clearSelection('active'));

    bulkBar.append(
      el('div', { class: 'bulk-top' }, [
        el('strong', { text: s.selectedCount(ids.length) }),
        clearBtn,
      ]),
      actionsWrap,
    );
  }

  function updateListOnly(): void {
    const s = getStrings(state.locale);
    const panel = state.panel;
    clearChildren(listHost);
    updateBulkBar();
    if (!panel) return;

    if (panel.activeAgents.length === 0) {
      listHost.className = '';
      listHost.appendChild(el('div', { class: 'empty-state', text: s.emptyActiveNone }));
      return;
    }

    const filtered = filterAndSortActive(panel.activeAgents);
    if (filtered.length === 0) {
      listHost.className = '';
      listHost.appendChild(el('div', { class: 'empty-state', text: s.emptyActive }));
      return;
    }

    listHost.className = 'list';
    for (const agent of filtered) {
      listHost.appendChild(renderActiveCard(agent, actions));
    }
  }

  function update(): void {
    const s = getStrings(state.locale);
    const panel = state.panel;
    if (!panel) return;

    let readonlyCount = 0;
    let auditCount = 0;
    let fullCount = 0;
    let customCount = 0;
    const divCounts = new Map<string, number>();

    for (const a of panel.activeAgents) {
      if (a.profile === 'readonly') readonlyCount += 1;
      else if (a.profile === 'audit') auditCount += 1;
      else if (a.profile === 'full') fullCount += 1;
      else customCount += 1;
      if (a.division) divCounts.set(a.division, (divCounts.get(a.division) ?? 0) + 1);
    }

    clearChildren(metaBar);
    metaBar.appendChild(el('span', { text: s.summaryCounts(readonlyCount, auditCount, fullCount, customCount) }));
    if (panel.catalogAvailable) {
      metaBar.appendChild(
        el('span', { text: `${panel.totalCatalogAgents} · ${s.catalogSourceLabel(panel.catalogSource)}` }),
      );
    }

    searchInput.placeholder = s.filterActivePlaceholder;
    searchInput.setAttribute('aria-label', s.filterActivePlaceholder);
    if (searchInput.value !== state.activeQuery) {
      searchInput.value = state.activeQuery;
    }

    // Repopulate division options only when signatures differ to preserve focus/interaction
    const divSig = JSON.stringify([state.locale, [...divCounts.entries()].sort()]);
    if (divisionSelect.dataset.sig !== divSig) {
      divisionSelect.dataset.sig = divSig;
      clearChildren(divisionSelect);
      divisionSelect.appendChild(el('option', { value: 'all', text: s.allDivisions(panel.activeAgents.length) }));
      for (const [divId, count] of [...divCounts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        divisionSelect.appendChild(el('option', { value: divId, text: `${divId} (${count})` }));
      }
    }
    divisionSelect.setAttribute('aria-label', s.allDivisions(panel.activeAgents.length));
    divisionSelect.value = divCounts.has(state.activeDivision) ? state.activeDivision : 'all';

    const profSig = state.locale;
    if (profileSelect.dataset.sig !== profSig) {
      profileSelect.dataset.sig = profSig;
      clearChildren(profileSelect);
      profileSelect.append(
        el('option', { value: 'all', text: s.allProfiles }),
        el('option', { value: 'readonly', text: s.profileReadonly }),
        el('option', { value: 'audit', text: s.profileAudit }),
        el('option', { value: 'full', text: s.profileFull }),
        el('option', { value: 'custom', text: s.profileCustom }),
      );
    }
    profileSelect.setAttribute('aria-label', s.allProfiles);
    profileSelect.value = state.activeProfileFilter;

    const sortSig = state.locale;
    if (sortSelect.dataset.sig !== sortSig) {
      sortSelect.dataset.sig = sortSig;
      clearChildren(sortSelect);
      sortSelect.append(
        el('option', { value: 'name', text: s.sortName }),
        el('option', { value: 'division', text: s.sortDivision }),
        el('option', { value: 'size', text: s.sortSize }),
        el('option', { value: 'usage', text: s.sortUsage }),
      );
    }
    sortSelect.setAttribute('aria-label', s.sortLabel);
    sortSelect.value = state.activeSort;

    updateListOnly();
  }

  return { root, update };
}
