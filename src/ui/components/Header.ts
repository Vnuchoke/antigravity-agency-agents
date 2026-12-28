import { getStrings } from '../i18n.js';
import { iconBrandLogo, iconSync, iconUpdate } from '../icons.js';
import { state } from '../state.js';
import { clearChildren, el, formatTokens } from '../utils.js';
import type { UiActions } from './types.js';

export function renderHeader(host: HTMLElement, actions: UiActions): void {
  clearChildren(host);
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const panel = state.panel;

  const brand = el('div', { class: 'header-left' }, [
    el('span', { class: 'brand-dot', 'aria-hidden': 'true' }, [iconBrandLogo(20)]),
    el('h1', { class: 'header-title', text: 'Agency Agents' }),
  ]);

  if (panel) {
    const budget = panel.contextBudget;
    const descTok = formatTokens(budget.descTokens);
    const promptTok = formatTokens(budget.promptTokens);
    const capTok = formatTokens(budget.softCapTokens);
    const budgetPill = el('span', {
      class: `budget-pill budget-${budget.status}`,
      title: s.budgetTitle(promptTok, budget.softCapAgents, capTok),
      text: s.budgetLabel(budget.activeCount, descTok),
    });
    brand.appendChild(budgetPill);
  }

  const headerActions = el('div', { class: 'header-actions' });

  // EN | RU toggle
  const nextLocale = state.locale === 'en' ? 'ru' : 'en';
  const langBtn = el('button', {
    class: 'btn btn-sm btn-lang',
    title: s.langSwitchTitle,
    'aria-label': s.langSwitchTitle,
    text: state.locale.toUpperCase(),
  });
  langBtn.addEventListener('click', () => actions.toggleLocale(nextLocale));
  headerActions.appendChild(langBtn);

  // Sync button
  const syncBtn = el(
    'button',
    {
      class: 'btn btn-sm btn-icon',
      title: s.syncTitle,
      'aria-label': s.syncTitle,
      disabled: !state.connected || busy,
    },
    [iconSync(14)],
  );
  syncBtn.addEventListener('click', () => actions.sync());
  headerActions.appendChild(syncBtn);

  // Update diff preview button
  const hasUpdate = Boolean(panel?.updateAvailable);
  const updateBtn = el(
    'button',
    {
      class: `btn btn-sm btn-icon ${hasUpdate ? 'btn-has-update' : ''}`,
      title: hasUpdate ? s.updateAvailableTitle : s.updateTitle,
      'aria-label': hasUpdate ? s.updateAvailableTitle : s.updateTitle,
      disabled: !state.connected || busy,
    },
    [iconUpdate(14), hasUpdate ? el('span', { class: 'update-dot', 'aria-hidden': 'true' }) : null],
  );
  updateBtn.addEventListener('click', () => actions.openUpdateDiff());
  headerActions.appendChild(updateBtn);

  const topRow = el('div', { class: 'header-row' }, [brand, headerActions]);
  host.appendChild(topRow);

  // Scope switcher (shown when workspaceRoot is available)
  if (panel && panel.workspaceRoot) {
    const scopeBar = el('div', { class: 'scope-row', role: 'group', 'aria-label': 'Configuration scope' });

    const globalBtn = el('button', {
      class: `scope-btn ${state.scope === 'global' ? 'active' : ''}`,
      'aria-pressed': state.scope === 'global' ? 'true' : 'false',
      disabled: busy,
      text: s.scopeGlobal,
    });
    globalBtn.addEventListener('click', () => {
      if (state.scope !== 'global') actions.switchScope('global');
    });

    const wsBtn = el('button', {
      class: `scope-btn ${state.scope === 'workspace' ? 'active' : ''}`,
      'aria-pressed': state.scope === 'workspace' ? 'true' : 'false',
      disabled: busy,
      text: s.scopeWorkspace,
    });
    wsBtn.addEventListener('click', () => {
      if (state.scope !== 'workspace') actions.switchScope('workspace');
    });

    scopeBar.appendChild(globalBtn);
    scopeBar.appendChild(wsBtn);

    if (!panel.workspaceManifestExists) {
      const initBtn = el('button', {
        class: 'btn btn-sm scope-init-btn',
        title: s.initWorkspaceHint,
        disabled: busy,
        text: s.initWorkspaceBtn,
      });
      initBtn.addEventListener('click', () => actions.initWorkspace());
      scopeBar.appendChild(initBtn);
    }

    host.appendChild(scopeBar);
  }
}
