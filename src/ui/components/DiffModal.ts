import { getStrings } from '../i18n.js';
import { iconClose } from '../icons.js';
import { renderDiffToDom } from '../markdown.js';
import { state } from '../state.js';
import { clearChildren, el } from '../utils.js';
import type { UiActions } from './types.js';

export function renderDiffModal(host: HTMLElement, actions: UiActions): void {
  clearChildren(host);
  if (!state.diffModalOpen) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const data = state.diffData;

  const backdrop = el('div', { class: 'modal-backdrop' });
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) actions.closeDiffModal();
  });

  const modal = el('div', {
    class: 'modal',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': s.diffModalTitle,
  });

  const closeBtn = el(
    'button',
    { class: 'btn btn-sm btn-icon', title: s.closeLabel, 'aria-label': s.closeLabel },
    [iconClose(14)],
  );
  closeBtn.addEventListener('click', () => actions.closeDiffModal());

  modal.appendChild(
    el('div', { class: 'drawer-header' }, [
      el('h2', { class: 'drawer-title', text: s.diffModalTitle }),
      closeBtn,
    ]),
  );

  const body = el('div', { class: 'drawer-body' });

  if (state.diffLoading) {
    body.appendChild(
      el('div', { class: 'banner banner-info', role: 'status' }, [
        el('span', { class: 'spinner', 'aria-hidden': 'true' }),
        el('span', { class: 'banner-text', text: s.busyDiff }),
      ]),
    );
    modal.appendChild(body);
    backdrop.appendChild(modal);
    host.appendChild(backdrop);
    return;
  }

  if (!data) {
    body.appendChild(el('div', { class: 'empty-state', text: s.diffEmptyItems }));
    modal.appendChild(body);
    backdrop.appendChild(modal);
    host.appendChild(backdrop);
    return;
  }

  const commitRow = el('div', { class: 'meta-bar' }, [
    data.currentCommit ? el('span', { text: s.diffCurrentCommit(data.currentCommit) }) : null,
    data.upstreamCommit ? el('span', { text: s.diffUpstreamCommit(data.upstreamCommit) }) : null,
  ]);
  body.appendChild(commitRow);

  body.appendChild(
    el('div', { class: `banner ${data.updateAvailable ? 'banner-warn' : 'banner-ok'}` }, [
      el('span', {
        class: 'banner-text',
        text: data.summary || (data.updateAvailable ? s.diffCounts(data.outdatedCount, data.locallyModifiedCount) : s.diffUpToDate),
      }),
    ]),
  );

  if (data.items.length === 0) {
    body.appendChild(el('div', { class: 'empty-state', text: s.diffEmptyItems }));
  } else {
    for (const item of data.items) {
      const details = el('details', { class: 'diff-item' }, [
        el('summary', { class: 'diff-summary' }, [
          el('span', { class: 'agent-id', text: item.id }),
          el('span', { class: `badge ${item.status === 'conflict' || item.status === 'locally_modified' ? 'badge-warn-soft' : 'badge-full'}`, text: item.status }),
        ]),
        item.diff ? renderDiffToDom(item.diff) : el('div', { class: 'muted', text: s.noDiffMsg }),
      ]);
      body.appendChild(details);
    }
  }

  const forceCheck = el('input', { type: 'checkbox' }) as HTMLInputElement;
  forceCheck.checked = state.diffForce;
  forceCheck.addEventListener('change', () => {
    state.diffForce = forceCheck.checked;
  });

  const cancelBtn = el('button', { class: 'btn btn-sm', text: s.diffCancelBtn });
  cancelBtn.addEventListener('click', () => actions.closeDiffModal());

  const applyBtn = el('button', {
    class: 'btn btn-sm btn-primary',
    disabled: busy,
    text: s.diffApplyBtn,
  });
  applyBtn.addEventListener('click', () => actions.applyUpdate(state.diffForce));

  modal.append(
    body,
    el('div', { class: 'modal-footer' }, [
      el('label', { class: 'checkbox-label' }, [forceCheck, el('span', { text: s.diffForceLabel })]),
      el('div', { class: 'modal-actions' }, [cancelBtn, applyBtn]),
    ]),
  );

  backdrop.appendChild(modal);
  host.appendChild(backdrop);
}
