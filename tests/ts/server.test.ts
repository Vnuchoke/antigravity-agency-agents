import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { _setTestOverrides } from '../../src/manager.ts';
import { createAgencyAgentsServer } from '../../src/server.ts';

describe('MCP server integration', () => {
  it('exposes tools, resources, prompts, and validates IDs against CSV injection', async () => {
    const root = mkdtempSync(join(tmpdir(), 'agency-srv-test-'));
    const pluginRoot = join(root, 'plugin');
    const dataDir = join(root, 'data');
    const catalogDir = join(root, 'catalog');

    try {
      mkdirSync(join(pluginRoot, 'agents'), { recursive: true });
      mkdirSync(join(catalogDir, 'engineering'), { recursive: true });
      writeFileSync(
        join(catalogDir, 'divisions.json'),
        JSON.stringify({ divisions: { engineering: { label: 'Engineering', color: '#3B82F6' } } }),
      );
      writeFileSync(
        join(catalogDir, 'engineering', 'engineering-code-reviewer.md'),
        '---\nname: Code Reviewer\ndescription: Reviews code.\n---\n# Reviewer\n',
      );
      writeFileSync(
        join(pluginRoot, 'agents.json'),
        JSON.stringify({
          source_repo: catalogDir,
          agents: [{ source: 'engineering/engineering-code-reviewer.md', profile: 'audit' }],
        }),
      );

      _setTestOverrides({
        pluginRoot,
        dataDir,
        syncRunner: async () => 'Summary: ok',
      });

      const server = createAgencyAgentsServer();
      const client = new Client({ name: 'test-client', version: '1.0.0' });
      const [clientTx, serverTx] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTx), client.connect(clientTx)]);

      const { tools } = await client.listTools();
      const toolNames = new Set(tools.map((t) => t.name));
      for (const expected of [
        'open_agency_agents',
        'get_panel_state',
        'browse_catalog',
        'get_agent_details',
        'recommend_agents',
        'list_packs',
        'add_agent',
        'remove_agent',
        'set_agent_profile',
        'set_agent_config',
        'bulk_update_agents',
        'install_pack',
        'sync_agents',
        'fetch_catalog',
        'preview_update_diff',
        'save_agent_overlay',
        'toggle_favorite',
        'set_ui_preferences',
        'init_workspace_manifest',
      ]) {
        assert.ok(toolNames.has(expected), `Missing tool: ${expected}`);
      }

      const openMeta = tools.find((t) => t.name === 'open_agency_agents')?._meta as Record<string, unknown> | undefined;
      const entrypoints = (openMeta?.['com.google.antigravity/ui'] as { entrypoints?: Array<{ type: string }> } | undefined)?.entrypoints ?? [];
      assert.ok(entrypoints.some((e) => e.type === 'aux_pane'));
      assert.ok(entrypoints.some((e) => e.type === 'global'));

      const { prompts } = await client.listPrompts();
      assert.ok(prompts.some((p) => p.name === 'pr-review-squad'));

      const { resources } = await client.listResources();
      assert.ok(resources.some((r) => r.uri === 'agency://agents/active'));
      assert.ok(resources.some((r) => r.uri === 'agency://packs'));

      const badCall = await client.callTool({ name: 'add_agent', arguments: { id: 'a,b' } });
      assert.equal(badCall.isError, true);

      const stateCall = await client.callTool({ name: 'get_panel_state', arguments: {} });
      assert.ok(!stateCall.isError);
      assert.equal((stateCall.structuredContent as { activeAgents: unknown[] }).activeAgents.length, 1);

      const activeRes = await client.readResource({ uri: 'agency://agents/active' });
      assert.ok(activeRes.contents[0] && 'text' in activeRes.contents[0] && activeRes.contents[0].text.includes('engineering-code-reviewer'));

      await Promise.all([client.close(), server.close()]);
    } finally {
      _setTestOverrides({ pluginRoot: null, dataDir: null, syncRunner: null });
      rmSync(root, { recursive: true, force: true });
    }
  });
});
