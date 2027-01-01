import { unzipSync, strFromU8 } from 'fflate';
import { docxToHtml } from '../core/docx.js';
import { openHtml } from './read-html.js';
import { BlacklightError } from './limits.js';

/** Converts a Word file to HTML; the caller picks the HTML reader. */
export function openDocx(bytes) {
  const { window } = openHtml('');
  try { return docxToHtml(bytes, { unzipSync, strFromU8, DOMParser: window.DOMParser }); }
  catch (e) { throw new BlacklightError('PARSE_FAILED', e?.userMessage || 'This Word document couldn’t be read.', { cause: e }); }
  finally { window.close(); }
}
