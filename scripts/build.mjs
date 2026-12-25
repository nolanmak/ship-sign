import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { STATIC_PATHS } from '../src/static.mjs';
import { FONT_PATHS } from '../src/pdf.mjs';
import { loadConfig } from '../src/config.mjs';

loadConfig(); // stop here if the settings are missing or wrong
rmSync('dist', { recursive: true, force: true });
await build({ entryPoints: ['src/lambda.mjs'], outfile: 'dist/index.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node26', external: ['@aws-sdk/*'], logLevel: 'warning' });
for (const p of new Set([...STATIC_PATHS, ...FONT_PATHS, 'config.json'])) { mkdirSync(`dist/${dirname(p)}`, { recursive: true }); cpSync(p, `dist/${p}`); }
