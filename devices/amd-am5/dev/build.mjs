// Bundles the activity with a local runtime stub into one standalone HTML page (Tailwind via its CDN).
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync } from 'fs';
const r = await esbuild.build({ entryPoints: ['src/main.tsx'], bundle: true, minify: true, write: false, format: 'iife',
  jsx: 'automatic', alias: { '@/runtime': './src/runtime.ts' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning', nodePaths: [decodeURIComponent(new URL('./node_modules', import.meta.url).pathname)] });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const tpl = readFileSync('template.html', 'utf8');
const out = process.argv[2] || '../amd-am5-assemble.html';
writeFileSync(out, tpl.replace('/*BUNDLE*/', () => js));
console.log('wrote', out, (js.length / 1024).toFixed(0) + ' KB js');
