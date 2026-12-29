import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { _setTestOverrides, installPack, listPacks, loadPanelState } from '../../src/manager.ts';
import { createAgencyAgentsServer } from '../../src/server.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const APP_HTML_PATH = join(REPO_ROOT, 'dist', 'app.html');
const CATALOG_DIR = join(homedir(), '.agency-agents');
const HAS_LIVE_CATALOG = existsSync(join(CATALOG_DIR, 'divisions.json'));

type Listener = (ev: FakeEvent) => void;

class FakeEvent {
  type: string;
  target: unknown = null;
  currentTarget: unknown = null;
  key = '';
  data: unknown = undefined;
  origin = '';
  source: unknown = null;
  defaultPrevented = false;
  bubbles: boolean;

  constructor(type: string, init: Record<string, unknown> = {}) {
    this.type = type;
    this.bubbles = Boolean(init.bubbles);
    Object.assign(this, init);
  }
  preventDefault(): void {
    this.defaultPrevented = true;
  }
  stopPropagation(): void {}
}

class FakeClassList {
  private set = new Set<string>();
  syncFromString(str: string): void {
    this.set = new Set(str.split(/\s+/).filter(Boolean));
  }
  toString(): string {
    return [...this.set].join(' ');
  }
  add(...names: string[]): void {
    for (const n of names) if (n) this.set.add(n);
  }
  remove(...names: string[]): void {
    for (const n of names) this.set.delete(n);
  }
  toggle(name: string, force?: boolean): boolean {
    const shouldAdd = force !== undefined ? force : !this.set.has(name);
    if (shouldAdd) this.set.add(name);
    else this.set.delete(name);
    return shouldAdd;
  }
  contains(name: string): boolean {
    return this.set.has(name);
  }
}

class FakeNode {
  nodeType: number;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  private _text = '';

  constructor(nodeType: number, text = '') {
    this.nodeType = nodeType;
    this._text = text;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get textContent(): string {
    if (this.nodeType === 3) return this._text;
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(val: string) {
    if (this.nodeType === 3) {
      this._text = String(val ?? '');
    } else {
      this.childNodes = val ? [new FakeNode(3, String(val))] : [];
      if (this.childNodes[0]) this.childNodes[0].parentNode = this;
    }
  }

  appendChild<T extends FakeNode>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  append(...nodes: Array<FakeNode | string>): void {
    for (const n of nodes) {
      this.appendChild(typeof n === 'string' ? new FakeNode(3, n) : n);
    }
  }

  removeChild<T extends FakeNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  contains(other: FakeNode | null): boolean {
    if (!other) return false;
    if (other === this) return true;
    return this.childNodes.some((c) => c.contains(other));
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
  style: Record<string, string> & { setProperty: (k: string, v: string) => void; removeProperty: (k: string) => void };
  classList = new FakeClassList();
  listeners = new Map<string, Listener[]>();
  value = '';
  checked = false;
  type = '';
  placeholder = '';
  disabled = false;
  hidden = false;
  id = '';

  constructor(tagName: string) {
    super(1);
    this.tagName = tagName.toUpperCase();
    const s: Record<string, unknown> = {
      setProperty(k: string, v: string) {
        s[k] = v;
      },
      removeProperty(k: string) {
        delete s[k];
      },
    };
    this.style = s as FakeElement['style'];
  }

  get className(): string {
    return this.classList.toString();
  }
  set className(val: string) {
    this.classList.syncFromString(String(val ?? ''));
    this.attrs.set('class', this.classList.toString());
  }

  get innerHTML(): string {
    return this.textContent;
  }
  set innerHTML(val: string) {
    if (!val) this.childNodes = [];
    else this.textContent = val;
  }

  setAttribute(name: string, val: string): void {
    const str = String(val);
    this.attrs.set(name, str);
    if (name === 'id') this.id = str;
    else if (name === 'class') this.classList.syncFromString(str);
    else if (name === 'hidden') this.hidden = true;
    else if (name === 'disabled') this.disabled = true;
    else if (name === 'type') this.type = str;
    else if (name === 'value') this.value = str;
    else if (name === 'placeholder') this.placeholder = str;
    else if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
      this.dataset[camel] = str;
    }
  }

  setAttributeNS(_ns: string | null, name: string, val: string): void {
    this.setAttribute(name, val);
  }

  getAttribute(name: string): string | null {
    if (name === 'class') return this.className || null;
    return this.attrs.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === 'hidden') this.hidden = false;
    else if (name === 'disabled') this.disabled = false;
  }

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchEvent(ev: FakeEvent): boolean {
    if (!ev.target) ev.target = this;
    let cur: FakeNode | null = this;
    while (cur) {
      if (cur instanceof FakeElement) {
        ev.currentTarget = cur;
        const list = [...(cur.listeners.get(ev.type) ?? [])];
        for (const fn of list) fn(ev);
      }
      if (!ev.bubbles) break;
      cur = cur.parentNode;
    }
    return !ev.defaultPrevented;
  }

  click(): void {
    if (this.disabled) return;
    this.dispatchEvent(new FakeEvent('click', { bubbles: true }));
  }

  focus(): void {}

  getBoundingClientRect() {
    return { x: 0, y: 0, top: 0, left: 0, right: 420, bottom: 720, width: 420, height: 720, toJSON() {} };
  }

  get scrollWidth(): number {
    return 420;
  }

  get scrollHeight(): number {
    return 720;
  }

  get clientWidth(): number {
    return 420;
  }

  get clientHeight(): number {
    return 720;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const parts = selector.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return [];

    const matchesSimple = (el: FakeElement, part: string): boolean => {
      const tokenRe = /(#[^.#[\]]+|\.[^.#[\]]+|\[[^\]]+\]|[A-Za-z0-9_-]+)/g;
      const tokens = part.match(tokenRe);
      if (!tokens || tokens.join('') !== part) return false;
      for (const tok of tokens) {
        if (tok.startsWith('#')) {
          if (el.id !== tok.slice(1)) return false;
        } else if (tok.startsWith('.')) {
          if (!el.classList.contains(tok.slice(1))) return false;
        } else if (tok.startsWith('[') && tok.endsWith(']')) {
          const inner = tok.slice(1, -1);
          const eq = inner.indexOf('=');
          if (eq === -1) {
            if (!el.attrs.has(inner)) return false;
          } else {
            const k = inner.slice(0, eq);
            const v = inner.slice(eq + 1).replace(/^["']|["']$/g, '');
            if (el.getAttribute(k) !== v) return false;
          }
        } else if (el.tagName !== tok.toUpperCase()) {
          return false;
        }
      }
      return true;
    };

    const findDescendants = (root: FakeNode, part: string): FakeElement[] => {
      const found: FakeElement[] = [];
      const walk = (node: FakeNode): void => {
        for (const child of node.childNodes) {
          if (child instanceof FakeElement) {
            if (matchesSimple(child, part)) found.push(child);
            walk(child);
          }
        }
      };
      walk(root);
      return found;
    };

    let current: FakeNode[] = [this];
    for (const part of parts) {
      const next = new Set<FakeElement>();
      for (const node of current) {
        for (const hit of findDescendants(node, part)) next.add(hit);
      }
      current = [...next];
    }
    return current as FakeElement[];
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  isEffectivelyHidden(): boolean {
    let cur: FakeNode | null = this;
    while (cur) {
      if (cur instanceof FakeElement && cur.hidden) return true;
      cur = cur.parentNode;
    }
    return false;
  }
}

async function waitFor(fn: () => boolean, label: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

function extractInlineScript(): string {
  assert.ok(existsSync(APP_HTML_PATH), 'dist/app.html must exist — run npm run build first');
  const html = readFileSync(APP_HTML_PATH, 'utf-8');
  const m = /<script>([\s\S]*)<\/script>/.exec(html);
  assert.ok(m?.[1], 'Could not find inline <script> in dist/app.html');
  return m[1];
}

function mountAppBundle(mcpClient: Client) {
  const errors: Error[] = [];
  const docEl = new FakeElement('html');
  const headEl = new FakeElement('head');
  const bodyEl = new FakeElement('body');
  const rootEl = new FakeElement('div');
  rootEl.setAttribute('id', 'root');
  bodyEl.appendChild(rootEl);
  docEl.append(headEl, bodyEl);

  const docListeners = new Map<string, Listener[]>();
  const winListeners = new Map<string, Listener[]>();

  const dispatchWinMessage = (data: unknown): void => {
    const ev = new FakeEvent('message', { data, origin: 'https://host.local', source: parentWin });
    for (const fn of [...(winListeners.get('message') ?? [])]) {
      try {
        fn(ev);
      } catch (err) {
        errors.push(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  // Host side of the MCP Apps JSON-RPC postMessage protocol
  const parentWin = {
    postMessage(msg: Record<string, unknown>) {
      setTimeout(async () => {
        try {
          if (!msg || typeof msg !== 'object') return;
          const id = msg.id;
          const method = msg.method as string | undefined;
          const params = (msg.params ?? {}) as Record<string, unknown>;
          if (method === 'ui/initialize' && id !== undefined) {
            dispatchWinMessage({
              jsonrpc: '2.0',
              id,
              result: {
                protocolVersion: '2026-01-26',
                hostInfo: { name: 'test-host', version: '1.0.0' },
                hostCapabilities: {
                  openLinks: {},
                  updateModelContext: { text: {} },
                  message: { text: {} },
                  serverTools: {},
                },
                hostContext: {
                  theme: 'dark',
                  locale: 'en-US',
                },
              },
            });
          } else if (method === 'tools/call' && id !== undefined) {
            const name = String(params.name ?? '');
            const args = (params.arguments ?? {}) as Record<string, unknown>;
            const result = await mcpClient.callTool({ name, arguments: args });
            dispatchWinMessage({
              jsonrpc: '2.0',
              id,
              result,
            });
          } else if (method === 'ui/update-model-context' && id !== undefined) {
            dispatchWinMessage({ jsonrpc: '2.0', id, result: {} });
          } else if (method === 'ui/message' && id !== undefined) {
            dispatchWinMessage({ jsonrpc: '2.0', id, result: {} });
          } else if (method === 'ui/open-link' && id !== undefined) {
            dispatchWinMessage({ jsonrpc: '2.0', id, result: {} });
          } else if (id !== undefined) {
            dispatchWinMessage({
              jsonrpc: '2.0',
              id,
              error: { code: -32601, message: `Method not found: ${method}` },
            });
          }
        } catch (err) {
          errors.push(err instanceof Error ? err : new Error(String(err)));
        }
      }, 0);
    },
  };

  const fakeDoc = {
    documentElement: docEl,
    head: headEl,
    body: bodyEl,
    getElementById(id: string) {
      return id === 'root' ? rootEl : rootEl.querySelector(`#${id}`);
    },
    createElement(tag: string) {
      return new FakeElement(tag);
    },
    createElementNS(_ns: string, tag: string) {
      return new FakeElement(tag);
    },
    createTextNode(text: string) {
      return new FakeNode(3, text);
    },
    addEventListener(type: string, fn: Listener) {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type: string, fn: Listener) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    querySelector(sel: string) {
      return docEl.querySelector(sel);
    },
    querySelectorAll(sel: string) {
      return docEl.querySelectorAll(sel);
    },
    execCommand() {
      return true;
    },
  };

  const fakeWin: Record<string, unknown> = {
    document: fakeDoc,
    parent: parentWin,
    top: parentWin,
    navigator: { language: 'en-US', clipboard: { writeText: async () => {} } },
    location: { href: 'https://app.local/' },
    URL,
    console: {
      log: () => {},
      warn: () => {},
      info: () => {},
      debug: () => {},
      error: (...args: unknown[]) => errors.push(new Error(args.map(String).join(' '))),
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    Promise,
    JSON,
    Math,
    Date,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    Error,
    TypeError,
    RangeError,
    Number,
    String,
    Boolean,
    Symbol,
    Event: FakeEvent,
    CustomEvent: FakeEvent,
    Node: FakeNode,
    HTMLElement: FakeElement,
    Element: FakeElement,
    addEventListener(type: string, fn: Listener) {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
    removeEventListener(type: string, fn: Listener) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    innerWidth: 420,
    innerHeight: 720,
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16),
    cancelAnimationFrame: clearTimeout,
  };
  fakeWin.window = fakeWin;
  fakeWin.self = fakeWin;
  fakeWin.globalThis = fakeWin;

  const ctx = vm.createContext(fakeWin);
  const script = extractInlineScript();
  vm.runInContext(script, ctx, { filename: 'dist/app.html' });

  return { rootEl, docEl, errors };
}

describe('E2E compiled dist/app.html against real MCP server', { skip: !HAS_LIVE_CATALOG }, () => {
  let tmpRoot = '';
  let mcpClient: Client;
  let serverClose: () => Promise<void>;

  before(async () => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'agency-e2e-ui-'));
    cpSync(join(REPO_ROOT, 'agents.json'), join(tmpRoot, 'agents.json'));
    cpSync(join(REPO_ROOT, 'sync.py'), join(tmpRoot, 'sync.py'));
    cpSync(join(REPO_ROOT, 'agents'), join(tmpRoot, 'agents'), { recursive: true });

    _setTestOverrides({ pluginRoot: tmpRoot, dataDir: join(tmpRoot, '.data'), syncRunner: null });

    const server = createAgencyAgentsServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    mcpClient = new Client({ name: 'e2e-test-host', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);
    serverClose = async () => {
      await mcpClient.close();
      await server.close();
    };
  });

  after(async () => {
    await serverClose();
    _setTestOverrides({ pluginRoot: null, dataDir: null, syncRunner: null });
    rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('connects, installs a pack via UI click, undoes cleanly, edits overlay, toggles profiles/remove/undo, and opens update diff', async () => {
    const { rootEl, errors } = mountAppBundle(mcpClient);

    // 1. Connected & 10 active agents rendered
    await waitFor(
      () => rootEl.querySelector('#tab-active')?.textContent.includes('(10)') ?? false,
      'initial 10 active agents tab badge',
    );
    assert.equal(errors.length, 0, `Unexpected errors after init: ${errors.map((e) => e.message).join('; ')}`);

    // 2. Click Packs tab & install frontend-a11y
    const packsTabBtn = rootEl.querySelector('#tab-packs');
    assert.ok(packsTabBtn, 'Packs tab button should exist');
    packsTabBtn.click();

    await waitFor(
      () =>
        rootEl
          .querySelectorAll('.pack-card')
          .some((c) => c.textContent.includes('frontend-a11y')),
      'frontend-a11y pack card rendered',
    );

    const feCard = rootEl
      .querySelectorAll('.pack-card')
      .find((c) => c.textContent.includes('frontend-a11y'))!;
    const installBtn = feCard
      .querySelectorAll('button')
      .find((b) => b.textContent.includes('Install pack (+3)'));
    assert.ok(installBtn, 'Install pack (+3) button should exist on frontend-a11y');
    installBtn.click();

    await waitFor(
      () => rootEl.querySelector('#tab-active')?.textContent.includes('(13)') ?? false,
      'active count updated to 13 after pack install',
    );

    for (const file of [
      'engineering-frontend-developer.md',
      'design-ux-architect.md',
      'testing-accessibility-auditor.md',
    ]) {
      assert.ok(existsSync(join(tmpRoot, 'agents', file)), `Expected generated file ${file}`);
    }

    const updatedFeCard = rootEl
      .querySelectorAll('.pack-card')
      .find((c) => c.textContent.includes('frontend-a11y'))!;
    assert.ok(updatedFeCard.textContent.includes('3/3'), 'frontend-a11y should show 3/3');
    assert.ok(updatedFeCard.textContent.includes('Installed'), 'frontend-a11y should show Installed');

    // Click Undo banner button — must remove the 3 newly added agents back to 10!
    const undoBtn = rootEl
      .querySelectorAll('button')
      .find((b) => b.classList.contains('btn-undo'));
    assert.ok(undoBtn, 'Undo button should appear after pack install');
    undoBtn.click();

    await waitFor(
      () => rootEl.querySelector('#tab-active')?.textContent.includes('(10)') ?? false,
      'active count returned to 10 after undoing pack install',
    );
    assert.equal(existsSync(join(tmpRoot, 'agents', 'testing-accessibility-auditor.md')), false);

    // 3. Catalog tab: add an agent, open Preview Drawer, save Overlay & verify merged into .md
    rootEl.querySelector('#tab-catalog')!.click();
    await waitFor(
      () => rootEl.querySelectorAll('#panel-catalog .card').length > 0,
      'catalog cards loaded',
    );
    const catalogCard = rootEl
      .querySelectorAll('#panel-catalog .card')
      .find((c) => !c.textContent.includes('Active ·'));
    assert.ok(catalogCard, 'Expected at least one inactive catalog card');
    const addedStem = catalogCard.querySelector('.agent-id-btn')!.textContent.replace(/^\S+\s+(?=[a-z0-9-])/, '').trim();
    const addBtn = catalogCard.querySelectorAll('button').find((b) => b.classList.contains('btn-primary'));
    assert.ok(addBtn, 'Add button should exist on inactive catalog card');
    addBtn.click();

    await waitFor(
      () => rootEl.querySelector('#tab-active')?.textContent.includes('(11)') ?? false,
      'active count updated to 11 after catalog add',
    );

    // Open Preview Drawer on engineering-code-reviewer
    rootEl.querySelector('#tab-active')!.click();
    const reviewerCard = rootEl
      .querySelectorAll('#panel-active .card')
      .find((c) => c.textContent.includes('engineering-code-reviewer'))!;
    reviewerCard.querySelector('.agent-id-btn')!.click();

    await waitFor(
      () => rootEl.querySelectorAll('.drawer .sub-tabs button').length === 3,
      'preview drawer opened with 3 sub-tabs',
    );
    const overlayTabBtn = rootEl
      .querySelectorAll('.drawer .sub-tabs button')
      .find((b) => b.textContent.includes('Overlay'));
    assert.ok(overlayTabBtn, 'Overlay Editor tab should exist');
    overlayTabBtn.click();

    const textarea = rootEl.querySelector('.drawer textarea');
    assert.ok(textarea, 'Overlay textarea should exist');
    textarea.value = '## E2E Overlay Rule\nAlways verify live bundle behavior.\n';
    const saveOverlayBtn = rootEl
      .querySelectorAll('.drawer button')
      .find((b) => b.textContent.includes('Save overlay'));
    assert.ok(saveOverlayBtn, 'Save overlay button should exist');
    saveOverlayBtn.click();

    await waitFor(
      () => readFileSync(join(tmpRoot, 'agents', 'engineering-code-reviewer.md'), 'utf-8').includes('E2E Overlay Rule'),
      'saved overlay merged into active agent .md file',
    );
    rootEl.querySelector('.drawer .drawer-header button')!.click();

    // 4. Active tab: toggle readonly -> audit, remove newly added agent, undo restore
    const onboardCard = rootEl
      .querySelectorAll('#panel-active .card')
      .find((c) => c.textContent.includes('engineering-codebase-onboarding-engineer'))!;
    const onboardProfBtn = onboardCard.querySelector('.badge-btn')!;
    assert.equal(onboardProfBtn.textContent, 'readonly');
    onboardProfBtn.click();

    await waitFor(() => {
      const card = rootEl
        .querySelectorAll('#panel-active .card')
        .find((c) => c.textContent.includes('engineering-codebase-onboarding-engineer'));
      return card?.querySelector('.badge-btn')?.textContent === 'audit';
    }, 'profile toggled from readonly to audit');

    const addedActiveCard = rootEl
      .querySelectorAll('#panel-active .card')
      .find((c) => c.textContent.includes(addedStem))!;
    addedActiveCard.querySelector('.btn-danger')!.click();

    await waitFor(
      () => rootEl.querySelector('#tab-active')?.textContent.includes('(10)') ?? false,
      'active count back to 10 after remove',
    );
    const undoRemoveBtn = rootEl
      .querySelectorAll('button')
      .find((b) => b.classList.contains('btn-undo'))!;
    undoRemoveBtn.click();
    await waitFor(
      () => rootEl.querySelector('#tab-active')?.textContent.includes('(11)') ?? false,
      'active count restored to 11 after undo remove',
    );

    // 5. Custom profile guard opens Tool Editor modal instead of clobbering tools
    const cfgPath = join(tmpRoot, 'agents.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf-8'));
    const targetEntry = cfg.agents.find((a: { source: string }) => a.source.includes('engineering-code-reviewer'));
    delete targetEntry.profile;
    targetEntry.tools = ['read_file', 'send_message'];
    writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf-8');

    // Trigger sync button to refresh state
    rootEl.querySelectorAll('.header-actions button')[1]!.click();
    await waitFor(() => {
      const card = rootEl
        .querySelectorAll('#panel-active .card')
        .find((c) => c.textContent.includes('engineering-code-reviewer'));
      return card?.querySelector('.badge-btn')?.textContent === 'custom';
    }, 'custom profile badge visible after config update');

    const customCard = rootEl
      .querySelectorAll('#panel-active .card')
      .find((c) => c.textContent.includes('engineering-code-reviewer'))!;
    customCard.querySelector('.badge-btn')!.click();
    await waitFor(
      () => rootEl.querySelector('.modal')?.getAttribute('aria-label')?.includes('Configure') ?? false,
      'Tool Editor modal opened for custom profile click',
    );
    rootEl.querySelector('.modal .drawer-header button')!.click();

    // 6. Update Diff button opens Diff Modal without error
    rootEl.querySelectorAll('.header-actions button')[2]!.click();
    await waitFor(
      () => rootEl.querySelector('.modal')?.getAttribute('aria-label')?.includes('Upstream Update Preview') ?? false,
      'Update Diff modal opened',
    );

    assert.equal(errors.length, 0, `Unexpected runtime errors: ${errors.map((e) => e.message).join('; ')}`);
  });

  it('installs all 9 built-in + upstream runbook packs cleanly with zero broken slugs', async () => {
    const { packs } = listPacks();
    assert.ok(packs.length >= 9, `Expected >= 9 packs, got ${packs.length}`);
    for (const pack of packs) {
      const state = await installPack(pack.slug);
      assert.ok(state.activeAgents.length > 0, `Pack ${pack.slug} failed to produce active agents`);
      const after = loadPanelState();
      const updated = after.packs.find((p) => p.slug === pack.slug);
      assert.ok(updated);
      assert.equal(
        updated.installedCount,
        updated.totalCount,
        `Pack ${pack.slug} incomplete: ${updated.installedCount}/${updated.totalCount}`,
      );
    }
  });
});
