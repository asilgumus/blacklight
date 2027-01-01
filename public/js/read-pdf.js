// Gives the shared PDF reader the browser's canvas and the bundled PDF.js.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import { readPdf as read } from './blacklight/core/pdf.js';
import { createOcr } from './ocr.js';

const assets = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs';

export async function readPdf(bytes, host, onOcr) {
  const ocr = createOcr(onOcr);
  try {
    const r = await read(bytes, { pdfjs, assets, readImages: ocr.optional(ocr.readPage), canvasFor });
    r.notes.push(...ocr.notes());
    return r;
  } finally { await ocr.close(); }

  function canvasFor(width, height, n) {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `Page ${n}`);
    host.append(canvas);
    return canvas;
  }
}
