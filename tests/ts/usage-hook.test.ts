import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { recordSubagentUsage, resolveHookDataDir } from '../../src/usage-hook.ts';

describe('usage-hook', () => {
  it('resolves PLUGIN_DATA and ignores unexpanded template tokens', () => {
    assert.equal(resolveHookDataDir({ PLUGIN_DATA: '${PLUGIN_DATA}', PLUGIN_ROOT: '/tmp/root' }), join(resolvePath('/tmp/root'), '.data'));
    assert.equal(resolveHookDataDir({ PLUGIN_DATA: '/tmp/custom-data' }), resolvePath('/tmp/custom-data'));
  });

  it('tracks counts, lastUsedAt, and same-conversation co-occurrence pairings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agency-hook-test-'));
    try {
      const ok1 = recordSubagentUsage(
        {
          conversationId: 'conv-1',
          toolCall: { name: 'invoke_subagent', args: { TypeName: 'engineering-code-reviewer' } },
        },
        dir,
        '2026-12-29T00:00:00.000Z',
      );
      const ok2 = recordSubagentUsage(
        {
          conversationId: 'conv-1',
          toolCall: { name: 'invoke_subagent', args: { TypeName: 'security-appsec-engineer' } },
        },
        dir,
        '2026-12-29T00:01:00.000Z',
      );
      const ok3 = recordSubagentUsage(
        {
          conversationId: 'conv-1',
          toolCall: { name: 'invoke_subagent', args: { TypeName: 'engineering-code-reviewer' } },
        },
        dir,
        '2026-12-29T00:02:00.000Z',
      );
      const ignored = recordSubagentUsage(
        {
          conversationId: 'conv-1',
          toolCall: { name: 'read_file', args: { Path: 'foo.ts' } },
        },
        dir,
      );

      assert.equal(ok1, true);
      assert.equal(ok2, true);
      assert.equal(ok3, true);
      assert.equal(ignored, false);

      const usagePath = join(dir, 'usage.json');
      assert.ok(existsSync(usagePath));
      const store = JSON.parse(readFileSync(usagePath, 'utf-8'));
      assert.equal(store.agents['engineering-code-reviewer'].count, 2);
      assert.equal(store.agents['security-appsec-engineer'].count, 1);
      assert.equal(store.agents['engineering-code-reviewer'].pairedWith['security-appsec-engineer'], 1);
      assert.equal(store.agents['security-appsec-engineer'].pairedWith['engineering-code-reviewer'], 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function resolvePath(p: string): string {
  return resolve(p);
}
