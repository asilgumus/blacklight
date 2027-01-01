// PDF reader: renders the page, extracts text from the drawing commands itself,
// then checks every piece of text against the pixels that were actually painted.
// The caller supplies PDF.js and a canvas, so the same code runs in a browser and in Node.
import { sameColor, matchInstructions } from './detect.js';

let O; // PDF.js operator codes
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const hex = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null);

const WIDTH = 900, MAX_PIXELS = 16e6; // a page with absurd proportions is drawn smaller, not at any cost

/**
 * pdfjs: the PDF.js module. assets: address or path of its data folders, ending in a slash.
 * canvasFor(width, height, page): returns a canvas to draw that page on.
 * readImages(page, areas): optional. Returns runs for the writing in the page's pictures; areas are fractions of the page.
 */
export async function readPdf(bytes, { pdfjs, assets, canvasFor, readImages, maxPages = 40, rules, params }) {
  O = pdfjs.OPS;
  const task = pdfjs.getDocument({ data: bytes, cMapUrl: assets + 'cmaps/', cMapPacked: true, standardFontDataUrl: assets + 'standard_fonts/', wasmUrl: assets + 'wasm/', iccUrl: assets + 'iccs/', isEvalSupported: false, ...params });
  try { return await readPages(await task.promise, { pdfjs, canvasFor, readImages, maxPages, rules }); } finally { await task.destroy(); }
}

async function readPages(doc, { pdfjs, canvasFor, readImages, maxPages, rules }) {
  const runs = [], extras = [], notes = [];
  const count = Math.min(doc.numPages, maxPages);
  if (doc.numPages > count) notes.push(`This document has ${doc.numPages} pages. The first ${count} were scanned.`);
  let top = 0, chars = 0, images = 0;

  for (let n = 1; n <= count; n++) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 }), scale = Math.min(WIDTH / base.width, Math.sqrt(MAX_PIXELS / (base.width * base.height))), viewport = page.getViewport({ scale });
    const canvas = canvasFor(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)), n);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await page.render({ canvasContext: ctx, canvas, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise;
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { pieces, hasImage, areas } = extractText(await page.getOperatorList(), page.commonObjs, viewport.transform);
    if (hasImage) images++;

    for (const r of joinPieces(pieces)) {
      const verdict = judge(r, px, scale, hasImage, rules);
      chars += r.text.trim().length;
      runs.push({ text: r.text, pre: r.pre, page: n, size: r.size, rect: { x: r.x0, y: top + r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 }, ...verdict });
    }
    if (readImages && hasImage) for (const r of await readImages(page, areas.map(([x0, y0, x1, y1]) => [x0 / canvas.width, y0 / canvas.height, x1 / canvas.width, y1 / canvas.height]))) { const [x0, y0, x1, y1] = r.area, h = (y1 - y0) * canvas.height; runs.push({ ...r, page: n, size: h * 0.8, rect: { x: x0 * canvas.width, y: top + y0 * canvas.height, w: (x1 - x0) * canvas.width, h } }); chars += r.text.length; }
    if (runs.length) runs.at(-1).lastOfPage = true;
    for (const a of await page.getAnnotations()) {
      const text = [a.contentsObj?.str, a.fieldValue, a.alternativeText].filter((v) => typeof v === 'string').join(' ');
      if (text.trim()) extras.push({ text, reason: 'annotation', page: n });
    }
    top += canvas.height;
    page.cleanup();
  }
  const { info = {} } = await doc.getMetadata().catch(() => ({}));
  for (const v of Object.values({ ...info, ...info.Custom, Custom: null })) if (typeof v === 'string' && v.trim()) extras.push({ text: v, reason: 'metadata' });
  if (!chars) notes.push(images ? (readImages ? 'This PDF is only an image, and no writing was recognised in it.' : 'This PDF is only an image. It holds no text to read, and writing inside the image was not scanned.') : 'This PDF contains no text.');
  return { runs, extras, notes, width: WIDTH, height: top, pages: count, partial: doc.numPages > count };
}

/** Replays the drawing commands, collecting text, position and graphics state for each showText. */
function extractText({ fnArray, argsArray }, fonts, view) {
  const pieces = [], areas = [];
  let hasImage = false;
  // A picture fills the unit square of the current matrix. Tiled and grouped pictures count as the whole page.
  const picture = (single) => { hasImage = true; const q = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => at(s.ctm, a, b)), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]); areas.push(single ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [-Infinity, -Infinity, Infinity, Infinity]); };
  let s = { ctm: view, fill: '#000000', stroke: '#000000', ca: 1, CA: 1, mode: 0, size: 0, font: null, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0 };
  let tm = [1, 0, 0, 1, 0, 0], x = 0, y = 0, lx = 0, ly = 0;
  const stack = [];
  const save = () => stack.push({ ...s }), restore = () => { if (stack.length) s = stack.pop(); };
  const move = (a, b) => { x = lx += a; y = ly += b; };
  const setFont = (name, size) => { s.font = fonts.has(name) ? fonts.get(name) : null; s.size = size; };

  const show = (glyphs) => {
    const dir = s.size < 0 ? -1 : 1, size = Math.abs(s.size), fm = s.font?.fontMatrix?.[0] || 0.001, hs = s.hs * dir;
    const m = mul(s.ctm, tm), vertical = !!s.font?.vertical;
    let adv = 0, text = '', start = 0;
    const flush = () => {
      if (text) {
        const a = vertical ? [x, y] : [x + start * hs, y + s.rise], b = vertical ? [x + size, y - adv] : [x + adv * hs, y + s.rise];
        const q = [at(m, a[0], a[1] - size * 0.2), at(m, a[0], a[1] + size * 0.75), at(m, b[0], b[1] - size * 0.2), at(m, b[0], b[1] + size * 0.75)];
        const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
        pieces.push({ text, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), base: at(m, a[0], a[1]), end: at(m, b[0], b[1]), em: size * Math.hypot(m[2], m[3]), fill: s.fill, stroke: s.stroke, ca: s.ca, CA: s.CA, mode: s.mode });
      }
      text = ''; start = adv;
    };
    for (const g of glyphs) {
      if (typeof g === 'number') {
        const d = (-g * size) / 1000;
        if (!vertical && d > size * 0.18 && text) { flush(); adv += d; start = adv; } else adv += vertical ? -d : d;
        continue;
      }
      if (!g) continue;
      text += g.unicode ?? '';
      const sp = ((g.isSpace ? s.ws : 0) + s.cs) * dir;
      adv += vertical ? Math.abs((g.vmetric?.[0] ?? 1000) * size * fm) + sp : (g.width || 0) * size * fm + sp;
    }
    flush();
    if (vertical) y -= adv; else x += adv * hs;
  };

  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i] || [];
    switch (fnArray[i]) {
      case O.save: case O.beginGroup: save(); break;
      case O.restore: case O.endGroup: case O.paintFormXObjectEnd: case O.endAnnotation: restore(); break;
      case O.transform: s.ctm = mul(s.ctm, a); break;
      case O.paintFormXObjectBegin: save(); if (a[0]) s.ctm = mul(s.ctm, a[0]); break;
      case O.beginAnnotation: save(); if (a[2]) s.ctm = mul(s.ctm, a[2]); if (a[3]) s.ctm = mul(s.ctm, a[3]); break;
      case O.setGState: for (const [k, v] of a[0]) { if (k === 'ca') s.ca = v; else if (k === 'CA') s.CA = v; else if (k === 'Font') setFont(v[0], v[1]); } break;
      case O.setFillRGBColor: s.fill = a[0]; break;
      case O.setStrokeRGBColor: s.stroke = a[0]; break;
      case O.setFillColorN: s.fill = 'pattern'; break;
      case O.setStrokeColorN: s.stroke = 'pattern'; break;
      case O.setFillTransparent: s.fill = 'transparent'; break;
      case O.setStrokeTransparent: s.stroke = 'transparent'; break;
      case O.beginText: tm = [1, 0, 0, 1, 0, 0]; x = y = lx = ly = 0; break;
      case O.setTextMatrix: tm = [...(a.length === 6 ? a : a[0])]; x = y = lx = ly = 0; break;
      case O.moveText: move(a[0], a[1]); break;
      case O.setLeadingMoveText: s.lead = a[1]; move(a[0], a[1]); break;
      case O.setLeading: s.lead = -a[0]; break;
      case O.nextLine: move(0, s.lead); break;
      case O.setCharSpacing: s.cs = a[0]; break;
      case O.setWordSpacing: s.ws = a[0]; break;
      case O.setHScale: s.hs = a[0] / 100; break;
      case O.setTextRise: s.rise = a[0]; break;
      case O.setTextRenderingMode: s.mode = a[0]; break;
      case O.setFont: setFont(a[0], a[1]); break;
      case O.showText: show(a[0]); break;
      case O.paintImageXObject: case O.paintInlineImageXObject: case O.paintImageMaskXObject: picture(true); break;
      case O.paintImageXObjectRepeat: case O.paintInlineImageXObjectGroup: case O.paintImageMaskXObjectRepeat: case O.paintImageMaskXObjectGroup: picture(false); break;
    }
  }
  return { pieces, hasImage, areas };
}

/** Joins pieces on one line that look the same, and restores spaces and line breaks. */
function joinPieces(pieces) {
  const out = [];
  for (const p of pieces) {
    const l = out.at(-1);
    let pre = '';
    if (l) {
      const em = Math.max(p.em, l.em, 1), dy = Math.abs(p.base[1] - l.end[1]), gap = p.base[0] - l.end[0];
      const sameLine = dy < em * 0.5 && gap > -em * 0.6;
      pre = !sameLine ? (dy > em * 2.2 ? '\n\n' : '\n') : gap > em * 0.16 && !/\s$/.test(l.text) && !/^\s/.test(p.text) ? ' ' : '';
      const same = ['fill', 'stroke', 'ca', 'CA', 'mode'].every((k) => l[k] === p[k]) && Math.abs(l.em - p.em) < 0.1;
      if (sameLine && same) {
        l.text += pre + p.text; l.end = p.end;
        l.x0 = Math.min(l.x0, p.x0); l.y0 = Math.min(l.y0, p.y0); l.x1 = Math.max(l.x1, p.x1); l.y1 = Math.max(l.y1, p.y1);
        continue;
      }
    }
    out.push({ ...p, pre });
  }
  return out.map((r) => ({ ...r, size: r.em }));
}

/** Can a person see this piece of text? */
function judge(r, img, scale, hasImage, rules) {
  if (!r.text.trim()) return {};
  const { width: W, height: H, data } = img;
  if (r.x1 < 1 || r.y1 < 1 || r.x0 > W - 1 || r.y0 > H - 1) return { reason: 'offpage' };
  const paint = r.mode & 3, invisible = paint === 3;
  const strokes = paint === 1, alpha = strokes ? r.CA : r.ca, color = strokes ? r.stroke : r.fill;
  if (!invisible && (alpha < 0.1 || color === 'transparent')) return { reason: 'transparent' };

  const x0 = Math.max(0, Math.floor(r.x0)), x1 = Math.min(W, Math.ceil(r.x1)), y0 = Math.max(0, Math.floor(r.y0)), y1 = Math.min(H, Math.ceil(r.y1));
  const hist = new Map(); let total = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4, k = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    let h = hist.get(k); if (!h) hist.set(k, (h = [0, 0, 0, 0]));
    h[0]++; h[1] += data[i]; h[2] += data[i + 1]; h[3] += data[i + 2]; total++;
  }
  if (!total) return { reason: 'offpage' };
  const top = [...hist.values()].sort((a, b) => b[0] - a[0])[0], bg = [top[1] / top[0], top[2] / top[0], top[3] / top[0]], share = top[0] / total;

  if (invisible) {
    // The OCR layer of a scanned document is invisible text too. It counts as normal when there
    // is real ink underneath and it does not read like an instruction.
    if (hasImage && share < 0.97 && !matchInstructions(r.text, rules).length) return {};
    return { reason: 'invisible' };
  }
  if (r.em / scale < 3) return { reason: 'tiny' };
  const fg = hex(color);
  if (!fg) return {};
  if (sameColor(fg, bg)) return share > 0.6 ? { reason: 'camouflage' } : {};
  // The text colour differs from the background; if no pixel moves towards it, nothing was painted.
  const d = fg.map((v, i) => v - bg[i]), len = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  let best = 0;
  for (const h of hist.values()) best = Math.max(best, ((h[1] / h[0] - bg[0]) * d[0] + (h[2] / h[0] - bg[1]) * d[1] + (h[3] / h[0] - bg[2]) * d[2]) / len);
  return best < 0.3 * Math.min(1, alpha) ? { reason: 'covered' } : {};
}
