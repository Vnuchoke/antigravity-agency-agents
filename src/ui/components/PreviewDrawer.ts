import { getStrings } from '../i18n.js';
import {
  iconAlert,
  iconChat,
  iconClose,
  iconCopy,
  iconFile,
  iconPlus,
  iconSettings,
  iconTrash,
} from '../icons.js';
import { renderDiffToDom, renderMarkdownToDom } from '../markdown.js';
import { state, type PreviewDrawerTab } from '../state.js';
import { clearChildren, el, formatTokens, safeCssColor } from '../utils.js';
import type { UiActions } from './types.js';

export function renderPreviewDrawer(host: HTMLElement, actions: UiActions): void {
  clearChildren(host);
  if (!state.previewOpen) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const s = getStrings(state.locale);
  const busy = state.busyLabel !== null;
  const data = state.previewData;

  const backdrop = el('div', { class: 'modal-backdrop' });
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) actions.closePreview();
  });

  const drawer = el('aside', {
    class: 'drawer',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': data ? data.id : s.previewTitle,
  });

  const closeBtn = el(
    'button',
    { class: 'btn btn-sm btn-icon', title: s.closeLabel, 'aria-label': s.closeLabel },
    [iconClose(14)],
  );
  closeBtn.addEventListener('click', () => actions.closePreview());

  const titleWrap = el('div', { class: 'drawer-title-wrap' }, [
    el('h2', {
      class: 'drawer-title',
      text: data ? (data.emoji ? `${data.emoji} ${data.id}` : data.id) : s.loading,
    }),
    data
      ? el('div', { class: 'agent-sub' }, [
          (() => {
            const dot = el('span', { class: 'div-dot', 'aria-hidden': 'true' });
            dot.style.backgroundColor = safeCssColor(data.color);
            return el('span', { class: 'badge badge-div' }, [dot, el('span', { text: data.division })]);
          })(),
          el('span', { class: 'badge badge-other', text: data.profile }),
          el('span', { class: 'muted', text: s.tokensLabel(formatNum(data.tokenEstimate), formatNum(data.descTokens)) }),
        ])
      : null,
  ]);

  drawer.appendChild(el('div', { class: 'drawer-header' }, [titleWrap, closeBtn]));

  if (state.previewLoading) {
    drawer.appendChild(
      el('div', { class: 'drawer-body' }, [
        el('div', { class: 'banner banner-info', role: 'status' }, [
          el('span', { class: 'spinner', 'aria-hidden': 'true' }),
          el('span', { class: 'banner-text', text: s.loading }),
        ]),
      ]),
    );
    backdrop.appendChild(drawer);
    host.appendChild(backdrop);
    return;
  }

  if (state.previewError || !data) {
    drawer.appendChild(
      el('div', { class: 'drawer-body' }, [
        el('div', { class: 'banner banner-error', role: 'alert' }, [
          el('span', { class: 'banner-text', text: state.previewError || s.toolError('Not found') }),
        ]),
      ]),
    );
    backdrop.appendChild(drawer);
    host.appendChild(backdrop);
    return;
  }

  // Action bar
  const actionBar = el('div', { class: 'drawer-actions' });
  if (!data.isActive) {
    const addProf: 'readonly' | 'audit' | 'full' =
      data.profile === 'readonly' || data.profile === 'audit' || data.profile === 'full'
        ? data.profile
        : 'audit';
    const addBtn = el('button', { class: 'btn btn-sm btn-primary', disabled: busy }, [
      iconPlus(12),
      el('span', { text: s.addBtn(addProf) }),
    ]);
    addBtn.addEventListener('click', () => actions.addAgent(data.id, addProf));
    actionBar.appendChild(addBtn);
  } else {
    if (state.canAttachContext) {
      const attachBtn = el('button', { class: 'btn btn-sm btn-primary', disabled: busy }, [
        iconPlus(12),
        el('span', { text: s.attachBtn }),
      ]);
      attachBtn.addEventListener('click', () => actions.attachOne(data));
      actionBar.appendChild(attachBtn);
    }
    if (state.canSendMessage) {
      const runBtn = el('button', { class: 'btn btn-sm', disabled: busy }, [
        iconChat(12),
        el('span', { text: s.runChatBtn }),
      ]);
      runBtn.addEventListener('click', () => actions.runInNewChat(data));
      actionBar.appendChild(runBtn);
    }
    const cfgBtn = el('button', { class: 'btn btn-sm', disabled: busy }, [
      iconSettings(12),
      el('span', { text: s.configureBtn }),
    ]);
    cfgBtn.addEventListener('click', () => actions.openToolEditor(data));
    actionBar.appendChild(cfgBtn);

    if (data.filePath) {
      const filePath = data.filePath;
      const openBtn = el('button', { class: 'btn btn-sm', disabled: busy || !data.fileExists }, [
        iconFile(12),
        el('span', { text: 'MD' }),
      ]);
      openBtn.addEventListener('click', () => actions.openFile(filePath));
      actionBar.appendChild(openBtn);
    }

    const rmBtn = el('button', { class: 'btn btn-sm btn-danger', disabled: busy }, [
      iconTrash(12),
      el('span', { text: s.removeBtn }),
    ]);
    rmBtn.addEventListener('click', () => actions.removeAgent(data.id));
    actionBar.appendChild(rmBtn);
  }

  const copyBtn = el('button', { class: 'btn btn-sm' }, [
    iconCopy(12),
    el('span', { text: s.copyPromptBtn }),
  ]);
  copyBtn.addEventListener('click', () => actions.copyPrompt(data.id, data.markdown));
  actionBar.appendChild(copyBtn);

  drawer.appendChild(actionBar);

  // Sub-tabs
  const tabBar = el('div', { class: 'sub-tabs', role: 'tablist' });
  const tabs: Array<{ id: PreviewDrawerTab; label: string }> = [
    { id: 'overview', label: s.previewTabOverview },
    { id: 'overlay', label: data.hasOverlay ? `${s.previewTabOverlay} ●` : s.previewTabOverlay },
    { id: 'diff', label: data.upstreamDiff ? `${s.previewTabDiff} ●` : s.previewTabDiff },
  ];
  for (const tDef of tabs) {
    const tBtn = el('button', {
      class: `tab-btn ${state.previewTab === tDef.id ? 'active' : ''}`,
      role: 'tab',
      'aria-selected': state.previewTab === tDef.id ? 'true' : 'false',
      text: tDef.label,
    });
    tBtn.addEventListener('click', () => actions.setPreviewTab(tDef.id));
    tabBar.appendChild(tBtn);
  }
  drawer.appendChild(tabBar);

  const body = el('div', { class: 'drawer-body' });

  if (state.previewTab === 'overview') {
    if (data.description) body.appendChild(el('p', { class: 'drawer-desc', text: data.description }));
    if (data.vibe) body.appendChild(el('p', { class: 'agent-vibe', text: data.vibe }));

    if (data.compatWarnings.length > 0) {
      const warnBox = el('div', { class: 'info-box warn-box' }, [
        el('div', { class: 'info-heading' }, [iconAlert(13), el('span', { text: s.warningsHeading })]),
        ...data.compatWarnings.map((w) =>
          el('div', { class: 'warn-item' }, [
            el('strong', { text: `${w.label}: ` }),
            el('span', { text: w.detail }),
          ]),
        ),
      ]);
      body.appendChild(warnBox);
    }

    const metaGrid = el('div', { class: 'meta-grid' }, [
      el('div', {}, [el('span', { class: 'muted', text: s.modelLabel }), el('div', { text: data.model || 'inherit' })]),
      el('div', {}, [el('span', { class: 'muted', text: s.policyLabel }), el('div', { text: data.commandExecutionPolicy || 'sandbox' })]),
      data.author ? el('div', {}, [el('span', { class: 'muted', text: 'Author' }), el('div', { text: data.author })]) : null,
      data.services.length > 0
        ? el('div', {}, [el('span', { class: 'muted', text: 'Services' }), el('div', { text: data.services.join(', ') })])
        : null,
    ]);
    body.appendChild(metaGrid);

    if (data.tools.length > 0) {
      body.appendChild(el('div', { class: 'info-heading', text: s.toolsHeading }));
      body.appendChild(
        el('div', { class: 'chip-row' }, data.tools.map((t) => el('span', { class: 'badge badge-div', text: t }))),
      );
    }
    if (data.disallowedTools.length > 0) {
      body.appendChild(el('div', { class: 'info-heading', text: s.disallowedToolsHeading }));
      body.appendChild(
        el('div', { class: 'chip-row' }, data.disallowedTools.map((t) => el('span', { class: 'badge badge-warn-soft', text: t }))),
      );
    }
    if (data.skills.length > 0) {
      body.appendChild(el('div', { class: 'info-heading', text: s.skillsHeading }));
      body.appendChild(
        el('div', { class: 'chip-row' }, data.skills.map((sk) => el('span', { class: 'badge badge-overlay', text: sk }))),
      );
    }
    if (data.pairedWith.length > 0) {
      body.appendChild(el('div', { class: 'info-heading', text: s.pairedWithHeading }));
      const pairRow = el('div', { class: 'chip-row' });
      for (const p of data.pairedWith) {
        const chip = el('button', { class: 'chip-btn chip-agent', text: p });
        chip.addEventListener('click', () => actions.openPreview(p, 'overview'));
        pairRow.appendChild(chip);
      }
      body.appendChild(pairRow);
    }

    body.appendChild(el('div', { class: 'info-heading', text: s.promptHeading }));
    body.appendChild(renderMarkdownToDom(data.markdown, (url) => actions.openExternal(url)));
  } else if (state.previewTab === 'overlay') {
    body.appendChild(el('p', { class: 'muted', text: s.overlayHint }));
    const textarea = el('textarea', {
      class: 'textarea',
      rows: 12,
      placeholder: '## Local Project Conventions\n- Always check ...',
      'aria-label': s.previewTabOverlay,
    }) as HTMLTextAreaElement;
    textarea.value = data.overlayMarkdown || '';

    const saveBtn = el('button', {
      class: 'btn btn-sm btn-primary',
      disabled: busy,
      text: s.overlaySaveBtn,
    });
    saveBtn.addEventListener('click', () => actions.saveOverlay(data.id, textarea.value));

    const clearBtn = el('button', {
      class: 'btn btn-sm',
      disabled: busy,
      text: s.overlayClearBtn,
    });
    clearBtn.addEventListener('click', () => {
      textarea.value = '';
      actions.saveOverlay(data.id, '');
    });

    body.append(
      textarea,
      el('div', { class: 'modal-actions' }, [clearBtn, saveBtn]),
    );
  } else {
    if (!data.upstreamDiff.trim()) {
      body.appendChild(el('div', { class: 'empty-state', text: s.noDiffMsg }));
    } else {
      body.appendChild(renderDiffToDom(data.upstreamDiff));
    }
  }

  drawer.appendChild(body);
  backdrop.appendChild(drawer);
  host.appendChild(backdrop);
}

function formatNum(n: number): number {
  return Number(formatTokens(n).replace(/k$/i, '')) >= 0 ? Math.round(n) : 0;
}
