import type { CatalogAgentItem, CatalogSort } from '../../types.js';
import { getStrings } from '../i18n.js';
import { iconAlert, iconEye, iconStar, iconTrash } from '../icons.js';
import {
  getDivisionColor,
  getFavoriteSet,
  isCatalogItemActive,
  state,
  type CatalogFilterMode,
} from '../state.js';
import { clearChildren, el, formatTokens, safeCssColor } from '../utils.js';
import type { UiActions } from './types.js';

export interface CatalogTabController {
  root: HTMLElement;
  update: () => void;
}

function renderCatalogCard(
  item: CatalogAgentItem,
  favs: Set<string>,
  actions: UiActions,
): HTMLElement {
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const active = isCatalogItemActive(item);
  const isFav = favs.has(item.stem) || item.isFavorite;
  const selected = state.selectedCatalogStems.has(item.stem);
  const divColor = safeCssColor(item.color || getDivisionColor(item.division));

  const checkbox = el('input', {
    type: 'checkbox',
    class: 'card-check',
    'aria-label': s.selectLabel(item.stem),
  }) as HTMLInputElement;
  checkbox.checked = selected;
  checkbox.addEventListener('change', () => actions.toggleSelectCatalog(item.stem));

  const favBtn = el(
    'button',
    {
      class: `btn-star ${isFav ? 'is-fav' : ''}`,
      title: isFav ? s.favoriteRemoveTitle : s.favoriteAddTitle,
      'aria-label': isFav ? s.favoriteRemoveTitle : s.favoriteAddTitle,
      'aria-pressed': isFav ? 'true' : 'false',
      disabled: busy,
    },
    [iconStar(isFav, 14)],
  );
  favBtn.addEventListener('click', () => actions.toggleFavorite(item.stem));

  const titleBtn = el('button', {
    class: 'agent-id-btn',
    title: s.previewTitle,
    text: item.emoji ? `${item.emoji} ${item.stem}` : item.stem,
  });
  titleBtn.addEventListener('click', () => actions.openPreview(item.stem, 'overview'));

  const dot = el('span', { class: 'div-dot', 'aria-hidden': 'true' });
  dot.style.backgroundColor = divColor;

  const subRow = el('div', { class: 'agent-sub' }, [
    el('span', { class: 'badge badge-div' }, [dot, el('span', { text: item.division })]),
    item.rawName !== item.stem ? el('span', { class: 'muted', text: item.rawName }) : null,
    el('span', { class: 'muted', text: `~${formatTokens(item.tokenEstimate)} tok` }),
  ]);

  if (item.compatWarnings.length > 0) {
    const tip = item.compatWarnings.map((w) => `${w.label}: ${w.detail}`).join('\n');
    subRow.appendChild(
      el('span', { class: 'badge badge-warn-soft', title: tip }, [
        iconAlert(11),
        el('span', { text: String(item.compatWarnings.length) }),
      ]),
    );
  }

  const cardActions: HTMLElement[] = [];

  const previewBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon',
      title: s.previewTitle,
      'aria-label': s.previewTitle,
    },
    [iconEye(13)],
  );
  previewBtn.addEventListener('click', () => actions.openPreview(item.stem, 'overview'));
  cardActions.push(previewBtn);

  if (active) {
    const profLabel = item.activeProfile || item.defaultProfile;
    const profClass =
      profLabel === 'readonly'
        ? 'badge-readonly'
        : profLabel === 'audit'
          ? 'badge-audit'
          : profLabel === 'full'
            ? 'badge-full'
            : 'badge-other';
    cardActions.push(
      el('span', {
        class: `badge ${profClass}`,
        text: `${s.activeBadge} · ${profLabel}`,
      }),
    );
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
    removeBtn.addEventListener('click', () => actions.removeAgent(item.stem));
    cardActions.push(removeBtn);
  } else {
    const primaryAdd = el('button', {
      class: 'btn btn-sm btn-primary',
      disabled: busy,
      text: s.addBtn(item.defaultProfile),
    });
    primaryAdd.addEventListener('click', () => actions.addAgent(item.stem, item.defaultProfile));
    cardActions.push(primaryAdd);

    const secondaryProfile: 'readonly' | 'audit' | 'full' =
      item.defaultProfile === 'full' ? 'audit' : 'full';
    const secondaryAdd = el('button', {
      class: 'btn btn-sm',
      disabled: busy,
      text: s.addBtn(secondaryProfile),
    });
    secondaryAdd.addEventListener('click', () => actions.addAgent(item.stem, secondaryProfile));
    cardActions.push(secondaryAdd);
  }

  return el('article', { class: `card ${selected ? 'card-selected' : ''}` }, [
    el('div', { class: 'card-header' }, [
      checkbox,
      el('div', { class: 'card-title-wrap' }, [titleBtn, subRow]),
      favBtn,
    ]),
    el('div', { class: 'agent-desc', text: item.description, title: item.description }),
    item.vibe ? el('div', { class: 'agent-vibe', text: item.vibe }) : null,
    el('div', { class: 'card-footer' }, [
      el('span', { class: 'muted', text: item.author ? `${item.source} · ${item.author}` : item.source }),
      el('div', { class: 'card-actions' }, cardActions),
    ]),
  ]);
}

export function createCatalogTab(actions: UiActions): CatalogTabController {
  const root = el('section', {
    class: 'tab-panel',
    id: 'panel-catalog',
    role: 'tabpanel',
    'aria-labelledby': 'tab-catalog',
  });

  const missingHost = el('div', { hidden: true });
  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    'data-role': 'catalog-search',
  }) as HTMLInputElement;
  const divisionSelect = el('select', { class: 'select' }) as HTMLSelectElement;
  const sortSelect = el('select', { class: 'select' }) as HTMLSelectElement;
  const modeChips = el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Catalog filter' });
  const controls = el('div', { class: 'controls' }, [
    searchInput,
    el('div', { class: 'controls-row' }, [divisionSelect, sortSelect]),
    modeChips,
  ]);
  const bulkBar = el('div', { class: 'bulk-bar', hidden: true });
  const metaBar = el('div', { class: 'meta-bar' });
  const listHost = el('div', { class: 'list' });
  const footerHost = el('div', { class: 'catalog-footer' });
  const sentinel = el('div', { class: 'scroll-sentinel', 'aria-hidden': 'true' });

  const bodyHost = el('div', { class: 'catalog-body' }, [
    controls,
    bulkBar,
    metaBar,
    listHost,
    footerHost,
    sentinel,
  ]);

  root.append(missingHost, bodyHost);

  // Smooth incremental loading via IntersectionObserver when available
  let observer: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting);
        if (
          hit &&
          state.tab === 'catalog' &&
          !state.catalogLoading &&
          state.catalogLoadedOnce &&
          state.catalogItems.length < state.catalogTotal
        ) {
          actions.loadCatalog(false);
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(sentinel);
  }

  searchInput.addEventListener('input', () => {
    state.catalogQuery = searchInput.value;
    actions.onCatalogFilterChanged(false);
  });

  divisionSelect.addEventListener('change', () => {
    state.catalogDivision = divisionSelect.value;
    actions.onCatalogFilterChanged(true);
  });

  sortSelect.addEventListener('change', () => {
    state.catalogSort = sortSelect.value as CatalogSort;
    actions.onCatalogFilterChanged(true);
  });

  function updateModeChips(): void {
    const s = getStrings(state.locale);
    clearChildren(modeChips);
    const modes: Array<{ id: CatalogFilterMode; label: string }> = [
      { id: 'all', label: s.filterModeAll },
      { id: 'inactive', label: s.filterModeInactive },
      { id: 'active', label: s.filterModeActive },
      { id: 'favorites', label: s.filterModeFavorites },
    ];
    for (const m of modes) {
      const btn = el('button', {
        class: `chip-btn ${state.catalogFilterMode === m.id ? 'active' : ''}`,
        'aria-pressed': state.catalogFilterMode === m.id ? 'true' : 'false',
        text: m.label,
      });
      btn.addEventListener('click', () => {
        if (state.catalogFilterMode === m.id) return;
        state.catalogFilterMode = m.id;
        updateModeChips();
        actions.onCatalogFilterChanged(true);
      });
      modeChips.appendChild(btn);
    }
  }

  function updateBulkBar(): void {
    const s = getStrings(state.locale);
    const ids = [...state.selectedCatalogStems];
    if (ids.length === 0) {
      bulkBar.hidden = true;
      clearChildren(bulkBar);
      return;
    }
    bulkBar.hidden = false;
    clearChildren(bulkBar);
    const busy = state.busyLabel !== null;

    const actionsWrap = el('div', { class: 'bulk-actions' });
    const addBtn = el('button', {
      class: 'btn btn-sm btn-primary',
      disabled: busy,
      text: `${s.bulkAddBtn} (${ids.length})`,
    });
    addBtn.addEventListener('click', () => actions.bulkAction('add', ids));
    actionsWrap.appendChild(addBtn);

    for (const prof of ['readonly', 'audit', 'full'] as const) {
      const pBtn = el('button', {
        class: 'btn btn-sm',
        disabled: busy,
        text: `+ ${prof}`,
      });
      pBtn.addEventListener('click', () => actions.bulkAction('add', ids, prof));
      actionsWrap.appendChild(pBtn);
    }

    const rmBtn = el('button', {
      class: 'btn btn-sm btn-danger',
      disabled: busy,
      text: s.bulkRemoveBtn,
    });
    rmBtn.addEventListener('click', () => actions.bulkAction('remove', ids));
    actionsWrap.appendChild(rmBtn);

    if (state.canAttachContext) {
      const picked = state.catalogItems
        .filter((i) => state.selectedCatalogStems.has(i.stem))
        .map((i) => ({ id: i.stem, description: i.description, source: i.source }));
      if (picked.length > 0) {
        const attachBtn = el('button', {
          class: 'btn btn-sm',
          disabled: busy,
          text: s.attachSquadBtn(picked.length),
        });
        attachBtn.addEventListener('click', () => actions.attachSquad(picked));
        actionsWrap.appendChild(attachBtn);
      }
    }

    const clearBtn = el('button', {
      class: 'btn btn-sm',
      text: s.clearSelection,
    });
    clearBtn.addEventListener('click', () => actions.clearSelection('catalog'));

    bulkBar.append(
      el('div', { class: 'bulk-top' }, [
        el('strong', { text: s.selectedCount(ids.length) }),
        clearBtn,
      ]),
      actionsWrap,
    );
  }

  function update(): void {
    const s = getStrings(state.locale);
    const panel = state.panel;
    if (!panel) return;

    if (!panel.catalogAvailable) {
      missingHost.hidden = false;
      bodyHost.hidden = true;
      clearChildren(missingHost);
      const busy = state.busyLabel !== null;
      const fetchBtn = el(
        'button',
        { class: 'btn btn-primary btn-wide', disabled: busy },
        [
          busy ? el('span', { class: 'spinner', 'aria-hidden': 'true' }) : null,
          el('span', { text: busy ? s.fetchingCatalog : s.fetchCatalogBtn }),
        ],
      );
      fetchBtn.addEventListener('click', () => actions.fetchCatalog());

      missingHost.appendChild(
        el('div', { class: 'empty-state' }, [
          el('strong', { text: s.catalogMissingTitle }),
          el('div', { text: s.catalogMissingHint(panel.activeAgents.length) }),
          fetchBtn,
        ]),
      );
      return;
    }

    missingHost.hidden = true;
    bodyHost.hidden = false;

    searchInput.placeholder = s.searchCatalogPlaceholder;
    searchInput.setAttribute('aria-label', s.searchCatalogPlaceholder);
    if (searchInput.value !== state.catalogQuery) {
      searchInput.value = state.catalogQuery;
    }

    const divSig = JSON.stringify([
      state.locale,
      panel.totalCatalogAgents,
      panel.divisions.map((d) => [d.id, d.label, d.count]),
    ]);
    if (divisionSelect.dataset.sig !== divSig) {
      divisionSelect.dataset.sig = divSig;
      clearChildren(divisionSelect);
      divisionSelect.appendChild(el('option', { value: 'all', text: s.allDivisions(panel.totalCatalogAgents) }));
      for (const div of panel.divisions) {
        divisionSelect.appendChild(el('option', { value: div.id, text: `${div.label} (${div.count})` }));
      }
    }
    divisionSelect.setAttribute('aria-label', s.allDivisions(panel.totalCatalogAgents));
    divisionSelect.value = state.catalogDivision;

    const sortSig = state.locale;
    if (sortSelect.dataset.sig !== sortSig) {
      sortSelect.dataset.sig = sortSig;
      clearChildren(sortSelect);
      sortSelect.append(
        el('option', { value: 'relevance', text: s.sortRelevance }),
        el('option', { value: 'name', text: s.sortName }),
        el('option', { value: 'division', text: s.sortDivision }),
        el('option', { value: 'tokens', text: s.sortTokens }),
      );
    }
    sortSelect.setAttribute('aria-label', s.sortLabel);
    sortSelect.value = state.catalogSort;

    updateModeChips();
    updateBulkBar();

    clearChildren(metaBar);
    clearChildren(listHost);
    clearChildren(footerHost);

    if (state.catalogLoading && state.catalogItems.length === 0) {
      listHost.className = '';
      listHost.appendChild(
        el('div', { class: 'banner banner-info', role: 'status' }, [
          el('span', { class: 'spinner', 'aria-hidden': 'true' }),
          el('span', { class: 'banner-text', text: s.loading }),
        ]),
      );
      return;
    }

    if (state.catalogLoadedOnce && state.catalogItems.length === 0) {
      listHost.className = '';
      listHost.appendChild(el('div', { class: 'empty-state', text: s.emptyCatalogMatch }));
      return;
    }

    metaBar.appendChild(el('span', { text: s.matchesCount(state.catalogItems.length, state.catalogTotal) }));
    if (state.catalogLoading) {
      metaBar.appendChild(el('span', { class: 'spinner', 'aria-hidden': 'true' }));
    }

    const favs = getFavoriteSet();
    listHost.className = 'list';
    for (const item of state.catalogItems) {
      listHost.appendChild(renderCatalogCard(item, favs, actions));
    }

    const remaining = state.catalogTotal - state.catalogItems.length;
    if (remaining > 0) {
      const moreBtn = el('button', {
        class: 'btn btn-wide',
        disabled: state.catalogLoading,
        text: s.loadMore(remaining),
      });
      moreBtn.addEventListener('click', () => actions.loadCatalog(false));
      footerHost.appendChild(moreBtn);
    }
  }

  return { root, update };
}
