import { readAsset } from './assets.mjs';

const js = 'text/javascript; charset=utf-8';
const FILES = {
  'page.html': ['web/page.html', 'text/html; charset=utf-8'],
  'app.js': ['web/app.js', js],
  'style.css': ['web/style.css', 'text/css; charset=utf-8'],
  'pdf.mjs': ['node_modules/pdfjs-dist/legacy/build/pdf.min.mjs', js],
  'pdf.worker.mjs': ['node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', js],
  'signature.ttf': ['assets/GreatVibes-Regular.ttf', 'font/ttf'],
};
export const STATIC_PATHS = Object.values(FILES).map(([p]) => p);

export function staticFile(name) {
  const f = Object.hasOwn(FILES, name) ? FILES[name] : null;
  return f && { type: f[1], body: readAsset(f[0]) };
}
