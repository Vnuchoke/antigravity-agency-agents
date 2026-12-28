import { getStrings } from '../i18n.js';
import { iconClose, iconUndo } from '../icons.js';
import { state } from '../state.js';
import { clearChildren, el, selectVisibleBanners } from '../utils.js';
import type { UiActions } from './types.js';

export function renderBanners(host: HTMLElement, actions: UiActions): void {
  clearChildren(host);
  const s = getStrings(state.locale);

  const visible = selectVisibleBanners({
    busyLabel: state.busyLabel,
    errorMsg: state.errorMsg,
    showReloadNotice: state.showReloadNotice,
    hasUndo: state.undo !== null,
    statusMsg: state.statusMsg,
  });

  for (const kind of visible) {
    if (kind === 'busy' && state.busyLabel) {
      host.appendChild(
        el('div', { class: 'banner banner-info', role: 'status', 'aria-live': 'polite' }, [
          el('span', { class: 'spinner', 'aria-hidden': 'true' }),
          el('span', { class: 'banner-text', text: state.busyLabel }),
        ]),
      );
    } else if (kind === 'error' && state.errorMsg) {
      const closeBtn = el(
        'button',
        { class: 'banner-close', 'aria-label': s.closeLabel, title: s.closeLabel },
        [iconClose(13)],
      );
      closeBtn.addEventListener('click', () => actions.dismissError());
      host.appendChild(
        el('div', { class: 'banner banner-error', role: 'alert', 'aria-live': 'assertive' }, [
          el('span', { class: 'banner-text', text: state.errorMsg }),
          closeBtn,
        ]),
      );
    } else if (kind === 'undo' && state.undo) {
      const undoBtn = el(
        'button',
        { class: 'btn btn-sm btn-undo', disabled: state.busyLabel !== null },
        [iconUndo(12), el('span', { text: s.undoBtn })],
      );
      undoBtn.addEventListener('click', () => actions.performUndo());
      const closeBtn = el(
        'button',
        { class: 'banner-close', 'aria-label': s.closeLabel, title: s.closeLabel },
        [iconClose(13)],
      );
      closeBtn.addEventListener('click', () => actions.dismissUndo());
      host.appendChild(
        el('div', { class: 'banner banner-undo', role: 'status', 'aria-live': 'polite' }, [
          el('span', { class: 'banner-text', text: s.undoLabel(state.undo.label) }),
          undoBtn,
          closeBtn,
        ]),
      );
    } else if (kind === 'status' && state.statusMsg) {
      const closeBtn = el(
        'button',
        { class: 'banner-close', 'aria-label': s.closeLabel, title: s.closeLabel },
        [iconClose(13)],
      );
      closeBtn.addEventListener('click', () => actions.dismissStatus());
      host.appendChild(
        el('div', { class: 'banner banner-ok', role: 'status', 'aria-live': 'polite' }, [
          el('span', { class: 'banner-text', text: state.statusMsg }),
          closeBtn,
        ]),
      );
    } else if (kind === 'reload') {
      const closeBtn = el(
        'button',
        { class: 'banner-close', 'aria-label': s.closeLabel, title: s.closeLabel },
        [iconClose(13)],
      );
      closeBtn.addEventListener('click', () => actions.dismissReload());
      const reloadHint = el('span', { class: 'banner-text' }, [
        s.reloadNotice,
        el('strong', { text: s.reloadLinkLabel }),
        '.',
      ]);
      host.appendChild(
        el('div', { class: 'banner banner-warn', role: 'status', 'aria-live': 'polite' }, [
          reloadHint,
          closeBtn,
        ]),
      );
    }
  }
}
