// Gives the shared Word reader the browser's XML parser, then lets the HTML reader check what is visible.
import { unzipSync, strFromU8 } from '../vendor/fflate.js';
import { docxToHtml, docxImages } from './blacklight/core/docx.js';
import { readHtml } from './read-html.js';
import { createOcr } from './ocr.js';

export async function readDocx(bytes, host, onOcr) {
  const { html, extras } = docxToHtml(bytes, { unzipSync, strFromU8, DOMParser });
  const r = await readHtml(html, host, { width: 820, routine: false });
  r.extras.push(...extras);
  const pictures = docxImages(bytes, { unzipSync });
  if (pictures.length) {
    const ocr = createOcr(onOcr), readFile = ocr.optional(async (b) => (await ocr.readFile(b)).runs);
    try { for (const p of pictures) r.runs.push(...(await readFile(p))); } finally { await ocr.close(); }
    r.notes.push('Pictures in Word files are read, but not shown in this preview.', ...ocr.notes());
  }
  return r;
}
