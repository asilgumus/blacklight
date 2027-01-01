// Gives the shared PDF reader a Node canvas, so text is checked against rendered pixels exactly as on the website.
import { fileURLToPath } from 'node:url';
import { dirname, join, sep } from 'node:path';
import { readPdf as read } from '../core/pdf.js';
import { BlacklightError } from './limits.js';

let ready;
const load = () => (ready ||= (async () => {
  try {
    const canvas = await import('@napi-rs/canvas');
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const assets = join(dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json'))), sep);
    return { createCanvas: canvas.createCanvas, pdfjs, assets };
  } catch (e) {
    ready = undefined;
    // Without pixels most hiding methods can't be seen, so this fails instead of reporting a false "clean".
    throw new BlacklightError('RENDERER_UNAVAILABLE', 'PDF scanning needs pdfjs-dist and @napi-rs/canvas, which has no build for this platform or is not installed.', { cause: e });
  }
})());

export async function readPdfNode(bytes, { maxPages, rules, ocr }) {
  const { createCanvas, pdfjs, assets } = await load();
  try {
    const readImages = ocr && (async (page, areas) => {
      // Drawn again at about 200 dpi, because small print is unreadable at screen size.
      const base = page.getViewport({ scale: 1 }), scale = Math.min(2.8, Math.sqrt(16e6 / (base.width * base.height))), viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
      await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
      return ocr.readAreas(canvas, areas);
    });
    return await read(bytes, { readImages, pdfjs, assets, maxPages, rules, canvasFor: (w, h) => createCanvas(w, h), params: { verbosity: 0, useSystemFonts: false, disableFontFace: true, maxImageSize: 64e6 } });
  } catch (e) {
    if (e instanceof BlacklightError) throw e;
    if (e?.name === 'PasswordException') throw new BlacklightError('ENCRYPTED', 'This PDF is protected with a password.', { cause: e });
    throw new BlacklightError('PARSE_FAILED', 'This PDF couldn’t be read.', { cause: e });
  }
}
