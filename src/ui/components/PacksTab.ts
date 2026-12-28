import type { PackSummary, RecommendationItem } from '../../types.js';
import { getStrings } from '../i18n.js';
import { iconCheck, iconLayers, iconPlus, iconSparkles, iconSync } from '../icons.js';
import { state } from '../state.js';
import { clearChildren, el, safeCssColor } from '../utils.js';
import type { UiActions } from './types.js';

export interface PacksTabController {
  root: HTMLElement;
  update: () => void;
}

function renderRecCard(rec: RecommendationItem, actions: UiActions): HTMLElement {
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const dot = el('span', { class: 'div-dot', 'aria-hidden': 'true' });
  dot.style.backgroundColor = safeCssColor(rec.color);

  const actionEl = rec.isActive
    ? el('span', { class: 'badge badge-audit' }, [iconCheck(11), el('span', { text: s.activeBadge })])
    : el(
        'button',
        {
          class: 'btn btn-sm btn-primary',
          disabled: busy,
        },
        [iconPlus(12), el('span', { text: s.addBtn(rec.defaultProfile) })],
      );

  if (!rec.isActive) {
    actionEl.addEventListener('click', () => actions.addAgent(rec.stem, rec.defaultProfile));
  }

  const titleBtn = el('button', {
    class: 'agent-id-btn',
    text: rec.emoji ? `${rec.emoji} ${rec.stem}` : rec.stem,
  });
  titleBtn.addEventListener('click', () => actions.openPreview(rec.stem, 'overview'));

  const reasonChips = el('div', { class: 'chip-row' });
  for (const sig of rec.matchedSignals.slice(0, 4)) {
    reasonChips.appendChild(el('span', { class: 'badge badge-signal', text: sig }));
  }

  return el('article', { class: 'card rec-card' }, [
    el('div', { class: 'card-header' }, [
      el('div', { class: 'card-title-wrap' }, [
        titleBtn,
        el('div', { class: 'agent-sub' }, [
          el('span', { class: 'badge badge-div' }, [dot, el('span', { text: rec.division })]),
          rec.reasons[0] ? el('span', { class: 'muted', text: rec.reasons[0] }) : null,
        ]),
      ]),
      actionEl,
    ]),
    rec.description ? el('div', { class: 'agent-desc', text: rec.description }) : null,
    rec.matchedSignals.length > 0 ? reasonChips : null,
  ]);
}

function renderPackCard(pack: PackSummary, actions: UiActions): HTMLElement {
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const missing = Math.max(0, pack.totalCount - pack.installedCount);
  const allInstalled = pack.totalCount > 0 && missing === 0;
  const pct = pack.totalCount > 0 ? Math.round((pack.installedCount / pack.totalCount) * 100) : 0;

  const progressFill = el('div', { class: 'progress-fill' });
  progressFill.style.width = `${pct}%`;

  const agentsRow = el('div', { class: 'chip-row' });
  for (const slug of pack.agents.slice(0, 6)) {
    const chip = el('button', {
      class: 'chip-btn chip-agent',
      title: s.previewTitle,
      text: slug,
    });
    chip.addEventListener('click', () => actions.openPreview(slug, 'overview'));
    agentsRow.appendChild(chip);
  }
  if (pack.agents.length > 6) {
    agentsRow.appendChild(el('span', { class: 'muted', text: `+${pack.agents.length - 6}` }));
  }

  const installBtn = allInstalled
    ? el('span', { class: 'badge badge-audit' }, [iconCheck(11), el('span', { text: s.packAllInstalled })])
    : el('button', {
        class: 'btn btn-sm btn-primary',
        disabled: busy,
        text: s.installPackBtn(missing),
      });

  if (!allInstalled) {
    installBtn.addEventListener('click', () => actions.installPack(pack.slug));
  }

  return el('article', { class: 'card pack-card' }, [
    el('div', { class: 'card-header' }, [
      el('div', { class: 'card-title-wrap' }, [
        el('div', { class: 'agent-id', text: pack.title }),
        el('div', { class: 'agent-sub' }, [
          el('span', { class: 'badge badge-div', text: pack.source }),
          pack.mode ? el('span', { class: 'muted', text: pack.mode }) : null,
          pack.duration ? el('span', { class: 'muted', text: pack.duration }) : null,
        ]),
      ]),
      el('span', { class: 'badge badge-other', text: s.packInstalledBadge(pack.installedCount, pack.totalCount) }),
    ]),
    pack.description ? el('div', { class: 'agent-desc', text: pack.description }) : null,
    el('div', { class: 'progress-track', 'aria-hidden': 'true' }, [progressFill]),
    agentsRow,
    pack.groups && pack.groups.length > 0
      ? el(
          'div',
          { class: 'pack-groups' },
          pack.groups.slice(0, 4).map((g) =>
            el('div', { class: 'muted', text: `${g.group} (${g.agents.length}): ${g.activation}` }),
          ),
        )
      : null,
    el('div', { class: 'card-footer' }, [
      el('span', { class: 'muted', text: pack.slug }),
      installBtn,
    ]),
  ]);
}

export function createPacksTab(actions: UiActions): PacksTabController {
  const root = el('section', {
    class: 'tab-panel',
    id: 'panel-packs',
    role: 'tabpanel',
    'aria-labelledby': 'tab-packs',
  });

  function update(): void {
    const s = getStrings(state.locale);
    clearChildren(root);

    // 1. Recommended for this repo strip
    const recHeader = el('div', { class: 'section-header' }, [
      el('div', { class: 'section-title' }, [iconSparkles(14), el('span', { text: s.recommendedTitle })]),
      el(
        'button',
        {
          class: 'btn btn-sm btn-icon',
          title: s.recommendedRefresh,
          'aria-label': s.recommendedRefresh,
          disabled: state.recLoading,
        },
        [iconSync(13)],
      ),
    ]);
    recHeader.querySelector('button')?.addEventListener('click', () => actions.loadRecommendations());
    root.appendChild(recHeader);

    if (state.recLoading) {
      root.appendChild(
        el('div', { class: 'banner banner-info', role: 'status' }, [
          el('span', { class: 'spinner', 'aria-hidden': 'true' }),
          el('span', { class: 'banner-text', text: s.recommendedLoading }),
        ]),
      );
    } else if (state.recItems.length > 0) {
      if (state.recSignals.length > 0) {
        root.appendChild(
          el('div', { class: 'meta-bar' }, [
            el('span', { text: s.recommendedSubtitle(state.recSignals.join(', ')) }),
          ]),
        );
      }
      const recList = el('div', { class: 'list' });
      for (const item of state.recItems.slice(0, 6)) {
        recList.appendChild(renderRecCard(item, actions));
      }
      root.appendChild(recList);
    } else if (state.recLoadedOnce) {
      root.appendChild(el('div', { class: 'empty-state', text: s.recommendedEmpty }));
    }

    // 2. Curated & Upstream Packs
    const packs = state.panel?.packs ?? [];
    const builtins = packs.filter((p) => p.source === 'builtin');
    const upstream = packs.filter((p) => p.source === 'upstream');

    if (packs.length === 0) {
      root.appendChild(el('div', { class: 'empty-state', text: s.packsEmpty }));
      return;
    }

    if (builtins.length > 0) {
      root.appendChild(
        el('div', { class: 'section-header section-gap' }, [
          el('div', { class: 'section-title' }, [iconLayers(14), el('span', { text: s.packsBuiltinTitle })]),
        ]),
      );
      const list = el('div', { class: 'list' });
      for (const pack of builtins) list.appendChild(renderPackCard(pack, actions));
      root.appendChild(list);
    }

    if (upstream.length > 0) {
      root.appendChild(
        el('div', { class: 'section-header section-gap' }, [
          el('div', { class: 'section-title' }, [iconLayers(14), el('span', { text: s.packsUpstreamTitle })]),
        ]),
      );
      const list = el('div', { class: 'list' });
      for (const pack of upstream) list.appendChild(renderPackCard(pack, actions));
      root.appendChild(list);
    }
  }

  return { root, update };
}
