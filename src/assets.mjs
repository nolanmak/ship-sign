import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// In Lambda everything sits next to index.mjs; in the repo it is spread out.
export const root = process.env.SHIPUSIGN_ASSETS ?? fileURLToPath(new URL('..', import.meta.url));
const cache = new Map();

export function readAsset(path) {
  if (!cache.has(path)) cache.set(path, readFileSync(`${root.replace(/\/$/, '')}/${path}`));
  return cache.get(path);
}
