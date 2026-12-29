import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  _setTestOverrides,
  addAgent,
  browseCatalog,
  bulkUpdateAgents,
  computeContextBudget,
  computeUnifiedDiff,
  detectCompatWarnings,
  getAgentPreview,
  initWorkspaceManifest,
  installPack,
  listPacks,
  loadPanelState,
  mapSourceTools,
  parseFrontmatterDocument,
  recommendAgents,
  removeAgent,
  saveAgentOverlay,
  setAgentConfig,
  setAgentProfile,
  setUiPreferences,
  toggleFavorite,
  validateAgentId,
  validateIdentifierInput,
  withMutationLock,
} from '../../src/manager.ts';

function makeTempFixture() {
  const root = mkdtempSync(join(tmpdir(), 'agency-mgr-test-'));
  const pluginRoot = join(root, 'plugin');
  const dataDir = join(root, 'data');
  const catalogDir = join(root, 'catalog');
  const workspaceDir = join(root, 'workspace');

  mkdirSync(join(pluginRoot, 'agents'), { recursive: true });
  mkdirSync(join(catalogDir, 'engineering'), { recursive: true });
  mkdirSync(join(catalogDir, 'security'), { recursive: true });
  mkdirSync(join(catalogDir, 'paid-media'), { recursive: true });
  mkdirSync(join(catalogDir, 'strategy'), { recursive: true });
  mkdirSync(workspaceDir, { recursive: true });

  writeFileSync(
    join(catalogDir, 'divisions.json'),
    JSON.stringify({
      divisions: {
        engineering: { label: 'Engineering', color: '#3B82F6' },
        security: { label: 'Security', color: '#EF4444' },
        'paid-media': { label: 'Paid Media', color: '#F59E0B' },
      },
    }),
    'utf-8',
  );

  writeFileSync(
    join(catalogDir, 'engineering', 'engineering-code-reviewer.md'),
    `---
name: Code Reviewer
description: Reviews code for bugs and maintainability.
color: "#3B82F6"
emoji: "🔍"
vibe: "Thorough and kind"
---

# Code Reviewer

Review pull requests carefully.
`,
    'utf-8',
  );

  writeFileSync(
    join(catalogDir, 'engineering', 'engineering-backend-architect.md'),
    `---
name: Backend Architect
description: Designs scalable APIs and services.
color: "#2563EB"
emoji: "🏗️"
services:
  - postgres
  - redis
---

# Backend Architect

Uses \`./scripts/check.sh\` and references CLAUDE.md and playwright.
`,
    'utf-8',
  );

  writeFileSync(
    join(catalogDir, 'security', 'security-appsec-engineer.md'),
    `---
name: AppSec Engineer
description: Audits application security and vulnerabilities.
color: "#DC2626"
---

# AppSec Engineer

Find OWASP Top 10 issues.
`,
    'utf-8',
  );

  writeFileSync(
    join(catalogDir, 'paid-media', 'paid-media-auditor.md'),
    `---
name: Paid Media Auditor
description: Audits paid media campaigns.
tools: WebFetch, WebSearch, Read, Write, Edit, Bash, Agent
---

# Paid Media Auditor

Analyze ad spend and delegate subagents when needed.
`,
    'utf-8',
  );

  writeFileSync(
    join(catalogDir, 'strategy', 'runbooks.json'),
    JSON.stringify({
      runbooks: [
        {
          slug: 'tiny-launch',
          title: 'Tiny Launch',
          mode: 'NEXUS-Micro',
          duration: '1 week',
          summary: 'Minimal launch roster.',
          roster: [
            {
              group: 'Core',
              activation: 'always',
              agents: ['engineering-code-reviewer', 'security-appsec-engineer'],
            },
          ],
        },
      ],
    }),
    'utf-8',
  );

  writeFileSync(
    join(pluginRoot, 'agents.json'),
    JSON.stringify(
      {
        source_repo: catalogDir,
        profiles: {
          readonly: {
            tools: ['read_file', 'search_web', 'send_message'],
            disallowedTools: ['edit_file', 'write_file', 'run_command'],
          },
          audit: {
            tools: ['read_file', 'run_command', 'manage_task', 'search_web', 'send_message'],
            disallowedTools: ['edit_file', 'write_file'],
          },
          full: [
            'read_file',
            'edit_file',
            'write_file',
            'run_command',
            'manage_task',
            'search_web',
            'send_message',
          ],
        },
        agents: [
          { source: 'engineering/engineering-code-reviewer.md', profile: 'audit' },
          { source: 'engineering/engineering-backend-architect.md', tools: ['read_file', 'write_file'] },
        ],
      },
      null,
      2,
    ),
    'utf-8',
  );

  writeFileSync(
    join(pluginRoot, 'agents', 'engineering-code-reviewer.md'),
    `---
name: engineering-code-reviewer
description: "Reviews code for bugs and maintainability."
model: inherit
commandExecutionPolicy: sandbox
tools:
  - read_file
  - run_command
---

# Code Reviewer

Review pull requests carefully.
`,
    'utf-8',
  );

  writeFileSync(join(workspaceDir, 'go.mod'), 'module example.com/test\n\ngo 1.24\n', 'utf-8');
  writeFileSync(join(workspaceDir, 'Dockerfile'), 'FROM golang:1.24\n', 'utf-8');

  return { root, pluginRoot, dataDir, catalogDir, workspaceDir };
}

describe('manager security & validation', () => {
  it('rejects unsafe agent IDs and built-in collisions', () => {
    assert.equal(validateAgentId('engineering-code-reviewer'), 'engineering-code-reviewer');
    for (const bad of [
      '',
      '  leading',
      '../evil',
      'a/b',
      'a\\b',
      'a,b',
      '--all',
      '-h',
      'self',
      'RESEARCH',
      'CON',
      'com1.txt',
      'bad:name',
      'bad#name',
      'trailing.',
    ]) {
      assert.throws(() => validateAgentId(bad), `Expected rejection for "${bad}"`);
    }
  });

  it('rejects CSV/flag/traversal injection in lookup identifiers', () => {
    assert.equal(validateIdentifierInput('engineering/engineering-code-reviewer.md'), 'engineering/engineering-code-reviewer.md');
    for (const bad of ['', 'a,b', '--force', '-x', '../secret', 'foo\x00bar']) {
      assert.throws(() => validateIdentifierInput(bad), `Expected rejection for "${bad}"`);
    }
  });
});

describe('frontmatter, tools mapping & compatibility warnings', () => {
  it('parses literal | blocks, folded > blocks, tools: [], and nested services', () => {
    const doc = `---
name: Test
description: >-
  Line one
  line two

  Paragraph two
notes: |
  indented:
    child
tools: []
services:
  - stripe
  - linear
---

Body here.
`;
    const { fields, body } = parseFrontmatterDocument(doc);
    assert.equal(fields.name, 'Test');
    assert.equal(fields.description, 'Line one line two\n\nParagraph two');
    assert.equal(fields.notes, 'indented:\n  child');
    assert.deepEqual(fields.tools, []);
    assert.deepEqual(fields.services, ['stripe', 'linear']);
    assert.equal(body.trim(), 'Body here.');
  });

  it('maps Claude Code tools including Agent/Task -> invoke_subagent', () => {
    const mapped = mapSourceTools(['Read', 'Bash', 'Agent', 'WebFetch', 'Edit']);
    assert.ok(mapped.includes('read_file'));
    assert.ok(mapped.includes('run_command'));
    assert.ok(mapped.includes('manage_task'));
    assert.ok(mapped.includes('invoke_subagent'));
    assert.ok(mapped.includes('search_web'));
    assert.ok(mapped.includes('edit_file'));
    assert.ok(mapped.includes('send_message'));
  });

  it('detects compatibility warnings accurately', () => {
    const warnings = detectCompatWarnings(
      { services: ['jira'] },
      'Run playwright and `./scripts/deploy.sh` with CLAUDE.md and invoke_subagent.',
      ['Agent'],
    );
    const codes = new Set(warnings.map((w) => w.code));
    assert.ok(codes.has('needs_browser'));
    assert.ok(codes.has('needs_subagents'));
    assert.ok(codes.has('external_saas'));
    assert.ok(codes.has('missing_scripts'));
    assert.ok(codes.has('foreign_harness'));
  });

  it('computes unified diff cleanly', () => {
    const diff = computeUnifiedDiff('line1\nold\nline3', 'line1\nnew\nline3', 'test.md');
    assert.ok(diff.includes('-old'));
    assert.ok(diff.includes('+new'));
    assert.equal(computeUnifiedDiff('same', 'same', 'test.md'), '');
  });
});

describe('manager integration with isolated fixture', () => {
  let fx: ReturnType<typeof makeTempFixture>;
  let syncCalls: string[][];

  beforeEach(() => {
    fx = makeTempFixture();
    syncCalls = [];
    _setTestOverrides({
      pluginRoot: fx.pluginRoot,
      dataDir: fx.dataDir,
      syncRunner: async (args) => {
        syncCalls.push(args);
        await new Promise((r) => setTimeout(r, 10));
        return 'Summary: ok';
      },
    });
  });

  afterEach(() => {
    _setTestOverrides({ pluginRoot: null, dataDir: null, syncRunner: null });
    rmSync(fx.root, { recursive: true, force: true });
  });

  it('aligns catalog defaultProfile with frontmatter tools: (paid-media-auditor -> full)', () => {
    const res = browseCatalog({ query: 'paid-media-auditor' });
    assert.equal(res.totalMatches, 1);
    const item = res.items[0]!;
    assert.equal(item.defaultProfile, 'full');
    assert.equal(item.profileSource, 'frontmatter:tools');
    assert.ok(item.resolvedTools.includes('edit_file'));
    assert.ok(item.resolvedTools.includes('invoke_subagent'));
  });

  it('prevents path traversal when agents.json contains an unsafe name override', () => {
    const cfgPath = join(fx.pluginRoot, 'agents.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf-8'));
    cfg.agents.push({ source: 'security/security-appsec-engineer.md', name: '../../outside' });
    writeFileSync(cfgPath, JSON.stringify(cfg), 'utf-8');
    const state = loadPanelState();
    const evil = state.activeAgents.find((a) => a.source.includes('appsec'));
    assert.ok(evil);
    assert.equal(evil.fileExists, false);
    assert.equal(evil.filePath, '');
  });

  it('serializes concurrent mutations with the mutex queue', async () => {
    const order: string[] = [];
    const p1 = withMutationLock(async () => {
      order.push('a-start');
      await new Promise((r) => setTimeout(r, 25));
      order.push('a-end');
    });
    const p2 = withMutationLock(async () => {
      order.push('b-start');
      order.push('b-end');
    });
    await Promise.all([p1, p2]);
    assert.deepEqual(order, ['a-start', 'a-end', 'b-start', 'b-end']);
  });

  it('protects custom tool lists unless force=true and returns undo snapshot', async () => {
    await assert.rejects(
      () => setAgentProfile('engineering-backend-architect', 'audit'),
      /custom tool list/i,
    );
    const updated = await setAgentProfile('engineering-backend-architect', 'audit', { force: true });
    assert.ok(updated.undo);
    assert.equal(updated.undo.agents[0]?.profile, 'custom');
    assert.deepEqual(updated.undo.agents[0]?.tools, ['read_file', 'write_file']);
  });

  it('supports add, remove, setAgentConfig, bulkUpdateAgents, and installPack', async () => {
    const added = await addAgent('security-appsec-engineer', 'readonly');
    assert.ok(added.activeAgents.some((a) => a.id === 'security-appsec-engineer' && a.profile === 'readonly'));
    assert.equal(added.undo?.action, 'remove_added');

    const configured = await setAgentConfig({
      id: 'security-appsec-engineer',
      model: 'flash',
      compact: true,
      skills: ['code-review'],
    });
    const sec = configured.activeAgents.find((a) => a.id === 'security-appsec-engineer');
    assert.equal(sec?.model, 'flash');
    assert.equal(sec?.compact, true);
    assert.deepEqual(sec?.skills, ['code-review']);
    assert.equal(configured.undo?.action, 'restore_config');

    const removed = await removeAgent('security-appsec-engineer');
    assert.ok(!removed.activeAgents.some((a) => a.id === 'security-appsec-engineer'));
    assert.equal(removed.undo?.action, 'restore_removed');

    const { packs } = listPacks();
    assert.ok(packs.some((p) => p.slug === 'pr-review-squad' && p.source === 'builtin'));
    assert.ok(packs.some((p) => p.slug === 'tiny-launch' && p.source === 'upstream'));
    const afterPack = await installPack('tiny-launch');
    assert.ok(afterPack.activeAgents.some((a) => a.id === 'security-appsec-engineer'));
    assert.equal(afterPack.undo?.action, 'remove_added');

    const afterBulk = await bulkUpdateAgents({
      action: 'set_profile',
      ids: ['engineering-code-reviewer', 'security-appsec-engineer'],
      profile: 'readonly',
    });
    assert.equal(afterBulk.activeAgents.find((a) => a.id === 'engineering-code-reviewer')?.profile, 'readonly');
    assert.ok(syncCalls.length >= 4);
  });

  it('supports overlays, favorites, preferences, workspace manifest, and recommendations', async () => {
    const saved = await saveAgentOverlay('engineering-code-reviewer', '## Team Rules\nAlways check errors.\n');
    assert.equal(saved.hasOverlay, true);
    assert.ok(saved.overlayMarkdown.includes('Always check errors.'));

    const cleared = await saveAgentOverlay('engineering-code-reviewer', '   ');
    assert.equal(cleared.hasOverlay, false);

    const favOn = await toggleFavorite('security-appsec-engineer');
    assert.ok(favOn.favorites.includes('security-appsec-engineer'));
    const favBrowse = browseCatalog({ onlyFavorites: true });
    assert.equal(favBrowse.totalMatches, 1);

    const prefState = await setUiPreferences({ locale: 'ru', lastTab: 'packs' });
    assert.equal(prefState.preferences.locale, 'ru');
    assert.equal(prefState.preferences.lastTab, 'packs');

    const wsState = await initWorkspaceManifest(fx.workspaceDir, true);
    assert.equal(wsState.workspaceManifestExists, true);
    assert.ok(existsSync(join(fx.workspaceDir, '.agents', 'agency-agents.json')));

    const rec = recommendAgents(fx.workspaceDir);
    assert.ok(rec.signals.includes('Go'));
    assert.ok(rec.items.some((i) => i.stem === 'engineering-backend-architect'));

    const preview = getAgentPreview('engineering-backend-architect');
    assert.ok(preview.compatWarnings.some((w) => w.code === 'external_saas'));
    assert.ok(preview.compatWarnings.some((w) => w.code === 'foreign_harness'));

    const budget = computeContextBudget(loadPanelState().activeAgents);
    assert.equal(budget.status, 'ok');
    assert.ok(budget.descTokens > 0);
  });

  it('handles corrupt agents.json gracefully without crashing loadPanelState', () => {
    writeFileSync(join(fx.pluginRoot, 'agents.json'), '{not valid json', 'utf-8');
    const state = loadPanelState();
    assert.ok(state.error?.includes('agents.json'));
    assert.equal(state.activeAgents.length, 0);
  });
});
