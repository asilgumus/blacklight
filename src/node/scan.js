// The SDK: bytes or text in, a plain JSON-safe report out. It makes no network requests.
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { REASONS, buildReport, makeRules, forAnalyst, applyAnalysis } from '../core/detect.js';
import { BlacklightError, readLimits } from './limits.js';
import { createScanner } from './scanner.js';

const KINDS = ['pdf', 'docx', 'html', 'text', 'image'];
const OPTIONS = ['type', 'filename', 'limits', 'instructions', 'techniques', 'htmlRenderer', 'analyst', 'timeoutMs', 'ocr'];

function toBytes(input) {
  if (typeof input === 'string') return new TextEncoder().encode(input);
  if (input instanceof ArrayBuffer) return new Uint8Array(input.slice(0));
  // Copied: PDF.js takes ownership of its buffer and would empty the caller's.
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice();
  throw new BlacklightError('INVALID_INPUT', 'Pass a string, Buffer, Uint8Array or ArrayBuffer.');
}
function decode(bytes) {
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(enc).decode(bytes);
  if (text.includes('\0')) throw new BlacklightError('UNSUPPORTED_TYPE', 'This looks like a binary file. Supported types: PDF, DOCX, HTML and plain text.');
  return text;
}
/** The content decides, not the file name, so a renamed file can't dodge its reader. */
function detectType(bytes, filename) {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(1024, bytes.length)).toString('latin1');
  if (/^(\x89PNG\r\n|\xff\xd8\xff)/.test(head)) return 'image';
  if (head.includes('%PDF-')) return 'pdf';
  if (head.startsWith('PK\x03\x04')) return 'docx';
  return /\.x?html?$/i.test(filename || '') || /^[\s\xef\xbb\xbf]*(<!--[\s\S]*?-->\s*)*(<!doctype html|<html)/i.test(head) ? 'html' : 'text';
}

async function read(bytes, type, { limits, rules, htmlRenderer, ocr }) {
  if (type === 'image') {
    if (!ocr) throw new BlacklightError('UNSUPPORTED_TYPE', 'This is a picture. Turn on OCR to read the writing in it.');
    return { runs: (await ocr.readFile(bytes)).runs, extras: [], notes: [] };
  }
  if (type === 'pdf') return (await import('./read-pdf.js')).readPdfNode(bytes, { maxPages: limits.maxPages, rules, ocr });
  const html = async (source, options) => {
    if (htmlRenderer) return { ...(await htmlRenderer(source, options)), unsupported: [] };
    const m = await import('./read-html.js');
    return { ...m.readHtmlStatic(source, options), unsupported: m.STATIC_GAPS };
  };
  if (type === 'docx') {
    const { openDocx, docxImages } = await import('./read-docx.js'), { html: source, extras } = openDocx(bytes);
    const r = await html(source, { width: 820, routine: false });
    if (ocr) for (const picture of docxImages(bytes)) r.runs.push(...(await ocr.readFile(picture)).runs);
    return { ...r, extras: [...r.extras, ...extras], unsupported: [...(ocr ? [] : ['text inside images']), 'text under shapes and tracked deletions in Word files'] };
  }
  if (bytes.length > limits.maxTextBytes) throw new BlacklightError('TOO_LARGE', `Text and HTML are limited to ${limits.maxTextBytes} bytes.`);
  const text = decode(bytes);
  if (type === 'html') return html(text);
  // Line by line, so a finding points at the lines involved and not at the whole file.
  return { runs: text.split(/\r\n|\n|\r/).map((t, i) => ({ text: t, pre: i ? '\n' : '', line: i + 1 })), extras: [], notes: [] };
}

function publish(report, doc, { type, bytes, filename, started, notes, ocr }) {
  return {
    schemaVersion: 1,
    source: { name: filename ?? null, type, bytes, ...(doc.pages && { pages: doc.pages }) },
    verdict: report.verdict,
    complete: !doc.partial,
    findings: report.findings.map((f) => ({
      severity: f.level,
      technique: f.reason,
      title: REASONS[f.reason][0],
      explanation: REASONS[f.reason][1],
      text: f.text,
      instructions: f.matches.map(({ id, label }) => ({ id, label })),
      page: f.page ?? null,
      line: f.parts[0]?.run.line ?? null,
      ...(f.goal && { analyst: { goal: f.goal, raised: !!f.raised } }),
    })),
    safeText: report.humanText,
    modelText: report.aiText,
    notes,
    unsupported: [...(doc.unsupported || (type === 'pdf' && !ocr ? ['text inside images'] : []))],
    durationMs: Math.round((performance.now() - started) * 10) / 10,
  };
}

/** Scans one document held in memory. */
export async function scan(input, options = {}) {
  const started = performance.now();
  for (const k of Object.keys(options)) if (!OPTIONS.includes(k)) throw new BlacklightError('INVALID_OPTION', `Unknown option "${k}".`);
  const { type: wanted = 'auto', filename, instructions, techniques, htmlRenderer, analyst, timeoutMs } = options;
  if (wanted !== 'auto' && !KINDS.includes(wanted)) throw new BlacklightError('INVALID_OPTION', `Unknown type "${wanted}". Use auto, ${KINDS.join(', ')}.`);
  const limits = readLimits(options.limits), bytes = toBytes(input);
  if (bytes.length > limits.maxBytes) throw new BlacklightError('TOO_LARGE', `The document is ${bytes.length} bytes; the limit is ${limits.maxBytes}.`);
  if (timeoutMs !== undefined) {
    const { timeoutMs: _, ...rest } = options, scanner = createScanner({ timeoutMs });
    try { return await scanner.scan(bytes, rest); } finally { await scanner.close(); }
  }

  let rules;
  try { rules = makeRules(instructions); buildReport([], [], { rules, techniques }); } catch (e) { throw new BlacklightError('INVALID_OPTION', e.message, { cause: e }); }
  const type = wanted === 'auto' ? detectType(bytes, filename) : wanted, size = bytes.length;
  const ocr = options.ocr ? await (await import('./ocr.js')).createOcr(options.ocr, limits) : null;
  let doc;
  try { doc = await read(bytes, type, { limits, rules, htmlRenderer, ocr }); } finally { await ocr?.close(); }
  if (ocr?.skipped) { doc.partial = true; doc.notes.push(`This document has more than ${limits.maxImages} pictures. ${ocr.skipped} were not read.`); }
  const report = buildReport(doc.runs, doc.extras, { rules, techniques }), notes = [...doc.notes];
  if (analyst) for (const f of forAnalyst(report)) {
    // A failing analyst must not hide the finding or stop the scan: the rules' result stands.
    try { const a = await analyst(f.text); applyAnalysis(report, f, { attack: a?.attack === true, goal: String(a?.goal ?? '').slice(0, 500) }); }
    catch { notes.push('The analyst failed on a hidden passage, so that finding rests on the rules alone.'); }
  }
  if (type === 'html') doc.unsupported = [...doc.unsupported, 'text inside images'];
  return publish(report, doc, { type, bytes: size, filename, started, notes, ocr });
}

/** Scans a file. The size is checked before the file is read. */
export async function scanFile(path, options = {}) {
  const limits = readLimits(options.limits), s = await stat(path);
  if (!s.isFile()) throw new BlacklightError('INVALID_INPUT', `Not a regular file: ${path}`);
  if (s.size > limits.maxBytes) throw new BlacklightError('TOO_LARGE', `The document is ${s.size} bytes; the limit is ${limits.maxBytes}.`);
  return scan(await readFile(path), { filename: basename(path), ...options });
}

const ORDER = { clean: 0, info: 1, review: 2, critical: 3 };
/** True when a result is at or above a level, or when part of the document could not be scanned. */
export function exceeds(result, level = 'review') {
  if (!['review', 'critical'].includes(level)) throw new BlacklightError('INVALID_OPTION', 'The level must be review or critical.');
  return !result.complete || ORDER[result.verdict] >= ORDER[level];
}
