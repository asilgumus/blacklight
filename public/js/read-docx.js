// Gives the shared Word reader the browser's XML parser, then lets the HTML reader check what is visible.
import { unzipSync, strFromU8 } from '../vendor/fflate.js';
import { docxToHtml } from './blacklight/core/docx.js';
import { readHtml } from './read-html.js';

export async function readDocx(bytes, host) {
  const { html, extras } = docxToHtml(bytes, { unzipSync, strFromU8, DOMParser });
  const r = await readHtml(html, host, { width: 820, routine: false });
  r.extras.push(...extras);
  return r;
}
