import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const distDir = resolve(root, 'dist');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf-8'));

mkdirSync(distDir, { recursive: true });

// 1. Bundle MCP server
const serverResult = await esbuild.build({
  entryPoints: [resolve(root, 'src/server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: resolve(distDir, 'server.mjs'),
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  define: {
    __PLUGIN_VERSION__: JSON.stringify(pkg.version || '1.2.0'),
  },
  sourcemap: false,
  minify: true,
  metafile: true,
});

// 2. Bundle telemetry hook (PostToolUse invoke_subagent)
const hookResult = await esbuild.build({
  entryPoints: [resolve(root, 'src/usage-hook.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: resolve(distDir, 'usage-hook.mjs'),
  sourcemap: false,
  minify: true,
  metafile: true,
});

// 3. Bundle browser UI into a single self-contained HTML file
const uiResult = await esbuild.build({
  entryPoints: [resolve(root, 'src/ui/app.ts')],
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  write: false,
  minify: true,
});

const jsCode = uiResult.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const cssCode = readFileSync(resolve(root, 'src/ui/styles.css'), 'utf-8').replace(/<\/style/gi, '<\\/style');
const template = readFileSync(resolve(root, 'src/ui/index.html'), 'utf-8');

const html = template
  .replace('/*__INLINE_CSS__*/', () => cssCode)
  .replace('/*__INLINE_JS__*/', () => jsCode);

writeFileSync(resolve(distDir, 'app.html'), html, 'utf-8');

const serverKb = (serverResult.metafile.outputs['dist/server.mjs'].bytes / 1024).toFixed(1);
const hookKb = (hookResult.metafile.outputs['dist/usage-hook.mjs'].bytes / 1024).toFixed(1);
const htmlKb = (Buffer.byteLength(html, 'utf-8') / 1024).toFixed(1);
console.log(
  `Built v${pkg.version}: dist/server.mjs (${serverKb} KiB), dist/usage-hook.mjs (${hookKb} KiB), dist/app.html (${htmlKb} KiB)`,
);
