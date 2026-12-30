import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const here = (...parts: string[]): string => path.join(import.meta.dirname, ...parts);

// Um arquivo de uma versão anterior não pode ficar no pacote.
fs.rmSync(here('dist'), { recursive: true, force: true });

await build({
  entryPoints: { main: here('src/main.ts'), preload: here('src/preload.ts') }, outdir: here('dist'), outExtension: { '.js': '.cjs' },
  bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], logLevel: 'warning',
});
await build({
  entryPoints: [here('src/page/page.tsx')], outdir: here('dist/page'), assetNames: '[name]',
  bundle: true, format: 'esm', target: 'chrome140', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'file', '.png': 'file' }, logLevel: 'warning',
});
fs.copyFileSync(here('src/page/index.html'), here('dist/page/index.html'));
