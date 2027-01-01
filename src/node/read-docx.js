import { unzipSync, strFromU8 } from 'fflate';
import { docxToHtml } from '../core/docx.js';
import { openHtml } from './read-html.js';
import { BlacklightError } from './limits.js';

/** The PNG and JPEG pictures in a Word file. */
export function docxImages(bytes) {
  let size = 0;
  const files = unzipSync(bytes, { filter: (f) => /^word\/media\/.+\.(png|jpe?g)$/i.test(f.name) && (size += f.originalSize) < 100e6 });
  if (size >= 100e6) throw new BlacklightError('TOO_LARGE', 'The pictures in this Word document unpack to more than 100 MB.');
  return Object.values(files);
}

/** Converts a Word file to HTML; the caller picks the HTML reader. */
export function openDocx(bytes) {
  const { window } = openHtml('');
  try { return docxToHtml(bytes, { unzipSync, strFromU8, DOMParser: window.DOMParser }); }
  catch (e) { throw new BlacklightError('PARSE_FAILED', e?.userMessage || 'This Word document couldn’t be read.', { cause: e }); }
  finally { window.close(); }
}
