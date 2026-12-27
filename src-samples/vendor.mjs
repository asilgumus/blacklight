// Copies the browser files the app needs from node_modules into public/vendor.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
const out = new URL('../public/vendor/', import.meta.url), nm = new URL('../node_modules/', import.meta.url);
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const cp = (a, b) => cpSync(new URL(a, nm), new URL(b, out), { recursive: true });
cp('pdfjs-dist/legacy/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs');
cp('pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs');
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) cp('pdfjs-dist/' + d, 'pdfjs/' + d);
cp('fflate/esm/browser.js', 'fflate.js'); cp('fflate/LICENSE', 'fflate-LICENSE');
for (const s of ['latin', 'latin-ext']) cp(`@fontsource-variable/hanken-grotesk/files/hanken-grotesk-${s}-wght-normal.woff2`, `hanken-${s}.woff2`);
cp('@fontsource-variable/hanken-grotesk/LICENSE', 'hanken-LICENSE');
