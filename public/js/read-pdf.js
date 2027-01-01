// Gives the shared PDF reader the browser's canvas and the bundled PDF.js.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import { readPdf as read } from './blacklight/core/pdf.js';

const assets = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs';

export const readPdf = (bytes, host) => read(bytes, {
  pdfjs, assets,
  canvasFor: (width, height, n) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `Page ${n}`);
    host.append(canvas);
    return canvas;
  },
});
