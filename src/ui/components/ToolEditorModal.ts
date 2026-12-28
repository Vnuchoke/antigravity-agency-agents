import type { AgentProfile } from '../../types.js';
import { getStrings } from '../i18n.js';
import { iconClose } from '../icons.js';
import { state } from '../state.js';
import { clearChildren, el } from '../utils.js';
import type { UiActions } from './types.js';

const KNOWN_TOOLS = [
  'read_file',
  'edit_file',
  'write_file',
  'run_command',
  'manage_task',
  'search_web',
  'send_message',
  'invoke_subagent',
];

const POLICY_OPTIONS = ['', 'sandbox', 'auto', 'manual', 'deny'];

export function renderToolEditorModal(host: HTMLElement, actions: UiActions): void {
  clearChildren(host);
  if (!state.editorAgentId || !state.editorSeed) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const s = getStrings(state.locale);
  const seed = state.editorSeed;
  const busy = state.busyLabel !== null;

  let selectedProfile: AgentProfile = seed.profile;
  const selectedTools = new Set<string>(seed.tools);
  const allTools = [...new Set([...KNOWN_TOOLS, ...seed.tools])];

  const backdrop = el('div', { class: 'modal-backdrop' });
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) actions.closeToolEditor();
  });

  const modal = el('div', {
    class: 'modal',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': s.editorModalTitle(seed.id),
  });

  const closeBtn = el(
    'button',
    { class: 'btn btn-sm btn-icon', title: s.closeLabel, 'aria-label': s.closeLabel },
    [iconClose(14)],
  );
  closeBtn.addEventListener('click', () => actions.closeToolEditor());

  modal.appendChild(
    el('div', { class: 'drawer-header' }, [
      el('h2', { class: 'drawer-title', text: s.editorModalTitle(seed.id) }),
      closeBtn,
    ]),
  );

  const body = el('div', { class: 'drawer-body' });
  body.appendChild(el('p', { class: 'muted', text: s.editorProfileLegend }));

  // Profile legend & preset buttons
  const profileDesc = el('div', { class: 'info-box muted' });
  const presetRow = el('div', { class: 'chip-row' });
  const checkboxes = new Map<string, HTMLInputElement>();

  function syncUi(): void {
    const key: 'readonly' | 'audit' | 'full' | 'custom' =
      selectedProfile === 'readonly' || selectedProfile === 'audit' || selectedProfile === 'full'
        ? selectedProfile
        : 'custom';
    profileDesc.textContent = s.editorProfileDescriptions[key];
    for (const btn of presetRow.querySelectorAll('button')) {
      const active = btn.dataset.prof === selectedProfile;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const [tool, cb] of checkboxes.entries()) {
      cb.checked = selectedTools.has(tool);
    }
  }

  for (const prof of ['readonly', 'audit', 'full', 'custom'] as const) {
    const btn = el('button', {
      class: 'chip-btn',
      'data-prof': prof,
      text: prof,
    });
    btn.addEventListener('click', () => {
      selectedProfile = prof;
      const spec = state.panel?.profiles.find((p) => p.id === prof);
      if (spec && prof !== 'custom') {
        selectedTools.clear();
        for (const t of spec.tools) selectedTools.add(t);
      }
      syncUi();
    });
    presetRow.appendChild(btn);
  }

  body.append(
    el('div', { class: 'info-heading', text: s.editorPresetLabel }),
    presetRow,
    profileDesc,
    el('div', { class: 'info-heading', text: s.editorToolsLabel }),
  );

  const toolGrid = el('div', { class: 'tool-grid' });
  for (const tool of allTools) {
    const cb = el('input', { type: 'checkbox' }) as HTMLInputElement;
    cb.checked = selectedTools.has(tool);
    cb.addEventListener('change', () => {
      if (cb.checked) selectedTools.add(tool);
      else selectedTools.delete(tool);
      selectedProfile = 'custom';
      syncUi();
    });
    checkboxes.set(tool, cb);
    toolGrid.appendChild(el('label', { class: 'checkbox-label tool-check' }, [cb, el('span', { text: tool })]));
  }
  body.appendChild(toolGrid);

  const modelInput = el('input', {
    class: 'input',
    type: 'text',
    placeholder: s.editorModelPlaceholder,
    'aria-label': s.modelLabel,
  }) as HTMLInputElement;
  modelInput.value = seed.model || '';

  const policySelect = el('select', {
    class: 'select',
    'aria-label': s.policyLabel,
  }) as HTMLSelectElement;
  for (const opt of POLICY_OPTIONS) {
    policySelect.appendChild(el('option', { value: opt, text: opt || s.editorPolicyDefault }));
  }
  policySelect.value = seed.commandExecutionPolicy || '';

  const compactCheck = el('input', { type: 'checkbox' }) as HTMLInputElement;
  compactCheck.checked = Boolean(seed.compact);

  body.append(
    el('div', { class: 'field-group' }, [el('label', { class: 'info-heading', text: s.modelLabel }), modelInput]),
    el('div', { class: 'field-group' }, [el('label', { class: 'info-heading', text: s.policyLabel }), policySelect]),
    el('label', { class: 'checkbox-label' }, [compactCheck, el('span', { text: s.compactLabel })]),
  );

  syncUi();

  const cancelBtn = el('button', { class: 'btn btn-sm', text: s.editorCancelBtn });
  cancelBtn.addEventListener('click', () => actions.closeToolEditor());

  const saveBtn = el('button', {
    class: 'btn btn-sm btn-primary',
    disabled: busy,
    text: s.editorSaveBtn,
  });
  saveBtn.addEventListener('click', () => {
    const isCustom = selectedProfile === 'custom';
    actions.saveAgentConfig({
      id: seed.id,
      profile: selectedProfile,
      ...(isCustom ? { tools: [...selectedTools] } : {}),
      model: modelInput.value.trim() || undefined,
      commandExecutionPolicy: policySelect.value || undefined,
      compact: compactCheck.checked,
    });
  });

  modal.append(
    body,
    el('div', { class: 'modal-footer' }, [
      el('div'),
      el('div', { class: 'modal-actions' }, [cancelBtn, saveBtn]),
    ]),
  );

  backdrop.appendChild(modal);
  host.appendChild(backdrop);
}
