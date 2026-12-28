import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Node native TypeScript execution does not rewrite relative `.js` specifiers to `.ts`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('.') &&
      specifier.endsWith('.js') &&
      context.parentURL?.startsWith('file:')
    ) {
      const candidateUrl = new URL(specifier.slice(0, -3) + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(candidateUrl))) {
        return nextResolve(candidateUrl.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const { parseInlineMarkdown, parseMarkdownBlocks, parseUnifiedDiff } = await import(
  '../../src/ui/markdown.ts'
);
const {
  createRequestTracker,
  formatTokens,
  isSafeAttributeName,
  nextProfileGuard,
  parseAuxPaneResponse,
  resolveLocale,
  safeCssColor,
  sanitizeHref,
  selectVisibleBanners,
  toFileUri,
} = await import('../../src/ui/utils.ts');

test('resolveLocale detects ru vs en correctly', () => {
  assert.equal(resolveLocale('ru'), 'ru');
  assert.equal(resolveLocale('ru-RU'), 'ru');
  assert.equal(resolveLocale('RU_BY'), 'ru');
  assert.equal(resolveLocale('en-US'), 'en');
  assert.equal(resolveLocale('de-DE'), 'en');
  assert.equal(resolveLocale('russian'), 'en');
});

test('toFileUri encodes Windows and POSIX paths including #, ?, and spaces', () => {
  assert.equal(
    toFileUri('C:\\Users\\Alice Smith\\agents\\my #1 agent?.md'),
    'file:///C:/Users/Alice%20Smith/agents/my%20%231%20agent%3F.md',
  );
  assert.equal(
    toFileUri('/home/user/my dir/a&b#c.md'),
    'file:///home/user/my%20dir/a%26b%23c.md',
  );
  assert.equal(
    toFileUri('c:/proj/agents/code-reviewer.md'),
    'file:///c:/proj/agents/code-reviewer.md',
  );
});

test('sanitizeHref blocks javascript/data/file URLs and allows http/https', () => {
  assert.equal(sanitizeHref('https://example.com/a'), 'https://example.com/a');
  assert.equal(sanitizeHref('http://localhost:3000/test'), 'http://localhost:3000/test');
  assert.equal(sanitizeHref('javascript:alert(1)'), null);
  assert.equal(sanitizeHref('DATA:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeHref('file:///etc/passwd'), null);
  assert.equal(sanitizeHref('not a url'), null);
});

test('isSafeAttributeName rejects inline event handlers and srcdoc', () => {
  assert.equal(isSafeAttributeName('onclick'), false);
  assert.equal(isSafeAttributeName('ONERROR'), false);
  assert.equal(isSafeAttributeName('srcdoc'), false);
  assert.equal(isSafeAttributeName('formaction'), false);
  assert.equal(isSafeAttributeName('aria-label'), true);
  assert.equal(isSafeAttributeName('title'), true);
});

test('parseInlineMarkdown strips unsafe link schemes and preserves plain text', () => {
  const safe = parseInlineMarkdown('See [docs](https://example.com) and `code`');
  assert.equal(safe[1]?.type, 'link');
  if (safe[1]?.type === 'link') {
    assert.equal(safe[1].href, 'https://example.com/');
  }
  assert.equal(safe[3]?.type, 'code');

  const evil = parseInlineMarkdown('Click [xss](javascript:alert(1)) now');
  assert.equal(evil.some((t) => t.type === 'link'), false);
  assert.ok(evil.some((t) => t.type === 'text' && t.text.includes('xss')));
});

test('parseMarkdownBlocks handles headings, code fences, lists, quotes, and html-as-text', () => {
  const md = [
    '# Title',
    '',
    'Hello <script>alert(1)</script>',
    '',
    '- item 1',
    '- item 2',
    '',
    '```ts',
    'const x = 1;',
    '```',
  ].join('\n');
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0]?.type, 'heading');
  assert.equal(blocks[1]?.type, 'paragraph');
  if (blocks[1]?.type === 'paragraph') {
    assert.equal(blocks[1].inlines[0]?.type, 'text');
  }
  assert.equal(blocks[2]?.type, 'list');
  assert.equal(blocks[3]?.type, 'code');
});

test('parseUnifiedDiff classifies diff lines accurately', () => {
  const diff = [
    'diff --git a/a.md b/a.md',
    '--- a/a.md',
    '+++ b/a.md',
    '@@ -1,2 +1,2 @@',
    ' keep',
    '-old',
    '+new',
  ].join('\n');
  const lines = parseUnifiedDiff(diff);
  assert.deepEqual(
    lines.map((l) => l.kind),
    ['meta', 'meta', 'meta', 'hunk', 'ctx', 'del', 'add'],
  );
});

test('createRequestTracker prevents stale async catalog responses from winning', () => {
  const tracker = createRequestTracker();
  const req1 = tracker.next();
  const req2 = tracker.next();
  assert.equal(tracker.isCurrent(req1), false);
  assert.equal(tracker.isCurrent(req2), true);
  tracker.invalidate();
  assert.equal(tracker.isCurrent(req2), false);
});

test('selectVisibleBanners ensures reload notice never suppresses status/error/undo', () => {
  const all = selectVisibleBanners({
    busyLabel: null,
    errorMsg: 'Boom',
    showReloadNotice: true,
    hasUndo: true,
    statusMsg: 'Attached!',
  });
  assert.deepEqual(all, ['error', 'undo', 'status', 'reload']);

  const whileBusy = selectVisibleBanners({
    busyLabel: 'Syncing…',
    errorMsg: null,
    showReloadNotice: true,
    hasUndo: false,
    statusMsg: 'Old status',
  });
  assert.deepEqual(whileBusy, ['busy', 'reload']);
});

test('nextProfileGuard protects custom and auto profiles from accidental overwrite', () => {
  assert.equal(nextProfileGuard('custom').requiresEditor, true);
  assert.equal(nextProfileGuard('custom').allowedDirectToggle, false);
  assert.equal(nextProfileGuard('auto').requiresEditor, true);
  assert.equal(nextProfileGuard('readonly').nextProfile, 'audit');
  assert.equal(nextProfileGuard('audit').nextProfile, 'full');
  assert.equal(nextProfileGuard('full').nextProfile, 'readonly');
});

test('parseAuxPaneResponse parses valid and unexpected payloads safely', () => {
  assert.deepEqual(parseAuxPaneResponse({ isError: true }), { isError: true });
  assert.deepEqual(parseAuxPaneResponse({ isError: false, extra: 1 }), { isError: false });
  assert.deepEqual(parseAuxPaneResponse(null), {});
  assert.deepEqual(parseAuxPaneResponse('nope'), {});
});

test('formatTokens and safeCssColor handle edge values cleanly', () => {
  assert.equal(formatTokens(0), '0');
  assert.equal(formatTokens(420), '420');
  assert.equal(formatTokens(2450), '2.5k');
  assert.equal(formatTokens(15200), '15k');
  assert.equal(safeCssColor('#EF4444'), '#EF4444');
  assert.equal(safeCssColor('red; background:url(x)'), '#6366f1');
});
